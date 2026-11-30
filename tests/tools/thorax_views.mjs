// node tests/tools/thorax_views.mjs <outdir> : standard-view probe poses moved onto the skin; echo + anatomy images with the thorax model
import fs from 'node:fs';
import { loadBundle, loadThorax, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
import { snapPoseToSkin } from '../../app/js/thorax.js';
const out = process.argv[2] || 'build/tv'; fs.mkdirSync(out, { recursive: true });
const { manifest: M, vol } = loadBundle(); const th = loadThorax(); const eng = new ScanEngine(vol), S = new Structures(M);
const phase = +(process.env.PHASE || 0);
for (const [name, v] of Object.entries(M.views)) {
  const base = makePose(v.p, v.e1, v.d), sk = snapPoseToSkin(th, base, { back: 200, fwd: 0 });
  if (!sk) { console.log(name, 'no skin'); continue; }
  const extra = Math.hypot(sk.p[0] - base.p[0], sk.p[1] - base.p[1], sk.p[2] - base.p[2]);
  const depth = Math.min(300, v.depth_mm + extra), g = sectorGeometry({ depth, halfDeg: v.half_deg, nLines: 192, ds: 0.6 });
  S.update(phase / 30); const t0 = performance.now();
  const sc = eng.render(phase, sk, g, { structs: S, thorax: th }); const ms = performance.now() - t0;
  const conv = new ScanConverter(480, 400, g), img = new Uint8ClampedArray(480 * 400 * 4), ana = new Uint8ClampedArray(480 * 400 * 4);
  conv.drawEcho(sc, img, { gainDb: -4, dr: 48 }); conv.drawAnatomy(sc, ana);
  const both = new Uint8ClampedArray(960 * 400 * 4); for (let y = 0; y < 400; y++) { both.set(img.subarray(y * 480 * 4, (y + 1) * 480 * 4), y * 960 * 4); both.set(ana.subarray(y * 480 * 4, (y + 1) * 480 * 4), y * 960 * 4 + 480 * 4); }
  writePNG(`${out}/${name}.png`, 960, 400, both); console.log(name.padEnd(8), 'skin offset', extra.toFixed(0), 'mm  depth', depth.toFixed(0), ' render', ms.toFixed(0), 'ms');
}
