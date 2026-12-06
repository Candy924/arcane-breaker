import * as THREE from 'three';

const MAX = 64;

export class CrystalPickups {
  constructor(scene, camera, onCollect) {
    this.scene = scene;
    this.camera = camera;
    this.onCollect = onCollect;
    this.items = [];
    this.geometry = new THREE.OctahedronGeometry(0.18, 0);
    this.material = new THREE.MeshBasicMaterial({
      color: 0x9fe8ff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
  }

  spawn(position, amount, visualCount = 4) {
    const total = Math.max(1, Math.floor(amount));
    const pieces = Math.min(MAX - this.items.length, Math.max(1, Math.min(8, visualCount)));
    if (pieces <= 0 || !Number.isFinite(position.x)) {
      this.onCollect(total);
      return;
    }
    let remaining = total;
    for (let i = 0; i < pieces; i++) {
      const part = i === pieces - 1 ? remaining : Math.max(1, Math.floor(total / pieces));
      remaining -= part;
      const mesh = new THREE.Mesh(this.geometry, this.material);
      mesh.position.set(
        position.x + (Math.random() - 0.5) * 2.4,
        position.y + 1.4 + Math.random() * 1.2,
        position.z + (Math.random() - 0.5) * 2.4
      );
      mesh.scale.setScalar(0.7 + Math.random() * 0.7);
      this.scene.add(mesh);
      this.items.push({
        mesh,
        amount: part,
        age: 0,
        life: 0.42 + Math.random() * 0.32,
        phase: Math.random() * Math.PI * 2,
        start: mesh.position.clone(),
      });
      if (remaining <= 0) break;
    }
    if (remaining > 0) this.onCollect(remaining);
  }

  update(dt) {
    const target = this.camera.position;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.age += dt;
      const t = Math.min(1, it.age / it.life);
      const ease = 1 - Math.pow(1 - t, 3);
      it.mesh.position.lerpVectors(it.start, target, ease);
      it.mesh.position.y += Math.sin(t * Math.PI) * 1.3;
      it.mesh.rotation.y += dt * 7;
      it.mesh.rotation.x += dt * 4;
      it.mesh.scale.setScalar((1 - ease * 0.55) * (0.8 + Math.sin(t * Math.PI) * 0.7));
      if (t >= 1) {
        this.scene.remove(it.mesh);
        this.items.splice(i, 1);
        this.onCollect(it.amount);
      }
    }
  }
}
