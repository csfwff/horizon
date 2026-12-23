import type { PRStuntDef, StuntRecord } from '../types/game';

export interface StuntSettlement {
  record: StuntRecord;
  stars: number;
  fameReward: number;
  creditReward: number;
}

const STUNT_REWARDS: Record<
  PRStuntDef['type'],
  { baseFame: number; perStarFame: number; baseCredits: number; perStarCredits: number }
> = {
  speed_trap: { baseFame: 300, perStarFame: 350, baseCredits: 1200, perStarCredits: 1800 },
  danger_sign: { baseFame: 350, perStarFame: 450, baseCredits: 1800, perStarCredits: 2400 },
  drift_zone: { baseFame: 400, perStarFame: 400, baseCredits: 1500, perStarCredits: 2000 },
};

function stuntStars(value: number, thresholds: [number, number, number]): number {
  if (value >= thresholds[2]) return 3;
  if (value >= thresholds[1]) return 2;
  if (value >= thresholds[0]) return 1;
  return 0;
}

/**
 * PR 特技结算：未达一星线或没有刷新该点最佳成绩时返回 null；
 * 每个特技点只在首次入册 / 刷新最佳时发一次奖，避免原地重复刷取。
 */
export function settleStuntResult(
  stunt: PRStuntDef,
  rawValue: number,
  previous?: StuntRecord,
): StuntSettlement | null {
  const value = Math.round(rawValue);
  const stars = stuntStars(value, stunt.starThresholds);
  if (stars < 1) return null;
  if (previous && value <= previous.best) return null;
  const reward = STUNT_REWARDS[stunt.type];
  return {
    record: { best: value, stars },
    stars,
    fameReward: reward.baseFame + stars * reward.perStarFame,
    creditReward: reward.baseCredits + stars * reward.perStarCredits,
  };
}
