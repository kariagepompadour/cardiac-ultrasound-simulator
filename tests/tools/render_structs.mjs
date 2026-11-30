// node tests/tools/render_structs.mjs <bundleDir> <outPng> <view> <phi...>   : echo + anatomy side by side for several cycle phases (valves open/closed)
import { loadBundle, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose, applyOffsets, phaseIndex } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
const [dir, out, view, ...phis] = process.argv.slice(2);
const { manifest: M, vol } = loadBundle(dir); const eng = new ScanEngine(vol), S = new Structures(M);
const v = M.views[view]; const g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 160, ds: 0.7 });
const W = 400, H = 330, sc = new ScanConverter(W, H, g), pose = makePose(v.p, v.e1, v.d);
const frames = phis.map(Number);
const all = new Uint8ClampedArray(W * 2 * frames.length * H * 4);
frames.forEach((phi, fi) => {
  S.update(phi); const scan = eng.render(phaseIndex(phi, vol.nphase), pose, g, { structs: S });
  const a = new Uint8ClampedArray(W * H * 4), b = new Uint8ClampedArray(W * H * 4); sc.drawEcho(scan, a, { gainDb: -4, dr: 48 }); sc.drawAnatomy(scan, b);
  for (let y = 0; y < H; y++) { all.set(a.subarray(y * W * 4, (y + 1) * W * 4), (y * frames.length * 2 + fi * 2) * W * 4); all.set(b.subarray(y * W * 4, (y + 1) * W * 4), (y * frames.length * 2 + fi * 2 + 1) * W * 4); }
  console.log(view, phi, 'open', Object.entries(S.open).map(([k, x]) => k[0] + '=' + x.toFixed(2)).join(' '));
});
writePNG(out, W * 2 * frames.length, H, all);
