import pickle,json,sys,csv
from shapely import from_wkb
from shapely.geometry import box,mapping
from shapely.ops import linemerge,unary_union
# usage: mkbase.py <scratch> <repo> <region> W,S,E,N
S,R,REG,BB=sys.argv[1:]; W,S0,E,N0=map(float,BB.split(',')); FT=3.28084
B=box(W,S0,E,N0); import os; os.makedirs(f'{R}/data/{REG}',exist_ok=True)
def load(t):
    for r in pickle.load(open(f'{S}/{REG}/{t}.pkl','rb')):
        g=from_wkb(r['geometry'])
        if g.intersects(B): yield (r['names'] or {}).get('primary'),r.get('subtype'),r.get('class'),g,r
def rnd(c): return [rnd(x) for x in c] if isinstance(c[0],(list,tuple)) else [round(c[0],5),round(c[1],5)]
def feat(g,**p):
    m=mapping(g); m=dict(type=m['type'],coordinates=rnd(m['coordinates'])); return dict(type='Feature',properties={k:v for k,v in p.items() if v},geometry=m)
def write(n,f):
    s=json.dumps(dict(type='FeatureCollection',features=f),ensure_ascii=False,separators=(',',':')); open(f'{R}/data/{REG}/{n}.geojson','w').write(s); print(n,len(f),len(s)//1024,'KB')
tol=0.00003
# roads, trails, rail
KIND={**dict.fromkeys(['trunk','primary','secondary'],'highway'),**dict.fromkeys(['path','footway','cycleway','bridleway','track','steps','pedestrian'],'trail'),'standard_gauge':'rail'}
o=[]
for n,st,c,g,r in load('segment'):
    k=KIND.get(c,'road' if st=='road' else 'rail' if st=='rail' else None)
    if k: o.append(feat(g.intersection(B).simplify(tol),name=n,kind=k))
o=[f for f in o if 'Line' in f['geometry']['type']]
write('roads',o)
# water, ice
o=[]
for n,st,c,g,r in load('water'):
    g=g.intersection(B)
    if g.is_empty or st=='physical' : continue
    if 'Line' in g.geom_type: o.append(feat(g.simplify(tol),name=n,kind='river' if c=='river' else 'stream'))
    elif 'Polygon' in g.geom_type and g.area>2e-7: o.append(feat(g.simplify(tol),name=n,kind='water'))
for n,st,c,g,r in load('land'):
    if c=='glacier': o.append(feat(g.intersection(B).simplify(tol),name=n,kind='glacier'))
write('water',o)
# points
pts=[]; seen=[]
def add(n,kind,x,y,label=None,rank=5):
    if not(W<x<E and S0<y<N0): return
    if n and any(n==m and abs(x-a)<.02 and abs(y-b)<.02 for m,a,b in seen): return
    seen.append((n,x,y)); pts.append(dict(type='Feature',properties={k:v for k,v in dict(name=n,kind=kind,label=label or n or '',rank=rank).items() if v!=''},geometry=dict(type='Point',coordinates=[round(x,5),round(y,5)])))
for n,st,c,g,r in load('land'):
    if c in('peak','saddle','ridge','cliff') and n:
        p=g.representative_point(); e=r.get('elevation') or (4390/FT if n=='Tincan Peak' else None)
        add(n,{'peak':'peak','saddle':'pass'}.get(c,'land'),p.x,p.y,f'{n}\n{round(e*FT):,}\u2032' if e else n,1 if c=='saddle' else 3)
MAP={'parking':'parking','toilets':'toilets','camp_site':'camp','viewpoint':'view','information':None}
lots=[]
for n,st,c,g,r in load('infrastructure'):
    p=g.centroid
    if c=='parking':
        near=[l for l in lots if abs(l[0]-p.x)<.0015 and abs(l[1]-p.y)<.0008]
        if near and not n: continue
        lots.append((p.x,p.y))
    k=MAP.get(c)
    if k and not(c=='viewpoint' and not n): add(n,k,p.x,p.y,rank=2 if n else 6)
for n,st,c,g,r in load('land_use'):
    if c=='camp_site': p=g.centroid; add(n,'camp',p.x,p.y)
# USGS GNIS for named settlements, valleys, glaciers, campgrounds
for r in csv.DictReader(open(S+'/gnis.txt',encoding='utf-8-sig'),delimiter='|'):
    try: a,x=float(r['PRIM_LAT_DEC']),float(r['PRIM_LONG_DEC'])
    except: continue
    n,k=r['FEATURE_NAME'],r['FEATURE_CLASS']
    if 'historical' in n or 'Census' in n: continue
    kind={'Populated Place':'town','Glacier':'land','Valley':'land','Cape':'land','Summit':'peak'}.get(k) or ('camp' if 'Campground' in n else None)
    if kind and not(kind=='peak' and any(m==n or (abs(a2-x)<.004 and abs(b2-a)<.002) for m,a2,b2 in seen)): 
        e=r['ELEV_IN_FT']; add(n,kind,x,a,f'{n}\n{int(e):,}\u2032' if kind=='peak' and e else n,4)
import collections; print(collections.Counter(f['properties']['kind'] for f in pts))
write('places',pts)
