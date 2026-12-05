# HTTP range-read file object for pyarrow
import io, requests
S = requests.Session()
class RF(io.RawIOBase):
    def __init__(s, url):
        s.url = url; s.pos = 0
        r = S.head(url, timeout=60); r.raise_for_status(); s.size = int(r.headers['Content-Length'])
        s.cache = {}
    def readable(s): return True
    def seekable(s): return True
    def tell(s): return s.pos
    def seek(s, o, w=0):
        s.pos = o if w == 0 else s.pos + o if w == 1 else s.size + o
        return s.pos
    def read(s, n=-1):
        if n < 0: n = s.size - s.pos
        if n == 0 or s.pos >= s.size: return b''
        a, b = s.pos, min(s.size, s.pos + n) - 1
        for t in range(5):
            try:
                r = S.get(s.url, headers={'Range': f'bytes={a}-{b}'}, timeout=120); r.raise_for_status(); d = r.content
                if len(d) == b - a + 1: break
            except Exception as e:
                if t == 4: raise
        s.pos += len(d); return d
    def readinto(s, bb):
        d = s.read(len(bb)); bb[:len(d)] = d; return len(d)
