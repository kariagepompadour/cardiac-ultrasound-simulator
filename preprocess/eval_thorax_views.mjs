// Re-evaluate fixed body-surface poses (from search json files) on the CURRENT thorax over all 30 phases; writes the same schema as search_views_thorax.mjs.
// usage: node preprocess/eval_thorax_views.mjs <appDataDir> <out.json> <search1.json> [<search2.json> ...]   (keeps the best pose per view)
import fs from 'node:fs';
import { loadBundle, loadThorax } from '../tests/tools/node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose, v3 } from '../app/js/engine.js';
import { Structures } from '../app/js/structures.js';
import { skinNormal } from '../app/js/thorax.js';
import { checkView, EVAL_GEOM } from '../app/js/viewcheck.js';
const [dir, out, ...files] = process.argv.slice(2); const { manifest: M, vol } = loadBundle(dir); const th = loadThorax(dir); const eng = new ScanEngine(vol), S = new Structures(M);
const best = {};
for (const f of files) for (const [name, v] of Object.entries(JSON.parse(fs.readFileSync(f, 'utf8')))) {
  const pose = makePose(v.p, v.e1, v.d), g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, ...EVAL_GEOM }); const per = [];
  for (let k = 0; k < 30; k++) { S.update(k / 30); const sc = eng.render(k, pose, g, { structs: S, thorax: th }); per.push(checkView(name, sc, g, { open: { ...S.open }, thorax: true })); }
  const failPh = per.map((r, k) => r.pass ? null : k).filter((x) => x !== null), fails = {}; per.forEach((r) => r.fails.forEach((x) => { const key = x.split('=')[0]; fails[key] = (fails[key] || 0) + 1; }));
  const mn = Math.min(...per.map((r) => r.score)), vis = per.map((r) => r.detail.visibility ? r.detail.visibility.frac : null).filter((x) => x !== null);
  const n = skinNormal(th, v.p), inc = Math.acos(Math.max(-1, Math.min(1, -v3.dot(n, v.d)))) * 180 / Math.PI;
  const rec = { ...v, incidence_deg: +inc.toFixed(1), fixed_probe_eval: { phases_pass: 30 - failPh.length, fail_phases: failPh, fail_features: Object.keys(fails), min_score: +mn.toFixed(3), min_heart_visible: vis.length ? +Math.min(...vis).toFixed(3) : null, mean_heart_visible: vis.length ? +(vis.reduce((a, b) => a + b, 0) / vis.length).toFixed(3) : null } };
  const key = [rec.fixed_probe_eval.phases_pass, rec.fixed_probe_eval.min_score]; console.log(name.padEnd(9), f.split('/').slice(-2).join('/').padEnd(24), 'pass', key[0] + '/30', 'min', key[1], 'vis', rec.fixed_probe_eval.min_heart_visible, 'inc', inc.toFixed(0));
  if (!best[name] || key[0] > best[name][0][0] || (key[0] === best[name][0][0] && key[1] > best[name][0][1])) best[name] = [key, rec];
}
fs.writeFileSync(out, JSON.stringify(Object.fromEntries(Object.entries(best).map(([k, [, r]]) => [k, r])), null, 1));
