import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { ConvexHull } from '../vendor/math/ConvexHull.js';
import { ArchBuilding, DEFS } from './buildings.js';
import { RubbleField } from './rubble.js';
import { materialOf } from './materials.js';
import { Crowd } from './people.js';
import { Traffic } from './traffic.js';
import { StreetProps } from './streetprops.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const EPS = 1e-4;

/* ====================================================================
   Cut-surface texture
   ==================================================================== */
const CUT_TEX = (() => {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#8f8a80';
  ctx.fillRect(0, 0, size, size);
  // exposed aggregate
  for (let i = 0; i < 5200; i++) {
    const v = 70 + Math.floor(Math.random() * 100);
    ctx.fillStyle = `rgba(${v},${v - 3},${v - 7},${0.12 + Math.random() * 0.4})`;
    const r = Math.random() < 0.08 ? 4 : 1 + Math.random() * 2.2;
    ctx.beginPath();
    ctx.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // formwork / floor slab bands
  for (let y = 0; y < size; y += 64) {
    ctx.fillStyle = 'rgba(34,30,26,0.2)';
    ctx.fillRect(0, y, size, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, y + 4, size, 2);
  }
  // cracks
  ctx.strokeStyle = 'rgba(38,33,28,0.46)';
  for (let i = 0; i < 14; i++) {
    let x = Math.random() * size, y = Math.random() * size;
    ctx.lineWidth = 1 + Math.random() * 1.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const segs = 3 + Math.floor(Math.random() * 6);
    for (let j = 0; j < segs; j++) {
      x += (Math.random() - 0.5) * 70;
      y += (Math.random() - 0.5) * 46;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // rusty rebar
  ctx.strokeStyle = 'rgba(118,74,42,0.58)';
  for (let i = 0; i < 9; i++) {
    ctx.lineWidth = 2 + Math.random() * 2;
    const x = Math.random() * size;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + (Math.random() - 0.5) * 30, size);
    ctx.stroke();
  }
  // damp stains
  for (let i = 0; i < 16; i++) {
    const g = ctx.createRadialGradient(
      Math.random() * size, Math.random() * size, 0,
      Math.random() * size, Math.random() * size, 30 + Math.random() * 80
    );
    g.addColorStop(0, 'rgba(42,38,30,0.12)');
    g.addColorStop(1, 'rgba(42,38,30,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
})();

/* ====================================================================
   City — a live tree of convex building fragments.

   Each fragment owns:
   - a convex point cloud in building-local coordinates
   - a list of half-space constraints  dot(n, p) >= d
   - a clipped clone of the architectural building
   - a rigid body (static if it still contains the base anchor)
   - one cap + glowing edge per cut plane

   Cutting a fragment does NOT require it to be a whole untouched building.
   Any static stump or falling slab can be cut again, indefinitely.
   ==================================================================== */
export class City {
  constructor(scene, fx, audio, physics, callbacks = {}) {
    this.scene = scene;
    this.fx = fx;
    this.audio = audio;
    this.physics = physics;
    this.onCut = callbacks.onCut || (() => {});
    this.onFragment = callbacks.onFragment || (() => {});

    this.buildings = DEFS.map((d) => new ArchBuilding(d));
    this.fragments = [];
    this.cutGlows = [];
    this.nextFragmentId = 1;
    this.cutCount = 0;
    this.buildingsHit = new Set();
    this.cutBuildingIds = new Set();
    try {
      this.totalBuildingCuts = Math.max(0, Number(localStorage.getItem('arcane-buildings-cut') || 0) || 0);
    } catch {
      this.totalBuildingCuts = 0;
    }
    this.pendingCuts = [];
    this.frustum = new THREE.Frustum();
    this._projScreen = new THREE.Matrix4();
    this.time = 0;
    this.bodyFragments = new Map();
    this.shatterQueue = new Set();
    this.disassemblyPieces = new Set();
    this.pendingCuts = [];
    this.pendingBursts = [];
    this.burstBudget = Infinity;
    this.proxyCuts = 0;
    this.rubble = new RubbleField(scene);
    this.crowd = new Crowd(scene, fx, audio, 14);
    this.traffic = new Traffic(scene, fx, audio, 30);
    this.street = new StreetProps(scene, fx, audio, 22);

    for (const b of this.buildings) {
      this.scene.add(b.root);
      b.root.visible = true;
      b.fragments = [];
      b.cut = false;
      b.everCut = false;
      this.spawnInitialFragment(b);
      if (b.school) this.buildSchoolYard(b);
    }
    this.buildContactShadows();
  }

  buildSchoolYard(b) {
    const g = new THREE.Group();
    const field = new THREE.Mesh(
      new THREE.PlaneGeometry(b.w * 1.55, b.d * 1.55),
      new THREE.MeshStandardMaterial({ color: 0x3c5543, roughness: 1 })
    );
    field.rotation.x = -Math.PI / 2;
    field.position.set(b.cx, b.baseY + 0.04, b.cz);
    g.add(field);
    const track = new THREE.Mesh(
      new THREE.RingGeometry(b.w * 0.68, b.w * 0.8, 36),
      new THREE.MeshBasicMaterial({ color: 0x9a5a44, side: THREE.DoubleSide })
    );
    track.rotation.x = -Math.PI / 2;
    track.position.set(b.cx, b.baseY + 0.052, b.cz);
    g.add(track);
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#e7dfcf'; ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#26323a';
    ctx.font = 'bold 54px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(b.name || '市立小學', 256, 64);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(8, 2),
      new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide })
    );
    sign.position.set(b.cx, b.baseY + 3.2, b.cz + b.d * 0.62);
    g.add(sign);
    this.scene.add(g);
    b.schoolYard = g;
  }

  buildContactShadows() {
    const size = 128;
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size * 0.5);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(0.55, 'rgba(0,0,0,0.32)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({
      map: tex, transparent: true, depthWrite: false, opacity: 0.7,
      color: 0x000000, toneMapped: false,
    });
    const geo = new THREE.PlaneGeometry(1, 1);
    const mesh = new THREE.InstancedMesh(geo, mat, 1500);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const m = new THREE.Matrix4();
    this.buildings.forEach((b, i) => {
      m.compose(
        new THREE.Vector3(b.cx, b.baseY + 0.052, b.cz),
        q,
        new THREE.Vector3(b.w * 1.35, b.d * 1.35, 1)
      );
      mesh.setMatrixAt(i, m);
    });
    mesh.count = this.buildings.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 0;
    this.scene.add(mesh);
    this.contactShadows = mesh;
  }

  refreshContactShadows() {
    const mesh = this.contactShadows;
    if (!mesh) return;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
    const m = new THREE.Matrix4();
    this.buildings.forEach((b, i) => {
      m.compose(
        new THREE.Vector3(b.cx, b.baseY + 0.052, b.cz),
        q,
        new THREE.Vector3(b.w * 1.35, b.d * 1.35, 1)
      );
      if (i < mesh.instanceMatrix.count) mesh.setMatrixAt(i, m);
    });
    mesh.count = Math.min(this.buildings.length, mesh.instanceMatrix.count);
    mesh.instanceMatrix.needsUpdate = true;
  }

  addBuilding(def) {
    const b = new ArchBuilding(def);
    if (def.baseY !== undefined) {
      b.baseY = def.baseY;
      b.root.position.y = def.baseY;
    }
    b.fragments = [];
    b.everCut = false;
    this.scene.add(b.root);
    this.buildings.push(b);
    this.spawnInitialFragment(b);
    if (b.school) this.buildSchoolYard(b);
    this.refreshContactShadows();
    return b;
  }

  removeBuilding(b) {
    for (const f of [...b.fragments]) this.destroyFragment(f, true);
    this.scene.remove(b.root);
    const i = this.buildings.indexOf(b);
    if (i >= 0) this.buildings.splice(i, 1);
    this.refreshContactShadows();
  }

  /* ------------------------------------------------------------------ */
  /* Initial whole-building fragments                                    */
  /* ------------------------------------------------------------------ */
  spawnInitialFragment(b) {
    const points = b.hullPoints.map((p) => p.clone());
    const hull = makeHull(points);
    const box = boxOf(points);
    const size = box.getSize(new THREE.Vector3());
    const centerLocal = box.getCenter(new THREE.Vector3());
    const centerWorld = centerLocal.clone().add(b.root.position);
    const body = this.physics.addStaticBox(centerWorld, size.clone().multiplyScalar(0.5));
    const f = {
      id: this.nextFragmentId++,
      building: b,
      points,
      hull,
      planes: [],
      localPlanes: [],
      worldPlanes: [],
      materials: [],
      caps: [],
      capMat: null,
      group: b.root,
      content: b.root,
      original: true,
      dynamic: false,
      anchored: true,
      body,
      localAABB: box,
      worldAABB: box.clone().translate(b.root.position),
      sharpness: 0.5,
      dead: false,
    };
    b.fragments.push(f);
    b.root.visible = true;
    b.cut = false;
    this.fragments.push(f);
    return f;
  }

  recordBuildingCut(id) {
    if (this.cutBuildingIds.has(id)) return;
    this.cutBuildingIds.add(id);
    this.totalBuildingCuts++;
    try { localStorage.setItem('arcane-buildings-cut', String(this.totalBuildingCuts)); } catch { /* ignore */ }
  }

  beginCutBatch(budget = 8) {
    this.burstBudget = budget;
  }

  takeBurst() {
    if (this.burstBudget <= 0) return false;
    this.burstBudget--;
    return true;
  }

  registerExternalCuts(hits) {
    if (!hits?.length) return;
    this.proxyCuts += hits.length;
    this.cutCount += hits.length;
    for (const h of hits) this.recordBuildingCut(`proxy:${h.id}`);
  }

  stats() {
    let dynamic = 0;
    for (const f of this.fragments) if (f.dynamic) dynamic++;
    return {
      total: this.buildings.length,
      cuts: this.cutCount,
      fragments: this.fragments.length,
      pieces: dynamic,
      buildingsHit: this.buildingsHit.size,
      percent: this.buildings.length ? this.buildingsHit.size / this.buildings.length : 0,
      destroyed: this.cutCount,
      damaged: this.buildingsHit.size,
      razed: this.cutCount,
      buildings: this.buildings.length,
      peopleCut: this.crowd?.peopleCut || 0,
      totalBuildingsCut: this.totalBuildingCuts,
      proxyCuts: this.proxyCuts,
    };
  }

  /* ------------------------------------------------------------------ */
  /* Queries                                                            */
  /* ------------------------------------------------------------------ */
  raycastAABB(origin, dir, range) {
    let best = null;
    for (const f of this.fragments) {
      if (f.dead) continue;
      const t = rayBox(origin, dir, f.worldAABB, range);
      if (t !== null && (!best || t < best.t)) {
        best = { t, point: origin.clone().addScaledVector(dir, t), fragment: f, building: f.building };
      }
    }
    return best;
  }

  setSurfaceVisible(visible) {
    this.surfaceVisible = visible;
    for (const b of this.buildings) {
      if (!b.root) continue;
      b.root.visible = visible && !b.cut;
    }
    for (const f of this.fragments) {
      if (!f.original && f.group) f.group.visible = visible;
    }
    for (const sys of [this.crowd, this.traffic, this.street]) {
      if (!sys) continue;
      for (const key of ['mesh', 'group', 'root']) {
        if (sys[key]) sys[key].visible = visible;
      }
      for (const key of ['people', 'halves', 'cars', 'items']) {
        if (!Array.isArray(sys[key])) continue;
        for (const item of sys[key]) {
          const obj = item?.mesh || item;
          if (obj && obj.visible !== undefined) obj.visible = visible;
        }
      }
    }
  }

  collidesAt(x, z, feetY, headY, radius = 0.36) {
    for (const f of this.fragments) {
      if (f.dead || f.dynamic) continue;
      const box = f.worldAABB;
      if (!box) continue;
      if (x < box.min.x - radius || x > box.max.x + radius) continue;
      if (z < box.min.z - radius || z > box.max.z + radius) continue;
      if (headY < box.min.y || feetY > box.max.y) continue;
      return true;
    }
    return false;
  }

  /* ------------------------------------------------------------------ */
  /* Cut every fragment crossed by the blade plane                      */
  /* ------------------------------------------------------------------ */
  cutWithPlane({
    normal, point, reach, camera, sharpness = 0.5, dir = null,
    center = null, radius = null, maxFragments = 99,
    arrivalSpeed = 0, onArrive = null, corridor = null, deferBurst = false,
  }) {
    const n = normal.clone().normalize();
    const d = n.dot(point);
    camera.updateMatrixWorld();
    this._projScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this._projScreen);

    const candidates = [];
    for (const f of this.fragments) {
      if (f.dead) continue;
      if (!planeCrossesBox(f.worldAABB, n, d, 0.12)) continue;
      if (f.worldAABB.distanceToPoint(camera.position) > reach) continue;
      if (!this.frustum.intersectsBox(f.worldAABB)) continue;
      if (center && radius !== null && f.worldAABB.distanceToPoint(center) > radius) continue;
      if (corridor) {
        const c = f.worldAABB.getCenter(new THREE.Vector3());
        const to = c.clone().sub(corridor.origin);
        const along = to.dot(corridor.dir);
        if (along < -2 || along > corridor.length) continue;
        const perp = to.addScaledVector(corridor.dir, -along).length();
        if (perp > corridor.width) continue;
      }
      candidates.push({ f, distance: f.worldAABB.distanceToPoint(camera.position) });
    }
    candidates.sort((a, b) => a.distance - b.distance);

    const result = {
      cuts: 0,
      pieces: 0,
      fragments: [],
      buildings: new Set(),
      impact: point.clone(),
      centers: [],
      firstCenters: [],
      firstCuts: new Set(),
      visualBursts: 0,
      material: 'concrete',
      peopleCuts: 0,
      carsCuts: 0,
      firstCuts: new Set(),
    };

    if (arrivalSpeed > 0) {
      let maxDelay = 0;
      for (const c of candidates) {
        if (result.cuts >= maxFragments) break;
        const dist = c.f.worldAABB.distanceToPoint(camera.position);
        const delay = Math.max(0, (dist - 2) / arrivalSpeed);
        maxDelay = Math.max(maxDelay, delay);
        this.pendingCuts.push({
          at: this.time + delay,
          f: c.f,
          n: n.clone(),
          d,
          point: point.clone(),
          sharpness,
          dir: (dir || new THREE.Vector3(0, 0, -1)).clone(),
          onArrive,
          deferBurst,
        });
        result.cuts++;
        result.buildings.add(c.f.building);
        result.material = c.f.building.material || 'concrete';
      }
      const people = this.crowd?.cut(n, d, camera, reach, center, radius, sharpness);
      if (people?.cuts) {
        result.cuts += people.cuts;
        result.peopleCuts += people.cuts;
        if (people.center) result.impact.lerp(people.center, 0.45);
        this.cutCount += people.cuts;
        this.crowd.alarm(result.impact, 46);
      }
      const cars = this.traffic?.cut(n, d, camera, reach, center, radius, sharpness);
      if (cars?.cuts) {
        result.cuts += cars.cuts;
        result.carsCuts = (result.carsCuts || 0) + cars.cuts;
        if (cars.center) result.impact.lerp(cars.center, 0.45);
        this.cutCount += cars.cuts;
      }
      const props = this.street?.cut(n, d, camera, reach, center, radius, sharpness);
      if (props?.cuts) {
        result.cuts += props.cuts;
        this.cutCount += props.cuts;
      }
      result.delayed = true;
      result.arrivalSpeed = arrivalSpeed;
      result.flightTime = maxDelay;
      return result;
    }

    const snapshot = candidates.map((c) => c.f);
    for (const f of snapshot) {
      if (result.cuts >= maxFragments) break;
      const split = this.sliceFragment(f, n, d, point, sharpness, dir || new THREE.Vector3(0, 0, -1));
      if (!split) continue;
      result.cuts++;
      result.pieces++;
      result.buildings.add(f.building);
      const firstCut = !f.building.everCut;
      let showBurst = false;
      if (firstCut) {
        f.building.everCut = true;
        result.firstCuts.add(f.building);
        showBurst = this.takeBurst();
        if (showBurst) result.visualBursts++;
        if (split.center) result.firstCenters.push(split.center);
      }
      result.fragments.push(split.a, split.b);
      const md = materialOf(f.building.material);
      result.material = f.building.material || 'concrete';
      if (split.center) {
        result.centers.push(split.center);
        result.impact.lerp(split.center, 0.35);
        if (firstCut && showBurst) {
          const edge = split.edgePoints || [];
          const step = Math.max(1, Math.floor(edge.length / 4));
          for (let i = 0; i < edge.length; i += step) {
            this.fx.dust(edge[i], md.dust, 6, 1.6, { scale: 1.7 * md.scale, alpha: 1.1 });
            this.fx.sparks(edge[i], md.spark, 3, 4);
          }
          this.fx.dust(split.center, md.dust, 12, 3.2, { scale: 2.2, alpha: 1.15 });
          this.fx.sparks(split.center, md.spark, 8, 6);
        }
      }
    }

    const people = this.crowd?.cut(n, d, camera, reach, center, radius, sharpness);
    if (people?.cuts) {
      result.cuts += people.cuts;
      result.peopleCuts += people.cuts;
      if (people.center) result.impact.lerp(people.center, 0.45);
      this.cutCount += people.cuts;
      this.crowd.alarm(result.impact, 46);
    }
    const cars = this.traffic?.cut(n, d, camera, reach, center, radius, sharpness);
    if (cars?.cuts) {
      result.cuts += cars.cuts;
      result.carsCuts = (result.carsCuts || 0) + cars.cuts;
      if (cars.center) result.impact.lerp(cars.center, 0.45);
      this.cutCount += cars.cuts;
    }
    const props = this.street?.cut(n, d, camera, reach, center, radius, sharpness);
    if (props?.cuts) {
      result.cuts += props.cuts;
      this.cutCount += props.cuts;
    }

    if (result.cuts > 0) {
      const md = materialOf(result.material);
      this.audio?.cut?.(sharpness, result.buildings.size, result.material);
      if (result.visualBursts > 0) {
        this.audio?.boom?.();
        this.audio?.rumble?.();
        this.fx.dust(result.impact, md.dust, 20, 4.6, { scale: 2.5 * md.scale, alpha: 1.2 });
        this.fx.sparks(result.impact, md.spark, 18 + Math.floor(sharpness * 14), 8);
        this.audio?.impact?.(0.28);
      }
      for (const b of result.buildings) {
        this.buildingsHit.add(b.id);
        this.recordBuildingCut(b.id);
        this.onCut(b);
      }
    }
    return result;
  }

  /* ------------------------------------------------------------------ */
  /* Split one fragment into two children                               */
  /* ------------------------------------------------------------------ */
  sliceFragment(parent, nWorld, dWorld, worldPoint, sharpness, dir, internal = false) {
    const inv = parent.content.matrixWorld.clone().invert();
    const lp = new THREE.Plane(nWorld.clone(), -dWorld).applyMatrix4(inv);
    const nl = lp.normal.clone().normalize();
    const dl = -lp.constant;

    const split = splitConvex(parent.points, nl, dl, parent.hull);
    if (!split) return null;
    const cutPoly = planeHullPolygon(parent.points, nl, dl, parent.hull);
    const edgePoints = cutPoly
      ? cutPoly.map((p) => parent.content.localToWorld(p.clone()))
      : [];

    const base = new THREE.Vector3(0, 0.12, 0);

    let posAnchor = false;
    let negAnchor = false;
    if (parent.anchored) {
      posAnchor = containsPoint(split.pos, [...parent.planes, { n: nl, d: dl }], base);
      negAnchor = containsPoint(split.neg, [...parent.planes, { n: nl.clone().negate(), d: -dl }], base);
      if (posAnchor === negAnchor) {
        const pd = distanceToPoints(split.pos, base);
        const nd = distanceToPoints(split.neg, base);
        posAnchor = pd <= nd;
        negAnchor = !posAnchor;
      }
    }

    const pWorld = new THREE.Vector3();
    const qParent = new THREE.Quaternion();
    const sParent = new THREE.Vector3();
    parent.content.matrixWorld.decompose(pWorld, qParent, sParent);

    const posPlanes = [...parent.planes, { n: nl, d: dl }];
    const negPlanes = [...parent.planes, { n: nl.clone().negate(), d: -dl }];

    const other = this.makeChild(parent, split.pos, posPlanes, {
      anchored: posAnchor,
      outward: nWorld.clone().negate(),
      cutNormal: nWorld.clone(),
      sharpness,
      dir,
      qParent,
    });
    const second = this.makeChild(parent, split.neg, negPlanes, {
      anchored: negAnchor,
      outward: nWorld,
      cutNormal: nWorld.clone(),
      sharpness,
      dir,
      qParent,
    });
    if (!other || !second) {
      if (other) this.destroyFragment(other, true);
      if (second) this.destroyFragment(second, true);
      return null;
    }

    this.destroyFragment(parent, true);
    other.building.fragments.push(other);
    second.building.fragments.push(second);
    this.fragments.push(other, second);
    if (!internal) {
      this.cutCount++;
      other.building.cut = true;
    }

    const center = other.centerWorld.clone().add(second.centerWorld).multiplyScalar(0.5);
    return { a: other, b: second, center, edgePoints };
  }

  makeChild(parent, points, planes, opts) {
    if (!points || points.length < 4) return null;
    const box = boxOf(points);
    const size = box.getSize(new THREE.Vector3());
    if (size.x < 0.08 || size.y < 0.08 || size.z < 0.08) return null;
    const hull = makeHull(points);
    if (!hull) return null;

    const centroid = centroidOf(points);
    const qParent = opts.qParent || new THREE.Quaternion();
    let sep = new THREE.Vector3();
    if (!opts.anchored) {
      // A hairline kerf: separate the falling side immediately so the cut
      // reads even in a single frame.
      sep.y = 0.09;
      if (opts.outward) sep.addScaledVector(opts.outward, 0.05);
    }
    const centerWorld = parent.content.localToWorld(centroid.clone()).add(sep);

    const group = new THREE.Group();
    group.position.copy(centerWorld);
    group.quaternion.copy(qParent);
    const content = cloneBuildingContent(parent.building, centroid.clone().negate());
    group.add(content.root);
    this.scene.add(group);
    group.updateMatrixWorld(true);

    const activePlanes = prunePlanes(points, planes);
    const localPlanes = activePlanes.map((p) => new THREE.Plane(p.n.clone(), -p.d));
    const worldPlanes = activePlanes.map(() => new THREE.Plane());
    const materials = content.materials;
    for (const m of materials) {
      m.clippingPlanes = worldPlanes;
      m.clipShadows = true;
      m.needsUpdate = true;
    }

    const capMat = null;

    const f = {
      id: this.nextFragmentId++,
      building: parent.building,
      points,
      hull,
      planes: activePlanes,
      localPlanes,
      worldPlanes,
      materials,
      caps: [],
      capMat,
      group,
      content: content.root,
      original: false,
      dynamic: !opts.anchored,
      anchored: opts.anchored,
      body: null,
      localAABB: box,
      worldAABB: new THREE.Box3(),
      centerWorld,
      sharpness: opts.sharpness,
      dead: false,
      shattered: false,
      born: this.time,
    };

    this.updateFragmentPlanes(f);
    this.rebuildCaps(f, opts.sharpness);
    this.updateFragmentBox(f);

    const vol = Math.max(0.5, size.x * size.y * size.z);
    const safeBox = safeBoxForPlane(box, planes[planes.length - 1]);
    const safeCenterLocal = safeBox.getCenter(new THREE.Vector3());
    const safeSize = safeBox.getSize(new THREE.Vector3());
    const safeHalf = safeSize.multiplyScalar(0.5);
    const safeOffset = safeCenterLocal.clone().sub(centroid);

    if (f.dynamic) {
      let vx = 0, vy = 0, vz = 0, avx = 0, avy = 0, avz = 0;
      const pBody = parent.body;
      if (pBody) {
        vx = pBody.velocity.x;
        vy = pBody.velocity.y;
        vz = pBody.velocity.z;
        avx = pBody.angularVelocity.x;
        avy = pBody.angularVelocity.y;
        avz = pBody.angularVelocity.z;
      }
      const outward = opts.outward || new THREE.Vector3(0, 1, 0);
      const dirH = opts.dir ? opts.dir.clone() : new THREE.Vector3(0, 0, -1);
      dirH.y = 0;
      if (dirH.lengthSq() < 0.01) dirH.set(0, 0, -1);
      dirH.normalize();
      const cutN = (opts.cutNormal || new THREE.Vector3(0, 1, 0)).clone().normalize();
      const gravityDir = new THREE.Vector3(0, -1, 0);
      const slide = gravityDir.clone().addScaledVector(cutN, -gravityDir.dot(cutN));
      const lateral = new THREE.Vector3(slide.x, 0, slide.z);
      if (lateral.lengthSq() < 0.03) lateral.copy(outward).setY(0);
      if (lateral.lengthSq() < 0.01) lateral.copy(dirH).setY(0);
      if (lateral.lengthSq() < 0.01) lateral.set(0, 0, -1);
      lateral.normalize();
      const outwardH = outward.clone().setY(0);
      if (outwardH.lengthSq() > 0.01) outwardH.normalize(); else outwardH.set(0, 0, 0);
      const speed = parent.dynamic ? 0.7 : 1.8 + opts.sharpness * 1.2;
      vx += lateral.x * speed + outwardH.x * 0.5;
      vz += lateral.z * speed + outwardH.z * 0.5;
      vy += Math.min(0, slide.y) * 0.3;
      // Heavy pieces lean in the slide direction and slowly tip over.
      avx += -lateral.z * 0.5 + (Math.random() - 0.5) * 0.08;
      avy += (Math.random() - 0.5) * 0.1;
      avz += lateral.x * 0.5 + (Math.random() - 0.5) * 0.08;

      f.body = this.physics.addPieceBox(centerWorld, safeHalf, clamp(vol * 42, 220, 60000), {
        vx, vy, vz, avx, avy, avz,
        quaternion: qParent,
        shapeOffset: safeOffset,
      });
    } else {
      f.body = this.physics.addStaticBox(centerWorld, safeHalf, qParent, safeOffset);
    }
    if (f.body) this.bodyFragments.set(f.body, f);

    this.onFragment?.(f, parent);
    return f;
  }
  rebuildCaps(f, sharpness) {
    if (!f.capMat) {
      const md = materialOf(f.building.material);
      const glass = f.building.material === 'glass';
      const metal = f.building.material === 'metal';
      const capColor = new THREE.Color(md.cap).lerp(new THREE.Color(0xffffff), 0.58);
      f.capMat = new THREE.MeshStandardMaterial({
        map: CUT_TEX,
        color: capColor,
        roughness: glass ? 0.42 : 0.94,
        metalness: metal ? 0.42 : 0.02,
        bumpMap: CUT_TEX,
        bumpScale: 0.055,
        emissive: md.cap,
        emissiveIntensity: 0.16,
        side: THREE.DoubleSide,
        transparent: glass,
        opacity: glass ? 0.78 : 1,
      });
      f.capDark = new THREE.Color(md.cap).multiplyScalar(0.52);
      f.capMetal = metal ? 0.38 : 0.02;
    }
    const capGeos = [];
    const edgeGeos = [];
    for (const plane of f.planes) {
      const poly = planeHullPolygon(f.points, plane.n, plane.d, f.hull);
      if (!poly || poly.length < 3) continue;
      const delta = plane.n.clone().multiplyScalar(-0.006);
      const pts = poly.map((p) => p.clone().add(delta));
      capGeos.push(makePolygonGeometry(pts, plane.n));
      const edge = new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(pts.concat([pts[0]]), true), 28, 0.045, 4, true
      );
      if (edge.index) edgeGeos.push(edge.toNonIndexed());
      else edgeGeos.push(edge);
      if (edge.index) edge.dispose();
    }
    if (!capGeos.length) return;

    const capGeo = mergeGeometries(capGeos, false);
    for (const g of capGeos) g.dispose();
    const edgeGeo = mergeGeometries(edgeGeos, false);
    for (const g of edgeGeos) g.dispose();
    if (!capGeo || !edgeGeo) {
      capGeo?.dispose();
      edgeGeo?.dispose();
      return;
    }

    const mesh = new THREE.Mesh(capGeo, f.capMat);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    f.content.add(mesh);

    const edgeMat = new THREE.MeshStandardMaterial({
      color: f.capDark, roughness: 0.96, metalness: f.capMetal,
    });
    const edgeMesh = new THREE.Mesh(edgeGeo, edgeMat);
    edgeMesh.castShadow = false;
    edgeMesh.receiveShadow = true;
    f.content.add(edgeMesh);
    f.caps.push({ mesh, geo: capGeo, edge: edgeMesh, edgeGeo, edgeMat });
  }

  updateFragmentPlanes(f) {
    if (!f.worldPlanes.length) return;
    f.content.updateMatrixWorld(true);
    for (let i = 0; i < f.localPlanes.length; i++) {
      f.worldPlanes[i].copy(f.localPlanes[i]).applyMatrix4(f.content.matrixWorld);
    }
    for (const m of f.materials) m.clippingPlanes = f.worldPlanes;
  }

  updateFragmentBox(f) {
    f.content.updateMatrixWorld(true);
    const box = new THREE.Box3();
    for (const p of f.points) box.expandByPoint(f.content.localToWorld(p.clone()));
    f.worldAABB.copy(box);
  }

  /* ------------------------------------------------------------------ */
  /* Destruction / cleanup                                              */
  /* ------------------------------------------------------------------ */
  destroyFragment(f, removeVisual = true) {
    if (!f || f.dead) return;
    f.dead = true;
    this.disassemblyPieces.delete(f);
    if (f.body) {
      this.bodyFragments.delete(f.body);
      this.physics.remove(f.body);
    }
    for (const cap of f.caps) {
      if (cap.edge) cap.edge.parent?.remove(cap.edge);
      if (cap.mesh) cap.mesh.parent?.remove(cap.mesh);
      cap.geo.dispose();
      cap.edgeGeo.dispose();
      cap.edgeMat.dispose();
    }
    f.caps = [];
    if (f.capMat) f.capMat.dispose();
    if (removeVisual) {
      if (f.original) {
        f.building.root.visible = false;
      } else {
        this.scene.remove(f.group);
        disposeContent(f.content);
      }
    }
    const i = this.fragments.indexOf(f);
    if (i >= 0) this.fragments.splice(i, 1);
    const bi = f.building.fragments.indexOf(f);
    if (bi >= 0) f.building.fragments.splice(bi, 1);
  }

  /* ------------------------------------------------------------------ */
  /* Impact → rubble                                                    */
  /* ------------------------------------------------------------------ */
  handleBodyImpact(body, intensity) {
    const f = this.bodyFragments.get(body);
    if (!f || f.dead || !f.dynamic || f.shattered || f.disassembling || f.noShatter) return;
    if (intensity < 2.0) return;
    if (this.time - f.born < 0.35) return;
    const minY = f.worldAABB?.min.y ?? body.position.y;
    if (minY > 2.8) return;
    this.shatterQueue.add(f);
  }

  shatterFragment(f) {
    if (!f || f.dead || f.shattered || f.disassembling) return;
    f.shattered = true;
    f.disassembling = true;
    this.shatterQueue.delete(f);
    const box = f.worldAABB.clone();
    const center = box.getCenter(new THREE.Vector3());

    const pieces = this.cutIntoShatters(f);
    const md = materialOf(f.building.material);
    this.fx.dust(center, md.dust, 22, 4.8, { scale: 2.6 * md.scale, alpha: 1.3 });
    this.fx.sparks(center, md.spark, 20, 8);
    this.fx.flash(center, md.spark, 5, 0.22);
    this.fx.flashLight(center, md.spark, 35, 0.28);
    this.fx.shockwave(center, new THREE.Vector3(0, 1, 0), md.spark, 7, 0.5, 0.5);
    this.fx.shake.add(0.26);
    this.audio?.boom?.();
    this.audio?.chunkImpact?.(1);

    if (pieces.length < 2) {
      this.finishRubble(f);
      return;
    }

    for (const p of pieces) {
      if (!p || p.dead) continue;
      p.disassembling = true;
      p.shattered = true;
      p.noShatter = true;
      p.ruinAt = this.time + 1.15 + Math.random() * 0.35;
      p.dustAt = this.time;
      this.disassemblyPieces.add(p);
      if (p.body) {
        // The transient shards should fall apart, not explode off one another.
        p.body.collisionFilterGroup = 2;
        p.body.collisionFilterMask = ~2;
        let dx = p.body.position.x - center.x;
        let dy = (p.body.position.y - center.y) * 0.2;
        let dz = p.body.position.z - center.z;
        let len = Math.hypot(dx, dy, dz);
        if (len < 0.01) {
          dx = Math.random() - 0.5;
          dy = 0;
          dz = Math.random() - 0.5;
          len = Math.hypot(dx, dy, dz);
        }
        dx /= len; dy /= len; dz /= len;
        p.body.velocity.x += dx * 0.9;
        p.body.velocity.z += dz * 0.9;
        p.body.velocity.y += Math.max(0, dy) * 0.9 + 0.15;
        p.body.angularVelocity.x += (Math.random() - 0.5) * 0.5;
        p.body.angularVelocity.z += (Math.random() - 0.5) * 0.5;
      }
    }
  }

  /** Split a falling slab into 4 smaller chunks so it visibly comes apart. */
  cutIntoShatters(f) {
    let pieces = [f];
    const center = f.centerWorld.clone();
    const planes = [
      {
        n: new THREE.Vector3(Math.cos(Math.random() * Math.PI), THREE.MathUtils.randFloat(-0.18, 0.18), Math.sin(Math.random() * Math.PI)).normalize(),
        p: center.clone(),
      },
      {
        n: new THREE.Vector3(THREE.MathUtils.randFloat(-0.25, 0.25), 1, THREE.MathUtils.randFloat(-0.25, 0.25)).normalize(),
        p: center.clone().add(new THREE.Vector3(0, THREE.MathUtils.randFloat(-1.6, 1.6), 0)),
      },
    ];
    for (const plane of planes) {
      const next = [];
      for (const piece of pieces) {
        if (!piece || piece.dead) continue;
        const d = plane.n.dot(plane.p);
        const split = this.sliceFragment(piece, plane.n, d, plane.p, 0.62, new THREE.Vector3(1, 0, 0), true);
        if (split) next.push(split.a, split.b);
        else if (!piece.dead) next.push(piece);
      }
      pieces = next;
      if (!pieces.length) break;
    }
    return pieces.filter((p) => p && !p.dead);
  }

  finishRubble(f) {
    if (!f || f.dead) return;
    this.disassemblyPieces.delete(f);
    const box = f.worldAABB.clone();
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const md = materialOf(f.building.material);
    const count = Math.min(10, Math.max(3, Math.floor(md.chunks * 0.8) + Math.floor((size.x * size.z) / 28)));
    const b = f.building;
    const side = Math.random() * Math.PI * 2;
    const pileCenter = new THREE.Vector3(
      b.cx + Math.cos(side) * b.w * 0.62,
      0.55,
      b.cz + Math.sin(side) * b.d * 0.62
    );
    this.rubble.spawn(pileCenter, new THREE.Vector3(1.7, 0.5, 1.7), count, md.rubble, md.scale);
    this.fx.dust(center, md.dust, 12, 3.4, { scale: 2.1 * md.scale, alpha: 1.2 });
    this.fx.sparks(center, md.spark, 10, 7);
    this.destroyFragment(f, true);
  }

  executePendingCut(pc) {
    const f = pc.f;
    if (!f || f.dead) return;
    const split = this.sliceFragment(f, pc.n, pc.d, pc.point, pc.sharpness, pc.dir);
    if (!split) return;
    const md = materialOf(f.building.material);
    this.buildingsHit.add(f.building.id);
    this.recordBuildingCut(f.building.id);
    const firstCut = !f.building.everCut;
    let showBurst = false;
    if (firstCut) {
      f.building.everCut = true;
      showBurst = this.takeBurst();
    }
    f.building.cut = true;
    if (split.center && showBurst) {
      const edge = split.edgePoints || [];
      const burst = () => {
        const step = Math.max(1, Math.floor(edge.length / 4));
        for (let i = 0; i < edge.length; i += step) {
          this.fx.dust(edge[i], md.dust, 6, 1.6, { scale: 1.7 * md.scale, alpha: 1.1 });
          this.fx.sparks(edge[i], md.spark, 3, 4);
        }
        this.fx.dust(split.center, md.dust, 12, 3.2, { scale: 2.2, alpha: 1.15 });
        this.fx.sparks(split.center, md.spark, 8, 6);
      };
      if (pc.deferBurst) this.pendingBursts.push({ at: this.time + 0.14, fn: burst });
      else burst();
    }
    this.audio?.cut?.(pc.sharpness, 1, f.building.material);
    this.onCut(f.building);
    pc.onArrive?.({
      center: split.center,
      edgePoints: split.edgePoints,
      building: f.building,
      firstCut,
      burst: showBurst,
      material: md,
    });
  }

  /* ------------------------------------------------------------------ */
  update(dt, playerPos = null) {
    this.time += dt;
    this.crowd.update(dt, playerPos || new THREE.Vector3(0, 0, 64));
    this.traffic.update(dt, playerPos || new THREE.Vector3(0, 0, 64));
    this.street.update(dt, playerPos || new THREE.Vector3(0, 0, 64));
    for (let i = this.pendingCuts.length - 1; i >= 0; i--) {
      if (this.time >= this.pendingCuts[i].at) {
        const pc = this.pendingCuts.splice(i, 1)[0];
        this.executePendingCut(pc);
      }
    }
    for (let i = this.pendingBursts.length - 1; i >= 0; i--) {
      if (this.time >= this.pendingBursts[i].at) {
        const b = this.pendingBursts.splice(i, 1)[0];
        b.fn();
      }
    }
    let hasDynamic = false;
    for (const f of this.fragments) if (f.dynamic && !f.dead) { hasDynamic = true; break; }
    if (hasDynamic) this.physics.step(dt);

    for (const f of this.fragments) {
      if (!f.dynamic || !f.body || f.dead) continue;
      const v = f.body.velocity;
      if (v.y > 1.2) v.y = 1.2;
      const hs = Math.hypot(v.x, v.z);
      if (hs > 3.2) {
        v.x *= 3.2 / hs;
        v.z *= 3.2 / hs;
      }
      const av = f.body.angularVelocity;
      const as = Math.hypot(av.x, av.y, av.z);
      if (as > 0.9) {
        av.x *= 0.9 / as;
        av.y *= 0.9 / as;
        av.z *= 0.9 / as;
      }
      const p = f.body.position;
      const q = f.body.quaternion;
      f.group.position.set(p.x, p.y, p.z);
      f.group.quaternion.set(q.x, q.y, q.z, q.w);
      f.group.updateMatrixWorld(true);
      this.updateFragmentPlanes(f);
      this.updateFragmentBox(f);
      f.centerWorld.set(p.x, p.y, p.z);
      if (!f.shattered && this.time - f.born > 5.5) {
        this.shatterQueue.add(f);
      } else if (!f.shattered && this.time - f.born > 0.8 && f.worldAABB.min.y < 0.75) {
        this.shatterQueue.add(f);
      } else if (!f.shattered && this.time - f.born > 3 && f.body.sleepState === 2) {
        this.shatterQueue.add(f);
      }
    }
    for (const f of [...this.shatterQueue]) this.shatterFragment(f);
    for (const f of [...this.disassemblyPieces]) {
      if (f.dead) {
        this.disassemblyPieces.delete(f);
        continue;
      }
      if (this.time >= f.ruinAt) {
        this.finishRubble(f);
      } else if (this.time - f.dustAt > 0.2) {
        f.dustAt = this.time;
        this.fx.dust(f.centerWorld, 0xb7a58c, 4, 1.5, { scale: 1.5, alpha: 0.9 });
        this.fx.sparks(f.centerWorld, 0xffc48e, 2, 3);
      }
    }
    this.rubble.update(dt);
    for (let i = this.cutGlows.length - 1; i >= 0; i--) {
      const g = this.cutGlows[i];
      g.life -= dt;
      g.mat.opacity = Math.max(0, g.life / g.max) * 0.95;
      if (g.life <= 0) this.cutGlows.splice(i, 1);
    }
  }

  /* ------------------------------------------------------------------ */
  reset() {
    for (const f of [...this.fragments]) {
      if (f.original) {
        this.physics.remove(f.body);
        f.building.root.visible = true;
      } else {
        this.destroyFragment(f, true);
      }
    }
    for (const b of this.buildings) {
      b.fragments = [];
      b.root.visible = true;
      b.cut = false;
      b.everCut = false;
    }
    this.fragments = [];
    this.cutGlows = [];
    this.cutCount = 0;
    this.buildingsHit.clear();
    this.bodyFragments.clear();
    this.shatterQueue.clear();
    this.disassemblyPieces.clear();
    this.pendingCuts = [];
    this.pendingBursts = [];
    this.rubble.clear();
    this.crowd.reset();
    this.traffic.reset();
    this.street.reset();
    for (const b of this.buildings) this.spawnInitialFragment(b);
  }
}

/* ====================================================================
   Convex splitting
   ==================================================================== */
function makeHull(points) {
  try {
    const hull = new ConvexHull().setFromPoints(points);
    return hull?.faces?.length ? hull : null;
  } catch {
    return null;
  }
}

function splitConvex(points, n, d, hull = null) {
  if (!hull) hull = makeHull(points);
  if (!hull?.faces?.length) return null;

  const pos = [];
  const neg = [];
  const cut = [];
  const seenPos = new Set();
  const seenNeg = new Set();
  const seenCut = new Set();
  const add = (arr, set, p) => {
    const k = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
    if (set.has(k)) return;
    set.add(k);
    arr.push(p.clone());
  };

  for (const face of hull.faces) {
    let edge = face.edge;
    do {
      const a = edge.head().point;
      const b = edge.next.head().point;
      const sa = n.dot(a) - d;
      const sb = n.dot(b) - d;
      if (sa >= -EPS) add(pos, seenPos, a);
      if (sa <= EPS) add(neg, seenNeg, a);
      if (Math.abs(sa) <= EPS) add(cut, seenCut, a);
      if (sa * sb < 0) {
        const t = sa / (sa - sb);
        const p = a.clone().lerp(b, t);
        add(pos, seenPos, p);
        add(neg, seenNeg, p);
        add(cut, seenCut, p);
      }
      edge = edge.next;
    } while (edge !== face.edge);
  }

  if (pos.length < 4 || neg.length < 4 || cut.length < 3) return null;
  const cap = sortPlanePolygon(cut, n);
  if (cap.length < 3) return null;
  return { pos, neg, cut: cap };
}

function planeHullPolygon(points, n, d, hull = null) {
  // Intersect a plane with a convex point cloud. This intentionally does not
  // require a two-sided split: a cap plane is usually a face boundary, so all
  // fragment points sit on its positive side.
  if (!hull) hull = makeHull(points);
  if (!hull?.faces?.length) return null;

  const pts = [];
  const seen = new Set();
  const add = (p) => {
    const k = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
    if (seen.has(k)) return;
    seen.add(k);
    pts.push(p.clone());
  };
  for (const face of hull.faces) {
    let edge = face.edge;
    do {
      const a = edge.head().point;
      const b = edge.next.head().point;
      const sa = n.dot(a) - d;
      const sb = n.dot(b) - d;
      if (Math.abs(sa) <= 0.0015) add(a);
      if (sa * sb < 0) {
        const t = sa / (sa - sb);
        add(a.clone().lerp(b, t));
      }
      edge = edge.next;
    } while (edge !== face.edge);
  }
  if (pts.length < 3) return null;
  return sortPlanePolygon(pts, n);
}

function sortPlanePolygon(points, n) {
  if (points.length < 3) return points;
  const c = new THREE.Vector3();
  for (const p of points) c.add(p);
  c.multiplyScalar(1 / points.length);
  let u = new THREE.Vector3(1, 0, 0);
  if (Math.abs(n.x) > 0.9) u.set(0, 1, 0);
  u.crossVectors(n, u).normalize();
  const v = new THREE.Vector3().crossVectors(n, u).normalize();
  return points.slice().sort((a, b) => {
    const da = a.clone().sub(c);
    const db = b.clone().sub(c);
    return Math.atan2(da.dot(v), da.dot(u)) - Math.atan2(db.dot(v), db.dot(u));
  });
}

function makePolygonGeometry(pts, n) {
  const pos = new Float32Array(pts.length * 3);
  let uAxis = new THREE.Vector3(1, 0, 0);
  if (Math.abs(n.x) > 0.9) uAxis.set(0, 1, 0);
  uAxis.crossVectors(n, uAxis).normalize();
  const vAxis = new THREE.Vector3().crossVectors(n, uAxis).normalize();
  const uv = new Float32Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) {
    pos[i * 3] = pts[i].x;
    pos[i * 3 + 1] = pts[i].y;
    pos[i * 3 + 2] = pts[i].z;
    uv[i * 2] = 0.5 + pts[i].dot(uAxis) / 14;
    uv[i * 2 + 1] = 0.5 + pts[i].dot(vAxis) / 14;
  }
  const index = [];
  for (let i = 1; i < pts.length - 1; i++) index.push(0, i, i + 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

/* ====================================================================
   Cloned building content
   ==================================================================== */
function cloneBuildingContent(building, offset) {
  const materials = [];
  const root = new THREE.Group();
  root.position.copy(offset);
  const walk = (source, target) => {
    for (const child of source.children) {
      let c;
      if (child.isMesh) {
        const mats = Array.isArray(child.material)
          ? child.material.map((m) => cloneMaterial(m, materials))
          : cloneMaterial(child.material, materials);
        if (child.isInstancedMesh) {
          c = new THREE.InstancedMesh(child.geometry, mats, child.count);
          c.instanceMatrix.copy(child.instanceMatrix);
          c.instanceMatrix.needsUpdate = true;
          if (child.instanceColor) {
            c.instanceColor = child.instanceColor.clone();
            c.instanceColor.needsUpdate = true;
          }
          c.count = child.count;
          c.frustumCulled = false;
        } else {
          c = new THREE.Mesh(child.geometry, mats);
        }
        c.castShadow = child.castShadow;
        c.receiveShadow = child.receiveShadow;
        c.renderOrder = child.renderOrder;
      } else {
        c = new THREE.Group();
      }
      c.position.copy(child.position);
      c.quaternion.copy(child.quaternion);
      c.scale.copy(child.scale);
      target.add(c);
      walk(child, c);
    }
  };
  walk(building.root, root);
  return { root, materials };
}

function cloneMaterial(m, list) {
  const c = m.clone();
  c.userData.cutClone = true;
  c.clippingPlanes = [];
  c.clipShadows = true;
  c.needsUpdate = true;
  list.push(c);
  return c;
}

function disposeContent(root) {
  root.traverse((o) => {
    if (o.isMesh) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if (m?.userData?.cutClone) m.dispose();
      if (o.isInstancedMesh) o.dispose();
    }
  });
}

/* ====================================================================
   Geometry / plane / AABB helpers
   ==================================================================== */
function boxOf(points) {
  const box = new THREE.Box3();
  for (const p of points) box.expandByPoint(p);
  return box;
}

/**
 * Collision box that is guaranteed to sit on the kept side of the latest cut.
 * The visual fragment is exact; the collision box is inset so it never
 * interpenetrates its sibling (which would launch both pieces).
 */
function safeBoxForPlane(box, plane) {
  const out = box.clone();
  const n = plane.n;
  const d = plane.d;
  const eps = 0.05;
  const useY = Math.abs(n.y) >= Math.abs(n.x) && Math.abs(n.y) >= Math.abs(n.z);
  const useX = !useY && Math.abs(n.x) >= Math.abs(n.z);
  const axis = useY ? 'y' : useX ? 'x' : 'z';
  const coef = n[axis];
  if (Math.abs(coef) < 1e-5) return out;

  const others = axis === 'y' ? ['x', 'z'] : axis === 'x' ? ['y', 'z'] : ['x', 'y'];
  let bound = coef > 0 ? -Infinity : Infinity;
  for (const a of [box.min[others[0]], box.max[others[0]]]) {
    for (const b of [box.min[others[1]], box.max[others[1]]]) {
      const rem = d - n[others[0]] * a - n[others[1]] * b;
      const v = rem / coef;
      bound = coef > 0 ? Math.max(bound, v) : Math.min(bound, v);
    }
  }
  if (coef > 0) out.min[axis] = Math.max(out.min[axis], bound + eps);
  else out.max[axis] = Math.min(out.max[axis], bound - eps);

  if (out.max[axis] - out.min[axis] < 0.12) {
    const c = (out.min[axis] + out.max[axis]) * 0.5;
    out.min[axis] = c - 0.06;
    out.max[axis] = c + 0.06;
  }
  return out;
}

/** Drop inherited half-spaces that no longer touch the fragment. */
function prunePlanes(points, planes) {
  if (planes.length <= 1) return planes;
  const out = [];
  for (const pl of planes) {
    let min = Infinity;
    for (const p of points) {
      const s = pl.n.dot(p) - pl.d;
      if (s < min) min = s;
      if (min <= 0.02) break;
    }
    if (min <= 0.02) out.push(pl);
  }
  return out.length ? out : planes;
}

function centroidOf(points) {
  const c = new THREE.Vector3();
  for (const p of points) c.add(p);
  return c.multiplyScalar(1 / Math.max(1, points.length));
}

function distanceToPoints(points, p) {
  let best = Infinity;
  for (const q of points) best = Math.min(best, q.distanceToSquared(p));
  return best;
}

function containsPoint(points, planes, p) {
  const box = boxOf(points);
  if (!box.containsPoint(p)) return false;
  for (const pl of planes) {
    if (pl.n.dot(p) - pl.d < -0.06) return false;
  }
  return true;
}

function planeCrossesBox(box, n, d, eps = 0.1) {
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < 8; i++) {
    const x = i & 1 ? box.max.x : box.min.x;
    const y = i & 2 ? box.max.y : box.min.y;
    const z = i & 4 ? box.max.z : box.min.z;
    const s = n.x * x + n.y * y + n.z * z - d;
    if (s < min) min = s;
    if (s > max) max = s;
  }
  return min < -eps && max > eps;
}

function rayBox(origin, dir, box, maxT) {
  let tmin = 0, tmax = maxT;
  const o = [origin.x, origin.y, origin.z];
  const d = [dir.x, dir.y, dir.z];
  const lo = [box.min.x, box.min.y, box.min.z];
  const hi = [box.max.x, box.max.y, box.max.z];
  for (let i = 0; i < 3; i++) {
    const inv = 1 / (d[i] || 1e-9);
    let t1 = (lo[i] - o[i]) * inv;
    let t2 = (hi[i] - o[i]) * inv;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }
  return tmin;
}
