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

function disposeTree(root) {
  root.traverse((o) => {
    o.geometry?.dispose?.();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (!m) continue;
      m.dispose?.();
    }
  });
}

let RIFT_SWIRL = null;
function riftSwirlTexture() {
  if (RIFT_SWIRL) return RIFT_SWIRL;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, 'rgba(190,160,255,0.95)');
  g.addColorStop(0.25, 'rgba(96,32,150,0.85)');
  g.addColorStop(0.65, 'rgba(38,8,64,0.55)');
  g.addColorStop(1, 'rgba(10,0,24,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  ctx.globalCompositeOperation = 'lighter';
  ctx.strokeStyle = 'rgba(150,235,255,0.55)';
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    for (let a = 0; a < Math.PI * 2; a += 0.12) {
      const r = 8 + a * 7 + i * 3;
      const x = 64 + Math.cos(a + i * 0.8) * r;
      const y = 64 + Math.sin(a + i * 0.8) * r;
      if (a === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  RIFT_SWIRL = new THREE.CanvasTexture(c);
  RIFT_SWIRL.colorSpace = THREE.SRGBColorSpace;
  return RIFT_SWIRL;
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
    this.world = null;
    this.streamer = null;
    this.mission = null;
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

    let hit = this.city.raycastAABB(origin, aim, g.reach);
    if (!hit) {
      const proxyHit = this.streamer?.raycastProxy(origin, aim, g.reach);
      if (proxyHit) hit = { point: proxyHit.point, building: null };
    }
    if (!hit) {
      const towerHit = this.mission?.raycastTower(origin, aim, g.reach);
      if (towerHit) hit = { point: towerHit.point, building: null };
    }
    const anchor = hit ? hit.point.clone() : origin.clone().addScaledVector(aim, g.reach);
    this.streamer?.upgradeArea(anchor, 45, 2200);
    this.streamer?.pinVisibleFull(this.camera, g.reach + 30, 2600);
    this.city.beginCutBatch(10);
    this.mission?.tryTowerHit(normal, anchor, this.camera, g.reach);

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

    const proxyCount = this.damageProxyPlane(normal, anchor, g.reach, 70, 240, 5, g.spell.color, aim);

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
    if (info.firstCut && info.burst) {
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

  castRift(origin, aim, anchor, right, up, normal, gesture, q) {
    const chargeTime = q === 0 ? 0.3 : 0.55;
    this._riftPhase = 'charge';
    this.audio?.riftCharge?.(chargeTime);
    if (q > 0) this.spawnRiftCharge(origin, aim, chargeTime, q);
    this.schedule(chargeTime, () => {
      this._riftPhase = 'blade';
      this.spawnRiftBlade(origin, aim, anchor, gesture, q);
      this.ui.skillScreenFx('rift');
      this.audio?.riftBlade?.();
      this.schedule(0.22, () => this.riftImpact(anchor, normal, gesture, q, origin));
    });
  }

  spawnRiftCharge(origin, aim, duration, q) {
    const group = new THREE.Group();
    group.position.copy(origin).addScaledVector(aim, 7);
    group.position.y = Math.max(1.2, origin.y - 0.35);
    group.lookAt(this.camera.position);

    const shape = new THREE.Shape();
    const pts = [
      [-0.28, -2.0], [-0.52, -1.25], [-0.38, -0.35], [-0.56, 0.45],
      [-0.25, 1.1], [-0.34, 1.85], [0.02, 2.1], [0.3, 1.35],
      [0.52, 0.55], [0.4, -0.3], [0.55, -1.15], [0.24, -2.0],
    ];
    pts.forEach(([x, y], i) => i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y));
    shape.closePath();
    const tearGeo = new THREE.ShapeGeometry(shape);
    const tearMat = new THREE.MeshBasicMaterial({
      color: 0x24072f, transparent: true, opacity: 0.82,
      side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
    });
    const tear = new THREE.Mesh(tearGeo, tearMat);
    group.add(tear);

    let vortex = null;
    if (q >= 2) {
      const vGeo = new THREE.CircleGeometry(0.92, 40);
      const vMat = new THREE.MeshBasicMaterial({
        map: riftSwirlTexture(), color: 0x7a3cff, transparent: true,
        opacity: 0.82, blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
      });
      vortex = new THREE.Mesh(vGeo, vMat);
      vortex.position.z = 0.02;
      group.add(vortex);
    }

    const edgeMats = [];
    if (q > 0) {
      const edgePoints = shape.getPoints(52).map((p) => new THREE.Vector3(p.x, p.y, 0.035));
      const loops = q >= 2 ? 3 : 1;
      for (let k = 0; k < loops; k++) {
        const s = 1 + k * 0.075;
        const lineGeo = new THREE.BufferGeometry().setFromPoints(
          edgePoints.map((p) => new THREE.Vector3(p.x * s, p.y * s, p.z + k * 0.004))
        );
        const lineMat = new THREE.LineBasicMaterial({
          color: 0x8fe8ff, transparent: true, opacity: 0.55 - k * 0.12,
          blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
        });
        const line = new THREE.LineLoop(lineGeo, lineMat);
        group.add(line);
        edgeMats.push(lineMat);
      }
    }

    const crystals = [];
    if (q >= 2) {
      const cGeo = new THREE.OctahedronGeometry(0.075, 0);
      const cMat = new THREE.MeshBasicMaterial({
        color: 0x9fe8ff, transparent: true, opacity: 0.8,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      });
      for (let i = 0; i < 12; i++) {
        const m = new THREE.Mesh(cGeo, cMat);
        const a = Math.random() * Math.PI * 2;
        m.position.set(Math.cos(a) * (0.65 + rand(0, 0.5)), rand(-1.9, 1.9), 0.08);
        group.add(m);
        crystals.push({ m, a, baseY: m.position.y, speed: rand(0.5, 1.4) });
      }
    }

    group.scale.setScalar(0.12);
    this.scene.add(group);
    this.transients.push({
      object: group, age: 0, life: duration,
      update: (obj, t) => {
        const s = 0.12 + 1.0 * Math.pow(t, 0.55);
        obj.scale.setScalar(s);
        obj.rotation.z = Math.sin(t * 37) * 0.035;
        if (vortex) vortex.rotation.z += 0.018;
        for (let i = 0; i < crystals.length; i++) {
          const c = crystals[i];
          c.m.position.y = c.baseY + Math.sin(t * 9 + c.a) * 0.12;
          c.m.rotation.x += 0.03; c.m.rotation.y += 0.04;
        }
        for (let i = 0; i < edgeMats.length; i++) {
          edgeMats[i].opacity = (0.35 + 0.3 * Math.sin(t * 45 + i)) * (0.65 + 0.35 * (1 - t));
        }
        tearMat.opacity = 0.82 * (1 - Math.max(0, t - 0.82) / 0.18);
      },
      dispose: () => disposeTree(group),
    });
  }

  spawnRiftBlade(origin, aim, anchor, gesture, q) {
    const group = new THREE.Group();
    group.position.copy(origin).addScaledVector(aim, 8);
    group.quaternion.copy(this.camera.quaternion);
    const angle = Math.atan2(-gesture.direction.y, gesture.direction.x) - Math.PI / 2;
    group.rotateZ(angle);

    const shape = new THREE.Shape();
    const pts = [
      [-0.42, -2.9], [-0.82, -1.35], [-0.52, 1.25], [0.02, 3.1],
      [0.58, 1.15], [0.72, -1.5], [0.24, -2.75],
    ];
    pts.forEach(([x, y], i) => i === 0 ? shape.moveTo(x, y) : shape.lineTo(x, y));
    shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x2b0a47, transparent: true, opacity: 0.94,
      side: THREE.DoubleSide, depthWrite: false, toneMapped: false,
    });
    const blade = new THREE.Mesh(geo, mat);
    group.add(blade);

    const backMat = new THREE.MeshBasicMaterial({
      color: 0x6f2cff, transparent: true, opacity: q === 0 ? 0.1 : 0.24,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false,
    });
    const back = new THREE.Mesh(geo, backMat);
    back.position.z = -0.09;
    back.scale.setScalar(1.06);
    group.add(back);

    const edgeGeo = new THREE.BufferGeometry().setFromPoints(
      shape.getPoints(42).map((p) => new THREE.Vector3(p.x, p.y, 0.02))
    );
    const edgeMat = new THREE.LineBasicMaterial({
      color: 0x9fe8ff, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    group.add(new THREE.LineLoop(edgeGeo, edgeMat));

    if (q > 0) {
      const crackGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-0.1, 2.4, 0.025), new THREE.Vector3(0.15, -0.3, 0.025),
        new THREE.Vector3(0.15, 0.8, 0.025), new THREE.Vector3(-0.55, -1.2, 0.025),
        new THREE.Vector3(0.02, 0.2, 0.025), new THREE.Vector3(0.5, 1.0, 0.025),
      ]);
      group.add(new THREE.LineSegments(crackGeo, new THREE.LineBasicMaterial({
        color: 0xb78cff, transparent: true, opacity: 0.7,
        blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
      })));
    }

    group.scale.setScalar(0.7);
    this.scene.add(group);
    const start = group.position.clone();
    const end = anchor.clone();
    const travel = 0.22;
    let blockTick = 0;
    this.transients.push({
      object: group, age: 0, life: travel,
      update: (obj, t) => {
        const e = 1 - Math.pow(1 - t, 3);
        obj.position.lerpVectors(start, end, e);
        obj.scale.setScalar(0.7 + e * 0.65);
        obj.rotateZ(Math.sin(t * 32) * 0.012);
        backMat.opacity = (q === 0 ? 0.1 : 0.24) * (1 - t * 0.5);
        if (q > 0 && t > blockTick * 0.25 && blockTick < 4) {
          blockTick++;
          this.effects.shards(obj.position, 0x8f6cff, 2, 0.8);
          this.effects.sparks(obj.position, 0x9fe8ff, 3, 10);
        }
      },
      dispose: () => disposeTree(group),
    });
  }

  riftImpact(anchor, normal, gesture, q, origin) {
    this._riftPhase = 'impact';
    const rangeFactor = this.mission?.progression.rangeFactor ?? 1;
    const area = 12 + 36 * rangeFactor;
    const areaReach = area * 3.3;
    this.streamer?.upgradeArea(anchor, area + 14, 2600);
    this.streamer?.pinVisibleFull(this.camera, area * 4, 2800);
    this.mission?.tryTowerHit(new THREE.Vector3(0, 1, 0), anchor, this.camera, areaReach);
    const impactPoint = new THREE.Vector3(anchor.x, 2.0, anchor.z);
    const result = this.city.cutWithPlane({
      normal: new THREE.Vector3(0, 1, 0),
      point: impactPoint,
      reach: areaReach,
      camera: this.camera,
      sharpness: 1,
      dir: new THREE.Vector3(anchor.x - origin.x, 0, anchor.z - origin.z).normalize(),
      center: anchor,
      radius: area,
      maxFragments: 90,
    });
    let totalCuts = result.cuts;
    for (const y of [12, 22]) {
      const upper = this.city.cutWithPlane({
        normal: new THREE.Vector3(0, 1, 0),
        point: new THREE.Vector3(anchor.x, y, anchor.z),
        reach: areaReach,
        camera: this.camera,
        sharpness: 1,
        dir: new THREE.Vector3(anchor.x - origin.x, 0, anchor.z - origin.z).normalize(),
        center: anchor,
        radius: area,
        maxFragments: 70,
      });
      totalCuts += upper.cuts;
      for (const c of upper.centers || []) {
        if (q > 0) this.effects.shards(c, 0x9a7cff, q >= 2 ? 3 : 1, 1.0);
      }
    }
    const splitVertical = this.city.cutWithPlane({
      normal: new THREE.Vector3(1, 0, 0),
      point: new THREE.Vector3(anchor.x, 2, anchor.z),
      reach: 160,
      camera: this.camera,
      sharpness: 1,
      dir: new THREE.Vector3(0, 0, 1),
      center: anchor,
      radius: 48,
      maxFragments: 70,
    });
    totalCuts += splitVertical.cuts;
    for (const c of splitVertical.centers || []) {
      if (q > 0) this.effects.shards(c, 0x9a7cff, q >= 2 ? 3 : 1, 1.0);
    }
    totalCuts += this.damageProxyPlane(
      new THREE.Vector3(0, 1, 0), anchor, areaReach, area, 320, 8, 0x9fe8ff,
      new THREE.Vector3(anchor.x - origin.x, 0, anchor.z - origin.z).normalize()
    );
    result.cuts = totalCuts;
    this.registerDamage(result.cuts, anchor);
    this._riftCuts = result.cuts;
    this.ui.setCastBlocks(result.cuts);
    if (this.activeCast) this.activeCast.cuts = result.cuts;
    this.ui.floatAt(anchor, '崩界斬', 'skill');
    this.ui.riftImpact(impactPoint);
    this.ui.flashScreen(0.1);
    this.effects.shake.add(0.55);
    this.effects.flashLight(anchor, 0x8f6cff, 55, 0.35);
    const shards = q >= 2 ? 34 : q === 1 ? 16 : 0;
    this.effects.shards(impactPoint, 0x9a7cff, shards, 1.6);
    if (q > 0) this.effects.sparks(impactPoint, 0x9fe8ff, q >= 2 ? 34 : 14, 14);
    this.audio?.riftImpact?.();

    const group = new THREE.Group();
    group.position.copy(impactPoint);
    group.quaternion.copy(this.camera.quaternion);
    const ringMatA = new THREE.MeshBasicMaterial({
      color: 0x9fe8ff, transparent: true, opacity: 0.95,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false,
    });
    const ringMatB = new THREE.MeshBasicMaterial({
      color: 0x7a3cff, transparent: true, opacity: 0.75,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false,
    });
    const ringA = new THREE.Mesh(new THREE.RingGeometry(0.78, 1, 64), ringMatA);
    const ringB = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.75, 48), ringMatB);
    group.add(ringA, ringB);
    group.scale.setScalar(0.2);
    this.scene.add(group);
    this.transients.push({
      object: group, age: 0, life: 0.42,
      update: (obj, t) => {
        const s = t < 0.22
          ? 0.2 + (t / 0.22) * 4.3
          : 4.5 - ((t - 0.22) / 0.78) * 4.42;
        obj.scale.setScalar(Math.max(0.06, s));
        ringMatA.opacity = (1 - t) * 0.95;
        ringMatB.opacity = (1 - t) * 0.65;
      },
      dispose: () => disposeTree(group),
    });
  }

  damageProxyPlane(normal, point, range, radius, max, visualLimit, color, aim) {
    if (!this.streamer) return 0;
    const hits = this.streamer.damageProxies({
      normal, point, range, radius, max, camera: this.camera,
    });
    if (!hits.length) return 0;
    this.city.registerExternalCuts(hits);
    const q = qualityRank();
    const limit = q === 0 ? Math.min(4, visualLimit) : visualLimit;
    for (let i = 0; i < hits.length && i < limit; i++) {
      const h = hits[i];
      const p = new THREE.Vector3(h.x, h.y, h.z);
      this.spawnCutFlash(p, aim || this.worldUp, color, 4);
      if (q > 0) {
        this.effects.sparks(p, color, q >= 2 ? 6 : 3, 7);
        this.effects.shards(p, color, q >= 2 ? 2 : 1, 0.7);
      }
    }
    this.audio?.cut?.(1, 1, 'concrete');
    this.registerDamage(hits.length, point);
    this.ui.updateStats(this.city.stats());
    return hits.length;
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
    let hit = this.city.raycastAABB(origin, aim, 130);
    if (!hit) {
      const proxyHit = this.streamer?.raycastProxy(origin, aim, 200);
      if (proxyHit) hit = { point: proxyHit.point, building: null };
    }
    const anchor = hit ? hit.point.clone() : origin.clone().addScaledVector(aim, 72);
    this.city.beginCutBatch(24);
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
        ? ['崩界斬', '單道崩界空間刃 · 邊界撕裂']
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
      const length = 620 * (this.mission?.progression.rangeFactor ?? 1);
      const up = new THREE.Vector3(0, 1, 0);
      this.city.beginCutBatch(12);
      this.streamer?.pinVisibleFull(this.camera, length + 30, 3400);
      let arrivalIndex = 0;
      let visualBudget = q >= 2 ? 12 : q === 1 ? 8 : 4;
      const beam = this.city.cutWithPlane({
        normal: up,
        point: new THREE.Vector3(anchor.x, 2.0, anchor.z),
        reach: length + 100,
        camera: this.camera,
        sharpness: 1,
        dir: aim,
        maxFragments: 1400,
        arrivalSpeed: speed,
        deferBurst: true,
        onArrive: (info) => {
          if (!info?.center) return;
          const c = info.center;
          const idx = arrivalIndex++;
          const show = visualBudget > 0;
          if (show) visualBudget--;
          if (show) this.spawnCutFlash(c, aim, color.getHex(), 5);
          if (show && idx % (q === 0 ? 2 : 1) === 0) {
            this.effects.spatialFissure(c, lineDir, up, 9 + Math.min(8, idx), color.getHex(), 2.4);
          }
          if (show && q > 0) {
            this.effects.sparks(c, color.getHex(), q >= 2 ? 6 : 3, 8);
            this.effects.arcaneMotes(c, color.getHex(), q >= 2 ? 4 : 2);
          }
          if (show && info.firstCut && q > 0) {
            const extra = Math.min(6, Math.round((this.city.stats().percent || 0) * 20));
            this.schedule(0.14, () => {
              this.effects.shards(c, color.getHex(), (q >= 2 ? 4 : 2) + extra, 0.8);
            });
          }
          this.registerDamage(1, c);
        },
      });
      total += beam.cuts;
      this.schedule(length / speed + 0.04, () => {
        this.mission?.tryTowerHit(up, new THREE.Vector3(anchor.x, 2, anchor.z), this.camera, length + 100);
        const proxyCount = this.damageProxyPlane(
          up, new THREE.Vector3(anchor.x, 2, anchor.z), length + 100, null, 900, 10, color.getHex(), aim
        );
        const silhouettes = this.world?.breakSilhouettes(this.camera, length) || [];
        for (const h of silhouettes) {
          const p = new THREE.Vector3(h.x, h.y, h.z);
          this.spawnCutFlash(p, aim, color.getHex(), 5);
          this.effects.sparks(p, color.getHex(), 8, 9);
          this.effects.shards(p, color.getHex(), 6, 0.9);
        }
        if (silhouettes.length) {
          this.audio?.cut?.(1, 1, 'stone');
          this.registerDamage(silhouettes.length, anchor);
        }
        if (proxyCount > 0 || silhouettes.length > 0) {
          const shown = total + proxyCount + silhouettes.length;
          this.ui.setCastBlocks(shown);
          if (this.activeCast) this.activeCast.cuts = shown;
        }
      });
      this.effects.shake.trauma = Math.min(this.effects.shake.trauma, 0.38);
    } else if (kind === 'rift') {
      this.castRift(origin, aim, anchor, right, up, normal, g, qualityRank());
    } else {
      this.streamer?.upgradeArea(anchor, 96, 2800);
      this.streamer?.pinVisibleFull(this.camera, 260, 3000);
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
      total += this.damageProxyPlane(
        new THREE.Vector3(0, 1, 0), anchor, 220, 100, 520, 10, 0xd6f7ff, aim
      );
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
    if (kind !== 'rift') this.ui.skillScreenFx(kind);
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
