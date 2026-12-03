import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { heightAt } from './world.js';

const rand = (a, b) => a + Math.random() * (b - a);

function part(geo, color, x, y, z) {
  const g = geo.toNonIndexed ? geo.toNonIndexed() : geo.clone();
  g.applyMatrix4(new THREE.Matrix4().makeTranslation(x, y, z));
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return g;
}

function makePersonGeometry(shirt, pants, skin) {
  const geos = [
    part(new THREE.BoxGeometry(0.46, 0.72, 0.28), shirt, 0, 1.12, 0),
    part(new THREE.BoxGeometry(0.16, 0.62, 0.18), pants, -0.13, 0.36, 0),
    part(new THREE.BoxGeometry(0.16, 0.62, 0.18), pants, 0.13, 0.36, 0),
    part(new THREE.BoxGeometry(0.12, 0.56, 0.15), shirt, -0.31, 1.05, 0),
    part(new THREE.BoxGeometry(0.12, 0.56, 0.15), shirt, 0.31, 1.05, 0),
    part(new THREE.SphereGeometry(0.17, 8, 6), skin, 0, 1.64, 0),
    part(new THREE.BoxGeometry(0.2, 0.1, 0.2), 0x2a2420, 0, 1.79, 0),
  ];
  const merged = mergeGeometries(geos, false);
  for (const g of geos) g.dispose();
  return merged;
}

/**
 * Lightweight civilians. One merged mesh per person, no rigid bodies.
 * A slash cuts them into two clipped halves with a flesh burst.
 */
export class Crowd {
  constructor(scene, fx, audio, count = 14) {
    this.scene = scene;
    this.fx = fx;
    this.audio = audio;
    this.people = [];
    this.halves = [];
    this.peopleCut = 0;
    this.center = new THREE.Vector3(0, 0, 22);
    this.material = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.86, metalness: 0.02,
    });
    const shirts = [0xc05a4a, 0x4b7f8f, 0x8a6fa8, 0xb08a4a, 0x5a8a6a, 0xd0d0c8];
    const pants = [0x2b3038, 0x3a3230, 0x243242, 0x4a4038];
    const skins = [0xd7ad8b, 0xb9825c, 0x8c5a3c, 0xe2c3a4];
    for (let i = 0; i < count; i++) {
      const geo = makePersonGeometry(
        shirts[i % shirts.length],
        pants[i % pants.length],
        skins[i % skins.length]
      );
      const mesh = new THREE.Mesh(geo, this.material);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      const p = {
        mesh, geo, dead: false, respawn: 0, flee: 0,
        dir: new THREE.Vector2(rand(-1, 1), rand(-1, 1)).normalize(),
        speed: rand(0.55, 1.15), phase: rand(0, 6.28),
        aabb: new THREE.Box3(),
        home: new THREE.Vector3(),
      };
      this.people.push(p);
      this.scene.add(mesh);
      const slots = [
        [-5.2, 38], [5.0, 31], [-6.0, 18], [6.2, 6],
        [-4.8, -8], [5.4, 50], [0, 24], [-7.5, 44],
      ];
      if (i < slots.length) this.placeAt(p, slots[i][0], slots[i][1]);
      else this.place(p, 18 + i * 5.5);
      this.updateAABB(p);
    }
  }

  place(p, angle = Math.random() * Math.PI * 2, radius = rand(20, 68)) {
    this.placeAt(p, Math.cos(angle) * radius, 22 + Math.sin(angle) * radius);
  }

  placeAt(p, x, z) {
    const y = heightAt(x, z);
    p.mesh.position.set(x, y, z);
    p.mesh.rotation.y = rand(0, Math.PI * 2);
    p.home.set(x, 0, z);
    p.mesh.visible = true;
    this.updateAABB(p);
  }

  updateAABB(p) {
    p.aabb.setFromCenterAndSize(
      new THREE.Vector3(p.mesh.position.x, p.mesh.position.y + 0.9, p.mesh.position.z),
      new THREE.Vector3(0.85, 1.85, 0.75)
    );
  }

  alarm(center, radius = 38) {
    for (const p of this.people) {
      if (p.dead) continue;
      if (p.mesh.position.distanceTo(center) < radius) p.flee = rand(2.2, 4.2);
    }
  }

  reset() {
    for (const h of this.halves) {
      this.scene.remove(h.mesh);
      h.mat.dispose();
    }
    this.halves = [];
    this.peopleCut = 0;
    for (const p of this.people) {
      p.dead = false;
      p.flee = 0;
      p.respawn = 0;
      this.place(p);
    }
  }

  update(dt, playerPos) {
    for (const p of this.people) {
      if (p.dead) {
        p.respawn -= dt;
        if (p.respawn <= 0) {
          if (p.home.distanceTo(playerPos) > 130) {
            const a = Math.random() * Math.PI * 2;
            const r = rand(18, 52);
            this.placeAt(p, playerPos.x + Math.cos(a) * r, playerPos.z + Math.sin(a) * r);
          } else {
            this.place(p);
          }
          p.dead = false;
        }
        continue;
      }
      p.phase += dt * 5;
      const near = p.mesh.position.distanceTo(playerPos);
      p.mesh.visible = near > 4.5;
      let speed = p.speed;
      if (p.flee > 0) {
        p.flee -= dt;
        const away = p.mesh.position.clone().sub(playerPos);
        away.y = 0;
        if (away.lengthSq() > 0.01) {
          away.normalize();
          p.dir.set(away.x, away.z);
        }
        speed = 3.4;
      } else if (Math.random() < dt * 0.35) {
        p.dir.set(rand(-1, 1), rand(-1, 1));
        if (p.dir.lengthSq() > 0.01) p.dir.normalize();
      }
      const dx = p.dir.x * speed * dt;
      const dz = p.dir.y * speed * dt;
      p.mesh.position.x += dx;
      p.mesh.position.z += dz;
      if (p.mesh.position.distanceTo(p.home) > 90) {
        p.dir.multiplyScalar(-1);
      }
      p.mesh.position.y = heightAt(p.mesh.position.x, p.mesh.position.z) + Math.abs(Math.sin(p.phase)) * 0.035;
      p.mesh.rotation.y = Math.atan2(p.dir.x, p.dir.y);
      this.updateAABB(p);
      if (p.mesh.position.distanceTo(playerPos) > 150) {
        const a = Math.random() * Math.PI * 2;
        const r = rand(20, 55);
        this.placeAt(p, playerPos.x + Math.cos(a) * r, playerPos.z + Math.sin(a) * r);
      }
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

  cut(n, d, camera, reach, center, radius, sharpness) {
    let cuts = 0;
    const points = [];
    for (const p of this.people) {
      if (p.dead) continue;
      if (p.mesh.position.distanceTo(camera.position) > reach) continue;
      if (center && radius !== null && p.mesh.position.distanceTo(center) > radius) continue;
      const bodyCenter = new THREE.Vector3(p.mesh.position.x, p.mesh.position.y + 0.95, p.mesh.position.z);
      if (Math.abs(n.dot(bodyCenter) - d) > 1.1) continue;

      p.dead = true;
      p.mesh.visible = false;
      p.respawn = rand(5, 8);
      const pWorld = p.mesh.position.clone();
      p.mesh.updateMatrixWorld(true);
      const worldPlane = new THREE.Plane(n.clone(), -d);
      const neg = new THREE.Plane(n.clone().negate(), d);
      const q = p.mesh.quaternion.clone();
      const outward = new THREE.Vector3(n.x, 0.15, n.z).normalize();
      for (const [plane, side] of [[worldPlane, 1], [neg, -1]]) {
        const mat = this.material.clone();
        mat.clippingPlanes = [plane];
        mat.clipShadows = true;
        mat.transparent = true;
        const h = new THREE.Mesh(p.geo, mat);
        h.position.copy(pWorld);
        h.quaternion.copy(q);
        h.castShadow = false;
        h.receiveShadow = true;
        this.scene.add(h);
        this.halves.push({
          mesh: h, mat, life: 3.2,
          vel: new THREE.Vector3(
            outward.x * side * rand(0.4, 1.2),
            rand(0.4, 1.4),
            outward.z * side * rand(0.4, 1.2)
          ),
          spin: new THREE.Vector3(rand(-1, 1), 0, rand(-1, 1)),
        });
      }
      this.peopleCut++;
      cuts++;
      points.push(pWorld.clone().add(new THREE.Vector3(0, 1, 0)));
      this.fx.dust(pWorld.clone().add(new THREE.Vector3(0, 1, 0)), 0xb14a4a, 14, 1.8, { scale: 1.4, alpha: 1.4 });
      this.fx.sparks(pWorld.clone().add(new THREE.Vector3(0, 1, 0)), 0xff7060, 16, 7);
      this.audio?.chunkImpact?.(0.7);
    }
    if (cuts) {
      const c = points.reduce((a, b) => a.add(b), new THREE.Vector3()).multiplyScalar(1 / points.length);
      this.audio?.impact?.(0.25);
      this.fx.shake.add(0.1);
      return { cuts, center: c };
    }
    return null;
  }
}
