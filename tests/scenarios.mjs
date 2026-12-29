// Browser checks at phone size. Needs `npm start`. node tests/scenarios.mjs <out dir> [name ...]
// Avalanche and weather answers are mocked in the real feeds' format, except in "areas" (live avalanche feed).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] ?? '.', only = process.argv.slice(3), base = process.env.BASE ?? 'http://localhost:8080/';
const proxy = process.env.HTTPS_PROXY && { server: process.env.HTTPS_PROXY, bypass: 'localhost' };
const browser = await chromium.launch({ proxy, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const iso = (h) => new Date(Date.now() + h * 36e5).toISOString().slice(0, 19), cors = { 'access-control-allow-origin': '*' };
const forecast = JSON.parse(readFileSync(new URL('./fixtures/product-187829.json', import.meta.url)));

async function open({ endsIn = 20, ack = true, intro = false, storm = false, wait = null, liveDanger = false, fail = false, diy = false, home = false, site = base } = {}) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: +(process.env.DSF ?? 1), hasTouch: true, isMobile: true })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (process.env.LOG) console.log('>', m.text().slice(0, 300)); if (/^(Map:|Base map|Forest|Line data)/.test(m.text())) page.errors.push(m.text()); });
  if (ack) await page.addInitScript(() => localStorage.setItem('safety-ack-v1', '[true,true,true]'));
  if (diy !== null) await page.addInitScript((v) => { if (!sessionStorage.getItem('seen')) { sessionStorage.setItem('seen', '1'); localStorage.setItem('diy-v1', v); } }, diy ? '1' : '0'); // null: as on a new phone
  if (!intro) await page.addInitScript(() => localStorage.setItem('intro-v1', '1'));
  if (!liveDanger) await page.route('https://api.avalanche.org/**', (r) => {
    if (fail) return r.abort();
    const u = r.request().url(), p = { ...forecast, published_time: iso(-4) + 'Z', expires_time: iso(endsIn) + 'Z' };
    r.fulfill({ headers: cors, json: u.includes('map-layer') ? { type: 'FeatureCollection', features: [{ type: 'Feature', id: 2815, geometry: null,
      properties: { name: 'Turnagain Pass and Girdwood', center_id: 'CNFAIC', center: 'Chugach', danger_level: 4, link: 'https://www.cnfaic.org/', start_date: iso(-4), end_date: iso(endsIn), warning: { product: null } } }] } : u.includes('/product/') ? p : [p] });
  });
  await page.route('https://api.open-meteo.com/**', (r) => {
    if (fail) return r.abort();
    const q = new URL(r.request().url()).searchParams, n = q.get('latitude').split(',').length, models = q.get('models')?.split(','), past = +(q.get('past_days') ?? 0), hours = 144 + past * 24;
    const t0 = Math.floor((Date.now() - 9 * 36e5) / 864e5) * 86400 + 9 * 3600 - past * 86400, time = Array.from({ length: hours }, (_, i) => t0 + i * 3600);
    const lats = q.get('latitude').split(',').map(Number), lons = q.get('longitude').split(',').map(Number);
    const sky = (la, lo) => { // a storm in the west that has cleared Valdez by day four
      const west = Math.max(0, Math.min(1, (-146.6 - lo) / 1.4)), wet = la < 61.3 ? 0.06 * west : 0, k0 = 72 + past * 24;
      const lumps = 30 * Math.sin(lo * 4.1 + la * 2) * Math.cos(la * 5.3 - lo), late = Math.max(0, Math.min(100, 85 * west + 12 + lumps)), snow = Math.max(0, wet * (0.75 + lumps / 40));
      return { snowfall: time.map(() => Math.max(0, (24 * Math.exp(-((lo + 148.6) ** 2) / 1.2 - ((la - 60.9) ** 2) / 0.35) + 3 * Math.sin(lo * 2.2) * Math.cos(la * 3)) / 24)), cloud_cover: time.map((_, k) => (k < k0 ? 90 : late)), precipitation: time.map((_, k) => (k < k0 ? 0 : snow)) };
    };
    const value = { precipitation: 0, cloud_cover: 40, snowfall: 0.1, temperature_2m: 20, wind_speed_10m: 15, wind_gusts_10m: 30, wind_direction_10m: 90, wind_speed_850hPa: 28 };
    const hourly = { time };
    for (const v of q.get('hourly').split(',')) for (const [k, m] of (models ?? ['']).entries()) hourly[models ? `${v}_${m}` : v] = time.map((_, i) => (m.startsWith('ncep') && i > 70 ? null : value[v] * (1 + k * 0.3)));
    r.fulfill({ headers: cors, json: n > 1 ? lats.map((la, i) => ({ elevation: 400, hourly: storm ? { ...hourly, ...sky(la, lons[i]) } : hourly })) : { elevation: 400, hourly } });
  });
  await page.goto(site + '?test');
  if (wait) await page.waitForFunction(wait); // the first intro card, before its button unlocks
  await page.waitForSelector('#hour:not([disabled])');
  if (!home) await page.evaluate(() => { const e = document.querySelector('#region'); e.value = 'turnagain'; e.dispatchEvent(new Event('change')); }); // most checks start at the pass
  return page;
}
const shot = (page, name) => page.screenshot({ path: `${out}/s-${name}.png` });
const settle = async (page) => { await page.waitForTimeout(800); await page.waitForFunction(() => window.__map.loaded() && window.__map.areTilesLoaded(), null, { timeout: 25000 }).catch(() => console.log('map still loading')); };
/** Sets a start up close, zooms out to see 15 miles, then sets the end: as you would on a phone. */
async function longRoute(page, name, from, to) {
  const fit = (x, zoom) => page.evaluate(([c, z]) => window.__map.jumpTo({ center: c, zoom: z }), [x, zoom]);
  const tap = async (x) => { const p = await page.evaluate((q) => window.__map.project(q), x); await page.touchscreen.tap(p.x, p.y); await page.waitForTimeout(450); };
  await fit(from, 11); await tap(from);
  await fit([(from[0] + to[0]) / 2, (from[1] + to[1]) / 2], 9); await tap(to);
  return result(page, name);
}
async function route(page, name, from, to) {
  await page.evaluate(([a, b]) => window.__map.fitBounds([[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])]], { padding: { top: 190, bottom: 60, left: 60, right: 90 }, duration: 0 }), [from, to]);
  for (const q of [from, to]) {
    const p = await page.evaluate((x) => window.__map.project(x), q);
    await page.touchscreen.tap(p.x, p.y);
    await page.waitForTimeout(450);
  }
  return result(page, name);
}
async function result(page, name) {
  await page.waitForFunction(() => /ft up|No track|Could not|Points/.test(document.querySelector('#r-title').textContent), null, { timeout: 30000 });
  const txt = await page.evaluate(() => ['r-title', 'r-text'].map((k) => document.getElementById(k).textContent).join(' ')), warn = await page.textContent('#r-warn');
  console.log(`${name}: ${txt} | ${warn}`);
  assert.match(txt, /ft up/);
  return { txt, warn };
}
const sheet = (page) => page.$eval('#sheet', (e) => e.innerText);

const scenarios = {
  async saved() { // save a line and a place, change limits, reopen, show it again, remove
    const p = await open(), note = () => p.textContent('#saved-note'), body = () => p.textContent('#s-body');
    const done = () => p.waitForFunction(() => document.querySelector('.saved .box') && !/Checking/.test(document.querySelector('#s-body').textContent), null, { timeout: 20000 });
    const states = () => p.$$eval('.saved:first-of-type .box', (b) => b.map((x) => /day-(\w+)/.exec(x.className)?.[1]).filter(Boolean).join());
    assert.equal(await p.isHidden('#saved-note'), true);
    await route(p, 'tincan', [-149.1988, 60.7957], [-149.1424, 60.782]); const title = await p.textContent('#r-title');
    await p.click('#save'); await done(); await shot(p, 'saved');
    assert.match(await states(), /^(no,)?(no|weather)(,weather){3,4}$/); assert.match(await body(), /Weather only: no official danger rating this far ahead/);
    if (/^no/.test(await states())) assert.match(await body(), /Official danger, Turnagain Pass and Girdwood: High/i);
    await p.selectOption('[data-limit=wind]', '25'); await p.waitForFunction(() => /no,no,no,no/.test([...document.querySelectorAll('.saved .box')].map((x) => /day-(\w+)/.exec(x.className)?.[1]).filter(Boolean).join()), null, { timeout: 15000 });
    assert.match(await body(), /Gusts to 30 mph/); await p.selectOption('[data-limit=wind]', '30');
    await p.fill('.saved input', 'My Tincan'); await p.press('.saved input', 'Enter'); await done(); await p.click('#s-close');
    await p.reload(); await p.waitForSelector('#hour:not([disabled])'); await p.waitForFunction(() => /^My Tincan: weather looks supportive .* no official rating/.test(document.querySelector('#saved-note').textContent), null, { timeout: 20000 });
    await settle(p); await shot(p, 'saved-note'); await p.click('#saved-note'); await done(); await p.click('.saved .pair button:first-child');
    await p.waitForFunction(() => /ft up/.test(document.querySelector('#r-title').textContent), null, { timeout: 30000 }); assert.equal(await p.textContent('#r-title'), title); assert.equal(await p.isHidden('#saved-note'), true);
    await p.click('#clear'); assert.equal(await p.isVisible('#saved-note'), true); assert.equal(await p.isHidden('#save'), true, 'nothing to save after Clear');
    await p.evaluate(() => window.__map.jumpTo({ center: [-149.2549, 61.7824], zoom: 13 })); await settle(p);
    const k = await p.evaluate(() => window.__map.project([-149.2549, 61.7824])); await p.touchscreen.tap(k.x, k.y); await p.waitForTimeout(400);
    assert.equal(await p.textContent('#save'), 'Save this place'); await p.click('#save'); await p.waitForFunction(() => document.querySelectorAll('.saved').length === 2);
    assert.equal(await p.inputValue('.saved:nth-of-type(2) input'), 'Marmot Peak');
    const drop = '.saved .pair button:last-child'; await p.click(drop); assert.equal(await p.locator('.saved').count(), 2, 'one tap does not remove'); await p.click(drop); await p.waitForFunction(() => document.querySelectorAll('.saved').length === 1);
    await p.click('#s-close'); await p.click('#clear');
    await p.route('https://api.open-meteo.com/**', (r) => r.abort()); await p.evaluate(() => caches.delete('feeds-v1')); await p.reload(); await p.waitForFunction(() => /could not be checked/.test(document.querySelector('#saved-note').textContent), null, { timeout: 30000 });
    return p;
  },
  async nosignal() { // save an area, turn the network and the web server off, and open the app again
    const types = { html: 'text/html', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', json: 'application/json', webp: 'image/webp' };
    const server = createServer(async (q, a) => { const f = decodeURIComponent(new URL(q.url, 'http://x').pathname).replace(/\/$/, '/index.html');
      try { const b = await readFile(new URL(`..${f}`, import.meta.url)); a.writeHead(200, { 'content-type': types[f.split('.').pop()] ?? 'text/plain' }); a.end(b); } catch { a.writeHead(404); a.end(); } });
    await new Promise((ok) => server.listen(0, ok));
    const site = `http://localhost:${server.address().port}/`, p = await open({ site }), ctx = p.context(), text = (q) => p.textContent(q);
    const from = [-149.1988, 60.7957], to = [-149.1424, 60.782];
    try {
      assert.equal(await p.evaluate(() => navigator.serviceWorker.getRegistrations().then((r) => r.length)), 0, 'nothing installed until an area is saved');
      const online = (await route(p, 'online', from, to)).txt; await p.click('#clear');
      await p.click('#b-offline'); await p.waitForSelector('#off-save'); const t0 = Date.now(); await p.click('#off-save');
      await p.waitForFunction(() => /Map saved/.test(document.querySelector('#s-body').textContent), null, { timeout: 150000 }); await shot(p, 'offline-maps');
      const real = await p.evaluate(async () => { const o = {}; for (const n of ['maps-v1', 'shell-v1', 'feeds-v1']) { let b = 0, k = 0; const c = await caches.open(n); for (const q of await c.keys()) { b += (await (await c.match(q)).blob()).size; k++; } o[n] = [k, +(b / 1e6).toFixed(1)]; } return o; });
      console.log('saved in', ((Date.now() - t0) / 1000).toFixed(0), 's; files, MB:', JSON.stringify(real), (await text('.saved.area')).trim()); assert.equal(+/· (\d+) MB/.exec(await text('.saved.area'))[1], Math.round(real['maps-v1'][1]), 'the size shown is the size kept'); await p.click('#s-close');

      await ctx.setOffline(true); server.closeAllConnections(); await new Promise((ok) => server.close(ok));
      await p.unroute('https://api.avalanche.org/**'); await p.unroute('https://api.open-meteo.com/**');
      await p.evaluate(async () => { const c = await caches.open('feeds-v1'); for (const q of await c.keys()) { const r = await c.match(q), h = new Headers(r.headers); h.set('x-at', String(Date.now() - 3 * 36e5)); await c.put(q, new Response(await r.blob(), { headers: h })); } }); // as if saved three hours ago
      await p.goto(site + '?test'); await p.waitForSelector('#hour:not([disabled])', { timeout: 40000 });
      assert.equal(await p.evaluate(() => fetch('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/9/40/40.png').then(() => 'online', () => 'off')), 'off', 'the network really is off');
      await p.evaluate(() => { const e = document.querySelector('#region'); e.value = 'turnagain'; e.dispatchEvent(new Event('change')); }); await settle(p);
      await p.waitForFunction(() => /High/.test(document.querySelector('#danger').textContent), null, { timeout: 20000 });
      assert.match(await text('#danger'), /saved/i, 'the danger rating says it is a saved copy'); assert.match(await text('#wx'), /forecast saved/); assert.doesNotMatch(await text('#wx'), /SAMPLE/);
      const off = (await route(p, 'no signal', from, to)).txt; await shot(p, 'nosignal'); assert.equal(off, online, 'the same line as online');
      await p.click('#b-share'); await p.waitForFunction(() => !document.querySelector('#s-body .pair button').disabled, null, { timeout: 45000 }); assert.equal(await p.textContent('#s-body [role=status]'), '', 'the card has no gaps'); await shot(p, 'nosignal-share'); await p.click('#s-close');
      await p.click('#b-check'); await p.waitForTimeout(1500); assert.match(await sheet(p), /Saved copy from/); await shot(p, 'nosignal-check'); await p.click('#s-close');
      await p.click('#clear'); await p.click('#danger'); await p.waitForTimeout(800); assert.match(await sheet(p), /Saved copy from/); await p.click('#s-close');
      await p.evaluate(() => window.__map.jumpTo({ center: [-149.17, 60.785], zoom: 14.5 })); await settle(p); await shot(p, 'nosignal-close');
      const [k14] = await p.evaluate(async () => { const r = await fetch('https://s3.amazonaws.com/elevation-tiles-prod/terrarium/14/1404/4709.png').catch(() => null); return [r?.ok ?? null]; }); console.log('zoom 14 stand-in outside saved ground:', k14);
      const edge = await p.evaluate(() => { window.__map.jumpTo({ center: [-149.17, 60.785], zoom: 10.2 }); return JSON.parse(localStorage.getItem('offline-v1'))[0].box; }); await settle(p); await shot(p, 'nosignal-edge'); assert.equal(edge.length, 4);
      const drop = '.saved.area .pair button:last-child'; await p.click('#b-offline'); await p.waitForSelector(drop); await p.click(drop); await p.click(drop); await p.waitForFunction(() => !document.querySelector('.saved.area'));
      assert.deepEqual(await p.evaluate(async () => [await caches.has('maps-v1'), await caches.has('shell-v1'), (await navigator.serviceWorker.getRegistrations()).length]), [false, false, 0], 'removing the last area clears everything');
    } finally { server.closeAllConnections(); server.close(); }
    p.errors.length = 0; // files outside the saved area fail to load, as expected
    return p;
  },
  async ahead() { // predictions in the centers' zones at +24 and +48 h: real outlines and ratings, made-up weather
    const p = await open({ liveDanger: true, diy: true, home: true }), text = (q) => p.textContent(q);
    const zones = () => p.evaluate(() => Object.fromEntries(window.__map.querySourceFeatures('zones').map((f) => [f.properties.id, `${f.properties.level}${f.properties.own ? ' DIY' : ''}`])));
    const go = async (h) => { await p.click(`#jump [data-h="${h}"]`); await settle(p); return zones(); };
    await p.waitForFunction(() => window.__map.getSource('zones') && window.__map.querySourceFeatures('zones').length > 0, null, { timeout: 30000 }); await p.waitForTimeout(2500);
    const now = await go(0); await shot(p, 'ahead-0'); assert.ok(Object.values(now).every((v) => !/DIY/.test(v)), 'now is only ever official');
    const day = await go(24); await shot(p, 'ahead-24'); const two = await go(48); await shot(p, 'ahead-48'); console.log('now', JSON.stringify(now), '+24', JSON.stringify(day), '+48', JSON.stringify(two));
    assert.equal(Object.keys(two).length, 8); assert.ok(Object.values(two).every((v) => /^[1-5]/.test(v)), 'every zone has a danger two days out');
    assert.equal(await p.getAttribute('#jump [data-h="48"]', 'aria-pressed'), 'true');
    for (const k of ['cloud', 'snow', 'wind']) { await p.click(`[data-wx=${k}]`); await settle(p); await shot(p, `ahead-${k}`); assert.deepEqual(await zones(), two); } await p.click('[data-wx=wind]');
    await p.evaluate(() => { const e = document.querySelector('#hour'); e.value = e.max; e.dispatchEvent(new Event('input')); }); await settle(p); assert.ok(Object.values(await zones()).every((v) => v === '0'), 'nothing past the second day');
    await go(48); await p.selectOption('#region', 'seward'); await p.waitForFunction(() => /^DIY prediction: /.test(document.querySelector('#danger').textContent), null, { timeout: 20000 }); await settle(p); await shot(p, 'ahead-pill');
    await p.click('#danger'); await p.waitForTimeout(300); const s = await sheet(p); assert.match(s, /DIY prediction, not a forecast/); assert.match(s, /weak layers/); assert.match(s, /LOOKING AHEAD/i); await shot(p, 'ahead-sheet'); await p.click('#s-close');
    await route(p, 'seward', [-149.4, 60.18], [-149.42, 60.2]); await p.click('#b-check'); assert.match(await sheet(p), /No danger rating|No rating for this time/i); assert.match(await sheet(p), /DIY prediction, not a forecast/); await p.click('#s-close'); await p.click('#clear');
    await p.click('#jump [data-h="0"]'); assert.doesNotMatch(await text('#danger'), /DIY/);
    return p;
  },
  async plus() { // the + in the middle of the map reads the layer that is on; snow in the owner's colors
    const p = await open({ storm: true, liveDanger: true, diy: true, home: true }), label = () => p.textContent('#plus span'), seen = () => p.isVisible('#plus b');
    const dot = () => p.evaluate(async () => { const m = window.__map, c = document.createElement('canvas'), g = c.getContext('2d'); await new Promise((ok) => { m.once('render', () => { c.width = m.getCanvas().width; c.height = m.getCanvas().height; g.drawImage(m.getCanvas(), 0, 0); ok(); }); m.triggerRepaint(); }); return [...g.getImageData(c.width / 2 - 14, c.height / 2 - 14, 1, 1).data].slice(0, 3); });
    assert.equal(await seen(), false, 'no layer, no +');
    assert.equal(await p.getAttribute('#b-cams', 'href'), 'https://511.alaska.gov/'); assert.equal(await p.getAttribute('#b-cams', 'target'), '_blank');
    for (const width of [390, 360]) { await p.setViewportSize({ width, height: 844 }); const tall = await p.$eval('.fine', (e) => e.getBoundingClientRect().height), last = await p.locator('#b-intro').boundingBox(), cams = await p.locator('#b-cams').boundingBox(); console.log(width, 'px wide, bottom row', Math.round(tall), 'px'); assert.ok(last.x + last.width <= width - 12); if (width === 390) assert.ok(Math.abs(last.y - cams.y) < 3 && tall < 48, 'still two lines'); await shot(p, `cams-${width}`); } await p.setViewportSize({ width: 390, height: 844 });
    const mid = await p.evaluate(() => { const a = document.querySelector('#map').getBoundingClientRect(); return [a.left + a.width / 2, a.top + a.height / 2]; });
    await p.click('[data-wx=snow]'); await settle(p); assert.equal(await seen(), true); assert.equal(await p.getAttribute('#t-slope', 'aria-pressed'), 'false');
    const b = await p.locator('#plus b').boundingBox(), box = await p.locator('#map').boundingBox(); assert.ok(Math.abs(b.x + b.width / 2 - box.x - box.width / 2) < 2 && Math.abs(b.y + b.height / 2 - box.y - box.height / 2) < 3, 'exactly in the middle'); assert.ok(mid);
    const got = {}; for (const [lon, lat] of [[-148.6, 60.9], [-148.0, 61.0], [-147.6, 60.8], [-147.2, 60.9], [-146.9, 61.2], [-145.4, 61.8]]) { await p.evaluate((c) => window.__map.jumpTo({ center: c, zoom: 7.2 }), [lon, lat]); await settle(p); got[await label()] = await dot(); }
    console.log(JSON.stringify(got)); await p.evaluate(() => window.__map.jumpTo({ center: [-148.0, 60.9], zoom: 6.4 })); await settle(p); await shot(p, 'plus-snow');
    const far = await label(); await p.evaluate(() => window.__map.panBy([60, 0], { duration: 0 })); assert.notEqual(await label(), far, 'follows the map'); 
    await p.click('[data-wx=wind]'); await settle(p); assert.match(await label(), /^[NESW]{1,2} \d+ mph, gusts \d+$/); await shot(p, 'plus-wind');
    await p.click('[data-wx=cloud]'); await settle(p); const before = await label(); assert.match(before, /^\d+% cloud$/); await shot(p, 'plus-cloud');
    await p.click('#days span:nth-child(5)'); assert.notEqual(await label(), before, 'follows the time');
    await p.click('[data-wx=cloud]'); assert.equal(await seen(), false);
    await p.selectOption('#region', 'turnagain'); await p.click('[data-wx=snow]'); await settle(p); assert.equal(await p.textContent('#danger'), 'No rating for this time'); assert.equal(await p.$$eval('#danger svg path', (e) => e.filter((x) => !['#1a222c', 'none', null].includes(x.getAttribute('fill'))).length), 0, 'no color without a rating'); await shot(p, 'plus-near'); assert.equal(await p.evaluate(() => window.__map.getLayoutProperty('slope', 'visibility')), 'none');
    await p.click('#t-slope'); assert.equal(await p.getAttribute('[data-wx=snow]', 'aria-pressed'), 'false'); assert.equal(await p.evaluate(() => window.__map.getLayoutProperty('slope', 'visibility')), 'visible');
    await p.selectOption('#region', 'diy-portage'); await p.waitForFunction(() => /^DIY: (?!load)/.test(document.querySelector('#danger').textContent), null, { timeout: 30000 }); await p.evaluate(() => { const e = document.querySelector('#hour'); e.value = e.min; e.dispatchEvent(new Event('input')); }); await p.click('#jump [data-h="0"]'); await p.click('#danger'); await p.waitForFunction(() => /noon each day/i.test(document.querySelector('#s-body').textContent), null, { timeout: 20000 });
    const days = await p.$$eval('#s-body h3', (h) => [...h.find((x) => /noon each day/i.test(x.textContent)).nextElementSibling.children].map((d) => d.firstElementChild.textContent)); console.log(days.join(' | ')); assert.equal(days.length, 3); await shot(p, 'plus-card'); await p.click('#s-close');
    await p.click('#days span:nth-child(5)'); await p.waitForFunction(() => /DIY: no rating/.test(document.querySelector('#danger').textContent)); await p.click('#danger'); await p.waitForTimeout(500); assert.match(await sheet(p), /stops two days after today/);
    return p;
  },
  async middle() { // a middle point sends the line up Lost Couloir, can be dragged, cancelled and removed
    const p = await open();
    const A = [-149.28111, 61.7937], B = [-149.30317, 61.79302], V = [-149.30102, 61.79479];
    await p.evaluate((b) => window.__map.jumpTo({ center: b, zoom: 13 }), B); await settle(p);
    const first = await route(p, 'direct', A, B);
    const miles = async () => parseFloat(await p.textContent('#r-title')), at = (q) => p.evaluate((x) => window.__map.project(x), q);
    const ready = () => p.waitForFunction(() => /ft up/.test(document.querySelector('#r-title').textContent) && !document.querySelector('#via').hidden, null, { timeout: 30000 });
    const from = await miles();
    await p.click('#via'); assert.match(await p.textContent('#r-title'), /Tap where/); await p.click('#via'); assert.equal(await miles(), from, 'cancel puts the card back');
    await p.click('#via'); const v = await at(V); await p.touchscreen.tap(v.x, v.y); await ready();
    const r = await result(p, 'through the couloir');
    assert.ok((await miles()) < from); assert.match(r.warn, /expect a boot pack/); assert.equal(await p.locator('.pin.via').count(), 1);
    const line = () => p.evaluate((q) => { const s = window.__map.getSource('route').serialize().data.geometry.coordinates; return Math.min(...s.map((c) => Math.hypot((c[0] - q[0]) * 52600, (c[1] - q[1]) * 111400))); }, V);
    assert.ok((await line()) < 25, `passes ${await line()} m from the point`); await shot(p, 'middle');
    const box = await p.locator('.pin.via').boundingBox(); await p.mouse.move(box.x + 7, box.y + 7); await p.mouse.down(); await p.mouse.move(box.x + 7, box.y - 45, { steps: 5 }); await p.mouse.up(); await p.waitForTimeout(300); await ready();
    assert.ok((await line()) > 40, 'follows the dragged point');
    await p.click('.pin.via'); await p.click('.drop'); await p.waitForTimeout(300); await ready(); assert.equal(await miles(), from); assert.equal(await p.locator('.pin').count(), 2);
    await p.click('#via'); await p.click('#clear'); assert.equal(await p.isVisible('#via'), false); assert.equal(await p.locator('.pin').count(), 0);
    return p;
  },
  async waypoints() { // three middle points: added, kept in order, saved, moved, removed one at a time
    const p = await open(), A = [-149.1988, 60.7957], B = [-149.1424, 60.782], V = [[-149.184, 60.796], [-149.168, 60.786], [-149.155, 60.789]];
    const title = () => p.textContent('#r-title'), text = () => p.textContent('#via');
    const ready = async () => { await p.waitForTimeout(300); await p.waitForFunction(() => /ft up/.test(document.querySelector('#r-title').textContent) && !document.querySelector('#via').hidden, null, { timeout: 30000 }); };
    const passes = (pts) => p.evaluate((pts) => { const c = window.__map.getSource('route').serialize().data.geometry.coordinates; return pts.map((q) => { const d = c.map((x) => Math.hypot((x[0] - q[0]) * 54400, (x[1] - q[1]) * 111400)), m = Math.min(...d); return [Math.round(m), d.indexOf(m)]; }); }, pts);
    const inOrder = async (pts) => { const got = await passes(pts); assert.ok(got.every(([d, i], k) => d < 30 && (!k || i > got[k - 1][1])), JSON.stringify(got)); };
    await route(p, 'plain', A, B); const plain = await title();
    for (const [i, v] of V.entries()) { const y0 = (await p.evaluate((x) => window.__map.project(x), v)).y; await p.click('#via'); await p.waitForTimeout(400); const q = await p.evaluate((x) => window.__map.project(x), v); console.log('the card moved the map by', Math.round(q.y - y0), 'px'); await p.touchscreen.tap(q.x, q.y); await ready(); await inOrder(V.slice(0, i + 1)); assert.equal(await p.locator('.pin.via').count(), i + 1); }
    assert.equal(await p.isDisabled('#via'), true); assert.match(await text(), /3\/3/); assert.match(await p.getAttribute('#via', 'aria-label'), /remove/); assert.equal((await p.$$eval('.pin.via', (e) => e.map((x) => x.textContent))).join(''), '123');
    const three = await title(); assert.notEqual(three, plain); await shot(p, 'way-three');
    await p.click('#b-check'); await p.waitForSelector('#sheet[open]'); await p.click('#s-close');
    await p.click('#save'); await p.waitForSelector('.saved'); await p.click('#s-close');
    const kept = await p.evaluate(() => Object.entries(localStorage).find(([, v]) => /"ends"/.test(v))); assert.equal(JSON.parse(kept[1])[0].vias.length, 3);
    await p.click('.pin.via >> nth=1'); assert.equal(await p.textContent('.drop'), 'Remove point 2'); await shot(p, 'way-drop'); await p.click('.drop'); await ready(); await inOrder([V[0], V[2]]); assert.equal((await p.$$eval('.pin.via', (e) => e.map((x) => x.textContent))).join(''), '12'); assert.match(await text(), /2\/3/);
    const again = async () => { if (await p.isVisible('#more')) await p.click('#more'); await p.click('#b-saved'); await p.waitForSelector('.saved'); await p.locator('.saved button', { hasText: /map/i }).first().click(); await ready(); };
    await again(); assert.equal(await title(), three, 'a saved line comes back whole'); await inOrder(V);
    await p.evaluate(([k, v]) => { const all = JSON.parse(v), { vias, ...old } = all[0]; localStorage.setItem(k, JSON.stringify([{ ...old, via: vias[0] }])); }, kept);
    await p.reload(); await p.waitForSelector('#hour:not([disabled])'); await again(); assert.equal(await p.locator('.pin.via').count(), 1, 'a line saved the old way still opens'); await inOrder([V[0]]);
    await p.click('#clear'); assert.equal(await p.locator('.pin').count(), 0); assert.equal(await p.locator('.maplibregl-popup').count(), 0);
    return p;
  },
  async share() { // the story card: size, privacy, name, the phone's share sheet, saving, and a saved line
    const p = await open({ storm: true, diy: true }), ok = () => p.waitForFunction(() => !document.querySelector('#s-body .pair button').disabled, null, { timeout: 45000 });
    await p.evaluate(() => { navigator.canShare = () => true; navigator.share = async (d) => { window.__shared = d.files[0]; window.__keys = Object.keys(d).join(); }; });
    const save = async (name) => { const [d] = await Promise.all([p.waitForEvent('download'), p.getByText('Save image', { exact: true }).click()]); await d.saveAs(`${out}/card-${name}.jpg`); return d.suggestedFilename(); };
    assert.equal(await p.isHidden('#b-share'), true); await p.click('[data-wx=snow]');
    await route(p, 'tincan', [-149.1988, 60.7957], [-149.1424, 60.782]);
    const before = await p.evaluate(() => [window.__map.getZoom(), window.__map.getCenter().lng].join()), t0 = Date.now(); await p.click('#b-share'); await ok(); console.log('card drawn in', ((Date.now() - t0) / 1000).toFixed(1), 's');
    assert.equal(await p.inputValue('#s-body input[type=text]'), '', 'no name is suggested'); assert.equal(await p.isChecked('#card-names'), false);
    await shot(p, 'share'); assert.equal(await save('plain'), 'ski-line.jpg');
    await p.fill('#s-body input[type=text]', 'Christmas lap with the crew'); await ok(); await p.click('#s-body .main'); await p.waitForFunction(() => window.__shared);
    const got = await p.evaluate(async () => { const f = window.__shared, b = await createImageBitmap(f); return { w: b.width, h: b.height, type: f.type, kb: Math.round(f.size / 1000), keys: window.__keys }; }); console.log(JSON.stringify(got));
    assert.deepEqual([got.w, got.h, got.type, got.keys], [1080, 1920, 'image/jpeg', 'files']); await save('named');
    await p.check('#card-names'); await p.waitForTimeout(200); await ok(); await save('places'); await p.uncheck('#card-names');
    const red = () => p.evaluate(() => { const d = document.querySelector('#card').getContext('2d').getImageData(0, 0, 1080, 1230).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i] === 255 && d[i + 1] === 31 && d[i + 2] === 20; return n; });
    await p.waitForTimeout(200); await ok(); assert.ok((await red()) > 5000, 'the line shows'); await p.check('#card-hide'); await p.waitForTimeout(200); await ok(); assert.equal(await red(), 0, 'no trace of the line'); await save('hidden'); await shot(p, 'share-hidden'); await p.uncheck('#card-hide'); await p.waitForTimeout(200); await ok();
    await p.click('#s-close'); assert.equal(await p.evaluate(() => [window.__map.getZoom(), window.__map.getCenter().lng].join()), before, 'the map on screen is untouched'); assert.equal(await p.locator('.maplibregl-canvas').count(), 1, 'the second map is gone');
    await p.click('#save'); await p.waitForSelector('.saved'); await p.getByText('Share', { exact: true }).last().click(); await p.waitForSelector('#card', { timeout: 30000 }); await ok(); assert.equal(await p.inputValue('#s-body input[type=text]'), '', 'the guessed name stays off');
    await p.click('#s-close'); await p.click('#more'); await p.click('#b-saved'); await p.fill('.saved input', 'My lap'); await p.press('.saved input', 'Enter'); await p.waitForTimeout(500); await p.locator('.saved').getByText('Share', { exact: true }).click(); await p.waitForSelector('#card', { timeout: 30000 }); await ok(); assert.equal(await p.inputValue('#s-body input[type=text]'), 'My lap');
    await p.evaluate(() => { navigator.canShare = undefined; }); await p.fill('#s-body input[type=text]', 'x'); await ok(); assert.equal(await p.locator('#s-body .main').isHidden(), true, 'without a share sheet, only saving'); await p.click('#s-close');
    await p.click('#clear'); assert.equal(await p.isHidden('#b-share'), true);
    await longRoute(p, 'long card', [-149.1988, 60.7957], [-148.86, 60.93]); await p.click('#b-share'); await ok(); assert.equal(await p.textContent('#s-body [role=status]'), ''); await save('long');
    return p;
  },
  async revelstoke() { // map and routes only: nothing about danger or weather, its own tiles, park permits, and back to Alaska
    const p = await open({ home: true, diy: true }), seen = (q) => p.isVisible(q), feeds = [], body = () => p.textContent('#s-body');
    await p.click('[data-wx=snow]'); await p.waitForTimeout(3500);
    p.on('request', (r) => { if (/open-meteo|avalanche\.org|usda|terrarium\/14|weather\.gov/.test(r.url())) feeds.push(r.url()); });
    p.on('response', (r) => { if (r.url().startsWith(base) && !r.ok()) p.errors.push(`${r.status()} ${r.url()}`); });
    await p.selectOption('#region', 'revelstoke'); await p.waitForTimeout(1500); await settle(p); await shot(p, 'revelstoke');
    for (const q of ['#danger', '#wx', '#jump', '#plus', '[data-wx=cloud]', '#b-diy', '#b-cams', '#zone-legend']) assert.equal(await seen(q), false, q);
    for (const q of ['#b-plain', '#t-slope', '#legend', '#b-saved', '#b-offline']) assert.equal(await seen(q), true, q);
    assert.equal(await p.inputValue('#region'), 'revelstoke'); assert.equal(await p.getAttribute('#t-slope', 'aria-pressed'), 'true');
    await p.click('#b-plain'); assert.match(await body(), /No avalanche or weather information here/); await shot(p, 'revelstoke-about'); await p.click('#s-close');
    await p.evaluate(() => window.__map.jumpTo({ center: [-118.2, 51.0], zoom: 5 })); await p.waitForTimeout(900); await settle(p); await shot(p, 'revelstoke-whole'); // as far out as it goes
    const w = await p.evaluate(() => { const b = window.__map.getBounds(); return [b.getWest(), b.getEast(), b.getSouth(), b.getNorth()]; }); assert.ok(w[0] > -119.2 && w[1] < -117.4 && w[2] > 50.5 && w[3] < 51.63, w.join());
    const one = await route(p, 'mackenzie', [-118.125, 50.985], [-118.089, 50.9645]); await settle(p); await shot(p, 'revelstoke-line');
    assert.equal(await seen('#jump'), false); assert.equal(await seen('#wx'), false);
    await p.click('#b-check'); assert.doesNotMatch(await body(), /Weather on the line|No forecast zone|national park\b.*winter permit from/i); assert.match(await body(), /No avalanche or weather/); await p.click('#s-close');
    await p.click('#b-share'); await p.waitForFunction(() => !document.querySelector('#s-body .pair button').disabled, null, { timeout: 45000 }); await shot(p, 'revelstoke-card'); { const [d] = await Promise.all([p.waitForEvent('download'), p.getByText('Save image', { exact: true }).click()]); await d.saveAs(`${out}/card-revelstoke.jpg`); } await p.click('#s-close'); await p.click('#clear');
    await route(p, 'balu', [-117.5195, 51.3012], [-117.5824, 51.2847]); assert.match(await p.textContent('#r-short'), /park permit and closures/); await settle(p); await shot(p, 'revelstoke-park');
    await p.click('#b-check'); assert.match(await body(), /Enters Glacier National Park/); assert.match(await body(), /winter permit/); await shot(p, 'revelstoke-check'); await p.click('#s-close');
    await p.click('#b-time'); const day = await p.textContent('#s-body .stops'); await p.selectOption('#t-day', '5'); assert.match(await body(), /DriveBC/); assert.match(await body(), /Pacific time/); assert.notEqual(await p.textContent('#s-body .mute'), day); console.log((await body()).replace(/\s+/g, ' ').slice(0, 260)); await shot(p, 'revelstoke-time'); await p.click('#s-close');
    await p.click('#save'); await p.waitForSelector('.saved .box'); assert.match(await body(), /Map and routes only here/); await p.click('#s-close');
    await p.evaluate(() => window.__map.jumpTo({ center: [-117.55, 51.29], zoom: 15.2 })); await p.waitForTimeout(800); await settle(p); await shot(p, 'revelstoke-close');
    assert.deepEqual(feeds, [], 'no danger, weather or zoom 14 requests here');
    await p.selectOption('#region', 'turnagain'); await p.waitForTimeout(1500); await settle(p); await shot(p, 'revelstoke-back');
    assert.equal(await seen('#danger'), true); assert.equal(await seen('#wx'), true); assert.equal(await seen('#b-plain'), false); assert.match(await p.textContent('#saved-note'), /^Saved lines \(1\)/);
    await p.click('#b-saved'); await p.click('.saved .pair button'); await p.waitForFunction(() => /ft up/.test(document.querySelector('#r-title').textContent), null, { timeout: 30000 }); // a saved line opens its own region
    assert.equal(await p.inputValue('#region'), 'revelstoke'); await p.selectOption('#region', 'all'); await p.waitForTimeout(600); assert.equal(await seen('#b-plain'), false); assert.equal(await p.textContent('#r-title'), 'Where to ski?'); assert.ok(one);
    return p;
  },
  async revsaved() { // a Revelstoke area saved, then opened with the network off
    const p = await open({ home: true }), ctx = p.context(), go = async () => { await p.selectOption('#region', 'revelstoke'); await p.waitForTimeout(1200); await settle(p); };
    const from = [-118.125, 50.985], to = [-118.089, 50.9645];
    await go(); const online = (await route(p, 'online', from, to)).txt; await p.click('#clear');
    await p.click('#b-offline'); await p.waitForSelector('#off-save'); await p.click('#off-save');
    await p.waitForFunction(() => /Map saved/.test(document.querySelector('#s-body').textContent), null, { timeout: 150000 }); console.log((await p.textContent('.saved.area')).trim()); assert.match(await p.textContent('.saved.area'), /Revelstoke/);
    await p.evaluate(async () => { for (const n of ['shell-v1']) { const c = await caches.open(n); if (!(await c.match('data/parks-bc.json'))) throw new Error('parks not saved'); } });
    await ctx.setOffline(true); await p.reload(); await p.waitForSelector('#hour:not([disabled])', { timeout: 40000 });
    await go(); const off = (await route(p, 'no signal', from, to)).txt; await settle(p); await shot(p, 'revelstoke-nosignal'); assert.equal(off, online);
    p.errors.length = 0; // tiles outside the saved square cannot load
    return p;
  },
  async face() { // Highbush Peak: a middle point on the southwest face opens it, with a warning; without one the line goes round
    const p = await open(), from = [-149.00241, 60.93406], to = [-148.98906, 60.94055], on = [-148.9933, 60.93849];
    const round = await route(p, 'round', from, to); assert.doesNotMatch(round.warn, /steep face/);
    await p.click('#via'); const q = await p.evaluate((x) => window.__map.project(x), on); await p.touchscreen.tap(q.x, q.y); await p.waitForTimeout(500);
    const up = await result(p, 'face'); assert.match(up.warn, /You chose a steep face: [\d,]+ ft of it is 45° or steeper, up to 5[0-5]°/); assert.match(await p.textContent('#r-short'), /^Steep face you chose/);
    await settle(p); await shot(p, 'face'); await p.click('#b-check'); assert.match(await sheet(p), /Steep face you chose/); await shot(p, 'face-check'); await p.click('#s-close');
    await p.click('.pin.via'); await p.click('.drop'); await p.waitForTimeout(400); const back = await result(p, 'point removed'); assert.equal(back.txt, round.txt);
    return p;
  },
  async room() { // with a line drawn the map keeps about two thirds of the screen, and nothing is lost behind More
    const p = await open(), seen = (q) => p.isVisible(q);
    for (const [width, height] of [[360, 640], [411, 731], [390, 844]]) {
      await p.setViewportSize({ width, height }); await p.waitForTimeout(200);
      const from = [-149.1988, 60.7957], to = [-149.1424, 60.782]; // the start begins high on the screen, where the controls are
      await p.evaluate(([a, b]) => { const m = window.__map; m.jumpTo({ center: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], zoom: 11.6 }); m.panBy([0, m.project(a).y - 112], { duration: 0 }); }, [from, to]);
      for (const q of [from, to]) { const a = await p.evaluate((x) => window.__map.project(x), q); await p.touchscreen.tap(a.x, a.y); await p.waitForTimeout(450); }
      await result(p, `${width}`); await settle(p);
      const map = await p.$eval('#map', (e) => e.getBoundingClientRect().height), share = map / height; console.log(`${width} x ${height}: map ${Math.round(map)} px, ${(share * 100).toFixed(0)}%`);
      await shot(p, `room-${width}`); assert.ok(share > 0.66, `map share ${share}`); assert.equal(await p.evaluate(() => innerWidth), width, 'nothing wider than the screen');
      const rows = await p.evaluate(() => [...document.querySelectorAll('#b-check, #b-time, #via, #b-share, #save, #clear')].map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), r.right]; })); assert.equal(new Set(rows.map((r) => r[0])).size, 1, 'one row of actions'); assert.ok(rows.every((r) => r[1] <= width - 8));
      for (const q of ['#r-short', '.fine', '#more']) assert.equal(await seen(q), true, q); assert.match(await p.textContent('#r-short'), /Avalanche slopes above/); assert.equal(await seen('#b-saved'), false);
      const clear = await p.evaluate(() => { const under = document.querySelector('header').getBoundingClientRect().bottom, low = document.querySelector('#jump').getBoundingClientRect().top; return [...document.querySelectorAll('.pin')].every((e) => { const r = e.getBoundingClientRect(); return r.top > under && r.bottom < low && r.left > 0 && r.right < innerWidth; }); }); assert.equal(clear, true, 'both ends clear of the controls');
      await p.click('#more'); assert.equal(await seen('#r-warn'), true); assert.equal(await seen('#r-text'), true); assert.equal(await seen('#b-saved'), true); assert.equal(await seen('#r-short'), false); if (width === 360) await shot(p, 'room-open');
      await p.click('#more'); assert.equal(await seen('#b-saved'), false);
      const pull = (dy) => p.evaluate((d) => { const t = document.querySelector('#r-title'), at = (y) => new Touch({ identifier: 1, target: t, clientX: 90, clientY: y }); t.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, touches: [at(400)] })); t.dispatchEvent(new TouchEvent('touchend', { bubbles: true, changedTouches: [at(400 + d)] })); }, dy);
      await pull(-60); assert.equal(await seen('#b-saved'), true, 'pulls up'); await pull(60); assert.equal(await seen('#b-saved'), false, 'and down');
      if (width === 360) { await p.click('[data-wx=snow]'); await settle(p); await shot(p, 'room-snow'); await p.click('[data-wx=snow]'); await p.click('#via'); assert.equal(await seen('#r-text'), true, 'what to tap is shown'); await p.waitForTimeout(200); await shot(p, 'room-add'); await p.click('#via'); }
      await p.click('#clear'); assert.equal(await seen('#b-saved'), true);
    }
    return p;
  },
  async plan() {
    const p = await open();
    assert.equal(await p.textContent('#danger'), 'High');
    assert.equal(await p.locator('#danger svg path').count(), 24);
    const cover = await p.evaluate(() => { const m = document.querySelector('#map').getBoundingClientRect(); return [...document.querySelectorAll('.top > *')].reduce((a, e) => { const r = e.getBoundingClientRect(); return a + r.width * r.height; }, 0) / (m.width * m.height); });
    console.log(`cards cover ${(cover * 100).toFixed(1)}% of the map`);
    assert.ok(cover < 0.1);
    assert.match(await p.textContent('#wx-now'), /^Sun\/Cloud · 40% cloud/);
    assert.equal(await p.getAttribute('[data-wx=cloud]', 'aria-pressed'), 'false', 'no cloud shading at line level');
    const r = await route(p, 'pastoral', [-149.222, 60.779], [-149.1727, 60.7327]);
    assert.match(r.warn, /Avalanche slopes stand above/);
    await settle(p); await shot(p, 'route');
    await p.click('#b-check');
    const line = await sheet(p);
    for (const w of ['Danger on this line', 'High', 'Storm Slab', 'Avalanche slopes above you', 'High point', '°F', 'Clear sky at the high point?', '40% cloud']) assert.ok(line.toLowerCase().includes(w.toLowerCase()), `line check lacks ${w}`);
    await shot(p, 'line');
    await p.click('#s-close');
    await p.click('#b-time');
    const time = await sheet(p);
    for (const w of ['Leave home by', 'Turn around by', 'Back at the car by', 'Dark']) assert.ok(time.toLowerCase().includes(w.toLowerCase()), w);
    await shot(p, 'timeline');
    const before = await p.textContent('.stops .key b');
    await p.selectOption('label.set:nth-of-type(2) select', '120');
    assert.notEqual(await p.textContent('.stops .key b'), before);
    await p.click('#s-close');
    await p.click('#danger');
    const d = await sheet(p);
    for (const w of ['Next day', 'Considerable', 'Glide Avalanches', 'Shortened & test text.', 'Recent observations']) assert.ok(d.toLowerCase().includes(w.toLowerCase()), w);
    await shot(p, 'danger');
    await p.click('#s-close');
    // three days ahead there is no rating, and the line check must say so
    await p.$eval('#hour', (e) => { e.value = +e.min + 100; e.dispatchEvent(new Event('input')); });
    await p.click('#b-check');
    assert.match(await sheet(p), /No rating for this time/);
    return p;
  },
  async weather() {
    const p = await open();
    await p.click('[data-wx=snow]');
    assert.match(await p.textContent('#wx-now'), /in snow, next 24 h/);
    assert.equal(await p.isHidden('#snow-legend'), false);
    const bar = () => p.$eval('#ahead', (e) => { const r = e.getBoundingClientRect(), h = document.querySelector('#hour').getBoundingClientRect(); return [r.left, r.right, h.left, h.width].map(Math.round); });
    let [l, rt, hl, hw] = await bar(); assert.ok(Math.abs(rt - l - ((hw - 22) * 24) / 143) < 2);
    await p.$eval('#hour', (e) => { e.value = +e.max - 10; e.dispatchEvent(new Event('input')); });
    [l, rt] = await bar(); assert.ok(Math.abs(rt - (hl + hw - 11)) < 2, 'stops at the end of the forecast');
    assert.match(await p.textContent('#snow-legend'), /next 10 hours/); await shot(p, 'snow-end');
    await p.click('#days span:nth-child(2)');
    await settle(p); await shot(p, 'snow');
    await p.click('[data-wx=wind]');
    assert.match(await p.textContent('#wx-now'), /^E 15, gusts 30 mph/);
    await settle(p); await shot(p, 'wind');
    const zoomTo = (z) => p.evaluate((zoom) => window.__map.jumpTo({ center: [-149.2, 60.79], zoom }), z);
    for (const z of [11, 9.2, 8.2, 7.2, 6.2, 5.5]) { // at every zoom: some arrows, never cramped
      await zoomTo(z); await settle(p); await shot(p, `wind-z${z}`);
      const [n, gap] = await p.evaluate(() => {
        const q = window.__map.queryRenderedFeatures({ layers: ['wind-0', 'wind-1', 'wind-2', 'wind-3', 'wind-here'] }).map((f) => window.__map.project(f.geometry.coordinates));
        const u = q.filter((a, i) => q.findIndex((b) => Math.hypot(a.x - b.x, a.y - b.y) < 3) === i);
        return [u.length, Math.min(...u.flatMap((a, i) => u.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))))];
      });
      console.log(`wind at zoom ${z}: ${n} arrows, closest ${Math.round(gap)} px apart`);
      assert.ok(n >= 1 && n <= 30 && gap > 80);
    }
    await zoomTo(11); await settle(p);
    await p.click('#wx-now');
    await p.waitForFunction(() => /RRFS/.test(document.querySelector('#s-body').textContent));
    assert.match(await sheet(p), /Models: (split|mixed|agree)/);
    await p.click('#s-body details summary');
    await shot(p, 'point');
    return p;
  },
  async regional() {
    const p = await open({ storm: true }), tags = () => p.evaluate(() => [...new Set(window.__map.queryRenderedFeatures({ layers: ['area-name'] }).map((f) => `${f.properties.name}: ${f.properties.sky}`))].sort());
    await p.click('[data-wx=cloud]');
    await p.waitForTimeout(1200); await settle(p);
    assert.ok(await p.evaluate(() => window.__map.getZoom()) < 6.6);
    assert.deepEqual(await tags(), ['Front Range: Cloudy', 'Hatcher Pass: Cloudy', 'Seward: Cloudy', 'Summit Lake: Cloudy', 'Thompson Pass: Cloudy', 'Turnagain Pass: Cloudy']);
    await shot(p, 'sky-today');
    await p.click('#days span:nth-child(5)');
    await p.waitForTimeout(500); await settle(p);
    assert.match(await p.textContent('#when'), /12 PM/);
    assert.deepEqual(await tags(), ['Front Range: Stormy', 'Hatcher Pass: Cloudy', 'Seward: Stormy', 'Summit Lake: Cloudy', 'Thompson Pass: Clear', 'Turnagain Pass: Stormy']);
    await shot(p, 'sky-weekend');
    const opts = await p.$$eval('#region option:not([hidden])', (o) => o.map((x) => x.textContent));
    assert.deepEqual(opts, ['All areas', 'Turnagain Pass', 'Hatcher Pass', 'Thompson Pass', 'Summit Lake', 'Seward', 'Front Range', 'Revelstoke, BC']);
    // the picture itself: bright over Hatcher, dark over Thompson
    const light = await p.evaluate(async () => { const m = window.__map, c = document.createElement('canvas'); await new Promise((ok) => { m.once('render', () => { c.width = m.getCanvas().width; c.height = m.getCanvas().height; c.getContext('2d').drawImage(m.getCanvas(), 0, 0); ok(); }); m.triggerRepaint(); });
      const k = c.width / m.getCanvas().clientWidth; return [[-148.3, 61.7], [-145.5, 60.95]].map((at) => { const q = m.project(at), d = c.getContext('2d').getImageData(q.x * k - 6, q.y * k - 6, 12, 12).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) / 3; return s / (d.length / 4); }); });
    console.log('brightness, cloudy and clear:', light.map(Math.round).join(' '));
    assert.ok(light[0] > 190 && light[1] < 110 && light[0] - light[1] > 100);
    const ground = () => p.evaluate(() => window.__map.getPaintProperty('bg', 'background-color')), brown = await ground();
    await p.click('[data-wx=cloud]'); assert.notEqual(await ground(), brown, 'gray again without Clouds'); assert.equal(await p.evaluate(() => window.__map.getLayoutProperty('wet', 'visibility')), 'none');
    await p.click('[data-wx=cloud]'); assert.equal(await ground(), brown);
    const t = await p.evaluate(() => window.__map.project([-145.72, 61.13]));
    await p.touchscreen.tap(t.x, t.y);
    await p.waitForFunction(() => document.querySelector('#region').value === 'thompson');
    await p.waitForTimeout(500);
    assert.equal(await p.isHidden('#sky-legend'), true);
    assert.match(await p.textContent('#when'), /12 PM/, 'the picked time is kept');
    await p.selectOption('#region', 'all');
    await p.waitForFunction(() => window.__map.getZoom() < 6.6);
    return p;
  },
  async intro() {
    const p = await open({ intro: true, diy: null, home: true, storm: true, wait: () => document.querySelector('#coach-next')?.disabled }), title = () => p.textContent('#coach-title');
    const next = async () => { await p.waitForSelector('#coach-next:not([disabled])'); await p.click('#coach-next'); };
    const until = (t) => p.waitForFunction((x) => document.querySelector('#coach-title')?.textContent === x, t, { timeout: 30000 });
    const lit = async () => { await p.waitForTimeout(350); const b = await p.locator('#coach-hole').boundingBox(); await p.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
    await settle(p); await shot(p, 'intro-1');
    await next(); await until('Start with the sky'); await shot(p, 'intro-2');
    await p.touchscreen.tap(195, 420); await p.touchscreen.tap(275, 86); // the map and Wind: both locked
    await p.waitForTimeout(400);
    assert.equal(await title(), 'Start with the sky');
    assert.equal(await p.locator('.pin').count(), 0);
    assert.equal(await p.getAttribute('[data-wx=wind]', 'aria-pressed'), 'false');
    await lit(); await until('Read the clouds'); await settle(p); await shot(p, 'intro-3');
    await next(); await until('Look ahead six days'); await shot(p, 'intro-4');
    await p.touchscreen.tap(...await p.$eval('#days span:nth-child(5)', (e) => { const b = e.getBoundingClientRect(); return [b.x + 12, b.y + 8]; }));
    await until('Pick where to ski'); await settle(p); await shot(p, 'intro-5');
    await lit(); await until('Know the slope angle'); await settle(p); await shot(p, 'intro-6');
    await next(); await until('Read the avalanche forecast'); await shot(p, 'intro-7');
    await lit(); await p.waitForFunction(() => document.querySelector('#sheet').open); await p.click('#s-close');
    await until('Set your start'); await settle(p); await shot(p, 'intro-8');
    await lit(); await until('Set your end point'); await p.waitForTimeout(500); await shot(p, 'intro-9');
    await lit(); await until('Read the result'); await shot(p, 'intro-10');
    assert.match(await p.textContent('#r-title'), /ft up/);
    await next(); await until('Check the line'); await shot(p, 'intro-11');
    await lit(); await p.waitForFunction(() => document.querySelector('#sheet').open); await p.click('#s-close');
    await until('You’re ready'); await next();
    assert.equal(await p.locator('#coach').count(), 0);
    assert.equal(await p.locator('.pin').count(), 0);
    await p.click('[data-wx=wind]'); // everything works again
    await p.reload(); await p.waitForSelector('#hour:not([disabled])'); await p.waitForTimeout(500);
    assert.equal(await p.locator('#coach').count(), 0, 'remembered');
    await p.click('#b-intro'); await p.click('#coach .quit');
    assert.equal(await p.locator('#coach').count(), 0);
    return p;
  },
  async everywhere() { // snow, wind and the forecast work right across the map, not only in the test area
    const p = await open();
    const look = () => p.evaluate(async () => { const m = window.__map, c = document.createElement('canvas'), g = c.getContext('2d'); await new Promise((ok) => { m.once('render', () => { c.width = m.getCanvas().width; c.height = m.getCanvas().height; g.drawImage(m.getCanvas(), 0, 0); ok(); }); m.triggerRepaint(); });
      return [[60, 200], [330, 200], [60, 560], [330, 560], [195, 380]].map(([x, y]) => { const d = g.getImageData(x - 15, y - 15, 30, 30).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i + 2] - d[i]; return Math.round(s / (d.length / 4)); }); });
    await p.evaluate(() => window.__map.jumpTo({ center: [-147.5, 61.25], zoom: 5.5 }));
    for (const k of ['snow', 'wind']) { await p.click(`[data-wx=${k}]`); await settle(p); const tint = await look(); console.log(k, 'blue tint in the corners and middle:', tint.join(' ')); assert.ok(Math.min(...tint) > 12); await shot(p, `all-${k}`); }
    await p.evaluate(() => window.__map.jumpTo({ center: [-151.3, 62.6], zoom: 11 })); // far outside the test area
    await settle(p); await shot(p, 'far');
    assert.match(await p.textContent('#wx-now'), /^E 15, gusts 30 mph/);
    return p;
  },
  async between() { // ground between the passes: trails, names, trees and weather, with no boxes
    const p = await open();
    await p.evaluate(() => window.__map.jumpTo({ center: [-149.02, 61.33], zoom: 11.3 })); // Eagle River and the Knik side
    await p.waitForTimeout(2500); await settle(p); await shot(p, 'between');
    const n = await p.evaluate(() => ['creek', 'peak-name'].map((l) => window.__map.queryRenderedFeatures({ layers: [l] }).length));
    assert.ok(n[0] > 5 && n[1] > 2, n.join());
    assert.match(await p.textContent('#wx-now'), /^Sun\/Cloud · 40% cloud/);
    for (let i = 0; i < 16; i++) { await p.evaluate((k) => window.__map.jumpTo({ center: [-149.4 + k * 0.26, 61.2], zoom: 11 }), i); await p.waitForTimeout(250); } // old cells are let go
    await p.waitForTimeout(1500); await settle(p); await shot(p, 'between-east');
    assert.ok(await p.evaluate(() => Object.keys(window.__map.getStyle().sources).filter((s) => s.startsWith('forest')).length) <= 13);
    return p;
  },
  async expired() {
    const p = await open({ endsIn: -1 });
    await p.waitForFunction(() => /expired/i.test(document.querySelector('#danger').textContent));
    await p.click('#danger');
    assert.match(await sheet(p), /Do not use it as today’s danger/);
    return p;
  },
  async offline() {
    const p = await open({ fail: true });
    await p.waitForFunction(() => /^SAMPLE, not a forecast/.test(document.querySelector('#danger').textContent));
    assert.match(await p.textContent('#wx-now'), /^SAMPLE/);
    await p.click('[data-wx=cloud]');
    await p.waitForFunction(() => /^SAMPLE/.test(document.querySelector('#wx-now').textContent));
    return p;
  },
  async safety() {
    const p = await open({ ack: false }), shown = () => p.$eval('#safety', (e) => e.open);
    await p.waitForTimeout(300);
    await p.evaluate(() => document.querySelector('#safety').addEventListener('close', () => { window.__closed = 1; }));
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    await p.waitForTimeout(200);
    assert.equal(await shown(), true, 'cannot be dismissed');
    assert.equal(await p.evaluate(() => window.__closed ?? 0), 0, 'never even flashes shut');
    await shot(p, 'safety');
    for (let i = 0; i < 3; i++) await p.click('#safety .main');
    assert.equal(await shown(), false);
    await p.reload();
    await p.waitForSelector('#hour:not([disabled])');
    assert.equal(await shown(), false, 'remembered');
    return p;
  },
  async long() {
    const p = await open();
    // two zones with a strip between them that no center covers; the first forecast expires during the trip
    const box = (w, e) => ({ type: 'Polygon', coordinates: [[[w, 60], [e, 60], [e, 61], [w, 61], [w, 60]]] });
    const zone = (id, name, n, geometry, ends) => ({ type: 'Feature', id, geometry, properties: { name, center_id: 'CNFAIC', center: 'Chugach', danger_level: n, link: 'https://www.cnfaic.org/', start_date: iso(-4), end_date: iso(ends), warning: { product: null } } });
    await p.route('https://api.avalanche.org/**', (r) => {
      const u = r.request().url(), one = (id, ends, level) => ({ ...forecast, id, forecast_zone: [{ id }], published_time: iso(-4) + 'Z', expires_time: iso(ends) + 'Z', danger: forecast.danger.map((d) => ({ ...d, lower: level, middle: level, upper: level })) });
      const all = [one(2815, 1.5, 4), one(2816, 40, 2)];
      r.fulfill({ headers: cors, json: u.includes('map-layer') ? { type: 'FeatureCollection', features: [zone(2815, 'Turnagain Pass and Girdwood', 4, box(-149.3, -149), 1.5), zone(2816, 'Summit Lake', 2, box(-149.7, -149.4), 40)] }
        : u.includes('/product/') ? all.find((x) => u.endsWith(`/${x.id}`)) : all });
    });
    await p.reload(); await p.waitForSelector('#hour:not([disabled])');
    const t = Date.now(), r = await longRoute(p, 'long', [-149.1988, 60.7957], [-149.5071, 60.65]);
    console.log('15-mile line took', ((Date.now() - t) / 1000).toFixed(1), 's in the browser');
    await settle(p); await shot(p, 'long');
    await p.click('#b-check');
    const s = await sheet(p), low = s.toLowerCase();
    for (const w of ['Turnagain Pass and Girdwood', 'Summit Lake', 'No forecast zone', 'while you are still on this part', 'High', 'Moderate', 'Strongest gust', 'Most cloud', 'Mile ', 'High point']) assert.ok(low.includes(w.toLowerCase()), `line check lacks ${w}`);
    assert.ok(low.indexOf('turnagain pass and') < low.indexOf('summit lake'), 'zones in travel order');
    await shot(p, 'long-check');
    await p.$eval('#sheet', (e) => { e.scrollTop = 1e5; }); await shot(p, 'long-weather');
    await p.click('#s-close'); await p.click('#clear');
    await longRoute(p, 'too far', [-149.1988, 60.7957], [-149.56, 60.62]).catch(() => {});
    assert.match(await p.textContent('#route'), /The limit is 15 miles/);
    return p;
  },
  async zones() { // live outlines and forecasts
    const p = await open({ liveDanger: true }), seen = () => p.evaluate(() => Object.fromEntries(window.__map.querySourceFeatures('zones').map((f) => [f.properties.id, f.properties.level])));
    await p.selectOption('#region', 'all'); await p.waitForTimeout(6000); await settle(p); await shot(p, 'zones-all');
    const today = await seen(); console.log('zones now', JSON.stringify(today));
    for (const id of [2815, 2816, 2817, 2818, 2152, 1610]) assert.ok(id in today, `zone ${id}`);
    assert.equal(await p.isHidden('#zone-legend'), false);
    await p.click('#days span:nth-child(5)'); await settle(p);
    const late = await seen(); console.log('zones day five', JSON.stringify(late)); assert.ok(Object.values(late).every((n) => n === 0));
    await p.click('#days span:nth-child(1)');
    await p.click('[data-wx=wind]'); await settle(p); await shot(p, 'zones-wind');
    await p.click('[data-wx=wind]');
    for (const z of [7.5, 9]) { await p.evaluate((q) => window.__map.jumpTo({ center: [-149.3, 60.85], zoom: q }), z); await settle(p); await shot(p, `zones-${z}`); }
    await p.selectOption('#region', 'all'); await settle(p); // tapping a name goes to its area, though the name sits beside it
    const n = await p.evaluate(() => { const m = window.__map; for (let y = 90; y < 600; y += 6) for (let x = 0; x < 390; x += 6) if (m.queryRenderedFeatures([x, y], { layers: ['area-name'] })[0]?.properties.id === 'seward') return [x + 6, y + 6]; });
    await p.touchscreen.tap(...n); await p.waitForFunction(() => document.querySelector('#region').value === 'seward');
    await p.selectOption('#region', 'turnagain'); await settle(p);
    assert.equal(await p.isHidden('#zone-legend'), true);
    assert.equal(await p.evaluate(() => window.__map.queryRenderedFeatures({ layers: ['zone-fill', 'zone-line'] }).length), 0);
    return p;
  },
  async snow() { // a made-up storm, 0 to 24 in, to judge the colors
    const p = await open({ storm: true, liveDanger: true });
    await p.click('[data-wx=snow]'); await p.click('#days span:nth-child(3)'); await p.waitForTimeout(2000); await settle(p); await shot(p, 'snow-near');
    await p.selectOption('#region', 'all'); assert.equal(await p.getAttribute('[data-wx=snow]', 'aria-pressed'), 'true', 'All areas keeps the layer'); await p.waitForTimeout(1500); await settle(p); await shot(p, 'snow-all');
    assert.equal(await p.isHidden('#ahead'), false);
    await p.click('[data-wx=wind]'); await settle(p); await shot(p, 'wind-all');
    assert.equal(await p.isHidden('#ahead') && await p.isHidden('#snow-legend'), true);
    await p.click('[data-wx=cloud]'); await settle(p); await shot(p, 'cloud-all');
    return p;
  },
  async retry() { // the feed is down at first, then answers: the outlines must appear without a reload
    const p = await open({ liveDanger: true }); let down = true;
    await p.route('https://api.avalanche.org/**', (r) => (down ? r.abort() : r.continue()));
    await p.waitForTimeout(3000); await p.evaluate(() => caches.delete('feeds-v1')); // no saved copy to stand in
    await p.reload(); await p.waitForSelector('#hour:not([disabled])');
    await p.selectOption('#region', 'all'); await p.waitForTimeout(2500);
    assert.equal(await p.isHidden('#zone-legend'), true);
    down = false;
    await p.evaluate(() => window.__map.panBy([3, 0], { duration: 0 }));
    await p.waitForFunction(() => !document.querySelector('#zone-legend').hidden, null, { timeout: 15000 });
    down = true; await p.waitForTimeout(1500); await p.reload(); await p.waitForFunction(() => /could not update/.test(document.querySelector('#zone-when')?.textContent), null, { timeout: 30000 }); // now with a saved copy
    await p.waitForFunction(() => window.__map.loaded()); down = false; await p.evaluate(() => window.__map.panBy([3, 0], { duration: 0 }));
    await p.waitForFunction(() => document.querySelector('#zone-when').hidden, null, { timeout: 15000 });
    return p;
  },
  async opening() { // a new phone, then the same phone again: every area, official and DIY, zoomed out
    const p = await open({ diy: null, home: true, liveDanger: true });
    const check = async (dots) => {
      await p.waitForFunction(() => window.__map.querySourceFeatures('zones').length > 0, null, { timeout: 30000 }); await settle(p);
      assert.equal(await p.$eval('#region', (e) => e.value), 'all');
      const seen = await p.evaluate(() => { const m = window.__map, ids = (l) => [...new Set(m.queryRenderedFeatures({ layers: [l] }).map((f) => f.properties.id))]; return { zones: m.queryRenderedFeatures({ layers: ['zone-line'] }).length, dots: ids('diy-dot'), names: ids('area-name') }; });
      assert.ok(seen.zones > 0, 'official outlines'); assert.equal(seen.dots.length, dots); assert.equal(seen.names.length, 6); assert.equal(await p.locator('.pin').count(), 0);
    };
    await check(9); assert.deepEqual(await p.$$eval('[data-wx]', (b) => b.map((x) => x.getAttribute('aria-pressed'))), ['false', 'false', 'false'], 'no weather layer at opening');
    assert.deepEqual(await p.evaluate(() => ['sky', 'wet', 'weather'].map((l) => window.__map.getLayoutProperty(l, 'visibility'))), ['none', 'none', 'none']);
    await p.waitForFunction(() => window.__map.querySourceFeatures('diy').some((f) => f.properties.level > 0), null, { timeout: 30000 }); await shot(p, 'opening');
    await p.selectOption('#region', 'diy-moraine'); await p.waitForFunction(() => /^DIY: (?!load)/.test(document.querySelector('#danger').textContent), null, { timeout: 30000 }); await p.click('#danger'); await p.waitForSelector('#diy-past');
    assert.equal(await p.locator('#diy-past > div').count(), 3); assert.match(await sheet(p), /PAST THREE DAYS, RECALCULATED|Past three days, recalculated/); await p.locator('#diy-past').scrollIntoViewIfNeeded(); await shot(p, 'past'); console.log('past days', (await p.$eval('#diy-past', (e) => e.innerText)).replace(/\n/g, ' ')); await p.click('#s-close');
    await p.selectOption('#region', 'hatcher'); await p.waitForTimeout(800); await p.reload(); await p.waitForSelector('#hour:not([disabled])'); await check(9); // not the last spot
    await p.click('#b-diy'); await p.click('#diy-flip'); await p.waitForTimeout(500); await p.waitForSelector('#hour:not([disabled])'); await check(0);
    await p.reload(); await p.waitForSelector('#hour:not([disabled])'); await check(0); await shot(p, 'opening-off'); // off stays off
    return p;
  },
  async reopen() { // the last visit's ratings show at once with their time, then the live ones; a saved rating that has expired is gray
    const p = await open({ liveDanger: true, diy: true, home: true }), note = () => p.$eval('#zone-when', (e) => (e.hidden ? '' : e.textContent)), levels = () => p.evaluate(() => Object.fromEntries(window.__map.querySourceFeatures('zones').map((f) => [f.properties.id, f.properties.level])));
    const ready = () => p.waitForFunction(() => window.__map?.getSource('zones') && window.__map.querySourceFeatures('zones').length > 0, null, { timeout: 30000 });
    await ready(); await settle(p); assert.equal(await note(), '');
    let mode = 'slow', go; const held = new Promise((r) => { go = r; });
    await p.route('https://api.avalanche.org/**', async (r) => { if (mode === 'slow') await held; return mode === 'off' ? r.abort() : r.fallback(); });
    await p.reload(); await ready(); assert.match(await note(), /^Saved .*updating/); await shot(p, 'reopen-saved');
    go(); mode = 'on'; await p.waitForFunction(() => document.querySelector('#zone-when').hidden, null, { timeout: 30000 });
    mode = 'off'; await p.reload(); await ready(); await p.waitForFunction(() => /could not update/.test(document.querySelector('#zone-when').textContent), null, { timeout: 30000 });
    await p.selectOption('#region', 'turnagain'); await p.waitForFunction(() => / · saved /.test(document.querySelector('#danger').textContent)); await p.click('#danger');
    assert.match(await sheet(p), /Saved copy/); await shot(p, 'reopen-off'); await p.click('#s-close');
    await p.evaluate(async () => { const c = await caches.open('feeds-v1'), u = new URL('saved/zones', location.href).href, j = await (await c.match(u)).json(); for (const f of j.features) Object.assign(f.properties, { danger_level: 4, end_date: '2026-12-01T00:00:00' }); await c.put(u, new Response(JSON.stringify(j), { headers: { 'x-at': String(Date.now() - 9e8) } }));
      for (const q of await c.keys()) if (/product-/.test(q.url)) { const f = await (await c.match(q)).json(); if (f) await c.put(q, new Response(JSON.stringify({ ...f, expires_time: '2026-12-01T00:00:00Z' }), { headers: { 'x-at': String(Date.now() - 9e8) } })); } });
    await p.reload(); await ready(); await settle(p); assert.ok(Object.values(await levels()).every((n) => n === 0), 'expired is gray');
    return p;
  },
  async broken() { // each DIY source failing, alone and together, on an Android-sized page
    const p = await open({ liveDanger: true, diy: true }), body = () => p.textContent('#s-body'), wx = { on: true }, nrcs = { on: true };
    await p.route('https://api.open-meteo.com/**', (r) => (wx.on || !r.request().url().includes('850hPa') ? r.fallback() : r.fulfill({ status: 429, headers: cors, json: { error: true, reason: 'Minutely API request limit exceeded.' } })));
    await p.route('https://wcc.sc.egov.usda.gov/**', (r) => (nrcs.on ? r.fallback() : r.abort()));
    const load = async (w, n) => { wx.on = w; nrcs.on = n; await p.evaluate(() => caches.delete('feeds-v1')); await p.reload(); await p.waitForSelector('#hour:not([disabled])'); await p.selectOption('#region', 'diy-moraine'); await p.waitForFunction(() => /^DIY: (?!load)/.test(document.querySelector('#danger').textContent)); await p.click('#danger'); await p.waitForFunction(() => !/Loading the station/.test(document.querySelector('#s-body').textContent)); };
    await load(true, false);
    assert.match(await body(), /station could not be read \(no connection\).*weather model alone/); assert.match(await p.textContent('#danger'), /DIY: (Low|Moderate|Considerable|High)/); await shot(p, 'broken-station');
    await load(false, true);
    assert.match(await body(), /limit is used up for now/); await shot(p, 'broken-model');
    await load(false, false);
    assert.match(await p.textContent('#danger'), /DIY: no rating/); assert.match(await body(), /station could not be read.*model could not be read/); assert.match(await body(), /does not mean low danger/); await shot(p, 'broken-both');
    wx.on = nrcs.on = true; await p.route('https://wcc.sc.egov.usda.gov/**', (r) => (r.request().url().includes('1071') ? r.abort() : r.fallback())); await p.click('#diy-again'); // Esther Island alone still fails
    await p.waitForFunction(() => /Estimate(Low|Moderate|Considerable|High)/.test(document.querySelector('#s-body').textContent), null, { timeout: 15000 });
    assert.match(await p.textContent('#danger'), /DIY: (Low|Moderate|Considerable|High)/); assert.doesNotMatch(await body(), /could not be read/);
    await p.click('#s-close'); await p.selectOption('#region', 'diy-esther'); await p.waitForFunction(() => /^DIY: (?!load)/.test(document.querySelector('#danger').textContent)); await p.click('#danger');
    await p.waitForFunction(() => /station could not be read \(no connection\)/.test(document.querySelector('#s-body').textContent), null, { timeout: 15000 });
    return p;
  },
  async stations() { // the four added stations, on their live feeds: cards, overlap with official zones, one feed failing
    const p = await open({ liveDanger: true, diy: true }), card = () => p.waitForFunction(() => document.querySelector('#sheet').open && !/Loading the station/.test(document.querySelector('#s-body').textContent), null, { timeout: 20000 }).then(() => p.textContent('#s-title')), feeds = [];
    p.on('request', (r) => { if (/api\.weather\.gov|waterdata/.test(r.url())) feeds.push(r.url()); });
    await p.waitForFunction(() => window.__map.querySourceFeatures('diy').filter((f) => f.properties.level > 0).length > 5, null, { timeout: 30000 });
    for (const [id, name, inside, at, a, b] of [['wolverine', 'Wolverine Glacier', 0, [-148.9371, 60.38691], [-148.96, 60.40], [-148.935, 60.41]], ['grandview', 'Grandview', 1, [-149.06313, 60.60832]], ['portage', 'Portage and Whittier', 0, [-148.7261, 60.7761], [-148.735, 60.768], [-148.725, 60.760]]]) {
      await p.selectOption('#region', `diy-${id}`); await p.waitForTimeout(1500); await settle(p);
      if (inside) { assert.equal(await card(), `DIY · ${name}`); await p.click('#s-close'); assert.doesNotMatch(await p.textContent('#danger'), /DIY/); } else { await p.waitForFunction(() => /^DIY: (Low|Mod|Con|High|Ext)/.test(document.querySelector('#danger').textContent), null, { timeout: 20000 }); }
      await shot(p, `st-${id}`);
      const q = await p.evaluate((x) => window.__map.project(x), at); await p.touchscreen.tap(q.x, q.y);
      assert.equal(await card(), `DIY · ${name}`);
      const s = (await sheet(p)).replace(/\s+/g, ' '); console.log(`${id}:`, s.slice(0, 1100)); await shot(p, `st-${id}-sheet`);
      assert.match(s, inside ? /inside the official .* use the official forecast there/ : /No avalanche center covers this ground/); assert.doesNotMatch(s, /could not be read|too old/);
      if (id === 'portage') {
        assert.match(s, /Snow line: \w+/); assert.match(s, /station: Portage Lake gauge/); assert.match(s, /station gust: (Portage Lake|Tunnel, \w+ side)/); assert.match(s, /3 stations combined/); assert.match(s, /No working mountaintop wind station/);
        for (const [x, z] of [[-148.8333, 60.7833], [-148.8127, 60.79]]) { await p.click('#s-close'); const k = await p.evaluate((c) => window.__map.project(c), [x, z]); await p.touchscreen.tap(k.x, k.y); assert.equal(await card(), `DIY · ${name}`); } // the other two dots
      }
      assert.equal(await p.$$eval('.pin', (e) => e.length), 0); await p.click('#s-close');
      if (a) { await route(p, id, a, b); await p.click('#b-check'); assert.match(await sheet(p), new RegExp(`DIY · ${name}`)); await p.click('#s-close'); await p.click('#clear'); }
    }
    await p.reload(); await p.waitForSelector('#hour:not([disabled])'); await p.waitForTimeout(3000);
    assert.equal(feeds.length, 0, 'saved station answers are reused'); // the first load came before the listener
    await p.route('https://api.weather.gov/**', (r) => r.fulfill({ status: 500, headers: cors, body: '' })); await p.route('https://api.waterdata.usgs.gov/**', (r) => r.abort());
    await p.evaluate(() => caches.delete('feeds-v1')); await p.reload(); await p.waitForSelector('#hour:not([disabled])');
    for (const [id, why] of [['portage', /could not be read \(it answered 500\).*weather model alone/], ['wolverine', /could not be read \(no connection\).*weather model alone/], ['cooper', /DIY/]]) {
      await p.selectOption('#region', `diy-${id}`); await p.waitForFunction(() => /^DIY: (?!load)/.test(document.querySelector('#danger').textContent), null, { timeout: 20000 });
      await p.click('#danger'); await card(); assert.match((await sheet(p)).replace(/\s+/g, ' '), why); if (id === 'cooper' && /took too long/.test(await sheet(p))) { console.log('NRCS was slow, trying again'); await p.click('#diy-again'); await p.waitForFunction(() => !/Loading the station|took too long/.test(document.querySelector('#s-body').textContent), null, { timeout: 30000 }); }
      if (id === 'cooper') assert.doesNotMatch(await sheet(p), /could not be read/); await p.click('#s-close');
    }
    await p.unroute('https://api.weather.gov/**'); await p.route('https://api.weather.gov/stations/WRTA2/**', (r) => r.abort()); // one of the three silent
    await p.evaluate(() => caches.delete('feeds-v1')); await p.reload(); await p.waitForSelector('#hour:not([disabled])'); await p.selectOption('#region', 'diy-portage');
    await p.waitForFunction(() => /^DIY: (?!load)/.test(document.querySelector('#danger').textContent), null, { timeout: 20000 }); await p.click('#danger'); await card();
    assert.match(await sheet(p), /Not read this time: Tunnel, Portage side/); assert.match(await sheet(p), /2 stations combined/);
    return p;
  },
  async edges() { // every DIY circle opens its card when tapped near its edge
    const p = await open({ liveDanger: true, diy: true });
    await p.selectOption('#region', 'all');
    await p.waitForFunction(() => window.__map.querySourceFeatures('zones').length > 0, null, { timeout: 30000 });
    const spot = (at) => p.evaluate((x) => window.__map.project(x), at), card = () => p.waitForFunction(() => document.querySelector('#sheet').open && !/Loading the station/.test(document.querySelector('#s-body').textContent), null, { timeout: 15000 }).then(() => p.textContent('#s-title'));
    for (const [name, x, y, dx, dy] of [['Moraine', -148.99917, 61.37727, 0, 1], ['Snowbird Glacier', -149.21818, 61.8531, 0, 1], ['Esther Island', -148.0857, 60.798, 0, 1], ['Cooper Lake', -149.6936, 60.39027, -1, 0], ['Exit Glacier', -149.6228, 60.18957, -1, 0], ['Nuka Glacier', -150.71163, 59.69804, 0, 1], ['Wolverine Glacier', -148.9371, 60.38691, 0, 1], ['Grandview', -149.06313, 60.60832, 1, 0], ['Portage and Whittier', -148.7907, 60.7831, 0.7, -0.7]]) { // near the edge of the circle, away from the dot
      await p.evaluate((c) => window.__map.jumpTo({ center: c, zoom: 9.3 }), [x, y]); await p.waitForTimeout(600);
      const q = await spot([x + (dx * 2.7) / 69.05 / Math.cos((y * Math.PI) / 180), y + (dy * 2.7) / 69.05]); await p.touchscreen.tap(q.x, q.y);
      assert.equal(await card(), `DIY · ${name}`, 'edge of the circle'); await p.click('#s-close');
    }
    return p;
  },
  async diy() { // real station readings and real zone outlines; the weather model is made up
    const p = await open({ liveDanger: true, diy: true });
    await p.click('[data-wx=cloud]');
    const colors = () => p.evaluate(() => Object.fromEntries(window.__map.querySourceFeatures('diy').filter((f) => f.properties.label).map((f) => [f.properties.id.slice(4), f.properties.level])));
    await p.waitForFunction(() => window.__map.querySourceFeatures('diy').some((f) => f.properties.level > 0), null, { timeout: 30000 });
    await settle(p); await p.waitForTimeout(1500); await shot(p, 'diy-all');
    console.log('DIY levels now', JSON.stringify(await colors()));
    assert.equal(await p.evaluate(() => new Set(window.__map.queryRenderedFeatures({ layers: ['diy-dot'] }).map((f) => f.properties.id)).size), 9, 'a dot for all nine areas, zoomed out');
    await p.click('[data-wx=snow]'); await settle(p); await shot(p, 'diy-snow');
    const spot = (at) => p.evaluate((x) => window.__map.project(x), at), card = () => p.waitForFunction(() => document.querySelector('#sheet').open && !/Loading the station/.test(document.querySelector('#s-body').textContent), null, { timeout: 15000 }).then(() => p.textContent('#s-title'));
    for (const [name, at] of [['Moraine', [-148.99917, 61.37727]], ['Snowbird Glacier', [-149.21818, 61.8531]], ['Esther Island', [-148.0857, 60.798]], ['Cooper Lake', [-149.6936, 60.39027]], ['Exit Glacier', [-149.6228, 60.18957]], ['Nuka Glacier', [-150.71163, 59.69804]]]) {
      await p.selectOption('#region', 'all'); await p.waitForTimeout(400);
      let q = await spot(at); await p.touchscreen.tap(q.x + 4, q.y + 3); // zoomed out, a little off the dot
      assert.equal(await card(), `DIY · ${name}`); await p.click('#s-close');
      q = await spot(at); await p.touchscreen.tap(q.x, q.y); // and again zoomed in: the card, not a route pin
      assert.equal(await card(), `DIY · ${name}`); assert.equal(await p.$$eval('.pin', (e) => e.length), 0);
      await p.click('#s-close');
    }
    await p.selectOption('#region', 'all'); await p.waitForTimeout(400);
    await p.evaluate(() => window.__map.jumpTo({ center: [-149.3, 60.4], zoom: 8 })); await settle(p); await shot(p, 'diy-8');
    await p.click('[data-wx=snow]');
    for (const [id, a, b] of [['moraine', [-149.03, 61.39], [-149.0, 61.41]], ['snowbird', [-149.2, 61.875], [-149.17, 61.885]], ['esther', [-148.11, 60.80], [-148.09, 60.82]],
      ['cooper', [-149.75, 60.40], [-149.78, 60.415]], ['exit', [-149.66, 60.19], [-149.69, 60.2]], ['nuka', [-150.68, 59.71], [-150.65, 59.72]]]) {
      await p.selectOption('#region', `diy-${id}`);
      await p.waitForFunction(() => /^(DIY: (?!load)|(?!DIY|Load))/.test(document.querySelector('#danger').textContent.trim()), null, { timeout: 30000 });
      await p.waitForTimeout(1500); await settle(p); await shot(p, `diy-${id}`);
      console.log(id, '|', await p.textContent('#danger'), '|', await p.$eval('#region', (e) => e.value));
      assert.match(await p.textContent('#danger'), /DIY/);
      await p.click('#danger');
      const s = await sheet(p);
      assert.match(s, /not a forecast/); assert.match(s, /weak layers/);
      console.log('  ', s.replace(/\s+/g, ' ').slice(250, 700));
      if (id === 'moraine' || id === 'nuka') await shot(p, `diy-${id}-sheet`);
      await p.click('#s-close');
      await route(p, id, a, b);
      await p.click('#b-check');
      const c = await sheet(p); console.log('   check:', c.replace(/\s+/g, ' ').slice(140, 420));
      if (id === 'moraine') await shot(p, 'diy-check');
      await p.click('#s-close'); await p.click('#clear');
    }
    await p.evaluate(() => window.__map.jumpTo({ center: [-149.42, 60.2], zoom: 11 })); // inside the Exit Glacier circle, but an official zone
    await p.waitForFunction(() => !/DIY|Loading/.test(document.querySelector('#danger').textContent));
    await p.click('#b-diy'); await p.click('#diy-flip'); await p.waitForSelector('#hour:not([disabled])');
    assert.equal(await p.$$eval('#region option', (o) => o.filter((x) => /DIY/.test(x.textContent)).length), 0);
    return p;
  },
  async areas() {
    const p = await open({ liveDanger: true }), fixed = [];
    p.on('request', (r) => { if (r.url().includes('/data/dem/')) fixed.push(r.url()); });
    p.on('response', (r) => { if (r.url().includes('/data/dem/') && !r.ok()) p.errors.push(r.url()); });
    for (const [id, a, b] of [['hatcher', [-149.2651, 61.7666], [-149.2549, 61.7824]], ['thompson', [-145.7138, 61.1665], [-145.7763, 61.1821]],
      ['summit', [-149.48382, 60.65918], [-149.448, 60.65]], ['seward', [-149.43581, 60.15459], [-149.42, 60.18]], ['front', [-149.67939, 61.10352], [-149.667, 61.0895]]]) {
      await p.selectOption('#region', id);
      await p.waitForTimeout(2500);
      await settle(p); await shot(p, id);
      console.log(id, 'danger pill:', await p.textContent('#danger'), '|', await p.textContent('#wx-now'));
      await p.click('#danger');
      await p.waitForFunction(() => !/Loading/.test(document.querySelector('#s-body').textContent));
      console.log('  sheet:', (await sheet(p)).replace(/\s+/g, ' ').slice(0, 330));
      await p.click('#s-close');
      await route(p, id, a, b);
      await p.click('#b-check');
      const check = await sheet(p);
      assert.match(check, /line check/i);
      console.log('  line check:', check.replace(/\s+/g, ' ').slice(120, 420));
      await p.click('#s-close'); await p.click('#clear');
    }
    // north of Hatcher Pass: slope and relief must both use the corrected elevation tiles
    await p.evaluate(() => window.__map.jumpTo({ center: [-149.36, 61.835], zoom: 12.4 }));
    await p.waitForTimeout(1500); await settle(p); await shot(p, 'fixed');
    console.log('corrected tiles fetched', new Set(fixed).size, 'zooms', [...new Set(fixed.map((u) => u.match(/dem\/(\d+)/)[1]))].sort().join());
    assert.ok(fixed.length);
    await p.evaluate(() => window.__map.jumpTo({ center: [-149.0, 61.4], zoom: 7.2 }));
    await settle(p); await shot(p, 'overview');
    const h = await p.evaluate(() => window.__map.project([-149.3, 61.78]));
    await p.touchscreen.tap(h.x, h.y);
    await p.waitForFunction(() => document.querySelector('#region').value === 'hatcher');
    return p;
  }
};
const names = only.length ? only : Object.keys(scenarios);
const results = [], queue = [...names.entries()]; // five at a time: more starve each other and time out
await Promise.all(Array.from({ length: +(process.env.JOBS ?? 5) }, async () => { for (let j; (j = queue.shift());) [results[j[0]]] = await Promise.allSettled([(async () => { const p = await scenarios[j[1]](); assert.deepEqual(p.errors, []); await p.close(); })()]); }));
results.forEach((r, i) => { if (process.env.V && r.reason) console.log(r.reason.stack); console.log(`${names[i]}: ${r.status === 'fulfilled' ? 'ok' : `FAILED ${r.reason?.message?.slice(0, 600)}`}`); if (r.reason) process.exitCode = 1; });
await browser.close();
