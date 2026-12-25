// Browser check at phone size. Run `npm start`, then `node tests/browser.mjs [outdir]`.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');
const out = process.argv[2] ?? '.', base = process.env.BASE ?? 'http://localhost:8080/';
const proxy = process.env.HTTPS_PROXY && { server: process.env.HTTPS_PROXY, bypass: 'localhost' };
const browser = await chromium.launch({ proxy, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
const page = await ctx.newPage(), errors = [];
await page.addInitScript(() => { localStorage.setItem('safety-ack-v1', '[true,true,true]'); localStorage.setItem('intro-v1', '1'); });
page.on('pageerror', (e) => { errors.push(e.message); console.log('  PAGEERROR', e.stack); });
page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log('  console:', m.text().slice(0, 200)));
const idle = () => page.waitForFunction(() => window.__map?.loaded() && window.__map.areTilesLoaded(), null, { timeout: 15000 });
const step = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`), t0 = Date.now();

await page.goto(base + '?test');
await page.waitForSelector('#hour:not([disabled])', { timeout: 45000 });
await page.selectOption('#region', 'turnagain');
await idle(); step('loaded: ' + (await page.textContent('#danger')) + ' | ' + (await page.textContent('#wx-now')));
await page.screenshot({ path: `${out}/1-home.png` });

await page.$eval('#hour', (e) => { e.value = 60; e.dispatchEvent(new Event('input')); });
await page.waitForTimeout(400);
step('scrubbed: ' + (await page.textContent('#when')));
await page.screenshot({ path: `${out}/2-clouds.png` });

const tap = async (lon, lat) => { const p = await page.evaluate((q) => window.__map.project(q), [lon, lat]); await page.touchscreen.tap(p.x, p.y); };
const from = [-149.1986, 60.7958], to = [-149.1573, 60.7864]; // ends of the mapped Tincan ski trail
await tap(...from); await page.waitForTimeout(500);
step('after first tap: ' + (await page.textContent('#r-title')) + ' pins ' + (await page.locator('.pin').count()));
await tap(...to); await page.waitForTimeout(600);
step('after second tap: ' + (await page.textContent('#r-title')));
await page.screenshot({ path: `${out}/2b-taps.png` });
await page.waitForFunction(() => /ft up|No track|Could not/.test(document.querySelector('#r-title').textContent), null, { timeout: 15000 });
const title = await page.textContent('#r-title');
step(`route: ${title} | ${await page.textContent('#r-text')} | ${await page.textContent('#r-warn')}`);
assert.match(title, /ft up/);
await idle(); await page.waitForTimeout(400);
await page.screenshot({ path: `${out}/3-route.png` });
await page.click('#danger'); await page.screenshot({ path: `${out}/4-danger.png` }); await page.click('#s-close');
await page.click('#clear');
assert.equal(await page.isHidden('#clear'), true);
assert.deepEqual(errors, []);
step('ok');
await browser.close();
