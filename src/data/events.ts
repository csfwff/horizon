import { RACE_CHECKPOINTS } from './worldConfig';
import type { RaceEventDef, RaceEventId, RaceRecord } from '../types/game';

export const DEFAULT_RACE_ID: RaceEventId = 'shanhe_circuit';

/**
 * 各赛事共用同一套计时、检查点与结算逻辑：
 * - 青川环线最长、弯道与水洞最多，是原来的十五检查点正赛；
 * - 赤壁丹崖拉力走西南砂石野径，经过丹霞跳台；
 * - 铁笛驿道冲刺是旧驿直线加速赛，适合短时间反复刷纪录。
 */
export const RACE_EVENTS: RaceEventDef[] = [
  {
    id: 'shanhe_circuit',
    name: '青川环线',
    kicker: '山河计时',
    description: '赤龙飞渡、霁溪环城、青云三十六盘、卧舟水洞，跨济川桥，经双龙街折返旧驿；十五处检查点。',
    start: { x: -20, z: 140, heading: Math.PI },
    checkpoints: RACE_CHECKPOINTS,
    starTimes: [210, 165, 135],
    rivalPace: 26,
    rewardFame: 1800,
    rewardCredits: 9000,
  },
  {
    id: 'danxia_sprint',
    name: '赤壁丹崖拉力',
    kicker: '丹霞计时',
    description: '自婺南高速西口折入赤壁野径，越过丹霞跳台，沿砂石山壁绕一圈返回；六处检查点。',
    start: { x: -20, z: 245, heading: Math.atan2(-100, 145) },
    checkpoints: [
      { x: -120, z: 390, width: 19 },
      { x: -340, z: 475, width: 19 },
      { x: -460, z: 444, width: 18 },
      { x: -535, z: 425, width: 18 },
      { x: -460, z: 325, width: 18 },
      { x: -390, z: 245, width: 18 },
    ],
    starTimes: [125, 95, 72],
    rivalPace: 19,
    rewardFame: 1600,
    rewardCredits: 8000,
  },
  {
    id: 'railway_dash',
    name: '铁笛驿道冲刺',
    kicker: '驿道冲刺',
    description: '从 1932 铁笛旧驿（江北）出发，沿直线驿道一口气跑过六处检查点，冲至东端接驳口。',
    start: { x: -390, z: -245, heading: Math.PI / 2 },
    checkpoints: [
      { x: -300, z: -245, width: 16 },
      { x: -215, z: -245, width: 16 },
      { x: -130, z: -245, width: 16 },
      { x: -45, z: -245, width: 16 },
      { x: 40, z: -245, width: 16 },
      { x: 110, z: -245, width: 16 },
    ],
    starTimes: [21, 15, 12],
    rivalPace: 40,
    rewardFame: 1200,
    rewardCredits: 6000,
  },
  {
    id: 'shuanglong_run',
    name: '双龙飞渡',
    kicker: '金华 · 穿城冲刺',
    description: '从双龙南街向北，越过双龙桥的桥脊，冲向江北路口。过桥后留出刹车距离。',
    start: { x: 68, z: 300, heading: Math.PI },
    checkpoints: [245, 155, 88, 24, -22, -82].map((z) => ({ x: 68, z, width: 14 })),
    starTimes: [14, 9, 7],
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
