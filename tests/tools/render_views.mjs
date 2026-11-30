import { loadBundle, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose, phaseIndex } from '../../app/js/engine.js';
const { manifest, vol } = loadBundle();
const eng = new ScanEngine(vol);
const phase = +(process.argv[3] ?? 0), outDir = process.argv[2] ?? '/tmp';
const W = 480, H = 400;
for (const [k, v] of Object.entries(manifest.views)) {
  const g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg });
  const pose = makePose(v.p, v.e1, v.d);
  const t0 = performance.now();
  const scan = eng.render(phase, pose, g, {});
  const t1 = performance.now();
  const sc = new ScanConverter(W, H, g);
  const img = new Uint8ClampedArray(W * H * 4 * 1); const both = new Uint8ClampedArray(W * 2 * H * 4);
  const a = new Uint8ClampedArray(W * H * 4), b = new Uint8ClampedArray(W * H * 4);
  sc.drawEcho(scan, a); sc.drawAnatomy(scan, b);
  for (let y = 0; y < H; y++) { both.set(a.subarray(y * W * 4, (y + 1) * W * 4), y * W * 8); both.set(b.subarray(y * W * 4, (y + 1) * W * 4), y * W * 8 + W * 4); }
  writePNG(`${outDir}/view_${k}.png`, W * 2, H, both);
  console.log(k, 'render ms', (t1 - t0).toFixed(1));
}
