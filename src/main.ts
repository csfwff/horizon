import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SoundEngine } from './audio/soundEngine';
import { CameraDirector } from './camera/cameraDirector';
import { newlyUnlockedAchievements } from './data/achievements';
import { DEFAULT_RACE_ID, getRaceEvent, settleRaceResult } from './data/events';
import { SEASONS, VEHICLES } from './data/vehicles';
import { BARN_FINDS, LANDMARKS, PR_STUNTS, ROADS } from './data/worldConfig';
import type {
  GameMode,
  GameProgress,
  PhotoFilter,
  PRStuntDef,
  RaceEventDef,
  RaceEventId,
  RacePhase,
  SeasonId,
  TelemetryState,
} from './types/game';
import { createProgressFromSave, saveProgress } from './systems/progressStore';
import { settleStuntResult } from './systems/stuntScoring';
import { treeColliderCount, treeColliderSnapshot } from './world/treeColliders';
import { HudManager, type MenuTab } from './ui/hud';
import './ui/styles.css';
import { RacePack } from './vehicles/racePack';
import {
  SimcadeCarController,
  type InputState,
} from './vehicles/physics';
import { buildWorld } from './world/worldBuilder';
import { createArtLookPass } from './rendering/artLookPass';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const hudRoot = document.getElementById('hud-root') as HTMLElement;

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  preserveDrawingBuffer: true, // 留影模式直接导出当前帧
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(
  60,
  window.innerWidth / window.innerHeight,
  0.35,
  2400,
);

// 后处理链：HDR 场景 → 柔和泛光 → ACES 输出。泛光只让日轮、车灯、桥灯和霓虹亮起。
const composerTarget = new THREE.WebGLRenderTarget(1, 1, {
  type: THREE.HalfFloatType,
  samples: 2,
});
const composer = new EffectComposer(renderer, composerTarget);
composer.setPixelRatio(renderer.getPixelRatio());
composer.setSize(window.innerWidth, window.innerHeight);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.16,
  0.38,
  1.12,
);
const artLook = createArtLookPass();
artLook.setSize(window.innerWidth, window.innerHeight, renderer.getPixelRatio());
composer.addPass(new RenderPass(scene, camera));
composer.addPass(bloomPass);
composer.addPass(artLook.pass);
composer.addPass(new OutputPass());

const world = buildWorld(scene, renderer);
const sound = new SoundEngine();

const playerCar = new SimcadeCarController(scene, VEHICLES[0]);
if (import.meta.env.DEV) {
  (window as unknown as { __horizonDebug?: unknown }).__horizonDebug = {
    THREE, scene, camera, renderer, world, playerCar,
    treeColliders: () => ({ count: treeColliderCount(), sample: treeColliderSnapshot() }),
  };
}
const pack = new RacePack(scene);
const cameraDirector = new CameraDirector(camera, playerCar.visual);

let currentSeasonId: SeasonId = 'spring';
let currentVehicleIdx = 0;
let appMode: GameMode = 'title';
let mapOpen = false;
if (import.meta.env.DEV) {
  const debug = (window as unknown as { __horizonDebug?: Record<string, unknown> }).__horizonDebug;
  if (debug) debug.getMode = () => appMode;
}
let selectedRaceId: RaceEventId = DEFAULT_RACE_ID;
let activeRace: RaceEventDef | null = null;
let racePhase: RacePhase = 'idle';
let raceCountdown = 0;
let raceCountdownShown = '';
let flashTimer = 0;
let currentPhotoFilter: PhotoFilter = 'none';
let hudHidden = false;
let journeyStarted = false;
let lastGear = '1';
let wasBoosting = false;
let lastTelemetry: TelemetryState = {
  speedKmh: 0,
  rpm: 900,
  gear: '1',
  surface: 'wet_asphalt',
  surfaceLabel: '微湿柏油',
  grip: 0.9,
  drifting: false,
  driftAngleDeg: 0,
  airborne: false,
  boostCharge: 100,
  boosting: false,
  landingImpact: 0,
  collisionImpact: 0,
  x: -20,
  y: 0.25,
  z: 20,
  headingRad: Math.PI,
};
let lastCollisionShake = 0;
let lastLandingShake = 0;

const progress: GameProgress = createProgressFromSave();
for (const barnId of progress.discoveredBarns) {
  world.setBarnDiscovered(barnId);
}
journeyStarted = progress.stats.journeys > 0;
let saveDirty = false;
let saveTimer: number | null = null;
let statSyncAccumulator = 0;

const IDLE_INPUT: InputState = {
  throttle: false,
  brake: false,
  left: false,
  right: false,
  handbrake: false,
  boost: false,
};
const keyInput: InputState = { ...IDLE_INPUT };
const touchInput: InputState = { ...IDLE_INPUT };

const stuntCooldowns: Record<string, number> = {};
let speedTrapActive: { stunt: PRStuntDef; peak: number } | null = null;
let activeDriftZone: { stunt: PRStuntDef; score: number } | null = null;
let dangerSignArmedTime = 0;
let armedDangerStunt: PRStuntDef | null = null;

const PHOTO_FILTER_CSS: Record<PhotoFilter, string> = {
  none: 'none',
  celadon: 'saturate(1.18) contrast(1.06) hue-rotate(-8deg)',
  autumn_gold: 'sepia(0.28) saturate(1.32) contrast(1.08)',
  ink_wash: 'grayscale(1) contrast(1.18) brightness(1.02)',
  neon_night: 'saturate(1.42) contrast(1.16) brightness(0.96)',
};
const PHOTO_FILTER_LABEL: Record<PhotoFilter, string> = {
  none: '原色',
  celadon: '青瓷',
  autumn_gold: '金秋',
  ink_wash: '水墨',
  neon_night: '霓虹',
};

let hud: HudManager;

function seasonFlags(): { isWinter: boolean; isSpring: boolean } {
  return {
    isWinter: currentSeasonId === 'winter',
    isSpring: currentSeasonId === 'spring',
  };
}

function ensureAudio(): void {
  sound.init();
  sound.setSeason(currentSeasonId);
  sound.setPaused(appMode !== 'driving');
}

function clearInputs(): void {
  Object.assign(keyInput, IDLE_INPUT);
  Object.assign(touchInput, IDLE_INPUT);
}

/** Full-screen paper map. Opening it pauses the simulation and releases keys. */
function setMapOpen(open: boolean): void {
  if (mapOpen === open) return;
  if (open && appMode !== 'driving' && appMode !== 'menu') return;
  mapOpen = open;
  clearInputs();
  hud.setMapOpen(open);
  if (appMode === 'driving') sound.setPaused(open);
  sound.playChime('ui');
}

function setCanvasFilter(filter: PhotoFilter): void {
  currentPhotoFilter = filter;
  canvas.className = filter === 'none' ? '' : `filter-${filter}`;
}

function syncIdleCar(): void {
  const season = SEASONS[currentSeasonId];
  lastTelemetry = playerCar.update(0, IDLE_INPUT, season);
}

function syncCarVisual(): void {
  playerCar.visual.root.position.copy(playerCar.position);
  playerCar.visual.root.rotation.order = 'YXZ';
  playerCar.visual.root.rotation.set(0, playerCar.headingRad, 0);
  playerCar.visual.root.updateMatrixWorld(true);
}

function markSaveDirty(immediate = false): void {
  saveDirty = true;
  if (immediate) {
    flushSave();
    return;
  }
  if (saveTimer !== null) return;
  saveTimer = window.setTimeout(() => {
    saveTimer = null;
    flushSave();
  }, 900);
}

function flushSave(): void {
  if (saveTimer !== null) {
    window.clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (!saveDirty) return;
  saveProgress(progress);
  saveDirty = false;
}

function refreshProgressionUi(): void {
  if (!hud) return;
  const activeId = racePhase !== 'idle' && activeRace ? activeRace.id : null;
  hud.refreshProgression(progress, activeId);
}

function syncAchievements(): void {
  if (!hud) return;
  const unlocked = newlyUnlockedAchievements(progress);
  if (unlocked.length === 0) return;
  for (const def of unlocked) {
    progress.unlockedAchievements.push(def.id);
    progress.fame += def.rewardFame;
    progress.credits += def.rewardCredits;
    hud.announceAchievement(def);
  }
  markSaveDirty();
  refreshProgressionUi();
}

function addVisited<T>(list: T[], value: T): boolean {
  if (list.includes(value)) return false;
  list.push(value);
  return true;
}

function recordSeasonVisit(id: SeasonId = currentSeasonId): void {
  if (!addVisited(progress.stats.seasonsVisited, id)) return;
  markSaveDirty();
  syncAchievements();
  refreshProgressionUi();
}

function recordVehicleDriven(id: string): void {
  if (!addVisited(progress.stats.vehiclesDriven, id)) return;
  markSaveDirty();
  syncAchievements();
  refreshProgressionUi();
}

function recordPhotoFilter(filter: PhotoFilter): void {
  if (!addVisited(progress.stats.photoFiltersUsed, filter)) return;
  markSaveDirty();
  syncAchievements();
  refreshProgressionUi();
}

function updatePlayerStats(dt: number, tel: TelemetryState): void {
  const stats = progress.stats;
  const distance = (Math.max(0, tel.speedKmh) / 3.6) * dt;
  stats.distanceM += distance;
  if (hudHidden) stats.hiddenDistanceM += distance;
  if (tel.speedKmh > stats.topSpeedKmh) stats.topSpeedKmh = tel.speedKmh;
  addVisited(stats.surfacesDriven, tel.surface);
  for (const landmark of LANDMARKS) {
    if (stats.landmarksVisited.includes(landmark.id)) continue;
    const dx = playerCar.position.x - landmark.x;
    const dz = playerCar.position.z - landmark.z;
    if (dx * dx + dz * dz <= 120 * 120) {
      stats.landmarksVisited.push(landmark.id);
    }
  }
  statSyncAccumulator += dt;
  if (statSyncAccumulator >= 0.5) {
    statSyncAccumulator = 0;
    markSaveDirty();
    syncAchievements();
  }
}

function resetStuntTracking(): void {
  speedTrapActive = null;
  activeDriftZone = null;
  armedDangerStunt = null;
  dangerSignArmedTime = 0;
}

function formatRaceClock(seconds: number): string {
  const safe = Math.max(0, seconds);
  return `${String(Math.floor(safe / 60)).padStart(2, '0')}:${String(Math.floor(safe % 60)).padStart(2, '0')}`;
}

function finishRace(): void {
  const event = activeRace;
  if (!event) return;
  const finalSec = Math.max(0, progress.raceTimeSec);
  const place = pack.result;
  const settlement = settleRaceResult(event, finalSec, progress.raceRecords[event.id], place);
  progress.raceRecords[event.id] = settlement.record;
  selectedRaceId = event.id;
  if (settlement.isBest) {
    progress.fame += settlement.fameReward;
    progress.credits += settlement.creditReward;
  }

  racePhase = 'idle';
  activeRace = null;
  progress.raceActive = false;
  pack.stop();
  world.setRaceCheckpointsVisible(false, 0);
  hud.setRaceActive(false);
  hud.setCountdown('完赛', place);
  flashTimer = 1.45;
  sound.playChime('finish');
  resetStuntTracking();

  const bestLine = settlement.isBest
    ? '刷新个人最佳'
    : `个人最佳 ${formatRaceClock(settlement.record.bestTimeSec)}`;
  const rewardLine = settlement.isBest
    ? `清望 +${settlement.fameReward.toLocaleString('zh-CN')}，青蚨 +${settlement.creditReward.toLocaleString('zh-CN')}`
    : '未刷新最佳，不计额外奖励';
  const starsText = `${'★'.repeat(settlement.stars)}${'☆'.repeat(3 - settlement.stars)}`;
  hud.pushLog(
    `${event.name} · 第 ${place} 名`,
    `${formatRaceClock(finalSec)}，${starsText}，${bestLine}。${rewardLine}。`,
    { stamp: '冠' },
  );
  markSaveDirty();
  syncAchievements();
  refreshProgressionUi();
}

function abortRace(silent = false): void {
  const wasActive = racePhase !== 'idle' || progress.raceActive;
  const abortedName = activeRace?.name;
  racePhase = 'idle';
  activeRace = null;
  progress.raceActive = false;
  progress.raceCheckpointIdx = 0;
  progress.raceTimeSec = 0;
  flashTimer = 0;
  raceCountdownShown = '';
  pack.stop();
  world.setRaceCheckpointsVisible(false, 0);
  hud.setCountdown(null);
  hud.setRaceActive(false);
  resetStuntTracking();
  if (wasActive && !silent) {
    hud.pushLog('计时赛已中止', abortedName ? `${abortedName}已收起，霁溪山河重新回到自由行旅。` : '赛程已收起，霁溪山河重新回到自由行旅。', {
      stamp: '止',
      tone: 'red',
    });
  }
  refreshProgressionUi();
}

function startRaceCountdown(eventId: RaceEventId = selectedRaceId): void {
  if (racePhase !== 'idle') abortRace(true);
  const event = getRaceEvent(eventId);
  selectedRaceId = event.id;
  resetStuntTracking();
  const { isWinter, isSpring } = seasonFlags();
  clearInputs();
  const gridHeight = pack.start(event);
  playerCar.resetTo(
    event.start.x,
    event.start.z,
    event.start.heading,
    isWinter,
    isSpring,
    gridHeight,
  );
  playerCar.velocity.set(0, 0, 0);
  playerCar.angularVel = 0;
  syncCarVisual();
  cameraDirector.snapToCar(playerCar);
  activeRace = event;
  racePhase = 'countdown';
  raceCountdown = 3;
  raceCountdownShown = '3';
  flashTimer = 0;
  progress.raceActive = true;
  progress.raceCheckpointIdx = 0;
  progress.raceTimeSec = 0;
  world.setRaceCheckpointsVisible(true, 0, pack.gates);
  hud.setRaceEvent(event);
  hud.setRaceActive(true);
  hud.setCountdown('3');
  sound.init();
  sound.setSeason(currentSeasonId);
  sound.setPaused(false);
  sound.playChime('countdown');
  hud.pushLog(`${event.kicker} · 就位`, `三秒后发车。${event.description}`, {
    stamp: '旗',
  });
  refreshProgressionUi();
}

function toggleRace(): void {
  ensureAudio();
  if (racePhase !== 'idle' || progress.raceActive) {
    abortRace(false);
  } else {
    startRaceCountdown(selectedRaceId);
  }
}

function updateRaceCountdown(dt: number): void {
  if (racePhase === 'countdown' && activeRace) {
    raceCountdown -= dt;
    if (raceCountdown <= 0) {
      racePhase = 'running';
      raceCountdown = 0;
      raceCountdownShown = '';
      progress.raceTimeSec = 0;
      hud.setCountdown('出发');
      flashTimer = 0.9;
      sound.playChime('start');
    } else {
      const shown = String(Math.ceil(raceCountdown));
      if (shown !== raceCountdownShown) {
        raceCountdownShown = shown;
        hud.setCountdown(shown);
        sound.playChime('countdown');
      }
    }
  }
}

function changeSeason(sid: SeasonId): void {
  if (sid === currentSeasonId) {
    hud.setSeasonActive(sid);
    return;
  }
  ensureAudio();
  if (racePhase !== 'idle' || progress.raceActive) abortRace(true);
  currentSeasonId = sid;
  const cfg = SEASONS[sid];
  world.transitionSeason(cfg, 1.6);
  sound.setSeason(sid);
  if (appMode !== 'photo') {
    setCanvasFilter('none');
    hud.setPhotoFilter('none');
  }
  hud.setSeasonActive(sid);
  hud.showSeasonCaption(sid);
  sound.playChime('season');
  if (appMode !== 'title') recordSeasonVisit(sid);
  if (appMode === 'title') {
    syncIdleCar();
  }
}
function selectVehicle(vehicleId: string): void {
  const idx = VEHICLES.findIndex((v) => v.id === vehicleId);
  if (idx < 0) return;
  ensureAudio();
  if (racePhase !== 'idle' || progress.raceActive) abortRace(true);
  currentVehicleIdx = idx;
  const spec = VEHICLES[idx];
  playerCar.swapSpec(scene, spec);
  cameraDirector.setRig(playerCar.visual);
  lastGear = spec.isElectric ? 'E' : '1';
  wasBoosting = false;
  syncCarVisual();
  hud.renderCarDrawer(spec.id);
  hud.pushLog(`换乘 · ${spec.brand} ${spec.model}`, spec.tagline, {
    stamp: '乘',
    tone: 'teal',
  });
  sound.playChime('ui');
  recordVehicleDriven(spec.id);
}

function teleportTo(x: number, z: number, heading = Math.PI): void {
  ensureAudio();
  resetStuntTracking();
  if (racePhase !== 'idle' || progress.raceActive) abortRace(false);
  const { isWinter, isSpring } = seasonFlags();
  // Two refined destinations: in winter the lake stop steps onto the ice;
  // the water cave stop starts under the arch instead of on the hillside above it.
  const isLakeStop = Math.abs(x + 165) < 2 && Math.abs(z + 326) < 3;
  const targetZ = isLakeStop && isWinter ? -358 : z;
  const bore = ROADS.find(r => r.tunnelRange && Math.abs(x - r.nodes[1].x) < r.width / 2 &&
    z >= r.tunnelRange[0] && z <= r.tunnelRange[1]);
  const sampleY = bore ? bore.nodes[1].y : 50;
  playerCar.resetTo(x, targetZ, heading, isWinter, isSpring, sampleY);
  syncCarVisual();
  cameraDirector.snapToCar(playerCar);
  clearInputs();
  lastGear = '1';
  wasBoosting = false;
  hud.pushLog('驿站快传 · 抵达', '车头已朝向新路段。深吸一口气，继续行旅。', {
    stamp: '驿',
    tone: 'teal',
  });
  sound.playChime('ui');
  progress.stats.teleports += 1;
  markSaveDirty();
  syncAchievements();
}

function resetCarAtCurrentPlace(): void {
  resetStuntTracking();
  const { isWinter, isSpring } = seasonFlags();
  playerCar.resetTo(
    playerCar.position.x,
    playerCar.position.z,
    playerCar.headingRad,
    isWinter,
    isSpring,
    playerCar.position.y,
  );
  clearInputs();
  cameraDirector.snapToCar(playerCar);
  syncCarVisual();
}

function openMenu(
  tab: MenuTab = 'journey',
  view: 'home' | 'planner' = 'home',
): void {
  if (appMode !== 'driving') return;
  appMode = 'menu';
  clearInputs();
  sound.init();
  sound.setPaused(true);
  sound.playChime('ui');
  hud.setMenuView(view, tab);
  hud.setMode('menu');
  syncAchievements();
  refreshProgressionUi();
}

function resumeDriving(): void {
  if (appMode !== 'menu') return;
  appMode = 'driving';
  clearInputs();
  sound.setPaused(false);
  sound.playChime('ui');
  hud.setMode('driving');
}

function enterPhoto(fromMenu = false): void {
  if (appMode !== 'driving' && !(fromMenu && appMode === 'menu')) return;
  if (racePhase !== 'idle' || progress.raceActive) abortRace(true);
  resetStuntTracking();
  clearInputs();
  appMode = 'photo';
  currentPhotoFilter = 'none';
  canvas.className = '';
  hud.setPhotoFilter('none');
  recordPhotoFilter('none');
  cameraDirector.photoYaw = playerCar.headingRad + 0.65;
  cameraDirector.photoPitch = 0.24;
  cameraDirector.photoDist = 9.2;
  // 留影镜头离车很近，车灯收一点，避免光斑吞掉整张照片
  const lightsOn = SEASONS[currentSeasonId].nightMode || lastTelemetry.surface === 'tunnel';
  const photoLight = lightsOn ? 18 : 0;
  playerCar.visual.headlightLeft.intensity = photoLight;
  playerCar.visual.headlightRight.intensity = photoLight;
  sound.init();
  sound.setSeason(currentSeasonId);
  sound.setPaused(true);
  sound.playChime('ui');
  hud.setMode('photo');
}

function exitPhoto(): void {
  if (appMode !== 'photo') return;
  appMode = 'driving';
  currentPhotoFilter = 'none';
  canvas.className = '';
  hud.setPhotoFilter('none');
  clearInputs();
  sound.setPaused(false);
  sound.playChime('ui');
  hud.setMode('driving');
}

function beginJourney(): void {
  if (appMode !== 'title') return;
  appMode = 'driving';
  clearInputs();
  sound.init();
  sound.setSeason(currentSeasonId);
  sound.setPaused(false);
  sound.playChime('start');
  hud.setMode('driving');
  const first = !journeyStarted;
  journeyStarted = true;
  progress.stats.journeys += 1;
  recordSeasonVisit(currentSeasonId);
  recordVehicleDriven(VEHICLES[currentVehicleIdx].id);
  markSaveDirty();
  syncAchievements();
  window.setTimeout(() => {
    if (appMode !== 'driving') return;
    if (first) {
      hud.pushLog(
        '晨雾未散，车灯初暖',
        '沿朱红长桥【赤龙飞渡】向北，去往岚山盘道、瑶镜天湖与卧舟水洞。',
        { stamp: '启' },
      );
    } else {
      hud.pushLog('行旅继续', '山河仍在原处，车头已朝向新的路面。', {
        stamp: '续',
        tone: 'teal',
      });
    }
  }, first ? 700 : 350);
}

function returnToTitle(): void {
  if (racePhase !== 'idle' || progress.raceActive) abortRace(true);
  clearInputs();
  appMode = 'title';
  racePhase = 'idle';
  flashTimer = 0;
  setCanvasFilter('none');
  hud.setPhotoFilter('none');
  hud.setHudHidden(false);
  hudHidden = false;
  const { isWinter, isSpring } = seasonFlags();
  playerCar.resetTo(-20, 20, Math.PI, isWinter, isSpring);
  playerCar.velocity.set(0, 0, 0);
  playerCar.angularVel = 0;
  syncCarVisual();
  syncIdleCar();
  cameraDirector.snapToTitle(playerCar);
  sound.init();
  sound.setSeason(currentSeasonId);
  sound.setPaused(true);
  hud.setMode('title');
}

function toggleHud(): void {
  if (appMode !== 'driving') return;
  hudHidden = !hudHidden;
  hud.setHudHidden(hudHidden);
}

function selectPhotoFilter(filter: PhotoFilter): void {
  setCanvasFilter(filter);
  hud.setPhotoFilter(filter);
  recordPhotoFilter(filter);
}

function snapshotPhoto(): void {
  const width = canvas.width;
  const height = canvas.height;
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d');
  if (!ctx) return;
  ctx.filter = PHOTO_FILTER_CSS[currentPhotoFilter] || 'none';
  ctx.drawImage(canvas, 0, 0, width, height);
  ctx.filter = 'none';

  // 给留影盖一枚小小的题签，导出后也保留此刻的时令
  const pad = Math.round(width * 0.026);
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)';
  ctx.shadowBlur = Math.round(width * 0.008);
  ctx.fillStyle = 'rgba(242, 238, 227, 0.86)';
  ctx.font = `${Math.round(width * 0.021)}px "STKaiti", "KaiTi", "SimSun", serif`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'bottom';
  ctx.fillText('双星渡 · 青川行记', pad, height - pad);
  ctx.font = `${Math.round(width * 0.009)}px "Microsoft YaHei", "PingFang SC", sans-serif`;
  ctx.fillStyle = 'rgba(230, 194, 125, 0.82)';
  ctx.textAlign = 'right';
  ctx.fillText(
    `${SEASONS[currentSeasonId].name} · 留影（${PHOTO_FILTER_LABEL[currentPhotoFilter]}）`,
    width - pad,
    height - pad,
  );

  out.toBlob((blob) => {
    if (!blob) {
      hud.showPhotoNotice('留影未能导出');
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `twinstar_horizon_${currentSeasonId}_${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    hud.showPhotoNotice('留影已保存为 PNG');
    progress.stats.snapshots += 1;
    markSaveDirty();
    syncAchievements();
  }, 'image/png');
}

function setReducedMotion(enabled: boolean): void {
  cameraDirector.setReducedMotion(enabled);
  hud.setReducedMotion(enabled);
}

/** 漂移区与飞跃在落地/离区时调用；仅一星以上、且刷新最佳才入册并发奖。 */
function settlePrStunt(stunt: PRStuntDef, rawValue: number): void {
  const previous = progress.stuntRecords[stunt.id];
  const settlement = settleStuntResult(stunt, rawValue, previous);
  if (!settlement) return;
  progress.stuntRecords[stunt.id] = settlement.record;
  progress.fame += settlement.fameReward;
  progress.credits += settlement.creditReward;

  let verb: string;
  let stamp: string;
  let tone: 'gold' | 'teal' = 'gold';
  if (stunt.type === 'speed_trap') {
    verb = '测速门定格';
    stamp = '速';
  } else if (stunt.type === 'danger_sign') {
    verb = '滞空飞跃';
    stamp = '跃';
  } else {
    verb = '漂移段结算';
    stamp = '滑';
    tone = 'teal';
  }
  const score = settlement.record.best;
  const stars = settlement.stars;
  const valueText = stunt.unit === '分' ? `${score.toLocaleString('zh-CN')} 分` : `${score} ${stunt.unit}`;
  const targetText =
    stunt.unit === '分'
      ? `${stunt.starThresholds[2].toLocaleString('zh-CN')} 分`
      : `${stunt.starThresholds[2]} ${stunt.unit}`;
  sound.playChime('stunt');
  cameraDirector.addTrauma(0.08);
  hud.pushLog(
    `${stunt.name} · ${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}`,
    `${verb} ${valueText}（三星线 ${targetText}）。清望 +${settlement.fameReward.toLocaleString('zh-CN')}，青蚨 +${settlement.creditReward.toLocaleString('zh-CN')}。`,
    { stamp, tone },
  );
  markSaveDirty();
  syncAchievements();
  refreshProgressionUi();
}

function updateGameplayMechanics(
  dt: number,
  nowSec: number,
  tel: TelemetryState,
): void {
  // 1. 技巧连携：漂移、腾空与极速积攒技巧点，收招时结算清望与青蚨
  let skillAdded = 0;
  let skillLabel = '';
  if (tel.airborne) {
    skillAdded += 420 * dt;
    skillLabel = '御风腾空';
  } else if (tel.drifting && tel.speedKmh > 32) {
    skillAdded += (120 + tel.driftAngleDeg * 8) * dt;
    skillLabel = '横走漂移';
  } else if (tel.speedKmh > 190) {
    skillAdded += (tel.speedKmh - 140) * 1.4 * dt;
    skillLabel = '破风极速';
  }

  if (skillAdded > 0) {
    progress.skillPoints += skillAdded;
    progress.activeSkillName = skillLabel;
    progress.activeSkillTimer = 2.2;
    progress.activeSkillCombo = Math.min(5, 1 + Math.floor(progress.skillPoints / 600) * 0.5);
  } else if (progress.activeSkillTimer > 0) {
    progress.activeSkillTimer -= dt;
    if (progress.activeSkillTimer <= 0 && progress.skillPoints > 40) {
      const gained = Math.round(progress.skillPoints * progress.activeSkillCombo);
      progress.fame += gained;
      progress.credits += Math.round(gained * 0.5);
      progress.skillPoints = 0;
      progress.activeSkillCombo = 1;
      markSaveDirty();
    }
  }

  // 2. PR 特技点：测速门取区间峰值，飞跃落地结算，漂移离区结算
  for (const s of PR_STUNTS) {
    const dist = Math.hypot(tel.x - s.x, tel.z - s.z);
    if (s.type === 'speed_trap') {
      if (dist < s.radius) {
        if (!speedTrapActive || speedTrapActive.stunt.id !== s.id) {
          speedTrapActive = { stunt: s, peak: tel.speedKmh };
        } else {
          speedTrapActive.peak = Math.max(speedTrapActive.peak, tel.speedKmh);
        }
      } else if (speedTrapActive && speedTrapActive.stunt.id === s.id) {
        const peak = speedTrapActive.peak;
        speedTrapActive = null;
        if (peak > 40 && nowSec - (stuntCooldowns[s.id] ?? -999) > 3) {
          stuntCooldowns[s.id] = nowSec;
          settlePrStunt(s, peak);
        }
      }
    } else if (s.type === 'danger_sign') {
      if (dist < s.radius) {
        armedDangerStunt = s;
        dangerSignArmedTime = nowSec;
      }
    } else if (s.type === 'drift_zone') {
      // The railway straight runs underneath the mountain drift zone.
      if (dist < s.radius && (s.id !== 'stunt_touge_drift' || tel.y > 5)) {
        if (!activeDriftZone || activeDriftZone.stunt.id !== s.id) {
          activeDriftZone = { stunt: s, score: 0 };
        }
        if (tel.drifting && tel.speedKmh > 25) {
          activeDriftZone.score += (tel.speedKmh * 12 + tel.driftAngleDeg * 25) * dt;
        }
      } else if (activeDriftZone && activeDriftZone.stunt.id === s.id) {
        const finalScore = activeDriftZone.score;
        activeDriftZone = null;
        settlePrStunt(s, finalScore);
      }
    }
  }

  // 飞跃跳台落地结算；超时未落地则解除蓄势，避免拿别的落点冒领
  if (armedDangerStunt && nowSec - dangerSignArmedTime >= 9) {
    armedDangerStunt = null;
  }
  if (playerCar.justLandedJump && armedDangerStunt && nowSec - dangerSignArmedTime < 9) {
    const armed = armedDangerStunt;
    armedDangerStunt = null;
    settlePrStunt(armed, playerCar.lastJumpDistance);
  }

  // 3. 藏锋旧馆
  for (const b of BARN_FINDS) {
    if (progress.discoveredBarns.includes(b.id)) continue;
    const d = Math.hypot(tel.x - b.x, tel.z - b.z);
    if (d < 15) {
      progress.discoveredBarns.push(b.id);
      progress.fame += b.rewardFame;
      progress.credits += b.rewardCredits;
      world.setBarnDiscovered(b.id);
      sound.playChime('barn');
      hud.pushLog(`寻获旧馆 · ${b.name}`, `${b.lore} 奖励清望 +${b.rewardFame}、青蚨 +${b.rewardCredits.toLocaleString()}。`, {
        stamp: '藏',
        tone: 'teal',
      });
      markSaveDirty();
      syncAchievements();
    }
  }

  // 4. 山河赛事：只有正式发车后才计时与推进检查点
  const race = activeRace;
  if (racePhase === 'running' && progress.raceActive && race) {
    progress.raceTimeSec += dt;
    const cp = pack.gates[progress.raceCheckpointIdx];
    if (cp) {
      const dist = Math.hypot(tel.x - cp.x, tel.z - cp.z);
      if (dist < cp.width * 0.72 && Math.abs(tel.y - cp.y) < 5) {
        if (progress.raceCheckpointIdx + 1 >= race.checkpoints.length) {
          finishRace();
        } else {
          progress.raceCheckpointIdx++;
          world.setRaceCheckpointsVisible(true, progress.raceCheckpointIdx, pack.gates);
          sound.playChime('checkpoint');
        }
      }
    }
  }
}

function updateTelemetryFeedback(tel: TelemetryState, nowSec: number): void {
  if (tel.landingImpact > 0.035 && nowSec - lastLandingShake > 0.25) {
    lastLandingShake = nowSec;
    cameraDirector.addTrauma(Math.min(0.62, tel.landingImpact * 0.62));
    sound.playImpact(tel.landingImpact, 'landing');
  }
  if (tel.collisionImpact > 0.04 && nowSec - lastCollisionShake > 0.24) {
    lastCollisionShake = nowSec;
    cameraDirector.addTrauma(Math.min(0.55, tel.collisionImpact * 0.5));
    sound.playImpact(tel.collisionImpact, 'collision');
  }
  if (tel.boosting !== wasBoosting) {
    wasBoosting = tel.boosting;
    sound.playBoost(tel.boosting);
  }
  if (tel.gear !== lastGear) {
    const shifted = tel.speedKmh > 12 && racePhase !== 'countdown';
    lastGear = tel.gear;
    if (shifted && !VEHICLES[currentVehicleIdx].isElectric) sound.playShift();
  }
}

function updateHudForCurrentState(telemetry: TelemetryState): void {
  hud.update(telemetry, progress, pack.standing(telemetry, progress.raceCheckpointIdx));
}

// ---------------------------------------------------------------- HUD wiring
hud = new HudManager(hudRoot, {
  onStartGame: () => beginJourney(),
  onOpenMenu: () => openMenu('journey', 'home'),
  onResume: () => resumeDriving(),
  onReturnToTitle: () => returnToTitle(),
  onSeasonChange: (sid) => changeSeason(sid),
  onVehicleChange: (vid) => selectVehicle(vid),
  onTeleport: (x, z, heading) => teleportTo(x, z, heading),
  onStartRace: (eventId) => {
    ensureAudio();
    startRaceCountdown(eventId);
  },
  onAbortRace: () => {
    ensureAudio();
    abortRace(false);
  },
  onTogglePhoto: () => {
    if (appMode === 'menu') enterPhoto(true);
    else if (appMode === 'photo') exitPhoto();
    else if (appMode === 'driving') enterPhoto();
  },
  onPhotoFilterChange: (filter) => selectPhotoFilter(filter),
  onTakeSnapshot: () => snapshotPhoto(),
  onToggleRadio: (enabled) => {
    ensureAudio();
    while (sound.radioEnabled !== enabled) sound.toggleRadio();
    hud.setRadioState(sound.radioEnabled);
    sound.playChime('ui');
  },
  onToggleMute: (muted) => {
    ensureAudio();
    if (sound.muted !== muted) sound.toggleMute();
    hud.setMuteState(sound.muted);
  },
  onToggleReducedMotion: (reduced) => setReducedMotion(reduced),
  onResetCar: () => {
    ensureAudio();
    resetCarAtCurrentPlace();
    sound.playChime('ui');
  },
  onMapToggle: () => setMapOpen(!mapOpen),
  onTouchInput: (key, pressed) => {
    ensureAudio();
    touchInput[key] = pressed;
  },
});

hud.setSeasonActive(currentSeasonId);
hud.renderCarDrawer(VEHICLES[currentVehicleIdx].id);
hud.setRaceActive(false);
hud.setRaceEvent(getRaceEvent(selectedRaceId));
hud.setRadioState(sound.radioEnabled);
hud.setMuteState(sound.muted);
hud.setReducedMotion(false);
refreshProgressionUi();

// 初始世界：春雨微湿，车停在赤龙飞渡南桥头
world.applySeason(SEASONS[currentSeasonId]);
playerCar.resetTo(-20, 20, Math.PI, false, true);
playerCar.velocity.set(0, 0, 0);
playerCar.angularVel = 0;
syncCarVisual();
syncIdleCar();
cameraDirector.snapToTitle(playerCar);
sound.setSeason(currentSeasonId);

// --------------------------------------------------------------- input & UI
window.addEventListener('keydown', (e) => {
  const code = e.code;

  // The full map is a paused paper overlay: Tab opens/closes it, Esc folds it
  // away, and every other driving hotkey is intentionally swallowed while it
  // covers the road.
  if (mapOpen) {
    if (code === 'Tab' || code === 'Escape') {
      e.preventDefault();
      setMapOpen(false);
    }
    return;
  }
  if (code === 'Tab') {
    if (appMode === 'driving' || appMode === 'menu') {
      e.preventDefault();
      setMapOpen(true);
    }
    return;
  }

  if (appMode === 'driving') {
    if (code === 'KeyW' || code === 'ArrowUp') keyInput.throttle = true;
    if (code === 'KeyS' || code === 'ArrowDown') keyInput.brake = true;
    if (code === 'KeyA' || code === 'ArrowLeft') keyInput.left = true;
    if (code === 'KeyD' || code === 'ArrowRight') keyInput.right = true;
    if (code === 'Space') {
      keyInput.handbrake = true;
      e.preventDefault();
    }
    if (code === 'ShiftLeft' || code === 'ShiftRight') keyInput.boost = true;
    if (code === 'ArrowUp' || code === 'ArrowDown' || code === 'ArrowLeft' || code === 'ArrowRight') {
      e.preventDefault();
    }
  }

  if (e.repeat) return;

  const seasonByCode: Record<string, SeasonId> = {
    Digit1: 'spring',
    Digit2: 'summer',
    Digit3: 'autumn',
    Digit4: 'winter',
  };

  if (code === 'Escape') {
    if (appMode === 'menu') {
      if (!hud.handleMenuBack()) resumeDriving();
    } else if (appMode === 'photo') exitPhoto();
    else if (appMode === 'driving') openMenu();
    return;
  }

  if (code === 'Enter' && appMode === 'title') {
    e.preventDefault();
    beginJourney();
    return;
  }

  if (code === 'KeyM' && (appMode === 'driving' || appMode === 'menu')) {
    ensureAudio();
    const enabled = sound.toggleRadio();
    hud.setRadioState(enabled);
    if (appMode === 'driving') {
      hud.pushLog('星野电台', enabled ? '电波重新接入，沿路的五声音阶继续。' : '电台关闭，只留山谷与引擎。', {
        stamp: '播',
        tone: enabled ? 'gold' : 'red',
      });
    }
    sound.playChime('ui');
    return;
  }

  if (code === 'KeyV') {
    if (appMode === 'driving') openMenu('journey', 'planner');
    else if (appMode === 'menu') hud.setMenuView('planner', 'journey');
    return;
  }

  if (code === 'KeyH') {
    toggleHud();
    return;
  }

  if (code === 'KeyC' && appMode === 'driving') {
    const next = cameraDirector.cycleDriveMode();
    const names = {
      rally: '山河俯瞰',
      chase: '紧凑跟车',
      far: '广角风光',
      cockpit: '座舱第一人称',
    } as const;
    hud.pushLog('视角切换', names[next], { stamp: '目', tone: 'teal' });
    sound.playChime('ui');
    return;
  }

  if (code === 'KeyT' && appMode === 'driving') {
    toggleRace();
    return;
  }

  if (code === 'KeyP') {
    if (appMode === 'driving') enterPhoto();
    else if (appMode === 'photo') exitPhoto();
    return;
  }

  if (code === 'KeyR' && appMode === 'driving') {
    resetCarAtCurrentPlace();
    return;
  }

  if (code in seasonByCode) {
    if (appMode === 'driving' || appMode === 'title') {
      changeSeason(seasonByCode[code]);
    }
  }
});

window.addEventListener('keyup', (e) => {
  const code = e.code;
  if (code === 'KeyW' || code === 'ArrowUp') keyInput.throttle = false;
  if (code === 'KeyS' || code === 'ArrowDown') keyInput.brake = false;
  if (code === 'KeyA' || code === 'ArrowLeft') keyInput.left = false;
  if (code === 'KeyD' || code === 'ArrowRight') keyInput.right = false;
  if (code === 'Space') keyInput.handbrake = false;
  if (code === 'ShiftLeft' || code === 'ShiftRight') keyInput.boost = false;
});

window.addEventListener('blur', () => {
  clearInputs();
});
window.addEventListener('pagehide', () => flushSave());
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') flushSave();
});

// 留影模式：指针环绕、滚轮缩放
let photoDragging = false;
let photoLastX = 0;
let photoLastY = 0;

canvas.addEventListener('pointerdown', (e) => {
  if (appMode !== 'photo') return;
  photoDragging = true;
  photoLastX = e.clientX;
  photoLastY = e.clientY;
  try {
    canvas.setPointerCapture(e.pointerId);
  } catch {
    // ignore
  }
});
window.addEventListener('pointermove', (e) => {
  if (appMode !== 'photo' || !photoDragging) return;
  cameraDirector.orbitPhoto(e.clientX - photoLastX, e.clientY - photoLastY);
  photoLastX = e.clientX;
  photoLastY = e.clientY;
});
const endPhotoDrag = (): void => {
  photoDragging = false;
};
window.addEventListener('pointerup', endPhotoDrag);
window.addEventListener('pointercancel', endPhotoDrag);
canvas.addEventListener(
  'wheel',
  (e) => {
    if (appMode !== 'photo') return;
    e.preventDefault();
    cameraDirector.zoomPhoto(e.deltaY);
  },
  { passive: false },
);

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio, 2);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(dpr);
  renderer.setSize(w, h);
  composer.setPixelRatio(dpr);
  composer.setSize(w, h);
  artLook.setSize(w, h, dpr);
});

// ------------------------------------------------------------------- loop
let lastTime = performance.now();

function frame(nowMs: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min((nowMs - lastTime) / 1000, 0.05);
  lastTime = nowMs;
  const nowSec = nowMs / 1000;
  const season = SEASONS[currentSeasonId];

  if (appMode === 'driving') {
    if (mapOpen) {
      // The paper map is a paused sheet: freeze physics, timers, rivals and
      // audio, then keep the HUD/overview alive for reading the road ahead.
      updateHudForCurrentState(lastTelemetry);
    } else {
      if (racePhase === 'countdown') updateRaceCountdown(dt);

      const mergedInput: InputState = {
        throttle: keyInput.throttle || touchInput.throttle,
        brake: keyInput.brake || touchInput.brake,
        left: keyInput.left || touchInput.left,
        right: keyInput.right || touchInput.right,
        handbrake: keyInput.handbrake || touchInput.handbrake,
        boost: keyInput.boost || touchInput.boost,
      };
      const carInput = racePhase === 'countdown' ? IDLE_INPUT : mergedInput;
      if (racePhase === 'running' && progress.raceActive) {
        pack.update(Math.min(dt, SimcadeCarController.maxStep), currentSeasonId === 'winter', playerCar.position);
      }
      const telemetry = playerCar.update(dt, carInput, season, pack.contacts);
      lastTelemetry = telemetry;

      updateGameplayMechanics(dt, nowSec, telemetry);
      updatePlayerStats(dt, telemetry);
      updateTelemetryFeedback(telemetry, nowSec);

      if (flashTimer > 0) {
        flashTimer -= dt;
        if (flashTimer <= 0) hud.setCountdown(null);
      }

      sound.updateCarAudio({
        rpm: telemetry.rpm,
        speedKmh: telemetry.speedKmh,
        drifting: telemetry.drifting,
        isElectric: VEHICLES[currentVehicleIdx].isElectric,
        boosting: telemetry.boosting,
        throttle: carInput.throttle ? 1 : 0,
        surface: telemetry.surface,
        inTunnel: telemetry.surface === 'tunnel',
      });

      cameraDirector.update(
        dt,
        nowSec,
        'driving',
        playerCar,
        telemetry.speedKmh,
        telemetry.boosting,
      );
      updateHudForCurrentState(telemetry);
    }
  } else if (appMode === 'title') {
    cameraDirector.update(dt, nowSec, 'title', playerCar, 0, false);
    sound.updateCarAudio({
      rpm: 900,
      speedKmh: 0,
      drifting: false,
      isElectric: VEHICLES[currentVehicleIdx].isElectric,
      boosting: false,
      throttle: 0,
      surface: lastTelemetry.surface,
      inTunnel: lastTelemetry.surface === 'tunnel',
    });
  } else if (appMode === 'photo') {
    cameraDirector.update(dt, nowSec, 'photo', playerCar, 0, false);
  } else if (appMode === 'menu') {
    updateHudForCurrentState(lastTelemetry);
  }

  // 座舱视角会移去挡在相机前的车顶/玻璃外壳；回到车外视角时恢复。
  const cockpitActive = (appMode === 'driving' || appMode === 'menu') && cameraDirector.driveMode === 'cockpit';
  for (const occluder of playerCar.visual.cockpitOccluders) {
    occluder.visible = !cockpitActive;
  }
  playerCar.visual.cockpitGroup.visible = cockpitActive;

  // 世界氛围（云、波光、舟鸟、雪雨、灯火）在所有模式中都保持呼吸
  world.setStuntMarkersVisible(appMode !== 'title');
  world.updateEffects(dt, nowSec, playerCar.position);

  composer.render(dt);
}

requestAnimationFrame(frame);


