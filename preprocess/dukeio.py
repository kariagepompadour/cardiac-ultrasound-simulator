"""Duke 4D Heart I/O with explicit validation (Phase 0.1).

Handles review items 1, 2, 5, 7:
  1. Markups JSON ``coordinateSystem`` is read and honoured (LPS -> RAS by flipping x,y).
  2. Affine / shape of every phase is recorded and compared; frames on different grids are
     resampled onto a common physical grid (``to_common_grid``).
  5. Voxel size = column norms of the affine, voxel volume = |det(affine[:3,:3])|
     (never ``diag(affine)``).
  7. Duplicate / missing / out-of-order phases are detected; nothing is silently overwritten.

World frame used everywhere in this project: NIfTI "RAS+" millimetres
(+x = patient Right, +y = Anterior, +z = Superior).
"""
from __future__ import annotations

import glob
import hashlib
import json
import os
import re
from dataclasses import dataclass, field

import nibabel as nib
import numpy as np
from scipy.ndimage import map_coordinates

NAME_RE = re.compile(r"_g(?P<g>\d+)_s(?P<s>[\d.]+)_(?P<rest>.*?)_labelmap\.nii\.gz$")


class DukeDataError(RuntimeError):
    """Raised for data problems that must not be silently ignored."""


@dataclass
class FrameInfo:
    case: str
    path: str
    phase_pct: int            # "gNNN" in the file name = % of the R-R interval
    spacing_tag: str          # "sX.XXX" in the file name (nominal slice spacing)
    is_ref: bool              # high-resolution reference frame (not a regular phase)
    shape: tuple = ()
    affine: np.ndarray = None
    voxel_mm: tuple = ()
    voxel_volume_mm3: float = 0.0
    sha256: str = ""
    landmark_path: str = ""


def sha256_file(path: str, chunk: int = 1 << 20) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while True:
            b = f.read(chunk)
            if not b:
                break
            h.update(b)
    return h.hexdigest()


def voxel_sizes(affine: np.ndarray) -> np.ndarray:
    """Voxel size along each array axis = norm of the corresponding affine column."""
    return np.linalg.norm(affine[:3, :3], axis=0)


def voxel_volume(affine: np.ndarray) -> float:
    return float(abs(np.linalg.det(affine[:3, :3])))


def scan_case(case_dir: str, with_hash: bool = False) -> list[FrameInfo]:
    """List every labelmap of a case with header information (no voxel data is read)."""
    case = os.path.basename(os.path.normpath(case_dir))
    out = []
    for f in sorted(glob.glob(os.path.join(case_dir, "*_labelmap.nii.gz"))):
        m = NAME_RE.search(os.path.basename(f))
        if not m:
            raise DukeDataError(f"unrecognised file name: {f}")
        im = nib.load(f)
        aff = np.array(im.affine, float)
        lm = f.replace("_labelmap.nii.gz", "_landmark.mrk.json")
        out.append(FrameInfo(
            case=case, path=f, phase_pct=int(m["g"]), spacing_tag=m["s"],
            is_ref="_ref_" in os.path.basename(f), shape=tuple(int(v) for v in im.shape),
            affine=aff, voxel_mm=tuple(float(v) for v in voxel_sizes(aff)),
            voxel_volume_mm3=voxel_volume(aff), sha256=sha256_file(f) if with_hash else "",
            landmark_path=lm if os.path.exists(lm) else ""))
    if not out:
        raise DukeDataError(f"no labelmaps in {case_dir}")
    return out


def select_timeline(frames: list[FrameInfo], spacing_tag: str | None = None,
                    expected_step: int = 10) -> list[FrameInfo]:
    """Pick one frame per regular phase. Raises on duplicates / gaps instead of overwriting.

    ``spacing_tag`` (e.g. "2.000") restricts to one reconstruction; if several frames still
    share a phase the call fails and the caller must decide explicitly.
    """
    reg = [f for f in frames if not f.is_ref]
    if spacing_tag is not None:
        reg = [f for f in reg if f.spacing_tag == spacing_tag]
    by = {}
    for f in reg:
        by.setdefault(f.phase_pct, []).append(f)
    dups = {g: [os.path.basename(x.path) for x in v] for g, v in by.items() if len(v) > 1}
    if dups:
        raise DukeDataError(f"duplicate phases (choose spacing_tag explicitly): {dups}")
    phases = sorted(by)
    expect = list(range(0, 100, expected_step))
    missing = [g for g in expect if g not in phases]
    if missing:
        raise DukeDataError(f"missing phases {missing}; have {phases}")
    # phase 100 duplicates phase 0 of the next cycle - keep out of the periodic timeline
    return [by[g][0] for g in phases if g in expect]


def timeline_report(frames: list[FrameInfo]) -> dict:
    """Machine-readable summary used by tests/docs (does not raise)."""
    reg = [f for f in frames if not f.is_ref]
    by = {}
    for f in reg:
        by.setdefault((f.phase_pct, f.spacing_tag), []).append(os.path.basename(f.path))
    phases = sorted({f.phase_pct for f in reg})
    return dict(
        case=frames[0].case,
        phases=phases,
        refs=[f.phase_pct for f in frames if f.is_ref],
        duplicates={f"{g}@s{s}": v for (g, s), v in by.items() if len(v) > 1},
        spacing_tags=sorted({f.spacing_tag for f in reg}),
        shapes=sorted({str(f.shape) for f in reg}),
        same_affine=all(np.allclose(f.affine, reg[0].affine, atol=1e-4) for f in reg),
        same_shape=all(f.shape == reg[0].shape for f in reg),
    )


def read_landmarks(path: str) -> dict[str, np.ndarray]:
    """Read a Slicer markups JSON into RAS millimetres, honouring ``coordinateSystem``."""
    d = json.load(open(path))
    m = d["markups"][0]
    cs = str(m.get("coordinateSystem", "")).upper()
    if cs in ("LPS", "1"):
        flip = np.array([-1.0, -1.0, 1.0])
    elif cs in ("RAS", "0"):
        flip = np.array([1.0, 1.0, 1.0])
    else:
        raise DukeDataError(f"unsupported/missing coordinateSystem {cs!r} in {path}")
    out = {}
    for p in m["controlPoints"]:
        lab = p["label"]
        if lab in out:
            raise DukeDataError(f"duplicate landmark label {lab!r} in {path}")
        out[lab] = np.array(p["position"], float) * flip
    return out


def load_frame(info: FrameInfo):
    """Return (labels uint8 [i,j,k], affine, landmarks RAS)."""
    im = nib.load(info.path)
    a = np.asarray(im.dataobj)
    if a.dtype.kind == "f":
        if not np.allclose(a, np.round(a)):
            raise DukeDataError(f"non-integer labels in {info.path}")
    a = a.astype(np.uint8)
    lm = read_landmarks(info.landmark_path) if info.landmark_path else {}
    return a, np.array(im.affine, float), lm


def to_common_grid(a: np.ndarray, affine: np.ndarray, ref_affine: np.ndarray,
                   ref_shape: tuple) -> np.ndarray:
    """Nearest-neighbour resample of a label volume onto the reference voxel grid."""
    ii = np.stack(np.meshgrid(*[np.arange(n) for n in ref_shape], indexing="ij"), -1).reshape(-1, 3)
    world = ii @ ref_affine[:3, :3].T + ref_affine[:3, 3]
    vox = (world - affine[:3, 3]) @ np.linalg.inv(affine[:3, :3]).T
    out = map_coordinates(a, vox.T, order=0, mode="constant", cval=0)
    return out.reshape(ref_shape).astype(np.uint8)


def load_timeline(case_dir: str, spacing_tag: str | None = None):
    """Load a whole cycle on one common grid.

    Returns dict(labels=[N,i,j,k] uint8, affine, phases, landmarks=[N dict], frames=[FrameInfo],
    resampled=[bool]). The first frame defines the grid; others are resampled only if their
    affine/shape differ (recorded in ``resampled``).
    """
    frames = scan_case(case_dir)
    tl = select_timeline(frames, spacing_tag)
    a0, aff0, lm0 = load_frame(tl[0])
    vols, lms, resampled = [a0], [lm0], [False]
    for f in tl[1:]:
        a, aff, lm = load_frame(f)
        same = a.shape == a0.shape and np.allclose(aff, aff0, atol=1e-4)
        if not same:
            a = to_common_grid(a, aff, aff0, a0.shape)
        vols.append(a); lms.append(lm); resampled.append(not same)
    return dict(labels=np.stack(vols), affine=aff0, phases=[f.phase_pct for f in tl],
                landmarks=lms, frames=tl, resampled=resampled)
