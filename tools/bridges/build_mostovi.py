# bridges2.pkl (bridge pieces from Overture, game coords) -> mostovi.bin
# pieces that meet end to end are joined first, so a viaduct split in the data is still one deck from bank to bank
import pickle, numpy as np, struct, zlib, math
from collections import defaultdict, Counter
B = pickle.load(open('../roads/bridges2.pkl', 'rb'))
X0, Z0, W, H, TS = -224000.0, -140000.0, 404000.0, 326000.0, 4096
NX, NZ = math.ceil(W / TS), math.ceil(H / TS)
# pieces drawn by hand (their index in bridges2.pkl for Overture 2026-11-18.0): the Krk bridge arches (1), the Solkan bridge stone arch (4)
SPECIAL = {6138: 1, 6139: 1, 4956: 4}
plen = lambda a: float(np.hypot(*np.diff(a, axis=0).T).sum())
key = lambda p: (int(round(p[0] * 2)), int(round(p[1] * 2)))
grp = lambda c: 1 if (c & 15) in (13, 14) else 0
ends = defaultdict(list)
for i, (c, a) in enumerate(B):
    ends[(grp(c), key(a[0]))].append((i, 0)); ends[(grp(c), key(a[-1]))].append((i, 1))
used = [False] * len(B); chains = []
for i in range(len(B)):
    if used[i]: continue
    used[i] = True; c0 = B[i][0]; pts = [B[i][1]]; members = [i]
    for side in (1, 0):   # grow at the end, then at the start
        while True:
            a = pts[-1] if side else pts[0]
            p = a[-1] if side else a[0]
            lst = ends[(grp(c0), key(p))]
            if len(lst) != 2: break
            nxt = [(j, e) for j, e in lst if not used[j]]
            if len(nxt) != 1: break
            j, e = nxt[0]; used[j] = True; members.append(j); b = B[j][1]
            if side: pts.append(b if e == 0 else b[::-1])
            else: pts.insert(0, b if e == 1 else b[::-1])
    a = np.vstack([pts[0]] + [q[1:] for q in pts[1:]])
    cls = max(members, key=lambda j: plen(B[j][1])); cls = B[cls][0] & 15
    fl = max([SPECIAL.get(j, 0) for j in members])
    chains.append((cls, fl, a, members))
print('pieces', len(B), 'bridges', len(chains), 'joined', sum(1 for q in chains if len(q[3]) > 1))
# final_roads.py leaves out service roads and parking aisles (8, 9) outside settlements and minor roads (5, 6, 7, 10, 11) outside
# settlements more than 10 km from Slovenia; a bridge of such a road would stand alone, so it is skipped when that holds within
# 200 m of its ends and its middle (masks.py's rasters, 100 m cells)
dsi = np.load('../roads/dsi.npy'); um = np.load('../roads/um.npy')
def gone(c, p, r=2):   # final_roads.py keeps no road of class c within r cells of p
    i, j = min(max(int((p[0] - X0) // 100), 0), um.shape[1] - 1), min(max(int((p[1] - Z0) // 100), 0), um.shape[0] - 1)
    s = np.s_[max(j - r, 0):j + r + 1, max(i - r, 0):i + r + 1]
    return (c in (8, 9) and um[s].max() < 0.15) or (c in (5, 6, 7, 10, 11) and dsi[s].min() > 10000 and um[s].max() < 0.15)
tiles = [[] for _ in range(NX * NZ)]; st = Counter(); npt = 0; skipped = 0
for cls, fl, a, members in chains:
    L = plen(a)
    if L < 22: skipped += 1; continue
    m = a[len(a) // 2] if len(a) > 2 else (a[0] + a[-1]) / 2
    if all(gone(cls, p) for p in (a[0], m, a[-1])): skipped += 1; continue
    i, j = int((m[0] - X0) // TS), int((m[1] - Z0) // TS)
    if not (0 <= i < NX and 0 <= j < NZ): skipped += 1; continue
    q = np.round((a - (X0 + i * TS, Z0 + j * TS)) * 2).astype(np.int64)
    q = q[np.r_[True, np.any(np.diff(q, axis=0) != 0, axis=1)]]
    if len(q) < 2 or np.abs(q).max() > 32767: skipped += 1; continue
    tiles[j * NX + i].append((cls, fl, q)); st[cls] += 1; npt += len(q)
body = bytearray(); offs = []
for t in tiles:
    offs.append(len(body)); body += struct.pack('<H', len(t))
    for cls, fl, q in t: body += struct.pack('<BBH', cls, fl, len(q)) + q.astype('<i2').tobytes()
offs.append(len(body))
raw = struct.pack('<4sIIIff', b'MST1', NX, NZ, TS, X0, Z0) + np.array(offs, '<u4').tobytes() + bytes(body)
comp = zlib.compress(raw, 9)
open('mostovi.bin', 'wb').write(struct.pack('<4sI', b'MSZ1', len(raw)) + comp)
print('kept', sum(st.values()), 'skipped', skipped, 'points', npt, 'raw', len(raw), 'file', len(comp) + 8)
print(sorted(st.items()))
Ls = sorted((plen(a), cls, fl, a[0].round().tolist()) for cls, fl, a, m in chains)[::-1]
for q in Ls[:15]: print(round(q[0]), q[1], q[2], q[3])
print('>=300 m', sum(1 for q in Ls if q[0] >= 300), '>=500 m', sum(1 for q in Ls if q[0] >= 500))
print('special', [(cls, fl, round(plen(a)), m) for cls, fl, a, m in chains if fl])
