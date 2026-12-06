import * as THREE from 'three';

const TOWER_X = 52;
const TOWER_Z = -58;
const TOWER_H = 56;
const TOWER_R = 3.2;

function rayBox(origin, dir, box, maxDist) {
  let tmin = 0, tmax = maxDist;
  for (const axis of ['x', 'y', 'z']) {
    const o = origin[axis], d = dir[axis];
    if (Math.abs(d) < 1e-5) {
      if (o < box.min[axis] || o > box.max[axis]) return null;
    } else {
      let t1 = (box.min[axis] - o) / d;
      let t2 = (box.max[axis] - o) / d;
      if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return null;
    }
  }
  return tmin > 0.1 ? tmin : null;
}

export class AscensionTower {
  constructor(scene, { destroyed = false, damageLevel = 1 } = {}) {
    this.scene = scene;
    this.destroyed = destroyed;
    this.damageLevel = damageLevel;
    this.debris = [];
    this.shieldFlash = 0;
    this.group = new THREE.Group();
    this.group.position.set(TOWER_X, 0, TOWER_Z);

    const stone = new THREE.MeshStandardMaterial({ color: 0x21252f, roughness: 0.8, metalness: 0.55 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x11131b, roughness: 0.6, metalness: 0.8 });
    const glow = new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.85, toneMapped: false });
    const ringGlow = new THREE.MeshBasicMaterial({
      color: 0x6fe4ff, transparent: true, opacity: 0.65,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.materials = { stone, dark, glow, ringGlow };
    this.glowMat = ringGlow;

    const base = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 8.2, 1.2, 24), stone);
    base.position.y = 0.6;
    base.castShadow = base.receiveShadow = true;
    this.group.add(base);

    const platform = new THREE.Mesh(new THREE.CylinderGeometry(5.1, 6.0, 1.5, 20), dark);
    platform.position.y = 1.9;
    platform.castShadow = true;
    this.group.add(platform);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.0, TOWER_H, 12), dark);
    shaft.position.y = 1.8 + TOWER_H / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    this.group.add(shaft);
    this.shaft = shaft;

    this.rings = [];
    for (let i = 0; i < 6; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(4.4 + (i % 2) * 0.5, 0.12, 6, 40), ringGlow);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 8 + i * 7.3;
      this.group.add(ring);
      this.rings.push(ring);
    }

    const core = new THREE.Mesh(new THREE.OctahedronGeometry(2.1, 0), glow);
    core.position.y = TOWER_H + 4;
    this.group.add(core);
    this.core = core;

    this.beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.35, 1.4, 180, 8, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x8fe8ff, transparent: true, opacity: 0.11,
        blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
      })
    );
    this.beacon.position.y = 95;
    this.group.add(this.beacon);

    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 2.2, 5.2, 6), stone);
    crown.position.y = TOWER_H + 1.2;
    crown.castShadow = true;
    this.group.add(crown);

    this.shield = new THREE.Mesh(
      new THREE.IcosahedronGeometry(7.4, 1),
      new THREE.MeshBasicMaterial({
        color: 0x8fe8ff, wireframe: true, transparent: true, opacity: 0.16,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      })
    );
    this.shield.position.y = 34;
    this.group.add(this.shield);

    this.box = new THREE.Box3(
      new THREE.Vector3(TOWER_X - 8, 0, TOWER_Z - 8),
      new THREE.Vector3(TOWER_X + 8, TOWER_H + 9, TOWER_Z + 8)
    );

    if (destroyed) this.group.visible = false;
    else this.scene.add(this.group);
    this.setDamageLevel(damageLevel);
  }

  setDamageLevel(level) {
    this.damageLevel = level;
    if (!this.shield) return;
    const ready = level >= 3;
    this.shield.material.color.set(ready ? 0xff9a6a : 0x8fe8ff);
    this.shield.material.opacity = ready ? 0.07 : 0.16;
  }

  raycast(origin, dir, range) {
    if (this.destroyed) return null;
    const t = rayBox(origin, dir, this.box, range);
    if (t === null) return null;
    return { point: origin.clone().addScaledVector(dir, t), distance: t };
  }

  intersectsPlane(normal, point) {
    if (this.destroyed) return false;
    const center = this.box.getCenter(new THREE.Vector3());
    const size = this.box.getSize(new THREE.Vector3());
    const dist = normal.dot(center) - normal.dot(point);
    const ext = Math.abs(normal.x) * size.x / 2 + Math.abs(normal.y) * size.y / 2 + Math.abs(normal.z) * size.z / 2;
    return Math.abs(dist) <= ext + 2.5;
  }

  tryHit(normal, point, camera, reach) {
    if (this.destroyed || !this.intersectsPlane(normal, point)) return null;
    if (camera && this.box.distanceToPoint(camera.position) > reach + 10) return null;
    if (this.damageLevel < 3) {
      this.shieldFlash = 1;
      return { hit: true, blocked: true };
    }
    this.destroyed = true;
    this.group.visible = false;
    const origin = this.box.getCenter(new THREE.Vector3());
    origin.y = 30;
    for (let i = 0; i < 8; i++) {
      const h = 4 + Math.random() * 8;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(2 + Math.random() * 3, h, 2 + Math.random() * 3), this.materials.stone);
      mesh.position.set(
        TOWER_X + (Math.random() - 0.5) * 4,
        8 + Math.random() * (TOWER_H - 10),
        TOWER_Z + (Math.random() - 0.5) * 4
      );
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.debris.push({
        mesh,
        vx: (Math.random() - 0.5) * 8,
        vy: 2 + Math.random() * 5,
        vz: (Math.random() - 0.5) * 8,
        ax: (Math.random() - 0.5) * 1.4,
        az: (Math.random() - 0.5) * 1.4,
      });
    }
    return { hit: true, blocked: false, destroyed: true, position: origin, centerX: TOWER_X, centerZ: TOWER_Z };
  }

  update(dt, t) {
    if (!this.destroyed) {
      for (let i = 0; i < this.rings.length; i++) {
        this.rings[i].rotation.z = t * (0.25 + i * 0.06) * (i % 2 ? -1 : 1);
        this.rings[i].scale.setScalar(1 + Math.sin(t * 1.4 + i) * 0.035);
      }
      if (this.core) {
        this.core.rotation.y = t * 0.8;
        this.core.position.y = TOWER_H + 4 + Math.sin(t * 1.7) * 0.35;
      }
      if (this.beacon) this.beacon.material.opacity = 0.075 + Math.sin(t * 1.2) * 0.035;
      if (this.shield) {
        this.shield.rotation.y = t * 0.15;
        this.shieldFlash = Math.max(0, this.shieldFlash - dt * 2.5);
        this.shield.material.opacity = (this.damageLevel >= 3 ? 0.07 : 0.16) + this.shieldFlash * 0.35;
      }
    }
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.vy -= 18 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.ax * dt;
      d.mesh.rotation.z += d.az * dt;
      if (d.mesh.position.y < -20) {
        this.scene.remove(d.mesh);
        d.mesh.geometry.dispose();
        this.debris.splice(i, 1);
      }
    }
  }

  hide() {
    this.destroyed = true;
    this.group.visible = false;
  }
}
