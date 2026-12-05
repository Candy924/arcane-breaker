const CHUNK = 54;
const RADIUS = 12;
const MAX_BUILDINGS = 1200;
const rand = (a, b) => a + Math.random() * (b - a);

function hash(cx, cz, k) {
  let h = (cx * 374761393 + cz * 668265263 + k * 1442695040) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function rngFor(cx, cz, k) {
  let a = hash(cx, cz, k) || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Endless outer districts. Chunks are generated around the player and added
 * to the same City fragment tree, so every streaming building is fully cuttable.
 */
export class CityStreamer {
  constructor(city, player) {
    this.city = city;
    this.player = player;
    this.seen = new Set();
    this.queue = [];
    this.timer = 0;
    this.generated = 0;
    this.streamedBuildings = [];
    this.update(0, true);
  }

  update(dt, force = false) {
    this.timer -= dt;
    if (this.timer > 0 && !force) return;
    this.timer = 0.35;

    const px = this.player?.pos?.x ?? 0;
    const pz = this.player?.pos?.z ?? 64;
    const pcx = Math.floor(px / CHUNK);
    const pcz = Math.floor(pz / CHUNK);
    for (let dz = -RADIUS; dz <= RADIUS; dz++) {
      for (let dx = -RADIUS; dx <= RADIUS; dx++) {
        const cx = pcx + dx;
        const cz = pcz + dz;
        const key = `${cx}:${cz}`;
        if (this.seen.has(key)) continue;
        this.seen.add(key);
        const wx = cx * CHUNK + CHUNK * 0.5;
        const wz = cz * CHUNK + CHUNK * 0.5;
        if (Math.hypot(wx, wz) < 96) continue;
        const count = 8 + (hash(cx, cz, 99) % 5);
        for (let k = 0; k < count; k++) this.queue.push({ cx, cz, k });
      }
    }

    let budget = force ? 200 : 6;
    while (budget-- > 0 && this.queue.length && this.generated < MAX_BUILDINGS) {
      const q = this.queue.shift();
      this.spawn(q.cx, q.cz, q.k);
    }

    if (this.streamedBuildings) {
      for (let i = this.streamedBuildings.length - 1; i >= 0; i--) {
        const b = this.streamedBuildings[i];
        const d = Math.hypot(b.cx - px, b.cz - pz);
        if (d > 780) {
          this.city.removeBuilding(b);
          this.seen.delete(b.streamChunk);
          this.streamedBuildings.splice(i, 1);
          this.generated = Math.max(0, this.generated - 1);
        } else if (!b.cut) {
          b.root.visible = d < 620;
        }
      }
    }
  }

  spawn(cx, cz, k) {
    const r = rngFor(cx, cz, k + 1);
    const tower = r() < 0.2;
    const style = Math.floor(r() * 5);
    const school = this.generated > 0 && this.generated % 37 === 0;
    const gx = k % 4;
    const gz = Math.floor(k / 4);
    const x = school ? cx * CHUNK + 27 : cx * CHUNK + 13.5 + gx * 7.5 + rand(-0.8, 0.8);
    const z = school ? cz * CHUNK + 27 : cz * CHUNK + 14 + gz * 10 + rand(-0.8, 0.8);
    if (Math.hypot(x, z) < 92) return;
    const def = {
      x, z,
      vw: school ? 8 : 3 + Math.floor(r() * 2),
      vd: school ? 6 : 3 + Math.floor(r() * 2),
      vh: school ? 7 : tower ? 13 + Math.floor(r() * 15) : 6 + Math.floor(r() * 10),
      s: style,
      tower: tower && !school,
      material: ['concrete', 'stone', 'wood', 'glass', 'metal'][style % 5],
      school,
      name: school ? `市立外環小學 ${this.generated + 1}` : `外環 ${cx + 40}-${cz + 40} · ${k + 1}`,
    };
    this.city.addBuilding(def);
    const b = this.city.buildings[this.city.buildings.length - 1];
    b.streamed = true;
    b.streamChunk = `${cx}:${cz}`;
    this.streamedBuildings.push(b);
    this.generated++;
  }
}
