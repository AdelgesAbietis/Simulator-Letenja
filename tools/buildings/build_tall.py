# Tall buildings, chimneys, towers, churches and bell towers from Overture Maps (OpenStreetMap) -> zgradbe.bin
import re, struct, zlib, numpy as np, pandas as pd, shapely, pyarrow.parquet as pq
from pyproj import Transformer
TR = Transformer.from_crs(4326, 3035, always_xy=True)
E0, N0 = 4704356.4, 2573757.5            # world x = E - E0, z = -(N - N0)
X0, Z0, TS = -224000.0, -140000.0, 4096.0
NX, NZ = int(np.ceil(4040 * 100 / TS)), int(np.ceil(3260 * 100 / TS))
def world(g):
    return shapely.transform(g, lambda c: np.column_stack([TR.transform(c[:, 0], c[:, 1])[0] - E0, -(TR.transform(c[:, 0], c[:, 1])[1] - N0)]))
TOWERN = re.compile(r'(?i)\b(tv|sender|sendeturm|toranj|torony|tévétorony|stolp|turm|tower|torre|oddajnik|odašiljač|víztorony|vodotoranj|faro|antena|razgledni)\b|tv-tor|vízt|vodni stolp|vodovodni')
DAMN = re.compile(r'(?i)\b(diga|dam|jez|pregrada|brana|staumauer|sperre)\b')
HYDRO = re.compile(r'(?i)\b(m?he|hidroelektrarna|kraftwerk|centrale)\b')
LOWC = {'house', 'hut', 'farm_auxiliary', 'roof', 'garage', 'garages', 'shed', 'carport', 'detached', 'semidetached_house', 'cabin', 'bungalow', 'terrace', 'parking', 'farm', 'barn', 'stable', 'service', 'transformer_tower', 'kiosk'}
recs = []   # (x, z, kind, payload builder)
b = pq.read_table('bld_raw.parquet').to_pandas()
b['nm'] = b.names.apply(lambda n: n['primary'] if n is not None else None)
gw = world(shapely.from_wkb(b.geometry.values))
gw = shapely.make_valid(gw)
def ext_poly(g):
    if g.geom_type == 'Polygon': return g
    ps = [p for p in getattr(g, 'geoms', []) if p.geom_type == 'Polygon']
    return max(ps, key=lambda p: p.area) if ps else None
n_skip = {}
def skip(r): n_skip[r] = n_skip.get(r, 0) + 1
churches = []
CLS = b['class'].values
for i, row in enumerate(b.itertuples()):
    g = ext_poly(gw[i])
    if g is None or g.area < 4: skip('geom'); continue
    cls = CLS[i] if isinstance(CLS[i], str) else ''; nm = row.nm if isinstance(row.nm, str) else ''
    h = row.height if row.height == row.height and row.height else None
    fl = row.num_floors if row.num_floors == row.num_floors and row.num_floors else None
    if row.is_underground is True: skip('under'); continue
    c = g.centroid; area = g.area; per = g.length; circ = 4 * np.pi * area / per ** 2
    bx0, bz0, bx1, bz1 = g.bounds; ext = max(bx1 - bx0, bz1 - bz0)
    if cls in ('church', 'cathedral', 'chapel') or (cls == 'religious' and (h or 0) < 30):
        churches.append((g, h, nm)); continue
    if h is None and fl is not None: h = fl * 3.1 + 2
    if h is None: skip('noh'); continue
    if fl is not None and h > fl * 4.6 + 25: h = fl * 3.1 + 2           # height that does not fit the floors
    if DAMN.search(nm): skip('dam'); continue
    if HYDRO.search(nm) and h > 40: skip('hydro'); continue
    if cls in LOWC and h > 30: skip('lowclass'); continue
    if h > 60 and circ < 0.9 and fl is None and not TOWERN.search(nm) and cls not in ('office', 'commercial', 'hotel', 'industrial', 'university', 'hospital'): h = min(h, 40)
    if h > 420: skip('absurd'); continue
    if h < 18: skip('low'); continue
    tw = bool(TOWERN.search(nm))
    if circ > 0.93 and ext < 60 and (h / ext >= 3 or tw):
        r = ext / 2
        recs.append((c.x, c.y, 5 if tw else 3, (r, h))); continue
    if circ > 0.95 and ext >= 40 and h < 3 * ext and h > 50:
        recs.append((c.x, c.y, 4, (ext / 2, h))); continue
    gs = g.simplify(0.8, preserve_topology=True)
    co = np.asarray(gs.exterior.coords)[:-1]
    if len(co) > 40: co = np.asarray(g.simplify(2.5).exterior.coords)[:-1]
    if len(co) < 3 or len(co) > 120: skip('verts'); continue
    col = int(zlib.crc32(row.id.encode()) % 251)
    recs.append((c.x, c.y, 0, (co, h, col)))
print('skips', n_skip)
# bell towers and masts from the infrastructure theme
# heights the data leaves out where the 22 m of a typical tower is wrong: the belfry of the chapel by the hut on Kredarica (Kapela
# Marije Snežne, 2515 m) is a small turret on its roof, 40 m from the heliport the game puts there
KNOWN_H = [((-87044.9, -19013.3), 8)]
inf = pq.read_table('inf_raw.parquet', columns=['class', 'height', 'names', 'geometry']).to_pandas()
inf = inf[inf['class'].isin(['bell_tower', 'communication_tower', 'minaret'])].copy()
ig = world(shapely.from_wkb(inf.geometry.values))
bells = []
ICL = inf['class'].values
for i, row in enumerate(inf.itertuples()):
    g = ig[i]; h = row.height if row.height == row.height and row.height else None
    nm = row.names['primary'] if row.names is not None and row.names.get('primary') else ''
    if ICL[i] == 'communication_tower':
        if h is None or h < 40 or h > 420: continue
        c = g.centroid; recs.append((c.x, c.y, 6, (h,))); continue
    if g.geom_type == 'Point': w, ang, c = 6.0, 0.0, g
    else:
        g = ext_poly(shapely.make_valid(g))
        if g is None: continue
        m = g.minimum_rotated_rectangle; co = np.asarray(m.exterior.coords)
        e1, e2 = co[1] - co[0], co[2] - co[1]; w = float(np.clip(max(np.hypot(*e1), np.hypot(*e2)), 3, 16)); ang = float(np.arctan2(e1[1], e1[0])); c = g.centroid
    if h is None or h < 8 or h > 110: h = None
    for (kx, kz), kh in KNOWN_H:
        if np.hypot(c.x - kx, c.y - kz) < 15: h = kh
    bells.append([c.x, c.y, w, ang, h, False])
BX = np.array([q[0] for q in bells]); BZ = np.array([q[1] for q in bells])
# churches: nave as a rotated box, bell tower from the data when one is near, else a typical one at the west end
for g, h, nm in churches:
    m = g.minimum_rotated_rectangle; co = np.asarray(m.exterior.coords)
    e1, e2 = co[1] - co[0], co[2] - co[1]
    if np.hypot(*e1) < np.hypot(*e2): e1, e2 = e2, e1
    L, Wd = float(np.hypot(*e1)), float(np.hypot(*e2)); ux, uz = e1 / L
    c = m.centroid; ang = float(np.arctan2(uz, ux)) % np.pi; ux, uz = np.cos(ang), np.sin(ang)
    if L < 4 or Wd < 3 or L > 200: continue
    d = np.hypot(BX - c.x, BZ - c.y) if len(BX) else np.array([])
    j = int(np.argmin(d)) if len(d) else -1
    small = L < 13
    if j >= 0 and d[j] < max(L * 0.75, 18) and not bells[j][5]:
        bq = bells[j]; bq[5] = True
        off = (bq[0] - c.x) * ux + (bq[1] - c.y) * uz; tw = bq[2]; th = bq[4] or (h if h and h > 15 else 22 + (zlib.crc32(nm.encode()) % 13))
    else:
        off = (L / 2 - 3) if (ux < 0) else -(L / 2 - 3)                   # towards the west (the game puts the tower at x + ux*off)
        off = off if ux != 0 else L / 2 - 3
        tw = min(max(Wd * 0.45, 2.5), 8); th = (h if h and h > 15 else (Wd * 0.9 + 5 if small else 24 + (zlib.crc32(nm.encode()) % 13)))
        if small: tw = min(tw, 3)
    th = float(np.clip(th, 8, 110)); off = float(np.clip(off, -L / 2 - 6, L / 2 + 6))
    recs.append((c.x, c.y, 1, (ang, L, Wd, th, off, tw)))
for q in bells:
    if not q[5]: recs.append((q[0], q[1], 2, (q[3], q[2], q[4] or 22)))
print('records', len(recs), {k: sum(1 for r in recs if r[2] == k) for k in range(7)})
# binary: tiles of 4096 m; coordinates in 1/8 m from the tile corner
tiles = [[] for _ in range(NX * NZ)]
for x, z, k, p in recs:
    if k == 0: x, z = p[0].min(axis=0)   # footprint: the tile of its north-west corner, so no vertex is west or north of the tile corner (u16)
    i, j = int((x - X0) // TS), int((z - Z0) // TS)
    if 0 <= i < NX and 0 <= j < NZ: tiles[j * NX + i].append((x, z, k, p))
U = lambda v: int(np.clip(round(v), 0, 65535))
body = bytearray(); offs = []
for t, L_ in enumerate(tiles):
    offs.append(len(body))
    if not L_: continue
    i, j = t % NX, t // NX; ox, oz = X0 + i * TS, Z0 + j * TS
    q = lambda x, z: struct.pack('<HH', U((x - ox) * 8), U((z - oz) * 8))
    body += struct.pack('<H', len(L_))
    for x, z, k, p in sorted(L_, key=lambda r: r[2]):
        if k == 0:
            co, h, col = p
            # counter-clockwise when seen from above (x east, z south)
            a = 0.5 * np.sum(co[:, 0] * np.roll(co[:, 1], -1) - np.roll(co[:, 0], -1) * co[:, 1])
            if a > 0: co = co[::-1]
            body += struct.pack('<BBHB', 0, len(co), U(h * 10), col)
            for (vx, vz) in co: body += q(vx, vz)
        elif k == 1:
            ang, L, Wd, th, off, tw = p
            body += struct.pack('<B', 1) + q(x, z) + struct.pack('<BBBBbB', int(round(ang / np.pi * 255)) & 255, min(255, round(L)), min(255, round(Wd)), min(255, round(th)), int(np.clip(round(off), -127, 127)), min(255, round(tw * 4)))
        elif k == 2:
            ang, w, h = p
            body += struct.pack('<B', 2) + q(x, z) + struct.pack('<BBB', int(round((ang % np.pi) / np.pi * 255)) & 255, min(255, round(w * 4)), min(255, round(h)))
        elif k in (3, 5):
            r, h = p; body += struct.pack('<B', k) + q(x, z) + struct.pack('<BH', min(255, round(r * 4)), U(h * 10))
        elif k == 4:
            r, h = p; body += struct.pack('<B', 4) + q(x, z) + struct.pack('<BH', min(255, round(r * 2)), U(h * 10))
        elif k == 6:
            (h,) = p; body += struct.pack('<B', 6) + q(x, z) + struct.pack('<H', U(h * 10))
offs.append(len(body))
raw = b'ZGR1' + struct.pack('<IIIff', NX, NZ, int(TS), X0, Z0) + np.array(offs, '<u4').tobytes() + bytes(body)
out = b'ZGZ1' + struct.pack('<I', len(raw)) + zlib.compress(raw, 9)
open('out_zgradbe.bin', 'wb').write(out)
print('raw', len(raw), 'file', len(out))
