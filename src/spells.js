import * as THREE from 'three';
import { HandModel } from './handmodel.js';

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

    const result = this.city.cutWithPlane({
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
    this.ui.slashFeedback(g.direction, g.sharpness, g.power);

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
    const sharpness = gesture.sharpness;
    const color = gesture.spell.color;
    const accent = gesture.spell.accent;

    // three long energy ribbons from the caster to the cut point
    const flight = Math.max(0.12, result.flightTime || 0.2);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    const startDist = Math.min(7, distance * 0.16);
    const beamLen = Math.max(2, distance - startDist);
    for (let i = -1; i <= 1; i++) {
      const mat = beamMaterial(color, accent);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
      mesh.position.copy(origin).addScaledVector(aim, startDist + beamLen * 0.5);
      mesh.position.addScaledVector(right, i * (0.22 + power * 0.18));
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), aim);
      mesh.rotateY(rand(-0.03, 0.03));
      const w = (0.055 + power * 0.085) * (i === 0 ? 1.3 : 0.85);
      mesh.scale.set(w, beamLen, 1);
      mesh.renderOrder = 3;
      this.scene.add(mesh);
      this.transients.push({
        object: mesh, age: 0, life: flight + 0.16,
        update: (obj, t) => {
          obj.material.uniforms.uOpacity.value = (1 - t) * 0.62;
          obj.scale.x = w + t * 0.08;
        },
        dispose: () => { mesh.geometry.dispose(); mat.dispose(); },
      });
    }

    // A straight qi head races down the strike line; distant cuts happen later.
    const headMat = beamMaterial(color, accent);
    const head = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), headMat);
    head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), aim);
    head.scale.set(0.34, 2.6 + power * 1.8, 1);
    head.position.copy(origin).addScaledVector(aim, startDist);
    head.renderOrder = 3;
    this.scene.add(head);
    this.transients.push({
      object: head, age: 0, life: flight,
      update: (obj, t) => {
        obj.position.copy(origin).addScaledVector(aim, startDist + (distance - startDist) * t);
        obj.material.uniforms.uOpacity.value = Math.sin(Math.PI * t) * 0.95;
      },
      dispose: () => { head.geometry.dispose(); headMat.dispose(); },
    });

    // Cut flashes are emitted by City at each building's arrival time, so
    // near and far impacts do not all happen on the same frame.
  }

  onCutArrive(info, gesture, aim) {
    if (!info?.center) return;
    const color = gesture.spell.color;
    this.spawnCutFlash(info.center, aim.clone(), color, 5 + gesture.power * 5);
    this.effects.sparks(info.center, 0xe6ffff, 14 + Math.floor(gesture.power * 14), 11);
    this.effects.flashLight(info.center, color, 20 + gesture.power * 14, 0.24);
    this.effects.shake.add(0.08 + gesture.sharpness * 0.08);
    this.haptic([0, 10, 6, 16]);
    this.registerDamage(1, info.center);
  }

  spawnCutFlash(point, aim, color, scale) {
    const mat = new THREE.MeshBasicMaterial({
      map: this.slashTex, color, transparent: true, opacity: 0.86,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.position.copy(point);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), aim.clone().normalize());
    mesh.rotateZ(rand(0, 6.28));
    mesh.scale.setScalar(scale * 0.45);
    mesh.renderOrder = 4;
    this.scene.add(mesh);
    this.transients.push({
      object: mesh, age: 0, life: 0.28,
      update: (obj, t) => {
        const s = scale * (0.45 + t * 1.0);
        obj.scale.set(s, s, 1);
        obj.material.opacity = (1 - t) * 0.72;
      },
      dispose: () => { mesh.geometry.dispose(); mat.dispose(); },
    });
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
    this.effects.shake.add(0.7);
    this.audio?.boom?.();
    this.audio?.rumble?.();
    this.ui.flashScreen(0.22);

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
      for (const c of result.centers || []) this.spawnCutFlash(c, aim, 0x9fe8ff, 10);
      return result;
    };

    if (kind === 'spatial') {
      run(new THREE.Vector3(0, 1, 0), new THREE.Vector3(anchor.x, 2.0, anchor.z), 42);
      this.effects.shockwave(anchor, new THREE.Vector3(0, 1, 0), 0x9fe8ff, 22, 0.9, 0.8);
      this.effects.flashLight(anchor, 0x9fe8ff, 90, 0.6);
      this.ui.toast('空間斬', '面前的一切被水平腰斬');
    } else if (kind === 'rift') {
      for (const off of [-10, 0, 10]) {
        const p = anchor.clone().addScaledVector(right, off);
        run(normal.clone(), p, 48);
        this.effects.shockwave(p, new THREE.Vector3(0, 1, 0), 0x9fe8ff, 12, 0.6, 0.5);
      }
      this.effects.flashLight(anchor, 0x9fe8ff, 75, 0.5);
      this.ui.toast('崩界斬', '三道平行裂縫同時展開');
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
      this.effects.shockwave(anchor, new THREE.Vector3(0, 1, 0), 0xd6f7ff, 36, 1.15, 1.1);
      this.effects.flashLight(anchor, 0xd6f7ff, 140, 0.8);
      this.ui.toast('終焉 · 無相', '整個街區被多向切碎');
    }

    this.registerDamage(total, anchor);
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
