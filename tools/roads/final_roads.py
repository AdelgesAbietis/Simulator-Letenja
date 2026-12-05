# clipped road pieces (roads.bin.tiles.pkl) -> roads.bin: per tile, per class, merged chains, delta varints
import pickle, zlib, struct, numpy as np, shapely, sys
from shapely.ops import linemerge
from collections import defaultdict, Counter
tiles = pickle.load(open('roads.bin.tiles.pkl', 'rb'))
dsi = np.load('dsi.npy'); um = np.load('um.npy')
X0, Z0, TS, NX, NZ, QN = -224000.0, -140000.0, 2048, 198, 160, 2.0
TOL = {0: 2, 1: 2, 2: 2, 3: 2.5, 4: 2.5, 5: 3.5, 6: 3.5, 7: 3.5, 8: 4, 9: 4, 10: 3.5, 11: 4, 13: 2.5, 14: 2.5, 15: 2}
BAND, UM_MIN, UM_SVC = 10000, 0.15, 0.15
def uv(v, o):
    while v >= 0x80: o.append((v & 0x7f) | 0x80); v >>= 7
    o.append(v)
zz = lambda v: (v << 1) ^ (v >> 31)
body = bytearray(); offs = []; nv = nl = 0; by = Counter()
for ti, t in enumerate(tiles):
    offs.append(len(body))
    tx, tz = X0 + (ti % NX) * TS, Z0 + (ti // NX) * TS
    grp = defaultdict(list)
    for code, a in t:
        c = code & 15
        m = a[len(a) // 2] * 0.5 + (tx, tz); ci = min(max(int((m[0] - X0) // 100), 0), 4039); cj = min(max(int((m[1] - Z0) // 100), 0), 3259)
        if c in (8, 9) and um[cj, ci] < UM_SVC: continue
        if c in (5, 6, 7, 10, 11) and dsi[cj, ci] > BAND and um[cj, ci] < UM_MIN: continue
        grp[c].append(shapely.LineString(a * 0.5))
    uv(len(grp), body)
    for c in sorted(grp):
        g = linemerge(grp[c]) if len(grp[c]) > 1 else grp[c][0]
        arrs = []
        for l in (list(g.geoms) if hasattr(g, 'geoms') else [g]):
            a2 = np.round(np.array(shapely.simplify(l, TOL[c]).coords) / QN).astype(np.int32)
            a2 = a2[np.r_[True, np.any(np.diff(a2, axis=0) != 0, axis=1)]]
            if len(a2) >= 2: arrs.append(a2)
        cur = np.array([0, 0]); order = []; left = list(range(len(arrs)))
        while left:
            st = np.array([arrs[k][0] for k in left]); en = np.array([arrs[k][-1] for k in left])
            ds = np.abs(st - cur).sum(1); de = np.abs(en - cur).sum(1); i, j = int(ds.argmin()), int(de.argmin())
            if de[j] < ds[i]: k = left.pop(j); arrs[k] = arrs[k][::-1]
            else: k = left.pop(i)
            order.append(arrs[k]); cur = arrs[k][-1]
        n0 = len(body); body.append(c); uv(len(order), body); cur = np.array([0, 0])
        for a2 in order:
            uv(len(a2), body)
            for dx, dz in np.diff(np.vstack([cur, a2]), axis=0): uv(zz(int(dx)), body); uv(zz(int(dz)), body)
            cur = a2[-1]; nv += len(a2); nl += 1
        by[c] += len(body) - n0
offs.append(len(body))
raw = struct.pack('<4sIIIfff', b'RDS2', NX, NZ, TS, X0, Z0, QN) + np.array(offs, '<u4').tobytes() + bytes(body)
comp = zlib.compress(raw, 9)
open('out_roads.bin', 'wb').write(struct.pack('<4sI', b'RDZ1', len(raw)) + comp)
print('lines', nl, 'verts', nv, 'raw', len(raw) / 1e6, 'file', (len(comp) + 8) / 1e6)
print({k: round(v / 1e6, 2) for k, v in sorted(by.items())})
