import { RACE_CHECKPOINTS, ROADS } from './worldConfig';
import type { RaceEventDef, RaceEventId, RaceRecord } from '../types/game';

export const DEFAULT_RACE_ID: RaceEventId = 'shanhe_circuit';

interface CheckpointLike { x: number; z: number; width: number }

// Road centrelines are smoothed at load time. Checkpoints authored against
// the raw corner nodes would otherwise sit 10–20 m inside a rounded bend
// (outside the gate radius), so snap them onto the road the race uses.
function snapCheckpoints(roadId: string, checkpoints: CheckpointLike[]): CheckpointLike[] {
  const road = ROADS.find((item) => item.id === roadId);
  if (!road) return checkpoints;
  const nodes = road.nodes;
  const count = road.closed ? nodes.length : nodes.length - 1;
  return checkpoints.map((cp) => {
    let best = Infinity;
    let bx = cp.x;
    let bz = cp.z;
    for (let i = 0; i < count; i++) {
      const a = nodes[i];
      const b = nodes[(i + 1) % nodes.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-8) continue;
      const t = Math.max(0, Math.min(1, ((cp.x - a.x) * dx + (cp.z - a.z) * dz) / lenSq));
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const dist = (cp.x - px) ** 2 + (cp.z - pz) ** 2;
      if (dist < best) {
        best = dist;
        bx = px;
        bz = pz;
      }
    }
    return { ...cp, x: Math.round(bx * 100) / 100, z: Math.round(bz * 100) / 100 };
  });
}

/**
 * 各赛事共用同一套计时、检查点与结算逻辑：
 * - 青川环线最长：赤龙飞渡、岚山盘道、卧舟水洞与岚山回环；
 * - 赤壁丹崖拉力走西南砂石野径，经过断崖跳台；
 * - 铁笛驿道冲刺是旧驿直线加速赛，适合短时间反复刷纪录；
 * - 青鸾飞渡沿青鸾街跨江而过，是穿城短程冲刺。
 */
export const RACE_EVENTS: RaceEventDef[] = [
  {
    id: 'shanhe_circuit',
    name: '青川环线',
    kicker: '山河计时',
    description: '跨赤龙飞渡，登岚山盘道，穿卧舟水洞，沿岚山回环下山；十五处检查点。',
    start: { x: -20, z: 95, heading: Math.PI },
    checkpoints: RACE_CHECKPOINTS,
    starTimes: [245, 190, 150],
    rivalPace: 26,
    rewardFame: 1800,
    rewardCredits: 9000,
  },
  {
    id: 'danxia_sprint',
    name: '赤壁丹崖拉力',
    kicker: '丹霞计时',
    description: '自霁州西口折入赤壁野径，越过丹霞断崖跳台，沿砂石山壁绕回；六处检查点。',
    start: { x: -520, z: 560, heading: Math.atan2(-40, 120) },
    checkpoints: snapCheckpoints('southwest_offroad', [
      { x: -560, z: 680, width: 19 },
      { x: -640, z: 820, width: 19 },
      { x: -800, z: 880, width: 18 },
      { x: -950, z: 820, width: 18 },
      { x: -980, z: 480, width: 18 },
      { x: -560, z: 420, width: 18 },
    ]),
    starTimes: [125, 95, 72],
    rivalPace: 19,
    rewardFame: 1600,
    rewardCredits: 8000,
  },
  {
    id: 'railway_dash',
    name: '铁笛驿道冲刺',
    kicker: '驿道冲刺',
    description: '从 1932 铁笛旧驿出发，沿直线驿道一口气跑过六处检查点，冲至东端接驳口。',
    start: { x: -430, z: -130, heading: Math.PI / 2 },
    checkpoints: [
      { x: -300, z: -130, width: 16 },
      { x: -215, z: -130, width: 16 },
      { x: -130, z: -130, width: 16 },
      { x: -45, z: -130, width: 16 },
      { x: 40, z: -130, width: 16 },
      { x: 110, z: -130, width: 16 },
    ],
    starTimes: [22, 16, 13],
    rivalPace: 40,
    rewardFame: 1200,
    rewardCredits: 6000,
  },
  {
    id: 'qingluan_run',
    name: '青鸾飞渡',
    kicker: '霁川 · 穿城冲刺',
    description: '从青鸾桥南口向北，越过桥脊，冲向江北路口。过桥后留出刹车距离。',
    start: { x: -75, z: 112, heading: Math.PI },
    checkpoints: snapCheckpoints('qingluan_bridge', [
      { x: -74, z: 100, width: 14 },
      { x: -78, z: 60, width: 14 },
      { x: -97, z: 10, width: 14 },
      { x: -112, z: -30, width: 14 },
      { x: -117, z: -58, width: 14 },
      { x: -118, z: -70, width: 16 },
    ]),
    starTimes: [9, 6, 5],
    rivalPace: 48,
    rewardFame: 1100,
    rewardCredits: 5500,
  },
];

export function getRaceEvent(id: string | null | undefined): RaceEventDef {
  return RACE_EVENTS.find((event) => event.id === id) ?? RACE_EVENTS[0];
}

/** 计时赛按完赛用时评星：完赛至少一星，快于一星/二星/三星线依次增加。 */
export function calcRaceStars(seconds: number, starTimes: [number, number, number]): number {
  if (seconds <= starTimes[2]) return 3;
  if (seconds <= starTimes[1]) return 2;
  return 1;
}

export interface RaceSettlement {
  record: RaceRecord;
  isBest: boolean;
  /** 本次完赛评星（不一定等于历史最佳星数）。 */
  stars: number;
  fameReward: number;
  creditReward: number;
}

/**
 * 结算一次完赛：完赛次数总是 +1；只有刷新个人最佳用时才会获得
 * 基础奖励 + 本次评星加成，防止重复慢跑刷货币。
 */
export function settleRaceResult(
  event: RaceEventDef,
  finalSec: number,
  previous?: RaceRecord,
  place?: number,
): RaceSettlement {
  const safeSec = Math.max(0, finalSec);
  const isBest = !previous || safeSec < previous.bestTimeSec;
  const stars = calcRaceStars(safeSec, event.starTimes);
  const record: RaceRecord = {
    bestTimeSec: isBest ? safeSec : (previous as RaceRecord).bestTimeSec,
    bestStars: isBest ? Math.max(stars, previous?.bestStars ?? 0) : (previous as RaceRecord).bestStars,
    completions: (previous?.completions ?? 0) + 1,
  };
  const bestPlace = place === undefined ? previous?.bestPlace : Math.min(place, previous?.bestPlace ?? place);
  if (bestPlace !== undefined) record.bestPlace = bestPlace;
  return {
    record,
    isBest,
    stars,
    fameReward: isBest ? event.rewardFame + stars * 500 : 0,
    creditReward: isBest ? event.rewardCredits + stars * 2500 : 0,
  };
}
