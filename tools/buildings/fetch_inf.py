import json, sys, pickle, pyarrow.parquet as pq, pyarrow as pa, pyarrow.compute as pc
from concurrent.futures import ThreadPoolExecutor
import os, sys
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'roads'))
from rr import RF
B = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
W, S_, E, N = 11.95, 44.30, 17.50, 47.57
hits = json.load(open('hits_type=infrastructure.json'))
cols = ['id', 'geometry', 'subtype', 'class', 'height', 'names', 'bbox', 'source_tags']
def job(a):
    k, g = a
    f = pq.ParquetFile(RF(B + k)); t = f.read_row_group(g, columns=cols)
    bb = t.column('bbox')
    m = pc.and_(pc.and_(pc.greater_equal(pc.struct_field(bb, 'xmax'), W), pc.less_equal(pc.struct_field(bb, 'xmin'), E)),
                pc.and_(pc.greater_equal(pc.struct_field(bb, 'ymax'), S_), pc.less_equal(pc.struct_field(bb, 'ymin'), N)))
    t = t.filter(m)
    keep = pc.or_(pc.is_in(t.column('subtype'), value_set=pa.array(['tower', 'power', 'communication', 'utility', 'industrial', 'waste_management', 'water'])), pc.greater_equal(pc.fill_null(t.column('height'), 0), 30))
    return t.filter(keep)
jobs = [(k, g) for k, hs in hits for g, n, s in hs]
with ThreadPoolExecutor(8) as ex: parts = list(ex.map(job, jobs))
t = pa.concat_tables(parts)
print(t.num_rows)
pq.write_table(t, 'inf_raw.parquet')
