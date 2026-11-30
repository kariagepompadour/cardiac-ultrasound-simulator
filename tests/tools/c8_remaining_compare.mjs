// Compare baseline vs candidate probe poses: per-label observable area (known tissue), unknown/outside/shadow fractions, over phases.
// usage: node tests/tools/c8_remaining_compare.mjs <candidate_poses.json> <out.json>
import fs from 'node:fs';
import { loadBundle, loadThorax } from './node_bundle.mjs';
import { ScanEngine, sectorGeometry, makePose } from '../../app/js/engine.js';
import { Structures } from '../../app/js/structures.js';
import { checkView, EVAL_GEOM } from '../../app/js/viewcheck.js';
import { PATH } from '../../app/js/measure2.js';
const [poseFile, out] = process.argv.slice(2); const { manifest: M, vol } = loadBundle('app/data'); const th = loadThorax('app/data'); const eng = new ScanEngine(vol), S = new Structures(M);
const cand = JSON.parse(fs.readFileSync(poseFile, 'utf8')), res = {};
const HEART = { 1: 'LV', 2: 'RV', 3: 'LA', 4: 'RA', 5: 'LVmyo', 6: 'wall', 7: 'Ao', 8: 'PA', 11: 'PM', 29: 'IVC' };
function stats(v, pose, ph) {
  const g = sectorGeometry({ depth: v.depth_mm, halfDeg: v.half_deg, ...EVAL_GEOM }); S.update(ph / 30); const sc = eng.render(ph, pose, g, { structs: S, thorax: th });
  const cnt = {}, tot = g.nLines * g.nS; let unk = 0, unk3 = 0, shadowKnown = 0, known = 0; const hv = {}, hvObs = {};
  for (let l = 0; l < g.nLines; l++) for (let i = 0; i < g.nS; i++) {
    const k = l * g.nS + i, r = i * g.ds, u = sc.unk ? sc.unk[k] : 0, lab = sc.lab[k];
    if (u) { unk++; if (u === 3) unk3++; continue; }
    known++; const base = Math.pow(10, (-2 * PATH.softAttDbMm * r + PATH.tgc * 2 * r) / 20), sh = !(sc.gain[k] >= PATH.shadowRatio * base);
    if (sh) shadowKnown++; if (HEART[lab]) { hv[lab] = (hv[lab] || 0) + 1; if (!sh) hvObs[lab] = (hvObs[lab] || 0) + 1; }
  }
  const A = g.ds * g.ds * 1; // not area-true in a fan; use relative sample counts weighted by r for polar area
  return { unkFrac: unk / tot, outsideGridFrac: unk3 / tot, knownShadowFrac: shadowKnown / Math.max(1, known), heart: hv, heartObs: hvObs };
}
for (const name of Object.keys(cand)) {
  const base = M.views ? M.views[name] : th.manifest.views[name]; const b = th.manifest.views[name]; const c = cand[name];
  const row = { base: [], cand: [] };
  for (const [tag, vw] of [['base', b], ['cand', { ...b, p: c.p, e1: c.e1, d: c.d }]]) {
    const pose = makePose(vw.p, vw.e1, vw.d); const g = sectorGeometry({ depth: vw.depth_mm, halfDeg: vw.half_deg, ...EVAL_GEOM }); let pass = 0, minScore = 9;
    for (let ph = 0; ph < 30; ph++) { S.update(ph / 30); const sc = eng.render(ph, pose, g, { structs: S, thorax: th }); const r = checkView(name, sc, g, { open: { ...S.open }, thorax: true }); if (r.pass) pass++; minScore = Math.min(minScore, r.score); }
    const ph = [0, 7, 11, 15, 22].map((p) => stats(vw, pose, p)); const mean = (f) => ph.reduce((a, x) => a + f(x), 0) / ph.length;
    const lab = {}; for (const L of Object.keys(HEART)) { const t = mean((x) => x.heart[L] || 0), o = mean((x) => x.heartObs[L] || 0); if (t > 0) lab[HEART[L]] = [Math.round(t), +(o / t).toFixed(3)]; }
    row[tag] = { pass, minScore: +minScore.toFixed(3), unkFrac: +mean((x) => x.unkFrac).toFixed(4), outsideGrid: +mean((x) => x.outsideGridFrac).toFixed(4), knownShadow: +mean((x) => x.knownShadowFrac).toFixed(4), labSamples_obsFrac: lab };
  }
  res[name] = row; console.log(name, 'pass', row.base.pass, '->', row.cand.pass, 'min', row.base.minScore, '->', row.cand.minScore, '| unk', row.base.unkFrac, '->', row.cand.unkFrac, '| knownShadow', row.base.knownShadow, '->', row.cand.knownShadow);
  console.log('   base', JSON.stringify(row.base.labSamples_obsFrac)); console.log('   cand', JSON.stringify(row.cand.labSamples_obsFrac));
}
fs.writeFileSync(out, JSON.stringify(res, null, 1));
