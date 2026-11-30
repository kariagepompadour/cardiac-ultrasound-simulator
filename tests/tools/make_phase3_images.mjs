// node tests/tools/make_phase3_images.mjs <outdir> : raw panels for the Phase 3 documentation images (annotated afterwards with PIL by tests/tools/annotate_phase3.py)
import fs from 'node:fs';
import { loadBundle, loadThorax, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose, v3 } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
import { TH } from '../../app/js/thorax.js';
import { heartVisibility } from '../../app/js/viewcheck.js';
const out = process.argv[2] || 'build/p3img'; fs.mkdirSync(out, { recursive: true });
const { manifest: M, vol } = loadBundle(); const th = loadThorax(); const eng = new ScanEngine(vol), S = new Structures(M); const TV = th.manifest.views;
const W = 480, H = 400;
function panel(file, pose, depth, half, phase, opts = {}) {
  const g = sectorGeometry({ depth, halfDeg: half, nLines: 192, ds: 0.6 }); S.update(phase / 30); const sc = eng.render(phase, pose, g, { structs: S, ...opts });
  const conv = new ScanConverter(W, H, g), e = new Uint8ClampedArray(W * H * 4), a = new Uint8ClampedArray(W * H * 4); conv.drawEcho(sc, e, { gainDb: -2, dr: 52 }); conv.drawAnatomy(sc, a);
  const both = new Uint8ClampedArray(2 * W * H * 4); for (let y = 0; y < H; y++) { both.set(e.subarray(y * W * 4, (y + 1) * W * 4), y * 2 * W * 4); both.set(a.subarray(y * W * 4, (y + 1) * W * 4), y * 2 * W * 4 + W * 4); }
  writePNG(`${out}/${file}.png`, 2 * W, H, both); return heartVisibility(sc, g);
}
const info = {};
for (const [k, v] of Object.entries(TV)) { const ph = k === 'PSAX_AV' ? 3 : 8; info['view_' + k] = panel('view_' + k, makePose(v.p, v.e1, v.d), v.depth_mm, v.half_deg, ph, { thorax: th }); }
// heart-only (Phase 2) reference poses for the comparison
for (const k of ['A4C', 'A2C', 'A3C', 'PLAX', 'PSAX_AV', 'PSAX_MV', 'PSAX_PM', 'PSAX_AP']) { const v = M.views[k]; panel('heartonly_' + k, makePose(v.p, v.e1, v.d), v.depth_mm, v.half_deg, k === 'PSAX_AV' ? 3 : 8, {}); }
// occlusion comparison along the parasternal / apical wall: scan z at fixed x, pick representative beams
const geom = sectorGeometry({ depth: 150, halfDeg: 2, nLines: 5, ds: 0.7 }); const cands = [];
const X0 = -75;
for (let z = 1730; z <= 1880; z += 2) { const x = X0; const sp = th.skinEntry([x, 160, z], [0, -1, 0], 0, 120); if (!sp) continue; const pose = makePose(v3.add(sp.p, [0, -0.5, 0]), [1, 0, 0], [0, -1, 0]);
  let kind = 'gap'; for (let t = 1; t < 80; t++) { const l = th.labelAt(pose.p[0], pose.p[1] + pose.d[1] * t, pose.p[2]); if (l === TH.RIB || l === TH.STERNUM) { kind = 'bone'; break; } if (l === TH.CART) kind = kind === 'bone' ? kind : 'cart'; }
  S.update(0); const sc = eng.render(0, pose, geom, { structs: S, thorax: th }); const hv = heartVisibility(sc, geom); cands.push({ z, kind, pose, hv }); }
const pick = (kind, wantHigh) => { const c = cands.filter((c) => c.kind === kind && c.hv.total > 0).sort((a, b) => wantHigh ? b.hv.frac - a.hv.frac : a.hv.frac - b.hv.frac); return c[0]; };
const gap = pick('gap', true) || pick('cart', true), bone = pick('bone', false);
for (const [nm, c] of [['gap', gap], ['bone', bone]]) if (c) { const p0 = c.pose; const q = makePose(p0.p, [1, 0, 0], p0.d); info['occl_' + nm] = { z: c.z, kind: c.kind, frac: c.hv.frac };
  panel('occl_' + nm, makePose(v3.add(p0.p, [0, 0, 0]), [1, 0, 0], [0, -1, 0]), 150, 40, 8, { thorax: th }); }
// lung: left lateral wall beam
for (let z = 1790; z <= 1830; z += 5) { const sp = th.skinEntry([-260, -5, z], [1, 0, 0], 0, 200); if (!sp) continue; const pose = makePose(v3.add(sp.p, [0.5, 0, 0]), [0, 0, 1], [1, 0, 0]); info.occl_lung = panel('occl_lung', pose, 190, 40, 8, { thorax: th }); info.occl_lung.z = z; break; }
fs.writeFileSync(`${out}/info.json`, JSON.stringify(info, null, 1)); console.log(JSON.stringify(info));
