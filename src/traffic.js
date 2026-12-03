import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';

const rand = (a, b) => a + Math.random() * (b - a);
const ROAD = 54;

function part(geo, color, x, y, z) {
  const g = geo.clone();
  g.applyMatrix4(new THREE.Matrix4().makeTranslation(x, y, z));
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  if (g.index) return g.toNonIndexed();
  return g;
}

function carGeometry() {
  const geos = [
    part(new THREE.BoxGeometry(1.75, 0.5, 3.9), 0xffffff, 0, 0.55, 0),
    part(new THREE.BoxGeometry(1.45, 0.48, 1.7), 0x343a42, 0, 1.02, -0.2),
    part(new THREE.BoxGeometry(0.28, 0.34, 0.7), 0x15181c, -0.86, 0.34, -1.2),
    part(new THREE.BoxGeometry(0.28, 0.34, 0.7), 0x15181c, 0.86, 0.34, -1.2),
    part(new THREE.BoxGeometry(0.28, 0.34, 0.7), 0x15181c, -0.86, 0.34, 1.2),
    part(new THREE.BoxGeometry(0.28, 0.34, 0.7), 0x15181c, 0.86, 0.34, 1.2),
    part(new THREE.BoxGeometry(1.4, 0.08, 0.05), 0xfff2c0, 0, 0.64, -1.96),
    part(new THREE.BoxGeometry(1.4, 0.08, 0.05), 0xff6a4a, 0, 0.64, 1.96),
  ];
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return merged;
}

/** Instanced traffic on the endless 54m road grid. Cars can be cut into halves. */
export class Traffic {
  constructor(scene, fx, audio, max = 30) {
    this.scene = scene;
    this.fx = fx;
    this.audio = audio;
    this.max = max;
    this.geo = carGeometry();
    this.mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.55, metalness: 0.25,
    });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.scene.add(this.mesh);
    this.cars = [];
    this.halves = [];
    this.dummy = new THREE.Object3D();
    const colors = [0xe8e8e8, 0x22262c, 0xb44a3f, 0x3d6f9c, 0xd0a83e, 0x6a7078, 0x8f3f52];
    for (let i = 0; i < max; i++) {
      const car = {
        axis: Math.random() < 0.5 ? 'x' : 'z',
        line: 0, lane: rand(-2.5, 2.5), pos: 0, speed: rand(8, 17), dir: Math.random() < 0.5 ? 1 : -1,
        cut: false, respawn: 0, color: colors[i % colors.length], aabb: new THREE.Box3(),
      };
      this.cars.push(car);
      this.resetCar(car, new THREE.Vector3(0, 0, 64), true);
      this.mesh.setColorAt(i, new THREE.Color(car.color));
    }
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.update(0, new THREE.Vector3(0, 0, 64));
  }

  resetCar(car, playerPos, spread = false) {
    car.axis = Math.random() < 0.5 ? 'x' : 'z';
    const along = car.axis === 'x' ? playerPos.x : playerPos.z;
    const across = car.axis === 'x' ? playerPos.z : playerPos.x;
    const line = Math.round(across / ROAD) * ROAD + (Math.floor(rand(-2.2, 2.2))) * ROAD;
    car.line = line;
    car.lane = rand(-2.4, 2.4);
    car.pos = along + (spread ? rand(-170, 170) : 195 * (Math.random() < 0.5 ? -1 : 1));
    car.dir = Math.random() < 0.5 ? 1 : -1;
    car.speed = rand(7, 16);
    car.cut = false;
    car.respawn = 0;
  }

  cut(n, d, camera, reach, center, radius, sharpness) {
    let cuts = 0;
    const points = [];
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (car.cut) continue;
      const p = new THREE.Vector3(
        car.axis === 'x' ? car.pos : car.line + car.lane,
        0.8,
        car.axis === 'x' ? car.line + car.lane : car.pos
      );
      if (p.distanceTo(camera.position) > reach) continue;
      if (center && radius !== null && p.distanceTo(center) > radius) continue;
      if (Math.abs(n.dot(p) - d) > 1.6) continue;
      car.cut = true;
      car.respawn = rand(6, 10);
      points.push(p.clone());
      const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0),
        car.axis === 'x' ? (car.dir > 0 ? Math.PI / 2 : -Math.PI / 2) : (car.dir > 0 ? 0 : Math.PI));
      const plane = new THREE.Plane(n.clone(), -d);
      const neg = new THREE.Plane(n.clone().negate(), d);
      for (const [cl, side] of [[plane, 1], [neg, -1]]) {
        const mat = this.mat.clone();
        mat.vertexColors = true;
        mat.color.set(car.color);
        mat.clippingPlanes = [cl];
        mat.transparent = true;
        const mesh = new THREE.Mesh(this.geo, mat);
        mesh.position.copy(p);
        mesh.position.y = 0.05;
        mesh.quaternion.copy(q);
        mesh.castShadow = false;
        this.scene.add(mesh);
        this.halves.push({
          mesh, mat, life: 3.4,
          vel: new THREE.Vector3(n.x * side * rand(1, 3), rand(1, 3.5), n.z * side * rand(1, 3)),
          spin: new THREE.Vector3(rand(-2, 2), rand(-1, 1), rand(-2, 2)),
        });
      }
      this.fx.dust(p, 0xb0a58e, 8, 1.4, { scale: 1.2, alpha: 1.2 });
      this.fx.sparks(p, 0xffd27a, 18, 9);
      this.audio?.chunkImpact?.(0.8);
      cuts++;
    }
    if (cuts) return { cuts, center: points[0] };
    return null;
  }

  update(dt, playerPos) {
    const m = new THREE.Matrix4();
    for (let i = 0; i < this.cars.length; i++) {
      const car = this.cars[i];
      if (car.cut) {
        car.respawn -= dt;
        if (car.respawn <= 0) this.resetCar(car, playerPos);
        m.makeScale(0.0001, 0.0001, 0.0001);
        this.mesh.setMatrixAt(i, m);
        continue;
      }
      car.pos += car.speed * car.dir * dt;
      const along = car.axis === 'x' ? playerPos.x : playerPos.z;
      if (Math.abs(car.pos - along) > 210) this.resetCar(car, playerPos);
      const p = new THREE.Vector3(
        car.axis === 'x' ? car.pos : car.line + car.lane,
        0,
        car.axis === 'x' ? car.line + car.lane : car.pos
      );
      if (p.distanceTo(playerPos) < 9) {
        m.makeScale(0.0001, 0.0001, 0.0001);
        this.mesh.setMatrixAt(i, m);
        car.aabb.makeEmpty();
        continue;
      }
      this.dummy.position.copy(p);
      this.dummy.rotation.set(0, car.axis === 'x'
        ? (car.dir > 0 ? Math.PI / 2 : -Math.PI / 2)
        : (car.dir > 0 ? 0 : Math.PI), 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      car.aabb.setFromCenterAndSize(
        new THREE.Vector3(p.x, 0.8, p.z),
        new THREE.Vector3(car.axis === 'x' ? 4 : 1.8, 1.6, car.axis === 'x' ? 1.8 : 4)
      );
    }
    this.mesh.instanceMatrix.needsUpdate = true;

    for (let i = this.halves.length - 1; i >= 0; i--) {
      const h = this.halves[i];
      h.life -= dt;
      if (h.life <= 0) {
        this.scene.remove(h.mesh);
        h.mat.dispose();
        this.halves.splice(i, 1);
        continue;
      }
      h.vel.y -= 16 * dt;
      h.mesh.position.addScaledVector(h.vel, dt);
      h.mesh.rotation.x += h.spin.x * dt;
      h.mesh.rotation.z += h.spin.z * dt;
      if (h.mesh.position.y < 0.05) {
        h.mesh.position.y = 0.05;
        h.vel.y = 0;
        h.vel.x *= 0.7;
        h.vel.z *= 0.7;
        h.spin.multiplyScalar(0.7);
      }
      if (h.life < 0.7) h.mat.opacity = h.life / 0.7;
    }
  }

  reset() {
    for (const h of this.halves) {
      this.scene.remove(h.mesh);
      h.mat.dispose();
    }
    this.halves = [];
    for (const car of this.cars) this.resetCar(car, new THREE.Vector3(0, 0, 64), true);
  }
}

