// node tests/tools/beat_gif.mjs <bundleDir> <outDir> : 30-frame beating cycles (echo | anatomy) as PNG sequences for the demo GIFs
import fs from 'node:fs';
import { loadBundle, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose, phaseIndex } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
const [dir, out] = process.argv.slice(2); const { manifest: M, vol } = loadBundle(dir); const eng = new ScanEngine(vol), S = new Structures(M);
for (const name of ['PLAX', 'A4C', 'A3C', 'PSAX_AV', 'PSAX_MV', 'PSAX_PM']) {
  const v = M.views[name], g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 200, ds: 0.6 }), W = 420, H = 340, sc = new ScanConverter(W, H, g), pose = makePose(v.p, v.e1, v.d);
  fs.mkdirSync(`${out}/${name}`, { recursive: true });
  for (let k = 0; k < 60; k++) { const phi = k / 60; S.update(phi); const scan = eng.render(phaseIndex(phi, vol.nphase), pose, g, { structs: S }); const a = new Uint8ClampedArray(W * H * 4), b = new Uint8ClampedArray(W * H * 4); sc.drawEcho(scan, a, { gainDb: -4, dr: 48 }); sc.drawAnatomy(scan, b);
    const all = new Uint8ClampedArray(W * 2 * H * 4); for (let y = 0; y < H; y++) { all.set(a.subarray(y * W * 4, (y + 1) * W * 4), y * W * 8); all.set(b.subarray(y * W * 4, (y + 1) * W * 4), y * W * 8 + W * 4); }
    writePNG(`${out}/${name}/f${String(k).padStart(2, '0')}.png`, W * 2, H, all); }
}
