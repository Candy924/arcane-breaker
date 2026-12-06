import * as THREE from 'three';
import { heightAt } from './world.js';
import { GestureRecorder } from './gesture.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Player {
  constructor(camera, dom, city, callbacks = {}) {
    this.camera = camera;
    this.dom = dom;
    this.city = city;
    this.onDraw = callbacks.onDraw || (() => {});
    this.onCast = callbacks.onCast || (() => {});
    this.onLockChange = callbacks.onLockChange || (() => {});
    this.onMoveState = callbacks.onMoveState || (() => {});
    this.onFootstep = callbacks.onFootstep || (() => {});
    this.onJump = callbacks.onJump || (() => {});
    this.onLand = callbacks.onLand || (() => {});
    this.onPause = callbacks.onPause || (() => {});
    this.onFlightState = callbacks.onFlightState || (() => {});

    this.isTouch = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
    this.touchMove = { x: 0, y: 0 };
    this.pointers = new Map();
    this.touchDrawPointer = null;
    this.touchLook = false;
    this.touchMid = null;
    this.touchSuppressDraw = false;

    this.recorder = new GestureRecorder();
    this.pos = new THREE.Vector3(0, heightAt(0, 64), 64);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = -0.025;
    this.eye = 1.72;
    this.grounded = true;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.bobPhase = 0;
    this.bobAmp = 0;
    this.drawing = false;
    this.locked = false;
    this.fallbackLook = false;
    this.enabled = false;
    this.allowFreeDraw = this.isTouch;
    if (this.isTouch) document.body.classList.add('touch');
    this.keys = new Set();
    this.sensitivity = 0.00215;
    this.drawCursor = { x: 0, y: 0 };
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.sprinting = false;
    this.speedNow = 0;
    this.stepDist = 0;
    this.wasGrounded = true;
    this.speedScale = 1;
    this.worldLimit = 5000;
    this.flightUnlocked = false;
    this.flightEnergy = 0;
    this.flightMax = 100;
    this.flying = false;
    this.flightDepleted = false;

    this._bind();
    if (this.isTouch) this._bindTouchUI();
    this.snapCamera();
    this.resize();
  }

  _bind() {
    this._onKeyDown = (e) => {
      const k = e.code;
      if (['Space', 'KeyF', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ShiftLeft', 'ShiftRight'].includes(k)) e.preventDefault();
      this.keys.add(k);
      if (e.repeat) return;
      if (k === 'Space') this.jumpBuffer = 0.14;
      if (k === 'KeyM') this.onToggleMute?.();
    };
    this._onKeyUp = (e) => this.keys.delete(e.code);
    this._onBlur = () => { this.keys.clear(); this.cancelDraw(); };

    this._onPointerDown = (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'touch') { this._touchDown(e); return; }
      if (e.button === 2 && !this.locked) {
        e.preventDefault();
        this.fallbackLook = true;
        this.dom.setPointerCapture?.(e.pointerId);
        return;
      }
      if (e.button !== 0) return;
      if (!this.locked && !this.allowFreeDraw) {
        this.requestLock();
        return;
      }
      if (this.locked || this.allowFreeDraw) {
        e.preventDefault();
        this.beginDraw(e);
      }
    };
    this._onPointerMove = (e) => {
      if (!this.enabled) return;
      if (e.pointerType === 'touch') { this._touchMove(e); return; }
      if (this.fallbackLook && !this.locked) {
        this.yaw -= (e.movementX || 0) * this.sensitivity;
        this.pitch -= (e.movementY || 0) * this.sensitivity;
        this.pitch = clamp(this.pitch, -1.42, 1.42);
        return;
      }
      if (this.drawing) {
        if (this.locked) {
          this.drawCursor.x += e.movementX || 0;
          this.drawCursor.y += e.movementY || 0;
        } else {
          this.drawCursor.x = e.clientX;
          this.drawCursor.y = e.clientY;
        }
        this.recorder.add(this.drawCursor.x, this.drawCursor.y);
        this.onDraw(this.recorder.points, true);
        return;
      }
      if (!this.locked) return;
      const dx = e.movementX || 0;
      const dy = e.movementY || 0;
      this.yaw -= dx * this.sensitivity;
      this.pitch -= dy * this.sensitivity;
      this.pitch = clamp(this.pitch, -1.42, 1.42);
    };
    this._onPointerUp = (e) => {
      if (e.pointerType === 'touch') { this._touchUp(e); return; }
      if (e.button === 2) { this.fallbackLook = false; return; }
      if (e.button !== 0) return;
      if (!this.drawing) return;
      this.endDraw();
    };
    this._onPointerCancel = (e) => {
      if (e.pointerType === 'touch') this._touchUp(e);
    };
    this._onPointerLockChange = () => {
      this.locked = document.pointerLockElement === this.dom;
      if (!this.locked && this.drawing) this.cancelDraw();
      if (this.locked) this.fallbackLook = false;
      this.onLockChange(this.locked);
    };
    this._onContext = (e) => e.preventDefault();

    window.addEventListener('keydown', this._onKeyDown);
    window.addEventListener('keyup', this._onKeyUp);
    window.addEventListener('blur', this._onBlur);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerCancel);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
    this.dom.addEventListener('pointerdown', this._onPointerDown);
    this.dom.addEventListener('pointermove', this._onPointerMove);
    this.dom.addEventListener('contextmenu', this._onContext);
    window.addEventListener('resize', () => this.resize());
  }

  _bindTouchUI() {
    const stick = document.getElementById('joystick');
    const knob = document.getElementById('joystick-knob');
    const jump = document.getElementById('jump-btn');
    const pause = document.getElementById('pause-touch');
    if (stick && knob) {
      let active = null;
      const update = (e) => {
        const r = stick.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        let dx = e.clientX - cx;
        let dy = e.clientY - cy;
        const radius = r.width * 0.36;
        const len = Math.hypot(dx, dy);
        if (len > radius) { dx *= radius / len; dy *= radius / len; }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        this.touchMove.x = dx / radius;
        this.touchMove.y = -dy / radius;
      };
      const reset = () => {
        active = null;
        this.touchMove.x = 0;
        this.touchMove.y = 0;
        knob.style.transform = 'translate(0px, 0px)';
        stick.classList.remove('active');
      };
      stick.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        active = e.pointerId;
        stick.setPointerCapture?.(e.pointerId);
        stick.classList.add('active');
        update(e);
      });
      stick.addEventListener('pointermove', (e) => {
        if (active !== e.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        update(e);
      });
      stick.addEventListener('pointerup', (e) => {
        if (active !== e.pointerId) return;
        e.preventDefault();
        reset();
      });
      stick.addEventListener('pointercancel', reset);
    }
    if (jump) {
      jump.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.jumpBuffer = 0.14;
        jump.classList.add('active');
      });
      jump.addEventListener('pointerup', () => jump.classList.remove('active'));
      jump.addEventListener('pointercancel', () => jump.classList.remove('active'));
    }
    if (pause) {
      pause.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.onPause();
      });
    }
  }

  _touchDown(e) {
    if (this.touchSuppressDraw) return;
    e.preventDefault();
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size >= 2) {
      if (this.drawing) this.cancelDraw();
      this.touchDrawPointer = null;
      this.touchLook = true;
      this.touchMid = this._pointerMid();
      return;
    }
    this.touchDrawPointer = e.pointerId;
    this.beginDraw(e);
  }

  _touchMove(e) {
    if (!this.pointers.has(e.pointerId)) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size >= 2) {
      const mid = this._pointerMid();
      if (this.touchMid) {
        const dx = mid.x - this.touchMid.x;
        const dy = mid.y - this.touchMid.y;
        this.yaw -= dx * 0.0042;
        this.pitch -= dy * 0.0042;
        this.pitch = clamp(this.pitch, -1.42, 1.42);
      }
      this.touchMid = mid;
      return;
    }
    if (this.drawing && e.pointerId === this.touchDrawPointer) {
      e.preventDefault();
      this.drawCursor.x = e.clientX;
      this.drawCursor.y = e.clientY;
      this.recorder.add(this.drawCursor.x, this.drawCursor.y);
      this.onDraw(this.recorder.points, true);
    }
  }

  _touchUp(e) {
    this.pointers.delete(e.pointerId);
    if (this.drawing && e.pointerId === this.touchDrawPointer && this.pointers.size === 0) {
      this.endDraw();
      this.touchDrawPointer = null;
    }
    if (this.pointers.size < 2) {
      this.touchLook = false;
      this.touchMid = null;
      if (this.pointers.size > 0) this.touchSuppressDraw = true;
    }
    if (this.pointers.size === 0) {
      this.touchSuppressDraw = false;
      this.touchDrawPointer = null;
    }
  }

  _pointerMid() {
    let x = 0, y = 0, n = 0;
    for (const p of this.pointers.values()) { x += p.x; y += p.y; n++; }
    return { x: x / Math.max(1, n), y: y / Math.max(1, n) };
  }

  resize() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
  }

  setToggleMute(fn) { this.onToggleMute = fn; }

  async requestLock() {
    if (this.isTouch) return true;
    if (this.locked) return true;
    try {
      const p = this.dom.requestPointerLock();
      if (p && p.then) await p;
    } catch { /* lock can be denied; game must remain playable */ }
    return this.locked;
  }

  releaseLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  beginDraw(e) {
    if (this.drawing) return;
    this.drawing = true;
    this.drawCursor.x = this.width / 2;
    this.drawCursor.y = this.height / 2;
    if (!this.locked) {
      this.drawCursor.x = e.clientX;
      this.drawCursor.y = e.clientY;
    }
    this.recorder.begin(this.drawCursor.x, this.drawCursor.y);
    document.body.classList.add('drawing');
    this.onDraw(this.recorder.points, true);
  }

  endDraw() {
    if (!this.drawing) return;
    this.drawing = false;
    document.body.classList.remove('drawing');
    const points = this.recorder.end();
    this.onDraw(points || [], false);
    if (points && points.length > 2) this.onCast(points);
  }

  cancelDraw() {
    if (!this.drawing) return;
    this.drawing = false;
    this.recorder.active = false;
    this.recorder.points = [];
    document.body.classList.remove('drawing');
    this.onDraw([], false);
  }

  snapCamera() {
    this.camera.position.set(this.pos.x, this.pos.y + this.eye, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  getBasis() {
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();
    return { forward, right, up };
  }

  update(dt, paused) {
    if (!this.enabled) { this.snapCamera(); return; }
    if (paused) { this.snapCamera(); return; }

    const spaceHover = this.flightUnlocked && this.pos.y > 4200 && this.flightEnergy > 0.01 && !this.grounded;
    const flightActive = (this.flightUnlocked && this.keys.has('KeyF') && this.flightEnergy > 0.01) || spaceHover;
    const baseSpeed = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 8.6 : 5.1;
    const speed = baseSpeed * this.speedScale * (flightActive ? 4 : 1);
    this.sprinting = baseSpeed > 6;
    let ix = 0, iz = 0;
    if (this.keys.has('KeyW')) iz += 1;
    if (this.keys.has('KeyS')) iz -= 1;
    if (this.keys.has('KeyA')) ix -= 1;
    if (this.keys.has('KeyD')) ix += 1;
    if (this.isTouch) {
      ix += this.touchMove.x;
      iz += this.touchMove.y;
    }
    const touchMag = Math.hypot(this.touchMove.x, this.touchMove.y);
    const moveSpeed = (this.isTouch && touchMag > 0.86 ? 8.0 : speed) * (this.isTouch ? this.speedScale : 1);    this.sprinting = moveSpeed > 6;
    const len = Math.hypot(ix, iz) || 1;
    ix /= len; iz /= len;

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // camera forward on ground plane: (-sin, -cos); right: (cos, -sin)
    const wishX = (-sin * iz + cos * ix) * moveSpeed;
    const wishZ = (-cos * iz - sin * ix) * moveSpeed;
    const accel = this.grounded ? 14 : 4;
    this.vel.x += (wishX - this.vel.x) * Math.min(1, accel * dt);
    this.vel.z += (wishZ - this.vel.z) * Math.min(1, accel * dt);

    if (this.jumpBuffer > 0) this.jumpBuffer -= dt;
    if (this.grounded) this.coyote = 0.12; else this.coyote = Math.max(0, this.coyote - dt);
    if (this.jumpBuffer > 0 && this.coyote > 0) {
      this.vel.y = 7.4;
      this.grounded = false;
      this.coyote = 0;
      this.jumpBuffer = 0;
      this.onJump();
    }

    const wantsFly = this.flightUnlocked && this.keys.has('KeyF');
    if (this.grounded) this.flightDepleted = false;
    if (wantsFly && !this.flightDepleted && this.flightEnergy > 0.01) {
      this.flying = true;
      this.flightEnergy = Math.max(0, this.flightEnergy - 5 * dt);
      if (this.flightEnergy <= 0.01) this.flightDepleted = true;
      this.vel.y += (150 - this.vel.y) * Math.min(1, 4 * dt);
      this.grounded = false;
      this.jumpBuffer = 0;
    } else if (spaceHover && !this.flightDepleted) {
      this.flying = true;
      this.flightEnergy = Math.max(0, this.flightEnergy - 1.4 * dt);
      if (this.flightEnergy <= 0.01) this.flightDepleted = true;
      this.vel.y += (0 - this.vel.y) * Math.min(1, 3 * dt);
      this.grounded = false;
    } else {
      this.flying = false;
      this.vel.y -= 22 * dt;
      if (this.grounded) this.flightEnergy = Math.min(this.flightMax, this.flightEnergy + 15 * dt);
    }
    this.onFlightState(this.flightEnergy, this.flightMax, this.flying);

    const wasGrounded = this.grounded;
    const fallSpeed = this.vel.y;
    const feet = this.pos.y;
    const head = feet + 1.72;
    const nx = this.pos.x + this.vel.x * dt;
    if (!this.city.collidesAt(nx, this.pos.z, feet + 0.2, head)) {
      this.pos.x = nx;
    } else {
      this.vel.x = 0;
    }
    const nz = this.pos.z + this.vel.z * dt;
    if (!this.city.collidesAt(this.pos.x, nz, feet + 0.2, head)) {
      this.pos.z = nz;
    } else {
      this.vel.z = 0;
    }

    this.pos.y += this.vel.y * dt;
    const ground = heightAt(this.pos.x, this.pos.z);
    if (this.pos.y <= ground) {
      this.pos.y = ground;
      this.vel.y = 0;
      this.grounded = true;
      if (!wasGrounded && fallSpeed < -4.5) this.onLand(Math.min(1, -fallSpeed / 13));
    } else {
      this.grounded = false;
    }
    const r = Math.hypot(this.pos.x, this.pos.z);
    if (r > this.worldLimit) {
      this.pos.x *= this.worldLimit / r;
      this.pos.z *= this.worldLimit / r;
    }

    const horiz = Math.hypot(this.vel.x, this.vel.z);
    this.speedNow = horiz;
    if (this.grounded && horiz > 0.9) {
      this.stepDist += horiz * dt;
      const stride = this.sprinting ? 2.9 : 2.25;
      if (this.stepDist > stride) {
        this.stepDist = 0;
        this.onFootstep(Math.min(1, 0.4 + horiz / 12));
      }
    } else {
      this.stepDist = 0;
    }
    this.wasGrounded = this.grounded;
    this.bobAmp += ((this.grounded ? Math.min(1, horiz / 6) : 0) - this.bobAmp) * Math.min(1, dt * 6);
    this.bobPhase += dt * (6.6 + horiz * 0.65);
    const bobY = Math.sin(this.bobPhase * 2) * 0.035 * this.bobAmp;
    const bobX = Math.cos(this.bobPhase) * 0.022 * this.bobAmp;

    const basis = this.getBasis();
    this.camera.position.set(
      this.pos.x + basis.right.x * bobX,
      this.pos.y + this.eye + bobY,
      this.pos.z + basis.right.z * bobX
    );
    this.camera.rotation.set(this.pitch, this.yaw, Math.sin(this.bobPhase) * 0.004 * this.bobAmp, 'YXZ');

    const targetFov = this.sprinting && horiz > 5 ? 74 : 68;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 4);
    this.camera.updateProjectionMatrix();
    this.onMoveState(horiz, this.grounded);
  }

  teleport(x, z) {
    this.pos.set(x, heightAt(x, z), z);
    this.vel.set(0, 0, 0);
    this.snapCamera();
  }
}
