import * as CANNON from 'cannon-es';
import * as THREE from 'three';
import { ConvexHull } from '../vendor/math/ConvexHull.js';

/**
 * Minimal rigid-body layer for the sliced city.
 *
 * The city is now built from smooth architectural masses. A slash cuts a
 * building with a mathematical plane (visual clipping + a real cap); the
 * severed part becomes one compound-free box body, so it falls and tumbles as
 * a whole slab instead of exploding into voxels.
 */
export class Physics {
  constructor() {
    this.world = new CANNON.World({ gravity: new CANNON.Vec3(0, -12, 0) });
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = true;
    this.world.solver.iterations = 6;
    this.world.solver.tolerance = 0.003;

    this.groundMaterial = new CANNON.Material('ground');
    this.stoneMaterial = new CANNON.Material('stone');

    this.world.addContactMaterial(new CANNON.ContactMaterial(
      this.groundMaterial, this.stoneMaterial,
      { friction: 0.55, restitution: 0.02, contactEquationStiffness: 1e6 }
    ));
    this.world.addContactMaterial(new CANNON.ContactMaterial(
      this.stoneMaterial, this.stoneMaterial,
      { friction: 0.42, restitution: 0.0, contactEquationStiffness: 1e6 }
    ));

    const ground = new CANNON.Body({ mass: 0, material: this.groundMaterial });
    ground.addShape(new CANNON.Plane());
    ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(ground);
    this.ground = ground;

    this.pieceBodies = new Set();
    this.onImpact = null;
    this._lastImpactSound = 0;
    this.time = 0;
  }

  addStaticBox(center, half, quaternion = null, shapeOffset = null) {
    const body = new CANNON.Body({ mass: 0, material: this.stoneMaterial });
    const shape = new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z));
    const offset = shapeOffset
      ? new CANNON.Vec3(shapeOffset.x, shapeOffset.y, shapeOffset.z)
      : new CANNON.Vec3(0, 0, 0);
    body.addShape(shape, offset);
    body.position.set(center.x, center.y, center.z);
    if (quaternion) body.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    body.updateAABB();
    this.world.addBody(body);
    return body;
  }

  addPieceBox(center, half, mass, opts = {}) {
    const body = new CANNON.Body({
      mass: Math.max(120, mass),
      material: this.stoneMaterial,
      position: new CANNON.Vec3(center.x, center.y, center.z),
    });
    const shape = new CANNON.Box(new CANNON.Vec3(half.x, half.y, half.z));
    const offset = opts.shapeOffset
      ? new CANNON.Vec3(opts.shapeOffset.x, opts.shapeOffset.y, opts.shapeOffset.z)
      : new CANNON.Vec3(0, 0, 0);
    body.addShape(shape, offset);
    if (opts.quaternion) {
      body.quaternion.set(opts.quaternion.x, opts.quaternion.y, opts.quaternion.z, opts.quaternion.w);
    }
    body.linearDamping = 0.025;
    body.angularDamping = 0.12;
    body.allowSleep = true;
    body.sleepSpeedLimit = 0.4;
    body.sleepTimeLimit = 1.8;
    body.velocity.set(opts.vx || 0, opts.vy || 0, opts.vz || 0);
    body.angularVelocity.set(
      opts.avx ?? (Math.random() - 0.5) * 0.35,
      opts.avy ?? (Math.random() - 0.5) * 0.35,
      opts.avz ?? (Math.random() - 0.5) * 0.35
    );
    body.updateMassProperties();

    body.addEventListener('collide', (event) => {
      const impact = Math.abs(event.contact?.getImpactVelocityAlongNormal?.() || 0);
      if (impact < 2.4) return;
      const now = performance.now();
      if (now - this._lastImpactSound < 110) return;
      this._lastImpactSound = now;
      this.onImpact?.(body.position, Math.min(18, impact), body);
    });

    this.world.addBody(body);
    this.pieceBodies.add(body);
    return body;
  }

  addStaticHull(points, center, quaternion = null) {
    const body = new CANNON.Body({ mass: 0, material: this.stoneMaterial });
    const shape = convexShapeFromPoints(points, center);
    if (!shape) return this.addStaticBox(center, boundsHalf(points, center));
    body.addShape(shape);
    body.position.set(center.x, center.y, center.z);
    if (quaternion) body.quaternion.set(quaternion.x, quaternion.y, quaternion.z, quaternion.w);
    body.updateAABB();
    this.world.addBody(body);
    return body;
  }

  addPieceHull(points, center, mass, opts = {}) {
    const body = new CANNON.Body({
      mass: Math.max(120, mass),
      material: this.stoneMaterial,
      position: new CANNON.Vec3(center.x, center.y, center.z),
    });
    const shape = convexShapeFromPoints(points, center);
    if (!shape) body.addShape(new CANNON.Box(boundsHalf(points, center)));
    else body.addShape(shape);
    if (opts.quaternion) {
      body.quaternion.set(opts.quaternion.x, opts.quaternion.y, opts.quaternion.z, opts.quaternion.w);
    }
    body.linearDamping = 0.018;
    body.angularDamping = 0.08;
    body.allowSleep = true;
    body.sleepSpeedLimit = 0.28;
    body.sleepTimeLimit = 2.4;
    body.velocity.set(opts.vx || 0, opts.vy || 0, opts.vz || 0);
    body.angularVelocity.set(
      opts.avx ?? (Math.random() - 0.5) * 0.35,
      opts.avy ?? (Math.random() - 0.5) * 0.35,
      opts.avz ?? (Math.random() - 0.5) * 0.35
    );
    body.updateMassProperties();

    body.addEventListener('collide', (event) => {
      const impact = Math.abs(event.contact?.getImpactVelocityAlongNormal?.() || 0);
      if (impact < 2.4) return;
      const now = performance.now();
      if (now - this._lastImpactSound < 110) return;
      this._lastImpactSound = now;
      this.onImpact?.(body.position, Math.min(18, impact), body);
    });

    this.world.addBody(body);
    this.pieceBodies.add(body);
    return body;
  }

  remove(body) {
    if (!body) return;
    this.world.removeBody(body);
    this.pieceBodies.delete(body);
  }

  applyBlast(center, radius, strength) {
    const c = new CANNON.Vec3(center.x, center.y, center.z);
    for (const body of this.pieceBodies) {
      const d = body.position.distanceTo(c);
      if (d > radius) continue;
      const falloff = 1 - d / radius;
      const dir = body.position.vsub(c);
      if (dir.lengthSquared() < 0.001) dir.set(Math.random() - 0.5, 1, Math.random() - 0.5);
      dir.normalize();
      const mag = strength * falloff * Math.max(200, body.mass * 0.06);
      body.wakeUp();
      body.applyImpulse(
        new CANNON.Vec3(dir.x * mag, (dir.y * 0.5 + 0.4) * mag, dir.z * mag),
        new CANNON.Vec3((Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.4, (Math.random() - 0.5) * 1.4)
      );
    }
  }

  step(dt) {
    this.accumulator = (this.accumulator || 0) + Math.min(dt, 0.06);
    const fixed = 1 / 30;
    let steps = 0;
    while (this.accumulator >= fixed && steps < 2) {
      this.world.step(fixed);
      this.accumulator -= fixed;
      steps++;
    }
    this.time += dt;
  }
}

/* ====================================================================
   Convex hull collision shapes
   ==================================================================== */
function boundsHalf(points, center) {
  const box = new THREE.Box3().setFromPoints(points);
  const size = box.getSize(new THREE.Vector3());
  return new CANNON.Vec3(Math.max(0.1, size.x * 0.5), Math.max(0.1, size.y * 0.5), Math.max(0.1, size.z * 0.5));
}

function convexShapeFromPoints(points, center) {
  if (!points || points.length < 4) return null;
  const local = points.map((p) => p.clone().sub(center));
  let hull;
  try {
    hull = new ConvexHull().setFromPoints(local);
  } catch (e) {
    return null;
  }
  if (!hull?.faces?.length) return null;

  const vertices = [];
  const indexByKey = new Map();
  const addVertex = (p) => {
    const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)}`;
    let index = indexByKey.get(key);
    if (index === undefined) {
      index = vertices.length;
      indexByKey.set(key, index);
      vertices.push(p);
    }
    return index;
  };

  const faces = [];
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpC = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (const face of hull.faces) {
    const loop = [];
    let edge = face.edge;
    do {
      loop.push(edge.head().point);
      edge = edge.next;
    } while (edge !== face.edge);
    if (loop.length < 3) continue;
    for (let i = 1; i < loop.length - 1; i++) {
      faces.push([addVertex(loop[0]), addVertex(loop[i]), addVertex(loop[i + 1])]);
    }
  }
  if (vertices.length < 4 || faces.length < 4) return null;

  // Orient every triangle away from the hull centroid. This is what Cannon's
  // ConvexPolyhedron expects for stable contact normals.
  const centroid = new THREE.Vector3();
  for (const v of vertices) centroid.add(v);
  centroid.multiplyScalar(1 / vertices.length);
  for (const face of faces) {
    const a = vertices[face[0]], b = vertices[face[1]], c = vertices[face[2]];
    tmpA.copy(b).sub(a);
    tmpB.copy(c).sub(a);
    tmpC.crossVectors(tmpA, tmpB);
    if (tmpC.lengthSq() < 1e-10) continue;
    if (tmpC.dot(tmpA.copy(a).sub(centroid)) < 0) {
      const t = face[1]; face[1] = face[2]; face[2] = t;
    }
  }

  try {
    return new CANNON.ConvexPolyhedron({
      vertices: vertices.map((p) => new CANNON.Vec3(p.x, p.y, p.z)),
      faces,
    });
  } catch (e) {
    return null;
  }
}

