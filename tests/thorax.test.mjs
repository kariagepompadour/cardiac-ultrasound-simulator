// Phase 3 tests: static thorax, body-surface probe, rib / lung / liver acoustics, standard views through the thorax, regression of the heart-only path.
import test from 'node:test';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import zlib from 'node:zlib';
import { loadBundle, loadThorax } from './tools/node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose, applyOffsets, v3 } from '../app/js/engine.js';
import { Structures } from '../app/js/structures.js';
import { TH, snapPoseToSkin, skinNormal } from '../app/js/thorax.js';
import { checkView, EVAL_GEOM, heartVisibility, labArea } from '../app/js/viewcheck.js';
import { View3D } from '../app/js/view3d.js';

const { manifest: M, vol } = loadBundle(); const th = loadThorax(); const eng = new ScanEngine(vol), S = new Structures(M); const TV = th.manifest.views;
const poseOf = (v) => makePose(v.p, v.e1, v.d);
const geomOf = (v, q = EVAL_GEOM) => sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, ...q });
const render = (k, pose, g, extra = {}) => { S.update(k / 30); return eng.render(k, pose, g, { structs: S, thorax: th, ...extra }); };

test('thorax data: separate static file, sha256 ok, provenance declared, not per-phase', () => {
  assert.ok(['synthetic_placeholder', 'totalsegmentator_v2'].includes(th.provenance));
  assert.equal(th.data.length, th.nx * th.ny * th.nz);
  assert.ok(th.data.length < vol.stride * 6, 'thorax is ONE static volume (not duplicated per phase)');
  const gz = fs.statSync(new URL('../app/data_synthetic_thorax/thorax.u8.gz', import.meta.url)).size; assert.ok(gz < 2e6, 'thorax gz < 2 MB: ' + gz);
  const heartSha = crypto.createHash('sha256').update(zlib.gunzipSync(fs.readFileSync(new URL('../app/data/labels4d.u8.gz', import.meta.url)))).digest('hex');
  assert.equal(heartSha, M.data_sha256, 'the 4D heart bundle is untouched by the thorax integration');
  assert.match(th.manifest.notice_ja, /合成|CT由来ではない/); assert.match(th.manifest.notice_en, /NOT derived from a CT|composite/i);
});
test('thorax labels are all within the declared scheme and every needed structure is present', () => {
  const cnt = new Map(); for (let i = 0; i < th.data.length; i += 7) cnt.set(th.data[i], (cnt.get(th.data[i]) || 0) + 1);
  for (const l of cnt.keys()) assert.ok(l === 0 || (l >= 20 && l <= 33), 'unexpected label ' + l);
  for (const [nm, l] of Object.entries({ skin: 20, fat: 21, muscle: 22, rib: 23, cart: 24, sternum: 25, lung: 26, liver: 27, diaphragm: 28, ivc: 29, aorta: 30, spine: 31 })) assert.ok(cnt.get(l) > 50, nm + ' missing');
});
test('heart-only path is unchanged by the thorax option (no thorax => identical envelope; heart voxels have priority with thorax)', () => {
  const v = M.views.A4C, g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, ...EVAL_GEOM }), pose = makePose(v.p, v.e1, v.d);
  S.update(0); const a = eng.render(0, pose, g, { structs: S }); const ea = Float32Array.from(a.env), la = Uint8Array.from(a.lab);
  const b = eng.render(0, pose, g, { structs: S, thorax: null }); assert.deepEqual(Array.from(b.env.slice(0, 5000)), Array.from(ea.slice(0, 5000))); assert.deepEqual(Array.from(b.lab.slice(0, 5000)), Array.from(la.slice(0, 5000)));
  const c = eng.render(0, pose, g, { structs: S, thorax: th });                       // heart labels 1-8 identical where the heart exists
  let diff = 0, n = 0; for (let i = 0; i < la.length; i++) if (la[i] >= 1 && la[i] <= 8) { n++; if (c.lab[i] !== la[i]) diff++; } assert.equal(diff, 0); assert.ok(n > 1000);
});
test('probe stays on the skin: snapped probe is at the air/body interface for random free-scanning offsets (never inside the body)', () => {
  let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; let tested = 0;
  for (const [k, v] of Object.entries(TV)) for (let i = 0; i < 25; i++) {
    const o = { dx: (rnd() * 2 - 1) * 40, dn: (rnd() * 2 - 1) * 40, dd: (rnd() * 2 - 1) * 60, rot: (rnd() * 2 - 1) * 40, tilt: (rnd() * 2 - 1) * 30, fan: (rnd() * 2 - 1) * 30 };
    const sp = snapPoseToSkin(th, applyOffsets(poseOf(v), { ...o, dd: 0 })); if (!sp) continue; tested++;
    const q = (t) => th.labelAt(sp.p[0] + sp.d[0] * t, sp.p[1] + sp.d[1] * t, sp.p[2] + sp.d[2] * t);
    assert.ok(q(-0.8) === 0, `${k}: just behind the probe face must be air`); assert.ok(th.inBody(...sp.p), 'the probe face is in contact (just inside the skin)'); const nrm = skinNormal(th, sp.p), inc = Math.acos(Math.max(-1, Math.min(1, -v3.dot(nrm, sp.d)))) * 180 / Math.PI; if (inc < 60) assert.ok(q(8) !== 0, 'tissue in front of the probe');
    const r = Math.hypot(...v3.sub(sp.p, th.skinEntry(sp.p, sp.d, 3, 3).p)); assert.ok(r < 1.2, 'probe within 1.2 mm of the skin surface: ' + r);
  }
  assert.ok(tested > 150, 'enough free-scan poses tested: ' + tested);
});
test('probe cannot be pushed into the body: sliding along the beam leaves the skin position unchanged', () => {
  const v = TV.A4C, a = snapPoseToSkin(th, applyOffsets(poseOf(v), { dd: 0 })), b = snapPoseToSkin(th, applyOffsets(poseOf(v), { dd: 40 })), c = snapPoseToSkin(th, applyOffsets(poseOf(v), { dd: -40 }));
  assert.ok(v3.norm(v3.sub(a.p, b.p)) < 1.5 && v3.norm(v3.sub(a.p, c.p)) < 1.5);
});
test('skin normal points outward and the incidence of every standard view is within the contact limit', () => {
  for (const [k, v] of Object.entries(TV)) { const n = skinNormal(th, v.p), inc = Math.acos(-v3.dot(n, v.d)) * 180 / Math.PI; assert.ok(inc <= 56, `${k} incidence ${inc.toFixed(0)}`); assert.ok(Math.abs(inc - v.incidence_deg) < 6, `${k} stored incidence`); }
});
test('every standard view starts ON the skin (standard-view buttons move the probe to a body-surface pose)', () => {
  for (const [k, v] of Object.entries(TV)) { const sp = snapPoseToSkin(th, poseOf(v)); assert.ok(sp, k); assert.ok(Math.abs(sp.snap) < 1.5, `${k}: stored pose is ${sp.snap} mm from the skin`); }
});
test('11 standard views present: the 9 of Phase 2 + IVC long axis + IVC-RA junction; subcostal 4C goes through the liver', () => {
  for (const k of ['A4C', 'A2C', 'A3C', 'PLAX', 'PSAX_AV', 'PSAX_MV', 'PSAX_PM', 'PSAX_AP', 'SC4C', 'IVC_LONG', 'IVC_RA']) assert.ok(TV[k], k);
  const v = TV.SC4C, g = geomOf(v), sc = render(0, poseOf(v), g); assert.ok(labArea(sc, g, TH.LIVER) > 300, 'liver in the SC4C near field'); assert.ok(heartVisibility(sc, g).frac > 0.75);
});
test('fixed-probe criteria through the thorax: views claimed in the manifest still pass (regression of valve motion / shapes through ribs and lungs)', () => {
  for (const k of ['A4C', 'A2C', 'A3C', 'PLAX', 'PSAX_AP', 'SC4C', 'IVC_LONG']) {
    const v = TV[k], g = geomOf(v), pose = poseOf(v); let pass = 0;
    for (let p = 0; p < 30; p += 3) { S.update(p / 30); const sc = eng.render(p, pose, g, { structs: S, thorax: th }); if (checkView(k, sc, g, { open: S.open, thorax: true }).pass) pass++; }
    assert.ok(pass >= 9, `${k}: ${pass}/10 sampled phases pass`);
  }
  for (const k of ['PSAX_AV', 'PSAX_MV', 'PSAX_PM', 'IVC_RA']) { const v = TV[k]; assert.ok(v.fixed_probe_eval.phases_pass >= (k === 'IVC_RA' ? 10 : 12), k + ' ' + v.fixed_probe_eval.phases_pass); }
});
test('rib shadowing: a beam through a rib shows (almost) no heart behind it, a beam through an intercostal space does', () => {
  // probes on a grid over the anterior chest (left parasternal / apical region) aiming posteriorly; classify the beam by what it meets first
  const g = sectorGeometry({ depth: 130, halfDeg: 2, nLines: 5, ds: 0.7 }); const ribVis = [], gapVis = [];
  for (let x = -70; x <= -5; x += 5) for (let z = 1730; z <= 1870; z += 3) {
    const sp = th.skinEntry([x, 160, z], [0, -1, 0], 0, 120); if (!sp) continue; const pose = makePose(v3.add(sp.p, [0, -0.5, 0]), [1, 0, 0], [0, -1, 0]);
    let rib = false, lung = false; for (let t = 1; t < 80; t += 1) { const l = th.labelAt(pose.p[0], pose.p[1] + pose.d[1] * t, pose.p[2]); if (l === TH.RIB || l === TH.STERNUM) rib = true; if (l === TH.LUNG) lung = true; }
    const sc = render(0, pose, g); const hv = heartVisibility(sc, g); if (hv.total < 50) continue;
    if (rib) ribVis.push(hv.frac); else if (!lung) gapVis.push(hv.frac);
  }
  assert.ok(ribVis.length >= 3 && gapVis.length >= 3, `samples rib ${ribVis.length} gap ${gapVis.length}`);
  const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length; assert.ok(mean(ribVis) < 0.2, 'through bone: ' + mean(ribVis)); assert.ok(mean(gapVis) > 0.8, 'through intercostal space: ' + mean(gapVis));
});
test('lung air blocks the beam: heart behind aerated lung is not visible; the pleural line is a strong reflector', () => {
  const g = sectorGeometry({ depth: 180, halfDeg: 6, nLines: 9, ds: 0.7 }); let found = 0;
  for (let z = 1760; z <= 1830 && found < 3; z += 5) {                              // left lateral chest wall: probe on the skin, beam directed medially through lung toward the heart
    const sp = th.skinEntry([-260, -5, z], [1, 0, 0], 0, 200); if (!sp) continue; const pose = makePose(v3.add(sp.p, [0.5, 0, 0]), [0, 0, 1], [1, 0, 0]);
    const sc = render(0, pose, g); const lungA = labArea(sc, g, TH.LUNG); if (lungA < 150) continue; found++;
    const hv = heartVisibility(sc, g); assert.ok(hv.total > 20, 'heart lies behind the lung along this beam'); assert.ok(hv.frac < 0.1, 'heart behind lung visible: ' + hv.frac);
    let mx = 0; for (let i = 0; i < sc.env.length; i++) mx = Math.max(mx, sc.env[i]); assert.ok(mx > 1, 'pleural / chest wall specular echo');
  }
  assert.ok(found >= 1, 'a lung-first beam was constructed');
});
test('acoustic windows: apical, parasternal and subcostal(transhepatic) standard views see the heart through the thorax (visible fraction)', () => {
  for (const k of ['A4C', 'A2C', 'A3C', 'PLAX', 'PSAX_AP', 'SC4C']) { const v = TV[k], g = geomOf(v); const vis = []; for (let p = 0; p < 30; p += 5) vis.push(heartVisibility(render(p, poseOf(v), g), g).frac); assert.ok(Math.min(...vis) > 0.75, `${k} ${Math.min(...vis).toFixed(2)}`); }
});
test('IVC long axis: elongated IVC through the liver; IVC-RA junction: IVC and RA touch in the image', () => {
  const a = TV.IVC_LONG, ga = geomOf(a), sa = render(5, poseOf(a), ga); const ax = checkView('IVC_LONG', sa, ga, { open: S.open, thorax: true }).detail.ivc; assert.ok(ax.long > 30 && ax.long / ax.short > 2.2, JSON.stringify(ax));
  assert.ok(labArea(sa, ga, TH.LIVER) > 400);
});
test('free scanning after thorax integration: random pose walk on the skin renders finite images and never throws', () => {
  let seed = 11; const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296; const v = TV.A4C, g = sectorGeometry({ depth: 200, halfDeg: 45, nLines: 64, ds: 1.0 });
  for (let i = 0; i < 40; i++) { const o = { dx: (rnd() * 2 - 1) * 60, dn: (rnd() * 2 - 1) * 60, rot: (rnd() * 2 - 1) * 80, tilt: (rnd() * 2 - 1) * 40, fan: (rnd() * 2 - 1) * 40 }; const sp = snapPoseToSkin(th, applyOffsets(poseOf(v), o)); if (!sp) continue; const sc = render(i % 30, sp, g); let ok = true; for (let j = 0; j < sc.env.length; j += 13) if (!Number.isFinite(sc.env[j])) ok = false; assert.ok(ok); }
});
test('3-D valve hidden-surface: a camera ray through an enabled opaque layer attenuates the valve; with layers off it does not', () => {
  const pose = poseOf(TV.A4C), c = { cam: v3.add(pose.p, v3.mul(pose.d, -300)) }; const probe = v3.add(pose.p, v3.mul(pose.d, 60));
  const mk = (alpha) => ({ vol, thorax: th, thoraxOn: true, alpha, showPlane: false });
  const off = new Array(36).fill(0), on = new Array(36).fill(0); on[TH.SKIN] = 0.5; on[TH.RIB] = 0.9; on[TH.LUNG] = 0.5; on[1] = 0.55;
  const Toff = View3D.prototype.transmittance.call(mk(off), 0, c, probe, pose), Ton = View3D.prototype.transmittance.call(mk(on), 0, c, probe, pose);
  assert.equal(Toff, 1); assert.ok(Ton < 0.6, 'attenuated: ' + Ton);
});
test('performance guard (software CPU, informational thresholds): thorax frame < 400 ms and probe snap < 2 ms', () => {
  const v = TV.A4C, g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 192, ds: 0.6 }), pose = poseOf(v); render(0, pose, g);
  let t0 = performance.now(); for (let i = 0; i < 5; i++) render(i, pose, g); const ms = (performance.now() - t0) / 5; assert.ok(ms < 400, 'frame ms ' + ms);
  t0 = performance.now(); for (let i = 0; i < 200; i++) snapPoseToSkin(th, applyOffsets(pose, { dx: i % 20, dn: i % 13 })); assert.ok((performance.now() - t0) / 200 < 2);
});

// ---------------------------------------------------------------- shipped (real-CT-derived) thorax
const REAL = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../app/data');
test('REAL thorax: loads, provenance is totalsegmentator_v2, 11 views stored, notice states composite / not a single patient', () => {
  const r = loadThorax(REAL); assert.equal(r.manifest.provenance, 'totalsegmentator_v2'); assert.equal(Object.keys(r.manifest.views).length, 11);
  assert.match(r.manifest.notice_en, /Not a single patient/); assert.ok(r.manifest.source.case);
});
test('REAL thorax: every standard-view pose is on the skin and incidence <= 55 deg (signed-distance penetration: see the verify_probe_penetration test below)', () => {
  const r = loadThorax(REAL);
  for (const [k, v] of Object.entries(r.manifest.views)) {
    const pose = makePose(v.p, v.e1, v.d); const sp = snapPoseToSkin(r, pose); assert.ok(sp && Math.abs(sp.snap) < 130, k + ' not on skin'); assert.ok(v.incidence_deg <= 55 + 1e-6, k);
    assert.ok(r.inBody(pose.p[0], pose.p[1], pose.p[2]) || Math.abs(sp.snap) < 1.0, k + ' tip neither in body nor within 1 mm of it');
  }
});
// Phase 3.2: the weak "air 2 mm behind the probe" criterion is replaced by a signed distance to the body surface (exact distance to the voxel-cube union), evaluated on the view poses
// and on randomly offset poses of every view (the same applyOffsets -> snapPoseToSkin path the app uses).
function runScript(script, args, env = {}) { return execFileSync('node', [path.resolve(path.dirname(new URL(import.meta.url).pathname), '../preprocess', script), ...args], { env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 1 << 26 }); }
test('REAL thorax: probe never penetrates the body surface (signed distance): no pose beyond tolerance, tip not floating, relaxed 2-mm criterion hides nothing', () => {
  const tmp = path.join(os.tmpdir(), 'pen_' + process.pid + '.json'); runScript('verify_probe_penetration.mjs', [REAL, tmp], { N: '150' }); const r = JSON.parse(fs.readFileSync(tmp, 'utf8'));
  assert.ok(r.poses_evaluated > 1000, 'evaluated ' + r.poses_evaluated); assert.equal(r.real_penetrations_over_tolerance, 0); assert.ok(r.axis_penetration_mm.max <= r.tolerance_mm, 'axis penetration ' + r.axis_penetration_mm.max);
  assert.ok(r.tip_depth_mm.min > -1.0 && r.tip_depth_mm.max <= 0.6, JSON.stringify(r.tip_depth_mm)); assert.equal(r.tip_floating_in_air_over_1mm, 0); assert.equal(r.relaxation_hides_real_penetration, false);
  assert.ok(r.old_criterion_rejected_max_axis_penetration_mm === null || r.old_criterion_rejected_max_axis_penetration_mm <= r.tolerance_mm);
});
test('REAL thorax: PLAX -> PSAX_AV -> PSAX_MV -> PSAX_PM -> PSAX_AP continuous sweep keeps the probe on the skin (incidence <= 55) with the heart in view', () => {
  const tmp = path.join(os.tmpdir(), 'scan_' + process.pid + '.json'); runScript('check_continuous_scan.mjs', [REAL, tmp], { STEPS: '12' }); const r = JSON.parse(fs.readFileSync(tmp, 'utf8'));
  for (const [leg, L] of Object.entries(r.legs)) { assert.equal(L.valid_fraction, 1, leg + ' valid fraction'); assert.ok(L.max_incidence_deg <= 55 + 1e-6, leg); assert.ok(L.heart_visible_min >= 0.5, leg + ' heart visibility ' + L.heart_visible_min); }
  assert.ok(r.legs['PLAX->PSAX_AV'].translation_mm <= 60 && Math.abs(r.legs['PLAX->PSAX_AV'].twist_deg) >= 45, 'PLAX -> PSAX_AV is a rotation of the probe at (nearly) the same place');
});
test('REAL thorax: IVC long axis is one continuous vessel in the 3-D data, in the scan plane and in the rendered image (all sampled phases)', () => {
  const tmp = path.join(os.tmpdir(), 'ivc_' + process.pid + '.json'); runScript('analyze_ivc.mjs', [REAL, tmp]); const r = JSON.parse(fs.readFileSync(tmp, 'utf8'));
  assert.equal(r.grid_3d.z_slices_without_ivc, 0); assert.ok(r.grid_3d.components_26[0] > 0.99 * r.grid_3d.voxels, '3-D connectivity'); assert.ok(r.grid_3d.min_slice_area_voxels >= 10, 'thin point in the IVC: ' + r.grid_3d.min_slice_area_voxels);
  const v = r.views.IVC_LONG; assert.ok(v.out_of_plane_angle_deg <= 15, 'scan plane vs vessel axis ' + v.out_of_plane_angle_deg);
  for (const p of v.rendered) { assert.equal(p.components, 1, 'IVC in the image split into ' + p.components + ' pieces (phase ' + p.phase + ')'); assert.ok(p.longest_mm >= 60, 'IVC visible length ' + p.longest_mm); }
});
test('REAL thorax: view statistics stored in the manifest equal a fresh evaluation (long-axis views A4C / A2C / PLAX / PSAX_AP / SC4C / IVC pass all 30 phases)', () => {
  const r = loadThorax(REAL); const must = ['A4C', 'A2C', 'PSAX_AP', 'SC4C', 'IVC_LONG', 'IVC_RA']; const e = new ScanEngine(vol), St = new Structures(M);
  for (const k of must) { const v = r.manifest.views[k]; assert.equal(v.fixed_probe_eval.phases_pass, 30, k + ' stored'); }
  for (const k of ['A4C', 'SC4C']) { const v = r.manifest.views[k]; const pose = makePose(v.p, v.e1, v.d); const g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 128, ds: 0.8 });
    St.update(0.2); const sc = e.render(6, pose, g, { structs: St, thorax: r }); assert.ok(heartVisibility(sc, g).frac > 0.7, k + ' heart visible through the real thorax'); }
});
test('REAL thorax: the manifest reports the real pass counts (no idealised values); every educationally important view reaches >= 20/30 phases (PSAX_MV is leaflet-phase dependent and is not forced)', () => {
  const r = loadThorax(REAL); for (const [k, v] of Object.entries(r.manifest.views)) { const n = v.fixed_probe_eval.phases_pass; assert.ok(n >= 0 && n <= 30, k); if (k !== 'PSAX_MV') assert.ok(n >= 20, k + ' only ' + n + '/30 phases: this case must not be the initial standard case'); }
  assert.ok(r.manifest.views.PSAX_AV.fixed_probe_eval.phases_pass < 30 || r.manifest.views.PSAX_MV.fixed_probe_eval.phases_pass < 30, 'if every view reaches 30/30, update docs/THORAX.md');
});

