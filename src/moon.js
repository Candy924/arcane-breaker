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
    this.lastWarn = 0;
    this.gates = [];

    this.buildGates();
    this.buildMoon();
    this.warpNebula = new THREE.Sprite(new THREE.SpriteMaterial({
      map: artTex(ART.nebula), color: 0xd8c7ff, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
    this.warpNebula.visible = false;
    this.warpNebula.scale.set(700, 700, 1);
    this.scene.add(this.warpNebula);
    this.hud = document.getElementById('warp-hud');
    this.distanceEl = document.getElementById('warp-distance');
    this.stateEl = document.getElementById('warp-state');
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

    const moon = new THREE.Mesh(
      new THREE.SphereGeometry(1200, 64, 48),
      new THREE.MeshStandardMaterial({ map: artTex(ART.moon), roughness: 1, metalness: 0, color: 0xaaa9a2 })
    );
    moon.position.set(0, -1200, 0);
    moon.receiveShadow = true;
    this.moonGroup.add(moon);
    this.moon = moon;

    const earthMap = this.atmosphere?.earth?.material?.map;
    const earth = new THREE.Mesh(
      new THREE.SphereGeometry(180, 48, 32),
      new THREE.MeshBasicMaterial({ map: earthMap, fog: false, toneMapped: false })
    );
    earth.position.set(0, 520, -1600);
    this.moonGroup.add(earth);
    this.moonEarth = earth;

    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x8b8a8f, roughness: 1, flatShading: true, map: artTex(ART.asteroid),
    });
    for (let i = 0; i < 28; i++) {
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(3 + Math.random() * 8, 0), rockMat);
      const a = Math.random() * Math.PI * 2;
      const r = 80 + Math.random() * 760;
      rock.position.set(Math.cos(a) * r, 1 + Math.random() * 15, Math.sin(a) * r);
      rock.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      this.moonGroup.add(rock);
    }

    // shallow crater rims around the landing site
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x8a8a84, roughness: 1 });
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const r = 200 + (i % 4) * 90;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(24 + (i % 3) * 14, 1.8, 5, 20), rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(Math.cos(a) * r, 1, Math.sin(a) * r);
      this.moonGroup.add(rim);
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
    if (this.warpNebula) {
      this.warpNebula.visible = true;
      this.warpNebula.material.opacity = 0;
      this.warpNebula.position.copy(this.camera.position);
      this.warpNebula.scale.set(500, 500, 1);
    }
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
    this.player.vel.set(0, 0, 0);
    this.player.yaw = 0;
    this.player.pitch = 0.22;
    this.player.snapCamera();
    this.player.enabled = true;
    this.camera.far = 20000;
    this.camera.updateProjectionMatrix();
    if (this.hud) this.hud.classList.add('hidden');
    if (this.warpNebula) this.warpNebula.visible = false;
    const altitudeValue = document.getElementById('altitude-value');
    const altitudeLayer = document.getElementById('altitude-layer');
    if (altitudeValue) altitudeValue.textContent = '月球';
    if (altitudeLayer) {
      altitudeLayer.textContent = '靜海';
      altitudeLayer.dataset.layer = 'moon';
    }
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

  update(dt) {
    this.time += dt;
    if (this.moonMode) {
      this.moon.rotation.y += dt * 0.001;
      this.moonEarth.rotation.y += dt * 0.006;
      this.crystalGroup.rotation.y += dt * 0.15;
      return;
    }
    if (this.warpNebula?.visible) {
      const p = this.warpTimer / 1.6;
      this.warpNebula.position.copy(this.camera.position).add(
        new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).multiplyScalar(420)
      );
      this.warpNebula.material.opacity = Math.min(0.9, (1 - p) * 1.6);
      this.warpNebula.material.rotation += dt * 0.7;
      const s = 500 + (1 - p) * 700;
      this.warpNebula.scale.set(s, s, 1);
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
    const show = alt > 3800 || nearest.d < 650;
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
