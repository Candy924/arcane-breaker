import * as THREE from 'three';
import { ART } from './art.js';

const artLoader = new THREE.TextureLoader();
function artTex(uri) {
  const t = artLoader.load(uri);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function earthTexture() {
  const w = 1024, h = 512;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d');
  const ocean = ctx.createLinearGradient(0, 0, 0, h);
  ocean.addColorStop(0, '#0b335f');
  ocean.addColorStop(0.45, '#124d7e');
  ocean.addColorStop(0.7, '#0d3c69');
  ocean.addColorStop(1, '#081d3b');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, w, h);

  const rand = mulberry32(4217);
  const land = ['#4a6b46', '#58744b', '#756e4e', '#8a7451', '#3d5b44'];
  for (let i = 0; i < 26; i++) {
    const cx = rand() * w;
    const cy = h * (0.18 + rand() * 0.64);
    const rx = 35 + rand() * 130;
    const ry = 25 + rand() * 85;
    ctx.beginPath();
    for (let p = 0; p < 18; p++) {
      const a = (p / 18) * Math.PI * 2;
      const n = 0.7 + rand() * 0.55;
      const x = cx + Math.cos(a) * rx * n;
      const y = cy + Math.sin(a) * ry * n;
      if (p === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.fillStyle = land[i % land.length];
    ctx.fill();
  }
  // ice caps
  const ice = ctx.createLinearGradient(0, 0, 0, h);
  ice.addColorStop(0, 'rgba(225,242,248,0.95)');
  ice.addColorStop(0.12, 'rgba(215,235,244,0.25)');
  ice.addColorStop(0.88, 'rgba(215,235,244,0.2)');
  ice.addColorStop(1, 'rgba(225,242,248,0.95)');
  ctx.fillStyle = ice;
  ctx.fillRect(0, 0, w, h);

  // cloud bands
  ctx.globalAlpha = 0.22;
  ctx.strokeStyle = '#f2fbff';
  ctx.lineWidth = 7;
  for (let i = 0; i < 45; i++) {
    const y = rand() * h;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= w; x += 32) ctx.lineTo(x, y + Math.sin(x * 0.012 + i) * 14);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function cloudTexture() {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d');
  const rand = mulberry32(913);
  for (let i = 0; i < 36; i++) {
    const x = s * (0.2 + rand() * 0.6);
    const y = s * (0.32 + rand() * 0.36);
    const r = s * (0.08 + rand() * 0.16);
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(245,252,255,0.42)');
    g.addColorStop(0.55, 'rgba(228,244,255,0.16)');
    g.addColorStop(1, 'rgba(200,230,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Atmosphere {
  constructor({ scene, camera, world, city, streamer, mission }) {
    this.scene = scene;
    this.camera = camera;
    this.world = world;
    this.city = city;
    this.streamer = streamer;
    this.mission = mission;
    this.time = 0;
    this.baseFog = world.scene.fog?.density || 0.0025;
    this.baseFar = camera.far;
    this.sunBase = world.sky?.material?.uniforms?.uSun?.value?.clone?.() || new THREE.Color(0xffd9a8);
    this.high = false;
    this.groundHigh = false;
    this.layer = 'surface';
    this.cloudSprites = [];
    this.rocks = [];

    this.earthGroup = new THREE.Group();
    this.earthGroup.position.set(0, -5000, 0);
    const earthMat = new THREE.MeshBasicMaterial({
      map: artTex(ART.earth),
      transparent: true,
      opacity: 0,
      toneMapped: false,
      fog: false,
    });
    this.earth = new THREE.Mesh(new THREE.SphereGeometry(5000, 64, 48), earthMat);
    this.earth.rotation.z = 0.18;
    this.earthGroup.add(this.earth);
    const glow = new THREE.Mesh(
      new THREE.SphereGeometry(5080, 48, 32),
      new THREE.MeshBasicMaterial({
        color: 0x4d9ddd, transparent: true, opacity: 0,
        blending: THREE.AdditiveBlending, side: THREE.BackSide,
        depthWrite: false, toneMapped: false, fog: false,
      })
    );
    this.earthGlow = glow;
    this.earthGroup.add(glow);
    this.earthGroup.visible = false;
    this.scene.add(this.earthGroup);

    const starGeo = new THREE.BufferGeometry();
    const starCount = 3600;
    const sp = new Float32Array(starCount * 3);
    const rnd = mulberry32(707);
    for (let i = 0; i < starCount; i++) {
      const a = rnd() * Math.PI * 2;
      const y = rnd() * 2 - 1;
      const r = Math.sqrt(1 - y * y);
      const d = 7000 + rnd() * 3500;
      sp[i * 3] = Math.cos(a) * r * d;
      sp[i * 3 + 1] = y * d;
      sp[i * 3 + 2] = Math.sin(a) * r * d;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    this.starfield = new THREE.Points(starGeo, new THREE.PointsMaterial({
      color: 0xdfefff, size: 2.3, sizeAttenuation: false,
      transparent: true, opacity: 0, depthWrite: false, fog: false,
      blending: THREE.AdditiveBlending,
    }));
    this.starfield.renderOrder = -9;
    this.scene.add(this.starfield);

    const sunCanvas = document.createElement('canvas');
    sunCanvas.width = sunCanvas.height = 256;
    const sc = sunCanvas.getContext('2d');
    const sg = sc.createRadialGradient(128, 128, 0, 128, 128, 128);
    sg.addColorStop(0, 'rgba(255,255,246,1)');
    sg.addColorStop(0.16, 'rgba(255,244,196,0.98)');
    sg.addColorStop(0.38, 'rgba(255,196,104,0.42)');
    sg.addColorStop(0.72, 'rgba(255,140,60,0.10)');
    sg.addColorStop(1, 'rgba(255,120,40,0)');
    sc.fillStyle = sg;
    sc.fillRect(0, 0, 256, 256);
    const sunTex = new THREE.CanvasTexture(sunCanvas);
    sunTex.colorSpace = THREE.SRGBColorSpace;
    this.sunGroup = new THREE.Group();
    this.sunCore = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sunTex, color: 0xfff7d8, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
    this.sunCore.scale.set(520, 520, 1);
    this.sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: sunTex, color: 0xffb05a, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
    }));
    this.sunGlow.scale.set(1900, 1900, 1);
    this.sunGroup.add(this.sunGlow, this.sunCore);
    this.sunGroup.visible = false;
    this.scene.add(this.sunGroup);
    this.sunDir = new THREE.Vector3(0.52, 0.4, -0.75).normalize();

    this.cloudDome = new THREE.Mesh(
      new THREE.SphereGeometry(6200, 48, 24),
      new THREE.MeshBasicMaterial({
        map: artTex(ART.clouds), side: THREE.BackSide, transparent: true,
        opacity: 0, depthWrite: false, fog: false, toneMapped: false,
        blending: THREE.AdditiveBlending,
      })
    );
    this.cloudDome.renderOrder = -7;
    this.cloudDome.visible = false;
    this.scene.add(this.cloudDome);

    this.cloudGroup = new THREE.Group();
    const tex = cloudTexture();
    const rand = mulberry32(338);
    for (let i = 0; i < 34; i++) {
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, color: 0xe5f4ff, transparent: true, opacity: 0,
        depthWrite: false, fog: false, toneMapped: false,
      }));
      const a = rand() * Math.PI * 2;
      const r = 300 + rand() * 1900;
      sprite.position.set(Math.cos(a) * r, 700 + rand() * 3500, Math.sin(a) * r);
      const s = 360 + rand() * 780;
      sprite.scale.set(s, s * (0.28 + rand() * 0.22), 1);
      this.cloudGroup.add(sprite);
      this.cloudSprites.push({ sprite, base: 0.08 + rand() * 0.16 });
    }
    this.scene.add(this.cloudGroup);

    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x7a7684, roughness: 1, metalness: 0.05,
      map: artTex(ART.asteroid), flatShading: true,
    });
    for (let i = 0; i < 22; i++) {
      const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(8 + rand() * 26, 0), rockMat);
      const a = rand() * Math.PI * 2;
      const r = 250 + rand() * 1700;
      mesh.position.set(Math.cos(a) * r, 1150 + rand() * 3000, Math.sin(a) * r);
      mesh.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      this.cloudGroup.add(mesh);
      this.rocks.push({ mesh, spin: (rand() - 0.5) * 0.12 });
    }

    this.title = document.getElementById('altitude-hud');
    this.value = document.getElementById('altitude-value');
    this.layerEl = document.getElementById('altitude-layer');
    this._lastLabel = '';
  }

  setSurfaceVisible(visible) {
    this.city?.setSurfaceVisible?.(visible);
    this.world?.setSurfaceVisible?.(visible);
    this.streamer?.setSuspended?.(!visible);
    this.mission?.setSurfaceVisible?.(visible);
  }

  update(dt, altitude) {
    this.time += dt;
    if (this.moonMode) {
      const sky = this.world?.sky;
      if (sky) {
        sky.position.copy(this.camera.position);
        const u = sky.material.uniforms;
        u.uTop.value.setHex(0x000003);
        u.uMid.value.setHex(0x02040b);
        u.uHorizon.value.setHex(0x05070f);
        u.uSun.value.setHex(0x2b3550);
      }
      if (this.starfield) {
        this.starfield.position.copy(this.camera.position);
        this.starfield.material.opacity = 0.95;
      }
      if (this.sunGroup) {
        this.sunGroup.visible = true;
        this.sunGroup.position.copy(this.camera.position).addScaledVector(this.sunDir, 9000);
        this.sunCore.material.opacity = 0.95;
        this.sunGlow.material.opacity = 0.42;
      }
      if (this.cloudDome) this.cloudDome.visible = false;
      if (this.world?.stars) {
        this.world.stars.position.copy(this.camera.position);
        this.world.stars.material.opacity = 0.9;
      }
      if (this.scene.fog) {
        this.scene.fog.density = 0.00004;
        this.scene.fog.color.setHex(0x03040a);
      }
      if (this.camera.far < 20000) {
        this.camera.far = 20000;
        this.camera.updateProjectionMatrix();
      }
      return;
    }
    const alt = Math.max(0, altitude || 0);
    const atmo = smoothstep(700, 1800, alt);
    const space = smoothstep(1800, 4800, alt);
    const high = this.high ? alt > 2200 : alt > 2500;
    if (high !== this.high) {
      this.high = high;
      this.setSurfaceVisible(!high);
      if (!high && this.groundHigh) this.world?.setGroundVisible?.(false);
    }
    const groundHigh = this.groundHigh ? alt > 560 : alt > 720;
    if (groundHigh !== this.groundHigh) {
      this.groundHigh = groundHigh;
      this.world?.setGroundVisible?.(!groundHigh);
    }

    const sky = this.world?.sky;
    const stars = this.world?.stars;
    const moon = this.world?.moon;
    if (sky) {
      sky.position.copy(this.camera.position);
      const u = sky.material.uniforms;
      const dark = new THREE.Color(0x000005);
      const mid = new THREE.Color(0x050b19);
      const horizon = new THREE.Color(0x0b1022);
      u.uTop.value.lerp(dark, Math.max(atmo * 0.985, space * 0.98));
      u.uMid.value.lerp(mid, Math.max(atmo * 0.975, space * 0.97));
      u.uHorizon.value.lerp(horizon, Math.max(atmo * 0.975, space * 0.97));
      u.uSun.value.copy(this.sunBase).multiplyScalar(1 - space * 0.55);
    }
    if (this.starfield) {
      this.starfield.position.copy(this.camera.position);
      this.starfield.material.opacity = space * 0.95;
    }
    if (this.sunGroup) {
      const sunFade = smoothstep(1200, 2600, alt);
      this.sunGroup.visible = sunFade > 0.002;
      this.sunGroup.position.copy(this.camera.position).addScaledVector(this.sunDir, 9000);
      this.sunCore.material.opacity = sunFade;
      this.sunGlow.material.opacity = sunFade * 0.46;
    }
    if (this.cloudDome) {
      this.cloudDome.position.copy(this.camera.position);
      const domeFade = smoothstep(450, 1600, alt) * (1 - smoothstep(3600, 4900, alt));
      this.cloudDome.visible = domeFade > 0.002;
      this.cloudDome.material.opacity = domeFade * 0.38;
    }
    if (stars) {
      stars.position.copy(this.camera.position);
      stars.material.opacity = Math.max(stars.material.opacity, 0.18 + space * 0.82);
    }
    if (moon) {
      moon.position.copy(this.camera.position).add(new THREE.Vector3(420, 260, 520));
      moon.material.opacity = 0.12 + space * 0.75;
    }

    if (this.scene.fog) {
      this.scene.fog.density = this.baseFog * (1 - atmo * 0.92);
      this.scene.fog.color.lerp(new THREE.Color(0x05060d), Math.max(atmo * 0.97, space * 0.97));
    }
    if (this.world?.roadGrid?.material?.uniforms) {
      this.world.roadGrid.material.uniforms.uFogDensity.value = this.scene.fog?.density || 0.0001;
    }

    const earthFade = smoothstep(600, 2400, alt);
    this.earthGroup.visible = earthFade > 0.001;
    this.earth.material.opacity = earthFade;
    this.earthGlow.material.opacity = earthFade * (0.045 + space * 0.11);
    this.earth.rotation.y = this.time * 0.004;

    const cloudFade = smoothstep(250, 900, alt) * (1 - smoothstep(4200, 5400, alt));
    this.cloudGroup.visible = cloudFade > 0.002;
    for (const c of this.cloudSprites) c.sprite.material.opacity = c.base * cloudFade;
    for (const r of this.rocks) {
      r.mesh.rotation.y += r.spin * dt;
      r.mesh.visible = alt > 700;
    }

    const far = alt > 800 ? 20000 : this.baseFar;
    if (Math.abs(this.camera.far - far) > 1) {
      this.camera.far = far;
      this.camera.updateProjectionMatrix();
    }

    const layer = alt >= 5000 ? 'space' : alt >= 1000 ? 'atmo' : 'surface';
    if (layer !== this.layer) {
      this.layer = layer;
    }
    if (this.title) {
      this.title.classList.remove('hidden');
      if (this.value) this.value.textContent = `${Math.round(alt).toLocaleString('en-US')}m`;
      if (this.layerEl) {
        this.layerEl.textContent = layer === 'space' ? '外太空' : layer === 'atmo' ? '大氣層' : '地表層';
        this.layerEl.dataset.layer = layer;
      }
    }
  }
}
