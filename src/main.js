import * as THREE from 'three';
import { World } from './world.js';
import { City } from './city.js';
import { Effects } from './effects.js';
import { Player } from './player.js';
import { SpellSystem } from './spells.js';
import { UI } from './ui.js';
import { Audio } from './audio.js';
import { Physics } from './physics.js';
import { analyzeGesture, syntheticGesture } from './gesture.js';
import { CloudUpdate } from './update.js';
import { CityStreamer } from './streamer.js';
import { HandGestureCamera } from './handcam.js';
import { SKILLS } from './skills.js';
import { Mission } from './mission.js';
import { Atmosphere } from './atmosphere.js';
import { MoonGate } from './moon.js';

const params = new URLSearchParams(location.search);
const AUTO = params.get('auto') === '1';
const DESKTOP = params.get('desktop') === '1';
const DEMO = params.get('demo');
const QUALITY = params.get('quality');
const IS_TOUCH = (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) || ('ontouchstart' in window);
const QUALITY_KEY = 'arcane-breaker-quality';
const SHAKE_KEY = 'arcane-breaker-shake';
let savedQuality = null;
try { savedQuality = localStorage.getItem(QUALITY_KEY); } catch { /* ignore */ }
const VALID_QUALITY = (q) => q === 'high' || q === 'medium' || q === 'low' || (DESKTOP && q === 'ultra');
const INITIAL_QUALITY = VALID_QUALITY(QUALITY)
  ? QUALITY
  : VALID_QUALITY(savedQuality)
    ? savedQuality
    : IS_TOUCH ? 'low' : DESKTOP ? 'high' : 'medium';
const HIGH_QUALITY = INITIAL_QUALITY === 'high' || INITIAL_QUALITY === 'ultra';
const ULTRA_QUALITY = INITIAL_QUALITY === 'ultra';
const LOW_QUALITY = INITIAL_QUALITY === 'low';
if (DESKTOP) document.body.classList.add('desktop');
window.__ARCANE_DESKTOP = DESKTOP;
window.__ARCANE_QUALITY = INITIAL_QUALITY;
const ANTIALIAS = params.get('aa') !== '0';
const RES_KEY = 'arcane-breaker-resolution';
const readResolution = () => {
  try {
    const v = localStorage.getItem(RES_KEY);
    if (v === 'auto' || v === null) return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0.4 && n <= 2 ? n : null;
  } catch { return null; }
};
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const state = {
  started: false,
  paused: false,
  ready: false,
  demoDone: false,
  victory: false,
};

let scene, camera, renderer, world, city, effects, player, spells, ui, audio, clock, physics, streamer, handCam, mission, atmosphere, moonGate;
let cloudUpdate;
let introTime = 0;
let frames = 0, fpsTime = 0, qualityStep = 0;
let resolutionLocked = false;
let focusCrystal = null;
let focusRing = null;
let victoryTimer = 0;
let skillLastKills = 0;
let skillUiReady = false;
let devHoldF = false;
let devArmed = false;
let devHoldTimer = null;
let startedAt = 0;

boot();

async function boot() {
  const canvas = document.getElementById('scene');
  renderer = new THREE.WebGLRenderer({
    canvas, antialias: ANTIALIAS, powerPreference: 'high-performance', stencil: false,
  });
  const savedRes = readResolution();
  resolutionLocked = savedRes !== null;
  const baseRatio = savedRes !== null ? savedRes
    : LOW_QUALITY ? 0.6 : IS_TOUCH ? 0.75 : ULTRA_QUALITY ? 1.5 : HIGH_QUALITY ? 1.35 : 0.75;
  renderer.setPixelRatio(baseRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = HIGH_QUALITY && !IS_TOUCH;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  if (!HIGH_QUALITY) document.body.classList.add('perf');
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.localClippingEnabled = true;

  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(78, window.innerWidth / window.innerHeight, 0.08, ULTRA_QUALITY ? 900 : 700);
  camera.rotation.order = 'YXZ';
  scene.add(camera);

  ui = new UI(camera);
  ui.setLoading(8, '建立渲染器 · 校準魔力透鏡');
  await sleep(30);

  ui.setLoading(28, '生成地形 · 山脈 · 天空');
  world = new World(scene, renderer);
  await sleep(30);

  ui.setLoading(54, '砌築舊城 · 校準切割平面');
  effects = new Effects(scene);
  audio = new Audio();
  physics = new Physics();
  city = new City(scene, effects, audio, physics, {
    onCut: (b) => {
      if (!state.ready) return;
      streamer?.onBuildingCut?.(b);
      mission?.onBuildingCut?.(b);
      ui.toast(`${b.name} · 平面切斷`, 'CLEAN CUT');
      ui.updateStats(city.stats());
      updateSkillPanel();
    },
    onFragment: () => {},
  });
  await sleep(30);

  ui.setLoading(78, '澆築立面 · 點亮窗火');
  player = new Player(camera, canvas, city, {
    onDraw: (points, active) => ui.setTrail(points, active),
    onCast: handleCast,
    onLockChange: handleLockChange,
    onFootstep: (intensity) => audio.footstep(intensity),
    onJump: () => audio.jump(),
    onLand: (intensity) => audio.land(intensity),
    onPause: () => pauseGame(),
    onFlightState: () => mission?.updateEnergy?.(),
  });
  spells = new SpellSystem({ scene, camera, player, city, effects, audio, ui });
  spells.world = world;
  streamer = new CityStreamer(city, player);
  spells.streamer = streamer;
  mission = new Mission({
    scene, camera, player, city, effects, audio, ui,
    pauseGame, resumeGame,
  });
  spells.mission = mission;
  atmosphere = new Atmosphere({ scene, camera, world, city, streamer, mission });
  moonGate = new MoonGate({
    scene, camera, player, atmosphere, progression: mission.progression,
    mission, ui, audio, effects,
  });
  mission.moonGate = moonGate;
  buildFocus();

  physics.onImpact = (position, intensity, body) => {
    city.handleBodyImpact(body, intensity);
    const p = new THREE.Vector3(position.x, position.y, position.z);
    effects.dust(p, 0x8e7f6d, 2, 1.1, { scale: 1.5 });
    effects.sparks(p, 0xffc88a, 2, 5);
    effects.shake.add(Math.min(0.22, intensity * 0.012));
    const ndc = p.clone().project(camera);
    audio.chunkImpact?.(Math.min(1, intensity / 12), clamp(ndc.x, -1, 1));
  };

  player.setToggleMute(() => {
    if (!audio.ready) audio.init();
    const muted = !audio.muted;
    audio.setMuted(muted);
    ui.toast(muted ? '世界靜音' : '聲音已開啟', muted ? 'MUTED' : 'SOUND ON');
  });

  ui.setLoading(94, '校準手勢 · 連結城市骨架');
  setupEvents();
  resize();
  await sleep(80);

  clock = new THREE.Clock();
  state.ready = true;
  ui.updateStats(city.stats());
  ui.ready();
  setupSettings();
  updateSkillPanel(true);
  cloudUpdate = new CloudUpdate(ui);
  cloudUpdate.start();

  window.__game = {
    get ready() { return state.ready; },
    get state() { return { ...state, stats: city.stats() }; },
    scene, camera, renderer, city, player, spells, effects, world, physics, audio, ui, streamer, mission, atmosphere, moonGate,
    stats: () => city.stats(),
    skills: () => ({
      kills: city.stats().totalBuildingsCut,
      unlocked: SKILLS.filter((s) => city.stats().totalBuildingsCut >= s.need).map((s) => s.id),
    }),
    special: (kind) => spells.castSpecial(
      kind,
      analyzeGesture(syntheticGesture('straight', window.innerWidth, window.innerHeight)),
      { x: window.innerWidth / 2, y: window.innerHeight / 2 }
    ),
    lookAt: (x, y, z) => gameLookAt(x, y, z),
    cast: (kind = 'straight') => debugCast(kind),
    castRaw: (points) => {
      const g = analyzeGesture(points);
      if (!g) return null;
      handleCast(points);
      return summarizeGesture(g);
    },
    analyze: (kind) => {
      const g = analyzeGesture(syntheticGesture(kind, window.innerWidth, window.innerHeight));
      return g ? summarizeGesture(g) : null;
    },
    analyzePoints: (points) => {
      const g = analyzeGesture(points);
      return g ? summarizeGesture(g) : null;
    },
    reset: resetWorld,
    menu: returnToMenu,
    teleport: (x, z) => { player.teleport(x, z); },
    syncCamera: () => player.snapCamera(),
  };

  if (AUTO) {
    await sleep(80);
    startGame(true);
    if (DEMO) {
      setTimeout(() => runDemo(DEMO), 650);
    }
  }

  requestAnimationFrame(loop);
}

function setupEvents() {
  document.getElementById('start-btn').addEventListener('click', () => startGame(false));
  document.getElementById('resume-btn').addEventListener('click', () => resumeGame());
  document.getElementById('menu-btn').addEventListener('click', returnToMenu);

  document.addEventListener('pointerlockerror', () => {
    if (AUTO || player.isTouch) return;
    ui.toast('滑鼠鎖定失敗', '點擊畫面重試；或按住右鍵轉視角');
  });

  window.addEventListener('resize', resize);

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyF') {
      devHoldF = true;
      if (!state.started && !devArmed) {
        clearTimeout(devHoldTimer);
        devHoldTimer = setTimeout(() => {
          if (devHoldF) {
            devArmed = true;
            const hint = document.getElementById('intro-dev-hint');
            if (hint) {
              hint.textContent = 'DEVELOPER MODE 已啟用：點「進入世界」直接全滿級';
              hint.classList.add('armed');
            }
          }
        }, 550);
      } else if (state.started && mission && !mission.progression.flightUnlocked
        && performance.now() - startedAt < 2500) {
        mission.enableDevMode();
      }
    }
    if (e.code === 'Escape' && state.started) {
      e.preventDefault();
      if (state.paused) resumeGame();
      else pauseGame();
      return;
    }
    if (e.code === 'KeyR' && state.started) {
      resetWorld();
    }
    if (e.code === 'Enter' && !state.started) {
      startGame(false);
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.code === 'KeyF') devHoldF = false;
  });

  window.addEventListener('error', (e) => {
    console.error(e.error || e.message);
  });
}

async function startGame(silent) {
  if (state.started) return;
  state.started = true;
  state.paused = false;
  audio.init();
  audio.click();
  ui.start();
  player.enabled = true;
  spells?.hand?.setVisible(true);
  player.snapCamera();
  startedAt = performance.now();
  if ((devHoldF || devArmed || params.get('dev') === '1') && mission) {
    mission.enableDevMode();
    devArmed = false;
    devHoldF = false;
  }
  if (focusCrystal) focusCrystal.userData.group.visible = true;
  if (!silent) {
    if (player.isTouch) {
      setTimeout(() => ui.toast('單指劃斬 · 雙指轉視角', '左搖桿移動 · 同一棟可無限切'), 700);
    } else {
      player.requestLock();
      setTimeout(() => {
        if (!player.locked && !AUTO) {
          ui.toast('滑鼠未鎖定', '按住右鍵轉視角；點擊畫面可重試鎖定');
        }
      }, 900);
      setTimeout(() => ui.toast('按住左鍵 · 繪出斬擊', '手勢越果斷，威力越強'), 900);
    }
  } else {
    ui.toast('AUTO DEMO', '無限平面切割');
  }
}

function pauseGame() {
  if (!state.started || state.paused) return;
  state.paused = true;
  player.cancelDraw();
  player.releaseLock();
  ui.setPaused(true);
}

async function resumeGame() {
  if (!state.started) return;
  ui.setPaused(false);
  state.paused = false;
  audio.click();
  if (!AUTO && !player.isTouch) {
    const ok = await player.requestLock();
    if (!ok) ui.toast('滑鼠未鎖定', '點擊畫面重試；或按住右鍵轉視角');
  }
}

function handleCast(points, screenPoint = null) {
  const gesture = analyzeGesture(points);
  if (!gesture) {
    ui.clearTrail();
    ui.toast('筆勢太短', '在畫面中劃出更完整的軌跡');
    return;
  }
  if (mission) gesture.reach = Math.min(gesture.reach, mission.progression.slashRange);
  const special = detectSpecial(gesture);
  if (special === 'finale' && mission?.tryUltimate?.()) {
    ui.clearTrail();
    return;
  }
  if (special) {
    const target = screenPoint || (special === 'spatial' ? points?.[0] : gestureCenter(points));
    const result = spells.castSpecial(special, gesture, target);
    if (!result) ui.toast('技能冷卻中', '等魔力回穩再發動');
    ui.setTrail(points, false);
    updateSkillPanel();
    return;
  }
  const target = screenPoint || (points?.[0] ? { x: points[0].x, y: points[0].y } : null);
  spells.cast(gesture, target);
  ui.setTrail(points, false);
  if (state.victory && victoryTimer <= 0) { /* handled in loop */ }
}

function gestureCenter(points) {
  if (!points?.length) return null;
  let x = 0, y = 0;
  for (const p of points) { x += p.x; y += p.y; }
  return { x: x / points.length, y: y / points.length };
}

function detectSpecial(g) {
  const kills = city?.stats().totalBuildingsCut || 0;
  if (g.spiral && (kills >= 1000 || mission?.canUltimate?.())) return 'finale';
  if (g.zigzag && kills >= 100) return 'rift';
  if (kills >= 10 && !g.closed && g.straightness > 0.9 && g.length > 480) return 'spatial';
  return null;
}

function updateSkillPanel(initial = false) {
  const kills = city?.stats().totalBuildingsCut || 0;
  const counter = document.getElementById('skill-kills');
  if (counter) counter.textContent = String(kills);
  for (const skill of SKILLS) {
    const row = document.querySelector(`.skill-row[data-skill="${skill.id}"]`);
    if (!row) continue;
    const unlocked = kills >= skill.need;
    row.classList.toggle('unlocked', unlocked);
    row.classList.toggle('locked', !unlocked);
    const span = row.querySelector('span');
    if (span) span.textContent = unlocked
      ? `${skill.need} 棟 · ${skill.gesture}`
      : `${kills}/${skill.need} 棟 · ${skill.gesture}`;
    if (!initial && skillUiReady && unlocked && skillLastKills < skill.need) {
      ui.toast(`技能解鎖 · ${skill.name}`, `${skill.need} 棟 · ${skill.gesture} — ${skill.desc}`);
      ui.showCast({
        spell: { name: `解鎖 · ${skill.name}`, type: '技能覺醒', en: 'UNLOCKED' },
        tier: 'NEW', peakSpeed: 0, sharpPercent: 100, sharpness: 1,
        power: 1, reach: 0, directionLabel: skill.gesture,
      }, { blocks: 0, reach: 0, cutLabel: skill.gesture, special: true });
      ui.skillRowPulse(skill.id);
      ui.flashScreen(0.18);
      audio.skillUnlock?.();
      effects.shake.add(0.2);
    }
  }
  skillLastKills = kills;
  skillUiReady = true;
}

function handleLockChange(locked) {
  if (!state.started || AUTO || player.isTouch) return;
  if (locked) {
    state.paused = false;
    ui.setPaused(false);
  } else {
    state.paused = true;
    ui.setPaused(true);
  }
}

function returnToMenu() {
  if (!state.started) return;
  state.started = false;
  state.paused = false;
  state.victory = false;
  spells?.hand?.setVisible(false);
  victoryTimer = 0;
  player.cancelDraw();
  player.enabled = false;
  player.releaseLock();
  resetWorld(true);
  ui.toMenu();
  if (focusCrystal) focusCrystal.userData.group.visible = false;
  audio.menu?.();
}

function resize() {
  if (!renderer || !camera) return;
  renderer.setSize(window.innerWidth, window.innerHeight);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}

function loop(t) {
  requestAnimationFrame(loop);
  const dt = Math.min(0.05, clock.getDelta());
  const time = clock.elapsedTime;

  if (!state.started) {
    introTime += dt;
    const a = introTime * 0.09;
    camera.position.set(Math.sin(a) * 12, 4.6 + Math.sin(a * 1.7) * 0.4, 70 + Math.cos(a * 0.8) * 2);
    camera.lookAt(0, 15 + Math.sin(a * 1.3) * 2, -46);
  } else {
    player.update(dt, state.paused);
    if (!state.paused) {
      world.update(dt, time);
      atmosphere?.update(dt, player.pos.y);
      moonGate?.update(dt);
      if (!atmosphere?.high && !atmosphere?.moonMode) city.update(dt, player.pos);
      streamer?.update(dt);
      mission?.update(dt);
      spells.update(dt);
      effects.update(dt);
      const sh = effects.shake.update(dt);
      camera.position.x += sh.x;
      camera.position.y += sh.y;
      camera.position.z += sh.z;
      camera.rotation.x += sh.pitch;
      camera.rotation.y += sh.yaw;
      camera.rotation.z += sh.roll;
      updateFocus(dt, time);
    }
  }

  ui.drawTrail(dt);

  if (state.started) {
    if (time - (loop.lastStats || 0) > 0.16) {
      ui.updateStats(city.stats());
      loop.lastStats = time;
    }
  }

  renderer.render(scene, camera);

  frames++;
  fpsTime += dt;
  if (fpsTime > 2.4) {
    const fps = frames / fpsTime;
    if (!resolutionLocked && window.__ARCANE_QUALITY !== 'ultra' && qualityStep < 2 && fps < 52) {
      qualityStep++;
      const target = qualityStep === 1 ? 0.65 : 0.55;
      renderer.setPixelRatio(Math.min(renderer.getPixelRatio(), target));
      renderer.shadowMap.enabled = false;
      document.body.classList.add('perf');
      if (qualityStep === 1 && fps < 46) {
        ui.toast('已開啟效能模式', '降低解析度與陰影，讓斬擊保持流暢');
      }
    }
    frames = 0;
    fpsTime = 0;
  }
}

function updateVictory(dt) {
  // Reserved for future progression; infinite slicing has no victory state.
}

function buildFocus() {
  const group = new THREE.Group();
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0x9ffcff, transparent: true, opacity: 0.9,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.034, 0), coreMat);
  crystal.position.set(0.5, -0.36, -0.9);
  group.add(crystal);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x7ea8ff, transparent: true, opacity: 0.55,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.0025, 4, 40), ringMat);
  ring.position.copy(crystal.position);
  group.add(ring);
  const rune = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.0018, 3, 6), ringMat.clone());
  rune.position.copy(crystal.position);
  rune.rotation.set(1.1, 0.5, 0.4);
  group.add(rune);
  camera.add(group);
  group.visible = false;
  focusCrystal = crystal;
  focusRing = ring;
  group.userData.rune = rune;
  focusCrystal.userData.group = group;
}

function updateFocus(dt, t) {
  if (!focusCrystal) return;
  const group = focusCrystal.userData.group;
  const drawing = document.body.classList.contains('drawing');
  const targetScale = drawing ? 1.45 : 1;
  const s = group.userData.focusScale ?? 1;
  const ns = s + (targetScale - s) * Math.min(1, dt * 9);
  group.userData.focusScale = ns;
  focusCrystal.scale.setScalar(ns);
  focusCrystal.rotation.y = t * 0.8;
  focusCrystal.rotation.x = Math.sin(t * 0.9) * 0.3;
  focusCrystal.position.y = -0.36 + Math.sin(t * 1.4) * 0.008;
  if (focusRing) {
    focusRing.scale.setScalar(ns);
    focusRing.rotation.x = t * 0.6;
    focusRing.rotation.y = t * 0.4;
    focusRing.position.y = focusCrystal.position.y;
  }
  const rune = group.userData.rune;
  if (rune) {
    rune.scale.setScalar(ns);
    rune.rotation.z = t * 0.8;
    rune.position.y = focusCrystal.position.y;
  }
}

/* ---------------- debug / demo helpers ---------------- */
function gameLookAt(x, y, z) {
  const eye = new THREE.Vector3(player.pos.x, player.pos.y + player.eye, player.pos.z);
  const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z;
  const horiz = Math.hypot(dx, dz);
  player.yaw = Math.atan2(-dx, -dz);
  player.pitch = Math.atan2(dy, horiz);
  player.snapCamera();
}

function summarizeGesture(g) {
  return {
    key: g.key, name: g.spell.name, type: g.spell.type,
    power: +g.power.toFixed(2), tier: g.tier,
    sharpness: +g.sharpness.toFixed(2), reach: g.reach,
    peakSpeed: Math.round(g.peakSpeed), curve: g.curvePercent,
    direction: g.directionLabel, reversals: g.reversals, closure: +g.closure.toFixed(2),
    closed: g.closed, zigzag: g.zigzag, spiral: g.spiral,
    maxTurn: +g.maxTurn.toFixed(2), sharpTurns: g.sharpTurns,
  };
}

function updateResButtons() {
  const saved = readResolution();
  const current = saved === null ? 'auto' : String(saved);
  document.querySelectorAll('#res-buttons button').forEach((b) => {
    b.classList.toggle('active', b.dataset.res === current);
  });
}

function applyResolution(value) {
  if (!renderer) return;
  if (value === 'auto') {
    resolutionLocked = false;
    qualityStep = 0;
    try { localStorage.removeItem(RES_KEY); } catch { /* ignore */ }
    const q = window.__ARCANE_QUALITY;
    const auto = q === 'low' ? 0.6 : IS_TOUCH ? 0.75 : q === 'ultra' ? 1.5 : q === 'high' ? 1.35 : 0.75;
    renderer.setPixelRatio(auto);
    document.body.classList.toggle('perf', auto < 1);
    ui.toast('解析度：自動', '依 FPS 自動調整');
  } else {
    const n = Number(value);
    if (!Number.isFinite(n)) return;
    resolutionLocked = true;
    qualityStep = 2;
    renderer.setPixelRatio(n);
    document.body.classList.toggle('perf', n < 1);
    try { localStorage.setItem(RES_KEY, String(n)); } catch { /* ignore */ }
    ui.toast(`解析度：${Math.round(n * 100)}%`, '固定渲染比例');
  }
  updateResButtons();
}

function updateQualityButtons() {
  document.querySelectorAll('#quality-buttons button').forEach((b) => {
    b.classList.toggle('active', b.dataset.quality === window.__ARCANE_QUALITY);
  });
}

function applyQuality(q) {
  if (!['high', 'medium', 'low', 'ultra'].includes(q)) return;
  if (q === 'ultra' && !DESKTOP) return;
  window.__ARCANE_QUALITY = q;
  document.body.dataset.quality = q;
  try { localStorage.setItem(QUALITY_KEY, q); } catch { /* ignore */ }
  const rank = q === 'ultra' ? 3 : q === 'high' ? 2 : q === 'low' ? 0 : 1;
  document.body.classList.toggle('perf', rank < 1);
  if (renderer) {
    renderer.shadowMap.enabled = rank >= 2 && !IS_TOUCH;
    if (world?.sun) {
      world.sun.castShadow = rank >= 2;
      const size = rank >= 3 ? 4096 : 1024;
      if (world.sun.shadow.mapSize.x !== size) {
        world.sun.shadow.mapSize.set(size, size);
        world.sun.shadow.map?.dispose();
        world.sun.shadow.map = null;
      }
    }
    if (!resolutionLocked) {
      renderer.setPixelRatio(rank === 3 ? 1.5 : rank === 2 ? 1.35 : rank === 0 ? 0.6 : 0.75);
    }
  }
  if (camera) {
    camera.far = rank >= 3 ? 900 : 700;
    camera.updateProjectionMatrix();
  }
  updateQualityButtons();
  const label = q === 'ultra' ? '極致' : q === 'high' ? '高' : q === 'medium' ? '中' : '低';
  const desc = q === 'ultra' ? '4K 光影 · 540m 視距 · 150% 渲染'
    : q === 'low' ? '只保留光刃與裂隙'
      : q === 'high' ? '完整粒子與畸變' : '關閉畸變，保留主要效果';
  ui.toast(`畫質：${label}`, desc);
}

function applyShake(enabled) {
  if (effects?.shake) effects.shake.enabled = enabled;
  const btn = document.getElementById('shake-toggle');
  if (btn) btn.textContent = enabled ? '開啟' : '關閉';
  try { localStorage.setItem(SHAKE_KEY, enabled ? '1' : '0'); } catch { /* ignore */ }
}

function setupSettings() {
  document.querySelectorAll('#res-buttons button').forEach((b) => {
    b.addEventListener('click', () => applyResolution(b.dataset.res));
  });
  updateResButtons();

  document.querySelectorAll('#quality-buttons button').forEach((b) => {
    b.addEventListener('click', () => applyQuality(b.dataset.quality));
  });
  document.body.dataset.quality = window.__ARCANE_QUALITY;
  updateQualityButtons();
  if (ULTRA_QUALITY && world?.sun) {
    world.sun.shadow.mapSize.set(4096, 4096);
    world.sun.shadow.map?.dispose();
    world.sun.shadow.map = null;
  }
  let shakeOn = true;
  try { shakeOn = localStorage.getItem(SHAKE_KEY) !== '0'; } catch { /* ignore */ }
  applyShake(shakeOn);
  document.getElementById('shake-toggle')?.addEventListener('click', () => {
    applyShake(!(effects?.shake?.enabled));
  });

  const toggle = document.getElementById('hand-toggle');
  const status = document.getElementById('hand-status');
  const video = document.getElementById('hand-video');
  if (!toggle || !video) return;
  handCam = new HandGestureCamera({
    video,
    onStatus: (msg, kind) => {
      if (status) {
        status.textContent = msg;
        status.dataset.kind = kind || '';
      }
      if (toggle) toggle.textContent = handCam?.enabled ? '關閉' : '開啟';
    },
    onSwipe: (points) => {
      if (!state.started) return;
      if (state.paused) {
        state.paused = false;
        ui.setPaused(false);
        audio.click();
        if (!AUTO && !player.isTouch) player.requestLock().catch(() => {});
      }
      handleCast(points, { x: window.innerWidth / 2, y: window.innerHeight / 2 });
    },
  });
  toggle.addEventListener('click', () => {
    if (!handCam) return;
    if (handCam.enabled) handCam.disable();
    else handCam.enable();
  });
}

function debugCast(kind) {
  const g = analyzeGesture(syntheticGesture(kind, window.innerWidth, window.innerHeight));
  if (!g) return null;
  spells.cast(g);
  return summarizeGesture(g);
}

async function runDemo(kind) {
  if (!state.started) return;
  const target =
    city.buildings.find((b) => b.name === '審判廳') ||
    city.buildings.find((b) => b.name === '月影邸') ||
    city.buildings[0];
  gameLookAt(target.cx, target.baseY + 7, target.cz);
  ui.toast(`DEMO · ${target.name}`, '裂空斬 · 單刀平面切割');
  await sleep(550);
  const summarized = debugCast(kind);
  if (summarized) {
    // eslint-disable-next-line no-console
    console.log('demo cast', summarized);
  }
}

function resetWorld(silent = false) {
  city.reset();
  effects.clear();
  spells.reset();
  player.teleport(0, 64);
  ui.updateStats(city.stats());
  ui.setCombo(0, false);
  state.victory = false;
  victoryTimer = 0;
  if (!silent) {
    ui.toast('世界已重構', '所有建築恢復原狀');
    audio.click();
  }
}

// expose early for automation before boot completes
window.__game = { ready: false };
