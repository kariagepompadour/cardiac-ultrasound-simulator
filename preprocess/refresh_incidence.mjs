// Re-computes the stored probe incidence of every view in thorax_manifest.json with the current (robust) skin normal.   usage: node preprocess/refresh_incidence.mjs <appDataDir>
import fs from 'node:fs'; import path from 'node:path';
import { loadThorax } from '../tests/tools/node_bundle.mjs';
import { makePose, v3 } from '../app/js/engine.js';
import { snapPoseToSkin, skinNormal } from '../app/js/thorax.js';
const dir = process.argv[2]; const th = loadThorax(path.resolve(dir)); const f = path.join(dir, 'thorax_manifest.json'), m = JSON.parse(fs.readFileSync(f, 'utf8'));
for (const [k, v] of Object.entries(m.views)) { const sp = snapPoseToSkin(th, makePose(v.p, v.e1, v.d)); if (!sp) throw new Error(k + ': no skin entry'); const n = skinNormal(th, sp.p); v.incidence_deg = +(Math.acos(Math.max(-1, Math.min(1, -v3.dot(n, sp.d)))) * 180 / Math.PI).toFixed(1); }
m.incidence_normal_method = 'centroid of body voxels in an 8 mm sphere (Phase 3.3)'; fs.writeFileSync(f, JSON.stringify(m, null, 1)); console.log('refreshed', Object.fromEntries(Object.entries(m.views).map(([k, v]) => [k, v.incidence_deg])));
