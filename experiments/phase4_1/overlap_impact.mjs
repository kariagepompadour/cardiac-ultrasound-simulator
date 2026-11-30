// 4.1-A/B: effect of bone-acoustic priority and unknown-path termination on the 11 standard views (real s0999 thorax).
import path from 'node:path'; import fs from 'node:fs';
import { loadBundle, loadThorax } from '../../tests/tools/node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
import { checkView, EVAL_GEOM } from '../../app/js/viewcheck.js';
const { manifest: M, vol } = loadBundle(); const th = loadThorax(path.resolve('app/data')); const eng = new ScanEngine(vol), S = new Structures(M);
const out = {};
for (const [k, v] of Object.entries(th.manifest.views)) {
  const g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, ...EVAL_GEOM }), pose = makePose(v.p, v.e1, v.d); out[k] = {};
  for (const [name, ex] of [['heart_priority(4.0)', { boneAcoustics: false, unknownPass: true }], ['bone_acoustic(4.1)', {}]]) {
    let pass = 0, ovl = 0, unk = 0, n = 0; for (let p = 0; p < 30; p++) { S.update(p / 30); const sc = eng.render(p, pose, g, { structs: S, thorax: th, ...ex }); if (checkView(k, sc, g, { open: S.open, thorax: true }).pass) pass++; ovl += sc.ovlFrac; let u = 0; for (let i = 0; i < sc.unk.length; i++) if (sc.unk[i]) u++; unk += u / sc.unk.length; n++; }
    out[k][name] = { phases_pass: pass, ovl_frac_mean: +(ovl / n).toFixed(5), unknown_or_shadow_frac_mean: +(unk / n).toFixed(5) };
  }
  console.log(k, JSON.stringify(out[k]));
}
fs.writeFileSync('experiments/phase4_1/overlap_impact.json', JSON.stringify(out, null, 1));
