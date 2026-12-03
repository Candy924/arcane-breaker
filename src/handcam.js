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
    this.lastHint = 0;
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
    const v = (a, b) => ({ x: lm[a].x - lm[b].x, y: lm[a].y - lm[b].y, z: (lm[a].z || 0) - (lm[b].z || 0) });
    const angle = (a, b, c) => {
      const p = v(a, b), q = v(c, b);
      const dot = p.x * q.x + p.y * q.y + p.z * q.z;
      const lp = Math.hypot(p.x, p.y, p.z), lq = Math.hypot(q.x, q.y, q.z);
      if (lp < 1e-6 || lq < 1e-6) return 180;
      return Math.acos(Math.max(-1, Math.min(1, dot / (lp * lq)))) * 180 / Math.PI;
    };
    const d = (a, b) => Math.hypot(lm[a].x - lm[b].x, lm[a].y - lm[b].y, (lm[a].z || 0) - (lm[b].z || 0));
    const thumb = angle(1, 2, 4) > 138 || d(4, 0) > d(2, 0) * 1.08;
    const index = angle(5, 6, 8) > 145 && d(8, 0) > d(6, 0) * 1.02;
    const middle = angle(9, 10, 12) > 145 && d(12, 0) > d(10, 0) * 1.02;
    const ring = angle(13, 14, 16) > 155;
    const pinky = angle(17, 18, 20) > 155;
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
      if (now - this.lastHint > 600) {
        this.lastHint = now;
        this.onStatus(
          `偵測到手：拇指${f.thumb ? '✓' : '×'} 食指${f.index ? '✓' : '×'} 中指${f.middle ? '✓' : '×'} 無名指${f.ring ? '伸出' : '收起'} 小指${f.pinky ? '伸出' : '收起'}`,
          'ready'
        );
      }
      return;
    }

    if (!this.gestureWas) {
      this.gestureWas = true;
      this.history = [];
      this.onStatus('手勢正確，朝想斬的方向滑動！', 'ready');
    }
    const palmX = (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5;
    const palmY = (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5;
    const x = (1 - palmX) * window.innerWidth;
    const y = palmY * window.innerHeight;
    this.history.push({ x, y, t: now });
    while (this.history.length && now - this.history[0].t > 620) this.history.shift();

    if (!this.armed || this.cooldown > 0 || this.history.length < 4) return;
    const a = this.history[0];
    const b = this.history[this.history.length - 1];
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const dt = b.t - a.t;
    if (dist > Math.min(window.innerWidth, window.innerHeight) * 0.06 && dt > 45 && dt < 620) {
      this.armed = false;
      this.cooldown = 750;
      const pts = this.history.map((p) => ({ x: p.x, y: p.y, t: p.t }));
      this.onSwipe(pts);
      this.onStatus('手勢斬擊！', 'ready');
    }
  }
}
