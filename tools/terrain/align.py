import sys, glob, numpy as np, rasterio, time
from rasterio.merge import merge
from rasterio.warp import reproject, Resampling
from rasterio.transform import from_origin
t0=time.time()
srcs=[rasterio.open(f) for f in sorted(glob.glob('../dl/cop90/*.tif'))]
mos, mt = merge(srcs); mos=mos[0].astype(np.float32)
np.save('cop_mos.npy', mos); open('cop_mos_t.txt','w').write(repr(tuple(mt)[:6]))
print('mosaic', mos.shape, time.time()-t0)
from old import load_old; old=load_old('old_teren.json')[1]   # the old relief (200 m cells), README step 2
E0,N0=4704381.4,2573657.5
X0,Z0=-138100.0,-101600.0
# 25 m grid over a central 120x100 km block of the old grid (old cells 300..900 x 200..700)
R=25; i0,i1,j0,j1=250,1050,250,750
left=E0+X0+i0*200-600; top=N0-(Z0+j0*200)+600
nx=int(((i1-i0)*200+1200)/R); ny=int(((j1-j0)*200+1200)/R)
dst=np.zeros((ny,nx),np.float32)
reproject(mos, dst, src_transform=mt, src_crs='EPSG:4326', dst_transform=from_origin(left,top,R,R), dst_crs='EPSG:3035', resampling=Resampling.bilinear)
print('reproj', time.time()-t0)
ref=old[j0:j1, i0:i1]
best=None
res={}
for sy in range(-20,21):
  for sx in range(-20,21):
    # old cell (i,j) covers E from E0+X0+i*200 .. ; in dst, offset 600 m = 24 px; candidate shift s*25 m
    oy=24+sy; ox=24+sx
    sub=dst[oy:oy+(j1-j0)*8, ox:ox+(i1-i0)*8]
    b=sub.reshape(j1-j0,8,i1-i0,8).mean(axis=(1,3))
    d=b-ref; e=np.sqrt(np.mean((d-d.mean())**2))
    res[(sx,sy)]=(e,d.mean())
    if best is None or e<best[0]: best=(e,sx,sy,d.mean())
print('best rmse %.2f shift x %d m, N %d m (dy row dir), bias %.2f'%(best[0],best[1]*R,best[2]*R,best[3]))
for k in [(0,0),(best[1],best[2])]: print(k,res[k])
