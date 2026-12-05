import zlib, struct, numpy as np, sys
from PIL import Image, ImageDraw
d = open('out_roads.bin', 'rb').read(); raw = zlib.decompress(d[8:])
_, NX, NZ, TS, X0, Z0, Q = struct.unpack('<4sIIIfff', raw[:28]); offs = np.frombuffer(raw, '<u4', NX * NZ + 1, 28); B = 28 + 4 * (NX * NZ + 1)
def rv(p):
    v = s = 0
    while True:
        b = raw[p]; p += 1; v |= (b & 127) << s; s += 7
        if b < 128: return v, p
def tile(i, j):
    p = B + offs[j * NX + i]; out = []
    ng, p = rv(p)
    for _ in range(ng):
        c = raw[p]; p += 1; nc, p = rv(p); x = z = 0
        for _ in range(nc):
            n, p = rv(p); pts = []
            for _ in range(n):
                a, p = rv(p); b, p = rv(p); x += (a >> 1) ^ -(a & 1); z += (b >> 1) ^ -(b & 1); pts.append((X0 + i * TS + x * Q, Z0 + j * TS + z * Q))
            out.append((c, pts))
    return out
cx, cz, R, res = float(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3]), float(sys.argv[4])
S = int(2 * R / res); im = Image.new('RGB', (S, S), (60, 90, 40)); g = ImageDraw.Draw(im)
WD = {0: 11, 1: 10, 2: 8, 3: 7, 4: 6.5, 5: 4.5, 6: 5, 7: 5, 8: 3.5, 9: 3.5, 10: 6, 11: 4, 13: 3.5, 14: 2.5, 15: 6}
i0, i1 = int((cx - R - X0) // TS), int((cx + R - X0) // TS); j0, j1 = int((cz - R - Z0) // TS), int((cz + R - Z0) // TS)
for j in range(j0, j1 + 1):
    for i in range(i0, i1 + 1):
        for c, pts in tile(i, j):
            pp = [((x - cx + R) / res, (z - cz + R) / res) for x, z in pts]
            col = (150, 110, 70) if c >= 13 and c != 15 else (40, 40, 40) if c <= 4 or c == 15 else (90, 90, 90)
            g.line(pp, fill=col, width=max(1, int(WD[c] / res + 0.5)))
im.save(sys.argv[5]); print('ok')
