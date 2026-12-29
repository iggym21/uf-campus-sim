// Road markings drawn as flat strips on top of the asphalt, US style: yellow centre lines,
// white edge and lane lines, and white stop / yield lines where a road meets a junction with
// traffic lights or signs. Lines stop short of each junction, as they do on real streets.
import * as THREE from 'three';

const VEHICLE = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'trunk', 'living_street']);
const Y = 0.047;
const key = (x, z) => Math.round(x) + ':' + Math.round(z);

// what each kind of road gets painted with
function styleFor(r) {
  const w = r.w || 7;
  if (r.c === 'trunk' || r.c === 'primary') return { edge: true, centre: 'double', lanes: w >= 12 };
  if (r.c === 'secondary') return { edge: true, centre: 'solid', lanes: w >= 12 };
  if (r.c === 'tertiary') return { edge: true, centre: 'solid', lanes: false };
  if (r.c === 'unclassified' && r.n) return { edge: false, centre: 'solid', lanes: false }; // campus streets
  return { edge: false, centre: null, lanes: false }; // quiet local streets are unmarked
}

export function buildRoadMarkings(data) {
  const roads = data.roads.filter((r) => VEHICLE.has(r.c) && r.p.length >= 4);
  const traffic = data.traffic || [];

  // which roads meet at each vertex, and the widest road there
  const nodes = new Map();
  roads.forEach((r, ri) => {
    for (let i = 0; i < r.p.length; i += 2) {
      const k = key(r.p[i], r.p[i + 1]);
      let n = nodes.get(k);
      if (!n) nodes.set(k, (n = { roads: new Set(), legs: 0, w: 0, x: r.p[i], z: r.p[i + 1] }));
      n.roads.add(ri);
      n.legs += i === 0 || i === r.p.length - 2 ? 1 : 2;
      n.w = Math.max(n.w, r.w || 7);
    }
  });
  for (const n of nodes.values()) {
    n.ctl = null;
    for (const t of traffic) {
      if (Math.abs(t[1] - n.x) > 25 || Math.abs(t[2] - n.z) > 25) continue;
      if (t[0] === 'L') { n.ctl = 'L'; break; }
    }
  }

  const white = [], yellow = [];
  let pos = white;
  const quad = (ax, az, bx, bz, nx, nz, o, t) => {
    // strip from a to b, offset o along normal n, t wide
    const o1 = o - t / 2, o2 = o + t / 2;
    const p1 = [ax + nx * o1, az + nz * o1], p2 = [ax + nx * o2, az + nz * o2];
    const p3 = [bx + nx * o2, bz + nz * o2], p4 = [bx + nx * o1, bz + nz * o1];
    // wind the triangles so they face up, whichever way the normal points
    const up = (p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0]) > 0;
    const [q2, q4] = up ? [p2, p4] : [p4, p2];
    pos.push(p1[0], Y, p1[1], q2[0], Y, q2[1], p3[0], Y, p3[1], p1[0], Y, p1[1], p3[0], Y, p3[1], q4[0], Y, q4[1]);
  };

  for (const [ri, r] of roads.entries()) {
    const w = r.w || 7, p = r.p, n = p.length / 2;
    const st = styleFor(r);
    // distance along the road of every vertex, and the junction zones to keep clear
    const S = [0];
    for (let i = 1; i < n; i++) S.push(S[i - 1] + Math.hypot(p[i * 2] - p[i * 2 - 2], p[i * 2 + 1] - p[i * 2 - 1]));
    const len = S[n - 1];
    const zones = [];
    for (let i = 0; i < n; i++) {
      const nd = nodes.get(key(p[i * 2], p[i * 2 + 1]));
      if (!nd || nd.legs < 3) continue; // two pieces of one street joining is not a junction
      let ow = 0;
      for (const oj of nd.roads) if (oj !== ri) ow = Math.max(ow, roads[oj].w || 7);
      const R = ow / 2 + (nd.ctl ? 4.6 : 1.5);
      zones.push({ s: S[i], R, nd, x: p[i * 2], z: p[i * 2 + 1] });
    }
    const clear = (s) => zones.every((zn) => Math.abs(s - zn.s) > zn.R);

    // paint one line (offset o, width t, dash/gap pattern) along the whole road
    const line = (o, t, dash, gap) => {
      const per = dash + gap;
      for (let i = 1; i < n; i++) {
        const s0 = S[i - 1], s1 = S[i], sl = s1 - s0;
        if (sl < 0.01) continue;
        const ax = p[i * 2 - 2], az = p[i * 2 - 1];
        const tx = (p[i * 2] - ax) / sl, tz = (p[i * 2 + 1] - az) / sl;
        const nx = -tz, nz = tx;
        // walk the pattern through this segment in small pieces, dropping junction zones
        let s = dash === Infinity ? s0 : Math.floor(s0 / per) * per;
        while (s < s1) {
          let a = Math.max(s, s0), b = Math.min(dash === Infinity ? s1 : s + dash, s1);
          s = dash === Infinity ? s1 : s + per;
          // split the piece where it enters a junction zone (2 m steps are plenty)
          for (let u = a; u < b; u += 2) {
            const v = Math.min(b, u + 2);
            if (!clear((u + v) / 2)) continue;
            quad(ax + tx * (u - s0), az + tz * (u - s0), ax + tx * (v - s0), az + tz * (v - s0), nx, nz, o, t);
          }
        }
      }
    };

    if (st.edge) { line(w / 2 - 0.45, 0.12, Infinity, 0); line(-(w / 2 - 0.45), 0.12, Infinity, 0); }
    pos = yellow;
    if (st.centre === 'double') { line(0.14, 0.1, Infinity, 0); line(-0.14, 0.1, Infinity, 0); }
    else if (st.centre === 'solid') line(0, 0.12, Infinity, 0);
    pos = white;
    if (st.lanes) { line(w / 4, 0.1, 3, 9); line(-w / 4, 0.1, 3, 9); }

    // stop and yield lines across the lane coming into a junction
    for (const zn of zones) {
      let kind = zn.nd.ctl; // lights: every approach stops
      for (const side of [-1, 1]) {
        const s = zn.s + side * zn.R;
        if (s < 0.5 || s > len - 0.5) continue;
        const [x, z, tx, tz] = at(p, S, s);
        // heading towards the junction, and the right half of the road for that heading
        const hx = -side * tx, hz = -side * tz;
        const lx = -hz, lz = hx;
        let k = kind;
        if (!k) {
          for (const t of traffic) if ((t[0] === 'S' || t[0] === 'G') && Math.hypot(t[1] - x, t[2] - z) < 9) { k = t[0]; break; }
          if (!k) continue;
          if (zn.R < 3) continue; // too tight to fit a line
        }
        const t = k === 'G' ? 0.3 : 0.4;
        const half = w / 2 - 0.3;
        if (k === 'G') {
          for (let o = 0.2; o < half; o += 1.0) quad(x + lx * o, z + lz * o, x + lx * Math.min(o + 0.6, half), z + lz * Math.min(o + 0.6, half), hx, hz, 0, t);
        } else quad(x + lx * 0.15, z + lz * 0.15, x + lx * half, z + lz * half, hx, hz, 0, t);
      }
    }
  }

  const strip = (list, color) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    const nrm = new Float32Array(list.length);
    for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.receiveShadow = true;
    m.renderOrder = 3;
    return m;
  };
  const out = new THREE.Group();
  out.add(strip(white, '#f4f1e8'), strip(yellow, '#f0b429'));
  return out;
}

function at(p, S, s) {
  for (let i = 1; i < S.length; i++) {
    if (s <= S[i] || i === S.length - 1) {
      const sl = S[i] - S[i - 1] || 1, f = (s - S[i - 1]) / sl;
      const ax = p[i * 2 - 2], az = p[i * 2 - 1], bx = p[i * 2], bz = p[i * 2 + 1];
      return [ax + (bx - ax) * f, az + (bz - az) * f, (bx - ax) / sl, (bz - az) / sl];
    }
  }
  return [p[0], p[1], 1, 0];
}
