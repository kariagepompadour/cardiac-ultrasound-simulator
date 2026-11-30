import sys, json, os
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
from bundle import Bundle, sector_label_image
from views import plan_views
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
COLS=np.array([[0.1,0.1,0.1],[214,39,40],[31,119,180],[255,152,150],[174,199,232],[140,86,75],[255,215,0],[44,160,44],[148,103,189],[255,127,14],[23,190,207]],float)
COLS[1:]/=255
b=Bundle(sys.argv[1]); valves=json.load(open(sys.argv[2])); ph=int(sys.argv[4]) if len(sys.argv)>4 else 0
views,_=plan_views(b,valves)
fig,axs=plt.subplots(2,5,figsize=(20,8.6)); axs=axs.ravel()
for ax,(k,v) in zip(axs,views.items()):
    lab,th,r=sector_label_image(b,ph,v,v['depth_mm'],v['half_deg'],257,0.5)
    T,R=np.meshgrid(th,r,indexing='ij'); X=R*np.sin(T); Y=R*np.cos(T)
    img=COLS[np.where(lab==255,0,lab)]
    # scatter-free: draw as polar mesh
    ax.pcolormesh(X,Y,np.zeros_like(X),color=None) if False else None
    c=img.reshape(-1,3)
    ax.scatter(X.ravel(),Y.ravel(),c=c,s=1.2,marker='s',linewidths=0)
    ax.set_ylim(v['depth_mm'],0); ax.set_aspect('equal'); ax.set_title(k,fontsize=11)
plt.tight_layout(); plt.savefig(sys.argv[3],dpi=55)
