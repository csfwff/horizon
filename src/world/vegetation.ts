import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// 确定性小随机数（几何生成必须可复现，否则每次刷新树形都变）。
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
  // 纵向明暗条纹（树皮的竖向纤维感）。
  for (let i = 0; i < 80; i++) {
    const x = rng() * w;
    const shade = style === 'birch'
      ? `rgba(120,116,106,${0.05 + rng() * 0.08})`
      : `rgba(30,20,12,${0.08 + rng() * 0.1})`;
    ctx.fillStyle = shade;
    ctx.fillRect(x, 0, 1 + rng() * 2, h);
  }
  // 横向细节：birch 是深色皮孔短划，dark 是裂纹短划。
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

/**
 * 点彩式“碎点树叶簇”贴图：透明画布上散布 60~100 个极小的纯白圆点，
 * 中心密集（径向 ^0.6 偏置）、边缘稀疏散落独立小点——透气、毛茸茸
 * 的油画点彩感，绝不连成实心一块。
 */
export function createLeafClusterTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#ffffff';

  const rng = makeRng(20260101);
  // 大块点彩（对照 AOR 近景：每颗色斑 0.2~0.5m，颗颗可读）：
  // 中心大斑铺实，边缘大颗粒渐小渐散——不是细沙点。
  for (let i = 0; i < 14; i++) {
    const cx = 128 + (rng() - 0.5) * 88;
    const cy = 124 + (rng() - 0.5) * 76;
    ctx.beginPath();
    ctx.arc(cx, cy, 15 + rng() * 7, 0, Math.PI * 2);
    ctx.fill();
  }
  // 55~75 颗大碎斑：径向按 ^0.6 偏内密外疏。
  const dots = 55 + Math.floor(rng() * 20);
  for (let i = 0; i < dots; i++) {
    const angle = rng() * Math.PI * 2;
    const rad = 96 * Math.pow(rng(), 0.6);
    const cx = 128 + Math.cos(angle) * rad;
    const cy = 126 + Math.sin(angle) * rad * 0.85;
    const inner = 1 - rad / 106;
    const r = 7 + rng() * 6 + inner * 6;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * 白桦风格枝干：细长的浅色主干 + 3~5 根粗壮上伸的树杈。
 * 杈子从主干中下部就分出、张角大、末端伸进树冠体积里，
 * 从冠下和侧面都能看到分杈结构，而不是一根直杆。
 */
export function birchTrunk(): THREE.BufferGeometry {
  const rng = makeRng(9091);
  const parts: THREE.BufferGeometry[] = [];
  // 主干：细长微锥（底 0.24 → 顶 0.15），高 4.6。
  parts.push(new THREE.CylinderGeometry(0.15, 0.24, 4.6, 6).translate(0, 2.3, 0));
  // 3~5 根主杈：从主干 1.4~2.8m 处分出，斜向上 35°~70°，粗细可观。
  const branchCount = 3 + Math.floor(rng() * 3);
  for (let b = 0; b < branchCount; b++) {
    const baseY = 1.4 + rng() * 1.4;
    const len = 1.9 + rng() * 1.2;
    const tilt = 0.55 + rng() * 0.5;
    const azimuth = (b / branchCount) * Math.PI * 2 + rng() * 1.2;
    const branch = new THREE.CylinderGeometry(0.055, 0.1, len, 5)
      .translate(0, len / 2, 0)
      .rotateZ(tilt)
      .rotateY(azimuth)
      .translate(0, baseY, 0);
    parts.push(branch);
    // 主杈中段再分一根细枝，形成真正的“杈”结构。
    if (rng() < 0.6) {
      const twigLen = len * 0.55;
      const twig = new THREE.CylinderGeometry(0.03, 0.055, twigLen, 4)
        .translate(0, twigLen / 2, 0)
        .rotateZ(tilt * 1.35)
        .rotateY(azimuth + 0.9 + rng() * 0.6)
        .translate(0, baseY + len * 0.45, 0);
      parts.push(twig);
    }
  }
  return mergeGeometries(parts);
}

/**
 * 点彩叶卡树冠：在 4 个错落球形区域内撒 32~56 张随机朝向的小面片，
 * 径向按 sqrt 偏置（内密外疏）。法线 = normalize(vertexPos - canopyCenter)
 * 的球形法线，整冠明暗如云团；顶点色做树顶亮暖/树底暗冷的渐变。
 */
export function broadleafCrown(): THREE.BufferGeometry {
  const rng = makeRng(1337);
  // [x, y, z, 半径]——树冠体积的错落球形区域（冠大而饱满，≈树高）。
  const lobes = [
    [0, 0.7, 0, 2.7],
    [-1.5, -0.3, 0.6, 1.95],
    [1.35, -0.4, 1.0, 1.9],
    [0.4, -0.2, -1.5, 1.95],
  ];
  const canopyCenter = new THREE.Vector3(0, 0.3, 0);
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const dir = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up2 = new THREE.Vector3();
  const toCenter = new THREE.Vector3();

  for (const [lx, ly, lz, lr] of lobes) {
    const cards = 8 + Math.floor(rng() * 7); // 每团 8~14 张，共 32~56 张
    for (let c = 0; c < cards; c++) {
      // sqrt 偏置：卡片聚集在球形区域内侧，外缘自然稀疏（点彩的外疏内密）。
      dir.set(rng() * 2 - 1, rng() * 1.6 - 0.55, rng() * 2 - 1).normalize();
      const r = lr * (0.25 + Math.sqrt(rng()) * 0.75);
      const px = lx + dir.x * r;
      const py = ly + dir.y * r * 0.86;
      const pz = lz + dir.z * r;
      right.set(rng() * 2 - 1, (rng() - 0.5) * 0.7, rng() * 2 - 1).normalize();
      up2.copy(right).cross(dir).normalize();
      const size = 1.7 + rng() * 1.1; // 大叶卡 → 宽而低垂的冠
      const hw = size * 0.5;
      const corners = [
        [-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw],
      ];
      const base = positions.length / 3;
      for (const [cu, cv] of corners) {
        const vx = px + right.x * cu + up2.x * cv;
        const vy = py + right.y * cu + up2.y * cv;
        const vz = pz + right.z * cu + up2.z * cv;
        positions.push(vx, vy, vz);
        toCenter.set(vx - canopyCenter.x, vy - canopyCenter.y, vz - canopyCenter.z).normalize();
        normals.push(toCenter.x, toCenter.y, toCenter.z);
        const yn = THREE.MathUtils.clamp((vy + 2.2) / 4.6, 0, 1);
        const tone = 0.8 + yn * 0.3;
        colors.push(tone * (1 + 0.09 * yn), tone, tone * (1.05 - 0.12 * yn));
        uvs.push((cu + hw) / size, (cv + hw) / size);
      }
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

/**
 * 针叶树冠 v3：彻底放弃实心锥体（塑料玩具感的根源）。锥形轮廓由
 * 4 层“辐射状斜向下的小叶卡”堆叠而成——每层 8~14 张卡片沿圆环
 * 向外下倾排布，再加顶部竖簇与内部填充卡。
 * 与阔叶冠同语言：点彩贴图 + 球形法线（normalize(v - 冠心)）
 * + 顶亮底暗纵向渐变。
 */
export function pineCrown(): THREE.BufferGeometry {
  const rng = makeRng(4242);
  const canopyCenter = new THREE.Vector3(0, 0.2, 0);
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const dir = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up2 = new THREE.Vector3();
  const toCenter = new THREE.Vector3();

  const pushCard = (
    px: number, py: number, pz: number,
    dx: number, dy: number, dz: number,
    size: number,
  ): void => {
    dir.set(dx, dy, dz).normalize();
    right.set(-dir.z, 0, dir.x).normalize(); // 切向
    if (right.lengthSq() < 0.5) right.set(1, 0, 0);
    up2.copy(right).cross(dir).normalize();
    const hw = size * 0.5;
    const corners: [number, number][] = [
      [-hw, -hw], [hw, -hw], [hw, hw], [-hw, hw],
    ];
    const base = positions.length / 3;
    for (const [cu, cv] of corners) {
      const vx = px + right.x * cu + up2.x * cv;
      const vy = py + right.y * cu + up2.y * cv;
      const vz = pz + right.z * cu + up2.z * cv;
      positions.push(vx, vy, vz);
      toCenter.set(vx - canopyCenter.x, vy - canopyCenter.y, vz - canopyCenter.z).normalize();
      normals.push(toCenter.x, toCenter.y, toCenter.z);
      const yn = THREE.MathUtils.clamp((vy + 2.6) / 5.2, 0, 1);
      const tone = 0.78 + yn * 0.32;
      colors.push(tone * (1 + 0.08 * yn), tone, tone * (1.05 - 0.12 * yn));
      uvs.push((cu + hw) / size, (cv + hw) / size);
    }
    indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // 4 层辐射叶卡：层高与半径递减 → 锥形轮廓；卡片朝外下倾。
  const tiers = [
    { y: -1.75, r: 2.5, n: 14, size: 1.55 },
    { y: -0.5, r: 2.0, n: 12, size: 1.35 },
    { y: 0.7, r: 1.55, n: 10, size: 1.2 },
    { y: 1.75, r: 1.05, n: 8, size: 1.05 },
  ];
  for (const tier of tiers) {
    for (let i = 0; i < tier.n; i++) {
      const ang = (i / tier.n) * Math.PI * 2 + rng() * 0.55;
      const rad = tier.r * (0.6 + rng() * 0.45);
      pushCard(
        Math.cos(ang) * rad,
        tier.y + (rng() - 0.5) * 0.5,
        Math.sin(ang) * rad,
        Math.cos(ang), -0.5 - rng() * 0.35, Math.sin(ang),
        tier.size * (0.8 + rng() * 0.5),
      );
    }
    // 层间内部填充卡，避免从上往下看穿层。
    for (let i = 0; i < 3; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = rng() * tier.r * 0.5;
      pushCard(
        Math.cos(ang) * rad,
        tier.y + 0.4 + rng() * 0.5,
        Math.sin(ang) * rad,
        Math.cos(ang), 0.4, Math.sin(ang),
        tier.size * 0.7,
      );
    }
  }
  // 顶部竖簇：收出针叶树的尖。
  for (let i = 0; i < 6; i++) {
    const ang = rng() * Math.PI * 2;
    pushCard(
      Math.cos(ang) * 0.35,
      2.15 + rng() * 0.6,
      Math.sin(ang) * 0.35,
      Math.cos(ang) * 0.7, 0.9, Math.sin(ang) * 0.7,
      0.85 + rng() * 0.4,
    );
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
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
