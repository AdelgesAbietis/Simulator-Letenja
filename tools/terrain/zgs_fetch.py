import subprocess, os, sys, time
sys.path.insert(0,'.'); from grid import *
WMS='https://prostor.zgs.gov.si/geoserver/wms?service=WMS&version=1.1.1&request=GetMap&styles=&srs=EPSG:3035&format=image/png&transparent=true'
def get(url, out):
    if os.path.exists(out) and os.path.getsize(out)>1000: return
    for a in range(5):
        r=subprocess.run(['curl','-sS','-f','-m','400','-o',out+'.part',url],capture_output=True,text=True)
        if r.returncode==0 and os.path.getsize(out+'.part')>100:
            os.replace(out+'.part',out); return
        print('retry',out,r.stderr.strip()[:200],flush=True); time.sleep(10*(a+1))
    print('FAILED',out,flush=True)
XA,XB,ZA,ZB=-140000,140000,-104000,104000   # Slovenia in world coords
t0=time.time()
# 1) LIDAR canopy height model (DMK 2023-2025), 20 m pixels, 40 km tiles
T=40000
for z in range(ZA,ZB,T):
  for x in range(XA,XB,T):
    bb='%.1f,%.1f,%.1f,%.1f'%(E0+x, N0-(z+T), E0+x+T, N0-z)
    get(WMS+'&layers=pregledovalnik:DMK_2023_2025&width=2000&height=2000&bbox='+bb, f'../dl/dmk/dmk_{x}_{z}.png')
    print('dmk',x,z,round(time.time()-t0),flush=True)
# 2) forest stands: conifer share bins, 50 m pixels, 100 km tiles
T=100000
bins=[(0,0.2),(0.2,0.4),(0.4,0.6),(0.6,0.8),(0.8,1.01)]
for z in range(ZA,ZB,T):
  for x in range(XA,XB,T):
    bb='%.1f,%.1f,%.1f,%.1f'%(E0+x, N0-(z+T), E0+x+T, N0-z)
    for k,(a,b) in enumerate(bins):
      q=f'lzsku>0 AND lzigl>={a}*lzsku AND lzigl<{b}*lzsku'.replace(' ','%20').replace('>','%3E').replace('<','%3C').replace('=','%3D')
      get(WMS+'&layers=pregledovalnik:sestoji&width=2000&height=2000&bbox='+bb+'&CQL_FILTER='+q, f'../dl/st/st{k}_{x}_{z}.png')
      print('st',k,x,z,round(time.time()-t0),flush=True)
print('ALL DONE',flush=True)
