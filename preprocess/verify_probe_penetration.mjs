// Probe-vs-body-surface verification (Phase 3.2).  Replaces the weak "air 2 mm directly behind the probe" criterion by a signed distance to the body surface.
//   depth(q) = signed distance of a point to the body surface of the thorax grid (exact distance to the union of voxel cubes; > 0 inside the body, < 0 in air = gap).
//   Per pose (the same pose the app uses: applyOffsets -> snapPoseToSkin):
//     tip_depth        depth at the probe tip (the snap puts the tip 0.5 mm inside by design)
//     axis_pen         deepest body penetration of the probe BODY along its axis (points 0..8 mm behind the tip, along -beam)  <- the real-penetration measure (replaces 'air 2 mm behind')
//     face_max_pen/gap footprint of a flat face (+-FOOT_X lateral, +-FOOT_N elevation), reported ONLY for incidence <= 20 deg: at oblique incidence a flat face necessarily cuts the surface (the app models a point/line contact, not a flat face), so the numbers would measure geometry, not a defect
//     incidence        angle between the beam and the inward surface normal; ahead_tissue = the 4 mm of beam in front of the tip are body
//   Tolerances (stated, not tuned): grid quantisation of the nearest-voxel surface = h*sqrt(3)/2 = 1.73 mm (h = 2 mm); snap offset 0.5 mm.  TOL = 2.3 mm.  A "real penetration" is depth > TOL.
//   The old criterion (air 2 mm behind the tip along -d) is evaluated for the same poses: the report lists how many poses the old criterion rejects and shows that every one of them has
//   max penetration <= TOL, i.e. the relaxation hides no real penetration.
//   usage: node preprocess/verify_probe_penetration.mjs <appDataDir> <out.json>   env: N (random poses per view, default 300)
import fs from 'node:fs';
import { loadThorax } from '../tests/tools/node_bundle.mjs';
import { makePose, applyOffsets, v3 } from '../app/js/engine.js';
import { snapPoseToSkin, skinNormal } from '../app/js/thorax.js';
const [dir, out] = process.argv.slice(2); const th = loadThorax(dir); const V = th.manifest.views || {}; const N = +process.env.N || 300; const h = th.h, TOL = 0.5 + h * Math.sqrt(3) / 2 + 0.1, MAXINC = 55;
const FOOT_X = 12, FOOT_N = 3;
const depth = (q) => th.signedDepth(q);   // the same implementation the app and the E2E test use (app/js/thorax.js)
function evalPose(p) {
  const nrm = skinNormal(th, p.p), inc = Math.acos(Math.max(-1, Math.min(1, -v3.dot(nrm, p.d)))) * 180 / Math.PI, n = v3.cross(p.e1, p.d); let maxPen = -1e9, maxGap = 0;
  for (let a = -FOOT_X; a <= FOOT_X; a += 4) for (let b = -FOOT_N; b <= FOOT_N; b += 3) { const q = v3.add(p.p, v3.add(v3.mul(p.e1, a), v3.mul(n, b))), dp = depth(q); maxPen = Math.max(maxPen, dp); maxGap = Math.max(maxGap, -dp); }
  let axisPen = -1e9; for (const t of [0, 1, 2, 4, 6, 8]) axisPen = Math.max(axisPen, depth(v3.sub(p.p, v3.mul(p.d, t))));
  const tip = depth(p.p), behind = v3.sub(p.p, v3.mul(p.d, 2)), oldOK = th.labelAt(behind[0], behind[1], behind[2]) === 0, ahead = [1, 2, 3, 4].every((t) => th.inBody(p.p[0] + p.d[0] * t, p.p[1] + p.d[1] * t, p.p[2] + p.d[2] * t));
  return { tip, maxPen: inc <= 20 ? maxPen : null, maxGap: inc <= 20 ? maxGap : null, axisPen, inc, oldOK, ahead };
}
let seed = 1234; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; const rows = [], perView = {}; let snapFail = 0, tooOblique = 0, total = 0;
const RANGE = { dx: 25, dn: 18, rot: 30, tilt: 25, fan: 25 };
for (const [name, v] of Object.entries(V)) {
  const base = makePose(v.p, v.e1, v.d), list = [{ o: {}, tag: 'view' }]; for (let i = 0; i < N; i++) list.push({ o: Object.fromEntries(Object.keys(RANGE).map((k) => [k, (rnd() * 2 - 1) * RANGE[k]])), tag: 'rand' });
  const acc = []; for (const { o, tag } of list) {
    total++; const raw = applyOffsets(base, { ...o, dd: 0 }), sp = snapPoseToSkin(th, raw); if (!sp) { snapFail++; continue; }
    const r = evalPose(sp); if (r.inc > MAXINC) { tooOblique++; continue; } r.tag = tag; r.view = name; acc.push(r); rows.push(r); }
  const a = acc.map((r) => r.axisPen), t = acc.map((r) => r.tip), q = (arr, f) => { const s = [...arr].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(2) : null; };
  perView[name] = { poses: acc.length, view_pose: acc[0] ? { tip_depth: +acc[0].tip.toFixed(2), axis_pen: +acc[0].axisPen.toFixed(2), incidence_deg: +acc[0].inc.toFixed(1) } : null, tip_depth: { p50: q(t, 0.5), p99: q(t, 0.99), max: q(t, 1) }, axis_pen: { p50: q(a, 0.5), p99: q(a, 0.99), max: q(a, 1) }, incidence_deg: { p50: q(acc.map((r) => r.inc), 0.5), max: q(acc.map((r) => r.inc), 1) } };
}
const face = rows.filter((r) => r.maxPen !== null), oldFail = rows.filter((r) => !r.oldOK), real = rows.filter((r) => r.axisPen > TOL), floating = rows.filter((r) => r.tip < -1.0), noAhead = rows.filter((r) => !r.ahead);
const res = { tolerance_mm: +TOL.toFixed(2), tolerance_note: '0.5 mm snap offset + h*sqrt(3)/2 grid quantisation + 0.1', foot_mm: { lateral: FOOT_X, elevation: FOOT_N }, poses_requested: total, snap_failures_rejected: snapFail, too_oblique_rejected: tooOblique, poses_evaluated: rows.length,
  tip_depth_mm: { min: +Math.min(...rows.map((r) => r.tip)).toFixed(2), max: +Math.max(...rows.map((r) => r.tip)).toFixed(2) }, axis_penetration_mm: { max: +Math.max(...rows.map((r) => r.axisPen)).toFixed(2), p99: +[...rows.map((r) => r.axisPen)].sort((x, y) => x - y)[Math.floor(0.99 * rows.length)].toFixed(2) }, face_incidence_le_20: { poses: face.length, max_penetration_mm: face.length ? +Math.max(...face.map((r) => r.maxPen)).toFixed(2) : null, max_gap_mm: face.length ? +Math.max(...face.map((r) => r.maxGap)).toFixed(2) : null },
  real_penetrations_over_tolerance: real.length, tip_floating_in_air_over_1mm: floating.length, no_tissue_in_4mm_ahead: noAhead.length,
  old_criterion_rejected: oldFail.length, old_criterion_rejected_max_axis_penetration_mm: oldFail.length ? +Math.max(...oldFail.map((r) => r.axisPen)).toFixed(2) : null, old_criterion_rejected_max_incidence_deg: oldFail.length ? +Math.max(...oldFail.map((r) => r.inc)).toFixed(1) : null, relaxation_hides_real_penetration: oldFail.some((r) => r.axisPen > TOL), per_view: perView };
fs.writeFileSync(out, JSON.stringify(res, null, 1));
console.log(`poses ${rows.length} (snap fail ${snapFail}, too oblique ${tooOblique}) | tip depth ${res.tip_depth_mm.min}..${res.tip_depth_mm.max} mm | axis penetration max ${res.axis_penetration_mm.max} mm p99 ${res.axis_penetration_mm.p99} (tol ${res.tolerance_mm}) | face(inc<=20) ${JSON.stringify(res.face_incidence_le_20)}`);
console.log(`real penetrations > tol: ${real.length} | tip floating > 1 mm: ${floating.length} | no tissue ahead: ${noAhead.length} | old criterion rejects ${oldFail.length} (their max axis penetration ${res.old_criterion_rejected_max_axis_penetration_mm} mm, max incidence ${res.old_criterion_rejected_max_incidence_deg}) -> relaxation hides real penetration: ${res.relaxation_hides_real_penetration}`);
