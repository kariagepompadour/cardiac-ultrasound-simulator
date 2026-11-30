// IVC long-axis analysis (Phase 3.2): separates the possible causes of an interrupted IVC image.
//   (1) scan plane vs vessel axis:    angle between the 3-D IVC principal axis (thorax grid, label 29 below the heart) and the scan plane.
//   (2) gaps in the 3-D structure:     z-slices without IVC between its extent, 26-connected components, per-slice area minimum  (thorax grid; the CT-mask side is in manifest.ct_vessels / .vessel_connectivity_final).
//   (3) ground truth in the plane:     label 29 sampled directly from the thorax grid on the scan plane (1 mm Cartesian) -> components / longest component length.
//   (4) rendered image:                the same measures on the scan engine's label map at several phases -> a break present in (4) but not in (3) is a renderer / sampling effect.
//   usage: node preprocess/analyze_ivc.mjs <appDataDir> <out.json> [views=IVC_LONG,IVC_RA]
import fs from 'node:fs';
import { loadBundle, loadThorax } from '../tests/tools/node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose, v3 } from '../app/js/engine.js';
import { Structures } from '../app/js/structures.js';
import { EVAL_GEOM } from '../app/js/viewcheck.js';
const [dir, out, vlist] = process.argv.slice(2); const names = (vlist || 'IVC_LONG,IVC_RA').split(',');
const { manifest: M, vol } = loadBundle(dir); const th = loadThorax(dir); const eng = new ScanEngine(vol), S = new Structures(M); const V = th.manifest.views || {};
// ---- 3-D structure of label 29 in the thorax grid ---------------------------------------------------------------------------------------------------------------
const pts = [], perZ = new Map(); const { nx, ny, nz, h, ox, oy, oz } = th;
for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (th.data[(k * ny + j) * nx + i] === 29) { pts.push([ox + i * h, oy + j * h, oz + k * h]); perZ.set(k, (perZ.get(k) || 0) + 1); }
const zs = [...perZ.keys()].sort((a, b) => a - b), gaps = []; for (let k = zs[0]; k <= zs[zs.length - 1]; k++) if (!perZ.has(k)) gaps.push(k);
const mean = [0, 1, 2].map((a) => pts.reduce((s, p) => s + p[a], 0) / pts.length); const C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
for (const p of pts) for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) C[a][b] += (p[a] - mean[a]) * (p[b] - mean[b]) / pts.length;
let ax = [0.1, 0.2, 1]; for (let it = 0; it < 60; it++) { const n = [0, 1, 2].map((a) => C[a][0] * ax[0] + C[a][1] * ax[1] + C[a][2] * ax[2]); ax = v3.unit(n); } if (ax[2] < 0) ax = v3.mul(ax, -1);
function comps3(set) {   // 26-connected components of voxel index set
  const idx = (i, j, k) => (k * ny + j) * nx + i; const seen = new Set(), sizes = [];
  for (const s of set) { if (seen.has(s)) continue; let n = 0; const st = [s]; seen.add(s); while (st.length) { const c = st.pop(); n++; const i = c % nx, j = Math.floor(c / nx) % ny, k = Math.floor(c / (nx * ny));
    for (let dk = -1; dk <= 1; dk++) for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj, d = k + dk; if (a < 0 || b < 0 || d < 0 || a >= nx || b >= ny || d >= nz) continue; const q = idx(a, b, d); if (set.has(q) && !seen.has(q)) { seen.add(q); st.push(q); } } } sizes.push(n); }
  return sizes.sort((a, b) => b - a);
}
const set29 = new Set(); for (let q = 0; q < th.data.length; q++) if (th.data[q] === 29) set29.add(q);
const areas = zs.map((k) => perZ.get(k)); const s3 = { voxels: pts.length, z_extent_mm: +((zs[zs.length - 1] - zs[0]) * h).toFixed(1), z_slices_without_ivc: gaps.length, min_slice_area_voxels: Math.min(...areas), components_26: comps3(set29).slice(0, 6), principal_axis_ras: ax.map((x) => +x.toFixed(3)) };
// ---- plane analysis ---------------------------------------------------------------------------------------------------------------------------------------------
function labelComps(mask, W, H, minPx) {   // 8-connected components of a boolean raster; returns [{n, pts}] sorted
  const seen = new Uint8Array(W * H), res = [];
  for (let s = 0; s < W * H; s++) { if (!mask[s] || seen[s]) continue; const st = [s], cp = []; seen[s] = 1; while (st.length) { const c = st.pop(); cp.push(c); const x = c % W, y = (c - x) / W;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const a = x + dx, b = y + dy; if (a < 0 || b < 0 || a >= W || b >= H) continue; const q = b * W + a; if (mask[q] && !seen[q]) { seen[q] = 1; st.push(q); } } } if (cp.length >= minPx) res.push(cp); }
  return res.sort((a, b) => b.length - a.length);
}
function stats(comps, total, toXY) {
  if (!comps.length) return { components: 0, pixels: total, largest_fraction: 0, longest_mm: 0 };
  let best = 0; const big = comps[0].map(toXY); for (let i = 0; i < big.length; i += Math.max(1, Math.floor(big.length / 400))) for (let j = i + 1; j < big.length; j += Math.max(1, Math.floor(big.length / 400))) best = Math.max(best, Math.hypot(big[i][0] - big[j][0], big[i][1] - big[j][1]));
  return { components: comps.length, pixels: total, largest_fraction: +(comps[0].length / total).toFixed(3), longest_mm: +best.toFixed(1), sizes: comps.slice(0, 4).map((c) => c.length) };
}
const res = { grid_3d: s3, views: {} };
for (const name of names) {
  const v = V[name]; if (!v) { res.views[name] = { failed: 'view missing' }; continue; }
  const pose = makePose(v.p, v.e1, v.d), nrm = v3.cross(pose.e1, pose.d), out_of_plane = Math.asin(Math.min(1, Math.abs(v3.dot(ax, nrm)))) * 180 / Math.PI, g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, ...EVAL_GEOM });
  // ground truth on the plane (1 mm Cartesian), restricted to the sector
  const Wd = Math.ceil(2 * v.depth_mm * Math.sin(v.half_deg * Math.PI / 180)) + 1, Hd = Math.ceil(v.depth_mm) + 1, gt = new Uint8Array(Wd * Hd), ra = new Uint8Array(Wd * Hd); let ngt = 0;
  for (let yy = 0; yy < Hd; yy++) for (let xx = 0; xx < Wd; xx++) { const x = xx - (Wd - 1) / 2, y = yy, r = Math.hypot(x, y); if (r < 3 || r > v.depth_mm || Math.abs(Math.atan2(x, y)) > v.half_deg * Math.PI / 180) continue;
    const q = v3.add(pose.p, v3.add(v3.mul(pose.e1, x), v3.mul(pose.d, y))); if (th.labelAt(q[0], q[1], q[2]) === 29) { gt[yy * Wd + xx] = 1; ngt++; } }
  const gtc = labelComps(gt, Wd, Hd, 12), gts = stats(gtc, ngt, (c) => [c % Wd, Math.floor(c / Wd)]);
  const rend = []; for (const k of [0, 6, 12, 18, 24]) {
    S.update(k / 30); const sc = eng.render(k, pose, g, { structs: { surfaces: S.surfaces.map((s) => ({ ...s, verts: Float32Array.from(s.verts) })), segments: { ...S.segments, verts: Float32Array.from(S.segments.verts) } }, thorax: th });
    const nL = g.nLines, nS = g.nS, m29 = new Uint8Array(nL * nS); let n29 = 0, nRA = 0; for (let i = 0; i < nL * nS; i++) { if (sc.lab[i] === 29) { m29[i] = 1; n29++; } else if (sc.lab[i] === 4) nRA++; }
    const cs = labelComps(m29, nS, nL, 30); const toXY = (c) => { const si = c % nS, li = (c - si) / nS, r = (si + 1) * g.ds; return [r * g.sn[li], r * g.cs[li]]; };
    const st = stats(cs, n29, toXY); st.phase = k; st.ra_pixels = nRA; st.visible_fraction_gain_gt_0_03 = (() => { let a = 0, b = 0; for (let i = 0; i < nL * nS; i++) if (m29[i]) { b++; if (sc.gain[i] > 0.03) a++; } return b ? +(a / b).toFixed(3) : 0; })();
    rend.push(st); }
  res.views[name] = { out_of_plane_angle_deg: +out_of_plane.toFixed(1), plane_ground_truth: gts, rendered: rend };
  console.log(name.padEnd(9), 'IVC axis vs plane (out-of-plane) %s deg | plane GT: comps %d longest %s mm largest-frac %s | rendered: ' .replace('%s', out_of_plane.toFixed(0)).replace('%d', gts.components).replace('%s', gts.longest_mm).replace('%s', gts.largest_fraction), rend.map((r) => `${r.components}c/${r.longest_mm}mm`).join(' '));
}
console.log('3-D IVC:', JSON.stringify(s3)); fs.writeFileSync(out, JSON.stringify(res, null, 1));
