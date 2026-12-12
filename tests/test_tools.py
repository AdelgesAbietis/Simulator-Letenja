# Regression tests for the Python data tools in tools/: python -m unittest discover -s tests -p "test_*.py"
#
# The scripts do their work when they run and need large downloads (and packages such as shapely, pyproj or rasterio),
# so run() compiles only the top-level statements a test asks for into a fresh namespace, with stubs for what they use.
# A script that needs only numpy and the standard library runs whole, on small inputs in a temporary folder.
import ast, base64, io, json, os, pickle, struct, subprocess, sys, tempfile, types, unittest, warnings, zlib
from contextlib import chdir, redirect_stdout
from types import SimpleNamespace
from unittest import mock
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BT = 'tools/buildings/build_tall.py'
S4 = 'tools/terrain/s4_assemble.py'


def run(rel, *keys, **ns):
    """Run top-level statements of the script rel (path from the repo root) in a namespace holding ns; return the namespace.
    A key that is a name picks the statement that binds it (def, class, import, assignment or for target); any other key
    (it needs a character that cannot be in a name, e.g. '.' or '(') picks the statement whose source contains it; a
    (first, last) pair picks the statements from one to the other. Each picked statement runs once, in source order."""
    path = os.path.join(ROOT, *rel.split('/'))
    with open(path, encoding='utf-8') as f: src = f.read()
    body = ast.parse(src, path).body; lines = [l + b'\n' for l in src.encode().split(b'\n')]

    def text(st):   # what ast.get_source_segment gives, without splitting the whole file again for every statement
        seg = b''.join(lines[st.lineno - 1:st.end_lineno])
        return seg[st.col_offset:len(seg) - len(lines[st.end_lineno - 1]) + st.end_col_offset].decode()

    def binds(st):
        if isinstance(st, (ast.FunctionDef, ast.ClassDef)): return {st.name}
        if isinstance(st, (ast.Import, ast.ImportFrom)): return {(a.asname or a.name).split('.')[0] for a in st.names}
        ts = st.targets if isinstance(st, ast.Assign) else [st.target] if isinstance(st, (ast.AugAssign, ast.AnnAssign, ast.For)) else []
        return {n.id for t in ts for n in ast.walk(t) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)}

    def pick(key):
        hit = [k for k, st in enumerate(body) if (key in binds(st) if key.isidentifier() else key in text(st))]
        assert len(hit) == 1, f'{rel}: {len(hit)} top-level statements match {key!r}'
        return hit[0]
    idx = set()
    for key in keys:
        a, b = (pick(key[0]), pick(key[1])) if isinstance(key, tuple) else (pick(key),) * 2
        idx.update(range(a, b + 1))
    exec(compile(ast.Module([body[k] for k in sorted(idx)], []), path, 'exec'), ns)
    return ns


def ansi_open(enc):
    """open() as on Windows, where a text file opened without an encoding uses the ANSI code page (cp1250 for Slovenian, cp1252 for Western European)"""
    def op(file, mode='r', *a, encoding=None, **k):
        return open(file, mode, *a, encoding=encoding or (None if 'b' in mode else enc), **k)
    return op


def write_json(path, o):
    with open(path, 'w', encoding='utf-8') as f: json.dump(o, f, ensure_ascii=False)


def old_teren(path, h, cls, **more):
    """a small old_teren.json (teren.json of version 1.6): heights as int16 deltas along the rows, low bytes then high bytes"""
    d = np.diff(h, axis=1, prepend=0).astype(np.int16).view(np.uint16)
    pack = lambda b: base64.b64encode(zlib.compress(b)).decode()
    write_json(path, dict(w=h.shape[1], h=h.shape[0], hgt=pack(np.concatenate([d & 255, d >> 8]).astype(np.uint8).tobytes()), cls=pack(cls.astype(np.uint8).tobytes()), **more))


def zg(recs):
    """build_tall.py's zgradbe.bin writer run on recs, read back the way the game reads it (index.html zgParse)"""
    out = run(BT, 'X0', 'NX', ('tiles', 'out'), np=np, struct=struct, zlib=zlib, recs=recs)['out']
    assert out[:4] == b'ZGZ1'; raw = zlib.decompress(out[8:]); assert raw[:4] == b'ZGR1'
    NX, NZ, TS = struct.unpack_from('<III', raw, 4); x0, z0 = struct.unpack_from('<ff', raw, 16)
    offs = struct.unpack_from(f'<{NX * NZ + 1}I', raw, 24); base = 24 + 4 * (NX * NZ + 1); res = []
    for t in range(NX * NZ):
        if offs[t + 1] <= offs[t]: continue
        ox, oz = x0 + (t % NX) * TS, z0 + (t // NX) * TS; p = base + offs[t]
        (n,) = struct.unpack_from('<H', raw, p); p += 2
        for _ in range(n):
            k = raw[p]; p += 1
            if k == 0:
                nv, h, col = struct.unpack_from('<BHB', raw, p); p += 4
                res.append(dict(k=0, h=h / 10, xz=np.frombuffer(raw, '<u2', 2 * nv, p).reshape(nv, 2) / 8 + (ox, oz))); p += 4 * nv
                continue
            x, z = np.frombuffer(raw, '<u2', 2, p) / 8 + (ox, oz); p += 4
            assert k == 1, f'record kind {k} is not decoded here'
            a, L, W, th, off, tw = struct.unpack_from('<BBBBbB', raw, p); p += 6
            res.append(dict(k=1, x=x, z=z, ux=np.cos(a / 255 * np.pi), uz=np.sin(a / 255 * np.pi), L=L, W=W, h=th, off=off, tw=tw / 4))
    return res


def mostovi(path):
    """mostovi.bin -> [(road class, flag, points in game coordinates)], read the way the game reads it"""
    with open(path, 'rb') as f: b = f.read()
    assert b[:4] == b'MSZ1'; raw = zlib.decompress(b[8:]); assert raw[:4] == b'MST1'
    NX, NZ, TS = struct.unpack_from('<III', raw, 4); x0, z0 = struct.unpack_from('<ff', raw, 16)
    offs = struct.unpack_from(f'<{NX * NZ + 1}I', raw, 24); base = 24 + 4 * (NX * NZ + 1); res = []
    for t in range(NX * NZ):
        p = base + offs[t]; (n,) = struct.unpack_from('<H', raw, p); p += 2
        for _ in range(n):
            c, fl, npt = struct.unpack_from('<BBH', raw, p); p += 4
            res.append((c, fl, np.frombuffer(raw, '<i2', 2 * npt, p).reshape(npt, 2) / 2 + (x0 + (t % NX) * TS, z0 + (t // NX) * TS))); p += 4 * npt
    return res


class Buildings(unittest.TestCase):
    # I1: a church without a bell tower in the data gets a typical one at the west end of the nave, above the doors. The game
    # puts it at x + ux*off with ux = cos(ang) (index.html: church mesh, zgIn and obHit), and world x grows to the east.
    # The churches loop runs on stand-ins for the nave's shapely minimum rotated rectangle, with no bell tower in the data.
    def test_typical_church_bell_tower_stands_at_the_west_end_of_the_nave(self):
        X0, Z0 = -224000.0, -140000.0; c = np.array([X0 + 1000, Z0 + 1000])

        def nave(e1, W=12.0):   # a nave of 12 m by |e1|, its rectangle's first edge e1 (shapely may start it at either end)
            e1 = np.array(e1, float); e2 = np.array([-e1[1], e1[0]]) / np.hypot(*e1) * W; p0 = c - (e1 + e2) / 2
            box = SimpleNamespace(exterior=SimpleNamespace(coords=[p0, p0 + e1, p0 + e1 + e2, p0 + e2, p0]), centroid=SimpleNamespace(x=c[0], y=c[1]))
            return SimpleNamespace(minimum_rotated_rectangle=box)
        for e1 in ((30, 0), (-30, 0), (28, 10), (-28, 10), (28, -10), (-28, -10), (10, 28), (10, -28)):
            with self.subTest(nave_edge=e1):
                recs = run(BT, 'in churches:', np=np, zlib=zlib, churches=[(nave(e1), None, 'sv. Jakob')], bells=[], BX=np.array([]), BZ=np.array([]), recs=[])['recs']
                (r,) = zg(recs)
                self.assertEqual(abs(r['off']), round(np.hypot(*e1) / 2 - 3))
                self.assertLess(r['ux'] * r['off'], 0, f'the tower is {r["ux"] * r["off"]:+.1f} m east of the nave centre')

    # I3: footprint vertices are u16 offsets in 1/8 m from the corner of the record's 4096 m tile (index.html zgParse), and the
    # buildings loop gives the footprint's centroid as the record's x, z; a footprint across the west or north edge of its
    # centroid's tile must still come back whole (the game draws, fills and collides with the decoded footprint)
    def test_building_footprint_across_a_tile_edge_comes_back_whole(self):
        X0, Z0 = -224000.0, -140000.0
        west = np.array([[X0 + 4086, Z0 + 100], [X0 + 4126, Z0 + 100], [X0 + 4126, Z0 + 120], [X0 + 4086, Z0 + 120]])     # 10 of its 40 m west of the edge
        north = np.array([[X0 + 300, Z0 + 4090], [X0 + 330, Z0 + 4090], [X0 + 330, Z0 + 4130], [X0 + 300, Z0 + 4130]])    # 6 of its 40 m north of the edge
        got = {r['h']: r['xz'] for r in zg([(co[:, 0].mean(), co[:, 1].mean(), 0, (co, h, 3)) for co, h in ((west, 25.0), (north, 31.0))])}
        for co, h in ((west, 25.0), (north, 31.0)):
            with self.subTest(height=h):
                np.testing.assert_allclose(sorted(map(tuple, got[h] - (X0, Z0))), sorted(map(tuple, co - (X0, Z0))), atol=1 / 16)

    # I5: the README and build_tall.py (it skips h < 18) keep buildings of 18 m or more or of 7 floors or more, and all churches,
    # so fetch_bld.py must download the ones of 18 to 20 m too. pyarrow is not installed here: numpy masked arrays stand in for
    # the few compute kernels job() uses, and for one row group of the Overture buildings file
    def test_fetch_downloads_buildings_of_18_m_or_more(self):
        ma = np.ma; bb = lambda *lon: dict(xmin=np.array(lon), xmax=np.array(lon) + 0.001, ymin=np.full(len(lon), 46.05), ymax=np.full(len(lon), 46.051))
        rows = dict(id=['18.5 m, 5 floors', '19.9 m', '20 m', '7 floors', '12 m, 3 floors', 'church', '25 m, off the map', '17.9 m'],
                    height=ma.masked_invalid([18.5, 19.9, 20, np.nan, 12, np.nan, 25, 17.9]), num_floors=ma.masked_invalid([5, np.nan, np.nan, 7, 3, np.nan, np.nan, np.nan]),
                    bbox=bb(14.5, 14.5, 14.5, 14.5, 14.5, 14.5, 20.5, 14.5), is_underground=np.zeros(8, bool),
                    **{'class': ma.masked_array(['apartments', '', 'office', '', 'house', 'church', '', ''], [0, 1, 0, 1, 0, 0, 1, 1])})

        class Table:   # what job() uses of a pyarrow Table
            def column(self, k): return rows[k]
            def take(self, idx): return [rows['id'][i] for i in idx]
        pc = SimpleNamespace(and_=ma.logical_and, or_=ma.logical_or, greater_equal=ma.greater_equal, less_equal=ma.less_equal,
                             fill_null=lambda a, v: ma.asarray(a).filled(v), cast=lambda a, t: ma.asarray(a).astype(t), struct_field=lambda a, k: a[k],
                             is_in=lambda a, value_set: ma.masked_array(np.isin(ma.getdata(a), value_set), ma.getmaskarray(a)),
                             indices_nonzero=lambda m: np.flatnonzero(ma.filled(m, False)))
        pa = SimpleNamespace(float64=lambda: np.float64, array=np.array)
        pq = SimpleNamespace(ParquetFile=lambda src: SimpleNamespace(read_row_group=lambda g, columns: Table()))
        job = run('tools/buildings/fetch_bld.py', 'B', 'W', 'job', pc=pc, pa=pa, pq=pq, RF=lambda url: url)['job']
        self.assertEqual(job(('buildings/part-0.parquet', 0)), ['18.5 m, 5 floors', '19.9 m', '20 m', '7 floors', 'church'])


class Terrain(unittest.TestCase):
    ENCODINGS = ('cp1252', 'cp1250')   # what open() uses without an encoding on Windows, unless Python runs in UTF-8 mode

    def setUp(self):
        self.enterContext(warnings.catch_warnings()); warnings.simplefilter('ignore', ResourceWarning)   # the scripts leave their files to the garbage collector
        self.dir = self.enterContext(tempfile.TemporaryDirectory(ignore_cleanup_errors=True))

    # I2: old_teren.json (teren.json of version 1.6) is UTF-8 with Slovenian names: cp1252 cannot read 'č' (C4 8D), cp1250 garbles it
    def test_old_teren_json_loads_with_its_slovenian_names_whatever_the_platform_encoding(self):
        h = np.array([[100, 105, 98], [0, -3, 2864]]); cls = np.array([[1, 2, 1], [0, 1, 3]])
        p = os.path.join(self.dir, 'old_teren.json'); old_teren(p, h, cls, peaks=[{'name': 'Storžič', 'x': 0, 'z': 0, 'h': 2132}], places=[{'name': 'Čedad'}])
        for enc in self.ENCODINGS:
            with self.subTest(encoding=enc):
                D, oh, oc = run('tools/terrain/old.py', 'load_old', json=json, base64=base64, zlib=zlib, np=np, open=ansi_open(enc))['load_old'](p)
                self.assertEqual([D['peaks'][0]['name'], D['places'][0]['name']], ['Storžič', 'Čedad'])
                np.testing.assert_array_equal(oh, h); np.testing.assert_array_equal(oc, cls)

    # I2: the Natural Earth GeoJSON files are UTF-8, with names in many scripts ('с' is D1 81: 0x81 is not in cp1252 or cp1250)
    def test_assemble_reads_the_natural_earth_geojson_whatever_the_platform_encoding(self):
        ne = os.path.join(self.dir, 'dl', 'ne'); work = os.path.join(self.dir, 'build'); os.makedirs(ne); os.makedirs(work)
        write_json(os.path.join(ne, 'ne_10m_admin_0_countries.geojson'), {'type': 'FeatureCollection', 'features': [
            {'type': 'Feature', 'properties': {'ADM0_A3': 'AUT', 'NAME_SL': 'Avstrija', 'NAME_RU': 'Австрия'}, 'geometry': None},
            {'type': 'Feature', 'properties': {'ADM0_A3': 'DEU', 'NAME_SL': 'Nemčija', 'NAME_RU': 'Германия'}, 'geometry': None}]})
        write_json(os.path.join(ne, 'ne_10m_admin_0_boundary_lines_land.geojson'), {'type': 'FeatureCollection', 'features': [
            {'type': 'Feature', 'properties': {'ADM0_A3_L': 'SVN', 'ADM0_A3_R': 'AUT', 'NAME_RU': 'Словения / Австрия'}, 'geometry': None}]})

        class Geom:   # stands in for a shapely geometry, already in game coordinates
            is_empty = False; length = 1000.0; coords = [(0.0, 0.0), (1000.0, 0.0)]
            def intersection(self, other): return self
            def simplify(self, tol): return self
        for enc in self.ENCODINGS:
            with self.subTest(encoding=enc), chdir(work):
                ns = run(S4, 'CC', 'polys', 'ne_10m_admin_0_countries.geojson', 'lines', 'ne_10m_admin_0_boundary_lines_land.geojson',
                         json=json, open=ansi_open(enc), shape=lambda g: Geom(), stransform=lambda f, g: g, wxy=None, ext=None)
                self.assertEqual([c for g, c in ns['polys']], [2])
                self.assertEqual(ns['lines'], [[[0, 0], [1000, 0]]])

    # I2: s4_assemble.py writes teren.json with ensure_ascii=False and the game reads it as UTF-8: cp1252 cannot write 'Č', cp1250 writes it as C8
    def test_assemble_writes_teren_json_in_utf8_whatever_the_platform_encoding(self):
        meta = {'countries': ['', 'Slovenija', 'Avstrija', 'Italija', 'Hrvaška', 'Madžarska'], 'places': [{'name': 'Čedad'}], 'peaks': [{'name': 'Storžič'}]}
        for enc in self.ENCODINGS:
            with self.subTest(encoding=enc):
                run(S4, 'json.dump(meta', json=json, open=ansi_open(enc), OUT=self.dir, meta=meta)
                with open(os.path.join(self.dir, 'teren.json'), 'rb') as f: self.assertEqual(json.loads(f.read().decode('utf-8', 'replace')), meta)

    # I2: preview.py reads the teren.json that s4_assemble.py writes in UTF-8
    def test_preview_reads_teren_json_whatever_the_platform_encoding(self):
        meta = {'borders': [], 'places': [{'name': 'Storžič', 'x': 0, 'z': 0, 't': 1}]}
        write_json(os.path.join(self.dir, 'teren.json'), meta)
        for enc in self.ENCODINGS:
            with self.subTest(encoding=enc):
                self.assertEqual(run('tools/terrain/preview.py', 'j', json=json, open=ansi_open(enc), D=self.dir)['j'], meta)

    # I6: README step 3 runs align.py and align3.py right after step 2, which makes old_teren.json; no script writes old_h.npy or
    # old_c.npy, so the two must take the old relief and its land classes from old_teren.json. rasterio is not installed here:
    # stand-ins give align.py an empty mosaic, and both scripts run from the top to where they have loaded the old relief.
    def test_alignment_scripts_load_the_old_relief_from_old_teren_json(self):
        h = np.array([[100, 105, 98], [0, -3, 2864]]); cls = np.array([[1, 2, 1], [0, 1, 3]])
        work = os.path.join(self.dir, 'build'); os.makedirs(work); old_teren(os.path.join(work, 'old_teren.json'), h, cls, peaks=[], places=[])

        def module(name, **attrs):
            m = types.ModuleType(name); m.__dict__.update(attrs); return m
        rio = {'rasterio': module('rasterio', open=lambda f: f), 'rasterio.merge': module('rasterio.merge', merge=lambda srcs: (np.zeros((1, 4, 4)), (0.25, 0.0, 12.0, 0.0, -0.25, 47.0))),
               'rasterio.warp': module('rasterio.warp', reproject=None, Resampling=None), 'rasterio.transform': module('rasterio.transform', from_origin=None, Affine=lambda *a: a)}
        # run as a script, each finds old.py in its own folder, which Python puts first on sys.path
        with mock.patch.dict(sys.modules, rio), mock.patch.object(sys, 'path', [os.path.join(ROOT, 'tools', 'terrain')] + sys.path), chdir(work), redirect_stdout(io.StringIO()):
            a = run('tools/terrain/align.py', ('sys', 'old'))
            b = run('tools/terrain/align3.py', ('np', 'oc'))
        np.testing.assert_array_equal(a['old'], h)
        np.testing.assert_array_equal(b['old'], h); np.testing.assert_array_equal(b['oc'], cls)


class Bridges(unittest.TestCase):
    # I4: build_roads.py cuts every bridge of 25 m or more out of the painted roads, and final_roads.py then leaves out service
    # roads and parking aisles (8, 9) outside settlements and minor roads (5, 6, 7, 10, 11) outside settlements more than 10 km
    # from Slovenia; a 3D bridge of such a road would stand alone with no road on either bank, so mostovi.bin must not have it
    def test_bridges_of_roads_that_final_roads_leaves_out_are_not_built(self):
        X0, Z0 = -224000.0, -140000.0
        with tempfile.TemporaryDirectory() as d:
            for sub in ('roads', 'bridges'): os.makedirs(os.path.join(d, sub))
            # masks.py's rasters (100 m cells) for the map's first 4 x 4 km: a village in the north (built-up share um),
            # Slovenia's 10 km band in the south (distance dsi), open country between them
            um = np.zeros((40, 40), np.float32); um[:10] = 0.5
            dsi = np.full((40, 40), 20000.0, np.float32); dsi[30:] = 5000.0
            np.save(os.path.join(d, 'roads', 'um.npy'), um); np.save(os.path.join(d, 'roads', 'dsi.npy'), dsi)
            ew = lambda c, z: (c, np.array([[X0 + 500, Z0 + z], [X0 + 560, Z0 + z], [X0 + 600, Z0 + z]]))   # a 100 m bridge from west to east
            gone = [ew(8, 1500), ew(5, 1700), ew(6, 1900), ew(9, 2100), ew(11, 2300)]                     # open country, far from Slovenia
            kept = [ew(2, 1600), ew(4, 1800), ew(13, 2000),                                                # main roads and railways go everywhere
                    ew(8, 500), ew(6, 700),                                                                  # in the village
                    ew(5, 3500), ew(7, 3700),                                                                # near Slovenia
                    (8, np.array([[X0 + 1500, Z0 + 950], [X0 + 1500, Z0 + 1100]])),                          # from the village into the fields
                    ew(8, 1150)]                                                                             # next to the village: its road may be painted up to it
            with open(os.path.join(d, 'roads', 'bridges2.pkl'), 'wb') as f: pickle.dump(gone + kept, f)
            r = subprocess.run([sys.executable, os.path.join(ROOT, 'tools', 'bridges', 'build_mostovi.py')], cwd=os.path.join(d, 'bridges'), capture_output=True, text=True)
            self.assertEqual(r.returncode, 0, r.stderr)
            got = sorted((c, *map(int, a[0] - (X0, Z0))) for c, fl, a in mostovi(os.path.join(d, 'bridges', 'mostovi.bin')))
        self.assertEqual(got, sorted((c, *map(int, a[0] - (X0, Z0))) for c, a in kept), 'bridges kept: (road class, x, z of the first point)')


if __name__ == '__main__':
    unittest.main()
