// Colour Doppler (schematic LV flow) tests.  Reference numbers were produced by the independent Python reference
// preprocess/flow_model/c9c_reproduce.py (Codex C9c) from the same bundle; the model here is a JS re-implementation.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadBundle } from './tools/node_bundle.mjs';
import { DopplerModel, isOpenAt, wrapVelocity, dopplerColor, drawDoppler } from '../app/js/doppler.js';
import { sectorGeometry, makePose, v3, ScanConverter } from '../app/js/engine.js';

const flow = JSON.parse(fs.readFileSync(path.resolve('app/data/flow_model.json'), 'utf8'));
const { manifest, vol } = loadBundle();
// taper 0 = the C9c adopted candidate exactly (floor 500 mm^2 for the three sections nearest the annulus only)
const exact = new DopplerModel(vol, flow, { floorFlatBins: 3, floorTaperBins: 0 });

test('flow table is bound to this label bundle and has the documented shape', () => {
  assert.equal(flow.data_sha256, manifest.data_sha256);
  assert.equal(flow.n_phases, 30); assert.equal(flow.n_bins, 71);
  assert.ok(Math.abs(flow.sv_ml - 87.303) < 1e-3);
  assert.throws(() => new DopplerModel(vol, { ...flow, data_sha256: '0'.repeat(64) }), /data_sha256/);
  assert.throws(() => new DopplerModel(vol, { ...flow, n_phases: 29 }), /phases/);
});

test('valve gating follows the manifest events (MVO 43.33, MVC 0.83, AVO 4.83, AVC 38.33 % R-R)', () => {
  assert.equal(isOpenAt(0, 43.333, 0.833), true);           // phase 0 starts before MVC
  assert.equal(isOpenAt(3.33, 43.333, 0.833), false);        // p1
  assert.equal(isOpenAt(43.34, 43.333, 0.833), true);
  const mv = exact.mvOpen.map(Number).join(''), av = exact.avOpen.map(Number).join('');
  assert.equal(mv, '1' + '0'.repeat(12) + '1'.repeat(17));      // gate at the start of each phase interval: open before MVC (p0) and from MVO (p13)
  assert.equal(av, '00' + '1'.repeat(10) + '0'.repeat(18));     // AVO 4.83 % -> p2 ... AVC 38.33 % -> last open start p11
  for (let p = 0; p < 30; p++) assert.ok(!(exact.mvOpen[p] && exact.avOpen[p]));
});

test('velocities of the adopted candidate reproduce the independent Python reference (mean, label peak) at sample sections', () => {
  // [phase, bin, mean |v| over the (floored) section (cm/s), peak |v| inside the label (cm/s)]
  const ref = [[14, 0, 93.79455579, 117.25901083], [14, 1, 84.56368367, 100.62471959], [14, 2, 82.58579319, 99.04789520], [14, 3, 182.12289206, 227.06547800],
    [14, 10, 35.98812537, 44.44274101], [14, 40, 15.83030388, 18.58690339], [8, 0, 37.93333180, 49.05339443], [8, 5, 14.12747339, 17.26624017],
    [8, 30, 11.37100790, 13.34974926], [2, 2, 12.67965523, 14.92548611], [0, 1, 0, 0], [29, 2, 11.20331158, 13.45668201], [20, 3, 6.37809229, 8.12904925]];
  for (const [p, b, mean, peak] of ref) {
    const f = exact.field(p);
    assert.ok(Math.abs(f.meanAbs[b] - mean) < 1e-6 * Math.max(1, mean), `mean p${p} b${b}: ${f.meanAbs[b]} vs ${mean}`);
    // peak over the voxels of that section: recompute from the compact field
    let pk = 0; const { nx, ny, h } = vol, ax = exact.axis, bs = exact.base;
    for (let q = 0; q < f.n; q++) { const o = f.idx[q], i = o % nx, j = ((o / nx) | 0) % ny, k = (o / (nx * ny)) | 0;
      const s = (vol.ox + i * h - bs[0]) * ax[0] + (vol.oy + j * h - bs[1]) * ax[1] + (vol.oz + k * h - bs[2]) * ax[2];
      if (Math.floor(s / h) === b) pk = Math.max(pk, Math.abs(f.v[q])); }
    assert.ok(Math.abs(pk - peak) < 1e-4 * Math.max(1, peak), `peak p${p} b${b}: ${pk} vs ${peak}`);
  }
});

test('continuity: label flux + virtual-area flux equals the table flow in every open section and phase; closed valve => no velocity', () => {
  let worst = 0, checked = 0;
  for (let p = 0; p < 30; p++) {
    const f = exact.field(p), nb = flow.n_bins, flux = new Float64Array(nb), { nx, ny, h } = vol, ax = exact.axis, bs = exact.base;
    for (let q = 0; q < f.n; q++) { const o = f.idx[q], i = o % nx, j = ((o / nx) | 0) % ny, k = (o / (nx * ny)) | 0;
      const s = (vol.ox + i * h - bs[0]) * ax[0] + (vol.oy + j * h - bs[1]) * ax[1] + (vol.oz + k * h - bs[2]) * ax[2]; flux[Math.floor(s / h)] += f.v[q] * h * h * h / h / 100; }
    for (let b = 0; b < nb; b++) {
      const q = flow.q_mv[p][b] - flow.q_av[p][b], open = q >= 0 ? exact.mvOpen[p] : exact.avOpen[p];
      const qmean = q * 100 / (f.area[b] + f.virtual[b]), total = flux[b] + qmean * f.virtual[b] / 100;
      if (!open) { assert.equal(flux[b], 0); continue; }
      worst = Math.max(worst, Math.abs(total - q)); checked++;
    }
  }
  assert.ok(checked > 1000); assert.ok(worst < 1e-3, `max flux residual ${worst} mL/s`);
});

test('no velocity is drawn outside the LV labels; every field voxel is label 1 or 11', () => {
  for (const p of [3, 14, 22]) { const f = exact.field(p); for (let q = 0; q < f.n; q += 7) { const l = vol.data[p * vol.stride + f.idx[q]]; assert.ok(l === 1 || l === 11); } }
});

test('tapered floor (default) keeps near-annulus speeds within a plausible range and never raises speed', () => {
  const taper = new DopplerModel(vol, flow);                 // default: floor 500 mm^2 for bins 0-4, tapered to 0 over the next 8 bins
  let maxExact = 0, maxTaper = 0;
  for (let p = 0; p < 30; p++) for (const [a, m] of [[exact, 'e'], [taper, 't']]) { const x = a.field(p).peak; if (m === 'e') maxExact = Math.max(maxExact, x); else maxTaper = Math.max(maxTaper, x); }
  assert.ok(maxTaper <= maxExact + 1e-6, `${maxTaper} > ${maxExact}`);
  assert.ok(taper.floorAt(0) === 500 && taper.floorAt(4) === 500 && taper.floorAt(5) < 500 && taper.floorAt(12) > 0 && taper.floorAt(13) === 0);
  assert.ok(maxTaper < 145, `label peak ${maxTaper} cm/s`);       // exact C9c candidate: 251 cm/s 3-5 mm from the annulus
});

test('wrap / colour: Nyquist aliasing, baseline shift, BART, gain floor', () => {
  assert.equal(wrapVelocity(30, 50), 30); assert.equal(wrapVelocity(70, 50), -30); assert.equal(wrapVelocity(-70, 50), 30);
  assert.equal(wrapVelocity(30, 50, 25), 30);                        // inside [s-N, s+N) = [-25, 75): unchanged
  assert.equal(wrapVelocity(-30, 50, 25), 70);                       // below the shifted window: wraps up by 2N
  assert.ok(wrapVelocity(80, 50, 25) >= -25 && wrapVelocity(80, 50, 25) < 75);
  const red = dopplerColor(40, { nyquist: 60 }), blue = dopplerColor(-40, { nyquist: 60 });
  assert.ok(red[0] > red[2] && red[0] > blue[0]); assert.ok(blue[2] > blue[0]);
  assert.equal(dopplerColor(1.5, { nyquist: 60 }), null);                   // below the 2 cm/s floor
  assert.notEqual(dopplerColor(1.5, { nyquist: 60, gainDb: 6 }), null);     // +6 dB lifts it
  assert.equal(dopplerColor(1.5, { nyquist: 60, gainDb: -6 }), null);
  const al = dopplerColor(70, { nyquist: 60 });                              // 70 > Nyquist -> wraps to -50 -> blue (aliasing)
  assert.ok(al[2] > al[0]);
});

test('line-of-sight sign: from the apex diastolic inflow is toward the probe (red), systolic outflow away (blue); flipped probe flips the sign', () => {
  const g = sectorGeometry({ depth: 150, halfDeg: 30, nLines: 64, ds: 1.0 });
  const ax = exact.axis, apex = flow.axis.apex_ras_mm;
  const pose = makePose(v3.add(apex, v3.mul(ax, 10)), (() => { const t = Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]; return v3.cross(ax, t); })(), v3.mul(ax, -1));   // behind the apex, looking toward the base
  const dia = exact.scan(14, pose, g), sys = exact.scan(8, pose, g);
  const stat = (a) => { let pos = 0, neg = 0; for (const x of a) { if (x > 0) pos++; else if (x < 0) neg++; } return { pos, neg }; };
  const d = stat(dia), s = stat(sys);
  assert.ok(d.pos > 200 && d.neg === 0, JSON.stringify(d)); assert.ok(s.neg > 200 && s.pos === 0, JSON.stringify(s));
  const flip = makePose(v3.add(flow.axis.base_ras_mm, v3.mul(ax, -40)), pose.e1, ax);                                                                    // from the atrial side, looking toward the apex
  const d2 = stat(exact.scan(14, flip, g)); assert.ok(d2.neg > 200 && d2.pos === 0, JSON.stringify(d2));
});

test('drawDoppler paints colour only where velocity exists and keeps bright tissue pixels', () => {
  const g = sectorGeometry({ depth: 150, halfDeg: 30, nLines: 64, ds: 1.0 }), conv = new ScanConverter(200, 160, g);
  const los = new Float32Array(g.nLines * g.nS).fill(0); for (let i = 0; i < 50; i++) los[10 * g.nS + 60 + i] = 40;
  const out = new Uint8ClampedArray(200 * 160 * 4).fill(30); for (let i = 3; i < out.length; i += 4) out[i] = 255;
  const n = drawDoppler(conv, los, g, out, { nyquist: 60 }); assert.ok(n > 0);
  const bright = new Uint8ClampedArray(200 * 160 * 4).fill(200); assert.equal(drawDoppler(conv, los, g, bright, { nyquist: 60 }), 0);
  assert.equal(drawDoppler(conv, new Float32Array(g.nLines * g.nS), g, new Uint8ClampedArray(200 * 160 * 4), { nyquist: 60 }), 0);
});
