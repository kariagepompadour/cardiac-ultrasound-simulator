import { loadBundle } from './node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
import { checkView, EVAL_GEOM } from '../../app/js/viewcheck.js';
const [dir, name, ...ph] = process.argv.slice(2); const { manifest: M, vol } = loadBundle(dir); const e = new ScanEngine(vol), S = new Structures(M);
const v = M.views[name], g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, ...EVAL_GEOM });
for (const k of ph.map(Number)) { S.update(k / 30); const r = checkView(name, e.render(k, makePose(v.p, v.e1, v.d), g, { structs: S }), g, { open: S.open }); console.log(k, 'mo', S.open.mitral.toFixed(2), JSON.stringify(Object.fromEntries(Object.entries(r.feats).map(([a, b]) => [a, +b.toFixed(2)]))), JSON.stringify(r.detail.orifice || r.detail.coapt || r.detail.mercedes || {})); }
