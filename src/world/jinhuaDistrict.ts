import * as THREE from 'three';
import { ROADS, TUNNEL_CONFIG } from '../data/worldConfig';
import type { RoadDefinition } from '../types/game';
import { getTerrainHeight } from './terrain';
import {
  getRoadStyle,
  getRoadTopOffset,
  ROAD_SURFACE_LIFT,
} from './roadStyle';

import { JINHUA_BUILDINGS, type BuildingSpec } from './sites';

export interface StructureContext {
  scene: THREE.Scene;
  registerGlow: (material: THREE.MeshStandardMaterial, night: number, day?: number) => void;
  nightLights: { light: THREE.Light; base: number; night: number }[];
}

interface RoadPath {
  road: RoadDefinition;
  cum: number[];
  total: number;
}

interface PathSample {
  x: number;
  y: number;
  z: number;
  dirX: number;
  dirZ: number;
  top: number;
}

function makePath(road: RoadDefinition): RoadPath {
  const cum = [0];
  const count = road.closed ? road.nodes.length : road.nodes.length - 1;
  for (let i = 0; i < count; i++) {
    const a = road.nodes[i];
    const b = road.nodes[(i + 1) % road.nodes.length];
    cum.push(cum[i] + Math.hypot(b.x - a.x, b.z - a.z));
  }
  return { road, cum, total: cum[cum.length - 1] };
}

function samplePath(path: RoadPath, distance: number): PathSample {
  const { road, cum, total } = path;
  const d = Math.max(0, Math.min(total, distance));
  let seg = 0;
  while (seg < cum.length - 2 && cum[seg + 1] < d) seg++;
  const a = road.nodes[seg];
  const b = road.nodes[(seg + 1) % road.nodes.length];
  const segLen = cum[seg + 1] - cum[seg] || 1;
  const t = Math.max(0, Math.min(1, (d - cum[seg]) / segLen));
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const dl = Math.hypot(dx, dz) || 1;
  const style = getRoadStyle(road);
  const y = a.y + (b.y - a.y) * t;
  return {
    x: a.x + dx * t,
    y,
    z: a.z + dz * t,
    dirX: dx / dl,
    dirZ: dz / dl,
    top: y + getRoadTopOffset(road) - style.shoulderDrop,
  };
}

function samplePathT(path: RoadPath, t: number): PathSample {
  return samplePath(path, Math.max(0, Math.min(1, t)) * path.total);
}

function offsetSample(s: PathSample, lateral: number): { x: number; z: number } {
  return { x: s.x - s.dirZ * lateral, z: s.z + s.dirX * lateral };
}

function getRoad(id: string): RoadDefinition {
  const road = ROADS.find((item) => item.id === id);
  if (!road) throw new Error(`road not found: ${id}`);
  return road;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class InstanceBatch {
  public readonly items: { matrix: THREE.Matrix4; color?: THREE.Color }[] = [];

  public add(
    x: number,
    y: number,
    z: number,
    rotY: number,
    sx: number,
    sy: number,
    sz: number,
    color?: number | THREE.Color,
  ): void {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    this.addQuaternion(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz), color);
  }

  public addQuaternion(
    position: THREE.Vector3,
    quaternion: THREE.Quaternion,
    scale: THREE.Vector3,
    color?: number | THREE.Color,
  ): void {
    const m = new THREE.Matrix4().compose(position, quaternion, scale);
    const c = color === undefined ? undefined : color instanceof THREE.Color ? color : new THREE.Color(color);
    this.items.push({ matrix: m, color: c });
  }

  public addBeam(
    a: THREE.Vector3,
    b: THREE.Vector3,
    thicknessX: number,
    thicknessY: number,
    color?: number | THREE.Color,
  ): void {
    const dir = new THREE.Vector3().subVectors(b, a);
    const len = dir.length();
    if (len < 0.05) return;
    dir.multiplyScalar(1 / len);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    this.addQuaternion(mid, q, new THREE.Vector3(thicknessX, thicknessY, len), color);
  }

  public build(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    castShadow = true,
    receiveShadow = true,
  ): THREE.InstancedMesh | null {
    if (this.items.length === 0) return null;
    const mesh = new THREE.InstancedMesh(geometry, material, this.items.length);
    this.items.forEach((item, i) => {
      mesh.setMatrixAt(i, item.matrix);
      if (item.color) mesh.setColorAt(i, item.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = false;
    return mesh;
  }
}

interface BoardStyle {
  bg: string;
  fg: string;
  border: string;
  sub?: string;
  sans?: boolean;
}

function createBoardTexture(title: string, sub: string, style: BoardStyle): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 768;
  canvas.height = 240;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = style.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = style.border;
  ctx.lineWidth = 8;
  ctx.strokeRect(11, 11, canvas.width - 22, canvas.height - 22);
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const family = style.sans
    ? '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif'
    : '"STKaiti", "KaiTi", "Noto Serif SC", "Microsoft YaHei", serif';
  const titleLen = Math.max(1, [...title].length);
  const fontSize = sub ? Math.min(104, Math.floor(640 / Math.max(2.2, titleLen * 1.08))) : 106;
  ctx.font = `700 ${fontSize}px ${family}`;
  ctx.fillStyle = style.fg;
  ctx.fillText(title, canvas.width / 2, sub ? 94 : 118);
  if (sub) {
    ctx.font = `500 30px ${family}`;
    ctx.fillStyle = style.sub ?? 'rgba(246,242,230,0.82)';
    ctx.fillText(sub, canvas.width / 2, 186);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function addBoardMesh(
  ctx: StructureContext,
  title: string,
  sub: string,
  x: number,
  y: number,
  z: number,
  rotY: number,
  width: number,
  style: BoardStyle,
  nightGlow = 0.34,
): THREE.Mesh {
  const map = createBoardTexture(title, sub, style);
  const material = new THREE.MeshStandardMaterial({
    map,
    roughness: 0.68,
    metalness: 0.02,
    emissive: new THREE.Color(0xffffff),
    emissiveMap: map,
    emissiveIntensity: 0.16,
    side: THREE.FrontSide,
  });
  ctx.registerGlow(material, nightGlow, 0.16);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, width * (240 / 768)), material);
  mesh.position.set(x, y, z);
  mesh.rotation.y = rotY;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  ctx.scene.add(mesh);
  return mesh;
}

function createChevronTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#e2b33a';
  ctx.fillRect(0, 0, 256, 160);
  ctx.strokeStyle = '#1b1c19';
  ctx.lineWidth = 14;
  ctx.strokeRect(8, 8, 240, 144);
  ctx.lineWidth = 16;
  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    const x = 48 + i * 52;
    ctx.moveTo(x + 26, 28);
    ctx.lineTo(x - 6, 80);
    ctx.lineTo(x + 26, 132);
  }
  ctx.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createGlassMaterials(): {
  warm: THREE.MeshStandardMaterial;
  cool: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
} {
  return {
    warm: new THREE.MeshStandardMaterial({
      color: 0x3a2c1c,
      roughness: 0.34,
      metalness: 0.08,
      emissive: 0xffb15a,
      emissiveIntensity: 0.16,
    }),
    cool: new THREE.MeshStandardMaterial({
      color: 0x1d3037,
      roughness: 0.3,
      metalness: 0.12,
      emissive: 0x82d8ec,
      emissiveIntensity: 0.12,
    }),
    dark: new THREE.MeshStandardMaterial({
      color: 0x243743,
      roughness: 0.22,
      metalness: 0.28,
    }),
  };
}

const SIGN_BLUE: BoardStyle = { bg: '#1f4d70', fg: '#f5f1e6', border: '#f5f1e6', sub: 'rgba(245,241,230,0.8)' };
const SIGN_GREEN: BoardStyle = { bg: '#126443', fg: '#f6f1df', border: '#e9e3ce', sub: 'rgba(246,241,223,0.82)' };
const SIGN_DARK: BoardStyle = { bg: '#1d2426', fg: '#f0d190', border: '#b99a60', sub: 'rgba(240,209,144,0.78)' };

const CITY_INTERSECTIONS = [
  { x: 68, z: 174, nsW: 9.4, ewW: 9.2, title: '李渔路', sub: '双龙街 · 婺州古城' },
  { x: 150, z: 174, nsW: 9.2, ewW: 9.2, title: '李渔路', sub: '东市街' },
  { x: 68, z: 245, nsW: 9.4, ewW: 16, title: '双龙街', sub: '1932 铁笛驿道' },
  { x: 150, z: 245, nsW: 9.2, ewW: 16, title: '东市街', sub: '梦华御风大道' },
  { x: 68, z: 315, nsW: 9.4, ewW: 12, title: '海棠路', sub: '双龙街' },
  { x: 150, z: 315, nsW: 9.2, ewW: 12, title: '海棠路', sub: '东市街' },
  { x: -120, z: -62, nsW: 9.2, ewW: 9.2, title: '人民路', sub: '八一北街' },
  { x: 68, z: -62, nsW: 9.4, ewW: 9.2, title: '人民路', sub: '双龙街' },
];

function isNearIntersection(x: number, z: number, radius: number): boolean {
  for (const item of CITY_INTERSECTIONS) {
    if (Math.hypot(x - item.x, z - item.z) < radius) return true;
  }
  return false;
}

/** 某点是否落在别的道路走廊内（用于让护栏和路灯在路口前停下，不要横穿路口）。 */
function nearOtherRoad(roadId: string | null, x: number, z: number, margin: number): boolean {
  for (const road of ROADS) {
    if (road.id === roadId) continue;
    const needle = getRoadStyle(road).shoulderWidth + road.width * 0.5 + margin;
    const needleSq = needle * needle;
    const count = road.closed ? road.nodes.length : road.nodes.length - 1;
    for (let i = 0; i < count; i++) {
      const a = road.nodes[i];
      const b = road.nodes[(i + 1) % road.nodes.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1e-4) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / lenSq));
      const px = a.x + dx * t;
      const pz = a.z + dz * t;
      const ddx = x - px;
      const ddz = z - pz;
      if (ddx * ddx + ddz * ddz < needleSq) return true;
    }
  }
  return false;
}

function buildCityBuildings(ctx: StructureContext): void {
  const rng = mulberry32(0x51a7c0de);
  const bodyBatch = new InstanceBatch();
  const slabBatch = new InstanceBatch();
  const bandBatch = new InstanceBatch();
  const pyramidRoofBatch = new InstanceBatch();
  const roofBoxBatch = new InstanceBatch();
  const warmBatch = new InstanceBatch();
  const coolBatch = new InstanceBatch();
  const darkBatch = new InstanceBatch();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const pyramidGeo = new THREE.ConeGeometry(1, 1, 4);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.02 });
  const roofSlabMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72, metalness: 0.08 });
  const roofTileMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.02 });
  const glass = createGlassMaterials();
  ctx.registerGlow(glass.warm, 1.55, 0.3);
  ctx.registerGlow(glass.cool, 1.3, 0.22);

  const addWindow = (
    x: number,
    y: number,
    z: number,
    rotY: number,
    width: number,
    height: number,
    warmBias = 0,
  ): void => {
    const roll = rng();
    const warmLimit = 0.22 + warmBias;
    const coolLimit = warmLimit + 0.12;
    const batch = roll < warmLimit ? warmBatch : roll < coolLimit ? coolBatch : darkBatch;
    batch.add(x, y, z, rotY, width, height, 1);
  };

  const addModernWindows = (spec: BuildingSpec, base: number): void => {
    const rows = Math.max(2, Math.floor((spec.h - 2.6) / 3.2));
    const rowStep = 3.2;
    const addFace = (
      faceWidth: number,
      fx: number,
      fz: number,
      rotY: number,
      axis: 'x' | 'z',
    ): void => {
      const cols = Math.max(2, Math.floor(faceWidth / 2.95));
      const span = faceWidth - 2.1;
      for (let row = 0; row < rows; row++) {
        const y = base + 3.35 + row * rowStep;
        if (y > base + spec.h - 0.9) continue;
        for (let col = 0; col < cols; col++) {
          const u = cols === 1 ? 0 : (col / (cols - 1) - 0.5) * span;
          const winW = Math.min(1.02, (span / Math.max(1, cols)) * 0.52);
          if (axis === 'x') addWindow(fx + u, y, fz, rotY, winW, 1.22);
          else addWindow(fx, y, fz + u, rotY, winW, 1.22);
        }
      }
    };
    const halfW = spec.w / 2 + 0.025;
    const halfD = spec.d / 2 + 0.025;
    addFace(spec.w, spec.x, spec.z + halfD, 0, 'x');
    addFace(spec.w, spec.x, spec.z - halfD, Math.PI, 'x');
    addFace(spec.d, spec.x + halfW, spec.z, Math.PI / 2, 'z');
    addFace(spec.d, spec.x - halfW, spec.z, -Math.PI / 2, 'z');
  };

  const addShopWindows = (spec: BuildingSpec, base: number): void => {
    const facing = spec.facing ?? 'south';
    const vertical = facing === 'north' || facing === 'south';
    const faceWidth = vertical ? spec.w : spec.d;
    const cols = Math.max(2, Math.floor(faceWidth / 2.65));
    const span = faceWidth - 2.2;
    const rows = spec.h > 7.2 ? 2 : 1;
    for (let row = 0; row < rows; row++) {
      const y = base + (row === 0 ? 2.05 : 4.95);
      if (y > base + spec.h - 1.2) continue;
      for (let col = 0; col < cols; col++) {
        const u = cols === 1 ? 0 : (col / (cols - 1) - 0.5) * span;
        const winW = 1.12;
        if (facing === 'south') addWindow(spec.x + u, y, spec.z + spec.d / 2 + 0.025, 0, winW, 1.45, 0.2);
        else if (facing === 'north') addWindow(spec.x - u, y, spec.z - spec.d / 2 - 0.025, Math.PI, winW, 1.45, 0.2);
        else if (facing === 'east') addWindow(spec.x + spec.w / 2 + 0.025, y, spec.z - u, Math.PI / 2, winW, 1.45, 0.2);
        else addWindow(spec.x - spec.w / 2 - 0.025, y, spec.z + u, -Math.PI / 2, winW, 1.45, 0.2);
      }
    }
  };

  for (const spec of JINHUA_BUILDINGS) {
    const base = getTerrainHeight(spec.x, spec.z);
    if (spec.style === 'modern') {
      bodyBatch.add(spec.x, base + spec.h / 2 - 0.1, spec.z, 0, spec.w, spec.h + 0.4, spec.d, spec.color);
      const roofTone = rng() < 0.35 ? 0x556168 : rng() < 0.5 ? 0x4a4a47 : 0x3e464b;
      slabBatch.add(spec.x, base + spec.h + 0.24, spec.z, 0, spec.w + 0.9, 0.46, spec.d + 0.9, roofTone);
      // 每层楼一道浅色腰线，打散大块墙面
      const bandTone = new THREE.Color(spec.color).lerp(new THREE.Color(0xf5f1e8), 0.38).getHex();
      const floors = Math.max(1, Math.floor((spec.h - 2.2) / 3.2));
      for (let floor = 0; floor < floors; floor++) {
        const bandY = base + 2.05 + floor * 3.2;
        if (bandY > base + spec.h - 1.2) break;
        bandBatch.add(spec.x, bandY, spec.z, 0, spec.w + 0.16, 0.17, spec.d + 0.16, bandTone);
      }
      if (rng() < 0.55) {
        const rw = 2.2 + rng() * 2.2;
        const rd = 1.8 + rng() * 1.8;
        roofBoxBatch.add(
          spec.x + (rng() - 0.5) * spec.w * 0.35,
          base + spec.h + 0.75,
          spec.z + (rng() - 0.5) * spec.d * 0.35,
          0,
          rw,
          1.2,
          rd,
          rng() < 0.4 ? 0x6d7779 : 0x4d5557,
        );
      }
      addModernWindows(spec, base);
    } else {
      bodyBatch.add(spec.x, base + spec.h / 2 - 0.1, spec.z, 0, spec.w, spec.h + 0.3, spec.d, spec.color);
      const roofH = spec.roofH ?? 2.5;
      pyramidRoofBatch.add(
        spec.x,
        base + spec.h + roofH / 2,
        spec.z,
        Math.PI / 4,
        spec.w * 0.78,
        roofH,
        spec.d * 0.78,
        rng() < 0.5 ? 0x333b42 : 0x3f454a,
      );
      addShopWindows(spec, base);
    }
  }

  const addMesh = (
    batch: InstanceBatch,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    cast = true,
    receive = true,
  ): void => {
    const mesh = batch.build(geo, mat, cast, receive);
    if (mesh) ctx.scene.add(mesh);
  };
  addMesh(bodyBatch, boxGeo, wallMat, true, true);
  addMesh(slabBatch, boxGeo, roofSlabMat, true, true);
  addMesh(bandBatch, boxGeo, roofSlabMat, true, true);
  addMesh(roofBoxBatch, boxGeo, roofSlabMat, true, true);
  addMesh(pyramidRoofBatch, pyramidGeo, roofTileMat, true, true);
  // 窗面不投射/接收阴影，避免贴在墙上的自阴影噪点。
  addMesh(warmBatch, planeGeo, glass.warm, false, false);
  addMesh(coolBatch, planeGeo, glass.cool, false, false);
  addMesh(darkBatch, planeGeo, glass.dark, false, false);
}

function buildCityCrossings(ctx: StructureContext): void {
  const whitePositions: number[] = [];
  const whiteIndices: number[] = [];
  const y = 0.2 + ROAD_SURFACE_LIFT + 0.035;

  const addRect = (x0: number, z0: number, x1: number, z1: number): void => {
    const base = whitePositions.length / 3;
    whitePositions.push(
      x0, y, z0,
      x1, y, z0,
      x1, y, z1,
      x0, y, z1,
    );
    whiteIndices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };

  for (const item of CITY_INTERSECTIONS) {
    const clearNS = item.nsW / 2 + 1.6;
    const clearEW = item.ewW / 2 + 1.6;
    // 南北路上、路口南北两侧的斑马线（条纹沿行车方向）
    for (const dir of [-1, 1]) {
      const zc = item.z + dir * (clearEW + 2.25);
      const halfSpan = item.nsW / 2 - 0.25;
      const step = 0.98;
      const count = Math.floor((halfSpan * 2) / step);
      const start = item.x - ((count - 1) * step) / 2;
      for (let i = 0; i < count; i++) {
        const cx = start + i * step;
        addRect(cx - 0.22, zc - 1.3, cx + 0.22, zc + 1.3);
      }
    }
    // 东西路上、路口东西两侧的斑马线
    for (const dir of [-1, 1]) {
      const xc = item.x + dir * (clearNS + 2.25);
      const halfSpan = item.ewW / 2 - 0.25;
      const step = 0.98;
      const count = Math.floor((halfSpan * 2) / step);
      const start = item.z - ((count - 1) * step) / 2;
      for (let i = 0; i < count; i++) {
        const cz = start + i * step;
        addRect(xc - 1.3, cz - 0.22, xc + 1.3, cz + 0.22);
      }
    }
    // 路名牌：放在东南角人行道上，面向路口
    const sx = item.x + item.nsW / 2 + 0.95;
    const sz = item.z + item.ewW / 2 + 0.95;
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3e4649, roughness: 0.55, metalness: 0.4 });
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 2.9, 6), postMat);
    post.position.set(sx, 0.2 + 1.45, sz);
    post.castShadow = true;
    ctx.scene.add(post);
    addBoardMesh(ctx, item.title, item.sub, sx, 0.2 + 2.72, sz, -3 * Math.PI / 4, 2.7, SIGN_BLUE, 0.26);
  }

  if (whitePositions.length > 0) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(whitePositions, 3));
    geo.setIndex(whiteIndices);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      color: 0xe9e5d7,
      roughness: 0.74,
      metalness: 0,
      emissive: 0x1a1915,
      emissiveIntensity: 0.2,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    ctx.scene.add(mesh);
  }
}

interface LampField {
  pole: InstanceBatch;
  arm: InstanceBatch;
  bulb: InstanceBatch;
}

function addLamp(
  lamps: LampField,
  x: number,
  baseY: number,
  z: number,
  height: number,
  armDirX: number,
  armDirZ: number,
  armLen: number,
): void {
  lamps.pole.add(x, baseY + height / 2, z, 0, 1, height, 1);
  const armRot = Math.atan2(-armDirZ, armDirX);
  lamps.arm.add(
    x + armDirX * armLen * 0.5,
    baseY + height - 0.12,
    z + armDirZ * armLen * 0.5,
    armRot,
    armLen,
    0.1,
    0.12,
  );
  lamps.bulb.add(x + armDirX * armLen * 0.9, baseY + height - 0.32, z + armDirZ * armLen * 0.9, 0, 1, 0.8, 1);
}

function buildStreetLampsAndSigns(
  ctx: StructureContext,
  lamps: LampField,
  railBeams: InstanceBatch,
  railPosts: InstanceBatch,
): void {
  const streetIds = [
    'city_ring',
    'railway_drag',
    'east_palace_loop',
    'shuanglong_north',
    'shuanglong_south',
    'bayi_north',
    'renmin_road',
    'liyu_road',
    'dongshi_street',
    'haitang_road',
    'g60_danxia_ramp',
  ];
  for (const id of streetIds) {
    const road = getRoad(id);
    const path = makePath(road);
    const style = getRoadStyle(road);
    const half = road.width / 2;
    const spacing = 29;
    let index = 0;
    for (let dist = 14; dist < path.total - 8; dist += spacing, index++) {
      const sample = samplePath(path, dist);
      if (sample.y > 4.2) continue;
      if (isNearIntersection(sample.x, sample.z, 9.5)) continue;
      const side = index % 2 === 0 ? 1 : -1;
      const lateral = side * (half + style.shoulderWidth * 0.66);
      const p = offsetSample(sample, lateral);
      if (isNearIntersection(p.x, p.z, 12.5)) continue;
      if (nearOtherRoad(id, p.x, p.z, 2.4)) continue;
      const baseY = sample.top - style.shoulderDrop * 0.3;
      const armDirX = -side * -sample.dirZ;
      const armDirZ = -side * sample.dirX;
      addLamp(lamps, p.x, baseY, p.z, 5.4, armDirX, armDirZ, 0.95);
    }
  }

  // 高速路灯（两侧）、护栏、轮廓标
  const highway = getRoad('g60_south_ring');
  const gPath = makePath(highway);
  const gStyle = getRoadStyle(highway);
  const gHalf = highway.width / 2;
  for (let dist = 32, index = 0; dist < gPath.total - 30; dist += 78, index++) {
    const s = samplePath(gPath, dist);
    for (const side of [-1, 1]) {
      const lateral = side * (gHalf + gStyle.shoulderWidth - 0.12);
      const p = offsetSample(s, lateral);
      addLamp(
        lamps,
        p.x,
        s.top,
        p.z,
        9.2,
        -side * -s.dirZ,
        -side * s.dirX,
        2.2,
      );
    }
    void index;
  }

  // 山区与高速的连续护栏 + 立柱
  for (const id of ['g60_south_ring', 'mountain_climb', 'beishan_serpentine']) {
    const road = getRoad(id);
    const style = getRoadStyle(road);
    if (!style.guardrail) continue;
    const half = road.width / 2;
    const offset = half + style.shoulderWidth + 0.16;
    const topOff = getRoadTopOffset(road);
    const count = road.nodes.length - 1;
    for (let i = 0; i < count; i++) {
      const a = road.nodes[i];
      const b = road.nodes[i + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      const nx = -dz / len;
      const nz = dx / len;
      for (const side of [-1, 1]) {
        const ax = a.x + nx * offset * side;
        const az = a.z + nz * offset * side;
        const bx = b.x + nx * offset * side;
        const bz = b.z + nz * offset * side;
        const ay = a.y + topOff - style.shoulderDrop;
        const by = b.y + topOff - style.shoulderDrop;
        const mx = (ax + bx) * 0.5;
        const mz = (az + bz) * 0.5;
        // 路口、桥梁和隧道口前后把护栏收住，避免护栏横穿相交道路。
        if (nearOtherRoad(id, ax, az, 4.2) || nearOtherRoad(id, bx, bz, 4.2)) continue;
        if (nearOtherRoad(id, mx, mz, 1.0)) continue;
        railBeams.addBeam(
          new THREE.Vector3(ax, ay + 0.6, az),
          new THREE.Vector3(bx, by + 0.6, bz),
          0.13,
          0.32,
        );
        const posts = Math.max(1, Math.round(len / 4.2));
        for (let k = 0; k <= posts; k++) {
          const t = k / posts;
          railPosts.add(
            ax + (bx - ax) * t,
            ay + (by - ay) * t + 0.36,
            az + (bz - az) * t,
            0,
            0.14,
            0.76,
            0.14,
          );
        }
      }
    }
  }

  // 乡村土路白色轮廓标（红顶）
  const delineatorPosts = new InstanceBatch();
  const delineatorCaps = new InstanceBatch();
  for (const road of ROADS) {
    const style = getRoadStyle(road);
    if (style.bollardSpacing <= 0) continue;
    const path = makePath(road);
    const half = road.width / 2;
    const offset = half + style.shoulderWidth + 0.22;
    let index = 0;
    for (let dist = 10; dist < path.total - 6; dist += style.bollardSpacing, index++) {
      const s = samplePath(path, dist);
      for (const side of [-1, 1]) {
        if ((index + (side > 0 ? 0 : 1)) % 2 === 0) continue;
        const p = offsetSample(s, side * offset);
        if (nearOtherRoad(road.id, p.x, p.z, 0.6)) continue;
        const base = getTerrainHeight(p.x, p.z);
        delineatorPosts.add(p.x, base + 0.44, p.z, 0, 0.16, 0.88, 0.16);
        delineatorCaps.add(p.x, base + 0.8, p.z, 0, 0.2, 0.16, 0.2);
      }
    }
  }
  if (delineatorPosts.items.length > 0) {
    const postMat = new THREE.MeshStandardMaterial({ color: 0xeee9db, roughness: 0.7 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xc63c2f, roughness: 0.6, emissive: 0x40100a, emissiveIntensity: 0.25 });
    ctx.registerGlow(capMat, 0.5, 0.25);
    const postMesh = delineatorPosts.build(new THREE.BoxGeometry(1, 1, 1), postMat, true, true);
    const capMesh = delineatorCaps.build(new THREE.BoxGeometry(1, 1, 1), capMat, true, true);
    if (postMesh) ctx.scene.add(postMesh);
    if (capMesh) ctx.scene.add(capMesh);
  }

  // 急弯警示牌（北山发卡盘道）
  const hairpin = getRoad('beishan_serpentine');
  const chevronMat = new THREE.MeshStandardMaterial({
    map: createChevronTexture(),
    roughness: 0.65,
    metalness: 0.02,
    emissive: 0x2a2008,
    emissiveIntensity: 0.22,
    side: THREE.DoubleSide,
  });
  ctx.registerGlow(chevronMat, 0.32, 0.22);
  const boardGeo = new THREE.PlaneGeometry(1.15, 0.72);
  const chevronNodes = [3, 6, 8, 10, 12, 14, 16, 18, 20];
  for (const nodeIndex of chevronNodes) {
    if (nodeIndex >= hairpin.nodes.length - 1) continue;
    const node = hairpin.nodes[nodeIndex];
    const next = hairpin.nodes[nodeIndex + 1];
    const prev = hairpin.nodes[nodeIndex - 1];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const dl = Math.hypot(dx, dz) || 1;
    const dirX = dx / dl;
    const dirZ = dz / dl;
    const style = getRoadStyle(hairpin);
    const half = hairpin.width / 2 + style.shoulderWidth;
    const topY = node.y + getRoadTopOffset(hairpin) - style.shoulderDrop;
    for (const side of [-1, 1]) {
      const bx = node.x - dirZ * side * (half + 0.55);
      const bz = node.z + dirX * side * (half + 0.55);
      const postMat = new THREE.MeshStandardMaterial({ color: 0x3d3f3e, roughness: 0.6, metalness: 0.3 });
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.65, 5), postMat);
      post.position.set(bx, topY + 0.82, bz);
      post.castShadow = true;
      ctx.scene.add(post);
      const board = new THREE.Mesh(boardGeo, chevronMat);
      board.position.set(bx, topY + 1.5, bz);
      board.rotation.y = Math.atan2(-dirX, -dirZ);
      ctx.scene.add(board);
    }
  }
}

function buildHighwayFurniture(ctx: StructureContext): void {
  const road = getRoad('g60_south_ring');
  const path = makePath(road);
  const style = getRoadStyle(road);
  const half = road.width / 2;
  const shoulder = style.shoulderWidth;
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x53635a, roughness: 0.55, metalness: 0.45 });

  const addGantry = (t: number, title: string, sub: string): void => {
    const s = samplePathT(path, t);
    const top = s.y + getRoadTopOffset(road);
    const postOff = half + shoulder + 1.0;
    const postGeo = new THREE.BoxGeometry(0.34, 8.2, 0.34);
    for (const side of [-1, 1]) {
      const p = offsetSample(s, side * postOff);
      const post = new THREE.Mesh(postGeo, steelMat);
      post.position.set(p.x, top + 3.9, p.z);
      post.castShadow = true;
      ctx.scene.add(post);
    }
    const l = offsetSample(s, -postOff);
    const r = offsetSample(s, postOff);
    const beamA = new THREE.Vector3(l.x, top + 7.75, l.z);
    const beamB = new THREE.Vector3(r.x, top + 7.75, r.z);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.44, 1), steelMat);
    const dir = new THREE.Vector3().subVectors(beamB, beamA);
    beam.scale.z = dir.length();
    beam.position.copy(beamA).add(beamB).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir.normalize());
    beam.castShadow = true;
    ctx.scene.add(beam);

    addBoardMesh(ctx, title, sub, s.x, top + 6.1, s.z, Math.atan2(-s.dirX, -s.dirZ), 11.6, SIGN_GREEN, 0.44);
    addBoardMesh(
      ctx,
      title,
      sub,
      s.x + s.dirX * 0.08,
      top + 6.1,
      s.z + s.dirZ * 0.08,
      Math.atan2(s.dirX, s.dirZ),
      11.6,
      SIGN_GREEN,
      0.44,
    );
  };

  addGantry(0.13, 'G60 沪昆高速', '义乌 · 横店 · 东阳');
  addGantry(0.41, '金华南 · 婺城', 'G60 沪昆高速 · 西行');
  addGantry(0.64, '兰溪 · 婺城', 'G60 沪昆高速 · 金华方向');
  addGantry(0.94, '金华 · 兰溪', 'G60 沪昆高速 · 出口');

  // 婺南收费站：跨路雨棚 + 车道灯 + 站名牌
  {
    const s = samplePathT(path, 0.84);
    const top = s.y + getRoadTopOffset(road);
    const lateral = half + shoulder + 0.8;
    const left = { x: -s.dirZ, z: s.dirX };
    const makePillar = (lat: number, along: number): void => {
      const p = new THREE.Vector3(
        s.x + left.x * lat + s.dirX * along,
        top + 3.3,
        s.z + left.z * lat + s.dirZ * along,
      );
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.55, 6.8, 0.55), steelMat);
      post.position.copy(p);
      post.castShadow = true;
      ctx.scene.add(post);
    };
    for (const side of [-1, 1]) {
      for (const along of [-4.4, 4.4]) makePillar(side * lateral, along);
    }
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xdcd7c8, roughness: 0.62, metalness: 0.12 });
    const trimMat = new THREE.MeshStandardMaterial({
      color: 0x2f8c9a,
      roughness: 0.45,
      metalness: 0.2,
      emissive: 0x0d3b42,
      emissiveIntensity: 0.35,
    });
    ctx.registerGlow(trimMat, 0.85, 0.35);
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(lateral * 2 + 2.6, 0.62, 9.6), canopyMat);
    const yaw = Math.atan2(s.dirX, s.dirZ);
    canopy.position.set(s.x, top + 7.0, s.z);
    canopy.rotation.y = yaw;
    canopy.castShadow = true;
    ctx.scene.add(canopy);
    for (const edge of [-1, 1]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.16, 9.8), trimMat);
      trim.position.set(
        s.x + left.x * edge * (lateral + 1.28),
        top + 6.98,
        s.z + left.z * edge * (lateral + 1.28),
      );
      trim.rotation.y = yaw;
      ctx.scene.add(trim);
    }
    // 车道指示灯
    const signalMat = new THREE.MeshStandardMaterial({
      color: 0x62e6a1,
      roughness: 0.3,
      emissive: 0x44e08c,
      emissiveIntensity: 0.7,
    });
    ctx.registerGlow(signalMat, 2.2, 0.7);
    for (const lat of [-7.4, -2.6, 2.6, 7.4]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.28), signalMat);
      box.position.set(s.x + left.x * lat, top + 6.35, s.z + left.z * lat);
      box.rotation.y = Math.atan2(s.dirX, s.dirZ);
      ctx.scene.add(box);
    }
    addBoardMesh(ctx, '婺南收费站', 'G60 沪昆高速 · 金华', s.x, top + 8.25, s.z, Math.atan2(-s.dirX, -s.dirZ), 8.2, SIGN_GREEN, 0.48);
    addBoardMesh(
      ctx,
      '婺南收费站',
      'G60 沪昆高速 · 金华',
      s.x + s.dirX * 0.08,
      top + 8.25,
      s.z + s.dirZ * 0.08,
      Math.atan2(s.dirX, s.dirZ),
      8.2,
      SIGN_GREEN,
      0.48,
    );
  }
}

function buildShuanglongBridge(ctx: StructureContext, lamps: LampField): void {
  const road = getRoad('shuanglong_bridge');
  const style = getRoadStyle(road);
  const topOff = getRoadTopOffset(road);
  const half = road.width / 2;
  const shoulder = style.shoulderWidth;
  const nodes = [...road.nodes].sort((a, b) => a.z - b.z);
  const deckYAt = (z: number): number => {
    for (let i = 0; i < nodes.length - 1; i++) {
      const a = nodes[i];
      const b = nodes[i + 1];
      if (z >= a.z && z <= b.z) {
        const t = (z - a.z) / Math.max(0.001, b.z - a.z);
        return a.y + (b.y - a.y) * t;
      }
    }
    return z <= nodes[0].z ? nodes[0].y : nodes[nodes.length - 1].y;
  };

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc9c6ba, roughness: 0.78, metalness: 0.03 });
  const pierBatch = new InstanceBatch();
  const pierZ = [12, 55, 98];
  for (const z of pierZ) {
    const deckY = deckYAt(z);
    const riverBed = -4.2;
    const colHeight = deckY - 0.75 - riverBed;
    for (const side of [-4.5, 4.5]) {
      pierBatch.add(68 + side, riverBed + colHeight / 2, z, 0, 1.55, colHeight, 2.7);
    }
    pierBatch.add(68, deckY - 0.45, z, 0, 15.6, 0.9, 2.5);
  }
  const pierMesh = pierBatch.build(boxGeo, concreteMat, true, true);
  if (pierMesh) ctx.scene.add(pierMesh);

  // 白色系杆拱：两条低矮的拱肋与吊杆
  const archMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.62, metalness: 0.08 });
  const archGeo = new THREE.TorusGeometry(76, 0.88, 8, 42, Math.PI);
  for (const side of [-7.65, 7.65]) {
    const arch = new THREE.Mesh(archGeo, archMat);
    arch.rotation.y = Math.PI / 2;
    arch.position.set(68 + side, 0.2, 55);
    arch.scale.set(1, 0.135, 1);
    arch.castShadow = true;
    ctx.scene.add(arch);
  }
  const rodMat = new THREE.MeshStandardMaterial({ color: 0xaeb5b4, roughness: 0.42, metalness: 0.55 });
  const rodGeo = new THREE.CylinderGeometry(0.07, 0.07, 1, 6);
  const rodBatch = new InstanceBatch();
  for (const z of [-6, 10, 26, 42, 58, 74, 90, 106, 122]) {
    const deckY = deckYAt(z);
    const archY = 0.2 + Math.sqrt(Math.max(0, 76 * 76 - (z - 55) * (z - 55))) * 0.135;
    const rodTop = archY - 0.25;
    const rodBottom = deckY + 0.15;
    if (rodTop < rodBottom + 0.4) continue;
    for (const side of [-7.65, 7.65]) {
      rodBatch.add(68 + side, (rodTop + rodBottom) / 2, z, 0, 1, rodTop - rodBottom, 1);
    }
  }
  const rodMesh = rodBatch.build(rodGeo, rodMat, false, false);
  if (rodMesh) ctx.scene.add(rodMesh);

  // 桥面栏杆（白色），沿桥面节点连续折线
  const railMat = new THREE.MeshStandardMaterial({ color: 0xece7da, roughness: 0.55, metalness: 0.1 });
  const railBatch = new InstanceBatch();
  const railPostBatch = new InstanceBatch();
  const railOffset = half + shoulder + 0.08;
  for (let i = 0; i < road.nodes.length - 1; i++) {
    const a = road.nodes[i];
    const b = road.nodes[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.3) continue;
    for (const side of [-1, 1]) {
      const xa = a.x + side * railOffset;
      const xb = b.x + side * railOffset;
      const ya = a.y + topOff - style.shoulderDrop;
      const yb = b.y + topOff - style.shoulderDrop;
      for (const h of [0.52, 1.02]) {
        railBatch.addBeam(
          new THREE.Vector3(xa, ya + h, a.z),
          new THREE.Vector3(xb, yb + h, b.z),
          0.12,
          0.15,
        );
      }
      const posts = Math.max(1, Math.round(len / 4));
      for (let k = 0; k <= posts; k++) {
        const t = k / posts;
        railPostBatch.add(
          xa + (xb - xa) * t,
          ya + (yb - ya) * t + 0.62,
          a.z + (b.z - a.z) * t,
          0,
          0.17,
          1.12,
          0.17,
        );
      }
    }
  }
  const railMesh = railBatch.build(boxGeo, railMat, false, true);
  const railPostMesh = railPostBatch.build(boxGeo, railMat, true, true);
  if (railMesh) ctx.scene.add(railMesh);
  if (railPostMesh) ctx.scene.add(railPostMesh);

  // 桥面灯：双龙桥自己的两排暖灯
  const lampOff = half + shoulder * 0.35;
  for (const z of [-12, 12, 36, 60, 84, 112]) {
    const deckTop = deckYAt(z) + topOff - style.shoulderDrop * 0.4;
    for (const side of [-1, 1]) {
      addLamp(lamps, 68 + side * lampOff, deckTop, z, 4.2, -side, 0, 0.72);
    }
  }

  // 桥名牌（南端桥头）
  const signBase = getTerrainHeight(79.5, 141);
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3c3f3e, roughness: 0.6, metalness: 0.2 });
  for (const postX of [77.8, 81.2]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.1, 6), postMat);
    post.position.set(postX, signBase + 1.55, 141);
    post.castShadow = true;
    ctx.scene.add(post);
  }
  addBoardMesh(ctx, '双龙桥', '婺江新虹 · 双龙街', 79.5, signBase + 3.15, 141.05, 0, 3.4, SIGN_DARK, 0.4);
}

function buildDragonTunnelPortals(ctx: StructureContext): void {
  const { centerX, startZ, endZ, floorStartY, floorEndY } = TUNNEL_CONFIG;
  const innerHalf = 7.45;
  const spring = 4.15;
  const rise = 5.0;
  const outerHalf = 10.9;
  const outerHeight = 12.9;
  const depth = 2.4;

  const shape = new THREE.Shape();
  shape.moveTo(-outerHalf, -1.4);
  shape.lineTo(outerHalf, -1.4);
  shape.lineTo(outerHalf, outerHeight);
  shape.lineTo(-outerHalf, outerHeight);
  shape.closePath();

  const hole = new THREE.Path();
  hole.moveTo(-innerHalf, -0.7);
  hole.lineTo(-innerHalf, spring);
  const archSteps = 18;
  for (let i = 0; i <= archSteps; i++) {
    const ang = Math.PI - (i / archSteps) * Math.PI;
    hole.lineTo(Math.cos(ang) * innerHalf, spring + Math.sin(ang) * rise);
  }
  hole.lineTo(innerHalf, -0.7);
  hole.closePath();
  shape.holes.push(hole);

  const portalGeo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 1,
  });
  portalGeo.computeVertexNormals();
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x827c70,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x9b9484,
    roughness: 0.86,
    metalness: 0.03,
    flatShading: true,
  });
  const keystoneMat = new THREE.MeshStandardMaterial({ color: 0xb6a98c, roughness: 0.8 });
  const cyanMat = new THREE.MeshStandardMaterial({
    color: 0x8be7f2,
    roughness: 0.3,
    metalness: 0.1,
    emissive: 0x4ad2e6,
    emissiveIntensity: 0.65,
  });
  ctx.registerGlow(cyanMat, 2.0, 0.65);

  const makePortal = (portalZ: number, facing: number, ground: number, titleSub: string): void => {
    const portal = new THREE.Mesh(portalGeo, stoneMat);
    portal.position.set(centerX, ground, portalZ);
    portal.castShadow = true;
    portal.receiveShadow = true;
    ctx.scene.add(portal);

    // 外框石带（上楣与两侧压顶），把洞门从山体里“扣”出来
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(outerHalf * 2 + 1.2, 0.8, depth + 1.0), trimMat);
    cornice.position.set(centerX, ground + outerHeight + 0.15, portalZ + depth / 2);
    cornice.castShadow = true;
    ctx.scene.add(cornice);
    for (const side of [-1, 1]) {
      const pilaster = new THREE.Mesh(new THREE.BoxGeometry(1.35, outerHeight + 0.2, depth + 0.55), trimMat);
      pilaster.position.set(centerX + side * (outerHalf - 0.45), ground + outerHeight / 2 - 0.5, portalZ + depth / 2);
      pilaster.castShadow = true;
      ctx.scene.add(pilaster);
    }
    const keystone = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.9, depth + 0.45), keystoneMat);
    keystone.position.set(centerX, ground + spring + rise + 0.95, portalZ + depth / 2);
    keystone.castShadow = true;
    ctx.scene.add(keystone);

    const faceZ = facing > 0 ? portalZ + depth + 0.06 : portalZ - 0.06;
    const textRot = facing > 0 ? 0 : Math.PI;
    addBoardMesh(ctx, '卧舟水洞', titleSub, centerX, ground + outerHeight - 1.85, faceZ, textRot, 8.0, SIGN_DARK, 0.42);
    for (const side of [-1, 1]) {
      const lantern = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.62, 0.42), cyanMat);
      lantern.position.set(centerX + side * (innerHalf + 0.72), ground + spring + 0.6, faceZ + facing * 0.08);
      ctx.scene.add(lantern);
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.7), trimMat);
      bracket.position.set(centerX + side * (innerHalf + 0.72), ground + spring + 0.95, faceZ - facing * 0.22);
      ctx.scene.add(bracket);
    }
  };

  // 北洞口朝北（facing = -1，牌面朝 -z）；南洞口朝南（facing = +1）
  makePortal(startZ - depth, -1, floorStartY, '双龙洞 · 金华山');
  makePortal(endZ - 0.8, 1, floorEndY, '双龙洞 · 金华山');

  // 南口两侧的细长瀑水与石垛，取代原先堵在洞口的方块水幕
  const fallMat = new THREE.MeshStandardMaterial({
    color: 0xaeeaf4,
    roughness: 0.2,
    metalness: 0.05,
    emissive: 0x4bbdd2,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.62,
    depthWrite: false,
  });
  ctx.registerGlow(fallMat, 0.9, 0.45);
  for (const side of [-1, 1]) {
    const fallX = centerX + side * (outerHalf + 2.1);
    const fallZ = endZ + 1.7;
    const fall = new THREE.Mesh(new THREE.BoxGeometry(1.8, 11.5, 0.42), fallMat);
    fall.position.set(fallX, floorEndY + 5.75, fallZ);
    ctx.scene.add(fall);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x4b4b45,
      roughness: 0.96,
      flatShading: true,
    });
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(3.6, 0), rockMat);
    rock.position.set(fallX + side * 2.3, floorEndY + 2.6, fallZ - 1.5);
    rock.scale.set(0.9, 1.7, 0.8);
    rock.rotation.set(0.1, side * 0.7, 0.2);
    ctx.scene.add(rock);
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.4, 0.3, 9), fallMat);
    pool.position.set(fallX, floorEndY + 0.12, fallZ + 1.9);
    ctx.scene.add(pool);
  }

  // 北口外的小观景台地名牌
  const northBase = getTerrainHeight(centerX + 15.2, startZ - 4);
  addBoardMesh(
    ctx,
    '北山盘道',
    '金华山 · 云雾茶垄',
    centerX + 15.2,
    northBase + 2.9,
    startZ - 4,
    Math.PI,
    3.5,
    SIGN_GREEN,
    0.34,
  );
}

/**
 * 金华意象新增构造：双龙桥、G60 高速设施、城市街景与建筑、双龙洞门楼与瀑布。
 */
// 婺城体育馆（湖海塘北岸体育中心）：椭圆阶梯看台 + 环形雨棚 + 灯柱
function buildStadium(ctx: StructureContext): void {
  const cx = -75;
  const cz = 518;
  const baseY = getTerrainHeight(cx, cz);
  const group = new THREE.Group();
  group.position.set(cx, baseY, cz);

  // 场地草皮
  const fieldMat = new THREE.MeshStandardMaterial({ color: 0x4d8a45, roughness: 0.95 });
  const field = new THREE.Mesh(new THREE.CircleGeometry(19, 40), fieldMat);
  field.rotation.x = -Math.PI / 2;
  field.scale.set(1, 0.64, 1);
  field.position.y = 0.12;
  field.receiveShadow = true;
  group.add(field);

  // 四级椭圆看台：外圈越高，逐级退台（外圈约 80×52m，避开二环高架与湖岸）
  const stepMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.88 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0xc4bdb0, roughness: 0.9 });
  const stepHeight = 3.1;
  const innerR = 24;
  for (let i = 0; i < 4; i++) {
    const r = innerR + i * 3.2;
    const topY = stepHeight * (i + 1);
    // 竖壁
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r, stepHeight, 44, 1, true),
      i % 2 === 0 ? stepMat : seatMat,
    );
    wall.scale.set(1, 1, 0.64);
    wall.position.y = topY - stepHeight / 2;
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);
    // 座面台阶
    const tread = new THREE.Mesh(new THREE.RingGeometry(r, r + 3.2, 44), seatMat);
    tread.rotation.x = -Math.PI / 2;
    tread.scale.set(1, 0.64, 1);
    tread.position.y = topY;
    tread.receiveShadow = true;
    group.add(tread);
  }

  // 环形雨棚 + 外圈柱
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xe9e4d8,
    roughness: 0.5,
    metalness: 0.25,
    side: THREE.DoubleSide,
  });
  const roof = new THREE.Mesh(new THREE.RingGeometry(innerR - 1.2, innerR + 16, 48), roofMat);
  roof.rotation.x = -Math.PI / 2;
  roof.scale.set(1, 0.64, 1);
  roof.position.y = 14.6;
  roof.castShadow = true;
  group.add(roof);
  const columnMat = new THREE.MeshStandardMaterial({ color: 0xb9b3a6, roughness: 0.55, metalness: 0.35 });
  for (let k = 0; k < 14; k++) {
    const angle = (k / 14) * Math.PI * 2;
    const px = Math.cos(angle) * (innerR + 14.5);
    const pz = Math.sin(angle) * (innerR + 14.5) * 0.64;
    const column = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 14.4, 8), columnMat);
    column.position.set(px, 7.2, pz);
    column.castShadow = true;
    group.add(column);
  }

  // 四座灯杆与泛光灯
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x3c4240, roughness: 0.5, metalness: 0.5 });
  const floodMat = new THREE.MeshStandardMaterial({
    color: 0xfff2cf,
    roughness: 0.3,
    emissive: 0xffe9b0,
    emissiveIntensity: 0.35,
  });
  ctx.registerGlow(floodMat, 2.4, 0.35);
  for (const [mx, mz] of [
    [innerR + 2, 0],
    [-innerR - 2, 0],
    [0, (innerR + 2) * 0.64],
    [0, -(innerR + 2) * 0.64],
  ]) {
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.42, 26, 8), mastMat);
    mast.position.set(mx, 13, mz);
    mast.castShadow = true;
    group.add(mast);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.6, 0.5), floodMat);
    panel.position.set(mx * 0.94, 25.6, mz * 0.94);
    panel.lookAt(0, 2, 0);
    group.add(panel);
  }

  ctx.scene.add(group);

  // 场馆名牌（体育馆路西侧）
  const signBase = getTerrainHeight(-124, 505);
  addBoardMesh(ctx, '婺城体育馆', '湖海塘体育中心', -124, signBase + 2.7, 505, -Math.PI / 2, 5.6, SIGN_BLUE, 0.3);
}

export function buildJinhuaStructures(ctx: StructureContext): void {
  const lamps: LampField = {
    pole: new InstanceBatch(),
    arm: new InstanceBatch(),
    bulb: new InstanceBatch(),
  };
  const railBeams = new InstanceBatch();
  const railPosts = new InstanceBatch();

  buildCityBuildings(ctx);
  buildCityCrossings(ctx);
  buildShuanglongBridge(ctx, lamps);
  buildHighwayFurniture(ctx);
  buildStreetLampsAndSigns(ctx, lamps, railBeams, railPosts);
  buildDragonTunnelPortals(ctx);
  buildStadium(ctx);

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c3235, roughness: 0.55, metalness: 0.45 });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffd89a,
    roughness: 0.3,
    metalness: 0.05,
    emissive: 0xffb15c,
    emissiveIntensity: 0.35,
  });
  ctx.registerGlow(bulbMat, 2.3, 0.35);
  const poleGeo = new THREE.CylinderGeometry(0.075, 0.12, 1, 6);
  const bulbGeo = new THREE.SphereGeometry(0.27, 8, 6);
  const poleMesh = lamps.pole.build(poleGeo, poleMat, true, true);
  const armMesh = lamps.arm.build(boxGeo, poleMat, true, true);
  const bulbMesh = lamps.bulb.build(bulbGeo, bulbMat, false, false);
  if (poleMesh) ctx.scene.add(poleMesh);
  if (armMesh) ctx.scene.add(armMesh);
  if (bulbMesh) ctx.scene.add(bulbMesh);

  const steelRailMat = new THREE.MeshStandardMaterial({ color: 0x9ba3a1, roughness: 0.42, metalness: 0.55 });
  const beamMesh = railBeams.build(boxGeo, steelRailMat, false, true);
  const postMesh = railPosts.build(boxGeo, steelRailMat, true, true);
  if (beamMesh) ctx.scene.add(beamMesh);
  if (postMesh) ctx.scene.add(postMesh);
}
