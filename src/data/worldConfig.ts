import {
  CITY_ANCHORS,
  CITY_BUILDINGS,
  CITY_CAMPUSES,
  CITY_LAKES,
  CITY_RIVER_PATHS,
  CITY_ROADS,
} from './cityWorld';
import type {
  BarnFindDef,
  LandmarkDef,
  PRStuntDef,
  RaceCheckpoint,
  RoadDefinition,
} from '../types/game';
import { smoothRoads } from './roadSmooth';

export const WORLD_HALF_SIZE = 1100;
export const WATER_LEVEL = -2.2;
export const ROADS: RoadDefinition[] = smoothRoads(CITY_ROADS);
export const RIVER_PATHS = CITY_RIVER_PATHS;
export const CONFLUENCE = { x: 0, z: 0 };

const lake = (id: string) => {
  const found = CITY_LAKES.find((item) => item.id === id);
  if (!found) throw new Error(`missing lake ${id}`);
  return found;
};
const qilu = lake('qilu');
const yaojing = lake('yaojing');
const yunxiu = lake('yunxiu');

export const HUHAITANG = {
  x: qilu.x, z: qilu.z, rx: qilu.rx, rz: qilu.rz, waterY: qilu.waterY,
};
export const XIANYUAN_LAKE = {
  x: yunxiu.x, z: yunxiu.z, radius: Math.max(yunxiu.rx, yunxiu.rz), waterY: yunxiu.waterY,
};
export const LAKE_CENTER = { x: yaojing.x, z: yaojing.z };
export const LAKE_RADIUS = Math.max(yaojing.rx, yaojing.rz);
export const LAKE_RX = yaojing.rx;
export const LAKE_RZ = yaojing.rz;
export const LAKE_WATER_Y = yaojing.waterY;

const tunnelRoad = ROADS.find((road) => road.id === 'dragon_tunnel')!;
const tunnelNodes = tunnelRoad.nodes;
export const TUNNEL_CONFIG = {
  centerX: tunnelNodes[0].x,
  startZ: tunnelNodes[0].z,
  endZ: tunnelNodes[tunnelNodes.length - 1].z,
  width: tunnelRoad.width,
  floorStartY: tunnelNodes[0].y,
  floorEndY: tunnelNodes[tunnelNodes.length - 1].y,
  ceilingHeight: 11.5,
};

const westRoad = ROADS.find((road) => road.id === 'ring_west_tunnel')!;
const westNodes = westRoad.nodes;
export const WEST_TUNNEL = {
  x: westNodes[2].x,
  start: westNodes[1].z,
  end: westNodes[3].z,
  floor: westNodes[2].y,
};

export const ANCHORS = {
  confluence: { x: 0, z: 0 },
  oldTown: { x: CITY_ANCHORS.oldTown[0], z: CITY_ANCHORS.oldTown[1] },
  pagoda: { x: CITY_ANCHORS.pagoda[0], z: CITY_ANCHORS.pagoda[1] },
  pavilion: { x: CITY_ANCHORS.pavilion[0], z: CITY_ANCHORS.pavilion[1] },
  station: { x: CITY_ANCHORS.station[0], z: CITY_ANCHORS.station[1] },
  university: { x: CITY_ANCHORS.university[0], z: CITY_ANCHORS.university[1] },
  lake: { x: CITY_ANCHORS.lake[0], z: CITY_ANCHORS.lake[1] },
  stadium: { x: CITY_ANCHORS.stadium[0], z: CITY_ANCHORS.stadium[1] },
  mountainPeak: { x: CITY_ANCHORS.mountainPeak[0], z: CITY_ANCHORS.mountainPeak[1] },
  mountainLake: { x: CITY_ANCHORS.mountainLake[0], z: CITY_ANCHORS.mountainLake[1] },
  tunnel: { x: CITY_ANCHORS.tunnel[0], z: CITY_ANCHORS.tunnel[1] },
  xianyuan: { x: CITY_ANCHORS.xianyuan[0], z: CITY_ANCHORS.xianyuan[1] },
  palace: { x: CITY_ANCHORS.palace[0], z: CITY_ANCHORS.palace[1] },
  market: { x: CITY_ANCHORS.market[0], z: CITY_ANCHORS.market[1] },
  village: { x: CITY_ANCHORS.village[0], z: CITY_ANCHORS.village[1] },
  danxia: { x: CITY_ANCHORS.danxia[0], z: CITY_ANCHORS.danxia[1] },
  bridge: { x: CITY_ANCHORS.bridge[0], z: CITY_ANCHORS.bridge[1] },
  ringTunnel: { x: CITY_ANCHORS.ringTunnel[0], z: CITY_ANCHORS.ringTunnel[1] },
  expressway: { x: CITY_ANCHORS.expressway[0], z: CITY_ANCHORS.expressway[1] },
  cityCenter: { x: CITY_ANCHORS.cityCenter[0], z: CITY_ANCHORS.cityCenter[1] },
};

const coreLandmarks: LandmarkDef[] = [
  {
    id: 'red_bridge', name: '赤龙飞渡',
    subtitle: '三江洲朱红飘带长桥 · 霁江虹影',
    x: -20, z: 0, color: '#e04f44',
  },
  {
    id: 'pagoda', name: '凌云琉璃塔',
    subtitle: '九重飞檐望江塔 · 霁州旧城',
    ...ANCHORS.pagoda, color: '#f2b84b',
  },
  {
    id: 'pavilion', name: '醉月凭栏阁',
    subtitle: '青石绣巷古楼群 · 霁州旧城',
    ...ANCHORS.pavilion, color: '#84c9b8',
  },
  {
    id: 'railway', name: '1932 铁笛旧驿',
    subtitle: '老轨月台与复古机车 · 北岸旧站',
    ...ANCHORS.station, color: '#d48653',
  },
  {
    id: 'peak', name: '玉簪孤峰',
    subtitle: '擎天火山锥峰 · 北岚奇峰',
    ...ANCHORS.mountainPeak, color: '#78b878',
  },
  {
    id: 'tunnel', name: '卧舟水洞',
    subtitle: '穿山溶洞暗河通道 · 北岚幽洞',
    ...ANCHORS.tunnel, color: '#42d4e8',
  },
  {
    id: 'lake', name: '瑶镜天湖',
    subtitle: '冬日冰封高山平湖 · 北岚天池',
    ...ANCHORS.mountainLake, color: '#6ec4ff',
  },
  {
    id: 'palace', name: '梦华千宫',
    subtitle: '万象风华台主会场 · 东南影城',
    ...ANCHORS.palace, color: '#ff6f61',
  },
  {
    id: 'market', name: '锦帆云肆',
    subtitle: '万国玻璃商贸矩阵 · 东郊商埠',
    ...ANCHORS.market, color: '#5fa8ff',
  },
  {
    id: 'village', name: '太极棋坪村',
    subtitle: '八卦水乡与花海梯田 · 溪山古村',
    ...ANCHORS.village, color: '#e8c448',
  },
  {
    id: 'danxia', name: '赤壁丹崖',
    subtitle: '红岩绝壁与玄石烟村 · 丹霞地貌',
    ...ANCHORS.danxia, color: '#d15a3f',
  },
  {
    id: 'qingluan_bridge', name: '青鸾桥',
    subtitle: '青鸾街跨江新桥 · 霁江通衢',
    ...ANCHORS.bridge, color: '#d9d2c3',
  },
  {
    id: 'beishan_road', name: '岚山盘道',
    subtitle: '青岚山发卡弯 · 云雾茶垄与洞口',
    x: -309, z: -708, color: '#77a95e',
  },
  {
    id: 's12_north', name: 'S12 霁川绕城高速',
    subtitle: '北环高速 · 城市快速通道',
    ...ANCHORS.expressway, color: '#6a9bd8',
  },
  {
    id: 'ring_express', name: '霁川快速环路',
    subtitle: '高架与隧道混合环线 · 栖霞隧道口',
    ...ANCHORS.ringTunnel, color: '#8fa3b0',
  },
  {
    id: 'huhaitang', name: '栖鹭湖',
    subtitle: '城南千顷大湖 · 环湖路与白鹭',
    ...ANCHORS.lake, color: '#6fb5d8',
  },
  {
    id: 'xianyuan', name: '云岫湖',
    subtitle: '南屏山间平湖 · 环库公路与松林',
    ...ANCHORS.xianyuan, color: '#5f9fc9',
  },
  {
    id: 'stadium', name: '霁川体育中心',
    subtitle: '栖鹭湖东岸体育中心 · 环形看台',
    ...ANCHORS.stadium, color: '#d8c9a3',
  },
  {
    id: 'university', name: '青川师范大学',
    subtitle: '北岚山南麓大学城 · 文澜湖畔',
    ...ANCHORS.university, color: '#f0a45c',
  },
];

const labelLandmarks: LandmarkDef[] = CITY_BUILDINGS
  .filter((building) => building.name && ['mall', 'tower', 'hotel'].includes(building.kind))
  .map((building) => ({
    id: `city-${building.id}`,
    name: building.name!,
    subtitle:
      building.kind === 'mall' ? '商业地标 · 玻璃中庭与城市广场'
        : building.kind === 'hotel' ? '旅宿地标 · 塔楼与观景层'
          : '商务地标 · 玻璃幕墙写字楼',
    x: building.x,
    z: building.z,
    color:
      building.kind === 'mall' ? '#d98d6a'
        : building.kind === 'hotel' ? '#8d82a6' : '#9fb8c4',
  }));

const campusLandmarks: LandmarkDef[] = CITY_CAMPUSES
  .filter((campus) => campus.name)
  .map((campus) => ({
    id: `campus-${campus.id}`,
    name: campus.name,
    subtitle:
      campus.kind === 'university' ? '大学校园 · 教学楼群与运动场'
        : campus.kind === 'hospital' ? '医院 · 门诊与住院楼'
          : '校园 · 操场与教学楼',
    x: campus.x,
    z: campus.z,
    color:
      campus.kind === 'university' ? '#f0a45c'
        : campus.kind === 'hospital' ? '#e48a8a' : '#d9b370',
  }));

export const LANDMARKS: LandmarkDef[] = [...coreLandmarks, ...labelLandmarks, ...campusLandmarks];

export const PR_STUNTS: PRStuntDef[] = [
  {
    id: 'stunt_drag_trap',
    type: 'speed_trap',
    name: '铁笛旧驿测速门',
    x: 0,
    z: -130,
    radius: 13,
    starThresholds: [145, 205, 260],
    unit: 'km/h',
  },
  {
    id: 'stunt_east_trap',
    type: 'speed_trap',
    name: '锦帆云肆极速阵',
    x: 760,
    z: 256,
    radius: 14,
    starThresholds: [175, 240, 295],
    unit: 'km/h',
  },
  {
    id: 'stunt_bridge_trap',
    type: 'speed_trap',
    name: '赤龙桥巅掠影',
    x: -20,
    z: 2,
    radius: 11,
    starThresholds: [120, 175, 225],
    unit: 'km/h',
  },
  {
    id: 'stunt_danxia_jump',
    type: 'danger_sign',
    name: '赤壁飞跃断崖台',
    x: -875,
    z: 850,
    radius: 15,
    starThresholds: [35, 65, 100],
    unit: 'm',
  },
  {
    id: 'stunt_palace_jump',
    type: 'danger_sign',
    name: '风华台冲霄跳板',
    x: 605,
    z: 455,
    radius: 14,
    starThresholds: [30, 55, 85],
    unit: 'm',
  },
  {
    id: 'stunt_touge_drift',
    type: 'drift_zone',
    name: '岚山盘道漂移段',
    x: -70,
    z: -820,
    radius: 80,
    starThresholds: [3500, 8000, 14000],
    unit: '分',
  },
  {
    id: 'stunt_lake_drift',
    type: 'drift_zone',
    name: '瑶镜湖畔旋风弯',
    x: -210,
    z: -930,
    radius: 90,
    starThresholds: [4000, 9000, 16000],
    unit: '分',
  },
];

export const BARN_FINDS: BarnFindDef[] = [
  {
    id: 'barn_village',
    name: '太极棋坪旧柴仓',
    lore: '发现尘封遗珍【行者 · 旧岁 98】图纸——老一辈行车人用攒下的第一桶金敲打出青川公路记忆。',
    x: -830,
    z: -560,
    rewardCredits: 18000,
    rewardFame: 1500,
  },
  {
    id: 'barn_railway',
    name: '1932 蒸汽机车维修棚',
    lore: '发现尘封遗珍【翡冷翠 · 晓星 1978】图纸——昔年南下洋商留在此处车棚里的楔形孤品。',
    x: -290,
    z: -200,
    rewardCredits: 25000,
    rewardFame: 2200,
  },
  {
    id: 'barn_palace',
    name: '梦华千宫道具密阁',
    lore: '发现终极彩蛋【青瓷 · 秘色曜星】设计密卷——剧组美术大师与当代匠人秘密打造的青釉空气动力学神驹。',
    x: 752,
    z: 792,
    rewardCredits: 40000,
    rewardFame: 3500,
  },
];

// 山河计时环线检查点：跨赤龙桥，登岚山盘道，穿卧舟水洞，经岚山回环下山。
export const RACE_CHECKPOINTS: RaceCheckpoint[] = [
  { x: -20, z: 60, width: 20 },
  { x: -20, z: -18, width: 20 },
  { x: 13, z: -141, width: 20 },
  { x: 45, z: -340, width: 20 },
  { x: -25, z: -682, width: 20 },
  { x: -12, z: -908, width: 20 },
  { x: -37, z: -854, width: 20 },
  { x: -164, z: -883, width: 20 },
  { x: -204, z: -950, width: 20 },
  { x: -203, z: -975, width: 16 },
  { x: -203, z: -1015, width: 20 },
  { x: -268, z: -963, width: 20 },
  { x: -310, z: -811, width: 20 },
  { x: -244, z: -592, width: 20 },
  { x: 4, z: -221, width: 14 },
];
