# Assemble the game's terrain: teren.bin (deflated rasters) + teren.json (metadata, features)
import numpy as np, sys, json, csv, zlib, struct, time, os
from scipy import ndimage as nd
sys.path.insert(0, '.')
from grid import *
from old import load_old
import feat
from pyproj import Transformer
import shapely
from shapely.geometry import shape, LineString, MultiLineString, box
from shapely.ops import transform as stransform
from rasterio.features import rasterize

t0 = time.time()
OUT = sys.argv[1] if len(sys.argv) > 1 else 'out'
os.makedirs(OUT, exist_ok=True)
fwd = Transformer.from_crs(4326, 3035, always_xy=True)
def w(lo, la):
    E, N = fwd.transform(lo, la); return E - E0, -(N - N0)
def wxy(x, y, z=None):  # shapely transform: lon/lat -> world x, z
    E, N = fwd.transform(x, y); return np.asarray(E) - E0, -(np.asarray(N) - N0)
sstep = lambda a, b, x: np.clip((x - a) / (b - a), 0, 1) ** 2 * (3 - 2 * np.clip((x - a) / (b - a), 0, 1))

dem = np.load('dem100.npy')
F = np.load('wcfrac.npz'); fr = {int(k[1:]): F[k].astype(np.float32) for k in F.files}
WA = np.load('water.npz'); wf = WA['f'].astype(np.float32); wet = WA['wet'].astype(np.float32); sea = WA['sea']; lake = WA['lake']; level = WA['level']
FO = np.load('forest.npz'); dcover = FO['cover'].astype(np.float32); dh = FO['chgt'].astype(np.float32); dhas = FO['has']; scon = FO['con'].astype(np.float32)
D, oh, oc = load_old('old_teren.json')

# ---------------- countries
CC = {'SVN': 1, 'AUT': 2, 'ITA': 3, 'HRV': 4, 'HUN': 5, 'BIH': 6}
CNAME = ['', 'Slovenija', 'Avstrija', 'Italija', 'Hrvaška', 'Madžarska', 'Bosna in Hercegovina']
ext = box(X0 - 5000, Z0 - 5000, X0 + W * CELL + 5000, Z0 + H * CELL + 5000)
polys = []
for f in json.load(open('../dl/ne/ne_10m_admin_0_countries.geojson', encoding='utf-8'))['features']:
    a3 = f['properties']['ADM0_A3']
    if a3 in CC:
        g = stransform(wxy, shape(f['geometry'])).intersection(ext)
        if not g.is_empty: polys.append((g, CC[a3]))
from affine import Affine
ctry = rasterize(polys, out_shape=(H, W), transform=Affine(CELL, 0, X0, 0, CELL, Z0), fill=0, dtype='uint8')
# Slovenia: the old dataset's own mask (200 m) is more precise than Natural Earth
oi, oj = int(round((-138100 - X0) / CELL)), int(round((-101600 - Z0) / CELL))
slo_old = np.zeros((H, W), bool)
slo_old[oj:oj + oc.shape[0] * 2, oi:oi + oc.shape[1] * 2] = np.repeat(np.repeat((oc & 3) == 1, 2, 0), 2, 1)
ctry[slo_old] = 1
ctry[(ctry == 1) & ~slo_old] = 0
# fill the gaps (former SI from NE, sea) with the nearest country
idx = nd.distance_transform_edt(ctry == 0, return_distances=False, return_indices=True)
ctry_f = ctry[idx[0], idx[1]]
print('countries', [(CNAME[k], int((ctry == k).sum())) for k in range(1, 7)], round(time.time() - t0), flush=True)

# ---------------- forests
tree_wc = np.clip(fr[10] + 0.35 * fr[20], 0, 1)
inslo = nd.binary_erosion(slo_old, iterations=1) & dhas | (slo_old & dhas)
tree = np.where(inslo, np.maximum(dcover, 0.5 * tree_wc * (dcover > 0.05)), tree_wc)
hgt_def = 21 - 13 * sstep(1300, 1900, dem)
hgt_def = np.where(fr[20] > fr[10], np.minimum(hgt_def, 7), hgt_def)
coastal = (ctry_f == 4) & (dem < 500) & (fr[20] + fr[30] > 0.25)
hgt_def = np.where(coastal, np.minimum(hgt_def, 11), hgt_def)
chgt = np.where(inslo & (dcover > 0.02), np.clip(dh, 4, 40), hgt_def)
cf = np.select([ctry_f == 2, ctry_f == 3, ctry_f == 1], [0.55 + 0.35 * sstep(600, 1300, dem), 0.15 + 0.7 * sstep(700, 1400, dem), 0.3 + 0.5 * sstep(700, 1300, dem)], 0.08 + 0.6 * sstep(800, 1400, dem))
con = np.where(scon >= 0, scon, cf)
# smooth the stand data a little where it exists so the seam to the heuristic is soft
con = np.clip(con, 0, 1)
print('forest: SLO tree cover %.2f, outside %.2f, conifer SLO %.2f' % (tree[slo_old].mean(), tree[~slo_old].mean(), con[slo_old & (tree > .5)].mean()), round(time.time() - t0), flush=True)

# ---------------- heights
h = dem.copy()
land = ~sea & ~lake
# Copernicus is a surface model: in dense forest it sits ~5 m above the ground (calibrated against
# the old lidar-based Slovenian relief); take the canopy out with the lidar canopy height
h = np.where(land, h - 0.22 * chgt * tree, h)
h[sea] = 0
h[lake] = level[lake]
# keep shores above the lake surface
lk_n = nd.grey_dilation(np.where(lake, level, -1e4), size=3)
sh = land & (lk_n > -1e3) & (h < lk_n + 0.6)
h[sh] = lk_n[sh] + 0.6
sea_n = nd.binary_dilation(sea, iterations=1) & land
h[sea_n] = np.maximum(h[sea_n], 0.4)

# ---------------- runways
runways = []
for r in D['runways']:
    r = dict(r); r['c'] = 1; runways.append(r)
APT = {
    'LOWK': ('Celovec', ['10L']), 'LOWG': ('Gradec', ['16C']), 'LIPQ': ('Trst', ['09']), 'LIPZ': ('Benetke', ['04L', '04R']), 'LIPH': ('Treviso', ['07']),
    'LIPA': ('Aviano', ['05']), 'LIPI': ('Rivolto', ['06']), 'LDZA': ('Zagreb', ['04']), 'LDRI': ('Reka', ['14']), 'LDPL': ('Pulj', ['09']),
    'LDLO': ('Lošinj', ['02']), 'LDVA': ('Varaždin', ['16']), 'LDRG': ('Grobnik', ['09']), 'LHSM': ('Hévíz-Balaton', ['16']), 'LOXZ': ('Zeltweg', ['08R']),
    'LOWZ': ('Zell am See', ['07']), 'LOKL': ('Lienz', ['12']), 'LIPS': ('Istrana', ['08']),
}
ctry_of = {'AT': 2, 'IT': 3, 'HR': 4, 'HU': 5}
aptc = {}
for a in csv.DictReader(open('../dl/oa/airports.csv', encoding='utf-8')):
    if a['ident'] in APT: aptc[a['ident']] = a
for r in csv.DictReader(open('../dl/oa/runways.csv', encoding='utf-8')):
    k = r['airport_ident']
    if k not in APT or r['le_ident'] not in APT[k][1] or not r['le_latitude_deg']: continue
    ax, az = w(float(r['le_longitude_deg']), float(r['le_latitude_deg'])); bx, bz = w(float(r['he_longitude_deg']), float(r['he_latitude_deg']))
    L = float(np.hypot(bx - ax, bz - az)); wd = float(r['width_ft'] or 98) * 0.3048
    n = max(3, int(L / 50)); xs = np.linspace(ax, bx, n); zs = np.linspace(az, bz, n)
    hv = dem[np.clip(((zs - Z0) / CELL).astype(int), 0, H - 1), np.clip(((xs - X0) / CELL).astype(int), 0, W - 1)]
    el = float(np.median(hv)); ae = float(aptc[k]['elevation_ft'] or 0) * 0.3048
    print('  rw %s %s/%s len %.0f m w %.0f m elev dem %.1f oa %.1f' % (k, r['le_ident'], r['he_ident'], L, wd, el, ae))
    runways.append({'icao': k, 'name': APT[k][0], 'ends': [{'id': r['le_ident'], 'x': round(ax, 1), 'z': round(az, 1)}, {'id': r['he_ident'], 'x': round(bx, 1), 'z': round(bz, 1)}],
                    'w': round(max(wd, 18), 1), 'len': round(L), 'elev': round(el, 1), 'paved': True, 'c': ctry_of.get(aptc[k]['iso_country'], 0)})
flat = np.zeros((H, W), bool)
jj, ii = np.mgrid[0:H, 0:W]
for r in runways:
    a, b = r['ends']; ux, uz = b['x'] - a['x'], b['z'] - a['z']; L = np.hypot(ux, uz); ux /= L; uz /= L
    x0, x1 = min(a['x'], b['x']) - 900, max(a['x'], b['x']) + 900; z0, z1 = min(a['z'], b['z']) - 900, max(a['z'], b['z']) + 900
    i0, i1 = max(0, int((x0 - X0) / CELL)), min(W, int((x1 - X0) / CELL) + 1); j0, j1 = max(0, int((z0 - Z0) / CELL)), min(H, int((z1 - Z0) / CELL) + 1)
    cx = X0 + (ii[j0:j1, i0:i1] + 0.5) * CELL - a['x']; cz = Z0 + (jj[j0:j1, i0:i1] + 0.5) * CELL - a['z']
    al = cx * ux + cz * uz; lat = np.abs(-cx * uz + cz * ux)
    dl = np.maximum(np.maximum(-al, al - L), 0); dd = np.maximum(lat - r['w'] / 2, 0)
    d = np.maximum(dl - 150, 0) + np.maximum(dd - 110, 0)   # flat apron: 150 m beyond the ends, 110 m beside
    core = d <= 0
    blend = np.clip(d / 350, 0, 1); blend = blend * blend * (3 - 2 * blend)
    sub = h[j0:j1, i0:i1]; water = (sea | lake)[j0:j1, i0:i1]
    nh = r['elev'] + (sub - r['elev']) * blend
    h[j0:j1, i0:i1] = np.where(water, sub, nh)
    flat[j0:j1, i0:i1] |= core & ~water
print('runways', len(runways), round(time.time() - t0), flush=True)

# ---------------- peaks: put the true summit height on the highest cell nearby
peaks = [dict(p) for p in D['peaks']]
for nm, la, lo, ht in feat.PEAKS:
    x, z = w(lo, la); peaks.append({'name': nm, 'x': round(x), 'z': round(z), 'h': ht, 'new': 1})
okp = []
for p in peaks:
    i, j = int((p['x'] - X0) / CELL), int((p['z'] - Z0) / CELL); r = 8
    win = h[max(0, j - r):j + r + 1, max(0, i - r):i + r + 1]
    if win.size == 0: continue
    k = np.unravel_index(np.argmax(win), win.shape); mj, mi = max(0, j - r) + k[0], max(0, i - r) + k[1]
    if p.get('new') and abs(h[mj, mi] - p['h']) > 220:
        print('  drop peak', p['name'], p['h'], 'dem max', h[mj, mi]); continue
    if p.get('new'): p['x'], p['z'] = round(X0 + (mi + 0.5) * CELL), round(Z0 + (mj + 0.5) * CELL)
    if h[mj, mi] < p['h']:
        e = p['h'] - h[mj, mi]
        for dj in range(-2, 3):
            for di in range(-2, 3):
                q = np.hypot(di, dj) / 2.6
                if q < 1 and 0 <= mj + dj < H and 0 <= mi + di < W: h[mj + dj, mi + di] += e * (1 - q) ** 2
    p.pop('new', None); okp.append(p)
peaks = okp

# ---------------- places
places = [dict(p) for p in D['places'] if p['name'] not in ('Trst', 'Gorica', 'Trbiž', 'Milje')]
for p in places: p['c'] = 1
built = fr[50]
for nm, la, lo, t in feat.PLACES:
    x, z = w(lo, la); i, j = int((x - X0) / CELL), int((z - Z0) / CELL)
    if not (0 <= i < W and 0 <= j < H): continue
    r = 10; win = built[max(0, j - r):j + r + 1, max(0, i - r):i + r + 1]
    if win.sum() > 3:
        gj, gi = np.mgrid[max(0, j - r):j + r + 1, max(0, i - r):i + r + 1]
        wgt = win ** 2; cx = X0 + ((gi * wgt).sum() / wgt.sum() + 0.5) * CELL; cz = Z0 + ((gj * wgt).sum() / wgt.sum() + 0.5) * CELL
        if np.hypot(cx - x, cz - z) < 900: x, z = 0.5 * (x + cx), 0.5 * (z + cz)
    places.append({'name': nm, 'x': round(x), 'z': round(z), 't': t, 'c': int(ctry_f[j, i])})
print('places', len(places), 'peaks', len(peaks), round(time.time() - t0), flush=True)

# ---------------- borders (land boundaries between our countries)
lines = []
for f in json.load(open('../dl/ne/ne_10m_admin_0_boundary_lines_land.geojson', encoding='utf-8'))['features']:
    p = f['properties']
    if p['ADM0_A3_L'] in CC and p['ADM0_A3_R'] in CC:
        g = stransform(wxy, shape(f['geometry'])).intersection(ext).simplify(120)
        for ln in (g.geoms if hasattr(g, 'geoms') else [g]):
            if ln.length > 500: lines.append([[round(c[0] / 10) * 10, round(c[1] / 10) * 10] for c in ln.coords])
print('border lines', len(lines), sum(len(l) for l in lines), flush=True)

# ---------------- pack
q = lambda a, n=15: np.clip(np.round(a * n), 0, n).astype(np.uint8)
hi = np.round(h).astype(np.int32)
d = hi.copy(); d[1:, 1:] = hi[1:, 1:] - hi[1:, :-1] - hi[:-1, 1:] + hi[:-1, :-1]; d[0, 1:] = hi[0, 1:] - hi[0, :-1]; d[1:, 0] = hi[1:, 0] - hi[:-1, 0]
u = d.astype(np.int16).view(np.uint16)
P_h = np.concatenate([(u & 255).astype(np.uint8).ravel(), (u >> 8).astype(np.uint8).ravel()])
lcA = (q(tree) << 4) | q(con)
lcB = (np.clip(np.round(chgt / 2.5), 0, 15).astype(np.uint8) << 4) | q(np.clip(built * 1.15, 0, 1))
rock = np.clip(fr[60] + fr[100], 0, 1)
lcC = (q(fr[40]) << 4) | q(rock)
wat = np.clip(wf + 0.45 * wet, 0, 1); wat[sea] = np.maximum(wat[sea], 0.8); wat[lake] = np.maximum(wat[lake], 0.6)
typ = np.zeros((H, W), np.uint8); typ[lake] = 1; typ[sea] = 2
lcD = (q(wat) << 4) | typ | (flat.astype(np.uint8) << 2) | ((fr[70] > 0.35).astype(np.uint8) << 3)
CW, CH = W // 10, H // 10
cg = ctry_f[:CH * 10, :CW * 10].reshape(CH, 10, CW, 10).transpose(0, 2, 1, 3).reshape(CH, CW, 100)
cgrid = np.array([[np.bincount(cg[j, i], minlength=8).argmax() for i in range(CW)] for j in range(CH)], np.uint8)
sec = [('hgt', P_h), ('lcA', lcA.ravel()), ('lcB', lcB.ravel()), ('lcC', lcC.ravel()), ('lcD', lcD.ravel()), ('ctry', cgrid.ravel())]
with open(f'{OUT}/teren.bin', 'wb') as fo:
    fo.write(b'CSL2'); fo.write(struct.pack('<I', len(sec)))
    for nm, arr in sec:
        z = zlib.compress(arr.tobytes(), 9); fo.write(struct.pack('<I', len(z))); fo.write(z); print('  %-5s %8.2f MB' % (nm, len(z) / 1e6))
meta = {'w': W, 'h': H, 'cell': CELL, 'x0': X0, 'z0': Z0, 'e0': E0, 'n0': N0, 'cw': CW, 'ch': CH, 'cc': 10 * CELL,
        'sections': [s[0] for s in sec], 'countries': CNAME, 'runways': runways, 'places': places, 'peaks': peaks,
        'starts': D['starts'], 'landmarks': D['landmarks'], 'borders': lines}
json.dump(meta, open(f'{OUT}/teren.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
np.save(f'{OUT}/h_final.npy', h); np.save(f'{OUT}/ctry.npy', ctry_f)
print('done', os.path.getsize(f'{OUT}/teren.bin') / 1e6, 'MB bin,', os.path.getsize(f'{OUT}/teren.json') / 1e3, 'kB json', round(time.time() - t0))
