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
    this.splitTime = 0;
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

  splitEarth() {
    if (!this.moonMode || this.earthSplit) return false;
    this.earthSplit = true;
    this.splitTime = 0;
    const map = this.moonEarth.material.map;
    const radius = this.moonEarth.geometry.parameters.radius;
    const group = new THREE.Group();
    group.position.copy(this.moonEarth.position);
    const matA = new THREE.MeshBasicMaterial({ map, fog: false, toneMapped: false, side: THREE.DoubleSide });
    const matB = matA.clone();
    const left = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 40, 0, Math.PI), matA);
    const right = new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 40, Math.PI, Math.PI), matB);
    left.rotation.y = Math.PI;
    group.add(left, right);
    this.splitGroup = group;
    this.splitLeft = left;
    this.splitRight = right;

    const slash = new THREE.Sprite(new THREE.SpriteMaterial({
      map: artTex(ART.ultimate), color: 0xffffff, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
    slash.material.rotation = Math.PI / 2;
    slash.scale.set(radius * 4.2, radius * 1.35, 1);
    slash.position.z = 120;
    group.add(slash);
    this.ultimateSlash = slash;

    this.moonGroup.add(group);
    this.moonEarth.visible = false;
    this.ui.flashScreen(0.95);
    this.audio?.impact?.(0.9);
    this.audio?.skillUnlock?.();
    this.effects?.shake?.add?.(0.9);
    this.ui.toast('終焉 · 裂界', '地球已被劈成兩半');
    if (this.moonTask) this.moonTask.textContent = '地球已被劈開';
    const banner = document.getElementById('unlock-banner');
    if (banner) {
      const b = banner.querySelector('b');
      const spans = banner.querySelectorAll('span');
      if (b) b.textContent = '地球 · 已裂開';
      if (spans[spans.length - 1]) spans[spans.length - 1].textContent = '終焉 · 裂界';
      banner.classList.remove('hidden');
      setTimeout(() => banner.classList.add('hidden'), 5000);
    }
    return true;
  }

  update(dt) {
    this.time += dt;
    if (this.moonMode) {
      this.moonEarth.rotation.y += dt * 0.006;
      if (this.earthSplit) {
        this.splitTime += dt;
        const t = Math.min(1, this.splitTime / 2.8);
        const off = t * t * 2600;
        if (this.splitLeft) {
          this.splitLeft.position.x = -off;
          this.splitLeft.position.y = off * 0.12;
          this.splitLeft.rotation.z = -t * 0.09;
        }
        if (this.splitRight) {
          this.splitRight.position.x = off;
          this.splitRight.position.y = -off * 0.12;
          this.splitRight.rotation.z = t * 0.09;
        }
        if (this.ultimateSlash) {
          this.ultimateSlash.material.opacity = Math.max(0, 1 - this.splitTime / 3.4);
          const s = 1 + this.splitTime * 0.16;
          this.ultimateSlash.scale.set(2000 * 4.2 * s, 2000 * 1.35 * s, 1);
        }
      }
      this.crystalGroup.rotation.y += dt * 0.15;
      if (this.moonObjective && !this.crystalFound) {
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
