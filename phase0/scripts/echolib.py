"""Phase-0 helper: load Duke labelmaps, build cardiac frame from landmarks, reslice arbitrary planes."""
import glob, json, os, re
import numpy as np, nibabel as nib
from scipy.ndimage import map_coordinates
ROOT='/home/claude/work/data/duke'
COLS=np.array([[0,0,0],[214,39,40],[31,119,180],[255,152,150],[174,199,232],[140,86,75],[255,215,0],[44,160,44],[148,103,189],[255,127,14],[23,190,207]],float)/255

def frames(case, s=None):
    out={}
    for f in sorted(glob.glob(f'{ROOT}/{case}/*_labelmap.nii.gz')):
        b=os.path.basename(f)
        if '_ref_' in b: continue
        m=re.search(r'_g(\d+)_s([\d.]+)_',b); g=int(m.group(1)); ss=m.group(2)
        if s is not None and ss!=s: continue
        out.setdefault(ss,{})[g]=f
    return out
def load(f):
    im=nib.load(f); a=np.asarray(im.dataobj)
    lm=f.replace('_labelmap.nii.gz','_landmark.mrk.json')
    L={}
    if os.path.exists(lm):
        d=json.load(open(lm))
        for p in d['markups'][0]['controlPoints']:
            x,y,z=p['position']; L[p['label']]=np.array([-x,-y,z])  # LPS->RAS (same world as NIfTI affine)
    return a, im.affine, L
def w2v(aff,P): return (np.linalg.inv(aff)@np.c_[P,np.ones(len(P))].T).T[:,:3]
def frame_from_landmarks(L, a=None, aff=None):
    apex=L['Left Ventricle Apex']; base=L['Left Ventricle Base']
    ax=(base-apex); ax/=np.linalg.norm(ax)           # apex -> base
    # RV direction: tricuspid centroid relative to LV base, orthogonalised to long axis
    v=L['Tricuspid Valve Centroid']-base; v-=v.dot(ax)*ax; v/=np.linalg.norm(v)  # LV->RV (in 4CH plane)
    n=np.cross(ax,v); n/=np.linalg.norm(n)
    return dict(apex=apex,base=base,ax=ax,v_rv=v,n=n)
def rot(vec,axis,deg):
    t=np.deg2rad(deg); axis=axis/np.linalg.norm(axis)
    return vec*np.cos(t)+np.cross(axis,vec)*np.sin(t)+axis*axis.dot(vec)*(1-np.cos(t))
def reslice(a,aff,origin,e1,e2,w_mm,h_mm,step=0.5,order=0):
    """sample plane: pixel (i,j) -> origin + (i*step - w/2)*e1 + (j*step)*e2 ; e2 = depth (down)."""
    nx=int(w_mm/step); ny=int(h_mm/step)
    ii=(np.arange(nx)*step-w_mm/2); jj=np.arange(ny)*step
    P=origin[None,None,:]+ii[None,:,None]*e1[None,None,:]+jj[:,None,None]*e2[None,None,:]
    V=w2v(aff,P.reshape(-1,3)).T
    img=map_coordinates(a,V,order=order,mode='constant',cval=0).reshape(ny,nx)
    return img
def colorize(lab): return COLS[np.clip(lab,0,10).astype(int)]
