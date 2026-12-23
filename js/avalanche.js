// Avalanche danger for Turnagain from the public avalanche.org map-layer feed.
// Format: https://github.com/NationalAvalancheCenter/Avalanche.org-Public-API-Docs
const API = 'https://api.avalanche.org/v2/public/products/map-layer';
const HERE = [-149.198, 60.797]; // Turnagain Pass
export const CENTER_URL = 'https://www.cnfaic.org/';
export const LEVELS = ['No rating', 'Low', 'Moderate', 'Considerable', 'High', 'Extreme'];
const COLORS = ['#8A97A4', '#50B848', '#FFF200', '#F7941E', '#ED1C24', '#231F20'];

function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function contains(geom, p) {
  const polys = geom?.type === 'Polygon' ? [geom.coordinates] : geom?.type === 'MultiPolygon' ? geom.coordinates : [];
  return polys.some((r) => inRing(p, r[0]) && !r.slice(1).some((hole) => inRing(p, hole)));
}

/** The zone that contains Turnagain Pass, or failing that one named Turnagain. */
export function pickZone(fc) {
  const f = fc?.features ?? [];
  return f.find((z) => contains(z.geometry, HERE)) ?? f.find((z) => /turnagain/i.test(z.properties?.name ?? ''));
}

// The feed's dates carry no time zone and the docs do not name one. Reading them as UTC
// is the cautious choice for Alaska: if they are really local, we expire early, not late.
const date = (s) => {
  if (!s) return null;
  const d = new Date(/(Z|[+-]\d\d:?\d\d)$/.test(s) ? s : s + 'Z');
  return isNaN(d) ? null : d;
};

export function readZone(f, now = Date.now()) {
  const p = f.properties, level = Number.isInteger(p.danger_level) && p.danger_level >= 1 && p.danger_level <= 5 ? p.danger_level : 0;
  const issued = date(p.start_date), expires = date(p.end_date);
  // A rating is current only when the feed proves it: a rating with no expiry is not trusted.
  const current = level > 0 && !!expires && +expires > now && !(issued && +issued > now + 864e5);
  return {
    name: p.name, level, label: LEVELS[level], color: COLORS[level], advice: p.travel_advice || '',
    link: /^https?:\/\//.test(p.link ?? '') ? p.link : CENTER_URL,
    issued, expires, current, warning: !!p.warning?.product
  };
}

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!res.ok) throw new Error(`avalanche.org answered ${res.status}`);
  return res.json();
}

export async function loadDanger() {
  for (const url of [`${API}/CNFAIC`, API]) { // centre feed first, then the national one
    try {
      const zone = pickZone(await getJson(url));
      if (zone) return { ...readZone(zone), sample: false };
    } catch (e) { console.warn('Avalanche feed:', e); }
  }
  return { ...readZone(pickZone(await getJson('data/sample-avalanche.json'))), sample: true };
}
