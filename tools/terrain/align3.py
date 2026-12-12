import numpy as np, ast
from rasterio.warp import reproject, Resampling
from rasterio.transform import from_origin, Affine
mos=np.load('cop_mos.npy'); mt=Affine(*ast.literal_eval(open('cop_mos_t.txt').read()))
from old import load_old; _,old,oc=load_old('old_teren.json')   # the old relief and land classes (200 m cells), README step 2
E0,N0=4704381.4,2573657.5; X0,Z0=-138100.0,-101600.0
R=25; i0,i1,j0,j1=150,1250,150,900
left=E0+X0+i0*200-600; top=N0-(Z0+j0*200)+600
nx=int(((i1-i0)*200+1200)/R); ny=int(((j1-j0)*200+1200)/R)
dst=np.zeros((ny,nx),np.float32)
reproject(mos, dst, src_transform=mt, src_crs='EPSG:4326', dst_transform=from_origin(left,top,R,R), dst_crs='EPSG:3035', resampling=Resampling.bilinear)
ref=old[j0:j1,i0:i1]; m=((oc[j0:j1,i0:i1]&3)==1)
best=None
for sy in range(-16,17):
  for sx in range(-16,17):
    oy=24+sy; ox=24+sx
    b=dst[oy:oy+(j1-j0)*8, ox:ox+(i1-i0)*8].reshape(j1-j0,8,i1-i0,8).mean(axis=(1,3))
    d=(b-ref)[m]; e=np.sqrt(np.mean((d-d.mean())**2))
    if best is None or e<best[0]: best=(e,sx,sy,d.mean())
print('best rmse %.2f  E shift %+d m, N shift %+d m (positive sy = south), bias %.2f'%(best[0],best[1]*R,best[2]*R,best[3]))
