import sys; sys.path.insert(0,'/home/claude/work/scripts')
from echolib import *
import scipy.ndimage as ndi, json, time
case,s=sys.argv[1],sys.argv[2]
fr=frames(case,s)[s]; gs=sorted(fr)
A={}; 
for g in gs:
    a,aff,L=load(fr[g]); A[g]=a
sp=np.abs(np.diag(aff)[:3])
idx=np.argwhere(np.any([A[g]>0 for g in gs],axis=0)); lo=np.maximum(idx.min(0)-8,0); hi=idx.max(0)+9
sl=tuple(slice(l,h) for l,h in zip(lo,hi))
A={g:A[g][sl] for g in gs}; print('ROI',A[gs[0]].shape,'spacing',sp)
LABS=[1,2,3,4,5,6,7,8]
def sdf(m):
    return (ndi.distance_transform_edt(~m,sampling=sp)-ndi.distance_transform_edt(m,sampling=sp)).astype(np.float32)
t=time.time(); S={g:np.stack([sdf(A[g]==l) for l in LABS]) for g in gs}; print('sdf',time.time()-t)
def fromsdf(S_):
    mn=S_.min(0); am=S_.argmin(0); lab=np.array(LABS)[am]; lab[mn>0]=0; return lab
def dice(p,q,l):
    P=p==l; Q=q==l; d=P.sum()+Q.sum(); return 2*(P&Q).sum()/d if d else np.nan
rows=[]
for i in range(1,len(gs)-1):
    g=gs[i]; gt=A[g]
    pred_sdf=fromsdf(0.5*(S[gs[i-1]]+S[gs[i+1]]))
    pred_copy=A[gs[i-1]]
    # naive voxel-label voting blend: choose label of prev if tie
    rows.append((g,[dice(pred_sdf,gt,l) for l in LABS],[dice(pred_copy,gt,l) for l in LABS]))
print('LOO Dice (SDF-linear interpolation from neighbours | copy-previous)  labels',LABS)
for g,a1,a2 in rows: print(g,' '.join(f'{x:.2f}' for x in a1),' | ',' '.join(f'{x:.2f}' for x in a2))
m1=np.nanmean([r[1] for r in rows],axis=0); m2=np.nanmean([r[2] for r in rows],axis=0)
print('mean',' '.join(f'{x:.2f}' for x in m1),' | ',' '.join(f'{x:.2f}' for x in m2))
# frame-to-frame heart translation / centroids
cs=[]
for g in gs:
    m=A[g]>0; c=np.argwhere(np.isin(A[g],[1,2,3,4,5])).mean(0)*sp; cs.append(c)
cs=np.array(cs); print('heart(1-5) centroid shift between phases (mm):',np.linalg.norm(np.diff(cs,axis=0),axis=1).round(1))
json.dump(dict(labels=LABS,gs=gs,sdf_dice=[r[1] for r in rows],copy_dice=[r[2] for r in rows]),open(f'out/loo_{case}.json','w'))
