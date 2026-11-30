import glob, os, re, numpy as np, nibabel as nib
for c in ['pm0007','pm0008','pm0010','pm0016','pm0021','pm0024','pm0025','pm0026','pm0027','pm0032','pm0028','pm0029']:
    fs=sorted(glob.glob(f'data/duke/{c}/*_labelmap.nii.gz'))
    out=[]
    for f in fs:
        b=os.path.basename(f)
        if '_ref_' in b: continue
        s=float(re.search(r'_s([\d.]+)_',b).group(1)); g=int(re.search(r'_g(\d+)_',b).group(1))
        im=nib.load(f); a=np.asarray(im.dataobj); v=np.prod(im.header.get_zooms()[:3])/1000
        out.append((s,g,round((a==7).sum()*v,1),round((a==8).sum()*v,1)))
    # print only the largest-res-group
    ss=sorted(set(o[0] for o in out))
    print(c, 'spacings',ss)
    for s in ss:
        print('   s',s,[(o[1],o[2],o[3]) for o in out if o[0]==s])
