// 4-C: where does the liver label in the PSAX_AV near field come from?  usage: node experiments/phase3_3/psax_av_liver.mjs <appDataDir> [view]
import { loadBundle, loadThorax } from '../../tests/tools/node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose, v3 } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
import { EVAL_GEOM } from '../../app/js/viewcheck.js';
const dir = process.argv[2] || 'app/data', name = process.argv[3] || 'PSAX_AV';
const { manifest: M, vol } = loadBundle(dir), th = loadThorax(dir), eng = new ScanEngine(vol), S = new Structures(M); const V = th.manifest.views[name];
const pose = makePose(V.p, V.e1, V.d), g = sectorGeometry({ depth: V.depth_mm, halfDeg: V.half_deg, ...EVAL_GEOM }); S.update(0);
const sc = eng.render(0, pose, g, { structs: S, thorax: th }); const nS = g.nS;
const cnt = {}, liv = []; for (let li = 0; li < g.nLines; li++) for (let si = 0; si < nS; si++) { const l = sc.lab[li * nS + si]; if (l === 27) { const r = (si + 1) * g.ds, x = V.p[0] + (V.d[0] * g.cs[li] + V.e1[0] * g.sn[li]) * r, y = V.p[1] + (V.d[1] * g.cs[li] + V.e1[1] * g.sn[li]) * r, z = V.p[2] + (V.d[2] * g.cs[li] + V.e1[2] * g.sn[li]) * r; liv.push({ li, r, x, y, z }); } }
const tot = g.nLines * nS; const frac = liv.length / tot;
const out = { view: name, probe: V.p, beam_dir: V.d, plane_e1: V.e1, depth_mm: V.depth_mm, liver_samples: liv.length, liver_frac_of_sector: +frac.toFixed(4) };
if (liv.length) { const rs = liv.map((a) => a.r); out.liver_depth_mm = { min: +Math.min(...rs).toFixed(1), median: +rs.sort((a, b) => a - b)[rs.length >> 1].toFixed(1), max: +Math.max(...rs).toFixed(1) }; const lm = liv.reduce((a, b) => (b.z > a.z ? b : a)); out.liver_highest_point_in_sector = { x: +lm.x.toFixed(1), y: +lm.y.toFixed(1), z: +lm.z.toFixed(1) };
  const left = liv.filter((a) => a.li < g.nLines / 2).length; out.liver_samples_in_left_half_of_image = left; out.liver_samples_in_right_half_of_image = liv.length - left; }
// liver dome: highest z of label 27 anywhere in the thorax grid, and its (x,y); heart base z; aortic valve level
let dome = { z: -1e9 }; for (let k = 0; k < th.nz; k++) for (let j = 0; j < th.ny; j++) for (let i = 0; i < th.nx; i++) if (th.data[(k * th.ny + j) * th.nx + i] === 27) { const z = th.oz + k * th.h; if (z > dome.z) dome = { z, x: th.ox + i * th.h, y: th.oy + j * th.h }; }
out.liver_dome_top_ras = { x: +dome.x.toFixed(0), y: +dome.y.toFixed(0), z: +dome.z.toFixed(0) };
const av = M.valves.aortic ? M.valves.aortic.interpolated.centroid[0] : null; out.aortic_valve_centroid_phase0 = av && av.map((x) => +x.toFixed(1)); out.probe_minus_av_mm = av && V.p.map((x, i) => +(x - av[i]).toFixed(1));
// what lies on the beam axis near field (first 60 mm), by thorax label, 2 mm steps (axis through the sector centre)
const ax = []; for (let r = 0; r <= 70; r += 5) { const q = v3.add(V.p, v3.mul(V.d, r)); ax.push(r + ':' + vol.labelAt(0, ...q) + '/' + th.labelAt(...q)); } out.axis_labels_heart_over_thorax = ax.join(' ');
console.log(JSON.stringify(out, null, 1));
