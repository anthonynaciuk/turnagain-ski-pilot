# Replaces elevation tiles that are wrong in the AWS set with current USGS 1/3 arc-second data (public domain).
# usage: mkdem.py <repo>    Needs numpy, pillow, rasterio. Writes data/dem/*.png and js/dem-fixes.js.
import io, math, os, sys, shutil, urllib.request
import numpy as np, rasterio
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from PIL import Image
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject
REPO = sys.argv[1]; OUT = f'{REPO}/data/dem'; O = 20037508.342789244
AREAS = dict(turnagain=((694, 2334, 14, 18), ['n61w150', 'n61w149', 'n62w150', 'n62w149']),
             hatcher=((691, 2289, 15, 13), ['n62w150', 'n62w149']),
             thompson=((772, 2319, 16, 15), ['n62w146', 'n62w147', 'n61w146', 'n61w147']))
res = lambda z: 2 * O / 2 ** z / 256

def aws(z, x, y):
    b = urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png').read()
    m = np.asarray(Image.open(io.BytesIO(b)).convert('RGB')).astype('f8')
    return m[..., 0] * 256 + m[..., 1] + m[..., 2] / 256 - 32768

def usgs(z, x, y, w, h, names):
    D = np.full((h * 256, w * 256), np.nan, 'f4'); r = res(z); tf = from_origin(x * 256 * r - O, O - y * 256 * r, r, r)
    for n in names:
        t = np.full(D.shape, np.nan, 'f4')
        with rasterio.open(f'/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/{n}/USGS_13_{n}.tif') as d:
            reproject(rasterio.band(d, 1), t, dst_transform=tf, dst_crs='EPSG:3857', resampling=Resampling.cubic, dst_nodata=np.nan, num_threads=2)
        D = np.where(np.isnan(D), t, D)
    return D.astype('f8')

def steep(a, c):
    gy, gx = np.gradient(a, c); return np.degrees(np.arctan(np.hypot(gx, gy))) >= 50

def save(z, x, y, a):
    q = 16 if z == 13 else 32                      # 1/16 m at z13, which slope is computed from; 1/8 m elsewhere
    v = np.round((a + 32768) * 256 / q).astype('i8') * q
    Image.fromarray(np.stack([v >> 16, (v >> 8) & 255, v & 255], -1).astype('u1')).save(f'{OUT}/{z}-{x}-{y}.png', optimize=True)

def area(job):
    name, ((x0, y0, w, h), names) = job
    with ThreadPoolExecutor(24) as ex: T = {k: v for k, v in zip([(x, y) for x in range(w) for y in range(h)], ex.map(lambda p: aws(13, x0 + p[0], y0 + p[1]), [(x, y) for x in range(w) for y in range(h)]))}
    D = usgs(13, x0, y0, w, h, names); H = np.block([[T[x, y] for x in range(w)] for y in range(h)])
    c = res(13) * math.cos(math.atan(math.sinh(math.pi * (1 - 2 * (y0 + h / 2) / 8192))))
    m = lambda a: a.reshape(h, 256, w, 256).mean((1, 3))
    more = m(steep(H, c).astype('f8')) - m(steep(D, c).astype('f8'))
    bad = more > .03
    k = lambda n: np.clip((np.arange(256) + .5) / 24, 0, 1)
    W = np.zeros_like(H)
    for y, x in zip(*np.where(bad)):
        f = np.ones((256, 256)); ok = lambda a, b: not (0 <= a < h and 0 <= b < w) or bad[a, b]
        if not ok(y - 1, x): f = np.minimum(f, k(0)[:, None])
        if not ok(y + 1, x): f = np.minimum(f, k(0)[::-1, None])
        if not ok(y, x - 1): f = np.minimum(f, k(0)[None, :])
        if not ok(y, x + 1): f = np.minimum(f, k(0)[None, ::-1])
        W[y * 256:y * 256 + 256, x * 256:x * 256 + 256] = f
    N = H + W * (D - H); after = m(steep(N, c).astype('f8'))
    tiles = [(x0 + x, y0 + y) for y, x in zip(*np.where(bad))]
    for X, Y in tiles: save(13, X, Y, N[(Y - y0) * 256:(Y - y0) * 256 + 256, (X - x0) * 256:(X - x0) * 256 + 256])
    # z14: new data at twice the detail, same blend
    if tiles:
        xs = [t[0] for t in tiles]; ys = [t[1] for t in tiles]; bx, by = min(xs), min(ys); bw, bh = max(xs) - bx + 1, max(ys) - by + 1
        D2 = usgs(14, bx * 2, by * 2, bw * 2, bh * 2, names)
        def z14(p):
            X, Y = p; old = aws(14, X, Y); d = D2[(Y - by * 2) * 256:(Y - by * 2) * 256 + 256, (X - bx * 2) * 256:(X - bx * 2) * 256 + 256]
            oy, ox = (Y - y0 * 2) * 128, (X - x0 * 2) * 128; f = W[oy:oy + 128, ox:ox + 128].repeat(2, 0).repeat(2, 1); save(14, X, Y, old + f * (d - old))
        with ThreadPoolExecutor(16) as ex: list(ex.map(z14, [(a * 2 + i, b * 2 + j) for a, b in tiles for i in (0, 1) for j in (0, 1)]))
    # below z13: average the corrected ground into the tiles above it
    new = {t: (N[(t[1] - y0) * 256:(t[1] - y0) * 256 + 256, (t[0] - x0) * 256:(t[0] - x0) * 256 + 256]) for t in tiles}; low = []
    for z in range(12, 7, -1):
        up = {}
        for (x, y), a in new.items():
            p = (x // 2, y // 2)
            if p not in up: up[p] = aws(z, *p)
            oy, ox = (y & 1) * 128, (x & 1) * 128; up[p][oy:oy + 128, ox:ox + 128] = a.reshape(128, 2, 128, 2).mean((1, 3))
        for (x, y), a in up.items(): save(z, x, y, a); low.append((z, x, y))
        new = up
    print(name, len(tiles), 'tiles; >=50 deg in them', '%.1f%% -> %.1f%%' % (100 * m(steep(H, c).astype('f8'))[bad].mean(), 100 * after[bad].mean()), 'left over max %.1f%%' % (100 * (after - m(steep(D, c).astype('f8'))).max()), flush=True)
    return [f'13/{x}/{y}' for x, y in tiles] + [f'14/{x*2+i}/{y*2+j}' for x, y in tiles for i in (0, 1) for j in (0, 1)] + ['%d/%d/%d' % t for t in low]

if __name__ == '__main__':
    shutil.rmtree(OUT, ignore_errors=True); os.makedirs(OUT)
    with ProcessPoolExecutor(3) as p: keys = [k for r in p.map(area, AREAS.items()) for k in r]
    assert len(keys) == len(set(keys)), 'two areas share a tile'
    open(f'{REPO}/js/dem-fixes.js', 'w').write('// Written by tools/data/mkdem.py: elevation tiles served from data/dem in place of the AWS ones.\nexport const FIXED = new Set(\'' + ' '.join(sorted(keys)) + "'.split(' '));\n")
