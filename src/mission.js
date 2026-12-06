import * as THREE from 'three';
import { Progression } from './progression.js';
import { CrystalPickups } from './crystals.js';
import { AscensionTower } from './ascension.js';
import { ART } from './art.js';

const UPGRADES = [
  { key: 'damage', title: '斬擊傷害', desc: '提高破壞效率與斬擊距離；Lv3 可擊碎升空塔。' },
  { key: 'energy', title: '飛行能量上限', desc: '解鎖飛行後生效；提高飛行能量上限。' },
  { key: 'speed', title: '移動速度', desc: '地面與飛行移動速度提升。' },
];

export class Mission {
  constructor({ scene, camera, player, city, effects, audio, ui, pauseGame, resumeGame }) {
    this.scene = scene;
    this.camera = camera;
    this.player = player;
    this.city = city;
    this.effects = effects;
    this.audio = audio;
    this.ui = ui;
    this.pauseGame = pauseGame;
    this.resumeGame = resumeGame;

    this.progression = new Progression();
    this.crystals = new CrystalPickups(scene, camera, (n) => this.addCrystals(n));
    this.tower = new AscensionTower(scene, {
      destroyed: this.progression.towerDestroyed,
      damageLevel: this.progression.damage,
    });
    this.upgradeOpen = false;
    this.unlockTimer = 0;
    this.bind();
    this.applyMeta();
    this.render();
    const glyph = document.querySelector('.crystal-glyph');
    if (glyph) {
      glyph.textContent = '';
      glyph.classList.add('art');
      glyph.style.backgroundImage = `url("${ART.starCrystal}")`;
      glyph.style.backgroundSize = 'contain';
      glyph.style.backgroundRepeat = 'no-repeat';
      glyph.style.backgroundPosition = 'center';
      glyph.style.width = '18px';
      glyph.style.height = '18px';
      glyph.style.display = 'inline-block';
    }
  }

  bind() {
    this.$ = (id) => document.getElementById(id);
    this.$('upgrade-open')?.addEventListener('click', () => this.openUpgrade());
    this.$('upgrade-btn')?.addEventListener('click', () => this.openUpgrade());
    this.$('upgrade-close')?.addEventListener('click', () => this.closeUpgrade());
    this.$('reset-progress')?.addEventListener('click', () => this.resetProgress());
    document.querySelectorAll('#upgrade [data-upgrade]').forEach((btn) => {
      btn.addEventListener('click', () => this.buy(btn.dataset.upgrade));
    });
    this._onKey = (e) => {
      if (e.code === 'KeyU') {
        e.preventDefault();
        e.stopPropagation();
        if (this.upgradeOpen) this.closeUpgrade();
        else this.openUpgrade();
      } else if (e.code === 'Escape' && this.upgradeOpen) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.closeUpgrade();
      }
    };
    document.addEventListener('keydown', this._onKey, true);
  }

  applyMeta() {
    this.player.flightUnlocked = this.progression.flightUnlocked;
    this.player.flightMax = this.progression.energyMax;
    this.player.speedScale = this.progression.speedScale;
    this.player.flightEnergy = Math.min(
      this.player.flightMax,
      Math.max(this.player.flightEnergy || 0, this.progression.flightUnlocked ? this.progression.energyMax : 0)
    );
    this.tower.setDamageLevel(this.progression.damage);
  }

  addCrystals(n) {
    if (!n) return;
    this.progression.addCrystals(n);
    this.render();
  }

  setSurfaceVisible(visible) {
    if (this.tower && !this.tower.destroyed) this.tower.group.visible = visible;
  }

  canUltimate() {
    const p = this.progression;
    return p.damage >= 5 && p.energy >= 5 && p.speed >= 5;
  }

  tryUltimate() {
    if (!this.canUltimate()) {
      this.ui.toast('終焉 · 未解鎖', '斬擊、飛行、速度三項都要滿級');
      return true;
    }
    if (!this.moonGate?.moonMode) {
      this.ui.toast('終焉 · 無法鎖定', '必須在月球面對地球');
      return true;
    }
    if (this.moonGate.earthSplit) {
      this.ui.toast('地球已經裂開了', '終焉已釋放');
      return true;
    }
    if (this.moonGate.ultimatePhase !== 'idle') {
      this.ui.toast('終焉 · 詠唱中', '等待能量刃命中地球');
      return true;
    }
    this.moonGate.startUltimate();
    return true;
  }

  onBuildingCut(b) {
    if (!b || b._crystalDropped) return;
    b._crystalDropped = true;
    const amount = 4 + this.progression.damage;
    const pos = new THREE.Vector3(b.cx, (b.baseY || 0) + 2.5, b.cz);
    this.crystals.spawn(pos, amount, 3);
  }

  raycastTower(origin, dir, range) {
    return this.tower.raycast(origin, dir, range);
  }

  tryTowerHit(normal, point, camera, reach) {
    const result = this.tower.tryHit(normal, point, camera, reach);
    if (!result) return false;
    if (result.blocked) {
      this.ui.toast('升空塔 · 護盾', '需要斬擊傷害 Lv3 才能擊碎');
      this.effects?.sparks?.(new THREE.Vector3(this.tower.box.getCenter(new THREE.Vector3()).x, 5, this.tower.box.getCenter(new THREE.Vector3()).z), 0x9fe8ff, 8, 6);
      this.audio?.impact?.(0.15);
      return true;
    }
    if (result.destroyed) this.destroyTower(result);
    return true;
  }

  destroyTower(result) {
    const unlocked = this.progression.unlockFlight();
    this.applyMeta();
    this.crystals.spawn(new THREE.Vector3(result.centerX, 8, result.centerZ), 300, 14);
    this.effects?.skillBurst?.(result.position, 0x9fe8ff, 2.2, 1.8);
    this.effects?.shockwave?.(result.position, new THREE.Vector3(0, 1, 0), 0x9fe8ff, 5.2, 0.65, 0.2);
    this.effects?.shards?.(result.position, 0x9fe8ff, 18, 1.4);
    this.effects?.sparks?.(result.position, 0xb9f6ff, 24, 12);
    this.ui?.flashScreen?.(0.4);
    this.effects?.shake?.add?.(0.6);
    this.audio?.skillUnlock?.();
    this.showUnlock('已解鎖空間飛行', '按住 F 向上推進 · 消耗飛行能量');
    this.ui.toast('升空塔已擊碎', '飛行能力永久開啟');
    this.render();
    return unlocked;
  }

  buy(kind) {
    const p = this.progression;
    if (kind === 'energy' && !p.flightUnlocked) {
      this.ui.toast('尚未解鎖', '先擊碎升空塔解鎖飛行');
      return;
    }
    if (p[kind] >= 5) {
      this.ui.toast('已達上限', '這項升級已滿級');
      return;
    }
    const cost = p.cost(kind);
    if (p.crystals < cost) {
      this.ui.toast('水晶不足', `需要 ${cost} 顆空間能量水晶`);
      return;
    }
    if (!p.upgrade(kind)) return;
    this.applyMeta();
    if (kind === 'damage') this.tower.setDamageLevel(p.damage);
    this.audio?.click?.();
    const title = UPGRADES.find((u) => u.key === kind)?.title || kind;
    if (kind === 'damage') {
      this.ui.toast(`斬擊傷害 Lv${p.damage}`, `斬擊範圍提升至 ${p.slashRange}m`);
    } else {
      this.ui.toast(`${title}提升`, `目前 Lv${p[kind]} / 5`);
    }
    this.render();
  }

  openUpgrade() {
    if (this.upgradeOpen) return;
    if (!document.body.classList.contains('playing')) return;
    this.upgradeOpen = true;
    this.pauseGame?.();
    this.$('pause')?.classList.add('hidden');
    this.$('upgrade')?.classList.remove('hidden');
    this.render();
  }

  closeUpgrade() {
    if (!this.upgradeOpen) return;
    this.upgradeOpen = false;
    this.$('upgrade')?.classList.add('hidden');
    this.resumeGame?.();
  }

  render() {
    const p = this.progression;
    const $ = this.$;
    const crystal = $('crystal-count');
    if (crystal) crystal.textContent = p.crystals;
    const panelCrystal = $('upgrade-crystals');
    if (panelCrystal) panelCrystal.textContent = p.crystals;
    if ($('meta-damage')) $('meta-damage').textContent = `傷害 Lv${p.damage} · ${p.slashRange}m`;
    if ($('meta-flight')) $('meta-flight').textContent = p.flightUnlocked ? '飛行 已解鎖' : '飛行 未解鎖';
    if ($('meta-tower')) {
      $('meta-tower').textContent = p.towerDestroyed
        ? '升空塔 已擊碎'
        : (p.damage >= 3 ? '升空塔 可擊碎' : '升空塔 需傷害 Lv3');
      $('meta-tower').classList.toggle('ready', p.damage >= 3 && !p.towerDestroyed);
    }
    if ($('flight-energy-hud')) $('flight-energy-hud').classList.toggle('hidden', !p.flightUnlocked);
    for (const u of UPGRADES) {
      const level = p[u.key];
      const cost = p.cost(u.key);
      const locked = u.key === 'energy' && !p.flightUnlocked;
      const el = $(`up-${u.key}`);
      if (!el) continue;
      const levelEl = el.querySelector('.up-level');
      const costEl = el.querySelector('.up-cost');
      const btn = el.querySelector('button');
      if (levelEl) levelEl.textContent = level >= 5 ? 'Lv5 / MAX' : `Lv${level} / 5`;
      if (costEl) costEl.textContent = locked ? '飛行未解鎖' : cost == null ? '已滿級' : `需要 ${cost} 水晶`;
      if (btn) {
        btn.disabled = locked || cost == null || p.crystals < cost;
        btn.textContent = locked ? '未解鎖' : cost == null ? 'MAX' : '升級';
      }
      el.classList.toggle('locked', locked);
      el.classList.toggle('maxed', cost == null);
    }
    this.updateEnergy();
  }

  updateEnergy() {
    const p = this.progression;
    const max = p.energyMax;
    const energy = Math.max(0, Math.min(max, this.player.flightEnergy || 0));
    const bar = this.$('flight-energy-bar');
    const text = this.$('flight-energy-text');
    if (bar) bar.style.width = `${(energy / max) * 100}%`;
    if (text) text.textContent = `${Math.round(energy)} / ${max}`;
    this.$('flight-energy-hud')?.classList.toggle('hidden', !p.flightUnlocked);
  }

  update(dt) {
    this.crystals.update(dt);
    this.tower.update(dt, performance.now() / 1000);
    this.updateEnergy();
    if (this.unlockTimer > 0) {
      this.unlockTimer -= dt;
      if (this.unlockTimer <= 0) this.$('unlock-banner')?.classList.add('hidden');
    }
  }

  showUnlock(title, sub) {
    const el = this.$('unlock-banner');
    if (!el) return;
    const t = el.querySelector('b');
    const spans = el.querySelectorAll('span');
    const s = spans[spans.length - 1];
    if (t) t.textContent = title;
    if (s) s.textContent = sub;
    el.classList.remove('hidden');
    this.unlockTimer = 4.5;
  }

  enableDevMode() {
    this.progression.enableDevMode();
    this.applyMeta();
    this.tower.hide();
    document.body.classList.add('dev-mode');
    this.showUnlock('DEVELOPER MODE', '全滿級 · 水晶 9999 · 飛行已解鎖');
    this.ui.toast('DEVELOPER MODE', '全滿級已啟用');
    this.render();
  }

  resetProgress() {
    if (!window.confirm('確定要重置 Mission 1 的全部進度嗎？')) return;
    try { localStorage.removeItem('arcane-mission1-v1'); } catch { /* ignore */ }
    try { localStorage.removeItem('arcane-buildings-cut'); } catch { /* ignore */ }
    location.reload();
  }
}
