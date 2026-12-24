import { BARN_FINDS, LANDMARKS, ANCHORS } from '../data/worldConfig';
import { CITY_BUILDINGS } from '../data/cityWorld';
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

export const pavilion = LANDMARKS.find((site) => site.id === 'pavilion')!;
export const pagodaSite = LANDMARKS.find((site) => site.id === 'pagoda')!;

export const station = { ...ANCHORS.station, w: 34, d: 12, h: 9.95 };
export const palace = { ...ANCHORS.palace, w: 82, d: 46, h: 35 };

export const markets = [170, 315].flatMap((z) =>
  [877, 933].map((x, i) => ({ x, z, w: 44, d: 105, h: 24 + i * 8 })));

export const village = Array.from({ length: 16 }, (_, i) => {
  const angle = Math.floor(i / 2) * Math.PI / 4;
  const radius = i % 2 ? 51 : 28;
  return {
    x: ANCHORS.village.x + Math.cos(angle) * radius,
    z: ANCHORS.village.z + Math.sin(angle) * radius,
    w: 13, d: 8.5, h: 8, yaw: Math.PI / 2 - angle, radius,
  };
});

export const huts = [
  [0, -80], [28, -66], [-30, -66], [52, -42], [0, -45],
].map(([dx, dz], i) => ({
  x: ANCHORS.danxia.x + dx, z: ANCHORS.danxia.z + dz,
  w: 11, d: 8.5, h: 7.5 + (i % 2) * 0.6,
}));

export const pillars: [number, number, number, number][] = [
  [-75, -25, 18, 48], [-57, 35, 22, 62], [30, 89, 16, 42],
  [-100, 70, 24, 58], [90, 10, 14, 34],
].map(([dx, dz, radius, height]) => [
  ANCHORS.danxia.x + dx, ANCHORS.danxia.z + dz, radius, height,
]);

// The ancient street houses are now part of the generated old-town fabric.
export const alleys: [number, number, number][] = [];

interface Site { x: number; z: number; w: number; d: number; h: number; yaw?: number }

const extraSites: Site[] = [
  { ...pavilion, w: 24, d: 18, h: 14 },
  station,
  palace,
  ...markets,
  ...village,
  ...huts,
  // 栖鹭湖东岸体育中心（环形看台与雨棚）
  { x: ANCHORS.stadium.x, z: ANCHORS.stadium.z, w: 54, d: 34, h: 15 },
  ...BARN_FINDS.map((barn) => ({ ...barn, w: 10, d: 8, h: 5.5 })),
];

const generatedSites = CITY_BUILDINGS.map((building) => ({
  x: building.x, z: building.z, w: building.w, d: building.d, h: building.h,
  yaw: building.yaw,
}));

export const solids = [...generatedSites, ...extraSites].map((site) => {
  const cos = Math.cos(site.yaw ?? 0), sin = Math.sin(site.yaw ?? 0);
  const rx = site.w / 2, rz = site.d / 2;
  return {
    ...site, cos, sin, rx, rz,
    top: getTerrainHeight(site.x, site.z) + site.h,
    halfX: Math.abs(cos) * rx + Math.abs(sin) * rz,
    halfZ: Math.abs(sin) * rx + Math.abs(cos) * rz,
  };
});

// Expressway piers are authored procedurally at runtime instead of being
// registered as gameplay obstacles.
export const viaductPiers: { x: number; z: number; radius: number; top: number; height: number }[] = [];

export const roundSites = [
  ...pillars.map(([x, z, radius, height]) => ({ x, z, radius, height })),
  { x: pagodaSite.x, z: pagodaSite.z, radius: 15, height: 48 },
  { x: ANCHORS.mountainPeak.x, z: ANCHORS.mountainPeak.z, radius: 6, height: 8 },
].map((site) => ({ ...site, top: getTerrainHeight(site.x, site.z) + site.height }));
