import * as THREE from 'three';
import { qualityRank } from './quality.js';

const CHUNK = 54;
const STYLE_WALL = [0xb7a48b, 0x8d9aa8, 0x99879d, 0x8d9a80, 0xa48d9c];
const dummy = new THREE.Object3D();
const tmp = new THREE.Vector3();
const tmpBox = new THREE.Box3();

function hash(cx, cz, k) {
  let h = (cx * 374761393 + cz * 668265263 + k * 1442695040) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function rngFor(cx, cz, k) {
  let a = hash(cx, cz, k) || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeFacadeTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#cfc7b9';
  ctx.fillRect(0, 0, size, size);
  const cols = 4, rows = 6;
  const cw = size / cols, ch = size / rows;
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const lit = (x * 7 + y * 11) % 5 === 0;
      ctx.fillStyle = lit ? 'rgba(255,205,140,0.95)' : 'rgba(18,29,38,0.88)';
      ctx.fillRect(x * cw + cw * 0.2, y * ch + ch * 0.2, cw * 0.6, ch * 0.55);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 2;
  return t;
}
const FACADE_TEX = makeFacadeTexture();

function qualityConfig() {
  const q = qualityRank();
  if (q >= 3) return { full: 5, mid: 8, proxy: 10 };
  if (q >= 2) return { full: 4, mid: 6, proxy: 8 };
  if (q === 0) return { full: 2, mid: 3, proxy: 5 };
  return { full: 3, mid: 5, proxy: 7 };
}

function hasMesh(root) {
  let vertices = 0;
  root.traverse((o) => {
    if (o.isMesh && o.geometry?.attributes?.position) {
      vertices += o.geometry.attributes.position.count;
    }
  });
  return vertices > 16;
}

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

function makeDefs(cx, cz) {
  const r = rngFor(cx, cz, 101);
  const count = 3 + (hash(cx, cz, 99) % 3);
  const defs = [];
  const school = hash(cx, cz, 77) % 29 === 0;
  for (let k = 0; k < count; k++) {
    const isSchool = school && k === 0;
    const style = Math.floor(r() * 4);
    const tower = !isSchool && r() < 0.2;
    const gx = k % 3;
    const gz = Math.floor(k / 3);
    const x = isSchool ? cx * CHUNK + 27 : cx * CHUNK + 16 + gx * 11 + (r() - 0.5) * 2;
    const z = isSchool ? cz * CHUNK + 27 : cz * CHUNK + 17 + gz * 13 + (r() - 0.5) * 2;
    if (Math.hypot(x, z) < 96) continue;
    const vw = isSchool ? 8 : 3 + Math.floor(r() * 2);
    const vd = isSchool ? 6 : 3 + Math.floor(r() * 2);
    const vh = isSchool ? 7 : tower ? 13 + Math.floor(r() * 13) : 6 + Math.floor(r() * 9);
    defs.push({
      x, z, vw, vd, vh,
      s: style,
      tower: tower && !isSchool,
      material: ['concrete', 'stone', 'wood', 'glass', 'metal'][style % 5],
      school: isSchool,
      name: isSchool ? `外環小學 ${cx + 40}-${cz + 40}` : `外環 ${cx + 40}-${cz + 40} · ${k + 1}`,
    });
  }
  return defs;
}

export class CityStreamer {
  constructor(city, player) {
    this.city = city;
    this.player = player;
    this.scene = city.scene;
    this.chunks = new Map();
    this.timer = 0;
    this.occluders = [];
    this.occlusionTimer = 0;
    this.destroyed = new Map();
    this.suspended = false;
    this.cfg = qualityConfig();
    this.frustum = new THREE.Frustum();
    this.proj = new THREE.Matrix4();
    this.update(0, true);
  }

  update(dt, force = false) {
    if (this.suspended && !force) return;
    this.timer -= dt;
    if (this.timer > 0 && !force) return;
    this.timer = 0.22;
    this.cfg = qualityConfig();

    const px = this.player?.pos?.x ?? 0;
    const pz = this.player?.pos?.z ?? 64;
    const camera = this.player?.camera || null;
    if (camera) {
      camera.updateMatrixWorld();
      this.proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.proj);
    }

    this.ensureChunks(px, pz);
    this.occlusionTimer -= dt;
    if (this.occlusionTimer <= 0) {
      this.occlusionTimer = 0.45;
      this.refreshOccluders(px, pz);
    }

    const all = [...this.chunks.values()].sort((a, b) => a.dist - b.dist);
    for (const chunk of all) {
      chunk.dist = Math.hypot(chunk.wx - px, chunk.wz - pz);
      if (chunk.dist <= this.cfg.full * CHUNK && !chunk.fullLoaded && !chunk.loading) {
        this.loadFullChunk(chunk);
      } else if (chunk.fullLoaded && chunk.dist > (this.cfg.full + 1.1) * CHUNK && performance.now() > (chunk.pinUntil || 0)) {
        chunk.midFade = Math.max(chunk.midFade, 0.55);
        this.unloadFullChunk(chunk);
      }
    }
    for (const chunk of all) this.updateChunk(chunk, px, pz, force ? 0.24 : dt);
  }

  setSuspended(suspended) {
    if (suspended === this.suspended) return;
    this.suspended = suspended;
    if (suspended) {
      for (const chunk of [...this.chunks.values()]) this.removeChunk(chunk);
    }
  }

  pinVisibleFull(camera, range = 220, pinMs = 2600) {
    if (!camera) return;
    camera.updateMatrixWorld();
    this.proj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.proj);
    const until = performance.now() + pinMs;
    const pos = camera.position;
    for (const chunk of this.chunks.values()) {
      if (!chunk.fullLoaded) continue;
      if (Math.hypot(chunk.wx - pos.x, chunk.wz - pos.z) > range + CHUNK) continue;
      const sphere = new THREE.Sphere(new THREE.Vector3(chunk.wx, 18, chunk.wz), CHUNK * 0.8 + 30);
      if (!this.frustum.intersectsSphere(sphere)) continue;
      chunk.pinUntil = until;
      chunk.unloading = false;
      for (const b of chunk.buildings) if (b.root && !b.cut) b.root.visible = true;
      chunk.mid.visible = false;
      chunk.far.visible = false;
      chunk.midFade = 0;
      chunk.farFade = 0;
    }
  }

  upgradeArea(point, radius = 45, pinMs = 1800) {    const until = performance.now() + pinMs;
    let loaded = 0;
    for (const chunk of this.chunks.values()) {
      if (Math.hypot(chunk.wx - point.x, chunk.wz - point.z) > radius + CHUNK * 0.6) continue;
      chunk.pinUntil = until;
      chunk.unloading = false;
      if (!chunk.fullLoaded && !chunk.loading) { this.loadFullChunk(chunk); loaded++; }
    }
    return loaded;
  }

  upgradeCorridor(origin, dir, length, width = 44, pinMs = 2400) {
    const until = performance.now() + pinMs;
    let loaded = 0;
    for (const chunk of this.chunks.values()) {
      const dx = chunk.wx - origin.x;
      const dz = chunk.wz - origin.z;
      const along = dx * dir.x + dz * dir.z;
      const perp = Math.abs(dx * dir.z - dz * dir.x);
      if (along < -CHUNK || along > length + CHUNK) continue;
      if (perp > width * 0.5 + CHUNK * 0.65) continue;
      chunk.pinUntil = until;
      chunk.unloading = false;
      if (!chunk.fullLoaded && !chunk.loading) { this.loadFullChunk(chunk); loaded++; }
    }
    return loaded;
  }

  raycastProxy(origin, dir, range = 200) {
    let best = null;
    for (const chunk of this.chunks.values()) {
      if (chunk.fullLoaded) continue;
      const dead = this.destroyed.get(chunk.key);
      for (let i = 0; i < chunk.defs.length; i++) {
        if (dead?.has(i)) continue;
        const def = chunk.defs[i];
        const w = def.vw * 1.3, h = def.vh * 1.3, dep = def.vd * 1.3;
        const box = new THREE.Box3(
          new THREE.Vector3(def.x - w / 2, 0, def.z - dep / 2),
          new THREE.Vector3(def.x + w / 2, h, def.z + dep / 2)
        );
        const t = rayBox(origin, dir, box, range);
        if (t !== null && (!best || t < best.t)) {
          best = { t, point: origin.clone().addScaledVector(dir, t), def };
        }
      }
    }
    return best;
  }

  damageProxies({ normal, point, range = 620, radius = null, max = 500, camera }) {    const cam = camera || this.player?.camera;
    if (cam) {
      cam.updateMatrixWorld();
      this.proj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.proj);
    }
    const n = normal.clone().normalize();
    const d = n.dot(point);
    const cameraPos = cam?.position || point;
    const hits = [];
    for (const chunk of this.chunks.values()) {
      if (chunk.fullLoaded) {
        for (const ep of chunk.errorProxies) {
          if (!ep.visible) continue;
          const def = ep.userData.def;
          if (!def) continue;
          const w = def.vw * 1.3, h = def.vh * 1.3, dep = def.vd * 1.3;
          const cx = def.x, cz = def.z, cy = h * 0.5;
          if (radius !== null && Math.hypot(cx - point.x, cz - point.z) > radius + 3) continue;
          const box = new THREE.Box3(
            new THREE.Vector3(cx - w / 2, 0, cz - dep / 2),
            new THREE.Vector3(cx + w / 2, h, cz + dep / 2)
          );
          if (box.distanceToPoint(cameraPos) > range) continue;
          if (!this.frustum.intersectsBox(box)) continue;
          const ext = Math.abs(n.x) * (w / 2) + Math.abs(n.y) * (h / 2) + Math.abs(n.z) * (dep / 2);
          if (Math.abs(n.x * cx + n.y * cy + n.z * cz - d) > ext + 0.25) continue;
          ep.visible = false;
          hits.push({ x: cx, y: Math.max(2, h * 0.55), z: cz, id: `${chunk.key}:err:${cx}:${cz}` });
          if (hits.length >= max) return hits;
        }
        continue;
      }
      const dead = this.destroyed.get(chunk.key) || new Set();
      for (let i = 0; i < chunk.defs.length; i++) {
        if (dead.has(i)) continue;
        const def = chunk.defs[i];
        const w = def.vw * 1.3, h = def.vh * 1.3, dep = def.vd * 1.3;
        const cx = def.x, cz = def.z, cy = h * 0.5;
        if (radius !== null && Math.hypot(cx - point.x, cz - point.z) > radius + 3) continue;
        const box = new THREE.Box3(
          new THREE.Vector3(cx - w / 2, 0, cz - dep / 2),
          new THREE.Vector3(cx + w / 2, h, cz + dep / 2)
        );
        if (box.distanceToPoint(cameraPos) > range) continue;
        if (!this.frustum.intersectsBox(box)) continue;
        const ext = Math.abs(n.x) * (w / 2) + Math.abs(n.y) * (h / 2) + Math.abs(n.z) * (dep / 2);
        if (Math.abs(n.x * cx + n.y * cy + n.z * cz - d) > ext + 0.25) continue;
        dead.add(i);
        this.destroyed.set(chunk.key, dead);
        dummy.position.set(cx, 0, cz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(0.0001, 0.0001, 0.0001);
        dummy.updateMatrix();
        chunk.mid.setMatrixAt(i, dummy.matrix);
        chunk.far.setMatrixAt(i, dummy.matrix);
        chunk.mid.instanceMatrix.needsUpdate = true;
        chunk.far.instanceMatrix.needsUpdate = true;
        hits.push({ x: cx, y: Math.max(2, h * 0.55), z: cz, id: `${chunk.key}:${i}` });
        if (hits.length >= max) return hits;
      }
    }
    return hits;
  }

  upgradeScreen(origin, forward, range = 620, halfAngle = 1.22, pinMs = 3200) {
    const until = performance.now() + pinMs;
    const fx = forward.x, fz = forward.z;
    const fl = Math.hypot(fx, fz) || 1;
    const dx = fx / fl, dz = fz / fl;
    const cosLimit = Math.cos(halfAngle);
    let loaded = 0;
    for (const chunk of this.chunks.values()) {
      const vx = chunk.wx - origin.x;
      const vz = chunk.wz - origin.z;
      const dist = Math.hypot(vx, vz);
      if (dist > range + CHUNK) continue;
      const along = vx * dx + vz * dz;
      if (along <= 0) continue;
      const len = Math.hypot(vx, vz) || 1;
      if (along / len < cosLimit) continue;
      chunk.pinUntil = until;
      chunk.unloading = false;
      if (!chunk.fullLoaded && !chunk.loading) { this.loadFullChunk(chunk); loaded++; }
    }
    return loaded;
  }

  ensureChunks(px, pz) {
    const pcx = Math.floor(px / CHUNK);
    const pcz = Math.floor(pz / CHUNK);
    const R = this.cfg.proxy;
    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        if (Math.hypot(dx, dz) > R + 0.15) continue;
        const cx = pcx + dx;
        const cz = pcz + dz;
        const key = `${cx}:${cz}`;
        if (this.chunks.has(key)) continue;
        const wx = cx * CHUNK + CHUNK * 0.5;
        const wz = cz * CHUNK + CHUNK * 0.5;
        if (Math.hypot(wx, wz) < 96) continue;
        const defs = makeDefs(cx, cz);
        if (!defs.length) continue;
        this.chunks.set(key, this.createChunk(key, cx, cz, wx, wz, defs));
      }
    }
  }

  createChunk(key, cx, cz, wx, wz, defs) {
    const midMat = new THREE.MeshStandardMaterial({
      map: FACADE_TEX, color: 0xffffff, roughness: 0.86, metalness: 0.04,
      transparent: true, opacity: 0, depthWrite: true,
    });
    const farMat = new THREE.MeshBasicMaterial({
      color: 0x58606a, transparent: true, opacity: 0, depthWrite: true,
      toneMapped: false,
    });
    const mid = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), midMat, defs.length);
    const far = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), farMat, defs.length);
    for (const mesh of [mid, far]) {
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      this.scene.add(mesh);
    }
    defs.forEach((def, i) => {
      const w = def.vw * 1.3;
      const d = def.vd * 1.3;
      const h = def.vh * 1.3;
      dummy.position.set(def.x, h * 0.5, def.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(w, h, d);
      if (this.destroyed.get(key)?.has(i)) dummy.scale.set(0.0001, 0.0001, 0.0001);
      dummy.updateMatrix();
      mid.setMatrixAt(i, dummy.matrix);
      far.setMatrixAt(i, dummy.matrix);
      const col = new THREE.Color(STYLE_WALL[def.s % STYLE_WALL.length]);
      mid.setColorAt(i, col);
      far.setColorAt(i, col.clone().multiplyScalar(0.55));
    });
    mid.instanceMatrix.needsUpdate = true;
    far.instanceMatrix.needsUpdate = true;
    if (mid.instanceColor) mid.instanceColor.needsUpdate = true;
    if (far.instanceColor) far.instanceColor.needsUpdate = true;

    return {
      key, cx, cz, wx, wz, defs,
      dist: Math.hypot(wx - (this.player?.pos?.x ?? 0), wz - (this.player?.pos?.z ?? 64)),
      mid, far, midMat, farMat,
      midFade: 0, farFade: 0,
      fullLoaded: false, loading: false, unloading: false,
      lod: 'far', inFrustum: true, occluded: false,
      buildings: [], errorProxies: [],
    };
  }

  loadFullChunk(chunk) {
    chunk.loading = true;
    const dead = this.destroyed.get(chunk.key);
    for (let i = 0; i < chunk.defs.length; i++) {
      if (dead?.has(i)) continue;
      const def = chunk.defs[i];
      const b = this.loadBuilding(def, chunk.key, i);
      if (b) chunk.buildings.push(b);
      else chunk.errorProxies.push(this.makeErrorProxy(def, chunk.key));
    }
    chunk.fullLoaded = true;
    chunk.loading = false;
  }

  onBuildingCut(b) {
    if (!b || b._proxyHidden) return;
    b._proxyHidden = true;
    const chunk = this.chunks.get(b.streamChunk);
    const i = b.streamIndex;
    if (!chunk || !Number.isInteger(i)) return;
    const def = chunk.defs[i];
    if (!def) return;
    dummy.position.set(def.x, 0, def.z);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(0.0001, 0.0001, 0.0001);
    dummy.updateMatrix();
    chunk.mid.setMatrixAt(i, dummy.matrix);
    chunk.far.setMatrixAt(i, dummy.matrix);
    chunk.mid.instanceMatrix.needsUpdate = true;
    chunk.far.instanceMatrix.needsUpdate = true;
  }

  unloadFullChunk(chunk) {
    for (const b of chunk.buildings) this.city.removeBuilding(b);    for (const p of chunk.errorProxies) {
      this.scene.remove(p);
      p.geometry.dispose();
      p.material.dispose();
    }
    chunk.buildings = [];
    chunk.errorProxies = [];
    chunk.fullLoaded = false;
  }

  loadBuilding(def, chunkKey, streamIndex) {
    for (let attempt = 0; attempt < 3; attempt++) {
      let b = null;
      try {
        b = this.city.addBuilding(def);
      } catch {
        b = null;
      }
      if (b && hasMesh(b.root)) {
        b.streamed = true;
        b.streamChunk = chunkKey;
        b.streamIndex = streamIndex;
        b.streamState = 'ok';
        b.streamAttempts = attempt;
        return b;
      }
      if (b) this.city.removeBuilding(b);
    }
    def.streamState = 'error';
    return null;
  }

  makeErrorProxy(def, chunkKey) {
    const w = def.vw * 1.3, d = def.vd * 1.3, h = def.vh * 1.3;
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshBasicMaterial({ color: 0x4a4f59, transparent: true, opacity: 0.85, toneMapped: false })
    );
    mesh.position.set(def.x, h * 0.5, def.z);
    mesh.visible = false;
    mesh.userData.streamChunk = chunkKey;
    mesh.userData.def = def;
    this.scene.add(mesh);
    return mesh;
  }

  refreshOccluders(px, pz) {
    const candidates = [];
    for (const b of this.city.buildings) {
      if (b.cut || b.streamState === 'error') continue;
      const d = Math.hypot(b.cx - px, b.cz - pz);
      if (d > 150) continue;
      if (b.w * b.d < 55 && b.h < 20) continue;
      candidates.push({ b, d });
    }
    candidates.sort((a, b) => a.d - b.d);
    this.occluders = candidates.slice(0, 5).map(({ b }) => {
      const box = b.aabbLocal.clone().translate(b.root.position);
      box.expandByScalar(-0.4);
      return box;
    });
  }

  updateChunk(chunk, px, pz, dt) {
    const dist = chunk.dist;
    const cfg = this.cfg;
    const pinned = performance.now() < (chunk.pinUntil || 0);
    const outer = (cfg.proxy + 1.25) * CHUNK;
    if (pinned) chunk.unloading = false;
    if (dist > outer && !chunk.unloading) {
      chunk.unloading = true;
      const proxyFade = chunk.lod === 'far' ? 'farFade' : 'midFade';
      chunk[proxyFade] = Math.max(chunk[proxyFade], 0.75);
    } else if (chunk.unloading && dist < cfg.proxy * CHUNK) {
      chunk.unloading = false;
    }

    const sphere = new THREE.Sphere(
      new THREE.Vector3(chunk.wx, 18, chunk.wz),
      CHUNK * 0.8 + 30
    );
    chunk.inFrustum = this.frustum.intersectsSphere(sphere);
    chunk.occluded = false;
    if (chunk.inFrustum && dist > cfg.full * CHUNK && this.occluders.length) {
      const target = tmp.set(chunk.wx, 9, chunk.wz);
      const origin = this.player.camera.position;
      const dir = target.clone().sub(origin);
      const len = dir.length();
      dir.multiplyScalar(1 / Math.max(1, len));
      for (const box of this.occluders) {
        const hit = rayBox(origin, dir, box, len);
        if (hit !== null && hit < len - 18) { chunk.occluded = true; break; }
      }
    }

    const visible = chunk.inFrustum && !chunk.occluded;
    const near = chunk.fullLoaded && dist <= (cfg.full + 0.55) * CHUNK;
    let lod = 'far';
    if (dist <= (cfg.full - 0.35) * CHUNK && chunk.fullLoaded) lod = 'near';
    else if (dist <= (cfg.mid + 0.55) * CHUNK) lod = 'mid';

    if (chunk.lod === 'near' && lod === 'mid') chunk.midFade = Math.max(chunk.midFade, 0.35);
    chunk.lod = lod;

    const nearVisible = visible && (near || (pinned && chunk.fullLoaded));
    for (const b of chunk.buildings) {
      if (!b.root) continue;
      if (b.cut) {
        if (!b._proxyHidden) this.onBuildingCut(b);
        b.root.visible = false;
      } else {
        b.root.visible = nearVisible;
      }
    }
    for (const p of chunk.errorProxies) p.visible = nearVisible;

    const targetMid = visible && !nearVisible && lod !== 'far' ? 1 : 0;
    const targetFar = visible && !nearVisible && lod === 'far' ? 1 : 0;
    const target = chunk.unloading ? 0 : 1;
    const rate = Math.min(1, dt * 4.2);
    chunk.midFade += (targetMid * target - chunk.midFade) * rate;
    chunk.farFade += (targetFar * target - chunk.farFade) * rate;
    if (!visible) { chunk.midFade = 0; chunk.farFade = 0; }

    chunk.mid.visible = chunk.midFade > 0.015;
    chunk.far.visible = chunk.farFade > 0.015;
    chunk.midMat.opacity = chunk.midFade * 0.94;
    chunk.farMat.opacity = chunk.farFade * 0.8;

    if (chunk.unloading && chunk.midFade < 0.01 && chunk.farFade < 0.01) {
      this.removeChunk(chunk);
    }
  }

  removeChunk(chunk) {
    for (const b of chunk.buildings) this.city.removeBuilding(b);
    for (const p of chunk.errorProxies) {
      this.scene.remove(p);
      p.geometry.dispose();
      p.material.dispose();
    }
    for (const mesh of [chunk.mid, chunk.far]) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
    this.chunks.delete(chunk.key);
  }
}
