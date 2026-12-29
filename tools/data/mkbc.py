# Heights and tree cover for the Revelstoke region: the 25 zoom-10 cells around its 30-mile circle. Run it after the
# Alaska scripts, which clear their folders. Keep the box in step with BC in js/terrain.js.
# usage: mkbc.py <scratch> <repo>    Needs the 9 Meta/WRI canopy tiles in <scratch>/chm.
# Heights: Canada's 1 m lidar where it was flown (about 3% of the circle), blended over 24 pixels into the best mix
# found elsewhere: 70% Copernicus GLO-30 with the trees taken off, 30% Canada's CDEM (which is what AWS serves here).
# Checked against the lidar, that mix beat either one alone. MRDEM was left out: away from lidar it is smoothed and
# shows about a tenth less ground of 30 degrees or steeper.
import io, math, os, sys, time, urllib.request
import mercantile, numpy as np, rasterio
from concurrent.futures import ProcessPoolExecutor, ThreadPoolExecutor
from PIL import Image
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject, transform_bounds
from rasterio.windows import Window, from_bounds
from scipy.ndimage import distance_transform_edt, gaussian_filter
S, REPO = sys.argv[1:3]; X0, X1, Y0, Y1 = 173, 177, 340, 344; K, N = 256, 2048; O = 20037508.342789244; SH = ((Y1 - Y0 + 1) * N, (X1 - X0 + 1) * N)
TREE, COP, CDEM = 1.58, 1.7, 4.4                   # fitted to the lidar: error per metre of mean canopy, and each set's own offset
LIDAR = [f'/vsicurl/https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-mosaic-1m/{t}-mosaic-1m-dtm.tif' for t in ('2_3', '2_4')]
os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR', GDAL_HTTP_MAX_RETRY='5', GDAL_HTTP_RETRY_DELAY='2')
CELLS = [(x, y) for x in range(X0, X1 + 1) for y in range(Y0, Y1 + 1)]; r13 = 2 * O / 2 ** 13 / K
big = lambda n, mode='r+': np.lib.format.open_memmap(f'{S}/{n}.npy', mode)
def aws(z, x, y):
    for i in range(5):
        try: b = urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', timeout=60).read(); break
        except Exception:
            if i == 4: raise
            time.sleep(1 + i)
    m = np.asarray(Image.open(io.BytesIO(b)).convert('RGB')).astype('f8'); return m[..., 0] * 256 + m[..., 1] + m[..., 2] / 256 - 32768
def lidar(tf, bb):
    out = np.full((N, N), np.nan, 'f4')
    for s in LIDAR:
        with rasterio.open(s) as d:
            l, b, r, t = transform_bounds('EPSG:3857', d.crs, *bb, densify_pts=41); W = from_bounds(l - 40, b - 40, r + 40, t + 40, d.transform).round_offsets().round_lengths()
            try: W = W.intersection(Window(0, 0, d.width, d.height))
            except Exception: continue
            h, w = round(W.height / 6), round(W.width / 6); a = d.read(1, window=W, out_shape=(h, w), masked=True, resampling=Resampling.average).filled(np.nan); o = np.full((N, N), np.nan, 'f4')
            reproject(a, o, src_transform=d.window_transform(W) * rasterio.Affine.scale(W.width / w, W.height / h), src_crs=d.crs, src_nodata=np.nan, dst_transform=tf, dst_crs='EPSG:3857', dst_nodata=np.nan, resampling=Resampling.average)
        out = np.where(np.isnan(out), o, out)
    return out
def cell(c):
    x, y = c; at = np.s_[(y - Y0) * N:(y - Y0 + 1) * N, (x - X0) * N:(x - X0 + 1) * N]; tf = from_origin(x * N * r13 - O, O - y * N * r13, r13, r13)
    q = mercantile.quadkey(x // 2, y // 2, 9); ox, oy = (x & 1) * 32768, (y & 1) * 32768; share = np.zeros((N, N), 'u1'); mean = np.zeros((N, N), 'f4')
    with rasterio.open(f'{S}/chm/{q}.tif') as d:
        for r in range(0, N, 128):
            m = d.read(1, window=Window(ox, oy + r * 16, 32768, 2048)); m[m == 255] = 0; m = m.reshape(128, 16, N, 16)
            share[r:r + 128] = np.round((m >= 3).mean((1, 3), dtype='f4') * 8); mean[r:r + 128] = m.mean((1, 3), dtype='f4')
    Image.fromarray((share * 31.875).astype('u1')).convert('RGB').save(f'{REPO}/data/trees/{x}-{y}.webp', lossless=True, quality=100, method=6)
    big('canopy')[at] = mean; big('lidar')[at] = lidar(tf, (x * N * r13 - O, O - (y + 1) * N * r13, (x + 1) * N * r13 - O, O - y * N * r13))
    b = mercantile.bounds(x, y, 10); cop = np.full((N, N), np.nan, 'f4')
    for la in range(math.floor(b.south), math.floor(b.north) + 1):
        for lo in range(math.floor(b.west), math.floor(b.east) + 1):
            n = f'Copernicus_DSM_COG_10_N{la:02}_00_W{-lo:03}_00_DEM'; a = np.full((N, N), np.nan, 'f4')
            with rasterio.open(f'/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif') as d: reproject(rasterio.band(d, 1), a, dst_transform=tf, dst_crs='EPSG:3857', resampling=Resampling.cubic, dst_nodata=np.nan)
            cop = np.where(np.isnan(cop), a, cop)
    big('cop')[at] = cop; o = np.zeros((N, N), 'f4')
    with ThreadPoolExecutor(12) as e:
        for (i, j), t in zip([(i, j) for i in range(8) for j in range(8)], e.map(lambda p: aws(13, x * 8 + p[0], y * 8 + p[1]), [(i, j) for i in range(8) for j in range(8)])): o[j * K:j * K + K, i * K:i * K + K] = t
    big('cdem')[at] = o; return c
def save(job):
    z, x, y, a = job; q = 16 if z == 13 else 32; f = f'{REPO}/data/dem/{z}-{x}-{y}.webp'
    v = np.round((a.astype('f8') + 32768) * 256 / q).astype('i8') * q; Image.fromarray(np.stack([v >> 16, (v >> 8) & 255, v & 255], -1).astype('u1')).save(f, lossless=True, quality=80, method=5); return os.path.getsize(f)
if __name__ == '__main__':
    t = time.time()
    with ProcessPoolExecutor(4) as p:
        if not os.path.exists(f'{S}/heights.npy'):
            for n in ('canopy', 'lidar', 'cop', 'cdem'): np.lib.format.open_memmap(f'{S}/{n}.npy', 'w+', 'f4', SH)
            for c in p.map(cell, CELLS): print(c, round(time.time() - t), 's', flush=True)
            cop = np.array(big('cop')); gap = np.isnan(cop)     # the one-pixel seams between Copernicus sheets
            if gap.any(): print('Copernicus gaps', gap.sum()); cop[gap] = cop[tuple(distance_transform_edt(gap, return_distances=False, return_indices=True)[:, gap])]
            h = .7 * (cop - TREE * gaussian_filter(np.array(big('canopy')), 1.5) - COP) + .3 * (np.array(big('cdem')) - CDEM); l = np.array(big('lidar')); have = ~np.isnan(l)
            w = np.clip(distance_transform_edt(np.pad(have, 1, mode='edge'))[1:-1, 1:-1] / 24, 0, 1); h = np.where(have, h + w * (np.nan_to_num(l) - h), h).astype('f4'); np.save(f'{S}/heights.npy', h)
            print('lidar %.1f%% of the box, heights %.0f to %.0f' % (have.mean() * 100, h.min(), h.max()), round(time.time() - t), 's', flush=True)
        a = np.load(f'{S}/heights.npy'); n = size = 0
        for z in range(13, 7, -1):
            k = 2 ** (z - 10) if z > 10 else 1 / 2 ** (10 - z); x0, y0 = math.floor(X0 * k), math.floor(Y0 * k); jobs = []
            for x in range(x0, math.floor((X1 + 1) * k - 1e-9) + 1):
                for y in range(y0, math.floor((Y1 + 1) * k - 1e-9) + 1):
                    i, j = round((x - X0 * k) * K), round((y - Y0 * k) * K); u = a[max(0, j):j + K, max(0, i):i + K]
                    if u.shape != (K, K): o = aws(z, x, y).astype('f4'); o[max(0, -j):max(0, -j) + u.shape[0], max(0, -i):max(0, -i) + u.shape[1]] = u; u = o
                    jobs.append((z, x, y, u))
            s = list(p.map(save, jobs, chunksize=8)); n += len(s); size += sum(s); print('zoom', z, len(s), 'tiles', round(sum(s) / 1e6, 1), 'MB', round(time.time() - t), 's', flush=True); a = a.reshape(a.shape[0] // 2, 2, a.shape[1] // 2, 2).mean((1, 3))
    print(n, 'tiles', round(size / 1e6, 1), 'MB')
