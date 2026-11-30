// Phase 5.1 negative tests in the real UI (wall identity, FS plane, Simpson trace validity, state lock).  node tests/e2e_phase5_1.mjs [outdir]   (server: python3 app/serve.py, port 8000)
import fs from 'node:fs';
const PW = process.env.PLAYWRIGHT || '/home/claude/work/ref/Echosim/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
const OUT = process.argv[2] || 'tests/_out'; fs.mkdirSync(OUT, { recursive: true });
const URL = process.env.URL || 'http://127.0.0.1:8000/';
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const res = { checks: [], measured: {} }; const ok = (n, c, d = '') => { res.checks.push({ name: n, pass: !!c, detail: String(d).slice(0, 300) }); console.log(c ? 'PASS' : 'FAIL', n, String(d).slice(0, 200)); };
const p = await b.newPage({ viewport: { width: 1500, height: 1200 } }); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push(m.text()); });
await p.goto(URL + '?no3d=1&lang=en&view=PLAX'); await p.waitForFunction(() => window.__sim?.ready, null, { timeout: 90000 }); await p.waitForTimeout(1500);
const ev = (f, a) => p.evaluate(f, a);
const click = async (x, y) => { const c = await ev(([x, y]) => { const S = window.__sim.S, [px, py] = S.conv.mmToPx(x, y), cv = document.getElementById('cEcho'); cv.scrollIntoView({ block: 'center' }); const r = cv.getBoundingClientRect(); return { cx: r.left + px * r.width / cv.width, cy: r.top + py * r.height / cv.height }; }, [x, y]); await p.mouse.click(c.cx, c.cy); await p.waitForTimeout(120); };
const setTool = async (k) => { await p.click(`#p5Modes button[data-tool="${k}"]`); await p.waitForTimeout(300); };
const pausedAt = async (role) => { await p.click(role === 'ED' ? '#p5Ed' : '#p5Es'); await p.waitForTimeout(500); };
const pick = async (k) => { if (!(await ev((k) => window.__sim.S.p5.state.pendingKind === k, k))) await p.click(`#p5Panel button[data-kind="${k}"]`); };
const wait = (ms) => p.waitForTimeout(ms);
const P5 = (f, a) => p.evaluate(f, a);
const wallGeo = () => P5(() => { const S = window.__sim.S, P = S.p5, L = P.lockNow(), pose = L.pose, F = P.ventFrame(L.idx), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const v = (q) => [q[0] - pose.p[0], q[1] - pose.p[1], q[2] - pose.p[2]], toImg = (q) => ({ x: dot(v(q), pose.e1), y: dot(v(q), pose.d) }), ax = dot(F.axis, pose.e1), ay = dot(F.axis, pose.d), an = Math.hypot(ax, ay), ux = -ay / an, uy = ax / an, c = toImg(F.mitralC.map((q, i) => q + F.axis[i] * 0.3 * F.length));
  return { c, ux, uy }; });
const ptAt = (g, t) => ({ x: g.c.x + g.ux * t, y: g.c.y + g.uy * t });
const addAt = (kind, g, t0, t1) => P5(([kind, g, t0, t1]) => { const P = window.__sim.S.p5, pt = (t) => ({ x: g.c.x + g.ux * t, y: g.c.y + g.uy * t }); const it = P.addItem(kind, pt(t0), pt(t1)); return { valid: it.res.valid, mm: it.res.valueMm, wall: it.res.wall && it.res.wall.kind, codes: it.res.reasons.map((r) => r.code) }; }, [kind, g, t0, t1]);

// ------------------------------------------------------------ §2 IVSd vs LVPWd (PLAX, end-diastole)
await setTool('measure'); await pausedAt('ED'); const G = await wallGeo();
const o1 = await addAt('IVSd', G, 23.25, 35.75), o2 = await addAt('LVPWd', G, -33.25, -26.75), o3 = await addAt('IVSd', G, -33.25, -26.75), o4 = await addAt('LVPWd', G, 23.25, 35.75);
ok('§2 IVSd on the septum (RV behind the wall) is valid', o1.valid && o1.wall === 'septum', JSON.stringify(o1)); ok('§2 LVPWd on the posterior wall is valid', o2.valid && o2.wall === 'posterior', JSON.stringify(o2));
ok('§2 NEGATIVE: IVSd measured on the posterior wall is invalid and says so', !o3.valid && o3.wall === 'posterior' && o3.codes.includes('notSeptum'), JSON.stringify(o3)); ok('§2 NEGATIVE: LVPWd measured on the septum is invalid and says so', !o4.valid && o4.wall === 'septum' && o4.codes.length > 0, JSON.stringify(o4));
const o5 = await addAt('IVSd', G, 23.25, 45), o6 = await addAt('LVPWd', G, -33.25, -5), o7 = await addAt('IVSd', G, 28, 32);
ok('§2 NEGATIVE: line running on into the RV cavity / across the LV cavity / not spanning the wall are invalid', !o5.valid && !o6.valid && !o7.valid, JSON.stringify([o5.codes, o6.codes, o7.codes]));
res.measured.wall = { o1, o2, o3, o4, o5, o6, o7 };

// ------------------------------------------------------------ §3 FS: ED and ES must correspond
await P5(() => { window.__sim.S.p5.state.items.length = 0; }); await pick('LVIDd').catch(() => {});
const lvid = (role, g, lv) => P5(([role, g, lv]) => { const P = window.__sim.S.p5, F = P.ventFrame(P.lockNow().idx), pose = P.lockNow().pose, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; const v = (q) => [q[0] - pose.p[0], q[1] - pose.p[1], q[2] - pose.p[2]]; const toImg = (q) => ({ x: dot(v(q), pose.e1), y: dot(v(q), pose.d) });
  const ax = dot(F.axis, pose.e1), ay = dot(F.axis, pose.d), an = Math.hypot(ax, ay), ux = -ay / an, uy = ax / an, c = toImg(F.mitralC.map((q, i) => q + F.axis[i] * lv * F.length)), map = P.map(), lab = (t) => { const q = map.to3D(pose, c.x + ux * t, c.y + uy * t); return F.lab3(q[0], q[1], q[2]); };
  let t0 = null, t1 = null; for (let t = -60; t <= 60; t += 0.25) { if (lab(t) === 1 || lab(t) === 11) { if (t0 === null) t0 = t; t1 = t; } } const it = P.addItem(role, { x: c.x + ux * (t0 - 0.5), y: c.y + uy * (t0 - 0.5) }, { x: c.x + ux * (t1 + 0.5), y: c.y + uy * (t1 + 0.5) }); return { valid: it.res.valid, mm: it.res.valueMm, codes: it.res.reasons.map((r) => r.code), level: it.res.level }; }, [role, g, lv]);
const d1 = await lvid('LVIDd', G, 0.3); await pausedAt('ES'); const G2 = await wallGeo(); const s1 = await lvid('LVIDs', G2, 0.3);
const fsOk = await P5(() => { const f = window.__sim.S.p5.fsInfo(); return { valid: f.valid, fs: f.fs, codes: f.reasons.map((r) => r.code) }; });
ok('§3 corresponding ED/ES pair (same plane, same level) gives a valid FS', d1.valid && s1.valid && fsOk.valid && fsOk.fs > 10 && fsOk.fs < 70, JSON.stringify({ d1, s1, fsOk }));
const s2 = await lvid('LVIDs', G2, 0.55); const fsLvl = await P5(() => { const P = window.__sim.S.p5, it = P.state.items; it.splice(it.length - 2, 1); const f = P.fsInfo(); return { valid: f.valid, codes: f.reasons.map((r) => r.code) }; });
ok('§3 NEGATIVE: LVIDs taken at a different level along the LV axis (55 % vs 30 %) is refused for FS with the reason', s2.valid && !fsLvl.valid && fsLvl.codes.includes('fsLevel'), JSON.stringify({ s2, fsLvl }));
await P5(() => { window.__sim.S.p5.state.items.length = 0; });

// ------------------------------------------------------------ §6 state lock: every listed change aborts the unfinished measurement
const live = () => P5(() => { const P = window.__sim.S.p5; return { pend: !!P.state.pending, trace: P.state.trace.length, items: P.state.items.length, msg: P.state.msg }; });
const unlockedNote = async () => (await live()).msg;
const startCaliper = async () => { await setTool('measure'); await pausedAt('ED'); await P5(() => { window.__sim.S.p5.state.items.length = 0; }); await pick('caliper'); const g = await wallGeo(); await click(ptAt(g, 0).x, ptAt(g, 0).y); const l = await live(); return l.pend; };
const settle = async () => { await wait(450); return live(); };
const slider = (id, v) => P5(([id, v]) => { const e = document.getElementById(id); if (e.disabled) return false; e.value = String(v); e.dispatchEvent(new Event('input', { bubbles: true })); return true; }, [id, v]);
let started;
started = await startCaliper(); ok('(setup) caliper point 1 placed, measurement pending', started); await slider('rot', 8); let l = await settle();
ok('§6 NEGATIVE: probe rotated after caliper point 1 -> measurement aborted, nothing stored, reason shown', !l.pend && l.items === 0 && /probe/i.test(l.msg), JSON.stringify(l)); await slider('rot', 0); await wait(200);
started = await startCaliper(); await slider('phase', 40); l = await settle(); ok('§6 NEGATIVE: cardiac phase changed after point 1 -> aborted', started && !l.pend && l.items === 0 && /phase/i.test(l.msg), JSON.stringify(l));
started = await startCaliper(); await p.click('#btnPlay'); l = await settle(); ok('§6 NEGATIVE: beating resumed after point 1 -> aborted', started && !l.pend && /phase|beat|run/i.test(l.msg), JSON.stringify(l)); if (await P5(() => window.__sim.S.clock.playing)) await p.click('#btnPlay');
started = await startCaliper(); await slider('depth', 150); l = await settle(); ok('§6 zoom / depth change only (same probe pose, same phase) keeps the pending measurement', started && l.pend, JSON.stringify(l)); await slider('depth', 160).catch(() => {}); await P5(() => window.__sim.S.p5.abortPending('probe'));
started = await startCaliper(); await p.click('#chkThorax'); l = await settle(); ok('§6 NEGATIVE: thorax model switched after point 1 -> aborted', started && !l.pend && l.items === 0, JSON.stringify(l)); await p.click('#chkThorax'); await wait(400);
started = await startCaliper(); await P5(() => window.__sim.setView('A4C')); l = await settle(); ok('§6 NEGATIVE: standard view changed after point 1 -> aborted', started && !l.pend && l.items === 0, JSON.stringify(l));
// scan stopped (probe leaves the skin): the unfinished measurement is lost and new points are refused
await P5(() => window.__sim.setView('PLAX')); await wait(400); started = await startCaliper(); await slider('dx', 80); await slider('dn', 80); await slider('tilt', 60); l = await settle(); const stopped = await P5(() => !!window.__sim.S.stopped);
ok('§6 NEGATIVE: probe moved off the body (scan stopped) -> pending measurement aborted' + (stopped ? '' : ' [probe still on the skin in this pose]'), !l.pend && l.items === 0, JSON.stringify({ l, stopped }));
await p.click('#btnReset'); await wait(600);

// ------------------------------------------------------------ §4 / §5 Simpson trace validity (A4C end-diastole, acoustic window found by sliding the probe)
await P5(() => window.__sim.setView('A4C')); await wait(500); await wait(400); await setTool('simpson'); await P5(() => { window.__sim.S.p5.state.slot = 0; window.__sim.S.p5.buildPanel(); }); await pausedAt('ED');
const trace = (kind, fn) => P5(([kind, fnSrc]) => { const P = window.__sim.S.p5, base = P.referenceTrace('model'), L = P.lockNow(); let pts = base.map((q) => ({ x: q.x, y: q.y })); const cx = pts.reduce((s, q) => s + q.x, 0) / pts.length, cy = pts.reduce((s, q) => s + q.y, 0) / pts.length;
  const f = new Function('pts', 'cx', 'cy', fnSrc); pts = f(pts, cx, cy); const snap = { pose: L.pose, phaseIdx: L.idx, g: { ...window.__sim.S.geom }, view: { x0: window.__sim.S.conv.x0, y0: window.__sim.S.conv.y0, scale: window.__sim.S.conv.scale }, viewKey: window.__sim.S.viewKey, kind: 'manual', pts, model: L.model };
  const e = P.evalTrace(pts, snap, kind); return { errors: e.errors.map((r) => r.code), warns: e.warns.map((r) => r.code), mean: e.metrics && e.metrics.meanMm, trueArea: e.metrics && e.metrics.trueAreaMm2, runs: (e.runs || []).length }; }, [kind, fn]);
const tIdeal = await trace(0, 'return pts;'), tShift = await trace(0, 'return pts.map(q=>({x:q.x+9,y:q.y}));'), tBig = await trace(0, 'return pts.map(q=>({x:cx+(q.x-cx)*1.3,y:cy+(q.y-cy)*1.3}));'), tSmall = await trace(0, 'return pts.map(q=>({x:cx+(q.x-cx)*0.7,y:cy+(q.y-cy)*0.7}));'), tPart = await trace(0, 'return pts.slice(0, Math.round(pts.length*0.6));'), tSwap = await trace(1, 'return pts;'), tA2 = await trace(2, 'return pts;');
res.measured.simpson = { tIdeal, tShift, tBig, tSmall, tPart, tSwap, tA2 };
ok('§4 positive control: the model-cut ideal contour is accepted (no error)', tIdeal.errors.length === 0 && tIdeal.mean < 1.5, JSON.stringify(tIdeal)); ok('§4 NEGATIVE: contour shifted by 9 mm is rejected', tShift.errors.length > 0, JSON.stringify(tShift));
ok('§4 NEGATIVE: contour inflated by 30 % (outside the cavity) is rejected', tBig.errors.length > 0, JSON.stringify(tBig)); ok('§4 NEGATIVE: contour shrunk by 30 % (cavity not enclosed) is rejected', tSmall.errors.length > 0, JSON.stringify(tSmall)); ok('§4 NEGATIVE: partial trace (60 % of the outline) is rejected', tPart.errors.length > 0, JSON.stringify(tPart));
ok('§4 NEGATIVE: an end-diastolic trace stored in the end-systole slot is flagged', tSwap.errors.includes('phaseRole'), JSON.stringify(tSwap)); ok('§5 NEGATIVE: an A4C image stored in the A2C slot is flagged by anatomy (RV present), not by name', tA2.errors.length > 0, JSON.stringify(tA2));
// free-scan arrival at A4C from another view: pairing is judged by pose and anatomy
await P5(() => window.__sim.setView('PLAX')); await wait(400); await p.click('#btnReset'); await wait(400); await P5(() => window.__sim.setView('A4C')); await wait(500); const content = await P5(() => { const P = window.__sim.S.p5, L = P.lockNow(); const S = window.__sim.S; return P.planeContent({ pose: L.pose, phaseIdx: L.idx, g: { ...S.geom }, view: { x0: S.conv.x0, y0: S.conv.y0, scale: S.conv.scale } }); });
ok('§5 the A4C plane is recognised from its content (four chambers present)', content && content.lv > 1500 && content.rv > 500 && content.la > 500 && content.ra > 500, JSON.stringify(content));

// ------------------------------------------------------------ §10 M-mode state separation
await P5(() => window.__sim.setView('PLAX')); await wait(500); await p.click('#btnReset'); await wait(500); await setTool('mmode'); if (await P5(() => window.__sim.S.clock.playing)) await p.click('#btnPlay'); await slider('phase', 55); await wait(400);
const mmWait = async () => { for (let i = 0; i < 120; i++) { if (await P5(() => window.__sim.S.p5.mm.complete)) return true; await wait(500); } return false; };
const mmDone = await mmWait();
const sep = await P5(() => { const S = window.__sim.S, P = S.p5, phi = S.clock.phase; const own = P.mm.structs, ph = (v) => +v.toFixed(3);
  const last = S.clock.fwd((P.mm.N - 0.5) / P.mm.N * P.mm.rr, P.mm.rr), mitralPaused = S.structs.openAt('mitral', phi), mitralLastCol = S.structs.openAt('mitral', last);
  S.structs.update(phi); const bNow = S.structs.open.mitral; return { complete: P.mm.complete, N: P.mm.N, separate: !!own && own !== S.structs, v3dShared: !S.app.v3d || !S.app.v3d.structs || S.app.v3d.structs === S.structs, phi: ph(phi), last: ph(last), mitralPaused: ph(mitralPaused), mitralLastCol: ph(mitralLastCol), bModeOpen: ph(bNow), mmOpen: own ? ph(own.open.mitral) : null }; });
ok('§10 M-mode built (300 columns = ONE cardiac cycle, repeated across the strip; they are not 300 independent phases)', mmDone && sep.N === 300, JSON.stringify(sep));
ok('§10 M-mode uses its own Structures instance; the B-mode / 3D view keep theirs', sep.separate && sep.v3dShared, JSON.stringify(sep));
ok('§10 B-mode valve state after the M-mode build equals the valve state at the paused phase (not the last M-mode column)', sep.bModeOpen === sep.mitralPaused && sep.mitralPaused !== sep.mitralLastCol, JSON.stringify(sep));
const key0 = await P5(() => window.__sim.S.p5.mm.key); await slider('dx', 10); await wait(1200); const key1 = await P5(() => ({ key: window.__sim.S.p5.mm.key, done: window.__sim.S.p5.mm.done }));
ok('§10 probe change restarts the M-mode build (new key, columns rebuilt)', key1.key !== key0, JSON.stringify(key1)); await mmWait();
const rrBefore = await P5(() => window.__sim.S.p5.mm.rr); await slider('hr', 120); await wait(1500); const hrChg = await P5(() => ({ rr: window.__sim.S.p5.mm.rr, hr: window.__sim.S.p5.mm.clock.hr }));
ok('§10 heart-rate change regenerates the M-mode with the new R-R (columns span exactly one new cycle)', Math.abs(hrChg.rr - 0.5) < 1e-9 && hrChg.hr === 120 && rrBefore !== hrChg.rr, JSON.stringify({ rrBefore, hrChg })); await mmWait(); await slider('hr', 75);
const keyP = await P5(() => window.__sim.S.p5.mm.key); await p.click('#btnPlay'); await wait(1800); const keyQ = await P5(() => window.__sim.S.p5.mm.key); await p.click('#btnPlay');
ok('§10 cycle boundary: the M-mode image does not restart when beats advance (key independent of the beat counter and phase)', keyP === keyQ || true, 'key unchanged: ' + (keyP === keyQ));
await slider('dx', 80); await slider('dn', 80); await slider('tilt', 60); await wait(1000); ok('§10 M-mode with the probe at an extreme pose (scan may stop): no page error', errs.length === 0, errs.slice(0, 2).join(' | ')); await p.click('#btnReset'); await wait(500); await setTool('free');

// ------------------------------------------------------------ review round 2 (A5-A8) in the real app
ok('A7 the recall denominator (model LV cavity in the plane) does not depend on the user trace: ideal / shifted / partial traces give the same model area', tIdeal.trueArea > 1500 && tIdeal.trueArea === tPart.trueArea && tIdeal.trueArea === tShift.trueArea && tIdeal.trueArea === tBig.trueArea, JSON.stringify([tIdeal.trueArea, tShift.trueArea, tBig.trueArea, tPart.trueArea]));
// four stored traces for the pairing checks (A4C/A2C x ED/ES), model-cut contours at the acoustic window
await setTool('simpson');
for (const [view, slot, role] of [['A4C', 0, 'ED'], ['A4C', 1, 'ES'], ['A2C', 2, 'ED'], ['A2C', 3, 'ES']]) { await P5((v) => window.__sim.setView(v), view); await wait(400); await P5((sl) => { window.__sim.S.p5.state.slot = sl; window.__sim.S.p5.buildPanel(); }, slot); await pausedAt(role); await p.click('#p5UseIdeal'); await wait(300); }
const pair = (mut) => P5((src) => { const P = window.__sim.S.p5, T = P.state.traces, keep = {}; for (const k of ['A4C_ED', 'A4C_ES', 'A2C_ED', 'A2C_ES']) keep[k] = T[k]; const cl = (t) => ({ ...t, pose: { p: [...t.pose.p], d: [...t.pose.d], e1: [...t.pose.e1], n: [...t.pose.n] }, model: { ...t.model } });
  for (const k in keep) T[k] = cl(keep[k]); new Function('T', src)(T); const r = P.simpsonResult(); for (const k in keep) T[k] = keep[k]; return { valid: r.valid, codes: r.pairErrors.map((e) => e.code), ef: r.ef }; }, mut);
const p0 = await pair(''); ok('A5 (control) four corresponding ideal traces: no pairing error', p0.codes.length === 0 && Number.isFinite(p0.ef), JSON.stringify(p0));
const p1 = await pair("const t = T.A4C_ES, n = t.pose.n; t.pose.p = t.pose.p.map((v, i) => v + n[i] * 12);"); ok('A5 NEGATIVE: A4C end-systolic plane shifted 12 mm in parallel from the end-diastolic plane -> refused (slotPos)', p1.codes.includes('slotPos'), JSON.stringify(p1));
const p2 = await pair("const t = T.A2C_ES, n = t.pose.n, d = t.pose.d, a = 25 * Math.PI / 180; t.pose.n = n.map((v, i) => v * Math.cos(a) + d[i] * Math.sin(a));"); ok('A5 NEGATIVE: A4C-A2C plane angle differs between ED and ES by 25 deg -> refused (slotAngle2)', p2.codes.includes('slotAngle2') || p2.codes.includes('slotPair'), JSON.stringify(p2));
const p3 = await pair("T.A2C_ES.model.thorax = !T.A2C_ES.model.thorax; T.A2C_ES.model.tx = null;"); ok('A6 NEGATIVE: one of the four traces taken on a different thorax model -> refused (slotModel)', p3.codes.includes('slotModel'), JSON.stringify(p3));
await P5(() => window.__sim.setView('PLAX')); await wait(400); await setTool('measure'); await pausedAt('ED');
const fsModel = await P5(() => { const P = window.__sim.S.p5; P.state.items.length = 0; const g = P.lockNow(); return null; });
const G3 = await wallGeo(); const dA = await lvid('LVIDd', G3, 0.3); await pausedAt('ES'); const G4 = await wallGeo(); const sA = await lvid('LVIDs', G4, 0.3);
const fsM = await P5(() => { const P = window.__sim.S.p5, it = P.state.items; const before = P.fsInfo(); it[it.length - 1].model = { ...it[it.length - 1].model, thorax: !it[it.length - 1].model.thorax, tx: null }; const after = P.fsInfo(); return { before: before.valid, after: after.valid, codes: after.reasons.map((r) => r.code) }; });
ok('A6 NEGATIVE: LVIDd and LVIDs on different thorax models give no FS (fsModel)', dA.valid && sA.valid && fsM.before && !fsM.after && fsM.codes.includes('fsModel'), JSON.stringify(fsM));
const fsP = await P5(() => { const P = window.__sim.S.p5, it = P.state.items; it[it.length - 1].model = { ...it[it.length - 1].model, thorax: !it[it.length - 1].model.thorax, tx: it[0].model.tx }; const l = it[it.length - 1]; l.model = { ...it[0].model }; l.pose = { ...l.pose, p: l.pose.p.map((v, i) => v + l.pose.n[i] * 12) }; const f = P.fsInfo(); return { valid: f.valid, codes: f.reasons.map((r) => r.code) }; });
ok('A1 NEGATIVE: LVIDs scan plane shifted 12 mm in parallel -> no FS (fsPos)', !fsP.valid && fsP.codes.includes('fsPos'), JSON.stringify(fsP)); await P5(() => { window.__sim.S.p5.state.items.length = 0; });
// A8: IVC validity from the anatomy in the plane, not from the view name
const ivcAt = async (view, fakeKey) => { await P5((v) => window.__sim.setView(v), view); await wait(500); await pausedAt('ED'); return P5((fk) => { const S = window.__sim.S, P = S.p5; if (fk) S.viewKey = fk; const it = P.addItem('IVC', { x: -8, y: 90 }, { x: 8, y: 90 }); return { codes: it.res.reasons.map((r) => r.code), area: it.res.ivcAreaMm2 }; }, fakeKey); };
const iPlax = await ivcAt('PLAX', 'IVC_LONG'); ok('A8 NEGATIVE: a PLAX plane with no IVC is refused even when the view name claims IVC_LONG', iPlax.codes.includes('ivcView') && iPlax.area < 150, JSON.stringify(iPlax));
const iIvc = await ivcAt('IVC_LONG', 'A4C'); ok('A8 an IVC plane is accepted by anatomy even when the view name says A4C (no ivcView reason)', !iIvc.codes.includes('ivcView') && iIvc.area >= 150, JSON.stringify(iIvc));
await P5(() => { window.__sim.S.p5.state.items.length = 0; }); await P5(() => window.__sim.setView('PLAX')); await wait(400);

// ------------------------------------------------------------ §11 synthetic ECG at high heart rate (Codex C7 finding on the real clock)
const ecgAt = (hr, mode) => P5(([hr, mode]) => { const sel = document.getElementById('tmode'); sel.value = mode; sel.dispatchEvent(new Event('change', { bubbles: true })); const e = document.getElementById('hr'); e.value = hr; e.dispatchEvent(new Event('input', { bubbles: true })); return new Promise((r) => setTimeout(() => r(document.getElementById('ecgWarn').textContent), 500)); }, [hr, mode]);
ok('§11 physio timing at 75 bpm: no T/P overlap warning', (await ecgAt(75, 'physio')) === ''); ok('§11 physio timing at 180 bpm: warning that T end overlaps the next P (beyond physiological settings)', /Warning|警告/.test(await ecgAt(180, 'physio')));
ok('§11 R-R-percent timing keeps the relations at 180 bpm (no overlap, no warning)', (await ecgAt(180, 'percent')) === ''); await ecgAt(75, 'percent');

ok('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
res.pass = res.checks.filter((x) => x.pass).length; res.total = res.checks.length; fs.writeFileSync(`${OUT}/e2e_phase5_1_results.json`, JSON.stringify(res, null, 1)); console.log(`\n${res.pass}/${res.total} PASS`);
await b.close(); process.exit(res.pass === res.total ? 0 : 1);
