// The buildings people know by sight, shaped by hand on their measured outlines from photographs.
// Each entry gets its building `b` and a kit `k` that adds walls, roofs and boxes to the scene.
import * as THREE from 'three';

const C = (h) => new THREE.Color(h), WHITE = C('#f7f7f7');
const STONE = C('#ddd3c0'), CONC = C('#c9c5bc'), PANEL = new THREE.Color(1.65, 1.68, 1.73), DARK = C('#2b2826'), BRONZE = C('#4a342b'), DECK = C('#a9a59c'), TILE = C('#8e4a3c');

const area = (r) => { let a = 0; for (let i = 0, n = r.length; i < n; i += 2) { const j = (i + 2) % n; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return a / 2; };
const facing = (r) => { if (area(r) >= 0) return r; const o = []; for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]); return o; };
const rect = (x0, z0, x1, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
const box = (r) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (let i = 0; i < r.length; i += 2) { a = Math.min(a, r[i]); c = Math.max(c, r[i]); b = Math.min(b, r[i + 1]); d = Math.max(d, r[i + 1]); } return [a, b, c, d]; };
// the part of an outline between two x values
function slice(r, x0, x1) {
  const cut = (p, X, keep) => {
    const o = [];
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length, ax = p[i], az = p[i + 1], bx = p[j], bz = p[j + 1], A = keep(ax, X), B = keep(bx, X);
      if (A) o.push(ax, az);
      if (A !== B) { const t = (X - ax) / (bx - ax); o.push(X, az + (bz - az) * t); }
    }
    return o;
  };
  return cut(cut(r, x0, (v, X) => v >= X), x1, (v, X) => v <= X);
}

// flat roof with a coping round the edge
function top(k, ring, y, deck, edge, lip = 0.5) {
  k.cap(ring, y, deck);
  const o = k.grow(ring, 0.18);
  k.plain(o, y - 0.35, y + lip, edge);
  k.plain(facing(ring).length ? k.flip(ring) : ring, y, y + lip, edge);
  k.cap(o, y + lip, edge, [ring]);
}

// square piers standing proud of the walls
function piers(k, ring, every, w, out, y0, y1, color) {
  const r = facing(ring);
  for (let i = 0; i < r.length; i += 2) {
    const j = (i + 2) % r.length, dx = r[j] - r[i], dz = r[j + 1] - r[i + 1], len = Math.hypot(dx, dz);
    if (len < every * 0.8) continue;
    const n = Math.round(len / every), ux = dx / len, uz = dz / len, nx = uz, nz = -ux;
    for (let q = 0; q <= n; q++) {
      const t = Math.max(w / 2, Math.min(len - w / 2, (len * q) / n)), x = r[i] + ux * t, z = r[i + 1] + uz * t, a = w / 2;
      k.wall('brickplain', [x - ux * a - nx * 0.1, z - uz * a - nz * 0.1, x - ux * a + nx * out, z - uz * a + nz * out, x + ux * a + nx * out, z + uz * a + nz * out, x + ux * a - nx * 0.1, z + uz * a - nz * 0.1], y0, y1, { color });
    }
  }
}

// Marston and Computer Sciences are a pair: warm brick, dark ribbon windows, bronze trim
function ribbonBrick(b, k) {
  const deck = DECK;
  k.wall('ribbon', b.p, 0, b.h, { v: 7.6 });
  top(k, b.p, b.h, deck, BRONZE, 0.7);
  for (const t of b.t || []) { k.wall('ribbon', t.p, t.m, t.h, { v: 7.6 }); top(k, t.p, t.h, deck, BRONZE, 0.7); }
}

// Beaty Towers: thirteen storeys of brick panels in a concrete grid, with a pale strip up each long face
function beaty(b, k) {
  const [x0, z0, x1, z1] = box(b.p), x = (x0 + x1) / 2, cream = C('#d9d4c4');
  k.wall('beaty', b.p, 0, b.h, { u: 10, v: (b.h * 2) / 13 });
  k.wall('beatystrip', rect(x - 4, z0 - 0.7, x + 4, z1 + 0.7), 0, b.h + 0.6, { u: 8, v: (b.h * 2) / 13 });
  k.cap(rect(x - 4, z0 - 0.7, x + 4, z1 + 0.7), b.h + 0.6, cream);
  top(k, b.p, b.h, DECK, cream, 0.6);
  for (const t of b.t || []) { k.wall('brickplain', t.p, t.m, t.h); top(k, t.p, t.h, DECK, cream, 0.3); }
}

export const KEY = {
  BEA: beaty,
  BEB: beaty,
  MSL: ribbonBrick,
  CSE: ribbonBrick,

  // Turlington: brick on heavy piers, with a black metal top storey hanging out over the plaza
  TUR(b, k) {
    const [main, hall] = [...(b.t || [])].sort((p, q) => q.h - p.h);
    k.wall('arcade', b.p, 0, b.h, { v: b.h, u: 7 });
    top(k, b.p, b.h, CONC, STONE, 0.4);
    if (hall) { k.wall('brickplain', hall.p, hall.m, hall.h + 1.5); top(k, hall.p, hall.h + 1.5, DECK, STONE); }
    if (!main) return;
    const y = main.h - 4.4, out = k.grow(main.p, 2.4);
    k.wall('ribbon', main.p, main.m, y, { v: 7, color: '#c9a89c' });
    k.under(out, y, C('#d8d2c5'));
    k.wall('seam', out, y, main.h, { u: 6, v: 4.4 });
    top(k, out, main.h, DECK, DARK, 0.3);
  },

  // Reitz Union: open colonnade, a concrete band of offices, then tall glass between brick piers
  REI(b, k) {
    k.wall('reitz', b.p, 0, b.h, { v: b.h, u: 9 });
    piers(k, b.p, 9, 1.5, 0.7, 0, b.h - 1.2, C('#c4a69a'));
    k.plain(k.grow(b.p, 0.95), b.h - 1.6, b.h + 0.5, CONC);
    k.cap(k.grow(b.p, 0.95), b.h + 0.5, DECK);
    k.under(k.grow(b.p, 0.95), b.h - 1.6, CONC);
    for (const t of b.t || []) {
      k.wall(t.h > 28 ? 'ribbon' : 'brickplain', t.p, t.m, t.h, { v: 7 });
      top(k, t.p, t.h, DECK, CONC);
    }
  },

  // Library West: gabled brick bays and a glass front to University Avenue, the 1967 stacks behind
  LBW(b, k) {
    const h = b.h, p = b.p, at = (i) => [p[i * 2], p[i * 2 + 1]];
    k.wall('gothic', p, 0, h, { u: 9, v: h });
    k.cap(p, h, DECK);
    k.plain(k.grow(p, 0.35), h - 0.9, h + 0.15, STONE);
    k.cap(k.grow(p, 0.35), h + 0.15, STONE, [p]);
    for (const t of b.t || []) { k.wall('slits', t.p, t.m, t.h, { u: 8, v: 11 }); top(k, t.p, t.h, DECK, STONE); }
    if (p.length / 2 !== 38) return; // the outline has changed: leave the finer work out
    // tiled roof over the north range
    const x0 = at(9)[0], x1 = at(28)[0], z0 = at(12)[1], z1 = at(5)[1];
    k.pitched(rect(x0, z0, x1, z1), [rect(x0 + 9, (z0 + z1) / 2 - 0.4, x1 - 9, (z0 + z1) / 2 + 0.4)], h + 0.2, 5, TILE);
    // glass front between the bays
    const g0 = at(15), g1 = at(21), glass = [g0[0] + 1, g0[1] - 0.4];
    for (const i of [17, 18, 19, 20]) glass.push(at(i)[0], at(i)[1] - 0.5);
    glass.push(g1[0] - 1, g1[1] - 0.4, g1[0] - 1, g1[1] + 1, g0[0] + 1, g0[1] + 1);
    k.wall('glass', glass, 0.6, h - 1.1, { u: 8, v: 8 });
    // the two gables, each with one tall arched window
    for (const [i, j] of [[13, 14], [23, 24]]) {
      const [ax, az] = at(i), [bx, bz] = at(j), w = Math.abs(bx - ax), x = (ax + bx) / 2, z = Math.min(az, bz) - 0.12, rise = w * 0.72;
      k.gable(Math.min(ax, bx), Math.max(ax, bx), z, h, rise, 13, TILE);
      k.arch(x, z - 0.06, Math.min(5, w * 0.62), 2.2, h - 0.6);
    }
  },

  // Malachowsky: folded metal panels with triangular windows, stepping down in glass to the east
  MALA(b, k) {
    const [x0, z0, x1] = box(b.p), X = (f) => x0 + (x1 - x0) * f, H = b.h, metal = C('#aeb6bd');
    const west = slice(b.p, x0 - 1, X(0.7)), mid = slice(b.p, X(0.7), X(0.85)), east = slice(b.p, X(0.85), x1 + 1);
    for (const [r, h] of [[west, H], [mid, H * 0.72], [east, H * 0.55]]) { k.wall('facet', r, 0, h, { u: 13, v: 13.5, color: PANEL }); top(k, r, h, DECK, metal, 0.6); }
    const high = k.grow(slice(b.p, X(0.7), X(0.97)), -3);
    k.wall('glass', high, H * 0.55, H * 0.9, { u: 8, v: 8 });
    const lid = k.grow(high, 2.4);
    k.under(lid, H * 0.9, C('#d5d8da')); k.plain(lid, H * 0.9, H * 0.9 + 0.5, WHITE); k.cap(lid, H * 0.9 + 0.5, C('#d5d8da'));
    // on Museum Road: a big glass bay near the west end and a dark entrance beside it
    const bay = rect(X(0.06), z0 - 0.7, X(0.29), z0 + 1);
    k.under(bay, 3.6, CONC); k.wall('glass', bay, 3.6, 17, { u: 8, v: 6.5 }); k.cap(bay, 17, metal);
    const door = rect(X(0.32), z0 - 0.35, X(0.5), z0 + 1);
    k.wall('glass', door, 0, 8.4, { u: 6, v: 8.4, color: '#7d8894' }); k.cap(door, 8.4, DARK);
  },
};

// The breezeway between Marston and Computer Sciences: open below, bridges and brick above
export function breezeway(b, k) {
  const r = b.p, y0 = 8.2, y1 = 16.4;
  k.wall('bridge', r, y0, y1, { u: 8, v: 4.1 });
  k.under(r, y0, BRONZE);
  k.cap(r, y1, DECK);
}
