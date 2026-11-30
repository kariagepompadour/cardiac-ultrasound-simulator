import glob, numpy as np, nibabel as nib, scipy.ndimage as ndi, sys
f=sorted(glob.glob('data/duke/pm0025/*g000*_labelmap.nii.gz'))[0]
im=nib.load(f); a=np.asarray(im.dataobj); sp=np.array(im.header.get_zooms()[:3]); vox=sp.prod()
aff=im.affine
print('orient',nib.aff2axcodes(aff))
for l in np.unique(a):
    if l==0: continue
    m=a==l
    idx=np.argwhere(m); c=idx.mean(0); w=nib.affines.apply_affine(aff,c)
    lab,n=ndi.label(m)
    sizes=np.bincount(lab.ravel())[1:]
    print(f'label {l}: vol {m.sum()*vox/1000:.1f} mL  cc={n} largest={sizes.max()*vox/1000:.1f}mL  centroid(world)={w.round(1)}  bbox_mm={((idx.max(0)-idx.min(0))*sp).round(0)}')
# adjacency
from itertools import combinations
d=ndi.binary_dilation
labs=[l for l in np.unique(a) if l]
print('adjacency (touching voxel counts)')
for l in labs:
    m=d(a==l,iterations=1)
    nb={k:int((m&(a==k)).sum()) for k in labs if k!=l}
    print(l,{k:v for k,v in nb.items() if v>0})
