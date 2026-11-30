import { applyOffsets } from './engine.js';
// Static thorax model (separate from the 4D heart volume; never duplicated per phase).  uint8 labelmap on a 2 mm grid, labels 20-33 (see thorax_manifest.json).
// 0 = outside the body (air).  Provenance is declared in the manifest ('synthetic_placeholder' or 'totalsegmentator_v2').
export const TH = { SKIN: 20, FAT: 21, MUSCLE: 22, RIB: 23, CART: 24, STERNUM: 25, LUNG: 26, LIVER: 27, DIAPH: 28, IVC: 29, AORTA: 30, SPINE: 31, MEDIA: 32, ABDO: 33, UNKNOWN: 34 };
export const THORAX_NAMES = {
  20: ['Skin', '皮膚'], 21: ['Subcutaneous fat', '皮下脂肪'], 22: ['Chest-wall muscle', '胸壁筋'], 23: ['Rib', '肋骨'], 24: ['Costal cartilage', '肋軟骨'], 25: ['Sternum', '胸骨'],
  26: ['Lung', '肺'], 27: ['Liver', '肝臓'], 28: ['Diaphragm', '横隔膜'], 29: ['IVC', '下大静脈'], 30: ['Aorta (outside heart)', '大動脈(心臓外)'], 31: ['Spine', '脊椎'],
  32: ['Mediastinal / pericardial tissue', '縦隔・心周囲組織'], 33: ['Abdominal soft tissue', '腹部軟部組織'], 34: ['Unknown (outside the CT field of view)', '未知領域（CT撮影範囲外）'],
};
export const THORAX_RGB = { 20: [224, 176, 144], 21: [245, 230, 168], 22: [160, 80, 80], 23: [255, 255, 255], 24: [200, 200, 255], 25: [255, 255, 255], 26: [58, 106, 138], 27: [138, 90, 42],
  28: [255, 210, 77], 29: [48, 96, 255], 30: [255, 48, 48], 31: [192, 192, 192], 32: [85, 85, 85], 33: [106, 74, 74], 34: [40, 0, 60] };

export class Thorax {
  constructor(manifest, data) {
    const g = manifest.grid;
    this.nx = g.nx; this.ny = g.ny; this.nz = g.nz; this.h = g.spacing_mm; this.invh = 1 / this.h;
    this.ox = g.origin_ras_mm[0]; this.oy = g.origin_ras_mm[1]; this.oz = g.origin_ras_mm[2];
    if (!(data instanceof Uint8Array) || data.length !== this.nx * this.ny * this.nz) throw new Error(`thorax data length ${data && data.length} != ${this.nx * this.ny * this.nz}`);
    this.data = data; this.manifest = manifest; this.provenance = manifest.provenance; this.hasUnknown = data.indexOf(34) >= 0;
  }
  /** nearest-voxel label; 255 outside the grid, 0 = air outside the body */
  labelAt(x, y, z) {
    const i = Math.round((x - this.ox) * this.invh), j = Math.round((y - this.oy) * this.invh), k = Math.round((z - this.oz) * this.invh);
    if (i < 0 || j < 0 || k < 0 || i >= this.nx || j >= this.ny || k >= this.nz) return 255;
    return this.data[(k * this.ny + j) * this.nx + i];
  }
  inBody(x, y, z) { const l = this.labelAt(x, y, z); return l !== 0 && l !== 255 && l !== 34; }
  /** Weighted majority label among the 8 surrounding voxels (up to 8 distinct labels are tallied; Phase 4.1 fix of the 4-label limit).
   *  Trilinear weights; decisive classes (bone, cartilage, sternum, spine, lung, unknown) get `boost` so thin ribs are not eroded.
   *  opts: boost (default 1.4 since Phase 4.1; was 2.2 which widened bone paths by ~20%; 1 = plain majority).  Ties go to the first label found (lowest corner index). */
  labelAtSmooth(x, y, z, boost = 1.4) {
    const fx = (x - this.ox) * this.invh, fy = (y - this.oy) * this.invh, fz = (z - this.oz) * this.invh;
    const i0 = Math.floor(fx), j0 = Math.floor(fy), k0 = Math.floor(fz), tx = fx - i0, ty = fy - j0, tz = fz - k0, nx = this.nx, ny = this.ny, nz = this.nz, D = this.data;
    const L = this._sl || (this._sl = new Int16Array(8)), W = this._sw || (this._sw = new Float64Array(8)); let n = 0;
    for (let c = 0; c < 8; c++) {
      const a = c & 1, b = (c >> 1) & 1, d = (c >> 2) & 1, i = i0 + a, j = j0 + b, k = k0 + d;
      let w = (a ? tx : 1 - tx) * (b ? ty : 1 - ty) * (d ? tz : 1 - tz); if (w <= 0) continue;
      const l = (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) ? 255 : D[(k * ny + j) * nx + i];
      if (l === 23 || l === 24 || l === 25 || l === 31 || l === 26 || l === 34) w *= boost;
      let m = 0; for (; m < n; m++) if (L[m] === l) { W[m] += w; break; }
      if (m === n) { L[n] = l; W[n] = w; n++; }
    }
    let bl = 255, bw = -1; for (let m = 0; m < n; m++) if (W[m] > bw) { bw = W[m]; bl = L[m]; }
    return bl;
  }
  /** label 34 = outside the CT field of view (UNKNOWN: neither air nor tissue) */
  isUnknown(x, y, z) { return this.labelAt(x, y, z) === 34; }
  /** true if any unknown voxel lies within r mm (box test) of the point */
  nearUnknown(p, r = 6) {
    if (!this.hasUnknown) return false;
    const n = Math.ceil(r * this.invh);
    for (let a = -n; a <= n; a++) for (let b = -n; b <= n; b++) for (let c = -n; c <= n; c++) if (this.labelAt(p[0] + a * this.h, p[1] + b * this.h, p[2] + c * this.h) === 34) return true;
    return false;
  }
  /** Signed distance (mm) of a point to the body surface of the voxel model: exact distance to the union of voxel cubes; > 0 inside the body, < 0 in air (gap).  Search radius R voxels. */
  signedDepth(q, R = 6) {
    const h = this.h, i0 = Math.round((q[0] - this.ox) * this.invh), j0 = Math.round((q[1] - this.oy) * this.invh), k0 = Math.round((q[2] - this.oz) * this.invh);
    const body = (i, j, k) => i >= 0 && j >= 0 && k >= 0 && i < this.nx && j < this.ny && k < this.nz && this.data[(k * this.ny + j) * this.nx + i] !== 0 && this.data[(k * this.ny + j) * this.nx + i] !== 34, inside = body(i0, j0, k0); let best = 1e9;
    for (let k = k0 - R; k <= k0 + R; k++) for (let j = j0 - R; j <= j0 + R; j++) for (let i = i0 - R; i <= i0 + R; i++) {
      if (body(i, j, k) === inside) continue;
      const dx = Math.max(Math.abs(q[0] - (this.ox + i * h)) - h / 2, 0), dy = Math.max(Math.abs(q[1] - (this.oy + j * h)) - h / 2, 0), dz = Math.max(Math.abs(q[2] - (this.oz + k * h)) - h / 2, 0), d = Math.hypot(dx, dy, dz); if (d < best) best = d;
    }
    if (best > 1e8) best = R * h; return inside ? best : -best;
  }
  /** First skin entry along p + t d, t in [-back, fwd], nearest to t = 0 (air -> body transition). Returns {t, p} or null. */
  skinEntry(p, d, back = 130, fwd = 130, step = 1) {
    let best = null;
    for (let t = -back; t <= fwd; t += step) {
      const q0 = [p[0] + d[0] * (t - step), p[1] + d[1] * (t - step), p[2] + d[2] * (t - step)];
      const q1 = [p[0] + d[0] * t, p[1] + d[1] * t, p[2] + d[2] * t];
      if (!this.inBody(q0[0], q0[1], q0[2]) && this.inBody(q1[0], q1[1], q1[2]) && this.labelAt(q0[0], q0[1], q0[2]) === 0) {
        if (best === null || Math.abs(t) < Math.abs(best)) best = t;
      }
    }
    if (best === null) return null;
    let a = best - step, b = best;                                   // bisection to ~0.05 mm
    for (let it = 0; it < 6; it++) { const m = 0.5 * (a + b); if (this.inBody(p[0] + d[0] * m, p[1] + d[1] * m, p[2] + d[2] * m)) b = m; else a = m; }
    return { t: b, p: [p[0] + d[0] * b, p[1] + d[1] * b, p[2] + d[2] * b] };
  }
}

/** Keep the probe ON the skin: slide p along the beam axis to the skin entry (coupling gel: 0.5 mm in).  Returns the corrected pose or null if the beam does not meet the body. */
export function snapPoseToSkin(th, pose, opts = {}) {
  const e = th.skinEntry(pose.p, pose.d, opts.back ?? 130, opts.fwd ?? 130);
  if (!e) return null;
  const c = 0.5, p = [e.p[0] + pose.d[0] * c, e.p[1] + pose.d[1] * c, e.p[2] + pose.d[2] * c];
  return { ...pose, p, snap: e.t };
}
/** Outward skin normal at p from the label gradient of the body mask (unit vector, pointing out of the body). */
export function skinNormal(th, p, r = 8) {
  // robust outward normal: direction from the centroid of the BODY voxels inside a sphere of radius r (sampled at the grid step) to the point itself.
  // (A +-r gradient of the 2 mm voxel mask flips by tens of degrees at voxel terraces; the centroid of a sphere of body voxels does not.)
  let cx = 0, cy = 0, cz = 0, n = 0, st = th.h, k = Math.ceil(r / st);
  for (let a = -k; a <= k; a++) for (let b = -k; b <= k; b++) for (let c = -k; c <= k; c++) {
    const dx = a * st, dy = b * st, dz = c * st; if (dx * dx + dy * dy + dz * dz > r * r) continue;
    if (th.inBody(p[0] + dx, p[1] + dy, p[2] + dz)) { cx += dx; cy += dy; cz += dz; n++; }
  }
  if (!n) return [0, 0, 1]; const m = Math.hypot(cx, cy, cz) || 1; return [-cx / m, -cy / m, -cz / m];
}

/** Minimum clearance (mm) between the probe tip and any CT-unknown voxel (label 34): the probe is never placed on a CT cut surface. */
export const UNKNOWN_CLEAR_MM = 6;
const ZERO_OFF = { dx: 0, dn: 0, dd: 0, rot: 0, tilt: 0, fan: 0 };
function tryPose(th, base, off, wide) {
  const raw = applyOffsets(base, { ...off, dd: 0 });          // on the skin the beam-axis slide is meaningless
  const sp = snapPoseToSkin(th, raw, wide ? { back: 300, fwd: 300 } : {});
  if (!sp || th.nearUnknown(sp.p, UNKNOWN_CLEAR_MM)) return null;
  return sp;
}
/** Resolve the probe pose for the body-surface mode.  NEVER returns an unconstrained pose:
 *  1. snap the requested pose to the skin; 2. else restore the last valid pose/offsets; 3. else wide (+-300 mm) re-search with the requested offsets;
 *  4. else wide search with the reference pose (offsets reset); 5. else { pose: null, status: 'none' } -> the caller must stop scanning.
 *  mem = { lastGood, lastGoodOff } (updated in place).  Returns { pose, status: 'ok'|'restored'|'wide'|'reset'|'none', restoreOff? }. */
export function resolveProbePose(th, base, off, mem) {
  let sp = tryPose(th, base, off, false);
  if (sp) { mem.lastGood = sp; mem.lastGoodOff = { ...off }; return { pose: sp, status: 'ok' }; }
  if (mem.lastGood && mem.lastGoodOff) return { pose: mem.lastGood, status: 'restored', restoreOff: { ...mem.lastGoodOff } };
  sp = tryPose(th, base, off, true);
  if (sp) { mem.lastGood = sp; mem.lastGoodOff = { ...off }; return { pose: sp, status: 'wide' }; }
  sp = tryPose(th, base, ZERO_OFF, true);
  if (sp) { mem.lastGood = sp; mem.lastGoodOff = { ...ZERO_OFF }; return { pose: sp, status: 'reset', restoreOff: { ...ZERO_OFF } }; }
  return { pose: null, status: 'none' };
}

export function validateThoraxManifest(m) {
  const need = (c, s) => { if (!c) throw new Error('thorax manifest: ' + s); };
  need(m && m.format === 'cardiac-sim-thorax', 'format'); need(m.version === 1, 'version'); need(m.grid && m.grid.nx > 0 && m.grid.spacing_mm > 0, 'grid');
  need(['synthetic_placeholder', 'totalsegmentator_v2'].includes(m.provenance), 'provenance'); need(m.data_sha256 && m.data_sha256.length === 64, 'sha256'); return m;
}
