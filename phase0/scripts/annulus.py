import sys; sys.path.insert(0,'/home/claude/work/scripts')
from echolib import *
import scipy.ndimage as ndi, json
def iface(a,l1,l2):
    m1=a==l1; m2=a==l2
    d=ndi.binary_dilation(m2,iterations=1)&m1; d2=ndi.binary_dilation(m1,iterations=1)&m2
    return np.argwhere(d|d2)
def plane_fit(P):
    c=P.mean(0); u,s,vt=np.linalg.svd(P-c); n=vt[2]
    # in-plane extents -> diameter estimates
    q=(P-c)@vt[:2].T; ext=np.ptp(q,axis=0)
    return c,n,s,ext
def run(case,s):
    fr=frames(case,s)[s]; out={}
    for g,f in sorted(fr.items()):
        a,aff,L=load(f); sp=np.abs(np.diag(aff)[:3]); row={}
        for nm,(l1,l2) in dict(mitral=(1,3),aortic=(1,7),tricuspid=(2,4),pulmonic=(2,8)).items():
            idx=iface(a,l1,l2)
            if len(idx)<20: row[nm]=None; continue
            P=(aff@np.c_[idx,np.ones(len(idx))].T).T[:,:3]
            c,n,sv,ext=plane_fit(P)
            row[nm]=dict(n=len(idx),centroid=c.round(1).tolist(),normal=n.round(3).tolist(),ext_mm=ext.round(1).tolist(),planarity_mm=float(sv[2]/np.sqrt(len(P))))
        F=frame_from_landmarks(L); row['axlen']=float(np.linalg.norm(F['base']-F['apex'])); row['apex']=F['apex'].round(1).tolist(); row['base']=F['base'].round(1).tolist()
        out[g]=row
    return out
if __name__=='__main__':
    case,s=sys.argv[1],sys.argv[2]; r=run(case,s); json.dump(r,open(f'out/annulus_{case}.json','w'))
    for g,row in r.items():
        print(g,'LVaxis %.0f'%row['axlen'],{k:(None if v is None else (v['n'],v['ext_mm'],round(v['planarity_mm'],1))) for k,v in row.items() if k in('mitral','aortic','tricuspid','pulmonic')})
