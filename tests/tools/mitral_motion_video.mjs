// Mitral-only 3-D beating view + synchronised 2-D echo frames (Phase 5.2 investigation).
// usage: node tests/tools/mitral_motion_video.mjs <outDir> [coaptBow | '{"coaptBow":0.44,"kyAnt":0.15}'] [frames=30]
// writes <outDir>/{side3d,enface,echoPLAX,echoA3C}_kk.png and metrics.json.  side3d uses the SAME pixel mapping as the PLAX echo (orthographic projection onto the scan plane).
import fs from 'node:fs';
import { loadBundle, loadThorax, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose, v3 } from '../../app/js/engine.js';
import { Structures, GEOM } from '../../app/js/structures.js';
const OUT = process.argv[2] || '/tmp/mv/video'; const OVR = process.argv[3] ? (process.argv[3].startsWith('{') ? JSON.parse(process.argv[3]) : { coaptBow: Number(process.argv[3]) }) : {}; const NF = Number(process.argv[4] || 30);
fs.mkdirSync(OUT, { recursive: true }); Object.assign(GEOM.mitral, OVR);   // experimental GEOM.mitral overrides (default = shipped)
const D = new URL('../../app/data', import.meta.url).pathname; const { manifest: M, vol } = loadBundle(D); const th = loadThorax(D); const eng = new ScanEngine(vol);
const S = new Structures(M); const W = 560, H = 467;
const LABC = { 1: [150, 45, 45], 3: [45, 140, 70], 7: [170, 155, 45], 2: [45, 65, 150], 4: [125, 60, 150], 5: [85, 40, 40] };
class Raster { constructor(w, h) { this.w = w; this.h = h; this.rgb = new Uint8ClampedArray(w * h * 4); this.z = new Float32Array(w * h).fill(1e9); for (let i = 0; i < w * h; i++) this.rgb[i * 4 + 3] = 255; }
  px(x, y, c, z = -1e8) { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; const i = y * this.w + x; if (z <= this.z[i]) { this.z[i] = z; const o = i * 4; this.rgb[o] = c[0]; this.rgb[o + 1] = c[1]; this.rgb[o + 2] = c[2]; } }
  tri(a, b, c, col, shade) { const minx = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), maxx = Math.min(this.w - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), miny = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), maxy = Math.min(this.h - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    const d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(d) < 1e-9) return;
    for (let y = miny; y <= maxy; y++) for (let x = minx; x <= maxx; x++) { const l1 = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d, l2 = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d, l3 = 1 - l1 - l2; if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue; const z = l1 * a[2] + l2 * b[2] + l3 * c[2]; this.px(x, y, [col[0] * shade, col[1] * shade, col[2] * shade], z); } }
  line(A, B, c, z = -1e8) { const n = Math.ceil(Math.hypot(B[0] - A[0], B[1] - A[1]) * 2) + 1; for (let i = 0; i <= n; i++) { const t = i / n; this.px(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, c, z); } }
  dot(A, c, r = 3) { for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (dx * dx + dy * dy <= r * r) this.px(A[0] + dx, A[1] + dy, c, -1e8); } }
const COL = { mitral_ant: [235, 80, 70], mitral_post: [70, 190, 240] };
function drawMeshes(R, proj, nView, S) {
  for (const L of S.leaflets.filter((l) => l.valve === 'mitral')) { const V = L.verts, P = (i) => proj([V[i * 3], V[i * 3 + 1], V[i * 3 + 2]]);
    for (const t of L.tris) { const a = P(t[0]), b = P(t[1]), c = P(t[2]); const A = [V[t[0] * 3], V[t[0] * 3 + 1], V[t[0] * 3 + 2]], B = [V[t[1] * 3], V[t[1] * 3 + 1], V[t[1] * 3 + 2]], C = [V[t[2] * 3], V[t[2] * 3 + 1], V[t[2] * 3 + 2]]; const nn = v3.cross ? v3.cross(v3.sub(B, A), v3.sub(C, A)) : null; let sh = 0.7; if (nn) { const l = Math.hypot(...nn) || 1; sh = 0.35 + 0.65 * Math.abs(v3.dot(nn, nView)) / l; } R.tri(a, b, c, COL[L.id], sh); } }
}
function drawRing(R, proj, S) { const ring = S.frames.mitral.ring; for (let i = 0; i < ring.length; i++) R.line(proj(ring[i]), proj(ring[(i + 1) % ring.length]), [255, 255, 255]); }
function drawChordae(R, proj, S) { const C = S.segments; if (!C) return; for (const [i0, i1] of C.segs) { const a = [C.verts[i0 * 3], C.verts[i0 * 3 + 1], C.verts[i0 * 3 + 2]], b = [C.verts[i1 * 3], C.verts[i1 * 3 + 1], C.verts[i1 * 3 + 2]]; R.line(proj(a), proj(b), [255, 225, 100]); } for (let m = 0; m < 2; m++) R.dot(proj([C.verts[m * 3], C.verts[m * 3 + 1], C.verts[m * 3 + 2]]), [255, 150, 40], 3); }
const metrics = [];
const views = { PLAX: th.manifest.views.PLAX, A3C: th.manifest.views.A3C }; const setup = {};
for (const [nm, v] of Object.entries(views)) { const g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 256, ds: 0.45 }); setup[nm] = { v, pose: makePose(v.p, v.e1, v.d), g, conv: new ScanConverter(W, H, g) }; }
for (let k = 0; k < NF; k++) {
  const ph = k * 30 / NF, phi = k / NF; S.update(phi); const f = S.frames.mitral;
  // ---- 2-D echo + 3-D side view (PLAX plane) + en-face (left atrium looking toward LV)
  for (const nm of ['PLAX', 'A3C']) { const { pose, g, conv } = setup[nm]; const sc = eng.render(Math.floor(ph) % 30, pose, g, { structs: S, thorax: th }); const echo = new Uint8ClampedArray(W * H * 4); conv.drawEcho(sc, echo, { gainDb: -2, dr: 52 }); writePNG(`${OUT}/echo${nm}_${String(k).padStart(2, '0')}.png`, W, H, echo);
    // 3-D side view in the same pixel mapping as that echo
    const R = new Raster(W, H); const nS = sc.nS;
    for (let i = 0; i < W * H; i++) { const o = i * 4; if (!conv.inside[i]) { R.rgb[o] = R.rgb[o + 1] = R.rgb[o + 2] = 8; continue; } const L = sc.lab[Math.round(conv.lineF[i]) * nS + Math.round(Math.max(0, conv.sampF[i]))], c = LABC[L] || (L >= 20 ? [38, 38, 38] : [20, 20, 20]); R.rgb[o] = c[0] * 0.55; R.rgb[o + 1] = c[1] * 0.55; R.rgb[o + 2] = c[2] * 0.55; }
    const proj = (P) => { const d = v3.sub(P, pose.p); return [conv.x0 + v3.dot(d, pose.e1) * conv.scale, conv.y0 + v3.dot(d, pose.d) * conv.scale, v3.dot(d, pose.n)]; };
    drawMeshes(R, proj, pose.n, S); drawRing(R, proj, S); drawChordae(R, proj, S); writePNG(`${OUT}/side3d${nm}_${String(k).padStart(2, '0')}.png`, W, H, R.rgb); }
  { const R = new Raster(W, H), sc = 9.5; R.rgb.fill(0); for (let i = 0; i < W * H; i++) { R.rgb[i * 4] = 14; R.rgb[i * 4 + 1] = 14; R.rgb[i * 4 + 2] = 18; R.rgb[i * 4 + 3] = 255; }
    const proj = (P) => { const d = v3.sub(P, f.c); return [W / 2 + v3.dot(d, f.com) * sc, H / 2 + 20 - v3.dot(d, f.ap) * sc, v3.dot(d, f.n)]; };   // x = com, up = ap (anterior up), viewer in the left atrium looking toward the LV
    drawMeshes(R, proj, f.n, S); drawRing(R, proj, S); drawChordae(R, proj, S); writePNG(`${OUT}/enface_${String(k).padStart(2, '0')}.png`, W, H, R.rgb); }
  const cpx = {}; for (const nm of ['PLAX', 'A3C']) { const { pose, conv } = setup[nm], d = v3.sub(f.c, pose.p); cpx[nm] = [conv.x0 + v3.dot(d, pose.e1) * conv.scale, conv.y0 + v3.dot(d, pose.d) * conv.scale, conv.scale]; }
  metrics.push({ k, open: +S.open.mitral.toFixed(3), centre: cpx });
}
fs.writeFileSync(`${OUT}/metrics.json`, JSON.stringify(metrics));
console.log('done', NF, 'frames ->', OUT);
