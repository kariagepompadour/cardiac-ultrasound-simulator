// Engine / clock / loader regression tests.   Run:  node --test tests/engine.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { loadBundle } from './tools/node_bundle.mjs';
import { PhaseClock, phaseIndex, makePose, applyOffsets, sectorGeometry, ScanEngine, validateManifest, Volume4D, v3 } from '../app/js/engine.js';
import { loadBundle as browserLoad, BundleLoadError } from '../app/js/loader.js';

const DATA = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../app/data');
const B = loadBundle();
const { manifest: M, vol } = B;
const view = (k) => { const v = M.views[k]; return makePose(v.p, v.e1, v.d); };

// ---------------- coordinate system / left-right
test('LV centroid is patient-Left (smaller RAS x) of RV; image left-right follows probe marker', () => {
  assert.ok(vol.centroid(0, 1)[0] < vol.centroid(0, 2)[0]);
  // A4C: pixel-space LV (positive lateral axis e1 = image right) must lie on +e1 side relative to RV
  const pose = view('A4C'); const l = v3.sub(vol.centroid(0, 1), pose.p), r = v3.sub(vol.centroid(0, 2), pose.p);
  assert.ok(v3.dot(l, pose.e1) > v3.dot(r, pose.e1), 'LV must be image-right of RV in A4C');
});

// ---------------- cardiac clock
test('clock percent mode: linear, wraps, 0..100% boundary', () => {
  const c = new PhaseClock({ hr: 60, mode: 'percent' });
  c.update(0.5); assert.ok(Math.abs(c.phase - 0.5) < 1e-9);
  c.update(0.49); assert.ok(Math.abs(c.phase - 0.99) < 1e-9);
  c.update(0.02); assert.ok(Math.abs(c.phase - 0.01) < 1e-9, 'wrap to start of next cycle');
  assert.equal(phaseIndex(0.999, 30), 0); assert.equal(phaseIndex(0.0, 30), 0); assert.equal(phaseIndex(0.5, 30), 15);
});
test('clock: period equals R-R at several heart rates (cycle-time accuracy)', () => {
  for (const mode of ['percent', 'physio']) for (const hr of [40, 60, 75, 100, 150]) {
    const c = new PhaseClock({ hr, mode }); const dt = 0.001; let t = 0, wraps = 0, prev = 0, tFirst = null;
    while (t < 2 * c.rr + 0.01) { c.update(dt); t += dt; if (c.phase < prev - 0.5) { wraps++; if (tFirst === null) tFirst = t; } prev = c.phase; }
    assert.equal(wraps, 2, `${mode} ${hr}`); assert.ok(Math.abs(tFirst - 60 / hr) < 2 * dt, `${mode} ${hr}: period ${tFirst} vs ${60 / hr}`);
  }
});
test('heart-rate change keeps the phase continuous', () => {
  for (const mode of ['percent', 'physio']) {
    const c = new PhaseClock({ hr: 75, mode }); c.setPhase(0.37); const before = c.phase;
    c.setHr(130); assert.ok(Math.abs(c.phase - before) < 1e-9); c.setHr(45); assert.ok(Math.abs(c.phase - before) < 1e-9);
  }
});
test('physio mode: end-systole stays at 40% at 75 bpm; systole shortens less than diastole at high HR', () => {
  const c = new PhaseClock({ hr: 75, mode: 'physio' }); assert.ok(Math.abs(c.fwd(c.tES()) - 0.40) < 1e-9);
  const sys75 = c.tES(0.8), dia75 = 0.8 - sys75, sys150 = c.tES(0.4), dia150 = 0.4 - sys150;
  assert.ok(sys150 / sys75 > 0.4 / 0.8 && dia150 / dia75 < 0.4 / 0.8);
});
test('pause / resume holds the phase exactly', () => {
  const c = new PhaseClock({ hr: 75 }); c.update(0.3); c.playing = false; const p = c.phase; c.update(5); assert.equal(c.phase, p);
  c.playing = true; c.update(0.1); assert.ok(c.phase > p);
});
test('manual phase set round-trips in both modes', () => {
  for (const mode of ['percent', 'physio']) { const c = new PhaseClock({ hr: 90, mode }); for (const p of [0, 0.1, 0.4, 0.77, 0.999]) { c.setPhase(p); assert.ok(Math.abs(c.phase - p) < 1e-9); } }
});

// ---------------- probe / free scanning
const G = sectorGeometry({ depth: 160, halfDeg: 45, nLines: 96, ds: 0.9 });
const diff = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; };
test('rendering is deterministic and non-trivial', () => {
  const e = new ScanEngine(vol), p = view('A4C');
  const a = Float32Array.from(e.render(0, p, G).env), b = Float32Array.from(e.render(0, p, G).env);
  assert.equal(diff(a, b), 0); assert.ok(a.some(v => v > 0.1));
});
test('free scanning: each probe degree of freedom changes the image; reset restores it exactly', () => {
  const e = new ScanEngine(vol), base = view('A4C'); const img0 = Float32Array.from(e.render(0, base, G).env);
  for (const k of ['dx', 'dn', 'dd', 'rot', 'tilt', 'fan']) {
    const o = { dx: 0, dn: 0, dd: 0, rot: 0, tilt: 0, fan: 0 }; o[k] = (k === 'rot' || k === 'tilt' || k === 'fan') ? 20 : 15;
    const im = Float32Array.from(e.render(0, applyOffsets(base, o), G).env); assert.ok(diff(img0, im) > 1e-3, k);
  }
  const again = Float32Array.from(e.render(0, applyOffsets(base, { dx: 0, dn: 0, dd: 0, rot: 0, tilt: 0, fan: 0 }), G).env);
  assert.equal(diff(img0, again), 0);
});
test('offset poses stay orthonormal', () => {
  const p = applyOffsets(view('PLAX'), { dx: 10, dn: -7, dd: 5, rot: 33, tilt: -12, fan: 9 });
  assert.ok(Math.abs(Math.hypot(...p.d) - 1) < 1e-6 && Math.abs(Math.hypot(...p.e1) - 1) < 1e-6);
  assert.ok(Math.abs(v3.dot(p.e1, p.d)) < 1e-6 && Math.abs(v3.dot(p.n, p.d)) < 1e-6 && Math.abs(v3.dot(p.n, p.e1)) < 1e-6);
});
test('beating changes the image (4D, not fixed pictures); end-diastole vs end-systole differ in LV size', () => {
  const e = new ScanEngine(vol), p = view('A3C');
  const a = Float32Array.from(e.render(0, p, G).env), b = Float32Array.from(e.render(12, p, G).env);
  assert.ok(diff(a, b) > 1e-3);
  const cnt = (ph) => { const lab = e.render(ph, p, G).lab; let n = 0; for (const l of lab) if (l === 1) n++; return n; };
  assert.ok(cnt(0) > 1.2 * cnt(12), 'LV cross-section area must shrink from ED to ES');
});
test('every phase of every view renders without throwing', () => {
  const e = new ScanEngine(vol); const g = sectorGeometry({ depth: 160, halfDeg: 45, nLines: 24, ds: 2 });
  for (const k of Object.keys(M.views)) for (let ph = 0; ph < vol.nphase; ph++) e.render(ph, view(k), g);
});

// ---------------- data-load error handling (browser loader with mocked fetch)
const realFetch = globalThis.fetch;
function mockFetch(over = {}) {
  globalThis.fetch = async (url) => {
    const name = String(url).split('/').pop();
    if (over[name] === 404) return { ok: false, status: 404 };
    if (over[name] === 'throw') throw new Error('network down');
    const buf = over[name] ?? fs.readFileSync(path.join(DATA, name));
    return { ok: true, status: 200, json: async () => JSON.parse(Buffer.from(buf).toString()), arrayBuffer: async () => { const b = Buffer.from(buf); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); } };
  };
}
test('loader: success path verifies size and sha256', async () => {
  mockFetch(); const r = await browserLoad('./data'); assert.equal(r.vol.nphase, 30); assert.equal(r.info.hashChecked, true);
});
test('loader: missing file, network error, corrupt manifest, truncated data, wrong hash all fail loudly', async () => {
  mockFetch({ 'manifest.json': 404 }); await assert.rejects(browserLoad('./data'), BundleLoadError);
  mockFetch({ 'labels4d.u8.gz': 404 }); await assert.rejects(browserLoad('./data'), /HTTP 404/);
  mockFetch({ 'labels4d.u8.gz': 'throw' }); await assert.rejects(browserLoad('./data'), BundleLoadError);
  mockFetch({ 'manifest.json': Buffer.from('{"format":"nope"}') }); await assert.rejects(browserLoad('./data'), /manifest/);
  const raw = zlib.gunzipSync(fs.readFileSync(path.join(DATA, 'labels4d.u8.gz')));
  mockFetch({ 'labels4d.u8.gz': zlib.gzipSync(raw.subarray(0, raw.length - 500)) }); await assert.rejects(browserLoad('./data'), /サイズ/);
  const bad = Buffer.from(raw); bad[bad.length >> 1] ^= 7;
  mockFetch({ 'labels4d.u8.gz': zlib.gzipSync(bad) }); await assert.rejects(browserLoad('./data'), /SHA-256/);
  globalThis.fetch = realFetch;
});
test('manifest validation rejects missing keys; Volume4D rejects wrong length', () => {
  assert.throws(() => validateManifest({ format: 'cardiac-4d-label-bundle' }));
  assert.throws(() => new Volume4D(M, new Uint8Array(10)));
});
