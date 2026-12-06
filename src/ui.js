import * as THREE from 'three';
import { PX_TO_METERS, MIN_REACH, MAX_REACH } from './gesture.js';
import { qualityRank } from './quality.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class UI {
  constructor(camera) {
    this.camera = camera;
    this.$ = (id) => document.getElementById(id);
    this.fx = this.$('fx');
    this.ctx = this.fx.getContext('2d');
    this.fx.style.display = 'none';
    this.trailPoints = [];
    this.trailActive = false;
    this.trailFade = 0;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.castHideTimer = 0;
    this.toastTimer = 0;
    this.hitTimer = 0;
    this.slashFx = null;
    this.introHidden = false;
    this._resize();
    window.addEventListener('resize', () => this._resize());
    this._overlayDirty = false;
  }

  _resize() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.fx.width = Math.floor(this.width * this.dpr);
    this.fx.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  setLoading(pct, text) {
    const bar = this.$('loading-bar');
    if (bar) bar.style.width = `${pct}%`;
    if (text) this.$('loading-text').textContent = text;
  }

  ready() {
    const loading = this.$('loading');
    if (loading) {
      this.setLoading(100, '世界已就緒');
      loading.classList.add('done');
    }
  }

  start() {
    document.body.classList.add('playing');
    const intro = this.$('intro');
    if (intro) intro.classList.remove('force-visible');
    this.introHidden = true;
    setTimeout(() => {
      const guide = this.$('gesture-guide');
      if (guide) guide.style.opacity = '0.38';
    }, 14000);
  }

  setPaused(paused) {
    this.$('pause').classList.toggle('hidden', !paused);
    if (paused) document.body.classList.add('paused');
    else document.body.classList.remove('paused');
  }

  toMenu() {
    document.body.classList.remove('playing');
    document.body.classList.remove('drawing');
    document.body.classList.remove('paused');
    const intro = this.$('intro');
    if (intro) {
      intro.classList.remove('hidden');
      intro.classList.add('force-visible');
    }
    this.$('pause').classList.add('hidden');
    this.$('cast-readout').classList.add('hidden');
    this.$('toast').classList.remove('show');
    this.$('floating-layer').innerHTML = '';
    this.clearTrail();
    this.setCombo(0, false);
    this.slashFx = null;
    this.trailFade = 0;
    this.ctx.clearRect(0, 0, this.width, this.height);
    this.fx.style.display = 'none';
    this._overlayDirty = false;
  }

  updateStats(stats) {
    this.$('stat-blocks').textContent = stats.cuts;
    this.$('stat-buildings').textContent = stats.pieces;
    this.$('destruction-pct').textContent = `${(stats.percent * 100).toFixed(1)}%`;
    this.$('destruction-bar').style.width = `${clamp(stats.percent * 100, 0, 100)}%`;
    this.$('objective-text').textContent = `已切 ${stats.cuts} 刀 · 同一棟可無限切割`;
  }

  setCombo(n, bump) {
    this.combo = n;
    const el = this.$('combo');
    this.$('stat-combo').textContent = `×${Math.max(1, n)}`;
    if (n >= 2) {
      el.classList.add('show');
      el.querySelector('b').textContent = `×${n}`;
      if (bump) {
        el.classList.remove('bump');
        void el.offsetWidth;
        el.classList.add('bump');
      }
    } else {
      el.classList.remove('show');
    }
  }

  showCast(gesture, extra = {}) {
    const el = this.$('cast-readout');
    if (!el) return;
    this.$('cast-name').textContent = gesture.spell.name;
    this.$('cast-tier').textContent = gesture.tier;
    this.$('cast-type').textContent = `${gesture.spell.type} · ${gesture.spell.en}`;
    this.$('cast-direction').textContent = `${gesture.directionLabel}${extra.cutLabel ? ' · ' + extra.cutLabel : ''}`;
    this.$('cast-speed').textContent = Math.round(gesture.peakSpeed).toLocaleString();
    this.$('cast-sharp').textContent = `${gesture.sharpPercent ?? Math.round(gesture.sharpness * 100)}%`;
    this.$('cast-range').textContent = `${Math.round(extra.reach ?? gesture.reach)}m`;
    this.$('cast-blocks').textContent = extra.blocks ?? 0;
    this.$('cast-power-bar').style.width = `${Math.round(gesture.power * 100)}%`;

    el.classList.remove('hidden');
    el.classList.toggle('special', !!extra.special);
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    clearTimeout(this.castHideTimer);
    this.castHideTimer = setTimeout(() => el.classList.add('hidden'), 6500);
  }

  setCastBlocks(n) {
    const el = this.$('cast-blocks');
    if (el) el.textContent = Math.round(n).toLocaleString();
  }

  hideCast() {
    const el = this.$('cast-readout');
    if (el) el.classList.add('hidden');
  }

  toast(main, sub = '') {
    const el = this.$('toast');
    if (!el) return;
    el.innerHTML = `${main}${sub ? `<small>${sub}</small>` : ''}`;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
  }

  skillRowPulse(id) {
    const row = document.querySelector(`.skill-row[data-skill="${id}"]`);
    if (!row) return;
    row.classList.remove('pulse');
    row.style.background = 'rgba(121, 244, 255, 0.24)';
    clearTimeout(row._pulseTimer);
    row._pulseTimer = setTimeout(() => { row.style.background = ''; }, 900);
  }

  floatAt(world, text, cls = '') {
    const layer = this.$('floating-layer');
    if (!layer || !this.camera) return;
    const v = world.clone().project(this.camera);
    if (v.z > 1) return;
    const x = clamp((v.x * 0.5 + 0.5) * this.width, 40, this.width - 40);
    const y = clamp((-v.y * 0.5 + 0.5) * this.height, 50, this.height - 50);
    const span = document.createElement('span');
    span.className = `float-dmg ${cls}`;
    span.textContent = text;
    span.style.left = `${x}px`;
    span.style.top = `${y}px`;
    layer.appendChild(span);
    setTimeout(() => span.remove(), 1200);
  }

  hitMarker(count) {
    const el = this.$('reticle');
    if (!el) return;
    el.classList.remove('hit');
    void el.offsetWidth;
    el.classList.add('hit');
  }

  showUpdate(version) {
    const el = this.$('update-banner');
    if (!el) return;
    const text = this.$('update-text');
    if (text) {
      text.textContent = `雲端已更新${version?.version ? ` · build ${version.version}` : ''}`;
    }
    el.classList.remove('hidden');
    const btn = this.$('update-reload');
    if (btn && !btn.dataset.bound) {
      btn.dataset.bound = '1';
      btn.addEventListener('click', () => location.reload());
    }
  }

  flashScreen(amount) {
    const el = this.$('flash');
    if (!el) return;
    el.style.transition = 'none';
    el.style.opacity = String(clamp(amount, 0, 0.85));
    void el.offsetWidth;
    el.style.transition = 'opacity 0.6s ease-out';
    el.style.opacity = '0';
  }

  slashFeedback(dir, sharpness = 0.5, power = 0.5) {
    const len = Math.hypot(dir.x, dir.y) || 1;
    this.slashFx = {
      angle: Math.atan2(dir.y / len, dir.x / len),
      life: 0.2 + sharpness * 0.11,
      max: 0.2 + sharpness * 0.11,
      sharpness,
      power,
    };
  }

  _drawSlashFx(dt) {
    if (!this.slashFx) return;
    const fx = this.slashFx;
    fx.life -= dt;
    if (fx.life <= 0) { this.slashFx = null; return; }
    const t = 1 - fx.life / fx.max;
    const ctx = this.ctx;
    const cx = this.width * 0.5;
    const cy = this.height * 0.5;
    const len = Math.hypot(this.width, this.height) * 0.92;
    const alpha = (1 - t) * (0.72 + fx.sharpness * 0.28);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(cx, cy);
    ctx.rotate(fx.angle);
    ctx.globalAlpha = alpha;
    ctx.shadowColor = 'rgba(150,245,255,0.95)';
    ctx.shadowBlur = 34;
    ctx.lineCap = 'round';
    const grad = ctx.createLinearGradient(-len / 2, 0, len / 2, 0);
    grad.addColorStop(0, 'rgba(90,210,255,0)');
    grad.addColorStop(0.18, 'rgba(120,235,255,0.55)');
    grad.addColorStop(0.5, 'rgba(255,255,255,1)');
    grad.addColorStop(0.82, 'rgba(150,245,255,0.55)');
    grad.addColorStop(1, 'rgba(90,210,255,0)');
    ctx.strokeStyle = grad;
    for (let i = -2; i <= 2; i++) {
      ctx.globalAlpha = alpha * (i === 0 ? 1 : 0.36);
      ctx.lineWidth = i === 0 ? 3.4 : 1.2;
      ctx.beginPath();
      ctx.moveTo(-len / 2, i * 2.8);
      ctx.lineTo(len / 2, i * 2.8);
      ctx.stroke();
    }
    // white-hot leading edge
    ctx.globalAlpha = alpha * (1 - t);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)';
    ctx.lineWidth = 1.1;
    ctx.shadowBlur = 18;
    ctx.beginPath();
    ctx.moveTo(-len / 2, 0);
    ctx.lineTo(len / 2, 0);
    ctx.stroke();
    ctx.restore();
  }

  skillScreenFx(kind) {
    this.skillFx = { kind, life: 0.62, max: 0.62 };
  }

  _drawSkillFx(dt) {
    if (!this.skillFx) return;
    const fx = this.skillFx;
    fx.life -= dt;
    if (fx.life <= 0) { this.skillFx = null; return; }
    const t = 1 - fx.life / fx.max;
    const ctx = this.ctx;
    const w = this.width, h = this.height;
    const cx = w / 2, cy = h / 2;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(170,245,255,0.95)';

    const line = (angle, offset, alpha, width, len = Math.hypot(w, h) * 1.1) => {
      ctx.save();
      ctx.translate(cx, cy + offset);
      ctx.rotate(angle);
      ctx.globalAlpha = alpha;
      ctx.shadowBlur = 26;
      ctx.strokeStyle = 'rgba(180,250,255,0.85)';
      ctx.lineWidth = width;
      ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.lineTo(len / 2, 0); ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.globalAlpha = alpha * 0.9;
      ctx.strokeStyle = 'rgba(255,255,255,0.98)';
      ctx.lineWidth = Math.max(0.8, width * 0.28);
      ctx.beginPath(); ctx.moveTo(-len / 2, 0); ctx.lineTo(len / 2, 0); ctx.stroke();
      ctx.restore();
    };

    if (fx.kind === 'spatial') {
      const a = (1 - t) * 1.0;
      line(0, 0, a, 3.4);
      line(0, -10, a * 0.16, 1.1);
      line(0, 10, a * 0.16, 1.1);
    } else if (fx.kind === 'rift') {
      const a = (1 - t) * 0.95;
      line(-0.62, 0, a, 9.5);
      line(-0.62, 14, a * 0.2, 2.0);
      line(-0.62, -14, a * 0.2, 2.0);
    } else {
      const a = (1 - t) * 1.0;
      line(-0.62, 0, a * 0.9, 7.0);
      line(0.62, 0, a * 0.9, 7.0);
      line(0, 0, a, 11.0);
      line(Math.PI / 2, 0, a * 0.6, 4.0);
    }
    ctx.restore();
  }

  riftImpact(worldPos) {
    if (!worldPos || !this.camera) return;
    const v = worldPos.clone().project(this.camera);
    if (v.z > 1) return;
    this.impactFx = {
      x: (v.x * 0.5 + 0.5) * this.width,
      y: (-v.y * 0.5 + 0.5) * this.height,
      life: 0.38, max: 0.38,
    };
  }

  _drawImpactFx(dt) {
    if (!this.impactFx) return;
    const fx = this.impactFx;
    fx.life -= dt;
    if (fx.life <= 0) { this.impactFx = null; return; }
    const t = 1 - fx.life / fx.max;
    const ctx = this.ctx;
    const r = t < 0.24
      ? 12 + (t / 0.24) * 150
      : 162 - ((t - 0.24) / 0.76) * 148;
    const alpha = Math.pow(1 - t, 1.4);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.translate(fx.x, fx.y);
    ctx.shadowColor = 'rgba(150,235,255,0.95)';
    ctx.shadowBlur = 24;
    ctx.strokeStyle = `rgba(190,245,255,${alpha * 0.95})`;
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.arc(0, 0, Math.max(1, r), 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = `rgba(122,60,255,${alpha * 0.8})`;
    ctx.lineWidth = 8;
    ctx.beginPath(); ctx.arc(0, 0, Math.max(1, r * 0.8), 0, Math.PI * 2); ctx.stroke();
    ctx.shadowBlur = 0;
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + t * 2.4;
      const r0 = r * 0.3, r1 = r * (0.55 + (i % 3) * 0.12);
      ctx.strokeStyle = `rgba(205,250,255,${alpha * 0.7})`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }

  setTrail(points, active) {
    this.trailPoints = points || [];
    this.trailActive = active;
    if (active) this.trailFade = 1;
  }

  clearTrail() {
    this.trailPoints = [];
    this.trailActive = false;
    this.trailFade = 1;
  }

  drawTrail(dt) {
    const ctx = this.ctx;
    const needsOverlay = this.trailActive || this.trailFade > 0 || !!this.slashFx || !!this.skillFx || !!this.impactFx;
    if (!needsOverlay) {
      if (this._overlayDirty) {
        ctx.clearRect(0, 0, this.width, this.height);
        this.fx.style.display = 'none';
        this._overlayDirty = false;
      }
      return;
    }
    this.fx.style.display = 'block';
    this._overlayDirty = true;
    ctx.clearRect(0, 0, this.width, this.height);
    this._drawSlashFx(dt);
    this._drawSkillFx(dt);
    this._drawImpactFx(dt);
    if (this.trailActive && this.trailPoints.length > 1) {
      let len = 0;
      for (let i = 1; i < this.trailPoints.length; i++) {
        len += Math.hypot(
          this.trailPoints[i].x - this.trailPoints[i - 1].x,
          this.trailPoints[i].y - this.trailPoints[i - 1].y
        );
      }
      const reach = Math.min(MAX_REACH, Math.max(MIN_REACH, len * PX_TO_METERS));
      const el = this.$('draw-range');
      if (el) el.innerHTML = `咒距 <b>${Math.round(reach)}</b> m`;
    }
    if (!this.trailActive) {
      if (this.trailFade <= 0) return;
      this.trailFade -= dt * 3.4;
    }
    if (!this.trailPoints.length) return;
    const pts = this.trailPoints;
    const alpha = this.trailActive ? 1 : clamp(this.trailFade, 0, 1);
    if (alpha <= 0) return;

    const n = pts.length;
    const startIndex = Math.max(0, n - 170);
    const start = pts[startIndex];
    const end = pts[n - 1];

    let pathLen = 0;
    for (let i = Math.max(1, startIndex); i < n; i++) {
      pathLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    const disp = Math.hypot(end.x - start.x, end.y - start.y);
    const straight = pathLen > 1 ? clamp(disp / pathLen, 0, 1) : 1;
    let recentLen = 0;
    for (let i = n - 1; i > Math.max(0, n - 30); i--) {
      recentLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    }
    const speed = recentLen / 110;
    let pauseMs = 0;
    if (this.trailActive && Number.isFinite(end.t)) pauseMs = Math.max(0, performance.now() - end.t);
    const q = qualityRank();
    const comboLevel = Math.max(1, this.combo || 0);
    const comboGain = Math.min(1.65, 1 + (comboLevel - 1) * 0.055);
    const bright = (0.42 + straight * 0.58) * comboGain;
    const core = clamp(3.4 / (1 + speed * 0.62) + Math.min(2.4, pauseMs / 95), 1.1, 7.2);
    const now = performance.now();

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const grad = ctx.createLinearGradient(start.x, start.y, end.x, end.y);
    grad.addColorStop(0, 'rgba(94, 226, 255, 0.08)');
    grad.addColorStop(0.45, `rgba(120, 240, 255, ${0.42 + bright * 0.35})`);
    grad.addColorStop(0.8, `rgba(220, 150, 255, ${0.5 + bright * 0.3})`);
    grad.addColorStop(1, 'rgba(255, 255, 255, 1)');

    const strokePath = () => {
      ctx.beginPath();
      ctx.moveTo(start.x, start.y);
      for (let i = Math.max(1, startIndex); i < n; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.stroke();
    };

    if (q === 2) {
      ctx.save();
      ctx.globalAlpha = alpha * 0.1 * bright;
      ctx.strokeStyle = 'rgba(180, 100, 255, 0.8)';
      ctx.lineWidth = core * 1.8;
      ctx.translate(Math.sin(now * 0.021) * 1.8, Math.cos(now * 0.017) * 1.2);
      strokePath();
      ctx.restore();
    }

    ctx.strokeStyle = grad;
    ctx.shadowColor = 'rgba(130, 235, 255, 0.9)';
    ctx.globalAlpha = alpha * 0.16 * bright;
    ctx.shadowBlur = 10 + Math.min(18, pauseMs / 20);
    ctx.lineWidth = core * (q === 0 ? 2.2 : 4.2);
    strokePath();

    ctx.globalAlpha = alpha * 0.62 * bright;
    ctx.shadowBlur = 6 + Math.min(12, pauseMs / 30);
    ctx.lineWidth = core * 1.9;
    strokePath();

    ctx.globalAlpha = alpha * Math.min(1, 0.78 + bright * 0.22);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = comboLevel >= 3 ? 'rgba(255, 246, 220, 0.92)' : 'rgba(235,255,255,0.82)';
    ctx.lineWidth = Math.max(0.8, core * 0.55);
    strokePath();

    const star = (x, y, size, a) => {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.strokeStyle = 'rgba(230,255,255,0.95)';
      ctx.shadowColor = 'rgba(130,240,255,0.95)';
      ctx.shadowBlur = 12;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(x - size, y); ctx.lineTo(x + size, y);
      ctx.moveTo(x, y - size); ctx.lineTo(x, y + size);
      ctx.moveTo(x - size * 0.45, y - size * 0.45); ctx.lineTo(x + size * 0.45, y + size * 0.45);
      ctx.moveTo(x - size * 0.45, y + size * 0.45); ctx.lineTo(x + size * 0.45, y - size * 0.45);
      ctx.stroke();
      ctx.restore();
    };
    if (q > 0) {
      star(start.x, start.y, 5 + core * 1.2, alpha * 0.72 * bright);
      star(end.x, end.y, 8 + core * 1.8, alpha * 0.9 * bright);
    }

    const tip = ctx.createRadialGradient(end.x, end.y, 0, end.x, end.y, 18 + core * 4);
    tip.addColorStop(0, 'rgba(255,255,255,1)');
    tip.addColorStop(0.25, 'rgba(150,245,255,0.85)');
    tip.addColorStop(1, 'rgba(120,80,255,0)');
    ctx.fillStyle = tip;
    ctx.globalAlpha = alpha * 0.75 * bright;
    ctx.beginPath();
    ctx.arc(end.x, end.y, 18 + core * 4, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  setAmbientMode(mode) {
    document.body.dataset.mode = mode;
  }
}
