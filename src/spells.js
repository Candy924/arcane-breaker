import * as THREE from 'three';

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
    this.transients = [];
    this.pending = [];
    this.time = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.activeCast = null;
    this.castPieces = 0;
    this.worldUp = new THREE.Vector3(0, 1, 0);
  }

  schedule(delay, fn) { this.pending.push({ delay, fn }); }

  haptic(pattern) {
    try {
      if (navigator.vibrate) navigator.vibrate(pattern);
    } catch { /* iOS ignores */ }
  }

  cast(gesture) {
    if (!gesture) return null;
    const g = gesture;
    const { forward, right, up } = this.player.getBasis();
    const origin = this.camera.position.clone();
    const aim = forward.clone();
    aim.applyAxisAngle(up, -g.direction.x * 0.045);
    aim.applyAxisAngle(right, -g.direction.y * 0.035);
    aim.normalize();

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
    };
    this.ui.showCast(g, { blocks: 0, cutLabel, reach: g.reach });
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
    });

    this.spawnQi({ origin, aim, anchor, gesture: g, result });
    this.ui.slashFeedback(g.direction, g.sharpness, g.power);

    if (result.cuts > 0) {
      this.haptic([0, 26, 12, 55]);
      this.ui.flashScreen(0.16 + g.sharpness * 0.12);
      this.effects.shake.add(0.22 + g.sharpness * 0.2);
      this.registerDamage(result.cuts, result.impact);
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
        object: mesh, age: 0, life: 0.18 + sharpness * 0.07,
        update: (obj, t) => {
          obj.material.uniforms.uOpacity.value = (1 - t) * 0.62;
          obj.scale.x = w + t * 0.08;
        },
        dispose: () => { mesh.geometry.dispose(); mat.dispose(); },
      });
    }

    // a bright cross-cut plane flash at the actual cut
    this.schedule(clamp(distance / 300, 0.02, 0.45), () => {
      this.spawnCutFlash(result.impact || anchor, aim.clone(), color, 7 + power * 7);
      this.effects.sparks(result.impact || anchor, 0xe6ffff, 20 + Math.floor(power * 22), 13);
      this.effects.flashLight(result.impact || anchor, color, 28 + power * 18, 0.3);
    });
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
