// Bus stops and buses in the 3D world. The buses drive the real route lines, but where they
// are at any moment is animation, not live tracking (departure times come from bus-times.js).
import * as THREE from 'three';
import { merge, T } from './geo.js';
import { drawGlyph } from './textures.js';

const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);

function signTexture(routes, colors) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 192;
  const x = c.getContext('2d');
  x.fillStyle = '#0f6fb5'; x.beginPath(); x.roundRect(0, 0, 128, 192, 12); x.fill();
  drawGlyph(x, 'stop', 64, 42, 34);
  x.textAlign = 'center'; x.textBaseline = 'middle';
  const show = routes.slice(0, 8), cols = show.length > 4 ? 3 : 2, w = cols === 3 ? 36 : 52;
  show.forEach((r, i) => {
    const px = 64 + ((i % cols) - (cols - 1) / 2) * (w + 4), py = 100 + ((i / cols) | 0) * 32;
    x.fillStyle = colors[r] || '#fff'; x.beginPath(); x.roundRect(px - w / 2, py - 14, w, 28, 5); x.fill();
    x.fillStyle = '#fff'; x.font = '800 20px Archivo, Arial, sans-serif'; x.fillText(r, px, py + 1, w - 4);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildStops(world) {
  const d = world.data, stops = d.stops || [];
  if (!stops.length) return;
  const colors = {};
  for (const l of d.lines || []) colors[l.id] = l.col;
  const byIdx = {};
  for (const s of d.spawns) if (s.t === 'stop') byIdx[s.st] = s;
  const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 3, 8).translate(0, 1.5, 0), new THREE.MeshStandardMaterial({ color: '#5a626c', metalness: 0.5, roughness: 0.4 }), stops.length);
  const plane = new THREE.PlaneGeometry(0.56, 0.84);
  const shelters = [];
  stops.forEach(([x, z, yaw, i], k) => {
    pole.setMatrixAt(k, T(x, 0, z));
    const rt = (byIdx[i] && byIdx[i].rt) || [];
    const sign = new THREE.Mesh(plane, new THREE.MeshStandardMaterial({ map: signTexture(rt, colors), side: THREE.DoubleSide, roughness: 0.5 }));
    sign.position.set(x + Math.sin(yaw) * 0.3, 2.5, z + Math.cos(yaw) * 0.3);
    sign.rotation.y = yaw + Math.PI / 2; // the face looks along the road, towards the coming bus
    world.street.addNear(sign, x, z);
    // busier stops get a shelter beside the sign, open to the road (local +z)
    const c = Math.cos(yaw), s = Math.sin(yaw), sx = x + c * 3.1 - s * 1.0, sz = z - s * 3.1 - c * 1.0;
    if (rt.length >= 2 && !world.hitsBuilding(sx, sz, 2.4)) shelters.push(T(sx, 0, sz, yaw));
  });
  pole.castShadow = true;
  world.group.add(pole);
  const frame = merge([
    [B(3.6, 0.12, 1.7), T(0, 2.62, 0), '#33527c'], [B(3.4, 0.08, 1.5), T(0, 0.04, 0), '#c9c4ba'],
    ...[[-1.65, -0.7], [1.65, -0.7], [-1.65, 0.65], [1.65, 0.65]].map(([x, z]) => [B(0.08, 2.55, 0.08), T(x, 1.3, z), '#4a525c']),
    [B(2.2, 0.07, 0.45), T(-0.2, 0.5, -0.4), '#8c6a48'], [B(0.07, 0.46, 0.4), T(-1.1, 0.25, -0.4), '#4a525c'], [B(0.07, 0.46, 0.4), T(0.7, 0.25, -0.4), '#4a525c'],
  ]);
  const glass = merge([[B(3.2, 1.8, 0.04), T(0, 1.4, -0.7)], [B(0.04, 1.8, 1.2), T(-1.65, 1.4, 0)]]);
  const f = new THREE.InstancedMesh(frame, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), shelters.length);
  const g = new THREE.InstancedMesh(glass, new THREE.MeshStandardMaterial({ color: '#bfe3f2', transparent: true, opacity: 0.35, roughness: 0.05 }), shelters.length);
  shelters.forEach((m, i) => { f.setMatrixAt(i, m); g.setMatrixAt(i, m); });
  f.castShadow = f.receiveShadow = true;
  world.group.add(f, g);
}

function destinationTexture(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 48;
  const x = c.getContext('2d');
  x.fillStyle = '#15181c'; x.fillRect(0, 0, 256, 48);
  x.fillStyle = '#ffb433'; x.font = '800 32px Archivo, Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(text, 128, 26, 240);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class BusFleet {
  constructor(world, mobile) {
    this.world = world;
    const d = world.data;
    // campus lines first, then the longest pieces of the city routes
    const runs = [];
    for (const l of d.lines || []) l.p.forEach((p, i) => {
      const s = [0];
      for (let k = 2; k < p.length; k += 2) s.push(s[s.length - 1] + Math.hypot(p[k] - p[k - 2], p[k + 1] - p[k - 1]));
      const len = s[s.length - 1];
      if (len > 900) runs.push({ l, p, s, len, rank: (l.cc ? 1e5 : 0) - i * 3000 + len });
    });
    runs.sort((a, b) => b.rank - a.rank);
    const parts = [
      [B(2.5, 2.1, 11.6), T(0, 1.95, 0), '#f4f6f7'], [B(2.52, 0.5, 11.62), T(0, 0.72, 0), '#24518f'], [B(2.3, 0.25, 10.4), T(0, 3.1, -0.3), '#dfe3e6'],
      [B(2.54, 0.95, 10.2), T(0, 2.15, -0.2), '#26323f'], [B(2.2, 1.35, 0.06), T(0, 2.0, 5.81), '#26323f'], [B(2.2, 1.0, 0.06), T(0, 2.2, -5.81), '#26323f'],
      [B(0.06, 2.1, 1.1), T(-1.26, 1.5, 4.6), '#3a4857'], [B(0.06, 2.1, 1.1), T(-1.26, 1.5, 0.2), '#3a4857'],
      ...[[-1.12, 3.7], [1.12, 3.7], [-1.12, -3.2], [1.12, -3.2]].map(([x, z]) => [new THREE.CylinderGeometry(0.48, 0.48, 0.3, 14).rotateZ(Math.PI / 2), T(x, 0.48, z), '#141618']),
      ...[-0.9, 0.9].flatMap((x) => [[B(0.36, 0.2, 0.05), T(x, 0.85, 5.83), '#fff7d6'], [B(0.3, 0.24, 0.05), T(x, 0.95, -5.83), '#c81e1e']]),
      ...[-2.6, 0.2, 3.0].map((z) => [B(2.55, 0.98, 0.1), T(0, 2.15, z), '#eceff1']),
    ];
    const geo = merge(parts), mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.15 });
    const front = new THREE.PlaneGeometry(1.9, 0.36);
    for (const r of runs.slice(0, mobile ? 8 : 18)) {
      const g = new THREE.Group();
      const m = new THREE.Mesh(geo, mat); m.castShadow = true; g.add(m);
      const band = new THREE.Mesh(B(2.53, 0.16, 11.63), new THREE.MeshStandardMaterial({ color: r.l.col, roughness: 0.5 })); band.position.y = 1.08; g.add(band);
      const sm = new THREE.MeshBasicMaterial({ map: destinationTexture(r.l.cc ? r.l.n.replace('Campus Connector ', '') : r.l.id + ' ' + r.l.n.split(' to ')[1]) });
      const a = new THREE.Mesh(front, sm); a.position.set(0, 2.86, 5.86); g.add(a);
      const b = new THREE.Mesh(front, sm); b.position.set(0, 2.86, -5.86); b.rotation.y = Math.PI; g.add(b);
      // where along the line it calls at a stop: stops on the right-hand curb
      const halts = [];
      for (const [x, z] of d.stops || []) {
        let best = null;
        for (let k = 2; k < r.p.length; k += 2) {
          const ax = r.p[k - 2], az = r.p[k - 1], dx = r.p[k] - ax, dz = r.p[k + 1] - az, l = Math.hypot(dx, dz) || 1;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (l * l)));
          const o = Math.hypot(x - ax - dx * t, z - az - dz * t);
          if (o < 12 && (x - ax) * -dz + (z - az) * dx > 0 && (!best || o < best.o)) best = { o, s: r.s[k / 2 - 1] + t * l };
        }
        if (best) halts.push(best.s);
      }
      world.group.add(g);
      world.buses.push({ mesh: g, ...r, halts: halts.sort((p, q) => p - q), at: Math.random() * r.len, v: 0, wait: 0, off: 1.5, x: 0, z: 0, yaw: 0, stuck: 0 });
    }
  }

  point(b, s) {
    s = Math.max(0, Math.min(b.len, s));
    let lo = 0, hi = b.s.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (b.s[m] <= s) lo = m; else hi = m; }
    const t = (s - b.s[lo]) / (b.s[hi] - b.s[lo] || 1), i = lo * 2, j = hi * 2;
    return [b.p[i] + (b.p[j] - b.p[i]) * t, b.p[i + 1] + (b.p[j + 1] - b.p[i + 1]) * t];
  }

  update(dt, player) {
    const idx = this.world.roadIndex();
    for (const b of this.world.buses) {
      let target = 9;
      const next = b.halts.find((h) => h > b.at + 0.5);
      if (b.wait > 0) { b.wait -= dt; target = 0; } else if (next !== undefined && next !== b.done) {
        target = Math.min(target, Math.max(0.6, (next - b.at) * 0.6));
        if (next - b.at < 1.2) { b.wait = 5 + Math.random() * 5; b.done = next; }
      }
      const fx = Math.sin(b.yaw), fz = Math.cos(b.yaw);
      const ahead = (x, z, r) => { const dx = x - b.x, dz = z - b.z, a = dx * fx + dz * fz; return a > 0 && a < r && Math.abs(dx * fz - dz * fx) < 2 ? a : 0; };
      let a = ahead(player.x, player.z, 15);
      if (a) target = Math.min(target, Math.max(0, a - 8));
      if (b.stuck < 5) for (const c of this.world.street.cars) if (c.r) { a = ahead(c.x, c.z, 15); if (a) target = Math.min(target, Math.max(0, a - 10)); }
      b.v += (target - b.v) * Math.min(1, dt * (target < b.v ? 2.5 : 0.6));
      b.stuck = b.v < 0.2 && b.wait <= 0 ? b.stuck + dt : b.v > 2 ? 0 : b.stuck;
      b.at += b.v * dt;
      if (b.at >= b.len - 6) { b.at = 6; b.done = undefined; }
      const [x0, z0] = this.point(b, b.at - 5), [x1, z1] = this.point(b, b.at + 5);
      const l = Math.hypot(x1 - x0, z1 - z0) || 1, hx = (x1 - x0) / l, hz = (z1 - z0) / l;
      const rd = idx.nearest((x0 + x1) / 2, (z0 + z1) / 2);
      const off = rd && rd.d < 5 ? (rd.w >= 10 ? rd.w * 0.33 : 1.5) : 1.5;
      b.off += (off - b.off) * Math.min(1, dt);
      b.x = (x0 + x1) / 2 - hz * b.off; b.z = (z0 + z1) / 2 + hx * b.off; b.yaw = Math.atan2(hx, hz);
      b.mesh.position.set(b.x, 0, b.z); b.mesh.rotation.y = b.yaw;
    }
  }
}
