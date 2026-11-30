// Phase 5 demo GIF frames (ECG sync, M-mode).  node tests/tools/make_phase5_gifs.mjs <outdir>   then PIL assembles the GIFs.
import fs from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT || '/home/claude/work/ref/Echosim/node_modules/playwright/index.mjs');
const OUT = process.argv[2] || 'tests/_out/gif'; fs.mkdirSync(OUT, { recursive: true });
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1500, height: 1300 } });
await p.goto('http://127.0.0.1:8000/?no3d=1&lang=en&view=PLAX'); await p.waitForFunction(() => window.__sim?.ready, null, { timeout: 90000 }); await p.waitForTimeout(1500);
const clip = async () => p.evaluate(() => { const a = document.getElementById('stackEcho').getBoundingClientRect(), e = document.getElementById('ecgWrap').getBoundingClientRect(), m = document.getElementById('mmWrap'); const bt = Math.max(e.bottom, m.hidden ? 0 : m.getBoundingClientRect().bottom); return { x: Math.max(0, a.left), y: Math.max(0, a.top), width: Math.min(a.width, 1000), height: bt - a.top }; });
// ECG sync: pause, step the phase manually (deterministic frames)
await p.evaluate(() => { window.__sim.S.clock.playing = false; });
const hr = 75, N = 24; for (let i = 0; i < N; i++) { await p.evaluate((f) => { const S = window.__sim.S; S.clock.playing = false; S.clock.setPhase(f); S.dirty = true; }, i / N); await p.waitForTimeout(260); await p.screenshot({ path: `${OUT}/ecg_${String(i).padStart(2, '0')}.png`, clip: await clip() }); }
// M-mode
await p.click('#p5Modes button[data-tool="mmode"]'); await p.waitForFunction(() => window.__sim.S.p5.mm.done === window.__sim.S.p5.mm.N, null, { timeout: 60000 });
for (let i = 0; i < N; i++) { await p.evaluate((f) => { const S = window.__sim.S; S.clock.playing = false; S.clock.setPhase(f); S.dirty = true; }, i / N); await p.waitForTimeout(260); await p.screenshot({ path: `${OUT}/mm_${String(i).padStart(2, '0')}.png`, clip: await clip() }); }
await b.close();
