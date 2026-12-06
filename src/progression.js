const KEY = 'arcane-mission1-v1';

const COSTS = {
  damage: [80, 200, 420, 800],
  energy: [120, 240, 420, 700],
  speed: [60, 140, 280, 520],
};

const MAX = { damage: 5, energy: 5, speed: 5 };
const RANGE = [16, 28, 52, 82, 140];

function read() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!raw || typeof raw !== 'object') return null;
    return raw;
  } catch {
    return null;
  }
}

export class Progression {
  constructor() {
    const saved = read() || {};
    this.crystals = Math.max(0, Math.floor(Number(saved.crystals) || 0));
    this.damage = this.clampLevel('damage', saved.damage ?? 1);
    this.energy = this.clampLevel('energy', saved.energy ?? 0);
    this.speed = this.clampLevel('speed', saved.speed ?? 1);
    this.flightUnlocked = !!saved.flightUnlocked;
    this.towerDestroyed = !!saved.towerDestroyed;
    if (this.flightUnlocked) this.towerDestroyed = true;
  }

  clampLevel(kind, value) {
    const n = Math.floor(Number(value));
    return Math.min(MAX[kind], Math.max(kind === 'energy' ? 0 : 1, Number.isFinite(n) ? n : 0));
  }

  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({
        crystals: this.crystals,
        damage: this.damage,
        energy: this.energy,
        speed: this.speed,
        flightUnlocked: this.flightUnlocked,
        towerDestroyed: this.towerDestroyed,
      }));
    } catch { /* ignore */ }
  }

  addCrystals(n) {
    const add = Math.max(0, Math.floor(Number(n) || 0));
    if (!add) return 0;
    this.crystals += add;
    this.save();
    return add;
  }

  cost(kind) {
    const level = this[kind];
    if (!(kind in COSTS) || level >= MAX[kind]) return null;
    return COSTS[kind][level - (kind === 'energy' ? 0 : 1)];
  }

  canUpgrade(kind) {
    if (!(kind in COSTS) || this[kind] >= MAX[kind]) return false;
    if (kind === 'energy' && !this.flightUnlocked) return false;
    const cost = this.cost(kind);
    return cost !== null && this.crystals >= cost;
  }

  upgrade(kind) {
    if (!this.canUpgrade(kind)) return false;
    const cost = this.cost(kind);
    this.crystals -= cost;
    this[kind] += 1;
    this.save();
    return true;
  }

  get energyMax() {
    return 180 + this.energy * 30;
  }

  get slashRange() {
    return RANGE[this.damage - 1];
  }

  get rangeFactor() {
    return this.slashRange / RANGE[RANGE.length - 1];
  }

  get speedScale() {
    return 1 + (this.speed - 1) * 0.08;
  }

  get damageLabel() {
    return `Lv${this.damage} · ${this.slashRange}m`;
  }

  unlockFlight() {
    if (this.flightUnlocked) return false;
    this.flightUnlocked = true;
    this.towerDestroyed = true;
    this.save();
    return true;
  }

  enableDevMode() {
    this.crystals = 9999;
    this.damage = 5;
    this.energy = 5;
    this.speed = 5;
    this.flightUnlocked = true;
    this.towerDestroyed = true;
    this.save();
  }
}
