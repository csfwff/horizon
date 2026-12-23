import {
  CONFLUENCE,
  HUHAITANG,
  LAKE_CENTER,
  LAKE_RADIUS,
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
    x: -440,
    z: 300,
    headingRad: Math.PI * 0.85,
    length: 22,
    width: 10,
    height: 6.2,
    baseY: 1.6,
  },
  {
    id: 'ramp_palace',
    x: 315,
    z: 275,
    headingRad: Math.PI * 0.35,
    length: 20,
    width: 10,
    height: 5.2,
    baseY: 0.2,
  },
];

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
        ax: a.x,
        ay: a.y,
        az: a.z,
        bx: b.x,
        by: b.y,
        bz: b.z,
        dx,
        dz,
        lenSq: dx * dx + dz * dz,
        road,
      };

      const isBridgeCitySeg =
        road.id === 'city_ring' && Math.abs(a.x - 225) < 5 && Math.abs(b.x - 225) < 5 && a.y + b.y > 4;
      const isMarkedViaduct = (road.bridgeFrom ?? []).includes(i);

      if (road.isTunnel) {
        TUNNEL_SEGMENTS.push(seg);
        const [boreStart, boreEnd] = road.tunnelRange ?? [
          Math.min(a.z, b.z),
          Math.max(a.z, b.z),
        ];
        const midZ = (a.z + b.z) * 0.5;
        // 洞身之外（洞口外引道）也要压平地形，避免路面被山脚三角面顶穿。
        if (midZ > boreEnd + 1 || midZ < boreStart - 1) {
          FLAT_SEGMENTS.push(seg);
        }
      } else if (road.isBridge || isBridgeCitySeg || isMarkedViaduct) {
        BRIDGE_SEGMENTS.push(seg);
      } else {
        GROUND_SEGMENTS.push(seg);
        FLAT_SEGMENTS.push(seg);
      }
    }
  }
}

buildRoadSegments();

// A grid triangle can cross two road corridors. Keep the lower cut when
// they overlap, even when the elevated centerline is nearer to the vertex.
const cuts = [...FLAT_SEGMENTS, ...BRIDGE_SEGMENTS].map(seg => {
  const radius = getRoadShoulderHalfWidth(seg.road) + 11;
  const margin = radius + ROAD_BLEND_WIDTH;
  return { seg, radius, left: Math.min(seg.ax, seg.bx) - margin,
    right: Math.max(seg.ax, seg.bx) + margin, north: Math.min(seg.az, seg.bz) - margin,
    south: Math.max(seg.az, seg.bz) + margin };
});

function closestPointOnSegments(x: number, z: number, list: Segment2D[], minY = -Infinity, maxY = Infinity) {
  let bestDistSq = Infinity;
  let bestY = 0;
  let bestSeg: Segment2D | null = null;

  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (s.lenSq < 1e-6) continue;
    let t = ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = s.ax + t * s.dx;
    const pz = s.az + t * s.dz;
    const distSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (distSq < bestDistSq) {
      const y = s.ay + t * (s.by - s.ay);
      if (y < minY || y > maxY) continue;
      bestDistSq = distSq;
      bestY = y;
      bestSeg = s;
    }
  }
  return {
    dist: Math.sqrt(bestDistSq),
    y: bestY,
    seg: bestSeg,
  };
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

// 主河流（婺江）中心线：西流主干的近似插值（船只与旧代码用）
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

// 三江水系最近点查询：返回到最近河段的距离、有效半宽（含汇流处拓宽）与最近点
export function riverNetworkNearest(
  x: number,
  z: number,
): { dist: number; halfWidth: number; px: number; pz: number } {
  let best = Infinity;
  let px = 0;
  let pz = 0;
  let baseWidth = 46;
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
        baseWidth = path.width;
      }
    }
  }
  const dist = Math.sqrt(best);
  // 三江汇流处江面拓宽（燕尾洲一带）
  const toConfluence = Math.hypot(x - CONFLUENCE.x, z - CONFLUENCE.z);
  const boost = 20 * (1 - smoothstep(70, 240, toConfluence));
  return { dist, halfWidth: baseWidth + boost, px, pz };
}

export function isOnSandbarIsland(x: number, z: number): number {
  // 燕尾洲原型三角沙洲（三江汇流处）
  const dx = (x - CONFLUENCE.x) / 92;
  const dz = (z - CONFLUENCE.z) / 38;
  const r2 = dx * dx + dz * dz;
  return 1 - smoothstep(0.65, 1.08, r2);
}

// 未加道路压平前的自然地貌高程
export function getRawNaturalHeight(x: number, z: number): number {
  let h = 0.2;

  // 1. 盆地外围环山：北金华山、南南山、东西远山壁障
  // 北山从城北约 z=-190 开始抬升，至 z=-400 成形；给江北城郊与旧驿铁路留出缓坡。
  const northMount = smoothstep(-190, -400, z);
  const plateauNoise =
    Math.sin(x * 0.011) * 3.8 +
    Math.cos(z * 0.013) * 3.2 +
    Math.sin((x + z) * 0.022) * 1.9;
  h += northMount * (31.0 + plateauNoise);

  // 南山山脉（湖海塘以南到仙源湖一带渐起）
  const southMount = smoothstep(560, 900, z);
  const southNoise =
    Math.sin(x * 0.012) * 4.5 +
    Math.cos(z * 0.016) * 3.5 +
    Math.sin((x + z) * 0.021) * 2.2;
  h += southMount * (30.0 + southNoise);

  // 远景外圈环山壁障
  const edgeDistX = Math.max(0, Math.abs(x) - 860) / 260;
  const edgeDistZ = Math.max(0, z - 820) / 260;
  const edgeDistNorth = Math.max(0, -860 - z) / 240;
  h += (edgeDistX * edgeDistX * 56 + edgeDistZ * edgeDistZ * 48 + edgeDistNorth * edgeDistNorth * 60);

  // 2. 玉簪孤峰（尖峰山原型：拔地而起的火山岩孤峰）
  const peakDx = x - 245;
  const peakDz = z + 450;
  const peakDist = Math.sqrt(peakDx * peakDx + peakDz * peakDz);
  if (peakDist < 190) {
    const t = 1 - peakDist / 190;
    h += Math.pow(t, 1.75) * 105;
  }

  // 3. 卧舟水洞上方山脊隆起（确保山体盖过隧道顶部）
  if (x > 125 && x < 210 && z > -325 && z < -140) {
    const tx = 1 - smoothstep(10, 42, Math.abs(x - TUNNEL_CONFIG.centerX));
    const tz = smoothstep(-142, -170, z) * smoothstep(-322, -295, z);
    h = Math.max(h, 24 + tx * tz * 28);
  }

  // 4. 山顶瑶镜湖盆地削低与四周自然山堤围拢（防止水面边缘悬空）
  const lakeDx = x - LAKE_CENTER.x;
  const lakeDz = z - LAKE_CENTER.z;
  const lakeDist = Math.sqrt(lakeDx * lakeDx + lakeDz * lakeDz);
  if (lakeDist < LAKE_RADIUS + 42) {
    // 先保证湖岸外圈形成天然山岭堤坝托住湖面
    const rimRing =
      smoothstep(LAKE_RADIUS - 10, LAKE_RADIUS + 10, lakeDist) *
      (1 - smoothstep(LAKE_RADIUS + 14, LAKE_RADIUS + 42, lakeDist));
    h = Math.max(h, LAKE_WATER_Y + 2.4 * rimRing);

    const lakeFactor = 1 - smoothstep(LAKE_RADIUS - 16, LAKE_RADIUS + 10, lakeDist);
    const lakeBed = 24.4 + (lakeDist / LAKE_RADIUS) * 4.5;
    h = h * (1 - lakeFactor) + lakeBed * lakeFactor;
  }

  // 5. 西南赤壁丹崖丘陵与玄石台地（收窄东缘，给二环南高架落地/西山隧道引道让出坡脚）
  const swDx = x + 510;
  const swDz = z - 385;
  const swDist = Math.sqrt(swDx * swDx + swDz * swDz);
  if (swDist < 132) {
    const swFactor = 1 - smoothstep(45, 132, swDist);
    h += swFactor * (9.5 + Math.sin(x * 0.04) * 2.4 + Math.cos(z * 0.038) * 2.2);
  }

  // 6. 西北太极棋坪村微丘缓坡
  const nwDx = x + 455;
  const nwDz = z + 185;
  const nwDist = Math.sqrt(nwDx * nwDx + nwDz * nwDz);
  if (nwDist < 120) {
    const flatten = 1 - smoothstep(48, 120, nwDist);
    h = h * (1 - flatten) + 1.2 * flatten;
  }

  // 7. 三江水系河道挖掘（东阳江 + 武义江在燕尾洲汇成婺江西流）
  {
    const rn = riverNetworkNearest(x, z);
    const islandMask = isOnSandbarIsland(x, z);
    const riverCarve =
      (1 - smoothstep(rn.halfWidth - 10, rn.halfWidth + 18, rn.dist)) * (1 - islandMask * 0.96);
    if (riverCarve > 0.001) {
      const bedDepth = -4.6;
      h = h * (1 - riverCarve) + bedDepth * riverCarve;
    }
  }

  // 8. 湖海塘（城南大湖，椭圆碗状洼地，水面即主水面平面）
  {
    const hx = (x - HUHAITANG.x) / HUHAITANG.rx;
    const hz = (z - HUHAITANG.z) / HUHAITANG.rz;
    const e = Math.sqrt(hx * hx + hz * hz);
    if (e < 1.3) {
      const lakeFactor = 1 - smoothstep(0.94, 1.22, e);
      h = h * (1 - lakeFactor) + -3.8 * lakeFactor;
    }
  }

  // 9. 仙源湖水库（南山山间）：环湖山堤托住海拔水面
  {
    const xrDx = x - XIANYUAN_LAKE.x;
    const xrDz = z - XIANYUAN_LAKE.z;
    const xrDist = Math.sqrt(xrDx * xrDx + xrDz * xrDz);
    if (xrDist < XIANYUAN_LAKE.radius + 46) {
      const rimRing =
        smoothstep(XIANYUAN_LAKE.radius - 10, XIANYUAN_LAKE.radius + 8, xrDist) *
        (1 - smoothstep(XIANYUAN_LAKE.radius + 12, XIANYUAN_LAKE.radius + 46, xrDist));
      h = Math.max(h, XIANYUAN_LAKE.waterY + 2.4 * rimRing);
      const lakeFactor = 1 - smoothstep(XIANYUAN_LAKE.radius - 16, XIANYUAN_LAKE.radius + 8, xrDist);
      const lakeBed = XIANYUAN_LAKE.waterY - 1.6 + (xrDist / XIANYUAN_LAKE.radius) * 3.5;
      h = h * (1 - lakeFactor) + lakeBed * lakeFactor;
    }
  }

  // 10. 西山隧道上方的鞍状山丘（埋住二环西山隧道洞身；南口外留出引道）
  {
    const wtDx = (x - WEST_TUNNEL.x) * 0.85;
    const wtDz = (z - (WEST_TUNNEL.start + WEST_TUNNEL.end) / 2) * 0.8;
    const wtDist = Math.sqrt(wtDx * wtDx + wtDz * wtDz);
    if (wtDist < 76) {
      const t = 1 - smoothstep(0, 72, wtDist);
      h = Math.max(h, 0.2 + t * 26);
    }
  }

  return h;
}

// 供网格建造与一般地形查询使用的连续地形高度（地面路已压平，桥与隧道不拉高河床/压塌山体）
export function getTerrainHeight(x: number, z: number): number {
  let h = getRawNaturalHeight(x, z);

  // 压平地面公路并形成平滑路肩／山体切坡：
  // 路肩外再平 ROAD_FLAT_EXTRA 米，并把河床/路面之下压低 ROAD_BED_DROP；路面的实体由连续路面网格覆盖。
  // 这样即使在陡坡上，地形三角面也不会顶穿路面，路肩外的边坡再缓缓回接自然地形。
  // 注：这段路基槽保留给地形网格的粗三角面净空；物理贴地采样在路缘外另用
  // ROAD_APRON_WIDTH 的缓坡裙带过渡（见 sampleDrivingSurface），因此不会再出现 0.3m 台阶弹跳。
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
  for (const cut of cuts) {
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

export function getRampElevation(x: number, z: number): { onRamp: boolean; y: number; ramp?: RampDef } {
  for (const r of STUNT_RAMPS) {
    const dx = x - r.x;
    const dz = z - r.z;
    const sin = Math.sin(r.headingRad);
    const cos = Math.cos(r.headingRad);
    // localForward along heading, localRight perpendicular
    const fwd = dx * sin + dz * cos;
    const right = dx * cos - dz * sin;
    if (Math.abs(right) <= r.width * 0.52 && fwd >= -r.length * 0.5 && fwd <= r.length * 0.5) {
      const t = (fwd + r.length * 0.5) / r.length; // 0..1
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
  isSpring: boolean
): DrivingSurfaceSample {
  const terrainY = getTerrainHeight(x, z);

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

  // 2. 判定隧道内部通道与洞外引道（如果在洞口高度范围以下，则行驶于隧道底板）
  const tunnelSeg = closestPointOnSegments(x, z, TUNNEL_SEGMENTS, currentY - 7.5, currentY + 1.2);
  if (tunnelSeg.seg) {
    const road = tunnelSeg.seg.road;
    const shoulderHalf = getRoadShoulderHalfWidth(road);
    // At a portal end cap, favor the actual connecting ramp over the end
    // point of the tunnel if the car is already climbing the ramp.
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

  // 3. 判定跨江桥梁（赤龙飞渡 / 济川古渡桥）
  // An overpass above the suspension travel must not pull cars off the lower road.
  const groundSeg = closestPointOnSegments(x, z, GROUND_SEGMENTS);
  const bridgeSeg = closestPointOnSegments(x, z, BRIDGE_SEGMENTS, -Infinity, currentY + 1.2);
  if (bridgeSeg.seg) {
    const road = bridgeSeg.seg.road;
    const shoulderHalf = getRoadShoulderHalfWidth(road);
    if (bridgeSeg.dist <= shoulderHalf + 0.05) {
      const top = bridgeSeg.y + getRoadTopOffset(road);
      const onApproach = groundSeg.seg && groundSeg.dist < bridgeSeg.dist &&
        groundSeg.dist <= getRoadShoulderHalfWidth(groundSeg.seg.road) &&
        Math.abs(groundSeg.y - currentY) < Math.abs(bridgeSeg.y - currentY);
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

  // 4. 判定普通公路、城市街道、高速、山路与土路（含路肩；地面高度取路面而非下方地形）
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
    // 路缘外的护坡裙带：从路肩外缘平滑落到地形切槽，避免 0.3m 垂直台阶
    // 被物理层当成坡度换算成起跳速度。视觉上由 roadMesh 的 verge 裙带同步绘制。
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

  // 5. 判定山顶瑶镜湖（冬季冰封 / 其他季节浅水）
  const ldx = x - LAKE_CENTER.x;
  const ldz = z - LAKE_CENTER.z;
  if (ldx * ldx + ldz * ldz < (LAKE_RADIUS - 2) * (LAKE_RADIUS - 2) && terrainY < LAKE_WATER_Y - 0.15) {
    if (isWinter) {
      return {
        groundY: LAKE_WATER_Y,
        surface: 'ice',
        roadName: '瑶镜冰封湖面',
        inTunnel: false,
        onBridge: false,
      };
    } else {
      return {
        groundY: Math.max(terrainY, LAKE_WATER_Y - 1.15),
        surface: 'water',
        roadName: '瑶镜浅滩',
        inTunnel: false,
        onBridge: false,
      };
    }
  }

  // 6. 判定三江主河道浅水涉水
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
  else if (x < -300 && z > 200) offroadSurface = 'dirt';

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
      return '北岭霜雪';
    case 'water':
      return '江溪涉水';
    default:
      return '山野草甸';
  }
}

export function getTerrainMeshBounds(): number {
  return WORLD_HALF_SIZE;
}
