# same row groups and bbox filter as fetch.py, but only subtype + rail_flags: rows line up 1:1 with seg_raw.pkl
import json, pickle, pyarrow.parquet as pq, pyarrow.compute as pc
from concurrent.futures import ThreadPoolExecutor
from rr import RF
B = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
W, S_, E, N = 11.95, 44.30, 17.50, 47.57
hits = json.load(open('hits_type=segment.json'))
COLS = ['subtype', 'class', 'bbox', 'rail_flags']
def job(a):
    k, g = a
    f = pq.ParquetFile(RF(B + k))
    t = f.read_row_group(g, columns=COLS)
    bb = t.column('bbox').combine_chunks()
    m = pc.and_(pc.and_(pc.less_equal(bb.field('xmin'), E), pc.greater_equal(bb.field('xmax'), W)), pc.and_(pc.less_equal(bb.field('ymin'), N), pc.greater_equal(bb.field('ymax'), S_)))
    t = t.filter(m).drop_columns(['bbox'])
    return [(r['subtype'], r['class'], r['rail_flags']) for r in t.to_pylist()]
tasks = [(k, h[0]) for k, hs in hits for h in hs]
rows = []
with ThreadPoolExecutor(8) as ex:
    for i, r in enumerate(ex.map(job, tasks)):
        rows += r
        if i % 20 == 0: print(i, len(tasks), len(rows), flush=True)
pickle.dump(rows, open('rail_flags.pkl', 'wb'))
from collections import Counter
print(len(rows), Counter(v for s, c, rf in rows if rf for f in rf for v in f['values']).most_common())
