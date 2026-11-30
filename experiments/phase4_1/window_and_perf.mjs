// 4.1-C/D: (1) cost of labelAtSmooth, (2) does the boosted smoothing narrow the intercostal windows?  Real s0999 thorax.
import path from 'node:path'; import fs from 'node:fs';
import { loadBundle, loadThorax } from '../../tests/tools/node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
const { manifest: M, vol } = loadBundle(); const th = loadThorax(path.resolve('app/data')), eng = new ScanEngine(vol), S = new Structures(M); const V = th.manifest.views; const out = { perf: {}, bone_volume: {}, views: {} };
const BONE = new Set([23, 24, 25, 31]);
// (1) micro cost
const N = 400000; const pts = []; let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const v0 = V.PLAX; for (let i = 0; i < N; i++) { const r = 5 + rnd() * 150, a = (rnd() - .5) * 1.2; pts.push([v0.p[0] + v0.d[0] * r + (rnd() - .5) * 80, v0.p[1] + v0.d[1] * r + (rnd() - .5) * 80, v0.p[2] + v0.d[2] * r + (rnd() - .5) * 80]); }
for (const [name, fn] of [['labelAt(nearest)', (p) => th.labelAt(p[0], p[1], p[2])], ['labelAtSmooth(boost 1)', (p) => th.labelAtSmooth(p[0], p[1], p[2], 1)], ['labelAtSmooth(boost 2.2)', (p) => th.labelAtSmooth(p[0], p[1], p[2], 2.2)]]) { let s = 0; for (const p of pts.slice(0, 20000)) s += fn(p); const t = performance.now(); for (const p of pts) s += fn(p); out.perf[name + ' ns/call'] = +((performance.now() - t) * 1e6 / N).toFixed(0); }
// (2) effective bone volume in the neighbourhood of the voxelised bone (points within 6 mm of any bone voxel, sampled in the PLAX/A4C/PSAX regions)
const cnt = { nearest: 0, smooth1: 0, smooth22: 0, n: 0 };
for (const p of pts) { if (!BONE.has(th.labelAt(p[0], p[1], p[2])) && !BONE.has(th.labelAt(p[0] + 3, p[1], p[2])) && !BONE.has(th.labelAt(p[0], p[1] + 3, p[2])) && !BONE.has(th.labelAt(p[0], p[1], p[2] + 3))) continue; cnt.n++; if (BONE.has(th.labelAt(p[0], p[1], p[2]))) cnt.nearest++; if (BONE.has(th.labelAtSmooth(p[0], p[1], p[2], 1))) cnt.smooth1++; if (BONE.has(th.labelAtSmooth(p[0], p[1], p[2], 2.2))) cnt.smooth22++; if (BONE.has(th.labelAtSmooth(p[0], p[1], p[2], 1.4))) cnt.smooth14 = (cnt.smooth14 || 0) + 1; }
out.bone_volume = { sample_points_near_bone: cnt.n, bone_fraction_nearest: +(cnt.nearest / cnt.n).toFixed(4), bone_fraction_smooth_boost1: +(cnt.smooth1 / cnt.n).toFixed(4), bone_fraction_smooth_boost1_4: +(cnt.smooth14 / cnt.n).toFixed(4), bone_fraction_smooth_boost2_2: +(cnt.smooth22 / cnt.n).toFixed(4), note: 'fraction of points near bone that are classified as bone; nearest = original voxel grid' };
// (3) per view: fraction of near-field lines (first 80 mm) that cross bone, and heart reachable without bone, for the three lookups
for (const [k, v] of Object.entries(V)) {
  const nL = 120, g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: nL, ds: 0.5 }), pose = makePose(v.p, v.e1, v.d); const res = {};
  for (const [name, f] of [['nearest', (x, y, z) => th.labelAt(x, y, z)], ['smooth1', (x, y, z) => th.labelAtSmooth(x, y, z, 1)], ['smooth1.4', (x, y, z) => th.labelAtSmooth(x, y, z, 1.4)], ['smooth2.2', (x, y, z) => th.labelAtSmooth(x, y, z, 2.2)]]) {
    let boneLines = 0, clearToHeart = 0, boneMm = 0;
    for (let li = 0; li < nL; li++) { const dx = pose.d[0] * g.cs[li] + pose.e1[0] * g.sn[li], dy = pose.d[1] * g.cs[li] + pose.e1[1] * g.sn[li], dz = pose.d[2] * g.cs[li] + pose.e1[2] * g.sn[li]; let bone = false, mm = 0, heart = false;
      for (let si = 0; si < g.nS; si++) { const r = (si + 1) * g.ds, x = pose.p[0] + dx * r, y = pose.p[1] + dy * r, z = pose.p[2] + dz * r; if (r < 90 && BONE.has(f(x, y, z))) { bone = true; mm += g.ds; } if (!heart && vol.labelAt(8, x, y, z) >= 1 && vol.labelAt(8, x, y, z) <= 8 && vol.labelAt(8, x, y, z) !== 5 + 100) heart = true; }
      if (bone) boneLines++; boneMm += mm; if (heart && !bone) clearToHeart++; }
    res[name] = { lines_crossing_bone_pct: +(100 * boneLines / nL).toFixed(1), mean_bone_path_mm: +(boneMm / nL).toFixed(2), lines_reaching_heart_without_bone_pct: +(100 * clearToHeart / nL).toFixed(1) };
  }
  out.views[k] = res; console.log(k, JSON.stringify(res));
}
// (4) engine cost per frame
const v = V.A4C, g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 160, ds: 0.8 }), pose = makePose(v.p, v.e1, v.d); S.update(.2);
for (const [name, ex] of [['legacy(Phase3.2)', { legacy: true }], ['Phase4 smooth', {}], ['Phase4 no smooth', { smooth: false }]]) { eng.render(3, pose, g, { structs: S, thorax: th, ...ex }); const t = performance.now(); for (let i = 0; i < 10; i++) eng.render(3 + i, pose, g, { structs: S, thorax: th, ...ex }); out.perf['frame A4C 160x ' + name + ' ms'] = +((performance.now() - t) / 10).toFixed(1); }
console.log(JSON.stringify(out.perf), JSON.stringify(out.bone_volume)); fs.writeFileSync('experiments/phase4_1/window_and_perf.json', JSON.stringify(out, null, 1));
