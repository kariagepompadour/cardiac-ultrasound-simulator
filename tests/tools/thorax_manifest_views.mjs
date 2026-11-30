// node tests/tools/thorax_manifest_views.mjs <outdir> [phase] [view...] : render the thorax-manifest standard views (echo | anatomy)
import fs from 'node:fs';
import { loadBundle, loadThorax, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
const [out = 'build/tv2', ph = '0', ...names] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const { manifest: M, vol } = loadBundle(); const th = loadThorax(); const eng = new ScanEngine(vol), S = new Structures(M); const phase = +ph;
for (const [name, v] of Object.entries(th.manifest.views)) {
  if (names.length && !names.includes(name)) continue;
  const g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 192, ds: 0.6 }); S.update(phase / 30);
  const sc = eng.render(phase, makePose(v.p, v.e1, v.d), g, { structs: S, thorax: th });
  const conv = new ScanConverter(480, 400, g), img = new Uint8ClampedArray(480 * 400 * 4), ana = new Uint8ClampedArray(480 * 400 * 4); conv.drawEcho(sc, img, { gainDb: -4, dr: 48 }); conv.drawAnatomy(sc, ana);
  const both = new Uint8ClampedArray(960 * 400 * 4); for (let y = 0; y < 400; y++) { both.set(img.subarray(y * 480 * 4, (y + 1) * 480 * 4), y * 960 * 4); both.set(ana.subarray(y * 480 * 4, (y + 1) * 480 * 4), y * 960 * 4 + 480 * 4); }
  writePNG(`${out}/${name}.png`, 960, 400, both);
}
