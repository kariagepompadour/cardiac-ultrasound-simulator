// Writes PNG frames for the demos: node tests/tools/make_demo_frames.mjs <outDir>
import fs from 'node:fs';
import { loadBundle, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose, applyOffsets, PhaseClock, phaseIndex } from '../../app/js/engine.js';
const out = process.argv[2] || '/tmp/demo'; fs.mkdirSync(out, { recursive: true });
const { manifest: M, vol } = loadBundle(); const eng = new ScanEngine(vol);
const W = 480, H = 400, v = M.views.A4C; const g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, nLines: 160, ds: 0.7 }); const sc = new ScanConverter(W, H, g);
const frame = (name, phase, off) => { const scan = eng.render(phase, applyOffsets(makePose(v.p, v.e1, v.d), off), g, {}); const a = new Uint8ClampedArray(W * H * 4); sc.drawEcho(scan, a, { gainDb: -4, dr: 48 }); writePNG(`${out}/${name}.png`, W, H, a); };
// 1) beating: 60 frames over 1 cycle at 75 bpm (0.8 s) -> 30 phases shown twice per cycle step
for (let i = 0; i < 60; i++) frame(`beat_${String(i).padStart(3, '0')}`, phaseIndex(i / 60, vol.nphase), {});
// 2) free scanning at fixed phase 0 with live beating: rotate -> tilt -> slide (90 frames), clock at 75 bpm
const c = new PhaseClock({ hr: 75 }); const dt = 1 / 25; let n = 0;
const path = (t) => t < 1 / 3 ? { rot: -60 + 180 * (t * 3) } : t < 2 / 3 ? { rot: 120 - 180 * ((t - 1 / 3) * 3) * 0 , tilt: 40 * Math.sin((t - 1 / 3) * 3 * 2 * Math.PI) } : { dx: 25 * Math.sin((t - 2 / 3) * 3 * 2 * Math.PI), dd: 10 * Math.sin((t - 2 / 3) * 3 * Math.PI) };
for (let i = 0; i < 90; i++) { c.update(dt); frame(`scan_${String(i).padStart(3, '0')}`, phaseIndex(c.phase, vol.nphase), path(i / 90)); n++; }
console.log('frames', n);
