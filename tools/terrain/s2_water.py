import numpy as np, sys, time
from scipy import ndimage as nd
sys.path.insert(0,'.'); from grid import *
t0=time.time()
dem=np.load('dem100.npy'); F=np.load('wcfrac.npz')
f=F['c80'].astype(np.float32)+F['c0'].astype(np.float32)
wet=F['c90'].astype(np.float32)
nodata=F['c0'].astype(np.float32)>0.5
wm=f>=0.5
# sea: water cells at <=2 m connected to open sea (WorldCover nodata) or big low water bodies
lab,n=nd.label(wm&(dem<=2.5))
seed=np.unique(lab[nodata&(lab>0)])
sizes=nd.sum(np.ones_like(lab),lab,index=np.arange(1,n+1))
med=nd.median(dem,lab,index=np.arange(1,n+1))
sea_ids=set(seed.tolist())|{i+1 for i in range(n) if sizes[i]>=400 and med[i]<=1.0}
sea=np.isin(lab,list(sea_ids))
# also the WorldCover nodata area
sea|=nodata
print('sea cells',sea.sum(),time.time()-t0,flush=True)
# lakes: remaining water components that are flat
lab2,n2=nd.label(wm&~sea)
idx=np.arange(1,n2+1)
p10=nd.labeled_comprehension(dem,lab2,idx,lambda v:np.percentile(v,10),np.float32,0)
p90=nd.labeled_comprehension(dem,lab2,idx,lambda v:np.percentile(v,90),np.float32,0)
md=nd.median(dem,lab2,idx); sz=nd.sum(np.ones_like(lab2),lab2,idx)
flat=(p90-p10)<=3.0
lakeid=np.zeros(n2+1,bool); lakeid[1:]=flat
lake=lakeid[lab2]
lvl=np.zeros(n2+1,np.float32); lvl[1:]=np.round(md)
level=lvl[lab2]
print('components',n2,'lakes',flat.sum(),'lake cells',lake.sum(),'river cells',(wm&~sea&~lake).sum(),time.time()-t0,flush=True)
big=[(int(sz[i]),float(md[i]),i+1) for i in range(n2) if flat[i] and sz[i]>=60]
big.sort(reverse=True)
for s,m,i in big[:25]:
    jj,ii=np.nonzero(lab2==i); print('  lake cells %5d level %6.1f at x %.0f z %.0f'%(s,m,X0+(ii.mean()+.5)*CELL,Z0+(jj.mean()+.5)*CELL))
np.savez_compressed('water.npz', f=f.astype(np.float16), wet=wet.astype(np.float16), sea=sea, lake=lake, level=level.astype(np.float32))
