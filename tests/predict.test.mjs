import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as P from '../js/predict.js';
import { parse } from '../js/switches.js';
import { limit, isOn, turn } from '../js/diy.js';
import * as S from '../js/saved.js';

const HOUR = 36e5, now = Date.parse('2026-12-26T20:00:00Z'), DAY = 24 * HOUR;
const zone = (level = 3, over = {}) => ({ id: 2815, name: 'Turnagain', level, current: level > 0, issued: new Date(now - 4 * HOUR), expires: new Date(now + 20 * HOUR), ...over });
const product = (today = 3, tomorrow = null, ends = 20) => ({ issued: new Date(now - 4 * HOUR), expires: new Date(now + ends * HOUR), today: [1, today, today], tomorrow: tomorrow && [1, tomorrow, tomorrow] });
/** Weather from f(hours after now): {snow, wind, temp}; quiet and cold otherwise. */
const model = (f = () => ({})) => P.ZONES.map(() => { const time = Array.from({ length: 288 }, (_, i) => (now + (i - 204) * HOUR) / 1000), v = time.map((_, i) => ({ snow: 0, wind: 10, temp: 15, ...f(i - 204) }));
  return { hourly: { time, temperature_2m: v.map((x) => x.temp), snowfall: v.map((x) => x.snow), precipitation: v.map((x) => x.snow / 10), wind_speed_10m: v.map((x) => x.wind / 2), wind_speed_850hPa: v.map((x) => x.wind) } }; });
const level = (e, h) => e.at(now + h * HOUR)?.level ?? null, make = (z, p, f) => P.build(z, p, model(f), () => now);

test('a center’s rating always wins: no prediction for now, for the past, or while a rating or outlook covers the time', () => {
  const e = make(zone(), product(3));
  assert.deepEqual([-5, 0, 10, 19].map((h) => level(e, h)), [null, null, null, null]);
  assert.equal(level(e, 24), 3); assert.equal(level(e, 48), 2); // fades by the owner's rule after the rating ends
  const o = make(zone(), product(3, 4));
  assert.equal(level(o, 24), null); assert.equal(level(o, 43), null); assert.equal(level(o, 47), 3); // the outlook runs to +44 h
});
test('nothing beyond 48 hours', () => { const e = make(zone(), product(3)); assert.ok(level(e, 48)); assert.equal(level(e, 49), null); });
test('forecast weather raises it; weather from before the rating ended is not counted twice', () => {
  assert.equal(level(make(zone(2), product(2), (h) => ({ snow: h > 22 && h <= 38 ? 1 : 0 })), 38), 4);
  assert.equal(level(make(zone(2), product(2), (h) => ({ wind: h > 30 ? 40 : 10 })), 40), 3);
  assert.equal(level(make(zone(1), product(1), (h) => ({ snow: h > 0 && h <= 16 ? 1 : 0 })), 30), 1, 'the forecaster already knew about that snow');
  assert.equal(level(make(zone(1), product(1), (h) => ({ temp: h > 24 ? 38 : 15 })), 40), 2);
});
test('without any rating it runs on weather alone; an old rating is used for a week', () => {
  const none = zone(0, { expires: null }), e = make(none, null, (h) => ({ snow: h > -40 && h <= -24 ? 1 : 0 }));
  assert.equal(e.seed, null); assert.equal(level(e, 24), 3); assert.equal(level(e, 0), null, 'now is left to the center');
  assert.equal(P.seedOf(none, product(3, 4, -30), now).level, 3, 'once expired, its outlook does not count');
  assert.equal(P.seedOf(none, product(3, 4, -8 * 24), now), null);
});
test('no model, no prediction', () => { assert.equal(P.build(zone(), product(), null), null); assert.equal(P.build(zone(3, { id: 9 }), product(), model()), null); });

test('the owner’s switches: only a clear "on" counts', () => {
  assert.deepEqual(parse('DIY zones: on\nForward predictions: OFF\nbackward predictions : On'), { zones: true, forward: false, backward: true });
  assert.deepEqual(parse('DIY zones: yes\nForward predictions:\n<html>'), { zones: false, forward: false, backward: false });
  const text = readFileSync(new URL('../switches.txt', import.meta.url), 'utf8');
  for (const n of ['DIY zones', 'Forward predictions', 'Backward predictions']) assert.equal(text.match(new RegExp(`^${n}: (on|off)$`, 'gm'))?.length, 1, n);
});
test('forward or backward off: a circle gives only what is left', () => {
  const est = { at: (t) => ({ t }) }, at = (sw, h) => limit(est, sw, () => now).at(now + h * HOUR)?.t;
  assert.equal(at({ forward: false, backward: true }, 24), undefined); assert.equal(at({ forward: false, backward: true }, -24), now - DAY); assert.equal(at({ forward: false, backward: true }, 0), now);
  assert.equal(at({ forward: true, backward: false }, -24), now); assert.equal(at({ forward: true, backward: false }, 24), now + DAY);
  assert.match(limit(est, { forward: false, backward: true }).why, /switched off/);
});
test('the phone’s own switch turns predictions off too', () => { assert.ok(P.allowed()); turn(false); assert.equal(P.allowed(), false); assert.equal(isOn(), false); turn(true); });
test('saved lines: a prediction holds a day back, never carries it, and never cancels a good rating', () => {
  const w = { snow: 0, gust: 10, cloud: 10, temp: 20 }, ok = { name: 'T', level: 2 }, guess = (level) => ({ name: 'T', level, diy: true, ahead: true });
  assert.equal(S.judge(w, [ok, guess(2)], S.LIMITS).state, 'yes');
  assert.equal(S.judge(w, [ok, guess(3)], S.LIMITS).state, 'no'); assert.match(S.judge(w, [guess(3)], S.LIMITS).why.join(), /DIY prediction Considerable/);
  assert.equal(S.judge(w, [guess(1)], S.LIMITS).state, 'weather');
  assert.equal(S.judge(w, [{ name: 'T', level: 0 }, guess(1)], S.LIMITS).state, 'weather');
});
