import sys; sys.path.insert(0,'/home/claude/work/scripts')
from echolib import *
from views import define_views, sector_mask, bmode
import scipy.ndimage as ndi, time, os
from PIL import Image
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
case,s='pm0008','2.000'
fr=frames(case,s)[s]; gs=sorted(fr)
A={}
for g in gs:
    a,aff,L=load(fr[g]); A[g]=(a,L)
sp=np.abs(np.diag(aff)[:3])
idx=np.argwhere(np.any([A[g][0]>0 for g in gs],axis=0)); lo=np.maximum(idx.min(0)-8,0); hi=idx.max(0)+9
sl=tuple(slice(l,h) for l,h in zip(lo,hi))
LABS=[1,2,3,4,5,6,7,8]
cp='cache/pm0008_sdf.npy'
if os.path.exists(cp): S=np.load(cp)
else:
    def sdf(m): return (ndi.distance_transform_edt(~m,sampling=sp)-ndi.distance_transform_edt(m,sampling=sp)).astype(np.float16)
    S=np.stack([np.stack([sdf(A[g][0][sl]==l) for l in LABS]) for g in gs]); np.save(cp,S)
print('SDF',S.shape,S.dtype, S.nbytes/1e6,'MB')
lv=[(A[g][0]==1).sum() for g in gs]; ed=gs[int(np.argmax(lv))]; es=gs[int(np.argmin(lv))]; print('ED phase',ed,'ES phase',es)
a0,L0=A[ed]; V,info=define_views(a0,aff,L0)
off=aff.copy(); off[:3,3]+=aff[:3,:3]@lo   # ROI voxel -> world
inv=np.linalg.inv(off)
def plane_sdf(p,step):
    nx=int(p['w']/step); ny=int(p['h']/step)
    ii=np.arange(nx)*step-p['w']/2; jj=np.arange(ny)*step
    P=p['origin'][None,None,:]+ii[None,:,None]*p['e1'][None,None,:]+jj[:,None,None]*p['e2'][None,None,:]
    Vx=(inv@np.c_[P.reshape(-1,3),np.ones(nx*ny)].T)[:3]
    out=np.empty((len(gs),len(LABS),ny,nx),np.float32)
    for i in range(len(gs)):
        for j in range(len(LABS)):
            out[i,j]=ndi.map_coordinates(S[i,j].astype(np.float32),Vx,order=1,mode='nearest',cval=50).reshape(ny,nx)
    return out
def lab_from(Sx):
    mn=Sx.min(0); lab=np.array(LABS)[Sx.argmin(0)]; lab[mn>0]=0; return lab
step=0.45; NSUB=4
res={}
for name in ['A4C','A3C','PLAX','PSAX_pap','PSAX_AV']:
    t0=time.time(); p=V[name]; PS=plane_sdf(p,step); m=sector_mask(p['w'],p['h'],step)
    frames_img=[]; n=len(gs)
    # start at ED, loop periodic
    order=list(range(n)); k0=gs.index(ed)
    seq=[]
    for q in range(n):
        i=(k0+q)%n; i2=(i+1)%n
        for f in np.arange(NSUB)/NSUB: seq.append((i,i2,f))
    for (i,i2,f) in seq:
        lab=lab_from((1-f)*PS[i]+f*PS[i2]); b=bmode(lab,step,np.random.default_rng(1))*m
        frames_img.append(Image.fromarray((np.clip(b,0,1)*255).astype(np.uint8)))
    frames_img[0].save(f'out/beat_{name}.gif',save_all=True,append_images=frames_img[1:],duration=60,loop=0)
    # contact sheet of 10 true phases (no interpolation) as label images
    res[name]=(PS,p,m)
    print(name,'done',round(time.time()-t0,1),'s',len(frames_img),'frames')
# strip: A4C label+bmode at the 10 real phases (fixed probe)
PS,p,m=res['A4C']; fig,axs=plt.subplots(2,len(gs),figsize=(2.4*len(gs),5.3))
for i,g in enumerate(gs):
    lab=lab_from(PS[i]); axs[0,i].imshow(colorize(lab),extent=[-p['w']/2,p['w']/2,p['h'],0]); axs[0,i].set_title(f'phase {g}%',fontsize=9)
    axs[1,i].imshow(bmode(lab,step,np.random.default_rng(1))*m,cmap='gray',extent=[-p['w']/2,p['w']/2,p['h'],0],vmin=0,vmax=1)
    for r in (0,1): axs[r,i].set_xticks([]); axs[r,i].set_yticks([])
plt.tight_layout(); plt.savefig('out/beat_A4C_strip.png',dpi=60); plt.close()
# staircase comparison at ES: nearest-label reslice vs SDF-trilinear
from echolib import reslice
a_es=A[es][0]
Pn=reslice(a_es,aff,p['origin'],p['e1'],p['e2'],p['w'],p['h'],step=step,order=0)
gi=gs.index(es); Ls=lab_from(PS[gi])
fig,axs=plt.subplots(1,4,figsize=(18,5))
axs[0].imshow(colorize(Pn),extent=[-p['w']/2,p['w']/2,p['h'],0]); axs[0].set_title('A4C nearest-label (voxel staircase)')
axs[1].imshow(colorize(Ls),extent=[-p['w']/2,p['w']/2,p['h'],0]); axs[1].set_title('A4C SDF trilinear')
axs[2].imshow(bmode(Pn,step,np.random.default_rng(1))*m,cmap='gray',vmin=0,vmax=1); axs[2].set_title('B-mode (nearest)')
axs[3].imshow(bmode(Ls,step,np.random.default_rng(1))*m,cmap='gray',vmin=0,vmax=1); axs[3].set_title('B-mode (SDF)')
plt.tight_layout(); plt.savefig('out/stair_vs_sdf.png',dpi=55)
print('LV volume curve mL',[round(v*np.prod(sp)/1000) for v in lv])
