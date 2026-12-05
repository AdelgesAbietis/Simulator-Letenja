# DEM at 100 m + WorldCover class fractions per 100 m cell
import numpy as np, ast, sys, time
sys.path.insert(0,'.'); from grid import *
from rasterio.warp import reproject, Resampling
from rasterio.transform import Affine
t0=time.time()
mos=np.load('cop_mos.npy'); mt=Affine(*ast.literal_eval(open('cop_mos_t.txt').read()))
dem=np.zeros((H,W),np.float32)
reproject(mos, dem, src_transform=mt, src_crs='EPSG:4326', dst_transform=tf(CELL), dst_crs='EPSG:3035', resampling=Resampling.average)
np.save('dem100.npy', dem); print('dem', dem.min(), dem.max(), time.time()-t0, flush=True)
wc=np.load('wc20.npy', mmap_mode='r')
CL=[0,10,20,30,40,50,60,70,80,90,100]
fr={c:np.zeros((H,W),np.float32) for c in CL}
for j0 in range(0,H,200):
    j1=min(H,j0+200); s=np.array(wc[j0*5:j1*5]).reshape(j1-j0,5,W,5)
    for c in CL: fr[c][j0:j1]=(s==c).mean(axis=(1,3))
np.savez_compressed('wcfrac.npz', **{f'c{c}':fr[c].astype(np.float16) for c in CL})
print('fractions', time.time()-t0)
