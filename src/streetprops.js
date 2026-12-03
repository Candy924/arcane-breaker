import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';

const rand = (a, b) => a + Math.random() * (b - a);
const ROAD = 54;

function part(geo, color, x, y, z) {
  const g = geo.toNonIndexed ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(new THREE.Matrix4().makeTranslation(x, y, z));
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

function lampGeometry() {
  const geos = [
    part(new THREE.BoxGeometry(0.22, 5.4, 0.22), 0x28323c, 0, 2.7, 0),
    part(new THREE.BoxGeometry(0.85, 0.16, 0.18), 0x28323c, 0.36, 5.3, 0),
    part(new THREE.BoxGeometry(0.5, 0.26, 0.32), 0x5f7d88, 0.68, 5.1, 0),
    part(new THREE.BoxGeometry(0.34, 0.12, 0.24), 0xc8f4ff, 0.68, 5.23, 0),
    part(new THREE.BoxGeometry(0.4, 0.12, 0.4), 0x28323c, 0, 0.06, 0),
  ];
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return merged;
}

/** Cuttable roadside lamps. Placed on the paved sidewalk grid and recycled. */
export class StreetProps {
  constructor(scene, fx, audio, max = 22) {
    this.scene = scene;
    this.fx = fx;
    this.audio = audio;
    this.max = max;
    this.geo = lampGeometry();
    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.6, metalness: 0.35,
      emissive: 0x0b1c22, emissiveIntensity: 0.4,
    });
    this.items = [];
    this.halves = [];
    this.reset();
  }

  place(item, playerPos) {
    const axis = Math.random() < 0.5 ? 'x' : 'z';
    const along = axis === 'x' ? playerPos.x : playerPos.z;
    const across = axis === 'x' ? playerPos.z : playerPos.x;
    const line = Math.round(across / ROAD) * ROAD + (Math.floor(rand(-1.4, 1.4))) * ROAD;
    const side = Math.random() < 0.5 ? -1 : 1;
    item.axis = axis;
    item.line = line;
    item.side = side;
    item.pos = along + rand(-190, 190);
    item.rot = axis === 'x' ? 0 : Math.PI / 2;
    item.cut = false;
    item.respawn = 0;
    item.x = axis === 'x' ? item.pos : line + side * 6.2;
    item.z = axis === 'x' ? line + side * 6.2 : item.pos;
    if (!item.mesh) {
      item.mesh = new THREE.Mesh(this.geo, this.mat);
      item.mesh.castShadow = false;
      item.mesh.receiveShadow = true;
      this.scene.add(item.mesh);
    }
    item.mesh.visible = true;
    item.mesh.position.set(item.x, 0, item.z);
    item.mesh.rotation.y = item.rot;
  }

  reset() {
    for (const h of this.halves) {
      this.scene.remove(h.mesh);
      h.mat.dispose();
    }
    this.halves = [];
    for (let i = 0; i < this.max; i++) {
      let item = this.items[i];
      if (!item) {
        item = {};
        this.items[i] = item;
      }
      this.place(item, new THREE.Vector3(0, 0, 64));
      if (i < 4) {
        const spots = [[-8, 0, 51], [8, 0, 43], [-8, 0, 29], [8, 0, 21]];
        item.x = spots[i][0]; item.z = spots[i][2];
        item.axis = 'z'; item.line = item.x; item.pos = item.z;
        item.mesh.position.set(item.x, 0, item.z);
        item.mesh.rotation.y = 0;
      }
    }
  }

  cut(n, d, camera, reach, center, radius, sharpness) {
    let cuts = 0;
    const points = [];
    for (const item of this.items) {
      if (!item.mesh || item.cut || !item.mesh.visible) continue;
      const p = item.mesh.position.clone();
      if (p.distanceTo(camera.position) > reach) continue;
      if (center && radius !== null && p.distanceTo(center) > radius) continue;
      if (Math.abs(n.dot(p.clone().setY(2.6)) - d) > 2.7) continue;
      item.cut = true;
      item.respawn = rand(8, 14);
      item.mesh.visible = false;
      points.push(p);
      const plane = new THREE.Plane(n.clone(), -d);
      const neg = new THREE.Plane(n.clone().negate(), d);
      for (const [cl, side] of [[plane, 1], [neg, -1]]) {
        const mat = this.mat.clone();
        mat.clippingPlanes = [cl];
        mat.transparent = true;
        const mesh = new THREE.Mesh(this.geo, mat);
        mesh.position.copy(p);
        mesh.rotation.copy(item.mesh.rotation);
        this.scene.add(mesh);
        this.halves.push({
          mesh, mat, life: 3,
          vel: new THREE.Vector3(n.x * side * rand(0.6, 1.8), rand(0.6, 2.2), n.z * side * rand(0.6, 1.8)),
          spin: new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)),
        });
      }
      this.fx.sparks(p.clone().setY(2.4), 0xffd76a, 14, 8);
      this.fx.dust(p, 0x8f8a80, 5, 1, { scale: 1, alpha: 1 });
      this.audio?.chunkImpact?.(0.5);
      cuts++;
    }
    return cuts ? { cuts, center: points[0] } : null;
  }

  update(dt, playerPos) {
    for (const item of this.items) {
      if (item.cut) {
        item.respawn -= dt;
        if (item.respawn <= 0) this.place(item, playerPos);
        continue;
      }
      const d = Math.hypot(item.x - playerPos.x, item.z - playerPos.z);
      if (d > 230) this.place(item, playerPos);
    }
    for (let i = this.halves.length - 1; i >= 0; i--) {
      const h = this.halves[i];
      h.life -= dt;
      if (h.life <= 0) {
        this.scene.remove(h.mesh);
        h.mat.dispose();
        this.halves.splice(i, 1);
        continue;
      }
      h.vel.y -= 14 * dt;
      h.mesh.position.addScaledVector(h.vel, dt);
      h.mesh.rotation.z += h.spin.z * dt;
      if (h.mesh.position.y < 0.02) {
        h.mesh.position.y = 0.02;
        h.vel.set(0, 0, 0);
        h.spin.set(0, 0, 0);
      }
      if (h.life < 0.7) h.mat.opacity = h.life / 0.7;
    }
  }
}
