/**
 * Optional webcam hand control.
 *
 * Pose: thumb + index + middle extended, ring + pinky folded.
 * Swipe the index fingertip in the direction of the desired cut.
 * Everything runs locally; frames are never uploaded by this app.
 */
export class HandGestureCamera {
  constructor({ video, onSwipe, onStatus }) {
    this.video = video;
    this.onSwipe = onSwipe;
    this.onStatus = onStatus || (() => {});
    this.enabled = false;
    this.ready = false;
    this.stream = null;
    this.landmarker = null;
    this.raf = 0;
    this.lastVideoTime = -1;
    this.history = [];
    this.armed = true;
    this.cooldown = 0;
    this.gestureWas = false;
    this.lostAt = 0;
  }

  async enable() {
    if (this.enabled) return;
    this.enabled = true;
    this.onStatus('正在開啟攝影機…', 'loading');
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('這個瀏覽器不支援攝影機');
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      this.video.srcObject = this.stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();
      this.video.classList.add('on');
      this.onStatus('正在載入手勢模型…', 'loading');

      const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
      const fileset = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
      );
      const create = (delegate) => vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
          delegate,
        },
        runningMode: 'VIDEO',
        numHands: 1,
        minHandDetectionConfidence: 0.55,
        minHandPresenceConfidence: 0.55,
        minTrackingConfidence: 0.55,
      });
      try {
        this.landmarker = await create('GPU');
      } catch {
        this.landmarker = await create('CPU');
      }
      this.ready = true;
      this.onStatus('攝影機就緒：伸出拇指、食指、中指，朝想斬的方向滑動。', 'ready');
      this.loop();
    } catch (err) {
      this.disable(false);
      this.onStatus(`攝影機／模型無法啟動：${err?.message || err}`, 'error');
    }
  }

  disable(update = true) {
    this.enabled = false;
    this.ready = false;
    cancelAnimationFrame(this.raf);
    if (this.stream) for (const t of this.stream.getTracks()) t.stop();
    this.stream = null;
    if (this.video) {
      this.video.srcObject = null;
      this.video.classList.remove('on');
    }
    this.landmarker?.close?.();
    this.landmarker = null;
    this.history = [];
    if (update) this.onStatus('攝影機手勢已關閉。', 'off');
  }

  fingerState(lm) {
    const d = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y, (lm[a].z || 0) - (lm[b].z || 0));
    const thumb = d(4, 0) > d(2, 0) * 1.15;
    const index = d(8, 0) > d(6, 0) * 1.18;
    const middle = d(12, 0) > d(10, 0) * 1.18;
    const ring = d(16, 0) > d(14, 0) * 1.12;
    const pinky = d(20, 0) > d(18, 0) * 1.12;
    return { thumb, index, middle, ring, pinky };
  }

  loop() {
    if (!this.enabled || !this.ready) return;
    this.raf = requestAnimationFrame(() => this.loop());
    const now = performance.now();
    if (this.cooldown > 0) this.cooldown -= 16;
    if (this.video.readyState < 2) return;
    if (this.video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = this.video.currentTime;

    let result;
    try {
      result = this.landmarker.detectForVideo(this.video, now);
    } catch { return; }
    const lm = result?.landmarks?.[0];
    if (!lm) {
      this.gestureWas = false;
      this.history = [];
      if (now - this.lostAt > 700) this.onStatus('攝影機已開啟，等待手勢…', 'ready');
      return;
    }
    this.lostAt = now;
    const f = this.fingerState(lm);
    const pose = f.thumb && f.index && f.middle && !f.ring && !f.pinky;

    if (!pose) {
      this.gestureWas = false;
      this.history = [];
      this.armed = true;
      return;
    }

    if (!this.gestureWas) {
      this.gestureWas = true;
      this.history = [];
    }
    const x = (1 - lm[8].x) * window.innerWidth;
    const y = lm[8].y * window.innerHeight;
    this.history.push({ x, y, t: now });
    while (this.history.length && now - this.history[0].t > 420) this.history.shift();

    if (!this.armed || this.cooldown > 0 || this.history.length < 4) return;
    const a = this.history[0];
    const b = this.history[this.history.length - 1];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const dt = b.t - a.t;
    if (dist > Math.min(window.innerWidth, window.innerHeight) * 0.11 && dt > 55 && dt < 430) {
      this.armed = false;
      this.cooldown = 750;
      const pts = this.history.map((p) => ({ x: p.x, y: p.y }));
      this.onSwipe(pts);
      this.onStatus('手勢斬擊！', 'ready');
    }
  }
}
