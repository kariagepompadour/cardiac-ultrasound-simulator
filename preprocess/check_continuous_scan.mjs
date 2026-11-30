// PLAX -> PSAX_AV -> PSAX_MV -> PSAX_PM -> PSAX_AP continuous-scan check (Phase 3.2).
// The searched view poses are independent optima.  A learner reaches the PSAX levels from PLAX by sliding / rotating / tilting the probe, so the poses must be CLOSE and the
// interpolated sweep between them must keep the probe on the skin (incidence <= 55 deg) with the heart in view.
//   usage: node preprocess/check_continuous_scan.mjs <appDataDir with thorax views> <out.json>
// Metrics per leg: translation (mm), twist about the beam (deg), tilt between beams (deg); for the sweep (STEPS poses): fraction of steps with a valid on-skin pose, max incidence,
// min / mean heart-visible fraction (phase 0 and 15), max step translation (mm) and rotation (deg).
import fs from 'node:fs';
import { loadBundle, loadThorax } from '../tests/tools/node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose, v3 } from '../app/js/engine.js';
import { Structures } from '../app/js/structures.js';
import { snapPoseToSkin, skinNormal } from '../app/js/thorax.js';
import { checkView, EVAL_GEOM } from '../app/js/viewcheck.js';
const [dir, out] = process.argv.slice(2); const STEPS = +process.env.STEPS || 48, MAXINC = 55;
const { manifest: M, vol } = loadBundle(dir); const th = loadThorax(dir); const eng = new ScanEngine(vol), S = new Structures(M); const V = th.manifest.views;
const CHAIN = ['PLAX', 'PSAX_AV', 'PSAX_MV', 'PSAX_PM', 'PSAX_AP'];
const states = {}, surfs = {};
function stateAt(k) { if (!states[k]) { S.update(k / 30); states[k] = { open: { ...S.open }, thorax: true }; surfs[k] = { surfaces: S.surfaces.map((s) => ({ ...s, verts: Float32Array.from(s.verts) })), segments: { ...S.segments, verts: Float32Array.from(S.segments.verts) } }; } }
const deg = (r) => r * 180 / Math.PI, ang = (a, b) => deg(Math.acos(Math.max(-1, Math.min(1, v3.dot(v3.unit(a), v3.unit(b))))));
function slerp(a, b, t) { const w = Math.acos(Math.max(-1, Math.min(1, v3.dot(a, b)))); if (w < 1e-4) return a; const s = Math.sin(w); return v3.add(v3.mul(a, Math.sin((1 - t) * w) / s), v3.mul(b, Math.sin(t * w) / s)); }
function twist(pa, pb) { const e = v3.sub(pb.e1, v3.mul(pa.d, v3.dot(pb.e1, pa.d))); const ep = v3.sub(pa.e1, v3.mul(pa.d, v3.dot(pa.e1, pa.d))); const c = v3.dot(v3.unit(e), v3.unit(ep)), s = v3.dot(v3.cross(v3.unit(ep), v3.unit(e)), pa.d); return deg(Math.atan2(s, c)); }
const poseOf = (v) => makePose(v.p, v.e1, v.d);
const g = sectorGeometry({ depth: 190, halfDeg: 45, ...EVAL_GEOM });
// skin normals from a 2 mm label grid are noisy at voxel steps: the incidence is the MEDIAN over the pose and 4 neighbouring contact points (+-2 mm along the plane axes), r = 6 mm
function smoothIncidence(sp) {
  const nn = v3.unit(v3.cross(sp.e1, sp.d)), pts = [sp.p, v3.add(sp.p, v3.mul(sp.e1, 2)), v3.sub(sp.p, v3.mul(sp.e1, 2)), v3.add(sp.p, v3.mul(nn, 2)), v3.sub(sp.p, v3.mul(nn, 2))];
  const a = pts.map((q) => { const n = skinNormal(th, q); return deg(Math.acos(Math.max(-1, Math.min(1, -v3.dot(n, sp.d))))); }).sort((x, y) => x - y); return a[2];
}
function visAt(pose, ks) { let mn = 9, sum = 0; for (const k of ks) { stateAt(k); const sc = eng.render(k, pose, g, { structs: surfs[k], thorax: th }); const r = checkView('PLAX', sc, g, states[k]); const f = r.detail.visibility ? r.detail.visibility.frac : 0; mn = Math.min(mn, f); sum += f; } return { min: mn, mean: sum / ks.length }; }
const res = { chain: CHAIN, steps: STEPS, legs: {}, summary: {} };
let worstVis = 9, allValid = true, maxInc = 0, totTrans = 0;
for (let i = 0; i + 1 < CHAIN.length; i++) {
  const A = V[CHAIN[i]], B = V[CHAIN[i + 1]]; const leg = `${CHAIN[i]}->${CHAIN[i + 1]}`;
  if (!A || !B) { res.legs[leg] = { failed: 'view missing' }; allValid = false; continue; }
  const pa = poseOf(A), pb = poseOf(B); let valid = 0, minVis = 9, sumVis = 0, maxStepT = 0, maxStepR = 0, mInc = 0, prev = null; const trace = [];
  for (let s = 0; s <= STEPS; s++) {
    const t = s / STEPS, d = v3.unit(slerp(pa.d, pb.d, t)), e1 = v3.unit(slerp(pa.e1, pb.e1, t)), p = v3.add(v3.mul(pa.p, 1 - t), v3.mul(pb.p, t));
    const raw = makePose(p, e1, d), sp = snapPoseToSkin(th, raw, { back: 60, fwd: 60 }); let ok = false, inc = null, vis = null;
    if (sp) { inc = smoothIncidence(sp); ok = inc <= MAXINC; }
    if (ok) { valid++; mInc = Math.max(mInc, inc); const v = visAt(sp, [0, 15]); vis = v.min; minVis = Math.min(minVis, v.min); sumVis += v.mean; if (prev) { maxStepT = Math.max(maxStepT, v3.norm(v3.sub(sp.p, prev.p))); maxStepR = Math.max(maxStepR, ang(sp.d, prev.d)); } prev = sp; }
    if (s % 8 === 0) trace.push({ t: +t.toFixed(3), on_skin: ok, incidence: inc === null ? null : +inc.toFixed(1), heart_visible_min: vis === null ? null : +vis.toFixed(2) });
  }
  const n = STEPS + 1; const L = { translation_mm: +v3.norm(v3.sub(B.p, A.p)).toFixed(1), twist_deg: +twist(pa, pb).toFixed(1), tilt_deg: +ang(pa.d, pb.d).toFixed(1), valid_fraction: +(valid / n).toFixed(3), max_incidence_deg: +mInc.toFixed(1),
    heart_visible_min: valid ? +minVis.toFixed(3) : null, heart_visible_mean: valid ? +(sumVis / valid).toFixed(3) : null, max_step_translation_mm: +maxStepT.toFixed(2), max_step_rotation_deg: +maxStepR.toFixed(2), trace };
  res.legs[leg] = L; allValid = allValid && valid === n; worstVis = Math.min(worstVis, valid ? minVis : 0); maxInc = Math.max(maxInc, mInc); totTrans += L.translation_mm;
  console.log(leg.padEnd(18), 'transl', L.translation_mm, 'mm  twist', L.twist_deg, ' tilt', L.tilt_deg, ' valid', L.valid_fraction, ' maxInc', L.max_incidence_deg, ' heartVis min', L.heart_visible_min);
}
res.summary = { all_steps_on_skin_valid: allValid, min_heart_visible_over_sweep: worstVis === 9 ? null : +worstVis.toFixed(3), max_incidence_deg: +maxInc.toFixed(1), total_translation_mm: +totTrans.toFixed(1),
  note: 'Interpolation between independently searched poses is a necessary, not a sufficient, condition for hand-scanning reachability; probe stays on skin and heart stays in view along the sweep.' };
fs.writeFileSync(out, JSON.stringify(res, null, 1)); console.log('summary', JSON.stringify(res.summary));
