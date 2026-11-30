import glob, os, re, numpy as np, nibabel as nib
rows=[]
for d in sorted(glob.glob('data/duke/pm*')):
    fs=sorted(glob.glob(d+'/*_labelmap.nii.gz'))
    # separate: highres(s<=0.5 ... ) by shape z; group by shape
    groups={}
    for f in fs:
        b=os.path.basename(f)
        ref='_ref_' in b
        m=re.search(r'_g(\d+)_s([\d.]+)_n(\d+)',b)
        g=int(m.group(1)); s=float(m.group(2))
        groups.setdefault((s,ref),[]).append((g if not ref else -1,f,b))
    for (s,ref),L in sorted(groups.items()):
        L.sort()
        vols=[]; labs=set()
        for g,f,b in L:
            im=nib.load(f); a=np.asarray(im.dataobj); v=np.prod(im.header.get_zooms()[:3])/1000
            labs|=set(np.unique(a).tolist())
            vols.append((g,(a==1).sum()*v,(a==2).sum()*v,(a==5).sum()*v,(a==3).sum()*v,(a==4).sum()*v,(a==8).sum()*v))
        lv=[x[1] for x in vols if x[0]>=0]
        if len(lv)>=5:
            edv=max(lv); esv=min(lv); ef=(edv-esv)/edv*100
            rv=[x[2] for x in vols if x[0]>=0]; rvef=(max(rv)-min(rv))/max(rv)*100
            print(f"{os.path.basename(d)} s={s} ref={ref} nfr={len(L)} labels={sorted(labs)} LV EDV={edv:.0f} ESV={esv:.0f} EF={ef:.0f}% RVEF={rvef:.0f}% LVmyo={np.mean([x[3] for x in vols]):.0f} LA={np.mean([x[4] for x in vols]):.0f} RA={np.mean([x[5] for x in vols]):.0f} lab8={np.mean([x[6] for x in vols]):.0f}mL  gates={[x[0] for x in vols]}")
        else:
            print(f"{os.path.basename(d)} s={s} ref={ref} nfr={len(L)} labels={sorted(labs)} (ref/single)")
