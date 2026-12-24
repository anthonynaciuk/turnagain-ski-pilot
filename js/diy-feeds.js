// Turns the other two station feeds into the shape the NRCS snow survey uses: hourly lists per sensor, on Alaska
// standard time. TOBS °F, WSPDV and WSPDX mph (strongest wind and gust of the hour), PREC inches, always rising.
const HOUR = 36e5, label = (t) => new Date(t - 9 * HOUR).toISOString().slice(0, 16).replace('T', ' ');
const up = (map, t, v) => { if (v !== null && !(map.get(t) > v)) map.set(t, v); };
const num = (x) => (x === null || x === undefined || x === '' || !isFinite(x) ? null : +x);
const row = (id, lists) => ({ stationTriplet: id, data: Object.entries(lists).map(([elementCode, m]) => ({ stationElement: { elementCode }, values: [...m].sort((a, b) => a[0] - b[0]).map(([t, value]) => ({ date: label(t), value: Math.round(value * 100) / 100 })) })) });

/** USGS: readings every 15 minutes. Each hour keeps what was measured in the hour that ends then. */
export function fromUsgs(id, json) {
  const lists = { TOBS: new Map(), WSPDV: new Map(), WSPDX: new Map(), PREC: new Map() }, code = { '00021': 'TOBS', '00035': 'WSPDV', 61728: 'WSPDX', 72192: 'PREC' };
  for (const { properties: p } of json.features.toSorted((a, b) => Date.parse(a.properties.time) - Date.parse(b.properties.time))) {
    const k = code[p.parameter_code], v = num(p.value), t = Math.ceil(Date.parse(p.time) / HOUR) * HOUR;
    if (!k || v === null) continue;
    if (k === 'WSPDV' || k === 'WSPDX') up(lists[k], t, v); else lists[k].set(t, v);
  }
  // the gauge wanders a little: only a new high counts, and emptying it (a big drop) starts again
  let high = null, sum = 0;
  for (const [t, v] of lists.PREC) { if (high === null || v < high - 2) high = v; if (v > high) { sum += v - high; high = v; } lists.PREC.set(t, sum); }
  return row(id, lists);
}

/** National Weather Service: airport and road stations. `gauge`: does it measure rain and snow water? */
export function fromNws(id, json, gauge) {
  const lists = { TOBS: new Map(), WSPDV: new Map(), WSPDX: new Map() }, wet = new Map(), val = (x) => (!x || x.qualityControl === 'X' ? null : num(x.value));
  for (const { properties: p } of json.features.toSorted((a, b) => Date.parse(a.properties.timestamp) - Date.parse(b.properties.timestamp))) {
    const at = Date.parse(p.timestamp), t = Math.ceil(at / HOUR) * HOUR, temp = val(p.temperature), wind = val(p.windSpeed), gust = val(p.windGust);
    if (temp !== null) lists.TOBS.set(t, temp * 1.8 + 32);
    if (wind !== null) up(lists.WSPDV, t, wind / 1.609344);
    if (wind !== null || gust !== null) up(lists.WSPDX, t, Math.max(wind ?? 0, gust ?? 0) / 1.609344); // a gust is only sent when it is gusty
    // the gauge counts up from 53 minutes past each hour, so the most reported in that stretch is the hour's total
    if (gauge) up(wet, Math.ceil((at - 53 * 6e4) / HOUR) * HOUR, (val(p.precipitationLastHour) ?? 0) / 25.4);
  }
  if (gauge) { let sum = 0; lists.PREC = new Map([...wet].sort((a, b) => a[0] - b[0]).map(([t, v]) => [t + HOUR, (sum += v)])); }
  return row(id, lists);
}
