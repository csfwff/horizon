import * as THREE from 'three';
import {
  createBarkTexture,
  createShrubGeometry,
  createTeaBushGeometry,
  createTreeVariant,
  meadowPatch,
  type TreeVariant,
} from './vegetation';
import { clearTreeColliders, registerTreeCollider } from './treeColliders';
import {
  ANCHORS,
  BARN_FINDS,
  CONFLUENCE,
  HUHAITANG,
  LAKE_CENTER,
  LAKE_RADIUS,
  LAKE_RX,
  LAKE_RZ,
  LAKE_WATER_Y,
  PR_STUNTS,
  RACE_CHECKPOINTS,
  RIVER_PATHS,
  ROADS,
  TUNNEL_CONFIG,
  WEST_TUNNEL,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
  XIANYUAN_LAKE,
} from '../data/worldConfig';
import { SEASONS } from '../data/vehicles';
import { CITY_FARMLAND } from '../data/cityWorld';
import type { RaceCheckpoint, SeasonConfig, SeasonId } from '../types/game';
import {
  getRiverCenterZ,
  getTerrainHeight,
  getTerrainMeshHeight,
  TERRAIN_MESH_SEGMENTS,
  isOnSandbarIsland,
  riverNetworkNearest,
  sampleDrivingSurface,
  smoothstep,
  STUNT_RAMPS,
} from './terrain';
import { buildRoadNetworkMeshes, type RoadMaterials } from './roadMesh';
import { getRoadClearHalfWidth, getRoadStyle, getRoadTopOffset } from './roadStyle';
import { buildCityStructures } from './cityDistrict';
import { alleys, huts, markets, palace, pagodaSite, pavilion, pillars, solids, viaductPiers, station as stationSite, village } from './sites';

export interface WorldHandles {
  scene: THREE.Scene;
  applySeason: (season: SeasonConfig) => void;
  transitionSeason: (season: SeasonConfig, durationSec: number) => void;
  updateEffects: (dt: number, time: number, carPos: THREE.Vector3) => void;
  setRaceCheckpointsVisible: (
    visible: boolean,
    activeIdx: number,
    checkpoints?: RaceCheckpoint[],
  ) => void;
  setBarnDiscovered: (barnId: string) => void;
  setStuntMarkersVisible: (visible: boolean) => void;
}

interface AtmosphereState {
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  sunPos: THREE.Vector3;
  ambientColor: THREE.Color;
  ambientIntensity: number;
  grassColor: THREE.Color;
  foliagePrimary: THREE.Color;
  foliageSecondary: THREE.Color;
  flowerColor: THREE.Color;
  asphaltColor: THREE.Color;
  asphaltRoughness: number;
  exposure: number;
  cloudCover: number;
  starAmount: number;
  waterDeep: THREE.Color;
  waterShallow: THREE.Color;
  frozen: number;
  night: number;
  flowers: number;
}

function makeAtmosphere(season: SeasonConfig): AtmosphereState {
  return {
    skyTop: new THREE.Color(season.skyTop),
    skyHorizon: new THREE.Color(season.skyHorizon),
    fogColor: new THREE.Color(season.fogColor),
    fogDensity: season.fogDensity,
    sunColor: new THREE.Color(season.sunColor),
    sunIntensity: season.sunIntensity,
    sunPos: new THREE.Vector3(...season.sunPos),
    ambientColor: new THREE.Color(season.ambientColor),
    ambientIntensity: season.ambientIntensity,
    grassColor: new THREE.Color(season.grassColor),
    foliagePrimary: new THREE.Color(season.foliagePrimary),
    foliageSecondary: new THREE.Color(season.foliageSecondary),
    flowerColor: new THREE.Color(
      season.id === 'spring' ? 0xffd23f : season.id === 'summer' ? 0xe9a14b : 0x9c7c54,
    ),
    asphaltColor: new THREE.Color(season.asphaltColor),
    asphaltRoughness: season.id === 'spring' ? 0.35 : season.id === 'winter' ? 0.66 : 0.78,
    exposure: season.exposure,
    cloudCover: season.cloudCover,
    starAmount: season.starAmount,
    waterDeep: new THREE.Color(season.waterDeep),
    waterShallow: new THREE.Color(season.waterShallow),
    frozen: season.lakeFrozen ? 1 : 0,
    night: season.nightMode ? 1 : 0,
    flowers: season.id === 'spring' || season.id === 'summer' ? 1 : 0,
  };
}

function blendAtmosphere(
  a: AtmosphereState,
  b: AtmosphereState,
  t: number,
  out: AtmosphereState,
): void {
  out.skyTop.copy(a.skyTop).lerp(b.skyTop, t);
  out.skyHorizon.copy(a.skyHorizon).lerp(b.skyHorizon, t);
  out.fogColor.copy(a.fogColor).lerp(b.fogColor, t);
  out.fogDensity = THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, t);
  out.sunColor.copy(a.sunColor).lerp(b.sunColor, t);
  out.sunIntensity = THREE.MathUtils.lerp(a.sunIntensity, b.sunIntensity, t);
  out.sunPos.lerpVectors(a.sunPos, b.sunPos, t);
  out.ambientColor.copy(a.ambientColor).lerp(b.ambientColor, t);
  out.ambientIntensity = THREE.MathUtils.lerp(a.ambientIntensity, b.ambientIntensity, t);
  out.grassColor.copy(a.grassColor).lerp(b.grassColor, t);
  out.foliagePrimary.copy(a.foliagePrimary).lerp(b.foliagePrimary, t);
  out.foliageSecondary.copy(a.foliageSecondary).lerp(b.foliageSecondary, t);
  out.flowerColor.copy(a.flowerColor).lerp(b.flowerColor, t);
  out.asphaltColor.copy(a.asphaltColor).lerp(b.asphaltColor, t);
  out.asphaltRoughness = THREE.MathUtils.lerp(a.asphaltRoughness, b.asphaltRoughness, t);
  out.exposure = THREE.MathUtils.lerp(a.exposure, b.exposure, t);
  out.cloudCover = THREE.MathUtils.lerp(a.cloudCover, b.cloudCover, t);
  out.starAmount = THREE.MathUtils.lerp(a.starAmount, b.starAmount, t);
  out.waterDeep.copy(a.waterDeep).lerp(b.waterDeep, t);
  out.waterShallow.copy(a.waterShallow).lerp(b.waterShallow, t);
  out.frozen = THREE.MathUtils.lerp(a.frozen, b.frozen, t);
  out.night = THREE.MathUtils.lerp(a.night, b.night, t);
  out.flowers = THREE.MathUtils.lerp(a.flowers, b.flowers, t);
}

function easeInOut(t: number): number {
  return t * t * (3 - 2 * t);
}

function createParticleTexture(kind: SeasonConfig['particleType']): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.clearRect(0, 0, 64, 64);

  if (kind === 'rain') {
    const grad = ctx.createLinearGradient(0, 4, 0, 60);
    grad.addColorStop(0, 'rgba(225,245,255,0)');
    grad.addColorStop(0.25, 'rgba(220,244,255,0.75)');
    grad.addColorStop(0.75, 'rgba(205,236,255,0.55)');
    grad.addColorStop(1, 'rgba(205,236,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(29.5, 2, 4, 60);
    ctx.fillRect(23, 15, 2, 36);
  } else if (kind === 'snow') {
    const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 29);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.4, 'rgba(245,252,255,0.9)');
    grad.addColorStop(1, 'rgba(235,246,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  } else if (kind === 'firefly') {
    const grad = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
    grad.addColorStop(0, 'rgba(255,248,190,1)');
    grad.addColorStop(0.22, 'rgba(255,220,108,0.9)');
    grad.addColorStop(0.6, 'rgba(255,197,74,0.25)');
    grad.addColorStop(1, 'rgba(255,197,74,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
  } else {
    ctx.translate(32, 32);
    ctx.rotate(0.58);
    ctx.fillStyle = '#e8772e';
    ctx.beginPath();
    ctx.moveTo(0, -23);
    ctx.bezierCurveTo(18, -15, 20, 8, 0, 24);
    ctx.bezierCurveTo(-20, 8, -18, -15, 0, -23);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(83,32,12,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -21);
    ctx.lineTo(0, 22);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,220,140,0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, -8);
    ctx.lineTo(11, 3);
    ctx.moveTo(0, 2);
    ctx.lineTo(-12, 12);
    ctx.stroke();
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

function createTowerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = '#14212d';
  ctx.fillRect(0, 0, 256, 256);

  const cols = 6;
  const rows = 8;
  const cellW = 256 / cols;
  const cellH = 256 / rows;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const seed = Math.sin(col * 12.9898 + row * 78.233) * 43758.5453;
      const r = seed - Math.floor(seed);
      const lit = r > 0.7;
      ctx.fillStyle = lit
        ? r > 0.87
          ? 'rgba(255,212,140,0.94)'
          : 'rgba(124,223,234,0.92)'
        : 'rgba(22,46,64,0.92)';
      ctx.fillRect(
        col * cellW + cellW * 0.2,
        row * cellH + cellH * 0.18,
        cellW * 0.6,
        cellH * 0.64,
      );
      ctx.fillStyle = 'rgba(120,180,205,0.16)';
      ctx.fillRect(
        col * cellW + cellW * 0.2,
        row * cellH + cellH * 0.18,
        cellW * 0.6,
        2,
      );
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2, 4);
  return texture;
}

function createSignTexture(
  text: string,
  sub: string,
  bg: string,
  fg: string,
  border: string,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 200;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = border;
  ctx.lineWidth = 7;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);
  ctx.lineWidth = 2;
  ctx.strokeRect(22, 22, canvas.width - 44, canvas.height - 44);

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `700 ${sub ? 86 : 102}px "STKaiti", "KaiTi", "Noto Serif SC", "Microsoft YaHei", serif`;
  ctx.fillText(text, canvas.width / 2, sub ? 86 : 103);
  if (sub) {
    ctx.font = '500 28px "Microsoft YaHei", "PingFang SC", sans-serif';
    ctx.fillStyle = 'rgba(245,239,222,0.76)';
    ctx.fillText(sub, canvas.width / 2, 157);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function createEnvMap(
  renderer: THREE.WebGLRenderer,
  season: SeasonConfig,
): THREE.Texture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const top = new THREE.Color(season.skyTop).getStyle();
  const horizon = new THREE.Color(season.skyHorizon).getStyle();
  const ground = new THREE.Color(season.grassColor).multiplyScalar(0.52).getStyle();
  const gradient = ctx.createLinearGradient(0, 0, 0, 64);
  gradient.addColorStop(0, top);
  gradient.addColorStop(0.48, horizon);
  gradient.addColorStop(0.56, horizon);
  gradient.addColorStop(1, ground);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 64);
  if (!season.nightMode) {
    // 更大更柔的日光晕：环境反射读作“空气里的漫射光”，而不是一点湿亮。
    const glow = ctx.createRadialGradient(96, 20, 0, 96, 20, 34);
    glow.addColorStop(0, 'rgba(255,248,218,0.55)');
    glow.addColorStop(0.3, 'rgba(255,238,190,0.26)');
    glow.addColorStop(1, 'rgba(255,238,190,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(48, 0, 96, 60);
  }

  const source = new THREE.CanvasTexture(canvas);
  source.mapping = THREE.EquirectangularReflectionMapping;
  source.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromEquirectangular(source);
  source.dispose();
  pmrem.dispose();
  return target.texture;
}

export function buildWorld(scene: THREE.Scene, renderer: THREE.WebGLRenderer): WorldHandles {
  clearTreeColliders();
  // 1. 天空与光照系统
  const hemiLight = new THREE.HemisphereLight(0x9ec0b5, 0x3b4538, 0.95);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff3d6, 1.9);
  sunLight.position.set(160, 220, 120);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 950;
  const shadowSpan = 150;
  sunLight.shadow.camera.left = -shadowSpan;
  sunLight.shadow.camera.right = shadowSpan;
  sunLight.shadow.camera.top = shadowSpan;
  sunLight.shadow.camera.bottom = -shadowSpan;
  sunLight.shadow.bias = -0.00018;
  sunLight.shadow.normalBias = 0.09;
  sunLight.shadow.intensity = 0.7; // 柔和长影：阴影面保留更多亮度，不发黑
  scene.add(sunLight);
  scene.add(sunLight.target);

  // 渐变天空球（太阳/月亮、星野与流动云层都在同一个着色器里）
  const skyGeo = new THREE.SphereGeometry(1400, 48, 28);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color(0x6c94b8) },
      horizonColor: { value: new THREE.Color(0xd9e6df) },
      sunColor: { value: new THREE.Color(0xfff3d6) },
      sunDir: { value: new THREE.Vector3(0.5, 0.7, 0.4).normalize() },
      night: { value: 0 },
      cloudCover: { value: 0.55 },
      starAmount: { value: 0 },
      time: { value: 0 },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      precision highp float;
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 sunColor;
      uniform vec3 sunDir;
      uniform float night;
      uniform float cloudCover;
      uniform float starAmount;
      uniform float time;
      varying vec3 vDir;

      float hash12(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }

      float valueNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        float a = hash12(i);
        float b = hash12(i + vec2(1.0, 0.0));
        float c = hash12(i + vec2(0.0, 1.0));
        float d = hash12(i + vec2(1.0, 1.0));
        return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
      }

      float fbm(vec2 p) {
        float value = 0.0;
        float amp = 0.5;
        for (int i = 0; i < 4; i++) {
          value += amp * valueNoise(p);
          p = p * 2.03 + vec2(17.1, 9.2);
          amp *= 0.5;
        }
        return value;
      }

      void main() {
        vec3 dir = normalize(vDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, topColor, pow(h, 0.46));

        float sd = max(dot(dir, normalize(sunDir)), 0.0);
        float halo = pow(sd, 46.0) * 0.34 + pow(sd, 260.0) * 0.8;
        float disc = smoothstep(0.9990, 0.99955, sd);
        float discPower = mix(4.2, 1.4, night);
        col += sunColor * (halo * (1.0 - night * 0.28) + disc * discPower);

        if (night > 0.01) {
          vec2 starUv = dir.xz / (abs(dir.y) + 0.36) * 58.0;
          vec2 cell = floor(starUv);
          vec2 local = fract(starUv) - 0.5;
          float grain = hash12(cell);
          float star = smoothstep(0.982, 0.998, grain) * smoothstep(0.38, 0.0, length(local));
          star *= 0.62 + 0.38 * sin(time * 2.2 + grain * 53.0);
          col += vec3(0.74, 0.85, 1.0) * star * night * (0.35 + starAmount) * smoothstep(0.02, 0.26, dir.y);
        }

        if (cloudCover > 0.01) {
          // 更大、更整块的云团：低阶 fbm 拉宽云形，阈值加硬边缘，像低多边形沙盘上的贴片云。
          vec2 cloudUv = dir.xz / (max(dir.y, 0.02) + 0.18) * 0.55;
          cloudUv += vec2(time * 0.0035, time * 0.0018);
          float n = fbm(cloudUv + 3.7);
          float threshold = 1.0 - cloudCover * 0.72;
          float mask = smoothstep(threshold, threshold + 0.14, n);
          mask *= smoothstep(0.01, 0.14, dir.y) * (1.0 - smoothstep(0.88, 1.0, dir.y) * 0.3);
          vec3 litCloud = mix(horizonColor, vec3(1.0, 0.965, 0.89), 0.62);
          litCloud = mix(litCloud, sunColor, 0.24 + 0.2 * sd);
          litCloud *= mix(0.26, 0.96, h);
          col = mix(col, litCloud, clamp(mask * (0.58 + cloudCover * 0.3), 0.0, 0.86));
        }

        // 地平线以下略微压暗，避免和远处地形断层
        col = mix(col * 0.74, col, smoothstep(-0.12, 0.03, dir.y));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  scene.add(skyDome);

  // 2. 连续的低多边形地形：颜色仍按三角碎面分区，但法线沿共享顶点平滑，
  // 并把网格细分到 320×320，让坡面轮廓不再是一串尖锐折角。
  // 高度网格在 terrain.ts 中缓存，物理越野高度与这里渲染的两块三角形完全一致。
  const gridSegs = TERRAIN_MESH_SEGMENTS;
  const terrainSize = WORLD_HALF_SIZE * 2;
  const indexedTerrainGeo = new THREE.PlaneGeometry(terrainSize, terrainSize, gridSegs, gridSegs);
  indexedTerrainGeo.rotateX(-Math.PI / 2);
  const grid = indexedTerrainGeo.attributes.position;
  for (let i = 0; i < grid.count; i++) {
    grid.setY(i, getTerrainMeshHeight(grid.getX(i), grid.getZ(i)));
  }
  // Smooth shared vertex normals before splitting the mesh into coloured faces.
  indexedTerrainGeo.computeVertexNormals();
  // Anchor plants and scatter to the same two triangles as PlaneGeometry.
  function landY(x: number, z: number): number {
    return getTerrainMeshHeight(x, z);
  }
  const finalTerrainGeo = indexedTerrainGeo.toNonIndexed();
  indexedTerrainGeo.dispose();
  const posAttr = finalTerrainGeo.attributes.position as THREE.BufferAttribute;
  const vertexCount = posAttr.count;

  interface TunnelBore {
    centerX: number;
    halfSpan: number;
    zStart: number;
    zEnd: number;
    floorStartY: number;
    floorEndY: number;
  }
  const TUNNEL_BORES: TunnelBore[] = [
    {
      centerX: TUNNEL_CONFIG.centerX,
      halfSpan: 10.85,
      zStart: TUNNEL_CONFIG.startZ,
      zEnd: TUNNEL_CONFIG.endZ,
      floorStartY: TUNNEL_CONFIG.floorStartY,
      floorEndY: TUNNEL_CONFIG.floorEndY,
    },
    {
      // 快速环路 · 栖霞隧道
      centerX: WEST_TUNNEL.x,
      halfSpan: 11.6,
      zStart: WEST_TUNNEL.start - 2,
      zEnd: WEST_TUNNEL.end + 2,
      floorStartY: WEST_TUNNEL.floor,
      floorEndY: WEST_TUNNEL.floor,
    },
  ];
  const colors = new Float32Array(vertexCount * 3);
  finalTerrainGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const terrainMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
    flatShading: false,
  });
  // A terrain triangle can span an entire lane. Clip fragments inside the
  // bore, not whole triangles chosen by their center, keeping the hill above.
  const boreCuts = TUNNEL_BORES.map(b => {
    const f = (n: number) => n.toFixed(3);
    return `
      if (abs(vLand.x - (${f(b.centerX)})) < ${f(b.halfSpan)}
          && vLand.z > ${f(b.zStart)} && vLand.z < ${f(b.zEnd)}) {
        float t = (vLand.z - (${f(b.zStart)})) / ${f(b.zEnd - b.zStart)};
        if (vLand.y < mix(${f(b.floorStartY)}, ${f(b.floorEndY)}, t) + 11.0) discard;
      }`;
  }).join('\n');
  terrainMat.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vLand;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nvLand = position;');
    shader.fragmentShader = 'varying vec3 vLand;\n' + shader.fragmentShader.replace(
      '#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + boreCuts);
  };
  const terrainMesh = new THREE.Mesh(finalTerrainGeo, terrainMat);
  terrainMesh.receiveShadow = true;
  scene.add(terrainMesh);

  const terrainColorCache = new Map<SeasonId, Float32Array>();
  const triCount = vertexCount / 3;
  const farmlandMask = new Int16Array(triCount).fill(-1);
  const farmlandPolys = CITY_FARMLAND.map((field) => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [px, pz] of field.pts) {
      minX = Math.min(minX, px); maxX = Math.max(maxX, px);
      minZ = Math.min(minZ, pz); maxZ = Math.max(maxZ, pz);
    }
    return { idx: field.idx, pts: field.pts, minX, maxX, minZ, maxZ };
  });
  const pointInPolygon = (x: number, z: number, pts: number[][]): boolean => {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], zi = pts[i][1];
      const xj = pts[j][0], zj = pts[j][1];
      if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) {
        inside = !inside;
      }
    }
    return inside;
  };
  for (let tri = 0; tri < triCount; tri++) {
    const i0 = tri * 3;
    const x = (posAttr.getX(i0) + posAttr.getX(i0 + 1) + posAttr.getX(i0 + 2)) / 3;
    const z = (posAttr.getZ(i0) + posAttr.getZ(i0 + 1) + posAttr.getZ(i0 + 2)) / 3;
    for (const field of farmlandPolys) {
      if (x < field.minX || x > field.maxX || z < field.minZ || z > field.maxZ) continue;
      if (pointInPolygon(x, z, field.pts)) {
        farmlandMask[tri] = field.idx;
        break;
      }
    }
  }
  // 参考田块的季节色：每块地保留自己的作物倾向，冬季变为浅色茬地/薄雪。
  const FARM_PALETTES: Record<SeasonId, number[]> = {
    spring: [0x9ecf72, 0xe1c34c, 0x78a86a, 0xc7d497],
    summer: [0x3d7746, 0xc0a94f, 0x2e5b3c, 0x5a8c5b],
    autumn: [0xc4a34b, 0xb27d36, 0x8e9852, 0xd8bd6c],
    winter: [0xcdd7d4, 0xe3e9e6, 0xb8c3bf, 0xc7d5d3],
  };
  const farmlandColors = FARM_PALETTES;
  function computeTerrainColors(season: SeasonConfig): Float32Array {
    const grass = new THREE.Color(season.grassColor);
    const mountainRock = new THREE.Color(season.id === 'winter' ? 0xcad6e0 : 0x4e5c52);
    const danxiaRed = new THREE.Color(season.id === 'winter' ? 0xb5857b : 0xa34b36);
    const sandBank = new THREE.Color(0x9a8f74);
    const snowCol = new THREE.Color(0xeef4f8);
    // 低地田畴的三种色差：暖黄绿、冷青绿、浅草色，保留顶点基色作底。
    const fieldWarm = grass.clone().offsetHSL(0.035, 0.08, 0.055);
    const fieldCool = grass.clone().offsetHSL(-0.035, 0.02, -0.045);
    const fieldPale = grass.clone().offsetHSL(0.045, -0.015, 0.11);
    const temp = new THREE.Color();
    const out = new Float32Array(vertexCount * 3);
    const farmPalette = farmlandColors[season.id];

    for (let tri = 0; tri < triCount; tri++) {
      const i0 = tri * 3;
      const i1 = i0 + 1;
      const i2 = i0 + 2;
      const x = (posAttr.getX(i0) + posAttr.getX(i1) + posAttr.getX(i2)) / 3;
      const z = (posAttr.getZ(i0) + posAttr.getZ(i1) + posAttr.getZ(i2)) / 3;
      const y = (posAttr.getY(i0) + posAttr.getY(i1) + posAttr.getY(i2)) / 3;

      temp.copy(grass);

      // 低地田畴：用旋转 78m 网格的伪随机色块打破整片草色。
      const fieldWeight =
        (1 - THREE.MathUtils.smoothstep(y, 5.5, 14)) *
        THREE.MathUtils.smoothstep(y, WATER_LEVEL + 0.5, WATER_LEVEL + 2.2);
      if (fieldWeight > 0.01) {
        const rx = x * 0.94 - z * 0.34;
        const rz = z * 0.94 + x * 0.34;
        const ix = Math.floor(rx / 78);
        const iz = Math.floor(rz / 78);
        const raw = Math.sin(ix * 127.1 + iz * 311.7 + 17.3) * 43758.5453;
        const field = raw - Math.floor(raw);
        if (field < 0.26) temp.lerp(fieldWarm, 0.32 * fieldWeight);
        else if (field < 0.5) temp.lerp(fieldCool, 0.3 * fieldWeight);
        else if (field < 0.72) temp.lerp(fieldPale, 0.28 * fieldWeight);
      }

      // 参考农田：用真实地块多边形覆盖低地草色，保留每块地的作物差异。
      const farmIdx = farmlandMask[tri];
      if (farmIdx >= 0) {
        // 同一块参考农田内部按 48m 条带轮换作物色，读作真实田垄拼布。
        const band = Math.floor((x * 0.94 - z * 0.34) / 48 + farmIdx * 0.37);
        const farmColor = new THREE.Color(farmPalette[Math.abs(band) % farmPalette.length]);
        temp.lerp(farmColor, season.id === 'winter' ? 0.58 : 0.78);
        // 细小的垄向明暗，让大面积色块不至于读成一整块塑料板。
        const furrow = Math.sin((x * 0.94 - z * 0.34) * 0.55 + farmIdx * 1.7);
        temp.multiplyScalar(1 + furrow * 0.035);
      }

      // 河岸浅滩沙石
      if (y < WATER_LEVEL + 1.1) {
        temp.lerp(sandBank, 0.85);
      }

      // 高海拔山岩过渡
      if (y > 14) {
        const rockMix = Math.min(1, (y - 14) / 38);
        temp.lerp(mountainRock, rockMix * 0.72);
      }

      // 西南赤壁丹霞红岩带
      const dxSw = x + 510;
      const dzSw = z - 385;
      const distSw = Math.sqrt(dxSw * dxSw + dzSw * dzSw);
      if (distSw < 190) {
        const dMix = (1 - distSw / 190) * 0.82;
        temp.lerp(danxiaRed, dMix);
      }

      // 冬季山坡覆雪
      if (season.id === 'winter' && y > 4.5) {
        const snowMix = Math.min(1, (y - 4.5) / 14);
        temp.lerp(snowCol, snowMix * 0.92);
      }

      // 沙盘明度抖动：每个碎面按质心做 ±4.5% 的确定性明暗，
      // 让地面读作微缩模型的拼贴面，而不是一块光滑塑料布。
      const faceHash = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
      const faceJitter = 0.955 + (faceHash - Math.floor(faceHash)) * 0.09;
      temp.multiplyScalar(faceJitter);

      for (let k = 0; k < 3; k++) {
        const idx = (i0 + k) * 3;
        out[idx] = temp.r;
        out[idx + 1] = temp.g;
        out[idx + 2] = temp.b;
      }
    }
    return out;
  }

  for (const sid of ['spring', 'summer', 'autumn', 'winter'] as SeasonId[]) {
    terrainColorCache.set(sid, computeTerrainColors(SEASONS[sid]));
  }

  function applyTerrainColors(to: SeasonId, from?: SeasonId, blend = 1): void {
    const target = terrainColorCache.get(to);
    if (!target) return;
    const previous = from ? terrainColorCache.get(from) : undefined;
    if (previous && blend > 0 && blend < 1) {
      for (let i = 0; i < colors.length; i++) {
        colors[i] = previous[i] + (target[i] - previous[i]) * blend;
      }
    } else {
      colors.set(target);
    }
    finalTerrainGeo.attributes.color.needsUpdate = true;
  }

  // 3. 三江水面 & 山顶瑶镜湖（自定义着色器：流动水纹、菲涅尔、日光碎金与冬季冰裂）
  const waterUniforms = {
    uDeep: { value: new THREE.Color(0x1d5561) },
    uShallow: { value: new THREE.Color(0x4ca3a4) },
    uSkyTop: { value: new THREE.Color(0x6c94b8) },
    uSkyHorizon: { value: new THREE.Color(0xd9e6df) },
    uSunColor: { value: new THREE.Color(0xfff3d6) },
    uSunDir: { value: new THREE.Vector3(0.5, 0.7, 0.4).normalize() },
    uFogColor: { value: new THREE.Color(0xcfe0d8) },
    uFogDensity: { value: 0.00145 },
    uTime: { value: 0 },
    uViewPos: { value: new THREE.Vector3() },
  };
  const waterVertex = `
    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;
    void main() {
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      vWorldNormal = normalize(mat3(modelMatrix) * normal);
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `;
  const waterFragment = `
    precision highp float;
    uniform vec3 uDeep;
    uniform vec3 uShallow;
    uniform vec3 uSkyTop;
    uniform vec3 uSkyHorizon;
    uniform vec3 uSunColor;
    uniform vec3 uSunDir;
    uniform vec3 uFogColor;
    uniform vec3 uViewPos;
    uniform float uFogDensity;
    uniform float uTime;
    uniform float uFrozen;
    uniform float uWaveScale;
    varying vec3 vWorldPos;
    varying vec3 vWorldNormal;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
    }
    float noise(vec2 p) {
      vec2 i = floor(p);
      vec2 f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
                 mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
    }
    float fbm(vec2 p) {
      float v = 0.0;
      float a = 0.5;
      for (int i = 0; i < 4; i++) {
        v += a * noise(p);
        p = p * 2.03 + vec2(13.1, 7.7);
        a *= 0.5;
      }
      return v;
    }
    void main() {
      vec3 V = normalize(uViewPos - vWorldPos);
      vec3 N = normalize(vWorldNormal);
      vec2 p = vWorldPos.xz;
      float t = uTime;
      float w1 = noise(p * 0.055 + vec2(t * 0.045, -t * 0.033));
      float w2 = noise(p * 0.14 - vec2(t * 0.075, t * 0.052));
      vec3 ripple = vec3((w1 - 0.5) * 0.2 + (w2 - 0.5) * 0.07, 1.0,
                         (w1 - 0.5) * 0.14 - (w2 - 0.5) * 0.09);
      N = normalize(N + ripple * uWaveScale * (1.0 - uFrozen * 0.94));
      float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);

      vec3 liquidColor = mix(uDeep, uShallow, smoothstep(0.2, 0.78, w1 * 0.72 + w2 * 0.36));
      liquidColor = mix(liquidColor, mix(uSkyHorizon, uSkyTop, 0.52), 0.08 + fres * 0.38);
      vec3 R = reflect(-V, N);
      float spec = pow(max(dot(R, normalize(uSunDir)), 0.0), 150.0);
      float glint = smoothstep(0.55, 0.94, w2) * 0.04;
      vec3 liquid = liquidColor + uSunColor * (spec * 0.7 + glint);

      float n = fbm(p * 0.032 + 7.3);
      float n2 = fbm(p * 0.17 + 2.1);
      float ridgeA = 1.0 - abs(n * 2.0 - 1.0);
      float ridgeB = 1.0 - abs(n2 * 2.0 - 1.0);
      float crackA = smoothstep(0.84, 0.995, ridgeA);
      float crackB = smoothstep(0.88, 0.99, ridgeB);
      float crack = clamp(crackA * 0.9 + crackB * 0.4, 0.0, 1.0);
      float snow = smoothstep(0.5, 0.74, fbm(p * 0.06 + 11.0));
      float drift = fbm(p * vec2(0.024, 0.065) + 31.0);
      vec3 iceColor = mix(vec3(0.15, 0.31, 0.43), vec3(0.52, 0.69, 0.8), snow * 0.55 + 0.12);
      iceColor = mix(iceColor, vec3(0.8, 0.89, 0.93), smoothstep(0.56, 0.74, drift) * 0.34);
      iceColor = mix(iceColor, vec3(0.045, 0.14, 0.21), crack * 0.5);
      iceColor += vec3(0.7, 0.86, 0.95) * crackA * crackB * 0.2;
      iceColor = mix(iceColor, uSkyHorizon, 0.06 + fres * 0.3);
      iceColor += uSunColor * pow(max(dot(R, normalize(uSunDir)), 0.0), 90.0) * 0.35;

      vec3 col = mix(liquid, iceColor, clamp(uFrozen, 0.0, 1.0));
      float dist = length(uViewPos - vWorldPos);
      float fog = 1.0 - exp(-pow(uFogDensity * dist, 2.0));
      col = mix(col, uFogColor, clamp(fog, 0.0, 1.0));
      gl_FragColor = vec4(col, 1.0);
    }
  `;

  function makeWaterMaterial(waveScale: number): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: {
        ...waterUniforms,
        uFrozen: { value: 0 },
        uWaveScale: { value: waveScale },
      },
      vertexShader: waterVertex,
      fragmentShader: waterFragment,
      side: THREE.DoubleSide,
    });
  }

  const riverWaterMat = makeWaterMaterial(1);

  // 沿真实河道中心线生成水面带，避免用矩形水面在江湾处压到岸上。
  const addRiverRibbon = (river: { pts: [number, number][]; width: number }): void => {
    const pts = river.pts;
    if (pts.length < 2) return;
    const positions: number[] = [];
    const normals: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next[0] - prev[0];
      let dz = next[1] - prev[1];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      const toConfluence = Math.hypot(pts[i][0] - CONFLUENCE.x, pts[i][1] - CONFLUENCE.z);
      const boost = 1 + 0.35 * (1 - smoothstep(40, 210, toConfluence));
      const half = river.width * 0.5 * boost;
      const nx = -dz;
      const nz = dx;
      positions.push(
        pts[i][0] + nx * half, WATER_LEVEL, pts[i][1] + nz * half,
        pts[i][0] - nx * half, WATER_LEVEL, pts[i][1] - nz * half,
      );
      normals.push(0, 1, 0, 0, 1, 0);
      if (i > 0) {
        const a = (i - 1) * 2;
        const b = i * 2;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setIndex(indices);
    scene.add(new THREE.Mesh(geo, riverWaterMat));
  };
  for (const river of RIVER_PATHS) addRiverRibbon(river);

  // 三座湖面：城南栖鹭湖、北岚瑶镜天湖、西南云岫湖
  const addLakeSurface = (
    cx: number,
    cz: number,
    rx: number,
    rz: number,
    y: number,
    material: THREE.Material,
  ): THREE.Mesh => {
    const geo = new THREE.CircleGeometry(1, 64);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, material);
    mesh.position.set(cx, y, cz);
    mesh.scale.set(rx + 1.2, 1, rz + 1.2);
    scene.add(mesh);
    return mesh;
  };
  addLakeSurface(HUHAITANG.x, HUHAITANG.z, HUHAITANG.rx, HUHAITANG.rz, HUHAITANG.waterY, riverWaterMat);

  const lakeMat = makeWaterMaterial(0.52);
  addLakeSurface(LAKE_CENTER.x, LAKE_CENTER.z, LAKE_RX, LAKE_RZ, LAKE_WATER_Y, lakeMat);
  addLakeSurface(
    XIANYUAN_LAKE.x, XIANYUAN_LAKE.z, XIANYUAN_LAKE.radius, XIANYUAN_LAKE.radius,
    XIANYUAN_LAKE.waterY, lakeMat,
  );

  // 冬季湖岸的环状积雪堤（瑶镜湖 + 云岫湖共用）
  const snowRingMat = new THREE.MeshStandardMaterial({ color: 0xe6eef4, roughness: 0.92, metalness: 0 });
  const lakeSnowRing = new THREE.Mesh(new THREE.RingGeometry(0.93, 1.18, 64), snowRingMat);
  lakeSnowRing.rotation.x = -Math.PI / 2;
  lakeSnowRing.position.set(LAKE_CENTER.x, LAKE_WATER_Y + 0.04, LAKE_CENTER.z);
  lakeSnowRing.scale.set(LAKE_RX, LAKE_RZ, 1);
  lakeSnowRing.visible = false;
  scene.add(lakeSnowRing);
  const xianyuanSnowRing = new THREE.Mesh(new THREE.RingGeometry(0.94, 1.14, 56), snowRingMat);
  xianyuanSnowRing.rotation.x = -Math.PI / 2;
  xianyuanSnowRing.position.set(
    XIANYUAN_LAKE.x * 0 + XIANYUAN_LAKE.x,
    XIANYUAN_LAKE.waterY + 0.04,
    XIANYUAN_LAKE.z,
  );
  xianyuanSnowRing.scale.set(XIANYUAN_LAKE.radius, XIANYUAN_LAKE.radius, 1);
  xianyuanSnowRing.visible = false;
  scene.add(xianyuanSnowRing);
  void LAKE_RADIUS;

  // 4. 公路网格与标线生成
  const roadMatAsphalt = new THREE.MeshStandardMaterial({
    color: 0x2c3238,
    roughness: 0.9,
    metalness: 0,
    envMapIntensity: 0.7,
  });
  const roadMatDirt = new THREE.MeshStandardMaterial({
    color: 0x8f7458,
    roughness: 0.95,
    metalness: 0.0,
  });
  const roadMatBridge = new THREE.MeshStandardMaterial({
    color: 0x525353,
    roughness: 0.92,
    metalness: 0,
    envMapIntensity: 0.35, // 统一哑光：桥面去掉烤漆式的环境反光
  });
  const lineMat = new THREE.MeshStandardMaterial({
    color: 0xf4c96b,
    roughness: 0.72,
    metalness: 0,
    emissive: 0x3a2b08,
    emissiveIntensity: 0.35,
  });
  const edgeLineMat = new THREE.MeshStandardMaterial({
    color: 0xe8e3d6,
    roughness: 0.78,
    metalness: 0,
    emissive: 0x25231d,
    emissiveIntensity: 0.25,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    color: 0xb9b4a6,
    roughness: 0.9,
    metalness: 0.02,
  });
  const roadGravelMat = new THREE.MeshStandardMaterial({
    color: 0x8c816b,
    roughness: 0.98,
    metalness: 0,
  });
  const roadConcreteMat = new THREE.MeshStandardMaterial({
    color: 0x8d8c84,
    roughness: 0.9,
    metalness: 0.02,
  });
  const roadEarthSkirtMat = new THREE.MeshStandardMaterial({
    color: 0x5c5548,
    roughness: 0.98,
    metalness: 0,
    side: THREE.DoubleSide,
  });
  const roadConcreteSkirtMat = new THREE.MeshStandardMaterial({
    color: 0x65645d,
    roughness: 0.92,
    metalness: 0.02,
    side: THREE.DoubleSide,
  });
  // 路缘护坡草带（与物理路肩缓坡对应，随季相调色）
  const roadVergeMat = new THREE.MeshStandardMaterial({
    color: 0x6d7d54,
    roughness: 0.97,
    metalness: 0,
    side: THREE.DoubleSide,
  });

  // 连续路带生成器：路面/路肩/裙边/标线，不再使用逐段 BoxGeometry
  const roadMaterials: RoadMaterials = {
    asphalt: roadMatAsphalt,
    dirt: roadMatDirt,
    bridge: roadMatBridge,
    sidewalk: sidewalkMat,
    gravel: roadGravelMat,
    concrete: roadConcreteMat,
    earthSkirt: roadEarthSkirtMat,
    concreteSkirt: roadConcreteSkirtMat,
    verge: roadVergeMat,
    yellowLine: lineMat,
    whiteLine: edgeLineMat,
  };
  scene.add(buildRoadNetworkMeshes(roadMaterials));
  for (const { x, z, radius, top } of viaductPiers) {
    const base = landY(x, z) - 1.6;
    if (base >= top) continue;
    const column = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, top - base, 10), roadConcreteMat);
    column.position.set(x, (top + base) / 2, z);
    column.castShadow = column.receiveShadow = true;
    scene.add(column);
  }

  // 5. 桥梁工程建筑：赤龙飞渡（三江洲红桥）
  interface NightGlowEntry {
    material: THREE.MeshStandardMaterial;
    day: number;
    night: number;
  }
  const nightGlowMaterials: NightGlowEntry[] = [];
  const nightLights: { light: THREE.Light; base: number; night: number }[] = [];

  function registerGlow(
    material: THREE.MeshStandardMaterial,
    nightIntensity: number,
    dayIntensity = material.emissiveIntensity,
  ): void {
    nightGlowMaterials.push({ material, day: dayIntensity, night: nightIntensity });
  }

  function buildRedDragonBridge(): void {
    const group = new THREE.Group();
    const redSteel = new THREE.MeshStandardMaterial({
      color: 0xc83328,
      roughness: 0.96,
      metalness: 0,
      emissive: 0x3a0704,
      emissiveIntensity: 0.2,
    });
    registerGlow(redSteel, 0.42, 0.03);

    const bridge = ROADS.find(road => road.id === 'red_bridge')!;
    const centerX = bridge.nodes[0].x;
    const lift = getRoadTopOffset(bridge);
    const deckYAt = (z: number) => {
      for (let i = 1; i < bridge.nodes.length; i++) {
        const a = bridge.nodes[i - 1], b = bridge.nodes[i];
        if (z <= a.z && z >= b.z) return THREE.MathUtils.mapLinear(z, a.z, b.z, a.y, b.y) + lift;
      }
      return bridge.nodes[0].y + lift;
    };
    // 拱肋跨度贴合桥面节点，两端落在引桥附近的桥墩上。
    const northZ = -50;
    const southZ = 76;
    const archCenterZ = (northZ + southZ) * 0.5;
    const archHalf = (southZ - northZ) * 0.5;
    const archRise = 26;
    const archBaseY = Math.max(deckYAt(northZ), deckYAt(southZ));
    const archY = (z: number) => archBaseY + archRise * (1 - ((z - archCenterZ) / archHalf) ** 2);
    const girder = new THREE.Shape();
    const profile = [[-.36,-.51],[-.28,-.6],[.28,-.6],[.36,-.51],
      [.36,.51],[.28,.6],[-.28,.6],[-.36,.51]];
    profile.forEach(([x,y], i) => i ? girder.lineTo(x,y) : girder.moveTo(x,y));
    girder.closePath();
    const archGeo = new THREE.ExtrudeGeometry(girder, {
      depth: archHalf * 2, steps: 72, bevelEnabled: false,
    });
    const vertices = archGeo.attributes.position;
    for (let i = 0; i < vertices.count; i++) {
      const z = vertices.getZ(i) - archHalf + archCenterZ;
      const slope = -2 * archRise * (z - archCenterZ) / (archHalf * archHalf);
      const dy = vertices.getY(i) * Math.hypot(1, slope);
      vertices.setXYZ(i, vertices.getX(i), archY(z) + dy, z);
    }
    archGeo.computeVertexNormals();
    const offset = bridge.width / 2 + .43;
    for (const side of [-1, 1]) {
      const arch = new THREE.Mesh(archGeo, redSteel);
      arch.position.x = centerX + side * offset;
      arch.castShadow = arch.receiveShadow = true;
      group.add(arch);
      for (const z of [northZ, southZ]) {
        const shoe = new THREE.Mesh(new THREE.BoxGeometry(.82, 1.33, 2.35), redSteel);
        shoe.position.set(arch.position.x, deckYAt(z) + .33, z);
        shoe.castShadow = shoe.receiveShadow = true;
        group.add(shoe);
      }
    }
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x9e322a, roughness: 0.95 });
    for (const z of [-72, northZ, southZ, 95]) {
      const cap = deckYAt(z) - 0.22;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(13.5, cap + 7, 3.2), pillarMat);
      pillar.position.set(centerX, (cap - 7) / 2, z);
      pillar.castShadow = true;
      group.add(pillar);
    }
    const hangerZs: number[] = [];
    for (let z = northZ + 8; z <= southZ - 6; z += 10.5) hangerZs.push(z);
    const hangers = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.065, 0.065, 1, 6), redSteel, hangerZs.length * 2,
    );
    const hangerMatrix = new THREE.Matrix4();
    let index = 0;
    for (const sideX of [-offset, offset]) {
      const spans: [number, number][] = [[northZ, archCenterZ], [archCenterZ, southZ]];
      for (const [a, b] of spans) {
        const start = deckYAt(a), end = deckYAt(b);
        const length = Math.hypot(b - a, end - start);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.86, length), redSteel);
        rail.position.set(centerX + sideX, (start + end) / 2 + 0.41, (a + b) / 2);
        rail.rotation.x = -Math.atan2(end - start, b - a);
        rail.castShadow = rail.receiveShadow = true;
        group.add(rail);
      }
      for (const z of hangerZs) {
        const top = archY(z);
        const base = deckYAt(z);
        const h = Math.max(0.4, top - base);
        hangerMatrix.makeScale(1, h, 1).setPosition(centerX + sideX, (base + top) / 2, z);
        hangers.setMatrixAt(index++, hangerMatrix);
      }
    }
    group.add(hangers);

    // 桥灯与暖色光池
    const lampIron = new THREE.MeshStandardMaterial({ color: 0x2e2421, roughness: 0.65, metalness: 0.5 });
    const lampBulb = new THREE.MeshStandardMaterial({
      color: 0xffd58a,
      emissive: 0xff9b45,
      emissiveIntensity: 0.6,
      roughness: 0.32,
    });
    registerGlow(lampBulb, 2.8, 0.6);
    const lampGeo = new THREE.SphereGeometry(0.32, 10, 8);
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.1, 2.8, 6);
    const lampZs = [88, 70, 50, 30, 10, -10, -30, -50, -68];
    lampZs.forEach((z, index) => {
      const y = deckYAt(z);
      for (const sideX of [-offset, offset]) {
        const pole = new THREE.Mesh(poleGeo, lampIron);
        pole.position.set(centerX + sideX, y + 1.4, z);
        group.add(pole);
        const bulb = new THREE.Mesh(lampGeo, lampBulb);
        bulb.position.set(centerX + sideX, y + 2.95, z);
        group.add(bulb);
      }
      if (index % 2 === 0) {
        const light = new THREE.PointLight(0xffb46a, 0, 46, 2);
        light.position.set(centerX, y + 4.2, z);
        group.add(light);
        nightLights.push({ light, base: 0, night: 110 });
      }
    });
    scene.add(group);
  }
  buildRedDragonBridge();

  // 6. 卧舟水洞
  function buildDragonTunnel(): void {
    const { centerX, startZ, endZ, width, floorStartY, floorEndY, ceilingHeight } = TUNNEL_CONFIG;
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0x20262b,
      roughness: 0.96,
      metalness: 0.02,
      side: THREE.BackSide,
    });
    const glowWaterMat = new THREE.MeshStandardMaterial({
      color: 0x2de1fc,
      emissive: 0x18a4c7,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    });
    registerGlow(glowWaterMat, 1.6, 0.85);

    const steps = 16;
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const zMid = THREE.MathUtils.lerp(startZ, endZ, (t0 + t1) * 0.5);
      const yMid = THREE.MathUtils.lerp(floorStartY, floorEndY, (t0 + t1) * 0.5);
      const segLen = Math.abs(endZ - startZ) / steps + 1.2;

      // 完整洞筒：从拱顶到路面以下完全包住，避免从侧缝看到外面
      const tubeGeo = new THREE.CylinderGeometry(
        width * 0.6,
        width * 0.6,
        segLen * 1.035,
        16,
        1,
        true,
      );
      tubeGeo.rotateX(Math.PI / 2);
      const tube = new THREE.Mesh(tubeGeo, rockMat);
      tube.position.set(centerX, yMid + ceilingHeight * 0.11, zMid);
      tube.scale.y = 0.86;
      scene.add(tube);

      // 两侧暗河光带
      for (const sx of [-width * 0.45, width * 0.45]) {
        const strip = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.3, segLen * 0.85), glowWaterMat);
        strip.position.set(centerX + sx, yMid + 0.15, zMid);
        scene.add(strip);
      }
    }

    // 洞里几盏冷色灯，给盘山公路的归途一点方向感
    for (const frac of [0.2, 0.45, 0.68, 0.88]) {
      const t = THREE.MathUtils.lerp(startZ, endZ, frac);
      const floorY = THREE.MathUtils.lerp(floorStartY, floorEndY, frac);
      const light = new THREE.PointLight(0x65d9ff, 0, 50, 2);
      light.position.set(centerX, floorY + 4.2, t);
      scene.add(light);
      nightLights.push({ light, base: 26, night: 54 });
    }
  }
  buildDragonTunnel();

  // The western bore has a level floor and its own warm guide lights.
  const west = WEST_TUNNEL;
  const bore = new THREE.Mesh(
    new THREE.CylinderGeometry(11.5, 11.5, west.end - west.start, 20, 1, true),
    new THREE.MeshStandardMaterial({ color: 0x626369, side: THREE.DoubleSide, roughness: 1 }),
  );
  bore.rotation.x = Math.PI / 2;
  bore.position.set(west.x, west.floor + 0.8, (west.start + west.end) / 2);
  bore.scale.z = 0.87;
  scene.add(bore);
  const guideCount = Math.max(4, Math.floor(Math.abs(west.end - west.start) / 8));
  const guides = new THREE.InstancedMesh(new THREE.BoxGeometry(0.24, 0.28, 4),
    new THREE.MeshBasicMaterial({ color: 0xffd591 }), guideCount * 2);
  const transform = new THREE.Matrix4();
  for (let i = 0; i < guideCount; i++) {
    const gz = THREE.MathUtils.lerp(west.start, west.end, (i + 0.5) / guideCount);
    for (const side of [-1, 1]) {
      guides.setMatrixAt(i * 2 + (side > 0 ? 1 : 0),
        transform.makeTranslation(west.x + side * 10.5, west.floor + 4.55, gz));
    }
  }
  scene.add(guides);

  // 7. 各地标古建与奇观
  function buildLandmarks(): void {
    const whiteWall = new THREE.MeshStandardMaterial({ color: 0xedeae2, roughness: 0.88 });
    const darkTile = new THREE.MeshStandardMaterial({ color: 0x2a3138, roughness: 0.72 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x6b3a24, roughness: 0.8 });
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xf4bd42,
      roughness: 0.4,
      metalness: 0.5,
      emissive: 0x664000,
      emissiveIntensity: 0.35,
    });
    const palaceDark = new THREE.MeshStandardMaterial({ color: 0x232026, roughness: 0.75 });
    const palaceRed = new THREE.MeshStandardMaterial({ color: 0x9c2823, roughness: 0.65 });
    const towerTexture = createTowerTexture();
    const glassBlue = new THREE.MeshStandardMaterial({
      map: towerTexture,
      emissiveMap: towerTexture,
      emissive: 0xffffff,
      emissiveIntensity: 0.1,
      color: 0xb9d4e4,
      roughness: 0.3,
      metalness: 0.15,
      envMapIntensity: 0.6,
    });
    const towerRoof = new THREE.MeshStandardMaterial({ color: 0x1c232b, roughness: 0.7, metalness: 0.25 });
    const neonMat = new THREE.MeshStandardMaterial({
      color: 0x42e8ff,
      emissive: 0x00b4ff,
      emissiveIntensity: 0.7,
    });
    const danxiaMat = new THREE.MeshStandardMaterial({ color: 0xb04832, roughness: 0.92 });
    const basaltMat = new THREE.MeshStandardMaterial({ color: 0x35383d, roughness: 0.95 });
    const windowWarm = new THREE.MeshStandardMaterial({
      color: 0x182531,
      emissive: 0xffb65b,
      emissiveIntensity: 0.06,
      roughness: 0.4,
      metalness: 0.1,
    });
    const windowCool = new THREE.MeshStandardMaterial({
      color: 0x14242e,
      emissive: 0x74dced,
      emissiveIntensity: 0.05,
      roughness: 0.38,
      metalness: 0.1,
    });
    const windowGeo = new THREE.PlaneGeometry(1, 1);

    registerGlow(goldMat, 0.85, 0.35);
    registerGlow(neonMat, 2.4, 0.7);
    registerGlow(glassBlue, 1.35, 0.1);
    registerGlow(windowWarm, 1.55, 0.06);
    registerGlow(windowCool, 1.35, 0.05);

    const addWindow = (
      parent: THREE.Object3D,
      x: number,
      y: number,
      z: number,
      rotationY: number,
      width: number,
      height: number,
      material: THREE.MeshStandardMaterial = windowWarm,
    ): void => {
      const win = new THREE.Mesh(windowGeo, material);
      win.position.set(x, y, z);
      win.rotation.y = rotationY;
      win.scale.set(width, height, 1);
      parent.add(win);
    };

    const addSign = (
      text: string,
      sub: string,
      x: number,
      y: number,
      z: number,
      rotationY: number,
      width: number,
      height: number,
      colors: { bg: string; fg: string; border: string },
      parent: THREE.Object3D = scene,
    ): void => {
      const texture = createSignTexture(text, sub, colors.bg, colors.fg, colors.border);
      const material = new THREE.MeshStandardMaterial({
        map: texture,
        emissiveMap: texture,
        emissive: 0xffffff,
        emissiveIntensity: 0.2,
        roughness: 0.62,
        metalness: 0.12,
      });
      registerGlow(material, 1.25, 0.2);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
      sign.position.set(x, y, z);
      sign.rotation.y = rotationY;
      parent.add(sign);
    };

    // A. 凌云琉璃塔（九层八角古塔 · 霁州旧城）
    const pagoda = new THREE.Group();
    const pagBaseY = getTerrainHeight(pagodaSite.x, pagodaSite.z);
    pagoda.position.set(pagodaSite.x, pagBaseY, pagodaSite.z);
    const basePlatform = new THREE.Mesh(new THREE.CylinderGeometry(13, 15, 3, 8), whiteWall);
    basePlatform.position.y = 1.5;
    pagoda.add(basePlatform);
    for (let floor = 0; floor < 9; floor++) {
      const scale = 1 - floor * 0.068;
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(6.8 * scale, 7.2 * scale, 4.4, 8),
        floor % 2 === 0 ? whiteWall : woodMat
      );
      body.position.y = 3 + floor * 4.6 + 2.2;
      body.castShadow = true;
      pagoda.add(body);

      for (let side = 0; side < 4; side++) {
        const angle = (side / 4) * Math.PI * 2 + Math.PI / 4;
        addWindow(
          pagoda,
          Math.sin(angle) * 7.05 * scale,
          3 + floor * 4.6 + 2.6,
          Math.cos(angle) * 7.05 * scale,
          angle,
          0.8,
          1.25,
          floor % 3 === 0 ? windowCool : windowWarm,
        );
      }

      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(9.6 * scale, 2.2, 8),
        floor === 8 ? goldMat : darkTile
      );
      roof.position.y = 3 + floor * 4.6 + 4.7;
      roof.castShadow = true;
      pagoda.add(roof);
    }
    const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.8, 6.5, 8), goldMat);
    spire.position.y = 3 + 9 * 4.6 + 3.2;
    pagoda.add(spire);
    scene.add(pagoda);
    const pagodaLight = new THREE.PointLight(0xffbf76, 0, 72, 2);
    pagodaLight.position.set(pagodaSite.x, pagBaseY + 23, pagodaSite.z);
    scene.add(pagodaLight);
    nightLights.push({ light: pagodaLight, base: 0, night: 170 });

    // B. 醉月凭栏阁 & 青石绣巷（霁州旧城）
    const townGroup = new THREE.Group();
    const { x: px, z: pz } = pavilion;
    const pavY = getTerrainHeight(px, pz);
    const terrace = new THREE.Mesh(new THREE.BoxGeometry(24, 3.2, 18), new THREE.MeshStandardMaterial({ color: 0x7a7872 }));
    terrace.position.set(px, pavY + 1.6, pz);
    townGroup.add(terrace);
    const hall1 = new THREE.Mesh(new THREE.BoxGeometry(16, 6.5, 11), whiteWall);
    hall1.position.set(px, pavY + 6.4, pz);
    hall1.castShadow = true;
    townGroup.add(hall1);
    // 凭栏阁面向江面的暖窗（南面朝江）
    for (const wx of [-5.5, -1.8, 1.8, 5.5]) {
      addWindow(townGroup, px + wx, pavY + 7.4, pz + 5.53, 0, 1.5, 1.55, windowWarm);
    }
    const townLight = new THREE.PointLight(0xffb364, 0, 58, 2);
    townLight.position.set(px, pavY + 7, pz + 5);
    scene.add(townLight);
    nightLights.push({ light: townLight, base: 0, night: 120 });
    const roof1 = new THREE.Mesh(new THREE.ConeGeometry(13.5, 4.5, 4), darkTile);
    roof1.rotation.y = Math.PI / 4;
    roof1.position.set(px, pavY + 11.6, pz);
    townGroup.add(roof1);

    // 周边青石绣巷古民居矩阵（江北旧城）
    for (const [hx, hz, rot] of alleys) {
      const hy = getTerrainHeight(hx, hz);
      const house = new THREE.Group();
      house.position.set(hx, hy, hz);
      house.rotation.y = rot;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(15, 6.2, 10), whiteWall);
      wall.position.y = 3.1;
      wall.castShadow = true;
      house.add(wall);
      const hRoof = new THREE.Mesh(new THREE.ConeGeometry(11.5, 3.4, 4), darkTile);
      hRoof.rotation.y = Math.PI / 4;
      hRoof.position.y = 7.8;
      house.add(hRoof);
      // 檐下红灯笼
      const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 8), palaceRed);
      lantern.position.set(0, 5.1, 5.3);
      house.add(lantern);
      // 马头墙下的暖窗与冷窗错落，夜色里像有人家
      for (const wx of [-4.6, 4.6]) {
        addWindow(house, wx, 4.15, 5.02, 0, 1.7, 1.25, wx < 0 ? windowWarm : windowCool);
        addWindow(house, wx, 4.15, -5.02, Math.PI, 1.7, 1.25, windowWarm);
      }
      townGroup.add(house);
    }
    scene.add(townGroup);

    // C. 1932 铁笛旧驿（老火车站月台 + 复古蒸汽机车）
    const railGroup = new THREE.Group();
    const ry = getTerrainHeight(stationSite.x, stationSite.z);
    const station = new THREE.Mesh(
      new THREE.BoxGeometry(stationSite.w, 8.5, stationSite.d),
      new THREE.MeshStandardMaterial({ color: 0x8f4334, roughness: 0.85 })
    );
    station.position.set(stationSite.x, ry + 4.25, stationSite.z);
    station.castShadow = true;
    railGroup.add(station);
    const stRoof = new THREE.Mesh(new THREE.BoxGeometry(stationSite.w + 3, 1.5, stationSite.d + 2), darkTile);
    stRoof.position.set(stationSite.x, ry + 9.2, stationSite.z);
    railGroup.add(stRoof);

    for (const wx of [-13, -7.5, -2, 3.5, 9]) {
      addWindow(
        railGroup, stationSite.x + wx, ry + 5.3,
        stationSite.z - stationSite.d / 2 - 0.03, Math.PI, 3.1, 2.2, windowWarm,
      );
    }
    addSign(
      '1932 铁笛旧驿',
      '蒸汽机车 · 老月台',
      stationSite.x,
      ry + 10.1,
      stationSite.z - stationSite.d / 2 - 0.18,
      Math.PI,
      16.5,
      5.15,
      { bg: '#221c17', fg: '#f0d595', border: '#9c6d3e' },
      railGroup,
    );
    const stationLight = new THREE.PointLight(0xffb066, 0, 64, 2);
    stationLight.position.set(stationSite.x, ry + 6.4, stationSite.z - 12);
    scene.add(stationLight);
    nightLights.push({ light: stationLight, base: 0, night: 120 });

    // 老铁轨与复古蒸汽机车
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x3a3e42, metalness: 0.8, roughness: 0.4 });
    const trackZ = stationSite.z - stationSite.d / 2 - 7.2;
    for (const rz of [trackZ, trackZ + 2.2]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(140, 0.25, 0.25), ironMat);
      rail.position.set(stationSite.x + 10, ry + 0.15, rz);
      railGroup.add(rail);
    }
    // 蒸汽机车头
    const loco = new THREE.Group();
    loco.position.set(stationSite.x - 25, ry + 0.3, trackZ + 0.9);
    const boiler = new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 10.5, 16), palaceDark);
    boiler.rotation.z = Math.PI / 2;
    boiler.position.set(1.5, 2.4, 0);
    loco.add(boiler);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(4.5, 4.2, 3.6), palaceDark);
    cab.position.set(-5.2, 2.9, 0);
    loco.add(cab);
    const funnel = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.4, 2.2, 10), goldMat);
    funnel.position.set(5.2, 4.4, 0);
    loco.add(funnel);
    railGroup.add(loco);
    // 绿皮车厢 x2
    for (let c = 0; c < 2; c++) {
      const coach = new THREE.Mesh(
        new THREE.BoxGeometry(16, 3.8, 3.3),
        new THREE.MeshStandardMaterial({ color: 0x255939, roughness: 0.6 })
      );
      coach.position.set(stationSite.x - 43 - c * 18, ry + 2.3, trackZ + 0.9);
      coach.castShadow = true;
      railGroup.add(coach);
    }
    scene.add(railGroup);

    // D. 玉簪孤峰山顶八角亭
    const peakY = getTerrainHeight(ANCHORS.mountainPeak.x, ANCHORS.mountainPeak.z);
    const peakPav = new THREE.Group();
    peakPav.position.set(ANCHORS.mountainPeak.x, peakY - 0.5, ANCHORS.mountainPeak.z);
    const pBase = new THREE.Mesh(new THREE.CylinderGeometry(5, 6, 1.5, 8), whiteWall);
    peakPav.add(pBase);
    const pRoof = new THREE.Mesh(new THREE.ConeGeometry(6.8, 3.2, 8), goldMat);
    pRoof.position.y = 6.2;
    peakPav.add(pRoof);
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2;
      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 4.8, 8), palaceRed);
      col.position.set(Math.cos(ang) * 3.8, 3, Math.sin(ang) * 3.8);
      peakPav.add(col);
    }
    scene.add(peakPav);

    // E. 梦华千宫 & 万象风华台
    const palGroup = new THREE.Group();
    const palY = getTerrainHeight(palace.x, palace.z);
    palGroup.position.set(palace.x, palY, palace.z);
    const podium = new THREE.Mesh(new THREE.BoxGeometry(palace.w, 7.5, palace.d), palaceDark);
    podium.position.y = 3.75;
    podium.receiveShadow = true;
    palGroup.add(podium);
    const mainHall = new THREE.Mesh(new THREE.BoxGeometry(58, 18, 28), palaceRed);
    mainHall.position.y = 16.5;
    mainHall.castShadow = true;
    palGroup.add(mainHall);
    const palRoof1 = new THREE.Mesh(new THREE.ConeGeometry(42, 10, 4), palaceDark);
    palRoof1.rotation.y = Math.PI / 4;
    palRoof1.scale.set(1.3, 1, 0.85);
    palRoof1.position.y = 30.5;
    palGroup.add(palRoof1);

    for (const wx of [-23, -17, -11, -5, 5, 11, 17, 23]) {
      addWindow(palGroup, wx, 15.4, -14.04, Math.PI, 3.1, 6.2, windowWarm);
    }
    for (const wx of [-23, -11, 11, 23]) {
      addWindow(palGroup, wx, 24.0, -14.04, Math.PI, 2.6, 3.6, windowCool);
    }
    addSign(
      '梦华千宫',
      '万象风华台',
      0,
      25.6,
      -14.12,
      Math.PI,
      17,
      5.3,
      { bg: '#1e1210', fg: '#f6cc78', border: '#d7a652' },
      palGroup,
    );
    const palaceLightA = new THREE.PointLight(0xffa95c, 0, 95, 2);
    palaceLightA.position.set(palace.x, palY + 12, palace.z - 25);
    scene.add(palaceLightA);
    nightLights.push({ light: palaceLightA, base: 0, night: 180 });
    // 嘉年华霓虹拱门（万象风华台前）
    const gate = new THREE.Mesh(new THREE.TorusGeometry(16, 0.9, 8, 28, Math.PI), neonMat);
    gate.position.set(-22, 0.2, -55);
    gate.rotation.y = Math.PI * 0.12;
    palGroup.add(gate);
    scene.add(palGroup);

    // F. 锦帆云肆现代商贸矩阵
    let tallestMallY = 0;
    for (const { x: mx, z: mz, w, h, d } of markets) {
      const my = getTerrainHeight(mx, mz);
      tallestMallY = Math.max(tallestMallY, my);
      const mall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), glassBlue);
      mall.position.set(mx, my + h / 2, mz);
      mall.castShadow = true;
      scene.add(mall);

      const cityRoof = new THREE.Mesh(new THREE.BoxGeometry(38, 1.8, 92), towerRoof);
      cityRoof.position.set(mx, my + h + 0.9, mz);
      scene.add(cityRoof);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(45, 0.9, 106), neonMat);
      trim.position.set(mx, my + h, mz);
      scene.add(trim);
    }
    addSign(
      '锦帆云肆',
      '万国玻璃商贸矩阵',
      ANCHORS.market.x - 86,
      22,
      ANCHORS.market.z + 80,
      -Math.PI / 2,
      17,
      5.4,
      { bg: '#0d1a24', fg: '#92e5f2', border: '#3fc7dc' },
    );
    const marketLight = new THREE.PointLight(0x58d8ff, 0, 100, 2);
    marketLight.position.set(ANCHORS.market.x, tallestMallY + 18, ANCHORS.market.z);
    scene.add(marketLight);
    nightLights.push({ light: marketLight, base: 0, night: 150 });

    // G. 西北太极棋坪村
    const vCenterY = getTerrainHeight(ANCHORS.village.x, ANCHORS.village.z);
    const pond = new THREE.Mesh(
      new THREE.CircleGeometry(14, 24),
      new THREE.MeshStandardMaterial({ color: 0x3b868e, roughness: 0.15 })
    );
    pond.rotation.x = -Math.PI / 2;
    pond.position.set(ANCHORS.village.x, vCenterY + 0.15, ANCHORS.village.z);
    scene.add(pond);

    for (const { x: vx, z: vz, yaw, radius: ringR, w, d } of village) {
      const vy = getTerrainHeight(vx, vz);
      const h = new THREE.Group();
      h.position.set(vx, vy, vz);
      h.rotation.y = yaw;
      const hw = new THREE.Mesh(new THREE.BoxGeometry(w, 5.2, d), whiteWall);
      hw.position.y = 2.6;
      hw.castShadow = true;
      h.add(hw);
      const hr = new THREE.Mesh(new THREE.ConeGeometry(9.8, 2.8, 4), darkTile);
      hr.rotation.y = Math.PI / 4;
      hr.position.y = 6.6;
      h.add(hr);
      addWindow(h, -3.2, 3.15, 4.28, 0, 1.7, 1.25, windowWarm);
      addWindow(h, 3.2, 3.15, 4.28, 0, 1.7, 1.25, ringR < 30 ? windowCool : windowWarm);
      scene.add(h);
    }
    addSign(
      '太极棋坪村',
      '八卦水乡 · 花海梯田',
      ANCHORS.village.x,
      vCenterY + 10.5,
      ANCHORS.village.z + 16,
      0,
      11,
      3.45,
      { bg: '#1b231d', fg: '#eed99c', border: '#7f9a6b' },
    );

    // H. 西南赤壁丹崖 & 玄石烟村
    for (const [px, pz, rad, h] of pillars) {
      const py = getTerrainHeight(px, pz);
      const cliff = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.72, rad, h, 9), danxiaMat);
      cliff.position.set(px, py + h * 0.45, pz);
      cliff.castShadow = true;
      scene.add(cliff);
    }

    for (const { x: ux, z: uz, w, d } of huts) {
      const uy = getTerrainHeight(ux, uz);
      const hut = new THREE.Mesh(new THREE.BoxGeometry(w, 5, d), basaltMat);
      hut.position.set(ux, uy + 2.5, uz);
      hut.castShadow = true;
      scene.add(hut);
      const hutRoof = new THREE.Mesh(new THREE.ConeGeometry(8.2, 2.5, 4), darkTile);
      hutRoof.rotation.y = Math.PI / 4;
      hutRoof.position.set(ux, uy + 6.2, uz);
      scene.add(hutRoof);
    }

    // I. 飞跃跳台可视化构造
    const rampMat = new THREE.MeshStandardMaterial({ color: 0xb87635, roughness: 0.8 });
    const rampAccent = new THREE.MeshStandardMaterial({
      color: 0xff9429,
      emissive: 0xff6a00,
      emissiveIntensity: 0.6,
    });
    for (const r of STUNT_RAMPS) {
      const rg = new THREE.Group();
      rg.position.set(r.x, r.baseY, r.z);
      rg.rotation.y = r.headingRad;
      const slopeLen = Math.sqrt(r.length * r.length + r.height * r.height);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.7, slopeLen), rampMat);
      deck.position.set(0, r.height * 0.5 - 0.1, 0);
      deck.rotation.x = -Math.atan2(r.height, r.length);
      deck.castShadow = true;
      rg.add(deck);

      const lip = new THREE.Mesh(new THREE.BoxGeometry(r.width, 0.4, 1.2), rampAccent);
      lip.position.set(0, r.height + 0.1, r.length * 0.5);
      rg.add(lip);
      scene.add(rg);
    }
  }
  buildLandmarks();

  // 7-1. 城市建筑、校园、商场、高速公路与桥梁设施
  buildCityStructures({ scene, registerGlow, nightLights });

  // 8. InstancedMesh 大规模生态植被（针叶林、团块阔叶林、四季树木、油菜花海）
  // 3D 叶团的预算：约 8.4k 棵树。所有树共用同一套材质并分树种做少量随机
  // 变体，枝干和叶团都是实体几何，任意角度都不会退化成纸片。
  const PINE_TARGET = 5000;
  const BROADLEAF_TARGET = 1400;
  const BIRCH_TARGET = 2200;
  const flowerCount = 900 * 16;
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x8a7154, roughness: 0.95, flatShading: false, map: createBarkTexture('dark') });
  const birchMat = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.95, metalness: 0, map: createBarkTexture('birch') });
  // 3D 叶团：顶点色做顶部受光/底部暗部，实际叶色由 instanceColor 承担。
  // 没有贴图、没有 alpha 镂空、没有 DoubleSide —— 树冠是真的实体。
  const leafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1,
    metalness: 0,
    vertexColors: true,
    flatShading: true,
  });
  // 风摆：越高的枝叶摆幅越大，根部保持稳定。
  leafMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = 'uniform float uTime;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float swayWeight = clamp((position.y - 0.4) / 5.0, 0.12, 1.0);
      float phase = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
      transformed += vec3(
        sin(uTime * 1.35 + phase + position.x * 0.32 + position.y * 0.18),
        0.0,
        cos(uTime * 1.1 + phase * 1.3 + position.z * 0.3)
      ) * 0.055 * swayWeight;`,
    );
    leafMat.userData.shader = shader;
  };
  const flowerMat = new THREE.MeshStandardMaterial({
    color: 0xe8b923,
    roughness: 0.95,
    metalness: 0,
    transparent: true,
    opacity: 1,
  });
  const flowerGeo = new THREE.IcosahedronGeometry(0.105, 0);
  const flowers = new THREE.InstancedMesh(flowerGeo, flowerMat, flowerCount);
  flowers.castShadow = false;

  const dummy = new THREE.Object3D();
  // 伪随机确定性生成器
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 粉彩森林：每棵树从明快秋色系随机取一色，再叠 ±8% 明度抖动。
  const crownPalette = [
    new THREE.Color(0xf2c94c), // 明黄
    new THREE.Color(0xeb8c34), // 暖橙
    new THREE.Color(0xe05248), // 珊瑚红
    new THREE.Color(0x6eb854), // 鲜绿
  ];
  const broadleafPalette = [
    ...crownPalette,
    new THREE.Color(0xe7b43f),
    new THREE.Color(0x7fb85b),
    new THREE.Color(0xc9563e),
  ];
  const pinePalette = [
    new THREE.Color(0x2f6b4b),
    new THREE.Color(0x3c7a53),
    new THREE.Color(0x4b895b),
    new THREE.Color(0x2b5a43),
    new THREE.Color(0x5c8a4c),
    new THREE.Color(0x7d914e),
  ];
  const streetPalette = [
    new THREE.Color(0x5f8f4e),
    new THREE.Color(0x74a357),
    new THREE.Color(0x4f7e49),
    new THREE.Color(0x9ca64c),
  ];
  const teaPalette = [
    new THREE.Color(0x5f934e),
    new THREE.Color(0x72a45a),
    new THREE.Color(0x4c7f49),
    new THREE.Color(0x86ae5f),
  ];
  const crownTint = new THREE.Color();
  function setTint(mesh: THREE.InstancedMesh, index: number, palette: THREE.Color[]): void {
    crownTint.copy(palette[Math.floor(rand() * palette.length)]);
    const brightness = 0.9 + rand() * 0.2;
    crownTint.multiplyScalar(brightness);
    mesh.setColorAt(index, crownTint);
  }
  function setCrownTint(mesh: THREE.InstancedMesh, index: number): void {
    setTint(mesh, index, crownPalette);
  }

  interface TreeBatch {
    variant: TreeVariant;
    trunk: THREE.InstancedMesh;
    crown: THREE.InstancedMesh;
    count: number;
    capacity: number;
  }
  function makeTreeBatches(
    variants: TreeVariant[], trunkMaterial: THREE.Material, capacityPerVariant: number,
  ): TreeBatch[] {
    return variants.map(variant => {
      const trunk = new THREE.InstancedMesh(variant.trunk, trunkMaterial, capacityPerVariant);
      const crown = new THREE.InstancedMesh(variant.crown, leafMat, capacityPerVariant);
      for (const mesh of [trunk, crown]) {
        mesh.count = 0;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
        scene.add(mesh);
      }
      return { variant, trunk, crown, count: 0, capacity: capacityPerVariant };
    });
  }
  const pineBatches = makeTreeBatches(
    [8101, 8102, 8103, 8104].map(seedValue => createTreeVariant('pine', seedValue)),
    trunkMat, 1600,
  );
  const broadleafBatches = makeTreeBatches(
    [8201, 8202, 8203, 8204].map(seedValue => createTreeVariant('broadleaf', seedValue)),
    trunkMat, 480,
  );
  const birchBatches = makeTreeBatches(
    [8301, 8302, 8303].map(seedValue => createTreeVariant('birch', seedValue)),
    birchMat, 900,
  );

  /** Lowest nearby rendered terrain sample so roots never hover on a slope. */
  function treeBaseY(x: number, z: number): number {
    const r = 0.72;
    const min = Math.min(
      landY(x, z), landY(x + r, z), landY(x - r, z), landY(x, z + r), landY(x, z - r),
    );
    return min - 0.1;
  }

  /**
   * Place one tree variant. Trunk and crown share one matrix so the branches
   * and leaf clusters are locked to the same origin; roots extend below the
   * lowest local terrain sample and collision is registered immediately.
   */
  function placeTree(
    batches: TreeBatch[], x: number, z: number, scale: number, palette: THREE.Color[],
  ): boolean {
    const start = Math.floor(rand() * batches.length);
    let batch: TreeBatch | null = null;
    for (let k = 0; k < batches.length; k++) {
      const candidate = batches[(start + k) % batches.length];
      if (candidate.count < candidate.capacity) {
        batch = candidate;
        break;
      }
    }
    if (!batch) return false;
    const ground = treeBaseY(x, z);
    dummy.position.set(x, ground, z);
    dummy.rotation.set((rand() - 0.5) * 0.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.1);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    const index = batch.count++;
    batch.trunk.setMatrixAt(index, dummy.matrix);
    batch.crown.setMatrixAt(index, dummy.matrix);
    setTint(batch.crown, index, palette);
    registerTreeCollider(
      x, z,
      Math.max(0.28, batch.variant.trunkRadius * scale * 0.96),
      ground,
      ground + batch.variant.height * scale,
    );
    return true;
  }
  function finalizeTreeBatches(): void {
    for (const batch of [...pineBatches, ...broadleafBatches, ...birchBatches]) {
      batch.trunk.count = batch.count;
      batch.crown.count = batch.count;
      batch.trunk.instanceMatrix.needsUpdate = true;
      batch.crown.instanceMatrix.needsUpdate = true;
      if (batch.crown.instanceColor) batch.crown.instanceColor.needsUpdate = true;
    }
  }

  // 花海的独立抖动色（围绕 1.0，与季节花色相乘）。
  const flowerTint = new THREE.Color();
  // 草簇的田畴融合色（与季节草色相乘）。
  const grassJitter = new THREE.Color();

  // ---------------------------------------------------------------------
  // Sparse vegetation clearance grids. The scatter passes evaluate hundreds
  // of thousands of candidate points; walking all smoothed road segments and
  // solids per candidate was the main boot-time cost. Segments and building
  // footprints are binned once into 32 m cells and queries only inspect the
  // few entries in the point's own cell.
  // ---------------------------------------------------------------------
  const VEG_CELL = 32;
  const VEG_MIN = -WORLD_HALF_SIZE - 100;
  const VEG_COLS = Math.ceil((WORLD_HALF_SIZE * 2 + 200) / VEG_CELL) + 1;
  const VEG_INDEX_EXTRA = 4.2;
  interface VegRoadSeg {
    roadId: string; ax: number; az: number; dx: number; dz: number; lenSq: number; clear: number;
  }
  const vegRoadCells = new Map<number, VegRoadSeg[]>();
  const vegSolidCells = new Map<number, typeof solids[number][]>();
  const vegKey = (x: number, z: number): number => {
    const cx = Math.floor((x - VEG_MIN) / VEG_CELL);
    const cz = Math.floor((z - VEG_MIN) / VEG_CELL);
    return cx < 0 || cz < 0 || cx >= VEG_COLS || cz >= VEG_COLS ? -1 : cz * VEG_COLS + cx;
  };
  for (const road of ROADS) {
    const clear = getRoadClearHalfWidth(road);
    const count = road.closed ? road.nodes.length : road.nodes.length - 1;
    for (let i = 0; i < count; i++) {
      const a = road.nodes[i];
      const b = road.nodes[(i + 1) % road.nodes.length];
      const dx = b.x - a.x, dz = b.z - a.z;
      const lenSq = dx * dx + dz * dz;
      if (lenSq < 1) continue;
      const seg: VegRoadSeg = { roadId: road.id, ax: a.x, az: a.z, dx, dz, lenSq, clear };
      const reach = clear + VEG_INDEX_EXTRA;
      const x0 = Math.floor((Math.min(a.x, b.x) - reach - VEG_MIN) / VEG_CELL);
      const x1 = Math.floor((Math.max(a.x, b.x) + reach - VEG_MIN) / VEG_CELL);
      const z0 = Math.floor((Math.min(a.z, b.z) - reach - VEG_MIN) / VEG_CELL);
      const z1 = Math.floor((Math.max(a.z, b.z) + reach - VEG_MIN) / VEG_CELL);
      for (let cz = Math.max(0, z0); cz <= Math.min(VEG_COLS - 1, z1); cz++) {
        for (let cx = Math.max(0, x0); cx <= Math.min(VEG_COLS - 1, x1); cx++) {
          const key = cz * VEG_COLS + cx;
          const list = vegRoadCells.get(key);
          if (list) list.push(seg);
          else vegRoadCells.set(key, [seg]);
        }
      }
    }
  }
  for (const site of solids) {
    const reach = 6.0;
    const x0 = Math.floor((site.x - site.halfX - reach - VEG_MIN) / VEG_CELL);
    const x1 = Math.floor((site.x + site.halfX + reach - VEG_MIN) / VEG_CELL);
    const z0 = Math.floor((site.z - site.halfZ - reach - VEG_MIN) / VEG_CELL);
    const z1 = Math.floor((site.z + site.halfZ + reach - VEG_MIN) / VEG_CELL);
    for (let cz = Math.max(0, z0); cz <= Math.min(VEG_COLS - 1, z1); cz++) {
      for (let cx = Math.max(0, x0); cx <= Math.min(VEG_COLS - 1, x1); cx++) {
        const key = cz * VEG_COLS + cx;
        const list = vegSolidCells.get(key);
        if (list) list.push(site);
        else vegSolidCells.set(key, [site]);
      }
    }
  }
  function roadBlocked(x: number, z: number, selfId: string | null, extra: number): boolean {
    const key = vegKey(x, z);
    if (key < 0) return false;
    const list = vegRoadCells.get(key);
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const s = list[i];
      if (selfId !== null && s.roadId === selfId) continue;
      let t = ((x - s.ax) * s.dx + (z - s.az) * s.dz) / s.lenSq;
      t = Math.max(0, Math.min(1, t));
      const px = s.ax + s.dx * t;
      const pz = s.az + s.dz * t;
      const limit = s.clear + extra;
      if ((x - px) * (x - px) + (z - pz) * (z - pz) < limit * limit) return true;
    }
    return false;
  }
  function solidBlocked(x: number, z: number, extra: number): boolean {
    const key = vegKey(x, z);
    if (key < 0) return false;
    const list = vegSolidCells.get(key);
    if (!list) return false;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (Math.abs(x - b.x) < b.halfX + extra && Math.abs(z - b.z) < b.halfZ + extra) return true;
    }
    return false;
  }

  function isSafeForFoliage(x: number, z: number, roadExtra = 0): boolean {
    if (TUNNEL_BORES.some(b => Math.abs(x - b.centerX) < b.halfSpan + 4 &&
      z > b.zStart - 12 && z < b.zEnd + 12)) return false;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.8) return false;
    const ldx = x - LAKE_CENTER.x;
    const ldz = z - LAKE_CENTER.z;
    if (ldx * ldx + ldz * ldz < (LAKE_RADIUS + 14) ** 2) return false;
    if (isOnSandbarIsland(x, z) > 0.3 && Math.abs(x + 20) < 18) return false;

    // 避开所有道路（含路肩/人行道；闭合环路也要检查末段回到起点的那一段）
    if (roadBlocked(x, z, null, roadExtra)) return false;
    // 避开新增城市建筑（贴墙种树会穿进墙体）
    if (solidBlocked(x, z, 2.6)) return false;
    if (viaductPiers.some(p => Math.hypot(x - p.x, z - p.z) < p.radius + 2.6)) return false;
    // 洞口前后留出净空：树冠不能从洞门两侧探进洞里（原先进出洞时会出现大片绿三角）
    if (
      Math.hypot(x - TUNNEL_CONFIG.centerX, z - TUNNEL_CONFIG.startZ) < 26 ||
      Math.hypot(x - TUNNEL_CONFIG.centerX, z - TUNNEL_CONFIG.endZ) < 26
    ) {
      return false;
    }
    // 避开三江水系与两湖南岸（含河漫滩）
    {
      const rn = riverNetworkNearest(x, z);
      if (rn.dist < rn.halfWidth + 30) return false;
      const hx = (x - HUHAITANG.x) / HUHAITANG.rx;
      const hz = (z - HUHAITANG.z) / HUHAITANG.rz;
      if (hx * hx + hz * hz < 1.45 * 1.45) return false;
      if (Math.hypot(x - XIANYUAN_LAKE.x, z - XIANYUAN_LAKE.z) < XIANYUAN_LAKE.radius + 55) return false;
    }
    return true;
  }

  let placedPines = 0;
  let attempts = 0;
  while (placedPines < 2100 && attempts < 30000) {
    attempts++;
    const x = (rand() - 0.5) * 2120;
    const z = (rand() - 0.5) * 2080;
    if (!isSafeForFoliage(x, z, 2.5)) continue;

    const y = landY(x, z);
    if (y < WATER_LEVEL + 1.0 || y > 150) continue;
    const s = 0.5 + rand() * 1.15; // 高低错落的针叶林
    if (placeTree(pineBatches, x, z, s, pinePalette)) placedPines++;
  }

  // 山地密林通道：剩余松树名额全部定向种在山道（mountain 类型路段）
  // 两侧 8~120m 的坡面带——玩家在岚山盘道看到的山坡
  // 因此被森林盖住，而不是靠全图均匀撒点碰运气。
  interface MtnSeg { ax: number; az: number; dx: number; dz: number; }
  const mtnSegs: MtnSeg[] = [];
  for (const road of ROADS) {
    if (road.kind !== 'mountain') continue;
    const count = road.closed ? road.nodes.length : road.nodes.length - 1;
    for (let i = 0; i < count; i++) {
      const a = road.nodes[i];
      const b = road.nodes[(i + 1) % road.nodes.length];
      mtnSegs.push({ ax: a.x, az: a.z, dx: b.x - a.x, dz: b.z - a.z });
    }
  }
  let mtnTries = 0;
  while (placedPines < PINE_TARGET && mtnTries < 42000 && mtnSegs.length > 0) {
    mtnTries++;
    const seg = mtnSegs[Math.floor(rand() * mtnSegs.length)];
    const len = Math.hypot(seg.dx, seg.dz);
    if (len < 4) continue;
    const t = rand();
    const nx = seg.dx / len;
    const nz = seg.dz / len;
    const side = rand() < 0.5 ? -1 : 1;
    // ^1.5 偏置：近路带更密、远坡渐疏，形成连续的森林墙
    const lateral = 8 + Math.pow(rand(), 1.5) * 120;
    const x = seg.ax + seg.dx * t - nz * lateral * side;
    const z = seg.az + seg.dz * t + nx * lateral * side;
    if (!isSafeForFoliage(x, z, 2.2)) continue;
    const y = landY(x, z);
    if (y < 2.5 || y > 150) continue;
    // 坡面密林允许较陡的坡度（山道两侧的切坡也要长树）
    const hx = landY(x + 2.2, z);
    const hz = landY(x, z + 2.2);
    const slope = Math.max(Math.abs(hx - y), Math.abs(hz - y)) / 2.2;
    if (slope > 1.9) continue;
    const s = 0.55 + rand() * 1.35;
    if (placeTree(pineBatches, x, z, s, pinePalette)) placedPines++;
  }

  // 团块状阔叶林：比满地同形针叶树更接近公路电影里的林缘与色块，
  // 聚成林带而不是均匀撒点；夏季/秋季由各株 instanceColor 做色块。
  let placedBroadleaf = 0;
  attempts = 0;
  while (placedBroadleaf < BROADLEAF_TARGET && attempts < 46000) {
    attempts++;
    const x = (rand() - 0.5) * 2120;
    const z = (rand() - 0.5) * 2080;
    if (!isSafeForFoliage(x, z, 2.0)) continue;
    const y = landY(x, z);
    if (y < WATER_LEVEL + 1.4 || y > 150) continue;
    const grove =
      Math.sin(x * 0.026 + 1.3) +
      Math.cos(z * 0.024 - 0.7) +
      Math.sin((x + z) * 0.015);
    if (grove < 0.2) continue;

    const s = 0.55 + rand() * 1.15; // 阔叶树高矮错落
    if (placeTree(broadleafBatches, x, z, s, broadleafPalette)) placedBroadleaf++;
  }

  // 太极棋坪村周边油菜花海散点
  let placedFlowers = 0;
  attempts = 0;
  while (placedFlowers < flowerCount && attempts < 5000) {
    attempts++;
    const ang = rand() * Math.PI * 2;
    const rad = 58 + rand() * 145;
    const x = ANCHORS.village.x + Math.cos(ang) * rad;
    const z = ANCHORS.village.z + Math.sin(ang) * rad;
    if (!isSafeForFoliage(x, z)) continue;
    const radius = 0.8 + rand() * 1.4;
    const size = 0.7 + rand() * 0.6;
    const angle = rand() * Math.PI * 2;
    const stretch = 0.8 + rand() * 0.65;
    for (let k = 0; k < 16 && placedFlowers < flowerCount; k++) {
      const r = radius * Math.sqrt(k / 16);
      const a = angle + k * 2.4;
      const px = x + r * Math.cos(a), pz = z + stretch * r * Math.sin(a);
      const y = landY(px, pz);
      if (terrainSlope(px, pz, y) > 0.5) continue;
      const h = size * (0.14 + 0.045 * Math.sin(k * 8));
      dummy.position.set(px, y + h * 0.62, pz);
      dummy.scale.set(size, h / 0.09, size);
      dummy.rotation.set(0, a, 0);
      dummy.updateMatrix();
      flowers.setMatrixAt(placedFlowers, dummy.matrix);
      // 哑光粉彩花海：明度在 0.88–1.12 间抖动，去掉均一的塑料黄。
      const fb = 0.88 + rand() * 0.24;
      flowerTint.setRGB(fb, fb * (0.96 + rand() * 0.08), fb);
      flowers.setColorAt(placedFlowers, flowerTint);
      placedFlowers++;
    }
  }
  flowers.receiveShadow = true;
  flowers.count = placedFlowers;
  if (flowers.instanceColor) flowers.instanceColor.needsUpdate = true;
  scene.add(flowers);

  // 8-1. 细密 environ 植被层：草丛/灌木/岩石/芦苇/竹丛/香樟/岚山茶园
  // 这些层全部使用 InstancedMesh，只在构造期建立，不进入每帧 CPU 更新。
  let vegSeed = 987654321;
  const vrand = (): number => {
    vegSeed = (vegSeed * 16807) % 2147483647;
    return (vegSeed - 1) / 2147483646;
  };

  function terrainSlope(x: number, z: number, y: number): number {
    const hx = landY(x + 1.2, z);
    const hz = landY(x, z + 1.2);
    return Math.max(Math.abs(hx - y), Math.abs(hz - y)) / 1.2;
  }

  function nearRoad(x: number, z: number, selfId: string | null, extra: number): boolean {
    return roadBlocked(x, z, selfId, extra);
  }

  function inBuildingClear(x: number, z: number, extra: number): boolean {
    return solidBlocked(x, z, extra);
  }

  function inPortalClear(x: number, z: number, radius: number): boolean {
    return (
      Math.hypot(x - TUNNEL_CONFIG.centerX, z - TUNNEL_CONFIG.startZ) < radius ||
      Math.hypot(x - TUNNEL_CONFIG.centerX, z - TUNNEL_CONFIG.endZ) < radius ||
      Math.hypot(x - WEST_TUNNEL.x, z - WEST_TUNNEL.start) < radius ||
      Math.hypot(x - WEST_TUNNEL.x, z - WEST_TUNNEL.end) < radius
    );
  }

  function randomNearRoad(maxOffset: number): { x: number; z: number } | null {
    const road = ROADS[Math.floor(vrand() * ROADS.length)];
    const count = road.closed ? road.nodes.length : road.nodes.length - 1;
    const seg = Math.floor(vrand() * count);
    const a = road.nodes[seg];
    const b = road.nodes[(seg + 1) % road.nodes.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.8) return null;
    const t = vrand();
    const side = vrand() < 0.5 ? -1 : 1;
    const lateral = getRoadClearHalfWidth(road) + 0.05 + vrand() * vrand() * maxOffset;
    return {
      x: a.x + dx * t - (dz / len) * lateral * side,
      z: a.z + dz * t + (dx / len) * lateral * side,
    };
  }

  function makeBladeClumpGeometry(
    blades: number,
    baseHeight: number,
    spread: number,
    width: number,
  ): THREE.BufferGeometry {
    const positions: number[] = [];
    const colors: number[] = [];
    const pushVertex = (x: number, y: number, z: number, shade: number): void => {
      positions.push(x, y, z);
      colors.push(shade, shade, shade);
    };
    for (let i = 0; i < blades; i++) {
      const angle = (i / blades) * Math.PI * 2 + (vrand() - 0.5) * 0.85;
      const dirX = Math.cos(angle);
      const dirZ = Math.sin(angle);
      const perpX = -dirZ;
      const perpZ = dirX;
      const root = 0.05 + vrand() * 0.16;
      const bx = dirX * root;
      const bz = dirZ * root;
      const h = baseHeight * (0.68 + vrand() * 0.62);
      const lean = spread * (0.3 + vrand() * 0.95);
      const w = width * (0.72 + vrand() * 0.65);
      const midH = h * 0.56;
      const midX = bx + dirX * lean * 0.48;
      const midZ = bz + dirZ * lean * 0.48;
      const tipX = bx + dirX * lean;
      const tipZ = bz + dirZ * lean;
      // 一片草叶由两个四边形三角 + 一个尖端三角组成，剪影比单三角饱满。
      pushVertex(bx - perpX * w, 0, bz - perpZ * w, 0.56);
      pushVertex(bx + perpX * w, 0, bz + perpZ * w, 0.56);
      pushVertex(midX + perpX * w * 0.62, midH, midZ + perpZ * w * 0.62, 0.82);
      pushVertex(bx - perpX * w, 0, bz - perpZ * w, 0.56);
      pushVertex(midX + perpX * w * 0.62, midH, midZ + perpZ * w * 0.62, 0.82);
      pushVertex(midX - perpX * w * 0.62, midH, midZ - perpZ * w * 0.62, 0.82);
      pushVertex(midX - perpX * w * 0.62, midH, midZ - perpZ * w * 0.62, 0.86);
      pushVertex(midX + perpX * w * 0.62, midH, midZ + perpZ * w * 0.62, 0.86);
      pushVertex(tipX, h, tipZ, 1.08);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  function addInstanced(
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    capacity: number,
    castShadow: boolean,
    receiveShadow: boolean,
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, capacity);
    mesh.count = 0;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = receiveShadow;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
    scene.add(mesh);
    return mesh;
  }

  const vegColor = new THREE.Color();
  function setVegTint(mesh: THREE.InstancedMesh, index: number, brightness: number, warm = 0.04): void {
    vegColor.setRGB(
      brightness * (1 - warm + vrand() * warm * 2),
      brightness,
      brightness * (1 - warm * 1.3 + vrand() * warm * 1.6),
    );
    mesh.setColorAt(index, vegColor);
  }

  function finalizeInstanced(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  // 地被草簇：草根随地色，草尖略亮，四季色由 meadowMat.color 过渡。
  const meadowMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.96,
    metalness: 0,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  // Both faces must use the same upward normal, including back-facing blades.
  meadowMat.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>',
      '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  };
  const grassGeo = meadowPatch();
  const blossomMat = new THREE.MeshStandardMaterial({ roughness: 1 });
  const blossoms = addInstanced(new THREE.OctahedronGeometry(0.115), blossomMat, 6000, false, true);
  const petalColors = [new THREE.Color(0xfff9de), new THREE.Color(0xffd363)];
  let bloomCount = 0;
  const grassMesh = addInstanced(grassGeo, meadowMat, 28200, false, true);
  let grassN = 0;
  let vegTries = 0;
  while (grassN < 28000 && vegTries < 95000) {
    vegTries++;
    let x: number;
    let z: number;
    if (vrand() < 0.68) {
      const p = randomNearRoad(42);
      if (!p) continue;
      x = p.x;
      z = p.z;
    } else {
      x = (vrand() - 0.5) * 2100;
      z = (vrand() - 0.5) * 2060;
    }
    if (!isSafeForFoliage(x, z)) continue;
    const y = landY(x, z);
    if (y < WATER_LEVEL + 0.7 || y > 28.5) continue;
    if (terrainSlope(x, z, y) > 0.95) continue;
    const s = 0.68 + vrand() * 0.86;
    dummy.position.set(x, y - 0.02, z);
    dummy.rotation.set(0, vrand() * Math.PI * 2, 0);
    dummy.scale.set(s * (0.82 + vrand() * 0.36), s * (0.74 + vrand() * 0.58), s * (0.82 + vrand() * 0.36));
    dummy.updateMatrix();
    grassMesh.setMatrixAt(grassN, dummy.matrix);
    // 草色融入脚下的田畴色块：按地形同款 78m 旋转网格取色块偏向，
    // 叠加小幅明度抖动，让草毯与拼布地面读成一体而不是浮点。
    if (y < 14 && y > WATER_LEVEL + 2.2) {
      const rx = x * 0.94 - z * 0.34;
      const rz = z * 0.94 + x * 0.34;
      const raw = Math.sin(Math.floor(rx / 78) * 127.1 + Math.floor(rz / 78) * 311.7 + 17.3) * 43758.5453;
      const field = raw - Math.floor(raw);
      if (field < 0.26) grassJitter.setRGB(1.06, 1.0, 0.9);        // 暖黄绿田
      else if (field < 0.5) grassJitter.setRGB(0.94, 1.0, 1.02);   // 冷青绿田
      else if (field < 0.72) grassJitter.setRGB(1.05, 1.02, 0.94); // 浅草色田
      else grassJitter.setRGB(1, 1, 1);
    } else {
      grassJitter.setRGB(1, 1, 1);
    }
    const gb = 0.92 + vrand() * 0.16;
    grassJitter.multiplyScalar(gb);
    grassMesh.setColorAt(grassN, grassJitter);
    if (grassN % 3 === 0 && bloomCount < 6000) {
      dummy.position.y += 0.32 * dummy.scale.y;
      dummy.scale.set(s, s * 0.62, s);
      dummy.updateMatrix();
      blossoms.setMatrixAt(bloomCount, dummy.matrix);
      blossoms.setColorAt(bloomCount, petalColors[bloomCount % 2]);
      bloomCount++;
    }
    grassN++;
  }
  finalizeInstanced(grassMesh, grassN);
  finalizeInstanced(blossoms, bloomCount);

  // 草地碎花点缀：全图草地上散布的细小白/淡黄花点（AOR 草地质感的关键），
  // 极小几何 + 哑光材质，只做色彩点缀不产生尖刺剪影。
  const dotMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const dotGeo = new THREE.IcosahedronGeometry(0.055, 0);
  const dotMesh = addInstanced(dotGeo, dotMat, 8200, false, true);
  const dotColors = [new THREE.Color(0xfff8e4), new THREE.Color(0xffe9a4), new THREE.Color(0xeaf6ff)];
  let dotN = 0;
  vegTries = 0;
  while (dotN < 7600 && vegTries < 50000) {
    vegTries++;
    let x: number;
    let z: number;
    if (vrand() < 0.45) {
      const p = randomNearRoad(34);
      if (!p) continue;
      x = p.x;
      z = p.z;
    } else {
      x = (vrand() - 0.5) * 2100;
      z = (vrand() - 0.5) * 2060;
    }
    if (!isSafeForFoliage(x, z)) continue;
    const y = landY(x, z);
    if (y < WATER_LEVEL + 0.8 || y > 26) continue;
    if (terrainSlope(x, z, y) > 0.9) continue;
    dummy.position.set(x, y + 0.05, z);
    dummy.rotation.set(0, vrand() * Math.PI * 2, 0);
    const s = 0.6 + vrand() * 0.9;
    dummy.scale.set(s, s * 0.6, s);
    dummy.updateMatrix();
    dotMesh.setMatrixAt(dotN, dummy.matrix);
    dotMesh.setColorAt(dotN, dotColors[dotN % dotColors.length]);
    dotN++;
  }
  finalizeInstanced(dotMesh, dotN);
  if (dotMesh.instanceColor) dotMesh.instanceColor.needsUpdate = true;

  // 灌木：实心低多边形叶团，和树冠共用材质，体积感完整。
  const shrubGeo = createShrubGeometry(7301);
  const shrubMesh = addInstanced(shrubGeo, leafMat, 3000, true, true);
  let shrubN = 0;
  vegTries = 0;
  while (shrubN < 2300 && vegTries < 36000) {
    vegTries++;
    let x: number;
    let z: number;
    if (vrand() < 0.62) {
      const p = randomNearRoad(26);
      if (!p) continue;
      x = p.x;
      z = p.z;
    } else {
      x = (vrand() - 0.5) * 2100;
      z = (vrand() - 0.5) * 2060;
    }
    if (!isSafeForFoliage(x, z)) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.9 || y > 25.5) continue;
    if (terrainSlope(x, z, y) > 1.0) continue;
    const s = 0.72 + vrand() * 0.62; // 几何原点在根部，宽约 1.4~2.7m
    dummy.position.set(x, y - 0.04, z);
    dummy.rotation.set(0, vrand() * Math.PI * 2, 0);
    dummy.scale.set(s * (0.85 + vrand() * 0.3), s * (0.8 + vrand() * 0.3), s * (0.85 + vrand() * 0.3));
    dummy.updateMatrix();
    shrubMesh.setMatrixAt(shrubN, dummy.matrix);
    setCrownTint(shrubMesh, shrubN);
    shrubN++;
  }
  // 灌木的最终 count 在道路树墙补种之后统一提交（见 finalizeInstanced）。

  // 山岩与溪石
  const rockMat = new THREE.MeshStandardMaterial({
    color: 0x8d877a,
    roughness: 0.97,
    metalness: 0,
    flatShading: true,
  });
  const rockGeo = new THREE.DodecahedronGeometry(1, 0);
  const rockMesh = addInstanced(rockGeo, rockMat, 560, true, true);
  let rockN = 0;
  vegTries = 0;
  while (rockN < 510 && vegTries < 14000) {
    vegTries++;
    let x: number;
    let z: number;
    if (vrand() < 0.38) {
      const p = randomNearRoad(10);
      if (!p) continue;
      x = p.x;
      z = p.z;
    } else {
      x = (vrand() - 0.5) * 2100;
      z = (vrand() - 0.5) * 2060;
    }
    if (!isSafeForFoliage(x, z)) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 0.4 || y > 32) continue;
    const sl = terrainSlope(x, z, y);
    if (sl < 0.2 && vrand() < 0.55) continue;
    const sx = 0.42 + vrand() * 0.9;
    const sy = 0.3 + vrand() * 0.7;
    const sz = 0.42 + vrand() * 0.9;
    dummy.position.set(x, y + sy * 0.24, z);
    dummy.rotation.set((vrand() - 0.5) * 0.7, vrand() * Math.PI * 2, (vrand() - 0.5) * 0.7);
    dummy.scale.set(sx, sy, sz);
    dummy.updateMatrix();
    rockMesh.setMatrixAt(rockN, dummy.matrix);
    setVegTint(rockMesh, rockN, 0.78 + vrand() * 0.38, 0.03);
    rockN++;
  }
  finalizeInstanced(rockMesh, rockN);

  // 芦苇：江岸与瑶镜湖岸的竖向线条
  const reedMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.94,
    metalness: 0,
    side: THREE.DoubleSide,
    vertexColors: true,
  });
  const reedGeo = makeBladeClumpGeometry(5, 2.05, 0.32, 0.06);
  const reedMesh = addInstanced(reedGeo, reedMat, 1500, false, true);
  let reedN = 0;
  const placeReedClump = (x: number, z: number, y: number): void => {
    if (reedN >= 1500 || y < WATER_LEVEL - 0.35 || y > WATER_LEVEL + 2.6) return;
    if (nearRoad(x, z, null, 0.85) || inBuildingClear(x, z, 1.4) || inPortalClear(x, z, 20)) return;
    const s = 0.78 + vrand() * 0.62;
    dummy.position.set(x, y - 0.05, z);
    dummy.rotation.set(0, vrand() * Math.PI * 2, 0);
    dummy.scale.set(s * (0.85 + vrand() * 0.32), s * (0.76 + vrand() * 0.55), s * (0.85 + vrand() * 0.32));
    dummy.updateMatrix();
    reedMesh.setMatrixAt(reedN, dummy.matrix);
    setVegTint(reedMesh, reedN, 0.8 + vrand() * 0.32, 0.08);
    reedN++;
  };
  for (let x = -690; x <= 690 && reedN < 1520; x += 2.65) {
    for (const side of [-1, 1]) {
      if (vrand() < 0.2) continue;
      const center = getRiverCenterZ(x);
      let bankZ: number | null = null;
      for (let off = 26; off <= 82; off += 1.5) {
        const z = center + side * off;
        if (getTerrainHeight(x, z) >= WATER_LEVEL + 0.05) {
          bankZ = z;
          break;
        }
      }
      if (bankZ === null) continue;
      const zz = bankZ + side * (0.15 + vrand() * 1.7) + (vrand() - 0.5) * 1.4;
      const jx = x + (vrand() - 0.5) * 1.8;
      const y = getTerrainHeight(jx, zz);
      placeReedClump(jx, zz, y);
    }
  }
  // 湖岸芦苇
  let lakeReedTries = 0;
  while (reedN < 1480 && lakeReedTries < 1600) {
    lakeReedTries++;
    const angle = vrand() * Math.PI * 2;
    let rx = 0;
    let rz = 0;
    let found = false;
    for (let rad = 98; rad <= 123; rad += 1.25) {
      const tx = LAKE_CENTER.x + Math.cos(angle) * rad;
      const tz = LAKE_CENTER.z + Math.sin(angle) * rad;
      if (getTerrainHeight(tx, tz) >= LAKE_WATER_Y + 0.06) {
        rx = tx;
        rz = tz;
        found = true;
        break;
      }
    }
    if (!found) continue;
    const jx = rx + (vrand() - 0.5) * 2;
    const jz = rz + (vrand() - 0.5) * 2;
    const y = getTerrainHeight(jx, jz);
    if (y < LAKE_WATER_Y - 0.15 || y > LAKE_WATER_Y + 2.4) continue;
    if (nearRoad(jx, jz, null, 1.0) || inBuildingClear(jx, jz, 2.0) || inPortalClear(jx, jz, 22)) continue;
    placeReedClump(jx, jz, y);
  }
  finalizeInstanced(reedMesh, reedN);

  // 竹丛：岚山/霁江岸的竖向细杆与碎叶团
  const bambooStalkMat = new THREE.MeshStandardMaterial({
    color: 0x768f52,
    roughness: 0.82,
    metalness: 0,
  });
  const bambooLeafMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0,
    flatShading: true,
  });
  const bambooStalkMesh = addInstanced(new THREE.CylinderGeometry(0.085, 0.13, 1, 5), bambooStalkMat, 540, true, true);
  const bambooLeafMesh = addInstanced(new THREE.OctahedronGeometry(1, 0), bambooLeafMat, 1760, true, true);
  let bambooStalkN = 0;
  let bambooLeafN = 0;
  let groveTries = 0;
  const groveCenters: { x: number; z: number }[] = [];
  while (groveCenters.length < 64 && groveTries < 4200) {
    groveTries++;
    const x = (vrand() - 0.5) * 2000;
    const z = (vrand() - 0.5) * 1000;
    if (!isSafeForFoliage(x, z)) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 1.2 || y > 26) continue;
    if (terrainSlope(x, z, y) > 0.8) continue;
    if (nearRoad(x, z, null, 3.4)) continue;
    if (groveCenters.some((c) => Math.hypot(c.x - x, c.z - z) < 24)) continue;
    const noise = Math.sin(x * 0.021 + 2.1) + Math.cos(z * 0.019 - 0.4);
    if (noise < -0.3 && vrand() < 0.55) continue;
    groveCenters.push({ x, z });
    const stalkCount = 4 + Math.floor(vrand() * 5);
    for (let s = 0; s < stalkCount && bambooStalkN < 530; s++) {
      const ang = vrand() * Math.PI * 2;
      const rad = 0.4 + vrand() * 2.4;
      const sx = x + Math.cos(ang) * rad;
      const sz = z + Math.sin(ang) * rad;
      if (nearRoad(sx, sz, null, 1.0) || inBuildingClear(sx, sz, 1.5) || inPortalClear(sx, sz, 18)) continue;
      const sy = getTerrainHeight(sx, sz);
      if (sy < WATER_LEVEL + 0.5 || terrainSlope(sx, sz, sy) > 1.1) continue;
      const height = 6.1 + vrand() * 4.8;
      const thick = 0.78 + vrand() * 0.42;
      dummy.position.set(sx, sy - 0.1 + height / 2, sz);
      dummy.rotation.set((vrand() - 0.5) * 0.15, vrand() * Math.PI * 2, (vrand() - 0.5) * 0.15);
      dummy.scale.set(thick, height, thick);
      dummy.updateMatrix();
      bambooStalkMesh.setMatrixAt(bambooStalkN, dummy.matrix);
      setVegTint(bambooStalkMesh, bambooStalkN, 0.84 + vrand() * 0.28, 0.08);
      bambooStalkN++;
      for (let l = 0; l < 3 && bambooLeafN < 1740; l++) {
        const leafY = sy + height * (0.58 + l * 0.16) + (vrand() - 0.5) * 0.7;
        const leafAng = vrand() * Math.PI * 2;
        const leafRad = 0.35 + vrand() * 1.15;
        dummy.position.set(sx + Math.cos(leafAng) * leafRad, leafY, sz + Math.sin(leafAng) * leafRad);
        dummy.rotation.set((vrand() - 0.5) * 0.55, vrand() * Math.PI * 2, (vrand() - 0.5) * 0.55);
        const ls = 0.72 + vrand() * 0.68;
        dummy.scale.set(ls * 1.55, ls * 0.34, ls * 1.02);
        dummy.updateMatrix();
        bambooLeafMesh.setMatrixAt(bambooLeafN, dummy.matrix);
        setVegTint(bambooLeafMesh, bambooLeafN, 0.82 + vrand() * 0.3, 0.1);
        bambooLeafN++;
      }
    }
  }
  finalizeInstanced(bambooStalkMesh, bambooStalkN);
  finalizeInstanced(bambooLeafMesh, bambooLeafN);

  // 香樟/城市行道树：浅色白桦枝干 + 3D 叶团，沿街道弧线成排。
  let placedBirch = 0;
  const placeCamphor = (x: number, z: number, size = 1): boolean => {
    if (placedBirch >= BIRCH_TARGET) return false;
    const scale = (0.6 + vrand() * 0.42) * size;
    if (placeTree(birchBatches, x, z, scale, streetPalette)) {
      placedBirch++;
      return true;
    }
    return false;
  };

  const streetTreeRoads = ROADS
    .filter((road) => road.kind === 'street' && !road.isBridge && !road.isTunnel)
    .map((road) => {
      let length = 0;
      const count = road.closed ? road.nodes.length : road.nodes.length - 1;
      for (let i = 0; i < count; i++) {
        const a = road.nodes[i], b = road.nodes[(i + 1) % road.nodes.length];
        length += Math.hypot(b.x - a.x, b.z - a.z);
      }
      return { road, length };
    })
    .sort((a, b) => b.length - a.length)
    .slice(0, 18)
    .map((item) => item.road);
  for (const road of streetTreeRoads) {
    const segCount = road.closed ? road.nodes.length : road.nodes.length - 1;
    interface TreeSeg {
      ax: number;
      az: number;
      dx: number;
      dz: number;
      len: number;
      start: number;
      y: number;
      y2: number;
    }
    const segs: TreeSeg[] = [];
    let total = 0;
    let maxY = 0;
    for (let i = 0; i < segCount; i++) {
      const a = road.nodes[i];
      const b = road.nodes[(i + 1) % road.nodes.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      segs.push({ ax: a.x, az: a.z, dx, dz, len, start: total, y: a.y, y2: b.y });
      total += len;
      maxY = Math.max(maxY, a.y, b.y);
    }
    if (maxY > 4.2) {
      // 环线桥段高架不种行道树，但地面段仍保留：逐段判断高度即可。
    }
    for (const side of [-1, 1]) {
      const spacing = 36;
      for (let dist = side > 0 ? 11 : 29; dist < total - 5; dist += spacing) {
        if (placedBirch >= 300) break;
        let seg = segs[0];
        for (const s of segs) {
          if (dist >= s.start && dist < s.start + s.len) {
            seg = s;
            break;
          }
        }
        const t = Math.max(0, Math.min(1, (dist - seg.start) / seg.len));
        const nodeY = seg.y + (seg.y2 - seg.y) * t;
        if (nodeY > 3.3) continue;
        const nx = seg.dx / seg.len;
        const nz = seg.dz / seg.len;
        const lateral = (road.width * 0.5 + getRoadStyle(road).shoulderWidth + 2.4) * side;
        const x = seg.ax + seg.dx * t - nz * lateral;
        const z = seg.az + seg.dz * t + nx * lateral;
        if (nearRoad(x, z, road.id, 3.4)) continue;
        if (!isSafeForFoliage(x, z)) continue;
        const y = getTerrainHeight(x, z);
        if (y < WATER_LEVEL + 1.0 || y > 22) continue;
        if (terrainSlope(x, z, y) > 0.92) continue;
        placeCamphor(x, z, 0.92);
      }
    }
  }
  vegTries = 0;
  while (placedBirch < 360 && vegTries < 12000) {
    vegTries++;
    let x: number;
    let z: number;
    if (vrand() < 0.3) {
      const p = randomNearRoad(22);
      if (!p) continue;
      x = p.x;
      z = p.z;
    } else {
      x = (vrand() - 0.5) * 2020;
      z = (vrand() - 0.5) * 1000;
    }
    if (!isSafeForFoliage(x, z)) continue;
    if (nearRoad(x, z, null, 1.6)) continue;
    const y = getTerrainHeight(x, z);
    if (y < WATER_LEVEL + 1.0 || y > 26) continue;
    if (terrainSlope(x, z, y) > 0.95) continue;
    const grove = Math.sin(x * 0.024 + 0.8) + Math.cos(z * 0.022 + 1.1);
    if (grove < 0.15) continue;
    placeCamphor(x, z, 0.95);
  }

  // 岚山云雾茶垄：矮小 3D 茶丛沿山坡成行，颜色保持绿茶色系。
  const teaGeo = createTeaBushGeometry(9201);
  const teaMesh = addInstanced(teaGeo, leafMat, 1500, true, true);
  let teaN = 0;
  const teaPatches = [
    { x0: -335, x1: -262, z0: -648, z1: -584 },
    { x0: -195, x1: -122, z0: -764, z1: -702 },
    { x0: -95, x1: -20, z0: -566, z1: -504 },
  ];
  for (const patch of teaPatches) {
    let row = 0;
    for (let gz = patch.z0; gz <= patch.z1 && teaN < 1400; gz += 2.05, row++) {
      for (let gx = patch.x0 + (row % 2) * 1.05; gx <= patch.x1 && teaN < 1400; gx += 2.2) {
        const jx = gx + (vrand() - 0.5) * 0.5;
        const jz = gz + (vrand() - 0.5) * 0.42;
        if (!isSafeForFoliage(jx, jz)) continue;
        const y = getTerrainHeight(jx, jz);
        if (y < 3.2 || y > 95) continue;
        if (terrainSlope(jx, jz, y) > 1.12) continue;
        if (vrand() < 0.14) continue;
        const s = 0.62 + vrand() * 0.3; // 3D 茶丛，贴地成垄
        dummy.position.set(jx, y - 0.04, jz);
        dummy.rotation.set(0, vrand() * Math.PI * 2, 0);
        dummy.scale.set(s * (1.0 + vrand() * 0.25), s * (0.78 + vrand() * 0.2), s * (1.0 + vrand() * 0.25));
        dummy.updateMatrix();
        teaMesh.setMatrixAt(teaN, dummy.matrix);
        setTint(teaMesh, teaN, teaPalette);
        teaN++;
      }
    }
  }
  finalizeInstanced(teaMesh, teaN);

  // 路侧树墙：沿街道/山道以 ~5.5m 间距成排种植，树冠彼此搭接成连续
  // canopy。新树沿弯曲的道路中心线和两侧坡面摆放，不再悬在旧坐标上。
  const ROW_LIMIT = BIRCH_TARGET - 220;
  const placeGroveTree = (x: number, z: number, s: number): boolean => {
    if (placedBirch >= BIRCH_TARGET) return false;
    const ty = landY(x, z);
    if (ty < WATER_LEVEL + 1.0 || ty > 30) return false;
    if (terrainSlope(x, z, ty) > 1.3) return false;
    if (placeTree(birchBatches, x, z, s, broadleafPalette)) {
      placedBirch++;
      return true;
    }
    return false;
  };
  const rowRoads = ROADS
    .filter((r) => r.kind === 'street' || r.kind === 'mountain')
    .map((r) => ({ r, k: vrand() }))
    .sort((a, b) => a.k - b.k)
    .map((e) => e.r);
  for (const road of rowRoads) {
    if (placedBirch >= ROW_LIMIT) break;
    const segCount = road.closed ? road.nodes.length : road.nodes.length - 1;
    let totalLen = 0;
    for (let i = 0; i < segCount; i++) {
      const a = road.nodes[i];
      const b = road.nodes[(i + 1) % road.nodes.length];
      totalLen += Math.hypot(b.x - a.x, b.z - a.z);
    }
    const quota = Math.max(3, Math.min(190, Math.round(totalLen / 5.5)));
    let roadPlaced = 0;
    let carry = vrand() * 5.5;
    for (let i = 0; i < segCount && placedBirch < ROW_LIMIT && roadPlaced < quota; i++) {
      const a = road.nodes[i];
      const b = road.nodes[(i + 1) % road.nodes.length];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const nx = dx / len;
      const nz = dz / len;
      for (let d = carry; d < len && placedBirch < ROW_LIMIT && roadPlaced < quota; d += 5.5) {
        const side = vrand() < 0.5 ? -1 : 1;
        const lateral = getRoadClearHalfWidth(road) + 4.8 + vrand() * 5.5;
        const x = a.x + dx * d - nz * lateral * side;
        const z = a.z + dz * d + nx * lateral * side;
        if (nearRoad(x, z, road.id, 3.6)) continue;
        if (!isSafeForFoliage(x, z, 1.2)) continue;
        if (vrand() < 0.08) continue;
        if (placeGroveTree(x, z, 0.58 + vrand() * 0.5)) {
          roadPlaced++;
          // 排内补丛灌木，填住树下地面
          if (vrand() < 0.34 && shrubN < 2960) {
            const bx = x - nz * 2.0 * side + (vrand() - 0.5) * 3;
            const bz = z + nx * 2.0 * side + (vrand() - 0.5) * 3;
            const by = landY(bx, bz);
            const bs = 0.72 + vrand() * 0.5;
            if (by > WATER_LEVEL + 0.8 && terrainSlope(bx, bz, by) < 1.0) {
              dummy.position.set(bx, by - 0.04, bz);
              dummy.rotation.set(0, vrand() * Math.PI * 2, 0);
              dummy.scale.set(bs, bs * 0.85, bs);
              dummy.updateMatrix();
              shrubMesh.setMatrixAt(shrubN, dummy.matrix);
              setCrownTint(shrubMesh, shrubN);
              shrubN++;
            }
          }
        }
      }
      carry = ((carry - len) % 5.5 + 5.5) % 5.5;
    }
  }
  // 远带小树丛（离路 13~55m 的田野簇）——路墙之外的背景层。
  let groveTries2 = 0;
  const randomNearRoadFar = (): { x: number; z: number } | null => {
    const road = ROADS[Math.floor(vrand() * ROADS.length)];
    const count = road.closed ? road.nodes.length : road.nodes.length - 1;
    const seg = Math.floor(vrand() * count);
    const a = road.nodes[seg];
    const b = road.nodes[(seg + 1) % road.nodes.length];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.8) return null;
    const t = vrand();
    const side = vrand() < 0.5 ? -1 : 1;
    const lateral = getRoadClearHalfWidth(road) + 13 + vrand() * 42;
    return {
      x: a.x + dx * t - (dz / len) * lateral * side,
      z: a.z + dz * t + (dx / len) * lateral * side,
    };
  };
  while (placedBirch < BIRCH_TARGET && groveTries2 < 20000) {
    groveTries2++;
    let x: number;
    let z: number;
    if (vrand() < 0.72) {
      const p = randomNearRoadFar();
      if (!p) continue;
      x = p.x;
      z = p.z;
    } else {
      x = (vrand() - 0.5) * 2100;
      z = (vrand() - 0.5) * 2060;
    }
    if (!isSafeForFoliage(x, z)) continue;
    if (nearRoad(x, z, null, 3.2)) continue;
    const y = landY(x, z);
    if (y < WATER_LEVEL + 1.2 || y > 28) continue;
    if (terrainSlope(x, z, y) > 0.9) continue;
    const tuft = 2 + Math.floor(vrand() * 3);
    for (let k = 0; k < tuft && placedBirch < BIRCH_TARGET; k++) {
      const tx = x + (vrand() - 0.5) * 7.5;
      const tz = z + (vrand() - 0.5) * 7.5;
      const s = 0.58 + vrand() * 0.95;
      placeGroveTree(tx, tz, s);
    }
  }
  finalizeTreeBatches();
  finalizeInstanced(shrubMesh, shrubN);

  // 9. PR 特技点、藏锋旧馆、赛道检查点标记
  const stuntMeshes: THREE.Mesh[] = [];
  for (const s of PR_STUNTS) {
    const sy = s.id === 'stunt_bridge_trap' || s.id === 'stunt_touge_drift'
      ? sampleDrivingSurface(s.x, s.z, Infinity, false, false).groundY
      : getTerrainHeight(s.x, s.z);
    const col =
      s.type === 'speed_trap'
        ? 0x00e5ff
        : s.type === 'danger_sign'
          ? 0xff7b29
          : 0xffe14d;
    const ringRadius = s.type === 'drift_zone' ? 11 : 7;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(ringRadius, 0.45, 10, 32),
      new THREE.MeshStandardMaterial({
        color: col,
        emissive: col,
        emissiveIntensity: 0.75,
        transparent: true,
        opacity: 0.78,
      })
    );
    // Keep the hoop clear of the road deck so its lower arc never reads as a
    // floating cyan puddle when it rotates.
    ring.position.set(s.x, sy + ringRadius + 1.8, s.z);
    scene.add(ring);
    stuntMeshes.push(ring);
  }

  // 藏锋旧馆木屋与光柱
  const barnBeacons: Record<string, THREE.Mesh> = {};
  const barnWood = new THREE.MeshStandardMaterial({ color: 0x694c35, roughness: 0.9 });
  for (const b of BARN_FINDS) {
    const by = getTerrainHeight(b.x, b.z);
    const shed = new THREE.Mesh(new THREE.BoxGeometry(10, 5.5, 8), barnWood);
    shed.position.set(b.x, by + 2.75, b.z);
    shed.castShadow = true;
    scene.add(shed);

    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.9, 1.8, 36, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffd15c,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
      })
    );
    beam.position.set(b.x, by + 18, b.z);
    scene.add(beam);
    barnBeacons[b.id] = beam;
  }

  // 计时赛检查点拱门池
  const cpGroup = new THREE.Group();
  const cpMeshes: THREE.Mesh[] = [];
  for (const cp of RACE_CHECKPOINTS) {
    const cy = getTerrainHeight(cp.x, cp.z);
    const gate = new THREE.Mesh(
      new THREE.TorusGeometry(cp.width * 0.48, 0.55, 8, 28, Math.PI),
      new THREE.MeshStandardMaterial({
        color: 0x3be0ff,
        emissive: 0x00b8ff,
        emissiveIntensity: 0.9,
      })
    );
    gate.position.set(cp.x, cy + 0.2, cp.z);
    gate.userData.gateWidth = cp.width;
    cpGroup.add(gate);
    cpMeshes.push(gate);
  }
  cpGroup.visible = false;
  scene.add(cpGroup);

  // 10. 江上轻舟、环湖飞鸟与四季天气
  const boatHullMat = new THREE.MeshStandardMaterial({ color: 0x4c3323, roughness: 0.78 });
  const boatCabinMat = new THREE.MeshStandardMaterial({ color: 0x87673f, roughness: 0.82 });
  const boatCanopyMat = new THREE.MeshStandardMaterial({ color: 0x29313a, roughness: 0.8 });
  const boatLanternMat = new THREE.MeshStandardMaterial({
    color: 0xffd07a,
    emissive: 0xff9d3d,
    emissiveIntensity: 0.5,
    roughness: 0.35,
  });
  registerGlow(boatLanternMat, 2.1, 0.3);

  const boats: {
    group: THREE.Group;
    x0: number;
    offset: number;
    phase: number;
    range: number;
    speed: number;
  }[] = [];
  const boatDefs: [number, number, number, number, number][] = [
    [-560, -7, 0.4, 30, 0.024],
    [-340, 9, 2.1, 42, 0.018],
    [-150, -4, 4.4, 36, 0.022],
    [-60, 8, 1.2, 26, 0.02],
  ];
  for (const [x0, offset, phase, range, speed] of boatDefs) {
    const group = new THREE.Group();
    const hull = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.6, 6.2), boatHullMat);
    hull.position.y = 0.25;
    hull.castShadow = true;
    group.add(hull);
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.75, 1.05, 2.25), boatCabinMat);
    cabin.position.set(0, 0.95, -0.35);
    group.add(cabin);
    const canopy = new THREE.Mesh(new THREE.ConeGeometry(2.2, 0.85, 4), boatCanopyMat);
    canopy.rotation.y = Math.PI / 4;
    canopy.position.set(0, 1.9, -0.35);
    group.add(canopy);
    const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), boatLanternMat);
    lantern.position.set(0, 1.35, 2.7);
    group.add(lantern);
    scene.add(group);
    boats.push({ group, x0, offset, phase, range, speed });
  }

  const birds: {
    group: THREE.Group;
    left: THREE.Group;
    right: THREE.Group;
    cx: number;
    cz: number;
    baseY: number;
    radius: number;
    speed: number;
    phase: number;
  }[] = [];
  const birdDark = new THREE.MeshBasicMaterial({ color: 0x202c33 });
  for (let i = 0; i < 11; i++) {
    let cx: number;
    let cz: number;
    let baseY: number;
    let radius: number;
    let speed: number;
    if (i < 4) {
      cx = LAKE_CENTER.x;
      cz = LAKE_CENTER.z;
      baseY = LAKE_WATER_Y + 12 + i * 3.6;
      radius = 28 + i * 7;
      speed = 0.1 + i * 0.02;
    } else if (i < 8) {
      cx = -160 + (i - 4) * 90;
      cz = 10 + (i - 4) * 12;
      baseY = 14 + (i - 4) * 3.2;
      radius = 18 + (i - 4) * 6;
      speed = 0.08 + (i - 4) * 0.024;
    } else {
      cx = -200 + (i - 8) * 80;
      cz = -760 - (i - 8) * 15;
      baseY = 92 + (i - 8) * 4.2;
      radius = 25 + (i - 8) * 6;
      speed = 0.11 + (i - 8) * 0.02;
    }
    const group = new THREE.Group();
    const left = new THREE.Group();
    const right = new THREE.Group();
    const wingGeo = new THREE.BoxGeometry(0.62, 0.035, 0.2);
    const lWing = new THREE.Mesh(wingGeo, birdDark);
    lWing.position.x = 0.31;
    left.add(lWing);
    const rWing = new THREE.Mesh(wingGeo, birdDark);
    rWing.position.x = -0.31;
    right.add(rWing);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.5), birdDark);
    group.add(left, right, body);
    group.scale.setScalar(0.85 + (i % 3) * 0.22);
    scene.add(group);
    birds.push({
      group,
      left,
      right,
      cx,
      cz,
      baseY,
      radius,
      speed,
      phase: i * 1.73 + 0.5,
    });
  }

  const partCount = 1100;
  const partGeo = new THREE.BufferGeometry();
  const partPositions = new Float32Array(partCount * 3);
  for (let i = 0; i < partCount; i++) {
    partPositions[i * 3] = (Math.random() - 0.5) * 140;
    partPositions[i * 3 + 1] = Math.random() * 42;
    partPositions[i * 3 + 2] = (Math.random() - 0.5) * 140;
  }
  partGeo.setAttribute('position', new THREE.BufferAttribute(partPositions, 3));
  const particleTextures: Record<SeasonConfig['particleType'], THREE.CanvasTexture> = {
    rain: createParticleTexture('rain'),
    firefly: createParticleTexture('firefly'),
    leaves: createParticleTexture('leaves'),
    snow: createParticleTexture('snow'),
  };
  const partMat = new THREE.PointsMaterial({
    color: 0xffffff,
    map: particleTextures.rain,
    size: 0.65,
    transparent: true,
    opacity: 0.65,
    depthWrite: false,
    alphaTest: 0.01,
    sizeAttenuation: true,
  });
  const particles = new THREE.Points(partGeo, partMat);
  scene.add(particles);

  // 季节系统：所有颜色、光照、曝光、水体、植被、夜景和粒子都可以连续过渡
  let activeSeasonId: SeasonId | null = null;
  const currentAtmo: AtmosphereState = makeAtmosphere(SEASONS.spring);
  let weatherStyleId: SeasonId = 'spring';
  let particleMode: SeasonConfig['particleType'] = 'rain';
  let particleBaseOpacity = 0.55;
  let particleFade = 1;

  interface SeasonTransition {
    from: AtmosphereState;
    to: AtmosphereState;
    targetId: SeasonId;
    fromTerrain: Float32Array;
    elapsed: number;
    duration: number;
    swapped: boolean;
  }
  let transition: SeasonTransition | null = null;

  const environmentMaps = new Map<SeasonId, THREE.Texture>();
  function getEnvironmentMap(id: SeasonId): THREE.Texture {
    let map = environmentMaps.get(id);
    if (!map) {
      map = createEnvMap(renderer, SEASONS[id]);
      environmentMaps.set(id, map);
    }
    return map;
  }

  scene.fog = new THREE.FogExp2(SEASONS.spring.fogColor, SEASONS.spring.fogDensity);

  function applyAtmosphereVisual(a: AtmosphereState): void {
    const su = skyMat.uniforms;
    su.topColor.value.copy(a.skyTop);
    su.horizonColor.value.copy(a.skyHorizon);
    su.sunColor.value.copy(a.sunColor);
    su.sunDir.value.copy(a.sunPos).normalize();
    su.night.value = a.night;
    su.cloudCover.value = a.cloudCover;
    su.starAmount.value = a.starAmount;

    const fog = scene.fog as THREE.FogExp2;
    fog.color.copy(a.fogColor);
    fog.density = a.fogDensity;

    sunLight.color.copy(a.sunColor);
    sunLight.intensity = a.sunIntensity;
    hemiLight.color.copy(a.ambientColor);
    // 地面反光色跟随季节草色（×0.55），冬雪地/夏夜不再是固定的青绿。
    hemiLight.groundColor.copy(a.grassColor).multiplyScalar(0.55);
    hemiLight.intensity = a.ambientIntensity;
    renderer.toneMappingExposure = a.exposure;

    // 环境反射：白天更亮，夜晚保持湿润路面与车漆的一点环境光
    scene.environmentIntensity = 0.74 - a.night * 0.47;

    // 叶卡树（松/阔/樟/灌/茶）的色相全部由 instanceColor 承担，材质色恒为白。
    leafMat.color.setHex(0xffffff);
    flowerMat.color.copy(a.flowerColor);
    flowerMat.opacity = THREE.MathUtils.clamp(a.flowers, 0, 1);
    flowers.visible = a.flowers > 0.015;

    // 地被/芦苇跟随季相；灌木与茶垄已并入叶卡树冠（秋色 instanceColor）。
    meadowMat.color.copy(a.grassColor);
    blossoms.visible = a.flowers > 0.1;
    const reedTint = new THREE.Color().copy(a.grassColor).lerp(a.foliageSecondary, 0.44);
    reedMat.color.copy(reedTint);
    const evergreen = new THREE.Color(0x3f7b50).lerp(a.foliagePrimary, 0.24);
    evergreen.lerp(new THREE.Color(0xdde8ed), THREE.MathUtils.clamp(a.frozen, 0, 1) * 0.44);
    bambooLeafMat.color.copy(evergreen).lerp(new THREE.Color(0x98b65a), 0.14);
    bambooStalkMat.color
      .copy(new THREE.Color(0x768f52))
      .lerp(evergreen, 0.35)
      .lerp(new THREE.Color(0xd8e2e4), THREE.MathUtils.clamp(a.frozen, 0, 1) * 0.3);
    rockMat.color
      .copy(new THREE.Color(0x8d877a))
      .lerp(new THREE.Color(0xdce6eb), THREE.MathUtils.clamp(a.frozen, 0, 1) * 0.48);

    roadMatAsphalt.color.copy(a.asphaltColor);
    roadMatAsphalt.roughness = 0.85 + a.asphaltRoughness * 0.12;
    const wetness = THREE.MathUtils.clamp((0.82 - a.asphaltRoughness) / 0.5, 0, 1);
    roadMatAsphalt.metalness = 0;
    roadMatAsphalt.envMapIntensity = 0.65 + wetness * 0.15;
    roadMatBridge.roughness = 0.95 - wetness * 0.08;
    roadMatBridge.metalness = 0;
    roadMatDirt.roughness = 0.95;
    roadVergeMat.color.copy(a.grassColor).multiplyScalar(0.9);

    waterUniforms.uDeep.value.copy(a.waterDeep);
    waterUniforms.uShallow.value.copy(a.waterShallow);
    waterUniforms.uSkyTop.value.copy(a.skyTop);
    waterUniforms.uSkyHorizon.value.copy(a.skyHorizon);
    waterUniforms.uSunColor.value.copy(a.sunColor);
    waterUniforms.uSunDir.value.copy(a.sunPos).normalize();
    waterUniforms.uFogColor.value.copy(a.fogColor);
    waterUniforms.uFogDensity.value = a.fogDensity;
    lakeMat.uniforms.uFrozen.value = a.frozen;
    lakeSnowRing.visible = a.frozen > 0.35;
    xianyuanSnowRing.visible = a.frozen > 0.35;

    for (const entry of nightGlowMaterials) {
      entry.material.emissiveIntensity = THREE.MathUtils.lerp(
        entry.day,
        entry.night,
        a.night,
      );
    }
    for (const entry of nightLights) {
      entry.light.intensity = THREE.MathUtils.lerp(entry.base, entry.night, a.night);
    }
  }

  function reseedParticles(type: SeasonConfig['particleType']): void {
    const attr = partGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < partCount; i++) {
      let x = (Math.random() - 0.5) * 140;
      let z = (Math.random() - 0.5) * 140;
      let y: number;
      if (type === 'rain') y = Math.random() * 42;
      else if (type === 'snow') y = Math.random() * 34;
      else if (type === 'leaves') y = 1 + Math.random() * 27;
      else {
        // 萤火围成一圈，别贴到镜头上变成大光斑
        const angle = Math.random() * Math.PI * 2;
        const radius = 7 + Math.random() * 58;
        x = Math.cos(angle) * radius;
        z = Math.sin(angle) * radius;
        y = 0.8 + Math.random() * 11.5;
      }
      attr.setXYZ(i, x, y, z);
    }
    attr.needsUpdate = true;
  }

  function applyParticleStyle(id: SeasonId): void {
    const type = SEASONS[id].particleType;
    const styles: Record<
      SeasonConfig['particleType'],
      { color: number; size: number; opacity: number; additive: boolean }
    > = {
      rain: { color: 0xd3edf6, size: 0.9, opacity: 0.7, additive: false },
      firefly: { color: 0xffd46a, size: 0.64, opacity: 0.88, additive: true },
      leaves: { color: 0xffffff, size: 0.66, opacity: 0.86, additive: false },
      snow: { color: 0xf7fbff, size: 0.56, opacity: 0.86, additive: false },
    };
    const style = styles[type];
    partMat.map = particleTextures[type];
    partMat.color.setHex(style.color);
    partMat.size = style.size;
    partMat.opacity = style.opacity;
    partMat.blending = style.additive ? THREE.AdditiveBlending : THREE.NormalBlending;
    partMat.needsUpdate = true;
    particleBaseOpacity = style.opacity;
    particleMode = type;
    weatherStyleId = id;
    // 萤火少而疏，雨雪铺满视野
    partGeo.setDrawRange(0, type === 'firefly' ? 640 : partCount);
    reseedParticles(type);
  }

  function applySeason(season: SeasonConfig): void {
    activeSeasonId = season.id;
    transition = null;
    particleFade = 1;
    const next = makeAtmosphere(season);
    blendAtmosphere(next, next, 0, currentAtmo);
    applyAtmosphereVisual(currentAtmo);
    applyTerrainColors(season.id);
    applyParticleStyle(season.id);
    assignEnvironment(season.id);
    partMat.opacity = particleBaseOpacity;
  }

  function assignEnvironment(id: SeasonId): void {
    scene.environment = getEnvironmentMap(id);
  }

  function transitionSeason(season: SeasonConfig, durationSec: number): void {
    if (!activeSeasonId) {
      applySeason(season);
      return;
    }
    const from = makeAtmosphere(SEASONS[activeSeasonId]);
    blendAtmosphere(currentAtmo, currentAtmo, 0, from);
    const to = makeAtmosphere(season);
    getEnvironmentMap(season.id);
    transition = {
      from,
      to,
      targetId: season.id,
      fromTerrain: colors.slice(),
      elapsed: 0,
      duration: Math.max(0.25, durationSec),
      swapped: false,
    };
  }

  function updateEffects(dt: number, time: number, carPos: THREE.Vector3): void {
    const clampedDt = Math.min(Math.max(dt, 0), 0.05);

    if (transition) {
      transition.elapsed += clampedDt;
      const raw = Math.min(1, transition.elapsed / transition.duration);
      const eased = easeInOut(raw);

      blendAtmosphere(transition.from, transition.to, eased, currentAtmo);
      applyAtmosphereVisual(currentAtmo);

      const targetTerrain = terrainColorCache.get(transition.targetId);
      if (targetTerrain) {
        for (let i = 0; i < colors.length; i++) {
          colors[i] = transition.fromTerrain[i] + (targetTerrain[i] - transition.fromTerrain[i]) * eased;
        }
        finalTerrainGeo.attributes.color.needsUpdate = true;
      }

      if (raw < 0.5) {
        particleFade = Math.max(0, 1 - raw / 0.45);
      } else {
        if (!transition.swapped) {
          applyParticleStyle(transition.targetId);
          scene.environment = getEnvironmentMap(transition.targetId);
          transition.swapped = true;
        }
        particleFade = Math.min(1, (raw - 0.5) / 0.4);
      }

      if (raw >= 1) {
        activeSeasonId = transition.targetId;
        const finalAtmo = makeAtmosphere(SEASONS[activeSeasonId]);
        blendAtmosphere(finalAtmo, finalAtmo, 0, currentAtmo);
        transition = null;
        particleFade = 1;
        applyAtmosphereVisual(currentAtmo);
        applyTerrainColors(activeSeasonId);
        if (weatherStyleId !== activeSeasonId) applyParticleStyle(activeSeasonId);
        assignEnvironment(activeSeasonId);
      }
    }

    if (!activeSeasonId) return;

    // 阴影与天空始终跟随车辆所在位置，保证近处精度
    sunLight.target.position.copy(carPos);
    sunLight.position.set(
      carPos.x + currentAtmo.sunPos.x,
      carPos.y + currentAtmo.sunPos.y,
      carPos.z + currentAtmo.sunPos.z,
    );
    skyDome.position.copy(carPos);
    skyMat.uniforms.time.value = time;

    // 叶卡风摆相位
    const leafShader = leafMat.userData.shader as { uniforms: { uTime: { value: number } } } | undefined;
    if (leafShader) leafShader.uniforms.uTime.value = time;

    waterUniforms.uTime.value = time;
    waterUniforms.uViewPos.value.copy(carPos);

    // PR 门光环
    for (let i = 0; i < stuntMeshes.length; i++) {
      stuntMeshes[i].rotation.y = time * 0.9 + i;
    }

    // 轻舟沿江缓行
    for (const boat of boats) {
      const ph = time * boat.speed + boat.phase;
      const x = boat.x0 + Math.sin(ph) * boat.range;
      const z = getRiverCenterZ(x) + boat.offset + Math.cos(ph) * 1.3;
      boat.group.position.set(
        x,
        WATER_LEVEL + 0.2 + Math.sin(time * 1.35 + ph) * 0.05,
        z,
      );
      const dx = Math.cos(ph) * boat.range * boat.speed;
      const dz = (getRiverCenterZ(x + 1) - getRiverCenterZ(x)) * dx;
      boat.group.rotation.y = Math.atan2(dx, dz);
      boat.group.rotation.z = Math.sin(time * 1.6 + boat.phase) * 0.018;
    }

    // 环湖与江面飞鸟
    for (const bird of birds) {
      const ang = time * bird.speed + bird.phase;
      bird.group.position.set(
        bird.cx + Math.cos(ang) * bird.radius,
        bird.baseY + Math.sin(ang * 2 + bird.phase) * 1.5,
        bird.cz + Math.sin(ang) * bird.radius,
      );
      bird.group.rotation.y = -ang;
      const flap = Math.sin(time * 6.4 + bird.phase * 3.1) * 0.42;
      bird.left.rotation.z = flap;
      bird.right.rotation.z = -flap;
    }

    // 天气粒子围绕车辆
    particles.visible = !TUNNEL_BORES.some(b => {
      if (carPos.z < b.zStart || carPos.z > b.zEnd || Math.abs(carPos.x - b.centerX) > b.halfSpan) return false;
      const floor = THREE.MathUtils.mapLinear(carPos.z, b.zStart, b.zEnd, b.floorStartY, b.floorEndY);
      return carPos.y < floor + 8;
    });
    particles.position.copy(carPos);
    const arr = partGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < partCount; i++) {
      let px = arr.getX(i);
      let py = arr.getY(i);
      let pz = arr.getZ(i);

      if (particleMode === 'rain') {
        py -= (38 + (i % 7) * 2.3) * clampedDt;
        px -= 3.2 * clampedDt;
        if (py < -1.5) {
          py = 36 + Math.random() * 10;
          px = (Math.random() - 0.5) * 140;
          pz = (Math.random() - 0.5) * 140;
        }
      } else if (particleMode === 'snow') {
        py -= (4.7 + (i % 5) * 0.72) * clampedDt;
        px += Math.sin(time * 1.25 + i * 0.77) * 2.9 * clampedDt;
        pz += Math.cos(time * 0.95 + i * 0.39) * 1.7 * clampedDt;
        if (py < 0) {
          py = 29 + Math.random() * 10;
          px = (Math.random() - 0.5) * 140;
          pz = (Math.random() - 0.5) * 140;
        }
      } else if (particleMode === 'leaves') {
        py -= (4.2 + (i % 4) * 1.05) * clampedDt;
        px += Math.sin(time * 1.9 + i) * 4.7 * clampedDt;
        pz += Math.cos(time * 1.35 + i * 0.7) * 2.8 * clampedDt;
        if (py < 0.25) {
          py = 23 + Math.random() * 9;
          px = (Math.random() - 0.5) * 140;
          pz = (Math.random() - 0.5) * 140;
        }
      } else {
        px += Math.cos(time * 0.95 + i * 1.3) * 0.85 * clampedDt;
        pz += Math.sin(time * 0.8 + i) * 0.85 * clampedDt;
        py += Math.sin(time * 2.1 + i * 0.9) * 1.25 * clampedDt;
        if (py < 0.4) py = 0.8 + Math.random() * 11;
        if (py > 13) py = 1 + Math.random() * 11;
      }

      if (px > 75) px = -74;
      if (px < -75) px = 74;
      if (pz > 75) pz = -74;
      if (pz < -75) pz = 74;
      arr.setXYZ(i, px, py, pz);
    }
    arr.needsUpdate = true;
    partMat.opacity = particleBaseOpacity * particleFade;
  }

  let stuntMarkersVisible = true;
  function setStuntMarkersVisible(visible: boolean): void {
    stuntMarkersVisible = visible;
    for (const ring of stuntMeshes) ring.visible = visible && !cpGroup.visible;
  }

  function setRaceCheckpointsVisible(
    visible: boolean,
    activeIdx: number,
    checkpoints?: RaceCheckpoint[],
  ): void {
    cpGroup.visible = visible;
    for (const ring of stuntMeshes) ring.visible = !visible && stuntMarkersVisible;
    if (!visible) return;
    const route = checkpoints ?? RACE_CHECKPOINTS;
    for (let i = 0; i < cpMeshes.length; i++) {
      const m = cpMeshes[i];
      const cp = route[i];
      if (!cp) {
        m.visible = false;
        continue;
      }
      // 各赛事共用一组拱门池；换路线时只移动位置，并在宽度变化时重建几何。
      const gateY = cp.y ?? getTerrainHeight(cp.x, cp.z);
      m.rotation.y = cp.heading ?? 0;
      m.position.set(cp.x, gateY + 0.2, cp.z);
      if (m.userData.gateWidth !== cp.width) {
        m.geometry.dispose();
        m.geometry = new THREE.TorusGeometry(cp.width * 0.48, 0.55, 8, 28, Math.PI);
        m.userData.gateWidth = cp.width;
      }
      const mat = m.material as THREE.MeshStandardMaterial;
      if (i === activeIdx) {
        mat.color.setHex(0xffd23f);
        mat.emissive.setHex(0xff9900);
        m.scale.setScalar(1.22);
        m.visible = true;
      } else if (i === activeIdx + 1) {
        mat.color.setHex(0x3be0ff);
        mat.emissive.setHex(0x0088ff);
        m.scale.setScalar(0.95);
        m.visible = true;
      } else {
        m.visible = false;
      }
    }
  }

  function setBarnDiscovered(barnId: string): void {
    const beam = barnBeacons[barnId];
    if (beam) {
      beam.visible = false;
    }
  }

  return {
    scene,
    applySeason,
    transitionSeason,
    updateEffects,
    setRaceCheckpointsVisible,
    setBarnDiscovered,
    setStuntMarkersVisible,
  };
}
