// Builds the 3D campus from the compact JSON data and answers spatial queries
// (collision, nearest building, camera occlusion).
import * as THREE from 'three';
import { buildRoadMarkings } from './markings.js';
import { merge, T as TM } from './geo.js';
import { KEY, breezeway } from './keybuildings.js';
import { StreetLife } from './street.js';
import { ParkedCars } from './parked.js';
import { BusFleet, buildStops } from './buses.js';
import { buildSports, buildLandmarks, prepareLandmarks } from './landmarks.js';
import { signTexture, posterTexture, facadeTexture, landmarkTexture, groundFloorTexture, groundTexture, roadTexture, poiIconTexture, labelTexture } from './textures.js';

const CHUNK = 250;
const CELL = 16;
const tick = () => new Promise((r) => setTimeout(r, 0));

function rng(seed) {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const PALETTE = {
  uni: ['#a8573e', '#9c4f39', '#b0634a', '#a65a42', '#b9735a', '#c9b9a0', '#ad6047', '#d8cbb4'],
  res: ['#ebe5da', '#cfd8dc', '#d9b998', '#bccab8', '#f0e3c9', '#c9a68c', '#dfe3e6', '#e4cfb6'],
  com: ['#d4e3f0', '#bccad8', '#e7ebef', '#adc2d6', '#d9dee3', '#c5d6e4'],
  civic: ['#dbc9a8', '#b46a5b', '#e8dfcc', '#c4a27b'],
  util: ['#c2bdb2', '#a3a8ad', '#d3cbbb', '#b5afa4'],
  gen: ['#e4dbcb', '#cbbda9', '#d8d2c6', '#bcae9e', '#e8d8c0', '#c2c7cc'],
};
const ROOF = {
  uni: ['#8d8f93', '#7b7f86', '#9a8f80'], res: ['#9c9ea2', '#b4674c', '#7d8187', '#a95f45'],
  com: ['#8e9399', '#a2a7ad'], civic: ['#7d8288', '#6f7a72'], util: ['#9da1a5', '#8c8f93'], gen: ['#8f9398', '#a3684f', '#9a9da2'],
};

const ROAD_GROUP = {
  motorway: 'road', trunk: 'road', primary: 'road', secondary: 'road', tertiary: 'road', residential: 'road',
  unclassified: 'road', living_street: 'road', unknown: 'service', service: 'service', track: 'path',
  footway: 'foot', pedestrian: 'plaza', steps: 'foot', path: 'path', cycleway: 'cycle',
};
const ROAD_Y = { service: 0.035, road: 0.04, cycle: 0.055, path: 0.05, foot: 0.065, plaza: 0.045 };

function safeColor(c, fallback) {
  try { if (c) return new THREE.Color(c); } catch (e) { /* ignore */ }
  return new THREE.Color(fallback);
}

class Acc {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    if (this.n.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    if (this.uv.length) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.c.length) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (!this.n.length) g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

function toVec2(flat) {
  const out = [];
  for (let i = 0; i < flat.length; i += 2) out.push(new THREE.Vector2(flat[i], flat[i + 1]));
  return out;
}

// Triangulate polygon (outer + holes) into an accumulator at height y, facing up.
function addCap(acc, outer, holes, y, uvScale, color) {
  const o = toVec2(outer);
  const hs = (holes || []).map(toVec2);
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(o, hs); } catch (e) { return; }
  const all = o.concat(...hs);
  for (const t of tris) {
    let [a, b, c] = t.map((i) => all[i]);
    // up-facing: cross((b-a),(c-a)).y must be > 0 in x/z => (bz-az)(cx-ax) - (bx-ax)(cz-az) > 0
    const cr = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y);
    if (cr < 0) [b, c] = [c, b];
    for (const v of [a, b, c]) {
      acc.p.push(v.x, y, v.y);
      acc.n.push(0, 1, 0);
      acc.uv.push(v.x / uvScale, v.y / uvScale);
      if (color) acc.c.push(color.r, color.g, color.b);
    }
  }
}

function addWalls(acc, ring, y0, y1, color, uOff = 0, vScale = 7, vOff = 0, aoBase = true) {
  const n = ring.length / 2;
  let along = uOff;
  for (let i = 0; i < n; i++) {
    const ax = ring[i * 2], az = ring[i * 2 + 1];
    const j = (i + 1) % n;
    const bx = ring[j * 2], bz = ring[j * 2 + 1];
    const dx = bx - ax, dz = bz - az;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = dz / len, nz = -dx / len;
    const u0 = along / 8, u1 = (along + len) / 8;
    along += len;
    const v0 = (y0 - vOff) / vScale, v1 = (y1 - vOff) / vScale;
    const quad = [[ax, y0, az, u0, v0], [bx, y1, bz, u1, v1], [bx, y0, bz, u1, v0], [ax, y0, az, u0, v0], [ax, y1, az, u0, v1], [bx, y1, bz, u1, v1]];
    for (const [x, y, z, u, v] of quad) {
      acc.p.push(x, y, z); acc.n.push(nx, 0, nz); acc.uv.push(u, v);
      const ao = aoBase && y <= y0 + 0.01 ? 0.72 : 1.0;
      acc.c.push(color.r * ao, color.g * ao, color.b * ao);
    }
  }
}

// Outward offset of a closed ring by d metres (mitred, clamped at sharp corners).
function offsetRing(ring, d) {
  const n = ring.length / 2;
  let a2 = 0;
  for (let i = 0; i < n; i++) { const j = (i + 1) % n; a2 += ring[i * 2] * ring[j * 2 + 1] - ring[j * 2] * ring[i * 2 + 1]; }
  const sgn = a2 > 0 ? 1 : -1; // outwards, whichever way the ring runs
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = (i - 1 + n) % n, q = (i + 1) % n;
    const x = ring[i * 2], z = ring[i * 2 + 1];
    let ax = x - ring[p * 2], az = z - ring[p * 2 + 1], bx = ring[q * 2] - x, bz = ring[q * 2 + 1] - z;
    const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1;
    ax /= la; az /= la; bx /= lb; bz /= lb;
    let nx = (az + bz), nz = -(ax + bx);
    const ln = Math.hypot(nx, nz) || 1; nx /= ln; nz /= ln;
    const cos = Math.max(0.35, nx * az - nz * ax);
    out.push(x + sgn * nx * d / cos, z + sgn * nz * d / cos);
  }
  return out;
}
function reverseRing(r) {
  const o = [];
  for (let i = r.length - 2; i >= 0; i -= 2) o.push(r[i], r[i + 1]);
  return o;
}

// Well-known buildings get hand-drawn facades (name prefix -> style).
// Places people steer by: labelled from far away
const MAJOR = /^(Century Tower|Ben Hill Griffin|Exactech|Marston Science|Library West|Smathers Library|University Auditorium|Turlington Hall|J\. Wayne Reitz|The Hub$|Malachowsky|Beaty Towers|Broward (Hall|Dining)|Honors Village Learning|Tigert|Norman Hall|Heavener Hall|Criser|Student Recreation|Southwest Recreation|Newell Hall|Little Hall$|Weil Hall|Computer Sciences|Gator Corner|Hume Hall|Harn Museum|Phillips Center|Powell Hall|Student Health Care|UF Health Shands Hosp|Baughman|Communicore|Weimer Hall|Rawlings Hall|Bat House)/;
// real, but nobody is looking for them
const MINOR = /storage|substation|cooling|chilled|chiller|service building|bus shelter|compressor|power supply|equipment|generator|fiber hut|greenhouse|shed\b|trailer|clarifier|waste|pump|utility|hangar|infrastructure|construction yard|barn\b/i;
const LANDMARKS = [
  [/^(Bryan Hall|Peabody|Keene-Flint|Griffin-Floyd|Anderson Hall|Smathers Library|Newell Hall|Rolfs|Leigh Hall|Walker Hall|Dauer|Ustler|Florida Gym|Matherly|University Auditorium|Student Infirmary|Norman (Hall|Gym)|Buckman|Thomas Hall|Sledd|Fletcher|Murphree|Tigert|Heavener Hall|Hough Hall|Stuzin|Gerson|Benton|Pugh|Farrior|Newins|Scott Family|Criser Hall|Mallory|Yulee|Reid Hall|Broward Hall|North Hall|Weaver|Tolbert|Riker|East Hall|Graham Hall|Simpson|Trusler)/i, 'collegiate'],
  [/^(Weil Hall|Williamson|McCarty Hall|Little Hall$|Turlington|Carleton|J\. Wayne Reitz|Rhines|Rinker|Weimer|Music Building|Marston|Library West|Grinter|Frazier|Reed Lab|Sisler|Bartram|Carr Hall|Fine Arts|Materials Eng|MAE-|Food Science|Bruton|105 Class|Jennings|Hume|Lakeside|Springs|Keys|Larsen|Benton|New Engineering|Black Hall)/i, 'midbrick'],
  [/^(Computer Sciences|Antevy|Communicore|Dental|Bryant Space|Nuclear Sci|Beaty|Physics|New Physics|UF Health Shands Hosp|Chemistry Lab|Biomedical)/i, 'concrete'],
  [/(Wertheim|Harrell|Hernandez|Clinical & Trans|Cancer & Genetics|Nanoscale|Student Recreation|Emerson Alumni|Heavener Football|Honors|Health Shands Cancer|Heart & Vascular|Health Science)/i, 'brickglass'],
  [/Garage/i, 'garage'],
];
const WHITE = new THREE.Color(0.97, 0.97, 0.97);
// In-person wall colors for well-known buildings (name prefix -> colour)
const COLORS = [
  [/^Harn Museum/i, '#dcc9a6'], [/^Phillips Center/i, '#c8a589'], [/^Powell Hall/i, '#cda37f'],
  [/^Baughman Center/i, '#a77b4d'], [/^UF Bookstore/i, '#b0634a'],
];

// Pitched roof from measured data: slopes up from the walls to one or more inner outlines
function addPitched(acc, outer, tops, y, rise, color) {
  const o = toVec2(offsetRing(outer, 0.35)), hs = tops.map(toVec2);
  let tris;
  try { tris = THREE.ShapeUtils.triangulateShape(o, hs); } catch (e) { return false; }
  const all = o.concat(...hs), Y = (i) => (i < o.length ? y : y + rise);
  for (let [a, b, c] of tris) {
    const A = all[a], B = all[b], D = all[c];
    const ux = B.x - A.x, uy = Y(b) - Y(a), uz = B.y - A.y, vx = D.x - A.x, vy = Y(c) - Y(a), vz = D.y - A.y;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (ny < 0) { [b, c] = [c, b]; nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1;
    for (const i of [a, b, c]) { const v = all[i]; acc.p.push(v.x, Y(i), v.y); acc.n.push(nx / l, ny / l, nz / l); acc.uv.push(v.x / 6, v.y / 6); acc.c.push(color.r, color.g, color.b); }
  }
  for (const t of tops) addCap(acc, t, null, y + rise, 6, color);
  return true;
}

function ribbon(acc, pts, w, y, vScale, uAcross = 1) {
  const n = pts.length / 2;
  if (n < 2) return;
  const L = [], R = [], V = [];
  let dist = 0;
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2], z = pts[i * 2 + 1];
    let nx = 0, nz = 0;
    const seg = (a, b) => {
      const dx = pts[b * 2] - pts[a * 2], dz = pts[b * 2 + 1] - pts[a * 2 + 1];
      const l = Math.hypot(dx, dz) || 1;
      return [-dz / l, dx / l];
    };
    if (i > 0) { const [a, b] = seg(i - 1, i); nx += a; nz += b; }
    if (i < n - 1) { const [a, b] = seg(i, i + 1); nx += a; nz += b; }
    const l = Math.hypot(nx, nz) || 1;
    nx /= l; nz /= l;
    let miter = 1;
    if (i > 0 && i < n - 1) {
      const [a, b] = seg(i, i + 1);
      miter = Math.min(2.5, 1 / Math.max(0.2, nx * a + nz * b));
    }
    if (i > 0) dist += Math.hypot(x - pts[i * 2 - 2], z - pts[i * 2 - 1]);
    const h = (w / 2) * miter;
    L.push([x + nx * h, z + nz * h]); R.push([x - nx * h, z - nz * h]); V.push(dist / vScale);
  }
  for (let i = 0; i < n - 1; i++) {
    const a = L[i], b = R[i], c = L[i + 1], d = R[i + 1];
    const q = [[a, 0, V[i]], [d, uAcross, V[i + 1]], [b, uAcross, V[i]], [a, 0, V[i]], [c, 0, V[i + 1]], [d, uAcross, V[i + 1]]];
    // ensure up facing
    const cr = (d[1] - a[1]) * (b[0] - a[0]) - (d[0] - a[0]) * (b[1] - a[1]);
    if (cr < 0) { [q[1], q[2]] = [q[2], q[1]]; [q[4], q[5]] = [q[5], q[4]]; }
    for (const [p, u, v] of q) { acc.p.push(p[0], y, p[1]); acc.n.push(0, 1, 0); acc.uv.push(u, v); }
  }
}

function pointInRing(x, z, r) {
  let inside = false;
  for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) {
    const xi = r[i * 2], zi = r[i * 2 + 1], xj = r[j * 2], zj = r[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function ringArea(r) {
  let a = 0;
  for (let i = 0, n = r.length / 2, j = n - 1; i < n; j = i++) a += r[j * 2] * r[i * 2 + 1] - r[i * 2] * r[j * 2 + 1];
  return Math.abs(a / 2);
}

// The measured ground (tools/add_ground.py): red = lawn or paving, green = how light it is, blue = tree shade
async function loadSurface(mobile) {
  try {
    const img = new Image();
    img.src = 'data/ground.webp';
    await img.decode();
    let src = img;
    if (mobile) {
      src = document.createElement('canvas');
      src.width = 2048; src.height = Math.round((2048 * img.height) / img.width);
      src.getContext('2d').drawImage(img, 0, 0, src.width, src.height);
    }
    const t = new THREE.Texture(src);
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  } catch (e) { return null; } // the drawn lawns are used instead
}

function paintGround(mat, surface, [x0, z0, x1, z1]) {
  const grass = groundTexture('grass'), slab = groundTexture('concrete');
  mat.color.set('#ffffff');
  mat.map = null;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uSurf: { value: surface }, uGrass: { value: grass }, uSlab: { value: slab }, uBox: { value: new THREE.Vector4(x0, z0, x1 - x0, z1 - z0) } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGr;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGr = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vGr; uniform sampler2D uSurf, uGrass, uSlab; uniform vec4 uBox;`)
      .replace('#include <color_fragment>', `
      vec2 st = (vGr - uBox.xy) / uBox.zw;
      vec3 sf = texture2D(uSurf, vec2(st.x, 1.0 - st.y)).rgb;
      float inside = step(0.0, st.x) * step(st.x, 1.0) * step(0.0, st.y) * step(st.y, 1.0);
      sf = mix(vec3(1.0, 0.8, 0.2), sf, inside);
      float w = max(fwidth(sf.r) * 0.8, 0.06);
      float lawn = smoothstep(0.5 - w, 0.5 + w, sf.r);
      vec3 g1 = texture2D(uGrass, vGr / 7.0).rgb * mix(vec3(1.0), texture2D(uGrass, vGr / 31.0).rgb, 0.5);
      // drier where the survey is dull, lush where it is bright, leaf litter under dense trees
      vec3 turf = mix(vec3(0.24, 0.30, 0.10), vec3(0.20, 0.42, 0.10), smoothstep(0.55, 0.95, sf.g));
      turf = mix(vec3(0.20, 0.135, 0.075), turf, smoothstep(0.3, 0.52, sf.g)); // mulch
      turf = mix(turf, vec3(0.20, 0.20, 0.085), sf.b * 0.55);
      vec3 pave = mix(vec3(0.20, 0.20, 0.21), vec3(0.66, 0.62, 0.55), smoothstep(0.35, 0.72, sf.g));
      pave *= texture2D(uSlab, vGr / 3.0).rgb * mix(1.0, 0.82, sf.b);
      diffuseColor.rgb = mix(pave, turf * g1, lawn);
      // a worn edge where grass meets paving
      diffuseColor.rgb *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.32, abs(sf.r - 0.5))) * inside;`);
  };
}

// What a hand-made building is put together from (see keybuildings.js)
function buildKit(ch) {
  const pos = (r) => { let a = 0; for (let i = 0, n = r.length; i < n; i += 2) { const j = (i + 2) % n; a += r[i] * r[j + 1] - r[j] * r[i + 1]; } return a >= 0 ? r : reverseRing(r); };
  const col = (c) => (c ? new THREE.Color(c) : WHITE);
  const quad = (acc, p, uv, n, c) => { for (const i of [0, 1, 2, 0, 2, 3]) { acc.p.push(...p[i]); acc.n.push(...n); acc.uv.push(...uv[i]); acc.c.push(c.r, c.g, c.b); } };
  const acc = (style) => (ch.walls['lm_' + style] ||= new Acc());
  const k = {
    flip: (r) => reverseRing(pos(r)),
    grow: (r, d) => offsetRing(pos(r), d),
    cap: (r, y, c, holes) => addCap(ch.roof, r, holes, y, 6, c),
    plain: (r, y0, y1, c) => addWalls(ch.roof, r === undefined ? [] : r, y0, y1, c, 0, 7, 0, false),
    pitched: (r, tops, y, rise, c) => addPitched(ch.roof, r, tops, y, rise, c),
    wall(style, ring, y0, y1, { u = 8, v = 7, color } = {}) {
      const r = pos(ring), A = acc(style), c = col(color);
      let along = 0;
      for (let i = 0; i < r.length; i += 2) {
        const j = (i + 2) % r.length, ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1], len = Math.hypot(bx - ax, bz - az);
        if (len < 0.05) continue;
        const n = [(bz - az) / len, 0, -(bx - ax) / len], u0 = along / u, u1 = (along + len) / u, v1 = (y1 - y0) / v;
        along += len;
        quad(A, [[ax, y0, az], [ax, y1, az], [bx, y1, bz], [bx, y0, bz]], [[u0, 0], [u0, v1], [u1, v1], [u1, 0]], n, c);
      }
    },
    under(r, y, c) { // a ceiling seen from below
      const t = new Acc(), R = ch.roof;
      addCap(t, r, null, y, 6, c);
      for (let i = 0; i < t.p.length; i += 9) for (const q of [0, 6, 3]) {
        const e = i + q, m = e / 3;
        R.p.push(t.p[e], t.p[e + 1], t.p[e + 2]); R.n.push(0, -1, 0); R.uv.push(t.uv[m * 2], t.uv[m * 2 + 1]); R.c.push(t.c[e], t.c[e + 1], t.c[e + 2]);
      }
    },
    // a gable end facing north at z, with its roof running back `depth`
    gable(x0, x1, z, y, rise, depth, tile) {
      const A = acc('brickplain'), x = (x0 + x1) / 2, z1 = z + depth;
      for (const [q, uv] of [[[x0, y, z], [x0, y]], [[x, y + rise, z], [x, y + rise]], [[x1, y, z], [x1, y]]]) { A.p.push(...q); A.n.push(0, 0, -1); A.uv.push(uv[0] / 8, uv[1] / 7); A.c.push(1, 1, 1); }
      const l = Math.hypot(rise, x - x0), a = rise / l, b = (x - x0) / l, o = 0.4, dy = (o * rise) / (x - x0), stone = new THREE.Color('#ddd3c0');
      quad(ch.roof, [[x0 - o, y - dy, z - 0.3], [x0 - o, y - dy, z1], [x, y + rise, z1], [x, y + rise, z - 0.3]], [[0, 0], [2, 0], [2, 1], [0, 1]], [-a, b, 0], tile);
      quad(ch.roof, [[x, y + rise, z - 0.3], [x, y + rise, z1], [x1 + o, y - dy, z1], [x1 + o, y - dy, z - 0.3]], [[0, 0], [2, 0], [2, 1], [0, 1]], [a, b, 0], tile);
      for (const [p, e] of [[x0 - o, -1], [x1 + o, 1]]) { // stone coping up each slope
        const s = [[p, y - dy, z - 0.31], [x, y + rise, z - 0.31], [x, y + rise - 0.75, z - 0.31], [p, y - dy - 0.75, z - 0.31]];
        quad(ch.roof, e < 0 ? s : [s[1], s[0], s[3], s[2]], [[0, 0], [1, 0], [1, 1], [0, 1]], [0, 0, -1], stone);
      }
    },
    arch(x, z, w, y0, y1) { // tall arched window in a stone surround, facing north
      const put = (W, a, b, zz, A, c, tex) => {
        const pts = [[-W / 2, a], [-W / 2, b - W * 0.22], [-W * 0.36, b - W * 0.07], [0, b], [W * 0.36, b - W * 0.07], [W / 2, b - W * 0.22], [W / 2, a]];
        for (let i = 1; i < pts.length - 1; i++) for (const q of [pts[0], pts[i], pts[i + 1]]) { A.p.push(x + q[0], q[1], zz); A.n.push(0, 0, -1); A.uv.push(q[0] / tex, q[1] / tex); A.c.push(c.r, c.g, c.b); }
      };
      put(w + 0.9, y0 - 0.8, y1 + 0.45, z, ch.roof, new THREE.Color('#ddd3c0'), 6);
      put(w, y0, y1, z - 0.05, acc('glass'), WHITE, 8);
    },
  };
  return k;
}

export class World {
  constructor(scene, data, { mobile = false } = {}) {
    this.scene = scene;
    this.data = data;
    this.mobile = mobile;
    this.group = new THREE.Group();
    this.group.name = 'world-' + data.id;
    scene.add(this.group);
    this.grid = new Map();
    this.segs = [];
    this.treeCircles = [];
    this.labelPool = [];
    this.poiSprites = [];
    this.buses = [];
    this.labelTimer = 0;
    this.t = 0;
  }

  cellKey(cx, cz) { return cx * 73856093 ^ cz * 19349663; }

  addSeg(ax, az, bx, bz, b) {
    const idx = this.segs.length;
    this.segs.push([ax, az, bx, bz, b]);
    const x0 = Math.floor(Math.min(ax, bx) / CELL), x1 = Math.floor(Math.max(ax, bx) / CELL);
    const z0 = Math.floor(Math.min(az, bz) / CELL), z1 = Math.floor(Math.max(az, bz) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const k = this.cellKey(cx, cz);
      let a = this.grid.get(k);
      if (!a) this.grid.set(k, (a = []));
      a.push(idx);
    }
  }

  // a small round obstacle (tree trunk, statue, parked car)
  addSolid(x, z, r) {
    this.treeCircles.push([x, z, r]);
    const k = this.cellKey(Math.floor(x / CELL), Math.floor(z / CELL));
    let a = this.grid.get(k);
    if (!a) this.grid.set(k, (a = []));
    a.push(-this.treeCircles.length);
  }

  async build(progress = () => {}) {
    const d = this.data;
    prepareLandmarks(d);
    const [bx0, bz0, bx1, bz1] = d.bounds;
    this.bounds = d.bounds;

    // ---------- ground ----------
    progress(0.05, 'Laying the ground');
    const gw = bx1 - bx0 + 600, gh = bz1 - bz0 + 600;
    const gtex = groundTexture('concrete').clone();
    gtex.needsUpdate = true;
    gtex.repeat.set(gw / 6, gh / 6);
    const groundMat = new THREE.MeshStandardMaterial({ color: '#a9b98c', map: gtex, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 });
    const surface = await loadSurface(this.mobile);
    if (surface) paintGround(groundMat, surface, d.bounds);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(gw, gh).rotateX(-Math.PI / 2), groundMat);
    ground.position.set((bx0 + bx1) / 2, 0, (bz0 + bz1) / 2);
    ground.receiveShadow = true;
    this.group.add(ground);
    const far = new THREE.Mesh(new THREE.CircleGeometry(9000, 48).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: '#9fb88a', roughness: 1, polygonOffset: true, polygonOffsetFactor: 6, polygonOffsetUnits: 6 }));
    far.position.set((bx0 + bx1) / 2, -0.05, (bz0 + bz1) / 2);
    this.group.add(far);

    // ---------- areas ----------
    progress(0.12, 'Planting lawns and gardens');
    const areaAcc = { green: new Acc(), pitch: new Acc(), paved: new Acc(), water: new Acc(), pool: new Acc(), lot: new Acc() };
    const areaY = { green: 0.02, pitch: 0.025, paved: 0.03, water: 0.028, pool: 0.035, lot: 0.032 };
    this.greens = [];
    for (const a of d.areas) {
      // lawns and plazas come from the measured surface when it has loaded
      if (!surface || (a.c !== 'green' && a.c !== 'paved')) addCap(areaAcc[a.c], a.p, a.o, areaY[a.c], a.c === 'paved' ? 4 : 8);
      if (a.c === 'green') this.greens.push(a);
    }
    const areaMat = {
      green: new THREE.MeshStandardMaterial({ color: '#7db35a', map: groundTexture('grass'), roughness: 1 }),
      pitch: new THREE.MeshStandardMaterial({ color: '#5aa845', map: groundTexture('grass'), roughness: 1 }),
      paved: new THREE.MeshStandardMaterial({ color: '#e0d8ca', map: groundTexture('pavers'), roughness: 0.95 }),
      lot: new THREE.MeshStandardMaterial({ color: '#63676d', map: groundTexture('asphalt'), roughness: 0.95 }),
      water: new THREE.MeshStandardMaterial({ color: '#4c86a8', map: groundTexture('water'), roughness: 0.15, metalness: 0.1 }),
      pool: new THREE.MeshStandardMaterial({ color: '#45c1e6', map: groundTexture('water'), roughness: 0.1 }),
    };
    this.waterMats = [areaMat.water, areaMat.pool];
    for (const k in areaAcc) {
      if (!areaAcc[k].p.length) continue;
      const m = new THREE.Mesh(areaAcc[k].geometry(), areaMat[k]);
      m.receiveShadow = true;
      m.renderOrder = 1;
      this.group.add(m);
    }
    await tick();

    // ---------- roads ----------
    progress(0.22, 'Paving roads and footpaths');
    const roadAcc = {};
    const walk = [];
    for (const r of d.roads) {
      const g = ROAD_GROUP[r.c] || 'service';
      (roadAcc[g] ||= new Acc());
      ribbon(roadAcc[g], r.p, r.w, ROAD_Y[g], g === 'road' ? 12 : 4, g === 'road' ? 1 : r.w / 4);
      if (r.c === 'footway' || r.c === 'path' || r.c === 'pedestrian' || r.c === 'living_street' || r.c === 'steps' || r.c === 'cycleway') walk.push(r.p);
    }
    this.walkLines = walk;
    const rt = roadTexture();
    const roadMat = {
      road: new THREE.MeshStandardMaterial({ color: '#5a5e64', map: rt, roughness: 0.92 }),
      service: new THREE.MeshStandardMaterial({ color: '#6a6e74', map: groundTexture('asphalt'), roughness: 0.95 }),
      foot: new THREE.MeshStandardMaterial({ color: '#e7dfd1', map: groundTexture('pavers'), roughness: 0.95 }),
      plaza: new THREE.MeshStandardMaterial({ color: '#e3d9c6', map: groundTexture('pavers'), roughness: 0.95 }),
      path: new THREE.MeshStandardMaterial({ color: '#d6c49c', map: groundTexture('asphalt'), roughness: 1 }),
      cycle: new THREE.MeshStandardMaterial({ color: '#79a96c', map: groundTexture('asphalt'), roughness: 0.95 }),
    };
    for (const k of ['service', 'road', 'plaza', 'path', 'cycle', 'foot']) {
      if (!roadAcc[k]) continue;
      const m = new THREE.Mesh(roadAcc[k].geometry(), roadMat[k]);
      m.receiveShadow = true;
      m.renderOrder = 2;
      this.group.add(m);
    }
    // lane lines, centre lines, stop and yield lines
    this.buildSteps();
    this.markings = buildRoadMarkings(d);
    this.group.add(this.markings);
    await tick();

    // ---------- buildings ----------
    progress(0.35, 'Raising ' + d.buildings.length.toLocaleString() + ' buildings');
    const chunks = new Map();
    const getChunk = (x, z) => {
      const k = Math.floor(x / CHUNK) + ',' + Math.floor(z / CHUNK);
      let c = chunks.get(k);
      if (!c) chunks.set(k, (c = { walls: {}, roof: new Acc() }));
      return c;
    };
    this.named = [];
    this.bInfo = [];
    const kinds = ['uni', 'res', 'com', 'civic', 'util', 'gen'];
    for (let i = 0; i < d.buildings.length; i++) {
      const b = d.buildings[i];
      const r = rng(i + 7);
      let kind = b.k;
      if (b.h > 38 && kind !== 'uni') kind = 'com';
      const pal = PALETTE[b.k] || PALETTE.gen;
      const base = new THREE.Color(pal[(r() * pal.length) | 0]);
      const col = b.fc ? safeColor(b.fc, base).lerp(base, 0.35) : base.clone();
      if (b.fc) { const hsl = {}; col.getHSL(hsl); col.setHSL(hsl.h, Math.min(hsl.s, 0.55), Math.max(0.28, Math.min(0.86, hsl.l))); }
      else col.offsetHSL(0, 0, (r() - 0.5) * 0.06);
      const roofCol = safeColor(b.rc, (ROOF[b.k] || ROOF.gen)[(r() * 3) | 0]);
      { const q = {}; roofCol.getHSL(q); roofCol.setHSL(q.h, Math.min(q.s, 0.45), Math.max(0.12, q.l)); } // some map tags are pure blue or red
      let cx = 0, cz = 0;
      const n = b.p.length / 2;
      for (let j = 0; j < n; j++) { cx += b.p[j * 2]; cz += b.p[j * 2 + 1]; }
      cx /= n; cz /= n;
      const ch = getChunk(cx, cz);
      const y0 = b.m || 0;
      const h = Math.max(b.wh || b.h, y0 + 2.5);
      if (b.custom) { // modelled in landmarks.js: only its outline is needed here, for collisions and names
        for (let j = 0; j < n; j++) { const k = (j + 1) % n; this.addSeg(b.p[j * 2], b.p[j * 2 + 1], b.p[k * 2], b.p[k * 2 + 1], i); }
        this.bInfo.push({ cx, cz, h: b.h });
        this.named.push(i);
        continue;
      }
      if (b.cp && !b.n && Math.hypot(cx + 87, cz - 75) < 4) breezeway(b, buildKit(ch));
      else if (b.cp) {
        // canopy: thin roof on posts, walk-through
        const y = Math.max(2.8, h);
        addCap(ch.roof, b.p, b.o, y, 6, roofCol);
        addWalls((ch.walls.util ||= new Acc()), b.p, y - 0.35, y, col);
        // steel posts along the edges, so the roof stands on something
        let area = 0;
        for (let j = 0; j < n; j++) { const k = (j + 1) % n; area += b.p[j * 2] * b.p[k * 2 + 1] - b.p[k * 2] * b.p[j * 2 + 1]; }
        const sgn = area > 0 ? 1 : -1, POST = new THREE.Color('#3b4048');
        for (let j = 0; j < n; j++) {
          const k = (j + 1) % n;
          const ax = b.p[j * 2], az = b.p[j * 2 + 1], ex = b.p[k * 2] - ax, ez = b.p[k * 2 + 1] - az;
          const len = Math.hypot(ex, ez);
          if (len < 1.5) continue;
          const steps = Math.max(1, Math.ceil(len / 7));
          for (let s = 0; s < steps; s++) {
            let px = ax + (ex * s) / steps, pz = az + (ez * s) / steps;
            const dx = cx - px, dz = cz - pz, dl = Math.hypot(dx, dz) || 1;
            px += (dx / dl) * 0.6; pz += (dz / dl) * 0.6;
            const q = 0.14, ring = sgn > 0 ? [px - q, pz - q, px + q, pz - q, px + q, pz + q, px - q, pz + q] : [px - q, pz + q, px + q, pz + q, px + q, pz - q, px - q, pz - q];
            addWalls(ch.roof, ring, 0, y - 0.3, POST, 0, 7, 0, false);
          }
        }
      } else {
        if (KEY[b.ab]) KEY[b.ab](b, buildKit(ch));
        else {
        const uOff = r() * 8;
        const lm = b.s ? [null, b.s] : b.n ? LANDMARKS.find(([re]) => re.test(b.n)) : null;
        const known = b.n ? COLORS.find(([re]) => re.test(b.n)) : null;
        if (known) col.set(known[1]);
        const style = lm ? 'lm_' + lm[1] : kind;
        const wc = lm ? WHITE : col;
        // ground-floor band: shopfronts, lobbies, stone plinths
        let gf = null;
        if (y0 < 0.5 && h >= 7 && kind !== 'util' && !lm) {
          gf = kind === 'res' ? 'res' : kind === 'uni' || kind === 'civic' ? 'uni' : (kind === 'com' || h >= 9) ? 'shop' : null;
        }
        const GF = 4.2;
        const wy0 = gf ? GF : y0;
        if (gf) {
          addWalls((ch.walls['gf_' + gf] ||= new Acc()), b.p, 0, GF, col, uOff, GF, 0, true);
          for (const hole of b.o || []) addWalls(ch.walls['gf_' + gf], hole, 0, GF, col, uOff, GF, 0, true);
        }
        addWalls((ch.walls[style] ||= new Acc()), b.p, wy0, h, wc, uOff, 7, 0, !gf);
        for (const hole of b.o || []) addWalls(ch.walls[style], hole, wy0, h, wc, uOff, 7, 0, !gf);
        const old = lm && lm[1] === 'collegiate';
        const tile = new THREE.Color(old ? '#a24e35' : roofCol), deck = old ? new THREE.Color('#9a5a45') : roofCol;
        const pitched = !!b.rf && addPitched(ch.roof, b.p, b.rf, h, b.rr, tile);
        if (!pitched) addCap(ch.roof, b.p, b.o, h, 6, deck);
        // measured wings and towers standing on the lowest roof
        for (const t of b.t || []) {
          for (const rg of [t.p, ...(t.o || [])]) addWalls(ch.walls[style], rg, t.m, t.h, wc, uOff, 7, 0, false);
          if (t.rf && addPitched(ch.roof, t.p, t.rf, t.h, t.rr, tile)) continue;
          addCap(ch.roof, t.p, t.o, t.h, 6, deck);
          const cc = lm ? new THREE.Color('#e7dfcf') : col.clone().lerp(WHITE, 0.45), off = offsetRing(t.p, 0.2);
          addWalls(ch.roof, off, t.h - 0.4, t.h + 0.45, cc, 0, 7, 0, false);
          addWalls(ch.roof, reverseRing(t.p), t.h, t.h + 0.45, cc.clone().multiplyScalar(0.8), 0, 7, 0, false);
          addCap(ch.roof, off, [t.p], t.h + 0.45, 6, cc);
        }
        // cornice / parapet: a slightly projecting band with a capping
        if (!pitched && !b.t && h >= 6 && b.p.length <= 400) {
          const cc = (lm ? new THREE.Color('#e7dfcf') : col.clone().lerp(WHITE, 0.45));
          const off = offsetRing(b.p, h > 20 ? 0.32 : 0.22);
          const top = h + (h > 20 ? 0.7 : 0.45);
          addWalls(ch.roof, off, h - (h > 20 ? 0.6 : 0.4), top, cc, 0, 7, 0, false);
          addWalls(ch.roof, reverseRing(b.p), h, top, cc.clone().multiplyScalar(0.8), 0, 7, 0, false);
          addCap(ch.roof, off, [b.p], top, 6, cc);
        }
        if (y0 > 0.5) addCap(ch.roof, b.p, b.o, y0, 6, col); // underside of overhang (approx)
        }
        if (y0 < 3) {
          const rings = [b.p, ...(b.o || [])];
          for (const rg of rings) {
            const m = rg.length / 2;
            for (let j = 0; j < m; j++) {
              const k = (j + 1) % m;
              this.addSeg(rg[j * 2], rg[j * 2 + 1], rg[k * 2], rg[k * 2 + 1], i);
            }
          }
        }
      }
      this.bInfo.push({ cx, cz, h: Math.max(h, b.h, ...(b.t || []).map((t) => t.h)) });
      if (b.n) this.named.push(i);
      if (i % 800 === 0) { progress(0.35 + 0.35 * (i / d.buildings.length), 'Raising buildings'); await tick(); }
    }
    const wallMats = {};
    const styles = new Set();
    for (const [, c] of chunks) for (const k in c.walls) styles.add(k);
    for (const k of styles) {
      const map = k.startsWith('lm_') ? landmarkTexture(k.slice(3)) : k.startsWith('gf_') ? groundFloorTexture(k.slice(3)) : facadeTexture(k);
      const glassy = k === 'com' || k === 'lm_glass';
      const m = new THREE.MeshStandardMaterial({
        map, bumpMap: map, bumpScale: 1.2, vertexColors: true,
        roughness: glassy ? 0.3 : 0.85, metalness: glassy ? 0.3 : 0.0, envMap: glassy ? window.__envMap : null, envMapIntensity: 0.9,
      });
      // Tint only the wall, not the glass: windows are the bluish texels of the facade texture.
      m.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `
          #ifdef USE_MAP
            float wmask = clamp((sampledDiffuseColor.b - sampledDiffuseColor.r) * 5.0, 0.0, 1.0);
          #else
            float wmask = 0.0;
          #endif
          diffuseColor.rgb = mix(diffuseColor.rgb * vColor, diffuseColor.rgb * 1.15 * (0.75 + 0.25 * length(vColor) / 1.4), wmask);
        `);
      };
      wallMats[k] = m;
    }
    const roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, map: groundTexture('concrete') });
    this.buildingMeshes = [];
    for (const [, c] of chunks) {
      for (const k in c.walls) {
        const m = new THREE.Mesh(c.walls[k].geometry(), wallMats[k]);
        m.castShadow = true; m.receiveShadow = true;
        this.group.add(m);
        this.buildingMeshes.push(m);
      }
      if (c.roof.p.length) {
        const m = new THREE.Mesh(c.roof.geometry(), roofMat);
        m.castShadow = true; m.receiveShadow = true;
        this.group.add(m);
        this.buildingMeshes.push(m);
      }
    }
    await tick();

    // ---------- trees ----------
    progress(0.75, 'Growing trees');
    this.buildTrees();
    this.buildShrubs();
    await tick();
    progress(0.82, 'Lighting streets');
    this.street = new StreetLife(this, this.mobile);
    await tick();

    // ---------- POIs, stops ----------
    progress(0.86, 'Mapping shops, food and stops');
    this.stopNames = {};
    for (const sp of d.spawns) if (sp.t === 'stop') this.stopNames[sp.st] = sp.n;
    this.buildPOIs();
    buildStops(this);
    this.buildLabels();
    this.buildSigns();
    await tick();
    progress(0.93, 'Parking cars');
    this.parked = new ParkedCars(this, this.mobile);
    this.fleet = new BusFleet(this, this.mobile);
    progress(0.96, 'Building the Swamp');
    buildSports(this.group, d.sports);
    this.tower = buildLandmarks(this.group, d, (x, z, r) => this.addSolid(x, z, r));
    this.ready = true;
    progress(1, 'Ready');
  }

  // Outdoor stairs: pale treads with a dark edge, and a handrail down each side of the longer ones
  buildSteps() {
    const treads = [], rails = [], tone = '#cfc8ba';
    const box = (w, h, l) => new THREE.BoxGeometry(w, h, l);
    for (const r of this.data.roads) {
      if (r.c !== 'steps') continue;
      for (let i = 2; i < r.p.length; i += 2) {
        const ax = r.p[i - 2], az = r.p[i - 1], dx = r.p[i] - ax, dz = r.p[i + 1] - az, len = Math.hypot(dx, dz);
        if (len < 0.8) continue;
        const yaw = Math.atan2(dx, dz), n = Math.min(60, Math.floor(len / 0.42)), at = (t, side) => [ax + dx * t + (dz / len) * side, az + dz * t - (dx / len) * side];
        for (let k = 0; k < n; k++) {
          const [x, z] = at((k + 0.5) / n, 0);
          treads.push([box(2.6, 0.03, (len / n) * 0.7), TM(x, 0.085, z, yaw), k % 2 ? tone : '#dcd6c9']);
        }
        if (len < 2) continue;
        for (const side of [-1.35, 1.35]) {
          const [mx, mz] = at(0.5, side);
          rails.push([box(0.05, 0.05, len), TM(mx, 0.95, mz, yaw), '#3b4048']);
          for (const t of [0.02, 0.98]) { const [x, z] = at(t, side); rails.push([box(0.05, 0.95, 0.05), TM(x, 0.475, z), '#3b4048']); }
        }
      }
    }
    if (!treads.length) return;
    const m = new THREE.Mesh(merge([...treads, ...rails]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }));
    m.receiveShadow = true;
    this.group.add(m);
  }

  // Beds and hedges, where the survey found low planting
  buildShrubs() {
    const q = this.data.shrubs || [], n = q.length / 3;
    if (!n) return;
    const geo = merge([[new THREE.IcosahedronGeometry(0.75, 1).scale(1.1, 0.75, 1.1), TM(0, 0.5, 0), '#4f8238'], [new THREE.IcosahedronGeometry(0.5, 0).scale(1, 0.8, 1), TM(0.5, 0.42, 0.3), '#5f9440']]);
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }), n);
    const m = new THREE.Matrix4(), rot = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color(), r = rng(41);
    for (let i = 0; i < n; i++) {
      const h = Math.min(2, q[i * 3 + 2]), w = 0.8 + r() * 0.5;
      im.setMatrixAt(i, m.compose(new THREE.Vector3(q[i * 3], 0, q[i * 3 + 1]), rot.setFromAxisAngle(up, r() * 6.28), new THREE.Vector3(w, h / 1.06, w)));
      im.setColorAt(i, c.setHSL(0.2 + r() * 0.12, 0.3, 0.75 + r() * 0.2));
    }
    im.castShadow = !this.mobile; im.receiveShadow = true;
    im.frustumCulled = false;
    this.group.add(im);
  }

  buildTrees() {
    const d = this.data;
    // measured from the air: position and height of each tree, tallest first (tools/add_lidar.py)
    const pts = d.trees;
    // ---- tidy: no trees on roads, in parking stalls or inside walls ----
    const bays = new Set(), stl = d.stalls || [];
    for (let i = 0; i < stl.length; i += 4) bays.add(Math.round(stl[i] / 3) + ':' + Math.round(stl[i + 1] / 3));
    const roadIdx = this.roadIndex();
    const kept = [];
    let moved = 0, dropped = 0;
    for (let i = 0; i < pts.length; i += 3) {
      let x = pts[i], z = pts[i + 1];
      if (this.mobile && i % 2 && pts[i + 2] < 9) continue; // phones: thin out the small ones
      const hit = roadIdx.nearest(x, z);
      if (hit && hit.d < hit.w / 2 + 0.8) {
        // a street tree mapped on the carriageway: move it to the curb on its side of the road
        const off = hit.w / 2 + 1.3;
        x = hit.px + hit.nx * off; z = hit.pz + hit.nz * off;
        const again = roadIdx.nearest(x, z);
        if (again && again.d < again.w / 2 + 0.8) { dropped++; continue; }
        moved++;
      }
      if (bays.has(Math.round(x / 3) + ':' + Math.round(z / 3))) { dropped++; continue; }
      if (this.insideBuilding(x, z) || this.hitsBuilding(x, z, 1.6)) { dropped++; continue; }
      kept.push(x, z, pts[i + 2]);
    }
    this.treeStats = { moved, dropped };
    const n = kept.length / 3;

    // ---- the trees you see around Gainesville, mixed by a seeded random so the layout is stable ----
    const G = ['#4f8a3a', '#5d9a42', '#457d38'], ico = (r, sx, sy, sz) => new THREE.IcosahedronGeometry(r, 1).scale(sx, sy, sz);
    const cyl = (a, b, h) => new THREE.CylinderGeometry(a, b, h, 6);
    const TR = (x, y, z, rx, rz) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(1, 1, 1));
    const fronds = [];
    for (let i = 0; i < 11; i++) {
      const a = (i / 11) * Math.PI * 2, dn = i % 2 ? -0.75 : -0.15;
      fronds.push([new THREE.BoxGeometry(2.3, 0.05, 0.62).translate(1.15, 0, 0).rotateZ(dn).rotateY(a), TM(0, 6.5, 0), i % 2 ? '#5f8f3f' : '#74a648']);
    }
    const KINDS = [
      // live oak: short trunk, low spreading limbs, a wide dark crown
      { geo: merge([[cyl(0.2, 0.33, 3), TM(0, 1.5, 0), '#5b4a3c'], [cyl(0.12, 0.22, 3.6), TR(1.3, 3.5, 0, 0, -0.95), '#5b4a3c'], [cyl(0.12, 0.22, 3.6), TR(-1.3, 3.5, 0.3, 0.2, 0.95), '#5b4a3c'], [ico(2.9, 1.25, 0.72, 1.25), TM(0, 5.6, 0), G[2]], [ico(2.1, 1.2, 0.7, 1.1), TM(2.6, 4.8, 0.7), G[0]], [ico(2.1, 1.1, 0.7, 1.2), TM(-2.4, 4.9, -0.9), G[0]], [ico(1.8, 1.1, 0.7, 1.1), TM(0.3, 5.0, 2.5), G[1]]]) },
      // laurel oak, sweetgum, maple: rounder and taller
      { geo: merge([[cyl(0.13, 0.21, 3.6), TM(0, 1.8, 0), '#6b5847'], [ico(2.3, 1, 1.15, 1), TM(0, 5.6, 0), G[1]], [ico(1.6, 1, 1, 1), TM(0.9, 7.2, 0.4), '#68a64a']]) },
      // longleaf and slash pine: tall bare trunk with tufts at the top
      { geo: merge([[cyl(0.1, 0.19, 11.5), TM(0, 5.75, 0), '#7d5a44'], [ico(1.5, 1.2, 0.62, 1.2), TM(0.3, 11.8, 0), '#4c7d43'], [ico(1.25, 1.2, 0.6, 1.2), TM(-0.9, 10.5, 0.5), '#437339'], [ico(1.05, 1.2, 0.6, 1.2), TM(1.0, 9.8, -0.6), '#4c7d43'], [ico(0.8, 1, 0.8, 1), TM(0, 12.7, 0), '#5a8d4e']]) },
      // sabal palm, the state tree
      { geo: merge([[cyl(0.18, 0.22, 6.4), TM(0, 3.2, 0), '#8a7a66'], [ico(0.5, 1, 0.9, 1), TM(0, 6.4, 0), '#6f8f42'], ...fronds]) },
    ];
    const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, flatShading: true });
    // far away, a trunk and one or two blobs are enough
    const low = (r, sx, sy, sz) => new THREE.IcosahedronGeometry(r, 0).scale(sx, sy, sz), pole = (r, h) => new THREE.CylinderGeometry(r, r, h, 3, 1, true);
    const FAR = [
      merge([[pole(0.4, 4), TM(0, 2, 0), '#5b4a3c'], [low(3.6, 1.35, 0.72, 1.35), TM(0, 5.2, 0), G[0]]]),
      merge([[pole(0.26, 4), TM(0, 2, 0), '#6b5847'], [low(2.6, 1, 1.3, 1), TM(0, 6, 0), G[1]]]),
      merge([[pole(0.22, 11), TM(0, 5.5, 0), '#7d5a44'], [low(1.8, 1.1, 1.1, 1.1), TM(0, 11.3, 0), '#48793f']]),
      merge([[pole(0.2, 6.4), TM(0, 3.2, 0), '#8a7a66'], [low(1.9, 1.1, 0.4, 1.1), TM(0, 6.3, 0), '#6b9a45']]),
    ];
    const rr = rng(5);
    // one instanced mesh per kind and 400 m tile, so off-screen and far-away trees cost nothing
    const tiles = new Map(), TILE = 220;
    for (let i = 0; i < n; i++) {
      const x = kept[i * 3], z = kept[i * 3 + 1], ht = kept[i * 3 + 2], v = rr();
      // the survey gives the height; the kind is a fair guess from it
      let kind = ht >= 19 ? (v < 0.6 ? 2 : 1) : ht >= 9 ? (v < 0.5 ? 0 : v < 0.86 ? 1 : 2) : v < 0.45 ? 1 : v < 0.75 ? 0 : 3;
      if (kind === 0 && this.hitsBuilding(x, z, 5.5)) kind = ht > 12 ? 2 : 3; // no wide crowns poking through walls
      const tallest = [7.7, 8.8, 13.3, 7.4][kind];
      const sc = Math.min(1.9, Math.max(0.5, Math.pow(ht / tallest, 0.75)));
      const key = Math.floor(x / TILE) + ':' + Math.floor(z / TILE);
      let t = tiles.get(key);
      if (!t) tiles.set(key, (t = KINDS.map(() => [])));
      t[kind].push([x, z, sc, ht / tallest / sc, rr() * 6.28, rr()]);
      this.addSolid(x, z, 0.34 * sc);
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    this.treeTiles = [];
    for (const [key, t] of tiles) {
      const [gx, gz] = key.split(':').map(Number);
      t.forEach((list, ki) => {
        if (!list.length) return;
        const near = new THREE.InstancedMesh(KINDS[ki].geo, leafMat, list.length);
        list.forEach(([x, z, sc, tall, rot, tone], i) => {
          near.setMatrixAt(i, m.compose(pv.set(x, 0, z), q.setFromAxisAngle(up, rot), sv.set(sc, sc * tall, sc)));
          near.setColorAt(i, c.setHSL(0.18 + tone * 0.12, 0.25, 0.78 + tone * 0.16));
        });
        const far = new THREE.InstancedMesh(FAR[ki], leafMat, list.length);
        far.instanceMatrix = near.instanceMatrix; far.instanceColor = near.instanceColor;
        for (const im of [near, far]) { im.castShadow = im.receiveShadow = im === near; im.computeBoundingSphere(); im.visible = im === far; this.group.add(im); }
        this.treeTiles.push([near, far, (gx + 0.5) * TILE, (gz + 0.5) * TILE]);
      });
    }
    this.treeCount = n;
  }

  // Spatial index of the carriageways (not footpaths): nearest(x, z) gives the closest
  // point on a road centreline, its width, and the unit normal pointing towards (x, z)
  roadIndex() {
    if (this._roadIdx) return this._roadIdx;
    const CARS = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'trunk', 'living_street', 'service']);
    const grid = new Map(), C = 24;
    const segs = [];
    for (const r of this.data.roads) {
      if (!CARS.has(r.c)) continue;
      const w = r.w || 6;
      for (let i = 2; i < r.p.length; i += 2) {
        const sgi = segs.push([r.p[i - 2], r.p[i - 1], r.p[i], r.p[i + 1], w]) - 1;
        const x0 = Math.min(r.p[i - 2], r.p[i]) - w, x1 = Math.max(r.p[i - 2], r.p[i]) + w;
        const z0 = Math.min(r.p[i - 1], r.p[i + 1]) - w, z1 = Math.max(r.p[i - 1], r.p[i + 1]) + w;
        for (let gx = Math.floor(x0 / C); gx <= Math.floor(x1 / C); gx++) for (let gz = Math.floor(z0 / C); gz <= Math.floor(z1 / C); gz++) {
          const k = gx + ',' + gz; let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(sgi);
        }
      }
    }
    const nearest = (x, z) => {
      let best = null;
      for (const i of grid.get(Math.floor(x / C) + ',' + Math.floor(z / C)) || []) {
        const [ax, az, bx, bz, w] = segs[i];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
        // compare by how far inside the road edge the point is
        if (!best || d - w / 2 < best.d - best.w / 2) {
          let nx = x - px, nz = z - pz;
          if (d < 0.05) { const l = Math.sqrt(l2); nx = dz / l; nz = -dx / l; } else { nx /= d; nz /= d; }
          best = { d, w, px, pz, nx, nz };
        }
      }
      return best;
    };
    return (this._roadIdx = { nearest });
  }

  // Where to stand a place's marker: out on the footpath in front of the building, never
  // inside or against a wall (shops are mapped at a point inside their building)
  markerSpot(p) {
    if (p._m) return p._m;
    let x = p.x, z = p.z;
    if (this.insideBuilding(x, z)) {
      const w = this.nearestWall(x, z, 40);
      if (w) { x = w.x - w.nx * 2.4; z = w.z - w.nz * 2.4; }
    } else {
      const w = this.nearestWall(x, z, 2.4);
      if (w) { x = w.x + w.nx * 2.4; z = w.z + w.nz * 2.4; }
    }
    if (this.insideBuilding(x, z)) { x = p.x; z = p.z; }
    return (p._m = { x, z });
  }

  buildPOIs() {
    const mats = {};
    const all = this.data.pois.concat((this.data.stops || []).map(([x, z, , i]) => ({ c: 'stop', n: this.stopNames[i], x, z, _m: { x, z } })));
    for (const p of all) {
      const m = (mats[p.c] ||= new THREE.SpriteMaterial({ map: poiIconTexture(p.c), depthWrite: false }));
      const s = new THREE.Sprite(m);
      const at = this.markerSpot(p);
      s.position.set(at.x, 3.6, at.z);
      s.scale.set(1.7, 1.7, 1);
      s.userData = { poi: p, baseY: 3.6 + Math.random() * 0.3, ph: Math.random() * 6 };
      s.renderOrder = 10;
      this.group.add(s);
      this.poiSprites.push(s);
    }
    // thin poles under icons
    const poleG = new THREE.CylinderGeometry(0.035, 0.035, 2.8, 5).translate(0, 1.4, 0);
    const poles = new THREE.InstancedMesh(poleG, new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.6 }), this.data.pois.length);
    const mm = new THREE.Matrix4();
    this.data.pois.forEach((p, i) => { const at = this.markerSpot(p); mm.makeTranslation(at.x, 0, at.z); poles.setMatrixAt(i, mm); });
    poles.instanceMatrix.needsUpdate = true;
    poles.computeBoundingSphere();
    this.group.add(poles);
  }

  // Name plaques on the facade each start point faces, with a couple of noticeboard posters
  buildSigns() {
    const d = this.data;
    const geo = new THREE.PlaneGeometry(1, 1);
    const posterMats = [0, 1, 2, 3, 4, 5].map((i) => new THREE.MeshStandardMaterial({ map: posterTexture(i), roughness: 0.8 }));
    const board = new THREE.MeshStandardMaterial({ color: '#2b3442', roughness: 0.7 });
    let pi = 0;
    const doors = [];
    for (const sp of d.spawns) {
      if (sp.t !== 'building' && sp.t !== 'residence') continue;
      // find the wall point nearest the spawn on the target building
      const nb = this.nearestBuilding ? this.nearestBuilding(sp.x, sp.z, 25) : null;
      if (!nb || !nb.b || nb.b.cp) continue;
      const r = nb.b.p;
      let best = null;
      for (let i = 0; i < r.length; i += 2) {
        const j = (i + 2) % r.length;
        const ax = r[i], az = r[i + 1], bx = r[j], bz = r[j + 1];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        if (l2 < 9) continue;
        const t = Math.max(0.15, Math.min(0.85, ((sp.x - ax) * dx + (sp.z - az) * dz) / l2));
        const px = ax + dx * t, pz = az + dz * t, dd = Math.hypot(sp.x - px, sp.z - pz);
        if (!best || dd < best.dd) best = { px, pz, dx, dz, l: Math.sqrt(l2), dd };
      }
      if (!best || best.dd > 30) continue;
      let nx = best.dz / best.l, nz = -best.dx / best.l;
      if (nx * (sp.x - best.px) + nz * (sp.z - best.pz) < 0) { nx = -nx; nz = -nz; }
      const yaw = Math.atan2(nx, nz);
      const name = cleanName(sp.n);
      // main entrance on the side facing the footpath the start point is on
      if (best.l > 3.2 && nb.b.h > 3.4) doors.push(TM(best.px, 0, best.pz, yaw));
      const h = Math.min(nb.b.h - 0.6, 3.75);
      const sign = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: signTexture(name, sp.ab || ''), roughness: 0.6 }));
      sign.scale.set(2.8, 0.62, 1);
      sign.position.set(best.px + nx * 0.06, Math.max(3.35, h), best.pz + nz * 0.06);
      sign.rotation.y = yaw;
      this.group.add(sign);
      if (sp.t === 'building' && best.l > 7) {
        // noticeboard with two posters beside the sign
        const ux = best.dx / best.l, uz = best.dz / best.l;
        const cx = best.px + ux * 2.4 + nx * 0.05, cz = best.pz + uz * 2.4 + nz * 0.05;
        const bd = new THREE.Mesh(geo, board);
        bd.scale.set(1.9, 1.3, 1); bd.position.set(cx, 1.55, cz); bd.rotation.y = yaw;
        this.group.add(bd);
        for (const o of [-0.45, 0.45]) {
          const ps = new THREE.Mesh(geo, posterMats[pi++ % posterMats.length]);
          ps.scale.set(0.78, 1.1, 1);
          ps.position.set(cx + ux * o + nx * 0.02, 1.55, cz + uz * o + nz * 0.02);
          ps.rotation.y = yaw;
          this.group.add(ps);
        }
      }
    }
    if (doors.length) {
      // glass double doors in a dark frame, a canopy, a step and a doormat (local +z faces out)
      const g = merge([
        [new THREE.BoxGeometry(2.5, 2.75, 0.14), TM(0, 1.375, 0.02), '#1f2933'],
        [new THREE.BoxGeometry(1.0, 2.35, 0.05), TM(-0.53, 1.25, 0.1), '#7fa6c4'],
        [new THREE.BoxGeometry(1.0, 2.35, 0.05), TM(0.53, 1.25, 0.1), '#7fa6c4'],
        [new THREE.BoxGeometry(0.04, 0.5, 0.05), TM(-0.12, 1.15, 0.16), '#d7dde3'],
        [new THREE.BoxGeometry(0.04, 0.5, 0.05), TM(0.12, 1.15, 0.16), '#d7dde3'],
        [new THREE.BoxGeometry(3.2, 0.16, 1.5), TM(0, 2.95, 0.75), '#e6e2da'],
        [new THREE.BoxGeometry(3.0, 0.12, 1.2), TM(0, 0.06, 0.62), '#bdb8ae'],
        [new THREE.BoxGeometry(1.6, 0.02, 0.8), TM(0, 0.13, 0.62), '#3b3f45'],
      ]);
      const mesh = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.25 }), doors.length);
      doors.forEach((mx, i) => mesh.setMatrixAt(i, mx));
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.group.add(mesh);
      this.doorCount = doors.length;
    }
  }

  buildLabels() {
    for (let i = 0; i < (this.mobile ? 9 : 16); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false, depthTest: false, transparent: true }));
      s.visible = false;
      s.renderOrder = 11;
      this.group.add(s);
      this.labelPool.push(s);
    }
    this.poiLabels = [];
    for (let i = 0; i < (this.mobile ? 5 : 8); i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ depthWrite: false, depthTest: false, transparent: true }));
      s.visible = false;
      s.renderOrder = 12;
      this.group.add(s);
      this.poiLabels.push(s);
    }
  }

  pointOnLine(L, s) {
    const p = L.p;
    let acc = 0;
    for (let i = 2; i < p.length; i += 2) {
      const dx = p[i] - p[i - 2], dz = p[i + 1] - p[i - 1];
      const l = Math.hypot(dx, dz);
      if (acc + l >= s) {
        const t = (s - acc) / (l || 1);
        return [p[i - 2] + dx * t, p[i - 1] + dz * t, Math.atan2(dx, dz)];
      }
      acc += l;
    }
    const n = p.length;
    return [p[n - 2], p[n - 1], 0];
  }

  // -------- spatial queries --------
  // true when (x, z) is inside a building footprint (canopies and courtyards excluded)
  // Can (x, y, z) on building `self` be seen from the camera, over or between the others?
  inSight(eye, x, y, z, self) {
    const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z, n = Math.floor(Math.hypot(dx, dz) / 4);
    for (let i = 1; i < n; i++) {
      const t = i / n, b = this.buildingAt(eye.x + dx * t, eye.z + dz * t);
      if (b >= 0 && b !== self && this.bInfo[b].h > eye.y + dy * t) return false;
    }
    return true;
  }

  insideBuilding(x, z) { return this.buildingAt(x, z) >= 0; }

  buildingAt(x, z) {
    if (!this.bGrid) {
      this.bGrid = new Map();
      this.data.buildings.forEach((b, i) => {
        if (b.cp) return;
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        for (let k = 0; k < b.p.length; k += 2) { x0 = Math.min(x0, b.p[k]); x1 = Math.max(x1, b.p[k]); z0 = Math.min(z0, b.p[k + 1]); z1 = Math.max(z1, b.p[k + 1]); }
        for (let gx = Math.floor(x0 / 32); gx <= Math.floor(x1 / 32); gx++) for (let gz = Math.floor(z0 / 32); gz <= Math.floor(z1 / 32); gz++) {
          const k = gx + ',' + gz; let a = this.bGrid.get(k); if (!a) this.bGrid.set(k, (a = [])); a.push(i);
        }
      });
    }
    for (const i of this.bGrid.get(Math.floor(x / 32) + ',' + Math.floor(z / 32)) || []) {
      const b = this.data.buildings[i];
      if (pointInRing(x, z, b.p) && !(b.o || []).some((h) => pointInRing(x, z, h))) return i;
    }
    return -1;
  }

  forCells(x, z, r, fn) {
    const x0 = Math.floor((x - r) / CELL), x1 = Math.floor((x + r) / CELL);
    const z0 = Math.floor((z - r) / CELL), z1 = Math.floor((z + r) / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const a = this.grid.get(this.cellKey(cx, cz));
      if (a) fn(a);
    }
  }

  hitsBuilding(x, z, r) {
    let hit = false;
    this.forCells(x, z, r, (a) => {
      for (const i of a) {
        if (i < 0) continue;
        const [ax, az, bx, bz] = this.segs[i];
        if (segDist(x, z, ax, az, bx, bz) < r) { hit = true; return; }
      }
    });
    return hit;
  }

  collide(p, r) {
    for (let it = 0; it < 3; it++) {
      let moved = false;
      this.forCells(p.x, p.z, r + 0.5, (a) => {
        for (const i of a) {
          let qx, qz, rr = r;
          if (i < 0) {
            const t = this.treeCircles[-1 - i];
            qx = t[0]; qz = t[1]; rr = r + t[2];
          } else {
            const [ax, az, bx, bz] = this.segs[i];
            const dx = bx - ax, dz = bz - az;
            const l2 = dx * dx + dz * dz || 1;
            let t = ((p.x - ax) * dx + (p.z - az) * dz) / l2;
            t = Math.max(0, Math.min(1, t));
            qx = ax + dx * t; qz = az + dz * t;
          }
          const ex = p.x - qx, ez = p.z - qz;
          const dist = Math.hypot(ex, ez);
          if (dist < rr && dist > 1e-6) {
            const push = (rr - dist) / dist;
            p.x += ex * push; p.z += ez * push;
            moved = true;
          }
        }
      });
      if (!moved) break;
    }
  }

  // Fraction t (0..1) along player->camera where a building wall blocks the view
  occlude(px, pz, cx, cz) {
    let best = 1;
    const len = Math.hypot(cx - px, cz - pz);
    const steps = Math.ceil(len / CELL) + 1;
    const seen = new Set();
    for (let k = 0; k <= steps; k++) {
      const x = px + ((cx - px) * k) / steps, z = pz + ((cz - pz) * k) / steps;
      this.forCells(x, z, 1, (a) => {
        for (const i of a) {
          if (i < 0 || seen.has(i)) continue;
          seen.add(i);
          const [ax, az, bx, bz] = this.segs[i];
          const t = segIntersect(px, pz, cx, cz, ax, az, bx, bz);
          if (t !== null && t < best) best = t;
        }
      });
    }
    return best;
  }

  nearestBuilding(x, z, maxD = 30) {
    let best = -1, bd = maxD;
    this.forCells(x, z, maxD, (a) => {
      for (const i of a) {
        if (i < 0) continue;
        const [ax, az, bx, bz, b] = this.segs[i];
        const dd = segDist(x, z, ax, az, bx, bz);
        if (dd < bd && this.data.buildings[b].n) { bd = dd; best = b; }
      }
    });
    return best >= 0 ? { i: best, d: bd, b: this.data.buildings[best] } : null;
  }

  // Nearest building wall to (x, z) within maxD: the closest point on it, the outward normal
  // (towards x, z), the wall length and the building's height
  nearestWall(x, z, maxD = 4) {
    let best = null;
    this.forCells(x, z, maxD, (a) => {
      for (const i of a) {
        if (i < 0) continue;
        const [ax, az, bx, bz, b] = this.segs[i];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        if (l2 < 4) continue;
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
        const px = ax + dx * t, pz = az + dz * t, d = Math.hypot(x - px, z - pz);
        if (d < maxD && (!best || d < best.d)) best = { d, x: px, z: pz, dx, dz, l: Math.sqrt(l2), b };
      }
    });
    if (!best) return null;
    let nx = best.dz / best.l, nz = -best.dx / best.l;
    if (nx * (x - best.x) + nz * (z - best.z) < 0) { nx = -nx; nz = -nz; }
    const bld = this.data.buildings[best.b];
    return { x: best.x, z: best.z, nx, nz, l: best.l, h: bld ? bld.h : 0 };
  }

  // -------- per-frame --------
  update(dt, player, camera) {
    this.t += dt;
    for (const m of this.waterMats) if (m.map) m.map.offset.set(this.t * 0.01, this.t * 0.006);
    this.fleet.update(dt, player);
    this.parked.update(player);
    this.tileT = (this.tileT || 0) - dt;
    if (this.tileT <= 0) {
      this.tileT = 0.6;
      const R = this.mobile ? 520 : 1000, N = this.mobile ? 150 : 260;
      for (const [near, far, x, z] of this.treeTiles) { const e = Math.hypot(x - player.x, z - player.z); near.visible = e < N; far.visible = e >= N && e < R; }
    }
    // POI sprites bob, fade by distance
    const px = player.x, pz = player.z;
    for (const s of this.poiSprites) {
      const dx = s.position.x - px, dz = s.position.z - pz;
      const d2 = dx * dx + dz * dz;
      s.visible = d2 < 380 * 380 && (!this.poiFilter || this.poiFilter.has(s.userData.poi.c));
      if (s.visible) {
        s.position.y = s.userData.baseY + Math.sin(this.t * 2 + s.userData.ph) * 0.12;
        const k = Math.max(1, Math.sqrt(d2) / 45);
        s.scale.set(1.7 * k, 1.7 * k, 1);
      }
    }
    this.labelTimer -= dt;
    if (this.labelTimer <= 0) {
      this.labelTimer = 0.35;
      this.refreshLabels(px, pz, camera.position);
    }
    for (const s of [...this.labelPool, ...this.poiLabels]) {
      if (!s.visible) continue;
      const dx = s.position.x - camera.position.x, dz = s.position.z - camera.position.z;
      const d = Math.hypot(dx, dz);
      const k = Math.max(1, d / 30) * s.userData.base;
      s.scale.set(k * s.userData.aspect, k, 1);
    }
  }

  refreshLabels(px, pz, eye) {
    if (!this.showLabels) { for (const s of [...this.labelPool, ...this.poiLabels]) s.visible = false; return; }
    const b = this.data.buildings;
    const near = [];
    for (const i of this.named) {
      const n = b[i].n, bi = this.bInfo[i], major = MAJOR.test(n);
      const reach = major ? 650 : b[i].d || b[i].k === 'res' ? 220 : 110;
      if (Math.abs(bi.cx - px) > reach + 120 || Math.abs(bi.cz - pz) > reach + 120 || MINOR.test(n)) continue;
      // the point of the outline closest to you, so the label is on the side you can see
      let d = Infinity, x = 0, z = 0;
      const p = b[i].p;
      for (let q = 0, e = p.length - 2; q < p.length; e = q, q += 2) {
        const dx = p[q] - p[e], dz = p[q + 1] - p[e + 1], l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0.12, Math.min(0.88, ((px - p[e]) * dx + (pz - p[e + 1]) * dz) / l2));
        const X = p[e] + dx * t, Z = p[e + 1] + dz * t, D = Math.hypot(X - px, Z - pz);
        if (D < d) { d = D; x = X; z = Z; }
      }
      if (d > reach || d < 5) continue; // right beside it, the card already names it
      near.push([d - (major ? 300 : 0), n, d, x + (px - x) / d, z + (pz - z) / d, bi.h, b[i].k, i]);
    }
    near.sort((a, c) => a[0] - c[0]);
    const seenNames = new Set(), used = [];
    let k = 0;
    for (const [, n, d, x, z, h, kind, bi] of near) {
      if (k >= this.labelPool.length) break;
      if (seenNames.has(n)) continue;
      const tex = labelTexture(cleanName(n), null, kind === 'uni' ? '#d9480f' : '#64748b'), asp = tex.userData.w / tex.userData.h;
      // on the wall when close, above the roof line further off
      let y = Math.min(h + 2.5, 3.2 + d * 0.2);
      // labels draw over trees, but never on the wall of another building standing in front
      if (!this.inSight(eye, x, y, z, bi)) {
        y = h + 2.5;
        if (!this.inSight(eye, x, y, z, bi)) continue;
      }
      // skip a label that would sit on top of one already placed
      const dir = Math.atan2(x - px, z - pz), up = Math.atan2(y - 2, d), half = 0.034 * asp;
      if (used.some((u) => { let a = Math.abs(u[0] - dir); if (a > Math.PI) a = 2 * Math.PI - a; return a < half + u[2] && Math.abs(u[1] - up) < 0.07; })) continue;
      used.push([dir, up, half]);
      seenNames.add(n);
      const s = this.labelPool[k++];
      if (s.material.map !== tex) { s.material.map = tex; s.material.needsUpdate = true; }
      s.position.set(x, y, z);
      s.userData.aspect = asp;
      s.userData.base = 1.8;
      s.visible = true;
    }
    for (; k < this.labelPool.length; k++) this.labelPool[k].visible = false;
    // POI name labels
    const pn = [];
    for (const s of this.poiSprites) {
      if (!s.visible) continue;
      const d = Math.hypot(s.position.x - px, s.position.z - pz);
      if (d < 45) pn.push([d, s]);
    }
    pn.sort((a, c) => a[0] - c[0]);
    let j = 0;
    for (const [, s] of pn) {
      if (j >= this.poiLabels.length) break;
      const p = s.userData.poi;
      const L = this.poiLabels[j++];
      const tex = labelTexture(p.n, null, '#334155');
      if (L.material.map !== tex) { L.material.map = tex; L.material.needsUpdate = true; }
      L.position.set(s.position.x, 5.4, s.position.z);
      L.userData.aspect = tex.userData.w / tex.userData.h;
      L.userData.base = 0.9;
      L.visible = true;
    }
    for (; j < this.poiLabels.length; j++) this.poiLabels[j].visible = false;
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
  }
}

export function cleanName(n) {
  return n.replace(/\s+/g, ' ').trim();
}

function segDist(x, z, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  let t = ((x - ax) * dx + (z - az) * dz) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (ax + dx * t), z - (az + dz * t));
}

function segIntersect(px, pz, qx, qz, ax, az, bx, bz) {
  const rx = qx - px, rz = qz - pz, sx = bx - ax, sz = bz - az;
  const den = rx * sz - rz * sx;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((ax - px) * sz - (az - pz) * sx) / den;
  const u = ((ax - px) * rz - (az - pz) * rx) / den;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return t;
  return null;
}
