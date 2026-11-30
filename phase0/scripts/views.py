import sys; sys.path.insert(0,'/home/claude/work/scripts')
from echolib import *
from annulus import iface, plane_fit
import scipy.ndimage as ndi
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
POST=np.array([0,-1.0,0]); SUP=np.array([0,0,1.0]); LEFT=np.array([-1.0,0,0])  # RAS world: patient left = -x
def centroid_of(a,aff,l1,l2):
    idx=iface(a,l1,l2); 
    if len(idx)<20: return None
    P=(aff@np.c_[idx,np.ones(len(idx))].T).T[:,:3]; return plane_fit(P)
def lab_centroid(a,aff,l):
    idx=np.argwhere(a==l); return (aff@np.r_[idx.mean(0),1])[:3] if len(idx) else None
def unit(v): return v/np.linalg.norm(v)
def define_views(a,aff,L):
    F=frame_from_landmarks(L); ax=F['ax']; apex=F['apex']; base=F['base']; v=F['v_rv']; Ll=np.linalg.norm(base-apex)
    V={}; info={}
    # aortic root centre: LV-Ao interface if present, else None
    ao=centroid_of(a,aff,1,7); info['has_AV']=ao is not None
    # angle of 3CH plane about LV axis (in-plane lateral axis angle relative to -v)
    e0=unit(-v-(-v).dot(ax)*ax); n0=np.cross(ax,e0)
    if ao is not None:
        d=ao[0]-apex; d=d-d.dot(ax)*ax; ang=np.degrees(np.arctan2(d.dot(n0),d.dot(e0)))  # angle of root direction
        # plane through axis & root: orientation mod 180
        th3=(ang%180)
    else: th3=60
    # choose 2CH = th3+60 (mod 180) so that planes spaced ~60 apart
    # verify spacing 4C(0)->3C: expected ~60; if th3>90 then plane is 4C->(th3-180)
    th3=th3 if th3<=120 else th3-180
    th2=th3+60 if th3>0 else th3-60
    info.update(th3=th3,th2=th2)
    def lat(th): 
        e=rot(e0,ax,th); return unit(e-e.dot(ax)*ax)
    ANT=-POST
    for nm,th in [('A4C',0),('A2C',th2),('A3C',th3)]:
        e1=lat(th)
        if nm=='A2C' and e1.dot(ANT)<0: e1=-e1            # anterior wall on screen-right
        if nm=='A3C' and ao is not None and e1.dot(ao[0]-apex)<0: e1=-e1   # aortic root on screen-right
        V[nm]=dict(origin=apex-14*ax,e1=e1,e2=ax,w=150,h=Ll+80,sector=True)
    # PLAX: plane th3, screen-right = apex->base; depth posterior
    pn=lat(th3); d=pn if pn.dot(POST)>0 else -pn
    mid=apex+0.5*Ll*ax
    V['PLAX']=dict(origin=mid-75*d,e1=ax,e2=d,w=Ll+90,h=170,sector=True)
    ant=-POST; up=unit(ant-ant.dot(ax)*ax); right=np.cross(up,ax); right=right if right.dot(LEFT)>0 else -right
    for nm,t in [('PSAX_apex',0.2),('PSAX_pap',0.45),('PSAX_mitral',0.85)]:
        c=apex+t*Ll*ax; V[nm]=dict(origin=c+70*up,e1=right,e2=-up,w=150,h=130,sector=True)
    if ao is not None:
        c,n,s,ext=ao; ctr=c; nrm=n if n.dot(lab_centroid(a,aff,7)-lab_centroid(a,aff,1))>0 else -n
        # PSAX AV: plane normal = root axis; up = anterior projected
        up2=unit(ant-ant.dot(nrm)*nrm); r2=np.cross(up2,nrm); r2=r2 if r2.dot(LEFT)>0 else -r2
        V['PSAX_AV']=dict(origin=ctr+8*nrm+70*up2,e1=r2,e2=-up2,w=150,h=130,sector=True)
    # subcostal 4C: in 4C plane with beam tilted
    n4=np.cross(ax,e0)
    for phi in (40,-40):
        e2=rot(ax,n4,phi)
        if e2.dot(POST)>0 and e2.dot(SUP)>0: break
    e1=unit(np.cross(n4,e2)); e1=e1 if e1.dot(-v)>0 else -e1
    V['SC4C']=dict(origin=apex+0.5*Ll*ax-95*e2,e1=e1,e2=e2,w=170,h=190,sector=True)
    return V,info
def sector_mask(w,h,step,half=45):
    nx=int(w/step); ny=int(h/step); x=np.arange(nx)*step-w/2; y=np.arange(ny)*step
    X,Y=np.meshgrid(x,y); return (np.degrees(np.abs(np.arctan2(X,Y)))<half)&(Y>3)
def bmode(lab,step,rng=np.random.default_rng(0)):
    # scatter strength by label
    S=np.array([0.10,0.02,0.02,0.02,0.02,0.40,0.55,0.02,0.02,0.5,0.5])
    sig=S[np.clip(lab,0,10)]
    # boundary reflections from smoothed impedance proxy
    Z=np.array([1.55,1.61,1.61,1.61,1.61,1.65,1.60,1.61,1.61,1.62,1.62])[np.clip(lab,0,10)]
    Zs=ndi.gaussian_filter(Z,1.2/step); gy=np.abs(np.gradient(Zs,axis=0)); gx=np.abs(np.gradient(Zs,axis=1))
    refl=(gy*1.0+gx*0.25)*6
    n=rng.normal(size=lab.shape)+1j*rng.normal(size=lab.shape)
    sp=ndi.gaussian_filter(n.real,(0.9/step,2.0/step))+1j*ndi.gaussian_filter(n.imag,(0.9/step,2.0/step))
    spk=np.abs(sp); spk/=spk.mean()
    env=sig*spk*1.0+refl*np.abs(rng.normal(size=lab.shape)*0.3+1)
    yy=np.arange(lab.shape[0])[:,None]*step; env*=np.exp(-0.0075*yy)  # attenuation
    img=20*np.log10(env+1e-3); img=np.clip((img+45)/45,0,1)
    return ndi.gaussian_filter(img,0.4)
def render(case,s,g,out_prefix,step=0.4):
    fr=frames(case,s)[s]; a,aff,L=load(fr[g]); V,info=define_views(a,aff,L); print(case,g,info)
    names=list(V); n=len(names); fig,axs=plt.subplots(2,n,figsize=(2.9*n,6.6))
    for i,k in enumerate(names):
        p=V[k]; lab=reslice(a,aff,p['origin'],p['e1'],p['e2'],p['w'],p['h'],step=step)
        m=sector_mask(p['w'],p['h'],step); 
        axs[0,i].imshow(colorize(lab),extent=[-p['w']/2,p['w']/2,p['h'],0]); axs[0,i].set_title(k,fontsize=9)
        b=bmode(lab,step)*m
        axs[1,i].imshow(b,cmap='gray',extent=[-p['w']/2,p['w']/2,p['h'],0],vmin=0,vmax=1)
        for r in (0,1): axs[r,i].set_xticks([]); axs[r,i].set_yticks([])
    plt.tight_layout(); plt.savefig(out_prefix+'.png',dpi=70); plt.close()
if __name__=='__main__':
    render(sys.argv[1],sys.argv[2],int(sys.argv[3]),sys.argv[4])
