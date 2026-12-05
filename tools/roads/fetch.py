import json, sys, pickle, numpy as np, pyarrow.parquet as pq, pyarrow.compute as pc, shapely
from concurrent.futures import ThreadPoolExecutor
from rr import RF
B = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
W, S_, E, N = 11.95, 44.30, 17.50, 47.57
hits = json.load(open('hits_type=segment.json'))
COLS = ['subtype', 'class', 'subclass', 'geometry', 'bbox', 'road_flags', 'level_rules']
def job(a):
    k, g = a
    f = pq.ParquetFile(RF(B + k))
    t = f.read_row_group(g, columns=COLS)
    bb = t.column('bbox').combine_chunks()
    m = pc.and_(pc.and_(pc.less_equal(bb.field('xmin'), E), pc.greater_equal(bb.field('xmax'), W)), pc.and_(pc.less_equal(bb.field('ymin'), N), pc.greater_equal(bb.field('ymax'), S_)))
    t = t.filter(m).drop_columns(['bbox'])
    return t.to_pylist()
tasks = [(k, h[0]) for k, hs in hits for h in hs]
rows = []
with ThreadPoolExecutor(8) as ex:
    for i, r in enumerate(ex.map(job, tasks)):
        rows += r
        if i % 10 == 0: print(i, len(tasks), len(rows), flush=True)
for r in rows: r['geometry'] = shapely.from_wkb(r['geometry']).coords[:] if r['geometry'] else None
pickle.dump(rows, open('seg_raw.pkl', 'wb'))
from collections import Counter
print(Counter((r['subtype'], r['class']) for r in rows).most_common(40))
