import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';

const SKIN = 0xd7a37b;
const SLEEVE = 0x26323e;
const CYAN = 0x8fe9ff;

function part(geo, color, x, y, z, rx = 0, ry = 0, rz = 0) {
  const g = geo.toNonIndexed ? geo.toNonIndexed() : geo.clone();
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)),
    new THREE.Vector3(1, 1, 1)
  );
  g.applyMatrix4(m);
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

/**
 * Small first-person hand: palm + thumb, index and middle fingers.
 * The three-finger silhouette matches the webcam gesture pose.
 */
export class HandModel {
  constructor(camera) {
    this.camera = camera;
    const geos = [];
    geos.push(part(new THREE.BoxGeometry(0.2, 0.25, 0.09), SKIN, 0, 0, 0));

    const finger = (x, len, w, color) => {
      let y = 0.12;
      const seg = [len * 0.42, len * 0.34, len * 0.24];
      for (let i = 0; i < 3; i++) {
        geos.push(part(new THREE.BoxGeometry(w, seg[i], w * 0.9), color, x, y + seg[i] / 2, 0));
        y += seg[i] + 0.008;
      }
      geos.push(part(new THREE.BoxGeometry(w * 0.9, 0.035, w * 0.8), 0xcbb08c, x, y, 0));
    };
    finger(-0.062, 0.22, 0.047, SKIN);
    finger(0.012, 0.245, 0.05, SKIN);
    // Thumb: one short box angled out from the palm.
    geos.push(part(new THREE.BoxGeometry(0.06, 0.16, 0.07), SKIN, -0.1, 0.045, 0.02, 0, 0, -0.6));

    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.72, metalness: 0.06,
      emissive: 0x102a33, emissiveIntensity: 0.3,
    });
    this.mesh = new THREE.Mesh(merged, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.group = new THREE.Group();
    this.group.add(this.mesh);
    this.group.visible = false;
    this.basePos = new THREE.Vector3(0.48, -0.31, -0.55);
    this.baseRot = new THREE.Euler(-0.62, -0.28, 0.18);
    this.group.position.copy(this.basePos);
    this.group.rotation.copy(this.baseRot);
    this.group.scale.setScalar(0.34);
    this.swingT = 0;
    this.swingDir = new THREE.Vector2(1, 0);
    this.power = 0.5;
    this.time = 0;
    camera.add(this.group);
  }

  setVisible(v) { this.group.visible = v; }

  swing(direction, power = 0.5) {
    this.group.visible = true;
    this.swingT = 0.0001;
    this.power = power;
    this.swingDir.set(direction.x, direction.y);
    if (this.swingDir.lengthSq() < 0.01) this.swingDir.set(1, 0);
    this.swingDir.normalize();
  }

  update(dt) {
    if (!this.group.visible) return;
    this.time += dt;
    if (this.swingT > 0) {
      this.swingT += dt / (0.3 + this.power * 0.16);
      if (this.swingT >= 1) this.swingT = 0;
    }
    const idle = Math.sin(this.time * 1.7) * 0.01;
    const t = this.swingT > 0 ? Math.sin(Math.PI * Math.min(1, this.swingT)) : 0;
    const dir = this.swingDir;
    const sweep = (t * 0.34) * this.power;
    this.group.position.set(
      this.basePos.x - dir.x * sweep * 0.6 + dir.x * sweep,
      this.basePos.y + idle - dir.y * sweep * 0.35,
      this.basePos.z - t * 0.08
    );
    this.group.rotation.set(
      this.baseRot.x - t * 0.25,
      this.baseRot.y + dir.x * t * 0.45,
      this.baseRot.z + dir.x * t * 1.0 + dir.y * t * 0.35
    );
  }
}
