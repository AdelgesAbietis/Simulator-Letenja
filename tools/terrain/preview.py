import numpy as np, zlib, struct, json, sys
from PIL import Image
sys.path.insert(0,'.'); from grid import *
D=sys.argv[1]; s=int(sys.argv[2]) if len(sys.argv)>2 else 2
b=open(f'{D}/teren.bin','rb').read(); n=struct.unpack('<I',b[4:8])[0]; o=8; sec=[]
for k in range(n):
    L=struct.unpack('<I',b[o:o+4])[0]; sec.append(np.frombuffer(zlib.decompress(b[o+4:o+4+L]),np.uint8)); o+=4+L
h=np.load(f'{D}/h_final.npy')
A,B,C,Dd=[x.reshape(H,W) for x in sec[1:5]]
tree=(A>>4)/15; con=(A&15)/15; built=(B&15)/15; crop=(C>>4)/15; rock=(C&15)/15; wat=(Dd>>4)/15; typ=Dd&3; flat=(Dd>>2)&1
gy,gx=np.gradient(h,100); sh=np.clip(0.75+(-gx*0.7+gy*0.7)*1.4,0.35,1.25)
col=np.zeros((H,W,3)); col[:]=[0.55,0.66,0.36]
def mix(c,t): 
    t=np.clip(t,0,1)[...,None]; col[:]=col*(1-t)+np.array(c)*t
mix([0.78,0.72,0.45],crop*0.8)
mix([0.18,0.33,0.15],tree*(1-con)); mix([0.10,0.22,0.14],tree*con)
mix([0.6,0.58,0.55],rock); mix([0.62,0.55,0.52],built)
mix([0.95,0.96,0.97],np.clip((h-2500)/300,0,1))
mix([0.9,0.2,0.9],flat)
col=col*sh[...,None]
mix([0.12,0.35,0.55],(wat>0.5)*1.0)
im=Image.fromarray((np.clip(col,0,1)*255).astype(np.uint8)[::s,::s])
j=json.load(open(f'{D}/teren.json', encoding='utf-8'))
from PIL import ImageDraw
d=ImageDraw.Draw(im)
for ln in j['borders']:
    d.line([((x-X0)/CELL/s,(z-Z0)/CELL/s) for x,z in ln],fill=(255,40,40),width=2)
for p in j['places']:
    x,z=(p['x']-X0)/CELL/s,(p['z']-Z0)/CELL/s
    if p['t']<=2: d.ellipse([x-3,z-3,x+3,z+3],fill=(255,255,255)); d.text((x+4,z-5),p['name'],fill=(255,255,255))
im.save(sys.argv[3] if len(sys.argv)>3 else 'prev.png'); print(im.size)
