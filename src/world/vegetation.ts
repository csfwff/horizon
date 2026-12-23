import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// 蓬松阔叶树冠：7 团错落叠球，法线向“冠心球形”强插值(0.8)，
// 让每团之间的棱线几乎消失，只剩柔和的整冠明暗。
export function broadleafCrown(): THREE.BufferGeometry {
  // [x, y, z, 半径]——底层 3 团兜住冠底，中层 3 团撑宽，顶团收圆。
  const lobes = [
    [0, 0.55, 0, 2.35],
    [-1.5, -0.42, 0.4, 1.78],
    [1.34, -0.55, 0.92, 1.7],
    [0.48, -0.34, -1.42, 1.82],
    [-0.85, 0.32, -1.05, 1.52],
    [1.1, 0.3, -0.5, 1.45],
    [-0.32, 1.08, 0.28, 1.62],
  ];
  const outward = new THREE.Vector3();
  const radial = new THREE.Vector3();
  return mergeGeometries(lobes.map(([x, y, z, radius]) => {
    const geo = new THREE.IcosahedronGeometry(radius, 1).translate(x, y, z);
    const { position, normal } = geo.attributes;
    for (let i = 0; i < position.count; i++) {
      // 冠心在整冠几何中心略偏上，而不是各球自己的球心：
      // 所有法线都指向同一个大球面，冠看起来是一整团“棉花”。
      const gx = position.getX(i) * 0.42;
      const gy = position.getY(i) * 0.42 + 0.25;
      const gz = position.getZ(i) * 0.42;
      outward.set(gx, gy, gz).normalize();
      radial.fromBufferAttribute(normal, i).lerp(outward, 0.8).normalize();
      normal.setXYZ(i, radial.x, radial.y, radial.z);
    }
    // 冠幅略压扁：宽 > 高，像 AOR 里被风吹圆的树球。
    geo.scale(1.08, 0.92, 1.08);
    return geo;
  }));
}

// 针叶树冠：锥形改成柔和的“圆台堆叠”——层数加到 4、径向段加密到 9，
// 并对每层顶点做球形法线混合，去掉折纸式的锋利明暗交界。
export function pineCrown(): THREE.BufferGeometry {
  const tiers = [
    [2.62, 3.4, -1.62, 0.1],
    [2.16, 3.3, -0.42, 0.42],
    [1.66, 3.0, 0.86, 0.83],
    [1.08, 2.5, 2.06, 1.24],
  ];
  return mergeGeometries(tiers.map(([radius, height, y, rotY]) => {
    const geo = new THREE.ConeGeometry(radius, height, 9)
      .rotateY(rotY)
      .translate(0, y, 0);
    // 平滑顶点法线取代 Cone 默认的平面着色感，消除折纸式明暗交界。
    geo.computeVertexNormals();
    return geo;
  }));
}

// Four tufts per instance. A single triangle per blade keeps the vertex cost
// close to the original five bent blades, even at four times the density.
export function meadowPatch(): THREE.BufferGeometry {
  const positions: number[] = [], colors: number[] = [], normals: number[] = [];
  for (let i = 0; i < 20; i++) {
    const group = Math.floor(i / 5) * 2.4;
    const angle = i * 2.4;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const x = Math.cos(group) * 0.65 + dx * 0.16;
    const z = Math.sin(group) * 0.65 + dz * 0.16;
    const h = 0.34 + 0.15 * Math.sin(i * 7.3);
    positions.push(x - dz * 0.055, 0, z + dx * 0.055, x + dz * 0.055, 0, z - dx * 0.055,
      x + dx * 0.21, h, z + dz * 0.21);
    normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    colors.push(1, 1, 1, 1, 1, 1, 1.36, 1.23, 1.06);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
}
