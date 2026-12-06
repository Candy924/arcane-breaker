import * as THREE from 'three';
import { ART } from './art.js';

const artLoader = new THREE.TextureLoader();
function artTex(uri) {
  const t = artLoader.load(uri);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const GATE_HEIGHT = 5200;

function moonTexture() {
  const w = 1024, h = 512;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b9b9b4';
  ctx.fillRect(0, 0, w, h);
  let seed = 8887;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 240; i++) {
    const v = 120 + Math.floor(rand() * 60);
    ctx.fillStyle = `rgba(${v},${v},${Math.max(100, v - 10)},0.15)`;
    ctx.beginPath();
    ctx.arc(rand() * w, rand() * h, 2 + rand() * 18, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 42; i++) {
    const x = rand() * w, y = rand() * h, r = 8 + rand() * 46;
    const g = ctx.createRadialGradient(x - r * 0.2, y - r * 0.2, 1, x, y, r);
    g.addColorStop(0, 'rgba(85,85,84,0.42)');
    g.addColorStop(0.6, 'rgba(125,125,122,0.22)');
    g.addColorStop(1, 'rgba(205,205,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(230,230,225,0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, r * 0.72, 0, Math.PI * 2);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function gate(color, radius, tube) {
  const group = new THREE.Group();
  const mat = new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: 0.8,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 64), mat);
  group.add(ring);
  const inner = new THREE.Mesh(
    new THREE.CircleGeometry(radius * 0.86, 48),
    new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.34,
      blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      depthWrite: false, toneMapped: false, fog: false,
    })
  );
  inner.position.z = -0.3;
  group.add(inner);
  return { group, mat, ring, inner };
}

function magmaTexture() {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#b13a12';
  ctx.fillRect(0, 0, s, s);
  const base = ctx.createRadialGradient(s * 0.5, s * 0.5, 0, s * 0.5, s * 0.5, s * 0.7);
  base.addColorStop(0, 'rgba(255,150,54,0.5)');
  base.addColorStop(0.55, 'rgba(160,45,10,0.2)');
  base.addColorStop(1, 'rgba(80,18,4,0)');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, s, s);
  let seed = 911;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    const x = rand() * s, y = rand() * s;
    const r = 4 + rand() * 30;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,190,70,0.7)');
    g.addColorStop(0.4, 'rgba(255,90,20,0.28)');
    g.addColorStop(1, 'rgba(80,12,4,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,210,110,0.8)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 34; i++) {
    let x = rand() * s, y = rand() * s;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let j = 0; j < 9; j++) {
      x += (rand() - 0.5) * 48;
      y += (rand() - 0.5) * 48;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export class MoonGate {
  constructor({ scene, camera, player, atmosphere, progression, mission, ui, audio, effects }) {
    this.scene = scene;
    this.camera = camera;
    this.player = player;
    this.atmosphere = atmosphere;
    this.progression = progression;
    this.mission = mission;
    this.ui = ui;
    this.audio = audio;
    this.effects = effects;
    this.time = 0;
    this.warping = false;
    this.warpTimer = 0;
    this.moonMode = false;
    this.earthSplit = false;
    this.ultimatePhase = 'idle';
    this.chargeTime = 0;
    this.fireTime = 0;
    this.impactTime = 0;
    this.crystalFound = false;
    this.lastWarn = 0;
    this.gates = [];

    this.buildGates();
    this.buildMoon();
    this.hud = document.getElementById('warp-hud');
    this.distanceEl = document.getElementById('warp-distance');
    this.stateEl = document.getElementById('warp-state');
    this.moonObjective = document.getElementById('moon-objective');
    this.moonTask = document.getElementById('moon-task');
    this.moonDistance = document.getElementById('moon-distance');
    this.chargeHud = document.getElementById('ultimate-charge');
    this.chargeLabel = document.getElementById('ultimate-label');
    this.chargeBar = document.getElementById('ultimate-bar');
    this.chargePct = document.getElementById('ultimate-pct');
    this.finaleOverlay = document.getElementById('finale-overlay');
    this.finaleImg = document.getElementById('finale-overlay-img');
    if (this.finaleImg) this.finaleImg.src = ART.ultimateBladeFinal;
  }

  buildGates() {
    const portalMap = artTex(ART.portal);
    for (const z of [-260, 360]) {
      const base = gate(0x9fe8ff, 38, 2.8);
      const purple = gate(0xb78cff, 31, 1.4);
      base.inner.material.map = portalMap;
      base.inner.material.opacity = 0.36;
      base.inner.material.needsUpdate = true;
      purple.inner.material.map = portalMap;
      purple.inner.material.opacity = 0.2;
      purple.inner.material.needsUpdate = true;
      const group = new THREE.Group();
      group.add(base.group, purple.group);
      group.position.set(0, GATE_HEIGHT, z);
      const beacon = new THREE.Mesh(
        new THREE.CylinderGeometry(0.8, 3.2, 400, 10, 1, true),
        new THREE.MeshBasicMaterial({
          color: 0x9fe8ff, transparent: true, opacity: 0.09,
          blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
        })
      );
      beacon.position.y = 200;
      group.add(beacon);
      this.scene.add(group);
      this.gates.push({ group, base, purple, z, beacon });
    }
  }

  buildMoon() {
    this.moonGroup = new THREE.Group();
    this.moonGroup.position.set(0, 0, -6000);
    this.moonGroup.visible = false;
    this.scene.add(this.moonGroup);

    const moonMap = artTex(ART.moon);
    const groundGeo = new THREE.PlaneGeometry(60000, 60000, 1, 1);
    groundGeo.rotateX(-Math.PI / 2);
    const moon = new THREE.Mesh(
      groundGeo,
      new THREE.MeshStandardMaterial({ map: moonMap, roughness: 1, metalness: 0, color: 0xa8a8a2 })
    );
    moon.position.set(0, 0, 0);
    moon.receiveShadow = true;
    this.moonGroup.add(moon);
    this.moon = moon;

    const earthMap = this.atmosphere?.earth?.material?.map;
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(2000, 64, 48),
      new THREE.MeshBasicMaterial({ map: earthMap, fog: false, toneMapped: false })
    );
    earth.position.set(0, 2600, -12000);
    this.moonGroup.add(earth);
    this.moonEarth = earth;

    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x8b8a8f, roughness: 1, flatShading: true, map: artTex(ART.asteroid),
    });
    for (let i = 0; i < 90; i++) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(2 + Math.random() * 14, 0), rockMat);
      const a = Math.random() * Math.PI * 2;
      const r = 40 + Math.random() * 9000;
      rock.position.set(Math.cos(a) * r, 0.6 + Math.random() * 8, Math.sin(a) * r);
      rock.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.moonGroup.add(rock);
    }

    const rimMat = new THREE.MeshStandardMaterial({ color: 0x66645e, roughness: 1 });
    for (let i = 0; i < 34; i++) {
      const a = (i / 34) * Math.PI * 2;
      const r = 280 + (i % 7) * 260;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(20 + (i % 5) * 16, 1.6, 5, 24), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(Math.cos(a) * r, 0.2, Math.sin(a) * r);
      this.moonGroup.add(rim);
    }

    const craterMat = new THREE.MeshBasicMaterial({
      color: 0x3e3e3a, transparent: true, opacity: 0.34, depthWrite: false, fog: true, side: THREE.DoubleSide,
    });
    const ejectaMat = new THREE.MeshBasicMaterial({
      color: 0x68655e, transparent: true, opacity: 0.09, depthWrite: false, fog: true, side: THREE.DoubleSide,
    });
    const makeCrater = (x, z, rad) => {
      const dish = new THREE.Mesh(new THREE.CircleGeometry(rad, 48), craterMat);
      dish.rotation.x = -Math.PI / 2;
      dish.position.set(x, 0.05, z);
      this.moonGroup.add(dish);
      const rim = new THREE.Mesh(new THREE.TorusGeometry(rad, Math.max(1.4, rad * 0.055), 6, 48), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(x, 0.35, z);
      this.moonGroup.add(rim);
      const ejecta = new THREE.Mesh(new THREE.RingGeometry(rad * 0.94, rad * 1.22, 48), ejectaMat);
      ejecta.rotation.x = -Math.PI / 2;
      ejecta.position.set(x, 0.07, z);
      this.moonGroup.add(ejecta);
    };
    const nearDish = new THREE.Mesh(new THREE.CircleGeometry(52, 48), craterMat);
    nearDish.rotation.x = -Math.PI / 2;
    nearDish.position.set(0, 0.05, -90);
    this.moonGroup.add(nearDish);
    makeCrater(0, -330, 120);
    makeCrater(-520, -820, 78);
    makeCrater(640, -1280, 150);
    makeCrater(-1400, -2600, 240);
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 + Math.random() * 0.4;
      const r = 15 + Math.random() * 4200;
      const rad = 3 + Math.random() * 46;
      const dish = new THREE.Mesh(new THREE.CircleGeometry(rad, 20), craterMat);
      dish.rotation.x = -Math.PI / 2;
      dish.position.set(Math.cos(a) * r, 0.05, Math.sin(a) * r);
      this.moonGroup.add(dish);
    }

    const crystalMat = new THREE.MeshStandardMaterial({
      map: artTex(ART.purpleCrystal), color: 0xbfa8ff,
      emissive: 0x2a125e, emissiveIntensity: 0.8, roughness: 0.25, metalness: 0.1,
    });
    this.crystalGroup = new THREE.Group();
    this.crystalGroup.position.set(70, 0, -260);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      const h = 5 + (i % 3) * 3.5;
      const shard = new THREE.Mesh(new THREE.ConeGeometry(2.2 + (i % 2), h, 5), crystalMat);
      shard.position.set(Math.cos(a) * (3 + (i % 3) * 2), h * 0.5, Math.sin(a) * (3 + (i % 3) * 2));
      shard.rotation.z = (Math.random() - 0.5) * 0.35;
      this.crystalGroup.add(shard);
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: artTex(ART.starCrystal), color: 0xd4c7ff, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
    halo.position.y = 18;
    halo.scale.set(18, 18, 1);
    this.crystalGroup.add(halo);
    this.moonGroup.add(this.crystalGroup);
  }

  startWarp() {
    if (this.warping) return;
    this.warping = true;
    this.warpTimer = 1.6;
    this.player.cancelDraw();
    this.player.enabled = false;
    this.ui.flashScreen(0.7);
    this.audio?.skillUnlock?.();
    this.effects?.shake?.add?.(0.5);
  }

  arriveMoon() {
    this.moonMode = true;
    if (this.atmosphere) {
      this.atmosphere.moonMode = true;
      this.atmosphere.high = true;
      this.atmosphere.setSurfaceVisible(false);
      this.atmosphere.earthGroup.visible = false;
      this.atmosphere.cloudGroup.visible = false;
    }
    for (const gate of this.gates) gate.group.visible = false;
    this.moonGroup.visible = true;
    this.player.pos.set(0, 0, -6000);
    this.player.worldLimit = 30000;
    this.player.vel.set(0, 0, 0);
    this.player.yaw = 0;
    this.player.pitch = 0.22;
    this.player.snapCamera();
    this.player.enabled = true;
    this.camera.far = 20000;
    this.camera.updateProjectionMatrix();
    if (this.hud) this.hud.classList.add('hidden');
    const altitudeValue = document.getElementById('altitude-value');
    const altitudeLayer = document.getElementById('altitude-layer');
    if (altitudeValue) altitudeValue.textContent = '月球';
    if (altitudeLayer) {
      altitudeLayer.textContent = '靜海';
      altitudeLayer.dataset.layer = 'moon';
    }
    const surfaceObjective = document.querySelector('#hud > .objective');
    if (surfaceObjective) surfaceObjective.classList.add('hidden');
    document.getElementById('skill-panel')?.classList.add('hidden');
    if (this.moonObjective) this.moonObjective.classList.remove('hidden');
    const towerChip = document.getElementById('meta-tower');
    if (towerChip) towerChip.textContent = '月球 已抵達';
    const banner = document.getElementById('unlock-banner');
    if (banner) {
      const b = banner.querySelector('b');
      const spans = banner.querySelectorAll('span');
      if (b) b.textContent = '已抵達月球';
      if (spans[spans.length - 1]) spans[spans.length - 1].textContent = '靜海 · 地球懸掛在虛空';
      banner.classList.remove('hidden');
      setTimeout(() => banner.classList.add('hidden'), 5000);
    }
    this.ui.toast('月球 · 靜海', '飛行滿級，躍遷成功');
    this.audio?.impact?.(0.2);
  }

  startUltimate() {
    if (!this.moonMode || this.ultimatePhase !== 'idle' || this.earthSplit) return false;
    this.ultimatePhase = 'charge';
    this.chargeTime = 0;
    this.player.cancelDraw();
    this.player.enabled = false;
    this.player.yaw = 0;
    this.player.pitch = 0.42;
    this.player.snapCamera();

    this.handBlade = new THREE.Sprite(new THREE.SpriteMaterial({
      map: artTex(ART.ultimateBladeFinal), color: 0xe5d8ff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      fog: false, toneMapped: false,
    }));
    this.handBlade.position.set(0.3, -0.18, -0.9);
    this.handBlade.material.rotation = 0.12;
    this.handBlade.scale.set(0.02, 0.008, 1);
    this.camera.add(this.handBlade);
    this.handGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: artTex(ART.ultimate), color: 0xffd8a0, transparent: true, opacity: 0.15,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
      fog: false, toneMapped: false,
    }));
    this.handGlow.position.set(0.36, -0.22, -1.0);
    this.handGlow.scale.set(0.08, 0.04, 1);
    this.camera.add(this.handGlow);

    if (this.chargeHud) {
      this.chargeHud.classList.remove('hidden');
      if (this.chargeLabel) this.chargeLabel.textContent = '終焉 · 蓄力';
      if (this.chargeBar) this.chargeBar.style.width = '0%';
      if (this.chargePct) this.chargePct.textContent = '0%';
    }
    this.ui.toast('終焉 · 蓄力', '能量正從手中凝聚');
    this.audio?.skillUnlock?.();
    return true;
  }

  startFire() {
    this.ultimatePhase = 'fire';
    this.fireTime = 0;
    if (this.handBlade) this.handBlade.visible = false;
    if (this.handGlow) this.handGlow.visible = false;
    if (this.finaleOverlay) {
      this.finaleOverlay.classList.remove('hidden');
      this.finaleOverlay.style.opacity = '0.08';
    }
    if (this.finaleImg) {
      this.finaleImg.style.transform = 'translate(-50%, -50%) scale(.06) rotate(-8deg)';
    }
    const target = this.moonEarth.getWorldPosition(new THREE.Vector3());
    const dir = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const start = this.camera.position.clone().addScaledVector(dir, 80);
    this.fireStart = start;
    this.fireTarget = target;
    this.projectile = new THREE.Sprite(new THREE.SpriteMaterial({
      map: artTex(ART.ultimate), color: 0xffffff, transparent: true, opacity: 0.95,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
    this.projectile.position.copy(start);
    this.projectile.scale.set(40, 13, 1);
    this.scene.add(this.projectile);
    this.projectileTrail = new THREE.Sprite(new THREE.SpriteMaterial({
      map: artTex(ART.ultimateBladeFinal), color: 0xbba6ff, transparent: true, opacity: 0.7,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
    this.projectileTrail.position.copy(start);
    this.projectileTrail.scale.set(80, 80, 1);
    this.scene.add(this.projectileTrail);
    this.fireTrail = [];
    for (let i = 0; i < 7; i++) {
      const trail = new THREE.Sprite(new THREE.SpriteMaterial({
        map: artTex(ART.ultimateBladeFinal), color: 0xd8c7ff, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
      }));
      trail.position.copy(start);
      trail.scale.set(60, 60, 1);
      this.scene.add(trail);
      this.fireTrail.push(trail);
    }
    if (this.chargeLabel) this.chargeLabel.textContent = '終焉 · 發射';
    this.ui.toast('終焉 · 發射', '能量刃正在飛向地球');
    this.effects?.shake?.add?.(0.5);
  }

  beginImpact() {
    if (!this.moonMode || this.earthSplit) return false;
    this.earthSplit = true;
    this.ultimatePhase = 'impact';
    this.impactTime = 0;
    if (this.projectile) this.projectile.visible = false;
    if (this.projectileTrail) this.projectileTrail.visible = false;
    if (this.fireTrail) for (const trail of this.fireTrail) trail.visible = false;
    if (this.chargeLabel) this.chargeLabel.textContent = '終焉 · 命中';
    if (this.chargeBar) this.chargeBar.style.width = '100%';
    if (this.chargePct) this.chargePct.textContent = '100%';
    if (this.finaleOverlay) this.finaleOverlay.style.opacity = '0.9';
    if (this.finaleImg) this.finaleImg.style.transform = 'translate(-50%, -50%) scale(1.15) rotate(8deg)';
    const map = this.moonEarth.material.map;
    const radius = this.moonEarth.geometry.parameters.radius;
    const group = new THREE.Group();
    group.position.copy(this.moonEarth.position);
    const matA = new THREE.MeshBasicMaterial({ map, fog: false, toneMapped: false, side: THREE.DoubleSide });
    const matB = matA.clone();
    const top = new THREE.Group();
    const bottom = new THREE.Group();
    top.add(new THREE.Mesh(new THREE.SphereGeometry(radius, 72, 44, 0, Math.PI * 2, 0, Math.PI / 2), matA));
    bottom.add(new THREE.Mesh(new THREE.SphereGeometry(radius, 72, 44, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), matB));

    const magmaMap = magmaTexture();
    magmaMap.repeat.set(2.5, 2.5);
    const magmaMat = new THREE.MeshBasicMaterial({
      map: magmaMap, color: 0xffb27a, side: THREE.DoubleSide,
      toneMapped: false, fog: false,
    });
    const capTop = new THREE.Mesh(new THREE.RingGeometry(radius * 0.72, radius * 0.995, 72), magmaMat);
    capTop.rotation.x = Math.PI / 2;
    top.add(capTop);
    const capBottom = new THREE.Mesh(new THREE.RingGeometry(radius * 0.72, radius * 0.995, 72), magmaMat);
    capBottom.rotation.x = -Math.PI / 2;
    bottom.add(capBottom);

    group.add(top, bottom);
    const coreMat = new THREE.MeshBasicMaterial({
      map: magmaMap, color: 0xffb060, side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    const coreTop = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.72, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2), coreMat);
    const coreBottom = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.72, 64, 32, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), coreMat);
    top.add(coreTop);
    bottom.add(coreBottom);
    const coreFaceMat = new THREE.MeshBasicMaterial({
      color: 0xffe0a0, side: THREE.DoubleSide, toneMapped: false, fog: false,
    });
    const coreFaceTop = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.72, 64), coreFaceMat);
    coreFaceTop.rotation.x = Math.PI / 2;
    top.add(coreFaceTop);
    const coreFaceBottom = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.72, 64), coreFaceMat);
    coreFaceBottom.rotation.x = -Math.PI / 2;
    bottom.add(coreFaceBottom);
    this.earthCore = coreTop;
    this.earthCoreBottom = coreBottom;
    const coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: artTex(ART.ultimate), color: 0xff7a30, transparent: true, opacity: 0.6,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
    coreGlow.scale.set(radius * 3.2, radius * 1.4, 1);
    group.add(coreGlow);
    this.coreGlow = coreGlow;
    const shock = new THREE.Mesh(
      new THREE.RingGeometry(radius * 1.02, radius * 1.08, 96),
      new THREE.MeshBasicMaterial({
        color: 0x9fd8ff, transparent: true, opacity: 0.85, side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
      })
    );
    shock.position.z = 180;
    group.add(shock);
    this.shockwave = shock;
    this.splitGroup = group;
    this.splitTop = top;
    this.splitBottom = bottom;
    this.magmaMap = magmaMap;

    const rimMat = new THREE.MeshBasicMaterial({
      color: 0xff8b3a, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false,
    });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius, radius * 0.008, 8, 128), rimMat);
    rim.rotation.x = Math.PI / 2;
    group.add(rim);
    this.magmaRim = rim;

    const slashMap = artTex(ART.ultimate);
    slashMap.wrapS = THREE.RepeatWrapping;
    slashMap.repeat.set(1.6, 1);
    const slash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: slashMap, color: 0xffffff, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
    slash.scale.set(radius * 0.2, radius * 1.7, 1);
    slash.position.z = 140;
    group.add(slash);
    this.ultimateSlash = slash;

    const blade = new THREE.Sprite(new THREE.SpriteMaterial({
      map: artTex(ART.ultimateBladeFinal), color: 0xd8c7ff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
    blade.material.rotation = 0.18;
    blade.scale.set(radius * 4.2, radius * 1.5, 1);
    blade.position.z = 220;
    group.add(blade);
    this.ultimateBlade = blade;

    const pts = [];
    for (let i = 0; i < 420; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = radius * (0.9 + Math.random() * 0.12);
      pts.push(Math.cos(a) * r, (Math.random() - 0.5) * radius * 0.06, Math.sin(a) * r);
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lava = new THREE.Points(pg, new THREE.PointsMaterial({
      color: 0xff7a28, size: 7, transparent: true, opacity: 0.85,
      blending: THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true,
    }));
    group.add(lava);
    this.lavaPoints = lava;

    this.moonGroup.add(group);
    this.moonEarth.visible = false;
    this.ui.flashScreen(0.95);
    this.audio?.impact?.(0.9);
    this.audio?.skillUnlock?.();
    this.effects?.shake?.add?.(0.9);
    this.ui.toast('終焉 · 裂界', '地球已被劈成兩半，岩漿核心外露');
    if (this.moonTask) this.moonTask.textContent = '地球已被劈開';
    const banner = document.getElementById('unlock-banner');
    if (banner) {
      const b = banner.querySelector('b');
      const spans = banner.querySelectorAll('span');
      if (b) b.textContent = '地球 · 已裂開';
      if (spans[spans.length - 1]) spans[spans.length - 1].textContent = '終焉 · 裂界 · 岩漿核心';
      banner.classList.remove('hidden');
      setTimeout(() => banner.classList.add('hidden'), 5200);
    }
    return true;
  }

  updateCharge(dt) {
    this.chargeTime += dt;
    const p = Math.min(1, this.chargeTime / 3.2);
    if (this.handBlade) {
      const s = 0.02 + p * 0.58;
      this.handBlade.scale.set(s, s * 0.32, 1);
      this.handBlade.material.opacity = p * 0.95;
      this.handBlade.material.rotation += dt * 1.15;
    }
    if (this.handGlow) {
      const g = 0.08 + p * 1.15;
      this.handGlow.scale.set(g, g * 0.45, 1);
      this.handGlow.material.opacity = 0.15 + p * 0.5;
    }
    if (this.chargeBar) this.chargeBar.style.width = `${(p * 100).toFixed(0)}%`;
    if (this.chargePct) this.chargePct.textContent = `${(p * 100).toFixed(0)}%`;
    if (p >= 1) this.startFire();
  }

  updateFire(dt) {
    this.fireTime += dt;
    const p = Math.min(1, this.fireTime / 3.2);
    const ease = p * p * (3 - 2 * p);
    if (this.projectile) {
      this.projectile.position.lerpVectors(this.fireStart, this.fireTarget, ease);
      const s = 40 + ease * 620;
      this.projectile.scale.set(s, s * 0.32, 1);
      this.projectile.material.rotation += dt * 0.8;
    }
    if (this.projectileTrail) {
      const q = Math.max(0, ease - 0.075);
      this.projectileTrail.position.lerpVectors(this.fireStart, this.fireTarget, q);
      const s = 80 + ease * 900;
      this.projectileTrail.scale.set(s, s, 1);
      this.projectileTrail.material.opacity = 0.25 + ease * 0.55;
    }
    if (this.fireTrail) {
      this.fireTrail.forEach((trail, i) => {
        const q = Math.max(0, ease - (i + 1) * 0.035);
        trail.position.lerpVectors(this.fireStart, this.fireTarget, q);
        const s = (70 + ease * 520) * (1 - i * 0.09);
        trail.scale.set(s, s, 1);
        trail.material.opacity = Math.max(0, (0.55 - i * 0.06) * (0.3 + ease));
      });
    }
    if (this.chargeBar) this.chargeBar.style.width = `${(p * 100).toFixed(0)}%`;
    if (this.chargePct) this.chargePct.textContent = `${(p * 100).toFixed(0)}%`;
    if (this.finaleOverlay) this.finaleOverlay.style.opacity = `${0.06 + ease * 0.58}`;
    if (this.finaleImg) {
      const sc = 0.06 + ease * 0.9;
      this.finaleImg.style.transform = `translate(-50%, -50%) scale(${sc.toFixed(3)}) rotate(${(-8 + ease * 15).toFixed(2)}deg)`;
    }
    if (p >= 1) this.beginImpact();
  }

  updateImpact(dt) {
    this.impactTime += dt;
    const open = Math.min(1, this.impactTime / 4.8);
    const off = open * open * 2000;
    if (this.splitTop) {
      this.splitTop.position.y = off;
      this.splitTop.rotation.z = -open * 0.08;
    }
    if (this.splitBottom) {
      this.splitBottom.position.y = -off;
      this.splitBottom.rotation.z = open * 0.08;
    }
    const strike = Math.min(1, this.impactTime / 0.7);
    if (this.ultimateSlash) {
      const s = 0.18 + strike * 0.82;
      this.ultimateSlash.scale.set(2000 * 7 * s, 2000 * 1.7 * s, 1);
      this.ultimateSlash.material.opacity = Math.max(0, 1 - this.impactTime / 4.2);
      this.ultimateSlash.material.map.offset.x -= dt * 0.22;
    }
    if (this.ultimateBlade) {
      this.ultimateBlade.material.opacity = Math.max(0, strike * 0.9 - this.impactTime * 0.18);
      this.ultimateBlade.material.rotation = 0.35 + this.impactTime * 0.18;
      const bs = 2000 * 2.6 * (0.65 + strike * 0.35);
      this.ultimateBlade.scale.set(bs * 1.85, bs * 0.52, 1);
    }
    if (this.earthCore) this.earthCore.rotation.y += dt * 0.12;
    if (this.earthCoreBottom) this.earthCoreBottom.rotation.y -= dt * 0.12;
    if (this.coreGlow) this.coreGlow.material.opacity = 0.5 + Math.sin(this.impactTime * 4) * 0.2;
    if (this.shockwave) {
      this.shockwave.scale.setScalar(1 + this.impactTime * 1.35);
      this.shockwave.material.opacity = Math.max(0, 0.85 - this.impactTime * 0.22);
    }
    if (this.magmaMap) {
      this.magmaMap.offset.x += dt * 0.035;
      this.magmaMap.offset.y -= dt * 0.02;
    }
    if (this.magmaRim) this.magmaRim.material.opacity = 0.55 + Math.sin(this.impactTime * 8) * 0.25;
    if (this.lavaPoints) this.lavaPoints.rotation.y += dt * 0.08;
    if (this.finaleOverlay) {
      const op = this.impactTime < 0.4 ? 1 : Math.max(0, 1 - (this.impactTime - 0.4) / 1.8);
      this.finaleOverlay.style.opacity = `${op}`;
      if (this.impactTime > 3) this.finaleOverlay.classList.add('hidden');
    }
    if (this.impactTime > 2.0 && !this.player.enabled) this.player.enabled = true;
    if (this.impactTime > 2.6 && this.chargeHud) this.chargeHud.classList.add('hidden');
  }

  update(dt) {
    this.time += dt;
    if (this.moonMode) {
      this.moonEarth.rotation.y += dt * 0.006;
      if (this.ultimatePhase === 'charge') {
        this.updateCharge(dt);
      } else if (this.ultimatePhase === 'fire') {
        this.updateFire(dt);
      } else if (this.earthSplit) {
        this.updateImpact(dt);
      }
      this.crystalGroup.rotation.y += dt * 0.15;
      if (this.moonObjective && !this.crystalFound && !this.earthSplit) {
        const d = Math.hypot(this.player.pos.x - 70, this.player.pos.z + 6260);
        if (this.moonDistance) this.moonDistance.textContent = `${Math.round(d)}m`;
        if (d < 40) {
          this.crystalFound = true;
          if (this.moonTask) this.moonTask.textContent = '已找到月球水晶';
          if (this.moonDistance) this.moonDistance.textContent = '0m';
          this.ui.toast('月球水晶', '找到紫色水晶地標');
        }
      }
      return;
    }
    for (const gate of this.gates) {
      gate.base.ring.rotation.z += dt * 0.45;
      gate.purple.ring.rotation.z -= dt * 0.7;
      gate.base.mat.opacity = 0.65 + Math.sin(this.time * 2.2 + gate.z) * 0.18;
      gate.beacon.material.opacity = 0.07 + Math.sin(this.time * 1.5) * 0.03;
    }
    if (this.warping) {
      this.warpTimer -= dt;
      if (this.warpTimer <= 0) {
        this.warping = false;
        this.arriveMoon();
      }
      return;
    }

    const p = this.player.pos;
    const alt = p.y;
    let nearest = null;
    for (const gate of this.gates) {
      const d = Math.hypot(p.x, p.z - gate.z);
      if (!nearest || d < nearest.d) nearest = { gate, d };
    }
    if (!nearest) return;
    const show = alt > 3800;
    if (this.hud) this.hud.classList.toggle('hidden', !show);
    if (this.distanceEl) this.distanceEl.textContent = `${Math.round(nearest.d)}m`;
    const ready = this.progression.energy >= 5;
    if (this.stateEl) {
      this.stateEl.textContent = ready ? '躍遷门已就緒' : '需飛行能量上限 Lv5';
      this.stateEl.classList.toggle('ready', ready);
    }
    if (show && alt > 4800 && nearest.d < 58 && Math.abs(alt - GATE_HEIGHT) < 320) {
      if (!ready) {
        if (this.time - this.lastWarn > 2.4) {
          this.lastWarn = this.time;
          this.ui.toast('月球躍遷門 · 鎖定', '飛行能量上限需滿級 Lv5');
        }
        return;
      }
      this.startWarp();
    }
  }
}
