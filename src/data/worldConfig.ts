import type {
  BarnFindDef,
  LandmarkDef,
  PRStuntDef,
  RaceCheckpoint,
  RoadDefinition,
} from '../types/game';

export const WORLD_HALF_SIZE = 1100;
export const WATER_LEVEL = -2.2;
export const LAKE_CENTER = { x: -165, z: -430 };
export const LAKE_RADIUS = 108;
export const LAKE_WATER_Y = 29.2; // 山顶瑶镜湖水面海拔

// 湖海塘（城南大湖，椭圆）与仙源湖水库（南山山间，海拔水面）
export const HUHAITANG = { x: 140, z: 560, rx: 150, rz: 108, waterY: WATER_LEVEL };
export const XIANYUAN_LAKE = { x: -140, z: 830, radius: 75, waterY: 26.0 };

// 三江水系：东阳江（东北来）与武义江（东南来）在燕尾洲汇成婺江，自东向西入境
export interface RiverPathDef {
  id: string;
  pts: [number, number][];
  width: number;
}
export const RIVER_PATHS: RiverPathDef[] = [
  {
    id: 'wujiang',
    pts: [
      [0, 40],
      [-260, 26],
      [-520, 8],
      [-780, -6],
      [-1090, -24],
    ],
    width: 46,
  },
  {
    id: 'dongyangjiang',
    pts: [
      [0, 40],
      [90, 44],
      [260, 26],
      [420, -8],
      [600, -60],
      [840, -120],
      [1090, -190],
    ],
    width: 36,
  },
  {
    id: 'wuyijiang',
    pts: [
      [0, 40],
      [30, 52],
      [140, 70],
      [300, 120],
      [460, 200],
      [640, 290],
      [860, 370],
      [1090, 430],
    ],
    width: 36,
  },
];
// 三江汇流点（燕尾洲）
export const CONFLUENCE = { x: 0, z: 40 };

// 卧舟水洞（双龙洞溶洞隧道）空间范围
export const TUNNEL_CONFIG = {
  centerX: 165,
  startZ: -315,
  endZ: -145,
  width: 18,
  floorStartY: 16.5,
  floorEndY: 1.2,
  ceilingHeight: 11.5,
};

export const WEST_TUNNEL = { x: -340, start: 230, end: 305, floor: 0.2 };

export const ROADS: RoadDefinition[] = [
  // 1. 霁溪府核心环线（绕三江洲南岸、济川古渡桥、北岸、赤龙飞渡）
  {
    id: 'city_ring',
    name: '霁溪环城画廊',
    width: 14,
    surface: 'asphalt',
    kind: 'street',
    closed: true,
    // 济川古渡桥（东侧）与婺江西桥（西侧）：桥面段不压平河床
    bridgeFrom: [3, 4, 10, 11],
    nodes: [
      { x: -180, y: 0.2, z: 155 },
      { x: -20, y: 0.2, z: 155 }, // 赤龙飞渡南引桥口
      { x: 120, y: 0.2, z: 155 },
      { x: 225, y: 0.2, z: 152 }, // 济川古渡桥南引桥（武义江之南）
      { x: 225, y: 7.0, z: 95 },  // 济川桥面 · 跨武义江
      { x: 225, y: 7.0, z: 30 },  // 济川桥面 · 跨东阳江
      { x: 225, y: 0.2, z: -45 }, // 济川桥北引桥
      { x: 165, y: 0.2, z: -105 }, // 卧舟水洞北山脚汇入口
      { x: -20, y: 0.2, z: -105 }, // 赤龙飞渡北引桥口
      { x: -200, y: 0.2, z: -105 },
      { x: -216, y: 0.2, z: -48 }, // 婺江北岸引桥（远离河滩，岸上）
      { x: -219, y: 6.5, z: 29 },  // 婺江西桥中拱 · 跨婺江
      { x: -210, y: 0.2, z: 100 }, // 婺江南岸引桥（岸上）
    ],
  },
  // 2. 赤龙飞渡（燕尾洲红桥跨江主线）
  {
    id: 'red_bridge',
    name: '赤龙飞渡',
    width: 12,
    surface: 'bridge',
    isBridge: true,
    nodes: [
      { x: -20, y: 0.2, z: 155 },
      { x: -20, y: 4.8, z: 108 },
      { x: -20, y: 8.6, z: 48 }, // 三江洲沙洲上方高拱
      { x: -20, y: 4.8, z: -38 },
      { x: -20, y: 4.4, z: -70 },
      { x: -20, y: 0.2, z: -105 },
    ],
  },
  // 3. 1932 铁笛直线加速道（已移婺江之北：金华老站在江北）
  {
    id: 'railway_drag',
    name: '1932 铁笛直线驿道',
    width: 16,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: -460, y: 0.2, z: -245 },
      { x: -180, y: 0.2, z: -245 },
      { x: -20, y: 0.2, z: -245 },
      { x: 120, y: 0.2, z: -245 },
      { x: 120, y: 0.2, z: -105 },
    ],
  },
  // 4. 梦华千宫 & 锦帆云肆高速东环
  {
    id: 'east_palace_loop',
    name: '梦华御风大道',
    width: 14,
    surface: 'asphalt',
    kind: 'street',
    // 跨武义江、跨东阳江：两段江桥（2→3→4、5→6→7）
    bridgeFrom: [2, 3, 5, 6],
    nodes: [
      { x: 150, y: 0.2, z: 245 },
      { x: 350, y: 0.2, z: 285 }, // 梦华千宫正门广场前
      { x: 396, y: 0.2, z: 246 }, // 武义江南岸引桥（岸上）
      { x: 435, y: 6.5, z: 188 }, // 武义江桥中
      { x: 470, y: 0.2, z: 128 }, // 武义江北岸引桥（岸上）
      { x: 466, y: 0.2, z: 44 },  // 东阳江南岸引桥（岸上）
      { x: 466, y: 6.5, z: -27 }, // 东阳江桥中
      { x: 466, y: 0.2, z: -92 }, // 东阳江北岸引桥（锦帆云肆极速直道）
      { x: 390, y: 0.2, z: -155 },
      { x: 165, y: 0.2, z: -105 },
    ],
  },
  // 5. 青云三十六盘（北境盘山登顶公路 -> 瑶镜湖）
  {
    id: 'mountain_climb',
    bridgeFrom: [2], // 旧驿直道上方跨线桥
    name: '青云三十六盘',
    width: 11.5,
    surface: 'asphalt',
    kind: 'mountain',
    nodes: [
      { x: -200, y: 0.2, z: -105 },
      { x: -295, y: 4.5, z: -175 },
      { x: -375, y: 10.5, z: -235 },
      { x: -275, y: 17.0, z: -285 },
      { x: -365, y: 23.5, z: -345 },
      { x: -285, y: 29.8, z: -405 }, // 抵达瑶镜湖西岸环湖路
      { x: -265, y: 30.8, z: -505 },
      { x: -165, y: 30.8, z: -545 },
      { x: -65, y: 30.5, z: -505 },
      { x: -45, y: 29.8, z: -405 },
      { x: 35, y: 24.5, z: -365 },
      { x: 165, y: 16.5, z: -315 }, // 汇入卧舟水洞入口
    ],
  },
  // 6. 卧舟水洞（穿山溶洞隧道，下山回主城）
  {
    id: 'dragon_tunnel',
    name: '卧舟水洞',
    width: 13,
    surface: 'tunnel',
    isTunnel: true,
    tunnelRange: [-313, -147],
    nodes: [
      { x: 165, y: 16.5, z: -315 },
      { x: 165, y: 9.0, z: -230 },
      { x: 165, y: 1.2, z: -145 },
      { x: 165, y: 0.2, z: -136 },
      { x: 165, y: 0.2, z: -105 },
    ],
  },
  // 7. 西北太极棋坪村花海乡道（砂石拉力路）
  {
    id: 'village_dirt',
    name: '烟萝花海古道',
    width: 10.5,
    surface: 'dirt',
    // 绕行村庄南侧后止于村口，不再跨越旧驿铁路，避免高架土路悬空与接点错层。
    nodes: [
      { x: -216, y: 0.2, z: -48 }, // 婺江北岸（环城路桥北引桥）
      { x: -360, y: 0.6, z: -65 },
      { x: -391, y: 1.2, z: -158 }, // 绕过村心池塘东岸
      { x: -390, y: 1.6, z: -205 },
      { x: -420, y: 2.2, z: -228 },
      { x: -432, y: 2.0, z: -232 }, // 棋坪村南口
    ],
  },
  // 8. 西南赤壁丹崖 & 玄石村越野线
  {
    id: 'southwest_offroad',
    name: '赤壁玄石野径',
    width: 11,
    surface: 'dirt',
    nodes: [
      { x: -390, y: 0.2, z: 245 },
      { x: -460, y: 2.2, z: 325 }, // 丹霞飞跃跳台段
      { x: -535, y: 6.5, z: 425 }, // 玄石烟村
      { x: -340, y: 2.5, z: 475 },
      { x: -120, y: 0.5, z: 390 },
      { x: -20, y: 0.2, z: 245 },
    ],
  },
  // 9. 金华意象新路网：双龙街/双龙桥、婺州街巷、北山发卡盘道与 G60 高速
  {
    id: 'shuanglong_north',
    name: '双龙街北段',
    width: 9.4,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: 68, y: 0.2, z: -105 },
      { x: 68, y: 0.2, z: -22 },
    ],
  },
  {
    id: 'shuanglong_bridge',
    name: '双龙桥',
    width: 14,
    surface: 'bridge',
    kind: 'bridge',
    isBridge: true,
    nodes: [
      { x: 68, y: 0.2, z: -22 },
      { x: 68, y: 1.3, z: -8 },
      { x: 68, y: 4.8, z: 24 },
      { x: 68, y: 7.4, z: 55 },
      { x: 68, y: 4.8, z: 88 },
      { x: 68, y: 1.3, z: 120 },
      { x: 68, y: 0.2, z: 132 },
    ],
  },
  {
    id: 'shuanglong_south',
    name: '双龙街南段',
    width: 9.4,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: 68, y: 0.2, z: 132 },
      { x: 68, y: 0.2, z: 155 },
      { x: 68, y: 0.2, z: 245 },
      { x: 68, y: 0.2, z: 315 },
    ],
  },
  {
    id: 'bayi_north',
    name: '八一北街',
    width: 9.2,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: -120, y: 0.2, z: -105 },
      { x: -120, y: 0.2, z: -62 },
      { x: -120, y: 0.2, z: -26 },
    ],
  },
  {
    id: 'renmin_road',
    name: '人民路',
    width: 9.2,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: -120, y: 0.2, z: -62 },
      { x: -40, y: 0.2, z: -62 },
      { x: 68, y: 0.2, z: -62 },
      { x: 140, y: 0.2, z: -62 },
    ],
  },
  {
    id: 'liyu_road',
    name: '李渔路',
    width: 9.2,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: -150, y: 0.2, z: 168 },
      { x: -110, y: 0.2, z: 174 },
      { x: -30, y: 0.2, z: 174 },
      { x: 68, y: 0.2, z: 174 },
      { x: 150, y: 0.2, z: 174 },
      { x: 198, y: 0.2, z: 150 },
      { x: 225, y: 0.2, z: 152 },
    ],
  },
  {
    id: 'dongshi_street',
    name: '东市街',
    width: 9.2,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: 150, y: 0.2, z: 138 },
      { x: 150, y: 0.2, z: 245 },
      { x: 150, y: 0.2, z: 315 },
    ],
  },
  {
    id: 'haitang_road',
    name: '海棠路',
    width: 12,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: -170, y: 0.2, z: 315 },
      { x: -80, y: 0.2, z: 315 },
      { x: 0, y: 0.2, z: 315 },
      { x: 68, y: 0.2, z: 315 },
      { x: 150, y: 0.2, z: 315 },
      { x: 240, y: 0.2, z: 310 },
      { x: 305, y: 0.2, z: 300 },
      { x: 350, y: 0.2, z: 285 },
    ],
  },
  {
    id: 'beishan_serpentine',
    bridgeFrom: [13, 14], // 跨旧驿直道（两次跨线）
    name: '金华山北山盘道',
    width: 8.6,
    surface: 'asphalt',
    kind: 'mountain',
    nodes: [
      { x: -20, y: 0.2, z: -105 },
      { x: -60, y: 0.9, z: -118 },
      { x: -96, y: 1.9, z: -142 },
      { x: -92, y: 2.8, z: -166 },
      { x: -48, y: 3.7, z: -178 },
      { x: 6, y: 4.4, z: -170 },
      { x: 37, y: 5.1, z: -151 },
      { x: 48, y: 5.7, z: -172 },
      { x: 28, y: 6.5, z: -193 },
      { x: -25, y: 7.2, z: -196 },
      { x: -78, y: 8.1, z: -207 },
      { x: -98, y: 9.2, z: -231 },
      { x: -70, y: 10.1, z: -252 },
      { x: -18, y: 10.8, z: -248 },
      { x: 32, y: 11.4, z: -235 },
      { x: 55, y: 12.1, z: -251 },
      { x: 42, y: 12.9, z: -274 },
      { x: -5, y: 13.6, z: -286 },
      { x: -46, y: 14.3, z: -295 },
      { x: -35, y: 15.1, z: -312 },
      { x: 10, y: 15.7, z: -322 },
      { x: 70, y: 16.0, z: -332 },
      { x: 118, y: 16.3, z: -340 },
      { x: 150, y: 16.5, z: -341 },
      { x: 163, y: 16.5, z: -332 },
      { x: 165, y: 16.5, z: -315 },
    ],
  },
  {
    id: 'g60_south_ring',
    name: 'G60 沪昆高速 · 婺南段',
    width: 22,
    surface: 'asphalt',
    kind: 'highway',
    // 4→5 段为跨武义江高架（桥From 标记该段不压地形、落桥墩）
    bridgeFrom: [3, 4],
    nodes: [
      { x: 225, y: 0.2, z: 152 },
      { x: 280, y: 0.7, z: 175 },
      { x: 350, y: 0.2, z: 208 },
      { x: 430, y: 0.2, z: 230 },
      { x: 520, y: 7.5, z: 250 },
      { x: 580, y: 3.0, z: 310 },
      { x: 598, y: 2.9, z: 380 },
      { x: 565, y: 3.0, z: 438 },
      { x: 500, y: 3.0, z: 465 },
      { x: 420, y: 2.7, z: 464 },
      { x: 335, y: 2.1, z: 452 },
      { x: 250, y: 1.5, z: 430 },
      { x: 165, y: 0.9, z: 397 },
      { x: 80, y: 0.5, z: 358 },
      { x: -15, y: 0.2, z: 322 },
      { x: -20, y: 0.2, z: 245 },
    ],
  },
  {
    id: 'g60_danxia_ramp',
    name: '梦华千宫出口匝道',
    width: 8,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: 350, y: 0.2, z: 208 },
      { x: 358, y: 0.2, z: 225 },
      { x: 350, y: 0.2, z: 252 },
      { x: 345, y: 0.2, z: 270 },
      { x: 350, y: 0.2, z: 285 },
    ],
  },
  // 10. 婺城二环快速路：高架 + 隧道混合环线（东高架跨东阳江、南高架沿湖海塘北岸、
  //     西段穿西山隧道后再跨婺江、北段跨北山盘道口）
  {
    id: 'ring_express_north',
    name: '二环快速路 · 北段',
    width: 15,
    surface: 'asphalt',
    kind: 'highway',
    bridgeFrom: [3, 4, 6],
    nodes: [
      { x: -433, y: 0.2, z: -80 },
      { x: -360, y: 0.2, z: -110 },
      { x: -300, y: 0.2, z: -132 },
      { x: -140, y: 0.2, z: -132 },
      { x: -88, y: 8.5, z: -132 }, // 跨北山盘道口高架
      { x: -30, y: 0.2, z: -132 },
      { x: 180, y: 0.2, z: -132 },
      { x: 320, y: 7.5, z: -120 },
    ],
  },
  {
    id: 'ring_express_east',
    name: '二环快速路 · 东高架',
    width: 15,
    surface: 'asphalt',
    kind: 'highway',
    isBridge: true,
    nodes: [
      { x: 320, y: 7.5, z: -120 },
      { x: 358, y: 7.5, z: -25 },
      { x: 390, y: 7.5, z: 110 }, // 高架跨东阳江
      { x: 370, y: 7.5, z: 255 },
      { x: 320, y: 7.5, z: 300 },
    ],
  },
  {
    id: 'ring_express_south',
    name: '二环快速路 · 南高架',
    width: 15,
    surface: 'asphalt',
    kind: 'highway',
    isBridge: true,
    nodes: [
      { x: 320, y: 7.5, z: 300 },
      { x: 250, y: 7.5, z: 460 }, // 沿湖海塘北岸高架
      { x: 80, y: 7.5, z: 460 },
      { x: -100, y: 7.5, z: 448 },
      { x: -280, y: 7.5, z: 428 },
      { x: -400, y: 0.2, z: 335 },
    ],
  },
  {
    id: 'ring_west_tunnel',
    name: '二环快速路 · 西山隧道',
    width: 15,
    surface: 'tunnel',
    isTunnel: true,
    tunnelRange: [WEST_TUNNEL.start, WEST_TUNNEL.end],
    nodes: [
      { x: -400, y: 0.2, z: 335 },
      { x: WEST_TUNNEL.x, y: WEST_TUNNEL.floor, z: WEST_TUNNEL.end },
      { x: WEST_TUNNEL.x, y: WEST_TUNNEL.floor, z: WEST_TUNNEL.start },
      { x: -433, y: 0.2, z: 198 },
    ],
  },
  {
    id: 'ring_west_bridge',
    name: '二环快速路 · 婺江大桥',
    width: 15,
    surface: 'bridge',
    kind: 'bridge',
    isBridge: true,
    nodes: [
      { x: -433, y: 0.2, z: 198 },
      { x: -433, y: 8.0, z: 130 },
      { x: -433, y: 8.0, z: 0 },
      { x: -433, y: 0.2, z: -80 },
    ],
  },
  // 11. 城市延伸：江北滨江路、双龙街/八一北街北延、G60 进城连接线
  {
    id: 'binjiang_road',
    name: '东阳江滨北路',
    width: 9.2,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: 68, y: 0.2, z: -62 },
      { x: 220, y: 0.2, z: -85 },
      { x: 400, y: 0.2, z: -92 },
      { x: 466, y: 0.2, z: -92 },
    ],
  },
  {
    id: 'shuanglong_north_ext',
    name: '双龙街北延',
    width: 9.4,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: 68, y: 0.2, z: -105 },
      { x: 68, y: 0.2, z: -132 },
    ],
  },
  {
    id: 'bayi_north_ext',
    name: '八一北街北延',
    width: 9.2,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: -120, y: 0.2, z: -105 },
      { x: -154, y: 0.2, z: -132 },
    ],
  },
  {
    id: 'g60_city_link',
    name: 'G60 婺城连接线',
    width: 10,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: -20, y: 0.2, z: 245 },
      { x: -20, y: 0.2, z: 155 },
    ],
  },
  // 12. 城南：体育馆路、湖海塘环湖路与南山仙源湖公路
  {
    id: 'tiyu_road',
    name: '体育馆路',
    width: 9.2,
    surface: 'asphalt',
    kind: 'street',
    nodes: [
      { x: 0, y: 0.2, z: 315 },
      { x: -25, y: 0.2, z: 415 },
      { x: -105, y: 0.2, z: 443 },
      { x: -135, y: 0.2, z: 490 },
      { x: -110, y: 1.0, z: 555 },
      { x: -55, y: 3.0, z: 610 },
    ],
  },
  {
    id: 'huhaitang_loop',
    name: '湖海塘环湖路',
    width: 10,
    surface: 'asphalt',
    kind: 'street',
    closed: true,
    nodes: [
      { x: 140, y: 0.2, z: 425 }, // 湖海塘北岸环湖路（岸外留出缓坡）
      { x: 262, y: 1.0, z: 450 },
      { x: 335, y: 3.0, z: 610 },
      { x: 260, y: 10.0, z: 720 },
      { x: 140, y: 15.0, z: 745 },
      { x: 20, y: 10.0, z: 720 },
      { x: -55, y: 3.0, z: 610 },
      { x: 20, y: 1.0, z: 450 },
    ],
  },
  {
    id: 'xianyuan_approach',
    name: '南山旅游公路',
    width: 8.6,
    surface: 'asphalt',
    kind: 'mountain',
    nodes: [
      { x: 140, y: 15.0, z: 745 },
      { x: 80, y: 17.0, z: 780 },
      { x: 10, y: 20.0, z: 810 },
      { x: -30, y: 24.0, z: 830 },
    ],
  },
  {
    id: 'xianyuan_loop',
    name: '仙源湖环库路',
    width: 8.6,
    surface: 'asphalt',
    kind: 'mountain',
    closed: true,
    nodes: [
      { x: -30, y: 24.0, z: 830 },
      { x: -40, y: 26.0, z: 895 },
      { x: -100, y: 26.0, z: 940 },
      { x: -180, y: 26.0, z: 940 },
      { x: -240, y: 25.0, z: 900 },
      { x: -250, y: 23.0, z: 830 },
      { x: -240, y: 21.0, z: 760 },
      { x: -180, y: 19.0, z: 720 },
      { x: -100, y: 18.0, z: 720 },
      { x: -45, y: 20.0, z: 785 },
    ],
  },
];

export const LANDMARKS: LandmarkDef[] = [
  { id: 'red_bridge', name: '赤龙飞渡', subtitle: '三江洲朱红飘带长桥 · 婺江虹影', x: -20, z: 48, color: '#e04f44' },
  { id: 'pagoda', name: '凌云琉璃塔', subtitle: '九重飞檐望江塔 · 万佛塔与古子城意象（江北）', x: 95, z: -32, color: '#f2b84b' },
  { id: 'pavilion', name: '醉月凭栏阁', subtitle: '青石绣巷古楼群 · 八咏楼与婺州古城意象（江北）', x: 5, z: -41, color: '#84c9b8' },
  { id: 'railway', name: '1932 铁笛旧驿', subtitle: '老轨月台与蒸汽机车 · 1932 浙赣铁路金华老站（江北）', x: -210, z: -220, color: '#d48653' },
  { id: 'peak', name: '玉簪孤峰', subtitle: '擎天火山锥峰 · 尖峰山意象', x: 245, z: -450, color: '#78b878' },
  { id: 'tunnel', name: '卧舟水洞', subtitle: '穿山溶洞暗河通道 · 金华山双龙洞意象', x: 165, z: -230, color: '#42d4e8' },
  { id: 'lake', name: '瑶镜天湖', subtitle: '冬日冰封高山平湖 · 金华北山瑶池意象', x: -165, z: -430, color: '#6ec4ff' },
  { id: 'palace', name: '梦华千宫', subtitle: '万象风华台主会场 · 横店影视城意象', x: 385, z: 365, color: '#ff6f61' },
  { id: 'market', name: '锦帆云肆', subtitle: '万国玻璃商贸矩阵 · 义乌国际商贸城意象', x: 525, z: 30, color: '#5fa8ff' },
  { id: 'village', name: '太极棋坪村', subtitle: '八卦水乡与花海梯田 · 诸葛八卦村意象', x: -455, z: -185, color: '#e8c448' },
  { id: 'danxia', name: '赤壁丹崖', subtitle: '红岩绝壁与玄石烟村 · 丹霞地貌意象', x: -510, z: 385, color: '#d15a3f' },
  { id: 'shuanglong_bridge', name: '双龙桥', subtitle: '双龙街跨江新桥 · 婺江通衢', x: 68, z: 55, color: '#d9d2c3' },
  { id: 'beishan_road', name: '北山发卡盘道', subtitle: '金华山发卡弯 · 云雾茶垄与洞口', x: -20, z: -200, color: '#77a95e' },
  { id: 'g60_south', name: 'G60 婺南高速', subtitle: '沪昆高速婺南段 · 双龙街立交', x: 500, z: 465, color: '#6a9bd8' },
  { id: 'ring_express', name: '婺城二环快速路', subtitle: '高架与隧道混合环线 · 西山隧道口', x: -433, z: 265, color: '#8fa3b0' },
  { id: 'huhaitang', name: '湖海塘', subtitle: '城南千顷大湖 · 环湖路与白鹭', x: 140, z: 610, color: '#6fb5d8' },
  { id: 'xianyuan', name: '仙源湖水库', subtitle: '南山山间平湖 · 环库公路与松林', x: -140, z: 830, color: '#5f9fc9' },
  { id: 'stadium', name: '婺城体育馆', subtitle: '湖海塘北岸体育中心 · 环形看台', x: -60, z: 490, color: '#d8c9a3' },
];

export const PR_STUNTS: PRStuntDef[] = [
  {
    id: 'stunt_drag_trap',
    type: 'speed_trap',
    name: '铁笛旧驿测速门',
    x: 45,
    z: -245,
    radius: 13,
    starThresholds: [145, 205, 260],
    unit: 'km/h',
  },
  {
    id: 'stunt_east_trap',
    type: 'speed_trap',
    name: '锦帆云肆极速阵',
    x: 465,
    z: 50,
    radius: 14,
    starThresholds: [175, 240, 295],
    unit: 'km/h',
  },
  {
    id: 'stunt_bridge_trap',
    type: 'speed_trap',
    name: '赤龙桥巅掠影',
    x: -20,
    z: 48,
    radius: 11,
    starThresholds: [120, 175, 225],
    unit: 'km/h',
  },
  {
    id: 'stunt_danxia_jump',
    type: 'danger_sign',
    name: '赤壁飞跃断崖台',
    x: -440,
    z: 300,
    radius: 15,
    starThresholds: [35, 65, 100],
    unit: 'm',
  },
  {
    id: 'stunt_palace_jump',
    type: 'danger_sign',
    name: '风华台冲霄跳板',
    x: 315,
    z: 275,
    radius: 14,
    starThresholds: [30, 55, 85],
    unit: 'm',
  },
  {
    id: 'stunt_touge_drift',
    type: 'drift_zone',
    name: '青云三十六盘漂移段',
    x: -330,
    z: -260,
    radius: 75,
    starThresholds: [3500, 8000, 14000],
    unit: '分',
  },
  {
    id: 'stunt_lake_drift',
    type: 'drift_zone',
    name: '瑶镜湖畔旋风弯',
    x: -165,
    z: -430,
    radius: 85,
    starThresholds: [4000, 9000, 16000],
    unit: '分',
  },
];

export const BARN_FINDS: BarnFindDef[] = [
  {
    id: 'barn_village',
    name: '太极棋坪旧柴仓',
    lore: '发现尘封遗珍【行者 · 旧岁 98】图纸——老一辈行车人用攒下的第一桶金敲打出浙中公路记忆。',
    x: -515,
    z: -225,
    rewardCredits: 18000,
    rewardFame: 1500,
  },
  {
    id: 'barn_railway',
    name: '1932 蒸汽机车维修棚',
    lore: '发现尘封遗珍【翡冷翠 · 晓星 1978】图纸——昔年南下洋商留在此处车棚里的楔形孤品。',
    x: -325,
    z: -228,
    rewardCredits: 25000,
    rewardFame: 2200,
  },
  {
    id: 'barn_palace',
    name: '梦华千宫道具密阁',
    lore: '发现终极彩蛋【青瓷 · 秘色曜星】设计密卷——剧组美术大师与当代匠人秘密打造的青釉空气动力学神驹。',
    x: 455,
    z: 405,
    rewardCredits: 40000,
    rewardFame: 3500,
  },
];

// 环霁溪山河计时锦标赛检查点（穿越红桥 -> 环城 -> 飞入山道 -> 穿水洞 -> 跨济川桥 -> 沿北驿道回到旧驿）
export const RACE_CHECKPOINTS: RaceCheckpoint[] = [
  { x: -20, z: 108, width: 22 },
  { x: -20, z: -38, width: 22 },
  { x: -160, z: -105, width: 24 },
  { x: -295, z: -175, width: 22 },
  { x: -375, z: -235, width: 22 },
  { x: -275, z: -285, width: 22 },
  { x: -365, z: -345, width: 22 },
  { x: -285, z: -405, width: 24 },
  { x: -165, z: -545, width: 24 },
  { x: -45, z: -405, width: 24 },
  { x: 165, z: -315, width: 22 },
  { x: 165, z: -145, width: 22 },
  { x: 225, z: 42, width: 24 },
  { x: 110, z: -245, width: 22 },
  { x: -20, z: -245, width: 22 },
];
