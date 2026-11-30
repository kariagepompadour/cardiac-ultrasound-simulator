// 4.1-E: does the (inconsistent) CT aorta extension / bridge show up in the standard views?  Compare renders with label 30 (aorta_extension) kept vs replaced by mediastinal soft tissue (32).
import path from 'node:path'; import fs from 'node:fs';
import { loadBundle, loadThorax } from '../../tests/tools/node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
import { Thorax } from '../../app/js/thorax.js';
const { manifest: M, vol } = loadBundle(); const th = loadThorax(path.resolve('app/data')), eng = new ScanEngine(vol), S = new Structures(M);
const d2 = th.data.slice(); for (let i = 0; i < d2.length; i++) if (d2[i] === 30) d2[i] = 32; const th2 = new Thorax(th.manifest, d2); const out = {};
for (const [k, v] of Object.entries(th.manifest.views)) {
  const g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 160, ds: 0.8 }), pose = makePose(v.p, v.e1, v.d); let n30 = 0, diff = 0, tot = 0, nph = 0;
  for (let p = 0; p < 30; p += 3) { S.update(p / 30); const a = eng.render(p, pose, g, { structs: S, thorax: th }); const la = a.lab.slice(), ea = a.env.slice(); const b = eng.render(p, pose, g, { structs: S, thorax: th2 });
    for (let i = 0; i < la.length; i++) { if (la[i] === 30) n30++; diff += Math.abs(ea[i] - b.env[i]); tot += ea[i]; } nph++; }
  out[k] = { samples_labelled_aorta_extension_pct: +(100 * n30 / (nph * g.nLines * g.nS)).toFixed(3), mean_abs_echo_change_pct: +(100 * diff / Math.max(1e-9, tot)).toFixed(3) }; console.log(k, JSON.stringify(out[k]));
}
fs.writeFileSync('experiments/phase4_1/aorta_view_impact.json', JSON.stringify(out, null, 1));
