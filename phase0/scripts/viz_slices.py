import sys, glob, numpy as np, nibabel as nib, matplotlib
matplotlib.use('Agg'); import matplotlib.pyplot as plt
from matplotlib.colors import ListedColormap
cols=['black','#d62728','#1f77b4','#ff9896','#aec7e8','#8c564b','#ffd700','#2ca02c','#9467bd','#ff7f0e','#17becf']
cm=ListedColormap(cols)
def load(case,g,s=None):
    fs=[f for f in sorted(glob.glob(f'data/duke/{case}/*_g{g:03d}_*_labelmap.nii.gz')) if '_ref_' not in f]
    if s: fs=[f for f in fs if f'_s{s}_' in f]
    im=nib.load(fs[0]); return np.asarray(im.dataobj), im
def panel(case,gs,s,out):
    fig,ax=plt.subplots(len(gs),3,figsize=(15,5*len(gs)))
    ax=np.atleast_2d(ax)
    for r,g in enumerate(gs):
        a,im=load(case,g,s); sp=im.header.get_zooms()[:3]
        m=(a>0)&(a!=6)|(a==6)
        c=np.round(np.argwhere((a==1)|(a==2)).mean(0)).astype(int)
        idx=np.argwhere(a>0); lo=idx.min(0); hi=idx.max(0)
        for k,(name,sl,asp) in enumerate([('axial',a[:,:,c[2]].T,sp[1]/sp[0]),('coronal',a[:,c[1],:].T,sp[2]/sp[0]),('sagittal',a[c[0],:,:].T,sp[2]/sp[1])]):
            ax[r,k].imshow(sl,cmap=cm,vmin=0,vmax=10,origin='lower',aspect=asp,interpolation='nearest')
            ax[r,k].set_title(f'{case} g{g} {name}')
            if k==0: ax[r,k].set_xlim(lo[0],hi[0]); ax[r,k].set_ylim(lo[1],hi[1])
            if k==1: ax[r,k].set_xlim(lo[0],hi[0]); ax[r,k].set_ylim(lo[2],hi[2])
            if k==2: ax[r,k].set_xlim(lo[1],hi[1]); ax[r,k].set_ylim(lo[2],hi[2])
    plt.tight_layout(); plt.savefig(out,dpi=60); print(out)
if __name__=='__main__':
    case=sys.argv[1]; s=sys.argv[2]; gs=[int(x) for x in sys.argv[3].split(',')]
    panel(case,gs,s,sys.argv[4])
