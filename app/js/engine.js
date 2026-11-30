// Cardiac ultrasound simulator - core engine (pure JS, no DOM; runs in the browser and in Node tests).
// Coordinates: RAS millimetres (+x patient Right, +y Anterior, +z Superior), same as the data bundle.
// Probe pose: p = sector apex (probe face), e1 = image-right (lateral) axis, d = beam (image-down) axis.

export const LABEL_NAMES = {
  0: ['background', '背景(非解剖)'], 1: ['LV cavity', '左室内腔'], 2: ['RV cavity', '右室内腔'],
  3: ['LA', '左房'], 4: ['RA', '右房'], 5: ['LV myocardium', '左室心筋'], 6: ['heart wall/other', '心壁・その他'],
  7: ['Aorta', '大動脈'], 8: ['Pulm. artery', '肺動脈'], 9: ['RCA', '右冠動脈'], 10: ['LCA', '左冠動脈'],
  11: ['Papillary muscle (suppl.)', '乳頭筋(補完)'],
  12: ['Mitral anterior leaflet', '僧帽弁前尖'], 13: ['Aortic cusps', '大動脈弁尖'], 14: ['Tricuspid anterior leaflet', '三尖弁前尖'], 15: ['Pulmonic cusps', '肺動脈弁尖'], 16: ['Chordae', '腱索'],
  17: ['Mitral posterior leaflet', '僧帽弁後尖'], 18: ['Tricuspid septal leaflet', '三尖弁中隔尖'], 19: ['Tricuspid posterior leaflet', '三尖弁後尖'],
  20: ['Skin', '皮膚'], 21: ['Subcutaneous fat', '皮下脂肪'], 22: ['Chest-wall muscle', '胸壁筋'], 23: ['Rib', '肋骨'], 24: ['Costal cartilage', '肋軟骨'], 25: ['Sternum', '胸骨'],
  26: ['Lung', '肺'], 27: ['Liver', '肝臓'], 28: ['Diaphragm', '横隔膜'], 29: ['IVC', '下大静脈'], 30: ['Aorta (outside heart)', '大動脈(心臓外)'], 31: ['Spine', '脊椎'],
  32: ['Mediastinal / pericardial tissue', '縦隔・心周囲組織'], 33: ['Abdominal soft tissue', '腹部軟部組織'],
};
export const LABEL_RGB = [
  [40, 40, 44], [214, 39, 40], [31, 119, 180], [255, 152, 150], [174, 199, 232], [140, 86, 75],
  [255, 215, 0], [44, 160, 44], [148, 103, 189], [255, 127, 14], [23, 190, 207],
  [196, 120, 90],                                                                     // 11 papillary muscle
  [255, 255, 255], [0, 229, 255], [255, 167, 38], [206, 147, 216], [255, 235, 120],   // 12-16 thin structures (valves, chordae)
  [150, 200, 255], [255, 112, 67], [255, 204, 128],                                   // 17-19 mitral post., tricuspid septal / posterior
  [224, 176, 144], [245, 230, 168], [160, 80, 80], [255, 255, 255], [200, 200, 255], [235, 235, 235], // 20-25 skin fat muscle rib cartilage sternum
  [58, 106, 138], [138, 90, 42], [255, 210, 77], [48, 96, 255], [255, 48, 48], [192, 192, 192], [85, 85, 85], [106, 74, 74], // 26-33 lung liver diaphragm IVC aorta spine media abdomen
];

import { rasterThin } from './thin.js';

// ---------------------------------------------------------------- small vector helpers
export const v3 = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s],
  dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  norm: (a) => Math.hypot(a[0], a[1], a[2]),
  unit(a) { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; },
  rot(v, axis, deg) {  // Rodrigues
    const t = deg * Math.PI / 180, c = Math.cos(t), s = Math.sin(t), k = this.unit(axis);
    const kv = this.cross(k, v), kd = this.dot(k, v) * (1 - c);
    return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
  },
};

// ---------------------------------------------------------------- 4D label volume
export class Volume4D {
  constructor(manifest, data) {
    const g = manifest.grid;
    this.nx = g.nx; this.ny = g.ny; this.nz = g.nz; this.h = g.spacing_mm;
    this.ox = g.origin_ras_mm[0]; this.oy = g.origin_ras_mm[1]; this.oz = g.origin_ras_mm[2];
    this.nphase = manifest.phases.n;
    this.stride = this.nx * this.ny * this.nz;
    const want = this.stride * this.nphase;
    if (!(data instanceof Uint8Array) || data.length !== want) {
      throw new Error(`label data length ${data && data.length} != expected ${want}`);
    }
    this.data = data;
    this.manifest = manifest;
    this.invh = 1 / this.h;
  }
  /** Nearest-voxel label at world point; 255 outside the grid. */
  labelAt(phase, x, y, z) {
    const i = Math.round((x - this.ox) * this.invh), j = Math.round((y - this.oy) * this.invh),
      k = Math.round((z - this.oz) * this.invh);
    if (i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz) return 255;
    return this.data[phase * this.stride + (k * this.ny + j) * this.nx + i];
  }
  centroid(phase, label) {
    let sx = 0, sy = 0, sz = 0, n = 0;
    const off = phase * this.stride;
    for (let k = 0; k < this.nz; k++) for (let j = 0; j < this.ny; j++) {
      const row = off + (k * this.ny + j) * this.nx;
      for (let i = 0; i < this.nx; i++) if (this.data[row + i] === label) { sx += i; sy += j; sz += k; n++; }
    }
    return n ? [this.ox + sx / n * this.h, this.oy + sy / n * this.h, this.oz + sz / n * this.h] : null;
  }
  volumeMl(phase, label) {
    let n = 0; const off = phase * this.stride;
    for (let q = 0; q < this.stride; q++) if (this.data[off + q] === label) n++;
    return n * this.h ** 3 / 1000;
  }
}

// ---------------------------------------------------------------- cardiac clock
/** Time -> cardiac phase. Data phases are % of the R-R interval (gated CT), 0 = R wave.
 *  mode 'percent'   : phase advances linearly with time (what the data defines).
 *  mode 'physio'    : ASSUMPTION (not from data): time of end-systole ~ K*sqrt(RR) (Bazett-like), so systole
 *                     shortens less than diastole at high heart rates. K is fitted so that ES = esPct at 75 bpm. */
export class PhaseClock {
  constructor({ hr = 75, mode = 'percent', esPct = 40 } = {}) {
    this.mode = mode; this.esFrac = esPct / 100; this.K = this.esFrac * 0.8 / Math.sqrt(0.8);
    this.hr = hr; this.tau = 0; this.playing = true;
  }
  get rr() { return 60 / this.hr; }
  tES(rr = this.rr) { return Math.min(this.K * Math.sqrt(rr), 0.8 * rr); }
  fwd(tau, rr = this.rr) {
    if (this.mode === 'percent') return tau / rr;
    const te = this.tES(rr);
    return tau < te ? (tau / te) * this.esFrac : this.esFrac + (tau - te) / (rr - te) * (1 - this.esFrac);
  }
  inv(phi, rr = this.rr) {
    phi = ((phi % 1) + 1) % 1;
    if (this.mode === 'percent') return phi * rr;
    const te = this.tES(rr);
    return phi < this.esFrac ? (phi / this.esFrac) * te : te + (phi - this.esFrac) / (1 - this.esFrac) * (rr - te);
  }
  get phase() { return this.fwd(this.tau); }
  setPhase(phi) { this.tau = this.inv(phi); }
  setHr(hr) { const phi = this.phase; this.hr = Math.min(240, Math.max(20, hr)); this.tau = this.inv(phi); }
  setMode(mode) { const phi = this.phase; this.mode = mode; this.tau = this.inv(phi); }
  update(dt) {
    if (this.playing) { this.tau += dt; const rr = this.rr; if (this.tau >= rr) this.tau %= rr; }
    return this.phase;
  }
}

export function phaseIndex(phi, n) { return ((Math.round(phi * n) % n) + n) % n; }

// ---------------------------------------------------------------- probe pose
export function makePose(p, e1, d) {
  d = v3.unit(d);
  e1 = v3.unit(v3.sub(e1, v3.mul(d, v3.dot(e1, d))));
  return { p: [...p], e1, d, n: v3.cross(e1, d) };
}
/** Pose = base pose + offsets: dx (lateral), dn (elevation), dd (beam) in mm along base axes;
 *  rot about the beam axis, tilt = rocking about the lateral axis (elevation sweep), fan = in-plane sweep (deg). */
export function applyOffsets(base, o = {}) {
  const { dx = 0, dn = 0, dd = 0, rot = 0, tilt = 0, fan = 0 } = o;
  const p = v3.add(base.p, v3.add(v3.add(v3.mul(base.e1, dx), v3.mul(base.n, dn)), v3.mul(base.d, dd)));
  let e1 = base.e1, d = base.d;
  e1 = v3.rot(e1, d, rot);
  let n = v3.cross(e1, d);
  d = v3.rot(d, e1, tilt); n = v3.cross(e1, d);
  e1 = v3.rot(e1, n, fan); d = v3.rot(d, n, fan);
  return makePose(p, e1, d);
}

// ---------------------------------------------------------------- acoustic tables (educational, not calibrated)
//            label: 0 bg   1 LV  2 RV  3 LA  4 RA  5 myo  6 wall  7 Ao  8 PA  9 RCA 10 LCA
export const SIGMA = new Float32Array([0.03, 0.008, 0.008, 0.008, 0.008, 0.15, 0.22, 0.008, 0.008, 0.008, 0.008, 0.15, 0.03, 0.03, 0.03, 0.03, 0.03, 0.03, 0.03, 0.03, 0.05, 0.02, 0.10, 0.02, 0.05, 0.02, 0.004, 0.12, 0.30, 0.008, 0.008, 0.02, 0.05, 0.06]);
export const ZIMP = new Float32Array([1.55, 1.61, 1.61, 1.61, 1.61, 1.64, 1.67, 1.61, 1.61, 1.61, 1.61, 1.64, 1.55, 1.55, 1.55, 1.55, 1.55, 1.55, 1.55, 1.55, 1.60, 1.38, 1.70, 7.00, 1.80, 7.00, 0.26, 1.65, 1.70, 1.61, 1.61, 7.00, 1.50, 1.55]);
export const ATT = new Float32Array([0.07, 0.015, 0.015, 0.015, 0.015, 0.10, 0.12, 0.015, 0.015, 0.015, 0.015, 0.10, 0.07, 0.07, 0.07, 0.07, 0.07, 0.07, 0.07, 0.07, 0.12, 0.06, 0.10, 3.00, 0.30, 3.00, 3.00, 0.08, 0.10, 0.015, 0.015, 3.00, 0.07, 0.08]); // dB/mm one way
export const CELL = new Float32Array([1.7, 1.3, 1.3, 1.3, 1.3, 0.8, 1.5, 1.3, 1.3, 1.3, 1.3, 0.9, 1.7, 1.7, 1.7, 1.7, 1.7, 1.7, 1.7, 1.7, 1.0, 1.5, 1.2, 1.0, 1.4, 1.0, 1.0, 1.4, 1.0, 1.3, 1.3, 1.0, 1.5, 1.5]);      // speckle cell (mm)
// speckle mix: amp = sigma * (base + (1-base)*s) ; myocardium fully developed, surroundings low contrast
export const SPK_BASE = new Float32Array([0.6, 0.0, 0.0, 0.0, 0.0, 0.0, 0.5, 0.0, 0.0, 0.0, 0.0, 0.0, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0.5, 0.3, 0.0, 0.0, 0.2, 0.0, 0.0, 0.0, 0.3, 0.0, 0.0, 0.0, 0.5, 0.5]);
export const KSPEC = 34;
const BLOOD = (l) => l === 1 || l === 2 || l === 3 || l === 4 || l === 7 || l === 8;
const MYO = (l) => l === 5 || l === 6 || l === 11;
/** Phase 4: border echo scale by interface type.  Endocardial (blood / muscle) borders are weaker than epicardial / pericardial (muscle / fat, lung, mediastinum) ones, so that not every border is uniformly white. */
export function borderScale(a, b) {
  if ((BLOOD(a) && MYO(b)) || (BLOOD(b) && MYO(a))) return 0.55;
  if (BLOOD(a) || BLOOD(b)) return 0.8;
  if (MYO(a) !== MYO(b)) return 1.25;
  return 1;
}

// ---------------------------------------------------------------- fixed 3-D speckle field (world-fixed)
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export class SpeckleField {
  constructor(size = 48, seed = 12345) {
    this.n = size; const N = size ** 3; this.q = new Float32Array(2 * N);
    const r = mulberry32(seed);
    for (let i = 0; i < 2 * N; i++) { const u = Math.max(r(), 1e-9), v = r(); this.q[i] = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
    // calibrate mean amplitude of sqrt(I^2+Q^2) at several cell sizes
    this.meanAmp = {};
  }
  /** Rayleigh-like amplitude (mean ~1) at world position, correlation length `cell` mm. */
  amp(x, y, z, invCell) {
    const n = this.n, q = this.q;
    let u = x * invCell, v = y * invCell, w = z * invCell;
    const iu = Math.floor(u), iv = Math.floor(v), iw = Math.floor(w);
    const fu = u - iu, fv = v - iv, fw = w - iw;
    const i0 = ((iu % n) + n) % n, j0 = ((iv % n) + n) % n, k0 = ((iw % n) + n) % n;
    const i1 = (i0 + 1) % n, j1 = (j0 + 1) % n, k1 = (k0 + 1) % n;
    const a00 = (k0 * n + j0) * n, a10 = (k0 * n + j1) * n, a01 = (k1 * n + j0) * n, a11 = (k1 * n + j1) * n;
    const w000 = (1 - fu) * (1 - fv) * (1 - fw), w100 = fu * (1 - fv) * (1 - fw), w010 = (1 - fu) * fv * (1 - fw), w110 = fu * fv * (1 - fw);
    const w001 = (1 - fu) * (1 - fv) * fw, w101 = fu * (1 - fv) * fw, w011 = (1 - fu) * fv * fw, w111 = fu * fv * fw;
    const I = w000 * q[2 * (a00 + i0)] + w100 * q[2 * (a00 + i1)] + w010 * q[2 * (a10 + i0)] + w110 * q[2 * (a10 + i1)] +
      w001 * q[2 * (a01 + i0)] + w101 * q[2 * (a01 + i1)] + w011 * q[2 * (a11 + i0)] + w111 * q[2 * (a11 + i1)];
    const Q = w000 * q[2 * (a00 + i0) + 1] + w100 * q[2 * (a00 + i1) + 1] + w010 * q[2 * (a10 + i0) + 1] + w110 * q[2 * (a10 + i1) + 1] +
      w001 * q[2 * (a01 + i0) + 1] + w101 * q[2 * (a01 + i1) + 1] + w011 * q[2 * (a11 + i0) + 1] + w111 * q[2 * (a11 + i1) + 1];
    // trilinear averaging lowers the variance (~0.45): renormalise, then Rayleigh mean (sqrt(pi/2)) -> ~1
    return Math.sqrt(I * I + Q * Q) * 1.55;
  }
}

// ---------------------------------------------------------------- sector scan geometry
export function sectorGeometry({ depth = 160, halfDeg = 45, nLines = 192, ds = 0.6 } = {}) {
  const nS = Math.floor(depth / ds);
  const th = new Float32Array(nLines), cs = new Float32Array(nLines), sn = new Float32Array(nLines);
  for (let i = 0; i < nLines; i++) {
    th[i] = (-halfDeg + 2 * halfDeg * i / (nLines - 1)) * Math.PI / 180; cs[i] = Math.cos(th[i]); sn[i] = Math.sin(th[i]);
  }
  return { depth, halfDeg, nLines, ds, nS, th, cs, sn, minR: 3.0 };
}

/** Scan engine: converts (volume, phase, pose) into a polar B-mode envelope and a label map. */
export class ScanEngine {
  constructor(vol, speckle = new SpeckleField()) {
    this.vol = vol; this.spk = speckle; this._buf = null; this.stats = { samples: 0 };
  }
  _ensure(g) {
    const n = g.nLines * g.nS;
    if (!this._buf || this._buf.n !== n) {
      this._buf = { n, env: new Float32Array(n), lab: new Uint8Array(n), tmp: new Float32Array(n), gain: new Float32Array(n), tlab: new Uint8Array(n), tamp: new Float32Array(n), unk: new Uint8Array(n), ovl: new Uint8Array(n) };
    }
    return this._buf;
  }
  /** opts: speckle(bool) bg(bool: render unlabeled background texture) gainDb tgcDbPerMm */
  render(phase, pose, g, opts = {}) {
    const vol = this.vol, spk = this.spk, buf = this._ensure(g);
    const { speckle = true, bg = true, tgc = 0.03 } = opts; const Q4 = opts.legacy !== true;          // Phase 4 rendering (opts.legacy = true reproduces the Phase 3.2 look for before/after comparisons)
    const env = buf.env, lab = buf.lab, gainBuf = buf.gain, nS = g.nS, ds = g.ds;
    gainBuf.fill(0); buf.tlab.fill(0); buf.tamp.fill(0); buf.unk.fill(0); buf.ovl.fill(0); let nUnk = 0, nOvl = 0;
    const p = pose.p, d = pose.d, e1 = pose.e1, h = vol.h;
    const Zb = ZIMP, th = opts.thorax || null;
    // composite label: the 4D heart has priority; where the heart volume is empty/outside, the static thorax supplies the tissue; air outside the body = 255 (no signal)
    // Phase 4.1: ACOUSTIC composite (impedance / attenuation / scatter) is separated from the ANATOMICAL label (what is displayed / checked).
    //  - unknown (34) in the thorax wins over any heart label (its path is not known) -> 254
    //  - where a heart label overlaps a thorax BONE class (rib, costal cartilage, sternum, spine) the acoustic class is the bone, the anatomical label stays the heart label (dispL) and the overlap is flagged (buf.ovl)
    //  - opts.boneAcoustics === false restores the Phase 3.2 / 4.0 behaviour (heart label has priority acoustically too)
    let dispL = 255, ovlF = 0; const BOOST = opts.boneBoost ?? 1.4, BONEAC = opts.boneAcoustics !== false, SMOOTH = Q4 && opts.smooth !== false;
    const isBone = (t) => t === 23 || t === 24 || t === 25 || t === 31;
    const comp = th ? (x, y, z) => {
      const L = vol.labelAt(phase, x, y, z); ovlF = 0;
      if (L !== 255 && L !== 0) {
        const T0 = th.labelAt(x, y, z);
        if (T0 === 34) { dispL = 254; return 254; }
        dispL = L;
        if (BONEAC && isBone(T0)) { ovlF = 1; return T0; }
        return L;
      }
      const T = SMOOTH ? th.labelAtSmooth(x, y, z, BOOST) : th.labelAt(x, y, z); dispL = T;
      if (T === 34) return 254;
      if (T === 255 && L === 255) return 253;          // outside BOTH the heart volume and the delivered thorax grid: not imaged / not delivered (distinct from CT-unknown 34 and from imaged air 0)
      if (T === 0 || T === 255) { dispL = L === 255 ? 255 : L; return dispL; }
      return T;
    } : (x, y, z) => { dispL = vol.labelAt(phase, x, y, z); return dispL; };
    const cls = (l) => (l === 9 || l === 10 || (l > 11 && l < 20) ? 0 : l);          // coronaries / thin codes are not volume tissue
    for (let li = 0; li < g.nLines; li++) {
      const dx = d[0] * g.cs[li] + e1[0] * g.sn[li], dy = d[1] * g.cs[li] + e1[1] * g.sn[li], dz = d[2] * g.cs[li] + e1[2] * g.sn[li];
      let prev = 255, attDb = 0, dead = false;
      const row = li * nS;
      for (let si = 0; si < nS; si++) {
        const r = (si + 1) * ds;
        const x = p[0] + dx * r, y = p[1] + dy * r, z = p[2] + dz * r;
        const L = comp(x, y, z); const Ld = dispL, ov = ovlF;
        // Phase 4.1: once a beam has crossed CT-unknown territory, everything behind it is an unknown propagation path: no echo (unk = 2), unless opts.unknownPass === true (diagnostic only)
        if (dead) { lab[row + si] = 255; buf.unk[row + si] = 2; env[row + si] = 0; gainBuf[row + si] = 0; prev = 255; continue; }
        if (L === 253) { lab[row + si] = 255; buf.unk[row + si] = 3; env[row + si] = 0; gainBuf[row + si] = 0; prev = 255; if (opts.unknownPass !== true) dead = true; continue; }
        // 254 = CT-unknown (outside the CT field of view): NOT air and NOT tissue -> no echo, flagged in scan.unk (never read as a real air / skin boundary)
        if (L === 254) { lab[row + si] = 255; buf.unk[row + si] = 1; nUnk++; env[row + si] = 0; gainBuf[row + si] = 0; prev = 255; if (opts.unknownPass !== true) dead = true; continue; }
        lab[row + si] = Ld === 254 ? L : Ld; if (ov) { buf.ovl[row + si] = 1; nOvl++; }
        let amp = 0;
        if (L === 255) { env[row + si] = 0; gainBuf[row + si] = 0; prev = L; continue; }
        const Lt = cls(L);
        if (!bg && Lt === 0) { env[row + si] = 0; prev = Lt; attDb += ATT[0] * ds; continue; }
        const s = speckle ? this.spk.amp(x, y, z, 1 / CELL[Lt]) : 1;
        amp = SIGMA[Lt] * (SPK_BASE[Lt] + (1 - SPK_BASE[Lt]) * s);
        // boundary (specular) echo: impedance step, modulated by incidence angle
        if (prev !== 255 && prev !== Lt && !(prev === 0 && Lt === 0)) {
          const z1 = Zb[prev], z2 = Zb[Lt];
          let R = Math.abs(z2 - z1) / (z2 + z1) * KSPEC;
          // local normal from the impedance field (6 lookups, only at boundaries)
          const e = th ? 2.0 : 1.4;
          const zo = (l) => (l >= 253 ? Zb[0] : Zb[cls(l)]);
          const gx = zo(comp(x + e, y, z)) - zo(comp(x - e, y, z));
          const gy = zo(comp(x, y + e, z)) - zo(comp(x, y - e, z));
          const gz = zo(comp(x, y, z + e)) - zo(comp(x, y, z - e));
          const gn = Math.hypot(gx, gy, gz);
          let ang = 0.45;
          if (gn > 1e-6) { const c = Math.abs((gx * dx + gy * dy + gz * dz) / gn); ang = 0.12 + 0.88 * c * c; }
          const mod = speckle ? 0.55 + 0.45 * this.spk.amp(x * 0.7, y * 0.7, z * 0.7, 1 / 2.2) : 1;
          if (Q4 && opts.border !== false) R *= borderScale(prev, Lt);
          amp += R * ang * mod;
        }
        attDb += ATT[Lt] * ds;
        const gain = Math.pow(10, (-2 * attDb + tgc * 2 * r) / 20);   // two-way attenuation, depth gain compensation
        env[row + si] = amp * gain; gainBuf[row + si] = gain;
        prev = Lt;
      }
    }
    // thin structures (valve leaflets, chordae): exact geometry, never voxelised
    if (opts.structs) rasterThin(opts.structs, pose, g, buf, Q4 ? opts.thin : { slabHalf: 2.0, surfAmp: 0.62, chordAmp: 0.30, chordSlabHalf: 1.6, floor: 0.30, fade: false, ...opts.thin });
    // light PSF: axial [1 2 1]/4, lateral [1 2 1]/4 (beam width)
    const tmp = buf.tmp;
    for (let li = 0; li < g.nLines; li++) {
      const row = li * nS;
      for (let si = 0; si < nS; si++) {
        const a = env[row + (si > 0 ? si - 1 : si)], b = env[row + si], c = env[row + (si < nS - 1 ? si + 1 : si)];
        tmp[row + si] = 0.25 * a + 0.5 * b + 0.25 * c;
      }
    }
    for (let li = 0; li < g.nLines; li++) {
      const r0 = (li > 0 ? li - 1 : li) * nS, r1 = li * nS, r2 = (li < g.nLines - 1 ? li + 1 : li) * nS;
      for (let si = 0; si < nS; si++) env[r1 + si] = 0.25 * tmp[r0 + si] + 0.5 * tmp[r1 + si] + 0.25 * tmp[r2 + si];
    }
    this.stats.samples = g.nLines * g.nS;
    return { env, lab, tlab: buf.tlab, gain: buf.gain, unk: buf.unk, unkFrac: nUnk / (g.nLines * g.nS), ovl: buf.ovl, ovlFrac: nOvl / (g.nLines * g.nS), nLines: g.nLines, nS: g.nS };
  }
}

// ---------------------------------------------------------------- scan conversion (polar -> pixels)
export class ScanConverter {
  constructor(W, H, g) {
    this.W = W; this.H = H; this.g = g;
    const margin = 6;
    const halfRad = g.halfDeg * Math.PI / 180;
    const sx = (W - 2 * margin) / (2 * g.depth * Math.sin(Math.min(halfRad, Math.PI / 2)));
    const sy = (H - 2 * margin) / g.depth;
    this.scale = Math.min(sx, sy);                       // px per mm
    this.x0 = W / 2; this.y0 = margin;
    const n = W * H;
    this.lineF = new Float32Array(n); this.sampF = new Float32Array(n); this.inside = new Uint8Array(n);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const X = (x - this.x0) / this.scale, Y = (y - this.y0) / this.scale;
      const r = Math.hypot(X, Y), th = Math.atan2(X, Y);
      const idx = y * W + x;
      if (r < g.minR || r > g.depth - g.ds || Math.abs(th) > halfRad) continue;
      this.inside[idx] = 1;
      this.lineF[idx] = (th + halfRad) / (2 * halfRad) * (g.nLines - 1);
      this.sampF[idx] = r / g.ds - 1;
    }
  }
  /** Draw grayscale B-mode into RGBA buffer. gainDb shifts brightness, dr = dynamic range (dB). */
  drawEcho(scan, out, { gainDb = -4, dr = 48 } = {}) {
    const { W, H } = this, env = scan.env, nS = scan.nS, nL = scan.nLines;
    const lut = new Uint8Array(1024);
    for (let i = 0; i < 1024; i++) {                       // env 0..~2 mapped via dB
      const e = i / 512; const db = 20 * Math.log10(e + 1e-5) + gainDb;
      lut[i] = Math.max(0, Math.min(255, Math.round(255 * (db + dr) / dr)));
    }
    for (let idx = 0; idx < W * H; idx++) {
      const o = idx * 4;
      if (!this.inside[idx]) { out[o] = out[o + 1] = out[o + 2] = 8; out[o + 3] = 255; continue; }
      const lf = this.lineF[idx], sf = this.sampF[idx];
      const l0 = Math.min(nL - 2, lf | 0), s0 = Math.min(nS - 2, Math.max(0, sf | 0));
      const fl = lf - l0, fs = sf - s0;
      const a = env[l0 * nS + s0], b = env[(l0 + 1) * nS + s0], c = env[l0 * nS + s0 + 1], d2 = env[(l0 + 1) * nS + s0 + 1];
      const v = (1 - fl) * ((1 - fs) * a + fs * c) + fl * ((1 - fs) * b + fs * d2);
      const g8 = lut[Math.min(1023, (v * 512) | 0)];
      out[o] = g8; out[o + 1] = g8; out[o + 2] = g8; out[o + 3] = 255;
    }
  }
  /** Phase 4.1: mark samples whose acoustic path is unknown (scan.unk: 1 CT-unknown, 2 behind CT-unknown, 3 outside the delivered grid) with a blue hatch so they are never read as anechoic / valid image.  Returns the fraction of the sector marked. */
  drawUnknown(scan, out) {
    if (!scan.unk) return 0; const { W, H } = this, u = scan.unk, nS = scan.nS; let n = 0, tot = 0;
    for (let idx = 0; idx < W * H; idx++) {
      if (!this.inside[idx]) continue; tot++;
      const ci = Math.round(this.lineF[idx]) * nS + Math.max(0, Math.round(this.sampF[idx])); if (!u[ci]) continue; n++;
      const o = idx * 4, x = idx % W, y = (idx / W) | 0, stripe = ((x + y) >> 2) & 1;
      out[o] = stripe ? 40 : 18; out[o + 1] = stripe ? 70 : 30; out[o + 2] = stripe ? 120 : 62;
    }
    return tot ? n / tot : 0;
  }
  /** Anatomy (colour label) section; nearest label of the polar grid. */
  drawAnatomy(scan, out) {
    const { W, H } = this, lab = scan.lab, tl = scan.tlab, nS = scan.nS;
    for (let idx = 0; idx < W * H; idx++) {
      const o = idx * 4;
      if (!this.inside[idx]) { out[o] = out[o + 1] = out[o + 2] = 8; out[o + 3] = 255; continue; }
      const ci = Math.round(this.lineF[idx]) * nS + Math.max(0, Math.round(this.sampF[idx])); let l = lab[ci]; if (tl && tl[ci]) l = tl[ci];
      if (l === 255) { out[o] = 20; out[o + 1] = 20; out[o + 2] = 20; } else { const c = LABEL_RGB[l >= LABEL_RGB.length ? 0 : l]; out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; }
      out[o + 3] = 255;
    }
  }
  /** Label id per pixel (255 = outside sector). */
  labelPixels(scan, out) {
    const { W, H } = this, lab = scan.lab, tl = scan.tlab, nS = scan.nS;
    for (let idx = 0; idx < W * H; idx++) {
      if (!this.inside[idx]) { out[idx] = 255; continue; }
      const ci = Math.round(this.lineF[idx]) * nS + Math.max(0, Math.round(this.sampF[idx])); out[idx] = tl && tl[ci] ? tl[ci] : lab[ci];
    }
    return out;
  }
  /** Centroid (px) and area (mm^2) of each label in the polar label map. */
  labelStats(scan) {
    const g = this.g, lab = scan.lab, tl = scan.tlab, nS = scan.nS, st = {};
    for (let li = 0; li < g.nLines; li++) {
      for (let si = 0; si < nS; si++) {
        let l = lab[li * nS + si]; if (tl && tl[li * nS + si]) l = tl[li * nS + si]; if (l === 255) continue;
        const r = (si + 1) * g.ds, X = r * g.sn[li], Y = r * g.cs[li];
        const dA = r * ((2 * g.halfDeg * Math.PI / 180) / (g.nLines - 1)) * g.ds;
        const s = st[l] || (st[l] = { area: 0, x: 0, y: 0 });
        s.area += dA; s.x += X * dA; s.y += Y * dA;
      }
    }
    for (const k in st) { st[k].x /= st[k].area; st[k].y /= st[k].area; }
    return st;
  }
  mmToPx(X, Y) { return [this.x0 + X * this.scale, this.y0 + Y * this.scale]; }
}

// ---------------------------------------------------------------- bundle loading (browser / Node share validation)
export const SUPPORTED_BUNDLE_VERSIONS = [1, 2];
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const isVec3 = (v) => Array.isArray(v) && v.length === 3 && v.every(isNum);
/** Strict structural + geometric validation of a bundle manifest. Throws Error with a precise path on the first problem. */
export function validateManifest(m) {
  const fail = (msg) => { throw new Error('manifest: ' + msg); };
  if (!m || typeof m !== 'object') fail('not an object');
  for (const k of ['grid', 'phases', 'labels', 'data_sha256', 'valves', 'views']) if (!(k in m)) fail(`missing "${k}"`);
  if (m.format !== 'cardiac-4d-label-bundle') fail('unknown bundle format');
  if (!SUPPORTED_BUNDLE_VERSIONS.includes(m.version)) fail(`unsupported bundle version ${m.version} (supported: ${SUPPORTED_BUNDLE_VERSIONS.join(',')})`);
  // grid
  const g = m.grid;
  for (const k of ['nx', 'ny', 'nz']) if (!Number.isInteger(g[k]) || g[k] < 8 || g[k] > 1024) fail(`grid.${k} must be an integer in [8,1024] (got ${g[k]})`);
  if (!isNum(g.spacing_mm) || g.spacing_mm < 0.2 || g.spacing_mm > 5) fail(`grid.spacing_mm out of range (${g.spacing_mm})`);
  if (!isVec3(g.origin_ras_mm)) fail('grid.origin_ras_mm must be 3 finite numbers');
  // phases
  const P = m.phases, n = P.n;
  if (!Number.isInteger(n) || n < 2 || n > 360) fail(`phases.n must be an integer in [2,360] (got ${n})`);
  if (!isNum(P.step_pct) || Math.abs(P.step_pct * n - 100) > 1e-3) fail(`phases.step_pct (${P.step_pct}) inconsistent with n=${n}`);
  if (!Array.isArray(P.source_pct) || P.source_pct.length < 2 || P.source_pct.some((x, i, a) => !isNum(x) || x < 0 || x >= 100 || (i && x <= a[i - 1]))) fail('phases.source_pct must be strictly increasing values in [0,100)');
  // labels
  for (let l = 0; l <= 8; l++) if (!m.labels[String(l)] || !m.labels[String(l)].name) fail(`labels["${l}"] missing`);
  if (!/^[0-9a-f]{64}$/.test(m.data_sha256)) fail('data_sha256 must be 64 hex chars');
  // world bounding box (+ margin) used for coordinate sanity checks
  const lo = g.origin_ras_mm, hi = [0, 1, 2].map((i) => lo[i] + [g.nx, g.ny, g.nz][i] * g.spacing_mm), mg = 60;
  const inBox = (p, margin = mg) => p.every((x, i) => x >= lo[i] - margin && x <= hi[i] + margin);
  // valves
  const V = ['mitral', 'aortic', 'tricuspid', 'pulmonic'];
  for (const k of V) {
    const v = m.valves[k]; if (!v || !v.interpolated) fail(`valves.${k} missing`);
    const { ring, centroid, normal } = v.interpolated;
    if (!Array.isArray(ring) || ring.length !== n || !Array.isArray(centroid) || centroid.length !== n || !Array.isArray(normal) || normal.length !== n) fail(`valves.${k}: ring/centroid/normal must have ${n} phases`);
    const K = ring[0].length; if (K < 8) fail(`valves.${k}: ring needs >= 8 points`);
    for (let p = 0; p < n; p++) {
      if (ring[p].length !== K || !ring[p].every(isVec3)) fail(`valves.${k}.ring[${p}] malformed`);
      if (!isVec3(centroid[p]) || !isVec3(normal[p])) fail(`valves.${k} centroid/normal[${p}] malformed`);
      const nl = Math.hypot(...normal[p]); if (Math.abs(nl - 1) > 0.02) fail(`valves.${k}.normal[${p}] is not a unit vector (|n|=${nl.toFixed(3)})`);
      if (!inBox(centroid[p])) fail(`valves.${k}.centroid[${p}] lies outside the data volume`);
      const r = ring[p].reduce((a, q) => a + Math.hypot(q[0] - centroid[p][0], q[1] - centroid[p][1], q[2] - centroid[p][2]), 0) / K;
      if (r < 3 || r > 40) fail(`valves.${k}.ring[${p}] mean radius ${r.toFixed(1)} mm implausible`);
    }
  }
  // standard views
  for (const [name, v] of Object.entries(m.views)) {
    for (const k of ['p', 'e1', 'd']) if (!isVec3(v[k])) fail(`views.${name}.${k} must be 3 finite numbers`);
    if (Math.abs(Math.hypot(...v.e1) - 1) > 0.02 || Math.abs(Math.hypot(...v.d) - 1) > 0.02) fail(`views.${name}: e1/d must be unit vectors`);
    if (Math.abs(v.e1[0] * v.d[0] + v.e1[1] * v.d[1] + v.e1[2] * v.d[2]) > 0.02) fail(`views.${name}: e1 and d must be orthogonal`);
    if (!isNum(v.depth_mm) || v.depth_mm < 20 || v.depth_mm > 300) fail(`views.${name}.depth_mm out of range`);
    if (!isNum(v.half_deg) || v.half_deg < 5 || v.half_deg > 90) fail(`views.${name}.half_deg out of range`);
    if (!inBox(v.p, 150)) fail(`views.${name}.p is far outside the data volume`);
    if (typeof v.status_ja !== 'string' || !v.status_ja || typeof v.name_ja !== 'string') fail(`views.${name} needs name_ja and status_ja`);
  }
  if (m.version >= 2) validateStructuresManifest(m, fail);
  return m;
}

/** Phase-2 parameters (opening curves, commissures, papillary tracks).  Checked for version >= 2 bundles. */
export function validateStructuresManifest(m, fail = (s) => { throw new Error('manifest: ' + s); }) {
  const S = m.structures_params; if (!S) fail('version 2 bundle needs "structures_params"');
  const n = m.phases.n, K = m.valves.mitral.interpolated.ring[0].length;
  if (!m.labels['11'] || m.labels['11'].name !== 'papillary_muscle') fail('labels["11"] (papillary_muscle) missing');
  const oc = S.open_curve; if (!oc || !Number.isInteger(oc.n) || oc.n < 30) fail('structures_params.open_curve.n invalid');
  for (const k of ['mitral', 'aortic', 'tricuspid', 'pulmonic']) {
    const c = oc.curves && oc.curves[k];
    if (!Array.isArray(c) || c.length !== oc.n || c.some((x) => !isNum(x) || x < -1e-6 || x > 1 + 1e-6)) fail(`open_curve.curves.${k} must have ${oc.n} values in [0,1]`);
  }
  for (const k of ['aortic', 'pulmonic']) {
    const cm = S[k] && S[k].commissures; if (!Array.isArray(cm) || cm.length !== 3 || cm.some((x) => !isNum(x) || x < 0 || x >= K)) fail(`structures_params.${k}.commissures must be 3 ring indices in [0,${K})`);
    const sorted = [...cm].sort((a, b) => a - b); for (let i = 0; i < 3; i++) { const gap = (i < 2 ? sorted[i + 1] : sorted[0] + K) - sorted[i]; if (gap < 3) fail(`structures_params.${k}.commissures too close together`); }
  }
  if (S.aortic.ring_points !== K) fail('structures_params.aortic.ring_points != ring size');
  for (const k of ['AL_idx', 'PM_idx']) if (!Array.isArray(S.mitral[k]) || S.mitral[k].length !== n || S.mitral[k].some((i) => !Number.isInteger(i) || i < 0 || i >= K)) fail(`structures_params.mitral.${k} must be ${n} ring indices`);
  const T = S.papillary && S.papillary.tracks; if (!T) fail('papillary tracks missing');
  for (const k of ['tip', 'root', 'base_in']) if (!Array.isArray(T[k]) || T[k].length !== n || T[k].some((r) => r.length !== 2 || !r.every(isVec3))) fail(`papillary.tracks.${k} must be ${n} x 2 x 3 finite numbers`);
  for (const k of ['mitral', 'aortic', 'tricuspid', 'pulmonic']) if (!['derived', 'dataset', 'supplemented', 'derived+supplemented'].includes((S[k] && S[k].provenance) || (k === 'x' ? '' : 'derived'))) fail(`structures_params.${k}.provenance invalid`);
}
