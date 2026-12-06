import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';

/* ============================================================
   Deterministic noise helpers
   ============================================================ */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const fract = (x) => x - Math.floor(x);
const hash2 = (x, y) => fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453123);
function noise2(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
function fbm(x, y, octaves = 3) {
  let sum = 0, amp = 0.5, freq = 1;
  for (let i = 0; i < octaves; i++) {
    sum += noise2(x * freq, y * freq) * amp;
    freq *= 2.04;
    amp *= 0.5;
  }
  return sum;
}
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ============================================================
   Height field — a flat city basin cradled by dark hills
   ============================================================ */
export function heightAt(x, z) {
  // The endless city is intentionally flat: no hills or mountain districts.
  return 0;
}

/* ============================================================
   Canvas helpers
   ============================================================ */
function radialSprite(inner, outer, size = 128) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, outer);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ============================================================
   World
   ============================================================ */
export class World {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.rand = mulberry32(20261202);
    this.time = 0;
    this.animated = [];
    this.silhouettes = [];
    this.fallingDebris = [];

    this.buildSky();
    this.buildLights();
    this.buildRoadGrid();
    this.buildPlaza();
    this.buildProps();
    this.buildTrees();
    this.buildRocks();
    this.buildClouds();
    this.buildMotes();
    this.mergeStaticScenery();
    this.scene.fog = new THREE.FogExp2(0x39324d, 0.0025);
    this.applyTimeOfDay();

    this.surfaceObjects = [];
    this.scene.traverse((o) => {
      if (o === this.sky || o === this.stars || o === this.moon) return;
      if (o.userData?.atmosphere) return;
      let p = o;
      while (p) {
        if (p.isCamera) return;
        p = p.parent;
      }
      if (o.isMesh || o.isSprite || o.isPoints) this.surfaceObjects.push(o);
    });
  }

  setGroundVisible(visible) {
    this.groundVisible = visible;
    if (this.roadGrid) this.roadGrid.visible = visible;
    if (this.ground) this.ground.visible = visible;
    if (this.outerGround) this.outerGround.visible = visible;
  }

  setSurfaceVisible(visible) {
    this.surfaceVisible = visible;
    for (const o of this.surfaceObjects) {
      if (!visible) {
        if (o.userData._surfaceVisible === undefined) o.userData._surfaceVisible = o.visible;
        o.visible = false;
      } else if (o.userData._surfaceVisible !== false) {
        o.visible = true;
      }
    }
  }

  /**
   * Most scenery never moves. Batch static opaque meshes by material so the
   * renderer sees dozens of draw calls instead of hundreds. Animated objects
   * (floating islands, banners, obelisk orbs, crystal, motes) are marked and
   * left alone; transparent/additive layers and instanced foliage are skipped.
   */
  mergeStaticScenery() {
    for (const a of this.animated) {
      a.obj?.traverse?.((o) => { o.userData.noMerge = true; });
    }
    for (const o of [this.crystal, this.crystalHalo, this.beacon, this.runeRing, this.motes]) {
      o?.traverse?.((c) => { c.userData.noMerge = true; });
    }

    const buckets = new Map();
    const mergedMeshes = [];
    const vcStandard = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.05 });
    const vcBasic = new THREE.MeshBasicMaterial({ vertexColors: true });
    const vcAdditive = new Map();
    this.scene.traverse((o) => {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return;
      if (o.userData.noMerge) return;
      let p = o.parent;
      while (p) {
        if (p.userData?.noMerge) return;
        p = p.parent;
      }
      const mat = o.material;
      if (!mat || Array.isArray(mat) || mat.isShaderMaterial) return;
      if (mat.side === THREE.BackSide) return;
      const pos = o.geometry?.attributes?.position;
      if (!pos || pos.count > 18000) return;

      const canVC = !mat.transparent && !mat.map && !mat.alphaMap && !mat.vertexColors
        && !(mat.emissive && mat.emissive.getHex() !== 0 && mat.emissiveIntensity > 0.03);
      const canAdditive = mat.transparent && mat.blending === THREE.AdditiveBlending
        && !mat.map && !mat.alphaMap && mat.opacity > 0.02;
      let key;
      if (canVC && mat.isMeshBasicMaterial) key = 'vc-basic';
      else if (canVC && mat.isMeshStandardMaterial) key = 'vc-standard';
      else if (canAdditive) {
        key = `vc-add:${mat.side}:${mat.depthWrite ? 1 : 0}:${o.renderOrder || 0}`;
        if (!vcAdditive.has(key)) {
          vcAdditive.set(key, new THREE.MeshBasicMaterial({
            vertexColors: true, transparent: true, opacity: 1,
            blending: THREE.AdditiveBlending, depthWrite: mat.depthWrite,
            side: mat.side, toneMapped: false,
          }));
        }
      } else key = `${mat.uuid}:${mat.transparent ? 't' : 'o'}:${o.renderOrder || 0}`;

      if (!buckets.has(key)) {
        buckets.set(key, {
          material: key === 'vc-standard' ? vcStandard : key === 'vc-basic' ? vcBasic : vcAdditive.get(key) || mat,
          geos: [], meshes: [], cast: false, receive: false,
          vertexColor: key === 'vc-standard' || key === 'vc-basic' || !!vcAdditive.get(key),
          additive: !!vcAdditive.get(key),
          renderOrder: o.renderOrder || 0,
        });
      }
      o.updateWorldMatrix(true, false);
      let g = o.geometry.clone();
      if (g.index) g = g.toNonIndexed();
      g.applyMatrix4(o.matrixWorld);
      if (!g.getAttribute('uv')) {
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      }
      if (!g.getAttribute('normal')) g.computeVertexNormals();
      const b = buckets.get(key);
      if (b.vertexColor) {
        const c = new THREE.Color(mat.color || 0xffffff);
        if (b.additive) c.multiplyScalar(mat.opacity);
        const n = g.attributes.position.count;
        const colors = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) {
          colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
        }
        g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      }
      b.geos.push(g);
      b.meshes.push(o);
      b.cast = b.cast || o.castShadow;
      b.receive = b.receive || o.receiveShadow;
    });

    for (const b of buckets.values()) {
      if (b.geos.length < 2) {
        for (const g of b.geos) g.dispose();
        continue;
      }
      try {
        const merged = mergeGeometries(b.geos, false);
        for (const g of b.geos) g.dispose();
        if (!merged) continue;
        const mesh = new THREE.Mesh(merged, b.material);
        mesh.castShadow = false;
        mesh.receiveShadow = b.receive;
        mesh.renderOrder = b.material.transparent ? 1 : 0;
        mesh.frustumCulled = false;
        this.scene.add(mesh);
        mergedMeshes.push(...b.meshes);
      } catch {
        for (const g of b.geos) g.dispose();
      }
    }
    for (const o of mergedMeshes) o.parent?.remove(o);

    // World scenery is expensive in the shadow pass and barely visible there.
    // Keep shadows for the buildings (added later), not for every prop.
    this.scene.traverse((o) => {
      if (o.isMesh) o.castShadow = false;
    });
  }

  buildSky() {
    const geo = new THREE.SphereGeometry(420, 40, 24);
    const mat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x111129) },
        uMid: { value: new THREE.Color(0x463a61) },
        uHorizon: { value: new THREE.Color(0xe89a7c) },
        uSun: { value: new THREE.Color(0xffd9a8) },
        uSunDir: { value: new THREE.Vector3(-0.5, 0.3, -0.82).normalize() },
      },
      vertexShader: /* glsl */ `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop, uMid, uHorizon, uSun, uSunDir;
        varying vec3 vPos;
        void main() {
          vec3 dir = normalize(vPos);
          float h = dir.y;
          vec3 col = mix(uHorizon, uMid, smoothstep(-0.06, 0.24, h));
          col = mix(col, uTop, smoothstep(0.16, 0.9, h));
          float sd = max(dot(dir, normalize(uSunDir)), 0.0);
          col += uSun * smoothstep(0.9986, 0.9998, sd) * 2.2;
          col += uSun * pow(sd, 8.0) * 0.22;
          float band = sin(dir.x * 6.0 + dir.z * 4.0 + dir.y * 16.0) * 0.5 + 0.5;
          band = smoothstep(0.64, 1.0, band);
          col += vec3(0.10, 0.07, 0.14) * band * smoothstep(0.02, 0.3, h) * (1.0 - smoothstep(0.4, 0.8, h));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(geo, mat);
    sky.renderOrder = -10;
    this.sky = sky;
    sceneAdd(this.scene, sky);

    const starGeo = new THREE.BufferGeometry();
    const starCount = 520;
    const sp = new Float32Array(starCount * 3);
    const sc = new Float32Array(starCount * 3);
    const r = mulberry32(77);
    for (let i = 0; i < starCount; i++) {
      const theta = r() * Math.PI * 2;
      const y = 0.16 + r() * 0.8;
      const rr = Math.sqrt(1 - y * y);
      sp[i * 3] = Math.cos(theta) * rr * 360;
      sp[i * 3 + 1] = y * 360;
      sp[i * 3 + 2] = Math.sin(theta) * rr * 360;
      const c = 0.6 + r() * 0.4;
      sc[i * 3] = c * (0.8 + r() * 0.2);
      sc[i * 3 + 1] = c;
      sc[i * 3 + 2] = c * (0.9 + r() * 0.2);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(sc, 3));
    const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
      size: 1.35, sizeAttenuation: false, vertexColors: true,
      transparent: true, opacity: 0.8, depthWrite: false, fog: false,
      blending: THREE.AdditiveBlending,
    }));
    stars.renderOrder = -9;
    this.stars = stars;
    sceneAdd(this.scene, stars);

    // low warm moon opposite the sun
    const moonTex = radialSprite('rgba(255,246,225,1)', 'rgba(255,220,190,0.25)', 128);
    const moon = new THREE.Sprite(new THREE.SpriteMaterial({
      map: moonTex, color: 0xfff2df, transparent: true, opacity: 0.7,
      depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
    }));
    moon.position.set(210, 130, 260);
    moon.scale.setScalar(26);
    this.moon = moon;
    sceneAdd(this.scene, moon);
  }

  buildLights() {
    const hemi = new THREE.HemisphereLight(0xb4c8ff, 0x403040, 1.7);
    this.scene.add(hemi);
    this.hemi = hemi;

    const ambient = new THREE.AmbientLight(0x5b6a9a, 0.55);
    this.scene.add(ambient);
    this.ambient = ambient;

    const sun = new THREE.DirectionalLight(0xffc69a, 2.7);
    sun.position.set(-62, 78, -96);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 260;
    sun.shadow.camera.left = -95;
    sun.shadow.camera.right = 95;
    sun.shadow.camera.top = 95;
    sun.shadow.camera.bottom = -95;
    sun.shadow.bias = -0.0009;
    sun.shadow.normalBias = 0.04;
    this.scene.add(sun);
    this.scene.add(sun.target);
    this.sun = sun;

    const fill = new THREE.DirectionalLight(0x8fa8ff, 1.35);
    fill.position.set(70, 48, 110);
    this.scene.add(fill);
    this.fill = fill;
    this.dayPhase = 0.25;
  }

  buildTerrain() {
    const size = 360, seg = 128;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const grass = new THREE.Color(0x34453a);
    const moss = new THREE.Color(0x49573f);
    const dirt = new THREE.Color(0x4b3d31);
    const rock = new THREE.Color(0x484650);
    const sand = new THREE.Color(0x6c5b45);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const y = heightAt(x, z);
      pos.setY(i, y);
      const n = noise2(x * 0.18 + 3, z * 0.18 - 7);
      const r = Math.hypot(x, z);
      c.copy(grass).lerp(moss, n * 0.9);
      c.lerp(dirt, smoothstep(0.25, 0.65, noise2(x * 0.03, z * 0.03)) * 0.35);
      c.lerp(sand, smoothstep(52, 74, r) * smoothstep(94, 108, r) * 0.4);
      if (y > 10) c.lerp(rock, smoothstep(10, 34, y) * 0.85);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 1, metalness: 0, flatShading: true,
    });
    const ground = new THREE.Mesh(geo, mat);
    ground.receiveShadow = true;
    this.ground = ground;
    sceneAdd(this.scene, ground);
  }

  buildOuterGround() {
    const geo = new THREE.PlaneGeometry(12000, 12000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({ color: 0x222826, roughness: 1, metalness: 0 });
    const plane = new THREE.Mesh(geo, mat);
    plane.position.y = -0.03;
    plane.receiveShadow = false;
    plane.castShadow = false;
    plane.renderOrder = -1;
    sceneAdd(this.scene, plane);
  }

  buildRoadGrid() {
    const geo = new THREE.PlaneGeometry(12000, 12000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uFog: { value: new THREE.Color(0x39324d) },
        uFogDensity: { value: 0.0042 },
        uDay: { value: 1 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vW;
        void main() {
          vec4 w = modelMatrix * vec4(position, 1.0);
          vW = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uFog;
        uniform float uFogDensity;
        uniform float uDay;
        varying vec3 vW;
        void main() {
          float dx = abs(mod(vW.x + 27.0, 54.0) - 27.0);
          float dz = abs(mod(vW.z + 27.0, 54.0) - 27.0);
          float d = min(dx, dz);
          vec3 col = vec3(0.15, 0.16, 0.17);
          // sidewalk paving inside each block
          col = mix(col, vec3(0.10, 0.11, 0.12), step(0.0, 0.0));
          // asphalt carriageway, 11m wide
          col = mix(col, vec3(0.035, 0.042, 0.050), 1.0 - smoothstep(5.1, 5.35, d));
          // curbs
          col = mix(col, vec3(0.33, 0.34, 0.34), 1.0 - smoothstep(5.35, 5.55, d));
          col = mix(col, vec3(0.10, 0.11, 0.12), smoothstep(5.55, 5.7, d));
          // sidewalk joint lines
          float joints = step(0.94, fract(vW.x * 0.2)) + step(0.94, fract(vW.z * 0.2));
          col = mix(col, vec3(0.18, 0.19, 0.20), clamp(joints, 0.0, 1.0) * (1.0 - smoothstep(5.4, 6.0, d)));
          // dashed centre line
          float along = (dx < dz) ? vW.z : vW.x;
          float dash = step(0.55, fract(along / 6.0));
          float line = (1.0 - smoothstep(0.10, 0.18, d)) * dash;
          col = mix(col, vec3(0.95, 0.72, 0.22), line);
          float dist = length(vW - cameraPosition);
          float fog = 1.0 - exp(-uFogDensity * uFogDensity * dist * dist);
          col *= mix(0.28, 1.05, clamp(uDay, 0.0, 1.0));
          gl_FragColor = vec4(mix(col, uFog, clamp(fog, 0.0, 1.0)), 1.0);
        }
      `,
      toneMapped: false,
      depthWrite: true,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = 0.06;
    mesh.receiveShadow = false;
    mesh.renderOrder = -1;
    sceneAdd(this.scene, mesh);
    this.roadGrid = mesh;
  }

  buildRoads() {
    const texZ = makeAsphaltTexture();
    texZ.repeat.set(2, 18);
    const texX = texZ.clone();
    texX.repeat.set(18, 2);
    texX.needsUpdate = true;
    const asphaltZ = new THREE.MeshStandardMaterial({
      map: texZ, color: 0x4b566b, roughness: 0.92, metalness: 0.12,
    });
    const asphaltX = new THREE.MeshStandardMaterial({
      map: texX, color: 0x4b566b, roughness: 0.92, metalness: 0.12,
    });
    const walkMat = new THREE.MeshStandardMaterial({ color: 0x343d4e, roughness: 0.96, metalness: 0.04 });
    const edgeMat = new THREE.MeshBasicMaterial({ color: 0x2b5a66 });
    const make = (w, h, x, z) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), w > h ? asphaltX : asphaltZ);
      m.rotation.x = -Math.PI / 2;
      m.position.set(x, 0.035, z);
      m.receiveShadow = true;
      sceneAdd(this.scene, m);
      return m;
    };
    make(11, 132, 0, 0);
    make(132, 11, 0, 0);
    // paved shoulders outside the plaza
    for (const side of [-1, 1]) {
      for (const seg of [-1, 1]) {
        const walkZ = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 36), walkMat);
        walkZ.rotation.x = -Math.PI / 2;
        walkZ.position.set(side * 7.0, 0.032, seg * 48);
        walkZ.receiveShadow = true;
        sceneAdd(this.scene, walkZ);
        const walkX = new THREE.Mesh(new THREE.PlaneGeometry(36, 3.0), walkMat);
        walkX.rotation.x = -Math.PI / 2;
        walkX.position.set(seg * 48, 0.032, side * 7.0);
        walkX.receiveShadow = true;
        sceneAdd(this.scene, walkX);
      }
    }
    // faint lane strips
    const laneMat = new THREE.MeshBasicMaterial({ color: 0x31505b, transparent: true, opacity: 0.55 });
    for (const off of [-2.6, 0.2, 2.9]) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 128), laneMat);
      l.rotation.x = -Math.PI / 2;
      l.position.set(off, 0.045, 0);
      sceneAdd(this.scene, l);
    }
    for (const off of [-2.6, 0.2, 2.9]) {
      const l = new THREE.Mesh(new THREE.PlaneGeometry(128, 0.18), laneMat);
      l.rotation.x = -Math.PI / 2;
      l.position.set(0, 0.045, off);
      sceneAdd(this.scene, l);
    }
    // glowing curbs along the cross
    for (const x of [-5.7, 5.7]) {
      const e = new THREE.Mesh(new THREE.PlaneGeometry(0.08, 130), edgeMat);
      e.rotation.x = -Math.PI / 2;
      e.position.set(x, 0.05, 0);
      sceneAdd(this.scene, e);
    }
    for (const z of [-5.7, 5.7]) {
      const e = new THREE.Mesh(new THREE.PlaneGeometry(130, 0.08), edgeMat);
      e.rotation.x = -Math.PI / 2;
      e.position.set(0, 0.05, z);
      sceneAdd(this.scene, e);
    }
  }

  buildPlaza() {
    const plazaMat = new THREE.MeshStandardMaterial({ color: 0x202736, roughness: 0.85, metalness: 0.08 });
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(27, 72), plazaMat);
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = 0.028;
    plaza.receiveShadow = true;
    sceneAdd(this.scene, plaza);

    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x58dbe8, transparent: true, opacity: 0.32, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const rings = new THREE.Group();
    for (const [r, o] of [[12, 0.5], [17.5, 0.32], [24.4, 0.22]]) {
      const m = new THREE.Mesh(new THREE.RingGeometry(r - 0.06, r + 0.06, 96), ringMat.clone());
      m.material.opacity = o;
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.06;
      rings.add(m);
    }
    // radial glyph marks
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const tick = new THREE.Mesh(new THREE.PlaneGeometry(0.08, i % 3 === 0 ? 1.8 : 0.8), ringMat.clone());
      tick.material.opacity = i % 3 === 0 ? 0.5 : 0.22;
      tick.rotation.x = -Math.PI / 2;
      tick.rotation.z = -a;
      tick.position.set(Math.cos(a) * 21.3, 0.06, Math.sin(a) * 21.3);
      rings.add(tick);
    }
    sceneAdd(this.scene, rings);
    this.runeRing = rings;

    // central monument
    const stone = new THREE.MeshStandardMaterial({ color: 0x2b303f, roughness: 0.8, metalness: 0.15 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(3.4, 4.4, 1.1, 8), stone);
    base.position.y = 0.55;
    base.castShadow = base.receiveShadow = true;
    sceneAdd(this.scene, base);
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.9, 3.2, 6), stone);
    column.position.y = 2.7;
    column.castShadow = true;
    sceneAdd(this.scene, column);

    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0x8ff8ff, emissive: 0x37d9ee, emissiveIntensity: 2.4,
      roughness: 0.15, metalness: 0.2, transparent: true, opacity: 0.92,
    });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(1.25, 0), crystalMat);
    crystal.position.y = 6.1;
    crystal.castShadow = true;
    sceneAdd(this.scene, crystal);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: radialSprite('rgba(150,250,255,0.9)', 'rgba(80,220,255,0.18)'),
      color: 0xa8fbff, transparent: true, opacity: 0.85,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    halo.position.y = 6.1;
    halo.scale.setScalar(9);
    sceneAdd(this.scene, halo);

    const light = new THREE.PointLight(0x63eaff, 26, 34, 2);
    light.position.set(0, 6, 0);
    sceneAdd(this.scene, light);
    this.crystal = crystal;
    this.crystalHalo = halo;
    this.crystalLight = light;

    // spawn beacon
    const beamMat = new THREE.MeshBasicMaterial({
      color: 0x6fe9ff, transparent: true, opacity: 0.1, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 1.3, 18, 12, 1, true), beamMat);
    beam.position.set(0, 9, 0);
    sceneAdd(this.scene, beam);
    this.beacon = beam;
  }

  buildProps() {
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a4331, roughness: 0.9, metalness: 0.05 });
    const woodDark = new THREE.MeshStandardMaterial({ color: 0x35281f, roughness: 1 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x2a2f3c, roughness: 0.55, metalness: 0.6 });
    const stone = new THREE.MeshStandardMaterial({ color: 0x3d414d, roughness: 0.95, flatShading: true });
    const clothColors = [0x8a3f4f, 0x2f6270, 0x51407a, 0x7a5a2f];
    const clothMats = clothColors.map((c) => new THREE.MeshStandardMaterial({
      color: c, roughness: 0.9, side: THREE.DoubleSide, emissive: c, emissiveIntensity: 0.12,
    }));
    const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffc887 });
    const lanternTex = radialSprite('rgba(255,210,150,0.95)', 'rgba(255,150,80,0.2)');
    const box = (w, h, d, mat) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);

    // --- market stalls ringing the plaza -------------------------------
    for (let i = 0; i < 4; i++) {
      const a = Math.PI * 0.25 + i * Math.PI * 0.5;
      const x = Math.cos(a) * 18.5, z = Math.sin(a) * 18.5;
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      g.rotation.y = -a + Math.PI / 2;

      const counter = box(3.0, 0.95, 1.15, wood);
      counter.position.y = 0.48;
      counter.castShadow = counter.receiveShadow = true;
      g.add(counter);

      for (const sx of [-1.38, 1.38]) {
        for (const sz of [-0.5, 0.5]) {
          const post = box(0.11, 2.9, 0.11, woodDark);
          post.position.set(sx, 1.45, sz);
          post.castShadow = true;
          g.add(post);
        }
      }
      for (let s = -1; s <= 1; s++) {
        const canopy = box(1.02, 0.05, 1.9, clothMats[(i + s + 2) % 4]);
        canopy.position.set(s * 1.0, 2.86 - Math.abs(s) * 0.07, 0.05);
        canopy.rotation.x = 0.1;
        canopy.castShadow = true;
        g.add(canopy);
      }
      const lantern = box(0.2, 0.3, 0.2, lanternMat);
      lantern.position.set(0, 2.45, -0.75);
      g.add(lantern);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: lanternTex, color: 0xffb46d, transparent: true, opacity: 0.65,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      halo.position.copy(lantern.position);
      halo.scale.setScalar(2.6);
      g.add(halo);

      for (let c = 0; c < 2; c++) {
        const crate = box(0.45, 0.45, 0.45, wood);
        crate.position.set(-0.6 + c * 0.65, 1.12, 0.05 + c * 0.15);
        crate.rotation.y = c * 0.5;
        crate.castShadow = true;
        g.add(crate);
      }
      this.scene.add(g);
    }

    // --- crates + barrels along the roads ------------------------------
    const rand = mulberry32(4242);
    const crateCount = 34;
    const crateGeo = new THREE.BoxGeometry(0.8, 0.8, 0.8);
    const crates = new THREE.InstancedMesh(crateGeo, wood, crateCount);
    const barrels = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.33, 0.38, 0.9, 9), iron, 18);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const crateSpots = [];
    for (let i = 0; i < crateCount; i++) {
      const side = rand() > 0.5 ? 1 : -1;
      const along = (rand() - 0.5) * 105;
      const lateral = 8.2 + rand() * 3.4;
      let x, z;
      if (rand() > 0.5) { x = side * lateral; z = along; } else { x = along; z = side * lateral; }
      if (Math.hypot(x - 18.5, z - 18.5) < 3.5) { x += 4; z += 4; }
      const y = heightAt(x, z) + 0.4;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, rand() * 6.28, 0);
      dummy.scale.setScalar(0.7 + rand() * 0.6);
      dummy.updateMatrix();
      crates.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.08, 0.25, 0.22 + rand() * 0.12);
      crates.setColorAt(i, color);
      crateSpots.push([x, z]);
    }
    crates.castShadow = crates.receiveShadow = true;
    this.scene.add(crates);
    for (let i = 0; i < 18; i++) {
      const spot = crateSpots[Math.floor(rand() * crateSpots.length)];
      const x = spot[0] + (rand() - 0.5) * 1.6;
      const z = spot[1] + (rand() - 0.5) * 1.6;
      dummy.position.set(x, heightAt(x, z) + 0.45, z);
      dummy.rotation.set(0, rand() * 6.28, 0);
      dummy.scale.setScalar(0.85 + rand() * 0.3);
      dummy.updateMatrix();
      barrels.setMatrixAt(i, dummy.matrix);
      color.setHSL(0.58, 0.12, 0.18 + rand() * 0.1);
      barrels.setColorAt(i, color);
    }
    barrels.castShadow = barrels.receiveShadow = true;
    this.scene.add(barrels);

    // --- banners at the plaza rim --------------------------------------
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      const x = Math.cos(a) * 24.2, z = Math.sin(a) * 24.2;
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 5.4, 5), iron);
      pole.position.y = 2.7;
      pole.castShadow = true;
      g.add(pole);
      const cloth = box(1.25, 2.5, 0.035, clothMats[i % 4]);
      cloth.position.set(0.72, 3.9, 0);
      cloth.castShadow = true;
      g.add(cloth);
      const tip = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), lanternMat);
      tip.position.y = 5.5;
      g.add(tip);
      g.rotation.y = -a;
      this.scene.add(g);
      this.animated.push({ type: 'banner', obj: cloth, phase: i * 1.7, baseZ: 0 });
    }

    // --- broken arches and distant silhouettes -------------------------
    for (let i = 0; i < 4; i++) {
      const a = Math.PI * 0.25 + i * Math.PI * 0.5 + 0.28;
      const r = 84 + (i % 2) * 9;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const g = new THREE.Group();
      g.position.set(x, heightAt(x, z), z);
      g.rotation.y = -a + Math.PI / 2;
      const h1 = 6.5, h2 = i % 2 ? 3.8 : 6.5;
      const p1 = box(1.2, h1, 1.2, stone); p1.position.set(-2.6, h1 / 2, 0); p1.castShadow = true;
      const p2 = box(1.2, h2, 1.2, stone); p2.position.set(2.6, h2 / 2, 0); p2.castShadow = true;
      g.add(p1, p2);
      if (h2 > 5) {
        const lintel = box(6.4, 0.95, 1.4, stone);
        lintel.position.y = h1 + 0.2;
        lintel.castShadow = true;
        g.add(lintel);
      }
      this.scene.add(g);
    }

    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.4;
      const r = 118 + (i % 3) * 14;
      const h = 22 + ((i * 13) % 30);
      const w = 7 + (i % 4) * 3;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const tower = box(w, h, w * 0.8, new THREE.MeshStandardMaterial({
        color: 0x262839, roughness: 1, flatShading: true,
      }));
      tower.position.set(x, heightAt(x, z) + h / 2 - 3, z);
      tower.rotation.y = i;
      tower.userData.noMerge = true;
      this.scene.add(tower);
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(1.1, 0), new THREE.MeshBasicMaterial({ color: 0x8b6cff }));
      shard.position.set(x, tower.position.y + h / 2 + 0.8, z);
      shard.userData.noMerge = true;
      this.scene.add(shard);
      this.silhouettes.push({
        mesh: tower,
        shard,
        w,
        h,
        d: w * 0.8,
        baseY: tower.position.y - h / 2,
        rotY: i,
        cut: false,
      });
    }

    // --- planters on the plaza -----------------------------------------
    for (let i = 0; i < 4; i++) {
      const a = Math.PI * 0.25 + i * Math.PI * 0.5;
      const x = Math.cos(a) * 12.5, z = Math.sin(a) * 12.5;
      const planter = box(1.5, 0.62, 1.5, stone);
      planter.position.set(x, 0.31, z);
      sceneAdd(this.scene, planter);
      const bush = new THREE.Mesh(new THREE.IcosahedronGeometry(0.82, 0), new THREE.MeshStandardMaterial({
        color: 0x3d5a45, roughness: 1, flatShading: true,
      }));
      bush.position.set(x, 1.15, z);
      bush.scale.y = 0.8;
      bush.castShadow = true;
      sceneAdd(this.scene, bush);
    }

    // --- rune obelisks framing the south approach ----------------------
    const glowMat = new THREE.MeshBasicMaterial({
      color: 0x9ffcff, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    const runeHaloTex = radialSprite('rgba(150,250,255,0.95)', 'rgba(60,200,255,0.2)');
    for (const side of [-1, 1]) {
      const x = side * 6.9, z = 47;
      const g = new THREE.Group();
      g.position.set(x, 0, z);
      const base = box(1.8, 0.6, 1.8, stone);
      base.position.y = 0.3;
      base.castShadow = base.receiveShadow = true;
      g.add(base);
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.68, 5.4, 4), stone);
      shaft.position.y = 3.2;
      shaft.rotation.y = Math.PI / 4;
      shaft.castShadow = true;
      g.add(shaft);
      const cap = box(1.15, 0.3, 1.15, stone);
      cap.position.y = 6.0;
      cap.rotation.y = Math.PI / 4;
      g.add(cap);
      for (let r = 0; r < 3; r++) {
        const rune = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.72), glowMat);
        rune.position.set(0, 2.1 + r * 1.25, 0.62);
        g.add(rune);
      }
      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), glowMat);
      orb.position.y = 6.85;
      g.add(orb);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: runeHaloTex, color: 0x8ff6ff, transparent: true, opacity: 0.9,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      halo.position.y = 6.85;
      halo.scale.setScalar(3.8);
      g.add(halo);
      this.scene.add(g);
      this.animated.push({ type: 'obelisk', obj: orb, phase: side * 1.2, baseY: 6.85 });
    }
  }

  buildTrees() {
    const rand = mulberry32(901);
    const spots = [];
    let guard = 0;
    while (spots.length < 120 && guard++ < 900) {
      const a = rand() * Math.PI * 2;
      const r = 44 + Math.pow(rand(), 0.6) * 76;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.abs(x) < 8 || Math.abs(z) < 8) continue;
      if (r < 78 && Math.abs(x) < 76 && Math.abs(z) < 76) continue;
      const y = heightAt(x, z);
      if (y > 30) continue;
      spots.push({ x, y, z, s: 0.7 + rand() * 0.8, pine: rand() > 0.45, hue: rand() });
    }

    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.32, 1, 5);
    trunkGeo.translate(0, 0.5, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2c26, roughness: 1 });
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
    const pineGeo = new THREE.ConeGeometry(1.5, 4.2, 6);
    pineGeo.translate(0, 2.1, 0);
    const leafGeo = new THREE.IcosahedronGeometry(1.65, 0);
    const pineMat = new THREE.MeshStandardMaterial({ color: 0x2c4436, roughness: 1, flatShading: true });
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3e5b40, roughness: 1, flatShading: true });
    const pineCount = spots.filter((s) => s.pine).length;
    const pines = new THREE.InstancedMesh(pineGeo, pineMat, pineCount);
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, spots.length - pineCount);
    trunks.castShadow = true; pines.castShadow = true; leaves.castShadow = true;
    trunks.receiveShadow = pines.receiveShadow = leaves.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    let pi = 0, li = 0;
    spots.forEach((s, i) => {
      dummy.position.set(s.x, s.y, s.z);
      dummy.rotation.y = s.hue * Math.PI * 2;
      dummy.scale.setScalar(s.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      dummy.position.y = s.y;
      if (s.pine) {
        dummy.scale.set(s.s * 0.9, s.s * (0.8 + s.hue * 0.4), s.s * 0.9);
        dummy.updateMatrix();
        pines.setMatrixAt(pi, dummy.matrix);
        col.setHSL(0.34 + s.hue * 0.05, 0.24, 0.2 + s.hue * 0.05);
        pines.setColorAt(pi, col);
        pi++;
      } else {
        dummy.position.y = s.y + 3.1 * s.s;
        dummy.rotation.set(s.hue, s.hue * 6, s.hue * 0.3);
        dummy.scale.set(s.s * (0.85 + s.hue * 0.3), s.s * (0.8 + s.hue * 0.25), s.s * (0.85 + s.hue * 0.3));
        dummy.updateMatrix();
        leaves.setMatrixAt(li, dummy.matrix);
        col.setHSL(0.28 + s.hue * 0.08, 0.28, 0.24 + s.hue * 0.07);
        leaves.setColorAt(li, col);
        li++;
      }
    });
    trunks.instanceMatrix.needsUpdate = true;
    pines.instanceMatrix.needsUpdate = true;
    leaves.instanceMatrix.needsUpdate = true;
    sceneAdd(this.scene, trunks);
    sceneAdd(this.scene, pines);
    sceneAdd(this.scene, leaves);
  }

  buildRocks() {
    const rand = mulberry32(556);
    const geo = new THREE.DodecahedronGeometry(1, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0x3d3c47, roughness: 1, flatShading: true });
    const count = 70;
    const rocks = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const r = 88 + rand() * 80;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      const s = 0.5 + rand() * 2.6;
      dummy.position.set(x, heightAt(x, z) + s * 0.3, z);
      dummy.rotation.set(rand() * 3, rand() * 3, rand() * 3);
      dummy.scale.set(s, s * (0.5 + rand() * 0.7), s);
      dummy.updateMatrix();
      rocks.setMatrixAt(i, dummy.matrix);
      col.setHSL(0.66, 0.05, 0.2 + rand() * 0.1);
      rocks.setColorAt(i, col);
    }
    rocks.castShadow = rocks.receiveShadow = true;
    sceneAdd(this.scene, rocks);
  }

  buildLamps() {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x252b38, roughness: 0.6, metalness: 0.5 });
    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd39a });
    const haloTexture = radialSprite('rgba(255,210,150,0.95)', 'rgba(255,160,90,0.2)');
    const positions = [];
    for (const z of [-56, -35, 35, 56]) {
      positions.push([-7.2, z], [7.2, z]);
    }
    for (const x of [-56, -35, 35, 56]) {
      positions.push([x, -7.2], [x, 7.2]);
    }
    positions.push([-18, -18], [18, -18], [-18, 18], [18, 18]);

    for (const [x, z] of positions) {
      const y = heightAt(x, z);
      const g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 4.4, 5), poleMat);
      pole.position.y = 2.2;
      pole.castShadow = true;
      g.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.5, 0.34), glowMat);
      head.position.y = 4.55;
      g.add(head);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: haloTexture, color: 0xffc27a, transparent: true, opacity: 0.9,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      halo.position.y = 4.55;
      halo.scale.setScalar(4.8);
      g.add(halo);
      g.position.set(x, y, z);
      sceneAdd(this.scene, g);
    }
  }

  buildMountains() {
    const rand = mulberry32(442);
    const mat = new THREE.MeshStandardMaterial({ color: 0x232635, roughness: 1, flatShading: true });
    const group = new THREE.Group();
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + rand() * 0.18;
      const r = 190 + rand() * 80;
      const h = 38 + rand() * 85;
      const rad = 22 + rand() * 38;
      const geo = new THREE.ConeGeometry(rad, h, 6 + Math.floor(rand() * 3), 2);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(Math.cos(a) * r, h / 2 - 18 + heightAt(Math.cos(a) * r, Math.sin(a) * r) * 0.2, Math.sin(a) * r);
      m.rotation.y = rand() * Math.PI;
      m.scale.z = 0.6 + rand() * 0.7;
      group.add(m);
    }
    // a few near spires
    for (let i = 0; i < 8; i++) {
      const a = rand() * Math.PI * 2;
      const r = 120 + rand() * 30;
      const h = 20 + rand() * 30;
      const geo = new THREE.ConeGeometry(4 + rand() * 5, h, 5);
      const m = new THREE.Mesh(geo, mat);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      m.position.set(x, heightAt(x, z) + h / 2 - 4, z);
      group.add(m);
    }
    sceneAdd(this.scene, group);
  }

  buildIslands() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x33303f, roughness: 1, flatShading: true });
    const grassMat = new THREE.MeshStandardMaterial({ color: 0x3d5541, roughness: 1, flatShading: true });
    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0xb68bff, emissive: 0x7d4cff, emissiveIntensity: 2.2,
      roughness: 0.2, metalness: 0.1,
    });
    const defs = [
      [86, 34, -54, 9],
      [-94, 26, 46, 11],
      [46, 42, 96, 7],
    ];
    for (const [x, y, z, s] of defs) {
      const g = new THREE.Group();
      const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), mat);
      rock.scale.set(1.2, 0.62, 1);
      g.add(rock);
      const underside = new THREE.Mesh(new THREE.ConeGeometry(s * 0.8, s * 1.8, 7), mat);
      underside.position.y = -s * 0.85;
      underside.rotation.x = Math.PI;
      g.add(underside);
      const top = new THREE.Mesh(new THREE.CylinderGeometry(s * 0.92, s * 0.8, 0.7, 8), grassMat);
      top.position.y = s * 0.38;
      g.add(top);
      for (let i = 0; i < 3; i++) {
        const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.7 + Math.random() * 1.1, 0), crystalMat);
        c.position.set((Math.random() - 0.5) * s * 1.1, s * 0.55 + Math.random() * 1.4, (Math.random() - 0.5) * s * 0.7);
        c.rotation.y = Math.random() * 3;
        g.add(c);
      }
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: radialSprite('rgba(180,120,255,0.75)', 'rgba(120,60,220,0.12)'),
        color: 0xb58cff, transparent: true, opacity: 0.55,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      halo.position.y = s * 0.7;
      halo.scale.setScalar(s * 2.6);
      g.add(halo);
      g.position.set(x, y, z);
      sceneAdd(this.scene, g);
      this.animated.push({ type: 'island', obj: g, baseY: y, phase: Math.random() * 6.28 });
    }
  }

  buildClouds() {
    const tex = radialSprite('rgba(255,190,180,0.42)', 'rgba(140,120,190,0.1)', 256);
    const rand = mulberry32(313);
    for (let i = 0; i < 16; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, color: 0xcfb6d8, transparent: true, opacity: 0.12 + rand() * 0.12,
        depthWrite: false, blending: THREE.NormalBlending,
      }));
      const a = rand() * Math.PI * 2;
      const r = 80 + rand() * 190;
      s.position.set(Math.cos(a) * r, 55 + rand() * 65, Math.sin(a) * r);
      s.scale.set(70 + rand() * 90, 18 + rand() * 22, 1);
      sceneAdd(this.scene, s);
      this.animated.push({ type: 'cloud', obj: s, speed: 0.6 + rand() * 1.4 });
    }
  }

  buildMotes() {
    const count = 420;
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const rand = mulberry32(888);
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const r = 8 + rand() * 88;
      pos[i * 3] = Math.cos(a) * r;
      pos[i * 3 + 1] = 0.4 + rand() * 18;
      pos[i * 3 + 2] = Math.sin(a) * r;
      c.setHSL(rand() > 0.7 ? 0.08 : 0.52, 0.8, 0.68);
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: 0.14, vertexColors: true, transparent: true, opacity: 0.85,
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    });
    const motes = new THREE.Points(geo, mat);
    sceneAdd(this.scene, motes);
    this.motes = motes;
    this.moteBase = pos.slice();
  }

  applyTimeOfDay() {
    if (!this.sky) return;
    const p = this.dayPhase;
    const a = p * Math.PI * 2;
    const elev = Math.sin(a);
    const day = clamp(elev, 0, 1);
    const night = clamp(-elev, 0, 1);
    const dusk = Math.max(0, 1 - Math.abs(elev) * 5.5);
    const u = this.sky.material.uniforms;
    const c = new THREE.Color();

    u.uTop.value.copy(new THREE.Color(0x070b1a)).lerp(new THREE.Color(0x4f88c8), day);
    u.uMid.value.copy(new THREE.Color(0x1a2038)).lerp(new THREE.Color(0x8fb7d8), day);
    u.uHorizon.value.copy(new THREE.Color(0x2a2030))
      .lerp(new THREE.Color(0xe9c7a5), day)
      .lerp(new THREE.Color(0xe07a4a), dusk * 0.7);
    u.uSun.value.copy(new THREE.Color(0xffb36a)).lerp(new THREE.Color(0xfff3d8), day);
    const sunDir = new THREE.Vector3(Math.cos(a) * 0.75, Math.max(0.03, elev), Math.sin(a) * 0.75).normalize();
    u.uSunDir.value.copy(sunDir);

    if (this.sun) {
      this.sun.position.set(Math.cos(a) * -95, Math.max(8, elev * 92), Math.sin(a) * -95);
      this.sun.color.copy(new THREE.Color(0xff9a58)).lerp(new THREE.Color(0xfff2dc), day);
      this.sun.intensity = 0.08 + day * 3.1;
    }
    if (this.fill) {
      this.fill.intensity = 0.2 + day * 1.55;
      this.fill.color.copy(new THREE.Color(0x6f82c8)).lerp(new THREE.Color(0xbfd4ff), day);
    }
    if (this.hemi) {
      this.hemi.intensity = 0.55 + day * 1.55;
      this.hemi.color.copy(new THREE.Color(0x6678b0)).lerp(new THREE.Color(0xc4d8ff), day);
    }
    if (this.ambient) this.ambient.intensity = 0.38 + day * 0.42;
    if (this.stars) this.stars.material.opacity = 0.12 + night * 0.72;
    if (this.moon) this.moon.material.opacity = 0.12 + night * 0.62;
    if (this.scene.fog) {
      c.copy(new THREE.Color(0x1c1a25)).lerp(new THREE.Color(0x9bafa9), day);
      c.lerp(new THREE.Color(0xb96a4f), dusk * 0.35);
      this.scene.fog.color.copy(c);
    }
    if (this.roadGrid?.material?.uniforms) {
      this.roadGrid.material.uniforms.uFog.value.copy(c);
      this.roadGrid.material.uniforms.uDay.value = day;
      if (this.scene.fog) this.roadGrid.material.uniforms.uFogDensity.value = this.scene.fog.density;
    }
    this.clockHour = (6 + p * 24) % 24;
  }

  breakSilhouettes(camera, range = 600) {
    if (!camera) return [];
    camera.updateMatrixWorld();
    const proj = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(proj);
    const hits = [];
    for (const s of this.silhouettes) {
      if (s.cut) continue;
      const box = new THREE.Box3(
        new THREE.Vector3(s.mesh.position.x - s.w / 2, s.baseY, s.mesh.position.z - s.d / 2),
        new THREE.Vector3(s.mesh.position.x + s.w / 2, s.baseY + s.h, s.mesh.position.z + s.d / 2)
      );
      if (!frustum.intersectsBox(box)) continue;
      if (box.distanceToPoint(camera.position) > range) continue;
      s.cut = true;
      this.cutSilhouette(s);
      hits.push({ x: s.mesh.position.x, y: s.baseY + 2, z: s.mesh.position.z, w: s.w, h: s.h });
    }
    return hits;
  }

  cutSilhouette(s) {
    const material = s.mesh.material;
    s.mesh.visible = false;
    s.shard.visible = false;

    const lowerH = 2;
    const upperH = Math.max(1, s.h - lowerH);
    const lowerGeo = new THREE.BoxGeometry(s.w, lowerH, s.d);
    const lower = new THREE.Mesh(lowerGeo, material);
    lower.position.set(s.mesh.position.x, s.baseY + lowerH / 2, s.mesh.position.z);
    lower.rotation.y = s.rotY;
    lower.castShadow = true;
    lower.receiveShadow = true;
    this.scene.add(lower);

    const upperGeo = new THREE.BoxGeometry(s.w, upperH, s.d);
    const upper = new THREE.Mesh(upperGeo, material);
    upper.position.set(s.mesh.position.x, s.baseY + lowerH + upperH / 2, s.mesh.position.z);
    upper.rotation.y = s.rotY;
    upper.castShadow = true;
    upper.receiveShadow = true;
    this.scene.add(upper);
    this.fallingDebris.push({
      mesh: upper,
      vx: (Math.random() - 0.5) * 1.4,
      vy: 0,
      vz: (Math.random() - 0.5) * 1.4,
      ax: (Math.random() - 0.5) * 0.5,
      az: (Math.random() - 0.5) * 0.5,
    });
  }

  update(dt, t) {
    this.time = t;
    this.dayPhase = (this.dayPhase + dt / 600) % 1;
    this.applyTimeOfDay();
    if (this.runeRing) this.runeRing.rotation.y = t * 0.035;
    if (this.crystal) {
      this.crystal.rotation.y = t * 0.5;
      this.crystal.position.y = 6.1 + Math.sin(t * 1.3) * 0.25;
      this.crystalHalo.position.y = this.crystal.position.y;
      this.crystalLight.intensity = 22 + Math.sin(t * 2.1) * 6;
      this.beacon.material.opacity = 0.07 + Math.sin(t * 1.4) * 0.03;
      this.beacon.rotation.y = t * 0.2;
    }
    for (const a of this.animated) {
      if (a.type === 'island') {
        a.obj.position.y = a.baseY + Math.sin(t * 0.28 + a.phase) * 1.4;
        a.obj.rotation.y += dt * 0.02;
      } else if (a.type === 'cloud') {
        a.obj.position.x += a.speed * dt;
        if (a.obj.position.x > 280) a.obj.position.x = -280;
      } else if (a.type === 'banner') {
        a.obj.rotation.z = Math.sin(t * 1.6 + a.phase) * 0.055;
        a.obj.rotation.y = Math.sin(t * 0.9 + a.phase) * 0.04;
      } else if (a.type === 'obelisk') {
        a.obj.position.y = a.baseY + Math.sin(t * 1.5 + a.phase) * 0.18;
        a.obj.rotation.y = t * 0.7;
      }
    }
    for (let i = this.fallingDebris.length - 1; i >= 0; i--) {
      const d = this.fallingDebris[i];
      d.vy -= 22 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += d.ax * dt;
      d.mesh.rotation.z += d.az * dt;
      if (d.mesh.position.y < -30) {
        this.scene.remove(d.mesh);
        d.mesh.geometry.dispose();
        this.fallingDebris.splice(i, 1);
      }
    }
    if (this.motes) {
      const p = this.motes.geometry.attributes.position;
      for (let i = 0; i < p.count; i++) {
        p.array[i * 3 + 1] = this.moteBase[i * 3 + 1] + Math.sin(t * 0.5 + i * 1.7) * 0.9;
        p.array[i * 3] = this.moteBase[i * 3] + Math.cos(t * 0.22 + i) * 0.7;
      }
      p.needsUpdate = true;
    }
  }
}

function sceneAdd(scene, obj) {
  scene.add(obj);
  return obj;
}

function makeAsphaltTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8b8f99';
  ctx.fillRect(0, 0, size, size);
  const rnd = mulberry32(991);
  for (let i = 0; i < 5200; i++) {
    const v = 100 + Math.floor(rnd() * 90);
    ctx.fillStyle = `rgba(${v},${v + 3},${v + 8},${0.08 + rnd() * 0.2})`;
    const s = 1 + rnd() * 3;
    ctx.fillRect(rnd() * size, rnd() * size, s, s);
  }
  ctx.strokeStyle = 'rgba(45,48,58,0.5)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 9; i++) {
    ctx.beginPath();
    let x = rnd() * size, y = rnd() * size;
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rnd() - 0.5) * 44;
      y += rnd() * 22;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  tex.anisotropy = 4;
  return tex;
}
