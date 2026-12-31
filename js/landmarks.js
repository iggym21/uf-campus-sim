// Campus landmarks and sports grounds, modelled by hand on their real footprints: the stadium
// bowl, Century Tower, the arena dome, the bat houses and the well-known sculptures, plus the
// markings on football fields, tracks, ball diamonds and courts.
import * as THREE from 'three';
import { merge, T, TR } from './geo.js';
import { landmarkTexture } from './textures.js';

const Y = 0.075;

function ringShape(flat) {
  const s = new THREE.Shape();
  for (let i = 0; i < flat.length; i += 2) (i ? s.lineTo(flat[i], flat[i + 1]) : s.moveTo(flat[i], flat[i + 1]));
  return s;
}
function flatToPath(flat) {
  const p = new THREE.Path();
  for (let i = 0; i < flat.length; i += 2) (i ? p.lineTo(flat[i], flat[i + 1]) : p.moveTo(flat[i], flat[i + 1]));
  return p;
}
// ShapeGeometry is built in x/y; lay it flat on x/z at height y
function flatShape(shape, y) {
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}
// thin line ribbon along a flat [x,z...] polyline
function lineGeo(flat, w, y, closed) {
  const pos = [];
  const n = flat.length / 2;
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % n;
    const ax = flat[i * 2], az = flat[i * 2 + 1], bx = flat[j * 2], bz = flat[j * 2 + 1];
    const l = Math.hypot(bx - ax, bz - az) || 1;
    const nx = -(bz - az) / l * w / 2, nz = (bx - ax) / l * w / 2;
    pos.push(ax + nx, y, az + nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz, ax + nx, y, az + nz, bx - nx, y, bz - nz, ax - nx, y, az - nz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
function rectPts(ax, inset = 0) {
  const [cx, cz, a, L, W] = ax;
  const ux = Math.cos(a), uz = Math.sin(a), vx = -uz, vz = ux;
  const hl = L / 2 - inset, hw = W / 2 - inset;
  return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].flatMap(([s, t]) => [cx + ux * s + vx * t, cz + uz * s + vz * t]);
}
function circlePts(cx, cz, r, n = 32) {
  const o = [];
  for (let i = 0; i < n; i++) o.push(cx + Math.cos((i / n) * Math.PI * 2) * r, cz + Math.sin((i / n) * Math.PI * 2) * r);
  return o;
}

function stripeTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 8;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, 0, 32, 8);
  g.fillStyle = 'rgba(0,40,0,0.08)'; g.fillRect(32, 0, 32, 8);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}


const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...o });
const vmat = (o = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, ...o });
const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const C = (r0, r1, h, n = 12) => new THREE.CylinderGeometry(r0, r1, h, n);

// ---------------------------------------------------------------- stadium
// A two-deck bowl between the playing field and the outer wall, with four walk-in gates at the
// corners. Angles run clockwise from east (x = east, z = south).
const SEG = 96;
const FIELD = { x: -520.1, z: -124.6, a: 40, b: 67, n: 6 };
const WALL = { x: -531.5, z: -114.8, a: 105, b: 117.5, n: 3.4 };
const GATES = [12, 36, 60, 84]; // segment numbers left open
function oval(o, i) {
  const t = (i / SEG) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
  const r = (Math.abs(c / o.a) ** o.n + Math.abs(s / o.b) ** o.n) ** (-1 / o.n);
  return [o.x + c * r, o.z + s * r];
}
const rim = (i) => { // height of the top row: tallest on the west and east sides
  const t = (i / SEG) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
  return c * c * (c < 0 ? 39 : 36) + s * s * (s < 0 ? 33 : 28);
};

// Swap the single stadium footprint (which covers the field too) for the four stands, so you
// can walk through the gates onto the field, and mark the buildings that get their own model.
export function prepareLandmarks(data) {
  if (data._landmarks) return;
  data._landmarks = true;
  // sculptures modelled below don't need the generic statue as well
  const done = [[-50, -29], [-104, 92], [-614, 0], [267, -303], [-1249, 359], [-655, -141], [115, -178], [-591, -386]];
  data.furn = (data.furn || []).filter((f) => f[0] !== 'a' || !done.some(([x, z]) => Math.hypot(f[1] - x, f[2] - z) < 7));
  const st = data.buildings.find((b) => b.ab === 'STA');
  if (st) {
    GATES.forEach((g, k) => {
      const from = g + 1, to = k < 3 ? GATES[k + 1] : GATES[0] + SEG;
      const ring = [];
      for (let i = from; i <= to; i++) ring.push(...oval(WALL, i));
      for (let i = to; i >= from; i--) ring.push(...oval(FIELD, i));
      const flat = ring.map((v) => Math.round(v * 10) / 10);
      if (k === 0) { st.p = flat; delete st.o; st.custom = 'stadium'; } else data.buildings.push({ ...st, p: flat });
    });
  }
  for (const b of data.buildings) {
    if (b.ab === 'CENT') b.custom = 'tower';
    else if (b.n === 'Bat House') b.custom = 'bats';
    else if (b.ab === 'SOC') b.wh = 9; // walls only: the dome sits on top
  }
}

function buildStadium(group) {
  const pos = [], col = [];
  const con = new THREE.Color('#c9cbcd'), alu = new THREE.Color('#aeb4ba'), org = new THREE.Color('#e2621f'), blu = new THREE.Color('#274b9f'), brick = new THREE.Color('#9d553d');
  const quad = (a, b, c, d, k) => { for (const v of [a, b, c, a, c, d]) { pos.push(...v); col.push(k.r, k.g, k.b); } };
  // rows as [fraction of the way out, height at this point] for a given rim height
  const rows = [];
  for (let r = 0; r <= 15; r++) rows.push([r / 15 * 0.52, 1.5 + (r / 15) * 11.5, 0]);
  rows.push([0.55, 13, 2], [0.55, 17, 2]);
  for (let r = 1; r <= 15; r++) rows.push([0.55 + (r / 15) * 0.43, 17 + (r / 15), 1]);
  const at = (i, r) => {
    const [f, y, up] = rows[r], a = oval(FIELD, i), b = oval(WALL, i);
    const h = up === 1 ? 17 + (y - 17) * (rim(i) - 17) : y;
    return [a[0] + (b[0] - a[0]) * f, h, a[1] + (b[1] - a[1]) * f];
  };
  const open = new Set(GATES);
  const wp = [], wuv = [], wn = [];
  let along = 0;
  for (let i = 0; i < SEG; i++) {
    const w0 = oval(WALL, i), w1 = oval(WALL, i + 1), wl = Math.hypot(w1[0] - w0[0], w1[1] - w0[1]);
    if (open.has(i)) { along += wl; continue; }
    const f0 = oval(FIELD, i), f1 = oval(FIELD, i + 1);
    quad([f0[0], 0, f0[1]], [f1[0], 0, f1[1]], [f1[0], 1.5, f1[1]], [f0[0], 1.5, f0[1]], i % 8 < 4 ? org : blu); // field wall
    const aisle = i % 3 === 0;
    for (let r = 1; r < rows.length; r++) {
      const a = at(i, r - 1), b = at(i + 1, r - 1), c = at(i + 1, r), d = at(i, r);
      const seat = rows[r][2] === 2 ? con : aisle ? con : rows[r][2] === 1 ? ((i >> 2) + (r >> 2)) % 3 === 0 ? blu : alu : (i >> 1) % 4 === 0 ? org : (i >> 1) % 4 === 2 ? blu : alu;
      quad(a, b, [b[0], c[1], b[2]], [a[0], d[1], a[2]], seat); // riser (seat backs)
      quad([a[0], d[1], a[2]], [b[0], c[1], b[2]], c, d, con);  // tread
    }
    const h0 = rim(i), h1 = rim(i + 1), t0 = at(i, rows.length - 1), t1 = at(i + 1, rows.length - 1);
    quad(t0, t1, [w1[0], h1, w1[1]], [w0[0], h0, w0[1]], con);
    quad([w0[0], h0, w0[1]], [w1[0], h1, w1[1]], [w1[0], h1 + 1.3, w1[1]], [w0[0], h0 + 1.3, w0[1]], alu);
    // outer wall, textured separately
    const n = [(w1[1] - w0[1]) / wl, 0, -(w1[0] - w0[0]) / wl];
    for (const [p, y, u] of [[w0, 0, along], [w1, 0, along + wl], [w1, h1, along + wl], [w0, 0, along], [w1, h1, along + wl], [w0, h0, along]]) { wp.push(p[0], y, p[1]); wuv.push(u / 8, y / 7); wn.push(...n); }
    along += wl;
  }
  // the cut faces either side of each gate
  for (const g of GATES) for (const i of [g, g + 1]) {
    for (let r = 1; r < rows.length; r++) { const a = at(i, r - 1), b = at(i, r); quad([a[0], 0, a[2]], [b[0], 0, b[2]], b, [a[0], b[1], a[2]], brick); }
    const e = at(i, rows.length - 1), w = oval(WALL, i);
    quad([e[0], 0, e[2]], [w[0], 0, w[1]], [w[0], rim(i), w[1]], e, brick);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const bowl = new THREE.Mesh(g, vmat({ side: THREE.DoubleSide, roughness: 0.7 }));
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
  wg.setAttribute('normal', new THREE.Float32BufferAttribute(wn, 3));
  wg.setAttribute('uv', new THREE.Float32BufferAttribute(wuv, 2));
  const wall = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ map: landmarkTexture('stadium'), roughness: 0.85, side: THREE.DoubleSide }));
  // press box and suites over the west stand, scoreboards behind each end, light towers
  const parts = [
    [B(13, 9, 104), T(-628, 43.5, -114), '#e3e5e8'], [B(0.4, 2.6, 100), T(-621.3, 42.5, -114), '#2b3f57'], [B(0.4, 2.2, 100), T(-621.3, 46, -114), '#2b3f57'],
    [B(9, 6, 92), T(-431, 38, -114), '#e3e5e8'], [B(0.4, 3, 88), T(-435.7, 38, -114), '#2b3f57'],
    [B(44, 15, 2), T(-520, 38, 0), '#20262e'], [B(1.4, 30, 1.4), T(-534, 15, 0.8), '#565f6a'], [B(1.4, 30, 1.4), T(-506, 15, 0.8), '#565f6a'],
    [B(34, 11, 2), T(-520, 41, -230), '#20262e'],
  ];
  for (const x of [-634, -428]) for (const z of [-60, -168]) parts.push([C(0.5, 0.8, 62, 8), T(x, 31, z), '#aab1b8'], [B(1, 5, 11), T(x, 62, z), '#eef1f4']);
  const extra = new THREE.Mesh(merge(parts), vmat());
  const screen = (w, h, x, y, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: boardTexture() })); m.position.set(x, y, z); m.rotation.y = ry; group.add(m); };
  screen(41, 13, -520, 38, -1.05, Math.PI); screen(31, 9.4, -520, 41, -228.9, 0);
  const turf = [];
  for (let i = 0; i < SEG; i++) turf.push(...oval(FIELD, i));
  const lawn = new THREE.Mesh(flatShape(ringShape(turf), 0.05), mat('#4d9a42', { side: THREE.DoubleSide, roughness: 1 }));
  for (const m of [bowl, wall, extra]) { m.castShadow = m.receiveShadow = true; }
  lawn.receiveShadow = true; lawn.renderOrder = 2;
  group.add(bowl, wall, extra, lawn);
}
let boardT;
function boardTexture() {
  if (boardT) return boardT;
  const c = document.createElement('canvas'); c.width = 512; c.height = 160;
  const x = c.getContext('2d');
  x.fillStyle = '#0b1c3f'; x.fillRect(0, 0, 512, 160);
  x.fillStyle = '#e8641f'; x.fillRect(0, 0, 512, 10); x.fillRect(0, 150, 512, 10);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '900 78px Archivo, Arial, sans-serif'; x.fillText('THE SWAMP', 256, 84, 480);
  boardT = new THREE.CanvasTexture(c); boardT.colorSpace = THREE.SRGBColorSpace;
  return boardT;
}

// ---------------------------------------------------------------- Century Tower
// 157 ft of red brick: corner piers, tall slotted bays and an open belfry for the carillon
function buildTower(group, b) {
  let x = 0, z = 0;
  for (let i = 0; i < 8; i += 2) { x += b.p[i] / 4; z += b.p[i + 1] / 4; }
  const W = 9.2, H = 47.9, BR = '#a4553b', DK = '#8b4631', ST = '#ddd3bf', GL = '#33404d';
  const P = [[B(W - 1, 37, W - 1), T(0, 18.5, 0), BR], [B(W + 0.8, 1, W + 0.8), T(0, 0.5, 0), ST]];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.push([B(1.9, H - 1.4, 1.9), T(sx * (W / 2 - 0.95), (H - 1.4) / 2, sz * (W / 2 - 0.95)), BR]);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, s = Math.sin(a), c = Math.cos(a);
    const on = (w, h, d, u, y, out, colr) => P.push([B(w, h, d), T(s * out + c * u, y, c * out - s * u, a), colr]);
    for (const u of [-1.55, 0, 1.55]) {
      on(0.78, 29, 0.12, u, 19.5, W / 2 - 0.46, GL);            // tall slot of windows
      for (let y = 7; y < 34; y += 2.4) on(0.86, 0.28, 0.2, u, y, W / 2 - 0.44, ST);
      on(0.24, 8.6, 0.5, u, 41.4, W / 2 - 0.4, ST);             // belfry mullions
    }
    for (const u of [-2.35, -0.78, 0.78, 2.35]) on(0.5, 33, 0.5, u, 19, W / 2 - 0.45, DK);
    on(W - 3.6, 1.1, 0.9, 0, 36.6, W / 2 - 0.45, ST);
    on(W - 3.6, 1.2, 0.9, 0, 46, W / 2 - 0.45, BR);
    on(2.2, 3, 0.2, 0, 1.9, W / 2 - 0.35, GL);                  // doors
    on(3, 0.5, 0.7, 0, 3.7, W / 2 - 0.3, ST);
  }
  P.push([B(W + 0.3, 0.5, W + 0.3), T(0, H - 1.1, 0), ST], [B(W - 0.4, 0.9, W - 0.4), T(0, H - 0.5, 0), DK]);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) P.push([C(0, 0.75, 1.8, 4), T(sx * 3.6, H + 0.7, sz * 3.6, Math.PI / 4), ST]);
  // the bells you can see through the openings
  for (const [bx, by, bz, r] of [[-1.7, 39.6, -1.3, 0.9], [1.6, 39.6, 1.2, 0.9], [1.3, 42.4, -1.6, 0.65], [-1.5, 42.4, 1.5, 0.65], [0, 44.2, 0, 0.5]]) P.push([C(r * 0.45, r, r * 1.5, 14), T(bx, by, bz), '#7d6232']);
  const m = new THREE.Mesh(merge(P), vmat({ roughness: 0.9 }));
  m.position.set(x, 0, z); m.castShadow = m.receiveShadow = true;
  group.add(m);
  return { x, z, r: W / 2 };
}

// ---------------------------------------------------------------- the arena's pale ribbed roof
function buildDome(group, b) {
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (let i = 0; i < b.p.length; i += 2) { x0 = Math.min(x0, b.p[i]); x1 = Math.max(x1, b.p[i]); z0 = Math.min(z0, b.p[i + 1]); z1 = Math.max(z1, b.p[i + 1]); }
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, rx = (x1 - x0) / 2 - 5, rz = (z1 - z0) / 2 - 1;
  const prof = [[1.0, 0], [0.99, 1.6], [0.9, 5.2], [0.76, 9], [0.58, 12.2], [0.36, 14.6], [0.16, 15.7], [0.15, 17.2], [0, 17.6]].map(([r, y]) => new THREE.Vector2(r, y));
  const dome = new THREE.Mesh(new THREE.LatheGeometry(prof, 40).scale(rx, 1, rz), mat('#e6e8ea', { roughness: 0.55, side: THREE.DoubleSide, flatShading: true }));
  dome.position.set(cx, b.wh + 0.4, cz);
  const ribs = [];
  for (let k = 0; k < 20; k++) {
    const t = (k / 20) * Math.PI * 2;
    for (let j = 1; j < 6; j++) {
      const a = prof[j - 1], c = prof[j];
      const p = new THREE.Vector3(Math.cos(t) * rx * a.x, a.y, Math.sin(t) * rz * a.x), q = new THREE.Vector3(Math.cos(t) * rx * c.x, c.y, Math.sin(t) * rz * c.x);
      const d = q.clone().sub(p), m = new THREE.Matrix4().compose(p.clone().add(q).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()), new THREE.Vector3(1, 1, 1));
      ribs.push([B(0.7, d.length() + 0.3, 0.7), m]);
    }
  }
  const rm = new THREE.Mesh(merge(ribs), mat('#c3c9cf'));
  rm.position.copy(dome.position);
  for (const m of [dome, rm]) { m.castShadow = m.receiveShadow = true; group.add(m); }
}

// Raised bat houses on their posts beside Lake Alice
function buildBatHouse(P, b) {
  let x = 0, z = 0; const n = b.p.length / 2;
  for (let i = 0; i < n; i++) { x += b.p[i * 2] / n; z += b.p[i * 2 + 1] / n; }
  let l = 0, a = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n, dx = b.p[j * 2] - b.p[i * 2], dz = b.p[j * 2 + 1] - b.p[i * 2 + 1], d = Math.hypot(dx, dz); if (d > l) { l = d; a = Math.atan2(-dz, dx); } }
  const L = Math.max(5, Math.min(l, 11)), D = 4.6;
  const at = (u, y, v) => T(x + Math.cos(a) * u + Math.sin(a) * v, y, z - Math.sin(a) * u + Math.cos(a) * v, a);
  P.push([B(L, 2.6, D), at(0, 6.6, 0), '#8b6b4a']);
  for (let u = -L / 2 + 0.4; u < L / 2; u += 0.8) P.push([B(0.08, 2.6, D + 0.06), at(u, 6.6, 0), '#705439']);
  for (const s of [-1, 1]) P.push([new THREE.BoxGeometry(L + 0.8, 0.14, D * 0.62).rotateX(s * 0.62), at(0, 8.7, s * D * 0.25), '#737a80']);
  P.push([B(L - 0.1, 1.5, D * 0.5), at(0, 8.2, 0), '#8b6b4a']);
  for (const u of [-L / 2 + 0.4, 0, L / 2 - 0.4]) for (const v of [-D / 2 + 0.3, D / 2 - 0.3]) P.push([C(0.16, 0.18, 5.4, 8), at(u, 2.7, v), '#5d4934']);
}

// ---------------------------------------------------------------- sculptures at their mapped spots
function gator(P, x, z, ry, s, c) {
  const at = (u, y, v, r = 0) => T(x + (Math.sin(ry) * u + Math.cos(ry) * v) * s, y * s, z + (Math.cos(ry) * u - Math.sin(ry) * v) * s, ry + r);
  const bx = (w, h, d, u, y, v, r) => P.push([B(w * s, h * s, d * s), at(u, y, v, r), c]);
  P.push([B(1.7 * s, 0.7, 5.6 * s), T(x, 0.35, z, ry), '#c9c2b4']);
  const y0 = 0.7 / s;
  bx(0.9, 0.55, 2.0, 0, y0 + 0.55, 0); bx(0.7, 0.42, 1.0, -1.4, y0 + 0.45, 0.1, 0.15); bx(0.4, 0.3, 1.2, -2.3, y0 + 0.4, 0.35, 0.35);
  bx(0.7, 0.4, 0.7, 1.25, y0 + 0.75, 0); bx(0.5, 0.16, 1.1, 2.0, y0 + 0.72, 0); bx(0.5, 0.12, 1.0, 1.95, y0 + 0.5, 0);
  for (const u of [0.75, -0.75]) for (const v of [-0.6, 0.6]) bx(0.3, 0.5, 0.35, u, y0 + 0.25, v);
  for (let u = -0.9; u < 1; u += 0.3) bx(0.12, 0.14, 0.16, u, y0 + 0.88, 0);
}
function figure(P, x, z, ry, c, ball) {
  const at = (u, y, v, rx = 0) => T(x + Math.sin(ry) * u + Math.cos(ry) * v, y, z + Math.cos(ry) * u - Math.sin(ry) * v, ry);
  P.push([B(1.6, 1.1, 1.6), T(x, 0.55, z, ry), '#b7ab98'], [B(1.75, 0.15, 1.75), T(x, 1.1, z, ry), '#d8cfbf']);
  P.push([C(0.13, 0.16, 1.05, 8), at(0.12, 1.7, -0.2), c], [C(0.13, 0.16, 1.05, 8), at(-0.12, 1.7, 0.2), c], [B(0.62, 0.8, 0.34), at(0, 2.55, 0), c], [new THREE.SphereGeometry(0.19, 10, 8), at(0.03, 3.2, 0), c]);
  P.push([C(0.08, 0.1, 0.75, 6), at(0.12, 2.55, -0.4), c], [C(0.08, 0.1, 0.75, 6), at(ball ? 0.05 : 0.12, ball ? 3.15 : 2.55, 0.4), c]);
  if (ball) P.push([new THREE.SphereGeometry(0.15, 8, 6).scale(1, 0.8, 1.5), at(0, 3.6, 0.42), c]);
}
function buildSculptures(group, data, solid) {
  const P = [], BZ = '#6b5a3a';
  // "The Potato": the big chert boulder in Turlington Plaza
  const rock = new THREE.IcosahedronGeometry(1.5, 3), rp = rock.attributes.position;
  for (let i = 0; i < rp.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(rp, i);
    const k = 1 + 0.12 * Math.sin(v.x * 2.3 + v.y * 1.7) + 0.09 * Math.sin(v.z * 3.1 - v.y * 2.2);
    rp.setXYZ(i, v.x * k * 1.25, v.y * k * 0.82, v.z * k);
  }
  rock.computeVertexNormals();
  P.push([rock, T(-50, 1.05, -29, 0.5), '#a3927a'], [C(2.3, 2.4, 0.18, 24), T(-50, 0.09, -29), '#cfc6b6']); solid(-50, -29, 1.7);
  // "French Fries" (Alachua): two clusters of yellow beams that lean together into a gateway on
  // the walk up to Marston. Beams are given end to end: a = across the walk, b = along it, y = up.
  const spot = ([a, y, b]) => new THREE.Vector3(-103 + (a + b) * Math.SQRT1_2, y, 91 + (a - b) * Math.SQRT1_2), UP = new THREE.Vector3(0, 1, 0);
  const beam = (p, q) => {
    const v = spot(p), w = spot(q), d = w.clone().sub(v), len = d.length();
    P.push([B(0.42, len, 0.42), new THREE.Matrix4().compose(v.add(w).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), new THREE.Vector3(1, 1, 1)), '#e8b31c']);
  };
  beam([-5.4, 0, 0.4], [0.5, 5.9, 0]); beam([5.4, 0, -0.4], [-0.6, 5.4, 0.2]); // the arch
  for (const e of [-1, 1]) {
    beam([e * 4.4, 0.6, 0.3], [e * 5.4, 9, 1.1]); beam([e * 4.1, 0.5, -0.4], [e * 3.5, 8, -1]); beam([e * 4.6, 0.8, 0], [e * 6.3, 7, -0.7]);
    beam([e * 2.2, 0, 0.9], [e * 6, 3.9, -0.6]); beam([e * 6.6, 0, 0.8], [e * 3, 3.4, -0.7]); beam([e * 4.4, 0, -2], [e * 4.2, 3.2, 1.4]);
    const c = spot([e * 4.4, 0, 0]); solid(c.x, c.z, 1.5);
  }
  gator(P, -614, 0, 0, 1.25, '#4c5e43'); solid(-614, 0, 1.8);
  gator(P, 267, -303, 0.6, 1.1, '#5b6e4c'); solid(267, -303, 1.6);
  gator(P, -1249, 359, 0.3, 0.9, '#5b6e4c');
  for (const [x, z] of [[-655, -137], [-655, -142], [-654, -146.5]]) { figure(P, x, z, -Math.PI / 2, BZ, true); solid(x, z, 1); }
  figure(P, 115, -178, 0, BZ, false); solid(115, -178, 1);
  figure(P, -590, -386, 0, BZ, false); figure(P, -592.4, -386, 0, BZ, false); solid(-591, -386, 1.6);
  // the 34th Street Wall, repainted by students almost every night
  const cols = ['#e4572e', '#2e86ab', '#f2b134', '#7d53de', '#3a9d6a', '#e84a8a', '#f4f1e8', '#233d7b'];
  for (let i = 0; i < 56; i++) { const h = 2.6 + Math.sin((i / 55) * Math.PI) * 0.9; P.push([B(0.5, h, 2.02), T(-2807, h / 2, 264 + i * 2), cols[(i * 5 + (i >> 2)) % 8]]); }
  for (const b of data.buildings) if (b.custom === 'bats') buildBatHouse(P, b);
  const m = new THREE.Mesh(merge(P), vmat({ roughness: 0.75 }));
  m.castShadow = m.receiveShadow = true;
  group.add(m);
}

export function buildLandmarks(group, data, solid) {
  const by = (ab) => data.buildings.find((b) => b.ab === ab);
  if (by('STA')) buildStadium(group);
  if (by('SOC')) buildDome(group, by('SOC'));
  buildSculptures(group, data, solid);
  return by('CENT') ? buildTower(group, by('CENT')) : null;
}

// ---------------------------------------------------------------- sports markings
function numberTexture(n) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 96;
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.font = '800 86px Archivo, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(n[0] + ' ' + n[1], 64, 52, 124);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 4;
  return t;
}
export function buildSports(group, sports) {
  const flat = (color, off, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off, ...o });
  const M = { white: flat('#f8fafc', -3), tartan: flat('#b8503a', -2), grass: flat('#4f9a47', -2), clay: flat('#b9794a', -2), blue: flat('#2f5fa8', -3), green: flat('#3f7f56', -3), sand: flat('#e3d3a6', -3), court: flat('#8d949b', -3), org: flat('#d9601f', -3), navy: flat('#24458f', -3), yellow: flat('#f2c230', 0) };
  const stripes = new THREE.MeshBasicMaterial({ map: stripeTexture(), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const acc = new Map(); // one merged mesh per material keeps draw calls low
  const add = (g, m) => { let a = acc.get(m); if (!a) acc.set(m, (a = [])); a.push([g]); };
  const posts = [];
  const nums = {};
  const frame = (ax) => { const [cx, cz, a] = ax, ux = Math.cos(a), uz = Math.sin(a); return (s, t) => [cx + ux * s - uz * t, cz + uz * s + ux * t]; };
  const line = (P, pts, w = 0.06, closed = false, m = M.white) => add(lineGeo(pts.flatMap(([s, t]) => P(s, t)), w, Y + 0.02, closed), m);
  const box = (P, s0, t0, s1, t1, w) => line(P, [[s0, t0], [s1, t0], [s1, t1], [s0, t1]], w, true);
  const fill = (P, s0, t0, s1, t1, m, y = Y) => add(flatShape(ringShape([[s0, t0], [s1, t0], [s1, t1], [s0, t1]].flatMap(([s, t]) => P(s, t))), y), m);
  const net = (P, half, h) => { const a = P(0, -half), b = P(0, half), ry = Math.atan2(-(b[1] - a[1]), b[0] - a[0]); posts.push([B(half * 2, 0.75, 0.03), T((a[0] + b[0]) / 2, h - 0.38, (a[1] + b[1]) / 2, ry), '#e7eaee']); for (const p of [a, b]) posts.push([C(0.05, 0.05, h, 6), T(p[0], h / 2, p[1]), '#3b424b']); };
  for (const s of sports || []) {
    if (s.k === 'track') {
      const sh = ringShape(s.p);
      if (s.h) sh.holes.push(flatToPath(s.h));
      add(flatShape(sh, Y - 0.005), M.tartan);
      if (s.h) add(flatShape(ringShape(s.h), Y - 0.005), M.grass);
      for (const ln of s.lanes) add(lineGeo(ln, 0.06, Y + 0.02, true), M.white);
      add(lineGeo(s.p, 0.08, Y + 0.02, true), M.white);
    } else if (s.k === 'football') {
      // 100 yards between the goal lines plus two 10-yard end zones, 160 ft wide
      const P = frame(s.ax), yd = 0.9144, L = 60 * yd, W = 24.38;
      const g = flatShape(ringShape(rectPts([s.ax[0], s.ax[1], s.ax[2], 120 * yd, W * 2])), Y - 0.01);
      const [cx, cz, a] = s.ax, ux = Math.cos(a), uz = Math.sin(a), pos = g.attributes.position, uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) uv[i * 2] = ((pos.getX(i) - cx) * ux + (pos.getZ(i) - cz) * uz) / (20 * yd);
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const sm = new THREE.Mesh(g, stripes); sm.renderOrder = 3; group.add(sm);
      fill(P, -L, -W, -50 * yd, W, M.navy, Y - 0.005); fill(P, 50 * yd, -W, L, W, M.org, Y - 0.005);
      box(P, -L, -W, L, W, 0.25);
      for (let y = -50; y <= 50; y += 5) line(P, [[y * yd, -W], [y * yd, W]], 0.11);
      for (let y = -49; y < 50; y++) if (y % 5) for (const t of [-W + 0.6, -6.1, 6.1, W - 0.6]) line(P, [[y * yd, t - 0.3], [y * yd, t + 0.3]], 0.1);
      for (let y = -40; y <= 40; y += 10) for (const sd of [-1, 1]) {
        const n = String(50 - Math.abs(y)), [x, z] = P(y * yd, sd * (W - 8));
        const m = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 2.7).rotateX(-Math.PI / 2), (nums[n] ||= new THREE.MeshStandardMaterial({ map: numberTexture(n), transparent: true, alphaTest: 0.4, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })));
        m.position.set(x, Y + 0.02, z); m.rotation.y = -a + (sd > 0 ? 0 : Math.PI); m.renderOrder = 4; m.receiveShadow = true; group.add(m);
      }
      for (const e of [-1, 1]) { // goalposts
        const [x, z] = P(e * (L + 1), 0), ry = -a + Math.PI / 2;
        posts.push([C(0.09, 0.09, 3.05, 8), T(x, 1.5, z), '#f2c230'], [B(5.64, 0.14, 0.14), T(x, 3.05, z, ry), '#f2c230']);
        for (const t of [-2.82, 2.82]) { const [px, pz] = P(e * (L + 1), t); posts.push([C(0.06, 0.06, 7, 6), T(px, 6.5, pz), '#f2c230']); }
      }
    } else if (s.k === 'field') {
      const P = frame(s.ax), l = Math.min(s.ax[3] / 2 - 2, 52), w = Math.min(s.ax[4] / 2 - 2, 34);
      box(P, -l, -w, l, w, 0.1);
      line(P, [[0, -w], [0, w]], 0.1);
      line(P, Array.from({ length: 32 }, (_, i) => [Math.cos(i / 16 * Math.PI) * Math.min(9.15, w / 3), Math.sin(i / 16 * Math.PI) * Math.min(9.15, w / 3)]), 0.1, true);
      for (const e of [-1, 1]) {
        line(P, [[e * l, -Math.min(20, w * 0.6)], [e * (l - 14), -Math.min(20, w * 0.6)], [e * (l - 14), Math.min(20, w * 0.6)], [e * l, Math.min(20, w * 0.6)]], 0.1);
        const ry = -s.ax[2] + Math.PI / 2, [bx, bz] = P(e * l, 0);
        posts.push([B(7.3, 0.1, 0.1), T(bx, 2.44, bz, ry), '#f8fafc']);
        for (const t of [-3.65, 3.65]) { const [x, z] = P(e * l, t); posts.push([B(0.1, 2.44, 0.1), T(x, 1.22, z), '#f8fafc']); }
      }
    } else if (s.k === 'diamond') {
      // home plate, the angle to centre field, and the base distance
      const [hx, hz, a] = s.home, b = s.base, P = frame([hx, hz, a]);
      const arc = (r, n = 20) => Array.from({ length: n + 1 }, (_, i) => { const t = -Math.PI / 4 + (i / n) * (Math.PI / 2); return [Math.cos(t) * r, Math.sin(t) * r]; });
      const poly = (pts, m, y) => add(flatShape(ringShape(pts.flatMap(([u, v]) => P(u, v))), y), m);
      const d = b * Math.SQRT1_2;
      poly([[-2.5, -2.5], ...arc(b * 1.62), [-2.5, 2.5]], M.clay, Y - 0.01);
      if (b > 20) poly([[4, 0], [d + 1, -d + 4], [2 * d - 3.5, 0], [d + 1, d - 4]], M.grass, Y - 0.004); // grass infield on baseball diamonds only
      for (const sd of [-1, 1]) line(P, [[0.5, sd * 0.5], [Math.min(s.r, 100) * Math.SQRT1_2, sd * Math.min(s.r, 100) * Math.SQRT1_2]], 0.09);
      for (const [u, v] of [[0, 0], [d, -d], [2 * d, 0], [d, d]]) { const [x, z] = P(u, v); posts.push([B(0.45, 0.08, 0.45), T(x, Y + 0.06, z, -a + Math.PI / 4), '#ffffff']); }
      const [mx, mz] = P(b * 0.94, 0);
      posts.push([C(1.2, 2.4, 0.2, 20), T(mx, 0.12, mz), '#b9794a']);
      // backstop: posts and rails behind home plate
      for (let i = -3; i <= 3; i++) { const t = Math.PI + i * 0.3, [x, z] = P(Math.cos(t) * 9, Math.sin(t) * 9); posts.push([C(0.06, 0.06, 5, 6), T(x, 2.5, z), '#6d757e']); if (i < 3) { const t2 = t + 0.15, [x2, z2] = P(Math.cos(t2) * 9, Math.sin(t2) * 9), ry = -(a + t2) + Math.PI / 2; for (const y of [0.4, 2.5, 4.9]) posts.push([B(2.7, 0.05, 0.05), T(x2, y, z2, ry), '#6d757e']); } }
    } else if (s.k === 'court') {
      const P = frame(s.ax), SZ = { tennis: [11.885, 5.485], pickleball: [6.7, 3.05], basketball: [14.3, 7.6], volleyball: [8, 4] };
      const [L0, W0] = SZ[s.t] || SZ.tennis, k = Math.min(1, s.ax[3] / 2 / L0, s.ax[4] / 2 / W0), l = L0 * k, w = W0 * k;
      const sand = s.t === 'volleyball';
      fill(P, -s.ax[3] / 2 - (sand ? 1 : 0.6), -s.ax[4] / 2 - 0.6, s.ax[3] / 2 + (sand ? 1 : 0.6), s.ax[4] / 2 + 0.6, sand ? M.sand : s.t === 'basketball' ? M.court : s.col === 'blue' ? M.blue : M.green);
      box(P, -l, -w, l, w, 0.06);
      if (s.t === 'tennis') { const sw = 4.115 * k, sv = 6.4 * k; for (const t of [-sw, sw]) line(P, [[-l, t], [l, t]], 0.05); for (const e of [-sv, sv]) line(P, [[e, -sw], [e, sw]], 0.05); line(P, [[-sv, 0], [sv, 0]], 0.05); net(P, w + 0.6, 1.0); }
      else if (s.t === 'pickleball') { const kz = 2.13 * k; for (const e of [-1, 1]) { line(P, [[e * kz, -w], [e * kz, w]], 0.05); line(P, [[e * kz, 0], [e * l, 0]], 0.05); } net(P, w + 0.2, 0.9); }
      else if (sand) net(P, w + 0.4, 2.4);
      else {
        line(P, [[0, -w], [0, w]], 0.05);
        line(P, Array.from({ length: 20 }, (_, i) => [Math.cos(i / 10 * Math.PI) * 1.8 * k, Math.sin(i / 10 * Math.PI) * 1.8 * k]), 0.05, true);
        for (const e of [-1, 1]) {
          box(P, e * l, -2.4 * k, e * (l - 5.8 * k), 2.4 * k, 0.05);
          const [x, z] = P(e * (l + 0.3), 0), [x2, z2] = P(e * (l - 0.9), 0), [x3, z3] = P(e * (l - 1.35), 0), ry = -s.ax[2] + Math.PI / 2;
          posts.push([C(0.08, 0.1, 3.4, 8), T(x, 1.7, z), '#454c55'], [B(0.1, 0.1, 1.4), T((x + x2) / 2, 3.3, (z + z2) / 2, ry), '#454c55'], [B(1.8, 1.05, 0.05), T(x2, 3.5, z2, ry), '#f3f5f7'], [new THREE.TorusGeometry(0.23, 0.02, 6, 16).rotateX(Math.PI / 2), T(x3, 3.05, z3), '#e2621f']);
        }
      }
    }
  }
  for (const [m, list] of acc) { const me = new THREE.Mesh(merge(list), m); me.receiveShadow = true; me.renderOrder = m === M.white ? 4 : 3; group.add(me); }
  if (posts.length) { const me = new THREE.Mesh(merge(posts), vmat({ roughness: 0.5 })); me.castShadow = true; group.add(me); }
}
