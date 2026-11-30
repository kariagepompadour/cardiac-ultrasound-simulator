// Virtual M-mode through the mitral leaflets (Phase 5.2, user suggestion: judge valve motion by the M-mode "M" pattern, not B-mode stills).
// usage: node tests/tools/mitral_mmode.mjs <outPrefix> [GEOM.mitral override JSON] [view=PLAX] [frames=120] [lineOffsetDeg=0]
// writes <outPrefix>.png (M-mode, time -> right, depth -> down, one beam), <outPrefix>.json (traces, chosen beam).  Uses the SAME scan engine / thorax as the app; leaflets move continuously (phi), the CT/Duke volume steps by phase.
import fs from 'node:fs';
import { loadBundle, loadThorax, writePNG } from './node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose, v3 } from '../../app/js/engine.js';
import { Structures, GEOM, EFA } from '../../app/js/structures.js';
import { ScanConverter } from '../../app/js/engine.js';
const [pre, ovr, viewName = 'PLAX', nfS = '120', offS = '0'] = process.argv.slice(2); if (ovr) Object.assign(GEOM.mitral, JSON.parse(ovr)); const NF = Number(nfS), OFF = Number(offS);
if (process.env.EFA === '0') EFA.on = false;   // env EFA=0: data-derived (old) mitral opening curve
const D = new URL('../../app/data', import.meta.url).pathname; const { manifest: M, vol } = loadBundle(D); const th = loadThorax(D); const eng = new ScanEngine(vol); const S = new Structures(M);
const v = th.manifest.views[viewName], pose = makePose(v.p, v.e1, v.d), g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 256, ds: 0.45 });
// beam: through the anterior-leaflet free edge (mid-diastole), perpendicular-ish to the long axis in PLAX; offset for sweeps
S.update(18 / 30); const A = S.leaflets.find((l) => l.id === 'mitral_ant'); const um = (A.nu - 1) / 2, i0 = (um * (A.nv + 1) + A.nv) * 3; const tip = [A.verts[i0], A.verts[i0 + 1], A.verts[i0 + 2]], dd = v3.sub(tip, pose.p);
const X = v3.dot(dd, pose.e1), Y = v3.dot(dd, pose.d), thTip = Math.atan2(X, Y) * 180 / Math.PI + OFF; let li = Math.round(((thTip + g.halfDeg) / (2 * g.halfDeg)) * (g.nLines - 1)); li = Math.max(0, Math.min(g.nLines - 1, li));
const r0 = Math.hypot(X, Y), s0 = Math.max(0, Math.round((r0 - 45) / g.ds)), s1 = Math.min(g.nS, Math.round((r0 + 35) / g.ds)), nR = s1 - s0;       // depth window around the valve
const lut = new Uint8Array(1024); for (let i = 0; i < 1024; i++) { const db = 20 * Math.log10(i / 512 + 1e-5) - 2; lut[i] = Math.max(0, Math.min(255, Math.round(255 * (db + 52) / 52))); }
const BDIR = process.env.BDIR, WB = 560, HB = 467, conv = BDIR ? new ScanConverter(WB, HB, g) : null; if (BDIR) fs.mkdirSync(BDIR, { recursive: true });
const img = new Uint8ClampedArray(NF * nR * 4), tr = { ant: [], post: [], open: [], t: [] };
for (let k = 0; k < NF; k++) { const phi = k / NF, ph = Math.floor(phi * 30) % 30; S.update(phi); const sc = eng.render(ph, pose, g, { structs: S, thorax: th }); const nS = sc.nS; const a = [], p = [];
  for (let s = s0; s < s1; s++) { const e = sc.env[li * nS + s], gg = lut[Math.min(1023, (e * 512) | 0)], o = (((s - s0) * NF) + k) * 4; img[o] = img[o + 1] = img[o + 2] = gg; img[o + 3] = 255; const t = sc.tlab[li * nS + s]; if (t === 12) a.push(s * g.ds); else if (t === 17) p.push(s * g.ds); }
  if (BDIR) { const eb = new Uint8ClampedArray(WB * HB * 4); conv.drawEcho(sc, eb, { gainDb: -2, dr: 52 }); const th2 = g.th[li]; for (let r = 5; r < g.depth; r += 0.4) { const px = Math.round(conv.x0 + r * Math.sin(th2) * conv.scale), py = Math.round(conv.y0 + r * Math.cos(th2) * conv.scale); if (px >= 0 && py >= 0 && px < WB && py < HB && Math.floor(r / 3) % 2 === 0) { const o = (py * WB + px) * 4; eb[o] = 255; eb[o + 1] = 230; eb[o + 2] = 60; } } writePNG(`${BDIR}/b_${String(k).padStart(3, '0')}.png`, WB, HB, eb); }
  const mean = (x) => (x.length ? x.reduce((q, w) => q + w, 0) / x.length : null); tr.ant.push(mean(a)); tr.post.push(mean(p)); tr.open.push(+S.open.mitral.toFixed(3)); tr.t.push(+phi.toFixed(4)); }
writePNG(`${pre}.png`, NF, nR, img); fs.writeFileSync(`${pre}.json`, JSON.stringify({ view: viewName, line: li, thetaDeg: -g.halfDeg + 2 * g.halfDeg * li / (g.nLines - 1), depthMm: [s0 * g.ds, s1 * g.ds], ds: g.ds, NF, ovr: ovr || null, ...tr }));
const cnt = (x) => x.filter((q) => q !== null).length; console.log(viewName, 'beam', li, 'theta', (-g.halfDeg + 2 * g.halfDeg * li / (g.nLines - 1)).toFixed(1), 'deg; frames with ant leaflet on beam', cnt(tr.ant), '/', NF, ' post', cnt(tr.post));
