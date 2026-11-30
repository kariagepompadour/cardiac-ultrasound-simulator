// Phase 5 independent numeric tests: sector-based distances, calipers, wall/dimension validity, Simpson biplane, EF / FS, invalid input, ED/ES mix-ups, ECG vs mechanics.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ScanConverter, sectorGeometry, makePose, PhaseClock, v3 } from '../app/js/engine.js';
import { SectorMap, dist2, classifyPoint, polygonArea, selfIntersects, diskWidths, simpsonBiplane, simpsonSingle, fractionalShortening, ejectionFraction, traceProblems, planeKind, dimensionValidity, phaseRole, checkPhaseRole } from '../app/js/measure.js';
import { ecgTimes, ecgValue, valveEvents, lvVolumeCurve } from '../app/js/ecg.js';
import { loadBundle } from './tools/node_bundle.mjs';
import { Structures } from '../app/js/structures.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} ${a} vs ${b} (tol ${tol})`);
const mkMap = (depth, W = 560, H = 470, half = 45) => { const g = sectorGeometry({ depth, halfDeg: half, nLines: 192, ds: 0.6 }), conv = new ScanConverter(W, H, g); return { g, conv, map: new SectorMap(g, conv) }; };

// ---------------------------------------------------------------- distances
test('5-E known distance: two points 40 mm apart (sector coordinates) measure 40 mm; pixel round trip is exact', () => {
  const { map } = mkMap(160); const a = { x: -10, y: 50 }, b = { x: 20, y: 50 + Math.sqrt(40 * 40 - 900) };
  near(dist2(a, b), 40, 1e-9, 'sector distance');
  const pa = map.toPx(a.x, a.y), pb = map.toPx(b.x, b.y), a2 = map.toMm(pa.px, pa.py), b2 = map.toMm(pb.px, pb.py); near(dist2(a2, b2), 40, 1e-9, 'after pixel round trip');
});
test('5-E depth and zoom invariance: the same physical points give the same mm distance at depth 100/160/220 mm and on a 2x larger canvas', () => {
  const a = { x: -15, y: 45 }, b = { x: 18, y: 78 }, d0 = dist2(a, b);
  for (const [depth, W, H] of [[100, 560, 470], [160, 560, 470], [220, 560, 470], [160, 1120, 940], [160, 300, 250]]) {
    const { map } = mkMap(depth, W, H), pa = map.toPx(a.x, a.y), pb = map.toPx(b.x, b.y); near(dist2(map.toMm(pa.px, pa.py), map.toMm(pb.px, pb.py)), d0, 1e-9, `depth ${depth} canvas ${W}x${H}`);
    // the pixel distance is NOT the physical distance (it changes with depth/zoom): the code must not use it
    if (depth === 100) assert.ok(Math.abs(Math.hypot(pb.px - pa.px, pb.py - pa.py) - d0) > 1, 'pixel distance differs from mm distance (guards against a pixel-based implementation)');
  }
});
test('5-E the sector distance equals the 3-D distance of the corresponding points in the scan plane (any probe pose)', () => {
  const pose = makePose([12, -30, 140], v3.unit([0.3, 0.2, -0.93]), v3.unit([0.9, -0.1, 0.4])); const { map } = mkMap(180);
  const e1 = v3.unit(v3.sub(pose.e1, v3.mul(pose.d, v3.dot(pose.e1, pose.d)))); const p2 = makePose(pose.p, pose.d, e1);
  const a = { x: -12, y: 40 }, b = { x: 22, y: 95 }; near(v3.norm(v3.sub(map.to3D(p2, a.x, a.y), map.to3D(p2, b.x, b.y))), dist2(a, b), 1e-6);
});
test('5-E negative: points outside the image / sector / non-finite are classified, not measured', () => {
  const { map } = mkMap(160, 560, 470, 45);
  assert.equal(classifyPoint(map, null, { x: 0, y: 1 }), 'outside_sector');              // inside minR
  assert.equal(classifyPoint(map, null, { x: 0, y: 170 }), 'outside_sector');            // deeper than the sector
  assert.equal(classifyPoint(map, null, { x: 150, y: 50 }), 'outside_sector');           // outside the fan angle
  assert.equal(classifyPoint(map, null, { x: NaN, y: 50 }), 'outside_sector');
  assert.equal(classifyPoint(map, null, { x: 0, y: 80 }), 'ok');
});
test('5-E negative: a point whose acoustic path is unknown (scan.unk > 0, i.e. outside the CT range) is refused', () => {
  const { map, g } = mkMap(160); const unk = new Uint8Array(g.nLines * g.nS); const s = map.sampleIndex(0, 80); unk[s.k] = 1; for (let i = 0; i < 5; i++) unk[s.k + i] = 2;
  assert.equal(classifyPoint(map, { unk }, { x: 0, y: 80 }), 'unknown_region'); assert.equal(classifyPoint(map, { unk }, { x: 0, y: 40 }), 'ok');
});

// ---------------------------------------------------------------- volumes
const halfEllipse = (a, b, n = 80, cx = 0) => { const pts = []; for (let i = 0; i <= n; i++) { const t = Math.PI * i / n; pts.push({ x: cx + b * Math.cos(t), y: a * Math.sin(t) }); } return pts; };   // base on y=0, apex at y=a (contour from +b to -b)
test('5-E Simpson: hemi-prolate-spheroid (a=80, b=25): biplane method of disks equals 2/3*pi*a*b^2 within 1 %', () => {
  const V = (2 / 3) * Math.PI * 80 * 25 * 25 / 1000, r = simpsonBiplane(halfEllipse(80, 25), halfEllipse(80, 25)); assert.ok(r.ok);
  near(r.volumeMl, V, 0.01 * V, 'biplane'); near(simpsonSingle(halfEllipse(80, 25)).volumeMl, V, 0.01 * V, 'single plane');
});
test('5-E Simpson: elliptical cross-section (b1=22, b2=30, a=75): V = 2/3*pi*a*b1*b2 within 1 %; traces drawn at an arbitrary rotation / offset give the same volume', () => {
  const V = (2 / 3) * Math.PI * 75 * 22 * 30 / 1000, rot = (pts, th, dx, dy) => pts.map((p) => ({ x: dx + p.x * Math.cos(th) - p.y * Math.sin(th), y: dy + p.x * Math.sin(th) + p.y * Math.cos(th) }));
  const A = halfEllipse(75, 22), B = halfEllipse(75, 30); near(simpsonBiplane(A, B).volumeMl, V, 0.01 * V, 'axis aligned');
  near(simpsonBiplane(rot(A, 0.4, 30, 20), rot(B, -0.7, -10, 60)).volumeMl, V, 0.01 * V, 'rotated');
});
test('5-E Simpson: different long-axis lengths in the two views are reported (foreshortening); the longer axis is used for the disk height', () => {
  const r = simpsonBiplane(halfEllipse(80, 25), halfEllipse(60, 25)); assert.ok(r.ok); near(r.lenMismatchPct, 25, 0.5); near(r.lenA, 80, 0.05);
});
test('5-E EF and FS formulas, including invalid arguments (ES larger than ED, negative, zero)', () => {
  near(ejectionFraction(120, 50), 100 * 70 / 120, 1e-9); near(ejectionFraction(100, 0), 100, 1e-9); assert.ok(Number.isNaN(ejectionFraction(50, 120)), 'ESV > EDV (swapped)'); assert.ok(Number.isNaN(ejectionFraction(0, 0))); assert.ok(Number.isNaN(ejectionFraction(-5, 1)));
  near(fractionalShortening(50, 30), 40, 1e-9); assert.ok(Number.isNaN(fractionalShortening(30, 50)), 'LVIDs > LVIDd (swapped)'); assert.ok(Number.isNaN(fractionalShortening(0, 0)));
});
test('5-E invalid traces are rejected with a reason: too few points, self-crossing, tiny area, point outside the image, axis leaving the contour', () => {
  const { map } = mkMap(160, 560, 470, 45), shift = (p, y0) => p.map((q) => ({ x: q.x, y: q.y + y0 }));
  const good = shift(halfEllipse(70, 25), 30); assert.deepEqual(traceProblems(good, map, null), []);
  assert.ok(traceProblems(good.slice(0, 4), map, null).length > 0, 'too few');
  const bow = [{ x: -20, y: 40 }, { x: 20, y: 40 }, { x: -20, y: 100 }, { x: 20, y: 100 }, { x: -30, y: 70 }, { x: 30, y: 70 }]; assert.ok(selfIntersects(bow)); assert.ok(traceProblems(bow, map, null).some((s) => /crosses|axis/.test(s)));
  const tiny = shift(halfEllipse(8, 4), 30); assert.ok(traceProblems(tiny, map, null).some((s) => /small|shorter/.test(s)));
  const out = shift(halfEllipse(70, 25), 120); assert.ok(traceProblems(out, map, null).some((s) => /outside the image/.test(s)));
  const unk = new Uint8Array(map.g.nLines * map.g.nS); const s = map.sampleIndex(0, 100); for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) unk[s.k + i * map.g.nS + j] = 1; assert.ok(traceProblems(good, map, { unk }).some((x) => /unknown/.test(x)), 'unknown-region point');
  assert.equal(diskWidths(good.slice(0, 5)).ok, false);
});
test('5-E polygon area is exact for a known shape', () => { near(polygonArea([{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 20 }, { x: 0, y: 20 }]), 600, 1e-9); });

// ---------------------------------------------------------------- orientation / validity of wall-to-wall dimensions
test('5-B oblique planes and wrong line directions are NOT valid dimension measurements', () => {
  const axis = [0, 0, 1];                                                          // organ axis along z
  const longPose = makePose([0, 0, 0], [1, 0, 0], [0, 0, 1]);                      // beam x, lateral z: the axis lies IN the plane (long-axis view)
  assert.equal(planeKind(longPose, axis).kind, 'long');
  const a = [0, 0, 40], b = [30, 0, 40];                                           // line along the beam = perpendicular to the axis
  assert.equal(dimensionValidity(longPose, axis, a, b).valid, true);
  assert.equal(dimensionValidity(longPose, axis, [0, 0, 20], [0, 0, 60]).valid, false, 'line along the organ axis');
  assert.equal(dimensionValidity(longPose, axis, [0, 0, 20], [20, 0, 60]).valid, false, 'line 27° from the axis is not within 20° of perpendicular');
  const obl = makePose([0, 0, 0], [1, 0, 0], v3.unit([0, Math.sin(55 * Math.PI / 180), Math.cos(55 * Math.PI / 180)]));   // plane tilted 55° about the beam: axis makes ~55° with the plane
  assert.equal(planeKind(obl, axis).kind, 'oblique'); assert.equal(dimensionValidity(obl, axis, a, b).valid, false);
  const shortPose = makePose([0, 0, 0], [1, 0, 0], [0, 1, 0]);                      // plane ⟂ axis: short-axis view
  assert.equal(planeKind(shortPose, axis).kind, 'short'); assert.equal(dimensionValidity(shortPose, axis, [0, 0, 0], [30, 0, 0]).valid, true);
});

// ---------------------------------------------------------------- ED / ES mix-ups against the real LV volume curve
const { manifest: M, vol } = loadBundle(); const structs = new Structures(M);
test('5-D ED / ES roles come from the 4D model LV volume curve; swapping them is detected', () => {
  const lv = lvVolumeCurve(vol); assert.ok(lv.ml[lv.edPhase] > 1.8 * lv.ml[lv.esPhase], 'plausible stroke volume ratio');
  assert.equal(checkPhaseRole(lv.ml, lv.edPhase, 'ED').ok, true); assert.equal(checkPhaseRole(lv.ml, lv.esPhase, 'ES').ok, true);
  const bad1 = checkPhaseRole(lv.ml, lv.esPhase, 'ED'), bad2 = checkPhaseRole(lv.ml, lv.edPhase, 'ES'); assert.equal(bad1.ok, false); assert.match(String(bad1.reason), /swapped/); assert.equal(bad1.reason.code, "phaseRole"); assert.equal(bad2.ok, false); assert.match(String(bad2.reason), /swapped/);
  assert.equal(checkPhaseRole(lv.ml, Math.round(lv.ml.length * 0.6), 'ES').ok, false, 'mid-diastole is neither');
});

// ---------------------------------------------------------------- ECG vs mechanics
test('5-ECG key times: R wave = phase 0 of the data; QRS onset precedes the first mechanical event; T wave ends after aortic closure', () => {
  const ev = valveEvents(structs), lv = lvVolumeCurve(vol);
  for (const mode of ['percent', 'physio']) for (const hr of [50, 75, 120, 160]) {
    const ck = new PhaseClock({ hr, mode }), rr = ck.rr, tOf = (phi) => { const t = ck.inv(phi, rr); return t > rr * 0.6 ? t - rr : t; };   // seconds after R, wrapped to (-0.4rr, 0.6rr]
    const T = ecgTimes(rr, ck.inv(ev.aortic_close, rr), mode);
    const tAVO = ck.inv(ev.aortic_open, rr), tAVC = ck.inv(ev.aortic_close, rr), tMVO = ck.inv(ev.mitral_open, rr), tMVC = tOf(ev.mitral_close);
    assert.ok(T.qOn < tMVC, `${mode} ${hr}: QRS onset (${T.qOn.toFixed(3)}) precedes mitral closure (${tMVC.toFixed(3)})`);
    assert.ok(T.qOn < tAVO, `${mode} ${hr}: QRS onset precedes aortic opening`);
    assert.ok(tMVC < tAVO && tAVO < tAVC && tAVC < tMVO, `${mode} ${hr}: valve order MVC < AVO < AVC < MVO`);
    assert.ok(T.tEnd > tAVC && T.tEnd - tAVC < 0.06 * Math.max(1, T.k) + 1e-9, `${mode} ${hr}: T-wave end (${T.tEnd.toFixed(3)}) follows aortic closure (${tAVC.toFixed(3)}) by < 60 ms`);
    assert.ok(T.tPeak < tAVC && T.tPeak > T.sEnd, `${mode} ${hr}: T peak between the QRS and aortic closure`);
    assert.ok(T.tEnd < tMVO, `${mode} ${hr}: T wave is over before the mitral valve opens (isovolumic relaxation)`);
    // ventricular contraction onset: the first phase with decreasing LV volume follows the R wave
    assert.ok(lv.ml[1] < lv.ml[0] && lv.edPhase <= 1, 'LV volume is maximal at the R wave and starts to fall right after it');
  }
});
test('5-ECG heart-rate change: percent mode keeps every event at the same R-R fraction; physio mode keeps PR and QRS in ms and shortens QT with rate', () => {
  const ev = valveEvents(structs); const f = (hr, mode) => { const ck = new PhaseClock({ hr, mode }); return { ck, T: ecgTimes(ck.rr, ck.inv(ev.aortic_close, ck.rr), mode) }; };
  const a = f(60, 'percent'), b = f(120, 'percent'); near(a.T.tEnd / a.ck.rr, b.T.tEnd / b.ck.rr, 1e-9, 'T end fraction'); near(a.T.qOn / a.ck.rr, b.T.qOn / b.ck.rr, 1e-9);
  const c = f(60, 'physio'), d = f(120, 'physio'); assert.equal(c.T.prMs, d.T.prMs); near(c.T.qOn, d.T.qOn, 1e-9); assert.ok(d.T.qtMs < c.T.qtMs, 'QT shortens at 120 bpm'); assert.ok(d.T.tEnd < c.T.tEnd);
});
test('5-ECG R-R boundary: the waveform is exactly periodic and continuous across the boundary; one R peak per R-R; R amplitude = maximum', () => {
  for (const hr of [45, 75, 150]) { const ck = new PhaseClock({ hr, mode: 'physio' }), rr = ck.rr, T = ecgTimes(rr, ck.inv(0.3636, rr), 'physio');
    near(ecgValue(0.2, T), ecgValue(0.2 + rr, T), 1e-12, 'periodic'); near(ecgValue(rr - 1e-6, T), ecgValue(-1e-6, T), 1e-6, 'continuous across the boundary');
    let n = 0, prev = -9, prevUp = false, mx = -9, tmx = 0; const N = 4000; for (let i = 0; i <= N; i++) { const tt = rr * (i / N - 0.5), v = ecgValue(tt, T); if (v > mx) { mx = v; tmx = tt; } if (v > 0.6 && prev <= 0.6) n++; prev = v; }
    assert.equal(n, 1, `one QRS per R-R at ${hr} bpm`); assert.ok(Math.abs(tmx) < 0.01 * Math.max(1, rr / 0.8), 'maximum is the R peak at t = 0'); }
});
test('5-ECG paused / frame-drop synchrony: the cycle position comes from the clock only (no per-frame accumulation), so dropped frames never desynchronise it', () => {
  const a = new PhaseClock({ hr: 75, mode: 'physio' }), b = new PhaseClock({ hr: 75, mode: 'physio' }); a.setPhase(0.1); b.setPhase(0.1);
  for (let i = 0; i < 50; i++) a.update(0.02); b.update(1.0); near(a.phase, b.phase, 1e-9, '50 small steps = one big step (1 s)');
  const p = new PhaseClock({ hr: 75, mode: 'physio' }); p.setPhase(0.37); p.playing = false; const ph0 = p.phase; p.update(5); near(p.phase, ph0, 0, 'stopped clock does not advance');
  const c = new PhaseClock({ hr: 75, mode: 'percent' }); c.setPhase(0.5); c.setHr(150); near(c.phase, 0.5, 1e-9, 'changing HR keeps the current cycle position');
});

// ---------------------------------------------------------------- M-mode from the live engine
import { MMode } from '../app/js/mmode.js';
import { ScanEngine, phaseIndex } from '../app/js/engine.js';
import { loadThorax } from './tools/node_bundle.mjs';
import path from 'node:path';
const th = loadThorax(path.resolve('app/data')), V = th.manifest.views.PLAX, pose = makePose(V.p, V.e1, V.d), g = sectorGeometry({ depth: V.depth_mm, halfDeg: V.half_deg, nLines: 192, ds: 0.6 });
test('5-M an M-mode column equals the corresponding line of the full B-mode render of the SAME pose / phase / scene (it is generated, not stored)', () => {
  const clock = new PhaseClock({ hr: 75, mode: 'percent' }), mm = new MMode(vol, new ScanEngine(vol).spk), li = 100, ang = g.th[li] * 180 / Math.PI;
  const S2 = new Structures(M); mm.ensure(pose, g, ang, clock, { thorax: th, speckle: true, bg: true, structs: S2 }, 60); while (!mm.complete) mm.step(20);
  const eng = new ScanEngine(vol, mm.engine.spk); let worst = 0;
  for (const j of [0, 7, 19, 33, 47, 59]) { const phi = clock.fwd((j + 0.5) / 60 * clock.rr), idx = phaseIndex(phi, vol.nphase); S2.update(phi); const sc = eng.render(idx, pose, g, { thorax: th, structs: S2, speckle: true, bg: true });
    for (let si = 0; si < g.nS; si++) worst = Math.max(worst, Math.abs(sc.env[li * g.nS + si] - mm.env[j * g.nS + si])); }
  assert.ok(worst < 1e-4, 'max |B-mode - M-mode| = ' + worst);
});
test('5-M the M-mode is rebuilt when the probe pose, the line angle or the heart rate changes (different key), not otherwise', () => {
  const clock = new PhaseClock({ hr: 75, mode: 'percent' }), mm = new MMode(vol, new ScanEngine(vol).spk), o = { thorax: th, speckle: true, bg: true, structs: null };
  assert.equal(mm.ensure(pose, g, 0, clock, o, 30), true); assert.equal(mm.ensure(pose, g, 0, clock, o, 30), false);
  assert.equal(mm.ensure(pose, g, 5, clock, o, 30), true, 'line angle'); clock.setHr(90); assert.equal(mm.ensure(pose, g, 5, clock, o, 30), true, 'heart rate');
  const p2 = makePose([V.p[0] + 3, V.p[1], V.p[2]], V.e1, V.d); assert.equal(mm.ensure(p2, g, 5, clock, o, 30), true, 'probe moved');
});
test('5-M the time axis is the clock (not the frame rate): column phases follow clock.fwd(t) for the current R-R; one full beat spans exactly R-R', () => {
  for (const [hr, mode] of [[60, 'percent'], [120, 'percent'], [60, 'physio'], [120, 'physio']]) { const clock = new PhaseClock({ hr, mode }), mm = new MMode(vol, new ScanEngine(vol).spk); mm.ensure(pose, g, 0, clock, { thorax: th, speckle: false, bg: false, structs: null }, 40);
    near(mm.rr, 60 / hr, 1e-12); const ph = (j) => clock.fwd((j + 0.5) / 40 * mm.rr); assert.ok(ph(0) < ph(20) && ph(20) < ph(39), 'monotone'); assert.ok(ph(39) > 0.9 && ph(0) < 0.05, 'one beat covers the whole cycle'); }
  const a = new PhaseClock({ hr: 60, mode: 'percent' }), b = new PhaseClock({ hr: 120, mode: 'percent' }); near(a.fwd(0.5 * a.rr), b.fwd(0.5 * b.rr), 1e-12, 'percent mode: same cycle fraction at any rate');
  const c = new PhaseClock({ hr: 60, mode: 'physio' }), d = new PhaseClock({ hr: 120, mode: 'physio' }); assert.ok(Math.abs(c.fwd(0.5 * c.rr) - d.fwd(0.5 * d.rr)) < 0.2);
});
test('5-M the cavity moves: along a PLAX line through the LV the LV-cavity extent changes by > 8 mm over the cycle (a real M-mode, not a static picture)', () => {
  const clock = new PhaseClock({ hr: 75, mode: 'percent' }), mm = new MMode(vol, new ScanEngine(vol).spk), S2 = new Structures(M); mm.ensure(pose, g, 0, clock, { thorax: th, speckle: false, bg: false, structs: S2 }, 30); while (!mm.complete) mm.step(30);
  const ext = []; for (let j = 0; j < 30; j++) { let n = 0; for (let si = 0; si < mm.nS; si++) if (mm.lab[j * mm.nS + si] === 1) n++; ext.push(n * g.ds); }
  assert.ok(Math.max(...ext) - Math.min(...ext) > 8, 'LV extent along the line ranged ' + Math.min(...ext).toFixed(1) + '-' + Math.max(...ext).toFixed(1) + ' mm');
});
