// Up-track finder: A* over the terrain. Pure functions, no DOM; runs in a worker.
// Cost per metre = slope angle x trees x track steepness x sidehill, cheaper on trails and
// roads, plus a charge for every metre climbed so that gaining and losing height never pays.
// Steep ground is priced by its shape: a narrow chute is a boot pack, a rib is cheaper than an
// open face, and a crest that is steep on both sides is dearest.
import { slopeFromHeights } from './terrain.js';

export const MAX_SLOPE = 45; // never routed across, except in a chute and right at the chosen points
const CHUTE_TOP = 52;        // steepest ground a boot pack up a chute may cross
export const FACE_TOP = 55;  // steepest ground on an open face that the person chose with a middle point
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

export const LONGEST = 15; // miles in a straight line
const MOST = 9e6; // elevation pixels in one search, to stay within a phone's memory
/** Pixels to search on each side of two points: 35% of the distance, trimmed on long diagonals but never under 5 km. */
export function margin([ax, ay], [bx, by], cell) {
  const dx = Math.abs(ax - bx), dy = Math.abs(ay - by), full = Math.max(1500 / cell, Math.hypot(dx, dy) * 0.35);
  const fits = (Math.sqrt((dx - dy) ** 2 + 4 * MOST) - dx - dy) / 4; // solves (dx + 2p)(dy + 2p) = MOST
  return Math.min(full, Math.max(5000 / cell, fits));
}

// ---- the shape of steep ground ----
const SIDE = 50;     // metres to each side of the line, across the slope
const FULL = 7;      // sides standing this many metres above the line make a chute
const FACE = 1.25;   // open steep faces, where a slide can break wide
const RIB = 0.75;    // ribs and ridges beside them
const KNIFE = 4;     // crests that drop away steeply on both sides
const within = (x, a, b) => Math.max(0, Math.min(1, (x - a) / (b - a)));
/** Cost per metre of booting straight up a chute. */
const bootCost = (deg) => 1.5 * (3 + Math.max(0, deg - 35) * 0.4 + Math.max(0, deg - 42));

/**
 * Looks across the slope on ground of 25° or more. Above 0: both sides stand at least that many metres higher (a chute).
 * Below 0: both sides lie at least that far lower (a rib). 0: open face, or one side up and the other down.
 */
export function shapeOf(elev, slope, w, h, cell) {
  const out = new Float32Array(w * h), R = SIDE / cell, edge = Math.ceil(R) + 2, k = cell < 14 ? 2 : 1;
  const at = (x, y) => {
    const c = Math.floor(x), r = Math.floor(y), a = x - c, b = y - r, i = r * w + c;
    return (elev[i] * (1 - a) + elev[i + 1] * a) * (1 - b) + (elev[i + w] * (1 - a) + elev[i + w + 1] * a) * b;
  };
  for (let y = edge; y < h - edge; y++) for (let x = edge; x < w - edge; x++) {
    const i = y * w + x;
    if (slope[i] < 25) continue;
    const gx = elev[i + k] - elev[i - k], gy = elev[i + k * w] - elev[i - k * w], n = Math.hypot(gx, gy);
    if (!n) continue;
    const px = (-gy / n) * R, py = (gx / n) * R, a = at(x + px, y + py) - elev[i], b = at(x - px, y - py) - elev[i];
    out[i] = Math.min(a, b) > 0 ? Math.min(a, b) : Math.max(a, b) < 0 ? Math.max(a, b) : 0;
  }
  return out;
}

/** Angle of the gentler side of a crest, measured about 32 m out. 0 where the ground is no crest. */
export function crestAngle({ elev, w, h, cell }, i) {
  const n = Math.max(1, Math.round(32 / cell)), c = i % w, r = (i / w) | 0;
  if (c < n || r < n || c >= w - n || r >= h - n) return 0;
  let best = 0;
  for (const [x, y] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const j = (y * w + x) * n;
    best = Math.max(best, Math.min(elev[i] - elev[i + j], elev[i] - elev[i - j]) / (Math.hypot(x, y) * n * cell));
  }
  return (Math.atan(best) * 180) / Math.PI;
}

/** Cost of one cell of open ground: {cost, boot}, boot 0..1 = how far it counts as a boot pack up a chute. */
function groundCost(grid, i) {
  const { slope, mean, shape } = grid, side = shape[i], steep = within(slope[i], 28, 35), chute = within(side, 1, FULL);
  let deg = slope[i] + (mean[i] - slope[i]) * chute; // walls beside a narrow chute must not count as its floor
  if (chute > 0.5 && deg >= MAX_SLOPE && deg < CHUTE_TOP) deg = MAX_SLOPE - 0.1;
  let cost = slopeCost(deg), boot = 0;
  if (chute && steep) {
    if (cost < Infinity) {
      boot = chute * steep;
      cost = cost ** (1 - boot) * Math.min(bootCost(deg), cost) ** boot;
    }
  } else if (side < -1) cost *= 1 + (RIB - 1) * within(-side, 1, 6) * within(slope[i], 22, 28);
  else cost *= 1 + (FACE - 1) * steep;
  if (side <= 0) cost *= 1 + (KNIFE - 1) * within(crestAngle(grid, i), 32, 40);
  return { cost, boot };
}

// ---- a steep face chosen with a middle point ----
const ON_FACE = 38, FOOT = 30, WIDE = 250, TURN = Math.cos((60 * Math.PI) / 180); // degrees at the point, degrees where the face ends, metres to each side, how far it may turn
/**
 * The open face under a middle point: 1 for each of its cells, or null if the point is not on one. It runs from the foot to
 * where the climb tops out: connected ground of 30° or more that faces about the same way, up to 250 m to each side.
 * A point in a chute keeps the chute rules, unless `any`.
 */
export function faceAt({ elev, slope, shape, w, h, cell }, [c, r], any = false) {
  if (!any && within(shape[r * w + c], 1, FULL) > 0.5) return null;
  const k = Math.max(1, Math.round(45 / cell)); // which way the ground faces, over about 90 m, so that small bumps do not cut the face short
  let seed = -1;
  for (let y = Math.max(k, r - 1); y <= Math.min(h - 1 - k, r + 1); y++) for (let x = Math.max(k, c - 1); x <= Math.min(w - 1 - k, c + 1); x++) {
    const i = y * w + x;
    if (slope[i] >= ON_FACE && (seed < 0 || slope[i] > slope[seed])) seed = i;
  }
  if (seed < 0) return null;
  const down = (i) => { const x = elev[i - k] - elev[i + k], y = elev[i - k * w] - elev[i + k * w], n = Math.hypot(x, y) || 1; return [x / n, y / n]; };
  const [dx, dy] = down(seed), sx = seed % w, sy = (seed / w) | 0, out = new Uint8Array(w * h), todo = [seed];
  let steepest = 0;
  out[seed] = 1;
  while (todo.length) {
    const i = todo.pop(), x = i % w, y = (i / w) | 0;
    steepest = Math.max(steepest, slope[i]);
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const nx = x + a, ny = y + b, j = ny * w + nx;
      if (nx < k || ny < k || nx >= w - k || ny >= h - k || out[j] || slope[j] < FOOT) continue;
      if (Math.abs((nx - sx) * dy - (ny - sy) * dx) * cell > WIDE) continue;
      const [ex, ey] = down(j);
      if (ex * dx + ey * dy < TURN) continue;
      out[j] = 1; todo.push(j);
    }
  }
  return steepest >= MAX_SLOPE ? out : null; // under 45° the usual rules already allow it
}
/** Cost per metre of booting up a chosen face. It rises with the angle, so the line still takes the gentler part of it. */
const faceCost = (deg) => 4 + (deg - 35) ** 2 / 40;

export const TRAIL = 1, ROAD = 2;
const WAY = [1, 0.5, 0.45];  // open ground, trail, road
const TREES = 3;             // extra cost of a cell fully covered by trees 3 m or taller
const CREEK = 1.5;           // travelling in or across a creek bed
const SIDEHILL = 2;          // per unit of sideways tilt beyond about 9 degrees
const CLIMB = 10, DROP = 3;  // metres of easy travel that one metre up or down is worth

/** Marks the cells under polylines given in grid pixels: [{code, pts:[[x,y],...]}]. */
export function burnLines(lines, w, h, out = new Uint8Array(w * h)) {
  for (const { code, pts } of lines) {
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.max(1, Math.ceil(2 * Math.hypot(bx - ax, by - ay)));
      for (let k = 0; k <= n; k++) {
        const x = Math.floor(ax + ((bx - ax) * k) / n), y = Math.floor(ay + ((by - ay) * k) / n);
        if (x >= 0 && y >= 0 && x < w && y < h) out[y * w + x] = Math.max(out[y * w + x], code);
      }
    }
  }
  return out;
}

/** 3x3 mean, twice. Takes the pixel noise out before heights are used to count climbing. */
export function soften(e, w, h) {
  let a = e;
  for (let pass = 0; pass < 2; pass++) {
    const b = new Float32Array(a);
    for (let y = 1; y < h - 1; y++) for (let x = 1, i = y * w + 1; x < w - 1; x++, i++) {
      b[i] = (a[i - w - 1] + a[i - w] + a[i - w + 1] + a[i - 1] + a[i] + a[i + 1] + a[i + w - 1] + a[i + w] + a[i + w + 1]) / 9;
    }
    a = b;
  }
  return a;
}

/** Penalty for skinning steeper than about 12 degrees along the track itself. */
export function gradeCost(g) {
  const over = Math.abs(g) - 0.21;
  return over <= 0 ? 1 : 1 + (g > 0 ? 3 : 1.5) * over;
}

/** Bordered z13 heights -> routing grid. step=2 averages height but keeps the MAX slope. */
export function buildGrid(h, w, hgt, cell, step, { trees, ways, creeks } = {}) {
  const s = slopeFromHeights(h, w, hgt, () => cell);
  const gw = Math.floor(w / step), gh = Math.floor(hgt / step);
  const elev = new Float32Array(gw * gh), slope = new Float32Array(gw * gh), mean = new Float32Array(gw * gh);
  const tree = new Float32Array(gw * gh), way = new Uint8Array(gw * gh), creek = new Uint8Array(gw * gh);
  for (let r = 0; r < gh; r++) for (let c = 0; c < gw; c++) {
    let e = 0, m = 0, t = 0, sum = 0;
    const o = r * gw + c;
    for (let a = 0; a < step; a++) for (let b = 0; b < step; b++) {
      e += h[(r * step + a + 1) * (w + 2) + c * step + b + 1];
      const i = (r * step + a) * w + c * step + b;
      m = Math.max(m, s[i]);
      sum += s[i];
      if (trees) t += trees[i] / 255;
      if (ways) way[o] = Math.max(way[o], ways[i]);
      if (creeks) creek[o] = Math.max(creek[o], creeks[i]);
    }
    elev[o] = e / (step * step);
    slope[o] = m;
    mean[o] = sum / (step * step);
    tree[o] = t / (step * step);
  }
  const even = soften(elev, gw, gh);
  return { elev: even, slope, mean, shape: shapeOf(even, slope, gw, gh, cell * step), tree, way, creek, w: gw, h: gh, cell: cell * step };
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

/** Returns an array of [col,row] or null when nothing under MAX_SLOPE connects the points. `ends` are the chosen steep faces under
 *  the start and the end, if any, open up to `top` degrees. */
export function findPath(grid, start, end, ends = [], top = FACE_TOP) {
  const faces = ends.filter(Boolean);
  const { elev, slope, tree, way, creek, w, h, cell } = grid;
  const N = w * h, S = start[1] * w + start[0], E = end[1] * w + end[0];
  const near = Math.ceil(40 / cell);
  const base = new Float32Array(N), boot = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let { cost: c, boot: b } = groundCost(grid, i);
    if (b > 0.3) boot[i] = b;
    if (slope[i] >= 35 && slope[i] <= top && faces.some((f) => f[i])) { c = Math.min(c, faceCost(slope[i])); boot[i] = 1; } // straight up, on foot
    if (c === Infinity) {
      const x = i % w, y = (i / w) | 0;
      const byEnd = [start, end].some((p, k) => !(ends[k] && slope[i] > top) && Math.abs(p[0] - x) <= near && Math.abs(p[1] - y) <= near);
      if (byEnd) c = 200;
    }
    if (way[i]) c = Math.min(c, 3) * WAY[way[i]]; // a trail or road is a proven way across steep ground
    else c *= (1 + TREES * tree[i]) * (creek[i] ? CREEK : 1);
    if (elev[i] < 1 && !way[i]) c = Infinity; // tidewater
    base[i] = c;
  }
  if (base[S] === Infinity || base[E] === Infinity) return null;
  const g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), done = new Uint8Array(N);
  const E0 = elev[E], least = Math.min(...WAY);
  const height = (d) => (d > 0 ? CLIMB * d : -DROP * d);
  // Never more than the true remaining cost, so the answer is still the cheapest one.
  const goal = (c, r) => Math.hypot(c - end[0], r - end[1]) * cell * least + height(E0 - elev[r * w + c]);
  const tan = new Float32Array(N);
  for (let i = 0; i < N; i++) tan[i] = Math.tan((Math.min(slope[i], 60) * Math.PI) / 180);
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
      if (m.dc * m.dr && !m.via.length && faces.some((q) => q[i] || q[j]) && (base[i + m.dc] === Infinity || base[j - m.dc] === Infinity)) continue; // no cutting a cliff's corner on a chosen face
      if (f === Infinity) continue;
      const d = Math.hypot(m.dc, m.dr) * cell;
      const dz = elev[j] - elev[i], grade = dz / d;
      if (!way[i] || !way[j]) {
        // How much the ground tilts across the direction of travel: long sidehills cost more.
        const t = (tan[i] + tan[j]) / 2, across = Math.sqrt(Math.max(0, t * t - grade * grade));
        f *= (1 + (gradeCost(grade) - 1) * (1 - (boot[i] + boot[j]) / 2)) * (1 + SIDEHILL * Math.max(0, across - 0.15)); // booting goes straight up
      }
      const cost = g[i] + d * f + height(dz);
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
export function smooth(path, grid, faces = []) {
  const at = ([c, r]) => grid.slope[Math.round(r) * grid.w + Math.round(c)];
  const wood = ([c, r]) => grid.tree[Math.round(r) * grid.w + Math.round(c)];
  /** Beside a cliff on a chosen face the line stays exactly where the search put it. */
  const tight = ([c, r]) => {
    const x = Math.round(c), y = Math.round(r);
    if (!faces.some((f) => f?.[y * grid.w + x])) return false;
    for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (grid.slope[(y + b) * grid.w + x + a] > FACE_TOP) return true;
    return false;
  };
  let p = path;
  for (let pass = 0; pass < 2; pass++) {
    p = p.map((q, i) => {
      if (!i || i === p.length - 1 || grid.way[Math.round(q[1]) * grid.w + Math.round(q[0])] || tight(q)) return q;
      const n = [0, 1].map((k) => (p[i - 1][k] + 2 * q[k] + p[i + 1][k]) / 4);
      return at(n) <= Math.max(at(q), 25) && wood(n) <= wood(q) + 0.1 ? n : q;
    });
  }
  return p;
}

/** Statistics measured on the line that is drawn, sampled about every half cell. */
export function routeStats(path, grid, faces = []) {
  const { elev, slope, tree, way, w, h, cell } = grid;
  const height = (c, r) => {
    const x = Math.min(Math.floor(c), w - 2), y = Math.min(Math.floor(r), h - 2), a = c - x, b = r - y, i = y * w + x;
    return (elev[i] * (1 - a) + elev[i + 1] * a) * (1 - b) + (elev[i + w] * (1 - a) + elev[i + w + 1] * a) * b;
  };
  const s = { distance: 0, gain: 0, loss: 0, maxSlope: 0, maxOffWay: 0, over30: 0, over35: 0, onFace: 0, maxFace: 0, onWay: 0, inTrees: 0 };
  let last = height(...path[0]), ref = last;
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1], path[i]];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) * cell, n = Math.max(1, Math.ceil((2 * len) / cell));
    for (let k = 1; k <= n; k++) {
      const c = a[0] + ((b[0] - a[0]) * k) / n, r = a[1] + ((b[1] - a[1]) * k) / n;
      const e = height(c, r), d = len / n, at = Math.round(r) * w + Math.round(c), sl = slope[at];
      s.distance += Math.hypot(d, e - last);
      last = e;
      if (Math.abs(e - ref) >= 3) { // ignore bumps under 3 m so noise is not counted as climbing
        if (e > ref) s.gain += e - ref; else s.loss += ref - e;
        ref = e;
      }
      s.maxSlope = Math.max(s.maxSlope, sl);
      if (way[at]) s.onWay += d;
      else {
        s.maxOffWay = Math.max(s.maxOffWay, sl);
        if (tree[at] >= 0.5) s.inTrees += d;
      }
      if (sl >= 30) s.over30 += d;
      if (sl >= 35) s.over35 += d;
      if (sl >= MAX_SLOPE && !way[at] && faces.some((f) => f[at])) { s.onFace += d; s.maxFace = Math.max(s.maxFace, sl); }
    }
  }
  s.hours = (s.distance / 1000 + s.gain / 100) / 4; // Munter method, uphill skinning rate 4
  return s;
}

// ---- terrain flags along a finished path ----
const RAY = Array.from({ length: 16 }, (_, k) => [Math.sin((k * Math.PI) / 8), -Math.cos((k * Math.PI) / 8)]);
const REACH = 1500, ALPHA = Math.tan((20 * Math.PI) / 180), START = 25;

/**
 * Could an avalanche from above reach this cell? Looks up to 1,500 m in 16 directions for ground
 * of 30° to 60° that faces the cell, adds up to 25 m or more of height, has no ridge in between,
 * and stands at 20° or more above it (the usual reach of a large slide). A screening rule, not a runout model.
 */
export function slopesAbove(grid, c, r) {
  const { elev, slope, w, h, cell } = grid, e0 = elev[r * w + c];
  for (const [dx, dy] of RAY) {
    let prev = e0, top = e0, steep = 0;
    for (let d = 2; d * cell <= REACH; d += 2) {
      const x = Math.round(c + dx * d), y = Math.round(r + dy * d);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) break;
      const i = y * w + x, e = elev[i], rise = (e - prev) / (2 * cell), sl = slope[i];
      prev = e;
      top = Math.max(top, e);
      if (top - e > 15) break; // a ridge or bench rim shields what lies beyond
      if (sl >= 30 && sl <= 60 && rise >= 0.6 * Math.tan((sl * Math.PI) / 180) && (e - e0) / (d * cell) >= ALPHA) {
        steep += rise * 2 * cell;
        if (steep >= START) return true;
      }
    }
  }
  return false;
}

/** Follows the fall line for up to 250 m: does a 30°+ slope end in ground of 50° or more? */
export function dropBelow(grid, c, r) {
  const { elev, slope, w, h, cell } = grid;
  if (slope[r * w + c] < 30) return false;
  let i = r * w + c, cliff = 0;
  for (let d = 0; d < 250; d += cell) {
    const x = i % w, y = Math.floor(i / w);
    if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) return false;
    let low = i;
    for (const j of [i - w - 1, i - w, i - w + 1, i - 1, i + 1, i + w - 1, i + w, i + w + 1]) if (elev[j] < elev[low]) low = j;
    if (low === i) return false;
    if (slope[low] >= 50) cliff += elev[i] - elev[low];
    if (cliff >= 15) return true;
    i = low;
  }
  return false;
}

/** Ground falling away at 35° or more on both sides within about 30 m. */
export function narrowRidge({ elev, w, h, cell }, c, r) {
  const n = Math.max(1, Math.round(28 / cell)), e = elev[r * w + c];
  if (c < n || r < n || c >= w - n || r >= h - n) return false;
  return [[1, 0], [0, 1], [1, 1], [1, -1]].some(([x, y]) => {
    const need = Math.hypot(x, y) * n * cell * Math.tan((35 * Math.PI) / 180);
    return e - elev[(r + y * n) * w + c + x * n] >= need && e - elev[(r - y * n) * w + c - x * n] >= need;
  });
}

/** Evenly spaced samples of the ground along a path, about every 20 m. */
export function describe(path, grid, faces = []) {
  const { elev, slope, way, w, h, cell } = grid, legs = [0];
  for (let i = 1; i < path.length; i++) legs.push(legs[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]) * cell);
  const total = legs.at(-1), n = Math.max(1, Math.round(total / 20)), samples = [];
  for (let k = 0, i = 1; k <= n; k++) {
    const d = (total * k) / n;
    while (i < legs.length - 1 && legs[i] < d) i++;
    const t = legs[i] > legs[i - 1] ? (d - legs[i - 1]) / (legs[i] - legs[i - 1]) : 0;
    const x = path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t, y = path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t;
    const c = Math.max(1, Math.min(w - 2, Math.round(x))), r = Math.max(1, Math.min(h - 2, Math.round(y))), j = r * w + c;
    const east = elev[j - 1] - elev[j + 1], north = elev[j + w] - elev[j - w]; // downhill direction
    samples.push({ x, y, elev: elev[j], slope: slope[j], aspect: Math.round(((Math.atan2(east, north) * 180) / Math.PI + 360) / 45) % 8,
      way: way[j], face: slope[j] >= MAX_SLOPE && !way[j] && faces.some((f) => f[j]), above: slopesAbove(grid, c, r), drop: dropBelow(grid, c, r), ridge: narrowRidge(grid, c, r) });
  }
  return { samples, spacing: total / n };
}

export function solve({ heights, w, h, cell, step, start, vias = [], end, trees, ways = [], creeks = [] }) {
  const grid = buildGrid(heights, w, h, cell, step, { trees, ways: burnLines(ways, w, h), creeks: burnLines(creeks, w, h) });
  const snap = (p) => [Math.min(grid.w - 1, Math.floor(p[0] / step)), Math.min(grid.h - 1, Math.floor(p[1] / step))];
  const stops = [start, ...vias, end].map(snap);
  const facesAt = (any) => stops.map((p, k) => (k && k < stops.length - 1 ? faceAt(grid, p, any) : null));
  const run = (faces) => { // through the middle points in order, each stretch its own best line
    let path = [];
    for (let k = 1; k < stops.length; k++) {
      const open = [faces[k - 1], faces[k]], leg = findPath(grid, stops[k - 1], stops[k], open);
      if (!leg) { // would steeper ground on the chosen face have let it through?
        const over = open.some(Boolean) ? findPath(grid, stops[k - 1], stops[k], open, 90) : null;
        return over && { tooSteep: Math.max(...over.map(([c, r]) => r * grid.w + c).filter((q) => open.some((f) => f?.[q])).map((q) => grid.slope[q])) };
      }
      path = path.concat(smooth(leg, grid, open).slice(k > 1 ? 1 : 0));
    }
    return path;
  };
  const long = (p) => p.reduce((d, q, k) => (k ? d + Math.hypot(q[0] - p[k - 1][0], q[1] - p[k - 1][1]) : 0), 0);
  let faces = facesAt(false), path = run(faces);
  const whole = facesAt(true);
  if (whole.some((f, k) => f && !faces[k])) { // a point in a groove: the whole face opens only if the groove leads nowhere, or a long way round
    const other = run(whole);
    if (Array.isArray(other) ? !Array.isArray(path) || long(path) > 1.5 * long(other) : !path) { path = other; faces = whole; }
  }
  if (!Array.isArray(path)) return path;
  const all = faces.filter(Boolean), px = (v) => (v + 0.5) * step, { samples, spacing } = describe(path, grid, all);
  return { path: path.map(([c, r]) => [px(c), px(r)]), stats: routeStats(path, grid, all), spacing, samples: samples.map((s) => ({ ...s, x: px(s.x), y: px(s.y) })) };
}
