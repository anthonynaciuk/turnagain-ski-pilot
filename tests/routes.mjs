// Real-terrain route checks without a browser. Needs network for elevation tiles, plus python3 with pillow.
// node tests/routes.mjs [out.json]
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import * as T from '../js/terrain.js';
import { margin, solve } from '../js/route.js';
import { linesFor, wayCode, creekCode } from '../js/landcover.js';
const PY = process.env.PY ?? 'python3', here = new URL('..', import.meta.url).pathname;
const read = (f) => JSON.parse(readFileSync(`${here}data/ground/${f}.json`));
import { cellsIn } from '../js/regions.js';
import { terrainFlagsText } from './flags.mjs';
export const ROUTES = [
  ['Tincan lot to top of Tincan', [-149.1988, 60.7957], [-149.1424, 60.7820]],
  ['Highway at the pass to Sunburst', [-149.1852, 60.8040], [-149.1785, 60.7582]],
  ['Sunburst lot to Sunburst', [-149.2220, 60.7790], [-149.1785, 60.7582]],
  ["Eddie's lot to Eddie's top", [-149.1258, 60.8252], [-149.1131, 60.7947]],
  ['Sunburst lot to Pastoral', [-149.2220, 60.7790], [-149.1727, 60.7327]],
  ['Sunburst lot to point 4,226 (Magnum side)', [-149.2220, 60.7790], [-149.1879, 60.7444]],
  ['Hatcher: Summit Lake lot to Hatch Peak', [-149.3230, 61.7671], [-149.3120, 61.7607]],
  ['Hatcher: Gold Mint lot up the valley', [-149.1969, 61.7785], [-149.0790, 61.8480]],
  ['Hatcher: Fishhook to Marmot', [-149.2651, 61.7666], [-149.2549, 61.7824]],
  ['Thompson: Worthington lot to Girls Mountain', [-145.7138, 61.1665], [-145.7763, 61.1821]],
  ['Thompson: pass lot, north side', [-145.7364, 61.1319], [-145.7650, 61.1480]],
  ['Long, 15 mi diagonal: Tincan lot to Summit Lake', [-149.1988, 60.7957], [-149.5071, 60.6500]],
  ['Long, 14 mi east-west: Gold Mint lot east', [-149.1969, 61.7785], [-148.7600, 61.7600]],
  ['Long, 15 mi north-south: Seward to Moose Pass side', [-149.3700, 60.2220], [-149.3700, 60.4350]],
  ['Summit Lake: Tenderfoot lot up the east side', [-149.48382, 60.65918], [-149.4480, 60.6500]],
  ['Seward: Lost Lake trail lot to the alpine', [-149.43581, 60.15459], [-149.4200, 60.2150]],
  ['Front Range: Glen Alps lot to Flattop', [-149.67939, 61.10352], [-149.6670, 61.0895]],
  ['Front Range: Arctic Valley lot to Rendezvous Peak', [-149.53361, 61.24668], [-149.50637, 61.25011]],
  // Hatcher lines confirmed by a local skier on 25 December 2026: [miles, feet up] the app gave, checked to 10%, and a middle point where one is needed.
  ['Hatcher: south of The Pinnacle', [-149.27875, 61.78105], [-149.25977, 61.80149], [2.2, 1850]],
  ['Hatcher: The Pinnacle from the west', [-149.27875, 61.78105], [-149.26249, 61.80765], [2.5, 2230]],
  ['Hatcher: Archangel to Snowbird Hut', [-149.198, 61.775], [-149.19976, 61.85942], [7.2, 3555]],
  ['Hatcher: Snowbird Hut to Bomber Hut', [-149.19976, 61.85942], [-149.133, 61.877], [3.4, 945]],
  ['Hatcher: Bomber Hut to Mint Hut', [-149.133, 61.877], [-149.08, 61.8573], [2.5, 1715]],
  ['Hatcher: Bomber Hut to Sobriety Pass', [-149.142, 61.8767], [-149.0622, 61.9014], [3.9, 2295]],
  ['Hatcher: Sobriety Pass to Mint Hut', [-149.0626, 61.9034], [-149.08, 61.8573], [4.1, 1995]],
  ['Hatcher: Mint Hut to Dnigi Hut', [-149.08, 61.8573], [-148.9514, 61.864], [5.6, 2490]],
  ['Hatcher: Seth Holden Hut to Dnigi Hut', [-149.04664, 61.90781], [-148.9489, 61.86253], [5.3, 1945]],
  ['Hatcher: Souvenir Peak', [-149.20813, 61.77781], [-149.05203, 61.78749], [5.9, 3855]],
  ['Hatcher: Bullion by Lost Couloir', [-149.28111, 61.7937], [-149.30317, 61.79302], [1.1, 1450], [-149.30102, 61.79479]],
  // Highbush Peak near Girdwood: a boot pack up the southwest face when a middle point is put on it, and the gentler way round when not.
  ['Highbush Peak, no middle point', [-149.00241, 60.93406], [-148.98906, 60.94055], [1.8, 2410]],
  ['Highbush Peak up the southwest face', [-149.00241, 60.93406], [-148.98906, 60.94055], [0.86, 2190], [-148.9933, 60.93849]]
];
const cut = `
import sys,io,os,struct,urllib.request,numpy as np
from concurrent.futures import ThreadPoolExecutor
from PIL import Image
Image.MAX_IMAGE_PIXELS=None
x0,y0,w,h=map(int,sys.argv[1:5]); X,Y=x0-1,y0-1; W,H=w+2,h+2; o=np.zeros((H,W),'f4')
def g(p):
    f=f'{sys.argv[5]}data/dem/13-{p[0]}-{p[1]}.webp'
    r=open(f,'rb').read() if os.path.exists(f) else urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/13/{p[0]}/{p[1]}.png').read()
    m=np.asarray(Image.open(io.BytesIO(r)).convert('RGB')).astype('f8'); return p,m[...,0]*256+m[...,1]+m[...,2]/256-32768
with ThreadPoolExecutor(8) as e:
    for (a,b),m in e.map(g,[(a,b) for a in range(X//256,(X+W-1)//256+1) for b in range(Y//256,(Y+H-1)//256+1)]):
        l,r,t,d=max(X,a*256),min(X+W,a*256+256),max(Y,b*256),min(Y+H,b*256+256); o[t-Y:d-Y,l-X:r-X]=m[t-b*256:d-b*256,l-a*256:r-a*256]
C=Image.new('L',(w,h))
for q in sys.argv[6:]:
    a,b=map(int,q.split('-')); C.paste(Image.open(f'{sys.argv[5]}data/trees/{q}.webp').convert('L'),(a*2048-x0,b*2048-y0))
c=np.asarray(C)
sys.stdout.buffer.write(o.tobytes()+c.tobytes())`;
const out = [];
for (const [name, A, B, want, V] of ROUTES.filter((q) => !process.env.ONLY || q[0].includes(process.env.ONLY))) {
  const [a, b, v] = [A, B, ...(V ? [V] : [])].map(([x, y]) => [T.lonToX(x, 13), T.latToY(y, 13)]);
  const cell = T.metresPerPixel((a[1] + b[1]) / 2, 13), span = Math.hypot(a[0] - b[0], a[1] - b[1]) * cell, pad = margin(a, b, cell);
  const x0 = Math.floor(Math.min(a[0], b[0]) - pad), y0 = Math.floor(Math.min(a[1], b[1]) - pad);
  const w = Math.ceil(Math.max(a[0], b[0]) + pad) - x0, h = Math.ceil(Math.max(a[1], b[1]) + pad) - y0, n = (w + 2) * (h + 2) * 4;
  const cells = cellsIn([T.xToLon(x0, 13), T.yToLat(y0 + h, 13), T.xToLon(x0 + w, 13), T.yToLat(y0, 13)]).map((c) => c.join('-')), parts = cells.map(read);
  const roads = { features: parts.flatMap((p) => p.roads) }, water = { features: parts.flatMap((p) => p.water) };
  const buf = execFileSync(PY, ['-c', cut, x0, y0, w, h, here, ...cells], { maxBuffer: 1e9 }), copy = new Uint8Array(buf).buffer;
  const t = Date.now();
  const r = solve({ heights: new Float32Array(copy, 0, n / 4), trees: new Uint8Array(copy, n), w, h, cell, step: w * h > 700000 ? 2 : 1,
    start: [a[0] - x0, a[1] - y0], vias: v ? [[v[0] - x0, v[1] - y0]] : [], end: [b[0] - x0, b[1] - y0], ways: linesFor(roads, x0, y0, w, h, wayCode), creeks: linesFor(water, x0, y0, w, h, creekCode) });
  if (!r) { console.log(name, 'NO ROUTE'); process.exitCode = 1; continue; }
  const s = r.stats, mi = (m) => (m / 1609.344).toFixed(2), ft = (m) => Math.round(m * 3.28084);
  console.log(`${name}: ${mi(span)} mi apart, ${mi(s.distance)} mi, +${ft(s.gain)} -${ft(s.loss)} ft, on way ${mi(s.onWay)} mi, trees ${mi(s.inTrees)} mi, max ${s.maxSlope.toFixed(0)}°, >30° ${ft(s.over30)} ft, ${Date.now() - t} ms, ${w}x${h}`);
  if (want && [s.distance / 1609.344, s.gain * 3.28084].some((x, i) => Math.abs(x / want[i] - 1) > 0.1)) { console.log(`    CHANGED: was ${want[0]} mi, ${want[1]} ft`); process.exitCode = 1; }
  console.log(`    ${terrainFlagsText(r)}`);
  out.push({ name, path: r.path.map(([x, y]) => [T.xToLon(x + x0, 13), T.yToLat(y + y0, 13)]) });
}
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(out));
