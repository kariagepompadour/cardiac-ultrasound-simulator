// Dev tool: render the heart-only A4C/A2C scan with colour Doppler overlay to PNGs (visual check).  usage: node tests/tools/render_doppler.mjs <outDir> [view] [phases...]
import fs from 'node:fs'; import path from 'node:path';
import { loadBundle, writePNG } from './node_bundle.mjs';
import { ScanEngine, ScanConverter, sectorGeometry, makePose } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
import { JetFlowModel, drawDoppler } from '../../app/js/doppler.js';
const [out = 'tests/_out', view = 'A4C', ...ph] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const { manifest, vol } = loadBundle(); const flow = JSON.parse(fs.readFileSync(path.resolve('app/data/flow_model.json'), 'utf8'));
const dop = new JetFlowModel(vol, flow), V = manifest.views[view], pose = makePose(V.p, V.e1, V.d), g = sectorGeometry({ depth: V.depth_mm, halfDeg: V.half_deg, nLines: 192, ds: 0.6 });
const W = 560, H = 470, conv = new ScanConverter(W, H, g), eng = new ScanEngine(vol), st = new Structures(manifest);
for (const p of (ph.length ? ph.map(Number) : [2, 6, 10, 14, 16, 22, 28])) {
  st.update(p / vol.nphase);
  const scan = eng.render(p, pose, g, { speckle: true, bg: true, structs: st }), img = new Uint8ClampedArray(W * H * 4);
  conv.drawEcho(scan, img, { gainDb: -4, dr: 48 });
  const los = dop.scan(p, pose, g), n = drawDoppler(conv, los, g, img, { nyquist: 60, shift: 0, gainDb: 0, strength: scan.gain });
  writePNG(path.join(out, `dop_${view}_p${String(p).padStart(2, '0')}.png`), W, H, img); console.log(view, 'p' + p, 'coloured px', n);
}
