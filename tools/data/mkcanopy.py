# Tree cover per zoom-10 cell: the share of each zoom-13 elevation pixel under trees 3 m or taller, in 9 steps.
# usage: mkcanopy.py <scratch> <repo>   Needs the Meta/WRI canopy tiles in <scratch>/chm.
import sys, os, mercantile, numpy as np, rasterio
from concurrent.futures import ProcessPoolExecutor
from rasterio.windows import Window
from PIL import Image
from area import CELLS
S, R = sys.argv[1:3]; OUT = f'{R}/data/trees'
def cell(c):
    x, y = c; q = mercantile.quadkey(x // 2, y // 2, 9); ox, oy = (x & 1) * 32768, (y & 1) * 32768; o = np.zeros((2048, 2048), 'u1')
    with rasterio.open(f'{S}/chm/{q}.tif') as d:
        for r in range(0, 2048, 128):
            m = d.read(1, window=Window(ox, oy + r * 16, 32768, 2048))
            o[r:r + 128] = np.round(((m >= 3) & (m < 255)).reshape(128, 16, 2048, 16).mean((1, 3), dtype='f4') * 8)
    f = f'{OUT}/{x}-{y}.webp'
    Image.fromarray((o * 31.875).astype('u1')).convert('RGB').save(f, lossless=True, quality=100, method=6)
    return c, os.path.getsize(f)
if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)     # delete data/trees to rebuild every cell
    with ProcessPoolExecutor(4) as p: r = list(p.map(cell, [c for c in CELLS if not os.path.exists(f'{OUT}/{c[0]}-{c[1]}.webp')]))
    print('trees', len(r), 'cells', round(sum(n for _, n in r) / 1e6, 1), 'MB, largest', max(n for _, n in r) // 1024, 'KB')
