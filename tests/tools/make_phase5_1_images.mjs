// Phase 5.1 comparison images: correct vs wrong measurements (IVSd/LVPWd swap, Simpson trace shifted / inflated).  node tests/tools/make_phase5_1_images.mjs [outdir]
import fs from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT || '/home/claude/work/ref/Echosim/node_modules/playwright/index.mjs');
const OUT = process.argv[2] || 'docs/images/phase5_1'; fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1500, height: 1200 } }); p.setDefaultTimeout(20000);
await p.goto('http://127.0.0.1:8000/?no3d=1&lang=en&view=PLAX'); await p.waitForFunction(() => window.__sim?.ready, null, { timeout: 90000 }); await p.waitForTimeout(1500);
const shot = async (name) => { await p.evaluate(() => document.getElementById('cEcho').scrollIntoView({ block: 'center' })); await p.waitForTimeout(400); const el = p.locator('#stackEcho'); await el.screenshot({ path: `${OUT}/${name}.png` }); };
const msgs = {};
await p.click('#p5Modes button[data-tool="measure"]'); await p.click('#p5Ed'); await p.waitForTimeout(500);
const wall = (kind, t0, t1) => p.evaluate(([kind, t0, t1]) => { const S = window.__sim.S, P = S.p5, L = P.lockNow(), pose = L.pose, F = P.ventFrame(L.idx), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const v = (q) => [q[0] - pose.p[0], q[1] - pose.p[1], q[2] - pose.p[2]], c = (() => { const q = F.mitralC.map((x, i) => x + F.axis[i] * 0.3 * F.length), w = v(q); return { x: dot(w, pose.e1), y: dot(w, pose.d) }; })(), ax = dot(F.axis, pose.e1), ay = dot(F.axis, pose.d), an = Math.hypot(ax, ay), ux = -ay / an, uy = ax / an;
  P.state.items.length = 0; const it = P.addItem(kind, { x: c.x + ux * t0, y: c.y + uy * t0 }, { x: c.x + ux * t1, y: c.y + uy * t1 }); P.buildPanel(); S.dirty = true; return { valid: it.res.valid, mm: +it.res.valueMm.toFixed(1), why: it.res.reasons.map((r) => P.rtext(r, 'en')) }; }, [kind, t0, t1]);
msgs.ivsd_correct = await wall('IVSd', 23.25, 35.75); await shot('1_ivsd_on_septum_VALID');
msgs.ivsd_on_posterior = await wall('IVSd', -33.25, -26.75); await shot('2_ivsd_on_posterior_wall_INVALID');
msgs.lvpwd_correct = await wall('LVPWd', -33.25, -26.75); await shot('3_lvpwd_on_posterior_VALID');
msgs.lvpwd_on_septum = await wall('LVPWd', 23.25, 35.75); await shot('4_lvpwd_on_septum_INVALID');
// Simpson (A4C end-diastole, acoustic window)
await p.evaluate(() => window.__sim.setView('A4C')); await p.waitForTimeout(500); await p.waitForTimeout(300);
await p.click('#p5Modes button[data-tool="simpson"]'); await p.evaluate(() => { window.__sim.S.p5.state.slot = 0; window.__sim.S.p5.buildPanel(); }); await p.click('#p5Ed'); await p.waitForTimeout(500);
const trace = (name, fn) => p.evaluate(([fnSrc]) => { const S = window.__sim.S, P = S.p5, base = P.referenceTrace('model'), L = P.lockNow(); const cx = base.reduce((s, q) => s + q.x, 0) / base.length, cy = base.reduce((s, q) => s + q.y, 0) / base.length; const pts = new Function('pts', 'cx', 'cy', fnSrc)(base.map((q) => ({ x: q.x, y: q.y })), cx, cy);
  const snap = { pose: L.pose, phaseIdx: L.idx, g: { ...S.geom }, view: { x0: S.conv.x0, y0: S.conv.y0, scale: S.conv.scale }, viewKey: S.viewKey, kind: 'manual', pts, model: L.model }; const e = P.evalTrace(pts, snap, 0); snap.problems = e.errors; snap.warns = e.warns; snap.metrics = e.metrics; snap.runs = e.runs; P.state.traces.A4C_ED = snap; P.buildPanel(); S.dirty = true;
  return { errors: e.errors.map((r) => P.rtext(r, 'en')), meanMm: +e.metrics.meanMm.toFixed(2), p95Mm: +e.metrics.p95Mm.toFixed(2) }; }, [fn]);
msgs.simpson_ideal = await trace('ideal', 'return pts;'); await shot('5_simpson_trace_VALID');
msgs.simpson_shift = await trace('shift', 'return pts.map(q=>({x:q.x+9,y:q.y}));'); await shot('6_simpson_trace_shifted_9mm_INVALID');
msgs.simpson_big = await trace('big', 'return pts.map(q=>({x:cx+(q.x-cx)*1.3,y:cy+(q.y-cy)*1.3}));'); await shot('7_simpson_trace_inflated_30pct_INVALID');
msgs.simpson_part = await trace('part', 'return pts.slice(0, Math.round(pts.length*0.6));'); await shot('8_simpson_trace_partial_INVALID');
fs.writeFileSync(`${OUT}/messages.json`, JSON.stringify(msgs, null, 1)); console.log(JSON.stringify(msgs, null, 1).slice(0, 2500)); await b.close();
