// Phase 5: measurement mathematics (pure functions, no DOM).  All distances come from the SECTOR geometry (mm), never from screen pixels.
//
// Sector coordinates: x = lateral (mm, positive toward the probe's e1 direction), y = axial depth (mm along the beam centre d).
// A canvas pixel maps to them with the ScanConverter's (x0, y0, scale):  x = (px - x0) / scale,  y = (py - y0) / scale.   3-D point = p + d*y + e1*x (in the scan plane).
// Educational use only; nothing here is a clinical measurement.

const D2R = Math.PI / 180;
/** localisable reason: a String (so text tests keep working) carrying .code and .params for the UI translation */
export const reason = (code, params, text) => Object.assign(new String(text), { code, params: params || {} });

export class SectorMap {
  /** g: sector geometry {depth, halfDeg, minR, ds};  view: {x0, y0, scale} of the canvas the sector is drawn into */
  constructor(g, view) { this.g = g; this.x0 = view.x0; this.y0 = view.y0; this.scale = view.scale; }
  toMm(px, py) { return { x: (px - this.x0) / this.scale, y: (py - this.y0) / this.scale }; }
  toPx(x, y) { return { px: this.x0 + x * this.scale, py: this.y0 + y * this.scale }; }
  polar(x, y) { return { r: Math.hypot(x, y), thDeg: Math.atan2(x, y) / D2R }; }
  inSector(x, y) { const g = this.g, r = Math.hypot(x, y); return r >= g.minR && r <= g.depth - g.ds && Math.abs(Math.atan2(x, y)) <= g.halfDeg * D2R; }
  to3D(pose, x, y) { return [pose.p[0] + pose.d[0] * y + pose.e1[0] * x, pose.p[1] + pose.d[1] * y + pose.e1[1] * x, pose.p[2] + pose.d[2] * y + pose.e1[2] * x]; }
  /** index (line, sample) of the polar grid sample nearest to a sector point; null outside the sector */
  sampleIndex(x, y) { const g = this.g; if (!this.inSector(x, y)) return null; const { r, thDeg } = this.polar(x, y); const li = Math.round((thDeg + g.halfDeg) / (2 * g.halfDeg) * (g.nLines - 1)), si = Math.max(0, Math.min(g.nS - 1, Math.round(r / g.ds - 1))); return { li, si, k: li * g.nS + si }; }
}

export const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

/** 'ok' | 'outside_sector' | 'unknown_region' (acoustic path unknown: scan.unk > 0).  `scan` may be null (then unknown cannot be judged). */
export function classifyPoint(map, scan, pt) {
  if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y) || !map.inSector(pt.x, pt.y)) return 'outside_sector';
  if (scan && scan.unk) { const s = map.sampleIndex(pt.x, pt.y); if (s && scan.unk[s.k]) return 'unknown_region'; }
  return 'ok';
}

// ---------------------------------------------------------------- polygons
export function polygonArea(pts) { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p.x * q.y - q.x * p.y; } return Math.abs(a) / 2; }
const cross2 = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
function segInter(p1, p2, p3, p4) {
  const d1 = cross2(p3, p4, p1), d2 = cross2(p3, p4, p2), d3 = cross2(p1, p2, p3), d4 = cross2(p1, p2, p4);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}
/** true if any two non-adjacent edges of the closed polygon cross */
export function selfIntersects(pts) {
  const n = pts.length; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { if (j === i + 1 || (i === 0 && j === n - 1)) continue; if (segInter(pts[i], pts[(i + 1) % n], pts[j], pts[(j + 1) % n])) return true; } return false;
}

// ---------------------------------------------------------------- Simpson's method of disks
/** Chord widths of a closed endocardial trace perpendicular to its long axis.
 *  trace: open contour [A1 ... A2] (mitral annulus point to mitral annulus point around the apex); the polygon is closed by the annulus line A2->A1.
 *  apex = the contour point farthest from the annulus midpoint M (unless `apex` is given).  N disks at fractional positions (i+0.5)/N along M->apex. */
export function diskWidths(trace, N = 20, apexIn = null) {
  if (!Array.isArray(trace) || trace.length < 6) return { ok: false, reason: 'trace needs >= 6 points' };
  const A1 = trace[0], A2 = trace[trace.length - 1], M = { x: (A1.x + A2.x) / 2, y: (A1.y + A2.y) / 2 };
  let apex = apexIn, best = -1; if (!apex) for (const p of trace) { const d = dist2(p, M); if (d > best) { best = d; apex = p; } }
  const L = dist2(M, apex); if (!(L > 1e-6)) return { ok: false, reason: 'degenerate long axis' };
  const u = { x: (apex.x - M.x) / L, y: (apex.y - M.y) / L }, w = { x: -u.y, y: u.x }, widths = [];
  for (let i = 0; i < N; i++) {
    const s = (i + 0.5) / N * L, P = { x: M.x + u.x * s, y: M.y + u.y * s }, ts = [];
    for (let k = 0; k < trace.length; k++) {
      const p = trace[k], q = trace[(k + 1) % trace.length], dp = (p.x - P.x) * u.x + (p.y - P.y) * u.y, dq = (q.x - P.x) * u.x + (q.y - P.y) * u.y;
      if ((dp < 0) !== (dq < 0)) {/* half-open rule: a vertex exactly on the disk line counts once (the strict test missed it) */ const f = dp / (dp - dq), X = p.x + (q.x - p.x) * f, Y = p.y + (q.y - p.y) * f; ts.push((X - P.x) * w.x + (Y - P.y) * w.y); }
    }
    ts.sort((a, b) => a - b); let lo = null, hi = null, nPos = 0; for (const t of ts) { if (t <= 0) lo = t; else { nPos++; if (hi === null) hi = t; } }
    // the axis point is inside the polygon iff an odd number of crossings lie on one side (an oblique annulus line may add a crossing near the base)
    if (lo === null || hi === null || nPos % 2 === 0) return { ok: false, reason: `long axis leaves the contour at disk ${i + 1}` };
    widths.push(hi - lo);
  }
  return { ok: true, L, M, apex, u, widths, annulusWidth: dist2(A1, A2) };
}

/** Biplane method of disks: V = pi/4 * sum(a_i * b_i) * (Lmax / N)   (mm^3 -> mL).  `lenMismatchPct` = |La-Lb| / max(La, Lb) (ASE: should be < 10-20 %). */
export function simpsonBiplane(traceA, traceB, N = 20) {
  const a = diskWidths(traceA, N), b = diskWidths(traceB, N); if (!a.ok) return { ok: false, reason: 'view 1: ' + a.reason }; if (!b.ok) return { ok: false, reason: 'view 2: ' + b.reason };
  const Lmax = Math.max(a.L, b.L); let s = 0; for (let i = 0; i < N; i++) s += a.widths[i] * b.widths[i];
  return { ok: true, volumeMl: Math.PI / 4 * s * (Lmax / N) / 1000, lenA: a.L, lenB: b.L, lenMismatchPct: 100 * Math.abs(a.L - b.L) / Lmax, N, widthsA: a.widths, widthsB: b.widths };
}
/** Single-plane method of disks (reference only): V = pi/4 * sum(d_i^2) * L / N */
export function simpsonSingle(trace, N = 20) { const a = diskWidths(trace, N); if (!a.ok) return a; let s = 0; for (const w of a.widths) s += w * w; return { ok: true, volumeMl: Math.PI / 4 * s * (a.L / N) / 1000, L: a.L }; }

export function fractionalShortening(lvidD, lvidS) { if (!(lvidD > 0) || !(lvidS >= 0) || lvidS > lvidD) return NaN; return 100 * (lvidD - lvidS) / lvidD; }
export function ejectionFraction(edv, esv) { if (!(edv > 0) || !(esv >= 0) || esv > edv) return NaN; return 100 * (edv - esv) / edv; }

/** Why a trace cannot be used (educational feedback).  Empty list = usable. */
export function traceProblems(trace, map, scan) {
  const out = []; if (!Array.isArray(trace) || trace.length < 6) return [reason('trFew', {}, 'too few points (need at least 6: annulus, wall..., apex..., annulus)')];
  for (const p of trace) { const c = classifyPoint(map, scan, p); if (c !== 'ok') { out.push(c === 'outside_sector' ? reason('ptOutside', {}, 'a point lies outside the image') : reason('ptUnknown', {}, 'a point lies in a region whose acoustic path is unknown (outside the CT range)')); break; } }
  if (selfIntersects(trace)) out.push(reason('trCross', {}, 'the trace crosses itself'));
  const area = polygonArea(trace); if (area < 300) out.push(reason('trArea', {}, 'enclosed area is too small (< 3 cm²)'));
  const d = diskWidths(trace); if (!d.ok) out.push(reason('trAxisBad', {}, d.reason)); else { if (d.L < 40) out.push(reason('trShort', {}, 'long axis shorter than 40 mm')); if (d.annulusWidth < 15 || d.annulusWidth > 55) out.push(reason('trAnnW', {}, 'annulus width outside 15-55 mm')); }
  return out;
}

// ---------------------------------------------------------------- orientation of a measurement relative to a model axis
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], crs = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const n = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
export const planeNormal = (pose) => unit(crs(pose.d, pose.e1));

/** Classify the scan plane relative to an organ axis: 'long' (axis lies in the plane within tolTilt), 'short' (axis ⟂ plane within tolTilt) or 'oblique'. */
export function planeKind(pose, axis, tolDeg = 20) {
  const n = planeNormal(pose), c = Math.abs(dot(n, unit(axis))), inPlaneDeg = Math.asin(Math.min(1, c)) / D2R;   // angle between axis and the plane
  if (inPlaneDeg <= tolDeg) return { kind: 'long', angleToPlaneDeg: inPlaneDeg };
  if (90 - inPlaneDeg <= tolDeg) return { kind: 'short', angleToPlaneDeg: inPlaneDeg };
  return { kind: 'oblique', angleToPlaneDeg: inPlaneDeg };
}

/** Validity of a wall-to-wall dimension (LVIDd/s, IVSd, LVPWd, IVC diameter): the line must be ⟂ the organ axis (long-axis plane) or lie in a short-axis plane; the plane must not be oblique.
 *  Returns {valid, reasons[], kind, perpDeg}. `a3`,`b3` = 3-D end points. */
export const MIN_LEN_MM = 1.0;   // below this the two end points are the same point at the resolution of the model (1 mm voxels)
export function dimensionValidity(pose, axis, a3, b3, { tolDeg = 20 } = {}) {
  const reasons = [], lenMm = Math.hypot(...sub(b3, a3)); if (!(lenMm >= MIN_LEN_MM)) return { valid: false, reasons: [reason('zeroLen', { mm: Number.isFinite(lenMm) ? +lenMm.toFixed(2) : 0 }, `the two points coincide or are closer than ${MIN_LEN_MM} mm: not a measurement`)], kind: 'none', angleToAxisDeg: NaN, perpDeg: NaN };
  const pk = planeKind(pose, axis, tolDeg), m = unit(sub(b3, a3)), cosAx = Math.abs(dot(m, unit(axis))), perpDeg = 90 - Math.acos(Math.min(1, cosAx)) / D2R * 1;   // 90 = exactly perpendicular
  const angToAxis = Math.acos(Math.min(1, cosAx)) / D2R;
  if (pk.kind === 'oblique') reasons.push(reason('oblique', { deg: Math.round(pk.angleToPlaneDeg), tol: tolDeg }, `oblique plane: the organ axis makes ${pk.angleToPlaneDeg.toFixed(0)}° with the scan plane (needs < ${tolDeg}° for a long-axis or > ${90 - tolDeg}° for a short-axis view)`));
  if (pk.kind === 'long' && angToAxis < 90 - tolDeg) reasons.push(reason('notPerp', { deg: Math.round(angToAxis), tol: tolDeg }, `the measurement line is ${angToAxis.toFixed(0)}° from the organ axis (must be within ${tolDeg}° of perpendicular)`));
  return { valid: reasons.length === 0, reasons, kind: pk.kind, angleToAxisDeg: angToAxis, perpDeg };
}

/** Cardiac-phase check: is `phaseIdx` close to end-diastole / end-systole of the model's LV volume curve (ml[] per source phase)?  tol = fraction of the volume range. */
export function phaseRole(ml, phaseIdx, tol = 0.05) {
  const mx = Math.max(...ml), mn = Math.min(...ml), v = ml[((phaseIdx % ml.length) + ml.length) % ml.length], r = mx - mn;
  return { isED: v >= mx - tol * r, isES: v <= mn + tol * r, vMl: v, edMl: mx, esMl: mn };
}

/** Reference (3-D model) LV volume with the same definition as the 2-D trace: cavity voxels (label 1) on the apical side of the mitral annulus plane. */
export const LV_CAVITY = (l) => l === 1 || l === 11;   // Phase 5.1: papillary muscle (label 11) is inside the LV cavity (manifest: 'counts as LV cavity for volumes'); clinical endocardial tracing also includes papillary muscles in the cavity
export function lvReference(vol, phase, mitral /* {c, n} with n pointing toward the apex */, label = LV_CAVITY) {
  const off = phase * vol.stride, h = vol.h; let n = 0, sx = 0, sy = 0, sz = 0; const c = mitral.c, nn = mitral.n, pts = [];
  for (let k = 0; k < vol.nz; k++) for (let j = 0; j < vol.ny; j++) { const row = off + (k * vol.ny + j) * vol.nx; for (let i = 0; i < vol.nx; i++) if (label(vol.data[row + i])) {
    const x = vol.ox + i * h, y = vol.oy + j * h, z = vol.oz + k * h; if ((x - c[0]) * nn[0] + (y - c[1]) * nn[1] + (z - c[2]) * nn[2] <= 0) continue; n++; sx += x; sy += y; sz += z; } }
  // apex = farthest cavity voxel from the annulus centre (second pass)
  let best = -1, apex = null; if (n) for (let k = 0; k < vol.nz; k += 1) for (let j = 0; j < vol.ny; j += 1) { const row = off + (k * vol.ny + j) * vol.nx; for (let i = 0; i < vol.nx; i += 1) if (label(vol.data[row + i])) {
    const x = vol.ox + i * h, y = vol.oy + j * h, z = vol.oz + k * h; if ((x - c[0]) * nn[0] + (y - c[1]) * nn[1] + (z - c[2]) * nn[2] <= 0) continue; const d = (x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2; if (d > best) { best = d; apex = [x, y, z]; } } }
  return { volumeMl: n * h ** 3 / 1000, voxels: n, apex, centroid: n ? [sx / n, sy / n, sz / n] : null, lengthMm: apex ? Math.sqrt(best) : null };
}

/** Educational check that a measurement labelled ED / ES was taken at the right part of the cycle.  expected: 'ED' | 'ES' */
export function checkPhaseRole(ml, phaseIdx, expected, tol = 0.05) {
  const r = phaseRole(ml, phaseIdx, tol), ok = expected === 'ED' ? r.isED : r.isES;
  const swapped = (expected === 'ED' && r.isES) || (expected === 'ES' && r.isED);
  return { ok, role: r.isED ? 'ED' : r.isES ? 'ES' : 'other', reason: ok ? '' : reason('phaseRole', { want: expected, got: r.isED ? 'ED' : r.isES ? 'ES' : 'other', v: Math.round(r.vMl), ed: Math.round(r.edMl), es: Math.round(r.esMl), swapped: swapped ? 1 : 0 }, `this phase is not ${expected === 'ED' ? 'end-diastole' : 'end-systole'} (LV volume ${r.vMl.toFixed(0)} mL; ED ${r.edMl.toFixed(0)} / ES ${r.esMl.toFixed(0)} mL)${expected === 'ED' && r.isES ? ' - it looks like end-systole: ED and ES may have been swapped' : ''}${expected === 'ES' && r.isED ? ' - it looks like end-diastole: ED and ES may have been swapped' : ''}`) };
}
