import sys; sys.path.insert(0,'/home/claude/work/scripts')
from echolib import *
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
from planes import planes
rows=[('pm0028','0.330',0),('pm0028','0.330',30),('pm0029','0.330',0),('pm0010','1.000',0)]
fig,axs=plt.subplots(2,4,figsize=(20,10))
for c,(case,s,g) in enumerate(rows):
    fr=frames(case,s); a,aff,L=load(fr[s][g]); F=frame_from_landmarks(L); P=planes(F,a,aff)
    for r,k in enumerate(['PSAX_pap','PSAX_mitral']):
        p=P[k]; img=reslice(a,aff,p['origin'],p['e1'],p['e2'],100,100,step=0.3)
        axs[r,c].imshow(colorize(img),extent=[-50,50,100,0]); axs[r,c].set_title(f'{case} s{s} g{g} {k}')
plt.tight_layout(); plt.savefig('out/pap_check.png',dpi=55)
