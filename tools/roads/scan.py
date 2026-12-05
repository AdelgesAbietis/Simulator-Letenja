import re, sys, json, requests, pyarrow.parquet as pq
from rr import RF
B = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/'
typ = sys.argv[1]
W, S_, E, N = 11.95, 44.30, 17.50, 47.57
t = requests.get(B + f'?list-type=2&prefix=release/2026-11-18.0/theme={typ}/', timeout=60).text
keys = re.findall(r'<Key>([^<]*\.parquet)</Key>', t)
out = []
for k in keys:
    f = pq.ParquetFile(RF(B + k)); md = f.metadata
    names = [md.schema.column(i).path for i in range(md.num_columns)]
    ix = {n: names.index('bbox.' + n) for n in ('xmin', 'xmax', 'ymin', 'ymax')}
    hit = []
    for g in range(md.num_row_groups):
        rg = md.row_group(g); st = {n: rg.column(i).statistics for n, i in ix.items()}
        if st['xmin'].min > E or st['xmax'].max < W or st['ymin'].min > N or st['ymax'].max < S_: continue
        hit.append((g, rg.num_rows, rg.total_byte_size))
    if hit: out.append((k, hit)); print(k.split('/')[-1][:10], len(hit), sum(h[1] for h in hit), sum(h[2] for h in hit) / 1e6, flush=True)
json.dump(out, open(f'hits_{typ.split("/")[-1]}.json', 'w'))
print('cols', names)
