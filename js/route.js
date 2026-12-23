// Up-track finder: A* over the elevation grid. Pure functions, no DOM; runs in a worker.
import { slopeFromHeights } from './terrain.js';

export const MAX_SLOPE = 45; // never routed across, except right at the chosen end points
const COST = [[0, 1], [20, 1], [25, 1.4], [30, 3.5], [35, 14], [40, 45], [45, 110]];

/** Cost multiplier for crossing ground of a given slope angle. */
export function slopeCost(deg) {
  if (deg >= MAX_SLOPE) return Infinity;
  for (let i = 1; i < COST.length; i++) {
    const [b, cb] = COST[i], [a, ca] = COST[i - 1];
    if (deg <= b) return ca + ((cb - ca) * (deg - a)) / (b - a);
  }
  return Infinity;
}

/** Penalty for skinning steeper than about 12 degrees along the track itself. */
export function gradeCost(g) {
  const over = Math.abs(g) - 0.21;
  return over <= 0 ? 1 : 1 + (g > 0 ? 3 : 1.5) * over;
}

/** Bordered z13 heights -> routing grid. step=2 averages height but keeps the MAX slope. */
export function buildGrid(h, w, hgt, cell, step) {
  const s = slopeFromHeights(h, w, hgt, () => cell);
  const gw = Math.floor(w / step), gh = Math.floor(hgt / step);
  const elev = new Float32Array(gw * gh), slope = new Float32Array(gw * gh);
  for (let r = 0; r < gh; r++) for (let c = 0; c < gw; c++) {
    let e = 0, m = 0;
    for (let a = 0; a < step; a++) for (let b = 0; b < step; b++) {
      e += h[(r * step + a + 1) * (w + 2) + c * step + b + 1];
      m = Math.max(m, s[(r * step + a) * w + c * step + b]);
    }
    elev[r * gw + c] = e / (step * step);
    slope[r * gw + c] = m;
  }
  return { elev, slope, w: gw, h: gh, cell: cell * step };
}

class Heap {
  constructor() { this.k = []; this.v = []; }
  push(key, val) {
    const { k, v } = this;
    let i = k.length;
    k.push(key); v.push(val);
    while (i) {
      const p = (i - 1) >> 1;
      if (k[p] <= key) break;
      k[i] = k[p]; v[i] = v[p]; i = p;
    }
    k[i] = key; v[i] = val;
  }
  pop() {
    const { k, v } = this;
    const top = v[0], key = k.pop(), val = v.pop(), n = k.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && k[c + 1] < k[c]) c++;
        if (k[c] >= key) break;
        k[i] = k[c]; v[i] = v[c]; i = c;
      }
      k[i] = key; v[i] = val;
    }
    return top;
  }
  get size() { return this.k.length; }
}

// 8 neighbours plus 8 knight moves, which give smoother headings. Knight moves also
// check the two cells they pass between, so they cannot jump across a cliff band.
const MOVES = [];
for (const [dc, dr] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]]) MOVES.push({ dc, dr, via: [] });
for (const a of [-1, 1]) for (const b of [-1, 1]) {
  MOVES.push({ dc: 2 * a, dr: b, via: [[a, 0], [a, b]] });
  MOVES.push({ dc: a, dr: 2 * b, via: [[0, b], [a, b]] });
}

/** Returns an array of [col,row] or null when nothing under MAX_SLOPE connects the points. */
export function findPath(grid, start, end) {
  const { elev, slope, w, h, cell } = grid;
  const N = w * h, S = start[1] * w + start[0], E = end[1] * w + end[0];
  const near = Math.ceil(40 / cell);
  const base = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let c = slopeCost(slope[i]);
    if (c === Infinity) {
      const x = i % w, y = (i / w) | 0;
      const byEnd = [start, end].some((p) => Math.abs(p[0] - x) <= near && Math.abs(p[1] - y) <= near);
      if (byEnd) c = 200;
    }
    if (elev[i] < 1) c = Infinity; // tidewater
    base[i] = c;
  }
  if (base[S] === Infinity || base[E] === Infinity) return null;
  const g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  const goal = (c, r) => Math.hypot(c - end[0], r - end[1]) * cell; // cost is always >= 1 per metre
  const heap = new Heap();
  g[S] = 0;
  heap.push(goal(...start), S);
  while (heap.size) {
    const i = heap.pop();
    if (done[i]) continue;
    done[i] = 1;
    if (i === E) break;
    const c = i % w, r = (i / w) | 0;
    for (const m of MOVES) {
      const nc = c + m.dc, nr = r + m.dr;
      if (nc < 0 || nr < 0 || nc >= w || nr >= h) continue;
      const j = nr * w + nc;
      if (done[j]) continue;
      let f = (base[i] + base[j]) / 2;
      for (const [a, b] of m.via) f = Math.max(f, base[(r + b) * w + c + a]);
      if (f === Infinity) continue;
      const d = Math.hypot(m.dc, m.dr) * cell;
      const cost = g[i] + d * f * gradeCost((elev[j] - elev[i]) / d);
      if (cost < g[j]) {
        g[j] = cost; from[j] = i;
        heap.push(cost + goal(nc, nr), j);
      }
    }
  }
  if (!done[E]) return null;
  const path = [];
  for (let i = E; i !== -1; i = from[i]) path.push([i % w, (i / w) | 0]);
  return path.reverse();
}

/** Light smoothing. A point moves only if it does not land on steeper ground. */
export function smooth(path, grid) {
  const at = ([c, r]) => grid.slope[Math.round(r) * grid.w + Math.round(c)];
  let p = path;
  for (let pass = 0; pass < 2; pass++) {
    p = p.map((q, i) => {
      if (!i || i === p.length - 1) return q;
      const n = [0, 1].map((k) => (p[i - 1][k] + 2 * q[k] + p[i + 1][k]) / 4);
      return at(n) <= Math.max(at(q), 25) ? n : q;
    });
  }
  return p;
}

/** Statistics measured on the line that is drawn, sampled about every half cell. */
export function routeStats(path, grid) {
  const { elev, slope, w, h, cell } = grid;
  const height = (c, r) => {
    const x = Math.min(Math.floor(c), w - 2), y = Math.min(Math.floor(r), h - 2), a = c - x, b = r - y, i = y * w + x;
    return (elev[i] * (1 - a) + elev[i + 1] * a) * (1 - b) + (elev[i + w] * (1 - a) + elev[i + w + 1] * a) * b;
  };
  const s = { distance: 0, gain: 0, loss: 0, maxSlope: 0, over30: 0, over35: 0 };
  let last = height(...path[0]), ref = last;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) * cell, n = Math.max(1, Math.ceil((2 * len) / cell));
    for (let k = 1; k <= n; k++) {
      const c = a[0] + ((b[0] - a[0]) * k) / n, r = a[1] + ((b[1] - a[1]) * k) / n;
      const e = height(c, r), d = len / n, sl = slope[Math.round(r) * w + Math.round(c)];
      s.distance += Math.hypot(d, e - last);
      last = e;
      if (Math.abs(e - ref) >= 3) { // ignore bumps under 3 m so noise is not counted as climbing
        if (e > ref) s.gain += e - ref; else s.loss += ref - e;
        ref = e;
      }
      s.maxSlope = Math.max(s.maxSlope, sl);
      if (sl >= 30) s.over30 += d;
      if (sl >= 35) s.over35 += d;
    }
  }
  s.hours = (s.distance / 1000 + s.gain / 100) / 4; // Munter method, uphill skinning rate 4
  return s;
}

export function solve({ heights, w, h, cell, step, start, end }) {
  const grid = buildGrid(heights, w, h, cell, step);
  const snap = (p) => [Math.min(grid.w - 1, Math.floor(p[0] / step)), Math.min(grid.h - 1, Math.floor(p[1] / step))];
  const raw = findPath(grid, snap(start), snap(end));
  if (!raw) return null;
  const path = smooth(raw, grid);
  return { path: path.map(([c, r]) => [(c + 0.5) * step, (r + 0.5) * step]), stats: routeStats(path, grid) };
}
