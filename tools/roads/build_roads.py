# Overture transportation segments -> roads.bin (tiled, delta varint, zlib)
import pickle, sys, zlib, struct, numpy as np, pyproj, shapely
from shapely.ops import substring
from collections import Counter
E0, N0 = 4704356.4, 2573757.5
X0, Z0, W, H = -224000.0, -140000.0, 404000.0, 326000.0
TS = 2048; NX = int(np.ceil(W / TS)); NZ = int(np.ceil(H / TS)); Q = 0.5
TRACKS = '--tracks' in sys.argv
T = pyproj.Transformer.from_crs(4326, 3035, always_xy=True)
CL = {'motorway': 0, 'trunk': 1, 'primary': 2, 'secondary': 3, 'tertiary': 4, 'unclassified': 5, 'residential': 6, 'living_street': 7, 'service': 8, 'pedestrian': 10, 'unknown': 11, 'track': 12, 'standard_gauge': 13, 'narrow_gauge': 14}
CUT = {'is_tunnel', 'is_covered', 'is_indoor'}
rows = pickle.load(open('seg_raw.pkl', 'rb'))
# rail_flags were fetched separately, row for row in the same order (fetch_rail.py)
RFL = pickle.load(open('rail_flags.pkl', 'rb'))
assert len(RFL) == len(rows) and all(r['subtype'] == q[0] and r['class'] == q[1] for r, q in zip(rows, RFL)), 'rail flags do not line up'
BR = []
tiles = [[] for _ in range(NX * NZ)]; stat = Counter(); nv = 0
for ri, r in enumerate(rows):
    c = r['class']; st = r['subtype']
    FL = (RFL[ri][2] if st == 'rail' else r['road_flags']) or []
    if c not in CL or not r['geometry'] or st == 'water': continue
    if st == 'rail' and c == 'unknown': continue
    if st == 'road' and c in ('standard_gauge', 'narrow_gauge'): continue
    if c == 'track' and not TRACKS: continue
    code = CL[c]
    if c == 'service':
        if r['subclass'] == 'driveway': continue
        if r['subclass'] == 'parking_aisle': code = 9
    whole, cuts = set(), []
    for f in FL:
        if f['between'] is None: whole |= set(f['values'])
        elif CUT & set(f['values']): cuts.append(f['between'])
    if 'is_abandoned' in whole or CUT & whole: continue
    if 'is_link' in whole and code <= 2: code = 15
    xy = np.array(r['geometry']); e, n = T.transform(xy[:, 0], xy[:, 1])
    g = shapely.LineString(np.c_[e - E0, -(n - N0)])
    # bridges of 25 m or more are drawn in 3D (mostovi.bin), so they are cut out of the roads painted on the ground
    for f in FL:
        if 'is_bridge' in f['values']:
            a, b = (0.0, 1.0) if f['between'] is None else f['between']
            if (b - a) * g.length >= 25:
                cuts.append([a, b])
                p = g if (a <= 0 and b >= 1) else substring(g, a, b, normalized=True)
                if p.geom_type == 'LineString' and p.length >= 20: BR.append((code, np.array(shapely.simplify(p, 0.5).coords)))
    parts = [g]
    if cuts:
        keep, a = [], 0.0
        for b0, b1 in sorted(cuts):
            if b0 > a + 1e-4: keep.append((a, b0))
            a = max(a, b1)
        if a < 1 - 1e-4: keep.append((a, 1.0))
        parts = [substring(g, a, b, normalized=True) for a, b in keep]
    for p in parts:
        if p.geom_type != 'LineString' or p.length < 2: continue
        p = shapely.simplify(p, 2.0 if c == 'track' else 1.0)
        x0, z0, x1, z1 = p.bounds
        if x1 < X0 or x0 > X0 + W or z1 < Z0 or z0 > Z0 + H: continue
        i0, i1 = max(0, int((x0 - X0) // TS)), min(NX - 1, int((x1 - X0) // TS)); j0, j1 = max(0, int((z0 - Z0) // TS)), min(NZ - 1, int((z1 - Z0) // TS))
        for j in range(j0, j1 + 1):
            for i in range(i0, i1 + 1):
                tx, tz = X0 + i * TS, Z0 + j * TS
                q = p if (i0 == i1 and j0 == j1) else shapely.clip_by_rect(p, tx - 1, tz - 1, tx + TS + 1, tz + TS + 1)
                if q.is_empty: continue
                for qq in (q.geoms if hasattr(q, 'geoms') else [q]):
                    if qq.geom_type != 'LineString' or len(qq.coords) < 2: continue
                    a = np.round((np.array(qq.coords) - (tx, tz)) / Q).astype(np.int32)
                    a = a[np.r_[True, np.any(np.diff(a, axis=0) != 0, axis=1)]]
                    if len(a) < 2: continue
                    tiles[j * NX + i].append((code, a)); stat[code & 15] += 1; nv += len(a)
def uv(v, o):
    while v >= 0x80: o.append((v & 0x7f) | 0x80); v >>= 7
    o.append(v)
zz = lambda v: (v << 1) ^ (v >> 31)
body = bytearray(); offs = []
for t in tiles:
    offs.append(len(body)); t.sort(key=lambda q: q[0] & 15)
    uv(len(t), body)
    for code, a in t:
        body.append(code); uv(len(a), body)
        d = np.diff(np.vstack([[0, 0], a]), axis=0)
        for dx, dz in d: uv(zz(int(dx)), body); uv(zz(int(dz)), body)
offs.append(len(body))
raw = struct.pack('<4sIIIff', b'RDS1', NX, NZ, TS, X0, Z0) + np.array(offs, '<u4').tobytes() + bytes(body)
comp = zlib.compress(raw, 9)
out = 'roads_t.bin' if TRACKS else 'roads.bin'
open(out, 'wb').write(struct.pack('<4sI', b'RDZ1', len(raw)) + comp)
print(out, 'lines', sum(stat.values()), 'verts', nv, 'raw MB', len(raw) / 1e6, 'zlib MB', len(comp) / 1e6)
print(sorted(stat.items()))
pickle.dump(tiles, open(out + '.tiles.pkl', 'wb'))
pickle.dump(BR, open('bridges2.pkl', 'wb')); print('bridges', len(BR), Counter(c & 15 for c, a in BR).most_common())
