// Reference-pose search for the standard views (Phase 1.1-A).  Fixed probe over the WHOLE cycle (no auto-follow):
//   maximise  J = min over phases of the view score (all acceptance features incl. valves/papillary/Mercedes/fish-mouth)
// Coordinate/pattern search on 6 pose offsets, in two stages (10 phases -> all 30 phases verify).
// usage: node preprocess/search_views.mjs <bundleDir> <out.json> [view...]
import fs from 'node:fs';
import { loadBundle } from '../tests/tools/node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose, applyOffsets } from '../app/js/engine.js';
import { Structures } from '../app/js/structures.js';
import { checkView, EVAL_GEOM } from '../app/js/viewcheck.js';
const [dir, out, ...names] = process.argv.slice(2);
const { manifest: M, vol } = loadBundle(dir); const eng = new ScanEngine(vol), S = new Structures(M);
const STEP = { dx: 6, dn: 5, dd: 8, rot: 10, tilt: 8, fan: 8 }, KEYS = Object.keys(STEP);
const states = [...Array(30)].map((_, k) => { S.update(k / 30); return { open: { ...S.open } }; });
const surf = [...Array(30)].map((_, k) => { S.update(k / 30); return { surfaces: S.surfaces.map((s) => ({ ...s, verts: Float32Array.from(s.verts) })), segments: { ...S.segments, verts: Float32Array.from(S.segments.verts) }, ok: true }; });
function evalPose(name, base, o, phases, g) {
  const pose = applyOffsets(base, o); let mn = 9, sum = 0; const per = [];
  for (const k of phases) { const sc = eng.render(k, pose, g, { structs: surf[k] }); const r = checkView(name, sc, g, states[k]); per.push(r); mn = Math.min(mn, r.score); sum += Math.min(1, r.score); }
  return { J: mn + 0.5 * sum / phases.length, mn, per };
}
const res = {};
for (const name of (names.length ? names : Object.keys(M.views).filter((n) => n !== 'SC4C'))) {
  const v = M.views[name], pp = v.plan_pose || v, base = makePose(pp.p, pp.e1, pp.d), g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, ...EVAL_GEOM });
  const coarse = [...Array(10)].map((_, i) => i * 3), all = [...Array(30)].map((_, i) => i);
  let o = Object.fromEntries(KEYS.map((k) => [k, 0])), best = evalPose(name, base, o, coarse, g), sc = 1;
  // stage 0: seeded random exploration (escapes the zero-score plateaus of the shape criteria), then pattern search from the best
  let seed = 12345; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; const RANGE = { dx: 8, dn: 8, dd: 10, rot: 12, tilt: 10, fan: 10 };   // keeps the view a recognisable standard view (orientation / tilt limited)
  for (let i = 0; i < (+process.env.RANDOM_N || 160); i++) { const o2 = Object.fromEntries(KEYS.map((k) => [k, +((rnd() * 2 - 1) * RANGE[k]).toFixed(2)])); const e = evalPose(name, base, o2, coarse, g); if (e.J > best.J) { best = e; o = o2; } }
  const j0 = evalPose(name, base, o, all, g);
  for (let it = 0; it < 10; it++) {
    let improved = false;
    for (const k of KEYS) for (const sg of [1, -1]) {
      const o2 = { ...o, [k]: Math.max(-1.5 * RANGE[k], Math.min(1.5 * RANGE[k], o[k] + sg * STEP[k] * sc)) }; const e = evalPose(name, base, o2, coarse, g);
      if (e.J > best.J + 1e-4) { best = e; o = o2; improved = true; }
    }
    if (!improved) sc *= 0.5; if (sc < 0.2) break;
  }
  const fin = evalPose(name, base, o, all, g), pose = applyOffsets(base, o);
  const worst = fin.per.map((r, k) => [k, r.score]).sort((a, b) => a[1] - b[1]).slice(0, 4).map(([k, s]) => `${k}:${s.toFixed(2)}`).join(' ');
  const failPh = fin.per.map((r, k) => r.pass ? null : k).filter((x) => x !== null);
  res[name] = { offsets: o, p: pose.p.map((x) => +x.toFixed(2)), e1: pose.e1.map((x) => +x.toFixed(4)), d: pose.d.map((x) => +x.toFixed(4)), minScore: +fin.mn.toFixed(3), baselineMin: +j0.mn.toFixed(3), failPhases: failPh, failFeatures: [...new Set(fin.per.flatMap((r) => r.fails.map((f) => f.split('=')[0])))] };
  console.log(name.padEnd(8), 'min', j0.mn.toFixed(2), '->', fin.mn.toFixed(2), 'fail', failPh.length + '/30', 'worst', worst, JSON.stringify(o));
}
fs.writeFileSync(out, JSON.stringify(res, null, 1));
