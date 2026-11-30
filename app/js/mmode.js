// Phase 5: M-mode generated from the CURRENT probe pose and the selected scan line (never a stored picture).
//
// One R-R of columns is rendered from the live engine (the same scene, pose, thorax, speckle and valve model as the B-mode) at fixed TIME steps
// t_j = (j + 0.5) / N * R-R  ->  cycle phase = clock.fwd(t_j).  The display lays several identical beats on a time axis shared with the ECG strip, so the time axis is
// exact whatever the display frame rate; frame drops only delay the progressive build, never change what a column means.
// The 4D labels exist at 30 phases per cycle, so the tissue is stepped between those phases (N columns map to <= 30 distinct label frames); valve leaflets / chordae use the continuous phase.
import { ScanEngine, phaseIndex, sectorGeometry } from './engine.js';

export class MMode {
  constructor(vol, speckle) { this.engine = new ScanEngine(vol, speckle); this.vol = vol; this.key = ''; this.N = 0; this.nS = 0; this.env = null; this.unk = null; this.lab = null; this.done = 0; this.depth = 0; this.ds = 0; this.rr = 1; }
  /** 5 lines, spaced like the B-mode lines, centred on the selected angle.  The beam is rotated into the line direction (pose) so that the geometry stays symmetric
   *  (the thin-structure rasteriser assumes lines at -half..+half about the beam axis). */
  static lineSetup(pose, g, angDeg) {
    const a = angDeg * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a), d = pose.d, e = pose.e1;
    const d1 = [d[0] * c + e[0] * sn, d[1] * c + e[1] * sn, d[2] * c + e[2] * sn], e1 = [-d[0] * sn + e[0] * c, -d[1] * sn + e[1] * c, -d[2] * sn + e[2] * c];
    const dth = 2 * g.halfDeg / (g.nLines - 1); return { pose: { p: pose.p, d: d1, e1, n: pose.n }, g1: sectorGeometry({ depth: g.depth, halfDeg: 2 * dth, nLines: 5, ds: g.ds }) };
  }
  static keyOf(pose, g, angDeg, clock, opts) { const r = (a) => a.map((v) => v.toFixed(2)).join(','); return [r(pose.p), r(pose.d), r(pose.e1), g.depth, g.ds, g.halfDeg, angDeg.toFixed(2), clock.hr.toFixed(1), clock.mode, opts.thorax ? 1 : 0, opts.speckle ? 1 : 0, opts.bg === false ? 0 : 1].join('|'); }
  /** (re)start a build when the key changed; returns true if a new build started */
  ensure(pose, g, angDeg, clock, opts, N = 300) {
    const key = MMode.keyOf(pose, g, angDeg, clock, opts); if (key === this.key) return false;
    this.key = key; this.N = N; const L = MMode.lineSetup(pose, g, angDeg); this.g1 = L.g1; this.nS = g.nS; this.ds = g.ds; this.depth = g.depth; this.rr = clock.rr; this.done = 0;
    this.env = new Float32Array(N * this.nS); this.unk = new Uint8Array(N * this.nS); this.lab = new Uint8Array(N * this.nS);
    this.pose = L.pose; this.clock = { hr: clock.hr, mode: clock.mode, fwd: (t) => clock.fwd(t, this.rr) }; this.opts = { ...opts }; this.structs = opts.structs; return true;
  }
  /** build up to `n` more columns; returns progress 0..1 */
  step(n = 12) {
    const end = Math.min(this.N, this.done + n), nS = this.nS, c = 2 * nS;
    for (; this.done < end; this.done++) {
      const j = this.done, phi = this.clock.fwd((j + 0.5) / this.N * this.rr), idx = phaseIndex(phi, this.vol.nphase);
      if (this.structs) this.structs.update(phi);
      const sc = this.engine.render(idx, this.pose, this.g1, { speckle: this.opts.speckle, bg: this.opts.bg, structs: this.structs, thorax: this.opts.thorax });
      this.env.set(sc.env.subarray(c, c + nS), j * nS); this.unk.set(sc.unk.subarray(c, c + nS), j * nS); this.lab.set(sc.lab.subarray(c, c + nS), j * nS);
    }
    return this.done / this.N;
  }
  get complete() { return this.done >= this.N && this.N > 0; }
}

/** Draw the M-mode strip: x = time (nBeats beats of R-R, same axis as the ECG strip), y = depth (mm).  `cursorT` = seconds within the beat under the cursor (or null). */
export function drawMMode(ctx, W, H, mm, { nBeats = 3, gainDb = -4, dr = 48, beatNo = 0, tau = null, lang = 'ja', depthShow = null } = {}) {
  const img = ctx.createImageData(W, H), d = img.data, lut = new Uint8Array(1024);
  for (let i = 0; i < 1024; i++) { const e = i / 512, db = 20 * Math.log10(e + 1e-5) + gainDb; lut[i] = Math.max(0, Math.min(255, Math.round(255 * (db + dr) / dr))); }
  const padL = 6, plotW = W - 12, span = mm.rr * nBeats, dep = depthShow || mm.depth;
  for (let y = 0; y < H; y++) {
    const r = (y + 0.5) / H * dep, si = Math.round(r / mm.ds - 1);
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4; let g8 = 8, rr_ = 8, bb = 8;
      if (x >= padL && x < padL + plotW && si >= 0 && si < mm.nS) {
        const tt = (x - padL) / plotW * span, b = Math.floor(tt / mm.rr), j = Math.min(mm.N - 1, Math.floor((tt - b * mm.rr) / mm.rr * mm.N));
        if (j < mm.done) { const k = j * mm.nS + si; if (mm.unk[k]) { const st = ((x + y) >> 2) & 1; rr_ = st ? 40 : 18; g8 = st ? 70 : 30; bb = st ? 120 : 62; } else { g8 = lut[Math.min(1023, (mm.env[k] * 512) | 0)]; rr_ = bb = g8; } }
      }
      d[o] = rr_; d[o + 1] = g8; d[o + 2] = bb; d[o + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.font = '10px system-ui,sans-serif'; ctx.textBaseline = 'middle'; ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.fillStyle = '#cfe'; for (let m = 0; m <= dep; m += 20) { const y = m / dep * H; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(7, y); ctx.stroke(); if (m > 0) ctx.fillText(`${m}`, 9, Math.min(H - 6, y)); }
  ctx.fillText('mm', 9, 8);
  ctx.strokeStyle = 'rgba(80,200,120,.55)'; ctx.setLineDash([3, 3]); for (let b = 0; b <= nBeats; b++) { const x = padL + plotW * b / nBeats; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); } ctx.setLineDash([]);
  if (!mm.complete) { ctx.fillStyle = '#ffd24d'; ctx.textBaseline = 'bottom'; ctx.fillText(`${lang === 'ja' ? '生成中' : 'building'} ${Math.round(100 * mm.done / mm.N)}%`, W - 80, H - 4); }
}

/** Overlay (cheap, every frame): time cursor on the M-mode strip, same x mapping as the ECG strip. */
export function drawMMCursor(ctx, W, H, rr, { nBeats = 3, beatNo = 0, tau = 0, playing = true } = {}) {
  ctx.clearRect(0, 0, W, H); const padL = 6, plotW = W - 12, cx = padL + plotW * ((((beatNo % nBeats) + nBeats) % nBeats) * rr + tau) / (rr * nBeats);
  ctx.strokeStyle = playing ? '#ffd24d' : '#ff8a4d'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(cx, 0); ctx.lineTo(cx, H); ctx.stroke();
}
