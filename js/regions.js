// One continuous test area, from Seward (south) and Hatcher Pass (northwest) to Thompson Pass (east).
// Trails, names, trees and snow and wind cover all of it. Ground data comes in zoom-10 map tiles ("cells"),
// loaded as you move. Keep CELLS in step with tools/data/area.py.
export const CELLS = { x0: 86, x1: 98, y0: 286, y1: 296 };
const lon = (x) => (x / 1024) * 360 - 180, lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - y / 512))) * 180) / Math.PI;
export const AREA = [lon(CELLS.x0), lat(CELLS.y1 + 1), lon(CELLS.x1 + 1), lat(CELLS.y0)];
/** Cells touching a box, as [x, y]. */
export function cellsIn([w, s, e, n]) {
  const col = (v) => Math.floor(((v + 180) / 360) * 1024), row = (v) => { const q = Math.sin((v * Math.PI) / 180); return Math.floor((0.5 - Math.log((1 + q) / (1 - q)) / (4 * Math.PI)) * 1024); }, out = [];
  for (let x = Math.max(CELLS.x0, col(w)); x <= Math.min(CELLS.x1, col(e)); x++) for (let y = Math.max(CELLS.y0, row(n)); y <= Math.min(CELLS.y1, row(s)); y++) out.push([x, y]);
  return out;
}

// The areas to jump to. `zone` is the avalanche zone to use where the feed has no outline.
// Elevation bands (feet) are the ones each center publishes with its forecast (checked Dec 2026).
export const REGIONS = [
  { id: 'turnagain', name: 'Turnagain Pass', bounds: [-149.5, 60.6, -148.9, 60.97], view: [[-149.27, 60.725], [-149.06, 60.83]],
    center: 'CNFAIC', zone: 2815,
    obs: 'https://www.cnfaic.org/observations/#/view/observations' },
  { id: 'hatcher', name: 'Hatcher Pass', bounds: [-149.6, 61.65, -148.98, 61.91], view: [[-149.36, 61.72], [-149.12, 61.83]],
    center: 'HPAC', zone: 2152,
    obs: 'https://hpavalanche.org/observations/#/view/observations' },
  { id: 'thompson', name: 'Thompson Pass', bounds: [-146.05, 60.98, -145.4, 61.29], view: [[-145.87, 61.08], [-145.58, 61.2]],
    center: 'VAC', zone: 1610,
    obs: 'https://alaskasnow.org/valdez-observations/#/view/observations' },
  { id: 'summit', name: 'Summit Lake', bounds: [-149.72, 60.42, -149.2, 60.73], view: [[-149.6, 60.61], [-149.38, 60.71]],
    center: 'CNFAIC', zone: 2816,
    obs: 'https://www.cnfaic.org/observations/#/view/observations' },
  { id: 'seward', name: 'Seward', bounds: [-149.76, 60.1, -149.25, 60.41], view: [[-149.52, 60.14], [-149.28, 60.27]],
    center: 'CNFAIC', zone: 2817,
    obs: 'https://www.cnfaic.org/observations/#/view/observations' },
  { id: 'front', name: 'Front Range', bounds: [-149.76, 61.0, -149.34, 61.27], view: [[-149.72, 61.03], [-149.48, 61.15]],
    center: 'CNFAIC', zone: 2818,
    obs: 'https://www.cnfaic.org/observations/#/view/observations' }
];
export const BANDS_FT = { 2815: [1000, 2500], 2816: [1000, 2500], 2152: [2500, 3500], 1609: [1500, 3000], 1610: [2000, 4000], 1611: [2000, 4000] };
// Seward and Chugach State Park: cutoffs not confirmed, so Turnagain's are used and the line check says so.
export const ASSUMED_BANDS = new Set([2817, 2818]);
export const MAP_BOUNDS = [[-152.6, 58.8], [-142.4, 63.7]];
export const REGIONAL = 9.5; // below this zoom you are choosing an area, not drawing a line
export const DETAIL = 10; // from this zoom up the full ground data loads; below it, a light overview
export const ALL_VIEW = [[-149.75, 60.15], [-145.6, 61.85]];
export const middle = ({ bounds: [w, s, e, n] }) => [(w + e) / 2, (s + n) / 2];
export const TOWNS = { Anchorage: [-149.9, 61.218], Palmer: [-149.113, 61.6], Valdez: [-146.348, 61.131], Glennallen: [-145.546, 62.109], Cordova: [-145.757, 60.543] };
export const inside = ([w, s, e, n], lon, lat) => lon >= w && lon <= e && lat >= s && lat <= n;
export const inArea = (lon, lat) => inside(AREA, lon, lat);
/** The area a point is in. Turnagain and Summit Lake overlap: the nearer center wins. */
export const regionAt = (lon, lat) => {
  const far = (r) => { const [x, y] = middle(r); return Math.hypot((x - lon) * 0.49, y - lat); };
  return REGIONS.filter((r) => inside(r.bounds, lon, lat)).sort((a, b) => far(a) - far(b))[0];
};
