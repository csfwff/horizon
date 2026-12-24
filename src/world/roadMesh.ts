import * as THREE from 'three';
import { ROADS } from '../data/worldConfig';
import type { RoadDefinition } from '../types/game';
import {
  ROAD_APRON_WIDTH,
  ROAD_BED_DROP,
  ROAD_SURFACE_LIFT,
  getRoadStyle,
  getRoadTopOffset,
  type RoadStyle,
} from './roadStyle';

export interface RoadMaterials {
  asphalt: THREE.MeshStandardMaterial;
  dirt: THREE.MeshStandardMaterial;
  bridge: THREE.MeshStandardMaterial;
  sidewalk: THREE.MeshStandardMaterial;
  gravel: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  earthSkirt: THREE.MeshStandardMaterial;
  concreteSkirt: THREE.MeshStandardMaterial;
  verge: THREE.MeshStandardMaterial;
  yellowLine: THREE.MeshStandardMaterial;
  whiteLine: THREE.MeshStandardMaterial;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface Miter {
  x: number;
  z: number;
}

const LINE_LIFT = 0.018;
const softStep = (t: number): number => t * t * (3 - 2 * t);
// 路口裁剪：别的道路路面（含中心线以外半宽）覆盖到本路路肩/裙边/标线时，
// 裁掉重叠的小段，避免人行道与裙边像凸起条带一样横切过另一条路的行车道。
const CLIP_PIECE_LEN = 1.25;
const CLIP_MAX_DY = 1.2;

interface ClipSeg {
  road: RoadDefinition;
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  dx: number;
  dz: number;
  lenSq: number;
  half: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const CLIP_SEGS: ClipSeg[] = [];
for (const road of ROADS) {
  const nodes = road.nodes;
  const count = road.closed ? nodes.length : nodes.length - 1;
  const half = road.width * 0.5;
  for (let i = 0; i < count; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % nodes.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const lenSq = dx * dx + dz * dz;
    if (lenSq < 1e-6) continue;
    CLIP_SEGS.push({
      road,
      ax: a.x,
      ay: a.y,
      az: a.z,
      bx: b.x,
      by: b.y,
      bz: b.z,
      dx,
      dz,
      lenSq,
      half,
      minX: Math.min(a.x, b.x) - half - 0.4,
      maxX: Math.max(a.x, b.x) + half + 0.4,
      minZ: Math.min(a.z, b.z) - half - 0.4,
      maxZ: Math.max(a.z, b.z) + half + 0.4,
    });
  }
}

// 路口裁剪用的空间网格：数百条道路不再让每个路面片段遍历全部路段。
const CLIP_CELL = 32;
const CLIP_MIN = -1100;
const CLIP_COLS = Math.ceil(2200 / CLIP_CELL) + 2;
const CLIP_GRID = new Map<number, ClipSeg[]>();
for (const seg of CLIP_SEGS) {
  const x0 = Math.max(0, Math.floor((seg.minX - CLIP_MIN) / CLIP_CELL));
  const x1 = Math.min(CLIP_COLS - 1, Math.floor((seg.maxX - CLIP_MIN) / CLIP_CELL));
  const z0 = Math.max(0, Math.floor((seg.minZ - CLIP_MIN) / CLIP_CELL));
  const z1 = Math.min(CLIP_COLS - 1, Math.floor((seg.maxZ - CLIP_MIN) / CLIP_CELL));
  for (let cz = z0; cz <= z1; cz++) {
    for (let cx = x0; cx <= x1; cx++) {
      const key = cz * CLIP_COLS + cx;
      const list = CLIP_GRID.get(key);
      if (list) list.push(seg);
      else CLIP_GRID.set(key, [seg]);
    }
  }
}

function inOtherCarriageway(
  self: RoadDefinition,
  x: number,
  z: number,
  y: number,
  extra = 0.12,
): boolean {
  const cx = Math.floor((x - CLIP_MIN) / CLIP_CELL);
  const cz = Math.floor((z - CLIP_MIN) / CLIP_CELL);
  const list = CLIP_GRID.get(cz * CLIP_COLS + cx);
  if (!list) return false;
  for (const s of list) {
    if (s.road === self) continue;
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    let t = ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    const px = s.ax + s.dx * t;
    const pz = s.az + s.dz * t;
    const ddx = x - px;
    const ddz = z - pz;
    const limit = s.half + extra;
    if (ddx * ddx + ddz * ddz > limit * limit) continue;
    const oy = s.ay + (s.by - s.ay) * t;
    if (Math.abs(oy - y) > CLIP_MAX_DY) continue;
    return true;
  }
  return false;
}

class QuadBatch {
  private positions: number[] = [];
  private indices: number[] = [];

  public addQuad(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, forceUp = false): void {
    let a = p0;
    let b = p1;
    let c = p2;
    let d = p3;
    if (forceUp) {
      const ux = b.x - a.x;
      const uz = b.z - a.z;
      const vx = c.x - a.x;
      const vz = c.z - a.z;
      const ny = uz * vx - ux * vz;
      if (ny < 0) {
        b = p3;
        d = p1;
      }
    }
    const base = this.positions.length / 3;
    this.positions.push(
      a.x, a.y, a.z,
      b.x, b.y, b.z,
      c.x, c.y, c.z,
      d.x, d.y, d.z,
    );
    this.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  public build(material: THREE.Material, receiveShadow = true): THREE.Mesh | null {
    if (this.positions.length === 0) return null;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setIndex(this.indices);
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = receiveShadow;
    return mesh;
  }
}

interface NodeFrame {
  miter: Miter;
  top: number;
}

function computeFrames(road: RoadDefinition, style: RoadStyle, roadBias: number): NodeFrame[] {
  const nodes = road.nodes;
  const n = nodes.length;
  const segCount = road.closed ? n : n - 1;
  const dirs: Miter[] = [];
  for (let i = 0; i < segCount; i++) {
    const a = nodes[i];
    const b = nodes[(i + 1) % n];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz) || 1;
    dirs.push({ x: dx / len, z: dz / len });
  }
  const frames: NodeFrame[] = [];
  for (let i = 0; i < n; i++) {
    const isFirst = i === 0 && !road.closed;
    const isLast = i === n - 1 && !road.closed;
    const prevDir = isFirst ? dirs[0] : dirs[(i - 1 + segCount) % segCount];
    const nextDir = isLast ? dirs[segCount - 1] : dirs[i % segCount];
    const l1: Miter = { x: -prevDir.z, z: prevDir.x };
    const l2: Miter = { x: -nextDir.z, z: nextDir.x };
    let miter: Miter;
    if (isFirst) {
      miter = l2;
    } else if (isLast) {
      miter = l1;
    } else {
      const sx = l1.x + l2.x;
      const sz = l1.z + l2.z;
      const sl = Math.hypot(sx, sz);
      if (sl < 1e-4) {
        miter = l2;
      } else {
        miter = { x: sx / sl, z: sz / sl };
      }
      let denom = miter.x * l2.x + miter.z * l2.z;
      if (denom < 0.1) {
        miter = l2;
        denom = 1;
      }
      const scale = Math.min(1.6, 1 / Math.max(0.4, denom));
      miter = { x: miter.x * scale, z: miter.z * scale };
    }
    frames.push({
      miter,
      top: nodes[i].y + ROAD_SURFACE_LIFT + style.renderOffset + roadBias,
    });
  }
  return frames;
}

interface RoadBuffers {
  asphalt: QuadBatch;
  dirt: QuadBatch;
  bridge: QuadBatch;
  sidewalk: QuadBatch;
  gravel: QuadBatch;
  concrete: QuadBatch;
  earthSkirt: QuadBatch;
  concreteSkirt: QuadBatch;
  verge: QuadBatch;
  yellow: QuadBatch;
  white: QuadBatch;
}

function pointAt(
  road: RoadDefinition,
  frames: NodeFrame[],
  index: number,
  lateral: number,
  y: number,
): Vec3 {
  const p = road.nodes[index];
  const f = frames[index];
  return { x: p.x + f.miter.x * lateral, y, z: p.z + f.miter.z * lateral };
}

function surfaceBatchFor(road: RoadDefinition, style: RoadStyle, b: RoadBuffers): QuadBatch {
  if (road.surface === 'dirt') return b.dirt;
  if (road.isBridge || style.kind === 'bridge') return b.bridge;
  return b.asphalt;
}

function shoulderBatchFor(style: RoadStyle, b: RoadBuffers): QuadBatch {
  if (style.shoulderMaterial === 'sidewalk') return b.sidewalk;
  if (style.shoulderMaterial === 'concrete') return b.concrete;
  return b.gravel;
}

function stripPoint(
  road: RoadDefinition,
  frames: NodeFrame[],
  aIdx: number,
  bIdx: number,
  t: number,
  lateral: number,
  y: number,
): Vec3 {
  const pa = road.nodes[aIdx];
  const pb = road.nodes[bIdx];
  const fa = frames[aIdx];
  const fb = frames[bIdx];
  const mx = fa.miter.x + (fb.miter.x - fa.miter.x) * t;
  const mz = fa.miter.z + (fb.miter.z - fa.miter.z) * t;
  return {
    x: pa.x + (pb.x - pa.x) * t + mx * lateral,
    y,
    z: pa.z + (pb.z - pa.z) * t + mz * lateral,
  };
}

function addMarkingStrip(
  batch: QuadBatch,
  road: RoadDefinition,
  frames: NodeFrame[],
  aIdx: number,
  bIdx: number,
  lateral: number,
  width: number,
  lift = LINE_LIFT,
): void {
  const pa = road.nodes[aIdx];
  const pb = road.nodes[bIdx];
  const len = Math.hypot(pb.x - pa.x, pb.z - pa.z);
  if (len < 0.05) return;
  const a = frames[aIdx];
  const b = frames[bIdx];
  const w = width * 0.5;
  const pieces = Math.max(1, Math.ceil(len / CLIP_PIECE_LEN));
  for (let k = 0; k < pieces; k++) {
    const t0 = k / pieces;
    const t1 = (k + 1) / pieces;
    const ya = a.top + lift + (b.top - a.top) * t0;
    const yb = a.top + lift + (b.top - a.top) * t1;
    const tm = (t0 + t1) * 0.5;
    const ym = a.top + lift + (b.top - a.top) * tm;
    const mid = stripPoint(road, frames, aIdx, bIdx, tm, lateral, ym);
    if (inOtherCarriageway(road, mid.x, mid.z, mid.y, 0.2)) continue;
    batch.addQuad(
      stripPoint(road, frames, aIdx, bIdx, t0, lateral + w, ya),
      stripPoint(road, frames, aIdx, bIdx, t0, lateral - w, ya),
      stripPoint(road, frames, aIdx, bIdx, t1, lateral - w, yb),
      stripPoint(road, frames, aIdx, bIdx, t1, lateral + w, yb),
      true,
    );
  }
}

function addDashedMarking(
  batch: QuadBatch,
  road: RoadDefinition,
  frames: NodeFrame[],
  aIdx: number,
  bIdx: number,
  lateral: number,
  width: number,
  dashLen: number,
  gapLen: number,
  lift = LINE_LIFT,
): void {
  const pa = road.nodes[aIdx];
  const pb = road.nodes[bIdx];
  const dx = pb.x - pa.x;
  const dz = pb.z - pa.z;
  const len = Math.hypot(dx, dz);
  if (len < 0.3) return;
  const fa = frames[aIdx];
  const fb = frames[bIdx];
  const halfW = width * 0.5;
  const ya = fa.top + lift;
  const yb = fb.top + lift;
  const at = (t: number, lat: number, y: number): Vec3 => {
    const mx = fa.miter.x + (fb.miter.x - fa.miter.x) * t;
    const mz = fa.miter.z + (fb.miter.z - fa.miter.z) * t;
    const ml = Math.hypot(mx, mz) || 1;
    return {
      x: pa.x + dx * t + (mx / ml) * lat,
      y,
      z: pa.z + dz * t + (mz / ml) * lat,
    };
  };
  for (let s = 0; s < len; s += dashLen + gapLen) {
    const e = Math.min(len, s + dashLen);
    if (e - s < 0.3) continue;
    const t0 = s / len;
    const t1 = e / len;
    const pieces = Math.max(1, Math.ceil((e - s) / CLIP_PIECE_LEN));
    for (let k = 0; k < pieces; k++) {
      const u0 = t0 + ((t1 - t0) * k) / pieces;
      const u1 = t0 + ((t1 - t0) * (k + 1)) / pieces;
      const um = (u0 + u1) * 0.5;
      const mid = at(um, lateral, ya + (yb - ya) * um);
      if (inOtherCarriageway(road, mid.x, mid.z, mid.y, 0.2)) continue;
      const y0 = ya + (yb - ya) * u0;
      const y1 = ya + (yb - ya) * u1;
      batch.addQuad(
        at(u0, lateral + halfW, y0),
        at(u0, lateral - halfW, y0),
        at(u1, lateral - halfW, y1),
        at(u1, lateral + halfW, y1),
        true,
      );
    }
  }
}

function buildOneRoad(
  road: RoadDefinition,
  roadIndex: number,
  buffers: RoadBuffers,
  target: THREE.Group,
): void {
  const style = getRoadStyle(road);
  const roadBias = Math.min(roadIndex, 28) * 0.00035;
  const frames = computeFrames(road, style, roadBias);
  const nodes = road.nodes;
  const n = nodes.length;
  const segCount = road.closed ? n : n - 1;
  const half = road.width * 0.5;
  const outer = half + style.shoulderWidth;
  const topBatch = surfaceBatchFor(road, style, buffers);
  const shoulderBatch = shoulderBatchFor(style, buffers);
  const skirtBatch = style.kind === 'bridge' || style.kind === 'tunnel' ? buffers.concreteSkirt : buffers.earthSkirt;
  const skirtDepth = style.kind === 'bridge' ? 0.8 : style.kind === 'highway' ? 0.85 : 0.7;

  for (let i = 0; i < segCount; i++) {
    const j = (i + 1) % n;
    const ya = frames[i].top;
    const yb = frames[j].top;
    const drop = style.shoulderDrop;

    // 路面
    topBatch.addQuad(
      pointAt(road, frames, i, half, ya),
      pointAt(road, frames, i, -half, ya),
      pointAt(road, frames, j, -half, yb),
      pointAt(road, frames, j, half, yb),
      true,
    );

    // Close the underside so the lower road sees a deck between the side skirts.
    if (road.isBridge || road.bridgeFrom?.includes(i) || style.kind === 'bridge') {
      const base = drop + skirtDepth;
      buffers.concreteSkirt.addQuad(
        pointAt(road, frames, i, outer, ya - base),
        pointAt(road, frames, i, -outer, ya - base),
        pointAt(road, frames, j, -outer, yb - base),
        pointAt(road, frames, j, outer, yb - base),
      );
    }

    // 两侧路肩 / 人行道 / 硬路肩外缘：按 1.25m 细分，落入其它道路行车道的部分裁掉，
    // 避免路口处整条人行道/裙边横穿别车车道形成“翘起”的叠层。
    const segLen = Math.hypot(nodes[j].x - nodes[i].x, nodes[j].z - nodes[i].z);
    const pieces = Math.max(1, Math.ceil(segLen / CLIP_PIECE_LEN));
    const subAt = (t: number, lateral: number, yDrop = 0): Vec3 => {
      const mx = frames[i].miter.x + (frames[j].miter.x - frames[i].miter.x) * t;
      const mz = frames[i].miter.z + (frames[j].miter.z - frames[i].miter.z) * t;
      return {
        x: nodes[i].x + (nodes[j].x - nodes[i].x) * t + mx * lateral,
        y: ya + (yb - ya) * t - yDrop,
        z: nodes[i].z + (nodes[j].z - nodes[i].z) * t + mz * lateral,
      };
    };
    for (const side of [1, -1]) {
      for (let k = 0; k < pieces; k++) {
        const t0 = k / pieces;
        const t1 = (k + 1) / pieces;
        const tm = (t0 + t1) * 0.5;
        const innerMid = subAt(tm, side * (half + 0.06), 0);
        const outerMid = subAt(tm, side * outer, drop);
        if (
          inOtherCarriageway(road, innerMid.x, innerMid.z, innerMid.y) ||
          inOtherCarriageway(road, outerMid.x, outerMid.z, outerMid.y)
        ) {
          continue;
        }
        const edgeA = subAt(t0, side * half, 0);
        const edgeB = subAt(t1, side * half, 0);
        const outerA = subAt(t0, side * outer, drop);
        const outerB = subAt(t1, side * outer, drop);
        if (side > 0) {
          shoulderBatch.addQuad(outerA, edgeA, edgeB, outerB, true);
        } else {
          shoulderBatch.addQuad(edgeA, outerA, outerB, edgeB, true);
        }

        // 外侧裙边，把地形与路面之间的高差收进去
        const bottomA: Vec3 = { x: outerA.x, y: outerA.y - skirtDepth, z: outerA.z };
        const bottomB: Vec3 = { x: outerB.x, y: outerB.y - skirtDepth, z: outerB.z };
        skirtBatch.addQuad(outerA, outerB, bottomB, bottomA, false);
      }
    }

    // 路缘外的草皮/土质护坡裙带（与物理 sampleDrivingSurface 的缓坡同步）：
    // 从路肩外缘平滑落到地形切槽，遮住老路基槽的 0.3m 落差，车轮上下路不再遇到垂直台阶。
    const isBridgeSeg =
      road.isBridge ||
      road.isTunnel ||
      (road.bridgeFrom ?? []).includes(i);
    if (!isBridgeSeg) {
      const apronPieces = Math.max(1, Math.ceil(segLen / 3));
      const sideVertices = 2; // 两段横向裙带近似 smoothstep 曲线
      for (const side of [1, -1]) {
        for (let k = 0; k < apronPieces; k++) {
          const t0 = k / apronPieces;
          const t1 = (k + 1) / apronPieces;
          const tm = (t0 + t1) * 0.5;
          const edgeAt = (t: number): number => ya + (yb - ya) * t - drop;
          const bedAt = (t: number): number =>
            nodes[i].y + (nodes[j].y - nodes[i].y) * t - ROAD_BED_DROP;
          const vertex = (t: number, u: number): Vec3 => {
            const p = subAt(t, side * (outer + ROAD_APRON_WIDTH * u), 0);
            p.y = edgeAt(t) + (bedAt(t) - edgeAt(t)) * softStep(u);
            return p;
          };
          for (let band = 0; band < sideVertices; band++) {
            const u0 = band / sideVertices;
            const u1 = (band + 1) / sideVertices;
            const um = (u0 + u1) * 0.5;
            const check = subAt(tm, side * (outer + ROAD_APRON_WIDTH * um), 0);
            check.y = edgeAt(tm) + (bedAt(tm) - edgeAt(tm)) * softStep(um);
            if (inOtherCarriageway(road, check.x, check.z, check.y, 0.35)) continue;
            const a0 = vertex(t0, u0);
            const a1 = vertex(t0, u1);
            const b1 = vertex(t1, u1);
            const b0 = vertex(t1, u0);
            if (side > 0) buffers.verge.addQuad(a0, a1, b1, b0, true);
            else buffers.verge.addQuad(a1, a0, b0, b1, true);
          }
        }
      }
    }

    // 标线
    if (style.hasEdgeLines) {
      const inset = style.kind === 'highway' ? 2.35 : style.kind === 'street' ? 0.46 : 0.38;
      const edgeOffset = Math.max(0.8, half - inset);
      addMarkingStrip(buffers.white, road, frames, i, j, edgeOffset, 0.15);
      addMarkingStrip(buffers.white, road, frames, i, j, -edgeOffset, 0.15);
    }
    if (style.centerStyle === 'solid') {
      const width = style.kind === 'mountain' ? 0.17 : 0.16;
      addMarkingStrip(buffers.yellow, road, frames, i, j, 0, width);
    } else if (style.centerStyle === 'dashed') {
      if (style.kind === 'street') {
        addDashedMarking(buffers.yellow, road, frames, i, j, 0, 0.16, 4, 7);
      } else {
        addDashedMarking(buffers.yellow, road, frames, i, j, 0, 0.16, 5, 8);
      }
    } else if (style.centerStyle === 'double') {
      const gap = Math.max(0.2, style.medianWidth * 0.14);
      addMarkingStrip(buffers.yellow, road, frames, i, j, gap, 0.14);
      addMarkingStrip(buffers.yellow, road, frames, i, j, -gap, 0.14);
    }
    if (style.kind === 'highway') {
      const travelInner = style.medianWidth * 0.5;
      const travelOuter = half - 2.35;
      const laneLine = (travelInner + travelOuter) * 0.5;
      addDashedMarking(buffers.white, road, frames, i, j, laneLine, 0.14, 6, 9);
      addDashedMarking(buffers.white, road, frames, i, j, -laneLine, 0.14, 6, 9);
    }
  }
  void target;
}

/**
 * 连续路带：每条路用同一组节点斜接（miter）帧生成路面、路肩、裙边与标线，
 * 取代原来按线段摆放的 BoxGeometry，路口/急弯不再叠出缺口或 z-fighting。
 */
export function buildRoadNetworkMeshes(materials: RoadMaterials): THREE.Group {
  const group = new THREE.Group();
  group.name = 'road-network-v2';
  const buffers: RoadBuffers = {
    asphalt: new QuadBatch(),
    dirt: new QuadBatch(),
    bridge: new QuadBatch(),
    sidewalk: new QuadBatch(),
    gravel: new QuadBatch(),
    concrete: new QuadBatch(),
    earthSkirt: new QuadBatch(),
    concreteSkirt: new QuadBatch(),
    verge: new QuadBatch(),
    yellow: new QuadBatch(),
    white: new QuadBatch(),
  };

  const allRoads = [...ROADS].sort((a, b) => {
    const rank = (r: RoadDefinition): number => {
      const style = getRoadStyle(r);
      if (style.kind === 'highway') return 0;
      if (style.kind === 'bridge') return 1;
      if (style.kind === 'tunnel') return 2;
      if (style.kind === 'street') return 3;
      if (style.kind === 'mountain') return 4;
      return 5;
    };
    return rank(a) - rank(b);
  });

  allRoads.forEach((road, index) => {
    buildOneRoad(road, index, buffers, group);
  });

  const add = (batch: QuadBatch, material: THREE.Material): void => {
    const mesh = batch.build(material, true);
    if (mesh) {
      mesh.castShadow = batch === buffers.concreteSkirt || batch === buffers.bridge;
      group.add(mesh);
    }
  };
  add(buffers.asphalt, materials.asphalt);
  add(buffers.dirt, materials.dirt);
  add(buffers.bridge, materials.bridge);
  add(buffers.gravel, materials.gravel);
  add(buffers.concrete, materials.concrete);
  add(buffers.sidewalk, materials.sidewalk);
  add(buffers.earthSkirt, materials.earthSkirt);
  add(buffers.concreteSkirt, materials.concreteSkirt);
  add(buffers.verge, materials.verge);
  add(buffers.yellow, materials.yellowLine);
  add(buffers.white, materials.whiteLine);
  return group;
}

export { getRoadTopOffset };

