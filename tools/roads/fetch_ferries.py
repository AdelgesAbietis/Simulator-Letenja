# ferry routes (Overture segments of subtype water, already in seg_raw.pkl from fetch.py) -> ../../app/assets/ladje.json
# also the anchorages where cargo ships wait off Trieste, Koper, Rijeka and Venice
import pickle, json, os, numpy as np, shapely, pyproj
X0, Z0, W, H = -224000.0, -140000.0, 404000.0, 326000.0
E0, N0 = 4704356.4, 2573757.5
T = pyproj.Transformer.from_crs(4326, 3035, always_xy=True)
def g(lat, lon):
    e, n = T.transform(lon, lat); return [round(e - E0), round(-(n - N0))]
rows = pickle.load(open('seg_raw.pkl', 'rb'))
out = []
for r in rows:
    if r['subtype'] != 'water' or not r['geometry']: continue
    xy = np.array(r['geometry']); e, n = T.transform(xy[:, 0], xy[:, 1]); a = np.c_[e - E0, -(n - N0)]
    l = shapely.LineString(a)
    q = shapely.clip_by_rect(l, X0 + 500, Z0 + 500, X0 + W - 500, Z0 + H - 500)
    for p in (q.geoms if hasattr(q, 'geoms') else [q]):
        if p.is_empty or p.geom_type != 'LineString' or p.length < 400: continue
        b = np.round(np.array(shapely.simplify(p, 15).coords)).astype(int)
        out.append(np.vstack([b[:1], np.diff(b, axis=0)]).ravel().tolist())   # first point, then steps, in metres
# anchorages: centre x, z, radius, number of ships
anch = [g(45.625, 13.700) + [3500, 9], g(45.580, 13.655) + [3000, 7], g(45.300, 14.390) + [3000, 5], g(45.320, 12.420) + [5000, 8], g(45.420, 12.480) + [4000, 4]]
dst = '../../app/assets/ladje.json'
json.dump({'f': out, 'a': anch}, open(dst, 'w'), separators=(',', ':'))
print(len(out), 'routes', sum(len(d) // 2 for d in out), 'points', os.path.getsize(dst), 'bytes')
