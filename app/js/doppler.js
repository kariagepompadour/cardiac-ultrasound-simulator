// Colour Doppler (schematic, educational) for the LV: mitral diastolic inflow and LV systolic outflow.
// NOT measured flow.  The velocity field is built from the continuity equation applied to the labelled LV volume:
//   - the LV is cut into 1 mm axial sections normal to the mitral->apex axis (fixed axis from the bundle),
//   - app/data/flow_model.json holds the flow through each section for each of the 30 phases
//     (Codex C9c adopted candidate: valve-gated, volume-conserving; see preprocess/flow_model/C9c_REPORT.md),
//   - inside a section the axial speed has a Gaussian profile (sigma = 2 x 0.65 x equivalent radius) whose integral is the section flow,
//   - near the mitral annulus the section area is floored at 500 mm^2 (virtual area, bookkeeping only) for the first 5 sections, tapering to 0 over the next 8, to avoid unphysical speeds
//     (the C9c reference floors only the first 3 sections; that leaves 250 cm/s peaks 3-5 mm from the annulus).
// Display follows pulsed-wave colour conventions: BART (red = toward the probe), Nyquist aliasing, baseline shift, colour gain.
// Pure JS, no DOM (runs in the browser and in Node tests).

export const LV_LABELS = (l) => l === 1 || l === 11;           // LV cavity + papillary muscle (counted as LV, as in the volume curve)

/** Is the valve open at phase time t (% of R-R)?  cyclic [opened, closed). */
export function isOpenAt(tPct, opened, closed) {
  const t = ((tPct % 100) + 100) % 100;
  return opened <= closed ? (t >= opened && t < closed) : (t >= opened || t < closed);
}

/** Aliased (wrapped) velocity for a Nyquist limit N and baseline shift s: result lies in [s-N, s+N). */
export function wrapVelocity(v, nyquist, shift = 0) {
  const low = shift - nyquist, span = 2 * nyquist;
  return ((((v - low) % span) + span) % span) + low;
}

/** Colour of one velocity (cm/s, + = toward the probe).  Returns null when nothing is drawn (below the gain-scaled 2 cm/s floor). */
function hash3(a, b, c, sd) { let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177) ^ Math.imul(sd | 0, 2147483629); h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967295 * 2 - 1; }
/** Deterministic smooth value noise in [-1, 1] (same input, same output; no random state). */
export function vnoise(x, y, z, sd) {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z), fx = x - x0, fy = y - y0, fz = z - z0, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const L = (a, b, t) => a + (b - a) * t, c = (i, j, k) => hash3(x0 + i, y0 + j, z0 + k, sd);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v), L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}
export function dopplerColor(v, { nyquist = 60, shift = 0, gainDb = 0, strength = 1 } = {}) {   // strength (0..1): acoustic transmission at the sample (rib / lung shadow); scales the signal, never the velocity
  const w = wrapVelocity(v, nyquist, shift), sig = Math.abs(w) * Math.pow(10, gainDb / 20) * strength;
  if (sig < 2) return null;
  const I = Math.min(1, sig / nyquist);
  // BART map as on scanners: dark red -> red -> orange -> yellow toward the probe; dark blue -> blue -> cyan away (brighter = faster)
  const u = Math.min(1, I / 0.5), t = Math.min(1, Math.max(0, (I - 0.3) / 0.6));
  return w > 0 ? [Math.round(90 + 165 * u), Math.round(15 + 25 * u + 190 * t), Math.round(15 + 30 * t)]
    : [Math.round(15 + 25 * t), Math.round(30 + 40 * u + 165 * t), Math.round(110 + 145 * u)];
}

export class DopplerModel {
  /** vol: Volume4D, flow: parsed flow_model.json.  opts (for tests): floorMm2, floorFlatBins, floorTaperBins, sigmaFactor. */
  constructor(vol, flow, opts = {}) {
    if (!flow || flow.format !== 'cardiac-lv-flow-table') throw new Error('flow model: unknown format');
    if (flow.n_phases !== vol.nphase) throw new Error(`flow model: ${flow.n_phases} phases != volume ${vol.nphase}`);
    if (flow.data_sha256 && vol.manifest.data_sha256 && flow.data_sha256 !== vol.manifest.data_sha256) throw new Error('flow model: built for a different label bundle (data_sha256 mismatch)');
    if (!Array.isArray(flow.q_mv) || flow.q_mv.length !== flow.n_phases || flow.q_mv.some((r) => r.length !== flow.n_bins) || flow.q_av.length !== flow.n_phases || flow.q_av.some((r) => r.length !== flow.n_bins)) throw new Error('flow model: q tables malformed');
    this.vol = vol; this.flow = flow;
    this.floorMm2 = opts.floorMm2 ?? 500; this.floorFlat = opts.floorFlatBins ?? 5; this.floorTaper = opts.floorTaperBins ?? 8; this.sigmaFactor = opts.sigmaFactor ?? 2;
    const A = flow.axis.apex_ras_mm, B = flow.axis.base_ras_mm, a = [A[0] - B[0], A[1] - B[1], A[2] - B[2]], L = Math.hypot(a[0], a[1], a[2]);
    this.base = B.slice(); this.axis = [a[0] / L, a[1] / L, a[2] / L];
    const n = flow.n_phases, ev = flow.events_pct_rr;
    this.mvOpen = []; this.avOpen = [];
    for (let p = 0; p < n; p++) { const t = p * 100 / n; this.mvOpen.push(isOpenAt(t, ev.MVO, ev.MVC)); this.avOpen.push(isOpenAt(t, ev.AVO, ev.AVC)); }
    this.cache = new Array(n).fill(null);
    this.dense = null; this.loaded = -1; this._touched = null;
  }
  /** Section area floor (mm^2) at bin b (bins count from the mitral annulus along the axis, 1 mm each). */
  floorAt(b) {
    if (b < this.floorFlat) return this.floorMm2;
    if (b < this.floorFlat + this.floorTaper) return this.floorMm2 * (1 - (b - this.floorFlat + 1) / (this.floorTaper + 1));
    return 0;
  }
  /** Compact axial velocity field of phase idx: {idx: Int32Array voxel offsets, v: Float32Array cm/s (+ = toward the apex along the axis), ...}.  Cached. */
  field(p) {
    if (this.cache[p]) return this.cache[p];
    const vol = this.vol, { nx, ny, nz, h, ox, oy, oz } = vol, off = p * vol.stride, data = vol.data, flow = this.flow;
    const nb = flow.n_bins, b0 = flow.bin_first, ax = this.axis, bs = this.base, vox = h * h * h;
    // pass 0: LV voxels with a section index inside the table (apical-tip / basal voxels outside the common sections are not displayed)
    let cap = 1 << 17, ids = new Int32Array(cap), bin = new Int16Array(cap), rad = new Float64Array(cap * 3), n = 0;
    for (let k = 0; k < nz; k++) {
      const z = oz + k * h - bs[2];
      for (let j = 0; j < ny; j++) {
        const y = oy + j * h - bs[1], row = off + (k * ny + j) * nx;
        for (let i = 0; i < nx; i++) {
          const l = data[row + i]; if (l !== 1 && l !== 11) continue;
          const x = ox + i * h - bs[0], s = x * ax[0] + y * ax[1] + z * ax[2], b = Math.floor(s / h) - b0;
          if (b < 0 || b >= nb) continue;
          if (n === cap) { cap *= 2; const i2 = new Int32Array(cap); i2.set(ids); ids = i2; const b2 = new Int16Array(cap); b2.set(bin); bin = b2; const r2 = new Float64Array(cap * 3); r2.set(rad); rad = r2; }
          ids[n] = (k * ny + j) * nx + i; bin[n] = b; rad[3 * n] = x - s * ax[0]; rad[3 * n + 1] = y - s * ax[1]; rad[3 * n + 2] = z - s * ax[2]; n++;
        }
      }
    }
    // pass 1: per-section count and centroid of the radial offsets
    const cnt = new Float64Array(nb), cx = new Float64Array(nb), cy = new Float64Array(nb), cz = new Float64Array(nb);
    for (let q = 0; q < n; q++) { const b = bin[q]; cnt[b]++; cx[b] += rad[3 * q]; cy[b] += rad[3 * q + 1]; cz[b] += rad[3 * q + 2]; }
    for (let b = 0; b < nb; b++) if (cnt[b]) { cx[b] /= cnt[b]; cy[b] /= cnt[b]; cz[b] /= cnt[b]; }
    // pass 2: Gaussian weights and their sums
    const sig = new Float64Array(nb), sw = new Float64Array(nb), w = new Float64Array(n);
    for (let b = 0; b < nb; b++) sig[b] = this.sigmaFactor * Math.max(0.5, 0.65 * Math.sqrt(cnt[b] * vox / h / Math.PI));
    for (let q = 0; q < n; q++) {
      const b = bin[q], dx = rad[3 * q] - cx[b], dy = rad[3 * q + 1] - cy[b], dz = rad[3 * q + 2] - cz[b];
      const e = Math.exp(-0.5 * (dx * dx + dy * dy + dz * dz) / (sig[b] * sig[b])); w[q] = e; sw[b] += e;
    }
    // pass 3: section flow -> mean speed over the (floored) area -> profile normalisation; valve gating as in the C9c reference (the gate at the start of the phase interval)
    const qmv = flow.q_mv[p], qav = flow.q_av[p], norm = new Float64Array(nb), meanAbs = new Float64Array(nb), area = new Float64Array(nb), virt = new Float64Array(nb);
    for (let b = 0; b < nb; b++) {
      const q = qmv[b] - qav[b], a = cnt[b] * vox / h, extra = Math.max(this.floorAt(b) - a, 0), open = q >= 0 ? this.mvOpen[p] : this.avOpen[p];
      area[b] = a; virt[b] = extra;
      const qmean = (a + extra) > 0 ? q * 100 / (a + extra) : 0;      // mL/s / mm^2 -> cm/s
      meanAbs[b] = Math.abs(qmean);
      norm[b] = open && sw[b] > 0 ? qmean * cnt[b] / sw[b] : 0;
    }
    const v = new Float32Array(n); let peak = 0;
    for (let q = 0; q < n; q++) { const x = norm[bin[q]] * w[q]; v[q] = x; if (Math.abs(x) > peak) peak = Math.abs(x); }
    return (this.cache[p] = { idx: ids.slice(0, n), v, n, peak, area, virtual: virt, meanAbs, count: cnt });
  }
  /** Load phase p into the dense voxel lookup (zero everywhere else). */
  load(p) {
    if (this.loaded === p) return;
    if (!this.dense) this.dense = new Float32Array(this.vol.stride);
    if (this._touched) { const t = this._touched; for (let q = 0; q < t.n; q++) this.dense[t.idx[q]] = 0; }
    const f = this.field(p); for (let q = 0; q < f.n; q++) this.dense[f.idx[q]] = f.v[q];
    this._touched = f; this.loaded = p;
  }
  /** Line-of-sight velocity (cm/s, + = toward the probe) for every polar sample of a scan.  Reuses `out` (Float32Array nLines*nS) when given. */
  scan(p, pose, g, out) {
    const vol = this.vol, n = g.nLines * g.nS; if (!out || out.length !== n) out = new Float32Array(n); else out.fill(0);
    const f = this.field(p); if (!f.n || f.peak === 0) return out;
    this.load(p);
    const dense = this.dense, { nx, ny, nz, h, ox, oy, oz } = vol, inv = 1 / h, d = pose.d, e1 = pose.e1, pp = pose.p, ax = this.axis;
    for (let li = 0; li < g.nLines; li++) {
      const dx = d[0] * g.cs[li] + e1[0] * g.sn[li], dy = d[1] * g.cs[li] + e1[1] * g.sn[li], dz = d[2] * g.cs[li] + e1[2] * g.sn[li];
      const toward = -(ax[0] * dx + ax[1] * dy + ax[2] * dz), row = li * g.nS;          // velocity along the axis seen along the beam; the ray points away from the probe
      for (let si = 0; si < g.nS; si++) {
        const r = (si + 1) * g.ds;
        const i = Math.round((pp[0] + dx * r - ox) * inv), j = Math.round((pp[1] + dy * r - oy) * inv), k = Math.round((pp[2] + dz * r - oz) * inv);
        if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) continue;
        const v = dense[(k * ny + j) * nx + i]; if (v !== 0) out[row + si] = v * toward;
      }
    }
    return out;
  }
}

/** Paint colour-flow pixels over an already drawn B-mode RGBA buffer.  priority: B-mode grey above this level keeps the tissue pixel (leaflets / walls). */
export function drawDoppler(conv, los, scanDims, out, { nyquist = 60, shift = 0, gainDb = 0, priority = 120, strength = null, variance = null } = {}) {   // strength: optional per-sample transmission (scan.gain, same layout as los)
  const { W, H } = conv, nS = scanDims.nS, nL = scanDims.nLines;
  let painted = 0;
  for (let idx = 0; idx < W * H; idx++) {
    if (!conv.inside[idx]) continue;
    const l = Math.min(nL - 1, Math.max(0, Math.round(conv.lineF[idx]))), s = Math.min(nS - 1, Math.max(0, Math.round(conv.sampF[idx])));
    const v = los[l * nS + s]; if (v === 0) continue;
    const o = idx * 4; if (out[o] > priority) continue;
    const c = dopplerColor(v, { nyquist, shift, gainDb, strength: strength ? Math.min(1, strength[l * nS + s]) : 1 }); if (!c) continue;
    const tv = variance ? variance[l * nS + s] : 0;
    if (tv > 0) { const hp = (Math.imul(idx, 2654435761) >>> 0) / 4294967296, m = tv * (0.3 + 0.7 * hp); c[1] = Math.min(255, c[1] + Math.round(200 * m)); c[0] = Math.round(c[0] * (1 - 0.3 * m)); }   // variance (turbulence): green is added, as on scanners
    out[o] = c[0]; out[o + 1] = c[1]; out[o + 2] = c[2]; painted++;
  }
  return painted;
}

// ----------------------------------------------------------------------------------------------------------------
// Jet-type colour-flow model (used by the app).  Diastolic inflow only: a mitral jet (LA -> LV) and a tricuspid jet (RA -> RV).
// The orifice flow comes from the label-volume curves (mitral: table bin 0 of the section model; tricuspid: RV volume increase),
// valve gating from the manifest events.  The SHAPE is illustrative (not CFD): a Gaussian jet core leaves the annulus along the
// ventricular long axis with a flat-topped radial profile exp(-(rho/R)^4) (R = sqrt(A0/(0.886 pi)): about 27 mm wide for the mitral jet),
// widens slowly, conserves its flux Q = U0 * 0.886 pi R^2 (until the front), and its rounded front advances with the recent inflow
// (L = 0.9 * V_eff / A0, V_eff = inflow with a 0.1 s leak, so the early-filling jet reaches about mid-ventricle and the atrial-kick jet is shorter).  Outside the jet the cavity stays
// dark (no colour).  No systolic flow is drawn: the LV outflow tract is not in the A4C plane and the aorta is not connected in this data.
// Aliasing at the Nyquist limit then produces the usual mosaic where the core is fast.
// ----------------------------------------------------------------------------------------------------------------
export function overlapFraction(start, end, opened, closed) {
  const segs = opened <= closed ? [[opened, closed]] : [[opened, 100], [0, closed]];
  return segs.reduce((a, [x, y]) => a + Math.max(0, Math.min(end, y) - Math.max(start, x)), 0) / (end - start);
}
const unit3 = (a) => { const n = Math.hypot(a[0], a[1], a[2]); return [a[0] / n, a[1] / n, a[2] / n]; };

export class JetFlowModel {
  constructor(vol, flow, opts = {}) {
    if (!flow || flow.format !== 'cardiac-lv-flow-table') throw new Error('flow model: unknown format');
    if (!flow.tricuspid || !Array.isArray(flow.tricuspid.q_tv) || flow.tricuspid.q_tv.length !== flow.n_phases) throw new Error('flow model: tricuspid table missing');
    if (flow.n_phases !== vol.nphase) throw new Error(`flow model: ${flow.n_phases} phases != volume ${vol.nphase}`);
    if (flow.data_sha256 && vol.manifest.data_sha256 && flow.data_sha256 !== vol.manifest.data_sha256) throw new Error('flow model: built for a different label bundle (data_sha256 mismatch)');
    this.vol = vol; this.flow = flow; const n = flow.n_phases, rr = flow.reference_rr_s, dt = rr / n, V = vol.manifest.valves;
    this.cfg = { a0Mitral: opts.a0Mitral ?? 500, a0Tricuspid: opts.a0Tricuspid ?? 800, spread: opts.spread ?? 0.1, lengthGain: opts.lengthGain ?? 0.9, tauS: opts.tauS ?? 0.1, frontCurve: opts.frontCurve ?? 0.75, originMm: opts.originMm ?? 3, minLenMm: 10, taperFrom: 0.6,
      // schematic ventricular recirculation (mitral, diastole): Stokes stream function psi = r^2 * A * w(z) * exp(-((r-rc)/sg)^2), w = sin^2(pi z/Lc). Radii in units of the orifice radius, lengths as fractions of the mitral-apex distance; NOT measured values
      vortex: { gain: opts.vortexGain ?? 0.3, rcR: 0.8, sgR: 0.7, lcFrac: 0.8, tauRise: 0.06, tauFall: 0.15 } };
    const mk = (name, a0, q, ev, centroid, apex, labels, lenMax) => {
      const open = [], frac = []; for (let p = 0; p < n; p++) { open.push(isOpenAt(p * 100 / n, ev[0], ev[1])); frac.push(overlapFraction(p * 100 / n, (p + 1) * 100 / n, ev[0], ev[1])); }
      // effective inflow volume behind the front: constant open-rate flow within each (possibly partial) open interval with a first-order leak (time constant tauS)
      const vcum = new Array(n).fill(0); let start = -1; for (let p = 0; p < n; p++) if (frac[p] > 1e-9 && !(frac[(p + n - 1) % n] > 1e-9)) start = p;
      if (start >= 0) { let acc = 0; const tau = this.cfg.tauS; for (let k = 0; k < n; k++) { const p = (start + k) % n; if (!(frac[p] > 1e-9)) { acc = 0; continue; } const h = dt * frac[p], a = Math.exp(-h / tau), m = Math.exp(-0.5 * h / tau); vcum[p] = acc * m + q[p] * tau * (1 - m); acc = acc * a + q[p] * tau * (1 - a); } }
      const axes = centroid.map((c) => unit3([apex[0] - c[0], apex[1] - c[1], apex[2] - c[2]]));
      return { name, a0, q, open, frac, vcum, axes, centroid, labels, lenMax, r0: Math.sqrt(a0 / (0.886 * Math.PI)) };
    };
    const A = vol.manifest.views_info.apex, ev = flow.events_pct_rr, mc = V.mitral.interpolated.centroid, tc = V.tricuspid.interpolated.centroid;
    this._mk = mk; this._mr = { A, ev, mc };
    const lenMv = Math.hypot(A[0] - mc[0][0], A[1] - mc[0][1], A[2] - mc[0][2]), tp = flow.tricuspid.apex_ras_mm, lenTv = Math.hypot(tp[0] - tc[0][0], tp[1] - tc[0][1], tp[2] - tc[0][2]);
    this.jets = [
      mk('mitral', this.cfg.a0Mitral, flow.q_mv.map((r) => r[0]), [ev.MVO, ev.MVC], mc, A, new Set([1, 11]), 0.95 * lenMv),
      mk('tricuspid', this.cfg.a0Tricuspid, flow.tricuspid.q_tv, [flow.tricuspid.events_pct_rr.TVO, flow.tricuspid.events_pct_rr.TVC], tc, tp, new Set([2]), 0.95 * lenTv),
    ];
    this.cache = new Array(n).fill(null); this.slot = null; this.loaded = -1; this._touched = null;
    this._buildVortexHistory();
    this.mrLevel = 0; this.setMR(opts.mr || 0);
  }
  /** Schematic mitral regurgitation (0 none, 1 mild, 2 moderate, 3 severe): a systolic jet from the mitral valve into the left atrium (label 3).
   *  Orifice area, peak speed and jet length are teaching values chosen so that the jet area stays below / around / above the usual 20 % / 40 % of the atrium; NOT measured data. */
  setMR(level) {
    const P = [null, { a0: 10, v0: 500, len: 16, turb: 0.5 }, { a0: 25, v0: 500, len: 30, turb: 0.75 }, { a0: 50, v0: 520, len: 46, turb: 1 }], pr = P[level] || null, n = this.flow.n_phases;
    this.mrLevel = pr ? level : 0; this.jets.length = 2;
    if (pr) {
      const { A, ev, mc } = this._mr, span = ((ev.MVO - ev.MVC) % 100 + 100) % 100, q = [];
      for (let p = 0; p < n; p++) { const pct = (p + 0.5) * 100 / n, x = (((pct - ev.MVC) % 100 + 100) % 100) / span; q.push(x >= 0 && x <= 1 ? pr.v0 * pr.a0 / 100 * (0.5 + 0.5 * Math.sin(Math.PI * x)) : 0); }
      const away = [2 * mc[0][0] - A[0], 2 * mc[0][1] - A[1], 2 * mc[0][2] - A[2]];     // a point on the atrial side: the jet runs from the valve away from the apex
      const jm = this._mk('mr', pr.a0, q, [ev.MVC, ev.MVO], mc, away, new Set([3]), pr.len); jm.spread = 0.28; this.mrTurb = pr.turb; this.jets.push(jm);
    }
    this.cache.fill(null); this.slot = null; this.loaded = -1; this._touched = null;
  }
  /** Circulation strength G[p] (0..1, interval midpoints) from the mitral open-rate history: it starts only after the jet front has reached the vortex region, rises with the flow (tauRise)
   *  and decays (tauFall) after the flow falls or the valve closes. Solved to the periodic state, so any phase gives the same value (pause / step / jump). */
  _buildVortexHistory() {
    const n = this.flow.n_phases, dt = this.flow.reference_rr_s / n, J = this.jets[0], vc = this.cfg.vortex, ax = J.lenMax / 0.95;
    let qmax = 0; for (let p = 0; p < n; p++) if (J.frac[p] > 1e-9) qmax = Math.max(qmax, J.q[p]);
    const zpk = 0.5 * vc.lcFrac * ax, sm = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
    this.vortex = { qmax, u0ref: qmax * 100 / J.a0, lc: vc.lcFrac * ax, rc: vc.rcR * J.r0, sg: vc.sgR * J.r0, G: new Array(n).fill(0), arrival: new Array(n).fill(0) };
    const T = []; for (let p = 0; p < n; p++) { const L = this.jetState(0, p).L; this.vortex.arrival[p] = sm((L - 0.4 * zpk) / (0.6 * zpk)); T.push(J.frac[p] > 1e-9 && qmax > 0 ? this.vortex.arrival[p] * J.q[p] / qmax : 0); }
    let g = 0; for (let cyc = 0; cyc < 12; cyc++) for (let p = 0; p < n; p++) { const tau = T[p] > g ? vc.tauRise : vc.tauFall; this.vortex.G[p] = g + (T[p] - g) * (1 - Math.exp(-0.5 * dt / tau)); g += (T[p] - g) * (1 - Math.exp(-dt / tau)); }
  }
  /** Weight (0..1) of the recirculation at the continuous phase: 1 while the mitral valve is open, fading out between mitral closure and aortic opening (no diastolic flow survives ejection). */
  vortexWeight(phasePct) {
    const ev = this.flow.events_pct_rr; if (isOpenAt(phasePct, ev.MVO, ev.MVC)) return 1;
    const d = ((phasePct - ev.MVC) % 100 + 100) % 100, span = ((ev.AVO - ev.MVC) % 100 + 100) % 100; return d < span ? 1 - d / span : 0;
  }
  /** Recirculation parameters of interval p, or null when it is negligible. */
  vortexAt(p) {
    const v = this.vortex, G = v.G[p], n = this.flow.n_phases, ev = this.flow.events_pct_rr;
    if (!(G > 0.01) || !(this.cfg.vortex.gain > 0)) return null;
    if (p * 100 / n >= ev.AVO && (p + 1) * 100 / n <= ev.MVO + 1e-9) return null;             // ejection / isovolumic: never shown (weight 0)
    return { A: G * this.cfg.vortex.gain * v.u0ref / 2, lc: v.lc, rc: v.rc, sg: v.sg }; }
  /** Recirculation velocity at axial distance s and radius r (mm): [axial component, k] with v = axial * a + k * (rx,ry,rz) (cm/s; (rx,ry,rz) = radial offset vector, mm). */
  vortexVel(vt, s, r) {
    if (!(s > 0 && s < vt.lc)) return null; const w = Math.sin(Math.PI * s / vt.lc) ** 2, dw = (Math.PI / vt.lc) * Math.sin(2 * Math.PI * s / vt.lc), q = (r - vt.rc) / vt.sg, E = Math.exp(-q * q);
    return [vt.A * w * E * (2 - 2 * r * (r - vt.rc) / (vt.sg * vt.sg)), -vt.A * dw * E];
  }
  /** Valve state at the continuous phase (% R-R): [mitral open, tricuspid open]. */
  gatesAt(phasePct) { const ev = this.flow.events_pct_rr, tv = this.flow.tricuspid.events_pct_rr, mo = isOpenAt(phasePct, ev.MVO, ev.MVC); const g = [mo, isOpenAt(phasePct, tv.TVO, tv.TVC)]; if (this.jets.length > 2) g.push(!mo); return g; }
  /** Jet front length (mm) and orifice peak speed (cm/s) of jet j at phase p. */
  jetState(j, p) {
    const J = this.jets[j]; if (!(J.frac[p] > 1e-9) || J.q[p] <= 0) return { active: false, L: 0, U0: 0 };       // the open-rate flow of a partly open interval is shown, gated at run time by the continuous phase (gatesAt)
    const L = Math.min(J.lenMax, Math.max(this.cfg.minLenMm, this.cfg.lengthGain * J.vcum[p] * 1000 / J.a0));
    return { active: true, L, U0: J.q[p] * 100 / J.a0 };
  }
  /** Speed (cm/s, + = along the jet axis toward the ventricular apex) of jet j at axial distance s and radial distance rho (mm). */
  profile(j, p, s, rho) {
    const st = this.jetState(j, p); if (!st.active || s < 0 || s > st.L) return 0;
    const J = this.jets[j], R = J.r0 + (J.spread ?? this.cfg.spread) * s, se = s + Math.min(this.cfg.frontCurve * rho * rho / J.r0, 0.35 * st.L), x = se / st.L, tf = this.cfg.taperFrom;   // rounded front: the edges lag the core
    if (x >= 1) return 0;
    const front = x < tf ? 1 : 0.5 * (1 + Math.cos(Math.PI * (x - tf) / (1 - tf))), q = rho / R;
    return st.U0 * (J.r0 / R) ** 2 * front * Math.exp(-(q * q) * (q * q));
  }
  field(p) {
    if (this.cache[p]) return this.cache[p];
    const vol = this.vol, { nx, ny, nz, h, ox, oy, oz } = vol, off = p * vol.stride, data = vol.data, st = this.jets.map((_, j) => this.jetState(j, p)), vt = this.vortexAt(p);
    let cap = 1 << 15, ids = new Int32Array(cap), val = new Float32Array(cap), jid = new Uint8Array(cap), tba = new Float32Array(cap), vv = new Float32Array(3 * cap), n = 0, peak = 0, hasVortex = false;
    if (st.some((x) => x.active) || vt) {
      const ctx = this.jets.map((J, j) => { const a = J.axes[p], c = J.centroid[p], o = [c[0] + a[0] * this.cfg.originMm, c[1] + a[1] * this.cfg.originMm, c[2] + a[2] * this.cfg.originMm]; return { a, o }; });
      for (let k = 0; k < nz; k++) { const z = oz + k * h;
        for (let j = 0; j < ny; j++) { const y = oy + j * h, row = off + (k * ny + j) * nx;
          for (let i = 0; i < nx; i++) {
            const l = data[row + i]; if (l !== 1 && l !== 2 && !(l === 3 && this.jets.length > 2)) continue;        // blood only: label 11 (papillary muscle) belongs to the LV volume but carries no flow
            const jj = l === 3 ? 2 : l === 2 ? 1 : 0, jetOn = st[jj].active, vOn = jj === 0 && vt !== null; if (!jetOn && !vOn) continue;
            const { a, o } = ctx[jj], x = ox + i * h - o[0], yy = y - o[1], zz = z - o[2], s = x * a[0] + yy * a[1] + zz * a[2];
            const inJet = jetOn && s >= 0 && s <= st[jj].L, inVor = vOn && s > 0 && s < vt.lc; if (!inJet && !inVor) continue;
            const rx = x - s * a[0], ry = yy - s * a[1], rz = zz - s * a[2], rho = Math.hypot(rx, ry, rz);
            const mr = jj === 2, ne = mr ? vnoise(i / 4, j / 4, k / 4, 5) : 0; let v = inJet ? this.profile(jj, p, s, mr ? rho * (1 + 0.45 * ne) : rho) : 0; if (v < 0.5) v = 0; let tb = 0;
            if (mr && v > 0) { tb = Math.min(1, this.mrTurb * (0.25 + 0.75 * Math.min(1, s / Math.max(1, st[2].L)))); v *= 1 + 0.9 * tb * vnoise(i / 1.8, j / 1.8, k / 1.8, p * 7 + 1); }   // schematic turbulence: deterministic velocity scatter + variance, growing downstream
            let wx = 0, wy = 0, wz = 0;
            if (inVor) { const u = this.vortexVel(vt, s, rho); wx = u[0] * a[0] + u[1] * rx; wy = u[0] * a[1] + u[1] * ry; wz = u[0] * a[2] + u[1] * rz; if (Math.hypot(wx, wy, wz) < 0.5) { wx = wy = wz = 0; } }
            if (v === 0 && wx === 0 && wy === 0 && wz === 0) continue;
            if (n === cap) { cap *= 2; const i2 = new Int32Array(cap); i2.set(ids); ids = i2; const v2 = new Float32Array(cap); v2.set(val); val = v2; const j2 = new Uint8Array(cap); j2.set(jid); jid = j2; const t2 = new Float32Array(cap); t2.set(tba); tba = t2; const w2 = new Float32Array(3 * cap); w2.set(vv); vv = w2; }
            ids[n] = (k * ny + j) * nx + i; val[n] = v; jid[n] = jj + 1; tba[n] = tb; vv[3 * n] = wx; vv[3 * n + 1] = wy; vv[3 * n + 2] = wz; if (wx !== 0 || wy !== 0 || wz !== 0) hasVortex = true; if (v > peak) peak = v; n++;
          }
        }
      }
    }
    return (this.cache[p] = { idx: ids.slice(0, n), v: val.slice(0, n), vv: vv.slice(0, 3 * n), hasVortex, jet: jid.slice(0, n), tb: tba.slice(0, n), n, peak, L: st.map((x) => x.L), U0: st.map((x) => x.U0) });
  }
  load(p) {
    if (this.loaded === p) return;
    if (!this.slot) this.slot = new Int32Array(this.vol.stride);
    if (this._touched) { const t = this._touched; for (let q = 0; q < t.n; q++) this.slot[t.idx[q]] = 0; }
    const f = this.field(p); for (let q = 0; q < f.n; q++) this.slot[f.idx[q]] = q + 1;
    this._touched = f; this.loaded = p;
  }
  /** Line-of-sight velocity (cm/s, + = toward the probe) per polar sample. Jets use their own axis and valve gate; the recirculation (a full 3-D vector) is projected on the beam and weighted by vw (see vortexWeight). */
  scan(p, pose, g, out, gates = [true, true], vw = 0) {
    const vol = this.vol, n = g.nLines * g.nS; if (!out || out.length !== n) out = new Float32Array(n); else out.fill(0);
    if (!this.varBuf || this.varBuf.length !== n) this.varBuf = new Float32Array(n); else this.varBuf.fill(0);
    const f = this.field(p); if (!f.n || !(gates[0] || gates[1] || gates[2] || (vw > 0 && f.hasVortex))) return out; this.load(p);
    const slot = this.slot, { nx, ny, nz, h, ox, oy, oz } = vol, inv = 1 / h, d = pose.d, e1 = pose.e1, pp = pose.p, ax = this.jets.map((J) => J.axes[p]), useV = vw > 0 && f.hasVortex;
    for (let li = 0; li < g.nLines; li++) {
      const dx = d[0] * g.cs[li] + e1[0] * g.sn[li], dy = d[1] * g.cs[li] + e1[1] * g.sn[li], dz = d[2] * g.cs[li] + e1[2] * g.sn[li], row = li * g.nS;
      const toward = ax.map((a) => -(a[0] * dx + a[1] * dy + a[2] * dz));
      for (let si = 0; si < g.nS; si++) {
        const r = (si + 1) * g.ds;
        const i = Math.round((pp[0] + dx * r - ox) * inv), j = Math.round((pp[1] + dy * r - oy) * inv), k = Math.round((pp[2] + dz * r - oz) * inv);
        if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) continue;
        const q = slot[(k * ny + j) * nx + i] - 1; if (q < 0) continue;
        const jd = f.jet[q] - 1; let v = gates[jd] ? f.v[q] * toward[jd] : 0;
        if (useV && jd === 0) v -= vw * (f.vv[3 * q] * dx + f.vv[3 * q + 1] * dy + f.vv[3 * q + 2] * dz);
        out[row + si] = v; if (jd === 2 && gates[2]) this.varBuf[row + si] = f.tb[q];
      }
    }
    return out;
  }
}
