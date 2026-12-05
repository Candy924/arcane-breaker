import * as THREE from 'three';
import { heightAt } from './world.js';
import { qualityRank } from './quality.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);

function fissureTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, 512, 64);
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(150,245,255,0)');
  g.addColorStop(0.3, 'rgba(190,252,255,0.5)');
  g.addColorStop(0.5, 'rgba(255,255,255,1)');
  g.addColorStop(0.7, 'rgba(190,252,255,0.5)');
  g.addColorStop(1, 'rgba(150,245,255,0)');
  ctx.strokeStyle = g;
  ctx.lineWidth = 4;
  ctx.shadowColor = 'rgba(130,240,255,0.95)';
  ctx.shadowBlur = 12;
  ctx.beginPath();
  let y = 32;
  ctx.moveTo(0, y);
  for (let x = 0; x <= 512; x += 12) {
    y = 32 + rand(-8, 8);
    ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 22; i++) {
    const x = rand(0, 512);
    const y0 = 32 + rand(-5, 5);
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x + rand(-16, 16), y0 + rand(-22, 22));
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

function glowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0.2)', size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.28, outer);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* ============================================================
   Debris — pooled instanced chunks
   ============================================================ */
class DebrisSystem {
  constructor(scene, max = 950) {
    this.max = max;
    this.scene = scene;
    this.geo = new THREE.BoxGeometry(1, 1, 1);
    this.mat = new THREE.MeshStandardMaterial({ roughness: 0.92, metalness: 0.04 });
    this.mesh = new THREE.InstancedMesh(this.geo, this.mat, max);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.count = max;
    this.scene.add(this.mesh);
    this.pool = [];
    this.cursor = 0;
    this.dummy = new THREE.Object3D();
    this.hide = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
    this.hide.setPosition(0, -800, 0);
    for (let i = 0; i < max; i++) {
      this.pool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        spin: new THREE.Vector3(),
        size: 0.4,
        life: 0,
        maxLife: 1,
        color: new THREE.Color(),
      });
      this.mesh.setMatrixAt(i, this.hide);
      this.mesh.setColorAt(i, new THREE.Color(0x888888));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    this.anyActive = false;
  }

  spawn(pos, color, opts = {}) {
    const size = opts.size ?? 0.4;
    const speed = opts.speed ?? 3;
    const vy = opts.vy ?? 1.5;
    const life = opts.life ?? 2.4;
    let idx = -1;
    for (let n = 0; n < this.max; n++) {
      const i = (this.cursor + n) % this.max;
      if (!this.pool[i].active) { idx = i; this.cursor = (i + 1) % this.max; break; }
    }
    if (idx === -1) {
      idx = this.cursor;
      this.cursor = (this.cursor + 1) % this.max;
    }
    const d = this.pool[idx];
    d.active = true;
    d.pos.copy(pos);
    d.vel.set(rand(-1, 1) * speed, vy + rand(-0.5, 1.6), rand(-1, 1) * speed);
    d.rot.set(rand(0, 6.3), rand(0, 6.3), rand(0, 6.3));
    d.spin.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).multiplyScalar(opts.spin ?? 5);
    d.size = size;
    d.life = life;
    d.maxLife = life;
    d.color.copy(color);
    this.mesh.setColorAt(idx, d.color);
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.anyActive = true;
    return idx;
  }

  update(dt) {
    if (!this.anyActive) return;
    let active = 0;
    for (let i = 0; i < this.max; i++) {
      const d = this.pool[i];
      if (!d.active) continue;
      d.life -= dt;
      if (d.life <= 0) {
        d.active = false;
        this.mesh.setMatrixAt(i, this.hide);
        continue;
      }
      active++;
      d.vel.y -= 21 * dt;
      d.pos.addScaledVector(d.vel, dt);
      d.rot.x += d.spin.x * dt;
      d.rot.y += d.spin.y * dt;
      d.rot.z += d.spin.z * dt;

      const gy = heightAt(d.pos.x, d.pos.z) + d.size * 0.45;
      if (d.pos.y < gy) {
        d.pos.y = gy;
        if (Math.abs(d.vel.y) > 1.2) {
          d.vel.y *= -0.32;
          d.vel.x *= 0.62;
          d.vel.z *= 0.62;
          d.spin.multiplyScalar(0.65);
        } else {
          d.vel.y = 0;
          d.vel.x *= 0.85;
          d.vel.z *= 0.85;
          d.spin.multiplyScalar(0.8);
        }
      }

      const fade = clamp(d.life / 0.5, 0, 1);
      const s = d.size * (0.35 + 0.65 * Math.min(1, d.life / (d.maxLife * 0.7))) * fade;
      this.dummy.position.copy(d.pos);
      this.dummy.rotation.copy(d.rot);
      this.dummy.scale.setScalar(s);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.anyActive = active > 0;
  }

  clear() {
    for (let i = 0; i < this.max; i++) {
      this.pool[i].active = false;
      this.mesh.setMatrixAt(i, this.hide);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.anyActive = false;
  }
}

/* ============================================================
   Particle cloud — dust, sparks, magic motes
   ============================================================ */
class ParticleCloud {
  constructor(scene, max = 3800) {
    this.max = max;
    this.scene = scene;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.pool = [];
    for (let i = 0; i < max; i++) {
      this.pool.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        life: 0, maxLife: 1, baseSize: 1, alpha0: 1,
        gravity: 0, drag: 0,
        color: new THREE.Color(),
      });
      this.pos[i * 3 + 1] = -999;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) } },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        uniform float uPixelRatio;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uPixelRatio * (300.0 / max(0.1, -mv.z));
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 p = gl_PointCoord - 0.5;
          float d = length(p);
          if (d > 0.5) discard;
          float a = smoothstep(0.5, 0.0, d);
          a *= a;
          gl_FragColor = vec4(vColor, a * vAlpha);
        }
      `,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 4;
    this.scene.add(this.points);
    this.cursor = 0;
  }

  spawn(pos, color, opts = {}) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const p = this.pool[i];
    p.active = true;
    p.pos.copy(pos);
    p.vel.copy(opts.vel ?? new THREE.Vector3(rand(-1, 1), rand(0, 1.2), rand(-1, 1)));
    p.life = opts.life ?? 1.2;
    p.maxLife = p.life;
    p.baseSize = opts.size ?? 1.1;
    p.alpha0 = opts.alpha ?? 0.5;
    p.gravity = opts.gravity ?? 0;
    p.drag = opts.drag ?? 0.6;
    p.color.set(color);
    this.pos[i * 3] = p.pos.x;
    this.pos[i * 3 + 1] = p.pos.y;
    this.pos[i * 3 + 2] = p.pos.z;
    this.col[i * 3] = p.color.r;
    this.col[i * 3 + 1] = p.color.g;
    this.col[i * 3 + 2] = p.color.b;
    this.size[i] = p.baseSize;
    this.alpha[i] = p.alpha0;
  }

  dust(pos, color = 0x9a8a78, count = 3, spread = 1, opts = {}) {
    for (let i = 0; i < count; i++) {
      const p = new THREE.Vector3(
        pos.x + rand(-spread, spread),
        pos.y + rand(-spread * 0.4, spread * 0.8),
        pos.z + rand(-spread, spread)
      );
      this.spawn(p, color, {
        vel: new THREE.Vector3(rand(-1.4, 1.4), rand(0.2, 2.1), rand(-1.4, 1.4)),
        size: rand(0.9, 2.4) * (opts.scale ?? 1),
        life: rand(0.9, 2.2),
        alpha: rand(0.16, 0.36) * (opts.alpha ?? 1),
        gravity: -0.5,
        drag: 1.6,
      });
    }
  }

  sparks(pos, color = 0x9ffcff, count = 18, speed = 12) {
    for (let i = 0; i < count; i++) {
      const dir = new THREE.Vector3(rand(-1, 1), rand(-0.35, 1), rand(-1, 1)).normalize();
      this.spawn(pos, color, {
        vel: dir.multiplyScalar(rand(0.35, 1) * speed),
        size: rand(0.12, 0.42),
        life: rand(0.28, 0.9),
        alpha: rand(0.7, 1),
        gravity: -9,
        drag: 0.35,
      });
    }
  }

  update(dt) {
    const pos = this.pos, col = this.col, size = this.size, alpha = this.alpha;
    let any = false;
    for (let i = 0; i < this.max; i++) {
      const p = this.pool[i];
      if (!p.active) continue;
      any = true;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        alpha[i] = 0;
        continue;
      }
      p.vel.y -= p.gravity * dt;
      p.vel.multiplyScalar(1 - Math.min(0.9, p.drag * dt));
      p.pos.addScaledVector(p.vel, dt);
      const t = 1 - p.life / p.maxLife;
      pos[i * 3] = p.pos.x;
      pos[i * 3 + 1] = p.pos.y;
      pos[i * 3 + 2] = p.pos.z;
      alpha[i] = p.alpha0 * (1 - t) * (0.35 + 0.65 * Math.sin(Math.min(1, t * 1.15) * Math.PI));
      size[i] = p.baseSize * (1 + t * 1.8);
      col[i * 3] = p.color.r;
      col[i * 3 + 1] = p.color.g;
      col[i * 3 + 2] = p.color.b;
    }
    if (any) {
      this.points.geometry.attributes.position.needsUpdate = true;
      this.points.geometry.attributes.aColor.needsUpdate = true;
      this.points.geometry.attributes.aSize.needsUpdate = true;
      this.points.geometry.attributes.aAlpha.needsUpdate = true;
    }
  }

  clear() {
    for (const p of this.pool) p.active = false;
    for (let i = 0; i < this.max; i++) this.alpha[i] = 0;
    this.points.geometry.attributes.aAlpha.needsUpdate = true;
  }
}

/* ============================================================
   Shockwaves, flashes, impact light, screen shake
   ============================================================ */
class ShockwaveSystem {
  constructor(scene) {
    this.items = [];
    const geo = new THREE.RingGeometry(0.93, 1, 72);
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x9ffcff, transparent: true, opacity: 0,
        side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
        depthWrite: false, toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      mesh.renderOrder = 5;
      scene.add(mesh);
      this.items.push({ mesh, life: 0, maxLife: 1, maxScale: 10 });
    }
    this.i = 0;
  }

  spawn(pos, normal, color, maxScale = 10, duration = 0.8, thickness = 0.12) {
    const item = this.items[this.i];
    this.i = (this.i + 1) % this.items.length;
    item.mesh.visible = true;
    item.mesh.position.copy(pos);
    item.mesh.scale.setScalar(0.6);
    const n = normal ? normal.clone().normalize() : new THREE.Vector3(0, 1, 0);
    item.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    item.mesh.material.color.set(color);
    item.mesh.material.opacity = 0.62;
    item.life = duration;
    item.maxLife = duration;
    item.maxScale = maxScale;
    item.thickness = thickness;
    item.mesh.material.side = THREE.DoubleSide;
    item.mesh.rotation.z = Math.random() * 6.28;
  }

  update(dt) {
    for (const item of this.items) {
      if (!item.mesh.visible) continue;
      item.life -= dt;
      if (item.life <= 0) { item.mesh.visible = false; continue; }
      const t = 1 - item.life / item.maxLife;
      const s = 0.6 + (item.maxScale - 0.6) * (1 - Math.pow(1 - t, 2.4));
      item.mesh.scale.set(s, s, 1);
      item.mesh.material.opacity = (1 - t) * 0.58;
    }
  }

  clear() {
    for (const item of this.items) { item.mesh.visible = false; item.life = 0; }
  }
}

class FlashSystem {
  constructor(scene) {
    this.items = [];
    const tex = glowTexture('rgba(255,255,255,1)', 'rgba(160,240,255,0.35)');
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.SpriteMaterial({
        map: tex, color: 0xffffff, transparent: true, opacity: 0,
        depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.visible = false;
      sp.renderOrder = 6;
      scene.add(sp);
      this.items.push({ sp, life: 0, maxLife: 0.4, scale: 6 });
    }
    this.i = 0;
  }

  spawn(pos, color = 0xffffff, scale = 6, duration = 0.3) {
    const it = this.items[this.i];
    this.i = (this.i + 1) % this.items.length;
    it.sp.visible = true;
    it.sp.position.copy(pos);
    it.sp.material.color.set(color);
    it.sp.material.opacity = 1;
    it.sp.scale.setScalar(scale * 0.3);
    it.life = duration;
    it.maxLife = duration;
    it.scale = scale;
  }

  update(dt) {
    for (const it of this.items) {
      if (!it.sp.visible) continue;
      it.life -= dt;
      if (it.life <= 0) { it.sp.visible = false; continue; }
      const t = 1 - it.life / it.maxLife;
      it.sp.scale.setScalar(it.scale * (0.3 + t * 0.9));
      it.sp.material.opacity = (1 - t) * 0.95;
    }
  }

  clear() {
    for (const it of this.items) { it.sp.visible = false; it.life = 0; }
  }
}

export class ScreenShake {
  constructor() { this.trauma = 0; this.time = 0; this.enabled = true; }
  add(amount) {
    if (!this.enabled) return;
    this.trauma = clamp(this.trauma + amount, 0, 1);
  }
  update(dt) {
    this.time += dt;
    if (!this.enabled) { this.trauma = 0; return { x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, trauma: 0 }; }
    this.trauma = Math.max(0, this.trauma - dt * 1.35);
    const s = this.trauma * this.trauma;
    const n = (a, b) => Math.sin(this.time * a + b) * 0.6 + Math.sin(this.time * a * 2.3 + b * 1.7) * 0.4;
    return {
      x: n(31, 0.4) * s * 0.34,
      y: n(37, 1.9) * s * 0.3,
      z: n(29, 3.1) * s * 0.16,
      pitch: n(43, 2.2) * s * 0.024,
      yaw: n(39, 0.7) * s * 0.024,
      roll: n(33, 4.4) * s * 0.045,
      trauma: this.trauma,
    };
  }
}

/* ============================================================
   Public effects facade
   ============================================================ */
export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.particles = new ParticleCloud(scene, 3000);
    this.shockwaves = new ShockwaveSystem(scene);
    this.flashes = new FlashSystem(scene);
    this.debris = new DebrisSystem(scene, 480);
    this.shake = new ScreenShake();
    this.light = new THREE.PointLight(0x9ffcff, 0, 46, 2);
    this.scene.add(this.light);
    this.lightLife = 0;
    this.lightMax = 0.35;
    this.lightIntensity = 0;
    this.beams = [];
    this.fissures = [];
    this.fissureTex = fissureTexture();
    this.heads = [];
    this.headTex = glowTexture('rgba(245,255,255,1)', 'rgba(120,240,255,0.55)', 64);

    this.tmp = new THREE.Vector3();
  }

  dust(pos, color, count, spread, opts) { this.particles.dust(pos, color, count, spread, opts); }
  sparks(pos, color, count, speed) { this.particles.sparks(pos, color, count, speed); }
  shockwave(pos, normal, color, scale, duration, thickness) {
    this.shockwaves.spawn(pos, normal, color, scale, duration, thickness);
  }
  flash(pos, color, scale, duration) { this.flashes.spawn(pos, color, scale, duration); }

  shards(pos, color = 0xa9a49a, count = 12, power = 1) {
    for (let i = 0; i < count; i++) {
      const p = new THREE.Vector3(
        pos.x + rand(-2.4, 2.4),
        pos.y + rand(-1.2, 2.6),
        pos.z + rand(-2.4, 2.4)
      );
      this.debris.spawn(p, color, {
        size: rand(0.22, 0.75) * (0.8 + power * 0.5),
        speed: rand(3, 8) * (0.7 + power * 0.5),
        vy: rand(2, 6.5) * (0.6 + power * 0.7),
        life: rand(1.1, 2.3),
        spin: rand(3, 9),
      });
    }
  }

  skillBurst(pos, color = 0x9fe8ff, power = 1, scale = 1, rings = true) {
    const up = new THREE.Vector3(0, 1, 0);
    if (rings) {
      this.shockwave(pos, up, color, 5.0 * scale, 0.42, 0.16);
      this.shockwave(pos, up, color, 8.5 * scale, 0.62, 0.09);
      this.shockwave(pos, up, color, 12.0 * scale, 0.85, 0.045);
    }
    this.flash(pos, color, 2.8 + power * 2.4, 0.24);
    this.sparks(pos, color, Math.floor(14 + power * 20), 8 + power * 10);
    this.dust(pos, 0x9a8a78, Math.floor(6 + power * 8), 2.4 * scale, { scale: 1.15, alpha: 0.9 });
    this.shards(pos, color, Math.floor(9 + power * 15), power);
    this.flashLight(pos, color, 28 + power * 34, 0.3);
    this.shake.add(0.24 + power * 0.24);
  }

  spatialFissure(point, dir, normal, length = 10, color = 0x9fe8ff, life = 2.4) {
    const d = dir.clone(); d.y = 0;
    if (d.lengthSq() < 1e-4) d.set(0, 0, -1);
    d.normalize();
    const n = normal.clone().normalize();
    const side = new THREE.Vector3().crossVectors(n, d).normalize();
    const c = point.clone().addScaledVector(n, 0.045);
    const hl = length * 0.5;
    const hw = 0.32;
    const a = c.clone().addScaledVector(d, -hl).addScaledVector(side, -hw);
    const b = c.clone().addScaledVector(d, hl).addScaledVector(side, -hw);
    const e = c.clone().addScaledVector(d, hl).addScaledVector(side, hw);
    const f = c.clone().addScaledVector(d, -hl).addScaledVector(side, hw);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([
      a.x, a.y, a.z, b.x, b.y, b.z, e.x, e.y, e.z,
      a.x, a.y, a.z, e.x, e.y, e.z, f.x, f.y, f.z,
    ], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([
      0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1,
    ], 2));
    const mat = new THREE.MeshBasicMaterial({
      map: this.fissureTex, color, transparent: true, opacity: 0.9,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    this.fissures.push({ mesh, geo, mat, age: 0, life });
  }

  arcaneMotes(point, color = 0x9fe8ff, count = 8) {
    for (let i = 0; i < count; i++) {
      const p = new THREE.Vector3(
        point.x + rand(-2.2, 2.2),
        point.y + rand(-0.3, 1.6),
        point.z + rand(-2.2, 2.2)
      );
      this.particles.spawn(p, color, {
        vel: new THREE.Vector3(rand(-0.4, 0.4), rand(0.15, 0.8), rand(-0.4, 0.4)),
        size: rand(0.1, 0.3),
        life: rand(1.4, 3.0),
        alpha: rand(0.3, 0.7),
        gravity: -0.08,
        drag: 0.8,
      });
    }
  }

  skillLine(origin, dir, length = 200, color = 0x9fe8ff) {
    const d = dir.clone(); d.y = 0;
    if (d.lengthSq() < 1e-4) d.set(0, 0, -1);
    d.normalize();
    const right = new THREE.Vector3(-d.z, 0, d.x);
    const start = origin.clone().addScaledVector(d, 18);
    const end = start.clone().addScaledVector(d, length);
    start.y = 2.1; end.y = 2.1;
    const half = 0.16;

    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      start.x + right.x * half, start.y, start.z + right.z * half,
      start.x - right.x * half, start.y, start.z - right.z * half,
      end.x + right.x * half, end.y, end.z + right.z * half,
      start.x - right.x * half, start.y, start.z - right.z * half,
      end.x - right.x * half, end.y, end.z - right.z * half,
      end.x + right.x * half, end.y, end.z + right.z * half,
    ], 3));
    const lineMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.92, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const line = new THREE.Mesh(lineGeo, lineMat);
    line.renderOrder = 5;
    this.scene.add(line);

    this.beams.push({ line, age: 0, life: 0.75, lineMat });
  }

  skillLineHead(origin, dir, length = 420, color = 0x9fe8ff, duration = 0.5) {
    const d = dir.clone(); d.y = 0;
    if (d.lengthSq() < 1e-4) d.set(0, 0, -1);
    d.normalize();
    const mat = new THREE.SpriteMaterial({
      map: this.headTex, color, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const sp = new THREE.Sprite(mat);
    sp.scale.setScalar(4.2);
    sp.position.copy(origin).addScaledVector(d, 18);
    sp.position.y = 2.1;
    sp.renderOrder = 6;
    this.scene.add(sp);
    this.heads.push({ sp, mat, dir: d, origin: origin.clone(), length, age: 0, life: duration });
  }

  flashLight(pos, color = 0x9ffcff, intensity = 40, duration = 0.42) {
    this.light.position.copy(pos);
    this.light.color.set(color);
    this.lightIntensity = intensity;
    this.light.intensity = intensity;
    this.lightLife = duration;
    this.lightMax = duration;
  }

  impact(pos, color = 0x9ffcff, power = 1) {
    this.flash(pos, color, 2.2 + power * 3.0, 0.24);
    this.sparks(pos, color, Math.floor(12 + power * 22), 8 + power * 9);
    this.dust(pos, 0x9a8a78, Math.floor(4 + power * 6), 1.4);
    this.shockwave(pos, new THREE.Vector3(0, 1, 0), color, 3.2 + power * 4.2, 0.5);
    this.shards(pos, color, Math.floor(3 + power * 6), power);
    this.flashLight(pos, color, 24 + power * 24, 0.3);
    this.shake.add(0.2 + power * 0.24);
  }

  update(dt) {
    this.particles.update(dt);
    this.shockwaves.update(dt);
    this.flashes.update(dt);
    this.debris.update(dt);
    for (let i = this.heads.length - 1; i >= 0; i--) {
      const h = this.heads[i];
      h.age += dt;
      const t = clamp(h.age / h.life, 0, 1);
      h.sp.position.copy(h.origin).addScaledVector(h.dir, 18 + h.length * t);
      h.sp.position.y = 2.1;
      h.mat.opacity = Math.sin(Math.PI * Math.min(1, t * 1.05)) * 0.95;
      h.sp.scale.setScalar(3.4 + Math.sin(t * Math.PI) * 2.8);
      if (t >= 1) {
        this.scene.remove(h.sp);
        h.mat.dispose();
        this.heads.splice(i, 1);
      }
    }
    for (let i = this.fissures.length - 1; i >= 0; i--) {
      const f = this.fissures[i];
      f.age += dt;
      const t = clamp(f.age / f.life, 0, 1);
      f.mat.opacity = Math.pow(1 - t, 1.45) * 0.9 * (0.82 + 0.18 * Math.sin(f.age * 34));
      if (t >= 1) {
        this.scene.remove(f.mesh);
        f.geo.dispose(); f.mat.dispose();
        this.fissures.splice(i, 1);
      }
    }
    for (let i = this.beams.length - 1; i >= 0; i--) {
      const b = this.beams[i];
      b.age += dt;
      const t = clamp(b.age / b.life, 0, 1);
      b.lineMat.opacity = (1 - t) * 0.92;
      if (t >= 1) {
        this.scene.remove(b.line);
        b.line.geometry.dispose(); b.lineMat.dispose();
        this.beams.splice(i, 1);
      }
    }
    if (this.lightLife > 0) {
      this.lightLife -= dt;
      const t = clamp(this.lightLife / this.lightMax, 0, 1);
      this.light.intensity = this.lightIntensity * t * t;
    } else {
      this.light.intensity = 0;
    }
  }

  clear() {
    this.particles.clear();
    this.shockwaves.clear();
    this.flashes.clear();
    this.debris.clear();
    for (const h of this.heads) {
      this.scene.remove(h.sp);
      h.mat.dispose();
    }
    this.heads.length = 0;
    for (const f of this.fissures) {
      this.scene.remove(f.mesh);
      f.geo.dispose(); f.mat.dispose();
    }
    this.fissures.length = 0;
    for (const b of this.beams) {
      this.scene.remove(b.line);
      b.line.geometry.dispose(); b.lineMat.dispose();
    }
    this.beams.length = 0;
    this.shake.trauma = 0;
    this.light.intensity = 0;
  }
}
