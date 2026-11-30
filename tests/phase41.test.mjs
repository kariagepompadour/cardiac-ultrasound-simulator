// Phase 4.1 tests (C: labelAtSmooth with up to 8 labels; D: acoustic-window effect of the boosted smoothing).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Thorax } from '../app/js/thorax.js';

const mk = (labels, n = 4) => { const data = new Uint8Array(n * n * n); labels(data, n); return new Thorax({ grid: { nx: n, ny: n, nz: n, spacing_mm: 2, origin_ras_mm: [0, 0, 0] }, provenance: 'synthetic_placeholder' }, data); };
/** independent reference: plain Map tally, same weights */
function ref(th, x, y, z, boost) {
  const fx = x / 2, fy = y / 2, fz = z / 2, i0 = Math.floor(fx), j0 = Math.floor(fy), k0 = Math.floor(fz), t = [fx - i0, fy - j0, fz - k0], M = new Map();
  for (let c = 0; c < 8; c++) { const o = [c & 1, (c >> 1) & 1, (c >> 2) & 1]; let w = 1; for (let a = 0; a < 3; a++) w *= o[a] ? t[a] : 1 - t[a]; if (w <= 0) continue;
    const l = th.data[((k0 + o[2]) * th.ny + (j0 + o[1])) * th.nx + (i0 + o[0])]; M.set(l, (M.get(l) || 0) + w * ([23, 24, 25, 31, 26, 34].includes(l) ? boost : 1)); }
  let bl = -1, bw = -1; for (const [l, w] of M) if (w > bw + 1e-12) { bw = w; bl = l; } return bl;
}
test('4.1-C: a cell with 8 distinct labels returns the label of the nearest corner (the old 4-label tally lost labels 5..8)', () => {
  const pool = [20, 21, 22, 27, 28, 29, 30, 32];             // none of them boosted
  const th = mk((d, n) => { for (let c = 0; c < 8; c++) d[((1 + ((c >> 2) & 1)) * n + (1 + ((c >> 1) & 1))) * n + (1 + (c & 1))] = pool[c]; });
  for (let c = 0; c < 8; c++) { const p = [2 + 2 * ((c & 1) ? 0.85 : 0.15), 2 + 2 * (((c >> 1) & 1) ? 0.85 : 0.15), 2 + 2 * (((c >> 2) & 1) ? 0.85 : 0.15)]; assert.equal(th.labelAtSmooth(p[0], p[1], p[2], 1), pool[c], 'corner ' + c); }
});
test('4.1-C: cells with 5, 6, 7 and 8 distinct labels (incl. boosted classes) agree with an independent reference on random queries', () => {
  for (const nl of [5, 6, 7, 8]) {
    const pool = [20, 23, 25, 26, 27, 32, 34, 21].slice(0, nl); let seed = 12345 + nl; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const th = mk((d) => { for (let i = 0; i < d.length; i++) d[i] = pool[Math.floor(rnd() * pool.length)]; }); let bad = 0, n = 0;
    for (let q = 0; q < 3000; q++) { const p = [2 + rnd() * 2, 2 + rnd() * 2, 2 + rnd() * 2]; for (const b of [1, 2.2]) { n++; if (th.labelAtSmooth(p[0], p[1], p[2], b) !== ref(th, p[0], p[1], p[2], b)) bad++; } }
    assert.equal(bad, 0, `${nl} labels: ${bad}/${n} disagree`);
  }
});
test('4.1-C negative: the fifth..eighth label must be able to win (regression for the overwritten tally slot)', () => {
  const pool = [20, 21, 22, 27, 28, 29, 30, 32], th = mk((d, n) => { for (let c = 0; c < 8; c++) d[((1 + ((c >> 2) & 1)) * n + (1 + ((c >> 1) & 1))) * n + (1 + (c & 1))] = pool[c]; });
  const wins = new Set(); for (let c = 0; c < 8; c++) wins.add(th.labelAtSmooth(2 + ((c & 1) ? 1.8 : 0.2), 2 + (((c >> 1) & 1) ? 1.8 : 0.2), 2 + (((c >> 2) & 1) ? 1.8 : 0.2), 1));
  assert.equal(wins.size, 8);
});

// ---- 4.1-D: boosted smoothing must not widen bone by more than a small, documented amount (real thorax; recorded in experiments/phase4_1/window_and_perf.json)
import fs from 'node:fs'; import path from 'node:path';
import { loadThorax } from './tools/node_bundle.mjs';
const REAL = fs.existsSync(path.resolve('app/data/thorax_manifest.json')) && JSON.parse(fs.readFileSync(path.resolve('app/data/thorax_manifest.json'))).provenance === 'totalsegmentator_v2';
test('4.1-D: effective bone extent after smoothing (default boost) is within +8% of the original voxel grid near bone; boost 2.2 (Phase 4.0) was +11% and is now NOT the default', { skip: !REAL }, () => {
  const th = loadThorax(path.resolve('app/data')), V = th.manifest.views.PLAX, BONE = new Set([23, 24, 25, 31]); let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  let n = 0, near = 0, sm = 0, sm22 = 0;
  for (let i = 0; i < 150000; i++) { const r = 5 + rnd() * 150, x = V.p[0] + V.d[0] * r + (rnd() - .5) * 80, y = V.p[1] + V.d[1] * r + (rnd() - .5) * 80, z = V.p[2] + V.d[2] * r + (rnd() - .5) * 80;
    if (![[0, 0, 0], [3, 0, 0], [0, 3, 0], [0, 0, 3]].some((o) => BONE.has(th.labelAt(x + o[0], y + o[1], z + o[2])))) continue; n++;
    if (BONE.has(th.labelAt(x, y, z))) near++; if (BONE.has(th.labelAtSmooth(x, y, z))) sm++; if (BONE.has(th.labelAtSmooth(x, y, z, 2.2))) sm22++; }
  assert.ok(n > 2000, 'enough samples ' + n); const g = sm / near, g22 = sm22 / near;
  assert.ok(g < 1.08, `default boost: bone extent x${g.toFixed(3)}`); assert.ok(g22 > g, 'boost 2.2 is wider than the default');
});
test('4.1-D: smoothing never removes an isolated 1-voxel rib entirely (the point at the voxel centre stays bone)', () => {
  const th = mk((d, n) => { d.fill(32); d[(2 * n + 2) * n + 2] = 23; }); assert.equal(th.labelAtSmooth(4, 4, 4), 23);
});
