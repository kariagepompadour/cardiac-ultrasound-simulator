// Phase 4 images.  node tests/tools/make_phase4_images.mjs <outdir> <mode> [thoraxDir=app/data] [tag]
//   mode "views":  one PNG per standard view (echo | anatomy) at a fixed phase                -> <out>/<tag>_<VIEW>.png
//   mode "cycle":  PSAX_MV (or VIEW env) echo at 10 phases, contact sheet frames             -> <out>/<tag>_cycle_<VIEW>_<k>.png
// Same case, probe, phase, gain and depth for every tag (before/after comparisons).  env: PHASE (default 8), GAIN (-2), DR (52), SPECKLE (1), VIEW
import fs from 'node:fs';
import path from 'node:path';
import { loadBundle, loadThorax, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
const [out = 'build/p4img', mode = 'views', thDir = 'app/data', tag = 'after'] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const { manifest: M, vol } = loadBundle(); const eng = new ScanEngine(vol), S = new Structures(M); const th = loadThorax(path.resolve(thDir)); const W = 480, H = 400;
const GAIN = +(process.env.GAIN ?? -2), DR = +(process.env.DR ?? 52), PHASE = +(process.env.PHASE ?? 8);
function panel(file, pose, depth, half, phase, anat = true) {
  const g = sectorGeometry({ depth, halfDeg: half, nLines: 192, ds: 0.6 }); S.update(phase / 30); const sc = eng.render(phase, pose, g, { structs: S, thorax: th, speckle: process.env.SPECKLE !== '0', legacy: process.env.LEGACY === '1' });
  const conv = new ScanConverter(W, H, g), e = new Uint8ClampedArray(W * H * 4), a = new Uint8ClampedArray(W * H * 4); conv.drawEcho(sc, e, { gainDb: GAIN, dr: DR }); if (anat) conv.drawAnatomy(sc, a);
  const n = anat ? 2 : 1, both = new Uint8ClampedArray(n * W * H * 4); for (let y = 0; y < H; y++) { both.set(e.subarray(y * W * 4, (y + 1) * W * 4), y * n * W * 4); if (anat) both.set(a.subarray(y * W * 4, (y + 1) * W * 4), y * n * W * 4 + W * 4); }
  writePNG(`${out}/${file}.png`, n * W, H, both);
}
const TV = th.manifest.views;
if (mode === 'views') for (const [k, v] of Object.entries(TV)) panel(`${tag}_${k}`, makePose(v.p, v.e1, v.d), v.depth_mm, v.half_deg, PHASE);
else { const k = process.env.VIEW || 'PSAX_MV', v = TV[k]; for (let i = 0; i < 10; i++) panel(`${tag}_cycle_${k}_${i}`, makePose(v.p, v.e1, v.d), v.depth_mm, v.half_deg, i * 3, false); }
console.log('wrote', out, mode, tag);
