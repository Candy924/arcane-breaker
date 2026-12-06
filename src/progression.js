const KEY = 'arcane-mission1-v1';

const COSTS = {
  damage: [40, 90, 160, 260],
  energy: [60, 120, 200, 320],
  speed: [30, 70, 140, 240],
};

const MAX = { damage: 5, energy: 5, speed: 5 };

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
    return 100 + this.energy * 25;
  }

  get speedScale() {
    return 1 + (this.speed - 1) * 0.08;
  }

  get damageLabel() {
    return `Lv${this.damage}`;
  }

  unlockFlight() {
    if (this.flightUnlocked) return false;
    this.flightUnlocked = true;
    this.towerDestroyed = true;
    this.save();
    return true;
  }
}
