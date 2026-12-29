# Trails, roads, water, ice, names and national park boundaries for the Revelstoke region, and its share of the light
# overview for when you are zoomed out. Run it after mkbase.py, which clears data/ground.
# usage: mkbcground.py <scratch> <repo>    Needs the Overture .pkl files (ov.py; also divisions division) in <scratch>/ov.
import collections, json, pickle, sys, mercantile
from shapely import STRtree, from_wkb, make_valid
from shapely.geometry import MultiPolygon, Point, Polygon, box, mapping
from shapely.ops import unary_union
S, R = sys.argv[1:3]; FT = 3.28084; CELLS = [(x, y) for x in range(173, 178) for y in range(340, 345)]
a, b = mercantile.bounds(173, 344, 10), mercantile.bounds(177, 340, 10); B = box(a.west, a.south, b.east, b.north)
KIND = {**dict.fromkeys(['motorway', 'trunk', 'primary', 'secondary'], 'highway'), **dict.fromkeys(['path', 'footway', 'cycleway', 'bridleway', 'track', 'steps', 'pedestrian'], 'trail'), 'standard_gauge': 'rail'}
def load(t):
    for r in pickle.load(open(f'{S}/ov/{t}.pkl', 'rb')):
        g = from_wkb(r['geometry'])
        if g.intersects(B): yield (r['names'] or {}).get('primary'), r.get('subtype'), r.get('class'), g if g.is_valid else make_valid(g), r
items, seen, parks = [], collections.defaultdict(list), []
put = lambda k, g, **p: items.append((k, g, {i: j for i, j in p.items() if j}))
def add(n, kind, p, label=None, rank=5):
    if n and any(abs(p.x - x) < .02 and abs(p.y - y) < .02 for x, y in seen[n]): return
    seen[n].append((p.x, p.y)); put('places', Point(p.x, p.y), name=n, kind=kind, label=label or n or '', rank=rank)
for n, st, c, g, r in load('division'): add(n, 'town', g.representative_point(), rank=1)
for n, st, c, g, r in load('segment'):
    k = KIND.get(c, 'road' if st == 'road' else 'rail' if st == 'rail' else None)
    if k: put('roads', g, name=n, kind=k)
for n, st, c, g, r in load('water'):
    if st == 'physical': continue
    if 'Line' in g.geom_type: put('water', g, name=n, kind='river' if c == 'river' else 'stream')
    elif 'Polygon' in g.geom_type and g.area > 2e-7: put('water', g, name=n, kind='water')
for n, st, c, g, r in load('land'):
    if c == 'glacier':
        put('water', g, name=n, kind='glacier')
        if n: add(n, 'land', g.representative_point())
    elif c in ('peak', 'saddle', 'ridge', 'cliff') and n:
        e = r.get('elevation'); add(n, {'peak': 'peak', 'saddle': 'pass'}.get(c, 'land'), g.representative_point(), f'{n}\n{round(e * FT):,}\u2032' if e else n, 1 if c == 'saddle' else 3)
lots = set()
for n, st, c, g, r in load('infrastructure'):
    k = {'parking': 'parking', 'toilets': 'toilets', 'camp_site': 'camp', 'viewpoint': 'view'}.get(c); p = g.centroid; key = (round(p.x / .003), round(p.y / .0016))
    if not k or (k == 'view' and not n) or (k == 'parking' and key in lots and not n): continue
    if k == 'parking': lots.add(key)
    add(n, k, p, rank=2 if n else 6)
for n, st, c, g, r in load('land_use'):
    if c == 'camp_site': add(n, 'camp', g.centroid)
    elif n in ('Glacier National Park', 'Mount Revelstoke National Park'):
        parks.append(dict(type='Feature', properties={'name': n}, geometry=mapping(g.simplify(.0002)))); put('roads', g.boundary, name=n, kind='park')
def rnd(c, d): return [rnd(x, d) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], d), round(c[1], d)]
def feats(g, p, clip, tol, d):
    want = 'Point' if g.geom_type == 'Point' else 'Line' if 'Line' in g.geom_type else 'Polygon'
    if not clip.contains(g): g = g.intersection(clip)
    for part in getattr(g, 'geoms', [g]):
        if want in part.geom_type and not part.is_empty:
            q = part.simplify(tol) if want != 'Point' else part
            if not q.is_empty: yield dict(type='Feature', properties=p, geometry=dict(type=q.geom_type, coordinates=rnd(mapping(q)['coordinates'], d)))
dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(',', ':'))
tree = STRtree([i[1] for i in items]); size = 0
for x, y in CELLS:
    clip = box(*mercantile.bounds(x, y, 10)); out = dict(roads=[], water=[], places=[])
    for i in sorted(tree.query(clip)): k, g, p = items[i]; out[k] += feats(g, p, clip, .00003, 5)
    s = dump(out); open(f'{R}/data/ground/{x}-{y}.json', 'w').write(s); size += len(s.encode())
f = f'{R}/data/ground/overview.json'; old = [o for o in json.load(open(f))['features'] if not o['properties'].get('bc')]; over = []
for k, g, p in items:
    kind = p['kind']
    if k == 'places' or kind in ('trail', 'road', 'stream') or (kind in ('water', 'glacier') and g.area < .0002) or (kind == 'river' and g.length < .05): continue
    over += feats(g, {'kind': kind, 'bc': 1}, B, .0015, 3)
open(f, 'w').write(dump(dict(type='FeatureCollection', features=old + over)))
json_parks = dump(dict(type='FeatureCollection', features=[dict(p, geometry=dict(p['geometry'], coordinates=rnd(p['geometry']['coordinates'], 5))) for p in parks])); open(f'{R}/data/parks-bc.json', 'w').write(json_parks)
print(len(CELLS), 'cells', round(size / 1e6, 1), 'MB; overview +', len(over), 'features;', [p['properties']['name'] for p in parks], len(json_parks), 'bytes', collections.Counter(p['kind'] for _, _, p in items))
