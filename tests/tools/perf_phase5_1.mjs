// Phase 5.1 CPU cost of the measurement logic (JS, so meaningful even without a GPU).  node tests/tools/perf_phase5_1.mjs
const { chromium } = await import(process.env.PLAYWRIGHT || '/home/claude/work/ref/Echosim/node_modules/playwright/index.mjs');
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1500, height: 1200 } }); p.setDefaultTimeout(20000);
await p.goto('http://127.0.0.1:8000/?no3d=1&lang=en&view=A4C'); await p.waitForFunction(() => window.__sim?.ready, null, { timeout: 90000 }); await p.waitForTimeout(1500);
await p.click('#p5Modes button[data-tool="simpson"]'); await p.click('#p5Ed'); await p.waitForTimeout(700);
const r = await p.evaluate(() => { const S = window.__sim.S, P = S.p5, L = P.lockNow(), t = (f, n = 5) => { const a = []; for (let i = 0; i < n; i++) { const t0 = performance.now(); f(); a.push(performance.now() - t0); } a.sort((x, y) => x - y); return { medianMs: +a[Math.floor(n / 2)].toFixed(1), maxMs: +a[n - 1].toFixed(1) }; };
  const base = P.referenceTrace('model'), snap = { pose: L.pose, phaseIdx: L.idx, g: { ...S.geom }, view: { x0: S.conv.x0, y0: S.conv.y0, scale: S.conv.scale }, viewKey: S.viewKey, kind: 'manual', pts: base, model: L.model };
  const g = P.ventFrame(L.idx); const a = base[0], c = base[Math.floor(base.length / 2)];
  return { evalTrace_firstCall_ms: t(() => P.evalTrace(base, snap, 0), 1), evalTrace: t(() => P.evalTrace(base, snap, 0), 7), referenceTrace_model: t(() => P.referenceTrace('model'), 5), referenceTrace_render: t(() => P.referenceTrace('render'), 5), caliper_evaluate: t(() => P.addItem('caliper', { x: a.x, y: a.y }, { x: c.x, y: c.y }), 7), nTracePoints: base.length }; });
console.log(JSON.stringify(r, null, 1)); await b.close();
