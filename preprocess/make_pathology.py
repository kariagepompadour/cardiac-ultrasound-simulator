"""Build schematic pathology label bundles (regional hypokinesis / dilated LV) from the normal bundle.
Method: signed-distance blend  d' = (d0 - offset) + a(x) * (d_p - d0),  a = 1 - s*w(x)  (s: lost fraction of motion, w: smooth territory weight),
applied to the LV cavity (labels 1,11) and to the LV union (1,5,11). Targets are teaching values, not clinical data. Not for diagnosis."""
import gzip, hashlib, json, os, sys
import numpy as np
from scipy import ndimage as ndi

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
DATA = os.path.join(ROOT, 'app', 'data')
CASES = {
    'anterior-mi': dict(ja='前壁梗塞（LAD領域の低収縮）', en='Anterior MI (LAD-territory hypokinesis)', territory='LAD', ef=None, edv=None, remote=0.55, s_fixed=0.66),
    'inferior-mi': dict(ja='下壁梗塞（RCA領域の低収縮）', en='Inferior MI (RCA-territory hypokinesis)', territory='RCA', ef=46.1, edv=None, remote=0.3),
    'dilated-cm': dict(ja='拡張型心筋症（全周性の低収縮と左室拡大）', en='Dilated cardiomyopathy', territory='ALL', ef=22.5, edv=270.0),
}
LAD, RCA = {1, 2, 7, 8, 13, 14, 17}, {3, 4, 9, 10, 15}

def sdf(m):
    return ndi.distance_transform_edt(~m) - ndi.distance_transform_edt(m)

def smooth(x):
    x = np.clip(x, 0, 1); return x * x * (3 - 2 * x)

def main(only=None):
    man = json.load(open(os.path.join(DATA, 'manifest.json')))
    g = man['grid']; n = man['phases']['n']; shp = (g['nz'], g['ny'], g['nx'])
    raw = gzip.decompress(open(os.path.join(DATA, 'labels4d.u8.gz'), 'rb').read())
    L = np.frombuffer(raw, np.uint8).reshape((n,) + shp)
    h = g['spacing_mm']; vox_ml = h ** 3 / 1000
    isC = lambda a: (a == 1) | (a == 11)
    isU = lambda a: (a == 1) | (a == 5) | (a == 11)
    vols = [isC(L[p]).sum() * vox_ml for p in range(n)]
    ed = int(np.argmax(vols)); es = int(np.argmin(vols)); print('normal EDV %.1f ESV %.1f EF %.1f (ED %d ES %d)' % (vols[ed], vols[es], 100 * (1 - vols[es] / vols[ed]), ed, es))
    U_any = np.any([isU(L[p]) for p in range(n)], axis=0)
    zz, yy, xx = np.where(U_any); m = int(35 / h)
    sl = (slice(max(0, zz.min() - m), min(g['nz'], zz.max() + m + 1)), slice(max(0, yy.min() - m), min(g['ny'], yy.max() + m + 1)), slice(max(0, xx.min() - m), min(g['nx'], xx.max() + m + 1)))
    Lc = L[(slice(None),) + sl]
    z0, y0, x0 = sl[0].start, sl[1].start, sl[2].start
    org = np.array(g['origin_ras_mm']); vi = man['views_info']
    base = np.array(vi['mitral']); apex = np.array(vi['apex']); ax = apex - base; Lax = np.linalg.norm(ax); u = ax / Lax
    Z, Y, X = np.meshgrid(np.arange(sl[0].start, sl[0].stop), np.arange(sl[1].start, sl[1].stop), np.arange(sl[2].start, sl[2].stop), indexing='ij')
    P = np.stack([org[0] + X * h, org[1] + Y * h, org[2] + Z * h], -1).astype(np.float32) - base.astype(np.float32)
    t = (P @ u.astype(np.float32)) / Lax
    inpl = P - t[..., None] * Lax * u.astype(np.float32)
    # septal reference: right-ventricle centroid direction seen from the long axis (mid level); anterior = +y (RAS)
    rv = np.argwhere(Lc[0] == 2)
    rvc = np.array([org[0] + (rv[:, 2].mean() + x0) * h, org[1] + (rv[:, 1].mean() + y0) * h, org[2] + (rv[:, 0].mean() + z0) * h]) - (base + 0.5 * ax)
    e1 = rvc - np.dot(rvc, u) * u; e1 /= np.linalg.norm(e1)
    ant = np.array([0.0, 1.0, 0.0]); e2 = ant - np.dot(ant, e1) * e1 - np.dot(ant, u) * u; e2 /= np.linalg.norm(e2)
    th = np.degrees(np.arctan2(inpl @ e2.astype(np.float32), inpl @ e1.astype(np.float32)))
    seg = np.zeros(t.shape, np.int8)
    lvl = np.select([t < 1 / 3, t < 2 / 3, t < 0.9], [0, 1, 2], 3)
    a = th
    six = np.select([(a >= 0) & (a < 60), (a >= 60) & (a < 120), a >= 120, (a < 0) & (a >= -60), (a < -60) & (a >= -120)], [2, 1, 6, 3, 4], 5)
    four = np.select([np.abs(a) < 45, (a >= 45) & (a <= 135), (a < -45) & (a >= -135)], [14, 13, 15], 16)
    seg = np.where(lvl == 0, six, np.where(lvl == 1, six + 6, np.where(lvl == 2, four, 17))).astype(np.int8)
    ctr = [ ]
    cache = {}
    def sd(p):
        if p not in cache: cache[p] = (sdf(isC(Lc[p])).astype(np.float32), sdf(isU(Lc[p])).astype(np.float32))
        return cache[p]
    d0 = sd(ed); ds = sd(es)
    ofs_shape = smooth((t - 0.05) / 0.4).astype(np.float32)
    def build(p_pair_sd, w, s, oc):
        (c0, u0), (cp, up) = p_pair_sd
        aa = (1 - s * w).astype(np.float32)
        return (c0 - oc * ofs_shape) + aa * (cp - c0), (u0 - 0.78 * oc * ofs_shape) + aa * (up - u0)
    def vol_of(sd_pair, w, s, oc):
        cc, uu = build(sd_pair, w, s, oc); return (cc < 0).sum() * vox_ml
    out = {}
    for cid, cs in CASES.items():
        if only and cid != only: continue
        if cs['territory'] == 'ALL': w = np.ones(t.shape, np.float32)
        else:
            ids = LAD if cs['territory'] == 'LAD' else RCA
            w = ndi.gaussian_filter(np.isin(seg, list(ids)).astype(np.float32), 2.0)
            r = cs.get('remote', 0.0); w = (w + r * (1 - w)).astype(np.float32)   # mild hypokinesis outside the territory (remote zone), so that a realistic EF is reachable
        # 1) offset (dilation) so that the ED volume matches the target
        oc = 0.0
        if cs['edv']:
            lo, hi = 0.0, 25.0
            for _ in range(14):
                mid = 0.5 * (lo + hi)
                (lo, hi) = (mid, hi) if vol_of((d0, d0), w, 0.0, mid) < cs['edv'] else (lo, mid)
            oc = 0.5 * (lo + hi)
        # 2) strength s so that EF matches the target (s limited to 0.95)
        edv = vol_of((d0, d0), w, 0.0, oc)
        lo, hi = 0.0, 0.95
        ef_at = lambda s: 100 * (1 - vol_of((d0, ds), w, s, oc) / edv)
        if cs.get('s_fixed') is not None: s = cs['s_fixed']   # milder, fixed strength: the territory keeps part of its motion (no akinesis)
        elif ef_at(hi) > cs['ef']: s = hi
        else:
            for _ in range(14):
                mid = 0.5 * (lo + hi)
                (lo, hi) = (mid, hi) if ef_at(mid) > cs['ef'] else (lo, mid)
            s = 0.5 * (lo + hi)
        print(cid, 'offset %.2f mm  s %.3f  design EF %.1f' % (oc, s, ef_at(s)))
        new = L.copy(); nc = new[(slice(None),) + sl]
        for p in range(n):
            cc, uu = build((d0, sd(p)), w, s, oc)
            Cn = cc < 0; Un = (uu < 0) | Cn
            Lp = Lc[p]; oldU = isU(Lp)
            idx = ndi.distance_transform_edt(oldU, return_distances=False, return_indices=True)
            fill = Lp[tuple(idx)]
            o = Lp.copy(); rem = oldU & ~Un; o[rem] = fill[rem]
            o[Un & ~Cn] = 5; o[Cn] = np.where(Lp[Cn] == 11, 11, 1)
            nc[p] = o
        v = [isC(new[p]).sum() * vox_ml for p in range(n)]; myo = [(new[p] == 5).sum() * vox_ml for p in range(n)]
        ed2, es2 = int(np.argmax(v)), int(np.argmin(v)); ef = 100 * (1 - v[es2] / v[ed2])
        print('   built: EDV %.1f ESV %.1f SV %.1f EF %.1f  myo %.1f..%.1f mL' % (v[ed2], v[es2], v[ed2] - v[es2], ef, min(myo), max(myo)))
        raw2 = new.tobytes(); sha = hashlib.sha256(raw2).hexdigest()
        od = os.path.join(DATA, 'path_' + cid); os.makedirs(od, exist_ok=True)
        with open(os.path.join(od, 'labels4d.u8.gz'), 'wb') as f: f.write(gzip.compress(raw2, 9, mtime=0))
        m2 = json.loads(json.dumps(man)); m2['data_sha256'] = sha; m2['case'] = man['case'] + '+' + cid
        m2['pathology'] = dict(id=cid, ja=cs['ja'], en=cs['en'], territory=cs['territory'], remote_zone_fraction=cs.get('remote', 0.0), lost_motion_s=round(float(s), 3), dilation_offset_mm=round(float(oc), 2),
                               truth=dict(edv_ml=round(v[ed2], 1), esv_ml=round(v[es2], 1), sv_ml=round(v[ed2] - v[es2], 1), ef_pct=round(ef, 1)),
                               note='schematic teaching model; valves/annulus/papillary motion remain normal; colour Doppler not supported for this case; not for diagnosis')
        json.dump(m2, open(os.path.join(od, 'manifest.json'), 'w'), ensure_ascii=False)
        out[cid] = m2['pathology']
    json.dump(out, open(os.path.join(DATA, 'pathology_index.json'), 'w'), ensure_ascii=False, indent=1) if not only else None

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else None)
