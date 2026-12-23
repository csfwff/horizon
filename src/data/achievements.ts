import { RACE_EVENTS } from './events';
import { BARN_FINDS, PR_STUNTS } from './worldConfig';
import type {
  AchievementCategory,
  AchievementDef,
  GameProgress,
  PhotoFilter,
  RaceEventId,
} from '../types/game';

export const ACHIEVEMENT_CATEGORIES: { id: AchievementCategory; label: string; note: string }[] = [
  { id: 'journey', label: '行旅', note: '出发、时令与座驾' },
  { id: 'race', label: '赛事', note: '四条计时路线' },
  { id: 'stunt', label: '特技', note: '测速 · 飞跃 · 漂移' },
  { id: 'explore', label: '寻访', note: '旧馆、地标与山水' },
  { id: 'photo', label: '留影', note: '镜头、滤镜与风' },
];

const ALL_PHOTO_FILTERS: PhotoFilter[] = ['none', 'celadon', 'autumn_gold', 'ink_wash', 'neon_night'];
const SPEED_STUNTS = PR_STUNTS.filter((stunt) => stunt.type === 'speed_trap');
const JUMP_STUNTS = PR_STUNTS.filter((stunt) => stunt.type === 'danger_sign');
const DRIFT_STUNTS = PR_STUNTS.filter((stunt) => stunt.type === 'drift_zone');

function stuntStars(p: GameProgress, id: string): number {
  return p.stuntRecords[id]?.stars ?? 0;
}

function hasRaceFinish(p: GameProgress, id: RaceEventId): boolean {
  return (p.raceRecords[id]?.completions ?? 0) > 0;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  // ---------------------------------------------------------------- 行旅
  {
    id: 'journey_first_start',
    category: 'journey',
    seal: '启',
    title: '鸣笛初程',
    description: '第一次鸣笛出发，沿青川公路启程。',
    rewardFame: 600,
    rewardCredits: 1200,
    check: (p) => p.stats.journeys >= 1,
  },
  {
    id: 'journey_four_seasons',
    category: 'journey',
    seal: '时',
    title: '四时行旅',
    description: '春、夏、秋、冬四季都曾上路。',
    rewardFame: 1800,
    rewardCredits: 4000,
    check: (p) => p.stats.seasonsVisited.length >= 4,
  },
  {
    id: 'journey_four_cars',
    category: 'journey',
    seal: '骏',
    title: '四骏同途',
    description: '驾驶过全部四辆座驾。',
    rewardFame: 1800,
    rewardCredits: 4000,
    check: (p) => p.stats.vehiclesDriven.length >= 4,
  },
  {
    id: 'journey_long_road',
    category: 'journey',
    seal: '程',
    title: '青川长路',
    description: '累计行驶 12 公里。',
    rewardFame: 2000,
    rewardCredits: 4500,
    check: (p) => p.stats.distanceM >= 12000,
  },
  {
    id: 'journey_teleports',
    category: 'journey',
    seal: '驿',
    title: '驿路常客',
    description: '使用驿站快传累计 4 次。',
    rewardFame: 1000,
    rewardCredits: 2000,
    check: (p) => p.stats.teleports >= 4,
  },

  // ---------------------------------------------------------------- 赛事
  {
    id: 'race_first_finish',
    category: 'race',
    seal: '赛',
    title: '初登赛道',
    description: '完成任意一条计时路线。',
    rewardFame: 1000,
    rewardCredits: 3000,
    check: (p) => RACE_EVENTS.some((event) => hasRaceFinish(p, event.id)),
  },
  {
    id: 'race_circuit',
    category: 'race',
    seal: '环',
    title: '环线车手',
    description: '在青川环线冲过终点。',
    rewardFame: 2200,
    rewardCredits: 6000,
    check: (p) => hasRaceFinish(p, 'shanhe_circuit'),
  },
  {
    id: 'race_danxia',
    category: 'race',
    seal: '崖',
    title: '丹崖飞将',
    description: '在赤壁丹崖拉力冲过终点。',
    rewardFame: 1800,
    rewardCredits: 5000,
    check: (p) => hasRaceFinish(p, 'danxia_sprint'),
  },
  {
    id: 'race_railway',
    category: 'race',
    seal: '笛',
    title: '铁笛迅羽',
    description: '在铁笛驿道冲刺冲过终点。',
    rewardFame: 1600,
    rewardCredits: 4500,
    check: (p) => hasRaceFinish(p, 'railway_dash'),
  },
  {
    id: 'race_all_routes',
    category: 'race',
    seal: '通',
    title: '三线皆通',
    description: '完成青川环线、赤壁丹崖拉力和铁笛驿道冲刺。',
    rewardFame: 3500,
    rewardCredits: 9000,
    check: (p) => hasRaceFinish(p, 'shanhe_circuit') && hasRaceFinish(p, 'danxia_sprint') &&
      hasRaceFinish(p, 'railway_dash'),
  },
  {
    id: 'race_three_stars',
    category: 'race',
    seal: '星',
    title: '三星车手',
    description: '任意计时路线拿到三星评价。',
    rewardFame: 3000,
    rewardCredits: 8000,
    check: (p) => RACE_EVENTS.some((event) => (p.raceRecords[event.id]?.bestStars ?? 0) >= 3),
  },

  // ---------------------------------------------------------------- 特技
  {
    id: 'stunt_first',
    category: 'stunt',
    seal: '技',
    title: '初试锋芒',
    description: '在任意 PR 特技点取得至少一星。',
    rewardFame: 800,
    rewardCredits: 2000,
    check: (p) => PR_STUNTS.some((stunt) => stuntStars(p, stunt.id) >= 1),
  },
  {
    id: 'stunt_all_speed_traps',
    category: 'stunt',
    seal: '速',
    title: '测速三绝',
    description: '三处测速门都取得至少一星。',
    rewardFame: 1600,
    rewardCredits: 4000,
    check: (p) => SPEED_STUNTS.every((stunt) => stuntStars(p, stunt.id) >= 1),
  },
  {
    id: 'stunt_all_jumps',
    category: 'stunt',
    seal: '跃',
    title: '飞越双台',
    description: '两处飞跃台都取得至少一星。',
    rewardFame: 1600,
    rewardCredits: 4000,
    check: (p) => JUMP_STUNTS.every((stunt) => stuntStars(p, stunt.id) >= 1),
  },
  {
    id: 'stunt_all_drifts',
    category: 'stunt',
    seal: '滑',
    title: '横走双弯',
    description: '两处漂移段都取得至少一星。',
    rewardFame: 1600,
    rewardCredits: 4000,
    check: (p) => DRIFT_STUNTS.every((stunt) => stuntStars(p, stunt.id) >= 1),
  },
  {
    id: 'stunt_all_seven',
    category: 'stunt',
    seal: '全',
    title: '七技俱全',
    description: '七处 PR 特技点全部取得至少一星。',
    rewardFame: 3500,
    rewardCredits: 8000,
    check: (p) => PR_STUNTS.every((stunt) => stuntStars(p, stunt.id) >= 1),
  },

  // ---------------------------------------------------------------- 寻访
  {
    id: 'explore_first_barn',
    category: 'explore',
    seal: '藏',
    title: '藏锋初现',
    description: '发现第一处藏锋旧馆。',
    rewardFame: 1000,
    rewardCredits: 2500,
    check: (p) => p.discoveredBarns.length >= 1,
  },
  {
    id: 'explore_all_barns',
    category: 'explore',
    seal: '珍',
    title: '三馆寻珍',
    description: '寻获全部三处藏锋旧馆。',
    rewardFame: 3000,
    rewardCredits: 8000,
    check: (p) => BARN_FINDS.every((barn) => p.discoveredBarns.includes(barn.id)),
  },
  {
    id: 'explore_landmarks',
    category: 'explore',
    seal: '景',
    title: '五景入目',
    description: '探访至少五处青川地标。',
    rewardFame: 1400,
    rewardCredits: 3500,
    check: (p) => p.stats.landmarksVisited.length >= 5,
  },
  {
    id: 'explore_tunnel_ice',
    category: 'explore',
    seal: '冰',
    title: '洞天冰湖',
    description: '驶过卧舟水洞，并在冬季踏上瑶镜冰面。',
    rewardFame: 1600,
    rewardCredits: 4000,
    check: (p) =>
      p.stats.surfacesDriven.includes('tunnel') && p.stats.surfacesDriven.includes('ice'),
  },

  // ---------------------------------------------------------------- 留影
  {
    id: 'photo_first_snapshot',
    category: 'photo',
    seal: '影',
    title: '初见留影',
    description: '保存第一张山野留影 PNG。',
    rewardFame: 700,
    rewardCredits: 1500,
    check: (p) => p.stats.snapshots >= 1,
  },
  {
    id: 'photo_all_filters',
    category: 'photo',
    seal: '色',
    title: '五色入镜',
    description: '五种留影滤镜都使用过。',
    rewardFame: 1000,
    rewardCredits: 2200,
    check: (p) => ALL_PHOTO_FILTERS.every((filter) => p.stats.photoFiltersUsed.includes(filter)),
  },
  {
    id: 'photo_hidden_road',
    category: 'photo',
    seal: '隐',
    title: '无字之路',
    description: '隐藏驾驶界面行驶 300 米。',
    rewardFame: 1200,
    rewardCredits: 2800,
    check: (p) => p.stats.hiddenDistanceM >= 300,
  },
  {
    id: 'photo_speed_200',
    category: 'photo',
    seal: '风',
    title: '破风二百',
    description: '最高速度达到 200 km/h。',
    rewardFame: 1600,
    rewardCredits: 4000,
    check: (p) => p.stats.topSpeedKmh >= 200,
  },
];

/** 返回当前进度下、尚未记入的已达成功业（不修改 progress）。 */
export function newlyUnlockedAchievements(progress: GameProgress): AchievementDef[] {
  return ACHIEVEMENTS.filter(
    (achievement) =>
      !progress.unlockedAchievements.includes(achievement.id) && achievement.check(progress),
  );
}
