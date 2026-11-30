"""Compose the Phase 3 documentation images from raw panels (build/p3img) and registration slices. python3 tests/tools/annotate_phase3.py build/p3img docs/images"""
import sys, os, json
from PIL import Image, ImageDraw, ImageFont
src, out = sys.argv[1], sys.argv[2]; PFX = sys.argv[3] if len(sys.argv) > 3 else "phase3_"; TAG = sys.argv[4] if len(sys.argv) > 4 else "SYNTHETIC placeholder thorax"; os.makedirs(out, exist_ok=True)
try: F = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 15)
except Exception: F = ImageFont.load_default()
def im(n): return Image.open(f"{src}/{n}.png").convert("RGB")
def sheet(rows, title, fn, cols=1):
    w = max(r[0].width for r in rows); cell = rows[0][0].height + 24; Hh = 34 + cell * ((len(rows) + cols - 1) // cols); S = Image.new("RGB", (w * cols, Hh), (20, 20, 24)); d = ImageDraw.Draw(S); d.text((8, 8), title, fill=(255, 255, 255), font=F)
    for i, (img, cap) in enumerate(rows):
        x, y = (i % cols) * w, 34 + (i // cols) * cell; S.paste(img, (x, y + 22)); d.text((x + 6, y + 3), cap, fill=(255, 230, 140), font=F)
    S.save(f"{out}/{fn}")
NOTE = "Composite model: Duke heart + " + TAG + " (NOT a single patient CT).  Left: echo / Right: anatomy labels"
V = ["A4C", "A2C", "A3C", "PLAX"]; sheet([(im("heartonly_" + k), f"{k}  heart-only (Phase 2)") for k in V] + [(im("view_" + k), f"{k}  thorax composite (Phase 3)") for k in V], "Standard views: heart-only vs thorax-composite. " + NOTE, PFX + "views_compare_1.png", cols=2)
V = ["PSAX_AV", "PSAX_MV", "PSAX_PM", "PSAX_AP"]; sheet([(im("heartonly_" + k), f"{k}  heart-only") for k in V] + [(im("view_" + k), f"{k}  thorax composite") for k in V], "Parasternal short-axis views. " + NOTE, PFX + "views_compare_2.png", cols=2)
sheet([(im("view_SC4C"), "Subcostal 4-chamber via the liver"), (im("view_IVC_LONG"), "IVC long axis (subcostal)"), (im("view_IVC_RA"), "IVC - RA junction")], "Subcostal windows. " + NOTE, PFX + "subcostal_ivc.png", cols=1)
sheet([(im("occl_gap"), "Intercostal / sternal-edge gap: heart visible"), (im("occl_bone"), "Beam through rib: acoustic shadow"), (im("occl_lung"), "Beam through lung: heart not visible")], "Rib / lung occlusion (educational approximation: bone Z=7, lung Z=0.26, 3 dB/mm). " + NOTE, PFX + "occlusion.png", cols=1)
if os.path.exists("build/thorax/reg_slices.png"): Image.open(os.environ.get("REG", "build/thorax/reg_slices.png")).save(f"{out}/{PFX}registration.png")
print(os.listdir(out))
