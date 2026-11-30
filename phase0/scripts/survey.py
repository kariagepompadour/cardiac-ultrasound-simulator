import sys, glob, os, json, re
import numpy as np, nibabel as nib
root=sys.argv[1]
rows=[]
for d in sorted(glob.glob(root+'/pm*')):
    fs=sorted(glob.glob(d+'/*_labelmap.nii.gz'))
    info=[]
    for f in fs:
        im=nib.load(f)
        info.append((os.path.basename(f), im.shape, tuple(round(float(x),3) for x in im.header.get_zooms()[:3]), str(im.get_data_dtype())))
    shapes=set((i[1],i[2]) for i in info)
    print(os.path.basename(d), len(fs), 'frames; unique (shape,spacing):', shapes)
