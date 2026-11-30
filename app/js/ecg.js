// Phase 5: synthetic (educational) ECG tied to the cardiac cycle of the 4D model.  NOT patient data.
//
// Time reference: the 4D heart bundle defines "phase 0 = R wave" (manifest.phases.note).  All ECG times below are seconds relative to the R peak.
//   * 'percent' clock mode: the whole cycle (and therefore the ECG) scales with R-R (the data are R-R percentages).
//   * 'physio'  clock mode: PR / QRS are fixed in ms; the T wave ends 30 ms after the mechanical end-systole of the clock (tES), i.e. QT follows the assumed K*sqrt(RR) law.
// The electrical event is NOT assumed to be simultaneous with the mechanical one: QRS onset precedes the first ventricular motion, the T-wave end follows aortic closure.
// The relation to the model's valve events / LV volume is checked in tests/phase5.test.mjs (ecgVsMechanics).

const gauss = (t, c, s) => Math.exp(-0.5 * ((t - c) / s) ** 2);

/** Key times (s, relative to R) for a given R-R and the model's aortic-valve closure time `tAVC` (s after R, from the clock: clock.inv(valveEvents().aortic_close)).
 *  `k` = time scale for P/QRS (1 in physio mode, rr/0.8 in percent mode).  Assumption (educational, stated in the UI notes): the T wave ends ~20 ms after aortic closure. */
export function ecgTimes(rr, tAVC, mode = 'physio') {
  const k = mode === 'percent' ? rr / 0.8 : 1;
  const qOn = -0.030 * k, rEnd = 0.060 * k, pPeak = -0.150 * k, pOn = -0.190 * k, pOff = -0.100 * k;
  const tEnd = tAVC + 0.020 * k, tPeak = tAVC - 0.075 * k;
  return { rr, k, tAVC, pOn, pPeak, pOff, qOn, r: 0, sEnd: rEnd, tPeak, tEnd, prMs: Math.round((qOn - pOn) * 1000), qtMs: Math.round((tEnd - qOn) * 1000) };
}

/** ECG amplitude (mV, arbitrary educational scale) at time `t` after R, periodic in rr. */
export function ecgValue(t, T) {
  const rr = T.rr, k = T.k; let v = 0; const t0 = ((t % rr) + rr) % rr;           // periodic by construction
  for (let b = -1; b <= 1; b++) {
    const u = t0 - b * rr;
    v += 0.13 * gauss(u, T.pPeak, 0.022 * k)                       // P
       - 0.10 * gauss(u, -0.016 * k, 0.007 * k)                    // Q
       + 1.00 * gauss(u, 0.0, 0.0105 * k)                          // R
       - 0.22 * gauss(u, 0.024 * k, 0.010 * k)                     // S
       + 0.30 * gauss(u, T.tPeak, Math.max(0.022, (T.tEnd - T.tPeak) * 0.62));   // T (ends ~ tEnd)
  }
  return v;
}

/** Mechanical event phases (fractions of R-R) from the valve-opening curves of Structures: mitral closure / opening, aortic opening / closure (open crosses 0.5). */
export function valveEvents(structs, N = 600) {
  const ev = {};
  const cross = (valve, up) => { let best = null; for (let i = 0; i < N; i++) { const a = structs.openAt(valve, i / N), b = structs.openAt(valve, (i + 1) / N); if (up ? (a < 0.5 && b >= 0.5) : (a >= 0.5 && b < 0.5)) { best = (i + (0.5 - a) / (b - a || 1)) / N; if (best === null) continue; break; } } return best; };
  ev.mitral_open = cross('mitral', true); ev.mitral_close = cross('mitral', false); ev.aortic_open = cross('aortic', true); ev.aortic_close = cross('aortic', false);
  return ev;
}

/** LV cavity volume (mL, label 1) per source phase of the 4D volume, ED / ES phase indices.  (`vol` = Volume4D) */
export function lvVolumeCurve(vol) {
  const v = new Float64Array(vol.nphase), c = vol.h ** 3 / 1000;
  for (let p = 0; p < vol.nphase; p++) { let n = 0; const off = p * vol.stride; for (let q = 0; q < vol.stride; q++) { const l = vol.data[off + q]; if (l === 1 || l === 11) n++; } v[p] = n * c; }
  let ed = 0, es = 0; for (let p = 1; p < vol.nphase; p++) { if (v[p] > v[ed]) ed = p; if (v[p] < v[es]) es = p; }
  return { ml: Array.from(v), edPhase: ed, esPhase: es, edFrac: ed / vol.nphase, esFrac: es / vol.nphase };
}

/** Draw the scrolling-sweep strip: `nBeats` identical synthetic beats laid out on one time axis (width = nBeats*rr), a cursor at the current position, R-R ticks, valve event ticks. */
export function drawEcgStrip(ctx, W, H, st) {
  const { T, rr, tau, beatNo = 0, nBeats = 3, events = [], lang = 'ja', playing = true, hr = 75, modeNote = '' } = st; const span = rr * nBeats, X = (tt) => 6 + (W - 12) * tt / span, Y = (v) => H * 0.70 - v * H * 0.50;
  ctx.fillStyle = '#05100a'; ctx.fillRect(0, 0, W, H);
  ctx.lineWidth = 1; for (let s = 0; s <= span + 1e-6; s += 0.2) { ctx.strokeStyle = (Math.round(s * 5) % 5 === 0) ? '#1d4a2a' : '#0f2a18'; ctx.beginPath(); ctx.moveTo(X(s), 0); ctx.lineTo(X(s), H); ctx.stroke(); }
  ctx.strokeStyle = '#0f2a18'; for (let v = -0.5; v <= 1.01; v += 0.5) { ctx.beginPath(); ctx.moveTo(0, Y(v)); ctx.lineTo(W, Y(v)); ctx.stroke(); }
  // R-R boundaries
  ctx.setLineDash([3, 3]); ctx.strokeStyle = '#2e7a46'; for (let b = 0; b <= nBeats; b++) { ctx.beginPath(); ctx.moveTo(X(b * rr), 0); ctx.lineTo(X(b * rr), H); ctx.stroke(); } ctx.setLineDash([]);
  // waveform: a beat starts at its R peak; P of the NEXT beat is drawn at the end of the previous R-R (periodic)
  ctx.strokeStyle = '#4dff88'; ctx.lineWidth = 1.6; ctx.beginPath(); const n = Math.max(200, W);
  for (let i = 0; i <= n; i++) { const tt = span * i / n, v = ecgValue(tt % rr, T); if (i === 0) ctx.moveTo(X(tt), Y(v)); else ctx.lineTo(X(tt), Y(v)); } ctx.stroke();
  // valve events of the beat under the cursor (and the other beats, dimmer)
  ctx.font = '10px system-ui,sans-serif'; ctx.textBaseline = 'top';
  for (let b = 0; b < nBeats; b++) for (const e of events) { const x = X(b * rr + e.t); if (x < 0 || x > W) continue; ctx.strokeStyle = e.color; ctx.globalAlpha = b === beatNo % nBeats ? 1 : 0.35; ctx.beginPath(); ctx.moveTo(x, H - 16); ctx.lineTo(x, H - 4); ctx.stroke(); if (b === beatNo % nBeats) { ctx.fillStyle = e.color; ctx.fillText(e.label, x + 2, H - 15); } }
  ctx.globalAlpha = 1;
  // cursor / marker
  const cb = ((beatNo % nBeats) + nBeats) % nBeats, cx = X(cb * rr + tau); ctx.strokeStyle = playing ? '#ffd24d' : '#ff8a4d'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();
  ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.arc(cx, Y(ecgValue(tau % rr, T)), 3.5, 0, 6.2832); ctx.fill();
  ctx.fillStyle = '#9fe9b4'; ctx.textBaseline = 'top'; ctx.font = '11px system-ui,sans-serif';
  ctx.fillText(`${lang === 'ja' ? '合成心電図（教育用・実測データではありません）' : 'Synthetic ECG (educational; not patient data)'}  ${Math.round(hr)} bpm  R-R ${Math.round(rr * 1000)} ms  PR ${T.prMs} ms  QT ${T.qtMs} ms${modeNote ? '  ' + modeNote : ''}`, 8, 3);
  ctx.fillStyle = '#6fbf88'; ctx.textBaseline = 'bottom'; ctx.fillText(`${(span).toFixed(1)} s`, W - 38, H - 18);
}
