import sys; sys.path.insert(0,'/home/claude/work/scripts')
from echolib import *
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
def planes(F, a, aff):
    ax=F['ax']; apex=F['apex']; base=F['base']; v=F['v_rv']; n=F['n']; Llen=np.linalg.norm(base-apex)
    post=np.array([0,-1.0,0]); sup=np.array([0,0,1.0])
    out={}
    # --- apical views: screen-right=LV side, depth=apex->base
    for name,ang in [('A4C',0),('A2C',ANG2),('A3C',ANG3)]:
        e1=rot(-v,ax,ang); e1-=e1.dot(ax)*ax; e1/=np.linalg.norm(e1)
        out[name]=dict(origin=apex-12*ax,e1=e1,e2=ax,w=150,h=Llen+90)
    # --- PLAX: plane ang ANG3, screen-right = apex->base, depth = posterior in plane
    pn=rot(-v,ax,ANG3)           # in-plane lateral axis
    d=pn if pn.dot(post)>0 else -pn
    mid=apex+0.5*Llen*ax
    out['PLAX']=dict(origin=mid-70*d,e1=ax,e2=d,w=Llen+80,h=150)
    # --- parasternal short axis: plane normal = ax ; screen up = anterior, right = patient left
    ant=-post
    up=ant-ant.dot(ax)*ax; up/=np.linalg.norm(up)
    right=np.cross(up,ax)  # candidate
    left=np.array([1.0,0,0])*-1  # RAS: patient left = -x
    if right.dot(left)<0: right=-right
    for nm,t in [('PSAX_apex',0.15),('PSAX_pap',0.45),('PSAX_mitral',0.85),('PSAX_AV',1.12)]:
        c=apex+t*Llen*ax
        out[nm]=dict(origin=c-70*up,e1=right,e2=up*-1+0,w=140,h=140,_c=c,_up=up,_right=right)
        # for SAX we want e2 pointing DOWN on screen => posterior; origin at top (anterior) edge
        out[nm]['origin']=c+70*up; out[nm]['e2']=-up
    # --- subcostal 4C: in 4C plane, depth tilted from apex->base by phi toward posterior/superior
    for phi in (40,-40):
        e2=rot(ax,n,phi)
        if e2.dot(post)>0 and e2.dot(sup)>0: break
    ctr=apex+0.5*Llen*ax
    e1=rot(-v,ax,0)  # in-plane lateral (RV left? use -v => LV right)
    e1=np.cross(n,e2); e1/=np.linalg.norm(e1)
    if e1.dot(-v)<0: e1=-e1
    out['SC4C']=dict(origin=ctr-90*e2,e1=e1,e2=e2,w=170,h=170)
    return out
ANG2,ANG3=120,60
if __name__=='__main__':
    case,s,g,outp=sys.argv[1],sys.argv[2],int(sys.argv[3]),sys.argv[4]
    fr=frames(case,s); a,aff,L=load(fr[s][g]); F=frame_from_landmarks(L)
    # choose angles by RV content in plane
    best={}
    for ang in range(0,180,10):
        e1=rot(-F['v_rv'],F['ax'],ang)
        img=reslice(a,aff,F['apex']-12*F['ax']+0*e1,e1,F['ax'],150,np.linalg.norm(F['base']-F['apex'])+60)
        best[ang]=((img==2).sum()*0.25,(img==7).sum()*.25,(img==8).sum()*.25,(img==3).sum()*.25,(img==1).sum()*.25)
    print('angle: RV,Ao,PA,LA,LV  (mm2)'); [print(k,[round(x) for x in v]) for k,v in best.items()]
    P=planes(F,a,aff)
    names=list(P); fig,axs=plt.subplots(2,5,figsize=(22,9)); axs=axs.ravel()
    for i,k in enumerate(names):
        p=P[k]; img=reslice(a,aff,p['origin'],p['e1'],p['e2'],p['w'],p['h'])
        axs[i].imshow(colorize(img),extent=[-p['w']/2,p['w']/2,p['h'],0]); axs[i].set_title(k)
    for j in range(len(names),10): axs[j].axis('off')
    plt.tight_layout(); plt.savefig(outp,dpi=55); print(outp)
