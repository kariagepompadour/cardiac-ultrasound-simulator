import sys; sys.path.insert(0,'/home/claude/work/scripts')
from echolib import *
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
fig,axs=plt.subplots(2,4,figsize=(22,11))
for r,(case,s) in enumerate([('pm0008','2.000'),('pm0021','2.000')]):
    fr=frames(case,s); a,aff,L=load(fr[s][0]); F=frame_from_landmarks(L)
    print(case,{k:(int(a[tuple(np.round(w2v(aff,v[None])[0]).astype(int))]) if all(0<=np.round(w2v(aff,v[None])[0])[i]<a.shape[i] for i in range(3)) else 'out') for k,v in L.items() if 'Aortic' in k})
    # aortic root center
    pts=np.array([v for k,v in L.items() if 'Cusp' in k]); cen=pts.mean(0)
    rootax=cen-F['base']; print('LVbase->AVcentre mm',np.linalg.norm(rootax), 'angle between LV axis and root axis',np.degrees(np.arccos(F['ax'].dot(rootax/np.linalg.norm(rootax)))))
    # plane containing LV axis and root centre (=LVOT / A3C-like), and SAX through AV centre
    pn=cen-F['apex']; pn-=pn.dot(F['ax'])*F['ax']; pn/=np.linalg.norm(pn)
    mid=F['apex']+0.5*np.linalg.norm(F['base']-F['apex'])*F['ax']
    # long axis plane through LV axis and aortic centre: e1 = lateral (pn), e2 = ax
    img=reslice(a,aff,F['apex']-10*F['ax'],pn,F['ax'],140,150,step=0.4)
    axs[r,0].imshow(colorize(img),extent=[-70,70,150,0]); axs[r,0].set_title(f'{case} LV-axis+AV plane')
    # mark landmarks projected in plane
    for k,v in L.items():
        if 'Aortic' in k or k in('Left Ventricle Base','Left Ventricle Apex'):
            d=v-(F['apex']-10*F['ax']); x=d.dot(pn); y=d.dot(F['ax']); axs[r,0].plot(x,y,'wo',mec='k',ms=5)
    # SAX through AV centre
    ant=np.array([0,1.0,0]); up=ant-ant.dot(F['ax'])*F['ax']; up/=np.linalg.norm(up); right=np.cross(up,F['ax']); right=right if right.dot([-1,0,0])>0 else -right
    img=reslice(a,aff,cen+60*up,right,-up,120,120,step=0.3); axs[r,1].imshow(colorize(img),extent=[-60,60,120,0]); axs[r,1].set_title(f'{case} SAX at AV centre')
    # coronal & sagittal through AV centre (world)
    for k,(e1,e2,t) in enumerate([(np.array([1.,0,0]),np.array([0,0,-1.]),'coronal'),(np.array([0,1.,0]),np.array([0,0,-1.]),'sagittal')]):
        img=reslice(a,aff,cen+60*(-e2)*-1+0,e1,e2,120,120,step=0.3) if False else reslice(a,aff,cen-60*e2,e1,e2,120,120,step=0.3)
        axs[r,2+k].imshow(colorize(img),extent=[-60,60,120,0]); axs[r,2+k].set_title(f'{case} {t} at AV centre')
plt.tight_layout(); plt.savefig('out/aorta_check.png',dpi=50)
