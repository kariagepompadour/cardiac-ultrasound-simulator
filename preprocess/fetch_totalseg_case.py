#!/usr/bin/env python3
"""Fetch ONE TotalSegmentator-v2 dataset case (CT + the segmentations we need) without downloading the whole zip.
Standard library only.  Works on (a) a local zip (data_src/Totalsegmentator_dataset_small_v201.zip) or (b) a remote zip via HTTP Range.

  python3 preprocess/fetch_totalseg_case.py list   --zip data_src/Totalsegmentator_dataset_small_v201.zip
  python3 preprocess/fetch_totalseg_case.py fetch  --zip data_src/...zip --case s0123 --out data_src/case
  python3 preprocess/fetch_totalseg_case.py fetch  --url https://zenodo.org/records/10047263/files/Totalsegmentator_dataset_small_v201.zip?download=1 --case s0123 --out data_src/case
  (no --case: the script prints candidates; use `meta` to read meta.csv, if present, for age/sex/pathology columns)

Expected layout inside the zip (TotalSegmentator v2 dataset): sXXXX/ct.nii.gz, sXXXX/segmentations/<class>.nii.gz, meta.csv.
If the layout differs the `list` command shows what is actually there; `--match` takes a substring filter.
"""
import argparse, io, os, struct, sys, urllib.request, zlib

NEEDED = ["heart", "heart_atrium_left", "heart_atrium_right", "heart_ventricle_left", "heart_ventricle_right", "aorta", "inferior_vena_cava", "pulmonary_artery",
          "lung_upper_lobe_left", "lung_lower_lobe_left", "lung_upper_lobe_right", "lung_middle_lobe_right", "lung_lower_lobe_right", "liver", "sternum", "costal_cartilages",
          "skin", "subcutaneous_fat", "torso_fat", "skeletal_muscle", "esophagus", "trachea", "spleen", "stomach", "vertebrae_T8", "vertebrae_T9", "vertebrae_T10", "vertebrae_T11", "vertebrae_T12",
          "autochthon_left", "autochthon_right", "scapula_left", "scapula_right", "clavicula_left", "clavicula_right", "portal_vein_and_splenic_vein", "brachiocephalic_trunk"] \
         + [f"rib_{s}_{i}" for s in ("left", "right") for i in range(1, 13)]


class Src:
    def __init__(self, zip_path=None, url=None):
        self.path, self.url = zip_path, url
        if zip_path: self.f = open(zip_path, "rb"); self.f.seek(0, 2); self.size = self.f.tell()
        else:
            req = urllib.request.Request(url, headers={"Range": "bytes=0-0"}); r = urllib.request.urlopen(req)
            cr = r.headers.get("Content-Range"); self.size = int(cr.split("/")[1]) if cr else int(r.headers["Content-Length"])
    def read(self, off, n):
        if self.path: self.f.seek(off); return self.f.read(n)
        req = urllib.request.Request(self.url, headers={"Range": f"bytes={off}-{off + n - 1}"})
        last = None
        for _ in range(5):
            try: return urllib.request.urlopen(req, timeout=120).read()
            except Exception as e: last = e
        raise last


def central_directory(src):
    tail = src.read(max(0, src.size - 70000), min(src.size, 70000))
    i = tail.rfind(b"PK\x05\x06")
    if i < 0: raise SystemExit("EOCD not found")
    _, _, _, n, _, csize, coff, _ = struct.unpack("<IHHHHIIH", tail[i:i + 22])
    if coff == 0xFFFFFFFF or n == 0xFFFF:                                  # zip64
        j = tail.rfind(b"PK\x06\x07", 0, i); loc = struct.unpack("<IIQI", tail[j:j + 20]); z64 = src.read(loc[2], 56)
        _, _, _, _, _, _, n, _, csize, coff = struct.unpack("<IQHHIIQQQQ", z64)
    cd = src.read(coff, csize); out = []; p = 0
    while p < len(cd) and cd[p:p + 4] == b"PK\x01\x02":
        (_, _, _, flag, method, _, _, crc, cs, us, nl, el, cl, _, _, _, lho) = struct.unpack("<IHHHHHHIIIHHHHHII", cd[p:p + 46])
        name = cd[p + 46:p + 46 + nl].decode("utf8", "replace"); ex = cd[p + 46 + nl:p + 46 + nl + el]
        q = 0
        while q + 4 <= len(ex):                                            # zip64 extra
            tid, sz = struct.unpack("<HH", ex[q:q + 4])
            if tid == 1:
                v = ex[q + 4:q + 4 + sz]; k = 0
                if us == 0xFFFFFFFF: us = struct.unpack("<Q", v[k:k + 8])[0]; k += 8
                if cs == 0xFFFFFFFF: cs = struct.unpack("<Q", v[k:k + 8])[0]; k += 8
                if lho == 0xFFFFFFFF: lho = struct.unpack("<Q", v[k:k + 8])[0]
            q += 4 + sz
        out.append(dict(name=name, method=method, csize=cs, usize=us, off=lho)); p += 46 + nl + el + cl
    return out


def extract(src, e, dest):
    h = src.read(e["off"], 30); nl, el = struct.unpack("<HH", h[26:30]); start = e["off"] + 30 + nl + el
    os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
    d = zlib.decompressobj(-15) if e["method"] == 8 else None; pos = 0
    with open(dest, "wb") as o:
        while pos < e["csize"]:
            n = min(8 << 20, e["csize"] - pos); b = src.read(start + pos, n); pos += n
            o.write(d.decompress(b) if d else b)
        if d: o.write(d.flush())


def main():
    ap = argparse.ArgumentParser(); ap.add_argument("cmd", choices=["list", "fetch", "meta"]); ap.add_argument("--zip"); ap.add_argument("--url")
    ap.add_argument("--case"); ap.add_argument("--out", default="data_src/case"); ap.add_argument("--match", default=""); ap.add_argument("--all-segs", action="store_true")
    a = ap.parse_args(); src = Src(a.zip, a.url); ents = central_directory(src)
    if a.cmd == "list":
        cases = sorted({e["name"].split("/")[0] for e in ents if "/" in e["name"]}); print(len(ents), "entries;", len(cases), "top-level folders"); print(" ".join(cases[:200]))
        for e in ents[:15]: print(e["name"], e["usize"])
        return
    if a.cmd == "meta":
        m = [e for e in ents if e["name"].endswith("meta.csv")]
        if not m: raise SystemExit("meta.csv not found")
        extract(src, m[0], os.path.join(a.out, "meta.csv")); print("wrote", os.path.join(a.out, "meta.csv")); return
    if not a.case: raise SystemExit("--case sXXXX required")
    want = []
    for e in ents:
        n = e["name"]
        if not n.startswith(a.case + "/") or n.endswith("/"): continue
        base = os.path.basename(n); stem = base.replace(".nii.gz", "")
        if base == "ct.nii.gz" or a.all_segs and "segmentations" in n or stem in NEEDED: want.append(e)
    tot = sum(e["csize"] for e in want); print(f"{len(want)} files, {tot / 1e6:.1f} MB compressed")
    for e in want:
        dest = os.path.join(a.out, a.case, os.path.relpath(e["name"], a.case)); extract(src, e, dest); print("  ", e["name"], e["usize"])
    print("done ->", os.path.join(a.out, a.case))


if __name__ == "__main__": main()
