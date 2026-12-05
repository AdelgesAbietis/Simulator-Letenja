# LIDAR canopy height model (ZGS DMK 2023-2025 WMS, colour ramp inverted) + forest stand conifer share
import numpy as np, sys, glob, re, time, os
from PIL import Image
sys.path.insert(0,'.'); from grid import *
t0=time.time()
ramp=[(0,0x008000),(5,0x32CD32),(10,0xADFF2F),(15,0xFFFF00),(20,0xFFD700),(25,0xFFA500),(30,0xFF4500),(35,0xFF0000),(40,0x8B0000),(50,0x104DB5),(60,0x9B09B8)]
hs=[];cs=[]
for (h0,c0),(h1,c1) in zip(ramp,ramp[1:]):
    a=np.array([(c0>>16)&255,(c0>>8)&255,c0&255],float); b=np.array([(c1>>16)&255,(c1>>8)&255,c1&255],float)
    for t in np.linspace(0,1,101)[:-1]: hs.append(h0+(h1-h0)*t); cs.append(a+(b-a)*t)
hs.append(60); cs.append(np.array([0x9B,0x09,0xB8],float))
hs=np.array(hs,np.float32); cs=np.array(cs,np.float32)
# 32^3 lookup table: quantised RGB -> nearest ramp height
q=np.arange(32)*8+4
g=np.stack(np.meshgrid(q,q,q,indexing='ij'),-1).reshape(-1,3).astype(np.float32)
lut=np.zeros(len(g),np.float32)
for k in range(0,len(g),4096):
    d=((g[k:k+4096,None,:]-cs[None])**2).sum(-1); lut[k:k+4096]=hs[d.argmin(1)]
R=20; f=int(CELL/R)
cover=np.zeros((H,W),np.float32); chgt=np.zeros((H,W),np.float32); has=np.zeros((H,W),bool)
for fn in glob.glob('../dl/dmk/dmk_*.png'):
    x,z=map(int,re.findall(r'dmk_(-?\d+)_(-?\d+)',fn)[0])
    im=np.array(Image.open(fn).convert('RGBA'))
    a=im[...,3]; rgb=im[...,:3]>>3
    h=lut[(rgb[...,0].astype(np.int32)<<10)|(rgb[...,1].astype(np.int32)<<5)|rgb[...,2]]
    white=(im[...,0]>245)&(im[...,1]>245)&(im[...,2]>245)&(a>200)
    h[(a<40)|white]=0
    # 2000 px (20 m) -> 400 cells (100 m)
    ci=int(round((x-X0)/CELL)); cj=int(round((z-Z0)/CELL))
    tr=(h>=4).reshape(400,f,400,f); hh=np.where(h>=4,h,0).reshape(400,f,400,f)
    cv=tr.mean(axis=(1,3)); n=tr.sum(axis=(1,3)); mh=hh.sum(axis=(1,3))/np.maximum(n,1)
    j0,j1,i0,i1=max(cj,0),min(cj+400,H),max(ci,0),min(ci+400,W)
    cover[j0:j1,i0:i1]=cv[j0-cj:j1-cj,i0-ci:i1-ci]; chgt[j0:j1,i0:i1]=mh[j0-cj:j1-cj,i0-ci:i1-ci]
    has[j0:j1,i0:i1]|=((~white).reshape(400,f,400,f).mean(axis=(1,3))>0.5)[j0-cj:j1-cj,i0-ci:i1-ci]
print('dmk', time.time()-t0, 'cover mean', cover[has].mean(), 'h', chgt[cover>0.3].mean(), flush=True)
# conifer share from forest stands (5 bins rendered with CQL filters at 50 m)
rep=[0.1,0.3,0.5,0.7,0.9]
num=np.zeros((H,W),np.float32); den=np.zeros((H,W),np.float32)
for fn in glob.glob('../dl/st/st0_*.png'):
    x,z=map(int,re.findall(r'st0_(-?\d+)_(-?\d+)',fn)[0])
    ci=int(round((x-X0)/CELL)); cj=int(round((z-Z0)/CELL))
    for k in range(5):
        p=f'../dl/st/st{k}_{x}_{z}.png'
        if not os.path.exists(p): continue
        a=(np.array(Image.open(p).convert('RGBA'))[...,3]>0).reshape(1000,2,1000,2).mean(axis=(1,3))
        j0,j1,i0,i1=max(cj,0),min(cj+1000,H),max(ci,0),min(ci+1000,W)
        s=a[j0-cj:j1-cj,i0-ci:i1-ci]
        num[j0:j1,i0:i1]+=s*rep[k]; den[j0:j1,i0:i1]+=s
con=np.where(den>0,num/np.maximum(den,1e-6),-1).astype(np.float32)
print('stands', time.time()-t0, 'cells with stands', (den>0).sum(), 'mean share', con[den>0].mean())
np.savez_compressed('forest.npz', cover=cover.astype(np.float16), chgt=chgt.astype(np.float16), has=has, con=con.astype(np.float16))
