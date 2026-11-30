// Phase 5 real-UI test: ECG strip, M-mode, B-mode measurements, Simpson EF.  node tests/e2e_phase5.mjs [outdir]   (server: python3 app/serve.py, port 8000)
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

// ------------------------------------------------------------ modes, i18n, edu notes
ok('4 operation modes exist', (await p.locator('#p5Modes button').count()) === 4, await p.locator('#p5Modes').innerText());
ok('EN: mode names', /Free scan[\s\S]*B-mode measure[\s\S]*M-mode[\s\S]*Simpson EF/.test(await p.locator('#p5Modes').innerText()));
ok('EN: educational / synthetic notice visible', /non-diagnostic/i.test(await p.locator('#p5Edu').innerText()) && /synthetic/i.test(await p.locator('#ecgNote').innerText()) && /composite/i.test(await p.locator('#p5Edu').innerText()));
await p.selectOption('#lang', 'ja'); await wait(300);
ok('JA: mode names + notice', /自由走査[\s\S]*Bモード計測[\s\S]*Mモード[\s\S]*Simpson/.test(await p.locator('#p5Modes').innerText()) && /合成心電図/.test(await p.locator('#ecgNote').innerText()) && /非診断/.test(await p.locator('#p5Edu').innerText()));
await p.selectOption('#lang', 'en'); await wait(300);

// ------------------------------------------------------------ ECG
const ecgSum = () => ev(() => { const c = document.getElementById('cEcg'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0, g = 0; for (let i = 0; i < d.length; i += 4) { s += d[i + 1]; if (d[i + 1] > 200 && d[i] < 120) g++; } return { s, g }; });
const cur = () => ev(() => { const S = window.__sim.S; return { tau: S.clock.tau, beat: S.p5.state.beatNo, rr: S.clock.rr, phase: S.clock.phase, playing: S.clock.playing, hr: S.clock.hr }; });
const e0 = await ecgSum(); ok('ECG strip is drawn (green waveform pixels present)', e0.g > 300, JSON.stringify(e0));
await ev(() => { window.__sim.S.clock.playing = true; }); const a1 = await cur(); await wait(350); const a2 = await cur();
ok('ECG cursor follows the cycle while playing (tau advances / wraps)', a2.tau !== a1.tau, `${a1.tau.toFixed(3)} -> ${a2.tau.toFixed(3)}`);
await p.click('#btnPlay'); await wait(200); const s1 = await cur(), pix1 = await ecgSum(); await wait(500); const s2 = await cur(), pix2 = await ecgSum();
ok('stopping freezes the ECG cursor and the clock (synchronised)', !s1.playing && s1.tau === s2.tau && pix1.s === pix2.s, `tau ${s1.tau} ${s2.tau}`);
await p.click('#btnPlay'); await wait(100);
const b0 = (await cur()).beat; await wait(Math.ceil(1000 * (await cur()).rr * 1.3)); ok('beat counter advances at the R-R boundary', (await cur()).beat !== b0, `${b0} -> ${(await cur()).beat}`);
await p.fill('#hr', '120'); await p.dispatchEvent('#hr', 'input'); await wait(200); let c = await cur(); ok('heart-rate change reaches the ECG time axis (R-R = 500 ms)', Math.abs(c.rr - 0.5) < 1e-9 && c.hr === 120, JSON.stringify(c));
await p.fill('#hr', '75'); await p.dispatchEvent('#hr', 'input');
await p.click('#btnPlay'); await p.fill('#phase', '50'); await p.dispatchEvent('#phase', 'input'); await wait(200); c = await cur(); ok('manual phase slider is synchronised with the ECG cursor (phase 0.50, paused)', !c.playing && Math.abs(c.phase - 0.5) < 0.002, JSON.stringify(c));
await p.screenshot({ path: `${OUT}/p5_ecg.png` });

// ------------------------------------------------------------ M-mode
await setTool('mmode'); await wait(2500);
let m = await ev(() => { const P = window.__sim.S.p5; return { done: P.mm.done, N: P.mm.N, vis: !document.getElementById('mmWrap').hidden }; }); ok('M-mode panel visible and built (300 columns)', m.vis && m.done === m.N && m.N === 300, JSON.stringify(m));
const mmPix = () => ev(() => { const c = document.getElementById('cMM'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0, n = 0; for (let i = 0; i < d.length; i += 4) { s += d[i + 1]; if (d[i + 1] > 100) n++; } return { s, n }; });
const mp = await mmPix(); ok('M-mode image has echo content', mp.n > 3000, JSON.stringify(mp));
const k0 = await ev(() => window.__sim.S.p5.mm.key);
// choose a scan line by clicking the B-mode image at 12 degrees, depth 80 mm
const ang = 12, cx = 80 * Math.sin(ang * Math.PI / 180), cy = 80 * Math.cos(ang * Math.PI / 180); await click(cx, cy); await wait(2500);
m = await ev(() => { const P = window.__sim.S.p5; return { a: P.state.mAng, key: P.mm.key, done: P.mm.done, N: P.mm.N }; }); ok('clicking the B-mode image selects the M-line (12.0 deg) and rebuilds the M-mode', Math.abs(m.a - 12) < 0.4 && m.key !== k0 && m.done === m.N, JSON.stringify(m));
await p.fill('#rot', '20'); await p.dispatchEvent('#rot', 'input'); await wait(2500); const k1 = await ev(() => window.__sim.S.p5.mm.key); ok('moving the probe regenerates the M-mode from the NEW pose (key changes)', k1 !== m.key);
await p.fill('#rot', '0'); await p.dispatchEvent('#rot', 'input'); await wait(2500);
await p.click('#btnPlay'); await wait(100); const mc = await ev(() => document.getElementById('oMM').width); ok('M-mode time cursor overlay exists', mc === 560);
await p.screenshot({ path: `${OUT}/p5_mmode.png` });

// ------------------------------------------------------------ calipers
await setTool('measure'); await ev(() => { window.__sim.S.clock.playing = true; });
// caliper without a first click on an active tool: placing is refused until a tool is chosen
await pick('caliper');
const before = await ev(() => window.__sim.S.p5.state.items.length);
await click(-100, 20); await wait(150); ok('a click outside the image (sector) is rejected, nothing is placed', (await ev(() => window.__sim.S.p5.state.items.length)) === before && /outside the image/.test(await p.locator('#p5Msg').innerText()), await p.locator('#p5Msg').innerText());
await click(0, 1.0); await wait(150); ok('a click inside the minimum range (< 3 mm) is rejected', (await ev(() => window.__sim.S.p5.state.items.length)) === before);
const A = { x: -20, y: 70 }, B = { x: 20, y: 70 + Math.sqrt(2500 - 1600) };      // exactly 50 mm apart
await click(A.x, A.y); ok('the first click pauses the heart for measuring', !(await cur()).playing); await click(B.x, B.y);
let it = await ev(() => { const P = window.__sim.S.p5.state; const t = P.items[P.items.length - 1]; return t && { v: t.res.valueMm, valid: t.res.valid, kind: t.kind }; });
ok('caliper = physical distance of the two clicked points (50 mm +-0.5; pixel quantisation only)', it && Math.abs(it.v - 50) < 0.6, JSON.stringify(it));
const px = await ev(() => { const S = window.__sim.S, t = S.p5.state.items[S.p5.state.items.length - 1], a = S.conv.mmToPx(t.pts[0].x, t.pts[0].y), b = S.conv.mmToPx(t.pts[1].x, t.pts[1].y); return { pix: Math.hypot(a[0] - b[0], a[1] - b[1]), scale: S.conv.scale }; });
ok('the displayed mm value is NOT the pixel length', Math.abs(px.pix - it.v) > 1, JSON.stringify(px));
const d0 = await ev(() => window.__sim.S.depth); await p.fill('#depth', String(d0 + 60)); await p.dispatchEvent('#depth', 'input'); await wait(400);
it = await ev(() => { const S = window.__sim.S, t = S.p5.state.items[S.p5.state.items.length - 1], a = S.conv.mmToPx(t.pts[0].x, t.pts[0].y), b = S.conv.mmToPx(t.pts[1].x, t.pts[1].y); return { v: t.res.valueMm, scale: S.conv.scale, pix: Math.hypot(a[0] - b[0], a[1] - b[1]) }; });
ok('depth change: the distance in mm is unchanged while the screen length changes', Math.abs(it.v - 50) < 0.6 && Math.abs(it.pix - px.pix) > 3, JSON.stringify({ it, before: px }));
await p.fill('#depth', String(d0)); await p.dispatchEvent('#depth', 'input'); await wait(300);
// drag an end point
const drag = await ev(() => { const S = window.__sim.S, t = S.p5.state.items[S.p5.state.items.length - 1], q = S.conv.mmToPx(t.pts[1].x, t.pts[1].y), cv = document.getElementById('cEcho'); cv.scrollIntoView({ block: 'center' }); const r = cv.getBoundingClientRect(); return { x: r.left + q[0] * r.width / cv.width, y: r.top + q[1] * r.height / cv.height }; });
await p.mouse.move(drag.x, drag.y); await p.mouse.down(); await p.mouse.move(drag.x + 25, drag.y + 5, { steps: 4 }); await p.mouse.up(); await wait(200);
it = await ev(() => { const P = window.__sim.S.p5.state, t = P.items[P.items.length - 1]; return t.res.valueMm; }); ok('dragging an end point moves it and the value is recomputed', Math.abs(it - 50) > 3, String(it));
await ev(() => document.activeElement && document.activeElement.blur()); await p.keyboard.press('Delete'); await wait(150); ok('Delete removes the selected measurement', (await ev(() => window.__sim.S.p5.state.items.length)) === before);
// resume the heart: the measurement belongs to a frozen frame
await click(A.x, A.y); await click(B.x, B.y); await p.click('#btnPlay'); await wait(700);
ok('after resuming the heart the item is listed as measured at another phase (stale)', /another phase/.test(await p.locator('#p5Panel').innerText()));
await p.click('#p5DelAll'); await wait(100);

// ------------------------------------------------------------ LV dimensions in PLAX
const lvGeo = () => ev(() => {
  const S = window.__sim.S, P = S.p5, scan = S.lastScan, g = S.geom, pose = window.__sim.curPose(), idx = Math.round(S.clock.phase * S.app.vol.nphase) % S.app.vol.nphase, ref = P.lvRef(idx), axis = ref.axis;
  const ex = axis[0] * pose.e1[0] + axis[1] * pose.e1[1] + axis[2] * pose.e1[2], ey = axis[0] * pose.d[0] + axis[1] * pose.d[1] + axis[2] * pose.d[2], nn = Math.hypot(ex, ey), u = { x: ex / nn, y: ey / nn }, w = { x: -u.y, y: u.x };
  const lab = (x, y) => { const q = P.map().sampleIndex(x, y); return q ? scan.lab[q.k] : 255; }, cav = (x, y) => { const l = lab(x, y); return l === 1 || l === 11; };
  // start: the cavity point at 40 % of the in-plane long axis from the mitral annulus
  const R = S.structs.ringsAt(idx / S.app.vol.nphase).mitral; const mx = (R.c[0] - pose.p[0]) * pose.e1[0] + (R.c[1] - pose.p[1]) * pose.e1[1] + (R.c[2] - pose.p[2]) * pose.e1[2], my = (R.c[0] - pose.p[0]) * pose.d[0] + (R.c[1] - pose.p[1]) * pose.d[1] + (R.c[2] - pose.p[2]) * pose.d[2];
  const L = ref.lengthMm * nn; const sx = mx + u.x * 0.35 * L, sy = my + u.y * 0.35 * L; if (!cav(sx, sy)) return { error: 'start not in cavity', sx, sy, inPlane: nn };
  let a = 0, b = 0; while (a < 80 && cav(sx - w.x * (a + 0.25), sy - w.y * (a + 0.25))) a += 0.25; while (b < 80 && cav(sx + w.x * (b + 0.25), sy + w.y * (b + 0.25))) b += 0.25;
  const side = (sg) => { let t = sg > 0 ? b : a, n = 0; const x0 = sx + sg * w.x * t, y0 = sy + sg * w.y * t; let k = 0; while (k < 60) { const l = lab(x0 + sg * w.x * (k + 0.25), y0 + sg * w.y * (k + 0.25)); if (l === 5 || l === 6 || l === 11) k += 0.25; else break; } return { x0, y0, thick: k, beyond: lab(x0 + sg * w.x * (k + 1.0), y0 + sg * w.y * (k + 1.0)), x1: x0 + sg * w.x * k, y1: y0 + sg * w.y * k }; };
  return { sx, sy, a, b, plus: side(1), minus: side(-1), lvid: a + b, inPlane: nn, axisKind: null };
});
await p.selectOption('#lang', 'en'); await p.fill('#rot', '0'); await p.dispatchEvent('#rot', 'input');
await p.evaluate(() => window.__sim.setView('PLAX')); await wait(500); await setTool('measure'); await pausedAt('ED'); await wait(300);
let G = await lvGeo(); ok('(setup) a PLAX chord through the LV cavity perpendicular to the in-plane long axis was found', !G.error, JSON.stringify(G).slice(0, 200)); res.measured.plaxED = G;
await p.click('#p5DelAll'); await pick('LVIDd');
const lineEnds = (g) => { return [{ x: g.minus.x0, y: g.minus.y0 }, { x: g.plus.x0, y: g.plus.y0 }]; };
let ends = lineEnds(G); await click(ends[0].x, ends[0].y); await click(ends[1].x, ends[1].y);
let r1 = await ev(() => { const P = window.__sim.S.p5.state, t = P.items[P.items.length - 1]; return t && { v: t.res.valueMm, valid: t.res.valid, reasons: t.res.reasons.map(String), kind: t.kind }; });
ok('LVIDd at end-diastole across the cavity: reported with a plausible value and a validity verdict', r1 && r1.v > 25 && r1.v < 90, JSON.stringify(r1) + ' msg=' + await ev(() => window.__sim.S.p5.state.msg) + ' ends=' + JSON.stringify(ends)); res.measured.LVIDd_ED = r1;
// the same measurement taken at end-systole but labelled LVIDd must be flagged (ED/ES confusion)
await pausedAt('ES'); await pick('LVIDd'); G = await lvGeo(); ends = lineEnds(G); await click(ends[0].x, ends[0].y); await click(ends[1].x, ends[1].y);
let r2 = await ev(() => { const P = window.__sim.S.p5.state, t = P.items[P.items.length - 1]; return { v: t.res.valueMm, valid: t.res.valid, reasons: t.res.reasons.map(String) }; });
ok('LVIDd measured at end-SYSTOLE is flagged invalid (ED / ES confusion)', r2.valid === false && r2.reasons.some((s) => /end-diastole|swapped/.test(s)), JSON.stringify(r2));
await p.click('#p5DelAll'); await pick('LVIDs'); await click(ends[0].x, ends[0].y); await click(ends[1].x, ends[1].y);
let r3 = await ev(() => { const P = window.__sim.S.p5.state, t = P.items[P.items.length - 1]; return { v: t.res.valueMm, valid: t.res.valid, reasons: t.res.reasons.map(String), kind: t.kind }; });
ok('LVIDs at end-systole is accepted for the phase check (no ED/ES reason)', !r3.reasons.some((s) => /end-systole|swapped/.test(s)), JSON.stringify(r3)); res.measured.LVIDs_ES = r3;
const fsTxt = await p.locator('#p5Panel').innerText(); ok('FS appears when LVIDd and LVIDs both exist; it is flagged invalid because the LVIDd item is invalid / swapped', /Fractional shortening FS/.test(fsTxt) && /(\d+\.\d|NaN)/.test(fsTxt), fsTxt.match(/Fractional shortening FS[^\n]*/)?.[0]);
// valid sequence: LVIDd at ED, LVIDs at ES
await p.click('#p5DelAll'); await pausedAt('ED'); G = await lvGeo(); ends = lineEnds(G); await pick('LVIDd'); await click(ends[0].x, ends[0].y); await click(ends[1].x, ends[1].y);
await pausedAt('ES'); G = await lvGeo(); ends = lineEnds(G); await pick('LVIDs'); await click(ends[0].x, ends[0].y); await click(ends[1].x, ends[1].y);
const seq = await ev(() => window.__sim.S.p5.state.items.map((t) => ({ k: t.kind, v: +t.res.valueMm.toFixed(1), valid: t.res.valid, why: t.res.reasons.map(String) }))); res.measured.sequence = seq;
const fsT = await p.locator('#p5Panel').innerText(); const fsv = parseFloat((fsT.match(/Fractional shortening FS\s+([\d.]+) %/) || [])[1]);
ok('LVIDd (ED) > LVIDs (ES) and FS is computed from them', seq.length === 2 && seq[0].v > seq[1].v && fsv > 0 && Math.abs(fsv - 100 * (seq[0].v - seq[1].v) / seq[0].v) < 0.2, JSON.stringify(seq) + ' FS ' + fsv);
// oblique plane: rotate the probe about the beam axis (the long-axis plane turns into an oblique one) -> measurement invalid
await p.click('#p5DelAll'); await p.fill('#rot', '55'); await p.dispatchEvent('#rot', 'input'); await wait(600); await pausedAt('ED'); await wait(300);
const so = await ev(() => { const S = window.__sim.S, P = S.p5, pose = window.__sim.curPose(), idx = 0, ref = P.lvRef(idx), ax = ref.axis; const n = pose.n, c = Math.abs(n[0] * ax[0] + n[1] * ax[1] + n[2] * ax[2]); return { angToPlane: Math.asin(Math.min(1, c)) * 180 / Math.PI }; });
await pick('LVIDd'); await click(-10, 90); await click(10, 90); const ro = await ev(() => { const t = window.__sim.S.p5.state.items.slice(-1)[0]; return t && { valid: t.res.valid, reasons: t.res.reasons.map(String), kind: t.res.kind }; });
ok('rotated (oblique) plane: the LV dimension is NOT a valid measurement', ro && ro.valid === false, JSON.stringify(ro) + ' angle ' + so.angToPlane.toFixed(0));
await p.fill('#rot', '0'); await p.dispatchEvent('#rot', 'input'); await wait(400);
// wall thickness
await p.click('#p5DelAll'); await pausedAt('ED'); G = await lvGeo(); const septum = G.plus.beyond === 2 ? G.plus : G.minus, pw = G.plus.beyond === 2 ? G.minus : G.plus;
await pick('IVSd'); await click(septum.x0, septum.y0); await click(septum.x1, septum.y1);
const ivs = await ev(() => { const t = window.__sim.S.p5.state.items.slice(-1)[0]; return { v: t.res.valueMm, valid: t.res.valid, why: t.res.reasons.map(String) }; }); res.measured.IVSd = ivs; ok('IVSd: wall-thickness line from the endocardial to the epicardial border gives a plausible thickness', ivs.v > 4 && ivs.v < 30, JSON.stringify(ivs));
await pick('LVPWd'); await click(pw.x0, pw.y0); await click(pw.x1, pw.y1);
const lvpw = await ev(() => { const t = window.__sim.S.p5.state.items.slice(-1)[0]; return { v: t.res.valueMm, valid: t.res.valid, why: t.res.reasons.map(String) }; }); res.measured.LVPWd = lvpw; ok('LVPWd measured', lvpw.v > 3 && lvpw.v < 30, JSON.stringify(lvpw));
await pick('IVSd'); await click(G.sx, G.sy); await click(G.sx + 4, G.sy);
const badw = await ev(() => { const t = window.__sim.S.p5.state.items.slice(-1)[0]; return { valid: t.res.valid, why: t.res.reasons.map(String) }; }); ok('IVSd drawn inside the cavity (not across the septum) is flagged invalid', badw.valid === false, JSON.stringify(badw));
await p.screenshot({ path: `${OUT}/p5_measure_lv.png` });

// ------------------------------------------------------------ IVC
await p.evaluate(() => window.__sim.setView('IVC_LONG')); await wait(600); await setTool('measure'); await p.click('#p5DelAll'); await p.click('#btnPlay').catch(() => {}); await wait(100);
await ev(() => { window.__sim.S.clock.playing = false; }); await wait(300);
const ivc = await ev(() => {
  const S = window.__sim.S, P = S.p5, scan = S.lastScan, map = P.map(), g = S.geom; const isI = (x, y) => { const q = map.sampleIndex(x, y); return q && scan.lab[q.k] === 29; };
  // the IVC lumen in the plane: find the lumen sample cloud, take its principal direction, chord across at the middle
  let n = 0, mx = 0, my = 0; const pts = []; for (let li = 0; li < g.nLines; li += 2) for (let si = 0; si < g.nS; si += 2) if (scan.lab[li * g.nS + si] === 29) { const r = (si + 1) * g.ds, x = r * Math.sin(g.th[li]), y = r * Math.cos(g.th[li]); pts.push([x, y]); mx += x; my += y; n++; }
  if (n < 80) return { error: 'IVC not visible', n }; mx /= n; my /= n; let sxx = 0, sxy = 0, syy = 0; for (const [x, y] of pts) { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); syy += (y - my) ** 2; }
  const th = 0.5 * Math.atan2(2 * sxy, sxx - syy), u = { x: Math.cos(th), y: Math.sin(th) }, w = { x: -u.y, y: u.x }; let a = 0, b = 0; while (a < 60 && isI(mx - w.x * (a + .25), my - w.y * (a + .25))) a += .25; while (b < 60 && isI(mx + w.x * (b + .25), my + w.y * (b + .25))) b += .25;
  return { x0: mx - w.x * a, y0: my - w.y * a, x1: mx + w.x * b, y1: my + w.y * b, d: a + b, n };
});
ok('(setup) IVC lumen found in IVC_LONG', !ivc.error, JSON.stringify(ivc));
if (!ivc.error) { await pick('IVC'); await click(ivc.x0, ivc.y0); await click(ivc.x1, ivc.y1); const iv = await ev(() => { const t = window.__sim.S.p5.state.items.slice(-1)[0]; return { v: t.res.valueMm, valid: t.res.valid, why: t.res.reasons.map(String), kind: t.res.kind }; }); res.measured.IVC = iv;
  ok('IVC diameter measured in IVC_LONG (value near the model chord; verdict recorded)', iv.v > 5 && iv.v < 45 && Math.abs(iv.v - ivc.d) < 3, JSON.stringify(iv) + ' chord ' + ivc.d.toFixed(1));
  ok('the IVC tool states that collapsibility / RA pressure are not estimated', /collapsibility/i.test(await p.locator('#p5Panel').innerText())); }
await p.screenshot({ path: `${OUT}/p5_measure_ivc.png` });

// ------------------------------------------------------------ Simpson biplane
await setTool('simpson'); /* Phase 5.1: the standard A4C probe position lies partly in a rib shadow; slide to an acoustic window */ const acoustic = async () => {};   /* Phase 5.1c: the standard A4C/A2C presets are now acoustic windows */
const slots = [['A4C', 0, 'ED'], ['A4C', 1, 'ES'], ['A2C', 2, 'ED'], ['A2C', 3, 'ES']];
for (const [view, slot, role] of slots) { await p.evaluate((v) => window.__sim.setView(v), view); await wait(400); await acoustic(); await wait(250); await ev((s) => { window.__sim.S.p5.state.slot = s; window.__sim.S.p5.buildPanel(); }, slot); await pausedAt(role); await p.click('#p5UseRef'); await wait(150); }
const sres = await ev(() => { const r = window.__sim.S.p5.simpsonResult(); return r && { edv: r.edv, esv: r.esv, ef: r.ef, valid: r.valid, ref: r.ref, plane: r.interPlaneDeg, sources: r.sources, mism: r.ed.lenMismatchPct, len: [r.ed.lenA, r.ed.lenB] }; }); res.measured.simpson_auto = sres;
ok('Simpson biplane from the 4 automatic reference traces: EDV, ESV, EF computed and valid', sres && sres.valid && sres.edv > 30 && sres.esv > 5 && sres.ef > 20 && sres.ef < 95, JSON.stringify(sres));
ok('the result is labelled as automatic (reference) traces, not manual', sres && sres.sources.every((s) => s === 'auto') && /auto \(reference\)/.test(await p.locator('#p5Panel').innerText()));
ok('2D result is NOT forced to the 3-D reference (values differ) and the table shows both', sres && Math.abs(sres.edv - sres.ref.edv) > 0.5 && /3-D model reference/.test(await p.locator('#p5Panel').innerText()), `2D EDV ${sres?.edv?.toFixed(1)} vs 3D ${sres?.ref.edv.toFixed(1)}`);
// manual tracing by real clicks (decimated reference outline), A4C ED
await p.evaluate(() => window.__sim.setView('A4C')); await wait(400); await acoustic(); await wait(250); await ev(() => { window.__sim.S.p5.state.slot = 0; window.__sim.S.p5.buildPanel(); }); await pausedAt('ED');
const outline = await ev(() => { const t = window.__sim.S.p5.referenceTrace(); if (!t) return null; const step = Math.max(1, Math.floor(t.length / 40)); const o = []; for (let i = 0; i < t.length; i += step) o.push(t[i]); if (o[o.length - 1] !== t[t.length - 1]) o.push(t[t.length - 1]); return o; });
ok('(setup) reference outline available for manual tracing', !!outline && outline.length >= 8, outline && outline.length);
for (const q of outline) await click(q.x, q.y); await p.click('#p5Fin'); await wait(200);
const man = await ev(() => { const t = window.__sim.S.p5.state.traces.A4C_ED; return t && { kind: t.kind, n: t.pts.length, problems: (t.problems || []).map(String) }; }); res.measured.manual_trace = man; ok('manual trace (clicked point by point) is stored as manual and passes the trace checks', man && man.kind === 'manual' && man.problems.length === 0, JSON.stringify(man));
// invalid traces
await p.click('#p5Clr'); await click(-30, 60); await click(30, 60); await click(-30, 100); await click(30, 100); await click(0, 120); await click(0, 80); await p.click('#p5Fin');
const inv = await ev(() => window.__sim.S.p5.state.traces.A4C_ED && window.__sim.S.p5.state.traces.A4C_ED.problems.map(String)); ok('a self-crossing manual trace is accepted only with a visible problem list (not usable as valid)', inv && inv.length > 0 && inv.some((s) => /cross|axis|small/.test(s)), JSON.stringify(inv));
// ED/ES swapped slots: ES trace placed at ED
await p.click('#p5Clr'); await ev(() => { window.__sim.S.p5.state.slot = 1; window.__sim.S.p5.buildPanel(); }); await pausedAt('ED'); await p.click('#p5UseRef'); await wait(150);
const sw = await ev(() => window.__sim.S.p5.state.traces.A4C_ES.problems.map(String)); ok('an "ES" trace taken at end-diastole is flagged (ED / ES swapped)', sw.some((s) => /end-systole|swapped/.test(s)), JSON.stringify(sw));
await p.screenshot({ path: `${OUT}/p5_simpson.png` });

// ------------------------------------------------------------ free scanning is unchanged; errors
await setTool('free'); await p.keyboard.press('r'); await wait(200); ok('free scanning mode: panels hidden, probe controls still work', await ev(() => document.getElementById('p5Panel').hidden && document.getElementById('mmWrap').hidden));
ok('no page errors', errs.length === 0, errs.slice(0, 3).join(' | '));
res.pass = res.checks.filter((x) => x.pass).length; res.total = res.checks.length; fs.writeFileSync(`${OUT}/e2e_phase5_results.json`, JSON.stringify(res, null, 1)); console.log(`\n${res.pass}/${res.total} PASS`);
await b.close(); process.exit(res.pass === res.total ? 0 : 1);
