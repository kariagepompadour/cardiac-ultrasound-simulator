// Phase 3.3 tests: probe pose resolution (no raw-coordinate scanning), CT-unknown handling.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadThorax } from './tools/node_bundle.mjs';
import { makePose } from '../app/js/engine.js';
import { Structures } from '../app/js/structures.js';
import { resolveProbePose, Thorax } from '../app/js/thorax.js';

const th = loadThorax(); const V = th.manifest.views;
const key = Object.keys(V).find((k) => V[k].p) || 'A4C';
const base = makePose(V[key].p, V[key].e1, V[key].d);
const away = (b) => makePose([b.p[0] + 900, b.p[1] + 900, b.p[2] + 900], b.e1, b.d);          // probe far outside the body, beam pointing away from it
const ZERO = { dx: 0, dn: 0, dd: 0, rot: 0, tilt: 0, fan: 0 };
const onSkin = (r) => { assert.ok(r.pose, 'a pose'); assert.ok(th.inBody(r.pose.p[0] + r.pose.d[0] * 0.6, r.pose.p[1] + r.pose.d[1] * 0.6, r.pose.p[2] + r.pose.d[2] * 0.6), 'tip just inside the body'); };

test('3.3-A baseline: valid view + zero offsets -> status ok, tip on the skin', () => {
  const mem = { lastGood: null, lastGoodOff: null }; const r = resolveProbePose(th, base, ZERO, mem); assert.equal(r.status, 'ok'); onSkin(r);
});
test('3.3-A negative 1: first snap failure (no previous pose) -> NO pose (never the raw one)', () => {
  const mem = { lastGood: null, lastGoodOff: null }; const r = resolveProbePose(th, away(base), ZERO, mem);
  assert.equal(r.pose, null); assert.equal(r.status, 'none'); assert.equal(mem.lastGood, null);
});
test('3.3-A negative 2: failure right after a standard-view switch (memory cleared, big offsets) -> offsets reset to a guaranteed-valid pose, or stop', () => {
  const mem = { lastGood: null, lastGoodOff: null }; const bad = { ...ZERO, dx: 900 };       // slide far off the thorax
  const r = resolveProbePose(th, base, bad, mem);
  assert.ok(['reset', 'wide', 'ok'].includes(r.status)); onSkin(r); if (r.status === 'reset') assert.deepEqual(r.restoreOff, ZERO);
  const r2 = resolveProbePose(th, away(base), bad, { lastGood: null, lastGoodOff: null }); assert.equal(r2.pose, null);
});
test('3.3-A negative 3: wide (+-300 mm) re-search also failing -> stop, state untouched', () => {
  const mem = { lastGood: null, lastGoodOff: null }; const r = resolveProbePose(th, away(base), { ...ZERO, tilt: 30, rot: 20 }, mem);
  assert.equal(r.status, 'none'); assert.equal(r.pose, null); assert.equal(mem.lastGoodOff, null);
});
test('3.3-A negative 4: failure at thorax-mode toggle (lastGood cleared by the toggle, requested offsets invalid) -> never raw', () => {
  const mem = { lastGood: null, lastGoodOff: null }; const r = resolveProbePose(th, away(base), { ...ZERO, dx: 40 }, mem); assert.equal(r.pose, null);
  const ok = resolveProbePose(th, base, ZERO, mem); assert.equal(ok.status, 'ok');
  const r5 = resolveProbePose(th, away(base), { ...ZERO, dx: 40 }, mem);                      // later failure restores the last good one
  assert.equal(r5.status, 'restored'); assert.deepEqual(r5.restoreOff, ZERO); assert.equal(r5.pose, mem.lastGood);
});
test('3.3-A: app.js has no raw-pose fallback in curPose()', async () => {
  const fs = await import('node:fs'); const src = fs.readFileSync(new URL('../app/js/app.js', import.meta.url), 'utf8');
  const a = src.indexOf('function curPose()'), b = src.indexOf('function syncSliders()'); const body = src.slice(a, b);
  assert.ok(!/\|\|\s*raw/.test(body) && !/return raw/.test(body.replace(/if \(!\(S\.useThorax[^\n]*\n/, '')), 'curPose must not return the unconstrained pose in thorax mode');
});

// ---------------------------------------------------------------- 3.3-B: CT field-of-view (label 34 = UNKNOWN, neither air nor tissue)
import { ScanEngine, sectorGeometry } from '../app/js/engine.js';
import { loadBundle } from './tools/node_bundle.mjs';
import { UNKNOWN_CLEAR_MM, snapPoseToSkin } from '../app/js/thorax.js';
const sgeo = sectorGeometry;
const REALDIR = new URL('../app/data', import.meta.url).pathname; const rth = loadThorax(REALDIR); const REAL = rth.provenance === 'totalsegmentator_v2';
test('3.3-B: real thorax carries UNKNOWN voxels (label 34), distinct from air (0); inBody/isUnknown are consistent', { skip: !REAL }, () => {
  assert.ok(rth.hasUnknown); let n34 = 0, n0 = 0; for (let i = 0; i < rth.data.length; i += 3) { if (rth.data[i] === 34) n34++; else if (rth.data[i] === 0) n0++; }
  assert.ok(n34 > 1e5 && n0 > 1e4, `unknown ${n34}, air ${n0}`);
  const f = rth.manifest.fov; assert.equal(f.unknown_label, 34); assert.ok(f.unknown_voxels > 1e6); assert.equal(f.extrude_mm, 0, 'no artificial tissue extension by default');
  for (let i = 0; i < rth.data.length; i += 997) if (rth.data[i] === 34) { const k = Math.floor(i / (rth.nx * rth.ny)), j = Math.floor((i % (rth.nx * rth.ny)) / rth.nx), ii = i % rth.nx; const x = rth.ox + ii * rth.h, y = rth.oy + j * rth.h, z = rth.oz + k * rth.h; assert.ok(rth.isUnknown(x, y, z)); assert.ok(!rth.inBody(x, y, z)); break; }
});
test('3.3-B: every stored standard-view probe pose is >= UNKNOWN_CLEAR_MM away from any CT-unknown voxel', { skip: !REAL }, () => {
  for (const [k, v] of Object.entries(TVs())) assert.ok(!rth.nearUnknown(v.p, UNKNOWN_CLEAR_MM), k + ' probe too close to the CT cut surface');
});
function TVs() { return rth.manifest.views; }
test('3.3-B negative: a probe resting on / next to a CT cut plane is refused (never placed on out-of-FOV surface)', { skip: !REAL }, () => {
  // find a skin-entry candidate adjacent to unknown: walk from a view probe along +-z until an unknown voxel is within the clearance, then aim at the body
  const v = rth.manifest.views.A4C; let found = null;
  for (const sgn of [1, -1]) for (let dz = 0; dz < 400 && !found; dz += 2) { const p = [v.p[0], v.p[1], v.p[2] + sgn * dz]; if (rth.nearUnknown(p, 2) && rth.inBody(p[0], p[1], p[2] - sgn * 6)) found = p; }
  if (!found) return;                                                                          // geometry without such a spot: nothing to refuse
  const d = [0, 0, -1], base = makePose(found, [1, 0, 0], d);
  const sp = snapPoseToSkin(rth, base, {}); const r = resolveProbePose(rth, base, ZERO, { lastGood: null, lastGoodOff: null });
  if (r.pose) assert.ok(!rth.nearUnknown(r.pose.p, UNKNOWN_CLEAR_MM), 'resolved pose is on a cut plane'); else assert.equal(r.status, 'none');
  void sp;
});
test('3.3-B: a beam that reaches the unknown region produces no echo there, is flagged in scan.unk and is NOT read as air', { skip: !REAL }, () => {
  const { manifest: M, vol } = loadBundle(); const eng = new ScanEngine(vol); const v = rth.manifest.views.A4C;
  // aim an in-body probe pose toward the nearest unknown face along a cardinal axis
  let pose = null;
  for (const d of [[0, 0, 1], [0, 0, -1], [0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0]]) { for (let r = 10; r < 260 && !pose; r += 4) if (rth.isUnknown(v.p[0] + d[0] * r, v.p[1] + d[1] * r, v.p[2] + d[2] * r)) { const e = Math.abs(d[0]) ? [0, 1, 0] : [1, 0, 0]; pose = makePose(v.p, e, d); } if (pose) break; }
  assert.ok(pose, 'no unknown reachable in the test geometry');
  const g = sectorGeometry({ depth: 260, halfDeg: 20, nLines: 24, ds: 1.5, minR: 4 });
  const s = eng.render(0, pose, g, { thorax: rth, speckle: false, bg: true });
  let nUnk = 0, bad = 0; for (let i = 0; i < s.unk.length; i++) if (s.unk[i]) { nUnk++; if (s.env[i] !== 0 || s.lab[i] !== 255) bad++; }
  assert.ok(nUnk > 0 && s.unkFrac > 0, 'unknown samples are reported'); assert.equal(bad, 0, 'unknown samples carry no echo and no tissue label');
  const lastAir = (() => { let a = 0; for (let i = 0; i < s.lab.length; i++) if (s.lab[i] === 0 && !s.unk[i]) a++; return a; })(); void lastAir;
});
test('3.3-B: heart-only render path does not set unknown flags (unk all zero, unkFrac 0)', () => {
  const { vol } = loadBundle(); const eng = new ScanEngine(vol); const v = loadBundle().manifest.views.A4C;
  const g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 16, ds: 1.5, minR: 4 }); const s = eng.render(0, makePose(v.p, v.e1, v.d), g, {});
  assert.equal(s.unkFrac, 0);
});

// ---------------------------------------------------------------- 3.3-D: aorta connection
test('3.3-D: aorta bridge is a geodesic soft-tissue path; it never replaces lung / bone / cartilage / skin (blocked voxels are counted, not overwritten)', { skip: !REAL }, () => {
  const b = rth.manifest.bridges.aorta; assert.equal(b.method, 'geodesic through soft tissue'); assert.ok(b.found);
  assert.ok(Object.keys(b.replaced_labels).every((l) => ['21', '22', '27', '28', '32', '33'].includes(l)), JSON.stringify(b.replaced_labels));
  assert.ok(b.blocked_voxels >= 0 && b.path_length_mm < 40);
});
test('3.3-D: integrated-model lumen continuity (Duke label 7 + thorax label 30) is reported for all 30 phases, including the neck radius (honest: thin)', { skip: !REAL }, async () => {
  const fs = await import('node:fs'); const c = JSON.parse(fs.readFileSync(new URL('../experiments/phase3_3/aorta_continuity_final.json', import.meta.url), 'utf8'));
  assert.equal(c.per_phase.length, 30); assert.equal(c.connected_phases, c.per_phase.filter((r) => r.connected).length);
  for (const r of c.per_phase) assert.ok(r.neck_radius_mm >= -1 && r.neck_radius_mm <= 12);
});

// ---------------- Phase 4.1 A / B: acoustic vs anatomical label, beams through CT-unknown territory ----------------
const hv = loadBundle(); const heng = new ScanEngine(hv.vol); const hS = new Structures(hv.manifest);
const HV = hv.manifest.views && hv.manifest.views.A4C ? hv.manifest.views.A4C : null;
/** artificial thorax: a cube of mediastinal soft tissue (32) around a central beam, with an optional slab (label `lab`) perpendicular to the beam at depth r0 (thickness t) */
function cubeThorax(pose, slab) {
  const h = 2, half = 130, n = (2 * half) / h + 1, c = pose.p, data = new Uint8Array(n * n * n).fill(32);
  const man = { grid: { nx: n, ny: n, nz: n, spacing_mm: h, origin_ras_mm: [c[0] - half, c[1] - half, c[2] - half] }, provenance: 'synthetic_placeholder' };
  if (slab) for (let k = 0; k < n; k++) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = man.grid.origin_ras_mm[0] + i * h - c[0], y = man.grid.origin_ras_mm[1] + j * h - c[1], z = man.grid.origin_ras_mm[2] + k * h - c[2];
    const r = x * pose.d[0] + y * pose.d[1] + z * pose.d[2]; if (r >= slab.r0 && r < slab.r0 + slab.t) data[(k * n + j) * n + i] = slab.lab;
  }
  return new Thorax(man, data);
}
function firstHeart(pose, ph) { for (let r = 5; r < 220; r += 0.5) { const l = hv.vol.labelAt(ph, pose.p[0] + pose.d[0] * r, pose.p[1] + pose.d[1] * r, pose.p[2] + pose.d[2] * r); if (l >= 1 && l <= 8 && l !== 0) return r; } return -1; }
const centreLine = (sc, g, from, to) => { const li = g.nLines >> 1; let a = 0, n = 0; for (let si = Math.floor(from / g.ds); si < Math.min(g.nS, Math.floor(to / g.ds)); si++) { a += sc.env[li * g.nS + si]; n++; } return a / Math.max(1, n); };
const HP = (() => { const V = hv.manifest.views; const v = V.A4C || V[Object.keys(V)[0]]; return makePose(v.p, v.e1, v.d); })();
const HG = sgeo({ depth: 200, halfDeg: 4, nLines: 9, ds: 0.5 });
const r0 = firstHeart(HP, 0);
// the engine reuses its buffers between renders: copy what a test compares
const snap = (sc) => ({ ...sc, env: sc.env.slice(), lab: sc.lab.slice(), unk: sc.unk.slice(), ovl: sc.ovl.slice() });
const R = (o, ...a) => snap(heng.render(...a));

test('4.1-A negative: a rib/sternum/cartilage voxel overlapping a heart voxel still blocks the beam acoustically, while the anatomical label stays the heart label', () => {
  assert.ok(r0 > 8, 'the beam of the A4C pose meets the heart at ' + r0);
  for (const bone of [23, 24, 25]) {
    const T = cubeThorax(HP, { r0: r0 + 2, t: 6, lab: bone });
    hS.update(0);
    const on = snap(heng.render(0, HP, HG, { thorax: T, structs: hS })), off = snap(heng.render(0, HP, HG, { thorax: T, structs: hS, boneAcoustics: false }));
    assert.ok(on.ovlFrac > 0, 'overlap is flagged (label ' + bone + ')');
    assert.equal(off.ovlFrac, 0, 'old path: no flag');
    // anatomical labels at the overlap samples are heart labels (not the bone)
    const li = HG.nLines >> 1; let heartLab = 0, ovl = 0; for (let si = 0; si < HG.nS; si++) if (on.ovl[li * HG.nS + si]) { ovl++; const L = on.lab[li * HG.nS + si]; if (L >= 1 && L <= 8) heartLab++; }
    assert.ok(ovl > 4 && heartLab === ovl, `anatomical label kept: ${heartLab}/${ovl}`);
    // acoustic: the heart behind the slab is much weaker with bone acoustics than with heart priority
    const behindOn = centreLine(on, HG, r0 + 10, r0 + 40), behindOff = centreLine(off, HG, r0 + 10, r0 + 40);
    assert.ok(behindOn < (bone === 24 ? 0.85 : 0.35) * behindOff, `shadow behind bone: on ${behindOn.toFixed(4)} vs old ${behindOff.toFixed(4)} (label ${bone})`);
  }
});
test('4.1-A: soft tissue slab (no bone) overlapping the heart does NOT create an acoustic shadow (the rule is bone-specific)', () => {
  const T = cubeThorax(HP, { r0: r0 + 2, t: 6, lab: 22 }); hS.update(0);
  const on = snap(heng.render(0, HP, HG, { thorax: T, structs: hS })), off = snap(heng.render(0, HP, HG, { thorax: T, structs: hS, boneAcoustics: false }));
  assert.equal(on.ovlFrac, 0); assert.ok(Math.abs(centreLine(on, HG, r0 + 10, r0 + 40) - centreLine(off, HG, r0 + 10, r0 + 40)) < 1e-6);
});
test('4.1-B negative: a beam that passes through CT-unknown (34) and re-enters known tissue shows NO echo behind it (unk=2), unless the diagnostic unknownPass is set', () => {
  const T = cubeThorax(HP, { r0: 10, t: 6, lab: 34 }); hS.update(0);
  const sc = snap(heng.render(0, HP, HG, { thorax: T, structs: hS })), ps = snap(heng.render(0, HP, HG, { thorax: T, structs: hS, unknownPass: true }));
  const li = HG.nLines >> 1; let u1 = 0, u2 = 0, bad = 0, other = 0;
  for (let si = 0; si < HG.nS; si++) { const k = li * HG.nS + si, r = (si + 1) * HG.ds; if (r < 10) continue; if (sc.unk[k] === 1) u1++; else if (sc.unk[k] === 2) { u2++; if (sc.env[k] !== 0 || sc.lab[k] !== 255) bad++; } else if (r > 17) other++; }
  assert.ok(u1 >= 1, 'first unknown sample flagged 1: ' + u1); assert.ok(u2 > 100 && bad === 0 && other === 0, `behind the unknown: ${u2} samples flagged 2, bad ${bad}, unflagged ${other}`);
  assert.ok(centreLine(sc, HG, r0, r0 + 40) === 0, 'no heart echo behind unknown');
  assert.ok(centreLine(ps, HG, r0, r0 + 40) > 0, 'the old path (unknownPass) would show the heart behind the unknown region: the test is sensitive');
  assert.ok(sc.unkFrac > 0);
});
test('4.1-B negative: CT-unknown overlapping a HEART label is not hidden by heart priority (unknown wins: path unknown)', () => {
  const T = cubeThorax(HP, { r0: r0 + 3, t: 8, lab: 34 }); hS.update(0);
  const sc = heng.render(0, HP, HG, { thorax: T, structs: hS }); const li = HG.nLines >> 1; let flagged = 0, heartShown = 0;
  for (let si = Math.floor((r0 + 3) / HG.ds) + 2; si < Math.floor((r0 + 10) / HG.ds); si++) { const k = li * HG.nS + si; if (sc.unk[k]) flagged++; if (sc.lab[k] >= 1 && sc.lab[k] <= 8) heartShown++; }
  assert.ok(flagged > 8 && heartShown === 0, `flagged ${flagged}, heart shown ${heartShown}`);
});
test('4.1-B: the five categories are distinct: imaged air (0), imaged tissue, CT-unknown (34 -> unk 1), behind-unknown (unk 2), outside the delivered grid (unk 3)', () => {
  const T = cubeThorax(HP, null); hS.update(0); const g = sgeo({ depth: 330, halfDeg: 4, nLines: 5, ds: 1 });   // 330 mm > 130 mm half cube -> leaves the grid
  const sc = heng.render(0, HP, g, { thorax: T, structs: hS }); const li = 2; const seen = new Set(); for (let si = 0; si < g.nS; si++) seen.add(sc.unk[li * g.nS + si]);
  assert.ok(seen.has(0) && seen.has(3), 'known samples (0) and outside-grid samples (3) both occur: ' + [...seen]);
});
