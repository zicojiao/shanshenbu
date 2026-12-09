import motionUrl from '../data/motion.json?url';
import * as THREE from 'three';
import { setupSocial } from './social.js';
import { courseRandom } from './course.js';
import { ArcadeRun, COURSE_VERSION, OBSTACLES, perfectCueWindow } from './arcade-run.js';
import { buildCharacter } from './character.js';
import { buildEnvironment } from './env.js';
import { GatePractice } from './gate-practice.js';
import { FlashStep } from './flash-step.js';
import { gameMetadata } from './seo.js';
import { setupLanguage } from './language.js';
import { Motion } from './motion.js';
import { buildObstacle } from './obstacle-meshes.js';
import { Retargeter } from './retarget.js';
import { createGameMusic } from './music.js';

const ids = [
  'stage', 'view', 'title', 'loading', 'retry-scene', 'menu-best', 'instructions', 'title-actions', 'start',
  'head-controls', 'practice', 'practice-start', 'practice-home', 'practice-opening', 'gate-status',
  'duel', 'settings-dialog', 'music-enabled', 'effects-enabled',
  'counters', 'score', 'best', 'combo-box', 'combo', 'pause', 'controls', 'left',
  'right', 'reward', 'reward-points', 'reward-streak', 'swipe-guide', 'message', 'overlay', 'panel-title',
  'result-rank', 'result-record', 'result-confetti',
  'round-recap', 'recap-score', 'run-results', 'final-score', 'waves-cleared', 'perfect-dodges', 'best-combo', 'continue', 'retry-solo', 'home',
];
const ui = Object.fromEntries(ids.map((id) => [id, document.getElementById(id)]));
const IMPACT_DURATION = 0.36;
const RECAP_DURATION = 0.78;
const SWIPE_GUIDE_KEY = 'shanshenbu.swipeGuideSeen';
const BEST_KEY = 'shanshenbu.best';
const MUTE_KEY = 'shanshenbu.mute';
const MUSIC_KEY = 'shanshenbu.musicEnabled';
const EFFECTS_KEY = 'shanshenbu.effectsEnabled';
const REWARD_DURATION = 0.94;
const REACTION_DURATION = 0.80;
const NEAR_MISS_CLEARANCE = 0.12;
const comboReactions = { 3: 'streak', 5: 'roar', 10: 'laugh' };
let loadingLabel = 'loading';
let gameplay;
function refreshLoadingLabel() {
  ui.loading.textContent = t(loadingLabel);
}
let refreshLanguage = refreshLoadingLabel;
function updatePageMetadata() {
  const language = document.documentElement.lang;
  const url = new URL(location.href);
  if (language !== 'en' || url.searchParams.has('lang')) {
    url.searchParams.set('lang', language);
    if (url.href !== location.href) history.replaceState(history.state, '', url);
  }
  const head = gameMetadata(language);
  for (const { title, property, name, content } of head.meta) {
    if (title) document.title = title;
    else document.querySelector(property ? `meta[property="${property}"]` : `meta[name="${name}"]`).content = content;
  }
  document.querySelector('link[rel="canonical"]').href = head.links[0].href;
  document.querySelector('script[type="application/ld+json"]').textContent = head.scripts[0].children;
}
const t = setupLanguage(() => {
  updatePageMetadata();
  refreshLanguage();
});
updatePageMetadata();
refreshLoadingLabel();

const social = setupSocial({
  t, canvas: ui.view,
  start: (...args) => gameplay?.start(...args),
  home: () => gameplay?.home(),
  liveTrack: () => gameplay?.liveTrack(),
  endRound: () => gameplay?.endRound(),
  onRanking: () => gameplay?.onRanking(),
});

try {
  await run();
} catch (error) {
  loadingLabel = 'loadFailed';
  refreshLanguage = () => { refreshLoadingLabel(); social.refresh(); };
  refreshLanguage();
  ui.stage.dataset.screen = 'title';
  ui.stage.dataset.sceneUnavailable = 'true';
  ui.view.hidden = true;
  ui.loading.hidden = false;
  ui['title-actions'].hidden = false;
  ui.start.disabled = ui.duel.disabled = true;
  ui['retry-scene'].hidden = false;
  ui['retry-scene'].onclick = () => location.reload();
  const audioDefault = loadSetting(MUTE_KEY, '0') === '1' ? '0' : '1';
  for (const [control, key] of [[ui['music-enabled'], MUSIC_KEY], [ui['effects-enabled'], EFFECTS_KEY]]) {
    control.checked = loadSetting(key, audioDefault) === '1';
    control.onchange = () => saveSetting(key, control.checked ? '1' : '0');
  }
  social.previewBoard(Math.max(0, Number(loadSetting(BEST_KEY, '0')) || 0));
  social.openInvitation({ allowDuel: false });
  console.error(error);
}

function loadSetting(key, fallback) {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

function saveSetting(key, value) {
  try { localStorage.setItem(key, value); } catch { /* storage is optional */ }
}

async function run() {
  const renderer = new THREE.WebGLRenderer({ canvas: ui.view, antialias: true });
  const startup = AbortSignal.timeout(12000);
  const motion = await Motion.load(motionUrl, startup);
  const { props, floorY } = motion.data;
  const maxPixelRatio = Math.min(window.devicePixelRatio, 1.5);
  renderer.setPixelRatio(maxPixelRatio);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.05, 30);
  const portraitMenu = matchMedia('(max-width: 760px) and (orientation: portrait)');
  const hud = ui.stage.querySelector('.hud');
  const camRest = new THREE.Vector3(0.79, 0.55, 4.78);
  const target = new THREE.Vector3(0, -0.10, 0);
  const { root, nodes, setExpression } = await buildCharacter(props, startup);
  scene.add(root);
  const retargeter = new Retargeter(props);
  const step = new FlashStep(motion);
  const demo = new FlashStep(motion);
  const DEMO_INTERVAL = 1.55;
  const demoReactions = ['perfect', 'sideEye', 'puff', 'streak', 'roar', 'laugh', null];
  let demoBeat = 0.65;
  let demoStep = -1;
  const arcade = new ArcadeRun(step);
  const practice = new GatePractice(motion);
  scene.add(practice.root);
  const heldMoveKeys = new Set();
  let pendingUp = false;
  scene.background = new THREE.Color(0x355e86);
  const { reflectionTarget } = buildEnvironment(scene, floorY, { reflectionSize: 512, shadowSize: 1024 });
  const fill = new THREE.DirectionalLight(0xe6f1ff, 0.72);
  fill.position.set(-2, 1, 4);
  scene.add(fill);
  const markerGeometry = new THREE.RingGeometry(0.16, 0.198, 32);
  const views = Object.fromEntries(Object.keys(OBSTACLES).map((kind) => [
    kind, Array.from({ length: 4 }, () => {
      const mesh = buildObstacle(kind);
      const surfaces = [];
      mesh.traverse((part) => {
        if (!part.isMesh) return;
        const ownMaterial = (source) => {
          const owned = source.clone();
          owned.transparent = true;
          surfaces.push(owned);
          return owned;
        };
        part.material = Array.isArray(part.material) ? part.material.map(ownMaterial) : ownMaterial(part.material);
      });
      const marker = new THREE.Mesh(markerGeometry, new THREE.MeshBasicMaterial({
        color: 0xffaa38, transparent: true, depthWrite: false,
      }));
      marker.rotation.x = -Math.PI / 2;
      marker.position.y = floorY + 0.012;
      mesh.visible = marker.visible = false;
      scene.add(mesh, marker);
      return { mesh, marker, surfaces };
    }),
  ]));

  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const sparkGeometry = new THREE.OctahedronGeometry(0.038);
  const sparkMaterial = new THREE.MeshBasicMaterial({ color: 0xffce58 });
  const sparks = Array.from({ length: 10 }, () => {
    const mesh = new THREE.Mesh(sparkGeometry, sparkMaterial);
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  });
  const sparkOrigin = new THREE.Vector3();
  let sparksFor = 0;
  let screen = 'title';
  const audioDefault = loadSetting(MUTE_KEY, '0') === '1' ? '0' : '1';
  let musicEnabled = loadSetting(MUSIC_KEY, audioDefault) === '1';
  let effectsEnabled = loadSetting(EFFECTS_KEY, audioDefault) === '1';
  let best = Math.max(0, Number(loadSetting(BEST_KEY, '0')) || 0);
  let needsDraw = true;
  let swipesRemaining = 0;
  let audio, effectsGain, music;
  let audioResumeAttempt;
  let audioRetryAt = 0;
  let rewardFor = 0;
  let reactionFor = 0;
  let clearReaction;
  let messageFor = 0;
  let messageKey;
  let messageDetail;
  let impactFor = 0;
  let recapFor = 0;
  let duelStart;
  let roundStartingBest = best;
  let celebratedResult = false;

  gameplay = { start, home: goHome,
    liveTrack() {
      advanceDuel();
      const row = arcade.rows.find(row => row.impact >= arcade.time && row.cued);
      return { lane: step.landing, waves: arcade.cleared,
        danger: row?.obstacles.reduce((mask, o) => o.kind === 'headPad' ? mask : mask | (1 << (o.lane + 1)), 0) || 0,
        headDanger: row?.obstacles.reduce((mask, o) => o.kind === 'headPad' ? mask | (1 << (o.lane + 1)) : mask, 0) || 0 };
    },
    onRanking: renderRoundRanking,
    endRound() {
      if (screen === 'spectating' || (social.interrupted && screen === 'playing')) setScreen('over');
    },
  };

  function openAudio(hasGesture = false) {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if ((!musicEnabled && !effectsEnabled) || document.hidden || !Audio) return;
    if (hasGesture && audio && audio.state !== 'running' && performance.now() >= audioRetryAt && audioResumeAttempt === audio) {
      const interrupted = audio;
      audio = undefined;
      interrupted.close().catch(() => {});
    }
    if (!audio || audio.state === 'closed') {
      try { audio = new Audio(); } catch { return; }
      effectsGain = audio.createGain();
      effectsGain.gain.value = Number(effectsEnabled);
      effectsGain.connect(audio.destination);
      music = createGameMusic(audio, audio.destination);
      mixMusic();
    }
    if (audio.state !== 'running' && (hasGesture || audioResumeAttempt !== audio)) {
      audioResumeAttempt = audio;
      audioRetryAt = performance.now() + 900;
      audio.resume().catch(() => {});
      if (hasGesture) {
        const primer = audio.createBufferSource();
        primer.buffer = audio.createBuffer(1, 1, audio.sampleRate);
        primer.connect(audio.destination);
        primer.onended = () => primer.disconnect();
        primer.start();
      }
    }
    if (musicEnabled) music.start();
  }

  function mixMusic() {
    const level = screen === 'playing' ? 0.23 : screen === 'title' ? 0.27 : 0.13;
    music?.setLevel(musicEnabled && !document.hidden ? level : 0);
  }

  function duckMusic(seconds) {
    if (musicEnabled && effectsEnabled) music?.duckFor(seconds);
  }

  function sound(from, to, volume, duration = 0.15, type = 'sine', delay = 0) {
    if (!effectsEnabled || audio?.state !== 'running') return;
    const now = audio.currentTime + delay;
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.type = type;
    tone.frequency.setValueAtTime(from, now);
    tone.frequency.exponentialRampToValueAtTime(to, now + duration * 0.72);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    tone.connect(gain).connect(effectsGain);
    tone.start(now);
    tone.stop(now + duration);
  }

  function dodgeSound() {
    sound(450, 190, 0.08, 0.11, 'triangle');
  }

  function message(key, duration, kind = '', detail) {
    messageKey = key;
    messageDetail = detail;
    renderMessage();
    if (key === 'padCue') ui.message.dataset.headDodgeInput = String(detail * 2);
    else delete ui.message.dataset.headDodgeInput;
    ui.message.dataset.kind = kind;
    ui.message.hidden = !key;
    ui.message.classList.remove('pop');
    if (kind) {
      void ui.message.offsetWidth;
      ui.message.classList.add('pop');
    }
    messageFor = duration;
  }

  function renderMessage() {
    ui.message.textContent = messageKey
      ? t(messageKey, messageDetail, matchMedia('(pointer: coarse)').matches) : '';
  }

  function updateScore() {
    ui.score.value = arcade.score;
    ui.best.value = best;
    ui['combo-box'].hidden = arcade.combo === 0;
    ui.combo.value = arcade.combo;
  }

  function celebrateResult(champion) {
    if (celebratedResult || !ui.overlay.open) return;
    celebratedResult = true;
    if (effectsEnabled && audio?.state === 'running') {
      const notes = champion ? [523, 659, 784, 1047, 1319] : [523, 659, 784];
      duckMusic(champion ? 0.85 : 0.57);
      notes.forEach((note, i) => sound(note, note, 0.10, i === notes.length - 1 ? 0.38 : 0.19, 'triangle', i * 0.115));
    }
    if (reducedMotion.matches) return;

    const layer = ui['result-confetti'];
    const colors = ['#ffe175', '#83ebcb', '#a2eafa', '#ffab87', '#fff6df'];
    const count = champion ? 48 : 24;
    for (let i = 0; i < count; i++) {
      const piece = document.createElement('span');
      const fromRight = i % 2 === 1;
      const drift = 26 + Math.random() * 220;
      const drop = 130 + Math.random() * Math.min(ui.overlay.clientHeight * 0.7, 380);
      const spin = (fromRight ? -1 : 1) * (210 + Math.random() * 540);
      const x = fromRight ? -drift : drift;
      piece.style.left = fromRight ? '96%' : '4%';
      piece.style.background = colors[i % colors.length];
      layer.append(piece);
      const animation = piece.animate([
        { transform: 'translate(0, 0) rotate(0deg)', opacity: 0 },
        { transform: `translate(${x * 0.46}px, -18px) rotate(${spin * 0.25}deg)`, opacity: 1, offset: 0.26 },
        { transform: `translate(${x}px, ${drop}px) rotate(${spin}deg)`, opacity: 0 },
      ], { duration: 1000 + Math.random() * 470, delay: Math.random() * 230, fill: 'backwards' });
      animation.finished.then(() => piece.remove(), () => piece.remove());
    }
  }

  function renderRoundRanking() {
    if (screen !== 'over' || social.interrupted) return;
    const ranking = social.roundRanking;
    const champion = ranking?.rank === 1 && arcade.score === ranking.bestScore;
    const newBest = social.ranked ? !!ranking?.newBest : arcade.score > roundStartingBest;
    const rankText = ranking
      ? t(arcade.score < ranking.bestScore ? 'resultBestRank' : 'resultRank', ranking.rank)
      : t(!social.ranked ? 'resultUnranked' : ranking === null ? 'resultRankUnavailable' : 'resultRankPending');
    ui['result-rank'].textContent = rankText;
    ui['result-record'].hidden = !champion && !newBest;
    ui['result-record'].textContent = champion ? t('resultChampion') : newBest ? t('resultRecord') : '';
    if (champion || newBest) celebrateResult(champion);
  }

  function renderScreenText() {
    if (screen === 'title') {
      ui['menu-best'].textContent = best ? t('bestOnMenu', best) : '';
      ui['menu-best'].hidden = !best;
    }
    if (screen === 'practice') {
      const lane = t(['laneLeft', 'laneCenter', 'laneRight'][practice.direction + 1]);
      const move = t(practice.shaking ? 'bearMove' : practice.direction ? 'normalStep' : 'stayPut');
      const result = { clear: 'gateClear', headHit: 'gateHeadHit', wallHit: 'gateWallHit' }[practice.state];
      ui['gate-status'].textContent = practice.state === 'ready' ? t('gateReady')
        : [lane, move, result && t(result)].filter(Boolean).join(' · ');
      ui.practice.dataset.result = practice.state;
    }
    if (screen === 'over' || screen === 'paused') {
      const over = screen === 'over';
      ui['panel-title'].textContent = t(over ? 'gameOver' : 'paused');
      ui['run-results'].hidden = !over || social.interrupted;
      ui.continue.hidden = over && social.interrupted;
      if (over) {
        ui['final-score'].textContent = arcade.score.toLocaleString(document.documentElement.lang);
        ui['waves-cleared'].textContent = arcade.cleared;
        ui['perfect-dodges'].textContent = arcade.perfects;
        ui['best-combo'].textContent = arcade.maxCombo;
        renderRoundRanking();
      }
      ui.continue.textContent = t(over ? (social.ranked ? 'myRank' : 'retry') : 'resume');
      ui['retry-solo'].hidden = !over || !social.ranked || social.duel;
    }
  }

  function setScreen(next) {
    if (next === 'title') social.previewBoard(best);
    const titleChanged = (screen === 'title') !== (next === 'title');
    needsDraw = true;
    screen = next;
    heldMoveKeys.clear();
    pendingUp = false;
    practice.root.visible = next === 'practice';
    ui.practice.hidden = !practice.root.visible;
    mixMusic();
    ui.stage.dataset.duel = String(social.duel);
    ui.stage.dataset.screen = next;
    const playing = next === 'playing';
    const over = next === 'over';
    const overlay = over || next === 'paused';
    ui['round-recap'].hidden = next !== 'recap';
    if (next === 'recap') ui['recap-score'].textContent = arcade.score.toLocaleString(document.documentElement.lang);
    ui.title.hidden = next !== 'title';
    renderScreenText();
    ui.counters.hidden = !(playing || overlay || next === 'impact');
    ui.pause.hidden = !playing || social.duel;
    ui.controls.hidden = !playing;
    ui['head-controls'].hidden = !playing || arcade.version < 9;
    ui['swipe-guide'].hidden = !playing || swipesRemaining === 0;
    if (titleChanged) resize();
    if (overlay && !ui.overlay.open) {
      ui.overlay.showModal();
      if (over) renderRoundRanking();
    }
    if (!overlay && ui.overlay.open) ui.overlay.close();
    if (playing && ui['settings-dialog'].open) ui['settings-dialog'].close();
    ui.message.hidden = !(playing || next === 'impact') || messageFor <= 0;
  }

  function reset() {
    arcade.reset();
    roundStartingBest = best;
    celebratedResult = false;
    ui['result-confetti'].replaceChildren();
    impactFor = recapFor = 0;
    sparksFor = rewardFor = reactionFor = 0;
    ui.reward.hidden = true;
    message('', 0);
    updateScore();
  }

  function start(seed, startsAt, version = COURSE_VERSION) {
    arcade.version = version;
    duelStart = startsAt;
    arcade.random = seed == null ? Math.random : courseRandom(seed);
    openAudio();
    reset();
    const touch = matchMedia('(pointer: coarse)').matches;
    swipesRemaining = 0;
    if (touch && !loadSetting(SWIPE_GUIDE_KEY, '')) {
      swipesRemaining = 2;
    }
    setScreen('playing');
    if (!touch) message('startHint', 2.05);
  }

  function onEvent(event, data) {
    if (event === 'cue') {
      duckMusic(0.21);
      const lane = step.landing;
      const forLane = target => data.obstacles.find(obstacle => obstacle.lane === target);
      const reachable = [lane, lane - 1, lane + 1].filter(target => Math.abs(target) <= 1);
      const pad = reachable.find(target => forLane(target)?.kind === 'headPad');
      if (pad !== undefined && reachable.every(target => forLane(target))) {
        message('padCue', data.impact - arcade.time, '', pad - lane);
      } else message(data.obstacles[0].kind, 0.52);
      sound(315, 210, 0.15, 0.12);
      if (data.obstacles.some(obstacle => obstacle.offset)) {
        sound(380, 275, 0.13, 0.12, 'sine', 0.10);
      }
      return;
    }
    if (event === 'crash') {
      social.finish(Math.round(arcade.time * 120));
      impactFor = IMPACT_DURATION;
      duckMusic(0.27);
      sound(190, 66, 0.26, 0.24, 'triangle');
      setScreen('impact');
      message(data.kind === 'headPad' ? 'gateHeadHit' : 'crash', impactFor, 'hit');
      return;
    }
    social.progress(arcade.score);
    if (arcade.score > best) {
      best = arcade.score;
      saveSetting(BEST_KEY, best);
    }
    updateScore();
    const nearMiss = data.closest.clearance < NEAR_MISS_CLEARANCE;
    if (data.perfect) {
      duckMusic(arcade.combo >= 3 ? 0.36 : 0.25);
      sparkOrigin.set(data.closest.x, OBSTACLES[data.closest.kind].height, 0);
      sparksFor = 0.35;
      const chain = arcade.combo;
      const milestone = comboReactions[chain];
      const root = chain >= 10 ? 784 : chain >= 5 ? 659 : chain >= 3 ? 587 : 523;
      sound(root, root, 0.13, 0.13, 'triangle');
      sound(root * 1.5, root * 1.5, 0.10, 0.18, 'sine', 0.07);
      if (milestone) {
        sound(root * 2, root * 2, 0.11, 0.22, 'triangle', 0.15);
      }
      const tier = chain >= 10 ? 'gold' : chain >= 5 ? 'flame' : chain >= 3 ? 'chain' : 'perfect';
      ui.reward.dataset.tier = tier;
      ui['reward-points'].textContent = '+' + data.points;
      ui['reward-streak'].textContent = chain >= 3 ? t('streak', chain) : '';
      ui.reward.hidden = false;
      ui.reward.classList.remove('strike');
      void ui.reward.offsetWidth;
      ui.reward.classList.add('strike');
      rewardFor = REWARD_DURATION;
      clearReaction = milestone ?? (nearMiss ? 'sideEye' : 'perfect');
      reactionFor = REACTION_DURATION;
    } else {
      sound(360, 420, 0.055, 0.085);
      if (!(messageKey === 'padCue' && messageFor > 0)) message('points', 0.46, '', data.points);
      if (nearMiss || data.closest.offset) {
        clearReaction = 'sideEye';
        reactionFor = REACTION_DURATION;
      } else if (arcade.cleared % 3 === 0) {
        clearReaction = 'puff';
        reactionFor = REACTION_DURATION;
      }
    }
  }

  function update(dt) {
    if (screen === 'title') {
      if (!reducedMotion.matches) {
        demoBeat -= dt;
        if (demoBeat <= 0) {
          demo.request(demo.landing === 0 ? -1 : 1);
          demoBeat = DEMO_INTERVAL;
          demoStep = (demoStep + 1) % demoReactions.length;
        }
        demo.update(dt);
      }
      return;
    }
    if (screen === 'practice') {
      if (practice.state === 'moving') {
        practice.update(dt);
        needsDraw = true;
        if (practice.state !== 'moving') renderScreenText();
      }
      return;
    }
    if (screen === 'paused' || screen === 'over' || screen === 'spectating') return;
    if (rewardFor > 0 && (rewardFor -= dt) <= 0) ui.reward.hidden = true;
    reactionFor = Math.max(0, reactionFor - dt);
    if (messageFor > 0 && (messageFor -= dt) <= 0) ui.message.hidden = true;
    sparksFor = Math.max(0, sparksFor - dt);
    if (screen === 'impact') {
      impactFor -= dt;
      if (impactFor <= 0) {
        recapFor = social.watching ? 0.40 : RECAP_DURATION;
        setScreen('recap');
      }
      return;
    }
    if (screen === 'recap') {
      recapFor -= dt;
      if (recapFor <= 0) setScreen(social.watching ? 'spectating' : 'over');
      return;
    }

    const previousLane = step.landing;
    arcade.update(dt, onEvent);
    if (screen === 'playing' && step.landing !== previousLane) dodgeSound();
  }

  function draw(time) {
    const active = screen !== 'title';
    const used = { football: 0, folder: 0, bear: 0, headPad: 0 };
    if (active) {
      const markedRow = arcade.rows.find(row => row.z > -0.1);
      for (const row of arcade.rows) {
        const lead = row.impact - arcade.time;
        const warning = row.cued || (row.index === 0 && arcade.version >= 8 && lead <= 1.40);
        const perfectWindow = row.cued && perfectCueWindow(lead, arcade.version);
        for (const obstacle of row.obstacles) {
          const { mesh, marker, surfaces } = views[obstacle.kind][used[obstacle.kind]++];
          const height = OBSTACLES[obstacle.kind].height;
          mesh.position.set(obstacle.x, height, row.z);
          if (obstacle.kind === 'football') mesh.rotation.x = row.z * 4;
          if (obstacle.kind === 'folder') mesh.rotation.z = 0.16 * Math.sin(row.z * 3);
          if (obstacle.kind === 'bear') mesh.rotation.z = 0.15 * Math.sin(arcade.time * 18);
          // Fade foreground props when they would hide the dancer's torso from the camera.
          const near = THREE.MathUtils.smoothstep(row.z, -0.05, 0.3) *
            (1 - THREE.MathUtils.smoothstep(row.z, 0.8, 1.35));
          const projectedX = obstacle.x - row.z * camRest.x / camRest.z;
          const overlaps = 1 - THREE.MathUtils.smoothstep(Math.abs(projectedX - step.pose.hipMid.x), 0.11, 0.31);
          for (const material of surfaces) material.opacity = 1 - near * overlaps * 0.5;
          mesh.visible = true;
          marker.visible = row === markedRow;
          marker.position.y = obstacle.kind === 'headPad' ? height : floorY + 0.012;
          marker.position.x = obstacle.baseX;
          marker.position.z = 0;
          marker.material.color.setHex(perfectWindow ? 0xffffff : warning ? 0xffb142 : 0xf88d36);
          marker.material.opacity = warning ? 0.98 : 0.37;
          marker.scale.setScalar(perfectWindow ? 1.35 : 1);
        }
      }
    }
    for (const kind of Object.keys(views)) {
      for (let i = used[kind]; i < views[kind].length; i++) {
        views[kind][i].mesh.visible = views[kind][i].marker.visible = false;
      }
    }

    const spread = 1 - sparksFor / 0.35;
    for (let i = 0; i < sparks.length; i++) {
      const mesh = sparks[i];
      mesh.visible = sparksFor > 0 && !reducedMotion.matches;
      if (!mesh.visible) continue;
      const a = i * 2.4;
      mesh.position.copy(sparkOrigin);
      mesh.position.x += Math.cos(a) * spread * 0.52;
      mesh.position.y += Math.sin(a) * spread * 0.39;
      mesh.position.z += (i % 3 - 1) * spread * 0.27;
      mesh.scale.setScalar(1 - spread * 0.82);
    }
    const shake = !reducedMotion.matches && screen === 'impact' ? Math.max(0, impactFor / IMPACT_DURATION) : 0;
    camera.position.copy(camRest);
    camera.position.x += Math.sin(time * 100) * 0.048 * shake;
    camera.lookAt(target);
    const motion = active ? step : demo;
    if (!active) {
      const reaction = demoReactions[demoStep];
      const smooth = THREE.MathUtils.smoothstep;
      const elapsed = DEMO_INTERVAL - demoBeat;
      const intensity = reaction && !reducedMotion.matches
        ? 0.76 * smooth(elapsed, 0.55, 0.68) * (1 - smooth(elapsed, 1.02, 1.33))
        : 0;
      setExpression(motion.progress, reaction, intensity);
    } else if (arcade.crash) {
      const hitReaction = arcade.crash.kind === 'football' ? 'crash' : 'panic';
      setExpression(motion.progress, screen === 'impact' ? hitReaction : 'frustration', 1);
    } else {
      const smooth = THREE.MathUtils.smoothstep;
      const intensity = smooth(reactionFor, 0, 0.24) * (1 - smooth(reactionFor, REACTION_DURATION - 0.08, REACTION_DURATION));
      setExpression(motion.progress, clearReaction, intensity);
    }
    const bones = retargeter.solve(screen === 'practice' ? practice.pose : active ? arcade.pose : demo.pose);
    for (const name in bones) {
      nodes[name].position.copy(bones[name].p);
      nodes[name].quaternion.copy(bones[name].q);
    }
    renderer.render(scene, camera);
  }

  function resize() {
    needsDraw = true;
    const width = ui.view.clientWidth;
    const height = ui.view.clientHeight;
    if (!width || !height) return;
    renderer.setSize(width, height, false);
    const frameMenu = screen === 'title' && portraitMenu.matches;
    // Frame the entire sidestep inside the space below the portrait toolbar.
    const topInset = frameMenu
      ? Math.max(0, Math.ceil(hud.getBoundingClientRect().bottom - ui.view.getBoundingClientRect().top + 12))
      : 0;
    const frameHeight = Math.max(1, height - topInset);
    camera.clearViewOffset();
    camera.aspect = width / frameHeight;
    camRest.x = screen === 'practice' ? 0 : camera.aspect < 0.8 ? 0.55 : 0.79;
    const viewWidth = screen === 'practice' ? 2.85 : 2.10;
    const viewHeight = Math.max(frameMenu ? 1.78 : 2.45, viewWidth / camera.aspect);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(viewHeight / (2 * camRest.distanceTo(target))));
    if (frameMenu) {
      camera.setViewOffset(width, frameHeight, -Math.round(width * 0.12), -topInset, width, height);
    } else {
      camera.updateProjectionMatrix();
    }
  }

  function request(direction) {
    advanceDuel();
    if (screen === 'playing') {
      social.input(Math.round(arcade.time * 120), direction);
      openAudio();
      const previousLane = step.landing;
      arcade.request(direction);
      if (step.landing !== previousLane) dodgeSound();
    }
  }

  function togglePause() {
    if (social.duel) return;
    if (screen === 'playing') setScreen('paused');
    else if (screen === 'paused') {
      openAudio();
      setScreen('playing');
    }
  }

  function goHome() {
    social.close();
    reset();
    setScreen('title');
  }

  function enterPractice() {
    social.close();
    practice.reset();
    setScreen('practice');
    ui.practice.querySelector('button[data-direction="0"]').focus({ preventScroll: true });
  }
  function practiceMove(direction, up, completeChord = false) {
    practice.tryMove(direction, up, completeChord);
    renderScreenText();
    needsDraw = true;
  }
  ui['practice-start'].hidden = false;
  ui['practice-start'].onclick = enterPractice;
  ui['practice-home'].onclick = () => {
    const url = new URL(location.href);
    url.searchParams.delete('practice');
    history.replaceState(history.state, '', url);
    goHome();
    ui['practice-start'].focus({ preventScroll: true });
  };
  for (const button of ui.practice.querySelectorAll('[data-direction]')) {
    button.onclick = () => practiceMove(Number(button.dataset.direction), button.dataset.up === 'true');
  }
  for (const button of ui.practice.querySelectorAll('[data-pad-lane]')) {
    button.onclick = () => {
      const enabled = button.getAttribute('aria-pressed') !== 'true';
      button.setAttribute('aria-pressed', String(enabled));
      practice.setPad(Number(button.dataset.padLane), enabled);
      renderScreenText();
      needsDraw = true;
    };
  }
  ui['practice-opening'].onchange = event => {
    const value = event.target.value;
    practice.setOpening(value === 'all' ? null : Number(value));
    ui.practice.querySelector('button[data-direction="0"]').focus({ preventScroll: true });
    renderScreenText();
    needsDraw = true;
  };
  for (const button of ui['head-controls'].querySelectorAll('[data-move]')) {
    button.onclick = () => request(Number(button.dataset.move));
  }
  ui.left.onclick = () => request(-1);
  ui.right.onclick = () => request(1);
  ui.start.onclick = () => social.solo();
  ui.pause.onclick = togglePause;
  for (const button of document.querySelectorAll('.toolbar [aria-controls]')) {
    const dialog = document.getElementById(button.getAttribute('aria-controls'));
    let resumeOnClose = false;
    button.addEventListener('click', () => {
      if (screen === 'playing' && !social.duel) {
        resumeOnClose = true;
        setScreen('paused');
      }
    });
    dialog.addEventListener('close', () => {
      if (resumeOnClose && !document.hidden && screen === 'paused') togglePause();
      resumeOnClose = false;
    });
  }
  ui.continue.onclick = () => {
    if (screen !== 'over') return togglePause();
    if (social.ranked) return social.showResults();
    return social.solo();
  };
  ui['retry-solo'].onclick = () => social.solo();
  ui.home.onclick = goHome;
  ui['music-enabled'].checked = musicEnabled;
  ui['effects-enabled'].checked = effectsEnabled;
  ui['music-enabled'].onchange = () => {
    musicEnabled = ui['music-enabled'].checked;
    saveSetting(MUSIC_KEY, musicEnabled ? '1' : '0');
    if (musicEnabled) openAudio(true);
    mixMusic();
  };
  ui['effects-enabled'].onchange = () => {
    effectsEnabled = ui['effects-enabled'].checked;
    saveSetting(EFFECTS_KEY, effectsEnabled ? '1' : '0');
    if (effectsEnabled) openAudio(true);
    if (effectsGain) effectsGain.gain.setValueAtTime(Number(effectsEnabled), audio.currentTime);
  };
  function unlockAudio(event) {
    if (event.target instanceof Element && event.target.closest('.setting-switch')) return;
    if (event.isTrusted) openAudio(true);
  }
  document.addEventListener('pointerup', unlockAudio, { capture: true });
  document.addEventListener('click', unlockAudio, { capture: true });
  document.addEventListener('keydown', unlockAudio, { capture: true });
  ui.overlay.oncancel = event => {
    event.preventDefault();
    if (screen === 'paused') togglePause();
    else goHome();
  };
  let swipe;
  ui.view.addEventListener('pointerdown', event => {
    if ((screen !== 'playing' && screen !== 'practice') || event.pointerType === 'mouse' || !event.isPrimary) return;
    swipe = { id: event.pointerId, x: event.clientX, y: event.clientY };
    ui.view.setPointerCapture(event.pointerId);
  });
  function move(direction, up = false, completeChord = false) {
    if (screen === 'practice') practiceMove(direction, up, completeChord);
    else if (screen === 'playing') request(completeChord ? 0 : direction * (up ? 2 : 1));
  }
  function readSwipe(event) {
    if (swipe?.id !== event.pointerId) return;
    const dx = event.clientX - swipe.x;
    const dy = event.clientY - swipe.y;
    if (screen === 'practice' || arcade.version >= 9) {
      // Classify the completed swipe so a diagonal can start vertically.
      if (event.type !== 'pointerup' || Math.max(Math.abs(dx), Math.abs(dy)) < 20) return;
      swipe = null;
      if (-dy > Math.abs(dx) * 2) move(0, true);
      else if (Math.abs(dx) >= 20 && dy < Math.abs(dx) * 0.85) move(Math.sign(dx), -dy >= Math.abs(dx) * 0.5);
      else return;
    } else {
      if (Math.abs(dx) < 20 || Math.abs(dx) < Math.abs(dy) * 1.2) return;
      swipe = null;
      request(Math.sign(dx));
    }
    if (screen === 'playing' && swipesRemaining > 0) {
      swipesRemaining--;
      if (!swipesRemaining) saveSetting(SWIPE_GUIDE_KEY, '1');
      ui['swipe-guide'].hidden = swipesRemaining === 0;
    }
  }
  function endSwipe(event) {
    if (swipe?.id === event.pointerId) swipe = null;
  }
  ui.view.addEventListener('pointermove', readSwipe);
  ui.view.addEventListener('pointerup', event => { readSwipe(event); endSwipe(event); });
  ui.view.addEventListener('pointercancel', endSwipe);
  ui.view.addEventListener('lostpointercapture', endSwipe);
  window.addEventListener('keydown', (event) => {
    if (event.target instanceof HTMLInputElement || ui['settings-dialog'].open || document.querySelector('#social-dialog[open], #name-dialog[open], #help-dialog[open]')) return;
    if (ui.overlay.open && event.key === 'Escape') return; // The dialog's cancel event handles Escape.
    const key = event.key.toLowerCase();
    if (event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
    if (key === 'escape' || key === 'p') {
      if (screen === 'practice' && key === 'escape') ui['practice-home'].click();
      else togglePause();
      return;
    }
    if (screen === 'practice' || (screen === 'playing' && arcade.version >= 9)) {
      if (event.target instanceof HTMLSelectElement ||
          !['arrowup', 'arrowleft', 'arrowright', 'w', 'a', 'd'].includes(key)) return;
      event.preventDefault();
      heldMoveKeys.add(key);
      if (key === 'arrowup' || key === 'w') {
        const horizontal = ['arrowleft', 'a', 'arrowright', 'd'].find(k => heldMoveKeys.has(k));
        pendingUp = !horizontal;
        if (horizontal) move(horizontal === 'arrowleft' || horizontal === 'a' ? -1 : 1, true, true);
      } else {
        pendingUp = false;
        move(key === 'arrowleft' || key === 'a' ? -1 : 1, heldMoveKeys.has('arrowup') || heldMoveKeys.has('w'));
      }
      return;
    }
    const dir = key === 'arrowleft' || key === 'a' ? -1 : key === 'arrowright' || key === 'd' ? 1 : 0;
    if (dir && screen === 'playing') {
      event.preventDefault();
      request(dir);
    }
  });
  window.addEventListener('keyup', event => {
    const key = event.key.toLowerCase();
    if (!heldMoveKeys.delete(key)) return;
    if (pendingUp && (key === 'arrowup' || key === 'w')) {
      pendingUp = false;
      move(0, true);
    }
  });
  window.addEventListener('blur', () => {
    heldMoveKeys.clear();
    pendingUp = false;
  });
  document.addEventListener('visibilitychange', () => {
    mixMusic();
    if (!document.hidden && audio) {
      audioResumeAttempt = undefined;
      openAudio();
    }
    if (document.hidden && screen === 'playing' && !social.duel) setScreen('paused');
  });
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(ui.view);
  resizeObserver.observe(hud);
  resize();
  refreshLanguage = () => {
    social.refresh();
    renderScreenText();
    if (rewardFor > 0 && arcade.combo >= 3) ui['reward-streak'].textContent = t('streak', arcade.combo);
    renderMessage();
  };
  refreshLanguage();
  ui.instructions.hidden = ui['title-actions'].hidden = false;
  updateScore();
  ui.loading.hidden = true;
  setScreen('title');
  const params = new URLSearchParams(location.search);
  if (params.get('practice') === 'gate' && !params.has('room')) enterPractice();
  else social.openInvitation();

  const timer = new THREE.Timer();
  timer.connect(document);
  const fixedStep = 1 / 120;
  let carry = 0;
  function advanceDuel() {
    if (!social.duel || screen !== 'playing') return;
    const targetTick = Math.floor((performance.now() - duelStart) / 1000 / fixedStep);
    while (screen === 'playing' && Math.round(arcade.time / fixedStep) < targetTick) update(fixedStep);
  }
  let slowFrames = 0;
  let reducedQuality = false;
  let previousFrame;
  renderer.setAnimationLoop((timestamp) => {
    const frameTime = timestamp - previousFrame;
    previousFrame = timestamp;
    if (!reducedQuality && screen === 'playing' && !document.hidden) {
      // Sustained slow frames on a foreground run, rather than a one-off load or tab switch.
      slowFrames = frameTime > 24 && frameTime < 150 ? slowFrames + 1 : Math.max(0, slowFrames - 2);
      if (slowFrames >= 24) {
        reducedQuality = true;
        renderer.setPixelRatio(Math.min(maxPixelRatio, 1));
        reflectionTarget.setSize(256, 256);
        resize();
      }
    } else {
      slowFrames = 0;
    }
    timer.update(timestamp);
    if (social.duel && screen === 'playing') {
      advanceDuel();
      carry = 0;
    } else {
      carry += Math.min(timer.getDelta(), 0.10);
    }
    while (carry >= fixedStep) {
      update(fixedStep);
      carry -= fixedStep;
    }
    if (needsDraw || screen === 'playing' || screen === 'impact' || (screen === 'title' && !reducedMotion.matches)) {
      draw(timestamp / 1000);
      needsDraw = false;
    }
  });
}
