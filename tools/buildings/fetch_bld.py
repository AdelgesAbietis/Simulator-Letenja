import json, pickle, pyarrow.parquet as pq, pyarrow as pa, pyarrow.compute as pc
from concurrent.futures import ThreadPoolExecutor
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'roads'))
from rr import RF
B = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
W, S_, E, N = 11.95, 44.30, 17.50, 47.57
hits = json.load(open('hits_type=building.json'))
TALLC = ['chimney', 'tower', 'transformer_tower', 'water_tower', 'silo', 'storage_tank', 'church', 'cathedral', 'bell_tower', 'cooling_tower', 'grandstand', 'stadium', 'industrial']
def job(a):
    k, g = a
    f = pq.ParquetFile(RF(B + k))
    t = f.read_row_group(g, columns=['height', 'num_floors', 'class', 'bbox', 'is_underground'])
    bb = t.column('bbox')
    inb = pc.and_(pc.and_(pc.greater_equal(pc.struct_field(bb, 'xmax'), W), pc.less_equal(pc.struct_field(bb, 'xmin'), E)),
                  pc.and_(pc.greater_equal(pc.struct_field(bb, 'ymax'), S_), pc.less_equal(pc.struct_field(bb, 'ymin'), N)))
    h = pc.fill_null(pc.cast(t.column('height'), pa.float64()), 0); fl = pc.fill_null(pc.cast(t.column('num_floors'), pa.float64()), 0)
    tall = pc.or_(pc.greater_equal(h, 18), pc.greater_equal(fl, 7))   # as build_tall.py and the README
    cls = pc.is_in(t.column('class'), value_set=pa.array(['chimney', 'church', 'cathedral', 'bell_tower', 'tower', 'water_tower', 'silo', 'transformer_tower']))
    m = pc.and_(inb, pc.or_(tall, pc.fill_null(cls, False)))
    idx = pc.indices_nonzero(m)
    if len(idx) == 0: return None
    full = f.read_row_group(g, columns=['id', 'names', 'height', 'min_height', 'num_floors', 'min_floor', 'class', 'subtype', 'roof_shape', 'roof_height', 'facade_color', 'roof_color', 'geometry', 'bbox', 'has_parts', 'is_underground'])
    return full.take(idx)
jobs = [(k, g) for k, hs in hits for g, n, s in hs]
done = [0]
def wrap(a):
    r = job(a); done[0] += 1
    if done[0] % 40 == 0: print(done[0], '/', len(jobs), flush=True)
    return r
with ThreadPoolExecutor(10) as ex: parts = [p for p in ex.map(wrap, jobs) if p is not None]
t = pa.concat_tables(parts)
print('rows', t.num_rows)
pq.write_table(t, 'bld_raw.parquet')
