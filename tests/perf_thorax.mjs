// Phase 3 performance measurement.  node tests/perf_thorax.mjs [out.json]   (server must run: python3 app/serve.py)
// SOFTWARE GL (SwiftShader) in a 2-core cloud sandbox: CPU-side numbers (echo generation, scan conversion) are indicative; 3D / full-frame numbers are NOT representative of a real GPU.
import fs from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT || '/home/claude/work/ref/Echosim/node_modules/playwright/index.mjs');
const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--enable-precise-memory-info'] });
const p = await b.newPage({ viewport: { width: 1500, height: 1000 } }); const t0 = Date.now();
await p.goto((process.env.URL || 'http://127.0.0.1:8000/') + '?mode=both'); await p.waitForFunction(() => window.__sim?.ready, null, { timeout: 90000 }); const bootMs = Date.now() - t0; await p.waitForTimeout(1500);
const out = await p.evaluate(async () => {
  const s = window.__sim, R = {}; const med = (a) => { a = [...a].sort((x, y) => x - y); return { median: +a[a.length >> 1].toFixed(2), p90: +a[Math.floor(a.length * 0.9)].toFixed(2) }; };
  R.thorax_load = s.S.thorax.info; R.heart_load = s.loadInfo; R.heap_mb = performance.memory ? +(performance.memory.usedJSHeapSize / 1e6).toFixed(1) : null; s.S.clock.playing = false; s.S.show3d = false;
  for (const th of [false, true]) {
    s.setThoraxMode(th); s.setView('A4C'); await new Promise(r => setTimeout(r, 300)); const key = th ? 'thorax_on' : 'heart_only'; R[key] = {};
    for (const [nm, low] of [['normal', false], ['light', true]]) {
      s.S.low = low; document.getElementById('chkLow').checked = low; document.getElementById('chkLow').dispatchEvent(new Event('change')); await new Promise(r => setTimeout(r, 100));
      const e = [], f = [];
      for (let i = 0; i < 40; i++) { const a = performance.now(); s.engine.render(i % 30, s.curPose(), s.S.geom, { structs: s.S.structs, thorax: th ? s.S.thorax : null }); e.push(performance.now() - a); }
      for (let i = 0; i < 40; i++) { s.S.clock.setPhase((i % 30) / 30); s.S.dirty = true; const a = performance.now(); s.renderFrame(); f.push(performance.now() - a); }
      R[key][nm] = { echo_engine_ms: med(e), full_2d_frame_ms: med(f), lines_x_samples: [s.S.geom.nLines, s.S.geom.nS] };
    }
    s.S.low = false; document.getElementById('chkLow').checked = false; document.getElementById('chkLow').dispatchEvent(new Event('change'));
    // probe responsiveness, 2D only: input -> next rendered frame
    const r = []; for (let i = 0; i < 20; i++) { const a = performance.now(); s.setOff('dx', (i % 2) * 6); await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res))); r.push(performance.now() - a); }
    R[key].probe_input_to_frame_2d_only_ms = med(r); s.setOff('dx', 0);
  }
  // 3D on (software GL): thorax on vs off
  const v3 = s.S.app.v3d; R.v3d_available = !!(v3 && v3.ok);
  if (R.v3d_available) { s.S.show3d = true; for (const th of [false, true]) { s.setThoraxMode(th); await new Promise(r => setTimeout(r, 500)); const f = []; for (let i = 0; i < 6; i++) { s.S.dirty = true; const a = performance.now(); s.renderFrame(); f.push(performance.now() - a); } R['full_frame_with_3d_softwareGL_' + (th ? 'thorax_on' : 'heart_only')] = med(f);
      const r = []; for (let i = 0; i < 6; i++) { const a = performance.now(); s.setOff('dx', (i % 2) * 6); await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(res))); r.push(performance.now() - a); } R['probe_input_to_frame_with_3d_softwareGL_' + (th ? 'thorax_on' : 'heart_only')] = med(r); s.setOff('dx', 0); } }
  return R;
});
out.boot_ms_page = bootMs; out.environment = 'headless Chrome, SwiftShader software GL, 2-core cloud sandbox; real GPU NOT measured';
fs.writeFileSync(process.argv[2] || 'docs/perf_thorax.json', JSON.stringify(out, null, 1)); console.log(JSON.stringify(out, null, 1)); await b.close();
