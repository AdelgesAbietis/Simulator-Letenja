import numpy as np, rasterio, time, sys
from rasterio.warp import reproject, Resampling
from rasterio.windows import from_bounds
sys.path.insert(0,'.'); from grid import *
R=20; f=int(CELL/R)
dst=np.zeros((H*f, W*f), np.uint8)
t0=time.time()
env=rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', CPL_VSIL_CURL_ALLOWED_EXTENSIONS='.tif', GDAL_HTTP_MULTIRANGE='YES', GDAL_HTTP_MERGE_CONSECUTIVE_RANGES='YES', VSI_CACHE='TRUE', VSI_CACHE_SIZE=str(512<<20), GDAL_HTTP_MAX_RETRY='5', GDAL_HTTP_RETRY_DELAY='2')
with env:
  for tile,(lo0,la0) in {'N45E012':(12,45),'N45E015':(15,45),'N42E012':(12,42),'N42E015':(15,42)}.items():
    u=f'/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{tile}_Map.tif'
    d=rasterio.open(u, overview_level=0)
    b=(max(lo0,12.0), max(la0,44.3), min(lo0+3,17.6), min(la0+3,47.8))
    if b[1]>=b[3]: continue
    win=from_bounds(*b, transform=d.transform).round_offsets().round_lengths()
    a=d.read(1, window=win); t=d.window_transform(win)
    print(tile, a.shape, 'read', round(time.time()-t0), flush=True)
    tmp=np.zeros_like(dst)
    reproject(a, tmp, src_transform=t, src_crs='EPSG:4326', dst_transform=tf(R), dst_crs='EPSG:3035', resampling=Resampling.nearest, src_nodata=0, dst_nodata=0)
    m=tmp>0; dst[m]=tmp[m]; del tmp, a
    print(tile,'warped', round(time.time()-t0), flush=True)
np.save('wc20.npy', dst)
print('done', np.unique(dst, return_counts=True))
