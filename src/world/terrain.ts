import { CITY_LAKES, CITY_TERRAIN } from '../data/cityWorld';
import {
  CONFLUENCE,
  HUHAITANG,
  LAKE_CENTER,
  LAKE_RX,
  LAKE_RZ,
  LAKE_WATER_Y,
  RIVER_PATHS,
  ROADS,
  TUNNEL_CONFIG,
  WEST_TUNNEL,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
  XIANYUAN_LAKE,
} from '../data/worldConfig';
import type { RoadDefinition, SurfaceType } from '../types/game';
import {
  ROAD_APRON_WIDTH,
  ROAD_BED_DROP,
  ROAD_BLEND_WIDTH,
  ROAD_FLAT_EXTRA,
  getRoadShoulderHalfWidth,
  getRoadStyle,
  getRoadTopOffset,
} from './roadStyle';

interface Segment2D {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  dx: number;
  dz: number;
  lenSq: number;
  road: RoadDefinition;
}

export interface RampDef {
  id: string;
  x: number;
  z: number;
  headingRad: number; // direction from low end to launch lip
  length: number;
  width: number;
  height: number;
  baseY: number;
}

export const STUNT_RAMPS: RampDef[] = [
  {
    id: 'ramp_danxia',
    x: -875,
    z: 850,
    headingRad: Math.atan2(-150, -60),
    length: 22,
    width: 10,
    height: 6.2,
    baseY: 7.2,
  },
  {
    id: 'ramp_palace',
    x: 605,
    z: 455,
    headingRad: Math.atan2(60, 175),
    length: 20,
    width: 10,
    height: 5.2,
    baseY: 4.2,
  },
];

// ---------------------------------------------------------------------------
// Base terrain: a real elevation sample, converted into a stylised sandbox.
// ---------------------------------------------------------------------------
function decodeTerrainGrid(): Float32Array {
  const binary = atob(CITY_TERRAIN.data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const view = new DataView(bytes.buffer);
  const count = CITY_TERRAIN.size * CITY_TERRAIN.size;
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    out[i] = view.getInt16(i * 2, true) * CITY_TERRAIN.scale;
  }
  return out;
}

const TERRAIN_GRID = decodeTerrainGrid();
const TERRAIN_GRID_SIZE = CITY_TERRAIN.size;
const TERRAIN_GRID_STEP = (CITY_TERRAIN.extent * 2) / (TERRAIN_GRID_SIZE - 1);

/** Natural (pre-road-cut) terrain height from the sampled elevation grid. */
export function getDemHeight(x: number, z: number): number {
  const fx = (x + CITY_TERRAIN.extent) / TERRAIN_GRID_STEP;
  const fz = (z + CITY_TERRAIN.extent) / TERRAIN_GRID_STEP;
  const ix = Math.max(0, Math.min(TERRAIN_GRID_SIZE - 2, Math.floor(fx)));
  const iz = Math.max(0, Math.min(TERRAIN_GRID_SIZE - 2, Math.floor(fz)));
  const tx = Math.max(0, Math.min(1, fx - ix));
  const tz = Math.max(0, Math.min(1, fz - iz));
  const i = iz * TERRAIN_GRID_SIZE + ix;
  const a = TERRAIN_GRID[i];
  const b = TERRAIN_GRID[i + 1];
  const c = TERRAIN_GRID[i + TERRAIN_GRID_SIZE];
  const d = TERRAIN_GRID[i + TERRAIN_GRID_SIZE + 1];
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
}

// ---------------------------------------------------------------------------
// Road corridor ownership: ground / bridge / tunnel.
// ---------------------------------------------------------------------------
const GROUND_SEGMENTS: Segment2D[] = [];
const BRIDGE_SEGMENTS: Segment2D[] = [];
const TUNNEL_SEGMENTS: Segment2D[] = [];
// 地形压平只看这些线段：地面道路 + 隧道洞外引道；桥与洞身不压平地形。
const FLAT_SEGMENTS: Segment2D[] = [];

function buildRoadSegments(): void {
  if (GROUND_SEGMENTS.length > 0) return;

  for (const road of ROADS) {
    const count = road.closed ? road.nodes.length : road.nodes.length - 1;
    for (let i = 0; i < count; i++) {
      const a = road.nodes[i];
      const b = road.nodes[(i + 1) % road.nodes.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const seg: Segment2D = {
        ax: a.x, ay: a.y, az: a.z,
        bx: b.x, by: b.y, bz: b.z,
        dx, dz,
        lenSq: dx * dx + dz * dz,
        road,
      };

      const isMarkedViaduct = (road.bridgeFrom ?? []).includes(i);
      if (road.isTunnel) {
        TUNNEL_SEGMENTS.push(seg);
        const [boreStart, boreEnd] = road.tunnelRange ?? [
          Math.min(a.z, b.z), Math.max(a.z, b.z),
        ];
        const midZ = (a.z + b.z) * 0.5;
        if (midZ > boreEnd + 1 || midZ < boreStart - 1) FLAT_SEGMENTS.push(seg);
      } else if (road.isBridge || isMarkedViaduct) {
        BRIDGE_SEGMENTS.push(seg);
      } else {
        GROUND_SEGMENTS.push(seg);
        FLAT_SEGMENTS.push(seg);
      }
    }
  }
}

buildRoadSegments();

// Spatial indexes keep the much denser road network cheap to query.
const INDEX_CELL = 64;
const INDEX_MIN = -WORLD_HALF_SIZE - 40;
const INDEX_COLS = Math.ceil((WORLD_HALF_SIZE * 2 + 80) / INDEX_CELL) + 1;

function cellKey(cx: number, cz: number): number {
  return cz * INDEX_COLS + cx;
}

interface SegmentIndex {
  cells: Map<number, Segment2D[]>;
  all: Segment2D[];
}

function buildSegmentIndex(segments: Segment2D[]): SegmentIndex {
  const cells = new Map<number, Segment2D[]>();
  for (const seg of segments) {
    const minX = Math.min(seg.ax, seg.bx) - 0.01;
    const maxX = Math.max(seg.ax, seg.bx) + 0.01;
    const minZ = Math.min(seg.az, seg.bz) - 0.01;
    const maxZ = Math.max(seg.az, seg.bz) + 0.01;
    const x0 = Math.max(0, Math.floor((minX - INDEX_MIN) / INDEX_CELL));
    const x1 = Math.min(INDEX_COLS - 1, Math.floor((maxX - INDEX_MIN) / INDEX_CELL));
    const z0 = Math.max(0, Math.floor((minZ - INDEX_MIN) / INDEX_CELL));
    const z1 = Math.min(INDEX_COLS - 1, Math.floor((maxZ - INDEX_MIN) / INDEX_CELL));
    for (let cz = z0; cz <= z1; cz++) {
      for (let cx = x0; cx <= x1; cx++) {
        const key = cellKey(cx, cz);
        const list = cells.get(key);
        if (list) list.push(seg);
        else cells.set(key, [seg]);
      }
    }
  }
  return { cells, all: segments };
}

const FLAT_INDEX = buildSegmentIndex(FLAT_SEGMENTS);
const BRIDGE_INDEX = buildSegmentIndex(BRIDGE_SEGMENTS);
const TUNNEL_INDEX = buildSegmentIndex(TUNNEL_SEGMENTS);

function indexCandidates(index: SegmentIndex, x: number, z: number): Segment2D[] | null {
  const cx = Math.floor((x - INDEX_MIN) / INDEX_CELL);
  const cz = Math.floor((z - INDEX_MIN) / INDEX_CELL);
  if (cx < 0 || cz < 0 || cx >= INDEX_COLS || cz >= INDEX_COLS) return index.all;
  const out: Segment2D[] = [];
  let any = false;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const list = index.cells.get(cellKey(cx + dx, cz + dz));
      if (list) {
        any = true;
        out.push(...list);
      }
    }
  }
  return any ? out : null;
}

const SEGMENT_INDEX = new Map<Segment2D[], SegmentIndex>([
  [FLAT_SEGMENTS, FLAT_INDEX],
  [BRIDGE_SEGMENTS, BRIDGE_INDEX],
  [TUNNEL_SEGMENTS, TUNNEL_INDEX],
]);

function closestPointOnSegments(
  x: number, z: number, list: Segment2D[], minY = -Infinity, maxY = Infinity,
  preferY?: number,
) {
  const index = SEGMENT_INDEX.get(list);
  const candidates = index ? indexCandidates(index, x, z) : list;
  let bestScore = Infinity;
  let bestDistSq = Infinity;
  let bestY = 0;
  let bestSeg: Segment2D | null = null;
  if (!candidates) return { dist: Infinity, y: 0, seg: null };
  for (let i = 0; i < candidates.length; i++) {
    const s = candidates[i];
    if (s.lenSq < 1e-6) continue;
    let t = ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = s.ax + t * s.dx;
    const pz = s.az + t * s.dz;
    const distSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    const y = s.ay + t * (s.by - s.ay);
    if (y < minY || y > maxY) continue;
    const score = preferY === undefined
      ? distSq
      : Math.sqrt(distSq) + 0.55 * Math.abs(y - preferY);
    if (score < bestScore) {
      bestScore = score;
      bestDistSq = distSq;
      bestY = y;
      bestSeg = s;
    }
  }
  return { dist: Math.sqrt(bestDistSq), y: bestY, seg: bestSeg };
}

const cuts = [...FLAT_SEGMENTS, ...BRIDGE_SEGMENTS].map((seg) => {
  const radius = getRoadShoulderHalfWidth(seg.road) + 11;
  const margin = radius + ROAD_BLEND_WIDTH;
  return {
    seg, radius,
    left: Math.min(seg.ax, seg.bx) - margin,
    right: Math.max(seg.ax, seg.bx) + margin,
    north: Math.min(seg.az, seg.bz) - margin,
    south: Math.max(seg.az, seg.bz) + margin,
  };
});

// Wide-cell index for the road cut pass. The terrain height is sampled over a
// 320² grid at boot and every physics step samples the mesh; walking all road
// cuts for each sample made terrain building and teleports noticeably slow
// after the road network was smoothed into thousands of short segments.
const CUT_CELL = 64;
const CUT_MIN = -WORLD_HALF_SIZE - 80;
const CUT_COLS = Math.ceil((WORLD_HALF_SIZE * 2 + 160) / CUT_CELL) + 1;
const CUT_CELLS = new Map<number, typeof cuts>();
for (const cut of cuts) {
  const x0 = Math.max(0, Math.floor((cut.left - CUT_MIN) / CUT_CELL));
  const x1 = Math.min(CUT_COLS - 1, Math.floor((cut.right - CUT_MIN) / CUT_CELL));
  const z0 = Math.max(0, Math.floor((cut.north - CUT_MIN) / CUT_CELL));
  const z1 = Math.min(CUT_COLS - 1, Math.floor((cut.south - CUT_MIN) / CUT_CELL));
  for (let cz = z0; cz <= z1; cz++) {
    for (let cx = x0; cx <= x1; cx++) {
      const key = cz * CUT_COLS + cx;
      const list = CUT_CELLS.get(key);
      if (list) list.push(cut);
      else CUT_CELLS.set(key, [cut]);
    }
  }
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// 主河道在 x 方向的中心线（船只与旧代码用）
export function getRiverCenterZ(x: number): number {
  const pts = RIVER_PATHS[0].pts;
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    if (x >= x0 && x <= x1) {
      const t = (x - x0) / (x1 - x0);
      return z0 + (z1 - z0) * t;
    }
  }
  return pts[pts.length - 1][1];
}

// 三江水系最近点查询
export function riverNetworkNearest(
  x: number, z: number,
): { dist: number; halfWidth: number; px: number; pz: number } {
  let best = Infinity;
  let px = 0;
  let pz = 0;
  let baseWidth = 22;
  for (const path of RIVER_PATHS) {
    for (let i = 0; i < path.pts.length - 1; i++) {
      const [ax, az] = path.pts[i];
      const [bx, bz] = path.pts[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-6) continue;
      let t = ((x - ax) * dx + (z - az) * dz) / lenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const cx = ax + dx * t;
      const cz = az + dz * t;
      const dSq = (x - cx) * (x - cx) + (z - cz) * (z - cz);
      if (dSq < best) {
        best = dSq;
        px = cx;
        pz = cz;
        baseWidth = path.width * 0.5;
      }
    }
  }
  const dist = Math.sqrt(best);
  const toConfluence = Math.hypot(x - CONFLUENCE.x, z - CONFLUENCE.z);
  const boost = 14 * (1 - smoothstep(60, 220, toConfluence));
  return { dist, halfWidth: baseWidth + boost, px, pz };
}

// 旧版燕尾洲沙洲已并入新三江口，不再单独立洲。
export function isOnSandbarIsland(_x: number, _z: number): number {
  return 0;
}

function carveLake(
  h: number, x: number, z: number, lake: { x: number; z: number; rx: number; rz: number; waterY: number },
  bedDepth: number, rim = false,
): number {
  const ex = (x - lake.x) / lake.rx;
  const ez = (z - lake.z) / lake.rz;
  const e = Math.sqrt(ex * ex + ez * ez);
  if (e >= 1.38) return h;
  if (rim) {
    const ring = smoothstep(0.86, 1.02, e) * (1 - smoothstep(1.06, 1.32, e));
    h = Math.max(h, lake.waterY + 2.4 * ring);
  }
  const factor = 1 - smoothstep(0.84, 1.06, e);
  const bed = lake.waterY - bedDepth + e * 3.5;
  return h * (1 - factor) + bed * factor;
}

// 未加道路压平前的自然地貌高程
export function getRawNaturalHeight(x: number, z: number): number {
  let h = getDemHeight(x, z);

  // 1. 北岚山隧道上方的山脊与西侧快速路隧道上方的鞍丘
  const tunnelMidZ = (TUNNEL_CONFIG.startZ + TUNNEL_CONFIG.endZ) * 0.5;
  const ridge = Math.max(0, 1 - Math.abs(z - tunnelMidZ) / 34) *
    Math.max(0, 1 - Math.abs(x - TUNNEL_CONFIG.centerX) / 40);
  if (ridge > 0) {
    h = Math.max(h, 90 + ridge * 11);
  }
  {
    const wtDx = (x - WEST_TUNNEL.x) * 0.85;
    const wtDz = (z - (WEST_TUNNEL.start + WEST_TUNNEL.end) / 2) * 0.8;
    const wtDist = Math.sqrt(wtDx * wtDx + wtDz * wtDz);
    if (wtDist < 76) {
      const t = 1 - smoothstep(0, 72, wtDist);
      h = Math.max(h, 0.2 + t * 24);
    }
  }

  // 2. 西南丹霞台地与西北古村缓坡（周边卫星奇观）
  {
    const swDx = x + 830;
    const swDz = z - 660;
    const swDist = Math.sqrt(swDx * swDx + swDz * swDz);
    if (swDist < 150) {
      const swFactor = 1 - smoothstep(55, 150, swDist);
      h += swFactor * (8.5 + Math.sin(x * 0.04) * 2.2 + Math.cos(z * 0.038) * 2.0);
    }
  }
  {
    const nwDx = x + 830;
    const nwDz = z + 560;
    const nwDist = Math.sqrt(nwDx * nwDx + nwDz * nwDz);
    if (nwDist < 130) {
      const flatten = 1 - smoothstep(52, 130, nwDist);
      h = h * (1 - flatten) + 2.0 * flatten;
    }
  }

  // 3. 三江水系河道
  {
    const rn = riverNetworkNearest(x, z);
    const islandMask = isOnSandbarIsland(x, z);
    const riverCarve =
      (1 - smoothstep(rn.halfWidth - 8, rn.halfWidth + 16, rn.dist)) * (1 - islandMask * 0.96);
    if (riverCarve > 0.001) {
      h = h * (1 - riverCarve) + -4.6 * riverCarve;
    }
  }

  // 4. 三座湖：城南栖鹭湖、北岚瑶镜天湖、西南云岫水库
  h = carveLake(h, x, z, {
    x: HUHAITANG.x, z: HUHAITANG.z, rx: HUHAITANG.rx, rz: HUHAITANG.rz, waterY: HUHAITANG.waterY,
  }, 1.8, false);
  h = carveLake(h, x, z, {
    x: LAKE_CENTER.x, z: LAKE_CENTER.z, rx: LAKE_RX, rz: LAKE_RZ, waterY: LAKE_WATER_Y,
  }, 1.5, true);
  h = carveLake(h, x, z, {
    x: XIANYUAN_LAKE.x, z: XIANYUAN_LAKE.z, rx: XIANYUAN_LAKE.radius,
    rz: XIANYUAN_LAKE.radius, waterY: XIANYUAN_LAKE.waterY,
  }, 1.6, true);

  return h;
}

// 供网格建造与一般地形查询使用的连续地形高度（地面路已压平，桥与隧道不拉高河床/压塌山体）
export function getTerrainHeight(x: number, z: number): number {
  let h = getRawNaturalHeight(x, z);

  const nearest = closestPointOnSegments(x, z, FLAT_SEGMENTS);
  if (nearest.seg) {
    const flatHalf = getRoadShoulderHalfWidth(nearest.seg.road) + ROAD_FLAT_EXTRA;
    const blend = 1 - smoothstep(flatHalf, flatHalf + ROAD_BLEND_WIDTH, nearest.dist);
    if (blend > 0.001) {
      const bedY = nearest.y - ROAD_BED_DROP;
      h = h * (1 - blend) + bedY * blend;
    }
  }

  const uncut = h;
  const cutCx = Math.floor((x - CUT_MIN) / CUT_CELL);
  const cutCz = Math.floor((z - CUT_MIN) / CUT_CELL);
  const localCuts = cutCx >= 0 && cutCz >= 0 && cutCx < CUT_COLS && cutCz < CUT_COLS
    ? CUT_CELLS.get(cutCz * CUT_COLS + cutCx)
    : cuts;
  if (!localCuts) return h;
  for (const cut of localCuts) {
    if (x < cut.left || x > cut.right || z < cut.north || z > cut.south) continue;
    const s = cut.seg;
    if (s.lenSq < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq));
    const bed = s.ay + t * (s.by - s.ay) - ROAD_BED_DROP;
    if (h <= bed) continue;
    const dist = Math.hypot(x - s.ax - s.dx * t, z - s.az - s.dz * t);
    h = Math.min(h, bed + (uncut - bed) * smoothstep(cut.radius, cut.radius + ROAD_BLEND_WIDTH, dist));
  }
  return h;
}

// ---------------------------------------------------------------------------
// Rendered terrain mesh (shared by worldBuilder and driving collision).
// The visible mesh uses the same sampled grid and triangle diagonal as
// `getTerrainMeshHeight`; off-road driving therefore sits exactly on the
// triangles the player sees instead of on the finer analytic height field.
// ---------------------------------------------------------------------------
export const TERRAIN_MESH_SEGMENTS = 320;
const TERRAIN_MESH_STRIDE = TERRAIN_MESH_SEGMENTS + 1;
const TERRAIN_MESH_SIZE = WORLD_HALF_SIZE * 2;
const TERRAIN_MESH_STEP = TERRAIN_MESH_SIZE / TERRAIN_MESH_SEGMENTS;
let terrainMeshHeights: Float32Array | null = null;

export function getTerrainMeshHeights(): Float32Array {
  if (terrainMeshHeights) return terrainMeshHeights;
  const stride = TERRAIN_MESH_STRIDE;
  const heights = new Float32Array(stride * stride);
  for (let j = 0; j < stride; j++) {
    const z = j * TERRAIN_MESH_STEP - WORLD_HALF_SIZE;
    for (let i = 0; i < stride; i++) {
      const x = i * TERRAIN_MESH_STEP - WORLD_HALF_SIZE;
      heights[j * stride + i] = getTerrainHeight(x, z);
    }
  }
  terrainMeshHeights = heights;
  return heights;
}

/** Height of the rendered terrain triangle under (x,z). */
export function getTerrainMeshHeight(x: number, z: number): number {
  if (x < -WORLD_HALF_SIZE || x > WORLD_HALF_SIZE || z < -WORLD_HALF_SIZE || z > WORLD_HALF_SIZE) {
    return getTerrainHeight(x, z);
  }
  const heights = getTerrainMeshHeights();
  const u = (x + WORLD_HALF_SIZE) / TERRAIN_MESH_SIZE * TERRAIN_MESH_SEGMENTS;
  const v = (z + WORLD_HALF_SIZE) / TERRAIN_MESH_SIZE * TERRAIN_MESH_SEGMENTS;
  const i = Math.max(0, Math.min(TERRAIN_MESH_SEGMENTS - 1, Math.floor(u)));
  const j = Math.max(0, Math.min(TERRAIN_MESH_SEGMENTS - 1, Math.floor(v)));
  const a = Math.max(0, Math.min(1, u - i));
  const b = Math.max(0, Math.min(1, v - j));
  const stride = TERRAIN_MESH_STRIDE;
  const k = j * stride + i;
  const h00 = heights[k];
  const h10 = heights[k + 1];
  const h01 = heights[k + stride];
  const h11 = heights[k + stride + 1];
  return a + b <= 1
    ? h00 * (1 - a - b) + h10 * a + h01 * b
    : h11 * (a + b - 1) + h01 * (1 - a) + h10 * (1 - b);
}

export function getRampElevation(x: number, z: number): { onRamp: boolean; y: number; ramp?: RampDef } {
  for (const r of STUNT_RAMPS) {
    const dx = x - r.x;
    const dz = z - r.z;
    const sin = Math.sin(r.headingRad);
    const cos = Math.cos(r.headingRad);
    const fwd = dx * sin + dz * cos;
    const right = dx * cos - dz * sin;
    if (Math.abs(right) <= r.width * 0.52 && fwd >= -r.length * 0.5 && fwd <= r.length * 0.5) {
      const t = (fwd + r.length * 0.5) / r.length;
      return {
        onRamp: true,
        y: r.baseY + Math.pow(t, 1.2) * r.height,
        ramp: r,
      };
    }
  }
  return { onRamp: false, y: 0 };
}

export interface DrivingSurfaceSample {
  groundY: number;
  surface: SurfaceType;
  roadName?: string;
  inTunnel: boolean;
  onBridge: boolean;
  onRamp?: RampDef;
}

export function sampleDrivingSurface(
  x: number,
  z: number,
  currentY: number,
  isWinter: boolean,
  isSpring: boolean,
): DrivingSurfaceSample {
  // The car must follow the same triangle mesh that is rendered. Using the
  // finer analytic height here made cars sink into coarse terrain triangles
  // on slopes and mountain switchbacks.
  const terrainY = getTerrainMeshHeight(x, z);

  // 1. 优先判定特技飞跃跳台
  const ramp = getRampElevation(x, z);
  if (ramp.onRamp && currentY >= ramp.y - 2.5) {
    return {
      groundY: ramp.y,
      surface: 'bridge',
      inTunnel: false,
      onBridge: false,
      onRamp: ramp.ramp,
    };
  }

  function shoulderGroundY(road: RoadDefinition, dist: number, baseTop: number): number {
    const half = road.width * 0.5;
    const style = getRoadStyle(road);
    if (dist <= half + 0.02) return baseTop;
    const width = Math.max(0.01, style.shoulderWidth);
    const t = Math.max(0, Math.min(1, (dist - half) / width));
    return baseTop - style.shoulderDrop * t;
  }

  // 2. 隧道内部通道与洞外引道
  const tunnelSeg = closestPointOnSegments(x, z, TUNNEL_SEGMENTS, currentY - 7.5, currentY + 1.2);
  // At a portal another ground road can meet the tunnel mouth (the mountain
  // loop starts at the north portal). If that road is the layer the car is
  // actually on, let it win instead of teleporting the car onto the tunnel
  // approach slab.
  const portalGround = closestPointOnSegments(
    x, z, GROUND_SEGMENTS, currentY - 2.5, currentY + 2.5, currentY,
  );
  const portalOnGround = !!portalGround.seg &&
    portalGround.dist <= getRoadShoulderHalfWidth(portalGround.seg.road) + 0.05 &&
    Math.abs(portalGround.y - currentY) + 0.02 <= Math.abs(tunnelSeg.y - currentY);
  if (tunnelSeg.seg && !portalOnGround) {
    const road = tunnelSeg.seg.road;
    const shoulderHalf = getRoadShoulderHalfWidth(road);
    const nearFloor = tunnelSeg.dist < 0.5 || Math.abs(tunnelSeg.y - currentY) < 0.45;
    if (tunnelSeg.dist <= shoulderHalf + 0.05 && (nearFloor || terrainY > tunnelSeg.y + 1)) {
      const top = tunnelSeg.y + getRoadTopOffset(road);
      if (currentY <= top + 7.5) {
        const range = road.tunnelRange;
        const insideMount = range
          ? z > range[0] + 2 && z < range[1] - 2
          : z < TUNNEL_CONFIG.endZ - 2 && z > TUNNEL_CONFIG.startZ + 2;
        const approachSurface: SurfaceType =
          isWinter && terrainY > 14 ? 'snow' : isSpring ? 'wet_asphalt' : 'asphalt';
        return {
          groundY: shoulderGroundY(road, tunnelSeg.dist, top),
          surface: insideMount ? 'tunnel' : approachSurface,
          roadName: road.name,
          inTunnel: insideMount,
          onBridge: false,
        };
      }
    }
  }

  // 3. 跨江与高架桥梁
  // Prefer the ground corridor on the car's current level; a road crossing
  // below/above an overpass must not steal the car onto another layer.
  const groundNear = closestPointOnSegments(x, z, GROUND_SEGMENTS, currentY - 5, currentY + 5, currentY);
  const groundSeg = groundNear.seg
    ? groundNear
    : closestPointOnSegments(x, z, GROUND_SEGMENTS);
  const bridgeSeg = closestPointOnSegments(x, z, BRIDGE_SEGMENTS, -Infinity, currentY + 1.2, currentY);
  if (bridgeSeg.seg) {
    const road = bridgeSeg.seg.road;
    const shoulderHalf = getRoadShoulderHalfWidth(road);
    if (bridgeSeg.dist <= shoulderHalf + 0.05) {
      const top = bridgeSeg.y + getRoadTopOffset(road);
      const onApproach = !!groundSeg.seg &&
        groundSeg.dist <= getRoadShoulderHalfWidth(groundSeg.seg.road) + 0.05 &&
        Math.abs(groundSeg.y - currentY) <= Math.abs(bridgeSeg.y - currentY);
      if (!onApproach) {
        return {
          groundY: shoulderGroundY(road, bridgeSeg.dist, top),
          surface: 'bridge',
          roadName: road.name,
          inTunnel: false,
          onBridge: true,
        };
      }
    }
  }

  // 4. 普通公路、城市街道、高速、山路与土路
  if (groundSeg.seg) {
    const road = groundSeg.seg.road;
    const shoulderHalf = getRoadShoulderHalfWidth(road);
    const top = groundSeg.y + getRoadTopOffset(road);
    if (groundSeg.dist <= shoulderHalf + 0.05) {
      let surf = road.surface;
      if (surf === 'asphalt') {
        if (isWinter && terrainY > 14) surf = 'snow';
        else if (isSpring) surf = 'wet_asphalt';
      }
      return {
        groundY: shoulderGroundY(road, groundSeg.dist, top),
        surface: surf,
        roadName: road.name,
        inTunnel: false,
        onBridge: false,
      };
    }
    const apronStart = shoulderHalf + 0.05;
    const apronEnd = apronStart + ROAD_APRON_WIDTH;
    if (groundSeg.dist <= apronEnd) {
      const edgeTop = shoulderGroundY(road, shoulderHalf + 0.05, top);
      const u = Math.max(0, Math.min(1, (groundSeg.dist - apronStart) / ROAD_APRON_WIDTH));
      const blend = u * u * (3 - 2 * u);
      const apronSurface: SurfaceType =
        road.surface === 'dirt'
          ? 'dirt'
          : isWinter && terrainY > 14
            ? 'snow'
            : 'grass';
      return {
        groundY: edgeTop + (terrainY - edgeTop) * blend,
        surface: apronSurface,
        inTunnel: false,
        onBridge: false,
      };
    }
  }

  // 5. 山顶瑶镜湖（冬季冰封 / 其他季节浅水）
  {
    const ex = (x - LAKE_CENTER.x) / LAKE_RX;
    const ez = (z - LAKE_CENTER.z) / LAKE_RZ;
    if (ex * ex + ez * ez < 0.97 && terrainY < LAKE_WATER_Y - 0.15) {
      if (isWinter) {
        return {
          groundY: LAKE_WATER_Y,
          surface: 'ice',
          roadName: '瑶镜冰封湖面',
          inTunnel: false,
          onBridge: false,
        };
      }
      return {
        groundY: Math.max(terrainY, LAKE_WATER_Y - 1.15),
        surface: 'water',
        roadName: '瑶镜浅滩',
        inTunnel: false,
        onBridge: false,
      };
    }
  }

  // 6. 三江主河道浅水涉水
  if (terrainY < WATER_LEVEL - 0.1) {
    return {
      groundY: Math.max(terrainY, WATER_LEVEL - 1.1),
      surface: 'water',
      inTunnel: false,
      onBridge: false,
    };
  }

  // 7. 山野草地/雪地
  let offroadSurface: SurfaceType = 'grass';
  if (isWinter && terrainY > 8) offroadSurface = 'snow';
  else if (x < -500 && z > 350) offroadSurface = 'dirt';

  return {
    groundY: terrainY,
    surface: offroadSurface,
    inTunnel: false,
    onBridge: false,
  };
}

export function getSurfaceLabel(surface: SurfaceType): string {
  switch (surface) {
    case 'asphalt':
      return '干爽柏油';
    case 'wet_asphalt':
      return '烟雨湿路';
    case 'bridge':
      return '虹桥/栈道';
    case 'tunnel':
      return '溶洞暗道';
    case 'dirt':
      return '丹霞砂石';
    case 'ice':
      return '瑶镜寒冰';
    case 'snow':
      return '北岚霜雪';
    case 'water':
      return '江溪涉水';
    default:
      return '山野草甸';
  }
}

export function getTerrainMeshBounds(): number {
  return WORLD_HALF_SIZE;
}

// Keeps the compiler honest if a lake definition is ever renamed.
void CITY_LAKES;
