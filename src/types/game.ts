export type SeasonId = 'spring' | 'summer' | 'autumn' | 'winter';

export type SurfaceType =
  | 'asphalt'
  | 'wet_asphalt'
  | 'bridge'
  | 'dirt'
  | 'grass'
  | 'ice'
  | 'snow'
  | 'water'
  | 'tunnel';

export type CameraMode = 'rally' | 'chase' | 'far' | 'cockpit' | 'orbit';

export type GameMode = 'title' | 'driving' | 'menu' | 'photo';

export type RacePhase = 'idle' | 'countdown' | 'running';

export type PhotoFilter = 'none' | 'celadon' | 'autumn_gold' | 'ink_wash' | 'neon_night';

export interface SeasonConfig {
  id: SeasonId;
  name: string;
  poem: string;
  subtitle: string;
  skyTop: number;
  skyHorizon: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  ambientColor: number;
  ambientIntensity: number;
  grassColor: number;
  foliagePrimary: number;
  foliageSecondary: number;
  asphaltColor: number;
  asphaltGrip: number;
  exposure: number;
  cloudCover: number;
  starAmount: number;
  waterDeep: number;
  waterShallow: number;
  lakeFrozen: boolean;
  nightMode: boolean;
  particleType: 'rain' | 'firefly' | 'leaves' | 'snow';
  badgeColor: string;
}

export interface VehicleSpec {
  id: string;
  brand: string;
  model: string;
  piClass: string;
  piScore: number;
  tagline: string;
  drivetrain: 'RWD' | 'AWD';
  bodyStyle: 'coupe' | 'shooting_brake' | 'van' | 'offroad';
  primaryColor: number;
  secondaryColor: number;
  accentColor: number;
  maxSpeedKmh: number;
  accelPower: number;
  turnRate: number;
  driftFactor: number;
  offroadGripBonus: number;
  suspensionHeight: number;
  isElectric: boolean;
  wheelbase: number;
  trackWidth: number;
}

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface RoadNode {
  x: number;
  y: number;
  z: number;
}

export type RoadKind = 'street' | 'mountain' | 'highway' | 'rural' | 'bridge' | 'tunnel';

export interface RoadDefinition {
  id: string;
  name: string;
  width: number;
  surface: SurfaceType;
  kind?: RoadKind;
  closed?: boolean;
  isBridge?: boolean;
  isTunnel?: boolean;
  /** 这些下标开始的线段是高架（不压地形、落桥墩），用于混合快速路。 */
  bridgeFrom?: number[];
  /** 隧道路段的洞身范围（z 区间），洞内判定与引道压平的分界。 */
  tunnelRange?: [number, number];
  nodes: RoadNode[];
}

export interface LandmarkDef {
  id: string;
  name: string;
  subtitle: string;
  x: number;
  z: number;
  color: string;
}

export type CityBuildingKind =
  | 'tower'
  | 'apartment'
  | 'shop'
  | 'mall'
  | 'hotel'
  | 'hospital'
  | 'school'
  | 'university'
  | 'industrial';

/** One generated building footprint. The renderer turns it into a detailed
 *  facade, roof and (optionally) night-window assembly. */
export interface CityBuildingSpec {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  yaw: number;
  kind: CityBuildingKind;
  color: number;
  name?: string;
}

export type CampusKind = 'school' | 'university' | 'hospital';

/** A campus reservation: its blocks are separate building specs, the field /
 *  running track is drawn by the campus renderer. */
export interface CityCampusSpec {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  yaw: number;
  kind: CampusKind;
  name: string;
  field: boolean;
}

export interface CityRailLine {
  id: string;
  kind: 'rail' | 'highspeed' | 'metro' | 'branch';
  pts: [number, number][];
}

export interface CityPowerLine {
  id: string;
  towers: [number, number][];
  height: number;
}

export interface CityFarmland {
  idx: number;
  pts: [number, number][];
}

export interface PRStuntDef {
  id: string;
  type: 'speed_trap' | 'danger_sign' | 'drift_zone';
  name: string;
  x: number;
  z: number;
  radius: number;
  headingRad?: number;
  starThresholds: [number, number, number]; // [1*, 2*, 3*]
  unit: string;
}

export interface BarnFindDef {
  id: string;
  name: string;
  lore: string;
  x: number;
  z: number;
  rewardCredits: number;
  rewardFame: number;
}

export interface RaceCheckpoint {
  heading?: number;
  y?: number;
  x: number;
  z: number;
  width: number;
}

export type RaceEventId = 'shanhe_circuit' | 'danxia_sprint' | 'railway_dash' | 'qingluan_run';

export interface RaceEventDef {
  id: RaceEventId;
  /** 路线名，如“青川环线”。 */
  name: string;
  /** 赛事类别题签，如“山河计时”。 */
  kicker: string;
  description: string;
  start: { x: number; z: number; heading: number };
  checkpoints: RaceCheckpoint[];
  /** [一星, 二星, 三星] 的完赛时间上限（秒，越小越快）；完赛至少一星。 */
  starTimes: [number, number, number];
  rivalPace: number;
  rewardFame: number;
  rewardCredits: number;
}

export interface RaceRecord {
  bestPlace?: number;
  bestTimeSec: number;
  bestStars: number;
  completions: number;
}

export interface StuntRecord {
  best: number;
  stars: number;
}

export interface PlayerStats {
  journeys: number;
  distanceM: number;
  topSpeedKmh: number;
  teleports: number;
  snapshots: number;
  hiddenDistanceM: number;
  seasonsVisited: SeasonId[];
  vehiclesDriven: string[];
  photoFiltersUsed: PhotoFilter[];
  landmarksVisited: string[];
  surfacesDriven: SurfaceType[];
}

export type AchievementCategory = 'journey' | 'race' | 'stunt' | 'explore' | 'photo';

export interface AchievementDef {
  id: string;
  category: AchievementCategory;
  seal: string;
  title: string;
  description: string;
  rewardFame: number;
  rewardCredits: number;
  check: (progress: GameProgress) => boolean;
}

export interface TelemetryState {
  speedKmh: number;
  rpm: number; // 1000..8500
  gear: string; // 'R', '1'..'6', 'E'
  surface: SurfaceType;
  surfaceLabel: string;
  grip: number;
  drifting: boolean;
  driftAngleDeg: number;
  airborne: boolean;
  boostCharge: number; // 0..100
  boosting: boolean;
  /** 0..1 impact strength for the current frame (landing). */
  landingImpact: number;
  /** 0..1 impact strength for the current frame (collision). */
  collisionImpact: number;
  x: number;
  y: number;
  z: number;
  headingRad: number;
}

export interface GameProgress {
  fame: number;
  credits: number;
  skillPoints: number;
  activeSkillName: string;
  activeSkillCombo: number;
  activeSkillTimer: number;
  discoveredBarns: string[];
  stuntRecords: Record<string, StuntRecord>;
  raceRecords: Partial<Record<RaceEventId, RaceRecord>>;
  unlockedAchievements: string[];
  stats: PlayerStats;
  raceActive: boolean;
  raceCheckpointIdx: number;
  raceTimeSec: number;
}
