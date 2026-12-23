// Extra browser checks: feed answers in the documented format (mocked), expired forecast,
// steep and long routes, and elevations against published peak heights. Needs `npm start`.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] ?? '.', base = process.env.BASE ?? 'http://localhost:8080/';
const proxy = process.env.HTTPS_PROXY && { server: process.env.HTTPS_PROXY, bypass: 'localhost' };
const browser = await chromium.launch({ proxy, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const iso = (h) => new Date(Date.now() + h * 36e5).toISOString().slice(0, 19);
const cors = { 'access-control-allow-origin': '*' };

async function open(endsIn) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { throw e; });
  await page.route('https://api.avalanche.org/**', (r) => r.fulfill({ headers: cors, json: { type: 'FeatureCollection', features: [{ type: 'Feature', id: 1,
    properties: { name: 'Turnagain Pass', danger: 'moderate', danger_level: 2, travel_advice: 'Mocked.', link: 'https://www.cnfaic.org/', start_date: iso(-4), end_date: iso(endsIn), warning: { product: null } },
    geometry: { type: 'Polygon', coordinates: [[[-149.5, 60.6], [-148.9, 60.6], [-148.9, 61], [-149.5, 61], [-149.5, 60.6]]] } }] } }));
  await page.route('https://api.open-meteo.com/**', (r) => {
    const n = new URL(r.request().url()).searchParams.get('latitude').split(',').length, t0 = Math.floor(Date.now() / 864e5) * 86400;
    r.fulfill({ headers: cors, json: Array.from({ length: n }, () => ({ hourly: { time: Array.from({ length: 144 }, (_, i) => t0 + i * 3600), cloud_cover: Array(144).fill(40) } })) });
  });
  await page.goto(base + '?test');
  await page.waitForSelector('#hour:not([disabled])');
  return page;
}
async function route(page, name, from, to) {
  await page.evaluate(([a, b]) => window.__map.fitBounds([[Math.min(a[0], b[0]), Math.min(a[1], b[1])], [Math.max(a[0], b[0]), Math.max(a[1], b[1])]], { padding: { top: 150, bottom: 60, left: 60, right: 80 }, duration: 0 }), [from, to]);
  const t = Date.now();
  for (const q of [from, to]) {
    const p = await page.evaluate((x) => window.__map.project(x), q);
    await page.touchscreen.tap(p.x, p.y);
    await page.waitForTimeout(450);
  }
  await page.waitForFunction(() => /ft up|No track|Could not|Points/.test(document.querySelector('#r-title').textContent), null, { timeout: 30000 });
  const txt = await page.$eval('#route', (e) => e.innerText.replace(/\n/g, ' ')), warn = await page.textContent('#r-warn');
  console.log(`${name} (${Date.now() - t - 450} ms): ${txt} | ${warn}`);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/s-${name}.png` });
  await page.click('#clear');
  return { txt, warn };
}
const live = async () => {
  const p = await open(20);
  assert.equal(await p.textContent('#danger'), 'Moderate danger');
  assert.match(await p.textContent('#cloud-now'), /^40% cloud/);
  const steep = await route(p, 'steep', [-149.1573, 60.7864], [-149.1200, 60.7600]);
  const long = await route(p, 'long', [-149.2139, 60.7762], [-149.1727, 60.7327]);
  assert.match(steep.txt + long.txt, /ft up/);
  const err = await p.evaluate(async () => {
    const T = await import('./js/terrain.js'), o = {};
    for (const [n, lon, lat, m] of [['Granddaddy', -149.1905, 60.7245, 1372], ['Pastoral', -149.1727, 60.7327, 1452], ['Kickstep', -149.0951, 60.7528, 1417]]) {
      const h = await T.heightWindow(Math.round(T.lonToX(lon, 13)) - 12, Math.round(T.latToY(lat, 13)) - 12, 25, 25);
      o[n] = [Math.round(h.reduce((a, b) => Math.max(a, b))), m];
    }
    return o;
  });
  console.log('peaks, elevation data vs published (m):', JSON.stringify(err));
  for (const [a, b] of Object.values(err)) assert.ok(Math.abs(a - b) < 30);
};
const expired = async () => {
  const p = await open(-1);
  assert.equal(await p.textContent('#danger'), 'Forecast not current. Last rating: Moderate');
  await p.close();
};
await Promise.all([live(), expired()]);
console.log('scenarios ok');
await browser.close();
