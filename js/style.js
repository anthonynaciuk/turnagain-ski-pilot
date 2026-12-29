// The base map: relief, forest, contours, water, roads, trails, symbols and names.
import { SLOPE_CLASSES, BASE_Z } from './terrain.js';
import { DETAIL, REGIONAL } from './regions.js';

const FONT = ['Roboto', 'Inter', 'sans-serif'];
const HALO = { 'text-color': '#fff', 'text-halo-color': '#0b1016', 'text-halo-width': 1.8 };
const WATER = { 'text-color': '#a9d8f5', 'text-halo-color': '#0b1016', 'text-halo-width': 1.6 };
const kind = (...k) => ['in', ['get', 'kind'], ['literal', k]];
const zoom = (...stops) => ['interpolate', ['linear'], ['zoom'], ...stops];
const round = { 'line-join': 'round', 'line-cap': 'round' };

// Wind arrows stay about 100 px or more apart: every fourth forecast point far out, then every other, then all.
// Zoomed in, the points are further apart than the screen, so one arrow at the middle of the map stands in.
export const WIND = [['wind-0', 0, 0, DETAIL], ['wind-1', 6.1, 1, DETAIL], ['wind-2', 7.1, 2, DETAIL], ['wind-3', 8.1, 3, DETAIL], ['wind-here', DETAIL, 4, 24]];
const windArrow = ([id, minzoom, rank, maxzoom]) => ({ id, type: 'symbol', source: 'wind', minzoom, maxzoom, filter: ['==', ['get', 'rank'], rank],
  layout: { visibility: 'none', 'icon-image': 'wind', 'icon-rotate': ['get', 'to'], 'icon-allow-overlap': true, 'icon-rotation-alignment': 'map',
    'text-field': ['concat', ['get', 'gust'], ' mph'], 'text-font': FONT, 'text-size': 11, 'text-offset': [0, 1.7], 'text-allow-overlap': true },
  paint: HALO });
const text = (id, source, filter, size, paint = HALO, layout = {}, more = {}) => ({
  id, type: 'symbol', source, filter, ...more,
  layout: { 'text-field': ['get', 'label'], 'text-font': FONT, 'text-size': size, 'text-padding': 3, ...layout }, paint
});
const lineName = (id, source, filter, minzoom, paint) => text(id, source, filter, zoom(12, 10.5, 15, 13), paint,
  { 'text-field': ['get', 'name'], 'symbol-placement': 'line', 'symbol-spacing': 320, 'text-letter-spacing': 0.04 }, { minzoom });

/** A DIY prediction fills its zone at half the strength of an official rating. */
const zoneFill = (full) => zoom(8, ['case', ['has', 'own'], full / 2, full], 10, 0);
/** While Clouds is on, the ground turns a muted olive-brown so that gray haze and white cloud stand apart from it. */
const GROUND = {
  gray: ['#2f3134', ['#c4c8cd', '#4a4e52', '#4a4e52', '#2c2f32']],
  brown: ['#453e2c', ['#b3a684', '#5a5139', '#5a5139', '#3a3425']]
};
export function tint(map, brown, snow) {
  const [ground, light] = GROUND[brown ? 'brown' : 'gray'];
  map.setPaintProperty('bg', 'background-color', ground);
  for (const id of ['relief', 'relief-bc']) map.setPaintProperty(id, 'hillshade-highlight-color', light);
  // danger colors need more strength over white cloud and green snow
  const fill = zoom(8, brown ? 0.68 : 0.34, 10, 0);
  map.setPaintProperty('zone-fill', 'fill-opacity', zoneFill(snow ? 0 : brown ? 0.68 : 0.34)); // danger and snowfall share colors: over snow, danger is outlines only
  map.setPaintProperty('weather', 'raster-opacity', zoom(REGIONAL, 1, 11, snow ? 0.75 : 0.45));
  map.setPaintProperty('diy-fill', 'raster-opacity', snow ? 0 : fill);
  map.setPaintProperty('zone-line', 'line-width', brown || snow ? 2.4 : 1.4);
  map.setPaintProperty('zone-case', 'line-width', brown || snow ? 5.5 : 3);
}

export function buildStyle({ wetCanvas, bounds, demUrl, contourUrl, wxCanvas, wxCorners, skyCanvas, skyCorners, areas, empty, diy, diyCanvas, diyCorners, bc }) {
  const style = {
    version: 8,
    sources: {
      dem: { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 14, bounds, tiles: [demUrl],
        attribution: 'Elevation: <a href="https://registry.opendata.aws/terrain-tiles/">AWS Terrain Tiles</a> (USGS 3DEP and others)' },
      contours: { type: 'vector', tiles: [contourUrl], minzoom: 9, maxzoom: 15, bounds },
      slope: { type: 'raster', tileSize: 256, minzoom: 11, maxzoom: BASE_Z, tiles: ['slope://{z}/{x}/{y}'], bounds },
      // Revelstoke: the same layers from its own elevation tiles, which stop at zoom 13
      'dem-bc': { type: 'raster-dem', encoding: 'terrarium', tileSize: 256, minzoom: 8, maxzoom: BASE_Z, bounds: bc.bounds, tiles: [bc.demUrl],
        attribution: 'Elevation: Copernicus GLO-30 (© DLR e.V., © Airbus Defence and Space GmbH, provided under COPERNICUS by the EU and ESA), Natural Resources Canada (<a href="https://open.canada.ca/en/open-government-licence-canada">Open Government Licence</a>)' },
      'contours-bc': { type: 'vector', tiles: [bc.contourUrl], minzoom: 9, maxzoom: 15, bounds: bc.bounds },
      'slope-bc': { type: 'raster', tileSize: 256, minzoom: 11, maxzoom: BASE_Z, tiles: ['slope://{z}/{x}/{y}'], bounds: bc.bounds },
      weather: { type: 'canvas', canvas: wxCanvas, coordinates: wxCorners, animate: false },
      sky: { type: 'canvas', canvas: skyCanvas, coordinates: skyCorners, animate: false },
      wet: { type: 'canvas', canvas: wetCanvas, coordinates: skyCorners, animate: false },
      wind: { type: 'geojson', data: empty },
      areas: { type: 'geojson', data: areas },
      diy: { type: 'geojson', data: diy },
      'diy-fill': { type: 'canvas', canvas: diyCanvas, coordinates: diyCorners, animate: false },
      zones: { type: 'geojson', data: empty },
      flags: { type: 'geojson', data: empty },
      over: { type: 'geojson', data: empty },
      water: { type: 'geojson', data: empty, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>, Overture Maps' },
      roads: { type: 'geojson', data: empty },
      places: { type: 'geojson', data: empty, attribution: 'Names: USGS. Trees: Meta/WRI' },
      kept: { type: 'geojson', data: empty },
      route: { type: 'geojson', data: empty }
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': GROUND.gray[0] } },
      { id: 'glacier', type: 'fill', source: 'water', minzoom: DETAIL, filter: kind('glacier'), paint: { 'fill-color': '#5d6a75', 'fill-opacity': 0.6 } },
      { id: 'over-glacier', type: 'fill', source: 'over', maxzoom: DETAIL, filter: ['all', kind('glacier'), ['!', ['has', 'out']]], paint: { 'fill-color': '#5d6a75', 'fill-opacity': 0.6 } },
      { id: 'out-glacier', type: 'fill', source: 'over', maxzoom: 12.5, filter: ['all', kind('glacier'), ['has', 'out']], paint: { 'fill-color': '#5d6a75', 'fill-opacity': 0.6 } },
      { id: 'relief', type: 'hillshade', source: 'dem', paint: {
        'hillshade-method': 'multidirectional', 'hillshade-exaggeration': 0.95,
        'hillshade-illumination-direction': [315, 270, 0, 45], 'hillshade-illumination-altitude': [40, 35, 35, 35],
        'hillshade-shadow-color': ['#000000', '#050607', '#050607', '#08090a'],
        'hillshade-highlight-color': GROUND.gray[1] } },
      // The forest tint is added here once the tree data has loaded.
      { id: 'water', type: 'fill', source: 'water', minzoom: DETAIL, filter: kind('water'), paint: { 'fill-color': '#1d3a4d' } },
      { id: 'over-water', type: 'fill', source: 'over', maxzoom: DETAIL, filter: ['all', kind('water'), ['!', ['has', 'out']]], paint: { 'fill-color': '#1d3a4d' } },
      { id: 'out-water', type: 'fill', source: 'over', maxzoom: 12.5, filter: ['all', kind('water'), ['has', 'out']], paint: { 'fill-color': '#1d3a4d' } },
      { id: 'over-river', type: 'line', source: 'over', maxzoom: DETAIL, minzoom: 7.5, filter: ['all', kind('river'), ['!', ['has', 'out']]], paint: { 'line-color': '#6fb8e0', 'line-width': 0.8 } },
      { id: 'out-river', type: 'line', source: 'over', maxzoom: 12.5, minzoom: 7.5, filter: ['all', kind('river'), ['has', 'out']], paint: { 'line-color': '#6fb8e0', 'line-width': 0.8 } },
      { id: 'over-rail', type: 'line', source: 'over', maxzoom: DETAIL, minzoom: 8, filter: ['all', kind('rail'), ['!', ['has', 'out']]], paint: { 'line-color': '#9aa7b4', 'line-width': 1, 'line-dasharray': [6, 2] } },
      { id: 'out-rail', type: 'line', source: 'over', maxzoom: 12.5, minzoom: 8, filter: ['all', kind('rail'), ['has', 'out']], paint: { 'line-color': '#9aa7b4', 'line-width': 1, 'line-dasharray': [6, 2] } },
      { id: 'over-highway-case', type: 'line', source: 'over', maxzoom: DETAIL, filter: ['all', kind('highway'), ['!', ['has', 'out']]], layout: round, paint: { 'line-color': '#0b1016', 'line-width': 3 } },
      { id: 'out-highway-case', type: 'line', source: 'over', maxzoom: 12.5, filter: ['all', kind('highway'), ['has', 'out']], layout: round, paint: { 'line-color': '#0b1016', 'line-width': 3 } },
      { id: 'over-highway', type: 'line', source: 'over', maxzoom: DETAIL, filter: ['all', kind('highway'), ['!', ['has', 'out']]], layout: round, paint: { 'line-color': '#fff', 'line-width': zoom(6, 0.8, 10, 1.6) } },
      { id: 'out-highway', type: 'line', source: 'over', maxzoom: 12.5, filter: ['all', kind('highway'), ['has', 'out']], layout: round, paint: { 'line-color': '#fff', 'line-width': zoom(6, 0.8, 10, 1.6) } },
      { id: 'weather', type: 'raster', source: 'weather', paint: { 'raster-fade-duration': 0, 'raster-opacity': zoom(REGIONAL, 1, 11, 0.45) } } /* lighter up close: heavy snow and the steepest slopes are both purple */,
      { id: 'sky', type: 'raster', source: 'sky', maxzoom: REGIONAL, layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 0, 'raster-opacity': zoom(REGIONAL - 0.6, 1, REGIONAL, 0) } },
      { id: 'wet', type: 'raster', source: 'wet', maxzoom: REGIONAL, layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 0, 'raster-opacity': zoom(REGIONAL - 0.6, 1, REGIONAL, 0) } },
      { id: 'over-coast', type: 'line', source: 'over', maxzoom: REGIONAL, filter: kind('coast'), paint: { 'line-color': '#0b1016', 'line-width': 1.1, 'line-opacity': 0.75 } }, // stays readable on cloud
      // Personal DIY areas: the same danger colors, but always dashed, named DIY and under the official zones.
      { id: 'diy-fill', type: 'raster', source: 'diy-fill', maxzoom: 10, layout: { visibility: 'none' }, paint: { 'raster-fade-duration': 0, 'raster-opacity': zoom(8, 0.34, 10, 0) } },
      { id: 'diy-case', type: 'line', source: 'diy', filter: ['has', 'ring'], paint: { 'line-color': '#0b1016', 'line-width': 3.4, 'line-opacity': 0.6 } },
      { id: 'diy-ring', type: 'line', source: 'diy', filter: ['has', 'ring'], paint: { 'line-color': ['get', 'line'], 'line-width': 1.7, 'line-dasharray': [4, 3] } },
      // Official forecast zones, colored by the day's danger, for when you are zoomed out. Gone before slope shading starts.
      { id: 'zone-fill', type: 'fill', source: 'zones', maxzoom: 10, paint: { 'fill-color': ['get', 'color'], 'fill-opacity': zoneFill(0.34) } },
      { id: 'zone-case', type: 'line', source: 'zones', maxzoom: 10, layout: round, paint: { 'line-color': '#0b1016', 'line-width': 3, 'line-opacity': zoom(9.2, 0.6, 10, 0) } },
      { id: 'zone-own', type: 'line', source: 'zones', maxzoom: 10, filter: ['has', 'own'], paint: { 'line-color': ['get', 'line'], 'line-width': 2, 'line-dasharray': [4, 3], 'line-opacity': zoom(9.2, 1, 10, 0) } }, // dashed: DIY
      { id: 'zone-line', type: 'line', source: 'zones', maxzoom: 10, filter: ['!', ['has', 'own']], layout: round, paint: { 'line-color': ['get', 'line'], 'line-width': 1.4, 'line-opacity': zoom(9.2, 1, 10, 0) } },
      { id: 'slope', type: 'raster', source: 'slope', paint: { 'raster-opacity': 0.5, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } },
      { id: 'contour', type: 'line', source: 'contours', 'source-layer': 'contours', filter: ['all', ['==', ['get', 'level'], 0], ['>', ['get', 'ele'], 0]],
        paint: { 'line-color': '#e6ebf0', 'line-width': 0.6, 'line-opacity': zoom(11, 0.24, 13, 0.36, 15, 0.45) } },
      { id: 'contour-index', type: 'line', source: 'contours', 'source-layer': 'contours', filter: ['all', ['>', ['get', 'level'], 0], ['>', ['get', 'ele'], 0]],
        paint: { 'line-color': '#f2f5f8', 'line-width': zoom(11, 0.7, 14, 1.3), 'line-opacity': zoom(11, 0.45, 13, 0.7) } },
      { id: 'creek', type: 'line', source: 'water', minzoom: DETAIL, filter: kind('stream', 'river'), layout: round,
        paint: { 'line-color': '#6fb8e0', 'line-width': zoom(11, ['match', ['get', 'kind'], 'river', 1.2, 0.6], 15, ['match', ['get', 'kind'], 'river', 3, 1.8]) } },
      { id: 'rail', type: 'line', source: 'roads', minzoom: DETAIL, filter: kind('rail'), paint: { 'line-color': '#9aa7b4', 'line-width': 1, 'line-dasharray': [6, 2] } },
      { id: 'park', type: 'line', source: 'roads', minzoom: DETAIL, filter: kind('park'), paint: { 'line-color': '#7fd18b', 'line-width': 1.6, 'line-dasharray': [6, 3] } },
      { id: 'trail-case', type: 'line', source: 'roads', minzoom: DETAIL, filter: kind('trail'), layout: round, paint: { 'line-color': '#0b1016', 'line-width': zoom(11, 2, 15, 4.5), 'line-opacity': 0.6 } },
      { id: 'trail', type: 'line', source: 'roads', minzoom: DETAIL, filter: kind('trail'), paint: { 'line-color': '#fff', 'line-width': zoom(11, 0.9, 15, 2), 'line-dasharray': [3, 2] } },
      { id: 'road', type: 'line', source: 'roads', filter: kind('road'), layout: round, minzoom: 11.5, paint: { 'line-color': '#c9d1d9', 'line-width': zoom(12, 0.8, 15, 2.4) } },
      { id: 'highway-case', type: 'line', source: 'roads', minzoom: DETAIL, filter: kind('highway'), layout: round, paint: { 'line-color': '#0b1016', 'line-width': zoom(11, 3.5, 15, 8) } },
      { id: 'highway', type: 'line', source: 'roads', minzoom: DETAIL, filter: kind('highway'), layout: round, paint: { 'line-color': '#fff', 'line-width': zoom(11, 1.8, 15, 4.5) } },
      { id: 'flag-problem', type: 'line', source: 'flags', filter: kind('problem'), layout: round, paint: { 'line-color': '#f7941e', 'line-width': 19, 'line-opacity': 0.75 } },
      { id: 'flag-above', type: 'line', source: 'flags', filter: kind('above'), layout: { 'line-join': 'round' }, paint: { 'line-color': '#ffd166', 'line-width': 14, 'line-dasharray': [0.35, 0.35] } },
      { id: 'flag-face', type: 'line', source: 'flags', filter: kind('face'), layout: { 'line-join': 'round' }, paint: { 'line-color': '#ff4fa3', 'line-width': 17 } },
      { id: 'kept', type: 'line', source: 'kept', paint: { 'line-color': '#7cc4ff', 'line-width': 1.5, 'line-dasharray': [4, 3] } },
      { id: 'route-case', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#0b1016', 'line-width': 9 } },
      { id: 'route-edge', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#fff', 'line-width': 6.5 } },
      { id: 'route', type: 'line', source: 'route', layout: round, paint: { 'line-color': '#ff1f14', 'line-width': 4.5 } },
      { ...text('contour-name', 'contours', ['all', ['>', ['get', 'level'], 0], ['>', ['get', 'ele'], 0]], 10, { ...HALO, 'text-color': '#dfe5ea', 'text-halo-width': 1.4 },
        { 'text-field': ['number-format', ['get', 'ele'], {}], 'symbol-placement': 'line', 'symbol-spacing': 260 }, { minzoom: 12.5 }), 'source-layer': 'contours' },
      lineName('creek-name', 'water', kind('stream', 'river'), 11.5, WATER),
      text('lake-name', 'water', kind('water'), 11, WATER, { 'text-field': ['get', 'name'] }, { minzoom: 12 }),
      lineName('trail-name', 'roads', kind('trail'), 12.5, HALO),
      lineName('park-name', 'roads', kind('park'), DETAIL, { ...HALO, 'text-color': '#a9e6b2' }),
      lineName('road-name', 'roads', kind('road'), 14, HALO),
      lineName('highway-name', 'roads', kind('highway'), 11, HALO),
      { id: 'symbols', type: 'symbol', source: 'places', filter: kind('parking', 'toilets', 'camp', 'view'), minzoom: 11.5,
        layout: { 'icon-image': ['get', 'kind'], 'icon-size': zoom(11.5, 0.65, 14, 1), 'symbol-sort-key': ['get', 'rank'],
          'text-field': ['step', ['zoom'], '', 12.5, ['coalesce', ['get', 'label'], '']], 'text-font': FONT, 'text-size': 11,
          'text-optional': true, 'text-anchor': 'top', 'text-offset': [0, 0.9] }, paint: HALO },
      ...WIND.map(windArrow),
      text('land-name', 'places', kind('land'), 11, { ...HALO, 'text-color': '#d5dce3' }, {}, { minzoom: 11.5 }),
      text('town-name', 'places', kind('town'), 13, HALO, {}, { minzoom: DETAIL }),
      text('pass-name', 'places', kind('pass'), 13, HALO, {}, { minzoom: DETAIL }),
      { id: 'city', type: 'symbol', source: 'areas', filter: ['has', 'town'], maxzoom: 10,
        layout: { 'text-field': ['get', 'town'], 'text-font': FONT, 'text-size': 12, 'text-variable-anchor': ['left', 'right', 'top', 'bottom'], 'text-radial-offset': 0.4, 'text-padding': 1 }, paint: { ...HALO, 'text-halo-width': 2 } },
      text('diy-station', 'diy', ['has', 'label'], 11.5, { ...HALO, 'text-color': '#e3c2ff' }, { 'text-anchor': 'top', 'text-offset': [0, 0.6] }, { minzoom: 10 }),
      { id: 'diy-name', type: 'symbol', source: 'areas', filter: ['==', ['get', 'diy'], 1], maxzoom: 9.5,
        layout: { 'text-field': ['concat', ['get', 'name'], ['case', ['==', ['get', 'sky'], ''], '', ['concat', '\n', ['get', 'sky']]]], 'text-font': FONT, 'text-size': 11.5, 'text-line-height': 1.1, 'text-padding': 2,
          // beside the dot, else further out past the forecast areas' names; a name that fits nowhere waits until you zoom in
          'text-variable-anchor-offset': ['left', [0.7, 0], 'left', [1.6, 1], 'bottom', [0, -2.4], 'left', [5.5, 0], 'left', [5.5, 1.4], 'top', [0, 2], 'left', [6.8, 0.4], 'left', [11.8, 0], 'left', [10.8, 2]] },
        paint: { ...HALO, 'text-color': '#e3c2ff', 'text-halo-width': 2.2 } },
      { id: 'area-name', type: 'symbol', source: 'areas', filter: ['all', ['has', 'sky'], ['==', ['get', 'diy'], 0]], maxzoom: 10,
        layout: { 'text-field': ['format', ['get', 'name'], {}, ['match', ['get', 'sky'], '', '', 'Sun/Cloud', '\nSun', ['concat', '\n', ['get', 'sky']]],
          { 'font-scale': 1.25, 'text-color': ['match', ['get', 'sky'], ['Clear', 'Sun/Cloud'], '#ffe04a', 'Stormy', '#a9c4ff', '#fff'] },
          ['case', ['==', ['get', 'sky'], 'Sun/Cloud'], '/Cloud', ''], { 'font-scale': 1.25, 'text-color': '#fff' }],
        'text-font': FONT, 'text-size': 13.5, 'text-line-height': 1.1, 'text-allow-overlap': true,
        // names sit beside their zones, so that the danger colors show when you are zoomed far out
        'text-justify': 'auto', 'text-anchor': ['match', ['get', 'id'], ['turnagain', 'summit', 'seward'], 'left', 'bottom'],
        'text-offset': ['match', ['get', 'id'], 'turnagain', ['literal', [2.4, -0.2]], 'summit', ['literal', [2, 0.9]], 'seward', ['literal', [1.8, 1.3]], 'front', ['literal', [0, -1.3]], 'hatcher', ['literal', [0, -0.7]], ['literal', [0, -1.2]]], 'text-ignore-placement': false, 'text-padding': 6 }, paint: { ...HALO, 'text-color': '#8fd3ff', 'text-halo-width': 2.4 } },
      { id: 'diy-dot', type: 'circle', source: 'diy', filter: ['has', 'label'], paint: { 'circle-radius': zoom(6, 5, 11, 7), 'circle-color': ['get', 'color'], 'circle-stroke-color': ['case', ['==', ['get', 'color'], '#231F20'], '#fff', '#0b1016'], 'circle-stroke-width': 2 } },
      text('peak-name', 'places', kind('peak'), zoom(11, 11, 14, 13), HALO, { 'icon-image': 'peak', 'text-anchor': 'top', 'text-offset': [0, 0.5] }, { minzoom: DETAIL })
    ]
  };
  style.layers = style.layers.flatMap((l) => (['dem', 'contours', 'slope'].includes(l.source) ? [l, { ...l, id: `${l.id}-bc`, source: `${l.source}-bc` }] : [l]));
  return style;
}

/** The share card's map: the style on screen without weather, danger, warnings and, unless asked for, names. */
export function cardStyle(base, { ground, trees, coords, names }) {
  const drop = new Set(['zones', 'flags', 'kept', 'areas', 'diy', 'wind']), list = (features) => ({ type: 'FeatureCollection', features: features.flat() });
  const named = ['creek-name', 'lake-name', 'trail-name', 'road-name', 'highway-name', 'land-name', 'town-name', 'pass-name', 'peak-name'];
  const sources = Object.fromEntries(Object.entries(base.sources).filter(([id, s]) => s.type !== 'canvas' && !drop.has(id)));
  for (const k of ['roads', 'water', 'places']) sources[k] = { type: 'geojson', data: list(ground.map((g) => g[k].features ?? g[k])) };
  sources.route = { type: 'geojson', data: { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } } };
  trees.forEach((t, i) => { sources[`forest-${i}`] = { type: 'canvas', animate: false, ...t }; });
  const paint = { bg: { 'background-color': GROUND.gray[0] }, relief: { 'hillshade-highlight-color': GROUND.gray[1] }, 'relief-bc': { 'hillshade-highlight-color': GROUND.gray[1] }, 'route-case': { 'line-width': 13 }, 'route-edge': { 'line-width': 9.5 }, route: { 'line-width': 6.5 } };
  const layers = base.layers.filter((l) => (!l.source || sources[l.source]) && !l.id.startsWith('forest-') && (l.type !== 'symbol' || (names && named.includes(l.id))))
    .map((l) => ({ ...l, paint: { ...l.paint, ...paint[l.id] }, layout: { ...l.layout, visibility: 'visible' } }));
  layers.splice(layers.findIndex((l) => l.id === 'water'), 0, ...trees.map((_, i) => ({ id: `forest-${i}`, type: 'raster', source: `forest-${i}`, minzoom: DETAIL - 0.5, paint: { 'raster-fade-duration': 0 } })));
  return { ...base, sources, layers };
}

/** Small thin-line symbols drawn at double size for sharp screens. */
export function addSymbols(map) {
  const make = (id, draw) => {
    const c = document.createElement('canvas'), s = 44;
    c.width = c.height = s;
    const x = c.getContext('2d');
    x.lineWidth = 3; x.lineJoin = 'round'; x.textAlign = 'center'; x.textBaseline = 'middle';
    draw(x, s);
    map.addImage(id, x.getImageData(0, 0, s, s), { pixelRatio: 2 });
  };
  const box = (x, s, label, size) => {
    x.fillStyle = '#0b1016'; x.strokeStyle = '#fff';
    x.beginPath(); x.roundRect(3, 3, s - 6, s - 6, 9); x.fill(); x.stroke();
    x.fillStyle = '#fff'; x.font = `600 ${size}px Roboto, Inter, sans-serif`; x.fillText(label, s / 2, s / 2 + 2);
  };
  make('parking', (x, s) => box(x, s, 'P', 27));
  make('toilets', (x, s) => box(x, s, 'WC', 19));
  make('camp', (x, s) => { box(x, s, '', 1); x.beginPath(); x.moveTo(11, 32); x.lineTo(22, 12); x.lineTo(33, 32); x.closePath(); x.stroke(); });
  make('view', (x, s) => { box(x, s, '', 1); x.beginPath(); x.ellipse(22, 22, 12, 7, 0, 0, 7); x.stroke(); x.beginPath(); x.arc(22, 22, 2.5, 0, 7); x.stroke(); });
  make('wind', (x) => { x.lineCap = 'round'; for (const [c, w] of [['#0b1016', 8], ['#fff', 3.5]]) { x.strokeStyle = c; x.lineWidth = w; x.beginPath(); x.moveTo(22, 38); x.lineTo(22, 7); x.moveTo(13, 16); x.lineTo(22, 7); x.lineTo(31, 16); x.stroke(); } });
  make('peak', (x) => { x.beginPath(); x.moveTo(22, 14); x.lineTo(31, 30); x.lineTo(13, 30); x.closePath(); x.fillStyle = '#fff'; x.strokeStyle = '#0b1016'; x.stroke(); x.fill(); });
}

export function fillLegend(el) {
  for (const c of SLOPE_CLASSES) {
    const s = document.createElement('span'), i = document.createElement('i');
    i.style.background = `rgb(${c.color})`;
    s.append(i, c.label === '27' ? '27°' : c.label);
    el.append(s);
  }
}
