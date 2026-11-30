// Mitral basic open/close diagnostics in 3D over 30 phases (Phase 5.2 investigation).  node tests/tools/mitral_open_diag.mjs
// orifice = polygon of the two leaflets' free edges projected on the annulus plane; sep = min distance between ant/post surfaces away from the commissures.
import { loadBundle } from './node_bundle.mjs';
import { Structures } from '../../app/js/structures.js';
import { v3 } from '../../app/js/engine.js';
const { manifest: M } = loadBundle(new URL('../../app/data', import.meta.url).pathname);
const S = new Structures(M);
const pt = (L, u, j) => { const i = (u * (L.nv + 1) + j) * 3; return [L.verts[i], L.verts[i + 1], L.verts[i + 2]]; };
console.log('ph  open  annAreaMm2 orificeMm2  orif/ann  tipSepMid(mm)  minSep(mid 50%)  antLen postLen  ringAP ringCom');
for (let k = 0; k < 30; k++) {
  S.update(k / 30); const f = S.frames.mitral, A = S.leaflets.find((l) => l.id === 'mitral_ant'), P = S.leaflets.find((l) => l.id === 'mitral_post');
  const loc = (X) => { const d = v3.sub(X, f.c); return [v3.dot(d, f.com), v3.dot(d, f.ap), v3.dot(d, f.n)]; };
  // annulus area (ring polygon in plane)
  const ring = f.ring.map(loc); let aa = 0; for (let i = 0; i < ring.length; i++) { const a = ring[i], b = ring[(i + 1) % ring.length]; aa += a[0] * b[1] - b[0] * a[1]; } aa = Math.abs(aa) / 2;
  // free-edge polygon: ant row nv from u=0..nu-1, then post row nv from u=0..nu-1 (post runs hi->lo so concatenation closes the loop)
  const poly = []; for (let u = 0; u < A.nu; u++) poly.push(loc(pt(A, u, A.nv))); for (let u = 0; u < P.nu; u++) poly.push(loc(pt(P, u, P.nv)));
  let oa = 0; for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; oa += a[0] * b[1] - b[0] * a[1]; } oa = Math.abs(oa) / 2;
  const um = (A.nu - 1) / 2, ta = loc(pt(A, um, A.nv)), tp = loc(pt(P, um, P.nv)), tipSep = Math.hypot(ta[0] - tp[0], ta[1] - tp[1], ta[2] - tp[2]);
  // min distance between ant and post vertices for the middle 50% of the attachment (u in [nu/4, 3nu/4])
  let ms = 1e9; for (let u = Math.floor(A.nu / 4); u <= Math.ceil(3 * A.nu / 4); u++) for (let j = 0; j <= A.nv; j++) { const a = pt(A, u, j); for (let u2 = 0; u2 < P.nu; u2++) for (let j2 = 0; j2 <= P.nv; j2++) { const b = pt(P, u2, j2); const d = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]); if (d < ms && Math.abs(u2 - (P.nu - 1 - u)) <= 3) ms = d; } }
  const arc = (L, um2) => { let s = 0; for (let j = 0; j < L.nv; j++) s += v3.len ? v3.len(v3.sub(pt(L, um2, j + 1), pt(L, um2, j))) : Math.hypot(...v3.sub(pt(L, um2, j + 1), pt(L, um2, j))); return s; };
  const ap = Math.max(...ring.map((r) => r[1])) - Math.min(...ring.map((r) => r[1])), cm = Math.max(...ring.map((r) => r[0])) - Math.min(...ring.map((r) => r[0]));
  console.log(String(k).padStart(2), S.open.mitral.toFixed(2), aa.toFixed(0).padStart(8), oa.toFixed(0).padStart(9), (oa / aa).toFixed(2).padStart(8), tipSep.toFixed(1).padStart(10), ms.toFixed(1).padStart(14), arc(A, um).toFixed(1).padStart(8), arc(P, um).toFixed(1).padStart(6), ap.toFixed(1).padStart(7), cm.toFixed(1).padStart(7));
}
