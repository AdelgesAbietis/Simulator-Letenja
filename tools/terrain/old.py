import json, base64, zlib, numpy as np
def load_old(path):
    D = json.load(open(path, encoding='utf-8'))
    W, H = D['w'], D['h']; NC = W*H
    pl = np.frombuffer(zlib.decompress(base64.b64decode(D['hgt'])), np.uint8)
    v = (pl[:NC].astype(np.int32) | (pl[NC:].astype(np.int32) << 8))
    v[v >= 32768] -= 65536
    h = np.cumsum(v.reshape(H, W), axis=1).astype(np.float32)
    cls = np.frombuffer(zlib.decompress(base64.b64decode(D['cls'])), np.uint8).reshape(H, W)
    return D, h, cls
