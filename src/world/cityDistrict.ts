import * as THREE from 'three';
import { ROADS, TUNNEL_CONFIG, ANCHORS } from '../data/worldConfig';
import { CITY_BUILDINGS, CITY_CAMPUSES, CITY_POWER_LINES } from '../data/cityWorld';
import type { RoadDefinition } from '../types/game';
import { getTerrainHeight } from './terrain';
import { getRoadStyle, getRoadTopOffset } from './roadStyle';

export interface StructureContext {
  scene: THREE.Scene;
  registerGlow: (material: THREE.MeshStandardMaterial, night: number, day?: number) => void;
  nightLights: { light: THREE.Light; base: number; night: number }[];
}

interface PathSample {
  x: number; y: number; z: number; dirX: number; dirZ: number; top: number;
}

interface RoadPath {
  road: RoadDefinition;
  cum: number[];
  total: number;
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
    x: a.x + dx * t, y, z: a.z + dz * t,
    dirX: dx / dl, dirZ: dz / dl,
    top: y + getRoadTopOffset(road) - style.shoulderDrop,
  };
}

function offsetSample(s: PathSample, lateral: number): { x: number; z: number } {
  return { x: s.x - s.dirZ * lateral, z: s.z + s.dirX * lateral };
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
    x: number, y: number, z: number, rotY: number,
    sx: number, sy: number, sz: number, color?: number | THREE.Color,
  ): void {
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY);
    this.addQuaternion(new THREE.Vector3(x, y, z), q, new THREE.Vector3(sx, sy, sz), color);
  }

  public addQuaternion(
    position: THREE.Vector3, quaternion: THREE.Quaternion, scale: THREE.Vector3,
    color?: number | THREE.Color,
  ): void {
    const m = new THREE.Matrix4().compose(position, quaternion, scale);
    const c = color === undefined ? undefined : color instanceof THREE.Color ? color : new THREE.Color(color);
    this.items.push({ matrix: m, color: c });
  }

  public addBeam(
    a: THREE.Vector3, b: THREE.Vector3, thicknessX: number, thicknessY: number,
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
    geometry: THREE.BufferGeometry, material: THREE.Material,
    castShadow = true, receiveShadow = true,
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
  ctx: StructureContext, title: string, sub: string,
  x: number, y: number, z: number, rotY: number, width: number,
  style: BoardStyle, nightGlow = 0.34,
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

const SIGN_BLUE: BoardStyle = { bg: '#1f4d70', fg: '#f5f1e6', border: '#f5f1e6', sub: 'rgba(245,241,230,0.8)' };
const SIGN_GREEN: BoardStyle = { bg: '#126443', fg: '#f6f1df', border: '#e9e3ce', sub: 'rgba(246,241,223,0.82)' };
const SIGN_DARK: BoardStyle = { bg: '#1d2426', fg: '#f0d190', border: '#b99a60', sub: 'rgba(240,209,144,0.78)' };
const SIGN_MALL: BoardStyle = { bg: '#2a1d18', fg: '#f4e6c8', border: '#c7a469', sub: 'rgba(244,230,200,0.82)' };
const SIGN_OFFICE: BoardStyle = { bg: '#172830', fg: '#e9f3f3', border: '#8fb6c2', sub: 'rgba(233,243,243,0.78)' };
const SIGN_ACADEMY: BoardStyle = { bg: '#2b261c', fg: '#f2e7c9', border: '#b49a62', sub: 'rgba(242,231,201,0.82)' };

// ---------------------------------------------------------------------------
// Detailed city buildings
// ---------------------------------------------------------------------------
function buildCityBuildings(ctx: StructureContext): void {
  const rng = mulberry32(0x51a7c0de);
  const boxBatch = new InstanceBatch();
  const warmBatch = new InstanceBatch();
  const coolBatch = new InstanceBatch();
  const darkBatch = new InstanceBatch();
  const coneBatch = new InstanceBatch();
  const cylBatch = new InstanceBatch();
  const glassBatch = new InstanceBatch();

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const planeGeo = new THREE.PlaneGeometry(1, 1);
  const coneGeo = new THREE.ConeGeometry(1, 1, 4);
  const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84, metalness: 0.02 });
  const glassWarm = new THREE.MeshStandardMaterial({
    color: 0x3a2c1c, roughness: 0.34, metalness: 0.08,
    emissive: 0xffb15a, emissiveIntensity: 0.16,
  });
  const glassCool = new THREE.MeshStandardMaterial({
    color: 0x1d3037, roughness: 0.3, metalness: 0.12,
    emissive: 0x82d8ec, emissiveIntensity: 0.12,
  });
  const glassDark = new THREE.MeshStandardMaterial({
    color: 0x243743, roughness: 0.22, metalness: 0.28,
  });
  const atriumMat = new THREE.MeshStandardMaterial({
    color: 0x9cc5d1, roughness: 0.22, metalness: 0.18,
    emissive: 0x5fbacb, emissiveIntensity: 0.1,
  });
  ctx.registerGlow(glassWarm, 1.55, 0.3);
  ctx.registerGlow(glassCool, 1.3, 0.22);
  ctx.registerGlow(atriumMat, 1.15, 0.12);

  const windowColor = (warmBias = 0): InstanceBatch => {
    const roll = rng();
    const warmLimit = 0.2 + warmBias;
    const coolLimit = warmLimit + 0.14;
    return roll < warmLimit ? warmBatch : roll < coolLimit ? coolBatch : darkBatch;
  };

  for (const b of CITY_BUILDINGS) {
    const base = getTerrainHeight(b.x, b.z);
    const cs = Math.cos(b.yaw);
    const sn = Math.sin(b.yaw);
    const local = (lx: number, lz: number): [number, number] => [
      b.x + lx * cs + lz * sn, b.z - lx * sn + lz * cs,
    ];
    const addBox = (
      lx: number, y: number, lz: number, w: number, h: number, d: number,
      color: number | THREE.Color, rot = 0, batch: InstanceBatch = boxBatch,
    ): void => {
      const [wx, wz] = local(lx, lz);
      batch.add(wx, y, wz, b.yaw + rot, w, h, d, color);
    };
    const addWindow = (
      lx: number, y: number, lz: number, rot: number, ww: number, hh: number,
      warmBias = 0,
    ): void => {
      const [wx, wz] = local(lx, lz);
      windowColor(warmBias).add(wx, y, wz, b.yaw + rot, ww, hh, 1);
    };
    const color = b.color;
    const floors = Math.max(1, Math.floor((b.h - 2.2) / 3.2));
    const bodyTop = base + b.h;
    const bandColor = new THREE.Color(color).lerp(new THREE.Color(0xf5f1e8), 0.36).getHex();
    const roofColor =
      b.kind === 'shop' ? 0x333b42
        : b.kind === 'industrial' ? 0x636a6a
          : b.kind === 'mall' ? 0x545f62
            : b.kind === 'tower' || b.kind === 'hotel' ? 0x3c474d : 0x4a4f4d;

    // foundation + body
    addBox(0, base - 0.35, 0, b.w + 0.22, 0.9, b.d + 0.22, 0x8c887c);
    addBox(0, base + b.h / 2, 0, b.w, b.h, b.d, color);
    if (b.kind === 'shop') {
      // 檐下木构与台基
      addBox(0, base + 0.45, 0, b.w + 0.12, 0.5, b.d + 0.12, 0x9d8f79);
    } else {
      addBox(0, base + 1.05, 0, b.w + 0.08, 0.16, b.d + 0.08, 0xb6b1a3);
    }

    // floor bands
    const bandEvery = (b.kind === 'apartment' || b.kind === 'school' || b.kind === 'university')
      ? 2 : 1;
    for (let floor = 0; floor < floors; floor += bandEvery) {
      const y = base + 2.45 + floor * 3.2;
      if (y > bodyTop - 0.8) break;
      addBox(0, y, 0, b.w + 0.12, 0.15, b.d + 0.12, bandColor);
    }

    // facade window grids
    const bandStyle = b.kind === 'tower' || b.kind === 'hotel' || b.kind === 'mall';
    const faces: { faceWidth: number; axis: 'x' | 'z'; sign: 1 | -1; rot: number }[] = [
      { faceWidth: b.w, axis: 'x', sign: 1, rot: 0 },
      { faceWidth: b.w, axis: 'x', sign: -1, rot: Math.PI },
      { faceWidth: b.d, axis: 'z', sign: 1, rot: Math.PI / 2 },
      { faceWidth: b.d, axis: 'z', sign: -1, rot: -Math.PI / 2 },
    ];
    for (const face of faces) {
      const cols = bandStyle
        ? Math.max(2, Math.round(face.faceWidth / 4.4))
        : Math.max(2, Math.floor((face.faceWidth - 1.5) / 2.8));
      const span = Math.max(1.0, face.faceWidth - (bandStyle ? 1.5 : 2.0));
      const winW = bandStyle
        ? (span / cols) * 0.82
        : Math.min(1.12, (span / cols) * 0.56);
      const winH = bandStyle ? 1.85 : 1.22;
      for (let floor = 0; floor < floors; floor++) {
        const y = base + 3.35 + floor * 3.2;
        if (y > bodyTop - 0.9) break;
        for (let col = 0; col < cols; col++) {
          const u = ((col + 0.5) / cols - 0.5) * span;
          if (face.axis === 'x') {
            addWindow(
              u, y, face.sign * (b.d / 2 + 0.035), face.rot, winW, winH,
              b.kind === 'apartment' ? 0.14 : b.kind === 'shop' ? 0.18 : 0.05,
            );
          } else {
            addWindow(
              face.sign * (b.w / 2 + 0.035), y, u, face.rot, winW, winH,
              b.kind === 'apartment' ? 0.14 : b.kind === 'shop' ? 0.18 : 0.05,
            );
          }
        }
      }
    }

    // ground-floor glazing / shopfronts
    if (b.kind !== 'industrial' && b.kind !== 'shop') {
      for (const side of [-1, 1]) {
        const lz = side * (b.d / 2 + 0.04);
        addWindow(0, base + 1.8, lz, side > 0 ? 0 : Math.PI, b.w * 0.82, 2.25, 0.22);
      }
    }
    if (b.kind === 'shop') {
      for (const side of [-1, 1]) {
        const lz = side * (b.d / 2 + 0.04);
        addWindow(0, base + 1.7, lz, side > 0 ? 0 : Math.PI, b.w * 0.84, 2.0, 0.25);
      }
      const awningColor = [0x9c4638, 0x3f6d5a, 0x8a6a3a, 0x394a66][Math.floor(rng() * 4)];
      addBox(0, base + 2.9, b.d / 2 + 0.46, b.w * 0.86, 0.11, 0.95, awningColor);
      addBox(0, base + 3.42, b.d / 2 + 0.06, b.w * 0.62, 0.5, 0.12, 0x6a4a31);
      addBox(0, base + 3.42, -b.d / 2 - 0.06, b.w * 0.55, 0.44, 0.12, 0x6a4a31);
    }

    // towers / hotels / malls: glazing bands, mullions and entrance canopy
    if (b.kind === 'tower' || b.kind === 'hotel' || b.kind === 'mall') {
      for (const face of faces) {
        const cols = Math.max(2, Math.round(face.faceWidth / 4.4));
        for (let col = 0; col <= cols; col++) {
          const u = ((col / cols) - 0.5) * (face.faceWidth - 0.8);
          const y = base + b.h / 2 + 0.2;
          if (face.axis === 'x') {
            addBox(u, y, face.sign * (b.d / 2 + 0.07), 0.13, b.h - 0.9, 0.13, 0x6b7b80);
          } else {
            addBox(face.sign * (b.w / 2 + 0.07), y, u, 0.13, b.h - 0.9, 0.13, 0x6b7b80);
          }
        }
      }
      addBox(0, base + 3.55, b.d / 2 + 1.25, b.w * 0.46, 0.16, 2.4, 0x79868a);
      for (const side of [-1, 1]) {
        addBox(side * b.w * 0.2, base + 1.75, b.d / 2 + 2.32, 0.14, 3.5, 0.14, 0x5e6b70);
      }
    }

    // apartment balconies & small AC units
    if (b.kind === 'apartment' && floors > 1) {
      const balconyCols = Math.max(1, Math.floor((b.w - 2.0) / 4.0));
      for (let floor = 1; floor < floors; floor++) {
        const slabY = base + 3.2 * floor + 0.33;
        if (slabY > bodyTop - 0.5) break;
        for (const side of [-1, 1]) {
          for (let c = 0; c < balconyCols; c++) {
            if (rng() < 0.18) continue;
            const u = ((c + 0.5) / balconyCols - 0.5) * (b.w - 2.6);
            const lz = side * (b.d / 2 + 0.5);
            addBox(u, slabY, lz, 2.0, 0.12, 0.95, 0xdad3c5);
            addBox(u, slabY + 0.52, side * (b.d / 2 + 0.93), 2.0, 0.86, 0.07, 0x8e9899);
          }
        }
      }
      const acCount = Math.min(6, 1 + Math.floor(rng() * 4));
      for (let i = 0; i < acCount; i++) {
        const side = rng() < 0.5 ? 1 : -1;
        const u = (rng() - 0.5) * (b.w - 2.0);
        const y = base + 3.2 * (1 + Math.floor(rng() * Math.max(1, floors - 1))) + 0.6;
        if (y > bodyTop - 0.8) continue;
        addBox(u, y, side * (b.d / 2 + 0.28), 0.78, 0.52, 0.35, 0xc8cbc5);
      }
    }

    // roofs
    if (b.kind === 'shop') {
      const roofH = 2.2 + rng() * 0.8;
      const [wx, wz] = local(0, 0);
      coneBatch.add(wx, bodyTop + roofH / 2, wz, b.yaw + Math.PI / 4,
        b.w * 0.78, roofH, b.d * 0.78, rng() < 0.5 ? 0x333b42 : 0x3f454a);
    } else {
      addBox(0, bodyTop + 0.2, 0, b.w + 0.55, 0.4, b.d + 0.55, roofColor);
      // parapets
      for (const side of [-1, 1]) {
        addBox(0, bodyTop + 0.62, side * (b.d / 2 + 0.08), b.w + 0.4, 0.6, 0.16, roofColor);
        addBox(side * (b.w / 2 + 0.08), bodyTop + 0.62, 0, 0.16, 0.6, b.d + 0.4, roofColor);
      }
      if (b.kind === 'mall') {
        for (let i = 0; i < 3; i++) {
          const u = (rng() - 0.5) * (b.w - 8);
          const v = (rng() - 0.5) * (b.d - 6);
          addBox(u, bodyTop + 0.9, v, 4.0 + rng() * 3.5, 0.35, 2.0 + rng() * 2.0, 0x2b3c45, 0, glassBatch);
        }
      }
      if (b.kind === 'apartment' || b.kind === 'school' || b.kind === 'university') {
        if (rng() < 0.55) {
          const u = (rng() - 0.5) * (b.w - 3.0);
          const v = (rng() - 0.5) * (b.d - 3.0);
          const [wx, wz] = local(u, v);
          cylBatch.add(wx, bodyTop + 1.45, wz, 0, 0.72, 1.55, 0.72, 0xd6d1c4);
        }
        if (rng() < 0.6) {
          for (let i = 0; i < 3; i++) {
            const u = (i - 1) * Math.min(2.1, b.w * 0.18);
            const v = (rng() - 0.5) * (b.d * 0.4);
            addBox(u, bodyTop + 0.95, v, 1.7, 0.11, 1.1, 0x30465a);
          }
        }
      }
      const roofUnits = b.kind === 'tower' || b.kind === 'hotel' ? 2 : 1;
      for (let i = 0; i < roofUnits; i++) {
        const u = (rng() - 0.5) * (b.w * 0.45);
        const v = (rng() - 0.5) * (b.d * 0.45);
        const rw = Math.min(4.0, b.w * 0.24);
        const rd = Math.min(3.0, b.d * 0.24);
        addBox(u, bodyTop + 1.3, v, rw, 1.5, rd, 0x5e686a);
      }
      if (b.kind === 'tower' || b.kind === 'hotel') {
        if (b.h > 45) {
          addBox(0, bodyTop + 2.0, 0, b.w * 0.6, 2.0, b.d * 0.6, 0x7a878c);
        }
        const mastH = 2.0 + b.h * 0.05;
        addBox(0, bodyTop + 1.0 + mastH / 2, 0, 0.16, mastH, 0.16, 0xaab3b5);
        addBox(0, bodyTop + 1.0 + mastH * 0.72, 0, 2.6, 0.12, 0.12, 0xaab3b5);
        addBox(0, bodyTop + 1.0 + mastH * 0.84, 0, 1.5, 0.1, 0.1, 0xaab3b5);
      }
      if (b.kind === 'industrial') {
        addBox(0, bodyTop + 0.9, 0, b.w * 0.7, 0.25, 0.2, 0x30353a);
        for (let i = 0; i < 2; i++) {
          const u = (rng() - 0.5) * (b.w - 3.0);
          addBox(u, bodyTop + 2.3, 0, 0.32, 2.1, 0.32, 0x555e60);
        }
      }
    }

    // name boards
    if (b.name && (b.kind === 'mall' || b.kind === 'tower' || b.kind === 'hotel')) {
      const style = b.kind === 'mall' ? SIGN_MALL : b.kind === 'hotel' ? SIGN_DARK : SIGN_OFFICE;
      const width = Math.max(4.2, Math.min(11, b.w * 0.68));
      const sub = b.kind === 'mall' ? '城市商业广场' : b.kind === 'hotel' ? '旅宿 · 观景塔楼' : '写字楼 · 城市天际线';
      for (const side of [-1, 1]) {
        const [wx, wz] = local(0, side * (b.d / 2 + 0.12));
        addBoardMesh(
          ctx, b.name, sub, wx, base + b.h - (b.kind === 'mall' ? 3.2 : 2.3), wz,
          b.yaw + (side > 0 ? 0 : Math.PI), width, style, 0.5,
        );
      }
    }
  }

  const addBatch = (
    batch: InstanceBatch, geometry: THREE.BufferGeometry, material: THREE.Material,
    cast = true, receive = true,
  ): void => {
    const mesh = batch.build(geometry, material, cast, receive);
    if (mesh) ctx.scene.add(mesh);
  };
  addBatch(boxBatch, boxGeo, wallMat, true, true);
  addBatch(coneBatch, coneGeo, wallMat, true, true);
  addBatch(cylBatch, cylGeo, wallMat, true, true);
  addBatch(glassBatch, boxGeo, atriumMat, false, true);
  addBatch(warmBatch, planeGeo, glassWarm, false, false);
  addBatch(coolBatch, planeGeo, glassCool, false, false);
  addBatch(darkBatch, planeGeo, glassDark, false, false);
}

// ---------------------------------------------------------------------------
// Campus grounds: track, field and campus signboard
// ---------------------------------------------------------------------------
function buildCampuses(ctx: StructureContext): void {
  const fieldMat = new THREE.MeshStandardMaterial({ color: 0x4d8a45, roughness: 0.95 });
  const trackMat = new THREE.MeshStandardMaterial({ color: 0xa9553f, roughness: 0.9 });
  const laneMat = new THREE.MeshBasicMaterial({ color: 0xe9e2d2 });
  for (const campus of CITY_CAMPUSES) {
    const base = getTerrainHeight(campus.x, campus.z);
    if (campus.field) {
      const group = new THREE.Group();
      group.position.set(campus.x, base + 0.08, campus.z);
      group.rotation.y = campus.yaw;
      const fxC = (campus.kind === 'university' ? 0.14 : 0.16) * campus.w;
      const fzC = (campus.kind === 'university' ? 0.12 : 0.20) * campus.d;
      const rx = (campus.kind === 'university' ? 0.17 : 0.19) * campus.w;
      const rz = (campus.kind === 'university' ? 0.13 : 0.16) * campus.d;
      const trackGeo = new THREE.RingGeometry(0.82, 1.0, 64);
      trackGeo.rotateX(-Math.PI / 2);
      const track = new THREE.Mesh(trackGeo, trackMat);
      track.position.set(fxC, 0, fzC);
      track.scale.set(rx * 1.16, 1, rz * 1.16);
      track.receiveShadow = true;
      group.add(track);
      const fieldGeo = new THREE.CircleGeometry(1, 48);
      fieldGeo.rotateX(-Math.PI / 2);
      const field = new THREE.Mesh(fieldGeo, fieldMat);
      field.position.set(fxC, 0.015, fzC);
      field.scale.set(rx * 0.96, 1, rz * 0.96);
      field.receiveShadow = true;
      group.add(field);
      const laneGeo = new THREE.RingGeometry(0.915, 0.935, 64);
      laneGeo.rotateX(-Math.PI / 2);
      const lane = new THREE.Mesh(laneGeo, laneMat);
      lane.position.set(fxC, 0.035, fzC);
      lane.scale.set(rx * 1.16, 1, rz * 1.16);
      group.add(lane);
      const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(0.08, rz * 1.4), laneMat);
      centerLine.rotation.x = -Math.PI / 2;
      centerLine.position.set(fxC, 0.03, fzC);
      group.add(centerLine);
      ctx.scene.add(group);
    }
    if (campus.name) {
      const style = campus.kind === 'hospital' ? SIGN_BLUE
        : campus.kind === 'university' ? SIGN_MALL : SIGN_ACADEMY;
      const sub = campus.kind === 'hospital' ? '门诊 · 住院 · 急诊'
        : campus.kind === 'university' ? '大学校园 · 教学楼群与运动场' : '校园 · 教学楼与操场';
      const width = Math.max(5.0, Math.min(11, campus.w * 0.52));
      const [wx, wz] = [
        campus.x + Math.sin(campus.yaw) * (campus.d / 2 + 0.8),
        campus.z + Math.cos(campus.yaw) * (campus.d / 2 + 0.8),
      ];
      addBoardMesh(
        ctx, campus.name, sub, wx, base + 3.0, wz, campus.yaw, width, style, 0.35,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Power transmission corridors: lattice towers + catenary wires
// ---------------------------------------------------------------------------
function buildPowerLines(ctx: StructureContext): void {
  if (CITY_POWER_LINES.length === 0) return;
  const steel = new THREE.MeshStandardMaterial({ color: 0x6d7578, roughness: 0.58, metalness: 0.5 });
  const beamBatch = new InstanceBatch();
  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const wireMat = new THREE.LineBasicMaterial({ color: 0x3a4042, transparent: true, opacity: 0.72 });

  for (const line of CITY_POWER_LINES) {
    const height = line.height;
    for (let ti = 0; ti < line.towers.length; ti++) {
      const [tx, tz] = line.towers[ti];
      const base = getTerrainHeight(tx, tz);
      const bottom = 1.75;
      const top = 0.42;
      const levels = 0.18;
      const corners = (half: number) => [
        new THREE.Vector3(tx - half, 0, tz - half),
        new THREE.Vector3(tx + half, 0, tz - half),
        new THREE.Vector3(tx + half, 0, tz + half),
        new THREE.Vector3(tx - half, 0, tz + half),
      ];
      const bottomCorners = corners(bottom);
      const topCorners = corners(top);
      for (let k = 0; k < 4; k++) {
        beamBatch.addBeam(
          new THREE.Vector3(bottomCorners[k].x, base, bottomCorners[k].z),
          new THREE.Vector3(topCorners[k].x, base + height, topCorners[k].z),
          0.12, 0.12,
        );
      }
      for (let li = 0; li < 5; li++) {
        const lv = 0.15 + li * levels;
        const half = bottom + (top - bottom) * lv;
        const ring = corners(half).map((p) => new THREE.Vector3(p.x, base + height * lv, p.z));
        for (let k = 0; k < 4; k++) {
          beamBatch.addBeam(ring[k], ring[(k + 1) % 4], 0.075, 0.075);
          beamBatch.addBeam(
            ring[k],
            new THREE.Vector3(ring[(k + 1) % 4].x, base + height * (lv + levels * 0.85), ring[(k + 1) % 4].z),
            0.06, 0.06,
          );
        }
      }
      for (const arm of [0.76, 0.86, 0.96]) {
        const armY = base + height * arm;
        const armHalf = 4.0 - arm * 1.6;
        beamBatch.addBeam(
          new THREE.Vector3(tx - armHalf, armY, tz), new THREE.Vector3(tx + armHalf, armY, tz),
          0.11, 0.11,
        );
        for (const s of [-1, 1]) {
          beamBatch.addBeam(
            new THREE.Vector3(tx + s * armHalf, armY, tz),
            new THREE.Vector3(tx + s * armHalf * 0.7, armY + 1.4, tz),
            0.07, 0.07,
          );
        }
      }
    }
    // three sagging conductors per span
    for (let ti = 0; ti < line.towers.length - 1; ti++) {
      const [ax, az] = line.towers[ti];
      const [bx, bz] = line.towers[ti + 1];
      for (const off of [-2.7, 0, 2.7]) {
        for (const [arm, ox] of [[0.82, off], [0.93, off * 0.72]] as [number, number][]) {
          const points: THREE.Vector3[] = [];
          for (let k = 0; k <= 18; k++) {
            const t = k / 18;
            const cx = ax + (bx - ax) * t + ox;
            const cz = az + (bz - az) * t;
            const attachA = getTerrainHeight(ax, az) + height * arm;
            const attachB = getTerrainHeight(bx, bz) + height * arm;
            const sag = (9 + Math.hypot(bx - ax, bz - az) * 0.028) * Math.sin(Math.PI * t);
            points.push(new THREE.Vector3(
              cx, attachA + (attachB - attachA) * t - sag, cz,
            ));
          }
          const geo = new THREE.BufferGeometry().setFromPoints(points);
          const wire = new THREE.Line(geo, wireMat);
          ctx.scene.add(wire);
        }
      }
    }
  }
  const mesh = beamBatch.build(boxGeo, steel, true, false);
  if (mesh) ctx.scene.add(mesh);
}

// ---------------------------------------------------------------------------
// Street lamps, guard rails, bollards and mountain chevrons
// ---------------------------------------------------------------------------
interface LampField {
  pole: InstanceBatch;
  arm: InstanceBatch;
  bulb: InstanceBatch;
}

function addLamp(
  lamps: LampField, x: number, baseY: number, z: number, height: number,
  armDirX: number, armDirZ: number, armLen: number,
): void {
  lamps.pole.add(x, baseY + height / 2, z, 0, 1, height, 1);
  const armRot = Math.atan2(-armDirZ, armDirX);
  lamps.arm.add(
    x + armDirX * armLen * 0.5, baseY + height - 0.12, z + armDirZ * armLen * 0.5,
    armRot, armLen, 0.1, 0.12,
  );
  lamps.bulb.add(x + armDirX * armLen * 0.9, baseY + height - 0.32, z + armDirZ * armLen * 0.9, 0, 1, 0.8, 1);
}

function buildStreetLampsAndSigns(ctx: StructureContext, lamps: LampField): void {
  const railBeams = new InstanceBatch();
  const railPosts = new InstanceBatch();

  for (const road of ROADS) {
    if (road.isTunnel) continue;
    const path = makePath(road);
    const style = getRoadStyle(road);
    if (path.total < 20) continue;
    const spacing = road.kind === 'highway' ? 66 : road.kind === 'mountain' ? 42 : 34;
    const sides = road.kind === 'highway' ? [-1, 1] : [1, -1];
    let index = 0;
    for (let dist = 14; dist < path.total - 8; dist += spacing, index++) {
      const s = samplePath(path, dist);
      const y = s.y + getRoadTopOffset(road) - style.shoulderDrop;
      const lampSides = road.kind === 'highway' ? sides : [index % 2 === 0 ? 1 : -1];
      for (const side of lampSides) {
        const lateral = side * (road.width / 2 + style.shoulderWidth + 0.35);
        const p = offsetSample(s, lateral);
        const isHighway = road.kind === 'highway';
        addLamp(
          lamps, p.x, road.isBridge ? y : s.top, p.z,
          isHighway ? 8.2 : 4.9,
          side * s.dirZ, -side * s.dirX,
          isHighway ? 2.0 : 0.85,
        );
      }
    }
  }

  // guardrails on highway-class corridors
  for (const road of ROADS) {
    const style = getRoadStyle(road);
    if (!style.guardrail || road.isTunnel) continue;
    const count = road.closed ? road.nodes.length : road.nodes.length - 1;
    const half = road.width / 2;
    const offset = half + style.shoulderWidth + 0.18;
    const topOff = getRoadTopOffset(road);
    for (let i = 0; i < count; i++) {
      const a = road.nodes[i];
      const b = road.nodes[(i + 1) % road.nodes.length];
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
        railBeams.addBeam(
          new THREE.Vector3(ax, ay + 0.62, az), new THREE.Vector3(bx, by + 0.62, bz),
          0.12, 0.3,
        );
        const posts = Math.max(1, Math.round(len / 4.4));
        for (let k = 0; k <= posts; k++) {
          const t = k / posts;
          railPosts.add(
            ax + (bx - ax) * t, ay + (by - ay) * t + 0.38, az + (bz - az) * t,
            0, 0.14, 0.76, 0.14,
          );
        }
      }
    }
  }

  // rural delineators
  const delineatorPosts = new InstanceBatch();
  const delineatorCaps = new InstanceBatch();
  for (const road of ROADS) {
    const style = getRoadStyle(road);
    if (style.bollardSpacing <= 0 || road.isTunnel) continue;
    const path = makePath(road);
    const offset = road.width / 2 + style.shoulderWidth + 0.22;
    let index = 0;
    for (let dist = 10; dist < path.total - 6; dist += style.bollardSpacing, index++) {
      const s = samplePath(path, dist);
      for (const side of [-1, 1]) {
        if ((index + (side > 0 ? 0 : 1)) % 2 === 0) continue;
        const p = offsetSample(s, side * offset);
        const base = getTerrainHeight(p.x, p.z);
        delineatorPosts.add(p.x, base + 0.44, p.z, 0, 0.16, 0.88, 0.16);
        delineatorCaps.add(p.x, base + 0.8, p.z, 0, 0.2, 0.16, 0.2);
      }
    }
  }
  if (delineatorPosts.items.length > 0) {
    const postMat = new THREE.MeshStandardMaterial({ color: 0xeee9db, roughness: 0.7 });
    const capMat = new THREE.MeshStandardMaterial({
      color: 0xc63c2f, roughness: 0.6, emissive: 0x40100a, emissiveIntensity: 0.25,
    });
    ctx.registerGlow(capMat, 0.5, 0.25);
    const postMesh = delineatorPosts.build(new THREE.BoxGeometry(1, 1, 1), postMat, true, true);
    const capMesh = delineatorCaps.build(new THREE.BoxGeometry(1, 1, 1), capMat, true, true);
    if (postMesh) ctx.scene.add(postMesh);
    if (capMesh) ctx.scene.add(capMesh);
  }

  // mountain road chevrons
  const chevronMat = new THREE.MeshStandardMaterial({
    map: createChevronTexture(), roughness: 0.65, metalness: 0.02,
    emissive: 0x2a2008, emissiveIntensity: 0.22, side: THREE.DoubleSide,
  });
  ctx.registerGlow(chevronMat, 0.32, 0.22);
  const boardGeo = new THREE.PlaneGeometry(1.15, 0.72);
  const chevronPostMat = new THREE.MeshStandardMaterial({ color: 0x3d3f3e, roughness: 0.6, metalness: 0.3 });
  for (const roadId of ['beishan_serpentine', 'mountain_climb']) {
    const road = ROADS.find((item) => item.id === roadId);
    if (!road) continue;
    const style = getRoadStyle(road);
    const half = road.width / 2 + style.shoulderWidth;
    for (let i = 1; i < road.nodes.length - 1; i++) {
      const prev = road.nodes[i - 1];
      const node = road.nodes[i];
      const next = road.nodes[i + 1];
      const ax = node.x - prev.x, az = node.z - prev.z;
      const bx = next.x - node.x, bz = next.z - node.z;
      const la = Math.hypot(ax, az), lb = Math.hypot(bx, bz);
      if (la < 3 || lb < 3) continue;
      const dot = (ax * bx + az * bz) / (la * lb);
      if (dot > 0.74) continue;
      const prevDirX = ax / la, prevDirZ = az / la;
      const topY = node.y + getRoadTopOffset(road) - style.shoulderDrop;
      for (const side of [-1, 1]) {
        const bxPos = node.x - (-prevDirZ) * side * (half + 0.55);
        const bzPos = node.z + (-prevDirX) * side * (half + 0.55);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.65, 5), chevronPostMat);
        post.position.set(bxPos, topY + 0.82, bzPos);
        post.castShadow = true;
        ctx.scene.add(post);
        const board = new THREE.Mesh(boardGeo, chevronMat);
        board.position.set(bxPos, topY + 1.5, bzPos);
        board.rotation.y = Math.atan2(-prevDirX, -prevDirZ);
        ctx.scene.add(board);
      }
    }
  }

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2c3235, roughness: 0.55, metalness: 0.45 });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffd89a, roughness: 0.3, metalness: 0.05,
    emissive: 0xffb15c, emissiveIntensity: 0.35,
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

// ---------------------------------------------------------------------------
// Highway gantries and toll plaza
// ---------------------------------------------------------------------------
/**
 * Concrete substructure for every elevated road segment.
 *
 * The reference map marks viaduct sections on the main roads (alternating
 * bridge pieces) but those decks previously had no visible support on the
 * map, which made them read as floating ribbons in the valley. Grouping
 * adjacent bridge segments and placing paired columns plus a cap beam at
 * regular arc-length intervals supports both short flyovers and long
 * interchange spans. The two authored landmark bridges have their own
 * bespoke substructure and are skipped here.
 */
function buildBridgeSupports(ctx: StructureContext): void {
  const columnBatch = new InstanceBatch();
  const capBatch = new InstanceBatch();
  const pierMat = new THREE.MeshStandardMaterial({
    color: 0xb9b4a5,
    roughness: 0.86,
    metalness: 0.02,
  });

  for (const road of ROADS) {
    if (road.id === 'red_bridge' || road.id === 'qingluan_bridge') continue;
    const nodes = road.nodes;
    const n = nodes.length;
    const segCount = road.closed ? n : n - 1;
    if (segCount < 1) continue;
    const style = getRoadStyle(road);
    const bridgeFlags: boolean[] = new Array(segCount).fill(false);
    if (road.isBridge) bridgeFlags.fill(true);
    else if (road.bridgeFrom) {
      for (const i of road.bridgeFrom) if (i >= 0 && i < segCount) bridgeFlags[i] = true;
    }
    const segLens: number[] = [];
    for (let i = 0; i < segCount; i++) {
      const a = nodes[i], b = nodes[(i + 1) % n];
      segLens.push(Math.hypot(b.x - a.x, b.z - a.z));
    }

    // Walk contiguous bridge runs. A wrapped run on a closed road simply
    // becomes two runs at the seam, which still leaves every span supported.
    const runs: Array<{ start: number; end: number }> = [];
    {
      let i = 0;
      while (i < segCount) {
        if (!bridgeFlags[i]) { i++; continue; }
        const start = i;
        while (i < segCount && bridgeFlags[i]) i++;
        runs.push({ start, end: i - 1 });
      }
    }

    for (const run of runs) {
      let runLen = 0;
      for (let i = run.start; i <= run.end; i++) runLen += segLens[i];
      if (runLen < 6) continue;
      const spacing = road.kind === 'highway' ? 27 : 23;
      const count = Math.max(1, Math.floor(runLen / spacing));
      const supportCount = Math.min(80, count);

      for (let k = 0; k < supportCount; k++) {
        const s = runLen * ((k + 0.5) / supportCount);
        let acc = 0;
        let seg = run.start;
        while (seg < run.end && acc + segLens[seg] < s) {
          acc += segLens[seg];
          seg++;
        }
        const a = nodes[seg];
        const b = nodes[(seg + 1) % n];
        const len = segLens[seg];
        if (len < 0.5) continue;
        const t = Math.max(0, Math.min(1, (s - acc) / len));
        const x = a.x + (b.x - a.x) * t;
        const z = a.z + (b.z - a.z) * t;
        const y = a.y + (b.y - a.y) * t;
        const dx = (b.x - a.x) / len;
        const dz = (b.z - a.z) / len;
        const ground = getTerrainHeight(x, z);
        const deckTop = y + getRoadTopOffset(road) - style.shoulderDrop;
        const underside = deckTop - 0.9;
        const capH = 0.7;
        const columnTop = underside - capH;
        const columnBottom = ground - 0.75;
        const height = columnTop - columnBottom;
        if (height < 1.4) continue;

        const rotY = Math.atan2(dx, dz);
        const lateral = Math.max(1.25, Math.min(4.8, road.width * 0.3));
        const columnRadius = road.kind === 'highway' ? 0.64 : 0.43;
        const halfCap = lateral + Math.max(1.0, columnRadius * 1.9);
        // Cap beam spans both bearings and sits directly beneath the deck.
        capBatch.add(x, underside - capH * 0.5, z, rotY, halfCap * 2, capH, 1.45);
        for (const side of [-1, 1]) {
          // For rotY = atan2(dx, dz) the local +X axis is the lateral
          // vector (dz, -dx); the two columns sit under the cap ends.
          const cx = x + dz * lateral * side;
          const cz = z - dx * lateral * side;
          columnBatch.add(cx, (columnTop + columnBottom) * 0.5, cz, 0, columnRadius, height, columnRadius);
        }
      }
    }
  }

  const columnGeo = new THREE.CylinderGeometry(0.76, 1, 1, 8);
  const capGeo = new THREE.BoxGeometry(1, 1, 1);
  const columns = columnBatch.build(columnGeo, pierMat, true, true);
  const caps = capBatch.build(capGeo, pierMat, true, true);
  if (columns) ctx.scene.add(columns);
  if (caps) ctx.scene.add(caps);
}

function buildHighwayFurniture(ctx: StructureContext): void {
  const road = ROADS.find((item) => item.id === 'expressway_main');
  if (!road) return;
  const path = makePath(road);
  const style = getRoadStyle(road);
  const half = road.width / 2;
  const shoulder = style.shoulderWidth;
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x53635a, roughness: 0.55, metalness: 0.45 });

  const sampleAt = (t: number): PathSample => samplePath(path, t * path.total);
  const addGantry = (t: number, title: string, sub: string): void => {
    const s = sampleAt(t);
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
    const l = offsetSample(s, postOff);
    const r = offsetSample(s, -postOff);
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
    addBoardMesh(ctx, title, sub, s.x + s.dirX * 0.08, top + 6.1, s.z + s.dirZ * 0.08,
      Math.atan2(s.dirX, s.dirZ), 11.6, SIGN_GREEN, 0.44);
  };

  addGantry(0.13, 'S12 霁川绕城高速', '北岚 · 云岫 · 梦华');
  addGantry(0.41, '霁川北 · 青川', 'S12 霁川绕城高速 · 东行');
  addGantry(0.64, '松风 · 栖鹭湖', 'S12 霁川绕城高速 · 南环');
  addGantry(0.94, '霁川 · 云岫', 'S12 霁川绕城高速 · 出口');

  {
    const s = sampleAt(0.84);
    const top = s.y + getRoadTopOffset(road);
    const lateral = half + shoulder + 0.8;
    const left = { x: -s.dirZ, z: s.dirX };
    const makePillar = (lat: number, along: number): void => {
      const p = new THREE.Vector3(
        s.x + left.x * lat + s.dirX * along, top + 3.3, s.z + left.z * lat + s.dirZ * along,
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
      color: 0x2f8c9a, roughness: 0.45, metalness: 0.2,
      emissive: 0x0d3b42, emissiveIntensity: 0.35,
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
        s.x + left.x * edge * (lateral + 1.28), top + 6.98,
        s.z + left.z * edge * (lateral + 1.28),
      );
      trim.rotation.y = yaw;
      ctx.scene.add(trim);
    }
    const signalMat = new THREE.MeshStandardMaterial({
      color: 0x62e6a1, roughness: 0.3, emissive: 0x44e08c, emissiveIntensity: 0.7,
    });
    ctx.registerGlow(signalMat, 2.2, 0.7);
    for (const lat of [-7.4, -2.6, 2.6, 7.4]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.28), signalMat);
      box.position.set(s.x + left.x * lat, top + 6.35, s.z + left.z * lat);
      box.rotation.y = yaw;
      ctx.scene.add(box);
    }
    addBoardMesh(ctx, '霁川收费站', 'S12 霁川绕城高速 · 青川', s.x, top + 8.25, s.z,
      Math.atan2(-s.dirX, -s.dirZ), 8.2, SIGN_GREEN, 0.48);
    addBoardMesh(ctx, '霁川收费站', 'S12 霁川绕城高速 · 青川', s.x + s.dirX * 0.08, top + 8.25,
      s.z + s.dirZ * 0.08, Math.atan2(s.dirX, s.dirZ), 8.2, SIGN_GREEN, 0.48);
  }
}

// ---------------------------------------------------------------------------
// Qingluan bridge: white tied arch over the river
// ---------------------------------------------------------------------------
function buildQingluanBridge(ctx: StructureContext, lamps: LampField): void {
  const road = ROADS.find((item) => item.id === 'qingluan_bridge');
  if (!road) return;
  const style = getRoadStyle(road);
  const half = road.width / 2;
  const topOff = getRoadTopOffset(road);
  const nodes = road.nodes;
  const start = nodes[0];
  const end = nodes[nodes.length - 1];
  const dirX = end.x - start.x;
  const dirZ = end.z - start.z;
  const horizontal = Math.hypot(dirX, dirZ) || 1;
  const ux = dirX / horizontal;
  const uz = dirZ / horizontal;
  const px = -uz;
  const pz = ux;
  const nodeLen: number[] = [0];
  for (let i = 1; i < nodes.length; i++) {
    nodeLen.push(nodeLen[i - 1] + Math.hypot(nodes[i].x - nodes[i - 1].x, nodes[i].z - nodes[i - 1].z));
  }
  const total = nodeLen[nodeLen.length - 1] || 1;
  const deckY = (t: number): number => {
    const d = Math.max(0, Math.min(total, t * total));
    for (let i = 1; i < nodes.length; i++) {
      if (d <= nodeLen[i]) {
        const k = (d - nodeLen[i - 1]) / Math.max(0.001, nodeLen[i] - nodeLen[i - 1]);
        return nodes[i - 1].y + (nodes[i].y - nodes[i - 1].y) * k;
      }
    }
    return nodes[nodes.length - 1].y;
  };
  const archLift = 5.8;
  const offset = half + 0.5;
  const archMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d4, roughness: 0.62, metalness: 0.08 });
  const hangerMat = new THREE.MeshStandardMaterial({ color: 0xaeb5b4, roughness: 0.42, metalness: 0.55 });
  const archs: THREE.Mesh[] = [];
  for (const side of [-1, 1]) {
    const points: THREE.Vector3[] = [];
    for (let k = 0; k <= 36; k++) {
      const t = k / 36;
      const x = start.x + dirX * t + px * offset * side;
      const z = start.z + dirZ * t + pz * offset * side;
      const y = deckY(t) + topOff + archLift * Math.sin(Math.PI * t) ** 0.88;
      points.push(new THREE.Vector3(x, y, z));
    }
    const curve = new THREE.CatmullRomCurve3(points);
    const tube = new THREE.TubeGeometry(curve, 40, 0.52, 6, false);
    const arch = new THREE.Mesh(tube, archMat);
    arch.castShadow = true;
    arch.receiveShadow = true;
    archs.push(arch);
    ctx.scene.add(arch);
  }
  const hangers = new InstanceBatch();
  for (const side of [-1, 1]) {
    for (let k = 1; k < 15; k++) {
      const t = k / 15;
      const archY = deckY(t) + topOff + archLift * Math.sin(Math.PI * t) ** 0.88;
      const base = deckY(t) + topOff;
      if (archY - base < 0.5) continue;
      const x = start.x + dirX * t + px * offset * side;
      const z = start.z + dirZ * t + pz * offset * side;
      hangers.add(x, (archY + base) / 2, z, 0, 1, archY - base, 1);
    }
  }
  const hangerGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 6);
  const hangerMesh = hangers.build(hangerGeo, hangerMat, false, false);
  if (hangerMesh) ctx.scene.add(hangerMesh);

  // piers under the deck
  const concreteMat = new THREE.MeshStandardMaterial({ color: 0xc9c6ba, roughness: 0.78, metalness: 0.03 });
  for (const t of [0.24, 0.5, 0.76]) {
    const x = start.x + dirX * t;
    const z = start.z + dirZ * t;
    const deck = deckY(t) + topOff - 0.45;
    const ground = Math.min(getTerrainHeight(x, z), -2.0);
    const height = deck - ground;
    if (height < 2) continue;
    for (const side of [-1, 1]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(1.5, height, 2.5), concreteMat);
      col.position.set(x + px * side * 4.6, ground + height / 2, z + pz * side * 4.6);
      col.castShadow = col.receiveShadow = true;
      ctx.scene.add(col);
    }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(15.5, 0.85, 2.5), concreteMat);
    cap.position.set(x, deck, z);
    cap.rotation.y = Math.atan2(-uz, ux);
    cap.castShadow = true;
    ctx.scene.add(cap);
  }

  // railings
  const railMat = new THREE.MeshStandardMaterial({ color: 0xece7da, roughness: 0.55, metalness: 0.1 });
  const railBatch = new InstanceBatch();
  const postBatch = new InstanceBatch();
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i], b = nodes[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 0.3) continue;
    const nx = -(b.z - a.z) / len, nz = (b.x - a.x) / len;
    for (const side of [-1, 1]) {
      const ax = a.x + nx * (half + style.shoulderWidth + 0.08) * side;
      const az = a.z + nz * (half + style.shoulderWidth + 0.08) * side;
      const bx = b.x + nx * (half + style.shoulderWidth + 0.08) * side;
      const bz = b.z + nz * (half + style.shoulderWidth + 0.08) * side;
      const ay = a.y + topOff - style.shoulderDrop;
      const by = b.y + topOff - style.shoulderDrop;
      for (const h of [0.52, 1.02]) {
        railBatch.addBeam(new THREE.Vector3(ax, ay + h, az), new THREE.Vector3(bx, by + h, bz), 0.11, 0.14);
      }
      const posts = Math.max(1, Math.round(len / 4));
      for (let k = 0; k <= posts; k++) {
        const t = k / posts;
        postBatch.add(ax + (bx - ax) * t, ay + (by - ay) * t + 0.6, az + (bz - az) * t, 0, 0.16, 1.08, 0.16);
      }
    }
  }
  const railGeo = new THREE.BoxGeometry(1, 1, 1);
  const rails = railBatch.build(railGeo, railMat, false, true);
  const posts = postBatch.build(railGeo, railMat, true, true);
  if (rails) ctx.scene.add(rails);
  if (posts) ctx.scene.add(posts);

  // deck lamps
  for (let k = 1; k < 8; k++) {
    const t = k / 8;
    const s = samplePath(makePath(road), t * total);
    const y = s.y + topOff - style.shoulderDrop * 0.4;
    for (const side of [-1, 1]) {
      const p = offsetSample(s, side * (half + style.shoulderWidth + 0.5));
      addLamp(lamps, p.x, y, p.z, 4.1, -side * s.dirZ, side * s.dirX, 0.7);
    }
  }

  const signBase = getTerrainHeight(start.x, start.z + 10);
  for (const postX of [start.x + 1.8, start.x - 1.8]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 3.1, 6),
      new THREE.MeshStandardMaterial({ color: 0x3c3f3e, roughness: 0.6, metalness: 0.2 }));
    post.position.set(postX, signBase + 1.55, start.z + 8);
    post.castShadow = true;
    ctx.scene.add(post);
  }
  addBoardMesh(ctx, '青鸾桥', '霁江新虹 · 青鸾街', start.x, signBase + 3.15, start.z + 8.05, 0, 3.4, SIGN_DARK, 0.4);
  void archs;
}

// ---------------------------------------------------------------------------
// Tunnel portals
// ---------------------------------------------------------------------------
function buildTunnelPortals(ctx: StructureContext): void {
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
  for (let i = 0; i <= 18; i++) {
    const ang = Math.PI - (i / 18) * Math.PI;
    hole.lineTo(Math.cos(ang) * innerHalf, spring + Math.sin(ang) * rise);
  }
  hole.lineTo(innerHalf, -0.7);
  hole.closePath();
  shape.holes.push(hole);
  const portalGeo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  portalGeo.computeVertexNormals();
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0x827c70, roughness: 0.92, metalness: 0.02, flatShading: true,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x9b9484, roughness: 0.86, metalness: 0.03, flatShading: true });
  const keystoneMat = new THREE.MeshStandardMaterial({ color: 0xb6a98c, roughness: 0.8 });
  const cyanMat = new THREE.MeshStandardMaterial({
    color: 0x8be7f2, roughness: 0.3, metalness: 0.1, emissive: 0x4ad2e6, emissiveIntensity: 0.65,
  });
  ctx.registerGlow(cyanMat, 2.0, 0.65);

  const makePortal = (portalZ: number, facing: number, ground: number, titleSub: string): void => {
    const portal = new THREE.Mesh(portalGeo, stoneMat);
    portal.position.set(centerX, ground, portalZ);
    portal.castShadow = true;
    portal.receiveShadow = true;
    ctx.scene.add(portal);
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
  makePortal(startZ - depth, -1, floorStartY, '北岚山 · 云雾茶垄');
  makePortal(endZ - 0.8, 1, floorEndY, '青岚山 · 云雾茶垄');

  const fallMat = new THREE.MeshStandardMaterial({
    color: 0xaeeaf4, roughness: 0.2, metalness: 0.05, emissive: 0x4bbdd2,
    emissiveIntensity: 0.45, transparent: true, opacity: 0.62, depthWrite: false,
  });
  ctx.registerGlow(fallMat, 0.9, 0.45);
  for (const side of [-1, 1]) {
    const fallX = centerX + side * (outerHalf + 2.1);
    const fallZ = endZ + 1.7;
    const fall = new THREE.Mesh(new THREE.BoxGeometry(1.8, 11.5, 0.42), fallMat);
    fall.position.set(fallX, floorEndY + 5.75, fallZ);
    ctx.scene.add(fall);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x4b4b45, roughness: 0.96, flatShading: true });
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(3.6, 0), rockMat);
    rock.position.set(fallX + side * 2.3, floorEndY + 2.6, fallZ - 1.5);
    rock.scale.set(0.9, 1.7, 0.8);
    rock.rotation.set(0.1, side * 0.7, 0.2);
    ctx.scene.add(rock);
    const pool = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 3.4, 0.3, 9), fallMat);
    pool.position.set(fallX, floorEndY + 0.12, fallZ + 1.9);
    ctx.scene.add(pool);
  }

  const northBase = getTerrainHeight(centerX + 15.2, startZ - 4);
  addBoardMesh(ctx, '岚山盘道', '青岚山 · 云雾茶垄', centerX + 15.2, northBase + 2.9, startZ - 4,
    Math.PI, 3.5, SIGN_GREEN, 0.34);
}

// ---------------------------------------------------------------------------
// Stadium at the east shore of Qilu Lake
// ---------------------------------------------------------------------------
function buildStadium(ctx: StructureContext): void {
  const cx = ANCHORS.stadium.x;
  const cz = ANCHORS.stadium.z;
  const baseY = getTerrainHeight(cx, cz);
  const group = new THREE.Group();
  group.position.set(cx, baseY, cz);
  group.scale.set(0.68, 1, 0.68);
  const fieldMat = new THREE.MeshStandardMaterial({ color: 0x4d8a45, roughness: 0.95 });
  const field = new THREE.Mesh(new THREE.CircleGeometry(19, 40), fieldMat);
  field.rotation.x = -Math.PI / 2;
  field.scale.set(1, 0.64, 1);
  field.position.y = 0.12;
  field.receiveShadow = true;
  group.add(field);
  const stepMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c4, roughness: 0.88 });
  const seatMat = new THREE.MeshStandardMaterial({ color: 0xc4bdb0, roughness: 0.9 });
  const stepHeight = 3.1;
  const innerR = 20;
  for (let i = 0; i < 4; i++) {
    const r = innerR + i * 3.2;
    const topY = stepHeight * (i + 1);
    const wall = new THREE.Mesh(new THREE.CylinderGeometry(r, r, stepHeight, 44, 1, true),
      i % 2 === 0 ? stepMat : seatMat);
    wall.scale.set(1, 1, 0.64);
    wall.position.y = topY - stepHeight / 2;
    wall.castShadow = true;
    wall.receiveShadow = true;
    group.add(wall);
    const tread = new THREE.Mesh(new THREE.RingGeometry(r, r + 3.2, 44), seatMat);
    tread.rotation.x = -Math.PI / 2;
    tread.scale.set(1, 0.64, 1);
    tread.position.y = topY;
    tread.receiveShadow = true;
    group.add(tread);
  }
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0xe9e4d8, roughness: 0.5, metalness: 0.25, side: THREE.DoubleSide,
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
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x3c4240, roughness: 0.5, metalness: 0.5 });
  const floodMat = new THREE.MeshStandardMaterial({
    color: 0xfff2cf, roughness: 0.3, emissive: 0xffe9b0, emissiveIntensity: 0.35,
  });
  ctx.registerGlow(floodMat, 2.4, 0.35);
  for (const [mx, mz] of [[innerR + 2, 0], [-innerR - 2, 0], [0, (innerR + 2) * 0.64], [0, -(innerR + 2) * 0.64]]) {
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
  const signBase = getTerrainHeight(cx, cz - 30);
  addBoardMesh(ctx, '霁川体育中心', '栖鹭湖东岸体育中心', cx, signBase + 2.7, cz - 30, 0, 5.6, SIGN_BLUE, 0.3);
}

export function buildCityStructures(ctx: StructureContext): void {
  buildCityBuildings(ctx);
  buildCampuses(ctx);
  buildHighwayFurniture(ctx);
  buildBridgeSupports(ctx);
  const lamps: LampField = { pole: new InstanceBatch(), arm: new InstanceBatch(), bulb: new InstanceBatch() };
  buildQingluanBridge(ctx, lamps);
  buildStreetLampsAndSigns(ctx, lamps);
  buildTunnelPortals(ctx);
  buildStadium(ctx);
  buildPowerLines(ctx);
}
