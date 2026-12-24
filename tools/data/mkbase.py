# Trails, roads, water, ice and names per zoom-10 cell, plus one light overview of the whole
# map for when you are zoomed out. Outside the test area that overview (tagged `out`) is all there is.
# usage: mkbase.py <scratch> <repo>    Needs the Overture .pkl files and gnis.txt in <scratch>,
# and the water, land and segment files for WIDE in <scratch>/../wide.
import pickle, json, sys, csv, os, shutil, collections, mercantile
from shapely import from_wkb, make_valid, STRtree
from shapely.ops import unary_union
from shapely.geometry import box, mapping, MultiPolygon, Point, Polygon
from shapely import prepare
from area import CELLS, SHAPE
S, R = sys.argv[1:3]; FT = 3.28084; B = SHAPE; prepare(B); OUT = f'{R}/data/ground'
shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
def load(t):
    for r in pickle.load(open(f'{S}/{t}.pkl', 'rb')):
        g = from_wkb(r['geometry'])
        if g.intersects(B): yield (r['names'] or {}).get('primary'), r.get('subtype'), r.get('class'), g if g.is_valid else make_valid(g), r
ITEMS = []                                          # (group, geometry, properties)
put = lambda k, g, **p: ITEMS.append((k, g, {a: b for a, b in p.items() if b}))
KIND = {**dict.fromkeys(['motorway', 'trunk', 'primary', 'secondary'], 'highway'), **dict.fromkeys(['path', 'footway', 'cycleway', 'bridleway', 'track', 'steps', 'pedestrian'], 'trail'), 'standard_gauge': 'rail'}
for n, st, c, g, r in load('segment'):
    k = KIND.get(c, 'road' if st == 'road' else 'rail' if st == 'rail' else None)
    if k: put('roads', g, name=n, kind=k)
for n, st, c, g, r in load('water'):
    if st == 'physical': continue
    if 'Line' in g.geom_type: put('water', g, name=n, kind='river' if c == 'river' else 'stream')
    elif 'Polygon' in g.geom_type and g.area > 2e-7: put('water', g, name=n, kind='water', sea=int(c == 'ocean'))
for n, st, c, g, r in load('land'):
    if c == 'glacier': put('water', g, name=n, kind='glacier')
seen = collections.defaultdict(list)
def add(n, kind, x, y, label=None, rank=5):
    if n and any(abs(x - a) < .02 and abs(y - b) < .02 for a, b in seen[n]): return
    seen[n].append((x, y)); put('places', Point(x, y), name=n, kind=kind, label=label or n or '', rank=rank)
peaks = []
for n, st, c, g, r in load('land'):
    if c in ('peak', 'saddle', 'ridge', 'cliff') and n:
        p = g.representative_point(); e = r.get('elevation') or (4390 / FT if n == 'Tincan Peak' else None)
        if c == 'peak': peaks.append((p.x, p.y))
        add(n, {'peak': 'peak', 'saddle': 'pass'}.get(c, 'land'), p.x, p.y, f'{n}\n{round(e*FT):,}\u2032' if e else n, 1 if c == 'saddle' else 3)
MAP = {'parking': 'parking', 'toilets': 'toilets', 'camp_site': 'camp', 'viewpoint': 'view'}; lots = set()
for n, st, c, g, r in load('infrastructure'):
    p = g.centroid
    if c == 'parking':
        key = (round(p.x / .003), round(p.y / .0016))
        if key in lots and not n: continue
        lots.add(key)
    k = MAP.get(c)
    if k and not (c == 'viewpoint' and not n): add(n, k, p.x, p.y, rank=2 if n else 6)
for n, st, c, g, r in load('land_use'):
    if c == 'camp_site': add(n, 'camp', g.centroid.x, g.centroid.y)
for r in csv.DictReader(open(S + '/gnis.txt', encoding='utf-8-sig'), delimiter='|'):   # USGS names
    try: a, x = float(r['PRIM_LAT_DEC']), float(r['PRIM_LONG_DEC'])
    except ValueError: continue
    n, k = r['FEATURE_NAME'], r['FEATURE_CLASS']
    if 'historical' in n or 'Census' in n or not B.contains(Point(x, a)): continue
    kind = {'Populated Place': 'town', 'Glacier': 'land', 'Valley': 'land', 'Cape': 'land', 'Summit': 'peak'}.get(k) or ('camp' if 'Campground' in n else None)
    if kind and not (kind == 'peak' and any(abs(u - x) < .004 and abs(v - a) < .002 for u, v in peaks)):
        e = r['ELEV_IN_FT']; add(n, kind, x, a, f'{n}\n{int(e):,}\u2032' if kind == 'peak' and e else n, 4)

def rnd(c, d): return [rnd(x, d) for x in c] if isinstance(c[0], (list, tuple)) else [round(c[0], d), round(c[1], d)]
def feats(g, p, clip, tol, d):
    """Clipped, simplified features, keeping only parts of the shape's own type."""
    want = 'Point' if g.geom_type == 'Point' else 'Line' if 'Line' in g.geom_type else 'Polygon'
    if not clip.contains(g): g = g.intersection(clip)
    for part in getattr(g, 'geoms', [g]):
        if want in part.geom_type and not part.is_empty:
            q = part.simplify(tol) if want != 'Point' else part
            if not q.is_empty: yield dict(type='Feature', properties=p, geometry=dict(type=q.geom_type, coordinates=rnd(mapping(q)['coordinates'], d)))
dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(',', ':'))
tree = STRtree([i[1] for i in ITEMS]); sizes = {}
for x, y in CELLS:
    b = mercantile.bounds(x, y, 10); clip = box(b.west, b.south, b.east, b.north); out = dict(roads=[], water=[], places=[])
    for i in sorted(tree.query(clip)):
        k, g, p = ITEMS[i]; out[k] += feats(g, p, clip, .00003, 5)
    s = dump(out); open(f'{OUT}/{x}-{y}.json', 'w').write(s); sizes[x, y] = len(s.encode())
WIDE = box(-152.6, 58.8, -142.4, 63.7); S += '/../wide'; far = []
def big(k, g): return 'Polygon' in g.geom_type and g.area > (.0004 if k == 'water' else .001)
B, INNER = WIDE, B
for n, st, c, g, r in load('segment'):
    if KIND.get(c) in ('highway', 'rail'): far.append((KIND[c], g))
sea = []
for n, st, c, g, r in load('water'):
    if c == 'ocean': sea.append(g.buffer(.0002))     # comes in square blocks: join them so no seams show
    elif c == 'river' and 'Line' in g.geom_type and g.length > .15: far.append(('river', g))
    elif st != 'physical' and big('water', g): far.append(('water', g))
far += [('glacier', g) for n, st, c, g, r in load('land') if c == 'glacier' and big('glacier', g)] + [('water', unary_union(sea))]
over = []
for k, g in far:
    if 'Polygon' in g.geom_type:                    # drop islands and scraps too small to see
        g = MultiPolygon([Polygon(q.exterior, [h for h in q.interiors if Polygon(h).area > .0003]) for q in getattr(g, 'geoms', [g]) if q.area > .0002]).buffer(0)
    if k == 'water': over += feats(g.boundary, {'kind': 'coast'}, WIDE.buffer(-.01), .0015, 3)   # whole shoreline, not cut at the test area
    over += feats(g, {'kind': k}, INNER, .0015, 3) if g.intersects(INNER) else []
    over += feats(g.intersection(WIDE).difference(INNER), {'kind': k, 'out': 1}, WIDE, .0018, 3) if not INNER.contains(g) else []
s = dump(dict(type='FeatureCollection', features=over)); open(f'{OUT}/overview.json', 'w').write(s)
print('ground', len(sizes), 'cells', round(sum(sizes.values()) / 1e6, 1), 'MB, largest', max(sizes.values()) // 1024, 'KB', max(sizes, key=sizes.get), '; overview', len(s) // 1024, 'KB', collections.Counter(p['kind'] for _, _, p in ITEMS))
