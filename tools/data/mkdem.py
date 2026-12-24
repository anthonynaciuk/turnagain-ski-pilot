# Replaces elevation tiles that are wrong in the AWS set with current USGS 1/3 arc-second data (public domain).
# usage: mkdem.py <scratch> <repo>    Writes data/dem/*.webp and js/dem-fixes.js. Needs about 8 GB of scratch space.
# A tile is wrong when it has clearly more ground of 50 degrees or steeper than USGS (all zooms are replaced), or a
# straight step of 4 m or more where two old surveys were joined, or patched holes (more than 1% of the tile jumps
# 4 m against USGS on ground under 35 degrees: false cliffs at the edge, false smooth ground inside) (zoom 13 only, to save space: slope angle
# and routing read zoom 13). To rebuild from nothing, delete data/dem and the .npy files.
import io, math, os, sys, time, urllib.request
import numpy as np, rasterio
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from PIL import Image
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject
from area import CELLS, X0 as CX0, X1 as CX1, Y0 as CY0, Y1 as CY1
S, REPO = sys.argv[1:3]; OUT = f'{REPO}/data/dem'; O = 20037508.342789244; K = 256
X0, Y0, NX, NY = CX0 * 8, CY0 * 8, (CX1 - CX0 + 1) * 8, (CY1 - CY0 + 1) * 8; SH = (NY * K, NX * K)
SHEETS = [f'n{a}w{b}' for a in (60, 61, 62, 63) for b in range(152, 145, -1)]
res = lambda z: 2 * O / 2 ** z / 256
colpx = lambda lon, z: (lon + 180) / 360 * 2 ** z * K
rowpx = lambda lat, z: (0.5 - math.log((1 + math.sin(math.radians(lat))) / (1 - math.sin(math.radians(lat)))) / (4 * math.pi)) * 2 ** z * K

def aws(z, x, y):
    f = f'{S}/aws/{z}-{x}-{y}.png'
    if not os.path.exists(f):
        for i in range(5):
            try: b = urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', timeout=60).read(); break
            except Exception:
                if i == 4: raise
                time.sleep(1 + i)
        open(f, 'wb').write(b)
    m = np.asarray(Image.open(f).convert('RGB')).astype('f8')
    return m[..., 0] * 256 + m[..., 1] + m[..., 2] / 256 - 32768

def usgs(z, x, y, w, h):
    """Heights for a window of global pixels at zoom z."""
    D = np.full((h, w), np.nan, 'f4'); r = res(z); tf = from_origin(x * r - O, O - y * r, r, r)
    for n in SHEETS:
        la, lo = int(n[1:3]), -int(n[4:])
        if colpx(lo + 1, z) < x or colpx(lo, z) > x + w or rowpx(la, z) > y + h or rowpx(la - 1, z) < y: continue
        t = np.full(D.shape, np.nan, 'f4')
        with rasterio.open(f'/vsicurl/https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/{n}/USGS_13_{n}.tif') as d:
            reproject(rasterio.band(d, 1), t, dst_transform=tf, dst_crs='EPSG:3857', resampling=Resampling.cubic, dst_nodata=np.nan, num_threads=2)
        D = np.where(np.isnan(D), t, D)
    return D

def steep(a, c):
    gy, gx = np.gradient(a, c); return np.degrees(np.arctan(np.hypot(gx, gy))) >= 50
def ground(r): return res(13) * math.cos(math.atan(math.sinh(math.pi * (1 - 2 * (Y0 + r + .5) / 8192))))
def big(n, mode='r'): return np.lib.format.open_memmap(f'{S}/{n}.npy', mode)

def read_cell(b):
    m = big('H', 'r+'); jobs = [(b[0] + i, b[1] + j) for i in range(8) for j in range(8)]
    with ThreadPoolExecutor(16) as ex:
        for (r, c), a in zip(jobs, ex.map(lambda q: aws(13, X0 + q[1], Y0 + q[0]), jobs)): m[r * K:r * K + K, c * K:c * K + K] = a
def usgs_block(b):
    r, c = b; h, w = min(8, NY - r), min(8, NX - c)
    big('U', 'r+')[r * K:(r + h) * K, c * K:(c + w) * K] = usgs(13, (X0 + c) * K, (Y0 + r) * K, w * K, h * K)
def compare(r):
    a, b = max(0, r * K - 1), min(SH[0], r * K + K + 1); o = r * K - a
    f = lambda M: steep(np.asarray(M[a:b], 'f8'), ground(r))[o:o + K].reshape(K, NX, K).mean((0, 2))
    return f(big('H')), f(big('U')), [step(r, c) for c in range(NX)], patch(r)
def patch(r):
    h, u = (np.asarray(big(n)[r * K:r * K + K], 'f8') for n in 'HU'); D = h - u; j = np.zeros(D.shape)
    j[1:] = np.abs(np.diff(D, axis=0)); j[:, 1:] = np.maximum(j[:, 1:], np.abs(np.diff(D, axis=1)))
    gy, gx = np.gradient(u, ground(r)); return ((j > 4) & (np.hypot(gx, gy) < math.tan(math.radians(35)))).reshape(K, NX, K).mean((0, 2))
def step(r, c):
    s = np.s_[max(0, r * K - 1):r * K + K + 1, max(0, c * K - 1):c * K + K + 1]; D = big('H')[s].astype('f8') - big('U')[s]; most = 0
    for M in (D, D.T):                             # jump between neighbouring rows, as the median over 64-pixel runs
        g = np.median(np.diff(M, axis=0)[:, :256].reshape(-1, 4, 64), axis=2)
        most = max(most, np.abs(g - (np.roll(g, 1, 0) + np.roll(g, -1, 0)) / 2)[1:-1].max())
    return most

def save(z, x, y, a):
    q = 16 if z == 13 else 32                      # 1/16 m at z13, which slope is computed from; 1/8 m elsewhere
    v = np.round((a + 32768) * 256 / q).astype('i8') * q
    Image.fromarray(np.stack([v >> 16, (v >> 8) & 255, v & 255], -1).astype('u1')).save(f'{OUT}/{z}-{x}-{y}.webp', lossless=True, quality=80, method=5)

def fix(job):
    """One bad tile: new ground, feathered into good neighbours, at z13 and z14."""
    r, c, bad, fine = job; ok = lambda a, b: not (0 <= a < NY and 0 <= b < NX) or bad[a, b]
    k = np.clip((np.arange(K) + .5) / 24, 0, 1); f = np.ones((K, K))
    if not ok(r - 1, c): f = np.minimum(f, k[:, None])
    if not ok(r + 1, c): f = np.minimum(f, k[::-1, None])
    if not ok(r, c - 1): f = np.minimum(f, k[None, :])
    if not ok(r, c + 1): f = np.minimum(f, k[None, ::-1])
    s = np.s_[r * K:r * K + K, c * K:c * K + K]; h, u = big('H')[s].astype('f8'), big('U')[s].astype('f8')
    n = h + f * (np.where(np.isnan(u), h, u) - h); x, y = X0 + c, Y0 + r; save(13, x, y, n)
    out = (x, y), n, steep(h, ground(r)).mean(), steep(n, ground(r)).mean(), fine
    if not fine or os.path.exists(f'{OUT}/14-{x*2+1}-{y*2+1}.webp'): return out
    d = usgs(14, x * 2 * K, y * 2 * K, 2 * K, 2 * K).astype('f8'); g = f.repeat(2, 0).repeat(2, 1)
    for i in (0, 1):
        for j in (0, 1):
            q = np.s_[j * K:j * K + K, i * K:i * K + K]; old = aws(14, x * 2 + i, y * 2 + j); e = np.where(np.isnan(d[q]), old, d[q]); save(14, x * 2 + i, y * 2 + j, old + g[q] * (e - old))
    return out

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True); os.makedirs(f'{S}/aws', exist_ok=True); t = time.time()
    for n in 'HU' if not all(os.path.exists(f'{S}/{n}.npy') for n in 'HU') else '': np.lib.format.open_memmap(f'{S}/{n}.npy', 'w+', 'f4', SH)[:] = np.nan
    have = big('H'); todo = [((y - CY0) * 8, (x - CX0) * 8) for x, y in CELLS]; todo = [(r, c) for r, c in todo if np.isnan(have[r * K, c * K])]
    with ProcessPoolExecutor(4) as p:
        list(p.map(read_cell, todo))
        print('AWS read', round(time.time() - t), 's', flush=True)
        list(p.map(usgs_block, todo))
        print('USGS read', round(time.time() - t), 's', flush=True)
        old, new, jump, hole = map(np.array, zip(*p.map(compare, range(NY)))); fine = old - new > .03; bad = fine | (jump > 4) | (hole > .01)
        done = list(p.map(fix, [(r, c, bad, fine[r, c]) for r, c in zip(*np.where(bad))]))
    print(len(done), f'({int(fine.sum())} at every zoom)', 'of', len(CELLS) * 64, 'tiles replaced; >=50 deg in them %.1f%% -> %.1f%%' % tuple(100 * np.mean([d[i] for d in done]) for i in (2, 3)))
    keys = [f'13/{x}/{y}' for (x, y), *_ in done] + [f'14/{x*2+i}/{y*2+j}' for (x, y), *_, fine in done if fine for i in (0, 1) for j in (0, 1)]
    level = {d[0]: d[1] for d in done if d[4]}             # below z13: average the corrected ground into the tiles above it
    for z in range(12, 7, -1):
        up = {}
        for (x, y), a in level.items():
            q = (x // 2, y // 2)
            if q not in up: up[q] = aws(z, *q)
            oy, ox = (y & 1) * 128, (x & 1) * 128; up[q][oy:oy + 128, ox:ox + 128] = a.reshape(128, 2, 128, 2).mean((1, 3))
        for (x, y), a in up.items(): save(z, x, y, a); keys.append(f'{z}/{x}/{y}')
        level = up
    assert len(keys) == len(set(keys))
    open(f'{REPO}/js/dem-fixes.js', 'w').write('// Written by tools/data/mkdem.py: elevation tiles served from data/dem in place of the AWS ones.\nexport const FIXED = new Set(\'' + ' '.join(sorted(keys)) + "'.split(' '));\n")
    for f in set(os.listdir(OUT)) - {k.replace('/', '-') + '.webp' for k in keys}: os.remove(f'{OUT}/{f}')
    print(len(keys), 'files', round(sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT)) / 1e6, 1), 'MB', round(time.time() - t), 's')
