// Acceptance criteria for the standard echo views, evaluated on the scan produced by the echo engine.
//   scan.lab  : tissue labels from the 4D volume (1-8 chambers/vessels, 11 papillary muscle)
//   scan.tlab : thin-structure labels (12 mitral ant., 17 mitral post., 13 aortic, 14/18/19 tricuspid ant./sept./post., 15 pulmonic, 16 chordae)
//               -- argmax over (amplitude, priority, code): independent of draw order.
// Valve criteria are SHAPE tests on a Cartesian raster (orifice = closed contour enclosing a hole, leaflet identification at the hole boundary,
// long/short axis and area, coaptation contact, three arms meeting at a common centre).  A filled disc, a plain ring or three disconnected lines must fail.
// Every feature is a margin (>= 1 passes) so that the pose search can climb it.

/** Canonical evaluation resolution: shape criteria depend on the polar sampling, so search, manifest statistics and tests all use this. */
export const EVAL_GEOM = { nLines: 160, ds: 0.7 };
const THIN_MV = [12, 17], THIN_TV = [14, 18, 19];

export function labelStats(scan, g) {
  const nL = g.nLines, nS = g.nS, st = Array.from({ length: 20 }, () => ({ n: 0, area: 0, x: 0, y: 0 })), dth = nL > 1 ? (g.th[1] - g.th[0]) : 0;
  for (let li = 0; li < nL; li++) {
    const s = g.sn[li], c = g.cs[li];
    for (let si = 0; si < nS; si++) {
      const i = li * nS + si; let l = scan.lab[i]; const t = scan.tlab ? scan.tlab[i] : 0; if (t) l = t; if (l > 19) continue;
      const r = (si + 1) * g.ds, w = r * dth * g.ds, o = st[l];
      o.n++; o.area += w; o.x += r * s * w; o.y += r * c * w;
    }
  }
  for (const o of st) if (o.area > 0) { o.x /= o.area; o.y /= o.area; }
  return st;
}

/** Cartesian raster of the scan (polar cell lookup). T = thin label, L = tissue label (255 outside the sector). */
export function cartRaster(scan, g, step = 0.7) {
  const half = g.halfDeg * Math.PI / 180, xmax = g.depth * Math.sin(half), W = Math.ceil(2 * xmax / step) + 1, H = Math.ceil(g.depth / step) + 1, x0 = -xmax, T = new Uint8Array(W * H), L = new Uint8Array(W * H).fill(255);
  const nL = g.nLines, nS = g.nS;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const X = x0 + i * step, Y = j * step, r = Math.hypot(X, Y); if (Y <= 0 || r < g.minR || r > g.depth) continue;
    const th = Math.atan2(X, Y); if (th < -half || th > half) continue;
    const li = Math.round((th + half) / (2 * half) * (nL - 1)), si = Math.round(r / g.ds - 1); if (si < 0 || si >= nS) continue;
    const k = li * nS + si; L[j * W + i] = scan.lab[k]; T[j * W + i] = scan.tlab ? scan.tlab[k] : 0;
  }
  return { W, H, x0, step, T, L };
}

function dilate(mask, W, H, it = 1) {
  let cur = mask;
  for (let n = 0; n < it; n++) { const out = new Uint8Array(cur); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (cur[j * W + i]) { for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if (a >= 0 && a < W && b >= 0 && b < H) out[b * W + a] = 1; } } cur = out; }
  return cur;
}
function axes(pts, step) {                                              // PCA axes (full lengths of the equivalent ellipse) in mm and the long-axis direction
  const n = pts.length; if (n < 3) return { long: 0, short: 0, dir: [1, 0] };
  let mx = 0, my = 0; for (const [x, y] of pts) { mx += x; my += y; } mx /= n; my /= n;
  let sxx = 0, syy = 0, sxy = 0; for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); } sxx /= n; syy /= n; sxy /= n;
  const tr = sxx + syy, det = sxx * syy - sxy * sxy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det)), l1 = tr / 2 + disc, l2 = Math.max(0, tr / 2 - disc);
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  return { long: 4 * Math.sqrt(l1) * step, short: 4 * Math.sqrt(l2) * step, dir: [Math.cos(ang), Math.sin(ang)], c: [mx, my] };
}

/** Mitral orifice: the largest region NOT reachable from the outside without crossing a leaflet (closed contour of leaflet cells). */
export function analyzeOrifice(R, codes = THIN_MV, closePx = 8) {
  const { W, H, T, L, step } = R, isLeaf = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) if (codes.includes(T[i])) isLeaf[i] = 1;
  const barrier = dilate(isLeaf, W, H, closePx), reach = new Uint8Array(W * H), q = [];   // closing radius ~5.6 mm: leaflet edges that converge toward the commissures (gap < ~11 mm) count as one closed contour
  const push = (i) => { if (!barrier[i] && !reach[i]) { reach[i] = 1; q.push(i); } };
  for (let i = 0; i < W; i++) { push(i); push((H - 1) * W + i); } for (let j = 0; j < H; j++) { push(j * W); push(j * W + W - 1); }
  for (let i = 0; i < W * H; i++) if (L[i] === 255) push(i);                                   // outside the sector is "outside"
  while (q.length) { const k = q.pop(), x = k % W, y = (k / W) | 0; if (x > 0) push(k - 1); if (x < W - 1) push(k + 1); if (y > 0) push(k - W); if (y < H - 1) push(k + W); }
  // enclosed = neither barrier nor reached ; take the largest connected component
  const seen = new Uint8Array(W * H); let best = null;
  for (let s = 0; s < W * H; s++) {
    if (barrier[s] || reach[s] || seen[s]) continue; const comp = [], st = [s]; seen[s] = 1;
    while (st.length) { const k = st.pop(); comp.push(k); const x = k % W, y = (k / W) | 0; for (const [a, b] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { if (a < 0 || a >= W || b < 0 || b >= H) continue; const m = b * W + a; if (!barrier[m] && !reach[m] && !seen[m]) { seen[m] = 1; st.push(m); } } }
    if (!best || comp.length > best.length) best = comp;
  }
  if (best && best.length >= 4) { const hm = new Uint8Array(W * H); for (const k of best) hm[k] = 1; let g = hm; for (let n = 0; n < closePx; n++) { const o = new Uint8Array(g); for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (g[j * W + i]) for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) if (a >= 0 && a < W && b >= 0 && b < H && !isLeaf[b * W + a]) o[b * W + a] = 1; g = o; } best = []; for (let k = 0; k < W * H; k++) if (g[k]) best.push(k); }
  if (!best || best.length < 4) return { found: false, area: 0, long: 0, short: 0, antFrac: 0, postFrac: 0, perpendicular: 0, inCavity: 0 };
  const pts = best.map((k) => [k % W, (k / W) | 0]), ax = axes(pts, step);
  // which leaflets bound the hole (raw leaflet cells within 2 px of a hole cell)
  const cnt = { 12: 0, 17: 0, other: 0 }; const holeSet = new Set(best); let boundary = 0;
  const near = new Map();
  for (const k of best) { const x = k % W, y = (k / W) | 0; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const a = x + di, b = y + dj; if (a < 0 || a >= W || b < 0 || b >= H) continue; const m = b * W + a; if (isLeaf[m] && !near.has(m)) near.set(m, T[m]); } }
  for (const [, t] of near) { boundary++; if (t === 12) cnt[12]++; else if (t === 17) cnt[17]++; else cnt.other++; }
  // leaflet separation axis (ant centroid -> post centroid) must be roughly perpendicular to the orifice long axis (commissure-to-commissure)
  const cen = (code) => { let sx = 0, sy = 0, n = 0; for (const [m, t] of near) if (t === code) { sx += m % W; sy += (m / W) | 0; n++; } return n ? [sx / n, sy / n] : null; };
  const ca = cen(12), cp = cen(17); let perp = 0;
  if (ca && cp) { const dx = cp[0] - ca[0], dy = cp[1] - ca[1], dl = Math.hypot(dx, dy) || 1; perp = 1 - Math.abs((dx * ax.dir[0] + dy * ax.dir[1]) / dl); }
  let inCav = 0; for (const k of best) { const l = L[k]; if (l === 1 || l === 11 || l === 3) inCav++; }
  return { found: true, area: best.length * step * step, long: ax.long, short: ax.short, antFrac: cnt[12] / Math.max(1, boundary), postFrac: cnt[17] / Math.max(1, boundary), perpendicular: perp, inCavity: inCav / best.length };
}

/** Coaptation of two leaflet labels: contact length (mm) between 4-connected cells of a and b (after 1-px dilation of each). */
export function analyzeCoaptation(R, a = 12, b = 17) {
  const { W, H, T, step } = R, A = new Uint8Array(W * H), B = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) { if (T[i] === a) A[i] = 1; else if (T[i] === b) B[i] = 1; }
  const A1 = dilate(A, W, H, 2); let n = 0, minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9;
  for (let i = 0; i < W * H; i++) if (A1[i] && B[i]) { n++; const x = i % W, y = (i / W) | 0; minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
  return { contact: n * step, extent: n ? Math.hypot(maxx - minx, maxy - miny) * step : 0 };
}

/** Mercedes-Benz sign on label `code`: exactly three arms ~120 deg apart that all reach a COMMON centre. */
export function analyzeMercedes(R, code = 13) {
  const { W, H, T, step } = R, pts = []; for (let i = 0; i < W * H; i++) if (T[i] === code) pts.push([i % W, (i / W) | 0]);
  if (pts.length < 12) return { found: false, arms: 0, spacing: 0, reach: 0, centre: 0, area: pts.length * step * step };
  const set = new Uint8Array(W * H); for (const [x, y] of pts) set[y * W + x] = 1; const near1 = dilate(set, W, H, 1);
  // centre = the cell of the label's neighbourhood that is closest (on average) to all cells weighted... use centroid of the point cloud
  let cx = 0, cy = 0; for (const [x, y] of pts) { cx += x; cy += y; } cx /= pts.length; cy /= pts.length;
  let rmax = 0; for (const [x, y] of pts) rmax = Math.max(rmax, Math.hypot(x - cx, y - cy));
  // arms from the angular occupancy of the outer annulus 0.55..1.0 rmax
  const nb = 36, bins = new Array(nb).fill(0);
  for (const [x, y] of pts) { const r = Math.hypot(x - cx, y - cy); if (r < 0.55 * rmax) continue; bins[Math.floor(((Math.atan2(y - cy, x - cx) + Math.PI) / (2 * Math.PI)) * nb) % nb]++; }
  const occ = bins.map((b) => b >= 1); let start = occ.findIndex((o, i) => o && !occ[(i + nb - 1) % nb]); const arms = [];
  if (start >= 0) { let i = start, g = 0; do { if (occ[i]) { let j = i, w = 0, sum = 0; while (occ[j % nb] && w < nb) { sum += (j % nb) * bins[j % nb]; w++; j++; } arms.push({ ang: (((i + (w - 1) / 2) % nb) + 0.5) * 360 / nb, w }); i = j % nb; } else i = (i + 1) % nb; g++; } while (i !== start && g < 3 * nb); }
  const merged = arms.length;
  let spacing = 0, reach = 0, centre = 0;
  if (merged === 3) {
    const a = arms.map((x) => x.ang).sort((p, q) => p - q), d = [a[1] - a[0], a[2] - a[1], 360 - a[2] + a[0]];
    spacing = 1 - Math.max(...d.map((x) => Math.abs(x - 120))) / 70;
    // each arm must be continuous from the centre outward: occupancy of the ray (dilated by 1 px) over radius 0.15..0.9 rmax
    const rs = arms.map((arm) => { const th = (arm.ang - 180) * Math.PI / 180; let hit = 0, tot = 0; for (let r = 0.15 * rmax; r <= 0.9 * rmax; r += 0.5) { tot++; const x = Math.round(cx + r * Math.cos(th)), y = Math.round(cy + r * Math.sin(th)); if (x >= 0 && x < W && y >= 0 && y < H && near1[y * W + x]) hit++; } return hit / Math.max(1, tot); });
    reach = Math.min(...rs);
    // common centre: cells of the label within 0.25 rmax of the centroid, relative to a minimal triple-junction population
    let nc = 0; for (const [x, y] of pts) if (Math.hypot(x - cx, y - cy) < 0.25 * rmax) nc++; centre = nc / Math.max(6, 0.35 * 3 * 0.25 * rmax);
  }
  return { found: true, arms: merged, spacing, reach, centre, rmaxMm: rmax * step, area: pts.length * step * step };
}

/** Area (mm^2) of a tissue label (any code incl. thorax labels 20-33). */
export function labArea(scan, g, code) {
  const nL = g.nLines, nS = g.nS, dth = g.th[1] - g.th[0]; let a = 0;
  for (let li = 0; li < nL; li++) for (let si = 0; si < nS; si++) if (scan.lab[li * nS + si] === code) a += (si + 1) * g.ds * dth * g.ds;
  return a;
}
/** Contact (4-neighbour cell pairs, in mm) between two tissue labels of the polar map. */
export function contactLL(scan, g, a, b) {
  const nL = g.nLines, nS = g.nS; let n = 0;
  for (let li = 0; li < nL; li++) for (let si = 0; si < nS; si++) { if (scan.lab[li * nS + si] !== a) continue; for (const [dl, ds] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const l2 = li + dl, s2 = si + ds; if (l2 < 0 || l2 >= nL || s2 < 0 || s2 >= nS) continue; if (scan.lab[l2 * nS + s2] === b) n++; } }
  return n * g.ds;
}
/** Fraction of the heart (cavity/wall labels 1-8, 11) samples of the sector that are acoustically visible (two-way gain above -30 dB): rib / lung shadowing lowers it. */
export function heartVisibility(scan, g, thr = 0.03) {
  let tot = 0, vis = 0; const nL = g.nLines, nS = g.nS, dth = g.th[1] - g.th[0];
  for (let li = 0; li < nL; li++) for (let si = 0; si < nS; si++) { const l = scan.lab[li * nS + si]; if (!((l >= 1 && l <= 8) || l === 11)) continue; const w = (si + 1) * g.ds * dth * g.ds; tot += w; if (scan.gain[li * nS + si] > thr) vis += w; }
  return { total: tot, visible: vis, frac: tot > 0 ? vis / tot : 0 };
}
/** Fraction of the samples of the given tissue labels that are acoustically visible (two-way gain above -30 dB). */
export function labelVisibility(scan, g, labels, thr = 0.03) {
  let tot = 0, vis = 0; const nL = g.nLines, nS = g.nS, dth = g.th[1] - g.th[0], set = new Set(labels);
  for (let li = 0; li < nL; li++) for (let si = 0; si < nS; si++) { if (!set.has(scan.lab[li * nS + si])) continue; const w = (si + 1) * g.ds * dth * g.ds; tot += w; if (scan.gain[li * nS + si] > thr) vis += w; }
  return { total: tot, visible: vis, frac: tot > 0 ? vis / tot : 0 };
}
/** Principal-axes lengths (mm) of a tissue label in the sector (Cartesian moments). */
export function labAxes(scan, g, code) {
  const nL = g.nLines, nS = g.nS, dth = g.th[1] - g.th[0]; let w0 = 0, mx = 0, my = 0, sxx = 0, syy = 0, sxy = 0; const pts = [];
  for (let li = 0; li < nL; li++) for (let si = 0; si < nS; si++) if (scan.lab[li * nS + si] === code) { const r = (si + 1) * g.ds, w = r * dth * g.ds, x = r * g.sn[li], y = r * g.cs[li]; pts.push([x, y, w]); w0 += w; mx += x * w; my += y * w; }
  if (w0 < 1) return { long: 0, short: 0, area: 0 };
  mx /= w0; my /= w0; for (const [x, y, w] of pts) { sxx += (x - mx) ** 2 * w; syy += (y - my) ** 2 * w; sxy += (x - mx) * (y - my) * w; } sxx /= w0; syy /= w0; sxy /= w0;
  const tr = sxx + syy, det = sxx * syy - sxy * sxy, disc = Math.sqrt(Math.max(0, tr * tr / 4 - det)), l1 = tr / 2 + disc, l2 = Math.max(0, tr / 2 - disc);
  return { long: 4 * Math.sqrt(l1), short: 4 * Math.sqrt(l2), area: w0 };
}

function components(scan, g, code, tissue = true) {                     // 8-connected components, area in mm^2
  const lab = tissue ? scan.lab : scan.tlab, nL = g.nLines, nS = g.nS, seen = new Uint8Array(nL * nS), out = [], dth = g.th[1] - g.th[0];
  for (let i = 0; i < nL * nS; i++) {
    if (lab[i] !== code || seen[i]) continue;
    const q = [i]; seen[i] = 1; let area = 0, cx = 0, cy = 0;
    while (q.length) {
      const k = q.pop(), li = (k / nS) | 0, si = k - li * nS, r = (si + 1) * g.ds, w = r * dth * g.ds; area += w; cx += r * g.sn[li] * w; cy += r * g.cs[li] * w;
      for (let dl = -1; dl <= 1; dl++) for (let ds = -1; ds <= 1; ds++) { const l2 = li + dl, s2 = si + ds; if (l2 < 0 || l2 >= nL || s2 < 0 || s2 >= nS) continue; const j = l2 * nS + s2; if (!seen[j] && lab[j] === code) { seen[j] = 1; q.push(j); } }
    }
    out.push({ area, x: cx / area, y: cy / area });
  }
  return out.sort((a, b) => b.area - a.area);
}
function contactTL(scan, g, tissueA, thinB) {                           // 4-neighbour contacts between tissue label A and thin label(s) B
  const nL = g.nLines, nS = g.nS; let n = 0;
  for (let li = 0; li < nL; li++) for (let si = 0; si < nS; si++) { const a = scan.lab[li * nS + si]; if (!tissueA(a)) continue; for (const [dl, ds] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const l2 = li + dl, s2 = si + ds; if (l2 < 0 || l2 >= nL || s2 < 0 || s2 >= nS) continue; if (thinB(scan.tlab[l2 * nS + s2])) n++; } }
  return n;
}

const M = (v, thr) => v / thr;
const clip = (x, lo = 0, hi = 1.5) => Math.max(lo, Math.min(hi, x));
/** Fish-mouth features (margins, >= 1 passes) from an orifice analysis. */
export function mitralOrificeFeatures(r, antArea = 1e9, postArea = 1e9) {
  const f = { MV_ant: M(antArea, 6), MV_post: M(postArea, 6) };
  f.orifice_present = r.found ? 1 : 0; f.orifice_area = r.found ? clip(Math.min(M(r.area, 120), M(900, r.area))) : 0;
  f.orifice_elongated = r.found ? clip(M(r.long / Math.max(1e-6, r.short), 1.5)) : 0;              // fish mouth: long axis >= 1.5 x short axis
  f.ant_post_identified = r.found ? clip(Math.min(M(r.antFrac, 0.2), M(r.postFrac, 0.2))) : 0;
  f.axis_perpendicular = r.found ? clip(M(r.perpendicular, 0.6)) : 0;
  f.orifice_in_cavity = r.found ? clip(M(r.inCavity, 0.7)) : 0;
  return f;
}
/** Mercedes-Benz features (margins) from a Mercedes analysis. */
export function mercedesFeatures(m) {
  return { mercedes_three_arms: m.arms === 3 ? 1 : 0.3, mercedes_spacing: m.arms === 3 ? clip(M(m.spacing, 0.45)) : 0, mercedes_common_centre: m.arms === 3 ? clip(Math.min(M(m.reach, 0.7), M(m.centre, 1))) : 0 };
}
/** Evaluate view `name` on one rendered frame. state = { open:{mitral,aortic,...} } at that phase. Returns { feats, fails, pass, score, mean, detail }. */
export function checkView(name, scan, g, state) {
  const st = labelStats(scan, g), A = (l) => st[l].area, X = (l) => st[l].x, Y = (l) => st[l].y, f = {}, detail = {};
  const open = (state && state.open) || {}, mv = () => A(12) + A(17), tv = () => A(14) + A(18) + A(19);
  const lvot = () => contactTL(scan, g, (a) => a === 1, (t) => t === 13) + (() => { let n = 0; const nL = g.nLines, nS = g.nS; for (let li = 0; li < nL; li++) for (let si = 0; si < nS; si++) { if (scan.lab[li * nS + si] !== 1) continue; for (const [dl, ds] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { const l2 = li + dl, s2 = si + ds; if (l2 >= 0 && l2 < nL && s2 >= 0 && s2 < nS && scan.lab[l2 * nS + s2] === 7) n++; } } return n; })();
  const mvState = () => {                                               // open: orifice + ant/post identification; closed: coaptation
    const R = cartRaster(scan, g, 0.7), o = open.mitral ?? 0;
    if (o > 0.6) { const r = analyzeOrifice(R); detail.orifice = r; return r; }
    if (o < 0.15) { const r = analyzeCoaptation(R); detail.coapt = r; return r; }
    return null;
  };
  const coapt = () => { if ((open.mitral ?? 1) < 0.15) { const r = analyzeCoaptation(cartRaster(scan, g, 0.7)); detail.coapt = r; f.MV_coaptation = clip(Math.min(M(r.contact, 4), M(r.extent, 3))); } };
  switch (name) {
    case 'A4C':
      f.LV = M(A(1), 350); f.RV = M(A(2), 350); f.LA = M(A(3), 250); f.RA = M(A(4), 250); f.MV = M(mv(), 12); f.TV = M(tv(), 10); coapt();
      if (A(1) && A(2)) f.LV_right_of_RV = X(1) > X(2) ? 1 : 0.2; if (A(3) && A(1)) f.LA_deeper_than_LV = Y(3) > Y(1) ? 1 : 0.2; if (A(4) && A(2)) f.RA_deeper_than_RV = Y(4) > Y(2) ? 1 : 0.2; break;
    case 'A2C':
      f.LV = M(A(1), 350); f.LA = M(A(3), 250); f.MV = M(mv(), 12); f.no_RV = A(2) <= 0.08 * A(1) ? 1 : 0.3; f.no_RA = A(4) <= 0.08 * A(1) ? 1 : 0.3; if (A(1) && A(3)) f.LA_deeper_than_LV = Y(3) > Y(1) ? 1 : 0.2; break;
    case 'A3C':
      f.LV = M(A(1), 300); f.LA = M(A(3), 150); f.AO = M(A(7), 100); f.MV = M(mv(), 12); f.AV = M(A(13), 6); f.LVOT = M(lvot(), 4); coapt(); f.little_RV = A(2) <= 0.45 * A(1) ? 1 : 0.3; if (A(7) && A(3)) f.AO_right_of_LA = X(7) > X(3) ? 1 : 0.2; break;
    case 'PLAX':
      f.RV = M(A(2), 120); f.LV = M(A(1), 250); f.LA = M(A(3), 120); f.AO = M(A(7), 80); f.MV = M(mv(), 12); f.AV = M(A(13), 6); f.LVOT = M(lvot(), 4); coapt();
      if (A(2) && A(1)) f.RV_shallower_than_LV = Y(2) < Y(1) ? 1 : 0.2; if (A(3) && A(7)) f.LA_deeper_than_AO = Y(3) > Y(7) ? 1 : 0.2; break;
    case 'PSAX_AV': {
      f.AV = M(A(13), 8); f.AO = M(A(7), 100); f.RV = M(A(2), 60); f.LA = M(A(3), 60);
      if ((open.aortic ?? 1) < 0.25) { const m = analyzeMercedes(cartRaster(scan, g, 0.7), 13); detail.mercedes = m; Object.assign(f, mercedesFeatures(m)); } break; }
    case 'PSAX_MV': {
      f.LV = M(A(1), 350); f.RV = M(A(2), 60);
      const r = mvState();
      if (r && (open.mitral ?? 0) > 0.6) Object.assign(f, mitralOrificeFeatures(r, A(12), A(17)));
      break; }
    case 'PSAX_PM': {
      const c = components(scan, g, 11).filter((x) => x.area >= 15); f.LV = M(A(1) + A(11), 400); f.two_papillary = c.length >= 2 ? Math.min(1.5, c[1].area / 25) : (c.length === 1 ? 0.3 : 0); f.myocardium = M(A(5), 600); break; }
    case 'PSAX_AP': f.LV = M(A(1), 120); f.myocardium = M(A(5), 500); f.no_valve = (A(12) + A(17) + A(13) + A(14) + A(18) + A(19) + A(15)) < 5 ? 1 : 0.4; break;
    case 'SC4C':
      f.LV = M(A(1), 300); f.RV = M(A(2), 300); f.LA = M(A(3), 200); f.RA = M(A(4), 200); f.MV = M(mv(), 12); f.TV = M(tv(), 10); coapt();
      f.liver_in_near_field = M(labArea(scan, g, 27), 250); f.diaphragm_seen = M(labArea(scan, g, 28), 15);
      if (A(1) && A(2)) f.LV_right_of_RV = X(1) > X(2) ? 1 : 0.2; break;
    case 'IVC_LONG': {
      const ax = labAxes(scan, g, 29); detail.ivc = ax;
      f.IVC_area = M(ax.area, 150); f.IVC_long_axis = M(ax.long, 35); f.IVC_elongated = M(ax.long / Math.max(1, ax.short), 2.5); f.liver_in_near_field = M(labArea(scan, g, 27), 400); break; }
    case 'IVC_RA': {
      const ax = labAxes(scan, g, 29); detail.ivc = ax;
      f.IVC_area = M(ax.area, 100); f.IVC_long_axis = M(ax.long, 28); f.RA = M(A(4), 120); f.IVC_RA_junction = M(contactLL(scan, g, 29, 4), 8); f.liver_in_near_field = M(labArea(scan, g, 27), 250); break; }
    default: break;
  }
  if (state && state.thorax && scan.gain) {
    if (name === 'IVC_LONG' || name === 'IVC_RA') { const hv = labelVisibility(scan, g, name === 'IVC_RA' ? [29, 4] : [29]); detail.visibility = hv; f.structure_visible = M(hv.frac, 0.85); }
    else { const hv = heartVisibility(scan, g); detail.visibility = hv; f.heart_visible = M(hv.frac, 0.8); }
  }
  const fails = Object.entries(f).filter(([, v]) => v < 1).map(([k, v]) => `${k}=${v.toFixed(2)}`);
  const vals = Object.values(f).map((v) => Math.min(1.5, v));
  return { feats: f, fails, pass: fails.length === 0, score: vals.length ? Math.min(...vals) : 0, mean: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : 0, detail };
}
