import fs from 'node:fs';
const { chromium } = await import(process.env.PLAYWRIGHT || '/home/claude/work/ref/Echosim/node_modules/playwright/index.mjs');
const OUT = process.argv[2] || 'docs/images/phase5';
const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const p = await b.newPage({ viewport: { width: 1500, height: 1500 } });
await p.goto('http://127.0.0.1:8000/?no3d=1&lang=en&view=A4C'); await p.waitForFunction(() => window.__sim?.ready, null, { timeout: 90000 }); await p.waitForTimeout(1500);
await p.click('#p5Modes button[data-tool="simpson"]');
for (const [v, s, r] of [['A4C', 0, 'ED'], ['A4C', 1, 'ES'], ['A2C', 2, 'ED'], ['A2C', 3, 'ES']]) { await p.evaluate((v) => window.__sim.setView(v), v); await p.waitForTimeout(400); await p.evaluate((s) => { window.__sim.S.p5.state.slot = s; window.__sim.S.p5.buildPanel(); }, s); await p.click(r === 'ED' ? '#p5Ed' : '#p5Es'); await p.waitForTimeout(500); await p.click('#p5UseRef'); await p.waitForTimeout(200); if (v === 'A4C' && r === 'ES') await p.screenshot({ path: `${OUT}/p5_simpson_A4C_ES.png` }); }
await p.evaluate(() => window.scrollTo(0, 0)); await p.screenshot({ path: `${OUT}/p5_simpson_result.png`, fullPage: true });
console.log(await p.evaluate(() => JSON.stringify(window.__sim.S.p5.simpsonResult())).then((s) => s.slice(0, 400)));
await b.close();
