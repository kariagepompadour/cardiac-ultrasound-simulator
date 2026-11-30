// Phase 5.1 negative / validity tests (synthetic, no browser): acoustic-path validity, FS correspondence, reason localisation.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sectorGeometry, ScanConverter } from '../app/js/engine.js';
import { SectorMap, diskWidths, dimensionValidity, MIN_LEN_MM, planeKind } from '../app/js/measure.js';
import { pathValidity, regionObservable, sampleState, fsCorrespondence, FSTOL, PATH, reason } from '../app/js/measure2.js';

const g = sectorGeometry({ depth: 160, halfDeg: 45, nLines: 192, ds: 0.6 }), conv = new ScanConverter(560, 470, g), map = new SectorMap(g, { x0: conv.x0, y0: conv.y0, scale: conv.scale });
const mkScan = () => ({ gain: new Float32Array(g.nLines * g.nS).fill(1), unk: new Uint8Array(g.nLines * g.nS) });
/** mark every sample of the sector inside the disc (cx, cy, r) with `fn(k)` */
const paint = (scan, cx, cy, rad, fn) => { for (let li = 0; li < g.nLines; li++) for (let si = 0; si < g.nS; si++) { const th = (-g.halfDeg + 2 * g.halfDeg * li / (g.nLines - 1)) * Math.PI / 180, r = (si + 1) * g.ds, x = r * Math.sin(th), y = r * Math.cos(th); if (Math.hypot(x - cx, y - cy) < rad) fn(li * g.nS + si); } };
const near = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m || ''} ${a} vs ${b}`);
const A = { x: -20, y: 60 }, B = { x: 20, y: 60 };

test('5.1-7a valid end points with an observable path between them: valid', () => { const v = pathValidity(map, mkScan(), [A, B]); assert.ok(v.ok, JSON.stringify(v.reasons)); });
test('5.1-7b valid end points but a CT-unknown region BETWEEN them: invalid (pathUnknown); end points alone would pass', () => {
  const sc = mkScan(); paint(sc, 0, 60, 6, (k) => { sc.unk[k] = 1; });
  assert.ok(pathValidity(map, sc, [A, A]).ok && pathValidity(map, sc, [B, B]).ok, 'both end points are observable');
  const v = pathValidity(map, sc, [A, B]); assert.ok(!v.ok); assert.ok(v.reasons.some((r) => r.code === 'pathUnknown'), JSON.stringify(v.reasons.map((r) => r.code))); assert.ok(v.counts.unknown > 10);
});
test('5.1-7c a strong acoustic shadow between valid end points: invalid (pathShadow); a soft-tissue baseline is not a shadow', () => {
  const sc = mkScan(); paint(sc, 0, 60, 6, (k) => { sc.gain[k] = 0.001; });
  const v = pathValidity(map, sc, [A, B]); assert.ok(!v.ok && v.reasons.some((r) => r.code === 'pathShadow'));
  assert.equal(sampleState(map, mkScan(), 0, 60), 0);
});
test('5.1-7d end point outside the delivery sector: invalid (pathOutside)', () => { const v = pathValidity(map, mkScan(), [A, { x: 150, y: 60 }]); assert.ok(!v.ok && v.reasons.some((r) => r.code === 'pathOutside')); });
test('5.1-7e a closed trace whose enclosed region is largely unobservable is rejected; a small unobservable patch (< tolerance) is accepted', () => {
  const poly = [{ x: -25, y: 40 }, { x: 25, y: 40 }, { x: 25, y: 100 }, { x: -25, y: 100 }];
  const bigBad = mkScan(); paint(bigBad, 0, 70, 30, (k) => { bigBad.unk[k] = 1; }); assert.ok(!regionObservable(map, bigBad, poly).ok);
  const small = mkScan(); paint(small, 0, 70, 4, (k) => { small.unk[k] = 1; }); assert.ok(regionObservable(map, small, poly).ok);
  assert.ok(PATH.regionFrac > 0 && PATH.regionFrac < 0.5);
});
test('5.1-7f boundary path vs region: a trace that is valid along its boundary but encloses an unknown region is still rejected for a volume', () => {
  const poly = [{ x: -25, y: 40 }, { x: 25, y: 40 }, { x: 25, y: 100 }, { x: -25, y: 100 }], sc = mkScan(); paint(sc, 0, 70, 18, (k) => { sc.unk[k] = 1; });
  assert.ok(pathValidity(map, sc, [...poly, poly[0]], { closed: true, what: 'trace' }).ok, 'boundary is observable'); assert.ok(!regionObservable(map, sc, poly).ok, 'the enclosed region is not');
});

// ---------------------------------------------------------------- FS correspondence (pure geometry)
const axis = [0, 0, 1]; const pose = (n, p = [0, 0, 0]) => ({ n, p });
const item = (o) => ({ pose: pose(o.n || [0, 1, 0], o.p), a3: o.a3 || [-20, 0, 40], b3: o.b3 || [20, 0, 40], level: o.level ?? 0.3, planeKind: o.pk || 'long', angleToPlaneDeg: o.ap ?? 0, res: { valid: true }, phaseIdx: 0 });
const axisAt = () => ({ d: axis, s: axis });
test('5.1-3a FS corresponding pair (same plane, level, direction): ok', () => assert.ok(fsCorrespondence(item({}), item({ level: 0.33 }), axisAt).ok));
test('5.1-3b different plane (probe re-aimed 25 deg between ED and ES): not corresponding', () => { const t = 25 * Math.PI / 180; const c = fsCorrespondence(item({}), item({ n: [Math.sin(t), Math.cos(t), 0] }), axisAt); assert.ok(!c.ok && c.reasons.some((r) => r.code === 'fsPlane')); });
test('5.1-3c different level along the LV axis (apical vs basal): not corresponding', () => { const c = fsCorrespondence(item({ level: 0.2 }), item({ level: 0.55 }), axisAt); assert.ok(!c.ok && c.reasons.some((r) => r.code === 'fsLevel')); });
test('5.1-3d measurement lines pointing in different directions: not corresponding', () => { const c = fsCorrespondence(item({}), item({ a3: [0, -20, 40], b3: [0, 20, 40] }), axisAt); assert.ok(!c.ok && c.reasons.some((r) => r.code === 'fsDir')); });
test('5.1-3e different plane kind (long-axis vs short-axis view): not corresponding', () => { const c = fsCorrespondence(item({}), item({ pk: 'short', ap: 85 }), axisAt); assert.ok(!c.ok && c.reasons.some((r) => r.code === 'fsKind')); });
test('5.1-3f an invalid single measurement cannot yield FS', () => { const bad = item({}); bad.res.valid = false; assert.ok(!fsCorrespondence(bad, item({}), axisAt).ok); });
test('5.1-3g tolerance values are the documented ones (changes must be deliberate)', () => assert.deepEqual(FSTOL, { planeOffsetMm: 5, planeNormalDeg: 10, levelFrac: 0.10, lineDeg: 20, kindDeg: 15 }));

test('5.1-13 reasons are localisable String objects carrying code and params', () => { const r = reason('x', { a: 1 }, 'hello'); assert.equal(String(r), 'hello'); assert.equal(r.code, 'x'); assert.deepEqual(r.params, { a: 1 }); });

// ---------------------------------------------------------------- Codex C7 findings (Phase 5 source) re-checked on the Phase 5.1 code
test('C7-1 diskWidths: a contour vertex lying exactly on a disk line is still crossed once (width correct)', () => {
  // rectangle-like contour (base at y=0, apex at y=60); vertices at y=3, 9, ... coincide with disk lines when N=20 (disk centres at 1.5+3k)
  const W = 20, trace = [{ x: -W, y: 0 }, { x: -W, y: 1.5 }, { x: -W, y: 4.5 }, { x: -W, y: 30 }, { x: -W / 2, y: 59 }, { x: 0, y: 60 }, { x: W / 2, y: 59 }, { x: W, y: 30 }, { x: W, y: 4.5 }, { x: W, y: 1.5 }, { x: W, y: 0 }].reverse();
  const r = diskWidths(trace, 20); assert.ok(r.ok, r.reason); near(r.widths[0], 2 * W, 1e-6, 'width at the vertex level'); near(r.widths[1], 2 * W, 1e-6, 'width at the next disk');
});
test('C7-1b diskWidths: every disk line passing through a vertex gives the same widths as the line shifted by 1e-9', () => {
  const mk = (e) => [{ x: -15, y: 0 }, { x: -15, y: 3 + e }, { x: -15, y: 30 }, { x: 0, y: 60 }, { x: 15, y: 30 }, { x: 15, y: 3 + e }, { x: 15, y: 0 }], a = diskWidths(mk(0), 20), b = diskWidths(mk(1e-9), 20); assert.ok(a.ok && b.ok); for (let i = 0; i < 20; i++) near(a.widths[i], b.widths[i], 1e-6, 'disk ' + i);
});
test('C7-2 dimensionValidity: two identical (or < 1 mm apart) points are not a measurement', () => {
  const pose = { p: [0, 0, 0], d: [0, 0, 1], e1: [1, 0, 0], n: [0, 1, 0] }, axis = [1, 0, 0];
  for (const [a, b] of [[[0, 0, 40], [0, 0, 40]], [[0, 0, 40], [0.3, 0, 40]]]) { const v = dimensionValidity(pose, axis, a, b); assert.equal(v.valid, false); assert.equal(v.reasons[0].code, 'zeroLen'); }
  assert.equal(dimensionValidity(pose, axis, [0, 0, 40], [MIN_LEN_MM + 0.5, 0, 40]).reasons.some((r) => r.code === 'zeroLen'), false);
});

// ---------------------------------------------------------------- additional review items (A1-A4)
import { endocardialEval } from '../app/js/measure2.js';
test('A1 FS: a parallel shift of the scan plane (same normal, 12 mm apart) is not a corresponding pair; 3 mm is', () => {
  const far = fsCorrespondence(item({}), item({ p: [0, 12, 0] }), axisAt); assert.ok(!far.ok && far.reasons.some((r) => r.code === 'fsPos'), JSON.stringify(far.reasons.map((r) => r.code))); near(far.dPlaneMm, 12, 1e-9);
  assert.ok(fsCorrespondence(item({}), item({ p: [0, 3, 0] }), axisAt).ok); assert.ok(fsCorrespondence(item({}), item({ p: [7, 0, 9] }), axisAt).ok, 'in-plane translation is not a plane shift');
});
test('A2 sampleState: no scan / no gain data / no sample index is UNDETERMINABLE (4), never observable', () => {
  assert.equal(sampleState(map, null, 0, 60), 4); assert.equal(sampleState(map, {}, 0, 60), 4); assert.equal(sampleState(map, { gain: new Float32Array(3) }, 0, 60), 4, 'sample index beyond the gain array');
  const sc = mkScan(); sc.gain[map.sampleIndex(0, 60).k] = NaN; assert.equal(sampleState(map, sc, 0, 60), 2, 'NaN gain is not observable'); assert.equal(sampleState(map, mkScan(), 0, 60), 0);
  const v = pathValidity(map, null, [A, B]); assert.ok(!v.ok && v.reasons.some((r) => r.code === 'pathUndet'));
});
test('A3 regionObservable distinguishes CT-unknown, shadow, outside sector, outside delivery grid; a small CT-unknown patch is valid only WITH a warning', () => {
  const poly = [{ x: -25, y: 40 }, { x: 25, y: 40 }, { x: 25, y: 100 }, { x: -25, y: 100 }];
  const small = mkScan(); paint(small, 0, 70, 4, (k) => { small.unk[k] = 1; }); const r = regionObservable(map, small, poly); assert.ok(r.ok && r.warns.length === 1 && r.counts.unk > 0, JSON.stringify(r.counts));
  const grid = mkScan(); paint(grid, 0, 70, 30, (k) => { grid.unk[k] = 3; }); const rg = regionObservable(map, grid, poly); assert.ok(!rg.ok && rg.counts.grid > 0 && rg.counts.unk === 0);
  const sh = mkScan(); paint(sh, 0, 70, 30, (k) => { sh.gain[k] = 0.001; }); const rs = regionObservable(map, sh, poly); assert.ok(!rs.ok && rs.counts.sh > 0 && rs.counts.unk === 0);
  const out = regionObservable(map, mkScan(), [{ x: 100, y: 60 }, { x: 140, y: 60 }, { x: 140, y: 100 }, { x: 100, y: 100 }]); assert.ok(!out.ok && out.counts.out > 0);
  assert.ok(!regionObservable(map, null, poly).ok, 'no scan data: not valid'); const clean = regionObservable(map, mkScan(), poly); assert.ok(clean.ok && clean.warns.length === 0);
});
test('A4 endocardialEval: distance to a circular cavity is unbiased by the 1 mm grid (|bias| < 0.15 mm for a dense trace 1-3 mm off) at any grid offset', () => {
  const R = 30, cx = 0, cy = 60, mk = (ox, oy) => ({ isCav: (x, y) => Math.hypot(x - cx - ox, y - cy - oy) < R, apical: () => true, bbox: { x0: -60, x1: 60, y0: 10, y1: 110 }, planeDist: () => 0, mid: { x: 0, y: 30 }, len3dMm: 60, axisAngleDeg: 0 });
  const circ = (r, n, ox, oy) => { const a = []; for (let i = 0; i <= n; i++) { const th = Math.PI * (0.1 + 0.8 * i / n) + Math.PI / 2; a.push({ x: cx + ox + r * Math.cos(th), y: cy + oy + r * Math.sin(th) }); } return a; };
  for (const d of [1, 2, 3]) for (const [ox, oy] of [[0, 0], [0.3, 0.2], [0.5, 0.5], [0.77, 0.13]]) { const e = endocardialEval(circ(R + d, 200, ox, oy), mk(ox, oy)); near(e.metrics.meanMm, d, 0.15, `d=${d} offset ${ox},${oy}`); }
  for (const d of [-1, -2]) { const e = endocardialEval(circ(R + d, 200, 0.3, 0.2), mk(0.3, 0.2)); near(e.metrics.meanMm, -d, 0.15, 'inside'); }
});
test('A4b endocardialEval: the sampling interval of the trace points (8 vs 200 points on the same circle) changes the mean by only the chord sagitta, not by the evaluation', () => {
  const R = 30, cx = 0, cy = 60, env = { isCav: (x, y) => Math.hypot(x - cx, y - cy) < R, apical: () => true, bbox: { x0: -60, x1: 60, y0: 10, y1: 110 }, planeDist: () => 0, mid: { x: 0, y: 30 }, len3dMm: 60, axisAngleDeg: 0 };
  const circ = (r, n) => { const a = []; for (let i = 0; i <= n; i++) { const th = Math.PI * (0.1 + 0.8 * i / n) + Math.PI / 2; a.push({ x: cx + r * Math.cos(th), y: cy + r * Math.sin(th) }); } return a; };
  const dense = endocardialEval(circ(32, 400), env).metrics.meanMm, sparse = endocardialEval(circ(32, 8), env).metrics.meanMm; assert.ok(sparse < dense && dense - sparse < 0.35, `${dense} ${sparse}`);   // 8 chords of a r=32 arc: mean sagitta <= 32*(1-cos(11deg))*2/3 ~ 0.4 mm
});
