/* ============================================================
   Procedural audio — no external assets
   ============================================================ */
export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.ready = false;
    this.noiseBuffer = null;
    this.ambientStarted = false;
  }

  init() {
    if (this.ready) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.62;
    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 18;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.22;
    this.master.connect(comp).connect(this.ctx.destination);

    const len = Math.floor(this.ctx.sampleRate * 2);
    this.noiseBuffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;

    this.ready = true;
    this.startAmbient();
  }

  setMuted(m) {
    this.muted = m;
    if (this.master) {
      this.master.gain.cancelScheduledValues(this.ctx.currentTime);
      this.master.gain.linearRampToValueAtTime(m ? 0 : 0.62, this.ctx.currentTime + 0.15);
    }
  }

  startAmbient() {
    if (this.ambientStarted || !this.ctx) return;
    this.ambientStarted = true;
    const t = this.ctx.currentTime;

    const droneGain = this.ctx.createGain();
    droneGain.gain.value = 0.035;
    droneGain.connect(this.master);
    for (const [f, g] of [[55, 0.6], [82.35, 0.28], [110, 0.16]]) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      const og = this.ctx.createGain();
      og.gain.value = g;
      o.connect(og).connect(droneGain);
      o.start(t);
    }

    // wind
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    lp.Q.value = 0.7;
    const windGain = this.ctx.createGain();
    windGain.gain.value = 0.016;
    src.connect(lp).connect(windGain).connect(this.master);
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.07;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 0.008;
    lfo.connect(lfoGain).connect(windGain.gain);
    src.start(t);
    lfo.start(t);
  }

  noise(duration, gain, { type = 'bandpass', f0 = 1000, f1 = 1000, Q = 0.8, attack = 0.005 } = {}) {
    if (!this.ready) return null;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = type;
    filter.Q.value = Q;
    filter.frequency.setValueAtTime(f0, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + duration + 0.05);
    return { src, filter, g };
  }

  tone(freq, endFreq, duration, gain, type = 'sine', delay = 0) {
    if (!this.ready) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + duration + 0.03);
  }

  whoosh(power = 0.5, kind = 'straight', sharpness = 0.5) {
    if (!this.ready) return;
    this.noise(0.2, 0.14 + power * 0.16, { type: 'bandpass', f0: 700 + sharpness * 900, f1: 3600, Q: 1.4 });
    this.tone(720 + power * 500, 210, 0.2, 0.035, 'sawtooth');
    if (sharpness > 0.3) {
      this.tone(2200 + sharpness * 1900, 900, 0.09, 0.018 + sharpness * 0.022, 'triangle');
    }
  }

  cut(sharpness = 0.5, blocks = 0, material = 'concrete') {
    if (!this.ready) return;
    const f0 = material === 'glass' ? 4600 : material === 'metal' ? 3400
      : material === 'wood' ? 760 : material === 'stone' ? 1500 : 1000 + sharpness * 2600;
    this.noise(0.13 + (1 - sharpness) * 0.12, 0.1 + sharpness * 0.07, {
      type: 'bandpass', f0, f1: material === 'glass' ? 1600 : 380, Q: 1.6,
    });
    if (material === 'glass') {
      this.tone(5200, 2600, 0.18, 0.03, 'triangle');
      this.tone(3600, 1800, 0.12, 0.02, 'sine');
    } else if (material === 'metal') {
      this.tone(2800, 1200, 0.16, 0.035, 'square');
    } else if (material === 'wood') {
      this.tone(240, 90, 0.2, 0.05, 'sine');
    } else if (sharpness > 0.35) {
      this.tone(1900 + sharpness * 2100, 1400, 0.07, 0.018 + sharpness * 0.02, 'triangle');
    }
    if (blocks > 12) this.tone(130, 48, 0.2, 0.04, 'sine');
    this.noise(0.24, 0.06, { type: 'lowpass', f0: 380, f1: 110, Q: 0.7 });
  }

  chunkImpact(intensity = 0.5, pan = 0) {
    if (!this.ready) return;
    this.noise(0.26 + intensity * 0.3, 0.07 + intensity * 0.1, {
      type: 'lowpass', f0: 520, f1: 90, Q: 0.8,
    });
    this.tone(95 - intensity * 20, 38, 0.22 + intensity * 0.15, 0.05 + intensity * 0.07, 'sine');
  }

  footstep(intensity = 0.5) {
    if (!this.ready) return;
    this.noise(0.07, 0.022 + intensity * 0.018, {
      type: 'bandpass', f0: 340 + Math.random() * 140, f1: 180, Q: 1.2,
    });
    this.tone(95 + Math.random() * 25, 60, 0.06, 0.018, 'sine');
  }

  jump() {
    if (!this.ready) return;
    this.noise(0.12, 0.025, { type: 'highpass', f0: 500, f1: 1200, Q: 0.6 });
  }

  land(intensity = 0.5) {
    if (!this.ready) return;
    this.noise(0.16, 0.04 + intensity * 0.04, { type: 'lowpass', f0: 420, f1: 90, Q: 0.8 });
    this.tone(105, 45, 0.14, 0.03 + intensity * 0.03, 'sine');
  }

  impact(power = 0.5) {
    if (!this.ready) return;
    this.noise(0.3 + power * 0.2, 0.16 + power * 0.18, { type: 'lowpass', f0: 1200, f1: 160, Q: 0.7 });
    this.tone(150, 42, 0.32 + power * 0.18, 0.13 + power * 0.1, 'sine');
    this.noise(0.09, 0.09 + power * 0.05, { type: 'highpass', f0: 2600, f1: 5200, Q: 0.6 });
  }

  zap() {
    if (!this.ready) return;
    this.tone(2200, 320, 0.12, 0.04, 'sawtooth');
    this.noise(0.09, 0.06, { type: 'highpass', f0: 3000, f1: 6000, Q: 0.8 });
  }

  boom() {
    if (!this.ready) return;
    this.tone(110, 28, 0.9, 0.22, 'sine');
    this.noise(1.1, 0.22, { type: 'lowpass', f0: 900, f1: 70, Q: 0.6 });
    this.noise(0.35, 0.08, { type: 'highpass', f0: 1500, f1: 4000, Q: 0.6 });
  }

  rumble() {
    if (!this.ready) return;
    this.noise(1.5, 0.15, { type: 'lowpass', f0: 150, f1: 45, Q: 0.6, attack: 0.05 });
    this.tone(60, 28, 1.2, 0.12, 'sine');
  }

  skillCast() {
    if (!this.ready) return;
    this.tone(150, 46, 0.75, 0.16, 'sawtooth');
    this.tone(680, 180, 0.55, 0.06, 'triangle', 0.02);
    this.noise(0.7, 0.18, { type: 'bandpass', f0: 1800, f1: 240, Q: 0.7, attack: 0.01 });
  }

  spatial() {
    if (!this.ready) return;
    this.noise(0.85, 0.18, { type: 'bandpass', f0: 2400, f1: 260, Q: 1.3, attack: 0.01 });
    this.tone(520, 72, 0.8, 0.1, 'sawtooth');
    this.tone(1600, 380, 0.45, 0.035, 'sine', 0.04);
  }

  riftCharge(duration = 0.55) {
    if (!this.ready) return;
    this.noise(duration, 0.12, { type: 'bandpass', f0: 160, f1: 720, Q: 1.4, attack: 0.06 });
    this.tone(72, 180, duration, 0.07, 'sawtooth');
    this.tone(320, 640, duration, 0.03, 'triangle', 0.05);
  }

  riftBlade() {
    if (!this.ready) return;
    this.noise(0.28, 0.2, { type: 'bandpass', f0: 2800, f1: 420, Q: 1.2, attack: 0.005 });
    this.tone(420, 62, 0.32, 0.12, 'sawtooth');
  }

  riftImpact() {
    if (!this.ready) return;
    this.tone(120, 26, 0.85, 0.22, 'sine');
    this.noise(0.65, 0.2, { type: 'lowpass', f0: 1200, f1: 80, Q: 0.7 });
    this.tone(1200, 220, 0.24, 0.055, 'square');
  }

  skillUnlock() {
    if (!this.ready) return;
    this.tone(523, 1046, 0.75, 0.075, 'triangle');
    this.tone(659, 1318, 0.9, 0.05, 'sine', 0.08);
    this.tone(784, 1568, 1.1, 0.04, 'sine', 0.16);
    this.noise(0.5, 0.025, { type: 'highpass', f0: 2400, f1: 6000, Q: 0.7 });
  }

  click() {
    if (!this.ready) return;
    this.tone(900, 620, 0.07, 0.025, 'sine');
  }

  menu() {
    if (!this.ready) return;
    this.tone(420, 210, 0.16, 0.03, 'triangle');
    this.noise(0.18, 0.02, { type: 'lowpass', f0: 500, f1: 150, Q: 0.7 });
  }
}
