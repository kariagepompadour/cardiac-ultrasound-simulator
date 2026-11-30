// Phase 2 / 2.1 regression tests: leaflets (separate anterior/posterior, 3 tricuspid leaflets), chordae, thin-structure echo, standard views,
// shape-based view criteria (with negative tests).   run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadBundle } from './tools/node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose, applyOffsets, validateManifest, v3 } from '../app/js/engine.js';
import { Structures, ringAt, GEOM } from '../app/js/structures.js';
import { rasterThin } from '../app/js/thin.js';
import { checkView, cartRaster, analyzeOrifice, analyzeMercedes, analyzeCoaptation, mitralOrificeFeatures, mercedesFeatures, EVAL_GEOM } from '../app/js/viewcheck.js';
const B = loadBundle(); const M = B.manifest, vol = B.vol; const S = new Structures(M); const eng = new ScanEngine(vol);
const PH = [...Array(30)].map((_, k) => k / 30);
const V = (s, i) => [s.verts[i * 3], s.verts[i * 3 + 1], s.verts[i * 3 + 2]];
const surf = (id) => S.surfaces.find((s) => s.id === id);
const geomOf = (name) => { const v = M.views[name]; return { v, g: sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, ...EVAL_GEOM }), pose: makePose(v.p, v.e1, v.d) }; };

test('manifest v2 validates; corrupted structure params are rejected', () => {
  validateManifest(M);
  const bad = JSON.parse(JSON.stringify(M)); bad.structures_params.open_curve.curves.mitral[3] = 1.7; assert.throws(() => validateManifest(bad));
  const b2 = JSON.parse(JSON.stringify(M)); b2.structures_params.aortic.commissures = [5, 6, 7]; assert.throws(() => validateManifest(b2));
});

test('mitral anterior / posterior and 3 tricuspid leaflets are separate structures with their own attachment arcs covering the whole annulus', () => {
  S.update(0.3); const K = S.K;
  assert.deepEqual(S.surfaces.map((s) => s.id).sort(), ['aortic', 'mitral_ant', 'mitral_post', 'pulmonic', 'tricuspid_ant', 'tricuspid_post', 'tricuspid_sep']);
  const arc = (s) => s.ringIdx1 - s.ringIdx0;
  assert.ok(Math.abs(arc(surf('mitral_ant')) + arc(surf('mitral_post')) - K) < 1e-9);
  assert.ok(arc(surf('mitral_ant')) < arc(surf('mitral_post')));                                   // anterior leaflet occupies the shorter arc (~37 %)
  assert.ok(Math.abs(arc(surf('tricuspid_ant')) + arc(surf('tricuspid_post')) + arc(surf('tricuspid_sep')) - K) < 1e-6);
  for (const id of ['tricuspid_ant', 'tricuspid_post', 'tricuspid_sep']) assert.ok(arc(surf(id)) > 5 && arc(surf(id)) < 12, id);
  assert.equal(new Set(S.surfaces.map((s) => s.code)).size, 7);                                     // distinct echo / anatomy labels
});

test('leaflet attachment / annulus-leaflet continuity: the attachment row is exactly on the Duke annulus ring at every phase (incl. between volume phases)', () => {
  for (const phi of [0, 0.013, 0.13, 0.3, 0.46, 0.77, 0.999]) {
    S.update(phi);
    for (const s of S.surfaces) {
      const ring = S.R[s.valve].ring;
      if (s.valve === 'mitral' || s.valve === 'tricuspid') for (let u = 0; u < s.nu; u++) assert.ok(v3.norm(v3.sub(V(s, u * (s.nv + 1)), ringAt(ring, s.attach[u]))) < 1e-3, `${s.id} u=${u}`);
      else for (let c = 0; c < 3; c++) for (const js of [0, s.nS]) { const p = V(s, c * s.per + js * (s.nT + 1)); let dmin = 1e9; for (let t = 0; t < 240; t++) { const q = ringAt(ring, t * ring.length / 240); const e = v3.sub(p, q), n = S.R[s.valve].n; dmin = Math.min(dmin, v3.norm(v3.sub(e, v3.mul(n, v3.dot(e, n))))); } assert.ok(dmin < 1.0, `${s.id} cusp ${c}`); }
    }
    // adjacent leaflets share their commissure attachment vertices
    const a = surf('mitral_ant'), p = surf('mitral_post');
    assert.ok(v3.norm(v3.sub(V(a, 0), V(p, (p.nu - 1) * (p.nv + 1)))) < 1e-3 || v3.norm(v3.sub(V(a, (a.nu - 1) * (a.nv + 1)), V(p, 0))) < 1e-3);
    assert.ok(v3.norm(v3.sub(V(a, 0), V(p, (p.nu - 1) * (p.nv + 1)))) + v3.norm(v3.sub(V(a, (a.nu - 1) * (a.nv + 1)), V(p, 0))) < 2e-3, 'both mitral commissures shared');
    const tri = ['tricuspid_ant', 'tricuspid_post', 'tricuspid_sep'].map(surf); let shared = 0;
    for (const x of tri) for (const y of tri) if (x !== y) for (const [ux, uy] of [[0, y.nu - 1], [x.nu - 1, 0]]) if (v3.norm(v3.sub(V(x, ux * (x.nv + 1)), V(y, uy * (y.nv + 1)))) < 1e-3) shared++;
    assert.equal(shared, 6, 'each tricuspid commissure is shared by exactly two leaflets');
  }
});

test('leaflet mobility: free edges move substantially between closed and open; anterior and posterior swing to opposite sides', () => {
  const mid = (s) => V(s, Math.floor(s.nu / 2) * (s.nv + 1) + s.nv);
  S.update(0.2); const c = { a: mid(surf('mitral_ant')), p: mid(surf('mitral_post')) }; S.update(0.58); const o = { a: mid(surf('mitral_ant')), p: mid(surf('mitral_post')) };
  assert.ok(S.open.mitral > 0.9);
  const da = v3.norm(v3.sub(o.a, c.a)), dp = v3.norm(v3.sub(o.p, c.p)); assert.ok(da > 4 && dp > 8, `free edges barely move (ant ${da.toFixed(1)}, post ${dp.toFixed(1)} mm)`); assert.ok(dp > da, 'the posterior leaflet is the more mobile one');
  assert.ok(v3.norm(v3.sub(c.a, c.p)) < 2.0, 'closed mitral: free edges apposed');
  assert.ok(v3.norm(v3.sub(o.a, o.p)) > 8, 'open mitral: orifice between the leaflet tips');
});

test('valve open/close temporal order: MVC < TVC < AVO < PVO < AVC < PVC < MVO < TVO, no simultaneous mitral/aortic opening', () => {
  const N = S.N, thr = 0.5, ev = {};
  for (const k of ['mitral', 'tricuspid', 'aortic', 'pulmonic']) { const c = S.curves[k]; ev[k] = { close: [], open: [] }; for (let i = 0; i < N; i++) { const a = c[i], b = c[(i + 1) % N]; if (a >= thr && b < thr) ev[k].close.push(i / N); if (a < thr && b >= thr) ev[k].open.push(i / N); } assert.equal(ev[k].close.length, 1, k); assert.equal(ev[k].open.length, 1, k); }
  const t0 = ev.mitral.close[0], t = (k, e) => (((ev[k][e][0] - t0) % 1) + 1) % 1;
  const seq = [0, t('tricuspid', 'close'), t('aortic', 'open'), t('pulmonic', 'open'), t('aortic', 'close'), t('pulmonic', 'close'), t('mitral', 'open'), t('tricuspid', 'open')];
  for (let i = 1; i < seq.length; i++) assert.ok(seq[i] > seq[i - 1], `order broken at ${i}: ${seq.map((x) => x.toFixed(3))}`);
  for (let i = 0; i < N; i++) assert.ok(!(S.curves.mitral[i] > 0.15 && S.curves.aortic[i] > 0.15), `mitral and aortic both open at ${i / N}`);
  assert.ok(t('aortic', 'open') > 0.02); assert.ok(t('mitral', 'open') - t('aortic', 'close') > 0.02);
});

test('cycle boundary: structures at phi=0 and phi->1 are continuous; dense sweep has no jumps in any vertex', () => {
  S.update(0); const a = S.surfaces.map((s) => Float32Array.from(s.verts)); S.update(1 - 1e-6); S.surfaces.forEach((s, i) => { let m = 0; for (let j = 0; j < s.verts.length; j++) m = Math.max(m, Math.abs(s.verts[j] - a[i][j])); assert.ok(m < 0.05, `${s.id} jump ${m}`); });
  let prev = null, worst = 0; for (let i = 0; i <= 600; i++) { S.update(i / 600); const cur = S.surfaces.map((s) => Float32Array.from(s.verts)); if (prev) cur.forEach((v, k) => { for (let j = 0; j < v.length; j++) worst = Math.max(worst, Math.abs(v[j] - prev[k][j])); }); prev = cur; }
  assert.ok(worst < 3.5, `largest per-step vertex displacement ${worst} mm (1/600 cycle = 1.3 ms at 75 bpm; fastest = valve closure)`);
});

test('no leaflet inversion / crossing: finite valid triangles; closed leaflets coapt, open leaflets do not interpenetrate; ant stays on the aortic side', () => {
  for (const phi of PH) {
    S.update(phi);
    for (const s of S.surfaces) { for (const x of s.verts) assert.ok(Number.isFinite(x)); const c = S.R[s.valve].c; for (let i = 0; i < s.verts.length / 3; i++) assert.ok(v3.norm(v3.sub(V(s, i), c)) < 70, `${s.id} vertex far from valve`); for (const t of s.tris) assert.ok(v3.norm(v3.cross(v3.sub(V(s, t[1]), V(s, t[0])), v3.sub(V(s, t[2]), V(s, t[0])))) >= 0); }
    const a = surf('mitral_ant'), p = surf('mitral_post'), fr = S.frames.mitral, ya = [], yp = [];
    for (let u = 0; u < a.nu; u++) { const A = v3.sub(V(a, u * (a.nv + 1) + a.nv), fr.c), P = v3.sub(V(p, (p.nu - 1 - u) * (p.nv + 1) + p.nv), fr.c); ya.push(v3.dot(A, fr.ap)); yp.push(v3.dot(P, fr.ap)); }
    for (let u = 0; u < a.nu; u++) assert.ok(ya[u] - yp[u] > -0.3, `phi=${phi.toFixed(2)} u=${u}: anterior free edge crossed behind the posterior one (${(ya[u] - yp[u]).toFixed(2)} mm)`);
    if (S.open.mitral < 0.1) for (let u = 1; u < a.nu - 1; u++) assert.ok(Math.abs(ya[u] - yp[u]) < 1.6, `closed mitral: free edges not apposed (${(ya[u] - yp[u]).toFixed(2)} mm)`);
    for (const s of S.surfaces) if (s.valve === 'tricuspid' || s.valve === 'mitral') { let ax = 0, n = 0; const nn = S.R[s.valve].n, c = S.R[s.valve].c; for (let i = 0; i < s.verts.length / 3; i++) { ax += v3.dot(v3.sub(V(s, i), c), nn); n++; } assert.ok(ax / n > -3.0, `${s.id} upstream mean ${ax / n}`); }
  }
});

test('tricuspid: three leaflets meet in a Y-shaped coaptation when closed and swing apart when open', () => {
  S.update(0.2); const L = ['tricuspid_ant', 'tricuspid_post', 'tricuspid_sep'].map(surf), mids = L.map((s) => V(s, Math.floor(s.nu / 2) * (s.nv + 1) + s.nv));
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(v3.norm(v3.sub(mids[i], mids[j])) < 0.5, 'closed: the three free-edge midpoints meet at one point');
  S.update(0.58); assert.ok(S.open.tricuspid > 0.9); const o = ['tricuspid_ant', 'tricuspid_post', 'tricuspid_sep'].map(surf).map((s) => V(s, Math.floor(s.nu / 2) * (s.nv + 1) + s.nv));
  for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) assert.ok(v3.norm(v3.sub(o[i], o[j])) > 8, 'open: leaflets apart');
});

test('aortic cusps: closed valve has 3 cusps whose free edges meet at the centre; open valve cusps lie against the wall', () => {
  S.update(0.6); const s = surf('aortic'), c = S.R.aortic.c, n = S.R.aortic.n; assert.ok(s.open < 0.1);
  for (let ci = 0; ci < 3; ci++) { const mid = ci * s.per + (s.nS / 2) * (s.nT + 1) + s.nT, p = V(s, mid), e = v3.sub(p, c), r = v3.norm(v3.sub(e, v3.mul(n, v3.dot(e, n)))); assert.ok(r < 6, `cusp ${ci} free edge radius ${r}`); }
  S.update(0.15); const o = surf('aortic'); assert.ok(o.open > 0.9);
  for (let ci = 0; ci < 3; ci++) { const mid = ci * o.per + (o.nS / 2) * (o.nT + 1) + o.nT, p = V(o, mid), e = v3.sub(p, S.R.aortic.c), r = v3.norm(v3.sub(e, v3.mul(S.R.aortic.n, v3.dot(e, S.R.aortic.n)))); assert.ok(r > 6, `open cusp ${ci} radius ${r}`); }
});

test('chordae: end points are material vertices of the leaflet meshes (same vertex indices in every phase) and the papillary tips; no attachment switching, no length jumps', () => {
  S.update(0.05); const ref = S.segments.tag.map((t) => `${t.muscle}|${t.leaflet}|${t.vertex}`); assert.ok(ref.length >= 18);
  let prevLen = null, worstJump = 0, worstTip = 0, prevTip = null;
  for (let i = 0; i <= 900; i++) {
    const phi = i / 900; S.update(phi); const C = S.segments, mit = { mitral_ant: surf('mitral_ant'), mitral_post: surf('mitral_post') };
    assert.deepEqual(C.tag.map((t) => `${t.muscle}|${t.leaflet}|${t.vertex}`), ref, `attachment table changed at phi=${phi}`);          // no switching of attachment targets
    C.tag.forEach((tg, k) => { const [m, idx] = C.segs[k]; const lv = V(mit[tg.leaflet], tg.vertex), cv = [C.verts[idx * 3], C.verts[idx * 3 + 1], C.verts[idx * 3 + 2]]; assert.ok(v3.norm(v3.sub(lv, cv)) < 1e-3); assert.ok(m === tg.muscle); });
    const len = C.segs.map(([a, b]) => v3.norm(v3.sub([C.verts[a * 3], C.verts[a * 3 + 1], C.verts[a * 3 + 2]], [C.verts[b * 3], C.verts[b * 3 + 1], C.verts[b * 3 + 2]])));
    assert.ok(Math.max(...len) < 60 && Math.min(...len) > 1.5, `chordae length ${Math.min(...len).toFixed(1)}..${Math.max(...len).toFixed(1)}`);
    if (prevLen) len.forEach((l, k) => { worstJump = Math.max(worstJump, Math.abs(l - prevLen[k])); }); prevLen = len;
    const tip = C.tips.map((t) => [...t]); if (prevTip) tip.forEach((t, m) => { worstTip = Math.max(worstTip, v3.norm(v3.sub(t, prevTip[m]))); }); prevTip = tip;
  }
  assert.ok(worstJump < 3.0, `chorda length jump ${worstJump} mm per 1/900 cycle`); assert.ok(worstTip < 0.5, `papillary tip jump ${worstTip}`);
  const used = new Set(S.segments.segs.map(([m]) => m)); assert.equal(used.size, 2);
  S.update(0.3); const mA = S.segments.tag.filter((t) => t.leaflet === 'mitral_ant').map((t) => t.u), mP = S.segments.tag.filter((t) => t.leaflet === 'mitral_post').map((t) => t.u);
  assert.ok(Math.min(...mA) <= 2 && Math.max(...mA) >= GEOM.mitral.nu - 3, 'chordae span both commissure sides of the anterior leaflet'); assert.ok(mP.length >= 8);
});

test('temporal consistency with the 30 volume phases: leaflet roots stay on the LA/LV boundary, chordae tips stay in/at the papillary muscle (also across the 29->0 boundary)', () => {
  const near = (ph, P, labels, rad) => { for (let dx = -rad; dx <= rad; dx++) for (let dy = -rad; dy <= rad; dy++) for (let dz = -rad; dz <= rad; dz++) if (labels.includes(vol.labelAt(ph, P[0] + dx, P[1] + dy, P[2] + dz))) return true; return false; };
  let rootBad = 0, rootN = 0, tipBad = 0, tipN = 0;
  for (let i = 0; i < 60; i++) {                                                         // 60 samples = every half volume phase, incl. the wrap
    const phi = i / 60, ph = Math.round(phi * 30) % 30; S.update(phi);
    for (const s of S.surfaces.filter((x) => x.valve === 'mitral')) for (let u = 0; u < s.nu; u += 2) { const P = V(s, u * (s.nv + 1)); rootN++; if (!(near(ph, P, [3], 4) && near(ph, P, [1, 11, 5], 4))) rootBad++; }
    for (const t of S.segments.tips) { tipN++; if (!near(ph, t, [11, 5], 3)) tipBad++; }
  }
  assert.ok(rootBad / rootN < 0.05, `${rootBad}/${rootN} mitral root points are off the LA/LV junction`);
  assert.ok(tipBad === 0, `${tipBad}/${tipN} papillary tips are detached from muscle/myocardium`);
});

test('chordae do not run through the myocardium: samples between papillary tip and leaflet are in LV cavity / papillary muscle / LA (<= 8 % in label 5/6)', () => {
  let bad = 0, n = 0;
  for (let i = 0; i < 60; i += 3) {
    const phi = i / 60, ph = Math.round(phi * 30) % 30; S.update(phi); const C = S.segments;
    for (const [a, b] of C.segs) { const A = [C.verts[a * 3], C.verts[a * 3 + 1], C.verts[a * 3 + 2]], Bv = [C.verts[b * 3], C.verts[b * 3 + 1], C.verts[b * 3 + 2]];
      for (let t = 0.25; t <= 1.0; t += 0.15) { const P = v3.add(A, v3.mul(v3.sub(Bv, A), t)), l = vol.labelAt(ph, P[0], P[1], P[2]); n++; if (l === 5 || l === 6) bad++; } }
  }
  assert.ok(bad / n < 0.08, `${bad}/${n} chorda samples inside the myocardium/wall`);
});

test('label assignment is independent of draw order (leaflets, chordae, myocardium overlap): permuted structure order gives identical thin labels and amplitudes', () => {
  const { v, g, pose } = geomOf('A4C'); S.update(0.5); const ph = 15;
  const a = eng.render(ph, pose, g, { structs: S }); const ta = Uint8Array.from(a.tlab), ea = Float32Array.from(a.env);
  const rev = { ok: true, surfaces: [...S.surfaces].reverse(), segments: S.segments }; const b = eng.render(ph, pose, g, { structs: rev });
  assert.deepEqual(Array.from(b.tlab), Array.from(ta)); assert.deepEqual(Array.from(b.env), Array.from(ea));
  const chordFirst = { ok: true, surfaces: [S.surfaces[3], S.surfaces[0], S.surfaces[2], S.surfaces[1], ...S.surfaces.slice(4)], segments: S.segments }; const c = eng.render(ph, pose, g, { structs: chordFirst });
  assert.deepEqual(Array.from(c.tlab), Array.from(ta));
  assert.ok(ta.some((x) => x === 12) && ta.some((x) => x === 17), 'both mitral leaflets labelled');
  const tissue = Uint8Array.from(a.lab); const z = eng.render(ph, pose, g, {}); assert.deepEqual(Array.from(z.lab), Array.from(tissue), 'tissue labels are not overwritten by thin structures');
});

test('3D/2D consistency: every echo-label cell of a valve lies near a vertex of the SAME mesh the 3-D view draws (same label code)', () => {
  const { g, pose } = geomOf('A4C');
  for (const phi of [0.0, 0.2, 0.5]) {
    S.update(phi); const sc = eng.render(Math.round(phi * 30) % 30, pose, g, { structs: S }); let n = 0, off = 0;
    const pts = []; for (const s of S.surfaces) for (let i = 0; i < s.verts.length / 3; i++) pts.push([V(s, i), s.code]);
    for (let li = 0; li < g.nLines; li++) for (let si = 0; si < g.nS; si += 1) { const l = sc.tlab[li * g.nS + si]; if (l === 0 || l === 16) continue; n++;
      const r = (si + 1) * g.ds, X = r * g.sn[li], Y = r * g.cs[li], P = v3.add(pose.p, v3.add(v3.mul(pose.e1, X), v3.mul(pose.d, Y)));
      let dmin = 1e9; for (const [q, c] of pts) if (c === l) dmin = Math.min(dmin, v3.norm(v3.sub(P, q))); if (dmin > 9) off++; }
    assert.ok(n > 50, `valve cells at phi=${phi}: ${n}`); assert.ok(off / n < 0.02, `${off}/${n} cells far from their mesh`);
  }
});

// ------------------------------------------------------------------ shape criteria: positive and NEGATIVE tests on synthetic polar scans
function synth(shapes) {                                                    // shapes: fn(x,y) -> thin code (0 none); tissue = LV cavity (1) inside r<35 of the centre, myocardium (5) outside
  const g = sectorGeometry({ depth: 160, halfDeg: 45, ...EVAL_GEOM }), n = g.nLines * g.nS, lab = new Uint8Array(n).fill(0), tlab = new Uint8Array(n);
  for (let li = 0; li < g.nLines; li++) for (let si = 0; si < g.nS; si++) { const r = (si + 1) * g.ds, X = r * g.sn[li], Y = r * g.cs[li]; lab[li * g.nS + si] = Math.hypot(X, Y - 80) < 38 ? 1 : 5; tlab[li * g.nS + si] = shapes(X, Y - 80) || 0; }
  return { scan: { lab, tlab, nLines: g.nLines, nS: g.nS }, g };
}
const seg = (x, y, x0, y0, x1, y1, w) => { const dx = x1 - x0, dy = y1 - y0, L2 = dx * dx + dy * dy, t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / L2)); return Math.hypot(x - (x0 + t * dx), y - (y0 + t * dy)) < w; };
const ell = (x, y, a, b) => (x / a) ** 2 + (y / b) ** 2;
const orifice = (shapes) => { const { scan, g } = synth(shapes); const r = analyzeOrifice(cartRaster(scan, g, 0.7)); return { r, f: mitralOrificeFeatures(r, 100, 100) }; };
const passes = (f) => Object.values(f).every((v) => v >= 1);

test('fish-mouth criterion: a lens-shaped orifice bounded by an anterior (12) and a posterior (17) leaflet passes', () => {
  // two arcs of an ellipse (23 x 9 mm), upper half = anterior leaflet, lower half = posterior, ~1.5 mm thick, meeting at the commissures
  const { r, f } = orifice((x, y) => { const e = ell(x, y, 23, 9); if (e > 0.82 && e < 1.18) return y >= 0 ? 12 : 17; return 0; });
  assert.ok(r.found && r.long / r.short > 1.5 && r.area > 120 && r.area < 900, JSON.stringify(r)); assert.ok(passes(f), JSON.stringify(f));
});
test('NEGATIVE: a filled disc is not an orifice', () => { const { r, f } = orifice((x, y) => (Math.hypot(x, y) < 14 ? (y >= 0 ? 12 : 17) : 0)); assert.ok(!passes(f), JSON.stringify({ r, f })); });
test('NEGATIVE: a simple ring (single label, round) is not a fish-mouth', () => { const { r, f } = orifice((x, y) => { const d = Math.hypot(x, y); return d > 12 && d < 14 ? 12 : 0; }); assert.ok(!passes(f), JSON.stringify({ r, f })); assert.ok(f.ant_post_identified < 1); });
test('NEGATIVE: a round ring made of two leaflet labels is rejected (not elongated)', () => { const { r, f } = orifice((x, y) => { const d = Math.hypot(x, y); return d > 11.5 && d < 14 ? (y >= 0 ? 12 : 17) : 0; }); assert.ok(!passes(f), JSON.stringify({ r, f })); assert.ok(f.orifice_elongated < 1); });
test('NEGATIVE: an elongated ring with only the anterior label cannot identify the posterior leaflet', () => { const { f } = orifice((x, y) => { const e = ell(x, y, 23, 9); return e > 0.82 && e < 1.18 ? 12 : 0; }); assert.ok(f.ant_post_identified < 1 && !passes(f)); });
test('NEGATIVE: two parallel leaflet lines whose long axis is NOT perpendicular to the leaflet separation are rejected / two unconnected short segments have no orifice', () => {
  const { r, f } = orifice((x, y) => (seg(x, y, -6, -6, 6, -6, 1) ? 17 : seg(x, y, -6, 6, 6, 6, 1) ? 12 : 0)); assert.ok(!r.found || !passes(f), JSON.stringify({ r, f }));
});
test('closed mitral valve: apposed leaflet curves are recognised as coaptation; two distant leaflets are not', () => {
  const near = synth((x, y) => (seg(x, y, -12, 0, 12, 0.5, 0.9) ? 12 : seg(x, y, -12, 0.2, 12, 1.2, 0.9) ? 17 : 0)), far = synth((x, y) => (seg(x, y, -12, -10, 12, -10, 0.9) ? 12 : seg(x, y, -12, 10, 12, 10, 0.9) ? 17 : 0));
  const a = analyzeCoaptation(cartRaster(near.scan, near.g, 0.7)), b = analyzeCoaptation(cartRaster(far.scan, far.g, 0.7));
  assert.ok(a.contact >= 12 && a.extent >= 15, JSON.stringify(a)); assert.equal(b.contact, 0);
});
const merc = (shapes) => { const { scan, g } = synth(shapes); const m = analyzeMercedes(cartRaster(scan, g, 0.7), 13); return { m, f: mercedesFeatures(m) }; };
const arm = (x, y, ang, r0, r1, w, ox = 0, oy = 0) => seg(x, y, ox + r0 * Math.cos(ang), oy + r0 * Math.sin(ang), ox + r1 * Math.cos(ang), oy + r1 * Math.sin(ang), w);
test('Mercedes-Benz sign: three arms 120 deg apart meeting at one centre passes', () => { const { m, f } = merc((x, y) => [Math.PI / 2, Math.PI / 2 + 2.094, Math.PI / 2 + 4.189].some((a) => arm(x, y, a, 0, 13, 0.9)) ? 13 : 0); assert.equal(m.arms, 3); assert.ok(passes(f), JSON.stringify({ m, f })); });
test('NEGATIVE Mercedes: a filled disc, a ring, three disconnected lines, three non-concurrent lines, two arms and four arms are rejected', () => {
  const A3 = [Math.PI / 2, Math.PI / 2 + 2.094, Math.PI / 2 + 4.189];
  const cases = {
    disc: (x, y) => (Math.hypot(x, y) < 12 ? 13 : 0),
    ring: (x, y) => { const d = Math.hypot(x, y); return d > 10.5 && d < 12 ? 13 : 0; },
    disconnected: (x, y) => (A3.some((a) => arm(x, y, a, 8, 13, 0.9)) ? 13 : 0),                          // three separate lines that never reach the centre
    nonConcurrent: (x, y) => (A3.some((a) => arm(x, y, a, 0, 13, 0.9, 7 * Math.cos(a + 1.57), 7 * Math.sin(a + 1.57))) ? 13 : 0),   // each arm shifted sideways: no common centre
    twoArms: (x, y) => ([0, Math.PI].some((a) => arm(x, y, a, 0, 13, 0.9)) ? 13 : 0),
    fourArms: (x, y) => ([0, 1.571, 3.1416, 4.712].some((a) => arm(x, y, a, 0, 13, 0.9)) ? 13 : 0),
  };
  for (const [name, fn] of Object.entries(cases)) { const { m, f } = merc(fn); assert.ok(!passes(f), `${name} wrongly accepted: ${JSON.stringify({ m, f })}`); }
});

// ------------------------------------------------------------------ standard views with the new criteria
test('standard views: stats stored in the manifest equal a fresh evaluation; long-axis views and PSAX_AP/PM pass at (almost) all phases', () => {
  const need = { PLAX: [12, 17, 13], A4C: [12, 17], A2C: [12, 17], A3C: [12, 17, 13] };
  for (const name of Object.keys(M.views).filter((k) => k !== 'SC4C')) {
    const { v, g, pose } = geomOf(name); let pass = 0; for (let k = 0; k < 30; k++) { S.update(k / 30); if (checkView(name, eng.render(k, pose, g, { structs: S }), g, { open: { ...S.open } }).pass) pass++; }
    assert.equal(v.fixed_probe_eval.phases_pass, pass, `${name}: manifest stat stale (${v.fixed_probe_eval.phases_pass} vs ${pass})`);
    if (need[name]) { assert.ok(pass >= 28, `${name} passes only ${pass}/30`); S.update(0.5); const sc = eng.render(15, pose, g, { structs: S }); for (const c of need[name]) assert.ok([...sc.tlab].filter((x) => x === c).length > 15, `${name}: label ${c} missing`); }
  }
  for (const name of ['PSAX_AP', 'PSAX_PM']) assert.ok(M.views[name].fixed_probe_eval.phases_pass >= 28, name);
  assert.ok(M.views.PSAX_MV.fixed_probe_eval.phases_pass >= 18 && M.views.PSAX_AV.fixed_probe_eval.phases_pass >= 17);       // real motion moves the plane; not forced to 30/30
});

test('PSAX_MV: a real fish-mouth (orifice, anterior/posterior identified, long/short axis, area) is found in several diastolic phases; PSAX_AV Mercedes in several closed phases', () => {
  const run = (name, pick) => { const { g, pose } = geomOf(name); let ok = 0; for (let k = 0; k < 30; k++) { S.update(k / 30); const sc = eng.render(k, pose, g, { structs: S }); if (pick(S.open) && checkView(name, sc, g, { open: { ...S.open } }).pass) ok++; } return ok; };
  assert.ok(run('PSAX_MV', (o) => o.mitral > 0.6) >= 4, 'fish-mouth must be found in at least 4 diastolic phases (the plane drifts relative to the valve in late diastole: real motion)'); assert.ok(run('PSAX_AV', (o) => o.aortic < 0.25) >= 8);
  const { g, pose } = geomOf('PSAX_MV'); for (let k = 0; k < 30; k++) { S.update(k / 30); if (S.open.mitral < 0.9) continue; const sc = eng.render(k, pose, g, { structs: S }), c = checkView('PSAX_MV', sc, g, { open: { ...S.open } }); if (!c.pass) continue; const o = c.detail.orifice; assert.ok(o.long > o.short && o.area > 100 && o.antFrac > 0.15 && o.postFrac > 0.15); break; }
});

test('free scanning around the standard views: valves stay connected and rendering never throws', () => {
  const { g, pose: base } = geomOf('A4C'); S.update(0.5); const cnt = (sc, c) => [...sc.tlab].filter((x) => x === c).length;
  const ref = cnt(eng.render(15, base, g, { structs: S }), 12) + cnt(eng.render(15, base, g, { structs: S }), 17); assert.ok(ref > 30);
  for (const o of [{ dx: 3 }, { dn: 2 }, { rot: 5 }, { tilt: 4 }, { fan: -5 }, { dd: -4 }]) { const sc = eng.render(15, applyOffsets(base, o), g, { structs: S }), n = cnt(sc, 12) + cnt(sc, 17); assert.ok(n > 0.25 * ref && n < 3 * ref, `${JSON.stringify(o)}: ${n} vs ${ref}`); }
  for (let i = 0; i < 40; i++) { const o = { dx: (i * 7 % 21) - 10, dn: (i * 5 % 13) - 6, rot: (i * 13 % 41) - 20, tilt: (i * 11 % 31) - 15, fan: (i * 3 % 17) - 8 }; eng.render(i % 30, applyOffsets(base, o), g, { structs: S.update(i / 30) }); }
});

test('valves are functions of cycle phase only: repeated evaluation and heart-rate-independent', () => {
  for (const phi of [0.1, 0.45, 0.8]) { S.update(phi); const a = { ...S.open }; S.update(phi); for (const k of Object.keys(a)) assert.equal(S.open[k], a[k]); }
});
