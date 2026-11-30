# Mitral leaflets — cause analysis of "posterior leaflet longer than anterior" (Phase 5.1c, from Codex C4_detail)

Status: **diagnosis done, shipped geometry NOT changed.** An opt-in parameter `GEOM.mitral.coaptBow` (default 0 = identical to shipped) and the tool `tests/tools/mitral_leaflet_diag.mjs` were added. Not reviewed by an echocardiographer; the mesh is a supplemented (not dataset) structure.

## What was checked (30 phases, shipped model)
| question | finding |
|---|---|
| Codex numbers reproduced | mesh central arc: anterior 15.9–19.4 mm, posterior 18.3–26.2 mm (same as `codex_out/C4_detail`). Reversed vs. the usual normal pattern (BSE guideline: anterior ≈ 18–24, posterior ≈ 11–14 mm; definitions differ between papers, so only the ordering and rough size are compared). |
| 1 Assignment anterior/posterior | **Correct.** The anterior hinge faces the aortic valve (12–24° from the direction to the aortic centre, 13–15 mm from it); the posterior hinge is opposite (154–170°, 38–44 mm). |
| 2 Attachment range | Anterior leaflet attaches to 9 of 24 ring points = 37.5 % of the circumference (commissure at ring index 6.6 and 15.6); literature ≈ one third to 40 %. Intercommissural distance 21–31 mm vs. AP 25–32 mm. Plausible. |
| 3/4 Length and shape parameters | **The cause is the position of the closure line.** `_closedFree` puts the closed free edge on the straight chord between the two commissures (+ `yCoapt` = −0.10 R). Because the commissures lie ±67° from the anterior centre, that chord is 0.38 R toward the anterior side; the closure line ends up at **0.59–0.63 of the AP distance measured from the posterior hinge** (0.64 predicted analytically). The posterior leaflet therefore spans ~60 % of the AP distance and the anterior ~40 % — the opposite of the normal arrangement, where the closure line lies nearer the posterior annulus. Leaflet lengths are derived from that geometry, so the ordering reverses. |
| parameter sensitivity (open phases, posterior / anterior arc, mm) | shipped 18.3–19.0 / 15.9–16.1 · `lenFactor` post 1.1→1.0: post −1.5 only · `aMidPost` 6→4.5: post −0.7 · `kyPost` 0.68→0.5: post −0.2 · `antArc` 9→8: makes it worse. None of them fixes the ordering; shortening the posterior leaflet alone was therefore not attempted. |
| 5 Closure/opening | closure line is straight (flat seam) between the commissures; leaflets open by moving the free edges toward the ring (`kyAnt` 0.50, `kyPost` 0.68). Both tips are label 11 at all 30 phases (Codex). Not a proof of correct anatomy. |

## Proposed correction (tested as an experiment only)
Bow the closure line toward the posterior annulus while its ends stay on the commissures: `y −= coaptBow · R · sin(π s)`.

| coaptBow | line position (0 = post hinge) | open phases ant / post (mm) | closed phases ant / post (mm) | view check side effects (30 phases, thresholds unchanged) |
|---|---|---|---|---|
| 0 (shipped) | 0.6 | 15.9–16.1 / 18.3–19.0 | 16.6–19.4 / 22.0–26.2 | – |
| 0.2 | 0.5 | 18.2–18.5 / 16.4–16.7 | 18.9–22.0 / 19.7–24.1 | none (PLAX, A3C, A4C 30/30; PSAX_MV 14/30 unchanged) |
| 0.3 | 0.4–0.5 | 19.3–19.9 / 15.4–15.6 | 20.0–23.4 / 18.6–23.1 | A3C 29/30 (one phase: `MV_coaptation`) |
| 0.4 | 0.4 | 20.5–21.2 / 14.5–14.6 | 21.2–24.7 / 17.6–22.2 | A3C 29/30 |
| 0.45 | – | (not measured) | (not measured) | PLAX 28/30 (phases 4, 6: `MV_coaptation`); PSAX_MV 16/30 |
| 0.5 | 0.3–0.4 | 21.7–22.6 / 13.6–13.7 | 22.3–26.0 / 16.6–21.3 | not run separately |

Reading: bow ≈ 0.4–0.5 gives open-phase lengths in the range of the guideline (anterior 20–22, posterior 14) and the correct ordering in all 30 phases; the closed-phase posterior arc stays long (17–22 mm) because the displayed closed leaflet includes the vertical coaptation (rough) zone, so it is not comparable with the diastolic clinical measure.
The cost is that the image-based `MV_coaptation` check (contact ≥ 4 px, extent ≥ 3 mm in the 2D section) fails at one or two closed phases in A3C/PLAX: moving the line changes how the sealed leaflets are cut by those planes. **The thresholds were not relaxed and the geometry was not adopted**, because the right line position, the 3D leaflet shape and the contact criterion should be checked together (ideally by someone who knows the valve) rather than tuned to pass.

## Open items
- decide the target closure-line position (0.40–0.45 of AP from the posterior hinge is suggested by the literature ratio; needs a specialist's view);
- re-examine the `MV_coaptation` criterion for a bowed line (is the failure a real loss of coaptation or the detector?);
- check chordae attachments (material points of the leaflet meshes) and papillary geometry with the new lengths; PSAX_MV auto-judgement is not a goal of this change;
- reproduce with `node tests/tools/mitral_leaflet_diag.mjs 0 0.3 0.4`.

## Phase 5.2 investigation — basic mitral opening/closing (2026-11-30, user request after the 4-image review)

Tools: `tests/tools/mitral_open_diag.mjs` (3-D metrics, 30 phases), `tests/tools/mitral_motion_video.mjs <outDir> ['{"coaptBow":0.44,...}'] [frames]` (3-D valve-only view in the scan-plane pixel mapping + en-face view + synchronised 2-D echo PLAX/A3C; compose with PIL + ffmpeg).

Shipped model, 3-D (verified numerically):
- Leaflets DO separate: diastole (phases 14-29) tip separation 12-17 mm, free-edge orifice 300-385 mm² = 0.38-0.48 of the annulus area (~800 mm²); systole (phases 1-13) orifice 20-26 mm², central ant/post gap ~1 mm (designed 0.8 mm apposition gap).
- Open curve: MVC 0.8 %RR, MVO 43.3 %RR, 3 % ramp (derived+supplemented); mid-diastolic dips to 0.75-0.8 come from the LV dV/dt shape.
- BUT the open leaflets are short and flat: anterior arc 16 mm (posterior 19 mm — reversed vs. anatomy), open anterior tip height only 6.5 mm above the annulus plane (posterior 11.4 mm) because L is derived from the closed state with the closure line at 0.6-0.7 of AP from the posterior hinge, and kyAnt=0.5 pulls the tip inward. In a long-axis plane this reads as a short horizontal dash + a diagonal line, not a funnel.
- Closed en-face: anterior leaflet covers ~25 % of the orifice, posterior ~75 % (should be ~half/half).

2-D: the leaflets ARE rasterised (PLAX diastole: ant 46 / post 85 label cells) but only as thin 1-2 px lines, and the geometry above makes them look like two unrelated segments. Plane offset from the valve centre is 4-6 mm (inside the +-2 mm slab only for the central scallops).
PLAX vs A3C look alike because the two shipped presets are almost the same window: probe 10.7 mm apart, beam directions 10.5 deg apart, planes 4 deg apart (both are parasternal-type windows chosen by the acoustic-window search; there is no true apical A3C). This is a view-preset issue, not a leaflet bug (OPEN: decide whether to rename or to search a true apical window).

Opt-in candidate (NOT shipped; default GEOM unchanged): `{coaptBow 0.44, kyAnt 0.25, kyPost 0.45, kxOpen 0.2}` -> closure line 0.41 of AP, ant arc 21.8 / post 14.2 mm (open), tip height ant 14.4 / post 7.6 mm, tip separation 22 mm, orifice 0.64 of annulus (475 mm²). Image criteria / regression NOT re-run; MV_coaptation behaviour with bowed closure line is still the open item above.

### Phase 5.2 adoption (2026-11-30, user approval "改定案で取り込む")
`GEOM.mitral` defaults changed: `coaptBow 0 -> 0.44, kyAnt 0.50 -> 0.25, kyPost 0.68 -> 0.45, kxOpen 0.10 -> 0.20` (backup of the previous file: none in repo; previous values listed here). Thresholds and criteria NOT changed.
Measured after adoption (thorax views, fixed probe, 30 phases): A4C/A2C/SC4C/PSAX_AP/PSAX_PM/IVC 30/30 unchanged; **PLAX 29/30 (was 30), A3C 28/30 (was 30)** — only `MV_coaptation` fails: PLAX phase 0 (contact 3.5 < 4 px, valve just closing, open 0.14), A3C phase 0 (contact 2.8, extent 2.5) and phase 5 (extent 2.97 < 3 mm). coaptBow 0.36-0.42 gives 29-30/30 (not monotone) -> detector borderline, not tuned further. PSAX_AV 23 and PSAX_MV 14 unchanged; PSAX_MV diastolic fish-mouth was already 0/16 before this change (thorax views).
Unit tests after adoption: pytest 59 passed; node 62/65. Failing (NOT edited, awaiting decision): (19) "posterior leaflet is the more mobile one" — premise contradicts anatomy (anterior leaflet excursion is larger); (39) manifest `fixed_probe_eval` stats stale for A3C/PLAX (stored 30, fresh 28/29); (40) Duke-manifest PSAX_MV fish-mouth 5/16 -> 0/16 because the preset plane sits at the OLD tip level (new tips are 5-12 mm deeper; plane cuts mid-leaflet).

## Phase 5.2b — E-F-A opening curve and M-mode check (2026-11-30)

- `EFA` / `efaCurve()` in `app/js/structures.js`: the mitral opening scalar now follows a schematic E-F-A shape
  (E peak, partial closure F=0.55, A=0.85, then closure). MVO and MVC (50 % crossings) are kept at the data-derived
  times, so the valve temporal-order test (20) passes. The shape itself is **schematic, not data-derived**.
- Reason: with a single-scalar open/close curve the simulated M-mode shows no "M" (anterior leaflet) / "W" (posterior).
  With the E-F-A curve and the adopted leaflet geometry the anterior leaflet trace is M-like.
- Tools: `tests/tools/mitral_mmode.mjs` (M-mode image + traces; env `EFA=0` = old curve, `BDIR=dir` = B-mode frames with beam),
  `mitral_motion_video.mjs`, `mitral_open_diag.mjs`.
- Test status at this point: 62/65 pass. Failing, thresholds NOT relaxed: 19 (premise "anterior/posterior swing to
  opposite sides" contradicts anatomy), 39 (stored view stats differ from fresh evaluation after the geometry change),
  40 (PSAX_MV fish-mouth; the view plane needs re-aiming). These need the owner's decision.
- Correction: BSE guideline (PMC8495880) does list anterior leaflet 18–24 mm and posterior 11–14 mm. Numeric normal
  values for E-F slope / DE amplitude were not verified.
- Not validated by an echocardiographer / cardiologist. Educational prototype, not for diagnosis.
