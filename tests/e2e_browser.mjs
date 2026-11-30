// Browser E2E + measurements.  node tests/e2e_browser.mjs [outDir]   (server must run: python3 app/serve.py)
// Uses playwright from the Echosim checkout in this workspace; override PLAYWRIGHT with a path to playwright/index.mjs.
import fs from 'node:fs';
const PW = process.env.PLAYWRIGHT || '/home/claude/work/ref/Echosim/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const OUT = process.argv[2] || 'tests/_out'; fs.mkdirSync(OUT, { recursive: true });
const URL = process.env.URL || 'http://127.0.0.1:8000/';
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] });
const res = { checks: [], measured: {} }; const ok = (n, c, d = '') => { res.checks.push({ name: n, pass: !!c, detail: d }); console.log(c ? 'PASS' : 'FAIL', n, d); };
const p = await b.newPage({ viewport: { width: 1500, height: 1000 } });
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push(m.text()); });
await p.goto(URL + '?mode=both'); await p.waitForFunction(() => window.__sim?.ready, null, { timeout: 60000 }); await p.waitForTimeout(1500);

// standard-view buttons: 9 buttons, each switches view and reports status; screenshot each (echo + anatomy)
const keys = ['A4C', 'A2C', 'A3C', 'PLAX', 'PSAX_AV', 'PSAX_MV', 'PSAX_PM', 'PSAX_AP', 'SC4C', 'IVC_LONG', 'IVC_RA'];
ok('11 view buttons (thorax model on by default)', (await p.locator('#viewBtns button').count()) === 11);
for (let i = 0; i < 11; i++) {
  await p.locator('#viewBtns button').nth(i).click(); await p.waitForTimeout(500);
  const vk = await p.evaluate(() => window.__sim.S.viewKey); ok(`view button ${i + 1} -> ${keys[i]}`, vk === keys[i], vk);
  const st = await p.locator('#status').innerText(); ok(`status text for ${keys[i]}`, st.length > 10 && true, st.slice(0, 40));
  await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: `${OUT}/ui_${keys[i]}.png`, fullPage: true });
}
// ---- Phase 3: thorax composite model
{ const T = await p.evaluate(() => { const s = window.__sim; return { has: !!s.S.thorax, on: s.S.useThorax, prov: s.S.thorax?.manifest.provenance, gz: s.S.thorax?.info.gzBytes, raw: s.S.thorax?.info.rawBytes, ms: s.S.thorax?.info.totalMs }; });
  ok('thorax bundle loaded and on by default', T.has && T.on, JSON.stringify(T)); res.measured.thorax_load = T;
  { const b = await p.locator('#banner').innerText(); ok('banner names the real CT case and is not labelled placeholder (Phase 3.2 fix: the UI used to call every thorax "placeholder")', /s0999/.test(b) && !/placeholder|暫定/i.test(b) && /single patient|1人の実CT/i.test(b), b.slice(0, 160)); }
  ok('composite-model notice visible', /composite|合成|not .*CT|CT由来/i.test(await p.locator('#banner').innerText()), (await p.locator('#banner').innerText()).slice(0, 80));
  // every standard-view button puts the probe on the body surface, not inside it
  const TOL = 2.33;   // 0.5 mm snap offset + h*sqrt(3)/2 grid quantisation + 0.1 (same as preprocess/verify_probe_penetration.mjs)
  const sk = []; for (let i = 0; i < 11; i++) { await p.locator('#viewBtns button').nth(i).click(); await p.waitForTimeout(250); sk.push(await p.evaluate((TOL) => { const s = window.__sim, th = s.S.thorax, pose = s.curPose(); let ax = -1e9; for (const t of [0, 1, 2, 4, 6, 8]) ax = Math.max(ax, th.signedDepth([pose.p[0] - pose.d[0] * t, pose.p[1] - pose.d[1] * t, pose.p[2] - pose.d[2] * t])); const tip = th.signedDepth(pose.p); return { onSkin: !!(s.S.skin && s.S.skin.ok), tip: +tip.toFixed(2), axisPen: +ax.toFixed(2), inc: s.S.skin && s.S.skin.inc && +s.S.skin.inc.toFixed(1) }; }, TOL)); }
  ok('standard-view buttons put the probe on the skin (all 11): tip within -0.2..0.6 mm of the surface, probe axis never deeper than tolerance (signed distance)', sk.every(x => x.onSkin && x.tip > -0.2 && x.tip <= 0.6 && x.axisPen <= TOL && x.inc <= 55), JSON.stringify(sk.filter(x => !(x.onSkin && x.tip > -0.2 && x.tip <= 0.6 && x.axisPen <= TOL))));
  // sliding the probe keeps it on the skin; the depth slider is disabled while the thorax is on
  await p.locator('#viewBtns button').nth(0).click(); const inside = await p.evaluate((TOL) => { const s = window.__sim, th = s.S.thorax, bad = []; let n = 0, rejected = 0, maxAx = -9, maxTip = -9; for (const dx of [-40, -20, 0, 20, 40]) for (const dz of [-30, 0, 30]) for (const rot of [-20, 0, 20]) for (const tilt of [-15, 0, 15]) { s.setOff('dx', dx); s.setOff('dn', dz); s.setOff('rot', rot); s.setOff('tilt', tilt); const pz = s.curPose(); if (!(s.S.skin && s.S.skin.ok)) { rejected++; continue; } n++; let ax = -1e9; for (const t of [0, 1, 2, 4, 6, 8]) ax = Math.max(ax, th.signedDepth([pz.p[0] - pz.d[0] * t, pz.p[1] - pz.d[1] * t, pz.p[2] - pz.d[2] * t])); const tip = th.signedDepth(pz.p); maxAx = Math.max(maxAx, ax); maxTip = Math.max(maxTip, tip); if (ax > TOL || tip > 0.6 || tip < -0.2) bad.push({ dx, dz, rot, tilt, ax: +ax.toFixed(2), tip: +tip.toFixed(2) }); } s.setOff('dx', 0); s.setOff('dn', 0); s.setOff('rot', 0); s.setOff('tilt', 0); return { bad, n, rejected, maxAx: +maxAx.toFixed(2), maxTip: +maxTip.toFixed(2) }; }, TOL);
  ok('free sliding / rotating / tilting never pushes the probe into the body (signed distance; the old "air 2 mm behind" criterion is no longer used)', inside.bad.length === 0 && inside.n > 60, JSON.stringify(inside)); res.probe_sweep = inside;
  // snap failure: an offset that makes the beam miss the body is rejected and the last on-skin offsets are restored (no raw off-body pose)
  const rej = await p.evaluate(() => { const s = window.__sim; s.setOff('dx', 5); s.curPose(); const good = { ...s.S.off }; s.S.off.dx = 900; s.S.off.dn = 900; const pz = s.curPose(); return { rejected: !!(s.S.skin && s.S.skin.rejected), restored: Math.abs(s.S.off.dx - good.dx) < 1e-9 && Math.abs(s.S.off.dn - good.dn) < 1e-9, onBody: s.S.thorax.signedDepth(pz.p) > -1 }; });
  ok('body-surface snap failure: motion rejected, last good offsets restored, probe stays on the body', rej.rejected && rej.restored && rej.onBody, JSON.stringify(rej)); await p.evaluate(() => { window.__sim.setOff('dx', 0); window.__sim.setOff('dn', 0); });
  ok('depth-offset slider disabled with thorax on', await p.evaluate(() => document.getElementById('dd')?.disabled === true));
  await p.screenshot({ path: `${OUT}/ui_thorax_A4C.png`, fullPage: true });
  // 3D layer toggles (skipped under software GL where 3D is unavailable)
  const ly = await p.evaluate(() => { const r = document.getElementById('rowThorax'); return { n: r.querySelectorAll('input').length, v3: !!window.__sim.S.app.v3d?.ok }; });
  if (ly.v3) { for (const k of ['body', 'bone', 'lung', 'liver', 'vessel']) { const c = p.locator('#ly_' + k); if (await c.count()) { await c.uncheck(); await c.check(); } } ok('3D layer toggles operate', ly.n >= 5, JSON.stringify(ly)); }
  else ok('3D layer toggles: row hidden when 3D unavailable (no crash)', ly.n === 0 || ly.n >= 5, JSON.stringify(ly));
  // thorax off -> Phase 2 behaviour (9 views, probe free)
  await p.uncheck('#chkThorax'); await p.waitForTimeout(400); ok('thorax off restores the 9 heart-only views', (await p.locator('#viewBtns button').count()) === 9);
  await p.check('#chkThorax'); await p.waitForTimeout(400); ok('thorax back on -> 11 views', (await p.locator('#viewBtns button').count()) === 11);
  const q0 = await b.newPage({ viewport: { width: 1300, height: 900 } }); const qe = []; q0.on('pageerror', e => qe.push(e.message)); await q0.goto(URL + '?thorax=0&mode=both'); await q0.waitForFunction(() => window.__sim?.ready, null, { timeout: 60000 });
  ok('?thorax=0 boots as the heart-only app', (await q0.locator('#viewBtns button').count()) === 9 && qe.length === 0, qe.join('|')); await q0.close(); }
// echo / anatomy toggle
await p.click('#mAna'); await p.waitForTimeout(300); ok('anatomy mode hides echo', !(await p.locator('#stackEcho').isVisible()) && await p.locator('#stackAna').isVisible());
await p.click('#mEcho'); await p.waitForTimeout(300); ok('echo mode hides anatomy', await p.locator('#stackEcho').isVisible() && !(await p.locator('#stackAna').isVisible()));
// pause / resume
await p.click('#btnPlay'); const ph1 = await p.evaluate(() => window.__sim.S.clock.phase); await p.waitForTimeout(700);
const ph2 = await p.evaluate(() => window.__sim.S.clock.phase); ok('pause holds phase', ph1 === ph2, `${ph1}`);
await p.click('#btnPlay'); await p.waitForTimeout(700); const ph3 = await p.evaluate(() => window.__sim.S.clock.phase); ok('resume advances phase', ph3 !== ph2);
// heart-rate change keeps phase continuous
const before = await p.evaluate(() => { window.__sim.S.clock.playing = false; return window.__sim.S.clock.phase; });
await p.locator('#hr').fill('140'); await p.dispatchEvent('#hr', 'input'); const after = await p.evaluate(() => window.__sim.S.clock.phase);
ok('HR change keeps phase', Math.abs(before - after) < 1e-6, `${before} -> ${after} @${await p.evaluate(() => window.__sim.S.clock.hr)}bpm`);
// manual phase
await p.locator('#phase').fill('40'); await p.dispatchEvent('#phase', 'input'); ok('manual phase slider', Math.abs(await p.evaluate(() => window.__sim.S.clock.phase) - 0.4) < 1e-6);
// free scanning via keyboard + sliders
await p.click('#viewBtns button >> nth=0'); await p.waitForTimeout(300);
const pose0 = await p.evaluate(() => window.__sim.curPose().p.slice());
await p.keyboard.press('Shift+ArrowRight'); await p.keyboard.press('e'); await p.waitForTimeout(300);
const pose1 = await p.evaluate(() => ({ p: window.__sim.curPose().p.slice(), off: { ...window.__sim.S.off } }));
ok('keyboard slide + rotate move the probe', pose1.off.dx === 5 && pose1.off.rot === 5 && pose1.p.some((v, i) => Math.abs(v - pose0[i]) > 1), JSON.stringify(pose1.off));
await p.keyboard.press('r'); await p.waitForTimeout(200); ok('R resets pose', Object.values(await p.evaluate(() => window.__sim.S.off)).every(v => v === 0));
// labels on/off
await p.check('#chkLabels'); await p.waitForTimeout(400); await p.screenshot({ path: `${OUT}/ui_labels_on.png` }); await p.uncheck('#chkLabels');
// language
await p.selectOption('#lang', 'ja'); await p.waitForTimeout(300); ok('Japanese UI', /心エコー/.test(await p.locator('h1').innerText()));
await p.selectOption('#lang', 'en');
// error handling: server returns 404 for data
const p2 = await b.newPage(); await p2.route('**/labels4d.u8.gz', r => r.fulfill({ status: 404, body: 'x' })); await p2.goto(URL);
await p2.waitForFunction(() => window.__simError, null, { timeout: 20000 }).catch(() => {}); ok('data load error shown (404)', await p2.locator('#err').isVisible(), (await p2.locator('#err').innerText()).slice(0, 70));
await p2.close();
const p3 = await b.newPage(); await p3.route('**/labels4d.u8.gz', async r => { const resp = await r.fetch(); const buf = await resp.body(); await r.fulfill({ status: 200, body: buf.subarray(0, buf.length - 3000) }); }); await p3.goto(URL);
await p3.waitForFunction(() => window.__simError, null, { timeout: 20000 }).catch(() => {}); ok('corrupt data rejected', await p3.locator('#err').isVisible(), (await p3.locator('#err').innerText()).slice(0, 70)); await p3.close();


// ---- Phase 2 / 1.1 checks
{ const info = await p.evaluate(() => { const s = window.__sim; s.S.clock.setPhase(0.5); s.S.dirty = true; return { st: !!s.S.structs?.ok, n: s.S.structs?.surfaces?.length }; });
  ok('structures loaded (7 leaflet surfaces: AV, PV, MV ant/post, TV ant/post/sept)', info.st && info.n === 7, JSON.stringify(info));
  await p.check('#chkValves'); await p.uncheck('#chkValves'); await p.check('#chkValves'); ok('valve layer toggle works', await p.isChecked('#chkValves')); }
// 2D echo must keep working when WebGL2 is unavailable (init script forces getContext('webgl2') -> null) and with ?no3d=1
for (const mode of ['forced-null', 'no3d-param']) {
  const q = await b.newPage({ viewport: { width: 1300, height: 900 } }); const qerr = [];
  q.on('pageerror', e => qerr.push(e.message));
  if (mode === 'forced-null') await q.addInitScript(() => { const o = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return t === 'webgl2' || t === 'webgl' ? null : o.call(this, t, ...a); }; });
  await q.goto(URL + (mode === 'no3d-param' ? '?no3d=1' : '')); await q.waitForFunction(() => window.__sim?.ready, null, { timeout: 60000 }); await q.waitForTimeout(800);
  ok(`[${mode}] app boots, 3D reported unavailable`, !!(await q.evaluate(() => window.__no3d)) , String(await q.evaluate(() => window.__no3d)).slice(0, 60));
  ok(`[${mode}] nogl message shown`, await q.locator('#nogl').count() === 1);
  const h0 = await q.locator('h1').innerText(); await q.selectOption('#lang', 'ja'); await q.waitForTimeout(200); const h1 = await q.locator('h1').innerText(); await q.selectOption('#lang', 'en');
  ok(`[${mode}] language switching works`, h0 !== h1 && /心エコー/.test(h1), `${h0} / ${h1}`);
  const ph = await q.evaluate(async () => { const s = window.__sim; s.S.clock.playing = true; const a = s.S.clock.phase; await new Promise(r => setTimeout(r, 500)); return [a, s.S.clock.phase]; }); ok(`[${mode}] heart still beats`, ph[0] !== ph[1]);
  const px = await q.evaluate(() => { const c = document.getElementById('cEcho'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 60) n++; return n; }); ok(`[${mode}] echo image is rendered`, px > 2000, String(px));
  await q.locator('#viewBtns button').nth(3).click(); await q.keyboard.press('Shift+ArrowRight'); await q.waitForTimeout(300); ok(`[${mode}] probe controls work`, (await q.evaluate(() => window.__sim.S.off.dx)) === 5);
  ok(`[${mode}] no page errors`, qerr.length === 0, qerr.join('|').slice(0, 120)); await q.close();
}
// benchmark modal
await p.click('#btnBench'); await p.waitForTimeout(500); ok('benchmark button opens the benchmark dialog', await p.locator('#benchGo').count() === 1);
await p.click('#aboutClose'); await p.reload(); await p.waitForFunction(() => window.__sim?.ready, null, { timeout: 60000 }); await p.waitForTimeout(800);

// ---- measurements (headless Chrome with SOFTWARE GL: CPU-side echo times are meaningful, GPU/3D times are not)
const m = await p.evaluate(async () => {
  const s = window.__sim; s.S.clock.playing = true; s.S.clock.setHr(75); const out = {};
  for (const [name, low] of [['normal', false], ['light', true]]) {
    s.S.low = low; document.getElementById('chkLow').checked = low; document.getElementById('chkLow').dispatchEvent(new Event('change'));
    const t = []; for (let i = 0; i < 40; i++) { const a = performance.now(); s.renderFrame(); t.push(performance.now() - a); }
    t.sort((a, b) => a - b); out[name] = { median_ms_full_frame: t[20], p90_ms: t[36] };
    const e = []; for (let i = 0; i < 40; i++) { const a = performance.now(); s.engine.render(i % 30, s.curPose(), s.S.geom, { structs: s.S.structs }); e.push(performance.now() - a); } e.sort((a, b) => a - b); out[name].echo_engine_median_ms = e[20];
  }
  out.heap_mb = performance.memory ? performance.memory.usedJSHeapSize / 1e6 : null;
  out.load = s.loadInfo; return out;
});
res.measured = m; console.log(JSON.stringify(m, null, 1));
// probe responsiveness: input -> next rendered frame
const resp = await p.evaluate(async () => { const s = window.__sim, r = []; for (let i = 0; i < 20; i++) { const a = performance.now(); s.setOff('dx', (i % 2) * 6); await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res))); r.push(performance.now() - a); } r.sort((a, b) => a - b); return r[10]; });
res.measured.input_to_frame_median_ms = resp;
// cardiac-cycle time accuracy in the real page: measure wall-clock period of the rAF-driven clock
const per = await p.evaluate(async () => { const s = window.__sim; s.S.show3d = false; /* software-GL 3D makes frames >0.5 cycle apart at 120 bpm and aliases the phase fit; the clock test is about timing, not GL */ s.S.clock.playing = true; s.S.clock.setMode('percent'); s.S.clock.setHr(120); s.S.clock.setPhase(0.1);
  const T = [], P = []; await new Promise(res => { const t0 = performance.now(); const f = (now) => { T.push(now); P.push(s.S.clock.phase); if (now - t0 > 4000) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); });
  let u = 0, prev = P[0]; const U = P.map(v => { if (v < prev - 0.5) u += 1; prev = v; return v + u; });
  const n = T.length, mt = T.reduce((a, b) => a + b) / n, mu = U.reduce((a, b) => a + b) / n; let num = 0, den = 0; for (let i = 0; i < n; i++) { num += (T[i] - mt) * (U[i] - mu); den += (T[i] - mt) ** 2; }
  const slope = num / den; /* cycles per ms */ return { fitted_period_ms: 1 / slope, expected_ms: 500, frames: n, mean_frame_ms: (T[n - 1] - T[0]) / (n - 1) }; });
res.measured.cycle_period = per; ok('clock period within 2% of R-R at 120 bpm (fit over ~8 cycles of rAF samples)', Math.abs(per.fitted_period_ms - 500) < 10, JSON.stringify(per));
ok('no page errors', errs.length === 0, errs.join(' | ').slice(0, 200));
fs.writeFileSync(`${OUT}/e2e_results.json`, JSON.stringify(res, null, 1));
await b.close(); process.exit(res.checks.every(c => c.pass) ? 0 : 1);
