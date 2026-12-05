import * as THREE from 'three';
import { HandModel } from './handmodel.js';
import { qualityRank } from './quality.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rand = (a = 0, b = 1) => a + Math.random() * (b - a);

/* ============================================================
   One blade. One cut. Screen direction becomes the edge.
   ============================================================ */
function beamMaterial(colorA, colorB) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
      uOpacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uOpacity;
      varying vec2 vUv;
      void main() {
        float edge = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
        float core = smoothstep(0.38, 0.5, vUv.x) * (1.0 - smoothstep(0.5, 0.62, vUv.x));
        float fade = smoothstep(0.0, 0.06, vUv.y) * (1.0 - smoothstep(0.72, 1.0, vUv.y));
        vec3 col = mix(uColorA, uColorB, vUv.y);
        col = mix(col, vec3(1.0), core * 0.8);
        gl_FragColor = vec4(col * 1.4, edge * fade * uOpacity);
      }
    `,
  });
}

function pathMaterial(colorA, colorB) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColorA: { value: new THREE.Color(colorA) },
      uColorB: { value: new THREE.Color(colorB) },
      uOpacity: { value: 1 },
      uProgress: { value: 1 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColorA;
      uniform vec3 uColorB;
      uniform float uOpacity;
      uniform float uProgress;
      varying vec2 vUv;
      void main() {
        if (vUv.y > uProgress) discard;
        float edge = smoothstep(0.0, 0.36, vUv.x) * smoothstep(1.0, 0.64, vUv.x);
        float core = smoothstep(0.46, 0.5, vUv.x) * (1.0 - smoothstep(0.5, 0.54, vUv.x));
        float tip = 1.0 - smoothstep(0.94, 1.0, vUv.y);
        vec3 col = mix(uColorA, uColorB, vUv.y);
        col = mix(col, vec3(1.0), core * 0.35);
        gl_FragColor = vec4(col * 1.05, edge * tip * uOpacity);
      }
    `,
  });
}

function slashTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,0.98)');
  g.addColorStop(0.18, 'rgba(220,252,255,0.7)');
  g.addColorStop(0.55, 'rgba(120,210,255,0.16)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class SpellSystem {
  constructor({ scene, camera, player, city, effects, audio, ui }) {
    this.scene = scene;
    this.camera = camera;
    this.player = player;
    this.city = city;
    this.effects = effects;
    this.audio = audio;
    this.ui = ui;
    this.slashTex = slashTexture();
    this.hand = new HandModel(camera);
    this.transients = [];
    this.pending = [];
    this.time = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.activeCast = null;
    this.castPieces = 0;
    this.specialCd = 0;
    this.worldUp = new THREE.Vector3(0, 1, 0);
  }

  schedule(delay, fn) { this.pending.push({ delay, fn }); }

  haptic(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch { /* iOS ignores */ }
  }

  cast(gesture, screenPoint = null) {
    if (!gesture) return null;
    const g = gesture;
    const { forward, right, up } = this.player.getBasis();
    const origin = this.camera.position.clone();
    let aim;
    if (screenPoint && Number.isFinite(screenPoint.x) && Number.isFinite(screenPoint.y)) {
      const ndc = new THREE.Vector2(
        (screenPoint.x / window.innerWidth) * 2 - 1,
        -(screenPoint.y / window.innerHeight) * 2 + 1
      );
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, this.camera);
      aim = ray.ray.direction.clone().normalize();
    } else {
      aim = forward.clone();
      aim.applyAxisAngle(up, -g.direction.x * 0.045);
      aim.applyAxisAngle(right, -g.direction.y * 0.035);
      aim.normalize();
    }

    let swing = right.clone().multiplyScalar(g.direction.x)
      .add(up.clone().multiplyScalar(-g.direction.y));
    if (swing.lengthSq() < 0.02) swing.copy(up);
    swing.normalize();
    const normal = new THREE.Vector3().crossVectors(aim, swing);
    if (normal.lengthSq() < 1e-5) normal.copy(this.worldUp);
    normal.normalize();

    const upDot = Math.abs(normal.dot(this.worldUp));
    const cutLabel = upDot > 0.66 ? '橫向切面' : upDot < 0.34 ? '縱向切面' : '斜向切面';

    const hit = this.city.raycastAABB(origin, aim, g.reach);
    const anchor = hit ? hit.point.clone() : origin.clone().addScaledVector(aim, g.reach);

    this.castPieces = 0;
    this.activeCast = {
      name: g.spell.name, power: g.power, sharpness: g.sharpness,
      reach: g.reach, cutLabel, color: g.spell.color, accent: g.spell.accent,
      target: screenPoint ? { x: screenPoint.x, y: screenPoint.y } : null,
      anchor: anchor.clone(),
    };
    this.ui.showCast(g, { blocks: 0, cutLabel, reach: g.reach });
    this.hand.swing(g.direction, g.power);
    this.audio.whoosh(g.power, g.key, g.sharpness);
    this.haptic([0, 16, 8, 24]);
    this.effects.shake.add(0.18 + g.sharpness * 0.2);

    const along = (g.curvePercent > 8 && g.straightness < 0.96)
      ? this.cutAlongGesture(g, origin, aim, right, up)
      : null;
    const result = along || this.city.cutWithPlane({
      normal,
      point: anchor,
      reach: g.reach,
      camera: this.camera,
      sharpness: g.sharpness,
      dir: aim,
      maxFragments: 99,
      arrivalSpeed: 72 + g.power * 70,
      onArrive: (info) => this.onCutArrive(info, g, aim),
    });

    this.spawnQi({ origin, aim, anchor, gesture: g, result });

    if (result.cuts > 0) {
      this.haptic([0, 18, 8, 34]);
      this.ui.flashScreen(0.08 + g.sharpness * 0.06);
      this.effects.shake.add(0.12 + g.sharpness * 0.12);
      if (!result.delayed) this.registerDamage(result.cuts, result.impact);
      else {
        const immediate = (result.peopleCuts || 0) + (result.carsCuts || 0);
        if (immediate > 0) this.registerDamage(immediate, result.impact);
      }
    } else {
      this.schedule(0.16, () => {
        this.effects.sparks(anchor, g.spell.color, 8, 5);
      });
    }
    return this.activeCast;
  }

  /* ------------------------------------------------------------------ */
  /* Sword-qi: straight ribbons + a single clean cut flash                  */
  /* ------------------------------------------------------------------ */
  spawnQi({ origin, aim, anchor, gesture, result }) {
    const distance = Math.max(3, origin.distanceTo(anchor));
    const power = gesture.power;
    const color = gesture.spell.color;
    const accent = gesture.spell.accent;
    const source = (gesture.points || [])
      .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      .filter((p, i, arr) => i === 0 || Math.hypot(p.x - arr[i - 1].x, p.y - arr[i - 1].y) > 1.5);
    if (source.length < 3) return;

    const flight = Math.max(0.12, result.flightTime || 0.2);
    const step = Math.max(1, Math.ceil(source.length / 80));
    const samples = [];
    for (let i = 0; i < source.length; i += step) samples.push(source[i]);
    if (samples[samples.length - 1] !== source[source.length - 1]) samples.push(source[source.length - 1]);
    if (samples.length < 3) return;

    const cameraRight = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    const cameraUp = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();
    const raycaster = new THREE.Raycaster();
    const world = [];
    for (const p of samples) {
      const ndc = new THREE.Vector2(
        (p.x / window.innerWidth) * 2 - 1,
        -(p.y / window.innerHeight) * 2 + 1
      );
      raycaster.setFromCamera(ndc, this.camera);
      world.push(origin.clone().addScaledVector(raycaster.ray.direction, distance));
    }

    const pixelWorld = (2 * distance * Math.tan((this.camera.fov * Math.PI / 180) * 0.5)) / window.innerHeight;
    const halfWidth = pixelWorld * (0.8 + power * 0.7);
    const positions = [];
    const uvs = [];
    const indices = [];
    for (let i = 0; i < samples.length; i++) {
      const prev = samples[Math.max(0, i - 1)];
      const next = samples[Math.min(samples.length - 1, i + 1)];
      let tx = next.x - prev.x;
      let ty = next.y - prev.y;
      const tl = Math.hypot(tx, ty) || 1;
      tx /= tl; ty /= tl;
      const nx = -ty, ny = tx;
      const normal = cameraRight.clone().multiplyScalar(nx)
        .addScaledVector(cameraUp, -ny)
        .normalize();
      const p = world[i];
      const a = p.clone().addScaledVector(normal, halfWidth);
      const b = p.clone().addScaledVector(normal, -halfWidth);
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      const v = i / (samples.length - 1);
      uvs.push(0, v, 1, v);
      if (i < samples.length - 1) {
        const k = i * 2;
        indices.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const mat = pathMaterial(color, accent);
    mat.uniforms.uProgress.value = 0;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    this.transients.push({
      object: mesh, age: 0, life: flight + 0.24,
      update: (obj, t) => {
        obj.material.uniforms.uProgress.value = Math.min(1, t * 1.8);
        obj.material.uniforms.uOpacity.value = (1 - t) * 0.42;
      },
      dispose: () => { geo.dispose(); mat.dispose(); },
    });
  }

  onCutArrive(info, gesture, aim) {
    if (!info?.center) return;
    if (info.firstCut) {
      const color = gesture.spell.color;
      this.spawnCutFlash(info.center, aim.clone(), color, 5 + gesture.power * 5);
      this.effects.sparks(info.center, 0xe6ffff, 14 + Math.floor(gesture.power * 14), 11);
      this.effects.flashLight(info.center, color, 20 + gesture.power * 14, 0.24);
      this.effects.shake.add(0.08 + gesture.sharpness * 0.08);
      this.haptic([0, 10, 6, 16]);
    }
    this.registerDamage(1, info.center);
  }

  spawnCutFlash(point, aim, color, scale) {
    const mat = new THREE.MeshBasicMaterial({
      map: this.slashTex, color, transparent: true, opacity: 0.58,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.position.copy(point);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), aim.clone().normalize());
    mesh.rotateZ(rand(0, 6.28));
    mesh.scale.setScalar(scale * 0.2);
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    this.transients.push({
      object: mesh, age: 0, life: 0.22,
      update: (obj, t) => {
        const s = scale * (0.28 + t * 0.5);
        obj.scale.set(s, s, 1);
        obj.material.opacity = (1 - t) * 0.52;
      },
      dispose: () => { mesh.geometry.dispose(); mat.dispose(); },
    });
  }

  cutAlongGesture(g, origin, aim, right, up) {
    const points = (g.points || []).filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
    if (points.length < 4) return null;
    const stride = Math.max(2, Math.ceil(points.length / 10));
    const seen = new Set();
    const raycaster = new THREE.Raycaster();
    let total = 0;
    let flightTime = 0;
    let immedPeople = 0;
    let immedCars = 0;
    let impact = null;
    const centers = [];
    for (let i = 1; i < points.length - 1; i += stride) {
      const p = points[i];
      const prev = points[Math.max(0, i - 1)];
      const next = points[Math.min(points.length - 1, i + 1)];
      let dx = next.x - prev.x;
      let dy = next.y - prev.y;
      const dl = Math.hypot(dx, dy) || 1;
      dx /= dl; dy /= dl;
      const ndc = new THREE.Vector2(
        (p.x / window.innerWidth) * 2 - 1,
        -(p.y / window.innerHeight) * 2 + 1
      );
      raycaster.setFromCamera(ndc, this.camera);
      const dir = raycaster.ray.direction.clone().normalize();
      const hit = this.city.raycastAABB(origin, dir, g.reach);
      if (!hit || seen.has(hit.building.id)) continue;
      seen.add(hit.building.id);
      const localSwing = right.clone().multiplyScalar(dx)
        .add(up.clone().multiplyScalar(-dy));
      if (localSwing.lengthSq() < 0.02) continue;
      localSwing.normalize();
      const n = new THREE.Vector3().crossVectors(dir, localSwing);
      if (n.lengthSq() < 1e-5) continue;
      n.normalize();
      const r = this.city.cutWithPlane({
        normal: n,
        point: hit.point,
        reach: g.reach,
        camera: this.camera,
        sharpness: g.sharpness,
        dir,
        center: hit.point,
        radius: 8,
        maxFragments: 14,
        arrivalSpeed: 72 + g.power * 70,
        onArrive: (info) => this.onCutArrive(info, g, dir),
      });
      total += r.cuts;
      flightTime = Math.max(flightTime, r.flightTime || 0);
      immedPeople += r.peopleCuts || 0;
      immedCars += r.carsCuts || 0;
      if (r.impact && !impact) impact = r.impact.clone();
      for (const c of r.centers || []) centers.push(c);
    }
    if (total <= 0) return null;
    return {
      cuts: total, pieces: 0, delayed: true, flightTime,
      peopleCuts: immedPeople, carsCuts: immedCars,
      centers, impact: impact || aim.clone(),
    };
  }

  castSpecial(kind, gesture, screenPoint = null) {
    if (!gesture || this.specialCd > 0) return null;
    const g = gesture;
    const { forward, right, up } = this.player.getBasis();
    const origin = this.camera.position.clone();
    let aim = forward.clone();
    if (screenPoint && Number.isFinite(screenPoint.x) && Number.isFinite(screenPoint.y)) {
      const ndc = new THREE.Vector2(
        (screenPoint.x / window.innerWidth) * 2 - 1,
        -(screenPoint.y / window.innerHeight) * 2 + 1
      );
      const ray = new THREE.Raycaster();
      ray.setFromCamera(ndc, this.camera);
      aim = ray.ray.direction.clone().normalize();
    }
    const hit = this.city.raycastAABB(origin, aim, 130);
    const anchor = hit ? hit.point.clone() : origin.clone().addScaledVector(aim, 72);
    const swing = right.clone().multiplyScalar(g.direction.x)
      .add(up.clone().multiplyScalar(-g.direction.y));
    if (swing.lengthSq() < 0.02) swing.copy(up);
    swing.normalize();
    const normal = new THREE.Vector3().crossVectors(aim, swing);
    if (normal.lengthSq() < 1e-5) normal.copy(this.worldUp);
    normal.normalize();

    this.specialCd = 1.8;
    this.hand.swing(g.direction, 1);
    this.haptic([0, 40, 20, 70, 20, 40]);
    this.effects.shake.add(kind === 'spatial' ? 0.36 : 1.0);
    this.audio?.boom?.();
    this.audio?.rumble?.();
    this.audio?.skillCast?.();
    if (kind === 'spatial') this.audio?.spatial?.();
    this.ui.flashScreen(kind === 'spatial' ? 0.13 : 0.24);
    const meta = kind === 'spatial'
      ? ['空間斬', '直線 620m · 全線腰斬']
      : kind === 'rift'
        ? ['崩界斬', '三道平行裂縫 · 整排切開']
        : ['終焉 · 無相', '半徑 82m · 多向粉碎'];

    let total = 0;
    const run = (n, point, radius) => {
      const result = this.city.cutWithPlane({
        normal: n,
        point,
        reach: Math.max(130, radius * 2),
        camera: this.camera,
        sharpness: 1,
        dir: aim,
        center: anchor,
        radius,
        maxFragments: 99,
      });
      total += result.cuts;
      for (const c of result.centers || []) {
        this.spawnCutFlash(c, aim, 0x9fe8ff, 5);
        this.effects.shards(c, 0x9fe8ff, 3, 0.8);
        this.effects.sparks(c, 0x9fe8ff, 5, 8);
      }
      return result;
    };

    if (kind === 'spatial') {
      const lineDir = new THREE.Vector3(anchor.x - origin.x, 0, anchor.z - origin.z);
      if (lineDir.lengthSq() < 0.01) lineDir.set(aim.x, 0, aim.z);
      lineDir.normalize();
      const q = qualityRank();
      const comboLevel = Math.max(1, this.combo);
      const color = new THREE.Color(0x9fe8ff).lerp(
        new THREE.Color(0xffffff),
        Math.min(0.5, (comboLevel - 1) * 0.055)
      );
      const speed = 1100;
      const length = 620;
      const up = new THREE.Vector3(0, 1, 0);
      let arrivalIndex = 0;
      const beam = this.city.cutWithPlane({
        normal: up,
        point: new THREE.Vector3(anchor.x, 2.0, anchor.z),
        reach: 700,
        camera: this.camera,
        sharpness: 1,
        dir: aim,
        center: anchor,
        radius: 70,
        maxFragments: 700,
        arrivalSpeed: speed,
        deferBurst: true,
        corridor: { origin: origin.clone(), dir: lineDir, width: 26, length },
        onArrive: (info) => {
          if (!info?.center) return;
          const c = info.center;
          const idx = arrivalIndex++;
          this.spawnCutFlash(c, aim, color.getHex(), 5);
          if (idx % (q === 0 ? 2 : 1) === 0) {
            this.effects.spatialFissure(c, lineDir, up, 9 + Math.min(8, idx), color.getHex(), 2.4);
          }
          if (q > 0) {
            this.effects.sparks(c, color.getHex(), q === 2 ? 6 : 3, 8);
            this.effects.arcaneMotes(c, color.getHex(), q === 2 ? 4 : 2);
          }
          if (info.firstCut && q > 0) {
            const extra = Math.min(6, Math.round((this.city.stats().percent || 0) * 20));
            this.schedule(0.14, () => {
              this.effects.shards(c, color.getHex(), (q === 2 ? 4 : 2) + extra, 0.8);
            });
          }
          this.registerDamage(1, c);
        },
      });
      total += beam.cuts;
      this.effects.skillLine(origin, lineDir, length, color.getHex());
      if (q > 0) this.effects.skillLineHead(origin, lineDir, length, color.getHex(), length / speed);
      this.schedule(length / speed, () => {
        if (q > 0) {
          const a = origin.clone().addScaledVector(lineDir, 18); a.y = 2;
          const b = origin.clone().addScaledVector(lineDir, length); b.y = 2;
          this.effects.shockwave(a, up, color.getHex(), q === 2 ? 3.4 : 2.4, 0.38, 0.12);
          this.effects.shockwave(b, up, color.getHex(), q === 2 ? 4.6 : 3.2, 0.45, 0.1);
        }
      });
      this.effects.shake.trauma = Math.min(this.effects.shake.trauma, 0.38);
    } else if (kind === 'rift') {
      for (const off of [-10, 0, 10]) {
        const p = anchor.clone().addScaledVector(right, off);
        run(normal.clone(), p, 48);
        this.effects.skillBurst(p, 0x9fe8ff, 0.55, 0.55);
      }
    } else {
      const dirs = [
        new THREE.Vector3(0, 1, 0),
        new THREE.Vector3(1, 0, 0),
        new THREE.Vector3(0, 0, 1),
        normal.clone(),
      ];
      for (const n of dirs) {
        const p = n.y > 0.9 ? new THREE.Vector3(anchor.x, 2.0, anchor.z) : anchor.clone();
        run(n, p, 82);
      }
      this.effects.skillBurst(anchor, 0xd6f7ff, 1.8, 1.55);
      this.effects.skillBurst(new THREE.Vector3(anchor.x, 4, anchor.z), 0x9fe8ff, 0.9, 0.9);
    }

    this.registerDamage(total, anchor);
    this.ui.floatAt(anchor, meta[0], 'skill');
    this.ui.showCast({
      spell: { name: meta[0], type: '特殊技能', en: 'SKILL' },
      tier: '極', peakSpeed: g.peakSpeed, sharpPercent: 100, sharpness: 1,
      power: 1, reach: 620, directionLabel: kind === 'spatial' ? '前方直線' : '全向',
    }, { blocks: total, reach: 620, cutLabel: meta[1], special: true });
    this.ui.skillRowPulse(kind);
    this.ui.skillScreenFx(kind);
    if (total === 0) this.ui.toast('技能未命中', '把圓心對準建築再試一次');
    this.activeCast = {
      name: kind === 'spatial' ? '空間斬' : kind === 'rift' ? '崩界斬' : '終焉 · 無相',
      power: 1, sharpness: 1, reach: 100,
      cutLabel: '特殊技能', color: 0x9fe8ff, accent: 0xd6f7ff,
      target: screenPoint ? { x: screenPoint.x, y: screenPoint.y } : null,
      anchor: anchor.clone(),
    };
    return { kind, cuts: total, anchor };
  }

  registerDamage(cutPieces, point) {
    if (cutPieces <= 0) return;
    this.castPieces = Math.max(this.castPieces, cutPieces);
    this.ui.setCastBlocks(cutPieces);
    this.ui.floatAt(point, `+${cutPieces}`, 'gold');
    if (this.comboTimer > 0) this.combo = Math.min(99, this.combo + 1);
    else this.combo = 1;
    this.comboTimer = 4.2;
    this.ui.setCombo(this.combo, true);
    this.ui.hitMarker?.(1);
  }

  update(dt) {
    this.time += dt;
    this.hand.update(dt);
    this.specialCd = Math.max(0, this.specialCd - dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.combo = 0;
        this.ui.setCombo(0, false);
      }
    }
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i];
      p.delay -= dt;
      if (p.delay <= 0) { this.pending.splice(i, 1); p.fn(); }
    }
    for (let i = this.transients.length - 1; i >= 0; i--) {
      const tr = this.transients[i];
      tr.age += dt;
      const t = clamp(tr.age / tr.life, 0, 1);
      tr.update(tr.object, t);
      if (t >= 1) {
        this.scene.remove(tr.object);
        tr.dispose?.();
        this.transients.splice(i, 1);
      }
    }
  }

  reset() {
    for (const tr of this.transients) {
      this.scene.remove(tr.object);
      tr.dispose?.();
    }
    this.transients = [];
    this.pending = [];
    this.combo = 0;
    this.comboTimer = 0;
    this.castPieces = 0;
    this.ui.setCombo(0, false);
    this.ui.hideCast();
  }
}
