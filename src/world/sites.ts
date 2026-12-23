import { BARN_FINDS, LANDMARKS, ROADS } from '../data/worldConfig';
import { getTerrainHeight } from './terrain';

export interface BuildingSpec {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  color: number;
  style: 'modern' | 'shop';
  facing?: 'north' | 'south' | 'east' | 'west';
  roofH?: number;
}

/**
 * 城市街区里新增的建筑占位（世界坐标、矩形轴对齐），
 * 供植被/细节摆放避开墙体；与渲染使用的数据保持同一份。
 */
export const JINHUA_BUILDINGS: BuildingSpec[] = [
  // 双龙街与东市街之间（铁路以南、海棠路以北）
  { x: 87, z: 272, w: 18, d: 14, h: 19, color: 0xe3ddd0, style: 'modern' },
  { x: 121, z: 272, w: 18, d: 14, h: 26, color: 0xcdd2ce, style: 'modern' },
  { x: 88, z: 298, w: 20, d: 12, h: 15, color: 0xd9c79d, style: 'modern' },
  { x: 122, z: 298, w: 18, d: 12, h: 22, color: 0xb9c2c2, style: 'modern' },
  // 双龙街西侧、海棠路以北
  { x: 18, z: 201, w: 20, d: 12, h: 13, color: 0xd9cbb4, style: 'modern' },
  { x: 26, z: 272, w: 22, d: 12, h: 18, color: 0xc7cfc9, style: 'modern' },
  { x: 46, z: 201, w: 20, d: 12, h: 15, color: 0xe0d7c5, style: 'modern' },
  { x: 14, z: 296, w: 22, d: 12, h: 24, color: 0xb9c4c4, style: 'modern' },
  // 东市街以东、海棠路以北、梦华大道以南
  { x: 172, z: 281, w: 20, d: 10, h: 22, color: 0xe3ddd0, style: 'modern' },
  { x: 200, z: 281, w: 22, d: 10, h: 17, color: 0xcfc6b4, style: 'modern' },
  { x: 228, z: 281, w: 22, d: 10, h: 28, color: 0xa8b8ba, style: 'modern' },
  { x: 172, z: 298, w: 20, d: 10, h: 18, color: 0xd5c7a8, style: 'modern' },
  { x: 200, z: 298, w: 22, d: 10, h: 24, color: 0xded9cd, style: 'modern' },
  { x: 225, z: 296, w: 22, d: 10, h: 34, color: 0xa9bcc1, style: 'modern' },
  { x: 257, z: 214, w: 22, d: 10, h: 30, color: 0xd1c5b0, style: 'modern' },
  { x: 288, z: 223, w: 20, d: 10, h: 20, color: 0xc9c1b3, style: 'modern' },
  // 西南低地（老轨与婺南高速之间）
  { x: -145, z: 268, w: 20, d: 12, h: 16, color: 0xd8cdb9, style: 'modern' },
  { x: -112, z: 268, w: 20, d: 12, h: 21, color: 0xb8c3c3, style: 'modern' },
  { x: -80, z: 268, w: 18, d: 12, h: 14, color: 0xe2d8c3, style: 'modern' },
  { x: -145, z: 295, w: 20, d: 12, h: 18, color: 0xe3d7c1, style: 'modern' },
  { x: -113, z: 296, w: 20, d: 12, h: 23, color: 0xb9aaa0, style: 'modern' },
  // 北岸人民路后排：粉墙黛瓦
  { x: -94, z: -82, w: 18, d: 9, h: 7.4, color: 0xf0eadf, style: 'shop', facing: 'south', roofH: 2.5 },
  { x: -68, z: -82, w: 18, d: 9, h: 8.6, color: 0xe7dfcf, style: 'shop', facing: 'south', roofH: 2.8 },
  { x: -42, z: -82, w: 19, d: 9, h: 6.8, color: 0xefe8da, style: 'shop', facing: 'south', roofH: 2.4 },
  { x: 90, z: -82, w: 19, d: 9, h: 8.2, color: 0xe3d8c4, style: 'shop', facing: 'south', roofH: 2.7 },
  { x: 10, z: -82, w: 19, d: 9, h: 7.0, color: 0xefe9dd, style: 'shop', facing: 'south', roofH: 2.5 },
  { x: 36, z: -82, w: 18, d: 9, h: 8.8, color: 0xe8dfce, style: 'shop', facing: 'south', roofH: 2.9 },
  // 人民路与婺江之间的临江老铺
  { x: -98, z: -38, w: 18, d: 10, h: 6.8, color: 0xefe8da, style: 'shop', facing: 'north', roofH: 2.3 },
  { x: -72, z: -38, w: 18, d: 10, h: 7.9, color: 0xe8dfcf, style: 'shop', facing: 'north', roofH: 2.7 },
  { x: -46, z: -38, w: 18, d: 10, h: 6.2, color: 0xf0eadf, style: 'shop', facing: 'north', roofH: 2.2 },
  { x: -145, z: -32, w: 19, d: 10, h: 8.4, color: 0xe4d8c4, style: 'shop', facing: 'north', roofH: 2.8 },
  { x: -144, z: -54, w: 19, d: 10, h: 7.0, color: 0xefe8dc, style: 'shop', facing: 'north', roofH: 2.5 },
  { x: 32, z: -38, w: 18, d: 10, h: 8.0, color: 0xe7ddcc, style: 'shop', facing: 'north', roofH: 2.6 },
  // 东市街西侧老城铺面
  { x: 132, z: 190, w: 12, d: 14, h: 7.6, color: 0xefe8dc, style: 'shop', facing: 'east', roofH: 2.5 },
  { x: 132, z: 215, w: 12, d: 14, h: 6.6, color: 0xe5dccb, style: 'shop', facing: 'east', roofH: 2.3 },
];

export const pavilion = LANDMARKS.find(site => site.id === 'pavilion')!;
export const station = { x: -210, z: -208, w: 34, d: 12, h: 9.95 };
export const palace = { x: 385, z: 365, w: 82, d: 46, h: 35 };
export const alleys: [number, number, number][] = [
  [-186, -82, 0], [-168, -54, 0.1], [-195, -55, -0.05], [-170, -32, 0],
  [51, -40, 0.05], [-140, -88, Math.PI], [-165, -86, Math.PI],
];
export const markets = [-182, 55].flatMap(z => [535, 593].map((x, i) =>
  ({ x, z, w: 44, d: 105, h: 24 + i * 8 })));
export const village = Array.from({ length: 16 }, (_, i) => {
  const angle = Math.floor(i / 2) * Math.PI / 4;
  const radius = i % 2 ? 51 : 28;
  return { x: -455 + Math.cos(angle) * radius, z: -185 + Math.sin(angle) * radius,
    w: 13, d: 8.5, h: 8, yaw: Math.PI / 2 - angle, radius };
});
export const huts = Array.from({ length: 5 }, (_, i) => ({
  x: -517 + i * 20, z: 500 + (i % 2) * 18, w: 11, d: 8.5, h: 7.5,
}));

interface Site { x: number; z: number; w: number; d: number; h: number; yaw?: number }
const sites: Site[] = [
  ...JINHUA_BUILDINGS.map(b => ({ ...b, h: b.h + (b.roofH ?? 0.5) })),
  ...alleys.map(([x, z, yaw]) => ({ x, z, yaw, w: 15, d: 10, h: 9.5 })),
  { ...pavilion, w: 24, d: 18, h: 14 }, station, palace, ...markets, ...village, ...huts,
  // 婺城体育馆（湖海塘西岸；椭圆阶梯看台外圈约 80×52）
  { x: -75, z: 518, w: 82, d: 54, h: 15 },
  ...BARN_FINDS.map(b => ({ ...b, w: 10, d: 8, h: 5.5 })),
  { x: -235.35, z: -222.9, w: 14.2, d: 3.6, h: 5.8 },
  ...[-253, -271].map(x => ({ x, z: -222.9, w: 16, d: 3.3, h: 4.2 })),
];

export const solids = sites.map(site => {
  const cos = Math.cos(site.yaw ?? 0), sin = Math.sin(site.yaw ?? 0);
  const rx = site.w / 2, rz = site.d / 2;
  return { ...site, cos, sin, rx, rz, top: getTerrainHeight(site.x, site.z) + site.h,
    halfX: Math.abs(cos) * rx + Math.abs(sin) * rz,
    halfZ: Math.abs(sin) * rx + Math.abs(cos) * rz };
});

export const pillars: [number, number, number, number][] = [
  [-585, 360, 18, 48], [-567, 420, 22, 62], [-480, 474, 16, 42],
  [-610, 455, 24, 58], [-420, 395, 14, 34],
];
export const pagodaSite = LANDMARKS.find(site => site.id === 'pagoda')!;
// Supports straddle the railway street, leaving the lower carriageway clear.
const climb = ROADS.find(road => road.id === 'mountain_climb')!.nodes;
export const viaductPiers = [[1, 0.28], [1, 0.7], [2, 0.62], [2, 0.9]].map(([i, t]) => {
  const a = climb[i], b = climb[i + 1];
  const x = a.x + t * (b.x - a.x), z = a.z + t * (b.z - a.z);
  const top = a.y + t * (b.y - a.y) - 0.47;
  return { x, z, top, radius: 1.45, height: top - getTerrainHeight(x, z) };
}).filter(p => p.height > 1);

export const roundSites = [
  ...viaductPiers,
  ...pillars.map(([x, z, radius, height]) => ({ x, z, radius, height })),
  { x: pagodaSite.x, z: pagodaSite.z, radius: 15, height: 48 },
  { x: 245, z: -450, radius: 6, height: 8 },
].map(b => ({...b, top: getTerrainHeight(b.x, b.z) + b.height}));
