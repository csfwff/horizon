import { ACHIEVEMENTS } from '../data/achievements';
import { RACE_EVENTS } from '../data/events';
import { SEASONS, VEHICLES } from '../data/vehicles';
import { BARN_FINDS, LANDMARKS, PR_STUNTS } from '../data/worldConfig';
import type {
  GameProgress,
  PhotoFilter,
  PlayerStats,
  RaceEventId,
  RaceRecord,
  SeasonId,
  StuntRecord,
  SurfaceType,
} from '../types/game';

export const SAVE_KEY = 'twinstar-horizon-save-v1';

export interface SavedProgress {
  version: 1;
  fame: number;
  credits: number;
  discoveredBarns: string[];
  stuntRecords: Record<string, StuntRecord>;
  raceRecords: Partial<Record<RaceEventId, RaceRecord>>;
  unlockedAchievements: string[];
  stats: PlayerStats;
}

const SEASON_IDS = Object.keys(SEASONS) as SeasonId[];
const PHOTO_FILTER_IDS: PhotoFilter[] = ['none', 'celadon', 'autumn_gold', 'ink_wash', 'neon_night'];
const SURFACE_IDS: SurfaceType[] = [
  'asphalt',
  'wet_asphalt',
  'bridge',
  'dirt',
  'grass',
  'ice',
  'snow',
  'water',
  'tunnel',
];

export function createDefaultStats(): PlayerStats {
  return {
    journeys: 0,
    distanceM: 0,
    topSpeedKmh: 0,
    teleports: 0,
    snapshots: 0,
    hiddenDistanceM: 0,
    seasonsVisited: [],
    vehiclesDriven: [],
    photoFiltersUsed: [],
    landmarksVisited: [],
    surfacesDriven: [],
  };
}

export function createDefaultProgress(): GameProgress {
  return {
    fame: 1200,
    credits: 50000,
    skillPoints: 0,
    activeSkillName: '',
    activeSkillCombo: 1.0,
    activeSkillTimer: 0,
    discoveredBarns: [],
    stuntRecords: {},
    raceRecords: {},
    unlockedAchievements: [],
    stats: createDefaultStats(),
    raceActive: false,
    raceCheckpointIdx: 0,
    raceTimeSec: 0,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown, fallback: number, min = 0, max = 1e9): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function stringArray(value: unknown, allowed?: readonly string[]): string[] {
  if (!Array.isArray(value)) return [];
  const allow = allowed ? new Set(allowed) : null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    if (allow && !allow.has(item)) continue;
    if (!out.includes(item)) out.push(item);
  }
  return out;
}

function sanitizeStats(value: unknown): PlayerStats {
  const base = createDefaultStats();
  if (!isRecord(value)) return base;
  return {
    journeys: Math.floor(finiteNumber(value.journeys, 0, 0, 1e6)),
    distanceM: finiteNumber(value.distanceM, 0, 0),
    topSpeedKmh: finiteNumber(value.topSpeedKmh, 0, 0, 1000),
    teleports: Math.floor(finiteNumber(value.teleports, 0, 0, 1e6)),
    snapshots: Math.floor(finiteNumber(value.snapshots, 0, 0, 1e6)),
    hiddenDistanceM: finiteNumber(value.hiddenDistanceM, 0, 0),
    seasonsVisited: stringArray(value.seasonsVisited, SEASON_IDS) as SeasonId[],
    vehiclesDriven: stringArray(
      value.vehiclesDriven,
      VEHICLES.map((vehicle) => vehicle.id),
    ),
    photoFiltersUsed: stringArray(value.photoFiltersUsed, PHOTO_FILTER_IDS) as PhotoFilter[],
    landmarksVisited: stringArray(
      value.landmarksVisited,
      LANDMARKS.map((landmark) => landmark.id),
    ),
    surfacesDriven: stringArray(value.surfacesDriven, SURFACE_IDS) as SurfaceType[],
  };
}

function sanitizeStuntRecords(value: unknown): Record<string, StuntRecord> {
  const out: Record<string, StuntRecord> = {};
  if (!isRecord(value)) return out;
  for (const stunt of PR_STUNTS) {
    const raw = value[stunt.id];
    if (!isRecord(raw)) continue;
    const best = finiteNumber(raw.best, 0, 0);
    const stars = Math.floor(finiteNumber(raw.stars, 0, 0, 3));
    if (best <= 0 || stars < 1) continue;
    out[stunt.id] = { best, stars };
  }
  return out;
}

function sanitizeRaceRecords(value: unknown): Partial<Record<RaceEventId, RaceRecord>> {
  const out: Partial<Record<RaceEventId, RaceRecord>> = {};
  if (!isRecord(value)) return out;
  for (const event of RACE_EVENTS) {
    const raw = value[event.id];
    if (!isRecord(raw)) continue;
    const bestTimeSec = finiteNumber(raw.bestTimeSec, 0, 0);
    const bestStars = Math.floor(finiteNumber(raw.bestStars, 0, 0, 3));
    const completions = Math.floor(finiteNumber(raw.completions, 0, 0, 1e6));
    if (bestTimeSec <= 0 || bestStars < 1 || completions < 1) continue;
    const bestPlace = raw.bestPlace;
    out[event.id] = { bestTimeSec, bestStars, completions,
      ...(typeof bestPlace === 'number' && Number.isInteger(bestPlace) && bestPlace >= 1 && bestPlace <= 4
        ? { bestPlace } : {}) };

  }
  return out;
}

function sanitizeSaved(value: unknown): SavedProgress | null {
  if (!isRecord(value) || value.version !== 1) return null;
  return {
    version: 1,
    fame: finiteNumber(value.fame, 1200, 0),
    credits: finiteNumber(value.credits, 50000, 0),
    discoveredBarns: stringArray(
      value.discoveredBarns,
      BARN_FINDS.map((barn) => barn.id),
    ),
    stuntRecords: sanitizeStuntRecords(value.stuntRecords),
    raceRecords: sanitizeRaceRecords(value.raceRecords),
    unlockedAchievements: stringArray(
      value.unlockedAchievements,
      ACHIEVEMENTS.map((achievement) => achievement.id),
    ),
    stats: sanitizeStats(value.stats),
  };
}

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadSavedProgress(): SavedProgress | null {
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(SAVE_KEY);
    if (!raw) return null;
    return sanitizeSaved(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function hydrateProgress(target: GameProgress, saved: SavedProgress): void {
  target.fame = saved.fame;
  target.credits = saved.credits;
  target.discoveredBarns = [...saved.discoveredBarns];
  target.stuntRecords = { ...saved.stuntRecords };
  target.raceRecords = { ...saved.raceRecords };
  target.unlockedAchievements = [...saved.unlockedAchievements];
  target.stats = { ...saved.stats, seasonsVisited: [...saved.stats.seasonsVisited], vehiclesDriven: [...saved.stats.vehiclesDriven], photoFiltersUsed: [...saved.stats.photoFiltersUsed], landmarksVisited: [...saved.stats.landmarksVisited], surfacesDriven: [...saved.stats.surfacesDriven] };
}

export function createProgressFromSave(): GameProgress {
  const progress = createDefaultProgress();
  const saved = loadSavedProgress();
  if (saved) hydrateProgress(progress, saved);
  return progress;
}

export function saveProgress(progress: GameProgress): void {
  const storage = getStorage();
  if (!storage) return;
  const snapshot: SavedProgress = {
    version: 1,
    fame: progress.fame,
    credits: progress.credits,
    discoveredBarns: progress.discoveredBarns.filter((id) => BARN_FINDS.some((barn) => barn.id === id)),
    stuntRecords: Object.fromEntries(
      Object.entries(progress.stuntRecords).filter(([id]) => PR_STUNTS.some((stunt) => stunt.id === id)),
    ),
    raceRecords: Object.fromEntries(
      Object.entries(progress.raceRecords).filter(([id]) => RACE_EVENTS.some((event) => event.id === id)),
    ),
    unlockedAchievements: progress.unlockedAchievements.filter((id) =>
      ACHIEVEMENTS.some((achievement) => achievement.id === id),
    ),
    stats: sanitizeStats(progress.stats),
  };
  try {
    storage.setItem(SAVE_KEY, JSON.stringify(snapshot));
  } catch {
    // 本地档不可写（隐私模式、配额或浏览器策略）时静默退回会话内进度。
  }
}
