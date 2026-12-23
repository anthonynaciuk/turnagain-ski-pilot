// Browser checks at phone size. Needs `npm start`. node tests/scenarios.mjs <out dir> [name ...]
// Avalanche and weather answers are mocked in the real feeds' format, except in "areas" (live avalanche feed).
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] ?? '.', only = process.argv.slice(3), base = process.env.BASE ?? 'http://localhost:8080/';
const proxy = process.env.HTTPS_PROXY && { server: process.env.HTTPS_PROXY, bypass: 'localhost' };
const browser = await chromium.launch({ proxy, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const iso = (h) => new Date(Date.now() + h * 36e5).toISOString().slice(0, 19), cors = { 'access-control-allow-origin': '*' };
const forecast = JSON.parse(readFileSync(new URL('./fixtures/product-187829.json', import.meta.url)));

async function open({ endsIn = 20, ack = true, liveDanger = false, fail = false } = {}) {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(e.message));
  page.on('console', (m) => { if (/^(Map:|Base map|Forest|Line data)/.test(m.text())) page.errors.push(m.text()); });
  if (ack) await page.addInitScript(() => localStorage.setItem('safety-ack-v1', '[true,true,true]'));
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
    if (q.get('hourly') === 'cloud_cover,precipitation') { // a storm in the west that has cleared Valdez by day four
      return r.fulfill({ headers: cors, json: lats.map((la, i) => { const west = Math.max(0, Math.min(1, (-146.6 - lons[i]) / 1.4)), wet = la < 61.3 ? 0.06 * west : 0;
        return { elevation: 0, hourly: { time, cloud_cover: time.map((_, k) => (k < 72 ? 90 : 95 * west)), precipitation: time.map((_, k) => (k < 72 ? 0 : wet)) } }; }) });
    }
    const value = { precipitation: 0, cloud_cover: 40, snowfall: 0.1, temperature_2m: 20, wind_speed_10m: 15, wind_gusts_10m: 30, wind_direction_10m: 90 };
    const hourly = { time };
    for (const v of q.get('hourly').split(',')) for (const [k, m] of (models ?? ['']).entries()) hourly[models ? `${v}_${m}` : v] = time.map((_, i) => (m.startsWith('ncep') && i > 70 ? null : value[v] * (1 + k * 0.3)));
    r.fulfill({ headers: cors, json: n > 1 ? Array.from({ length: n }, () => ({ elevation: 400, hourly })) : { elevation: 400, hourly } });
  });
  await page.goto(base + '?test');
  await page.waitForSelector('#hour:not([disabled])');
  return page;
}
const shot = (page, name) => page.screenshot({ path: `${out}/s-${name}.png` });
const settle = async (page) => { await page.waitForTimeout(800); await page.waitForFunction(() => window.__map.loaded() && window.__map.areTilesLoaded(), null, { timeout: 25000 }).catch(() => console.log('map still loading')); };
async function route(page, name, from, to) {
  await page.evaluate(([a, b]) => window.__map.fitBounds([[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])]], { padding: { top: 190, bottom: 60, left: 60, right: 90 }, duration: 0 }), [from, to]);
  for (const q of [from, to]) {
    const p = await page.evaluate((x) => window.__map.project(x), q);
    await page.touchscreen.tap(p.x, p.y);
    await page.waitForTimeout(450);
  }
  await page.waitForFunction(() => /ft up|No track|Could not|Points/.test(document.querySelector('#r-title').textContent), null, { timeout: 30000 });
  const txt = await page.$eval('#route', (e) => e.innerText.replace(/\n/g, ' ')), warn = await page.textContent('#r-warn');
  console.log(`${name}: ${txt} | ${warn}`);
  assert.match(txt, /ft up/);
  return { txt, warn };
}
const sheet = (page) => page.$eval('#sheet', (e) => e.innerText);

const scenarios = {
  async plan() {
    const p = await open();
    assert.equal(await p.textContent('#danger'), 'High danger');
    assert.match(await p.textContent('#wx-now'), /^Clear · 40% cloud/);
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
    assert.match(await p.textContent('#wx-now'), /in snow in 24 h/);
    await settle(p); await shot(p, 'snow');
    await p.click('[data-wx=wind]');
    assert.match(await p.textContent('#wx-now'), /^E 15, gusts 30 mph/);
    await settle(p); await shot(p, 'wind');
    const zoomTo = (z) => p.evaluate((zoom) => window.__map.jumpTo({ center: [-149.2, 60.79], zoom }), z);
    for (const [z, layers] of [[8.8, 3], [8, 2], [7, 1]]) {
      await zoomTo(z); await settle(p); await shot(p, `wind-z${z}`);
      assert.equal(await p.evaluate(() => new Set(window.__map.queryRenderedFeatures({ layers: ['wind-0', 'wind-1', 'wind-2'] }).map((f) => f.layer.id)).size), layers);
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
    const p = await open(), tags = () => p.evaluate(() => window.__map.queryRenderedFeatures({ layers: ['area-name'] }).map((f) => `${f.properties.name}: ${f.properties.sky}`).sort());
    await p.click('[data-wx=cloud]');
    await p.waitForTimeout(1200); await settle(p);
    assert.ok(await p.evaluate(() => window.__map.getZoom()) < 6.6);
    assert.deepEqual(await tags(), ['Hatcher Pass: Cloudy', 'Thompson Pass: Cloudy', 'Turnagain Pass: Cloudy']);
    await shot(p, 'sky-today');
    await p.click('#days span:nth-child(5)');
    await p.waitForTimeout(500); await settle(p);
    assert.match(await p.textContent('#when'), /12 PM/);
    assert.deepEqual(await tags(), ['Hatcher Pass: Cloudy', 'Thompson Pass: Clear', 'Turnagain Pass: Stormy']);
    await shot(p, 'sky-weekend');
    // the picture itself: bright over Turnagain, dark over Thompson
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
  async expired() {
    const p = await open({ endsIn: -1 });
    await p.waitForFunction(() => /expired/i.test(document.querySelector('#danger').textContent));
    await p.click('#danger');
    assert.match(await sheet(p), /Do not use it as today’s danger/);
    return p;
  },
  async offline() {
    const p = await open({ fail: true });
    assert.match(await p.textContent('#danger'), /^SAMPLE, not a forecast/);
    assert.match(await p.textContent('#wx-now'), /^SAMPLE/);
    await p.click('[data-wx=cloud]');
    await p.waitForFunction(() => /^SAMPLE/.test(document.querySelector('#wx-now').textContent));
    return p;
  },
  async safety() {
    const p = await open({ ack: false }), shown = () => p.$eval('#safety', (e) => e.open);
    await p.waitForTimeout(300);
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    await p.waitForTimeout(200);
    assert.equal(await shown(), true, 'cannot be dismissed');
    await shot(p, 'safety');
    for (let i = 0; i < 3; i++) await p.click('#safety .main');
    assert.equal(await shown(), false);
    await p.reload();
    await p.waitForSelector('#hour:not([disabled])');
    assert.equal(await shown(), false, 'remembered');
    return p;
  },
  async areas() {
    const p = await open({ liveDanger: true }), fixed = [];
    p.on('request', (r) => { if (r.url().includes('/data/dem/')) fixed.push(r.url()); });
    p.on('response', (r) => { if (r.url().includes('/data/dem/') && !r.ok()) p.errors.push(r.url()); });
    for (const [id, a, b] of [['hatcher', [-149.2651, 61.7666], [-149.2549, 61.7824]], ['thompson', [-145.7138, 61.1665], [-145.7763, 61.1821]]]) {
      await p.selectOption('#region', id);
      await p.waitForTimeout(2500);
      await settle(p); await shot(p, id);
      console.log(id, 'danger pill:', await p.textContent('#danger'), '|', await p.textContent('#wx-now'));
      await p.click('#danger');
      console.log('  sheet:', (await sheet(p)).replace(/\s+/g, ' ').slice(0, 330));
      await p.click('#s-close');
      await route(p, id, a, b);
      await p.click('#b-check');
      assert.match(await sheet(p), /line check/i);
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
const results = await Promise.allSettled(names.map(async (n) => { const p = await scenarios[n](); assert.deepEqual(p.errors, []); }));
results.forEach((r, i) => { console.log(`${names[i]}: ${r.status === 'fulfilled' ? 'ok' : `FAILED ${r.reason?.message?.slice(0, 600)}`}`); if (r.reason) process.exitCode = 1; });
await browser.close();
