// Thin-structure echo rendering: intersects the scan slab with the leaflet triangles and chordae segments
// (the SAME geometry the 3-D view draws) and splats the result into the polar echo / label buffers.
// A 1 mm voxel grid cannot hold a ~1 mm leaflet or a 0.5 mm chorda stably, so these never go through the label volume.
//
// Beam model: the scan plane has a finite elevation thickness (slab +-H mm). Triangles are clipped to the slab,
// projected into the plane and filled; edges are also traced so slivers cannot fall between sample cells.
// Amplitude = A * (0.30 + 0.70 cos^2(incidence)) (specular-like), multiplied by the line's two-way attenuation/TGC gain.

import { STRUCT_PRIORITY } from './structures.js';
export const THIN = { slabHalf: 2.0, surfAmp: 0.50, chordAmp: 0.24, chordSlabHalf: 1.6, floor: 0.15, fade: false };       // Phase 4: same slab (label channel unchanged), softer amplitude, lower incidence floor (elevation fade available but off: it weakened MV coaptation) (Phase 3.2: 0.62 / 0.30 / floor 0.30 / no fade)

function clipPoly(poly, nrm, p, lo, hi) {                 // Sutherland-Hodgman against lo <= (x-p).n <= hi ; poly: array of [x,y,z]
  const planes = [[1, -lo], [-1, hi]];                    // sgn*(d) + off >= 0   with d = (x-p).n
  for (const [sg, off] of planes) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const da = sg * ((a[0] - p[0]) * nrm[0] + (a[1] - p[1]) * nrm[1] + (a[2] - p[2]) * nrm[2]) + off;
      const db = sg * ((b[0] - p[0]) * nrm[0] + (b[1] - p[1]) * nrm[1] + (b[2] - p[2]) * nrm[2]) + off;
      if (da >= 0) out.push(a);
      if ((da >= 0) !== (db >= 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
    }
    poly = out; if (!poly.length) break;
  }
  return poly;
}

/** buf = { env, lab, gain } (Float32/Uint8/Float32 arrays of nLines*nS); g = sector geometry; pose = {p,e1,d,n}. Returns number of cells touched. */
export function rasterThin(structs, pose, g, buf, opts = {}) {
  if (!structs || !structs.ok || !structs.surfaces.length) return 0;
  const { env, tlab, tamp, gain } = buf, nL = g.nLines, nS = g.nS, ds = g.ds, half = g.halfDeg * Math.PI / 180;
  const p = pose.p, e1 = pose.e1, d = pose.d, nrm = pose.n, H = opts.slabHalf ?? THIN.slabHalf;
  const surfAmp = opts.surfAmp ?? THIN.surfAmp, chordAmp = opts.chordAmp ?? THIN.chordAmp, FL = opts.floor ?? THIN.floor, FADE = opts.fade ?? THIN.fade, Hc = opts.chordSlabHalf ?? THIN.chordSlabHalf;
  let touched = 0, wf = 1;
  const cell = (X, Y, amp, code, nx, ny) => {                          // nx,ny: in-plane normal components (e1,d) or null
    if (Y <= 0) return;
    const r = Math.hypot(X, Y); if (r < g.minR || r > g.depth) return;
    const th = Math.atan2(X, Y); if (th < -half || th > half) return;
    const li = Math.round((th + half) / (2 * half) * (nL - 1)), si = Math.round(r / ds - 1);
    if (si < 0 || si >= nS) return;
    const idx = li * nS + si; let a = amp * wf;
    if (nx !== null) { const c = Math.abs(nx * Math.sin(th) + ny * Math.cos(th)); a *= FL + (1 - FL) * c * c; }
    const e = a * gain[idx]; if (e > env[idx]) env[idx] = e;
    // label channel: independent of tissue labels and of draw order = argmax over the total order (amplitude, priority, code)
    const pr = STRUCT_PRIORITY[code] || 0, cur = tlab[idx];
    if (cur === 0 || a > tamp[idx] || (a === tamp[idx] && (pr > (STRUCT_PRIORITY[cur] || 0) || (pr === (STRUCT_PRIORITY[cur] || 0) && code > cur)))) { tlab[idx] = code; tamp[idx] = a; }
    touched++;
  };
  const stroke = (A, B, amp, code, nx, ny) => {                         // trace a 2-D segment
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]), steps = Math.max(1, Math.ceil(L / (0.4 * ds)));
    for (let i = 0; i <= steps; i++) { const t = i / steps; cell(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, amp, code, nx, ny); }
  };
  const P3 = [0, 0, 0];
  for (const S of structs.surfaces) {
    const V = S.verts, code = S.code;
    for (let ti = 0; ti < S.tris.length; ti++) {
      const t = S.tris[ti], a = t[0] * 3, b = t[1] * 3, c = t[2] * 3;
      const d0 = (V[a] - p[0]) * nrm[0] + (V[a + 1] - p[1]) * nrm[1] + (V[a + 2] - p[2]) * nrm[2];
      const d1 = (V[b] - p[0]) * nrm[0] + (V[b + 1] - p[1]) * nrm[1] + (V[b + 2] - p[2]) * nrm[2];
      const d2 = (V[c] - p[0]) * nrm[0] + (V[c + 1] - p[1]) * nrm[1] + (V[c + 2] - p[2]) * nrm[2];
      if ((d0 > H && d1 > H && d2 > H) || (d0 < -H && d1 < -H && d2 < -H)) continue;
      const poly = clipPoly([[V[a], V[a + 1], V[a + 2]], [V[b], V[b + 1], V[b + 2]], [V[c], V[c + 1], V[c + 2]]], nrm, p, -H, H);
      if (poly.length < 2) continue;
      // triangle normal (3-D) -> in-plane components
      const ux = V[b] - V[a], uy = V[b + 1] - V[a + 1], uz = V[b + 2] - V[a + 2], vx = V[c] - V[a], vy = V[c + 1] - V[a + 1], vz = V[c + 2] - V[a + 2];
      let nx3 = uy * vz - uz * vy, ny3 = uz * vx - ux * vz, nz3 = ux * vy - uy * vx; const nl = Math.hypot(nx3, ny3, nz3) || 1; nx3 /= nl; ny3 /= nl; nz3 /= nl;
      const ne = nx3 * e1[0] + ny3 * e1[1] + nz3 * e1[2], nd = nx3 * d[0] + ny3 * d[1] + nz3 * d[2];
      wf = FADE ? Math.max(0.15, 1 - Math.abs((d0 + d1 + d2) / 3) / (H + 0.5)) : 1;           // a triangle lying in the slab but off the plane centre contributes less
      const q = poly.map((v) => [(v[0] - p[0]) * e1[0] + (v[1] - p[1]) * e1[1] + (v[2] - p[2]) * e1[2], (v[0] - p[0]) * d[0] + (v[1] - p[1]) * d[1] + (v[2] - p[2]) * d[2]]);
      for (let i = 0; i < q.length; i++) stroke(q[i], q[(i + 1) % q.length], surfAmp, code, ne, nd);
      if (q.length >= 3) {                                              // fill the (convex) clipped polygon
        let xmin = 1e9, xmax = -1e9, ymin = 1e9, ymax = -1e9; for (const v of q) { if (v[0] < xmin) xmin = v[0]; if (v[0] > xmax) xmax = v[0]; if (v[1] < ymin) ymin = v[1]; if (v[1] > ymax) ymax = v[1]; }
        if (xmax - xmin < 0.5 && ymax - ymin < 0.5) continue;
        const step = 0.5 * ds;
        for (let Y = ymin; Y <= ymax; Y += step) for (let X = xmin; X <= xmax; X += step) {
          let inside = true, sgn = 0;
          for (let i = 0; i < q.length && inside; i++) {
            const A = q[i], B = q[(i + 1) % q.length], cr = (B[0] - A[0]) * (Y - A[1]) - (B[1] - A[1]) * (X - A[0]);
            if (cr !== 0) { if (sgn === 0) sgn = Math.sign(cr); else if (Math.sign(cr) !== sgn) inside = false; }
          }
          if (inside) cell(X, Y, surfAmp, code, ne, nd);
        }
      }
    }
  }
  const C = structs.segments;
  if (C) {
    const V = C.verts;
    for (const [i0, i1] of C.segs) {
      const A = [V[i0 * 3], V[i0 * 3 + 1], V[i0 * 3 + 2]], B = [V[i1 * 3], V[i1 * 3 + 1], V[i1 * 3 + 2]];
      const dA = (A[0] - p[0]) * nrm[0] + (A[1] - p[1]) * nrm[1] + (A[2] - p[2]) * nrm[2], dB = (B[0] - p[0]) * nrm[0] + (B[1] - p[1]) * nrm[1] + (B[2] - p[2]) * nrm[2];
      if ((dA > Hc && dB > Hc) || (dA < -Hc && dB < -Hc)) continue;
      let t0 = 0, t1 = 1; const dd = dB - dA;                               // clip the parameter range to |d| <= Hc
      if (Math.abs(dd) > 1e-9) { const ta = (-Hc - dA) / dd, tb = (Hc - dA) / dd; t0 = Math.max(0, Math.min(ta, tb)); t1 = Math.min(1, Math.max(ta, tb)); }
      if (t1 < t0) continue;
      const proj = (t) => { for (let k = 0; k < 3; k++) P3[k] = A[k] + (B[k] - A[k]) * t - p[k]; return [P3[0] * e1[0] + P3[1] * e1[1] + P3[2] * e1[2], P3[0] * d[0] + P3[1] * d[1] + P3[2] * d[2]]; };
      wf = 1; stroke(proj(t0), proj(t1), chordAmp, C.code, null, null);
    }
  }
  return touched;
}
