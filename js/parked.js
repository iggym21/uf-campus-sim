// Cars and painted lines in the mapped parking stalls. There are over 16,000 stalls, so only
// the ones around you are drawn, refreshed as you move.
import * as THREE from 'three';
import { T } from './geo.js';

const COLORS = ['#f1f3f5', '#d9dde1', '#17191d', '#8f969d', '#4c5563', '#274b8f', '#a52222', '#5d7383', '#c9c2b2', '#3f5a48'];

export class ParkedCars {
  constructor(world, mobile) {
    const s = world.data.stalls || [];
    this.R = mobile ? 70 : 125;
    this.cap = mobile ? 140 : 420;
    this.grid = new Map();
    this.last = null;
    for (let i = 0; i < s.length; i += 4) {
      const x = s[i], z = s[i + 1], yaw = s[i + 2];
      if (world.insideBuilding(x, z)) continue; // decks and covered bays
      const k = Math.floor(x / 40) + ':' + Math.floor(z / 40);
      let a = this.grid.get(k);
      if (!a) this.grid.set(k, (a = []));
      a.push([x, z, yaw, s[i + 3], i]);
      if (s[i + 3]) for (const o of [-1.2, 1.2]) world.addSolid(x + Math.sin(yaw) * o, z + Math.cos(yaw) * o, 0.85);
    }
    const g = world.street.carGeo;
    this.body = new THREE.InstancedMesh(g.body, new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.4, envMap: window.__envMap || null, envMapIntensity: 0.6 }), this.cap);
    this.dark = new THREE.InstancedMesh(g.dark, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.3, metalness: 0.2 }), this.cap);
    this.lines = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.1, 5).rotateX(-Math.PI / 2).translate(1.35, 0.075, 0), new THREE.MeshStandardMaterial({ color: '#eceae3', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), this.cap * 2);
    this.c = new THREE.Color();
    for (let i = 0; i < this.cap; i++) this.body.setColorAt(i, this.c.set('#ffffff'));
    for (const m of [this.body, this.dark, this.lines]) { m.count = 0; m.frustumCulled = false; m.receiveShadow = true; world.group.add(m); }
    this.body.castShadow = this.dark.castShadow = true;
    this.lines.renderOrder = 3;
  }

  update(p) {
    if (this.last && Math.hypot(p.x - this.last[0], p.z - this.last[1]) < 12) return;
    this.last = [p.x, p.z];
    const near = [], R = this.R;
    for (let gx = Math.floor((p.x - R) / 40); gx <= Math.floor((p.x + R) / 40); gx++) for (let gz = Math.floor((p.z - R) / 40); gz <= Math.floor((p.z + R) / 40); gz++) {
      for (const s of this.grid.get(gx + ':' + gz) || []) { const d = Math.hypot(s[0] - p.x, s[1] - p.z); if (d < R) near.push([d, s]); }
    }
    near.sort((a, b) => a[0] - b[0]);
    let n = 0, l = 0;
    for (const [, [x, z, yaw, full, id]] of near) {
      const m = T(x, 0, z, yaw);
      if (l < this.cap * 2) this.lines.setMatrixAt(l++, m);
      if (full && n < this.cap) {
        this.body.setMatrixAt(n, m); this.dark.setMatrixAt(n, m);
        this.body.setColorAt(n++, this.c.set(COLORS[(id * 7919) % COLORS.length]));
      }
    }
    this.body.count = this.dark.count = n; this.lines.count = l;
    for (const m of [this.body, this.dark, this.lines]) m.instanceMatrix.needsUpdate = true;
    this.body.instanceColor.needsUpdate = true;
  }
}
