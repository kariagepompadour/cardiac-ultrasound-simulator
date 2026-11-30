// node tests/tools/viewscan.mjs <bundleDir> [view...] : per-phase acceptance of the CURRENT fixed-probe views (valves/papillary included)
import { loadBundle } from './node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose, phaseIndex } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
import { checkView, EVAL_GEOM } from '../../app/js/viewcheck.js';
const [dir, ...names] = process.argv.slice(2);
const { manifest: M, vol } = loadBundle(dir); const eng = new ScanEngine(vol), S = new Structures(M);
for (const name of (names.length ? names : ['A4C','A2C','A3C','PLAX','PSAX_AV','PSAX_MV','PSAX_PM','PSAX_AP'])) {
  const v = M.views[name]; if (!v) continue; const g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, ...EVAL_GEOM }); const pose = makePose(v.p, v.e1, v.d);
  const row = []; const fails = {};
  for (let k = 0; k < 30; k++) { const phi = k / 30; S.update(phi); const sc = eng.render(k, pose, g, { structs: S }); const r = checkView(name, sc, g, { open: S.open }); row.push(r.pass ? '.' : 'x'); r.fails.forEach((f) => { const key = f.split('=')[0]; fails[key] = (fails[key] || 0) + 1; }); }
  console.log(name.padEnd(8), row.join(''), JSON.stringify(fails));
}
