import * as THREE from 'three';

/**
 * Pooled visual rubble. No physics bodies: chunks follow a tiny ballistic
 * animation and settle on the ground. One InstancedMesh for the whole field.
 */
export class RubbleField {
  constructor(scene, max = 100) {
    this.scene = scene;
    this.max = max;
    this.geo = new THREE.DodecahedronGeometry(0.55, 0);
    this.mat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.94,
      metalness: 0.02,
      flatShading: true,
    });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.visible = false;
    this.scene.add(this.mesh);
    this.slots = new Array(max).fill(null);
    this.serial = 0;
    this.hide = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
    this.hide.setPosition(0, -900, 0);
    for (let i = 0; i < max; i++) this.mesh.setMatrixAt(i, this.hide);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.dummy = new THREE.Object3D();
  }

  spawn(center, half, count = 6, color = 0x8e8375, scale = 1) {
    const n = Math.min(this.max, Math.max(2, count));
    for (let i = 0; i < n; i++) {
      let slot = this.slots.findIndex((s) => !s);
      if (slot < 0) {
        let oldest = 0;
        for (let j = 1; j < this.max; j++) {
          if (this.slots[j] && this.slots[j].serial < this.slots[oldest].serial) oldest = j;
        }
        slot = oldest;
      }
      const s = THREE.MathUtils.randFloat(0.65, 1.45) * scale
        * Math.min(1.9, Math.max(0.8, Math.min(half.x, half.z) * 0.42));
      const pos = new THREE.Vector3(
        center.x + THREE.MathUtils.randFloatSpread(Math.max(0.4, half.x * 0.9)),
        Math.max(0.5 + s * 0.5, center.y - half.y + s * 0.6),
        center.z + THREE.MathUtils.randFloatSpread(Math.max(0.4, half.z * 0.9))
      );
      this.slots[slot] = {
        pos,
        vel: new THREE.Vector3(
          THREE.MathUtils.randFloatSpread(2.4),
          THREE.MathUtils.randFloat(0.2, 2.2),
          THREE.MathUtils.randFloatSpread(2.4)
        ),
        spin: new THREE.Vector3(
          THREE.MathUtils.randFloatSpread(3.2),
          THREE.MathUtils.randFloatSpread(3.2),
          THREE.MathUtils.randFloatSpread(3.2)
        ),
        quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(
          Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI
        )),
        size: s,
        rest: false,
        serial: this.serial++,
        color: new THREE.Color(color),
      };
      this.mesh.setColorAt(slot, this.slots[slot].color);
      this.mesh.setMatrixAt(slot, this.hide);
    }
    this.mesh.visible = true;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  update(dt) {
    let active = false;
    const d = Math.min(dt || 1 / 60, 0.05);
    for (let i = 0; i < this.max; i++) {
      const s = this.slots[i];
      if (!s) {
        this.mesh.setMatrixAt(i, this.hide);
        continue;
      }
      active = true;
      if (!s.rest) {
        s.vel.y -= 12 * d;
        s.pos.addScaledVector(s.vel, d);
        const floor = s.size * 0.42;
        if (s.pos.y <= floor) {
          s.pos.y = floor;
          s.vel.y = Math.abs(s.vel.y) * 0.22;
          s.vel.x *= 0.55;
          s.vel.z *= 0.55;
          s.spin.multiplyScalar(0.55);
          if (Math.abs(s.vel.y) < 0.5 && Math.hypot(s.vel.x, s.vel.z) < 0.3) s.rest = true;
        }
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(
          s.spin.x * d, s.spin.y * d, s.spin.z * d
        ));
        s.quat.multiply(q);
      }
      this.dummy.position.copy(s.pos);
      this.dummy.quaternion.copy(s.quat);
      this.dummy.scale.setScalar(s.size);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = active;
  }

  clear() {
    this.slots.fill(null);
    for (let i = 0; i < this.max; i++) this.mesh.setMatrixAt(i, this.hide);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = false;
  }
}
