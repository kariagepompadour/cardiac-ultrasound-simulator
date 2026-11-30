// Body-surface standard-view poses (Phase 3).  The probe is ALWAYS on the skin (snapped along the beam); every candidate is evaluated over all cycle phases with
// rib / lung / liver acoustics, including heart visibility.  Poses depend on the thorax data, so the result is stored with the thorax (thorax_views.json).
//   maximise J = min over phases of the view score + 0.5 * mean   (all acceptance features incl. heart_visible)
// usage: node preprocess/search_views_thorax.mjs <appDataDir> <out.json> [view...]      env: RANDOM_N (default 150)
import fs from 'node:fs';
import { loadBundle, loadThorax } from '../tests/tools/node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose, applyOffsets, v3 } from '../app/js/engine.js';
import { Structures } from '../app/js/structures.js';
import { snapPoseToSkin, skinNormal, UNKNOWN_CLEAR_MM } from '../app/js/thorax.js';
import { checkView, EVAL_GEOM } from '../app/js/viewcheck.js';
const [dir, out, ...names] = process.argv.slice(2);
const { manifest: M, vol } = loadBundle(dir); const th = loadThorax(dir); const eng = new ScanEngine(vol), S = new Structures(M);
export const MAX_INCIDENCE_DEG = 55;
const states = [...Array(30)].map((_, k) => { S.update(k / 30); return { open: { ...S.open }, thorax: true }; });
const surf = [...Array(30)].map((_, k) => { S.update(k / 30); return { surfaces: S.surfaces.map((s) => ({ ...s, verts: Float32Array.from(s.verts) })), segments: { ...S.segments, verts: Float32Array.from(S.segments.verts) }, ok: true }; });
const NEW = {
  SC4C: { p: [10, 112, 1672], d: [-0.15, -0.72, 0.62], e1: [-1, 0, 0], depth: 200, half: 45, range: { dx: 25, dn: 18, rot: 22, tilt: 22, fan: 20 } },
  IVC_LONG: { p: [30, 118, 1700], d: [0, -1, 0.22], e1: [0, 0, -1], depth: 170, half: 40, range: { dx: 25, dn: 18, rot: 25, tilt: 20, fan: 15 } },
  IVC_RA: { p: [28, 118, 1700], d: [-0.05, -0.8, 0.55], e1: [0, 0, -1], depth: 190, half: 45, range: { dx: 25, dn: 18, rot: 25, tilt: 20, fan: 15 } },
};
// Window scan: sonographers first find the window.  Candidate skin points on the anterior chest / epigastrium; the beam aims at the view target, the plane normal follows the
// view's own plane (from the heart-only reference pose); the best candidates seed the local search.
const GRID_VIEWS = new Set((process.env.GRID_VIEWS || 'A4C,A2C,A3C,PLAX,PSAX_AV,PSAX_MV,PSAX_PM,PSAX_AP,IVC_RA,IVC_LONG').split(','));
function windowStarts(name, v, depth) {
  const tm = th.manifest.landmarks; let T, nrm, e1ref, pts = [];
  if (name === 'IVC_RA' || name === 'IVC_LONG') { T = name === 'IVC_RA' ? [tm.ivc_top_ras[0], tm.ivc_top_ras[1], tm.ivc_top_ras[2] - 10] : [tm.ivc_top_ras[0] + 6, tm.ivc_top_ras[1] - 6, tm.ivc_top_ras[2] - 45]; nrm = [1, 0, 0]; e1ref = [0, 0, -1]; for (let x = 4; x <= 40; x += 6) for (let z = 1630; z <= 1700; z += 8) pts.push([x, 140, z]); }
  else { const pp = v.plan_pose || v, b0 = makePose(pp.p, pp.e1, pp.d); T = v3.add(b0.p, v3.mul(b0.d, 0.5 * v.depth_mm)); nrm = v3.cross(b0.e1, b0.d); e1ref = b0.e1; for (let x = -110; x <= 30; x += 10) for (let z = 1690; z <= 1880; z += 10) pts.push([x, 140, z]); }
  const out = [];
  for (const q of pts) {
    const sp = th.skinEntry(q, [0, -1, 0], 0, 120); if (!sp) continue; const p0 = sp.p;
    let d = v3.unit(v3.sub(T, p0)); d = v3.unit(v3.sub(d, v3.mul(nrm, v3.dot(d, v3.unit(nrm))))); const e1 = v3.unit(v3.cross(d, v3.unit(nrm)));
    const e1s = v3.dot(e1, e1ref) < 0 ? v3.mul(e1, -1) : e1; out.push(makePose(p0, e1s, d));
  }
  return out;
}
const KEYS = ['dx', 'dn', 'rot', 'tilt', 'fan'], STEP = { dx: 5, dn: 5, rot: 8, tilt: 6, fan: 6 };
function onSkin(base, o) {                      // offsets (no beam-axis slide) -> pose snapped onto the skin, or null if the entry is too oblique
  const raw = applyOffsets(base, { ...o, dd: 0 }), sp = snapPoseToSkin(th, raw, { back: 140, fwd: 140 }); if (!sp || th.nearUnknown(sp.p, UNKNOWN_CLEAR_MM)) return null;   // never on / next to a CT cut plane (label 34)
  const nrm = skinNormal(th, sp.p), inc = Math.acos(Math.max(-1, Math.min(1, -v3.dot(nrm, sp.d)))) * 180 / Math.PI; if (!(inc <= MAX_INCIDENCE_DEG)) return null;
  sp.incidence = inc; return sp;
}
// 4-C: beam-axis centering on the view's anatomical target and a penalty for liver in the sector (parasternal views).  Off unless PENALTY=1.
const LM = M.landmarks_ras_mm_by_source_phase[0], AVc = M.valves.aortic.interpolated.centroid[0], MVc = M.valves.mitral.interpolated.centroid[0], APX = LM['Left Ventricle Apex'], BAS = LM['Left Ventricle Base'];
const mix = (a, b, t) => a.map((x, i) => x * (1 - t) + b[i] * t);
const TARGET = { PLAX: mix(AVc, MVc, 0.5), PSAX_AV: AVc, PSAX_MV: MVc, PSAX_PM: mix(BAS, APX, 0.5), PSAX_AP: mix(BAS, APX, 0.8) };
const PEN = process.env.PENALTY === '1', MAXOFF = +process.env.MAX_OFFAXIS_DEG || 10, LIVER_OK = +process.env.LIVER_OK || 0.02;
function penalty(name, pose, sc, g) {
  if (!PEN || !TARGET[name]) return 0; const r = v3.sub(TARGET[name], pose.p), depth = v3.dot(r, pose.d), lat = Math.hypot(...v3.sub(r, v3.mul(pose.d, depth))), off = Math.atan2(lat, depth) * 180 / Math.PI;
  let nl = 0; for (let i = 0; i < sc.lab.length; i++) if (sc.lab[i] === 27) nl++; const lf = nl / sc.lab.length;
  return 0.6 * Math.max(0, off - MAXOFF) / MAXOFF + 2.0 * Math.max(0, lf - LIVER_OK);
}
// 4-D: orientation / level of the short-axis plane relative to the valve it is meant to show (en-face orifice): angle between the plane normal and the valve normal, and the out-of-plane distance of the valve centroid.
const ORI = process.env.ORIENT === '1', LVAX = v3.unit(v3.sub(APX, BAS)), MAXANG = +process.env.MAX_NORMAL_DEG || 15, MAXOUT = +process.env.MAX_OUT_MM || 6;
function orientPen(name, pose, k) {
  if (!ORI) return 0; const nrm = v3.unit(v3.cross(pose.d, pose.e1)); let ref = null, cen = null;
  if (name === 'PSAX_AV') { ref = M.valves.aortic.interpolated.normal[k]; cen = M.valves.aortic.interpolated.centroid[k]; }
  else if (name === 'PSAX_MV') { ref = M.valves.mitral.interpolated.normal[k]; cen = M.valves.mitral.interpolated.centroid[k]; }
  else if (name === 'PSAX_PM' || name === 'PSAX_AP') ref = LVAX; else return 0;
  const ang = Math.acos(Math.min(1, Math.abs(v3.dot(nrm, v3.unit(ref))))) * 180 / Math.PI; let pen = 0.8 * Math.max(0, ang - MAXANG) / MAXANG;
  if (cen) { const out = Math.abs(v3.dot(v3.sub(cen, pose.p), nrm)); pen += 1.0 * Math.max(0, out - MAXOUT) / MAXOUT; } return pen;
}
function evalPose(name, base, o, phases, g) {
  const pose = onSkin(base, o); if (!pose) return { J: -1e3, mn: -1, per: [] };
  let mn = 9, sum = 0; const per = []; let pen = 0;
  for (const k of phases) { const sc = eng.render(k, pose, g, { structs: surf[k], thorax: th }); const r = checkView(name, sc, g, states[k]); per.push(r); mn = Math.min(mn, r.score); sum += Math.min(1, r.score); if (k === phases[0]) pen = penalty(name, pose, sc, g); pen += orientPen(name, pose, k) / phases.length; }
  return { J: mn + 0.5 * sum / phases.length - pen, mn, per, pose, pen };
}
const res = {}; const order = names.length ? names : [...Object.keys(M.views).filter((n) => n !== 'SC4C'), 'SC4C', 'IVC_LONG', 'IVC_RA'];
for (const name of order) {
  let base, depth, half, RANGE;
  if (process.env.ANCHOR) {                         // 3.3-E: search in a small neighbourhood of an already-found view (typical parasternal sweep = small slide + tilt from the same window)
    const a = th.manifest.views[process.env.ANCHOR], v = th.manifest.views[name] || M.views[name]; base = makePose(a.p, a.e1, a.d); if (process.env.ANCHOR_OFF) base = applyOffsets(base, { dx: 0, dn: 0, dd: 0, rot: 0, tilt: 0, fan: 0, ...JSON.parse(process.env.ANCHOR_OFF) }); depth = v.depth_mm; half = v.half_deg;
    RANGE = JSON.parse(process.env.RANGE || '{"dx":12,"dn":12,"rot":15,"tilt":35,"fan":12}');
  } else if (name === 'IVC_RA' || name === 'IVC_LONG') { const n = NEW[name]; base = makePose(n.p, n.e1, n.d); depth = n.depth; half = n.half; RANGE = n.range; if (GRID_VIEWS.has(name)) { const gg = sectorGeometry({ depth, halfDeg: half, ...EVAL_GEOM }), cand = windowStarts(name, null, depth).map((b) => ({ b, J: evalPose(name, b, { dx: 0, dn: 0, rot: 0, tilt: 0, fan: 0 }, [0, 9, 18], gg).J })).sort((a, c) => c.J - a.J); console.log(name, 'window scan', cand.length, 'best J', cand[0] && cand[0].J.toFixed(2)); if (cand.length) base = cand[0].b; RANGE = { dx: 18, dn: 18, rot: 20, tilt: 18, fan: 18 }; } }
  else if (NEW[name]) { const n = NEW[name]; base = makePose(n.p, n.e1, n.d); depth = n.depth; half = n.half; RANGE = n.range; }
  else {
    const v = M.views[name], pp = v.plan_pose || v, b0 = makePose(pp.p, pp.e1, pp.d), sk = snapPoseToSkin(th, b0, { back: 220, fwd: 0 }) || snapPoseToSkin(th, b0, { back: 400, fwd: 300 });
    if (!sk) { console.log(name, 'NO SKIN ENTRY along the reference beam: view recorded as failed'); res[name] = { failed: 'no_skin_entry' }; continue; }
    const extra = Math.hypot(sk.p[0] - b0.p[0], sk.p[1] - b0.p[1], sk.p[2] - b0.p[2]); base = makePose(sk.p, pp.e1, pp.d); depth = Math.min(280, Math.round(v.depth_mm + extra + 8)); half = v.half_deg;
    RANGE = { dx: 16, dn: 16, rot: 14, tilt: 12, fan: 12 };
    if (GRID_VIEWS.has(name)) {
      const gg = sectorGeometry({ depth, halfDeg: half, ...EVAL_GEOM }), cand = windowStarts(name, v, depth).map((b) => { const e = evalPose(name, b, { dx: 0, dn: 0, rot: 0, tilt: 0, fan: 0 }, [0, 9, 18], gg); return { b, J: e.J }; }).sort((a, c) => c.J - a.J);
      console.log(name, 'window scan', cand.length, 'candidates; best J', cand[0] && cand[0].J.toFixed(2)); if (cand.length) base = cand[0].b; RANGE = { dx: 18, dn: 18, rot: 20, tilt: 18, fan: 18 };
    }
  }
  const g = sectorGeometry({ depth, halfDeg: half, ...EVAL_GEOM }), coarse = [...Array(10)].map((_, i) => i * 3), all = [...Array(30)].map((_, i) => i);
  let o = Object.fromEntries(KEYS.map((k) => [k, 0])), best = evalPose(name, base, o, coarse, g), sc = 1;
  let seed = 4242; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < (+process.env.RANDOM_N || 150); i++) { const o2 = Object.fromEntries(KEYS.map((k) => [k, +((rnd() * 2 - 1) * RANGE[k]).toFixed(2)])); const e = evalPose(name, base, o2, coarse, g); if (e.J > best.J) { best = e; o = o2; } }
  for (let it = 0; it < 10; it++) {
    let improved = false;
    for (const k of KEYS) for (const sg of [1, -1]) { const o2 = { ...o, [k]: Math.max(-1.5 * RANGE[k], Math.min(1.5 * RANGE[k], o[k] + sg * STEP[k] * sc)) }; const e = evalPose(name, base, o2, coarse, g); if (e.J > best.J + 1e-4) { best = e; o = o2; improved = true; } }
    if (!improved) sc *= 0.5; if (sc < 0.2) break;
  }
  const fin = evalPose(name, base, o, all, g), pose = fin.pose;
  if (!pose) { console.log(name, 'NO VALID POSE'); continue; }
  const failPh = fin.per.map((r, k) => r.pass ? null : k).filter((x) => x !== null), fails = {};
  fin.per.forEach((r) => r.fails.forEach((f) => { const key = f.split('=')[0]; fails[key] = (fails[key] || 0) + 1; }));
  const vis = fin.per.map((r) => r.detail.visibility ? r.detail.visibility.frac : null).filter((x) => x !== null);
  res[name] = { p: pose.p.map((x) => +x.toFixed(2)), e1: pose.e1.map((x) => +x.toFixed(4)), d: pose.d.map((x) => +x.toFixed(4)), depth_mm: depth, half_deg: half, incidence_deg: +pose.incidence.toFixed(1), offsets: o,
    fixed_probe_eval: { phases_pass: 30 - failPh.length, fail_phases: failPh, fail_features: Object.keys(fails), min_score: +fin.mn.toFixed(3), min_heart_visible: vis.length ? +Math.min(...vis).toFixed(3) : null, mean_heart_visible: vis.length ? +(vis.reduce((a, b) => a + b, 0) / vis.length).toFixed(3) : null } };
  console.log(name.padEnd(9), 'pass', 30 - failPh.length + '/30', 'min', fin.mn.toFixed(2), 'vis', vis.length ? Math.min(...vis).toFixed(2) : '-', 'inc', pose.incidence.toFixed(0), JSON.stringify(fails), JSON.stringify(o));
}
fs.writeFileSync(out, JSON.stringify(res, null, 1));
