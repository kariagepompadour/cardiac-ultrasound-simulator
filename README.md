# Cardiac Ultrasound Simulator (prototype)

<table>
<tr>
<td valign="top" width="480">

日本語版: [README_JA.md](README_JA.md)

A browser-based educational echocardiography simulator. It continuously generates B-mode-like tomograms from a **4D beating-heart model** (Duke 4D Heart labelmaps, case pm0008) according to probe position, tilt and rotation, and shows the same 4D anatomy in 3D with the scan plane in the same coordinates.

**Live demo:** https://cardiac-ultrasound-simulator.onrender.com - hosted on a free plan, so the first load after idle can take about a minute.

</td>
<td valign="top" width="320">

<img src="docs/images/poster_en.jpeg" width="320" alt="Cardiac Ultrasound Simulator - use your phone as a probe">

</td>
</tr>
</table>

> **Development-stage educational prototype - not for diagnosis.** The valve leaflets and the timing of valve opening/closing are schematic (supplemented from textbook geometry, not measured from CT), and the heart/thorax is a composite of two datasets, not a single patient. Not clinically validated. Some internal unit tests still fail (see `docs/C4_MITRAL.md`, `docs/UNRESOLVED.md`). Feedback on the beating motion and mitral valve opening/closing is welcome.

**Bug reports & feedback:** use the "📮 Feedback" button in the app, or [this form](https://docs.google.com/forms/d/e/1FAIpQLSeFubPbCMs8x3hFxMKXE5KsN56Ke3uGzG4L-SAMbI5nE-nPog/viewform) (we cannot promise individual replies)

> **Composite anatomical model, NOT a single patient's CT:** the heart is the Duke 4D Heart (case pm0008); the thorax (skin, chest wall, ribs, costal cartilage, sternum, lungs, diaphragm, liver, aorta, IVC) comes from **one real CT case (`s0999`) of the TotalSegmentator v2 dataset** and is registered to the Duke heart (the heart is never moved or deformed). 3.6% of the Duke heart (union of 30 phases; mean 2.4%, max 3.1%) lies inside the CT's lung/bone/liver after registration; the diaphragm is estimated, the body surface/fat/muscle come from HU thresholds, vessel continuity uses bridging tubes. Acoustic windows are an educational approximation; **in this subject the parasternal short-axis views are obtained in only some of the cardiac phases with a fixed probe (the fraction differs by level and has not been re-measured after the latest mitral-valve change), and PLAX can be rotated/tilted continuously into the PSAX levels**. Case selection and verification: `docs/PHASE3_2.md`. The previous default case is available with `?thorax=s1404`, a hand-built synthetic thorax with `?thorax=synthetic`. Valve-leaflet shapes are supplemented from textbook geometry (not CT). Not clinically validated. Heart-only Phase 2 behaviour: `Thorax` checkbox off / `?thorax=0`.

## Run locally
```bash
python3 app/serve.py          # then open http://127.0.0.1:8000/
```
(Opening `index.html` via `file://` does not work: the data bundle is fetched.) Needs a browser with WebGL2 for the 3D view (the echo image works without it).

## Features
- 3D heart (WebGL2 ray-marching of the label volume), probe body and scan sector in the same RAS coordinates
- Probe: slide / elevation / beam-axis translation, rotate, tilt, fan; sector B-mode (arc-shaped range, speckle, attenuation, TGC)
- Real-time arbitrary-plane rendering from the 4D model (not fixed pictures); beating, pause/resume, heart-rate change, manual phase
- Anatomical label ON/OFF, echo / anatomy-section toggle, valve-annulus overlay, valve leaflets (mitral / aortic / tricuspid / pulmonic), chordae and papillary muscles shown in both the echo image and the 3D view (same meshes, any probe pose), in-app benchmark button; the 2D echo keeps working if WebGL2 is unavailable
- **Phase 3 thorax:** the probe is constrained to the body surface (cannot enter the body; the standard-view buttons move it to a skin pose); ribs / sternum cast acoustic shadows, lungs block the beam, liver / diaphragm / IVC are imaged; 3D layers (body surface / bone / lungs / liver / vessels / heart) toggle individually, cut-away kept
- Standard views (11): A4C, A2C, A3C, PLAX, PSAX (apex / papillary / mitral / aortic levels), **SC4C via the liver, IVC long axis, IVC-RA junction**. Some views do not hold for all 30 phases with a fixed probe (see docs/THORAX.md)

Keys: `Space` pause/resume, `Q/E` rotate, `Shift+arrows` slide/elevate, `Shift+[ ]` along beam, `1-9`, `0`, `-` standard views, `R` reset, `, .` step phase, `Alt/Option + drag` on the echo image = tilt/fan.

## Phone as a probe (optional)
The PC page can pair with a smartphone and use its orientation sensor as the probe (QR code + 6-digit code, approved on the PC). Hold the phone upright as if the beam leaves its bottom edge, tap the upper half to set the reference (0 deg), then tilt/rotate/fan follow. The "beam axis" diagram on the PC shows the current angles relative to that reference. Orientation values are relayed through the server (`app/relay.py`); pairings are kept in memory only and are lost when the server restarts. **Not yet tested on real phones**: axis directions and ergonomics may need adjustment.

## Tests
```bash
./run_tests.sh               # Python (52) + JS (89 of 92 pass: engine 15 / structures 27 / thorax 20 / doppler 27; 3 known mitral-related failures, see docs/UNRESOLVED.md)
E2E=1 ./run_tests.sh         # + browser E2E (needs the server running, playwright, Chrome)
```
Results, measured-vs-assumed separation and limits: [docs/REVIEW_RESPONSE.md](docs/REVIEW_RESPONSE.md), [docs/PERFORMANCE.md](docs/PERFORMANCE.md), [docs/UNRESOLVED.md](docs/UNRESOLVED.md).

## Docs
[ARCHITECTURE](docs/ARCHITECTURE.md) · [DATA_SOURCES](docs/DATA_SOURCES.md) · [REVIEW_RESPONSE](docs/REVIEW_RESPONSE.md) · [PERFORMANCE](docs/PERFORMANCE.md) · [STRUCTURES](docs/STRUCTURES.md) · [THORAX](docs/THORAX.md) · [UNRESOLVED](docs/UNRESOLVED.md) · [NEXT_PHASE](docs/NEXT_PHASE.md)

## Data and attribution
Anatomy: **Duke-Heart-4DLabelmaps** (derived from PROMISE-trial CT), CC BY - Dr. W. Paul Segars, Center for Virtual Imaging Trials, Duke University. Cite: Malin EJ et al., *Med Phys* 2025;52(7):e17945, doi:10.1002/mp.17945. The bundle in `app/data/` is a processed derivative (ROI crop, SDF temporal interpolation 10 → 30 phases, 1 mm resampling). Original CT data and intermediates are not in this repository; see [docs/DATA_SOURCES.md](docs/DATA_SOURCES.md) for how to re-acquire and rebuild.

Thorax (default, case s0999): **TotalSegmentator v2 dataset**, CC BY 4.0 - Wasserthal J et al., *Radiology: Artificial Intelligence* 2023;5(5):e230024 (Zenodo 10047292; code: github.com/wasserth/TotalSegmentator). The `?thorax=synthetic` placeholder contains no data from it.

Third-party code bundled in `app/vendor/`: **qrcode.js** (davidshimjs, MIT; license in `app/vendor/LICENSE-qrcodejs`), used only to draw the pairing QR code.

## Related tools
- [abdominal-ultrasound-simulator](https://github.com/kariagepompadour/abdominal-ultrasound-simulator) - the author's educational abdominal ultrasound simulator (this project reuses its operation scheme and rendering ideas; separate codebase)
- [Echosim](https://github.com/peterdoubell/Echosim) - an in-browser echocardiography trainer with a signed-distance-field heart and closed-loop circulation (MIT). Design reference for the valve models (MIT; concepts only, no code copied; attribution kept)

- [TotalSegmentator](https://github.com/wasserth/TotalSegmentator) - automatic CT segmentation (Apache-2.0); its dataset is the intended source of a real thorax here

## Phase 4.1 / Phase 5 (educational, non-diagnostic)
- Synthetic ECG strip synchronised with the cardiac cycle (not patient data; electrical and mechanical events are not assumed simultaneous), live M-mode from the current probe pose, calipers, LV dimensions / wall thickness / FS, IVC diameter, and Simpson biplane EF (manual tracing preferred; the automatic trace is a labelled reference). The 2-D result is intentionally **not** forced to match the 3-D model reference.
- Composite anatomical model (Duke heart + CT thorax) and synthetic ECG; **not clinically validated**. Aortic connection is still unresolved and no aortic flow is shown. See `docs/PHASE4_1.md`, `docs/PHASE5.md`, `docs/UNRESOLVED.md`.

## License
App code: MIT, Copyright (c) 2026 Kariage POMPADOUR Entertainment Corporation. External code and anatomical data keep their own licenses (see above).

## Phase 5.1 (measurement validity, educational)
Measurement checks now use the 3-D anatomy: IVSd vs LVPWd (septum vs free wall), FS only for a corresponding ED/ES pair, Simpson trace evaluation against the model with located feedback (no auto-correction), A4C/A2C pairing by probe pose and anatomy, a state lock during a measurement, acoustic-path validity (CT-unknown / shadow), and a separate M-mode state. The automatic reference contour is a model-based reference, not clinically verified; **it has not been clinically validated**. 2D-vs-3D volume differences are reported as they are (no correction factor). Details: `docs/PHASE5_1.md`, `docs/PHASE5_1_SIMPSON.md`; open items: `docs/UNRESOLVED.md`.

## Colour Doppler (schematic, educational)
Tick "Colour Doppler (schematic)" under the echo image to overlay colour flow on the diastolic mitral and tricuspid inflow jets (red = toward the probe, blue = away, BART), with Nyquist aliasing, baseline shift and colour gain controls. The flow rates come from the ventricular label volumes and the valve timing of the data bundle; the **jet shape is an illustrative assumption**, not a measurement or CFD. Systolic ejection and abnormal flow (regurgitation, stenosis) are not modelled, and it has not been clinically validated. Details and limitations: `docs/DOPPLER.md`.
