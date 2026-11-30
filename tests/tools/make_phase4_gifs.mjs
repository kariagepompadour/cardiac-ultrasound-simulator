// node tests/tools/make_phase4_gifs.mjs <outdir> [thoraxDir=app/data] : 30 phase frames per view, Phase 3.2 look (left) | Phase 4 look (right), same probe/gain/depth.
// Assemble to GIF with: python3 -c "PIL" (see docs/PHASE4.md).
import fs from 'node:fs';
import path from 'node:path';
import { loadBundle, loadThorax, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
const [out = 'build/p4/gif', thDir = 'app/data'] = process.argv.slice(2);
const { manifest: M, vol } = loadBundle(); const eng = new ScanEngine(vol), S = new Structures(M), th = loadThorax(path.resolve(thDir)), W = 400, H = 340;
for (const name of ['PLAX', 'A4C', 'PSAX_AV', 'PSAX_MV']) {
  const v = th.manifest.views[name], g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 192, ds: 0.6 }), conv = new ScanConverter(W, H, g), pose = makePose(v.p, v.e1, v.d);
  fs.mkdirSync(`${out}/${name}`, { recursive: true });
  for (let k = 0; k < 30; k++) {
    S.update(k / 30); const all = new Uint8ClampedArray(2 * W * H * 4);
    [true, false].forEach((legacy, side) => { const sc = eng.render(k, pose, g, { structs: S, thorax: th, legacy }), e = new Uint8ClampedArray(W * H * 4); conv.drawEcho(sc, e, { gainDb: -2, dr: 52 });
      for (let y = 0; y < H; y++) all.set(e.subarray(y * W * 4, (y + 1) * W * 4), (y * 2 + side) * W * 4); });
    writePNG(`${out}/${name}/f${String(k).padStart(2, '0')}.png`, 2 * W, H, all);
  }
}
console.log('done');
