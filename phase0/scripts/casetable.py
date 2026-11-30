import sys; sys.path.insert(0,'/home/claude/work/scripts')
from echolib import *
import json, glob, os
from multiprocessing import Pool
def work(args):
    case,s,g,f=args
    a,aff,L=load(f); sp=np.abs(np.diag(aff)[:3]); v=sp.prod()/1000
    cnt=np.bincount(a.ravel(),minlength=11)[:11]*v
    lv=np.argwhere(a==1).mean(0); lvw=(aff@np.r_[lv,1])[:3]
    res=dict(case=case,s=s,g=g,vol=cnt.round(2).tolist(),sp=sp.round(3).tolist(),lvc=lvw.round(1).tolist(),
        axlen=float(np.linalg.norm(L['Left Ventricle Base']-L['Left Ventricle Apex'])) if 'Left Ventricle Apex' in L else None,
        aortic_lm=[k for k in L if k.startswith('Aortic')])
    return res
jobs=[]
for d in sorted(glob.glob(ROOT+'/pm*')):
    case=os.path.basename(d); fr=frames(case)
    # pick group with >=8 frames & smallest voxel size (name s token only; choose by file shape later) -> include all groups
    for s,dct in fr.items():
        if len(dct)>=5:
            for g,f in dct.items(): jobs.append((case,s,g,f))
print(len(jobs),'frames')
with Pool(2) as p: R=p.map(work,jobs,chunksize=4)
json.dump(R,open('out/frames.json','w'))
