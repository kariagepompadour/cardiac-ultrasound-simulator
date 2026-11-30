// Phase 3.2 review images (raw panels; composed with tests/tools/annotate_phase32.py).
//   node tests/tools/make_phase32_images.mjs <outdir> [thoraxDir=app/data] [beforeDir=app/data_s1404_thorax]
//   views_<K>.png      the 11 standard views of the adopted case (echo | anatomy labels)
//   sweep_<i>.png      PLAX -> PSAX_AV -> PSAX_MV -> PSAX_PM -> PSAX_AP continuous sweep (interpolated, re-snapped to the skin)
//   ivc_before_*/ivc_after_*   IVC long axis: previous default case (s1404) vs adopted case
import fs from 'node:fs';
import path from 'node:path';
import { loadBundle, loadThorax, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose, v3 } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
import { snapPoseToSkin } from '../../app/js/thorax.js';
import { heartVisibility } from '../../app/js/viewcheck.js';
const [out = 'build/p32img', dirAfter = 'app/data', dirBefore = 'app/data_s1404_thorax'] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const { manifest: M, vol } = loadBundle(); const eng = new ScanEngine(vol), S = new Structures(M); const W = 480, H = 400;
const after = loadThorax(path.resolve(dirAfter)), before = loadThorax(path.resolve(dirBefore));
function panel(file, th, pose, depth, half, phase) {
  const g = sectorGeometry({ depth, halfDeg: half, nLines: 192, ds: 0.6 }); S.update(phase / 30); const sc = eng.render(phase, pose, g, { structs: S, thorax: th });
  const conv = new ScanConverter(W, H, g), e = new Uint8ClampedArray(W * H * 4), a = new Uint8ClampedArray(W * H * 4); conv.drawEcho(sc, e, { gainDb: -2, dr: 52 }); conv.drawAnatomy(sc, a);
  const both = new Uint8ClampedArray(2 * W * H * 4); for (let y = 0; y < H; y++) { both.set(e.subarray(y * W * 4, (y + 1) * W * 4), y * 2 * W * 4); both.set(a.subarray(y * W * 4, (y + 1) * W * 4), y * 2 * W * 4 + W * 4); }
  writePNG(`${out}/${file}.png`, 2 * W, H, both); return heartVisibility(sc, g).frac;
}
const info = { views: {}, sweep: [], ivc: {} }; const TV = after.manifest.views;
for (const [k, v] of Object.entries(TV)) info.views[k] = +panel('views_' + k, after, makePose(v.p, v.e1, v.d), v.depth_mm, v.half_deg, k === 'PSAX_AV' ? 3 : 8).toFixed(3);
// ---- continuous sweep ---------------------------------------------------------------------------------------------------------------------------------------------
function slerp(a, b, t) { const w = Math.acos(Math.max(-1, Math.min(1, v3.dot(a, b)))); if (w < 1e-4) return a; const s = Math.sin(w); return v3.add(v3.mul(a, Math.sin((1 - t) * w) / s), v3.mul(b, Math.sin(t * w) / s)); }
const CH = ['PLAX', 'PSAX_AV', 'PSAX_MV', 'PSAX_PM', 'PSAX_AP']; let idx = 0;
for (let i = 0; i + 1 < CH.length; i++) { const A = TV[CH[i]], B = TV[CH[i + 1]]; const pa = makePose(A.p, A.e1, A.d), pb = makePose(B.p, B.e1, B.d);
  for (const t of (i === 0 ? [0, 0.34, 0.67, 1] : [0.34, 0.67, 1])) { const d = v3.unit(slerp(pa.d, pb.d, t)), e1 = v3.unit(slerp(pa.e1, pb.e1, t)), p = v3.add(v3.mul(pa.p, 1 - t), v3.mul(pb.p, t)); const sp = snapPoseToSkin(after, makePose(p, e1, d), { back: 60, fwd: 60 });
    const dep = Math.max(A.depth_mm, B.depth_mm); const vis = sp ? panel('sweep_' + String(idx).padStart(2, '0'), after, sp, dep, 40, 3) : null; info.sweep.push({ i: idx, leg: `${CH[i]}->${CH[i + 1]}`, t, on_skin: !!sp, heart_visible: vis === null ? null : +vis.toFixed(3) }); idx++; } }
// ---- IVC before / after --------------------------------------------------------------------------------------------------------------------------------------------
for (const [tag, th] of [['before', before], ['after', after]]) for (const k of ['IVC_LONG', 'IVC_RA']) { const v = th.manifest.views[k]; info.ivc[tag + '_' + k] = +panel(`ivc_${tag}_${k}`, th, makePose(v.p, v.e1, v.d), v.depth_mm, v.half_deg, 8).toFixed(3); }
fs.writeFileSync(`${out}/info.json`, JSON.stringify(info, null, 1)); console.log(JSON.stringify(info));
