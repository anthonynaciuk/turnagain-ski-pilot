import rasterio,numpy as np,math,sys,json
from rasterio.windows import Window
from concurrent.futures import ProcessPoolExecutor
from PIL import Image
# usage: mkcanopy.py <scratch> <repo> <region> W,S,E,N
S,R,REG,BB=sys.argv[1:]; LW,LS,LE,LN=map(float,BB.split(','))
import mercantile
N=2**21
X=lambda lo:(lo+180)/360*N
Y=lambda la:(0.5-math.log((1+math.sin(math.radians(la)))/(1-math.sin(math.radians(la))))/(4*math.pi))*N
x0,x1=int(X(LW)),int(X(LE)); y0,y1=int(Y(LN)),int(Y(LS)); W,H=x1-x0,y1-y0
def qk(q):
    x=y=0
    for c in q: x=x*2+(int(c)&1); y=y*2+(int(c)>>1)
    return x*4096,y*4096
def job(a):
    q,ry,n=a; tx,ty=qk(q); cx0,cx1=max(x0,tx),min(x1,tx+4096)
    with rasterio.open(f'{S}/chm/{q}.tif') as d:
        m=d.read(1,window=Window((cx0-tx)*16,(ry-ty)*16,(cx1-cx0)*16,n*16))
    return cx0-x0,ry-y0,((m>=3)&(m<255)).reshape(n,16,cx1-cx0,16).mean((1,3)).astype('f4')
if __name__=='__main__':
    jobs=[]
    for q in[mercantile.quadkey(t) for t in mercantile.tiles(LW,LS,LE,LN,9)]:
        tx,ty=qk(q); a,b=max(y0,ty),min(y1,ty+4096)
        jobs+=[(q,r,min(128,b-r)) for r in range(a,b,128)]
    o=np.zeros((H,W),'f4')
    with ProcessPoolExecutor(4) as p:
        for x,y,m in p.map(job,jobs): o[y:y+m.shape[0],x:x+m.shape[1]]=m
    np.save(f'{S}/{REG}/canopy.npy',o)
    im=Image.fromarray((np.round(o*8)*31.875).astype('u1')).quantize(9); im.save(f'{R}/data/{REG}/canopy.png',optimize=True)
    json.dump(dict(x=x0,y=y0,w=W,h=H),open(f'{S}/{REG}/canopy.json','w')); print(REG,W,H,x0,y0,'mean',o.mean())
