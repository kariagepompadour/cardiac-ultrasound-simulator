// Phase 5.1: measurement validity logic that needs the 3-D model (pure functions; the model / scan are passed in as closures or arrays, no DOM).
//
//   * reason()            localisable reason objects (a String with .code / .params, so old regex tests on the text still work)
//   * classifyWall()      septum vs left-ventricular posterior (free) wall vs other, papillary-muscle exclusion, level and direction   (review 2)
//   * fsCorrespondence()  are LVIDd and LVIDs the SAME anatomical measurement at ED and ES?                                            (review 3)
//   * endocardialEval()   how well does a hand trace follow the endocardium of the 3-D model cut by the scan plane?                   (review 4)
//   * pathValidity()      whole segments / traces / enclosed regions must be observable (not outside the sector, not unknown, not shadowed) (review 7)
//
// Everything here is an EDUCATIONAL consistency check against the composite model.  The tolerances are set from the model resolution (1 mm voxels, ~0.6 mm
// display samples) and the image properties, NOT from clinical guidelines; they are not universal clinical criteria.
import { diskWidths, polygonArea, dist2, reason } from './measure.js';
export { reason };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const norm = (a) => Math.hypot(a[0], a[1], a[2]), unit = (a) => { const n = norm(a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const D2R = Math.PI / 180;
export const isCavity = (l) => l === 1 || l === 11;           // LV cavity incl. the supplemented papillary muscles (manifest: "counts as LV cavity for volumes")

/** centroid of all voxels of phase `idx` for which pred(label) holds */
export function centroidOf(vol, idx, pred) {
  let n = 0, cx = 0, cy = 0, cz = 0; const off = idx * vol.stride, h = vol.h;
  for (let k = 0; k < vol.nz; k++) for (let j = 0; j < vol.ny; j++) { const row = off + (k * vol.ny + j) * vol.nx; for (let i = 0; i < vol.nx; i++) if (pred(vol.data[row + i])) { n++; cx += vol.ox + i * h; cy += vol.oy + j * h; cz += vol.oz + k * h; } }
  return n ? { n, c: [cx / n, cy / n, cz / n] } : null;
}

// =====================================================================================================================  walls (review 2)
export const WALL = {
  levelMin: 0.10, levelMax: 0.60,   // fraction of the annulus->apex length: basal to mid cavity (chordal level); below 10 % = annulus / valve region, above 60 % = papillary / apical region
  radialDeg: 25,                     // the line must lie within 25 deg of the local radial direction (a wall thickness is measured across the wall, not obliquely)
  septumCos: 0.35, freeCos: 0.5,     // septum: outward normal within 70 deg of the LV->RV direction;  posterior (free) wall: within 60 deg of the opposite direction
  wallFrac: 0.8, marchMm: 14,        // >= 80 % of the line inside wall labels (5, 6); the RV is searched up to 14 mm beyond the epicardial end
};

/** ctx = { lab3(x,y,z) -> heart label, axis (unit, annulus->apex), mitralC, length (mm), lvC, rvC }.  a3,b3 = 3-D end points.
 *  Returns { kind: 'septum' | 'posterior' | 'other' | 'none', ... } plus measurements (level, radialDeg, papillary, wallFrac, rvHit, cosRho). */
export function classifyWall(ctx, a3, b3) {
  const m = unit(sub(b3, a3)), L = norm(sub(b3, a3)), at = (p, t) => add(p, mul(m, t)), lab = ctx.lab3, out = { kind: 'none', L };
  const cavAt = (p, dir) => { let n = 0; for (const t of [1.5, 3, 4.5]) { const q = add(p, mul(dir, t)); if (isCavity(lab(q[0], q[1], q[2]))) n++; } return n >= 2; };
  const endoA = cavAt(a3, mul(m, -1)), endoB = cavAt(b3, m); out.endoA = endoA; out.endoB = endoB;
  if (endoA === endoB) { out.kind = 'none'; out.why = endoA ? 'both' : 'neither'; return out; }          // a wall line has the LV cavity beyond exactly ONE end
  const endo = endoA ? a3 : b3, epi = endoA ? b3 : a3, rad = unit(sub(epi, endo)); out.endo = endo; out.epi = epi;
  // tissue along the line
  let nWall = 0, nPap = 0, n = 0; for (let s = 0; s <= 24; s++) { const q = at(a3, L * s / 24), l = lab(q[0], q[1], q[2]); n++; if (l === 5 || l === 6) nWall++; if (l === 11) nPap++; }
  out.wallFrac = nWall / n; out.papillary = nPap > 0;
  // papillary muscle at the endocardial end (the supplemented muscle sits inside the cavity label): look 3 mm into the cavity
  { let pn = 0; for (const t of [1, 2, 3]) { const q = add(endo, mul(rad, -t)); if (lab(q[0], q[1], q[2]) === 11) pn++; } if (pn) out.papillary = true; }
  // what lies beyond the epicardial end?  RV cavity (label 2) behind the wall = septum
  out.rvHit = false; out.beyond = 0; for (let t = 1; t <= WALL.marchMm; t++) { const q = add(epi, mul(rad, t)), l = lab(q[0], q[1], q[2]); if (l === 5 || l === 6) continue; out.beyond = l; out.rvHit = l === 2; break; }
  // geometry relative to the LV axis and the LV->RV direction
  const ax = ctx.axis, rho0 = sub(ctx.rvC, ctx.lvC), rho = unit(sub(rho0, mul(ax, dot(rho0, ax)))), radP = unit(sub(rad, mul(ax, dot(rad, ax))));
  out.cosRho = dot(radP, rho);
  const mid = mul(add(a3, b3), 0.5), s = dot(sub(mid, ctx.mitralC), ax) / ctx.length; out.level = s;
  const onAxis = add(ctx.mitralC, mul(ax, dot(sub(mid, ctx.mitralC), ax))), radial = unit(sub(mid, onAxis)); out.radialDeg = Math.acos(Math.min(1, Math.abs(dot(m, radial)))) / D2R;
  out.kind = out.rvHit && out.cosRho >= WALL.septumCos ? 'septum' : (!out.rvHit && out.cosRho <= -WALL.freeCos ? 'posterior' : 'other');
  return out;
}

/** reasons why a wall line registered as `want` ('septum' | 'posterior') is not valid; [] = valid */
export function wallReasons(c, want) {
  const r = [];
  if (c.kind === 'none') { r.push(reason('wallEnds', {}, 'the line does not run across a wall: the LV cavity must lie beyond exactly one end (the endocardial border) and tissue beyond the other')); return r; }
  if (c.papillary) r.push(reason('papillary', {}, 'the line includes / starts at a papillary muscle - papillary muscles are not part of the wall thickness'));
  if (c.wallFrac < WALL.wallFrac) r.push(reason('wallTissue', { pct: Math.round(100 * c.wallFrac) }, `only ${(100 * c.wallFrac).toFixed(0)} % of the line lies in myocardium / wall labels`));
  if (c.kind !== want) {
    const name = c.kind === 'septum' ? 'septum' : c.kind === 'posterior' ? 'posterior (free) wall' : 'a wall that is neither the septum nor the posterior wall';
    r.push(reason(want === 'septum' ? 'notSeptum' : 'notPosterior', { got: c.kind, rv: c.rvHit ? 1 : 0 }, `this is ${name}, not the ${want === 'septum' ? 'interventricular septum (IVSd)' : 'left-ventricular posterior wall (LVPWd)'}: ${c.rvHit ? 'the RV cavity lies behind it' : 'no RV cavity lies behind it'} (direction relative to the LV->RV axis cos = ${c.cosRho.toFixed(2)})`));
  }
  if (c.level < WALL.levelMin || c.level > WALL.levelMax) r.push(reason('wallLevel', { pct: Math.round(100 * c.level), lo: 100 * WALL.levelMin, hi: 100 * WALL.levelMax }, `measurement level ${(100 * c.level).toFixed(0)} % of the LV length from the mitral annulus (expected ${100 * WALL.levelMin}-${100 * WALL.levelMax} %: basal to mid cavity)`));
  if (c.radialDeg > WALL.radialDeg) r.push(reason('wallDir', { deg: Math.round(c.radialDeg), tol: WALL.radialDeg }, `the line is ${c.radialDeg.toFixed(0)}° from the radial direction of the wall (must be within ${WALL.radialDeg}°: measure across the wall, not obliquely)`));
  return r;
}

// =====================================================================================================================  FS (review 3)
export const FSTOL = {
  planeOffsetMm: 5,     // out-of-plane distance between the two scan planes (a parallel shift of the plane changes the chord through the LV: 5 mm at the LV radius ~25 mm shortens it by < 0.5 mm, larger shifts leave the same anatomical level)
  planeNormalDeg: 10,   // ED and ES must come from the same scan plane (a loop is recorded with a fixed probe); 10 deg = manual probe-repositioning error between two freezes
  levelFrac: 0.10,      // same level along the LV long axis, measured from the mitral annulus (annulus-referenced => independent of the annular descent and of the long-axis shortening); see docs/PHASE5_1.md
  lineDeg: 20,          // the two measurement directions (projected on the plane perpendicular to the LV axis) must agree within 20 deg
  kindDeg: 15,          // angle between the LV axis and the plane must agree within 15 deg between ED and ES
};
/** d, s = items {kind:'LVIDd'|'LVIDs', pose, a3, b3, phaseIdx, level (fraction), planeKind, angleToPlaneDeg, res:{valid}}; returns {ok, reasons[], dLevel, dNormalDeg, dLineDeg} */
export function fsCorrespondence(d, s, axisAt) {
  const r = [], out = { ok: false, reasons: r };
  if (!d || !s) { r.push(reason('fsNeed', {}, 'needs both LVIDd (end-diastole) and LVIDs (end-systole)')); return out; }
  if (!d.res.valid || !s.res.valid) r.push(reason('fsItemInvalid', { which: !d.res.valid ? 'LVIDd' : 'LVIDs' }, `${!d.res.valid ? 'LVIDd' : 'LVIDs'} is not a valid measurement by itself`));
  const nd = d.pose.n, ns = s.pose.n; out.dNormalDeg = Math.acos(Math.min(1, Math.abs(dot(nd, ns)))) / D2R;
  { const pd = d.pose.p, ps = s.pose.p; out.dPlaneMm = Math.abs(dot(nd, [ps[0] - pd[0], ps[1] - pd[1], ps[2] - pd[2]])); if (out.dPlaneMm > FSTOL.planeOffsetMm) r.push(reason('fsPos', { mm: +out.dPlaneMm.toFixed(1), tol: FSTOL.planeOffsetMm }, `the scan planes of LVIDd and LVIDs are ${out.dPlaneMm.toFixed(1)} mm apart (parallel shift; tolerance ${FSTOL.planeOffsetMm} mm): measure in the same plane`)); }
  if (out.dNormalDeg > FSTOL.planeNormalDeg) r.push(reason('fsPlane', { deg: Math.round(out.dNormalDeg), tol: FSTOL.planeNormalDeg }, `LVIDd and LVIDs come from scan planes ${out.dNormalDeg.toFixed(0)}° apart (must be < ${FSTOL.planeNormalDeg}°: the same plane at ED and ES)`));
  if (d.planeKind !== s.planeKind || Math.abs((d.angleToPlaneDeg || 0) - (s.angleToPlaneDeg || 0)) > FSTOL.kindDeg) r.push(reason('fsKind', { a: d.planeKind, b: s.planeKind }, `the plane relative to the LV axis differs (${d.planeKind} vs ${s.planeKind}): different kinds of view`));
  out.dLevel = Math.abs(d.level - s.level); if (out.dLevel > FSTOL.levelFrac) r.push(reason('fsLevel', { a: Math.round(100 * d.level), b: Math.round(100 * s.level), tol: 100 * FSTOL.levelFrac }, `different level along the LV long axis: ${(100 * d.level).toFixed(0)} % (ED) vs ${(100 * s.level).toFixed(0)} % (ES) from the mitral annulus (tolerance ${100 * FSTOL.levelFrac} points)`));
  const ax = axisAt ? axisAt(d, s) : null;
  if (ax) { const dm = unit(sub(d.b3, d.a3)), sm = unit(sub(s.b3, s.a3)), pd = unit(sub(dm, mul(ax.d, dot(dm, ax.d)))), ps = unit(sub(sm, mul(ax.s, dot(sm, ax.s)))); out.dLineDeg = Math.acos(Math.min(1, Math.abs(dot(pd, ps)))) / D2R; if (out.dLineDeg > FSTOL.lineDeg) r.push(reason('fsDir', { deg: Math.round(out.dLineDeg), tol: FSTOL.lineDeg }, `the two measurement lines point in different directions (${out.dLineDeg.toFixed(0)}° apart; tolerance ${FSTOL.lineDeg}°): different wall pair`)); }
  out.ok = r.length === 0; return out;
}

// =====================================================================================================================  endocardial trace (review 4, 5, 9)
export const ENDO = {
  meanMm: 2.5, p95Mm: 5.0, localMm: 6.0, runMm: 5.0,   // mean / 95th percentile / local excursion (>= 5 mm long run beyond 6 mm).  Set from the model resolution: 1 mm voxels, <= 1 mm boundary position uncertainty, ~1.5 mm display blur
  recall: 0.85, leak: 0.12,                              // >= 85 % of the true cavity area enclosed; <= 12 % of the enclosed area outside the cavity
  annulusMm: 10, endWallMm: 4, apexMm: 8,                               // annulus end points within 10 mm of the best-fit annulus plane (the annulus is saddle-shaped, literature height ~8 +/- 2 mm: Codex C4) / apex within 8 mm of the model's
  shortWarn: 0.10, shortErr: 0.20, axisDeg: 20,          // foreshortening: warn at 10 %, invalid at 20 %; the plane must contain the LV axis within 20 deg
  step: 1.0,
};
const inPoly = (poly, x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) c = !c; } return c; };
export const densify = (pts, step = 1, closed = false) => { const out = []; const n = closed ? pts.length : pts.length - 1; for (let i = 0; i < n; i++) { const p = pts[i], q = pts[(i + 1) % pts.length], L = dist2(p, q), m = Math.max(1, Math.ceil(L / step)); for (let k = 0; k < m; k++) out.push({ x: p.x + (q.x - p.x) * k / m, y: p.y + (q.y - p.y) * k / m, i: i + k / m }); } if (!closed) out.push({ ...pts[pts.length - 1], i: pts.length - 1 }); return out; };

/** trace: [A1 ... A2] in sector mm.  env = { isCav(x,y), apical(x,y), bbox:{x0,x1,y0,y1}, ringPts:[{x,y}], trueApex:{x,y}|null, len3dMm, axisAngleDeg } (all in the plane of the trace) */
export function endocardialEval(trace, env, tol = ENDO) {
  const errors = [], warns = [], met = {}; const st = tol.step, B = env.bbox, nx = Math.ceil((B.x1 - B.x0) / st) + 1, ny = Math.ceil((B.y1 - B.y0) / st) + 1;
  const cav = new Uint8Array(nx * ny), apc = new Uint8Array(nx * ny); let nTrue = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = B.x0 + i * st, y = B.y0 + j * st, c = env.isCav(x, y) ? 1 : 0; cav[j * nx + i] = c; if (c && env.apical(x, y)) { apc[j * nx + i] = 1; nTrue++; } }
  // boundary = the MIDPOINT between a cavity cell and each non-cavity neighbour cell (the cell centres alone would put the boundary ~st/2 inside the cavity: a systematic +0.5 mm bias for traces outside, -0.5 mm inside)
  const bnd = []; for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) if (cav[j * nx + i]) { const x = B.x0 + i * st, y = B.y0 + j * st; if (!cav[j * nx + i - 1]) bnd.push([x - st / 2, y]); if (!cav[j * nx + i + 1]) bnd.push([x + st / 2, y]); if (!cav[(j - 1) * nx + i]) bnd.push([x, y - st / 2]); if (!cav[(j + 1) * nx + i]) bnd.push([x, y + st / 2]); }
  if (!bnd.length || nTrue < 50) { errors.push(reason('noCavity', {}, 'the left-ventricular cavity of the model is (almost) not in this scan plane')); return { ok: false, errors, warns, metrics: met, runs: [] }; }
  const D = densify(trace, st, false), dist = new Float64Array(D.length), side = new Int8Array(D.length);
  for (let k = 0; k < D.length; k++) { let b = 1e9; for (const q of bnd) { const d = (D[k].x - q[0]) ** 2 + (D[k].y - q[1]) ** 2; if (d < b) b = d; } dist[k] = Math.sqrt(b); side[k] = env.isCav(D[k].x, D[k].y) ? -1 : 1; }   // -1 = trace lies inside the cavity (cuts into blood pool), +1 = outside (includes wall / other tissue)
  const sorted = Array.from(dist).sort((a, b) => a - b); met.meanMm = dist.reduce((a, b) => a + b, 0) / dist.length; met.p95Mm = sorted[Math.min(sorted.length - 1, Math.floor(0.95 * sorted.length))]; met.maxMm = sorted[sorted.length - 1];
  // local excursions: runs (>= runMm long) of trace points more than localMm from the endocardium, on one side
  const runs = []; let k0 = -1;
  for (let k = 0; k <= D.length; k++) { const bad = k < D.length && dist[k] > tol.localMm; if (bad && k0 < 0) k0 = k; if (!bad && k0 >= 0) { const len = (k - k0) * st; if (len >= tol.runMm) { let mx = 0, sg = 0; for (let q = k0; q < k; q++) { if (dist[q] > mx) mx = dist[q]; sg += side[q]; } runs.push({ k0, k1: k - 1, lenMm: len, maxMm: mx, kind: sg > 0 ? 'outside' : 'inside', pts: D.slice(k0, k) }); } k0 = -1; } }
  // long axis of the trace (annulus mid -> apex) to name the region
  const dw = diskWidths(trace); met.diskOk = dw.ok;
  const A1 = trace[0], A2 = trace[trace.length - 1], M = dw.ok ? dw.M : { x: (A1.x + A2.x) / 2, y: (A1.y + A2.y) / 2 }, apx = dw.ok ? dw.apex : trace[Math.floor(trace.length / 2)], Lax = Math.max(1, dist2(M, apx)), ux = (apx.x - M.x) / Lax, uy = (apx.y - M.y) / Lax;
  for (const r of runs) { const c = r.pts[Math.floor(r.pts.length / 2)], s = ((c.x - M.x) * ux + (c.y - M.y) * uy) / Lax, cr = (c.x - M.x) * uy - (c.y - M.y) * ux; r.level = s < 0.34 ? 'basal' : s < 0.67 ? 'mid' : 'apical'; r.levelFrac = s; r.side = cr > 0 ? 'imgLeft' : 'imgRight'; }
  met.runs = runs.length;
  // area containment (rasterised polygon = trace closed by the annulus line)
  let nIn = 0, nInTrue = 0, nOut = 0; const poly = trace; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = B.x0 + i * st, y = B.y0 + j * st; if (inPoly(poly, x, y)) { nIn++; if (apc[j * nx + i]) nInTrue++; if (!cav[j * nx + i]) nOut++; } }
  met.recall = nInTrue / nTrue; met.leak = nIn ? nOut / nIn : 1; met.areaMm2 = nIn * st * st; met.trueAreaMm2 = nTrue * st * st;
  // tissue included by mistake (labels beyond the cavity inside the trace) is described by the caller from env.labelAt if available
  if (env.labelAt) { const cnt = {}; let tot = 0; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = B.x0 + i * st, y = B.y0 + j * st; if (inPoly(poly, x, y) && !cav[j * nx + i]) { const l = env.labelAt(x, y); cnt[l] = (cnt[l] || 0) + 1; tot++; } } met.included = cnt; met.includedN = tot; }
  // annulus end points: they must lie at the level of the mitral annulus PLANE (the plane of the model's annulus ring) and on the endocardium.
  // (The model's annulus ring is narrower than the basal LV cavity, so a distance to the ring points would reject every correct trace.)
  if (env.planeDist) { const e1 = Math.abs(env.planeDist(A1.x, A1.y)), e2 = Math.abs(env.planeDist(A2.x, A2.y)); met.annulusPlaneMm = Math.max(e1, e2); met.annulusAvail = true; } else met.annulusAvail = false;
  { const nb = (p) => { let b = 1e9; for (const q of bnd) { const d = (p.x - q[0]) ** 2 + (p.y - q[1]) ** 2; if (d < b) b = d; } return Math.sqrt(b); }; met.endWallMm = Math.max(nb(A1), nb(A2)); }
  if (env.mid && nTrue) { let bd = -1, ap = null; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (apc[j * nx + i]) { const x = B.x0 + i * st, y = B.y0 + j * st, d = (x - env.mid.x) ** 2 + (y - env.mid.y) ** 2; if (d > bd) { bd = d; ap = { x, y }; } } env.trueApex = ap; }
  if (env.trueApex && dw.ok) met.apexErrMm = dist2(env.trueApex, dw.apex);
  if (dw.ok && env.len3dMm) { met.lenMm = dw.L; met.shortening = 1 - dw.L / env.len3dMm; }
  if (env.axisAngleDeg !== undefined && env.axisAngleDeg !== null) met.axisAngleDeg = env.axisAngleDeg;
  // verdicts
  if (met.meanMm > tol.meanMm) errors.push(reason('trMean', { v: +met.meanMm.toFixed(1), tol: tol.meanMm }, `on average the trace is ${met.meanMm.toFixed(1)} mm from the endocardium (tolerance ${tol.meanMm} mm)`));
  if (met.p95Mm > tol.p95Mm) errors.push(reason('trP95', { v: +met.p95Mm.toFixed(1), tol: tol.p95Mm }, `95 % of the trace is within ${met.p95Mm.toFixed(1)} mm of the endocardium (tolerance ${tol.p95Mm} mm)`));
  for (const r of runs) errors.push(reason('trRun', { kind: r.kind, level: r.level, side: r.side, len: Math.round(r.lenMm), max: +r.maxMm.toFixed(1) }, `${r.level} part, ${r.side === 'imgLeft' ? 'left' : 'right'} side of the image: the trace runs up to ${r.maxMm.toFixed(1)} mm ${r.kind === 'outside' ? 'outside the endocardium (it includes myocardium / other tissue)' : 'inside the blood pool (it cuts the cavity off)'} over ${r.lenMm.toFixed(0)} mm`));
  if (met.recall < tol.recall) errors.push(reason('trRecall', { pct: Math.round(100 * met.recall), tol: Math.round(100 * tol.recall) }, `the trace encloses only ${(100 * met.recall).toFixed(0)} % of the LV cavity in this plane (needs >= ${Math.round(100 * tol.recall)} %)`));
  if (met.leak > tol.leak) errors.push(reason('trLeak', { pct: Math.round(100 * met.leak), tol: Math.round(100 * tol.leak) }, `${(100 * met.leak).toFixed(0)} % of the enclosed area is not LV cavity (tissue or another chamber; tolerance ${Math.round(100 * tol.leak)} %)`));
  if (met.annulusAvail && met.annulusPlaneMm > tol.annulusMm) errors.push(reason('trAnnulus', { v: +met.annulusPlaneMm.toFixed(1), tol: tol.annulusMm }, `a mitral-annulus end point is ${met.annulusPlaneMm.toFixed(1)} mm from the plane of the model's mitral annulus (tolerance ${tol.annulusMm} mm)`));
  if (met.endWallMm > tol.endWallMm) errors.push(reason('trEndWall', { v: +met.endWallMm.toFixed(1), tol: tol.endWallMm }, `an annulus end point is ${met.endWallMm.toFixed(1)} mm away from the endocardium (tolerance ${tol.endWallMm} mm): the trace must start and end on the wall at the annulus`));
  if (met.apexErrMm !== undefined && met.apexErrMm > tol.apexMm) errors.push(reason('trApex', { v: +met.apexErrMm.toFixed(1), tol: tol.apexMm }, `the apex of the trace is ${met.apexErrMm.toFixed(1)} mm from the model's apex in this plane (tolerance ${tol.apexMm} mm)`));
  if (met.shortening !== undefined) { if (met.shortening > tol.shortErr) errors.push(reason('trFore', { pct: Math.round(100 * met.shortening) }, `apical foreshortening: the traced long axis is ${(100 * met.shortening).toFixed(0)} % shorter than the model's LV length - the plane does not pass through the apex`)); else if (met.shortening > tol.shortWarn) warns.push(reason('trForeWarn', { pct: Math.round(100 * met.shortening) }, `mild foreshortening: the traced long axis is ${(100 * met.shortening).toFixed(0)} % shorter than the model's LV length`)); }
  if (met.axisAngleDeg !== undefined && met.axisAngleDeg > tol.axisDeg) errors.push(reason('trAxis', { deg: Math.round(met.axisAngleDeg), tol: tol.axisDeg }, `the LV long axis makes ${met.axisAngleDeg.toFixed(0)}° with the scan plane (tolerance ${tol.axisDeg}°): not a long-axis plane`));
  return { ok: errors.length === 0, errors, warns, metrics: met, runs };
}

// =====================================================================================================================  acoustic path (review 7)
export const PATH = { shadowRatio: 0.10, softAttDbMm: 0.07, tgc: 0.03, shadowRunMm: 3.0, step: 0.5, regionFrac: 0.15, boundaryFrac: 0.20 };   // shadow = the two-way gain is < 10 % (-20 dB) of the gain of a bone/lung-free soft-tissue path to the same depth (engine defaults: soft tissue 0.07 dB/mm, tgc 0.03)
/** per-sample classification of the delivered scan:
 *  0 observable | 1 CT-unknown or behind a CT-unknown region (scan.unk 1/2) | 2 strong acoustic shadow (two-way gain < 10 % of a bone/lung-free soft-tissue path)
 *  3 outside the displayed sector | 4 UNDETERMINABLE (no scan / no sample / no gain data: never treated as observable) | 5 outside the delivery grid (scan.unk 3) */
export function sampleState(map, scan, x, y) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !map.inSector(x, y)) return 3;
  if (!scan || !scan.gain) return 4; const s = map.sampleIndex(x, y); if (!s || !(s.k >= 0) || s.k >= scan.gain.length) return 4;
  if (scan.unk) { const u = scan.unk[s.k]; if (u === 3) return 5; if (u) return 1; }
  const r = Math.hypot(x, y), base = Math.pow(10, (-2 * PATH.softAttDbMm * r + PATH.tgc * 2 * r) / 20); if (!(scan.gain[s.k] >= PATH.shadowRatio * base)) return 2;   // NaN gain is also "not observable"
  return 0;
}
const KIND = { 1: 'unknown', 2: 'shadow', 3: 'outside', 4: 'undet', 5: 'grid' };
/** polyline path: every sample along it (0.5 mm) must be observable.  Returns {ok, reasons, counts:{outside,unknown,shadow,undet,grid}, bad:[{i0,i1,kind,lenMm}] } */
export function pathValidity(map, scan, pts, { closed = false, what = 'line' } = {}) {
  const D = densify(pts, PATH.step, closed), cnt = { outside: 0, unknown: 0, shadow: 0, undet: 0, grid: 0 }, bad = []; let cur = null;
  for (let k = 0; k < D.length; k++) {
    const s = sampleState(map, scan, D[k].x, D[k].y), kind = KIND[s] || null; if (kind) cnt[kind]++;
    if (kind && (!cur || cur.kind !== kind)) { if (cur) bad.push(cur); cur = { i0: k, i1: k, kind }; } else if (kind) cur.i1 = k; else if (cur) { bad.push(cur); cur = null; }
  }
  if (cur) bad.push(cur); for (const b of bad) b.lenMm = (b.i1 - b.i0 + 1) * PATH.step;
  const reasons = [], tot = D.length;
  if (cnt.outside) reasons.push(reason('pathOutside', { what }, `part of the ${what} lies outside the image (sector)`));
  if (cnt.grid) reasons.push(reason('pathGrid', { what }, `part of the ${what} lies outside the delivery grid of the scan (no data)`));
  if (cnt.undet) reasons.push(reason('pathUndet', { what }, `whether part of the ${what} can be observed cannot be determined (no scan data): treated as NOT observable`));
  if (cnt.unknown) reasons.push(reason('pathUnknown', { what }, `part of the ${what} passes through a region whose acoustic path is unknown (outside the CT range, or behind it) - an anatomical label may exist there, but it cannot be observed`));
  const shLong = bad.filter((b) => b.kind === 'shadow' && b.lenMm >= PATH.shadowRunMm), shFrac = cnt.shadow / tot;
  if (shLong.length && (what === 'line' || shFrac > PATH.boundaryFrac)) reasons.push(reason('pathShadow', { what, pct: Math.round(100 * shFrac) }, `part of the ${what} (${(100 * shFrac).toFixed(0)} %) lies in a strong acoustic shadow (rib / lung): the structure cannot be identified there even though the model has a label`));
  return { ok: reasons.length === 0, reasons, counts: cnt, bad, shadowFrac: shFrac, n: tot };
}
/** the REGION enclosed by a closed trace (needed for a volume): fraction of unobservable samples (2 mm grid) */
export function regionObservable(map, scan, poly) {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of poly) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  const c = { unk: 0, sh: 0, out: 0, undet: 0, grid: 0 }; let n = 0;
  for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) if (inPoly(poly, x, y)) { n++; const s = sampleState(map, scan, x, y); if (s === 1) c.unk++; else if (s === 2) c.sh++; else if (s === 3) c.out++; else if (s === 4) c.undet++; else if (s === 5) c.grid++; }
  const bad = c.unk + c.sh + c.out + c.undet + c.grid, frac = n ? bad / n : 1, reasons = [], warns = [], par = { pct: Math.round(100 * frac), unk: c.unk, sh: c.sh, out: c.out, undet: c.undet, grid: c.grid };
  const txt = `${(100 * frac).toFixed(0)} % of the traced region cannot be observed (CT-unknown ${c.unk}, shadow ${c.sh}, outside sector ${c.out}, outside delivery grid ${c.grid}, undeterminable ${c.undet} samples): the volume needs the whole cavity to be visible`;
  if (!n || c.undet || frac > PATH.regionFrac) reasons.push(reason('regionBad', par, txt));
  else if (bad) warns.push(reason('regionSome', par, `${(100 * frac).toFixed(0)} % of the traced region is not observable (CT-unknown ${c.unk}, shadow ${c.sh}, outside sector ${c.out}, outside delivery grid ${c.grid}); within the tolerance of ${100 * PATH.regionFrac} % but the volume is partly unobserved`));
  if (c.unk && frac <= PATH.regionFrac && !warns.length && !reasons.length) warns.push(reason('regionSome', par, 'part of the region is CT-unknown'));
  return { ok: reasons.length === 0, frac, reasons, warns, counts: c, n };
}
