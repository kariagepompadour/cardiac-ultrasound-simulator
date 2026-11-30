// Mitral leaflet length / coaptation-line diagnostics over 30 phases (Phase 5.1c, Codex C4 follow-up).
// usage: node tests/tools/mitral_leaflet_diag.mjs [coaptBow ...]     (default: 0 0.2 0.3 0.4 0.5)
// Lengths are the mesh arc along the central column from hinge to free edge of the DISPLAYED leaflet (not a clinical measurement).
import { loadBundle } from './node_bundle.mjs';
import { Structures, GEOM } from '../../app/js/structures.js';
import { v3 } from '../../app/js/engine.js';
const { manifest: M } = loadBundle(new URL('../../app/data', import.meta.url).pathname);
const bows = process.argv.length > 2 ? process.argv.slice(2).map(Number) : [0, 0.2, 0.3, 0.4, 0.5];
const arc = (L, um) => { let s = 0; for (let j = 0; j < L.nv; j++) { const i0 = (um * (L.nv + 1) + j) * 3, i1 = i0 + 3; s += Math.hypot(L.verts[i1] - L.verts[i0], L.verts[i1 + 1] - L.verts[i0 + 1], L.verts[i1 + 2] - L.verts[i0 + 2]); } return s; };
const rng = (x) => x.length ? `${Math.min(...x).toFixed(1)}-${Math.max(...x).toFixed(1)}` : '-';
for (const bow of bows) {
  GEOM.mitral.coaptBow = bow; const S = new Structures(M); const sys = [[], [], []], dia = [[], [], []];
  for (let k = 0; k < 30; k++) {
    S.update(k / 30); const f = S.frames.mitral, A = S.leaflets.find((l) => l.id === 'mitral_ant'), P = S.leaflets.find((l) => l.id === 'mitral_post'), um = (A.nu - 1) / 2;
    const at = (L, j) => { const i = (um * (L.nv + 1) + j) * 3; return [L.verts[i], L.verts[i + 1], L.verts[i + 2]]; }, ap = (x) => v3.dot(v3.sub(x, f.c), f.ap);
    const frac = (ap(at(A, A.nv)) - ap(at(P, 0))) / (ap(at(A, 0)) - ap(at(P, 0)));   // 0 = posterior hinge, 1 = anterior hinge
    const tgt = S.open.mitral < 0.1 ? sys : S.open.mitral > 0.8 ? dia : null; if (tgt) { tgt[0].push(arc(A, um)); tgt[1].push(arc(P, um)); tgt[2].push(frac); }
  }
  console.log(`coaptBow ${bow}: closed(n=${sys[0].length}) ant ${rng(sys[0])} post ${rng(sys[1])} line at ${rng(sys[2])} of AP from post hinge | open(n=${dia[0].length}) ant ${rng(dia[0])} post ${rng(dia[1])}`);
}
