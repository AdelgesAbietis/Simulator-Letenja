# helper rasters for final_roads.py: distance to Slovenia (dsi.npy) and nearby built-up share (um.npy)
# needs ../terrain outputs: out/ctry.npy and wcfrac.npz (see tools/terrain/README.md)
import sys, numpy as np
from scipy import ndimage
tb = sys.argv[1] if len(sys.argv) > 1 else '../terrain/build'
c = np.load(f'{tb}/out/ctry.npy'); u = np.load(f'{tb}/wcfrac.npz')['c50'].astype(np.float32)
np.save('dsi.npy', (ndimage.distance_transform_edt(c != 1) * 100.0).astype(np.float32))
np.save('um.npy', ndimage.maximum_filter(ndimage.uniform_filter(u, 3), 5).astype(np.float32))
