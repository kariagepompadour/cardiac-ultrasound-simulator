// Colour Doppler (schematic LV flow) tests.  Reference numbers were produced by the independent Python reference
// preprocess/flow_model/c9c_reproduce.py (Codex C9c) from the same bundle; the model here is a JS re-implementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadBundle } from './tools/node_bundle.mjs';
import { DopplerModel, JetFlowModel, overlapFraction, isOpenAt, wrapVelocity, dopplerColor, drawDoppler } from '../app/js/doppler.js';
import { sectorGeometry, makePose, v3, ScanConverter } from '../app/js/engine.js';

const flow = JSON.parse(fs.readFileSync(path.resolve('app/data/flow_model.json'), 'utf8'));
const { manifest, vol } = loadBundle();
// taper 0 = the C9c adopted candidate exactly (floor 500 mm^2 for the three sections nearest the annulus only)
const exact = new DopplerModel(vol, flow, { floorFlatBins: 3, floorTaperBins: 0 });

test('flow table is bound to this label bundle and has the documented shape', () => {
  assert.equal(flow.data_sha256, manifest.data_sha256);
  assert.equal(flow.n_phases, 30); assert.equal(flow.n_bins, 71);
  assert.ok(Math.abs(flow.sv_ml - 87.303) < 1e-3);
  assert.throws(() => new DopplerModel(vol, { ...flow, data_sha256: '0'.repeat(64) }), /data_sha256/);
  assert.throws(() => new DopplerModel(vol, { ...flow, n_phases: 29 }), /phases/);
});

test('valve gating follows the manifest events (MVO 43.33, MVC 0.83, AVO 4.83, AVC 38.33 % R-R)', () => {
  assert.equal(isOpenAt(0, 43.333, 0.833), true);           // phase 0 starts before MVC
  assert.equal(isOpenAt(3.33, 43.333, 0.833), false);        // p1
  assert.equal(isOpenAt(43.34, 43.333, 0.833), true);
  const mv = exact.mvOpen.map(Number).join(''), av = exact.avOpen.map(Number).join('');
  assert.equal(mv, '1' + '0'.repeat(12) + '1'.repeat(17));      // gate at the start of each phase interval: open before MVC (p0) and from MVO (p13)
  assert.equal(av, '00' + '1'.repeat(10) + '0'.repeat(18));     // AVO 4.83 % -> p2 ... AVC 38.33 % -> last open start p11
  for (let p = 0; p < 30; p++) assert.ok(!(exact.mvOpen[p] && exact.avOpen[p]));
});

test('velocities of the adopted candidate reproduce the independent Python reference (mean, label peak) at sample sections', () => {
  // [phase, bin, mean |v| over the (floored) section (cm/s), peak |v| inside the label (cm/s)]
  const ref = [[14, 0, 93.79455579, 117.25901083], [14, 1, 84.56368367, 100.62471959], [14, 2, 82.58579319, 99.04789520], [14, 3, 182.12289206, 227.06547800],
    [14, 10, 35.98812537, 44.44274101], [14, 40, 15.83030388, 18.58690339], [8, 0, 37.93333180, 49.05339443], [8, 5, 14.12747339, 17.26624017],
    [8, 30, 11.37100790, 13.34974926], [2, 2, 12.67965523, 14.92548611], [0, 1, 0, 0], [29, 2, 11.20331158, 13.45668201], [20, 3, 6.37809229, 8.12904925]];
  for (const [p, b, mean, peak] of ref) {
    const f = exact.field(p);
    assert.ok(Math.abs(f.meanAbs[b] - mean) < 1e-6 * Math.max(1, mean), `mean p${p} b${b}: ${f.meanAbs[b]} vs ${mean}`);
    // peak over the voxels of that section: recompute from the compact field
    let pk = 0; const { nx, ny, h } = vol, ax = exact.axis, bs = exact.base;
    for (let q = 0; q < f.n; q++) { const o = f.idx[q], i = o % nx, j = ((o / nx) | 0) % ny, k = (o / (nx * ny)) | 0;
      const s = (vol.ox + i * h - bs[0]) * ax[0] + (vol.oy + j * h - bs[1]) * ax[1] + (vol.oz + k * h - bs[2]) * ax[2];
      if (Math.floor(s / h) === b) pk = Math.max(pk, Math.abs(f.v[q])); }
    assert.ok(Math.abs(pk - peak) < 1e-4 * Math.max(1, peak), `peak p${p} b${b}: ${pk} vs ${peak}`);
  }
});

test('continuity: label flux + virtual-area flux equals the table flow in every open section and phase; closed valve => no velocity', () => {
  let worst = 0, checked = 0;
  for (let p = 0; p < 30; p++) {
    const f = exact.field(p), nb = flow.n_bins, flux = new Float64Array(nb), { nx, ny, h } = vol, ax = exact.axis, bs = exact.base;
    for (let q = 0; q < f.n; q++) { const o = f.idx[q], i = o % nx, j = ((o / nx) | 0) % ny, k = (o / (nx * ny)) | 0;
      const s = (vol.ox + i * h - bs[0]) * ax[0] + (vol.oy + j * h - bs[1]) * ax[1] + (vol.oz + k * h - bs[2]) * ax[2]; flux[Math.floor(s / h)] += f.v[q] * h * h * h / h / 100; }
    for (let b = 0; b < nb; b++) {
      const q = flow.q_mv[p][b] - flow.q_av[p][b], open = q >= 0 ? exact.mvOpen[p] : exact.avOpen[p];
      const qmean = q * 100 / (f.area[b] + f.virtual[b]), total = flux[b] + qmean * f.virtual[b] / 100;
      if (!open) { assert.equal(flux[b], 0); continue; }
      worst = Math.max(worst, Math.abs(total - q)); checked++;
    }
  }
  assert.ok(checked > 1000); assert.ok(worst < 1e-3, `max flux residual ${worst} mL/s`);
});

test('no velocity is drawn outside the LV labels; every field voxel is label 1 or 11', () => {
  for (const p of [3, 14, 22]) { const f = exact.field(p); for (let q = 0; q < f.n; q += 7) { const l = vol.data[p * vol.stride + f.idx[q]]; assert.ok(l === 1 || l === 11); } }
});

test('tapered floor (default) keeps near-annulus speeds within a plausible range and never raises speed', () => {
  const taper = new DopplerModel(vol, flow);                 // default: floor 500 mm^2 for bins 0-4, tapered to 0 over the next 8 bins
  let maxExact = 0, maxTaper = 0;
  for (let p = 0; p < 30; p++) for (const [a, m] of [[exact, 'e'], [taper, 't']]) { const x = a.field(p).peak; if (m === 'e') maxExact = Math.max(maxExact, x); else maxTaper = Math.max(maxTaper, x); }
  assert.ok(maxTaper <= maxExact + 1e-6, `${maxTaper} > ${maxExact}`);
  assert.ok(taper.floorAt(0) === 500 && taper.floorAt(4) === 500 && taper.floorAt(5) < 500 && taper.floorAt(12) > 0 && taper.floorAt(13) === 0);
  assert.ok(maxTaper < 145, `label peak ${maxTaper} cm/s`);       // exact C9c candidate: 251 cm/s 3-5 mm from the annulus
});

test('wrap / colour: Nyquist aliasing, baseline shift, BART, gain floor', () => {
  assert.equal(wrapVelocity(30, 50), 30); assert.equal(wrapVelocity(70, 50), -30); assert.equal(wrapVelocity(-70, 50), 30);
  assert.equal(wrapVelocity(30, 50, 25), 30);                        // inside [s-N, s+N) = [-25, 75): unchanged
  assert.equal(wrapVelocity(-30, 50, 25), 70);                       // below the shifted window: wraps up by 2N
  assert.ok(wrapVelocity(80, 50, 25) >= -25 && wrapVelocity(80, 50, 25) < 75);
  const red = dopplerColor(40, { nyquist: 60 }), blue = dopplerColor(-40, { nyquist: 60 });
  assert.ok(red[0] > red[2] && red[0] > blue[0]); assert.ok(blue[2] > blue[0]);
  assert.equal(dopplerColor(1.5, { nyquist: 60 }), null);                   // below the 2 cm/s floor
  assert.notEqual(dopplerColor(1.5, { nyquist: 60, gainDb: 6 }), null);     // +6 dB lifts it
  assert.equal(dopplerColor(1.5, { nyquist: 60, gainDb: -6 }), null);
  const al = dopplerColor(70, { nyquist: 60 });                              // 70 > Nyquist -> wraps to -50 -> blue (aliasing)
  assert.ok(al[2] > al[0]);
});

test('line-of-sight sign: from the apex diastolic inflow is toward the probe (red), systolic outflow away (blue); flipped probe flips the sign', () => {
  const g = sectorGeometry({ depth: 150, halfDeg: 30, nLines: 64, ds: 1.0 });
  const ax = exact.axis, apex = flow.axis.apex_ras_mm;
  const pose = makePose(v3.add(apex, v3.mul(ax, 10)), (() => { const t = Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]; return v3.cross(ax, t); })(), v3.mul(ax, -1));   // behind the apex, looking toward the base
  const dia = exact.scan(14, pose, g), sys = exact.scan(8, pose, g);
  const stat = (a) => { let pos = 0, neg = 0; for (const x of a) { if (x > 0) pos++; else if (x < 0) neg++; } return { pos, neg }; };
  const d = stat(dia), s = stat(sys);
  assert.ok(d.pos > 200 && d.neg === 0, JSON.stringify(d)); assert.ok(s.neg > 200 && s.pos === 0, JSON.stringify(s));
  const flip = makePose(v3.add(flow.axis.base_ras_mm, v3.mul(ax, -40)), pose.e1, ax);                                                                    // from the atrial side, looking toward the apex
  const d2 = stat(exact.scan(14, flip, g)); assert.ok(d2.neg > 200 && d2.pos === 0, JSON.stringify(d2));
});

test('drawDoppler paints colour only where velocity exists and keeps bright tissue pixels', () => {
  const g = sectorGeometry({ depth: 150, halfDeg: 30, nLines: 64, ds: 1.0 }), conv = new ScanConverter(200, 160, g);
  const los = new Float32Array(g.nLines * g.nS).fill(0); for (let i = 0; i < 50; i++) los[10 * g.nS + 60 + i] = 40;
  const out = new Uint8ClampedArray(200 * 160 * 4).fill(30); for (let i = 3; i < out.length; i += 4) out[i] = 255;
  const n = drawDoppler(conv, los, g, out, { nyquist: 60 }); assert.ok(n > 0);
  const bright = new Uint8ClampedArray(200 * 160 * 4).fill(200); assert.equal(drawDoppler(conv, los, g, bright, { nyquist: 60 }), 0);
  assert.equal(drawDoppler(conv, new Float32Array(g.nLines * g.nS), g, new Uint8ClampedArray(200 * 160 * 4), { nyquist: 60 }), 0);
});

// ---------------------------------------------------------------- jet model (the one the app uses)
const jet = new JetFlowModel(vol, flow);

test('jet model: blood labels only - papillary muscle (11) belongs to the LV volume but never carries a jet velocity', () => {
  for (const p of [13, 14, 15, 17, 28]) { const f = jet.field(p); for (let q = 0; q < f.n; q++) assert.notEqual(vol.data[p * vol.stride + f.idx[q]], 11); }
});

test('jet model: diastolic inflow only - no colour in systole / isovolumic phases, both jets present in early filling', () => {
  assert.equal(jet.field(1).peak, 0, 'jet part: nothing in phase 1');                      // phase 1 (3.3-6.7 %) holds only the fading recirculation (weight 0 from AVO 4.8 %)
  for (let p = 2; p <= 12; p++) assert.equal(jet.field(p).n, 0, `phase ${p}`);          // AVO .. MVO 43.3 %: nothing drawn (no systolic outflow colour)
  const f = jet.field(15); assert.ok(f.n > 10000);
  const ids = new Set(f.jet); assert.ok(ids.has(1) && ids.has(2));
  for (let q = 0; q < f.n; q += 11) { const l = vol.data[15 * vol.stride + f.idx[q]]; assert.ok(f.jet[q] === 1 ? l === 1 : l === 2, `voxel label ${l} for jet ${f.jet[q]}`); }
});

test('jet model: orifice speed = flow / effective area; the radial profile integrates to the orifice flow (flux conserved until the front)', () => {
  for (const [j, p] of [[0, 14], [0, 28], [1, 15], [1, 28]]) {
    const st = jet.jetState(j, p), J = jet.jets[j]; assert.ok(st.active);
    assert.ok(Math.abs(st.U0 - J.q[p] * 100 / J.a0) < 1e-9);
    for (const [s, tol] of [[0, 0.02], [0.3 * st.L, 0.15]]) {                              // the rounded front trims the jet edges, so the flux only falls gradually toward the front
      let flux = 0; const dr = 0.05; for (let r = dr / 2; r < 80; r += dr) flux += jet.profile(j, p, s, r) * 2 * Math.PI * r * dr;       // cm/s * mm^2
      const q = flux / 100;                                                                 // mL/s
      assert.ok(Math.abs(q - J.q[p]) < tol * J.q[p], `jet ${j} p${p} s=${s}: ${q} vs ${J.q[p]}`);
    }
  }
});

test('jet model: peak speeds are plausible (< 100 cm/s) and the front length follows recent inflow (E jet longer than the atrial-kick jet, never past the ventricle)', () => {
  let pk = 0; for (let p = 0; p < 30; p++) pk = Math.max(pk, jet.field(p).peak);
  assert.ok(pk > 60 && pk < 100, `peak ${pk}`);
  const L = (p) => jet.jetState(0, p).L;
  assert.ok(L(14) < L(15) && L(15) < L(16), 'jet front advances during early filling');
  assert.ok(L(28) < 0.6 * L(17), `atrial-kick jet (${L(28)}) shorter than the E jet (${L(17)})`);
  for (let p = 0; p < 30; p++) for (let j = 0; j < 2; j++) assert.ok(jet.jetState(j, p).L <= jet.jets[j].lenMax + 1e-9);
});

test('jet model: line of sight from the apex is toward the probe (red) for both jets; the tricuspid jet has its own axis', () => {
  const g = sectorGeometry({ depth: 160, halfDeg: 45, nLines: 96, ds: 1.0 }), V = manifest.views.A4C, pose = makePose(V.p, V.e1, V.d);
  const los = jet.scan(15, pose, g); let pos = 0, neg = 0; for (const x of los) { if (x > 0) pos++; else if (x < 0) neg++; }
  assert.ok(pos > 100 && neg < 0.05 * pos, `A4C diastole pos ${pos} neg ${neg}`);
  assert.ok(jet.jets[0].axes[15].some((x, i) => Math.abs(x - jet.jets[1].axes[15][i]) > 0.02), 'mitral and tricuspid axes differ');
  const sys = jet.scan(6, pose, g); assert.ok(sys.every((x) => x === 0), 'systole: no colour');
});

test('overlapFraction / flow-table events: tricuspid table is nonzero only in the TV open window', () => {
  const ev = flow.tricuspid.events_pct_rr; assert.ok(ev.TVO > ev.TVC);
  flow.tricuspid.q_tv.forEach((q, p) => { const f = overlapFraction(p * 100 / 30, (p + 1) * 100 / 30, ev.TVO, ev.TVC); if (f === 0) assert.equal(q, 0); });
  const dt = flow.reference_rr_s / 30; let vin = 0; flow.tricuspid.q_tv.forEach((q, p) => { vin += q * dt * overlapFraction(p * 100 / 30, (p + 1) * 100 / 30, ev.TVO, ev.TVC); });
  const rv = flow.tricuspid.rv_volume_ml; let inc = 0; for (let p = 0; p < 30; p++) inc += Math.max(0, rv[(p + 1) % 30] - rv[p]);
  assert.ok(Math.abs(vin - inc) < 0.01, `${vin} vs ${inc}`);                           // the whole RV volume increase passes the tricuspid valve
});

// ---------------------------------------------------------------- review follow-ups (ChatGPT review, 2026-12-01)
test('valve gates follow the CONTINUOUS phase: a valve is shown only after its opening time (MVO 43.33 %, TVO 44.83 %) and not after closing', () => {
  assert.deepEqual(jet.gatesAt(41.67), [false, false]);                     // frame p13 would be picked by rounding, but the valve is still closed
  assert.deepEqual(jet.gatesAt(44.0), [true, false]);
  assert.deepEqual(jet.gatesAt(45.0), [true, true]);
  assert.deepEqual(jet.gatesAt(1.5), [false, true]);                         // mitral closed at 0.83 %, tricuspid at 2.33 %
  assert.deepEqual(jet.gatesAt(3.0), [false, false]);
  const g = sectorGeometry({ depth: 160, halfDeg: 45, nLines: 96, ds: 1.0 }), V = manifest.views.A4C, pose = makePose(V.p, V.e1, V.d), cnt = (a) => a.reduce((n, x) => n + (x !== 0), 0);
  assert.equal(cnt(jet.scan(13, pose, g, null, [false, false])), 0);
  const both = cnt(jet.scan(13, pose, g, null, [true, true])), mv = cnt(jet.scan(13, pose, g, null, [true, false])), tv = cnt(jet.scan(13, pose, g, null, [false, true]));
  assert.ok(tv > 0 && mv > 0 && both === mv + tv, `p13 (partly open tricuspid): both ${both} mv ${mv} tv ${tv}`);
});

test('partly open interval: the tricuspid flow of interval p13 (valve opens at 44.83 %) is shown and feeds the jet front of the next interval', () => {
  const T = jet.jets[1]; assert.ok(T.frac[13] > 0.5 && T.frac[13] < 0.6, `open fraction ${T.frac[13]}`);
  assert.ok(jet.jetState(1, 13).active && Math.abs(jet.jetState(1, 13).U0 - 319.34 * 100 / 800) < 0.1);
  assert.ok(T.vcum[13] > 0 && T.vcum[14] > T.vcum[13], 'front accumulates from the first partly open interval');
  // open interval volume enters the front: V_eff after p13 = Q*tau*(1-exp(-h/tau))
  const h = (flow.reference_rr_s / 30) * T.frac[13], q = T.q[13], tau = jet.cfg.tauS, mid = q * tau * (1 - Math.exp(-0.5 * h / tau));
  assert.ok(Math.abs(T.vcum[13] - mid) < 1e-9);
});

test('acoustic shadow: the same velocity gives colour in a good window and none (or a dimmer colour) when the transmission is low', () => {
  assert.notEqual(dopplerColor(40, { nyquist: 60, strength: 1 }), null);
  assert.equal(dopplerColor(40, { nyquist: 60, strength: 0.02 }), null);
  const lit = dopplerColor(40, { nyquist: 60, strength: 1 }), dim = dopplerColor(40, { nyquist: 60, strength: 0.6 });
  assert.ok(dim[0] < lit[0]);
  const g = sectorGeometry({ depth: 150, halfDeg: 30, nLines: 64, ds: 1.0 }), conv = new ScanConverter(200, 160, g);
  const los = new Float32Array(g.nLines * g.nS).fill(0); for (let i = 0; i < 50; i++) los[10 * g.nS + 60 + i] = 40;
  const mk = () => { const o = new Uint8ClampedArray(200 * 160 * 4).fill(30); for (let i = 3; i < o.length; i += 4) o[i] = 255; return o; };
  const lit2 = drawDoppler(conv, los, g, mk(), { nyquist: 60, strength: new Float32Array(los.length).fill(1) });
  const shadow = drawDoppler(conv, los, g, mk(), { nyquist: 60, strength: new Float32Array(los.length).fill(0.01) });
  assert.ok(lit2 > 0 && shadow === 0);
});

test('colour bar and image share one velocity->colour mapping: low speeds are darker than high ones at the same gain', () => {
  const lo = dopplerColor(10, { nyquist: 60, gainDb: 0 }), hi = dopplerColor(55, { nyquist: 60, gainDb: 0 });
  assert.ok(hi[0] > lo[0] + 60, `${lo} vs ${hi}`);
  assert.equal(dopplerColor(0.06, { nyquist: 60, gainDb: 0 }), null);          // not forced to full intensity as with a fixed +60 dB bar
});

test('displayed jet field does NOT conserve flux (clipped to the cavity / front / floor): only the analytic profile does - documented, measured here', () => {
  const f = jet.field(14), { nx, ny, h } = vol, a = jet.jets[0].axes[14], c = jet.jets[0].centroid[14], o = [c[0] + a[0] * jet.cfg.originMm, c[1] + a[1] * jet.cfg.originMm, c[2] + a[2] * jet.cfg.originMm];
  let flux = 0; for (let q = 0; q < f.n; q++) { if (f.jet[q] !== 1) continue; const k = f.idx[q], i = k % nx, j = ((k / nx) | 0) % ny, z = (k / (nx * ny)) | 0;
    const s = (vol.ox + i * h - o[0]) * a[0] + (vol.oy + j * h - o[1]) * a[1] + (vol.oz + z * h - o[2]) * a[2]; if (s >= 0 && s < 1) flux += f.v[q]; }
  const q = flux * h * h / 100;                                                        // cm/s * mm^2 -> mL/s through the 1 mm slab
  assert.ok(q > 0.3 * jet.jets[0].q[14] && q < 0.9 * jet.jets[0].q[14], `displayed flux through the first mm: ${q.toFixed(0)} of ${jet.jets[0].q[14].toFixed(0)} mL/s`);
});

// ---------------------------------------------------------------- schematic ventricular recirculation (mitral, E wave)
const vt0 = jet.vortex, axisOf = (p) => { const J = jet.jets[0], a = J.axes[p], c = J.centroid[p], o = c.map((x, i) => x + a[i] * jet.cfg.originMm); return { a, o }; };

test('recirculation history: lags the mitral flow, is periodic-steady, and is absent in ejection', () => {
  const J = jet.jets[0], G = vt0.G, argmax = (a) => a.reduce((m, x, i) => (x > a[m] ? i : m), 0);
  const pq = argmax(J.q.map((x, p) => (J.frac[p] > 1e-9 ? x : 0))), pg = argmax(G);
  assert.ok(pg > pq, `circulation peak (phase ${pg}) must come after the E-wave flow peak (phase ${pq})`);
  assert.ok(vt0.arrival[13] < 0.1 && vt0.arrival[pq] > 0.5, 'starts only once the jet front has reached the vortex region');
  assert.ok(G[13] < 0.5 * G[pg], `early inflow: ${G[13]} vs ${G[pg]}`);
  for (let p = 2; p <= 12; p++) assert.equal(jet.vortexAt(p), null, `ejection phase ${p}`);
  assert.equal(jet.vortexWeight(20), 0); assert.equal(jet.vortexWeight(46), 1); assert.equal(jet.vortexWeight(0.5), 1);
  const w = jet.vortexWeight(3); assert.ok(w > 0 && w < 1);
  assert.equal(jet.vortexWeight(6), 0);
});

test('recirculation is a closed stream function: planar flux cancels analytically; never enters the valve plane; no flux through z<=0', () => {
  const vt = jet.vortexAt(15); assert.ok(vt && vt.A > 0);
  for (const z of [5, 15, 25, 35]) { let net = 0, abs = 0; for (let r = 0.05; r < 150; r += 0.1) { const u = jet.vortexVel(vt, z, r), f = u[0] * r * 0.1; net += f; abs += Math.abs(f); } assert.ok(Math.abs(net) < 1e-3 * abs, `z=${z}: net ${net} abs ${abs}`); }
  assert.equal(jet.vortexVel(vt, 0, 10), null); assert.equal(jet.vortexVel(vt, -3, 10), null); assert.equal(jet.vortexVel(vt, vt.lc + 1, 10), null);
  const f = jet.field(15), { a, o } = axisOf(15), { nx, ny, h, ox, oy, oz } = vol; let minS = 1e9, outside = 0;
  for (let q = 0; q < f.n; q++) { if (!f.vv[3 * q] && !f.vv[3 * q + 1] && !f.vv[3 * q + 2]) continue; const k = f.idx[q], i = k % nx, j = ((k / nx) | 0) % ny, z = (k / (nx * ny)) | 0, l = vol.data[15 * vol.stride + k];
    const s = (ox + i * h - o[0]) * a[0] + (oy + j * h - o[1]) * a[1] + (oz + z * h - o[2]) * a[2]; minS = Math.min(minS, s); if (l !== 1) outside++; }
  assert.ok(minS > 0, `smallest axial distance ${minS}`); assert.equal(outside, 0, 'recirculation only in LV blood (label 1): never LA / RV / myocardium');
});

test('recirculation on the real label mask: planar flux residual is measured and bounded (reported, not tuned)', () => {
  const { nx, ny, h, ox, oy, oz } = vol, J = jet.jets[0], qpk = Math.max(...J.q.map((x, p) => (J.frac[p] > 1e-9 ? x : 0))); let worst = { r: 0 };
  for (const p of [14, 15, 16, 17]) { const f = jet.field(p), { a, o } = axisOf(p), fl = new Map();
    for (let q = 0; q < f.n; q++) { const k = f.idx[q], i = k % nx, j = ((k / nx) | 0) % ny, z = (k / (nx * ny)) | 0, s = (ox + i * h - o[0]) * a[0] + (oy + j * h - o[1]) * a[1] + (oz + z * h - o[2]) * a[2], b = Math.round(s / 8);
      if (b < 1) continue; fl.set(b, (fl.get(b) || 0) + (f.vv[3 * q] * a[0] + f.vv[3 * q + 1] * a[1] + f.vv[3 * q + 2] * a[2]) * h * h / 100 / 8 * 1); }
    for (const [b, x] of fl) if (Math.abs(x) > worst.r) worst = { r: Math.abs(x), p, z: b * 8 }; }
  console.log(`recirculation worst planar residual ${worst.r.toFixed(1)} mL/s (phase ${worst.p}, z ${worst.z} mm) = ${(100 * worst.r / qpk).toFixed(1)} % of peak mitral flow ${qpk.toFixed(0)} mL/s`);
  assert.ok(worst.r < 0.5 * qpk, 'residual must stay a minor fraction of the E-wave flow');
});

test('recirculation gives opposite-sign beam velocities below the Nyquist limit (not aliasing), is repeatable across phase jumps, and is off when its weight is 0', () => {
  const g = sectorGeometry({ depth: 160, halfDeg: 45, nLines: 96, ds: 1.0 }), V = manifest.views.A4C, pose = makePose(V.p, V.e1, V.d), none = [false, false];
  const on = jet.scan(16, pose, g, null, none, 1), off = jet.scan(16, pose, g, null, none, 0);
  assert.ok(off.every((x) => x === 0), 'weight 0: nothing'); let pos = 0, neg = 0, mx = 0; for (const x of on) { if (x > 0) pos++; else if (x < 0) neg++; mx = Math.max(mx, Math.abs(x)); }
  assert.ok(pos > 150 && neg > 150, `both directions expected: +${pos} -${neg}`); assert.ok(mx < 60, `largest beam speed ${mx.toFixed(1)} cm/s must be below a 60 cm/s Nyquist: no wrap needed`);
  const before = jet.scan(15, pose, g, null, [true, true], 1); jet.scan(17, pose, g, null, [true, true], 1); const again = jet.scan(15, pose, g, null, [true, true], 1);
  assert.deepEqual(Array.from(again), Array.from(before));                       // jumping around phases gives identical results
});

test('vortex does not change the jet: orifice flow table, jet gates and jet-only scan are identical with the recirculation on or off', () => {
  const g = sectorGeometry({ depth: 160, halfDeg: 45, nLines: 96, ds: 1.0 }), V = manifest.views.A4C, pose = makePose(V.p, V.e1, V.d);
  for (const p of [14, 16, 6]) { const a = jet.scan(p, pose, g, null, [true, true], 0); assert.ok(a.some((x) => x !== 0) === (p !== 6), `phase ${p}`); }
  for (const p of [14, 15, 16, 17]) { const f = jet.field(p); for (let q = 0; q < f.n; q++) if (f.v[q] > 0) assert.ok(f.jet[q] >= 1); }
  assert.equal(jet.jets[0].q[15], flow.q_mv[15][0]);
});

test('mitral regurgitation (schematic): off by default; systolic jet only into the left atrium (label 3); extent grows mild < moderate < severe; diastole has none', () => {
  const m = new JetFlowModel(vol, flow); assert.equal(m.mrLevel, 0); assert.equal(m.jets.length, 2); assert.equal(m.gatesAt(20).length, 2);
  const cnt = (mm, p) => { const f = mm.field(p); let k = 0; for (let q = 0; q < f.n; q++) if (f.jet[q] === 3) k++; return k; };
  assert.equal(cnt(m, 6), 0);
  const c = [];
  for (const lv of [1, 2, 3]) { m.setMR(lv); assert.equal(m.jets.length, 3); c.push(cnt(m, 6)); assert.equal(cnt(m, 20), 0, 'no regurgitation in diastole'); assert.deepEqual(m.gatesAt(20), [false, false, true]); assert.deepEqual(m.gatesAt(60), [true, true, false]);
    const f = m.field(6), lab = vol.data; for (let q = 0; q < f.n; q++) if (f.jet[q] === 3) assert.equal(lab[6 * vol.stride + f.idx[q]], 3, 'regurgitant voxels are atrial blood'); }
  assert.ok(c[0] > 100 && c[0] < c[1] && c[1] < c[2], `extent ${c}`);
  m.setMR(0); assert.equal(m.jets.length, 2); assert.equal(cnt(m, 6), 0);
});

test('mitral regurgitation does not change the mitral inflow jet or the tricuspid jet', () => {
  const m = new JetFlowModel(vol, flow), g = sectorGeometry({ depth: 160, halfDeg: 45, nLines: 96, ds: 1.0 }), V = manifest.views.A4C, pose = makePose(V.p, V.e1, V.d);
  const base = Array.from(m.scan(16, pose, g, null, [true, true], 0)); m.setMR(3);
  assert.deepEqual(Array.from(m.scan(16, pose, g, null, [true, true, false], 0)), base);
  const sys = m.scan(6, pose, g, null, [false, false, true], 0); assert.ok(sys.some((x) => x !== 0), 'systolic regurgitant signal');
});
