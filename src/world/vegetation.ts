import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Deterministic generator so every refresh (and every test run) grows the same
// forest. Trees have a ground-anchored local origin and dense, opaque 3D leaf
// clusters so they never collapse to paper-thin cards when viewed from below.
function makeRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 程序化树皮纹理：birch（浅灰白 + 横向皮孔深色短划）或
 * 深棕（纵向条纹 + 裂纹），让树干不再是纯色塑料棒。
 */
export function createBarkTexture(style: 'birch' | 'dark'): THREE.CanvasTexture {
  const w = 64;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = style === 'birch' ? '#dcd8cc' : '#6b5238';
  ctx.fillRect(0, 0, w, h);

  const rng = makeRng(style === 'birch' ? 5150 : 5151);
  for (let i = 0; i < 80; i++) {
    const x = rng() * w;
    const shade = style === 'birch'
      ? `rgba(120,116,106,${0.05 + rng() * 0.08})`
      : `rgba(30,20,12,${0.08 + rng() * 0.1})`;
    ctx.fillStyle = shade;
    ctx.fillRect(x, 0, 1 + rng() * 2, h);
  }
  const marks = style === 'birch' ? 90 : 70;
  for (let i = 0; i < marks; i++) {
    const x = rng() * w;
    const y = rng() * h;
    const mw = 3 + rng() * 8;
    ctx.fillStyle = style === 'birch'
      ? `rgba(58,56,50,${0.35 + rng() * 0.35})`
      : `rgba(22,14,8,${0.3 + rng() * 0.35})`;
    ctx.fillRect(x, y, mw, 1 + rng() * 1.6);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

export interface TreeVariant {
  trunk: THREE.BufferGeometry;
  crown: THREE.BufferGeometry;
  /** Visual tree height from the ground origin, before instance scaling. */
  height: number;
  /** Trunk radius at ground level, before instance scaling. */
  trunkRadius: number;
  /** Approximate horizontal crown radius at scale 1. */
  crownRadius: number;
}

type Rng = () => number;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

function nonIndexed(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  return geometry.index ? geometry.toNonIndexed() : geometry;
}

const LEAF_CORE_SOURCE = nonIndexed(new THREE.IcosahedronGeometry(1, 0));
const LEAF_SPRAY_SOURCE = nonIndexed(new THREE.TetrahedronGeometry(1, 0));
const PINE_CLUSTER_SOURCE = nonIndexed(new THREE.OctahedronGeometry(1, 0));

interface LeafAccumulator {
  positions: number[];
  normals: number[];
  colors: number[];
}

function addLeafBlob(
  acc: LeafAccumulator,
  source: THREE.BufferGeometry,
  center: THREE.Vector3,
  scale: THREE.Vector3,
  quaternion: THREE.Quaternion,
  tone: number,
  rng: Rng,
): void {
  const matrix = new THREE.Matrix4().compose(center, quaternion, scale);
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
  const pos = source.attributes.position as THREE.BufferAttribute;
  const nor = source.attributes.normal as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
    n.fromBufferAttribute(nor, i).applyMatrix3(normalMatrix).normalize();
    acc.positions.push(v.x, v.y, v.z);
    acc.normals.push(n.x, n.y, n.z);
    // The source primitives are unit-sized around the origin, so local Y is
    // an easy top-light / underside-dark gradient; a little per-vertex jitter
    // makes each low-poly facet read as an individual leaf spray.
    const localY = pos.getY(i);
    const value = THREE.MathUtils.clamp(
      tone + localY * 0.11 + (rng() - 0.5) * 0.09,
      0.42,
      1.0,
    );
    acc.colors.push(value * 1.015, value, value * 0.975);
  }
}

function leafGeometry(acc: LeafAccumulator): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(acc.positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(acc.normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(acc.colors, 3));
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}

function randomQuaternion(rng: Rng): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(
    rng() * Math.PI * 2, rng() * Math.PI * 2, rng() * Math.PI * 2,
  ));
}

function addBarkTube(
  parts: THREE.BufferGeometry[],
  a: THREE.Vector3,
  b: THREE.Vector3,
  radiusA: number,
  radiusB: number,
  radialSegments: number,
): void {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  if (len < 0.01) return;
  dir.multiplyScalar(1 / len);
  const geo = new THREE.CylinderGeometry(
    Math.max(0.012, radiusB), Math.max(0.012, radiusA), len,
    radialSegments, 1, true,
  );
  const q = new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  geo.applyMatrix4(new THREE.Matrix4().compose(mid, q, new THREE.Vector3(1, 1, 1)));
  parts.push(geo);
}

function directionFromAngles(azimuth: number, elevation: number): THREE.Vector3 {
  const horizontal = Math.cos(elevation);
  return new THREE.Vector3(
    Math.cos(azimuth) * horizontal,
    Math.sin(elevation),
    Math.sin(azimuth) * horizontal,
  );
}

/**
 * A rough, gently bending branch made of tapered tube segments. Returns the
 * sampled path so the crown builder can put leaf clusters on its outer half.
 */
function addBranch(
  trunkParts: THREE.BufferGeometry[],
  start: THREE.Vector3,
  direction: THREE.Vector3,
  length: number,
  radiusBase: number,
  radiusTip: number,
  segments: number,
  radialSegments: number,
  rng: Rng,
  bend: number,
  upBend: number,
): { points: THREE.Vector3[]; radiusAtTip: number } {
  const points: THREE.Vector3[] = [start.clone()];
  const dir = direction.clone().normalize();
  let cur = start.clone();
  let radius = radiusBase;
  for (let s = 0; s < segments; s++) {
    const t = (s + 1) / segments;
    const nextRadius = radiusBase + (radiusTip - radiusBase) * t;
    const end = cur.clone().addScaledVector(dir, length / segments);
    addBarkTube(trunkParts, cur, end, radius, nextRadius, radialSegments);
    // Keep the spine attached to the parent branch start and bend gradually.
    const axis = new THREE.Vector3(rng() * 2 - 1, (rng() - 0.5) * 0.7, rng() * 2 - 1);
    if (axis.lengthSq() > 1e-4) {
      axis.normalize();
      dir.applyAxisAngle(axis, (rng() - 0.5) * bend);
    }
    dir.y += upBend;
    dir.normalize();
    cur = end;
    radius = nextRadius;
    points.push(cur.clone());
  }
  return { points, radiusAtTip: radius };
}

function samplePolylineY(points: THREE.Vector3[], y: number): THREE.Vector3 {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    if (y <= b.y || i === points.length - 1) {
      const span = b.y - a.y;
      const t = Math.abs(span) < 1e-4 ? 0 : THREE.MathUtils.clamp((y - a.y) / span, 0, 1);
      return new THREE.Vector3().lerpVectors(a, b, t);
    }
  }
  return points[points.length - 1].clone();
}

function finishTrunk(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  if (merged) {
    merged.computeBoundingSphere();
    return merged;
  }
  // Defensive fallback: should never happen with the uniform cylinder parts.
  return new THREE.BufferGeometry();
}

interface BranchPath {
  start: THREE.Vector3;
  points: THREE.Vector3[];
}

/**
 * Broadleaf / birch: visible forked trunk and branches, rounded crown built
 * from irregular low-poly cores plus individual tetrahedral leaf sprays.
 */
function buildBroadleaf(kind: 'broadleaf' | 'birch', seed: number): TreeVariant {
  const rng = makeRng(seed);
  const isBirch = kind === 'birch';
  const height = (isBirch ? 8.6 : 8.2) + rng() * (isBirch ? 3.0 : 2.8);
  const trunkTop = height * (isBirch ? 0.53 : 0.5) + rng() * 0.4;
  const baseRadius = (isBirch ? 0.32 : 0.46) + rng() * 0.12;
  const topRadius = 0.09 + rng() * 0.035;
  const leanX = (rng() - 0.5) * 0.65;
  const leanZ = (rng() - 0.5) * 0.65;

  const trunkParts: THREE.BufferGeometry[] = [];
  const spine = [
    new THREE.Vector3(0, -1.0, 0),
    new THREE.Vector3(leanX * 0.25, trunkTop * 0.3, leanZ * 0.25),
    new THREE.Vector3(leanX * 0.65, trunkTop * 0.66, leanZ * 0.65),
    new THREE.Vector3(leanX, trunkTop, leanZ),
  ];
  const spineRadii = [baseRadius, baseRadius * 0.8, baseRadius * 0.58, topRadius];
  for (let i = 0; i < spine.length - 1; i++) {
    addBarkTube(trunkParts, spine[i], spine[i + 1], spineRadii[i], spineRadii[i + 1], 6);
  }

  const branchCount = (isBirch ? 7 : 6) + Math.floor(rng() * 3);
  const branches: BranchPath[] = [];
  const twigTips: THREE.Vector3[] = [];
  for (let i = 0; i < branchCount; i++) {
    const frac = 0.28 + (i / Math.max(1, branchCount - 1)) * 0.66;
    const start = samplePolylineY(spine, Math.min(trunkTop - 0.05, trunkTop * frac));
    const azimuth = i * 2.39996 + rng() * 0.85 + (isBirch ? 0.4 : 0);
    const elevation = (isBirch ? 0.62 : 0.48) + frac * (isBirch ? 0.35 : 0.42) + rng() * 0.18;
    const dir = directionFromAngles(azimuth, elevation);
    const length = (isBirch ? 2.0 : 2.5) + rng() * 1.15 + (1 - frac) * 0.5;
    const radiusBase = baseRadius * (0.3 - frac * 0.08) + 0.015;
    const branch = addBranch(
      trunkParts, start, dir, length, radiusBase, 0.022, 2, 4, rng,
      0.32 + rng() * 0.22, 0.025,
    );
    branches.push({ start, points: branch.points });
    // A secondary fork off the middle of roughly half the branches.
    if (rng() < 0.6 && branch.points.length > 1) {
      const mid = branch.points[1];
      const twigDir = directionFromAngles(azimuth + (rng() - 0.5) * 1.5, elevation + 0.2 + rng() * 0.2);
      const twig = addBranch(
        trunkParts, mid, twigDir, length * (0.3 + rng() * 0.22),
        radiusBase * 0.48, 0.015, 1, 3, rng, 0.18, 0.03,
      );
      if (twigTips.length < 2) twigTips.push(twig.points[twig.points.length - 1]);
    }
  }

  const leafAcc: LeafAccumulator = { positions: [], normals: [], colors: [] };
  const lobes: { center: THREE.Vector3; radius: number }[] = [];
  for (const branch of branches) {
    const tip = branch.points[branch.points.length - 1];
    lobes.push({
      center: tip.clone().add(new THREE.Vector3((rng() - 0.5) * 0.35, (rng() - 0.5) * 0.3, (rng() - 0.5) * 0.35)),
      radius: (isBirch ? 1.02 : 1.15) + rng() * 0.5,
    });
  }
  for (const tip of twigTips) {
    lobes.push({ center: tip.clone(), radius: 0.8 + rng() * 0.35 });
  }
  // Rounded top tuft and two low side fillers.
  lobes.push({
    center: new THREE.Vector3(leanX, trunkTop + (height - trunkTop) * 0.36, leanZ),
    radius: 1.2 + rng() * 0.38,
  });
  for (let filler = 0; filler < 2; filler++) {
    const a = rng() * Math.PI * 2;
    lobes.push({
      center: new THREE.Vector3(
        Math.cos(a) * 1.15 + leanX * 0.4,
        trunkTop * 0.8 + rng() * 0.25,
        Math.sin(a) * 1.15 + leanZ * 0.4,
      ),
      radius: 0.86 + rng() * 0.3,
    });
  }
  // Keep the silhouette from becoming a perfectly regular ball: sort lobes
  // by height and alternate compact and airy clusters.
  let maxY = trunkTop;
  let maxR = 0;
  for (let li = 0; li < lobes.length; li++) {
    const lobe = lobes[li];
    const tone = THREE.MathUtils.lerp(0.78, 0.98, THREE.MathUtils.clamp(lobe.center.y / (height * 0.95), 0, 1));
    const count = rng() < 0.24 ? 2 : 1;
    for (let c = 0; c < count; c++) {
      const off = new THREE.Vector3(
        (rng() - 0.5) * lobe.radius * 0.55,
        (rng() - 0.5) * lobe.radius * 0.35,
        (rng() - 0.5) * lobe.radius * 0.55,
      );
      const scale = new THREE.Vector3(
        lobe.radius * (0.82 + rng() * 0.27),
        lobe.radius * (0.68 + rng() * 0.23),
        lobe.radius * (0.82 + rng() * 0.27),
      );
      addLeafBlob(leafAcc, LEAF_CORE_SOURCE, lobe.center.clone().add(off), scale,
        randomQuaternion(rng), tone - c * 0.05, rng);
    }
    const sprays = 1 + (rng() < 0.38 ? 1 : 0);
    for (let s = 0; s < sprays; s++) {
      const a = rng() * Math.PI * 2;
      const beside = lobe.radius * (0.5 + rng() * 0.45);
      const center = new THREE.Vector3(
        lobe.center.x + Math.cos(a) * beside,
        lobe.center.y + (rng() - 0.45) * lobe.radius * 0.65,
        lobe.center.z + Math.sin(a) * beside,
      );
      const size = 0.34 + rng() * 0.34;
      addLeafBlob(leafAcc, LEAF_SPRAY_SOURCE, center,
        new THREE.Vector3(size * (0.75 + rng() * 0.5), size * (0.7 + rng() * 0.6), size),
        randomQuaternion(rng), tone - 0.04, rng);
    }
    maxY = Math.max(maxY, lobe.center.y + lobe.radius);
    maxR = Math.max(maxR, Math.hypot(lobe.center.x, lobe.center.z) + lobe.radius);
  }

  return {
    trunk: finishTrunk(trunkParts),
    crown: leafGeometry(leafAcc),
    height: maxY + 0.15,
    trunkRadius: baseRadius * 1.08,
    crownRadius: maxR,
  };
}

/**
 * Pine: whorls of tapered branches around a tall trunk; each branch carries
 * chunky opaque needle clusters (octahedra and tetra sprays) instead of flat
 * needle cards so the crown has volume from below, above and from the side.
 */
function buildPine(seed: number): TreeVariant {
  const rng = makeRng(seed);
  const height = 10.2 + rng() * 3.4;
  const trunkTop = height * 0.92;
  const baseRadius = 0.4 + rng() * 0.12;
  const leanX = (rng() - 0.5) * 0.45;
  const leanZ = (rng() - 0.5) * 0.45;

  const trunkParts: THREE.BufferGeometry[] = [];
  const spine = [
    new THREE.Vector3(0, -1.0, 0),
    new THREE.Vector3(leanX * 0.25, height * 0.28, leanZ * 0.25),
    new THREE.Vector3(leanX * 0.7, height * 0.6, leanZ * 0.7),
    new THREE.Vector3(leanX, trunkTop, leanZ),
  ];
  const radii = [baseRadius, baseRadius * 0.7, baseRadius * 0.38, 0.055];
  for (let i = 0; i < spine.length - 1; i++) {
    addBarkTube(trunkParts, spine[i], spine[i + 1], radii[i], radii[i + 1], 5);
  }

  const leafAcc: LeafAccumulator = { positions: [], normals: [], colors: [] };
  let maxR = 0;
  const whorls = 5 + Math.floor(rng() * 2);
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1);
    const h = height * (0.22 + t * 0.62);
    const start = samplePolylineY(spine, h);
    const elevation = 0.12 - t * 0.24 - rng() * 0.08;
    const branchCount = Math.max(3, Math.round(5.2 - t * 2.2 + rng() * 0.5));
    for (let b = 0; b < branchCount; b++) {
      const azimuth = (b / branchCount) * Math.PI * 2 + w * 0.63 + rng() * 0.35;
      const dir = directionFromAngles(azimuth, elevation + (rng() - 0.5) * 0.14);
      const length = (1 - t * 0.7) * (2.55 + rng() * 0.75) + 0.4;
      const branch = addBranch(
        trunkParts, start, dir, length, (0.085 + (1 - t) * 0.065), 0.018,
        1, 3, rng, 0.16, -0.055,
      );
      const points = branch.points;
      // Inner and outer needle masses per bough.
      for (const [k, scaleMul] of [[0, 1.0], [1, 0.62]] as const) {
        const p = k === 0
          ? points[points.length - 1].clone().lerp(points[points.length - 2], 0.32)
          : points[points.length - 1].clone();
        const size = (0.82 + (1 - t) * 0.38) * scaleMul + rng() * 0.16;
        const tone = 0.76 + (1 - t) * 0.16 + rng() * 0.06;
        const dirFrom = points[Math.max(0, points.length - 2)].clone().sub(points[points.length - 1]);
        if (dirFrom.lengthSq() < 1e-4) dirFrom.copy(dir);
        const q = new THREE.Quaternion().setFromUnitVectors(X_AXIS, dirFrom.normalize());
        addLeafBlob(leafAcc, PINE_CLUSTER_SOURCE, p,
          new THREE.Vector3(size * (k === 0 ? 1.25 : 1.0), size * 0.62, size * 0.92),
          q, tone, rng);
        addLeafBlob(leafAcc, LEAF_SPRAY_SOURCE, p.clone().add(new THREE.Vector3(
          (rng() - 0.5) * size, -size * 0.32, (rng() - 0.5) * size,
        )), new THREE.Vector3(size * 0.75, size * 1.05, size * 0.65),
        randomQuaternion(rng), tone - 0.04, rng);
        maxR = Math.max(maxR, Math.hypot(p.x, p.z) + size);
      }
    }
  }
  // Tall, soft apex built from a few upright needle masses.
  for (let k = 0; k < 3; k++) {
    const y = height * (0.86 + k * 0.055);
    const size = 0.62 + (1 - k * 0.2) * 0.25 + rng() * 0.1;
    addLeafBlob(leafAcc, PINE_CLUSTER_SOURCE, new THREE.Vector3(
      leanX * 0.9 + (rng() - 0.5) * 0.18, y, leanZ * 0.9 + (rng() - 0.5) * 0.18,
    ), new THREE.Vector3(size * 0.72, size * 0.8, size * 0.72),
    randomQuaternion(rng), 0.95, rng);
  }

  return {
    trunk: finishTrunk(trunkParts),
    crown: leafGeometry(leafAcc),
    height: height + 0.2,
    trunkRadius: baseRadius * 1.08,
    crownRadius: maxR,
  };
}

export function createTreeVariant(kind: 'broadleaf' | 'birch' | 'pine', seed: number): TreeVariant {
  if (kind === 'pine') return buildPine(seed);
  return buildBroadleaf(kind, seed);
}

/**
 * Opaque low-poly undergrowth mound. The origin sits at ground level; used
 * for roadside shrubs, forest understorey and tea rows.
 */
export function createShrubGeometry(seed: number): THREE.BufferGeometry {
  const rng = makeRng(seed);
  const acc: LeafAccumulator = { positions: [], normals: [], colors: [] };
  const clumps = 4 + Math.floor(rng() * 3);
  for (let i = 0; i < clumps; i++) {
    const a = rng() * Math.PI * 2;
    const r = i === 0 ? 0 : 0.35 + rng() * 0.5;
    const center = new THREE.Vector3(Math.cos(a) * r, 0.55 + rng() * 0.38, Math.sin(a) * r);
    const size = 0.52 + rng() * 0.26;
    addLeafBlob(acc, LEAF_CORE_SOURCE, center,
      new THREE.Vector3(size * (0.9 + rng() * 0.35), size * (0.7 + rng() * 0.25), size * (0.9 + rng() * 0.35)),
      randomQuaternion(rng), 0.82 + rng() * 0.14, rng);
    for (let s = 0; s < 2; s++) {
      addLeafBlob(acc, LEAF_SPRAY_SOURCE, new THREE.Vector3(
        center.x + (rng() - 0.5) * 0.8,
        center.y + (rng() - 0.5) * 0.45,
        center.z + (rng() - 0.5) * 0.8,
      ), new THREE.Vector3(size * 0.55, size * 0.6, size * 0.55),
      randomQuaternion(rng), 0.78 + rng() * 0.12, rng);
    }
  }
  return leafGeometry(acc);
}

/**
 * A loose, low tea bush mound for the mountain tea rows. Kept separate from
 * the generic shrub so rows can be scaled tighter without changing silhouettes.
 */
export function createTeaBushGeometry(seed: number): THREE.BufferGeometry {
  const rng = makeRng(seed);
  const acc: LeafAccumulator = { positions: [], normals: [], colors: [] };
  for (let i = 0; i < 6; i++) {
    const a = rng() * Math.PI * 2;
    const r = 0.2 + rng() * 0.42;
    addLeafBlob(acc, LEAF_CORE_SOURCE, new THREE.Vector3(Math.cos(a) * r, 0.42 + rng() * 0.32, Math.sin(a) * r),
      new THREE.Vector3(0.42 + rng() * 0.18, 0.32 + rng() * 0.18, 0.42 + rng() * 0.18),
      randomQuaternion(rng), 0.8 + rng() * 0.12, rng);
  }
  return leafGeometry(acc);
}

// 20 片/簇。低矮柔和的草：细叶、约 0.35m 高、叶尖微亮——
// 视觉焦点留给树冠与路面上的斑驳树影，草只做平滑的衬托。
export function meadowPatch(): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], normals: number[] = [];
  for (let i = 0; i < 20; i++) {
    const group = Math.floor(i / 5) * 2.4;
    const angle = i * 2.4;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const x = Math.cos(group) * 0.65 + dx * 0.16;
    const z = Math.sin(group) * 0.65 + dz * 0.16;
    const h = 0.3 + 0.13 * Math.sin(i * 7.3);
    positions.push(x - dz * 0.038, 0, z + dx * 0.038, x + dz * 0.038, 0, z - dx * 0.038,
      x + dx * 0.15, h, z + dz * 0.15);
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    colors.push(1, 1, 1, 1, 1, 1, 1.18, 1.12, 1.05);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}
