import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { heightAt } from './world.js';

const V = 1.3;

/* ============================================================
   Palettes and city layout
   ============================================================ */
const STYLES = [
  { wall: 0xb7a48b, trim: 0xd6c8b4, roof: 0x4b4139, glass: 0x0b151c, lit: 0xffc27a }, // sandstone
  { wall: 0x8d9aa8, trim: 0xc2ccd6, roof: 0x303943, glass: 0x08121a, lit: 0x9fe9ff }, // slate
  { wall: 0x99879d, trim: 0xcab8d0, roof: 0x3d3345, glass: 0x0b0e18, lit: 0xff9bd8 }, // plum
  { wall: 0x8d9a80, trim: 0xc3cfb8, roof: 0x343b31, glass: 0x081318, lit: 0xd9ffb0 }, // moss
];

const DEFS = [
  { x: -36, z: -36, vw: 8, vd: 8, vh: 12, s: 0, name: '灰燼商館' },
  { x: -12, z: -36, vw: 9, vd: 7, vh: 9, s: 1, name: '舊鐘樓' },
  { x: 12, z: -36, vw: 7, vd: 9, vh: 15, s: 1, name: '星見塔', tower: true },
  { x: 36, z: -36, vw: 8, vd: 8, vh: 10, s: 2, name: '月影邸' },
  { x: -36, z: -12, vw: 7, vd: 9, vh: 17, s: 1, name: '守望塔', tower: true },
  { x: 36, z: -12, vw: 7, vd: 9, vh: 13, s: 0, name: '白石禮拜堂' },
  { x: -36, z: 12, vw: 9, vd: 7, vh: 11, s: 3, name: '靜默圖書館' },
  { x: 36, z: 12, vw: 7, vd: 9, vh: 18, s: 2, name: '黃昏劇院', tower: true },
  { x: -36, z: 36, vw: 8, vd: 8, vh: 9, s: 2, name: '霧港酒館' },
  { x: -12, z: 36, vw: 9, vd: 7, vh: 14, s: 0, name: '琥珀銀行' },
  { x: 12, z: 36, vw: 7, vd: 9, vh: 8, s: 3, name: '旅人客棧' },
  { x: 36, z: 36, vw: 8, vd: 8, vh: 16, s: 1, name: '審判廳', tower: true },
  { x: -64, z: -62, vw: 8, vd: 8, vh: 19, s: 2, name: '無名塔', tower: true },
  { x: 64, z: -62, vw: 8, vd: 8, vh: 23, s: 1, name: '邊境哨站', tower: true },
  { x: -64, z: 58, vw: 7, vd: 7, vh: 11, s: 3, name: '風蝕公寓' },
  { x: 64, z: 58, vw: 9, vd: 8, vh: 15, s: 0, name: '鐵匠工坊' },
  { x: -72, z: 2, vw: 7, vd: 7, vh: 9, s: 1, name: '公會倉庫' },
  { x: 72, z: 4, vw: 7, vd: 7, vh: 13, s: 2, name: '審計所' },
  { x: 0, z: -76, vw: 9, vd: 9, vh: 28, s: 2, name: '星見大塔', landmark: true },
  { x: -20, z: 12, vw: 10, vd: 8, vh: 7, s: 0, name: '市立中央小學', school: true },
];

/* ============================================================
   Shared procedural textures
   ============================================================ */
function makeConcreteTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#cfc6b8';
  ctx.fillRect(0, 0, size, size);
  let seed = 1337;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  for (let i = 0; i < 2600; i++) {
    const v = 150 + Math.floor(rnd() * 90);
    ctx.fillStyle = `rgba(${v},${v - 3},${v - 8},${0.04 + rnd() * 0.12})`;
    ctx.fillRect(rnd() * size, rnd() * size, 1 + rnd() * 3, 1 + rnd() * 3);
  }
  // horizontal form-work seams
  ctx.strokeStyle = 'rgba(75, 70, 64, 0.18)';
  ctx.lineWidth = 1;
  for (let y = 20; y < size; y += 34) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y + rnd() * 3);
    ctx.stroke();
  }
  // rain streaks
  for (let i = 0; i < 26; i++) {
    const x = rnd() * size;
    const g = ctx.createLinearGradient(x, 0, x, size);
    g.addColorStop(0, 'rgba(55,52,48,0.0)');
    g.addColorStop(0.4, `rgba(55,52,48,${0.03 + rnd() * 0.06})`);
    g.addColorStop(1, 'rgba(55,52,48,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, 1 + rnd() * 2, size);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.5, 2.5);
  tex.anisotropy = 4;
  return tex;
}

function makeInteriorTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d7cdbe';
  ctx.fillRect(0, 0, size, size);
  let seed = 99;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2000; i++) {
    const v = 150 + Math.floor(rnd() * 80);
    ctx.fillStyle = `rgba(${v},${v - 5},${v - 12},${0.05 + rnd() * 0.14})`;
    const s = 1 + rnd() * 2;
    ctx.fillRect(rnd() * size, rnd() * size, s, s);
  }
  // aggregate / cut stone flecks
  for (let i = 0; i < 90; i++) {
    ctx.fillStyle = `rgba(90,84,78,${0.08 + rnd() * 0.14})`;
    ctx.beginPath();
    ctx.arc(rnd() * size, rnd() * size, 0.5 + rnd() * 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = 4;
  return tex;
}

const CONCRETE_TEX = makeConcreteTexture();
const INTERIOR_TEX = makeInteriorTexture();

function makeWindowTexture(lit) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  // stone frame
  ctx.fillStyle = '#c9c0b1';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(65,58,52,0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, size - 12, size - 12);
  // glass recess
  const gx = 14, gy = 12, gw = size - 28, gh = size - 24;
  const g = ctx.createLinearGradient(gx, gy, gx, gy + gh);
  if (lit) {
    g.addColorStop(0, '#fff2c9');
    g.addColorStop(0.55, '#ffd392');
    g.addColorStop(1, '#d7954e');
  } else {
    g.addColorStop(0, '#263b48');
    g.addColorStop(0.35, '#142530');
    g.addColorStop(1, '#081016');
  }
  ctx.fillStyle = g;
  ctx.fillRect(gx, gy, gw, gh);
  // sky reflection streak
  if (!lit) {
    const r = ctx.createLinearGradient(gx, gy, gx + gw, gy + gh);
    r.addColorStop(0, 'rgba(180,220,255,0.0)');
    r.addColorStop(0.45, 'rgba(160,210,245,0.22)');
    r.addColorStop(0.5, 'rgba(160,210,245,0.05)');
    r.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = r;
    ctx.fillRect(gx, gy, gw, gh);
  }
  // mullions
  ctx.fillStyle = '#c9c0b1';
  ctx.fillRect(size / 2 - 2, gy, 4, gh);
  ctx.fillRect(gx, size / 2 - 2, gw, 4);
  // inner shadow
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 2;
  ctx.strokeRect(gx, gy, gw, gh);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const WINDOW_DARK_TEX = makeWindowTexture(false);
const WINDOW_LIT_TEX = makeWindowTexture(true);

function makeNeutralWindowTexture() {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#d8d0c4';
  ctx.fillRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(60,54,48,0.55)';
  ctx.lineWidth = 3;
  ctx.strokeRect(6, 6, size - 12, size - 12);
  const gx = 14, gy = 12, gw = size - 28, gh = size - 24;
  const g = ctx.createLinearGradient(gx, gy, gx, gy + gh);
  g.addColorStop(0, 'rgba(255,255,255,0.92)');
  g.addColorStop(0.45, 'rgba(190,205,215,0.55)');
  g.addColorStop(1, 'rgba(120,140,155,0.28)');
  ctx.fillStyle = g;
  ctx.fillRect(gx, gy, gw, gh);
  ctx.fillStyle = '#d8d0c4';
  ctx.fillRect(size / 2 - 2, gy, 4, gh);
  ctx.fillRect(gx, size / 2 - 2, gw, 4);
  ctx.strokeStyle = 'rgba(0,0,0,0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(gx, gy, gw, gh);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
const WINDOW_NEUTRAL_TEX = makeNeutralWindowTexture();

/* ============================================================
   Geometry helpers
   ============================================================ */
function roundedRectShape(w, d, r) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -d / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + d - r);
  s.quadraticCurveTo(x + w, y + d, x + w - r, y + d);
  s.lineTo(x + r, y + d);
  s.quadraticCurveTo(x, y + d, x, y + d - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function tierGeometry(w, d, h, y0) {
  const shape = roundedRectShape(w, d, Math.min(0.42, w * 0.08, d * 0.08));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: h,
    bevelEnabled: true,
    bevelSize: 0.07,
    bevelThickness: 0.07,
    bevelSegments: 2,
    curveSegments: 5,
    steps: 1,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, y0, 0);
  return geo;
}

function boxGeo(w, h, d, x, y, z, rotY = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotY) g.rotateY(rotY);
  g.translate(x, y, z);
  return g;
}

function merge(geos) {
  if (!geos.length) return null;
  const normalized = geos.map((g) => (g.index ? g.toNonIndexed() : g));
  const m = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  return m;
}

/* ============================================================
   One architectural building
   ============================================================ */
let BUILDING_ID = 0;

export class ArchBuilding {
  constructor(def) {
    this.id = BUILDING_ID++;
    this.name = def.name;
    this.cx = def.x;
    this.cz = def.z;
    this.baseY = heightAt(def.x, def.z);
    this.w = def.vw * V;
    this.d = def.vd * V;
    this.h = def.vh * V;
    this.style = STYLES[def.s % STYLES.length];
    this.material = def.material || ['concrete', 'stone', 'wood', 'glass', 'metal'][def.s % 5];
    this.school = !!def.school;
    this.landmark = !!def.landmark;
    this.tower = !!def.tower;
    this.cut = false;
    this.staticBody = null;
    this.bottomGroup = null;
    this.piece = null;
    this.bottomAABB = null;
    this.collisionAABB = null;
    this.root = new THREE.Group();
    this.root.position.set(this.cx, this.baseY, this.cz);
    this.aabbLocal = new THREE.Box3(
      new THREE.Vector3(-this.w / 2, 0, -this.d / 2),
      new THREE.Vector3(this.w / 2, this.h + 0.6, this.d / 2)
    );
    this.rng = mulberry32(700 + this.id * 37);
    this.build();
  }

  aabbWorld() {
    return this.aabbLocal.clone().translate(this.root.position);
  }

  build() {
    const { w, d, h, style } = this;
    const tiers = [];
    const baseH = h * (this.landmark ? 0.5 : 0.66);
    tiers.push({ w, d, y0: 0, y1: baseH });
    if (h > 9) {
      const inset = Math.min(1.0, w * 0.09);
      tiers.push({ w: w - inset * 2, d: d - inset * 2, y0: baseH, y1: h * (this.landmark ? 0.8 : 0.86) });
    }
    if (h > 15 || this.landmark) {
      const last = tiers[tiers.length - 1];
      const inset = Math.min(2.0, w * 0.16);
      tiers.push({ w: Math.max(3, w - inset * 2), d: Math.max(3, d - inset * 2), y0: last.y1, y1: h });
    }
    if (this.landmark) {
      const last = tiers[tiers.length - 1];
      tiers.push({ w: 4.2, d: 4.2, y0: last.y1, y1: h + 6 });
    }
    this.tiers = tiers;
    const topTier = tiers[tiers.length - 1];
    this.topY = topTier.y1 + (this.tower || this.landmark ? 8 : 3.4);
    this.aabbLocal.max.y = this.topY;

    // Convex sample cloud used by the recursive cutter. The base tier's
    // rounded footprint dominates, while upper tiers keep the sloped roofs.
    this.hullPoints = [];
    for (const t of tiers) {
      const r = Math.min(0.5, t.w * 0.08, t.d * 0.08);
      const pts = roundedRectShape(t.w + 0.14, t.d + 0.14, r).getPoints(2);
      for (const y of [t.y0 + 0.02, t.y1 - 0.02]) {
        for (const p of pts) this.hullPoints.push(new THREE.Vector3(p.x, y, p.y));
      }
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.hullPoints.push(new THREE.Vector3(sx * (this.w / 2 + 0.1), this.topY - 0.1, sz * (this.d / 2 + 0.1)));
      }
    }

    const massMat = new THREE.MeshStandardMaterial({
      map: CONCRETE_TEX, color: style.wall,
      roughness: 0.82, metalness: 0.06,
      bumpMap: CONCRETE_TEX, bumpScale: 0.035,
    });
    const massGeos = tiers.map((t) => tierGeometry(t.w, t.d, t.y1 - t.y0, t.y0));
    const massGeo = merge(massGeos);
    const mass = new THREE.Mesh(massGeo, massMat);
    mass.castShadow = mass.receiveShadow = true;
    this.root.add(mass);

    const trimMat = new THREE.MeshStandardMaterial({
      color: style.trim, roughness: 0.62, metalness: 0.1,
    });
    const trimGeos = [];
    for (const t of tiers) {
      const top = t.y1;
      trimGeos.push(boxGeo(t.w + 0.45, 0.26, 0.34, 0, top - 0.15, t.d / 2 + 0.12));
      trimGeos.push(boxGeo(t.w + 0.45, 0.26, 0.34, 0, top - 0.15, -t.d / 2 - 0.12));
      trimGeos.push(boxGeo(0.34, 0.26, t.d + 0.45, t.w / 2 + 0.12, top - 0.15, 0));
      trimGeos.push(boxGeo(0.34, 0.26, t.d + 0.45, -t.w / 2 - 0.12, top - 0.15, 0));
    }
    // base plinth
    trimGeos.push(boxGeo(w + 0.7, 0.36, d + 0.7, 0, 0.18, 0));
    // corner pilasters on the base
    const base = tiers[0];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        trimGeos.push(boxGeo(0.34, base.y1 - 0.4, 0.34,
          sx * (base.w / 2 - 0.12), (base.y1 - 0.4) / 2 + 0.2, sz * (base.d / 2 - 0.12)));
      }
    }
    // rhythmic vertical pilasters break up the flat façades
    for (let x = -base.w / 2 + 3.1; x < base.w / 2 - 2.4; x += 3.35) {
      trimGeos.push(boxGeo(0.16, base.y1 - 1.1, 0.24, x, (base.y1 - 1.1) / 2 + 0.5, base.d / 2 + 0.08));
      trimGeos.push(boxGeo(0.16, base.y1 - 1.1, 0.24, x, (base.y1 - 1.1) / 2 + 0.5, -base.d / 2 - 0.08));
    }
    for (let z = -base.d / 2 + 3.1; z < base.d / 2 - 2.4; z += 3.35) {
      trimGeos.push(boxGeo(0.24, base.y1 - 1.1, 0.16, base.w / 2 + 0.08, (base.y1 - 1.1) / 2 + 0.5, z));
      trimGeos.push(boxGeo(0.24, base.y1 - 1.1, 0.16, -base.w / 2 - 0.08, (base.y1 - 1.1) / 2 + 0.5, z));
    }
    // entrance awning
    trimGeos.push(boxGeo(3.7, 0.18, 1.1, 0, 3.55, d / 2 + 0.55));
    const trimGeo = merge(trimGeos);
    const trim = new THREE.Mesh(trimGeo, trimMat);
    trim.castShadow = trim.receiveShadow = true;
    this.root.add(trim);

    this.buildWindows();
    this.buildRoof(tiers);
    this.buildDoor();
    this.mergeOpaqueParts();
    this.root.updateMatrixWorld(true);
  }

  /**
   * The façade, cornices, roof, door and pilasters used to be separate meshes.
   * Bake their material colours into vertex colours and merge them into one
   * draw call. Windows stay instanced; the glowing lintel stays separate.
   */
  mergeOpaqueParts() {
    const meshes = [];
    for (const child of this.root.children) {
      if (!child.isMesh || child.isInstancedMesh) continue;
      if (child.material?.transparent) continue;
      meshes.push(child);
    }
    if (meshes.length < 2) return;

    const geos = [];
    for (const mesh of meshes) {
      mesh.updateMatrix();
      let g = mesh.geometry.clone();
      if (g.index) g = g.toNonIndexed();
      g.applyMatrix4(mesh.matrix);
      if (!g.getAttribute('uv')) {
        g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      }
      const color = new THREE.Color(mesh.material?.color || 0xffffff);
      const n = g.attributes.position.count;
      const colors = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        colors[i * 3] = color.r;
        colors[i * 3 + 1] = color.g;
        colors[i * 3 + 2] = color.b;
      }
      g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geos.push(g);
    }

    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) return;

    const material = new THREE.MeshStandardMaterial({
      map: CONCRETE_TEX,
      bumpMap: CONCRETE_TEX,
      bumpScale: 0.025,
      vertexColors: true,
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.06,
    });
    const opaque = new THREE.Mesh(merged, material);
    opaque.castShadow = opaque.receiveShadow = true;
    this.root.add(opaque);

    for (const mesh of meshes) {
      this.root.remove(mesh);
      mesh.geometry.dispose();
      mesh.material?.dispose();
    }
  }

  buildWindows() {
    const { style } = this;
    const darkMatrices = [];
    const litMatrices = [];
    const litColors = [];
    const windowW = 1.02;
    const windowH = 1.55;

    const add = (x, y, z, rotY, lit) => {
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rotY, 0));
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(windowW, windowH, 1));
      if (lit) {
        litMatrices.push(m);
        const warm = this.rng() > 0.3;
        litColors.push(warm
          ? new THREE.Color(1.0, 0.92 + this.rng() * 0.06, 0.78 + this.rng() * 0.12)
          : new THREE.Color(0.82 + this.rng() * 0.1, 0.93 + this.rng() * 0.06, 1.0));
      } else {
        darkMatrices.push(m);
      }
    };

    const detailGeos = [];
    for (const tier of this.tiers) {
      const rows = [];
      for (let y = tier.y0 + 2.35; y + windowH < Math.min(tier.y1 - 0.55, this.h + 3); y += 3.05) {
        rows.push(y);
        detailGeos.push(boxGeo(tier.w + 0.16, 0.1, 0.18, 0, y - 0.86, tier.d / 2 + 0.16));
        detailGeos.push(boxGeo(tier.w + 0.16, 0.1, 0.18, 0, y - 0.86, -tier.d / 2 - 0.16));
        detailGeos.push(boxGeo(0.18, 0.1, tier.d + 0.16, tier.w / 2 + 0.16, y - 0.86, 0));
        detailGeos.push(boxGeo(0.18, 0.1, tier.d + 0.16, -tier.w / 2 - 0.16, y - 0.86, 0));
      }
      for (const y of rows) {
        const isGround = y < 3.6;
        const step = 2.05;
        const cols = Math.max(1, Math.floor((tier.w - 2.0) / step));
        const start = -((cols - 1) * step) / 2;
        for (let i = 0; i < cols; i++) {
          const x = start + i * step;
          if (isGround && Math.abs(x) < 1.7) continue;
          add(x, y, tier.d / 2 + 0.16, 0, this.rng() < 0.28);
          add(x, y, -tier.d / 2 - 0.16, Math.PI, this.rng() < 0.22);
        }
        const sideCols = Math.max(1, Math.floor((tier.d - 2.0) / step));
        const sideStart = -((sideCols - 1) * step) / 2;
        for (let i = 0; i < sideCols; i++) {
          const z = sideStart + i * step;
          add(tier.w / 2 + 0.16, y, z, Math.PI / 2, this.rng() < 0.24);
          add(-tier.w / 2 - 0.16, y, z, -Math.PI / 2, this.rng() < 0.24);
        }
      }
    }

    if (this.h > 16 && this.rng() > 0.42) {
      const base = this.tiers[0];
      for (let i = 0; i < 2; i++) {
        const y = 5.2 + i * 3.3;
        if (y > base.y1 - 2) break;
        const bx = i === 0 ? -base.w * 0.23 : base.w * 0.23;
        detailGeos.push(boxGeo(3.2, 0.18, 1.05, bx, y, base.d / 2 + 0.58));
        detailGeos.push(boxGeo(3.2, 0.08, 0.08, bx, y + 1.0, base.d / 2 + 1.08));
        for (const sx of [-1.45, -0.5, 0.5, 1.45]) {
          detailGeos.push(boxGeo(0.055, 1.0, 0.055, bx + sx, y + 0.5, base.d / 2 + 1.05));
        }
      }
    }
    if (detailGeos.length) {
      const trimMat = new THREE.MeshStandardMaterial({
        color: style.trim, roughness: 0.6, metalness: 0.12,
      });
      const mesh = new THREE.Mesh(merge(detailGeos), trimMat);
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
    }

    const plane = new THREE.PlaneGeometry(1, 1);
    const all = [];
    for (const m of darkMatrices) {
      all.push({ m, color: new THREE.Color(0x1c2731) });
    }
    for (let i = 0; i < litMatrices.length; i++) {
      all.push({ m: litMatrices[i], color: litColors[i] });
    }
    if (all.length) {
      const windowMat = new THREE.MeshBasicMaterial({
        map: WINDOW_NEUTRAL_TEX,
        color: 0xffffff,
        toneMapped: false,
      });
      const mesh = new THREE.InstancedMesh(plane, windowMat, all.length);
      all.forEach((entry, i) => {
        mesh.setMatrixAt(i, entry.m);
        mesh.setColorAt(i, entry.color);
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      this.root.add(mesh);
    }
  }

  buildRoof(tiers) {
    const { style, h } = this;
    const top = tiers[tiers.length - 1];
    const roofMat = new THREE.MeshStandardMaterial({
      color: style.roof, roughness: 0.55, metalness: 0.35,
    });
    const geos = [];
    const t = 0.28;
    const y = top.y1 + 0.25;
    geos.push(boxGeo(top.w + 0.6, 0.55, t, 0, y, top.d / 2 + 0.1));
    geos.push(boxGeo(top.w + 0.6, 0.55, t, 0, y, -top.d / 2 - 0.1));
    geos.push(boxGeo(t, 0.55, top.d + 0.6, top.w / 2 + 0.1, y, 0));
    geos.push(boxGeo(t, 0.55, top.d + 0.6, -top.w / 2 - 0.1, y, 0));

    if (!this.landmark && this.rng() > 0.42) {
      // pitched roof
      const cone = new THREE.ConeGeometry(Math.max(top.w, top.d) * 0.62, 3.0, 4);
      cone.rotateY(Math.PI / 4);
      cone.scale(1, 1, Math.max(0.55, top.d / top.w));
      cone.translate(0, top.y1 + 1.8, 0);
      geos.push(cone);
    } else {
      // rooftop machinery
      geos.push(boxGeo(2.2, 1.1, 1.7, top.w * 0.18, top.y1 + 0.9, 0));
      geos.push(boxGeo(1.2, 0.8, 1.2, -top.w * 0.22, top.y1 + 0.75, top.d * 0.12));
      const tank = new THREE.CylinderGeometry(0.75, 0.75, 1.5, 10);
      tank.translate(-top.w * 0.05, top.y1 + 1.1, -top.d * 0.22);
      geos.push(tank);
    }
    // antenna on towers
    if (this.tower || this.landmark) {
      const mast = new THREE.CylinderGeometry(0.06, 0.12, 6.5, 6);
      mast.translate(0, top.y1 + 3.7, 0);
      geos.push(mast);
      const tip = new THREE.OctahedronGeometry(0.28, 0);
      tip.translate(0, top.y1 + 7.1, 0);
      geos.push(tip);
    }
    const geo = merge(geos);
    const mesh = new THREE.Mesh(geo, roofMat);
    mesh.castShadow = mesh.receiveShadow = true;
    this.root.add(mesh);
  }

  buildDoor() {
    const dMat = new THREE.MeshStandardMaterial({
      color: 0x111a20, roughness: 0.3, metalness: 0.4,
      emissive: 0x2a1c10, emissiveIntensity: 0.7,
    });
    const door = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 3.1), dMat);
    door.position.set(0, 1.55, this.d / 2 + 0.16);
    this.root.add(door);
    const lintelMat = new THREE.MeshBasicMaterial({ color: 0xffcf8a, toneMapped: false });
    const lintel = new THREE.Mesh(new THREE.PlaneGeometry(2.7, 0.09), lintelMat);
    lintel.position.set(0, 3.25, this.d / 2 + 0.17);
    this.root.add(lintel);
  }

  buildBalconies(tiers, trimGeos, style) {
    // Kept for future detail passes; the current design uses cornices and
    // pilasters instead, so this method is intentionally unused.
  }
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

export { DEFS, CONCRETE_TEX, INTERIOR_TEX, roundedRectShape };
