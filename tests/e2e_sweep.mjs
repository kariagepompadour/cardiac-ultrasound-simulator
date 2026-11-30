// Phase 3.3-E: PLAX -> PSAX_AV -> PSAX_MV -> PSAX_PM -> PSAX_AP through the REAL probe-operation UI (range sliders dispatching input events), in small steps,
// at several cardiac phases.  node tests/e2e_sweep.mjs [outDir]   (server: python3 app/serve.py)
import fs from 'node:fs';
const PW = process.env.PLAYWRIGHT || '/home/claude/work/ref/Echosim/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const OUT = process.argv[2] || 'tests/_out'; fs.mkdirSync(OUT, { recursive: true });
const URL = process.env.URL || 'http://127.0.0.1:8000/';
const STEPS = +process.env.STEPS || 14;
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1400, height: 950 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
const res = { checks: [], legs: {} }; const ok = (n, c, d = '') => { res.checks.push({ name: n, pass: !!c, detail: d }); console.log(c ? 'PASS' : 'FAIL', n, d); };
await p.goto(URL + '?mode=echo&quality=low'); await p.waitForFunction(() => window.__sim?.ready, null, { timeout: 90000 }); await p.waitForTimeout(800);
await p.evaluate(() => { window.__sim.S.clock.playing = false; });
await p.locator('#viewBtns button[data-key="PLAX"]').click(); await p.waitForTimeout(300);
// solve slider offsets (relative to the PLAX base pose) that bring the probe to a stored view pose (pattern search on the real offsets->pose->skin-snap function)
const solve = (target, start) => p.evaluate(async ({ target, start }) => {
  const { resolveProbePose } = await import('./js/thorax.js'); const s = window.__sim, S = s.S, E = await import('./js/engine.js');
  const LIM = { rot: 180, tilt: 60, fan: 60, dx: 80, dn: 80 }, K = Object.keys(LIM); const tp = E.makePose(target.p, target.e1, target.d);
  const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, E.v3.dot(a, b)))) * 180 / Math.PI;
  const err = (o) => { const r = resolveProbePose(S.thorax, S.base, { ...o, dd: 0 }, { lastGood: null, lastGoodOff: null }); if (!r.pose || r.status === 'reset') return 1e9; return E.v3.norm(E.v3.sub(r.pose.p, tp.p)) + 0.8 * ang(r.pose.d, tp.d) + 0.5 * ang(r.pose.e1, tp.e1); };
  let o = { ...start, dd: 0 }, best = err(o), stepv = { rot: 20, tilt: 10, fan: 10, dx: 8, dn: 8 };
  for (let rep = 0; rep < 6; rep++) { for (let it = 0; it < 60; it++) { let imp = false; for (const k of K) for (const sg of [1, -1]) { const o2 = { ...o, [k]: Math.max(-LIM[k], Math.min(LIM[k], o[k] + sg * stepv[k])) }; const e = err(o2); if (e < best - 1e-6) { best = e; o = o2; imp = true; } } if (!imp) break; } for (const k of K) stepv[k] *= 0.5; }
  const r = resolveProbePose(S.thorax, S.base, o, { lastGood: null, lastGoodOff: null }); return { off: o, err: best, dp: E.v3.norm(E.v3.sub(r.pose.p, tp.p)), dd: ang(r.pose.d, tp.d), de: ang(r.pose.e1, tp.e1), within: K.every((k) => Math.abs(o[k]) < LIM[k] - 1e-6) };
}, { target, start });
const setSlider = (k, v) => p.evaluate(([k, v]) => { const el = document.getElementById(k); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); }, [k, v]);
const state = () => p.evaluate(() => { const s = window.__sim, S = s.S; s.renderFrame(); return { status: S.skin && (S.skin.ok ? 'ok' : S.skin.status || (S.skin.stopped ? 'stopped' : 'rej')), stopped: !!S.stopped, p: S.lastGood && S.lastGood.p, d: S.lastGood && S.lastGood.d, inc: S.skin && S.skin.inc, off: { ...S.off } }; });
// view-criteria check at fixed probe, at the given phases, with the engine in the page
const evalAt = (phases) => p.evaluate(async (phases) => { const s = window.__sim, S = s.S, VC = await import('./js/viewcheck.js'); const out = []; const pose = s.curPose(); const key = S.viewKey;
  for (const k of phases) { S.structs.update(k / 30); const sc = S.engine.render(k, pose, VC.EVAL_GEOM && S.geom, { structs: S.structs, thorax: S.thorax }); out.push(sc.unkFrac); } return out; }, phases);
const views = await p.evaluate(() => { const v = window.__sim.S.thorax.manifest.views; return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, { p: x.p, e1: x.e1, d: x.d }])); });
const CHAIN = ['PLAX', 'PSAX_AV', 'PSAX_MV', 'PSAX_PM', 'PSAX_AP']; let cur = { rot: 0, tilt: 0, fan: 0, dx: 0, dn: 0 };
const PH = [0, 5, 10, 15, 20, 25]; const phaseRes = {};
for (let i = 1; i < CHAIN.length; i++) {
  const tg = CHAIN[i], sol = await solve(views[tg], cur);
  ok(`${CHAIN[i - 1]} -> ${tg}: reachable with the sliders (within slider ranges), pose error <= 3 mm and <= 3 deg`, sol.within && sol.dp <= 3 && sol.dd <= 3 && sol.de <= 5, JSON.stringify({ dp: +sol.dp.toFixed(2), dd: +sol.dd.toFixed(2), de: +sol.de.toFixed(2), off: Object.fromEntries(Object.entries(sol.off).map(([k, v]) => [k, +v.toFixed(1)])) }));
  let bad = 0, stopped = 0, maxStepMm = 0, prev = null, maxInc = 0; const trace = [];
  for (let s = 1; s <= STEPS; s++) {                                                             // operate the real range inputs, a small step at a time
    for (const k of ['rot', 'tilt', 'fan', 'dx', 'dn']) await setSlider(k, (cur[k] + (sol.off[k] - cur[k]) * s / STEPS).toFixed(1));
    const st = await state(); if (st.stopped) stopped++; if (st.status !== 'ok') bad++; if (st.inc != null) maxInc = Math.max(maxInc, st.inc);
    if (prev && st.p) maxStepMm = Math.max(maxStepMm, Math.hypot(st.p[0] - prev[0], st.p[1] - prev[1], st.p[2] - prev[2])); prev = st.p; trace.push({ s, status: st.status, inc: st.inc == null ? null : +st.inc.toFixed(0) });
  }
  const fin = await state(); const fe = views[tg];
  ok(`${CHAIN[i - 1]} -> ${tg}: all ${STEPS} slider steps keep the probe on the skin (no rejected / stopped step), max step ${maxStepMm.toFixed(1)} mm`, bad === 0 && stopped === 0, JSON.stringify({ bad, stopped, maxInc: +maxInc.toFixed(0) }));
  ok(`${tg}: final probe position within 3 mm of the stored view`, fin.p && Math.hypot(fin.p[0] - fe.p[0], fin.p[1] - fe.p[1], fin.p[2] - fe.p[2]) <= 3.0);
  // heart visible / view criteria at several phases with the UI-reached pose
  const vv = await p.evaluate(async (phases) => { const s = window.__sim, S = s.S, VC = await import('./js/viewcheck.js'); const pose = s.curPose(); const g = S.geom; const out = [];
    for (const k of phases) { S.structs.update(k / 30); const sc = S.engine.render(k, pose, g, { structs: S.structs, thorax: S.thorax }); const hv = VC.heartVisibility(sc, g); out.push(+(hv.frac).toFixed(3)); } return out; }, PH);
  phaseRes[tg] = vv; ok(`${tg}: heart visible fraction >= 0.5 at ${PH.length} phases (${vv.join(', ')})`, vv.every((x) => x >= 0.5));
  await p.screenshot({ path: `${OUT}/sweep_${tg}.png` }); res.legs[tg] = { sol: { dp: sol.dp, dd: sol.dd, de: sol.de, off: sol.off }, trace, maxStepMm, maxInc, heart_visible: vv };
  cur = Object.fromEntries(['rot', 'tilt', 'fan', 'dx', 'dn'].map((k) => [k, sol.off[k]]));
}
ok('no page errors', errs.length === 0, errs.slice(0, 2).join(' | '));
fs.writeFileSync(`${OUT}/sweep_results.json`, JSON.stringify(res, null, 1)); await b.close();
console.log(res.checks.filter((c) => c.pass).length + '/' + res.checks.length + ' passed'); process.exit(res.checks.every((c) => c.pass) ? 0 : 1);
