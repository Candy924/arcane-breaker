/* ============================================================
   Gesture recognition
   - one spell only: a single blade line
   - the screen-space direction becomes the cut's orientation
   - speed -> sharpness, stroke length -> reach
   ============================================================ */

export const SPELLS = {
  straight: {
    key: 'straight',
    name: '裂空斬',
    type: '一刀',
    en: 'RIFT SLASH',
    color: 0xaefcff,
    accent: 0xfff1b8,
    blurb: '一刀；斜切、直切、橫切都由你的手勢決定',
  },
};

const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;

/** Screen-space gesture length -> world reach. 5 px = 1 m. */
export const PX_TO_METERS = 0.4;
export const MIN_REACH = 16;
export const MAX_REACH = 360;

function angleWrap(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}

/* resample a polyline at even arc-length intervals */
function resample(points, count) {
  if (points.length < 2) return points.slice();
  const segs = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    if (d <= 0.0001) continue;
    segs.push({ a: points[i - 1], b: points[i], d, start: total });
    total += d;
  }
  if (total < 1) return points.slice();
  const out = [];
  let segIndex = 0;
  for (let i = 0; i < count; i++) {
    const target = (i / (count - 1)) * total;
    while (segIndex < segs.length - 1 && target > segs[segIndex].start + segs[segIndex].d) segIndex++;
    const s = segs[segIndex];
    const t = clamp((target - s.start) / s.d, 0, 1);
    out.push({
      x: lerp(s.a.x, s.b.x, t),
      y: lerp(s.a.y, s.b.y, t),
      t: lerp(s.a.t, s.b.t, t),
    });
  }
  return out;
}

function directionLabel(dx, dy) {
  if (Math.hypot(dx, dy) < 24) return '環繞';
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg < 0) deg += 360;
  const names = [
    [0, '右', '→'], [45, '右下', '↘'], [90, '下', '↓'], [135, '左下', '↙'],
    [180, '左', '←'], [225, '左上', '↖'], [270, '上', '↑'], [315, '右上', '↗'],
  ];
  let best = names[0], bestD = 999;
  for (const n of names) {
    let d = Math.abs(deg - n[0]);
    d = Math.min(d, 360 - d);
    if (d < bestD) { bestD = d; best = n; }
  }
  return `${best[2]} ${best[1]}`;
}

export function analyzeGesture(rawPoints) {
  if (!rawPoints || rawPoints.length < 3) return null;

  // strip duplicate / jitter samples but preserve the final endpoint
  const points = [];
  for (const p of rawPoints) {
    if (!points.length || Math.hypot(p.x - points[points.length - 1].x, p.y - points[points.length - 1].y) > 2.5) {
      points.push(p);
    }
  }
  if (points.length < 3) return null;
  const last = rawPoints[rawPoints.length - 1];
  if (points[points.length - 1] !== last) points.push(last);

  const first = points[0];
  const end = points[points.length - 1];
  const duration = Math.max(16, end.t - first.t);

  let length = 0;
  let peakSpeed = 0;
  for (let i = 1; i < points.length; i++) {
    const d = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    length += d;
    const segDt = Math.max(1, points[i].t - points[i - 1].t);
    peakSpeed = Math.max(peakSpeed, (d / segDt) * 1000);
    // speed over an ~80 ms window
    let j = i;
    let dd = 0;
    while (j > 0 && points[i].t - points[j - 1].t < 85) {
      j--;
      dd += Math.hypot(points[j + 1].x - points[j].x, points[j + 1].y - points[j].y);
    }
    const dt = Math.max(16, points[i].t - points[j].t);
    peakSpeed = Math.max(peakSpeed, (dd / dt) * 1000);
  }
  peakSpeed = Math.max(peakSpeed, (length / duration) * 1000);
  const dx = end.x - first.x;
  const dy = end.y - first.y;
  const displacement = Math.hypot(dx, dy);
  const straightness = clamp(displacement / Math.max(1, length), 0, 1);
  const speed = (length / duration) * 1000;

  const sampled = resample(points, Math.min(28, Math.max(8, Math.floor(length / 18))));
  // light smoothing removes sensor jitter before measuring curvature
  const smooth = sampled.map((p, i) => {
    if (i === 0 || i === sampled.length - 1) return p;
    return {
      x: (sampled[i - 1].x + p.x * 2 + sampled[i + 1].x) / 4,
      y: (sampled[i - 1].y + p.y * 2 + sampled[i + 1].y) / 4,
      t: p.t,
    };
  });
  let totalTurn = 0;
  let reversals = 0;
  let maxTurn = 0;
  let sharpTurns = 0;
  let prevTurn = 0;
  const dirs = [];
  for (let i = 1; i < smooth.length; i++) {
    dirs.push(Math.atan2(smooth[i].y - smooth[i - 1].y, smooth[i].x - smooth[i - 1].x));
  }
  for (let i = 1; i < dirs.length; i++) {
    const turn = angleWrap(dirs[i] - dirs[i - 1]);
    const at = Math.abs(turn);
    if (at > maxTurn) maxTurn = at;
    if (at > 0.95) sharpTurns++;
    if (at > 0.14) totalTurn += at;
    if (at > 0.62 && Math.abs(prevTurn) > 0.62 && Math.sign(turn) !== Math.sign(prevTurn)) {
      reversals++;
    }
    if (at > 0.62) prevTurn = turn;
  }

  const closure = displacement / Math.max(1, length);
  const netTurn = dirs.length > 1 ? Math.abs(angleWrap(dirs[dirs.length - 1] - dirs[0])) : 0;
  const curvePercent = Math.round(clamp(
    (1 - straightness) * 60 + Math.min(totalTurn, 4.2) * 6 + Math.min(netTurn, Math.PI) * 18,
    0, 99
  ));

  // -- one spell: this is a blade, not a spell wheel -------------------
  const key = 'straight';

  // -- power ----------------------------------------------------------
  const speedNorm = clamp((peakSpeed - 650) / 3400, 0, 1);
  const lengthNorm = clamp((length - 100) / 650, 0, 1);
  const power = clamp(0.2 + speedNorm * 0.52 + lengthNorm * 0.28, 0.2, 1);
  const tier = power < 0.38 ? '微' : power < 0.58 ? '中' : power < 0.8 ? '強' : '極';
  const sharpness = clamp((peakSpeed - 550) / 3450, 0, 1);
  const reach = clamp(length * PX_TO_METERS, MIN_REACH, MAX_REACH);

  let dirX = dx, dirY = dy;
  if (displacement < 24 && sampled.length > 2) {
    dirX = sampled[sampled.length - 1].x - sampled[0].x;
    dirY = sampled[sampled.length - 1].y - sampled[0].y;
  }
  const dm = Math.hypot(dirX, dirY) || 1;

  return {
    spell: SPELLS[key],
    key,
    power,
    tier,
    sharpness,
    sharpPercent: Math.round(sharpness * 100),
    reach: Math.round(reach * 10) / 10,
    speed,
    peakSpeed,
    length,
    duration,
    straightness,
    curvature: 1 - straightness,
    curvePercent,
    totalTurn,
    netTurn,
    reversals,
    maxTurn,
    sharpTurns,
    closure,
    displacement,
    closed: closure < 0.3 && totalTurn > 4.4 && length > 180,
    zigzag: maxTurn > 1.05 && sharpTurns >= 2 && closure > 0.16 && closure < 0.88 && length > 170,
    spiral: closure < 0.3 && totalTurn > 8.4 && length > 340,
    start: { x: first.x, y: first.y },
    end: { x: end.x, y: end.y },
    direction: { x: dirX / dm, y: dirY / dm },
    directionLabel: directionLabel(dirX, dirY),
    sampleCount: points.length,
    points,
    pxPerSec: Math.round(peakSpeed),
  };
}

/* ============================================================
   Recorder — screen-space samples
   ============================================================ */
export class GestureRecorder {
  constructor() {
    this.active = false;
    this.points = [];
    this.start = null;
  }
  begin(x, y, t = performance.now()) {
    this.active = true;
    this.points = [{ x, y, t }];
    this.start = { x, y, t };
  }
  add(x, y, t = performance.now()) {
    if (!this.active) return;
    const last = this.points[this.points.length - 1];
    if (!last || Math.hypot(x - last.x, y - last.y) > 1.2 || t - last.t > 32) {
      this.points.push({ x, y, t });
      if (this.points.length > 500) this.points.shift();
    }
  }
  end(t = performance.now()) {
    if (!this.active) return null;
    this.active = false;
    if (this.points.length) this.points.push({ x: this.points[this.points.length - 1].x, y: this.points[this.points.length - 1].y, t });
    const pts = this.points;
    this.points = [];
    return pts;
  }
  get count() { return this.points.length; }
}

/* ============================================================
   Synthetic gestures for the demo / automated checks
   ============================================================ */
export function syntheticGesture(kind = 'straight', w = 1600, h = 900) {
  const cx = w * 0.5, cy = h * 0.5;
  const points = [];
  const push = (x, y, t) => points.push({ x, y, t });
  const duration = 240;
  if (kind === 'vertical') {
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      push(cx + Math.sin(t * 3) * 3, cy - 250 + 500 * t, duration * t);
    }
  } else if (kind === 'diagonal') {
    for (let i = 0; i <= 18; i++) {
      const t = i / 18;
      push(cx - 240 + 480 * t, cy - 210 + 420 * t, duration * t);
    }
  } else {
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      push(cx - 210 + 430 * t, cy + 8 * Math.sin(t * 3), duration * t);
    }
  }
  return points;
}
