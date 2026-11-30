"""Minimal NIfTI-1 reader/writer (numpy only) so the Mac needs no nibabel.  Reads .nii / .nii.gz, returns (array[x,y,z], affine 4x4 voxel->scanner RAS+ mm).
Supports sform (preferred) or qform.  Writes uint8 / int16 / float32 volumes (used by the test fixture)."""
import gzip, struct
import numpy as np

_DT = {2: np.uint8, 4: np.int16, 8: np.int32, 16: np.float32, 64: np.float64, 256: np.int8, 512: np.uint16, 768: np.uint32}
_CODE = {np.dtype(np.uint8): 2, np.dtype(np.int16): 4, np.dtype(np.float32): 16}


def read(path):
    op = gzip.open if str(path).endswith(".gz") else open
    with op(path, "rb") as f: raw = f.read()
    if struct.unpack("<i", raw[:4])[0] != 348:
        raise ValueError("only little-endian NIfTI-1 is supported: " + str(path))
    dim = struct.unpack("<8h", raw[40:56]); nd = dim[0]; shape = dim[1:1 + nd]
    datatype = struct.unpack("<h", raw[70:72])[0]; vox_offset = int(struct.unpack("<f", raw[108:112])[0]); slope, inter = struct.unpack("<ff", raw[112:120])
    pixdim = struct.unpack("<8f", raw[76:108]); qform, sform = struct.unpack("<hh", raw[252:256])
    if datatype not in _DT: raise ValueError(f"unsupported datatype {datatype}")
    a = np.frombuffer(raw, dtype=_DT[datatype], count=int(np.prod(shape)), offset=vox_offset).reshape(shape, order="F")
    if sform > 0:
        A = np.eye(4); A[0, :] = struct.unpack("<4f", raw[280:296]); A[1, :] = struct.unpack("<4f", raw[296:312]); A[2, :] = struct.unpack("<4f", raw[312:328])
    elif qform > 0:
        b, c, d = struct.unpack("<3f", raw[256:268]); ox, oy, oz = struct.unpack("<3f", raw[268:280]); a_ = np.sqrt(max(0.0, 1.0 - (b * b + c * c + d * d))); qfac = -1.0 if pixdim[0] < 0 else 1.0
        R = np.array([[a_ * a_ + b * b - c * c - d * d, 2 * (b * c - a_ * d), 2 * (b * d + a_ * c)], [2 * (b * c + a_ * d), a_ * a_ + c * c - b * b - d * d, 2 * (c * d - a_ * b)], [2 * (b * d - a_ * c), 2 * (c * d + a_ * b), a_ * a_ + d * d - c * c - b * b]])
        A = np.eye(4); A[:3, :3] = R * np.array([pixdim[1], pixdim[2], qfac * pixdim[3]]); A[:3, 3] = [ox, oy, oz]
    else:
        A = np.diag([pixdim[1], pixdim[2], pixdim[3], 1.0])
    # NIfTI scanner coordinates are already RAS+ (x right, y anterior, z superior)
    if slope not in (0.0, 1.0) or inter != 0.0:
        a = a.astype(np.float32) * (slope if slope else 1.0) + inter
    return a, A


def write(path, arr, affine):
    arr = np.ascontiguousarray(arr); code = _CODE[arr.dtype]; hdr = bytearray(348)
    struct.pack_into("<i", hdr, 0, 348); struct.pack_into("<8h", hdr, 40, 3, *arr.shape, 1, 1, 1, 1); struct.pack_into("<h", hdr, 70, code); struct.pack_into("<h", hdr, 72, arr.dtype.itemsize * 8)
    vox = np.sqrt((affine[:3, :3] ** 2).sum(0)); struct.pack_into("<8f", hdr, 76, 1.0, *vox, 0, 0, 0, 0); struct.pack_into("<f", hdr, 108, 352.0); struct.pack_into("<ff", hdr, 112, 1.0, 0.0)
    struct.pack_into("<hh", hdr, 252, 0, 1)
    for i in range(3): struct.pack_into("<4f", hdr, 280 + 16 * i, *affine[i, :])
    hdr[344:348] = b"n+1\0"
    with gzip.open(path, "wb", 3) as f: f.write(bytes(hdr) + b"\0\0\0\0" + arr.tobytes(order="F"))
