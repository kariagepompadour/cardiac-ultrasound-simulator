// Valve leaflets, chordae tendineae (thin structures) generated at run time from the Duke valve-annulus tracks.
// The SAME triangles/segments are used by the 3-D view and by the echo renderer (thin.js), for any probe pose.
//
// Provenance (also in the manifest and docs/STRUCTURES.md)
//   dataset      annulus rings (all 4 valves, 30 phases), aortic commissure positions (Duke landmarks)
//   derived      opening curves (flows from chamber volumes), mitral anterior direction / commissure indices
//   supplemented leaflet shape, free-edge geometry, chordae, pulmonic commissures, isovolumic timing, papillary muscles
//
// Leaflet concept follows Echosim (MIT, Copyright (c) 2026 Lasker Daemon, https://github.com/peterdoubell/Echosim):
// thin shells hinged on the annulus that extend DOWNSTREAM and tent shut (free edges meeting on the axis); they swing
// back toward the walls when the valve opens.  Here the shells are explicit triangle meshes on the Duke annulus rings.
// Units: mm, world = RAS.

export const STRUCT_CODES = { mitral_ant: 12, aortic: 13, tricuspid_ant: 14, pulmonic: 15, chordae: 16, mitral_post: 17, tricuspid_sep: 18, tricuspid_post: 19 };
export const STRUCT_NAMES = { 12: ['Mitral anterior leaflet', '僧帽弁前尖'], 13: ['Aortic cusps', '大動脈弁尖'], 14: ['Tricuspid anterior leaflet', '三尖弁前尖'], 15: ['Pulmonic cusps', '肺動脈弁尖'], 16: ['Chordae', '腱索'],
  17: ['Mitral posterior leaflet', '僧帽弁後尖'], 18: ['Tricuspid septal leaflet', '三尖弁中隔尖'], 19: ['Tricuspid posterior leaflet', '三尖弁後尖'] };
export const STRUCT_CODE_RGB = { 12: [255, 255, 255], 17: [150, 200, 255], 13: [0, 229, 255], 14: [255, 167, 38], 18: [255, 112, 67], 19: [255, 204, 128], 15: [206, 147, 216], 16: [255, 235, 120] };
export const STRUCT_RGB = { mitral: [255, 255, 255], aortic: [0, 229, 255], tricuspid: [255, 167, 38], pulmonic: [206, 147, 216], chordae: [255, 235, 120] };
/** Thin-structure priority for label assignment (order-independent: argmax of (amplitude, priority, code)). */
export const STRUCT_PRIORITY = { 12: 3, 17: 3, 13: 3, 14: 3, 18: 3, 19: 3, 15: 3, 16: 1 };

// Geometry constants (mm).  Mitral: anterior leaflet occupies ant_arc of the 24 ring points (about 37 %), posterior the rest.
export const GEOM = {
  mitral: { nu: 17, nv: 6, antArc: 9, lenFactor: { mitral_ant: 1.3, mitral_post: 1.1 }, aMidAnt: 7.5, aMidPost: 6.0, aComm: 3.0, yCoapt: -0.10, kxOpen: 0.20, kyAnt: 0.25, kyPost: 0.45, scallopDepth: 0.16, roughZone: 0.6, coaptBow: 0.44, chordaT: [1, 3, 5, 7], strutT: 6 },
  tricuspid: { nu: 13, nv: 6, aMid: 8.0, aComm: 3.0, kOpen: 0.38 },
  aortic: { crown: 9, sag: 3.0, rhoOpen: 0.78, nS: 10, nT: 5 },
  pulmonic: { crown: 8, sag: 2.5, rhoOpen: 0.78, nS: 10, nT: 5 },
};
/** Phase 5.2 (schematic, NOT dataset-derived): the data-derived mitral opening curve only gives opening/closing times; its diastolic shape (three shallow dips) does not produce the textbook
 *  anterior-leaflet M-mode "M" (E peak, E-F closing slope, A peak, C closure).  Inside the data-derived open interval the curve is replaced by an E-F-A shaped one (times of opening/closure kept).
 *  f = relative opening at the F point, a = opening at the A peak, tE/tF/tA = fractions of the open interval.  Set EFA.on = false for the data-derived curve. */
export const EFA = { on: true, f: 0.55, a: 0.85, tE: 0.10, tF: 0.50, tA: 0.78 };
export function efaCurve(c, p = EFA) {
  const N = c.length; let xu = -1, xd = -1;                                   // data-derived 50 % crossings (fractional index): MVO, MVC are kept
  for (let i = 0; i < N; i++) { const a = c[i], b = c[(i + 1) % N]; if (a < 0.5 && b >= 0.5) xu = i + (0.5 - a) / (b - a); if (a >= 0.5 && b < 0.5) xd = i + (a - 0.5) / (a - b); }
  if (xu < 0 || xd < 0) return c;
  const sm = (x) => 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x))), ustar = Math.acos(Math.min(1, Math.max(-1, -1 + 1 / p.a))) / Math.PI;   // sm(ustar) = 1 - 0.5/a : closing 50 % point
  const D = ((xd - xu) % N + N) % N, L = D / (p.tA + (1 - p.tA) * ustar - p.tE / 2), S0 = xu - L * p.tE / 2, base = Math.min(...c), out = Float32Array.from(c).fill(base);
  for (let i = 0; i < N; i++) { const t = ((((i - S0) % N) + N) % N) / L; if (t > 1) continue; let o; if (t < p.tE) o = sm(t / p.tE); else if (t < p.tF) o = 1 - (1 - p.f) * sm((t - p.tE) / (p.tF - p.tE)); else if (t < p.tA) o = p.f + (p.a - p.f) * sm((t - p.tF) / (p.tA - p.tF)); else o = p.a * (1 - sm((t - p.tA) / (1 - p.tA))); out[i] = Math.max(o, base); }
  return out;
}
const PHI_REF = 0.2;
const F3z = (fr, F3, Pr, c) => dot(sub(F3, c), fr.n);      // axial (flow-direction) coordinate of a 3-D point in the valve frame
     // systole: AV valves closed, used to fix the (material) leaflet lengths

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mod = (x, n) => ((x % n) + n) % n;

/** Periodic linear sample of a ring (array of 3-vectors) at fractional index idx. */
export function ringAt(ring, idx) {
  const K = ring.length, i0 = Math.floor(mod(idx, K)), f = mod(idx, K) - i0;
  return lerp3(ring[i0], ring[(i0 + 1) % K], f);
}

/** Structure topology is fixed (does not depend on phase) so that attachment tests and the GPU upload are simple. */
function gridTris(nU, nV, base, wrapU) {
  // vertices base + u*(nV+1) + v ; u in [0,nU) (wrapped if wrapU) ; v in [0,nV]
  const tris = [], nu = wrapU ? nU : nU - 1;
  for (let u = 0; u < nu; u++) {
    const u2 = (u + 1) % nU;
    for (let v = 0; v < nV; v++) {
      const a = base + u * (nV + 1) + v, b = base + u2 * (nV + 1) + v, c = base + u2 * (nV + 1) + v + 1, d = base + u * (nV + 1) + v + 1;
      tris.push([a, b, c], [a, c, d]);
    }
  }
  return tris;
}

const TAU = Math.PI * 2;
function circMean(vals, K) { let sx = 0, sy = 0; for (const v of vals) { sx += Math.cos(TAU * v / K); sy += Math.sin(TAU * v / K); } return mod(Math.atan2(sy, sx) / TAU * K, K); }
function peakIdx(v) {                                   // fractional index of the periodic maximum (parabolic refinement)
  const K = v.length; let k = 0; for (let i = 1; i < K; i++) if (v[i] > v[k]) k = i;
  const a = v[mod(k - 1, K)], b = v[k], c = v[(k + 1) % K], den = a - 2 * b + c;
  return mod(k + (Math.abs(den) > 1e-9 ? 0.5 * (a - c) / den : 0), K);
}
const inPlane = (P, fr) => { const e = sub(P, fr.c), h = dot(e, fr.n), u = sub(e, mul(fr.n, h)); return { x: dot(u, fr.com), y: dot(u, fr.ap), h }; };
const fromPlane = (x, y, h, fr) => add(add(add(fr.c, mul(fr.com, x)), mul(fr.ap, y)), mul(fr.n, h));
const sinp = (t, p) => Math.pow(Math.max(0, Math.sin(Math.PI * t)), p);

export class Structures {
  constructor(manifest) {
    this.m = manifest; this.P = manifest.structures_params; this.n = manifest.phases.n; this.ok = !!this.P;
    this.surfaces = []; this.segments = null; this.open = {}; this.phi = -1;
    if (!this.ok) return;
    this.N = this.P.open_curve.n; this.curvesData = this.P.open_curve.curves; this.curves = { ...this.curvesData }; if (EFA.on && this.curves.mitral) this.curves.mitral = efaCurve(Array.from(this.curves.mitral));
    this.K = manifest.valves.mitral.interpolated.ring[0].length;
    const sl = (cfg) => { const per = (cfg.nS + 1) * (cfg.nT + 1); const tris = []; for (let c = 0; c < 3; c++) tris.push(...gridTris(cfg.nS + 1, cfg.nT, c * per, false)); return tris; };
    this.topoSL = { aortic: sl(GEOM.aortic), pulmonic: sl(GEOM.pulmonic) };
    this.aorticNames = this._cuspNames();
    this._buildLeafletSpecs();
  }
  _cuspNames() {
    const A = this.P.aortic, K = A.ring_points, cm = [...A.commissures].sort((a, b) => a - b), names = [];
    for (let i = 0; i < 3; i++) {
      const c0 = cm[i], c1 = i < 2 ? cm[i + 1] : cm[0] + K; let nm = '?';
      for (const [k, v] of Object.entries(A.cusp_centre_idx)) { let x = v; if (x < c0) x += K; if (x >= c0 && x <= c1) nm = k; }
      names.push(nm);
    }
    return names;
  }
  openAt(valve, phi) {
    const c = this.curves[valve], x = mod(phi, 1) * this.N, i0 = Math.floor(x) % this.N, f = x - Math.floor(x);
    return c[i0] + (c[(i0 + 1) % this.N] - c[i0]) * f;
  }
  ringsAt(phi) {
    const x = mod(phi, 1) * this.n, p0 = Math.floor(x) % this.n, p1 = (p0 + 1) % this.n, f = x - Math.floor(x), out = {};
    for (const k of ['mitral', 'aortic', 'tricuspid', 'pulmonic']) {
      const v = this.m.valves[k].interpolated;
      out[k] = { ring: v.ring[p0].map((q, i) => lerp3(q, v.ring[p1][i], f)), c: lerp3(v.centroid[p0], v.centroid[p1], f), n: unit(lerp3(v.normal[p0], v.normal[p1], f)) };
    }
    return out;
  }
  /** In-plane frame of an atrioventricular valve: ap = toward `toward` (projected into the ring plane), com = n x ap. */
  _frame(V, toward) {
    const { ring, c, n } = V; let ap = sub(toward, c); ap = unit(sub(ap, mul(n, dot(ap, n))));
    return { ring, c, n, ap, com: unit(cross(n, ap)) };
  }
  _frames(R, name) {
    if (name === 'mitral') return { fr: this._frame(R.mitral, R.aortic.c) };
    // tricuspid: ap axis = septal direction (toward the mitral valve / LV), second axis toward the pulmonic valve
    const fr = this._frame(R.tricuspid, R.mitral.c); fr.pa = (() => { const d = sub(R.pulmonic.c, R.tricuspid.c); return unit(sub(d, mul(fr.n, dot(d, fr.n)))); })();
    return { fr };
  }
  /** Constant (material) attachment positions on the annulus ring: fractional ring indices, circular means over the 30 phases. */
  _buildLeafletSpecs() {
    const K = this.K, n = this.n, Rs = [...Array(n)].map((_, p) => this.ringsAt(p / n));
    // ---- mitral: anterior centre = most aortic-facing ring point; commissures at +-antArc/2 around it
    const a0s = [], latSigns = [];
    for (const R of Rs) { const { fr } = this._frames(R, 'mitral'); a0s.push(peakIdx(fr.ring.map((P) => inPlane(P, fr).y))); }
    const a0 = circMean(a0s, K), half = GEOM.mitral.antArc / 2;
    const lo = mod(a0 - half, K), hi = lo + GEOM.mitral.antArc;
    // lateral (AL) commissure = the one farther from the right ventricle (tricuspid side)
    let latIsLo = 0;
    for (const R of Rs) { const { fr } = this._frames(R, 'mitral'), lat = unit(sub(R.mitral.c, R.tricuspid.c)); latIsLo += dot(sub(ringAt(fr.ring, lo), ringAt(fr.ring, hi)), lat) > 0 ? 1 : -1; }
    this.mit = { a0, lo, hi, latIsLo: latIsLo > 0 };
    const mkM = (kind, i0, i1) => ({ kind, valve: 'mitral', code: STRUCT_CODES[kind], i0, i1, nu: GEOM.mitral.nu, nv: GEOM.mitral.nv });
    this.specs = [mkM('mitral_ant', lo, hi), mkM('mitral_post', hi, lo + K)];
    // ---- tricuspid: centres = septal, anterior (toward RVOT/pulmonic), posterior = middle of the remaining arc
    const s0s = [], p0s = [];
    for (const R of Rs) { const { fr } = this._frames(R, 'tricuspid'); s0s.push(peakIdx(fr.ring.map((P) => inPlane(P, fr).y))); p0s.push(peakIdx(fr.ring.map((P) => { const q = inPlane(P, fr); return q.x * dot(fr.com, fr.pa) + q.y * dot(fr.ap, fr.pa); }))); }
    const s0 = circMean(s0s, K), a0t = circMean(p0s, K); let A = mod(s0 - a0t, K), p0;
    if (A < K / 2) p0 = mod(s0 + (K - A) / 2, K); else p0 = mod(a0t + A / 2, K);
    const cent = { tricuspid_sep: s0, tricuspid_ant: a0t, tricuspid_post: p0 };
    const order = Object.entries(cent).sort((x, y) => x[1] - y[1]);     // ascending around the ring
    const cm = order.map((_, i) => { const x = order[i][1], y = order[(i + 1) % 3][1] + (i === 2 ? K : 0); return mod((x + y) / 2, K); });   // commissure after leaflet i's centre
    // leaflet i spans from commissure (i-1) to commissure i
    order.forEach(([kind], i) => { const i0 = cm[(i + 2) % 3]; let i1 = cm[i]; if (i1 <= i0) i1 += K; this.specs.push({ kind, valve: 'tricuspid', code: STRUCT_CODES[kind], i0, i1, nu: GEOM.tricuspid.nu, nv: GEOM.tricuspid.nv }); });
    this.tri = { s0, a0: a0t, p0, commissures: cm };
    // ---- material leaflet lengths from the closed configuration at the reference phase
    const R0 = this.ringsAt(PHI_REF);
    for (const sp of this.specs) {
      const { fr } = this._frames(R0, sp.valve), L = new Float32Array(sp.nu);
      for (let u = 0; u < sp.nu; u++) { const t = u / (sp.nu - 1), Pr = inPlane(ringAt(fr.ring, sp.i0 + (sp.i1 - sp.i0) * t), fr), Fc = this._closedFree(sp, t, fr), dh = Math.hypot(Fc.x - Pr.x, Fc.y - Pr.y); L[u] = Math.hypot(dh, this._aClosed(sp, t)) * (GEOM.mitral.lenFactor[sp.kind] || 1); }
      sp.L = L; sp.tris = gridTris(sp.nu, sp.nv, 0, false);
    }
  }
  _aClosed(sp, t) {
    if (sp.valve === 'mitral') { const g = GEOM.mitral, am = sp.kind === 'mitral_ant' ? g.aMidAnt : g.aMidPost; let a = g.aComm + (am - g.aComm) * sinp(t, 0.6); if (sp.kind === 'mitral_post') a *= 1 - g.scallopDepth * (Math.exp(-(((t - 1 / 3) / 0.035) ** 2)) + Math.exp(-(((t - 2 / 3) / 0.035) ** 2))); return a; }
    const g = GEOM.tricuspid; return g.aComm + (g.aMid - g.aComm) * sinp(t, 0.6);
  }
  /** Free edge (in-plane x,y) of leaflet sp at attachment parameter t when the valve is CLOSED. */
  _closedFree(sp, t, fr) {
    const K = this.K;
    if (sp.valve === 'mitral') {
      const g = GEOM.mitral, Plo = inPlane(ringAt(fr.ring, this.mit.lo), fr), Phi = inPlane(ringAt(fr.ring, this.mit.hi), fr);
      let R = 0; for (const P of fr.ring) { const q = inPlane(P, fr); R += Math.hypot(q.x, q.y); } R /= fr.ring.length;
      const s = sp.kind === 'mitral_ant' ? t : 1 - t, sep = sp.kind === 'mitral_ant' ? 0.4 : -0.4;     // 0.8 mm apposition gap line (ant/post are distinct surfaces)
      return { x: Plo.x + (Phi.x - Plo.x) * s, y: Plo.y + (Phi.y - Plo.y) * s + g.yCoapt * R + sep - (g.coaptBow || 0) * R * Math.sin(Math.PI * s) };   // coaptBow (default 0 = shipped): closure line bows toward the posterior annulus, ends stay on the commissures (Phase 5.1c experiment, docs/C4_MITRAL.md)
    }
    const A = inPlane(ringAt(fr.ring, sp.i0), fr), B = inPlane(ringAt(fr.ring, sp.i1), fr);
    return t < 0.5 ? { x: A.x * (1 - 2 * t), y: A.y * (1 - 2 * t) } : { x: B.x * (2 * t - 1), y: B.y * (2 * t - 1) };
  }
  _openFree(sp, t, Pr) {
    const w = sinp(t, 0.7);
    if (sp.valve === 'mitral') { const g = GEOM.mitral, ky = sp.kind === 'mitral_ant' ? g.kyAnt : g.kyPost; return { x: Pr.x * (1 - g.kxOpen * w), y: Pr.y * (1 - ky * w) }; }
    const k = GEOM.tricuspid.kOpen * w; return { x: Pr.x * (1 - k), y: Pr.y * (1 - k) };
  }
  /** Rebuild all meshes for the (continuous) cycle phase phi in [0,1). Cheap (~1.5k vertices). */
  update(phi) {
    if (!this.ok) return this;
    phi = mod(phi, 1); this.phi = phi; const R = this.ringsAt(phi); this.R = R;
    for (const k of ['mitral', 'aortic', 'tricuspid', 'pulmonic']) this.open[k] = this.openAt(k, phi);
    this.frames = { mitral: this._frames(R, 'mitral').fr, tricuspid: this._frames(R, 'tricuspid').fr };
    const leaf = this.specs.map((sp) => this._leaflet(sp, this.frames[sp.valve], this.open[sp.valve]));
    const mitA = leaf.find((x) => x.id === 'mitral_ant'), mitP = leaf.find((x) => x.id === 'mitral_post');
    const aor = this._semilunar('aortic', R.aortic, this.open.aortic, this.P.aortic.commissures);
    const pul = this._semilunar('pulmonic', R.pulmonic, this.open.pulmonic, this.P.pulmonic.commissures);
    this.surfaces = [...leaf.filter((x) => x.valve === 'mitral'), aor, ...leaf.filter((x) => x.valve === 'tricuspid'), pul];
    this.leaflets = leaf; this.segments = this._chordae(phi, mitA, mitP);
    return this;
  }
  // ---------------------------------------------------------------------------------- one AV-valve leaflet
  _leaflet(sp, fr, o) {
    const { nu, nv } = sp, verts = new Float32Array(nu * (nv + 1) * 3), attach = new Float32Array(nu);
    for (let u = 0; u < nu; u++) {
      const t = u / (nu - 1), idx = sp.i0 + (sp.i1 - sp.i0) * t; attach[u] = mod(idx, this.K);
      const R3 = ringAt(fr.ring, idx), Pr = inPlane(R3, fr), Fc = this._closedFree(sp, t, fr), Fo = this._openFree(sp, t, Pr);
      const Fx = Fc.x + (Fo.x - Fc.x) * o, Fy = Fc.y + (Fo.y - Fc.y) * o, dh = Math.hypot(Fx - Pr.x, Fy - Pr.y), L = sp.L[u];
      const a = Math.sqrt(Math.max(L * L - dh * dh, (0.15 * L) ** 2)), zF = (1 - o) * this._aClosed(sp, t) + o * (Pr.h + a)   /* closed: common coaptation level (planar seam), independent of the saddle-shaped ring */, F3 = fromPlane(Fx, Fy, zF, fr), rl = Math.hypot(Pr.x, Pr.y) || 1;
      const out = add(mul(fr.com, Pr.x / rl), mul(fr.ap, Pr.y / rl));
      for (let j = 0; j <= nv; j++) {
        const v = j / nv, rho = GEOM.mitral.roughZone * (1 - o), sxy = sp.valve === 'mitral' ? Math.min(1, v / (1 - rho)) : v;
        // closed mitral valve: the distal part of each leaflet runs vertically along the coaptation line (rough/coaptation zone, ~roughZone of the length)
        let P = sp.valve === 'mitral' ? fromPlane(Pr.x + (Fx - Pr.x) * sxy, Pr.y + (Fy - Pr.y) * sxy, Pr.h + (zF - Pr.h) * v, fr) : lerp3(R3, F3, v);
        P = add(P, mul(fr.n, -2.2 * Math.sin(Math.PI * v) * (1 - o) * sinp(t, 0.5)));      // leaflet bellies toward the atrium when shut
        P = add(P, mul(out, 1.5 * Math.sin(Math.PI * v) * o * sinp(t, 0.5)));               // bows outward when open
        const q = (u * (nv + 1) + j) * 3; verts[q] = P[0]; verts[q + 1] = P[1]; verts[q + 2] = P[2];
      }
    }
    return { id: sp.kind, valve: sp.valve, leaflet: sp.kind, code: sp.code, verts, tris: sp.tris, nu, nv, attach, K: this.K, open: o, provenance: 'supplemented', hingeFromRing: true,
      ringIdx0: sp.i0, ringIdx1: sp.i1 };
  }

  // ---------------------------------------------------------------------------------- semilunar valves (3 cusps)
  _semilunar(name, V, o, commIdx) {
    const cfg = GEOM[name], { ring, c, n } = V, K = ring.length, nS = cfg.nS, nT = cfg.nT, per = (nS + 1) * (nT + 1), tris = this.topoSL[name];
    const cm = [...commIdx].sort((a, b) => a - b); const verts = new Float32Array(3 * per * 3), region = new Uint8Array(tris.length);
    const Ch = cfg.crown; const cen = add(c, mul(n, Ch));
    for (let ci = 0; ci < 3; ci++) {
      const i0 = cm[ci], i1 = ci < 2 ? cm[ci + 1] : cm[0] + K;
      for (let js = 0; js <= nS; js++) {
        const s = js / nS, idx = i0 + (i1 - i0) * s, Rp = ringAt(ring, idx);
        const crown = Ch * Math.cos(Math.PI * s) ** 2, H = add(Rp, mul(n, crown));
        const hp = sub(Rp, c); const u = sub(hp, mul(n, dot(hp, n))), r0 = len(u) || 1;
        const top0 = add(ringAt(ring, i0), mul(n, Ch)), top1 = add(ringAt(ring, i1), mul(n, Ch));
        const Fc = s < 0.5 ? lerp3(top0, cen, 2 * s) : lerp3(cen, top1, 2 * s - 1);
        const q = 1 - (1 - cfg.rhoOpen) * Math.sin(Math.PI * s) ** 1.4;
        const Fo = add(add(c, mul(n, Ch)), mul(u, q));
        const F = lerp3(Fc, Fo, o);
        const sagAmp = cfg.sag * (1 - o) * Math.sin(Math.PI * s), bulge = 2.0 * o * Math.sin(Math.PI * s);
        for (let jt = 0; jt <= nT; jt++) {
          const t = jt / nT; let P = lerp3(H, F, t);
          const w = Math.sin(Math.PI * t);
          P = add(P, mul(n, -sagAmp * w)); P = add(P, mul(mul(u, 1 / r0), bulge * w));
          const qv = (ci * per + js * (nT + 1) + jt) * 3; verts[qv] = P[0]; verts[qv + 1] = P[1]; verts[qv + 2] = P[2];
        }
      }
    }
    tris.forEach((t, i) => { region[i] = Math.floor(t[0] / per); });
    return { id: name, valve: name, code: STRUCT_CODES[name], verts, tris, region, nS, nT, K, per, provenance: name === 'aortic' ? 'dataset+supplemented' : 'supplemented',
      regionNames: name === 'aortic' ? this.aorticNames : ['cusp 1', 'cusp 2', 'cusp 3'], open: o, commissures: cm };
  }

  // ---------------------------------------------------------------------------------- chordae tendineae (mitral)
  // Attachments are MATERIAL points of the leaflet meshes (fixed grid vertices u,v), so they cannot jump between phases;
  // the papillary tips are linearly interpolated between the 30 volume phases.
  _chordae(phi, mitA, mitP) {
    const tr = this.P.papillary.tracks, n = this.n, x = mod(phi, 1) * n, p0 = Math.floor(x) % n, p1 = (p0 + 1) % n, f = x - Math.floor(x);
    const tips = [0, 1].map((m) => lerp3(tr.tip[p0][m], tr.tip[p1][m], f));
    // muscle -> commissure side: the muscle whose tip is more lateral serves the lateral (AL) commissure
    const fr = this.frames.mitral, lat = unit(sub(this.R.mitral.c, this.R.tricuspid.c)), mAL = dot(tips[0], lat) >= dot(tips[1], lat) ? 0 : 1;
    const g = GEOM.mitral, nu = g.nu, nv = g.nv, verts = [], segs = [], tag = [];
    const V = (S, u, j) => { const i = (u * (nv + 1) + j) * 3; return [S.verts[i], S.verts[i + 1], S.verts[i + 2]]; };
    for (let m = 0; m < 2; m++) verts.push(...tips[m]);
    for (let m = 0; m < 2; m++) {
      const isAL = m === mAL, fromLo = isAL === this.mit.latIsLo;              // true: this muscle's commissure is the ant leaflet's t=0 end
      const add1 = (S, leafName, u, j) => { const idx = verts.length / 3; verts.push(...V(S, u, j)); segs.push([m, idx]); tag.push({ muscle: m, leaflet: leafName, u, row: j, vertex: u * (nv + 1) + j }); };
      for (const k of g.chordaT) {
        const ua = fromLo ? k : nu - 1 - k;
        add1(mitA, 'mitral_ant', ua, nv); add1(mitP, 'mitral_post', nu - 1 - ua, nv);          // posterior t' runs hi->lo (ant lo == post end)
      }
      add1(mitA, 'mitral_ant', fromLo ? g.strutT : nu - 1 - g.strutT, Math.round(nv * 0.55));   // strut chorda to the anterior leaflet belly
    }
    return { id: 'chordae', code: STRUCT_CODES.chordae, verts: Float32Array.from(verts), segs, tag, tips, provenance: 'supplemented', muscleAL: mAL };
  }
}
