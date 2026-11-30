import { loadBundle } from './node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
import { cartRaster } from '../../app/js/viewcheck.js';
const [dir, name, ph] = process.argv.slice(2); const { manifest: M, vol } = loadBundle(dir); const e = new ScanEngine(vol), S = new Structures(M);
const v = M.views[name], g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 160, ds: 0.7 }); const k = +ph; S.update(k / 30);
const R = cartRaster(e.render(k, makePose(v.p, v.e1, v.d), g, { structs: S }), g, 0.7); const ch = { 12: 'A', 17: 'P', 13: 'a', 14: 't', 18: 's', 19: 'u', 15: 'p', 16: 'c' };
let xs = [], ys = []; for (let i = 0; i < R.W * R.H; i++) if (R.T[i] === 12 || R.T[i] === 17) { xs.push(i % R.W); ys.push((i / R.W) | 0); }
const x0 = Math.min(...xs) - 4, x1 = Math.max(...xs) + 4, y0 = Math.min(...ys) - 4, y1 = Math.max(...ys) + 4;
for (let y = y0; y <= y1; y++) { let s = ''; for (let x = x0; x <= x1; x++) { const t = R.T[y * R.W + x]; s += ch[t] || ({ 1: '.', 5: '#', 3: ',', 7: 'o', 2: ':' }[R.L[y * R.W + x]] || ' '); } console.log(s); }
