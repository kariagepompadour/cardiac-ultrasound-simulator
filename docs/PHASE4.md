# Phase 3.3 / Phase 4 report

Status: review candidate. **No commit / push / public deploy has been done.** Specialist (echocardiographer) review has **not** been done.
The thorax is TotalSegmentator v2 case s0999 plus the Duke 4D heart (pm0008), joined by a similarity transform. It is a composite, not a single-patient CT.

## Phase 3.3 (summary)
| Item | Result | Where |
|---|---|---|
| A. `curPose()` snap failure | No raw-coordinate scan in thorax mode. On failure the app restores the last good offset, widens the search, resets, or stops (no render, "probe not on skin" state). 4 negative tests (first failure, after view switch, wide re-search failure, at thorax toggle) | `app/js/thorax.js resolveProbePose`, `tests/phase33.test.mjs` |
| B. CT-range unknown | New label 34 = unknown (outside CT FOV), separate from label 0 (imaged air). Beam treats 34 as no information (not air). Probe is kept ≥ 6 mm from the cut plane; view search rejects such poses. No tissue is extended artificially. | `ingest_totalseg.py`, `engine.js`, `thorax.js` |
| C. sternum / cartilage overlap | Registration was **not** changed: a refinement (`--refine-bone`) was tried and broke good views (A3C 30→0, PSAX_AV 23→13), so it was rejected. Instead bone labels (rib, cartilage, sternum, spine) are kept where the heart union would have overwritten them (`--keep-bone`). Duke and ribs/lungs are not deformed or deleted. | `docs/images/phase33_*`, manifest `registration.bone_refine` |
| D. aorta connection | The Duke aortic root lies ~20 mm off the CT ascending aorta / arch. A geodesic bridge through soft tissue ∪ heart union ∪ aorta voxels connects the lumen without overwriting lung/bone. **Remaining limit:** the connection has a thin neck (≤ 1 mm radius) and the composite is geometrically inconsistent there. IVC unchanged. | `experiments/phase3_3/aorta_continuity_*.json` |
| E. real-UI PLAX→PSAX sweep | Reaches PLAX, AV, MV, PM, AP through the real UI (17 checks). AV→MV leg is now ~12 mm / 27° tilt (was 53 mm / 46°); the whole chain ~36 mm. | `tests/e2e_sweep.mjs`, `experiments/phase3_3/e2e_sweep.log` |

## Phase 4
### A. References for the 11 views (no images copied; only text criteria)
- ASE, *Guidelines for performing a comprehensive TTE in adults* (https://www.asecho.org/guideline/comprehensive-tte-in-adults/)
- JSE (Japan Society of Echocardiography) educational material
- CAMUS dataset (view definitions only; no CAMUS images are bundled)
Licenses of any third-party images could not be verified, so none are included.
The automatic view checks (`viewcheck.js`) are **regression tests only**; they are not clinical validation.

### B. 11-view table (fixed probe pose, 30 phases, `fixed_probe_eval`)
| View | Required structures | Pass phases | Note |
|---|---|---|---|
| PLAX | LV, LVOT, AV, MV, LA, aortic root, RV anterior | 30/30 | left parasternal probe (screen orientation follows the app display convention) |
| PSAX_AV | AV "Mercedes", RVOT, LA, RA | 23/30 | AV annulus moves ~7 mm; open phases are marginal |
| PSAX_MV | MV fish-mouth, LV, RV | **14/30** | plane normal ~28–30° off the valve normal; diastolic fish-mouth is found in several phases, not all |
| PSAX_PM | LV with 2 papillary muscles | 30/30 | |
| PSAX_AP | LV apical short axis | 30/30 | |
| A4C / A2C / A3C | 4 chambers+MV/TV; LV+LA; LVOT+AV | 30/30 each | foreshortening not fully eliminated: LV long axis is 20–23 % shorter in the source data (data property) |
| SC4C | 4 chambers through liver | 30/30 | |
| IVC_LONG / IVC_RA | IVC into RA | 30/30 | |

### C. PSAX_AV near-field liver (cause separation)
Compared: dome height, probe position, registration, plane orientation, rendering/labels (`experiments/phase3_3/psax_av_liver.mjs`, `docs/images/phase33_psax_av_before_after.png`). The liver label was **not** deleted. The cause was a combination of probe position/plane orientation (the search had no penalty for beam axis and liver fraction); the view search now has `PENALTY=1` (beam-axis centring ≤ 10°, liver fraction > 2 % penalised) and `ORIENT=1` (plane normal vs valve normal). Registration was not changed.

### D. PSAX_MV
Fish-mouth orifice in diastole and closure in systole are visible in the cycle sheet; the leaflet ring is somewhat bright/thick. Only 14/30 phases pass the automatic criteria. **Unresolved.**

### E. Free scanning
Common 4D anatomy with continuous arbitrary-plane rendering; `tests/phase33.test.mjs` and `check_continuous_scan.mjs` (smoothed incidence) check continuity.

### B-mode quality (this step) — display-only changes
All of these change rendering only; no label, anatomy or registration was changed. `legacy: true` in the render options reproduces the Phase 3.2 look. Same case, probe, phase, gain and depth for before/after.
1. Thorax label lookup smoothing (weighted majority of the 8 surrounding voxels; bone, cartilage, sternum, spine, lung and unknown get a ×2.2 weight so thin ribs are not eroded). Reduces 2 mm stair-stepping. Not a geometric change.
2. Border echo scaled by interface type: blood↔muscle ×0.55, other blood borders ×0.8, muscle↔non-muscle ×1.25.
3. Leaflets/chordae: surface amplitude 0.62→0.50, chordae 0.30→0.24, incidence floor 0.30→0.15. An elevation fade was tried and **disabled** because it lowered A4C mitral coaptation detection (8/10 phases).
Known remaining: chest wall still shows mild terraces; bright pericardial borders; blood is not fully anechoic everywhere (speckle/noise floor unchanged).

**Speckle tracking:** speckle is still spatially fixed (does not follow tissue). The 4D motion field is interpolated between 30 phases, and its per-voxel reliability was not validated; following the tissue with speckle would risk flicker/artefacts. Not implemented. There is no per-frame random flicker.

Images: `docs/images/phase4/views_before.png`, `views_after.png`, `beat_{PLAX,A4C,PSAX_AV,PSAX_MV}_before_after.gif` (left Phase 3.2 look, right Phase 4 look).

### 3D / usability / performance
No 3D engine change (no real-GPU measurement yet). Performance on a real GPU is **unmeasured**; run `node tests/perf_thorax.mjs` and the in-app timing on a Mac / Windows browser and record the result in `docs/PERFORMANCE.md`.

## Response table to the review comments
| Comment | Status |
|---|---|
| Keep s0999 | kept |
| 3.3-A … E | done, limits above |
| 4-A references | recorded; images not used |
| 4-B 11 views | table above; PSAX_MV/AV below target |
| 4-C liver | cause separated, label kept |
| 4-D PSAX_MV | partial |
| 4-E free scan | verified by tests |
| B-mode quality | display-only improvements; speckle tracking not done |
| Real-GPU performance | not measured |

## Unresolved (also in UNRESOLVED.md)
aorta composite inconsistency (~20 mm offset, thin neck) and its effect on PLAX/A3C not quantified; PSAX_MV 14/30 and PSAX_AV 23/30; real-GPU performance; specialist review.
