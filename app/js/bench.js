// In-app benchmark: runs the real render loop under 4 conditions (normal/light quality x 3D on/off) and reports
// frame rate, frame-time percentiles and per-stage cost.  Intended to be run in the user's own (hardware-GL) browser.
// Software GL (SwiftShader / llvmpipe) is detected and flagged because its 3D timings are not representative.
export function glInfo() {
  try {
    const c = document.createElement('canvas'), gl = c.getContext('webgl2'); if (!gl) return { webgl2: false };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
    return { webgl2: true, renderer, vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : '', software: /swiftshader|llvmpipe|software|softpipe/i.test(renderer) };
  } catch (e) { return { webgl2: false, error: String(e) }; }
}
const pct = (a, q) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(q * s.length))] : 0; };

/** ctx: { S, perf, renderFrame, setQuality(bool), set3D(bool), has3D } ; seconds per condition. */
export async function runBenchmark(ctx, seconds = 4, onProgress = () => {}) {
  const { S } = ctx, conds = [];
  for (const q of ['normal', 'light']) for (const d3 of ctx.has3D ? [true, false] : [false]) conds.push({ quality: q, show3d: d3 });
  const saved = { low: S.low, show3d: S.show3d, playing: S.clock.playing, bench: ctx.perf.bench };
  const out = { when: new Date().toISOString(), env: { ua: navigator.userAgent, cores: navigator.hardwareConcurrency, dpr: devicePixelRatio, screen: `${screen.width}x${screen.height}`, gl: glInfo() }, seconds, results: [] };
  S.clock.playing = true; ctx.perf.bench = true;
  for (let ci = 0; ci < conds.length; ci++) {
    const c = conds[ci]; onProgress(ci, conds.length, c);
    ctx.setQuality(c.quality === 'light'); ctx.set3D(c.show3d);
    ctx.perf.echoMs.length = ctx.perf.drawMs.length = ctx.perf.d3Ms.length = 0;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));      // settle
    const ts = [], echo = [], draw = [], d3 = [];
    const t0 = performance.now(); let n0 = ctx.perf.renders;
    await new Promise((res) => { const f = (now) => { ts.push(now); if (now - t0 > seconds * 1000) res(); else requestAnimationFrame(f); }; requestAnimationFrame(f); });
    const dts = ts.slice(1).map((t, i) => t - ts[i]);
    const e = ctx.perf.echoMs.slice(), dr = ctx.perf.drawMs.slice(), d = ctx.perf.d3Ms.slice();
    out.results.push({ ...c, frames: dts.length, fps: 1000 * dts.length / (ts[ts.length - 1] - ts[0]), frame_ms_median: pct(dts, 0.5), frame_ms_p95: pct(dts, 0.95), frame_ms_max: Math.max(...dts),
      echo_ms_median: pct(e, 0.5), draw_ms_median: pct(dr, 0.5), view3d_ms_median: c.show3d ? pct(d, 0.5) : 0, over_33ms_pct: 100 * dts.filter((x) => x > 33.4).length / dts.length });
  }
  ctx.setQuality(saved.low); ctx.set3D(saved.show3d !== false); S.clock.playing = saved.playing; ctx.perf.bench = saved.bench;
  if (performance.memory) out.env.js_heap_mb = performance.memory.usedJSHeapSize / 1e6;
  return out;
}
export function benchTable(r, lang = 'ja') {
  const h = lang === 'ja' ? ['画質', '3D', 'fps', 'フレーム中央値 ms', 'p95 ms', '33 ms超 %', 'エコー ms', '描画 ms', '3D ms'] : ['quality', '3D', 'fps', 'frame median ms', 'p95 ms', '>33 ms %', 'echo ms', 'draw ms', '3D ms'];
  const rows = r.results.map((x) => [x.quality, x.show3d ? 'ON' : 'OFF', x.fps.toFixed(1), x.frame_ms_median.toFixed(1), x.frame_ms_p95.toFixed(1), x.over_33ms_pct.toFixed(0), x.echo_ms_median.toFixed(1), x.draw_ms_median.toFixed(1), x.view3d_ms_median.toFixed(1)]);
  return { head: h, rows };
}
