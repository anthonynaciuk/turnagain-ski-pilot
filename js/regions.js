// The three detailed areas. Map relief, contours and slope work everywhere in between;
// trails, names, trees, weather and the avalanche zone come from the area you are in.
// Elevation bands (feet) are the ones each center publishes with its forecast (checked Dec 2026).
export const REGIONS = [
  { id: 'turnagain', name: 'Turnagain Pass', bounds: [-149.5, 60.6, -148.9, 60.97], view: [[-149.27, 60.725], [-149.06, 60.83]],
    canopy: { x: 177675, y: 597541, w: 3495, h: 4416 }, center: 'CNFAIC', zone: 2815,
    obs: 'https://www.cnfaic.org/observations/#/view/observations' },
  { id: 'hatcher', name: 'Hatcher Pass', bounds: [-149.6, 61.65, -148.98, 61.91], view: [[-149.36, 61.72], [-149.12, 61.83]],
    canopy: { x: 177092, y: 586086, w: 3612, h: 3203 }, center: 'HPAC', zone: 2152,
    obs: 'https://hpavalanche.org/observations/#/view/observations' },
  { id: 'thompson', name: 'Thompson Pass', bounds: [-146.05, 60.98, -145.4, 61.29], view: [[-145.87, 61.08], [-145.58, 61.2]],
    canopy: { x: 197773, y: 593680, w: 3786, h: 3741 }, center: 'VAC', zone: 1610,
    obs: 'https://alaskasnow.org/valdez-observations/#/view/observations' }
];
export const BANDS_FT = { 2815: [1000, 2500], 2816: [1000, 2500], 2152: [2500, 3500], 1609: [1500, 3000], 1610: [2000, 4000], 1611: [2000, 4000] };
export const MAP_BOUNDS = [[-152.6, 58.8], [-142.4, 63.7]];
export const REGIONAL = 9.5; // below this zoom you are choosing an area, not drawing a line
export const ALL_VIEW = [[-149.75, 60.7], [-145.6, 61.85]];
export const middle = ({ bounds: [w, s, e, n] }) => [(w + e) / 2, (s + n) / 2];
export const TOWNS = { Anchorage: [-149.9, 61.218], Palmer: [-149.113, 61.6], Valdez: [-146.348, 61.131], Glennallen: [-145.546, 62.109], Seward: [-149.442, 60.104], Cordova: [-145.757, 60.543] };
export const inside = ([w, s, e, n], lon, lat) => lon >= w && lon <= e && lat >= s && lat <= n;
export const regionAt = (lon, lat) => REGIONS.find((r) => inside(r.bounds, lon, lat));
