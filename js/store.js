// Saved answers from the free feeds, so that opening the app again does not use up their limits.
const NAME = 'feeds-v1';
// Earlier versions kept weather in localStorage and never cleared it. Once full, nothing new could be saved.
try { for (const k of Object.keys(localStorage)) if (/^(wx\d*|sky|pt-|diy-(nrcs|model))/.test(k)) localStorage.removeItem(k); } catch { /* storage off */ }
const open = async () => { try { return await caches.open(NAME); } catch { return null; } }; // off in private tabs and on plain http

/** Keeps `json` under `key` with the time, and gives it back as {json, at}, or null. */
const place = (key) => new URL(`saved/${key}`, location.href).href;
export const keep = async (key, json) => (await open())?.put(place(key), new Response(JSON.stringify(json), { headers: { 'x-at': String(Date.now()) } })).catch(() => {});
export async function saved(key) {
  try { const r = await (await open())?.match(place(key)); return r ? { json: await r.json(), at: +r.headers.get('x-at') } : null; } catch { return null; }
}

/** JSON from `url`, reused for `minutes`. If the feed then fails, a copy up to `stale` minutes old stands in.
 *  `pack` cuts a large answer down to what is needed before it is saved. */
export async function cached(key, url, minutes, stale = minutes, pack = (j) => j) {
  const store = await open(), id = new URL(`saved/${key}`, location.href).href, old = await store?.match(id).catch(() => null), age = old ? (Date.now() - +old.headers.get('x-at')) / 6e4 : Infinity, same = old?.headers.get('x-for') === url.replace(/(begin|end)Date=[^&]*/g, '');
  const read = async () => old.json();
  if (same && age < minutes) try { return await read(); } catch { /* damaged: fetch again */ }
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw Object.assign(new Error(`${new URL(url).host} answered ${res.status}`), { status: res.status });
    const json = pack(await res.json()), text = JSON.stringify(json);
    await store?.put(id, new Response(text, { headers: { 'x-at': String(Date.now()), 'x-for': url.replace(/(begin|end)Date=[^&]*/g, '') } })).catch(() => {});
    return json;
  } catch (e) {
    if (same && age < stale) try { return await read(); } catch { /* no usable copy */ }
    throw e;
  }
}
