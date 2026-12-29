// Small geometry helpers shared by the 3D builders.
import * as THREE from 'three';

// merge simple geometries (non-indexed) into one, optional per-part colour
export function merge(parts) {
  const geos = parts.map(([g, m, c]) => {
    const x = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m || new THREE.Matrix4());
    if (c) {
      const col = new THREE.Color(c), n = x.attributes.position.count, a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; }
      x.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    return x;
  });
  let total = 0;
  for (const g of geos) total += g.attributes.position.count;
  const out = new THREE.BufferGeometry();
  const names = ['position', 'normal'].concat(geos[0].attributes.color ? ['color'] : []);
  for (const nm of names) {
    const arr = new Float32Array(total * 3);
    let o = 0;
    for (const g of geos) { arr.set(g.attributes[nm].array, o); o += g.attributes[nm].array.length; }
    out.setAttribute(nm, new THREE.BufferAttribute(arr, 3));
  }
  for (const g of geos) g.dispose();
  out.computeBoundingSphere();
  return out;
}
export const T = (x, y, z, ry = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1));
export const TR = (x, y, z, rx, ry, rz) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
