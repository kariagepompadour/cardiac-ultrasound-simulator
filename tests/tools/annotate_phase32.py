"""Compose the Phase 3.2 review images from raw panels.  python3 tests/tools/annotate_phase32.py build/p32img docs/images [case_label]"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
src, out = sys.argv[1], sys.argv[2]; CASE = sys.argv[3] if len(sys.argv) > 3 else "s0999"; os.makedirs(out, exist_ok=True)
try: F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 15)
except Exception: F = ImageFont.load_default()
info = json.load(open(f"{src}/info.json"))
def im(n): return Image.open(f"{src}/{n}.png").convert("RGB")
def sheet(rows, title, fn, cols=1):
    w = rows[0][0].width; cell = rows[0][0].height + 24; Hh = 34 + cell * ((len(rows) + cols - 1) // cols); S = Image.new("RGB", (w * cols, Hh), (20, 20, 24)); d = ImageDraw.Draw(S); d.text((6, 8), title, fill=(255, 255, 255), font=F)
    for i, (img, cap) in enumerate(rows):
        x, y = (i % cols) * w, 34 + (i // cols) * cell; S.paste(img, (x, y + 22)); d.text((x + 6, y + 3), cap, fill=(255, 230, 140), font=F)
    S.save(f"{out}/{fn}")
NOTE = f"Composite: Duke heart + TotalSegmentator v2 {CASE} thorax (NOT a single-patient CT). Left echo, right labels"
NAMES = ["PLAX", "PSAX_AV", "PSAX_MV", "PSAX_PM", "PSAX_AP", "A4C", "A2C", "A3C", "SC4C", "IVC_LONG", "IVC_RA"]
man = json.load(open("app/data/thorax_manifest.json"))["views"]
sheet([(im("views_" + k), f"{k}  fixed probe: {man[k]['fixed_probe_eval']['phases_pass']}/30 phases pass  heart visible {info['views'][k]:.2f}  incidence {man[k]['incidence_deg']:.0f} deg") for k in NAMES], "Phase 3.2: all 11 standard views (phase 8; PSAX_AV phase 3). " + NOTE, "phase32_views_all11.png", cols=2)
sheet([(im(f"sweep_{s['i']:02d}"), f"{s['leg']}  t={s['t']:.2f}  on skin={s['on_skin']}  heart visible {s['heart_visible']:.2f}") for s in info["sweep"]], "PLAX -> PSAX_AV -> MV -> PM -> AP: continuous sweep (poses interpolated between the searched views, probe re-snapped to the skin each step). " + NOTE, "phase32_plax_to_psax_sweep.png", cols=2)
sheet([(im("ivc_before_IVC_LONG"), "BEFORE (s1404, previous default): IVC long axis - interrupted"), (im("ivc_after_IVC_LONG"), f"AFTER ({CASE}): IVC long axis - continuous, flows into the right atrium"), (im("ivc_before_IVC_RA"), "BEFORE (s1404): IVC-RA junction"), (im("ivc_after_IVC_RA"), f"AFTER ({CASE}): IVC-RA junction")], "IVC long axis before / after (same pipeline, only the thorax case differs). " + NOTE, "phase32_ivc_before_after.png", cols=1)
print(os.listdir(out))
