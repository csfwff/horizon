import {
  HUHAITANG,
  LAKE_CENTER,
  LAKE_RX,
  LAKE_RZ,
  RIVER_PATHS,
  ROADS,
  WORLD_HALF_SIZE,
  XIANYUAN_LAKE,
  LANDMARKS,
} from '../data/worldConfig';
import { CITY_FARMLAND } from '../data/cityWorld';
import type { LandmarkDef, RaceEventDef, RaceCheckpoint, RoadDefinition } from '../types/game';
import { getRawNaturalHeight } from '../world/terrain';

const MAP_PX = 1600;
const HALF = WORLD_HALF_SIZE;
const MAP_SCALE = MAP_PX / (HALF * 2);
const HGRID = 192;
const RELIEF_PX = 640;
const PAPER = '#f0eadc';

// Only the authored landmarks get a name on the overview; the many campus and
// office labels would turn the map into a wall of text at this scale.
const CORE_LANDMARK_IDS = [
  'red_bridge', 'pagoda', 'pavilion', 'railway', 'peak', 'tunnel', 'lake',
  'palace', 'market', 'village', 'danxia', 'qingluan_bridge', 'beishan_road',
  's12_north', 'ring_express', 'huhaitang', 'xianyuan', 'stadium', 'university',
];
const coreLandmarks: LandmarkDef[] = CORE_LANDMARK_IDS
  .map((id) => LANDMARKS.find((landmark) => landmark.id === id))
  .filter((landmark): landmark is LandmarkDef => !!landmark);

function mapX(x: number): number { return (x + HALF) * MAP_SCALE; }
function mapZ(z: number): number { return (z + HALF) * MAP_SCALE; }

function hexToRgb(hex: number): [number, number, number] {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

// Earthy paper-map hypsometry from river meadow to the slate summit.
const ELEV_STOPS: Array<[number, [number, number, number]]> = [
  [-5, hexToRgb(0xddd8b7)],
  [2, hexToRgb(0xd9d9b9)],
  [10, hexToRgb(0xcdd3aa)],
  [24, hexToRgb(0xc6c39a)],
  [45, hexToRgb(0xc1b58f)],
  [75, hexToRgb(0xbcab94)],
  [110, hexToRgb(0xb7aca2)],
  [150, hexToRgb(0xc1bfbd)],
  [186, hexToRgb(0xdeddd7)],
];

function hypsometric(elev: number): [number, number, number] {
  let i = 0;
  while (i < ELEV_STOPS.length - 2 && elev > ELEV_STOPS[i + 1][0]) i++;
  const a = ELEV_STOPS[i];
  const b = ELEV_STOPS[i + 1];
  const t = Math.max(0, Math.min(1, (elev - a[0]) / Math.max(0.001, b[0] - a[0])));
  return [
    a[1][0] + (b[1][0] - a[1][0]) * t,
    a[1][1] + (b[1][1] - a[1][1]) * t,
    a[1][2] + (b[1][2] - a[1][2]) * t,
  ];
}

interface MapArtwork {
  base: HTMLCanvasElement;
  heights: Float32Array;
}

let artwork: MapArtwork | null = null;

function sampleGrid(heights: Float32Array, gx: number, gy: number): number {
  const x = Math.max(0, Math.min(HGRID - 1, gx));
  const y = Math.max(0, Math.min(HGRID - 1, gy));
  const i = Math.min(HGRID - 2, Math.floor(x));
  const j = Math.min(HGRID - 2, Math.floor(y));
  const tx = x - i, ty = y - j;
  const k = j * HGRID + i;
  return (heights[k] * (1 - tx) + heights[k + 1] * tx) * (1 - ty)
    + (heights[k + HGRID] * (1 - tx) + heights[k + HGRID + 1] * tx) * ty;
}

function buildArtwork(): MapArtwork {
  const heights = new Float32Array(HGRID * HGRID);
  for (let j = 0; j < HGRID; j++) {
    const z = (j / (HGRID - 1) * 2 - 1) * HALF;
    for (let i = 0; i < HGRID; i++) {
      const x = (i / (HGRID - 1) * 2 - 1) * HALF;
      heights[j * HGRID + i] = getRawNaturalHeight(x, z);
    }
  }

  // --- Relief raster (hillshade + elevation tint), then upscale to the map --
  const relief = document.createElement('canvas');
  relief.width = RELIEF_PX;
  relief.height = RELIEF_PX;
  const rctx = relief.getContext('2d') as CanvasRenderingContext2D;
  const rimage = rctx.createImageData(RELIEF_PX, RELIEF_PX);
  const rdata = rimage.data;
  const gxStep = 1;
  const gyStep = 1;
  const cellMeters = (HALF * 2) / (HGRID - 1);
  const lx = -0.56, ly = 0.7, lz = -0.44;
  for (let py = 0; py < RELIEF_PX; py++) {
    const gy = py / (RELIEF_PX - 1) * (HGRID - 1);
    for (let px = 0; px < RELIEF_PX; px++) {
      const gx = px / (RELIEF_PX - 1) * (HGRID - 1);
      const h = sampleGrid(heights, gx, gy);
      const hL = sampleGrid(heights, gx - gxStep, gy);
      const hR = sampleGrid(heights, gx + gxStep, gy);
      const hU = sampleGrid(heights, gx, gy - gyStep);
      const hD = sampleGrid(heights, gx, gy + gyStep);
      // 3.2× vertical exaggeration gives readable relief on the 2.2 km map.
      const sx = (hR - hL) / (2 * cellMeters) * 3.2;
      const sz = (hD - hU) / (2 * cellMeters) * 3.2;
      const inv = 1 / Math.sqrt(sx * sx + 1 + sz * sz);
      const nx = -sx * inv, ny = inv, nz = -sz * inv;
      const lit = Math.max(0, nx * lx + ny * ly + nz * lz);
      const shade = 0.72 + lit * 0.42;
      const [r, g, b] = hypsometric(h);
      const grain = (Math.sin(px * 12.9898 + py * 78.233) * 43758.5453) % 1;
      const paperMix = 0.16;
      const grainShift = (grain - 0.5) * 5;
      const idx = (py * RELIEF_PX + px) * 4;
      rdata[idx] = Math.max(0, Math.min(255,
        (r * (1 - paperMix) + 240 * paperMix) * shade + grainShift));
      rdata[idx + 1] = Math.max(0, Math.min(255,
        (g * (1 - paperMix) + 234 * paperMix) * shade + grainShift));
      rdata[idx + 2] = Math.max(0, Math.min(255,
        (b * (1 - paperMix) + 220 * paperMix) * shade + grainShift));
      rdata[idx + 3] = 255;
    }
  }
  rctx.putImageData(rimage, 0, 0);

  const base = document.createElement('canvas');
  base.width = MAP_PX;
  base.height = MAP_PX;
  const ctx = base.getContext('2d') as CanvasRenderingContext2D;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(relief, 0, 0, MAP_PX, MAP_PX);

  // --- Very light survey grid ---------------------------------------------
  ctx.save();
  ctx.strokeStyle = 'rgba(63,52,38,0.085)';
  ctx.lineWidth = 1.2;
  for (let gx = -HALF + 200; gx < HALF; gx += 200) {
    ctx.beginPath();
    ctx.moveTo(mapX(gx), 0);
    ctx.lineTo(mapX(gx), MAP_PX);
    ctx.stroke();
  }
  for (let gz = -HALF + 200; gz < HALF; gz += 200) {
    ctx.beginPath();
    ctx.moveTo(0, mapZ(gz));
    ctx.lineTo(MAP_PX, mapZ(gz));
    ctx.stroke();
  }
  ctx.restore();

  // --- Farmland parcels (soft ochre/straw patches) ------------------------
  for (const farm of CITY_FARMLAND) {
    if (farm.pts.length < 3) continue;
    ctx.beginPath();
    farm.pts.forEach(([x, z], i) => {
      if (i === 0) ctx.moveTo(mapX(x), mapZ(z));
      else ctx.lineTo(mapX(x), mapZ(z));
    });
    ctx.closePath();
    ctx.fillStyle = farm.idx % 3 === 0 ? 'rgba(224,206,148,0.40)'
      : farm.idx % 3 === 1 ? 'rgba(190,198,146,0.34)'
        : 'rgba(213,186,125,0.34)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(77,64,43,0.22)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // --- Contour lines (marching squares on the sampled height grid) --------
  const contourLevels = [15, 30, 45, 60, 75, 90, 105, 120, 135, 150, 165, 180];
  const cell = MAP_PX / (HGRID - 1);
  ctx.lineJoin = 'round';
  for (const level of contourLevels) {
    ctx.beginPath();
    for (let j = 0; j < HGRID - 1; j++) {
      for (let i = 0; i < HGRID - 1; i++) {
        const k = j * HGRID + i;
        const a = heights[k], b = heights[k + 1];
        const c = heights[k + HGRID + 1], d = heights[k + HGRID];
        const ia = a > level ? 1 : 0, ib = b > level ? 1 : 0;
        const ic = c > level ? 1 : 0, id = d > level ? 1 : 0;
        const code = ia | (ib << 1) | (ic << 2) | (id << 3);
        if (code === 0 || code === 15) continue;
        const x0 = i * cell, x1 = x0 + cell;
        const y0 = j * cell, y1 = y0 + cell;
        const cutX = (h0: number, h1: number) => (level - h0) / (h1 - h0 || 1e-6);
        const pts: Array<[number, number]> = [];
        if (ia !== ib) pts.push([x0 + cell * cutX(a, b), y0]);
        if (ib !== ic) pts.push([x1, y0 + cell * cutX(b, c)]);
        if (ic !== id) pts.push([x0 + cell * cutX(d, c), y1]);
        if (id !== ia) pts.push([x0, y0 + cell * cutX(a, d)]);
        if (pts.length === 2) {
          ctx.moveTo(pts[0][0], pts[0][1]);
          ctx.lineTo(pts[1][0], pts[1][1]);
        } else if (pts.length === 4) {
          ctx.moveTo(pts[0][0], pts[0][1]);
          ctx.lineTo(pts[1][0], pts[1][1]);
          ctx.moveTo(pts[2][0], pts[2][1]);
          ctx.lineTo(pts[3][0], pts[3][1]);
        }
      }
    }
    ctx.strokeStyle = level % 45 === 0 ? 'rgba(82,66,44,0.30)' : 'rgba(82,66,44,0.18)';
    ctx.lineWidth = level % 45 === 0 ? 2.2 : 1.3;
    ctx.stroke();
  }

  // --- River network and lakes --------------------------------------------
  for (const path of RIVER_PATHS) {
    if (path.pts.length < 2) continue;
    const width = Math.max(5, path.width * MAP_SCALE);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    path.pts.forEach(([x, z], i) => {
      if (i === 0) ctx.moveTo(mapX(x), mapZ(z));
      else ctx.lineTo(mapX(x), mapZ(z));
    });
    ctx.strokeStyle = 'rgba(84,124,128,0.9)';
    ctx.lineWidth = width + 4.2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(152,192,192,0.96)';
    ctx.lineWidth = width;
    ctx.stroke();
  }
  const drawLake = (x: number, z: number, rx: number, rz: number) => {
    ctx.beginPath();
    ctx.ellipse(mapX(x), mapZ(z), rx * MAP_SCALE, rz * MAP_SCALE, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(144,185,187,0.98)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(72,111,117,0.9)';
    ctx.lineWidth = 4;
    ctx.stroke();
    // A pale inner ripple line gives the water bodies some paper-map sheen.
    ctx.beginPath();
    ctx.ellipse(mapX(x), mapZ(z), rx * MAP_SCALE * 0.78, rz * MAP_SCALE * 0.78, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(236,242,233,0.42)';
    ctx.lineWidth = 2;
    ctx.stroke();
  };
  drawLake(HUHAITANG.x, HUHAITANG.z, HUHAITANG.rx, HUHAITANG.rz);
  drawLake(LAKE_CENTER.x, LAKE_CENTER.z, LAKE_RX, LAKE_RZ);
  drawLake(XIANYUAN_LAKE.x, XIANYUAN_LAKE.z, XIANYUAN_LAKE.radius, XIANYUAN_LAKE.radius);

  // --- Roads (casing pass then ink pass, minor → major) -------------------
  const ordered = [...ROADS].sort((a, b) => roadRank(a) - roadRank(b));
  const strokePath = (road: RoadDefinition) => {
    const nodes = road.nodes;
    ctx.beginPath();
    nodes.forEach((node, i) => {
      if (i === 0) ctx.moveTo(mapX(node.x), mapZ(node.z));
      else ctx.lineTo(mapX(node.x), mapZ(node.z));
    });
    if (road.closed) ctx.closePath();
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Casing pass gives every road a readable paper-white halo over the relief.
  for (const road of ordered) {
    const width = roadLineWidth(road);
    strokePath(road);
    ctx.setLineDash(road.isTunnel ? [10, 8] : []);
    ctx.strokeStyle = 'rgba(247,241,226,0.82)';
    ctx.lineWidth = width + 2.6;
    ctx.stroke();
  }
  for (const road of ordered) {
    const width = roadLineWidth(road);
    strokePath(road);
    ctx.setLineDash(road.isTunnel ? [10, 8] : []);
    ctx.strokeStyle = roadInk(road);
    ctx.lineWidth = width;
    ctx.stroke();
  }
  ctx.setLineDash([]);

  artwork = { base, heights };
  return artwork;
}

function roadRank(road: RoadDefinition): number {
  if (road.width >= 17) return 5;
  if (road.width >= 12) return 4;
  if (road.width >= 9) return 3;
  if (road.kind === 'mountain' || road.kind === 'rural') return 1;
  return 2;
}

function roadLineWidth(road: RoadDefinition): number {
  return Math.max(1.3, Math.min(4.6, 1.25 + road.width * 0.145));
}

function roadInk(road: RoadDefinition): string {
  if (road.kind === 'highway' || road.width >= 17) return 'rgba(140,51,34,0.95)';
  if (road.kind === 'rural' || road.surface === 'dirt') return 'rgba(92,76,55,0.92)';
  if (road.kind === 'mountain') return 'rgba(54,62,48,0.94)';
  return 'rgba(45,40,33,0.94)';
}

function ensureArtwork(): MapArtwork {
  return artwork ?? buildArtwork();
}

const MAP_FONT = '"Songti SC", "Noto Serif SC", "STSong", "SimSun", serif';

function drawLabel(
  ctx: CanvasRenderingContext2D, text: string, x: number, y: number,
  occupied: Array<[number, number, number, number]>, fontPx: number, color: string,
  preferred: 'right' | 'left' | 'above' | 'below' = 'right',
  marker = true,
  markerColor = '#8c3323',
  halo = PAPER,
): void {
  ctx.save();
  ctx.font = `600 ${fontPx}px ${MAP_FONT}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  const width = ctx.measureText(text).width;
  const height = fontPx * 1.16;
  const hGap = Math.max(14, fontPx * 0.55);
  const vGap = Math.max(9, fontPx * 0.3);
  const right: [number, number] = [hGap, -height * 0.55];
  const left: [number, number] = [-hGap - width, -height * 0.55];
  const above: [number, number] = [-width / 2, -height * 1.48];
  const below: [number, number] = [-width / 2, height * 0.48];
  const candidates = preferred === 'left'
    ? [left, right, above, below]
    : preferred === 'above'
      ? [above, right, left, below]
      : preferred === 'below'
        ? [below, right, left, above]
        : [right, left, above, below];
  let chosen: [number, number] | null = null;
  for (const [ox, oy] of candidates) {
    const rx = x + ox, ry = y + oy;
    const box: [number, number, number, number] = [rx - vGap, ry - vGap, rx + width + vGap, ry + height + vGap];
    if (box[0] < 12 || box[1] < 12 || box[2] > MAP_PX - 12 || box[3] > MAP_PX - 12) continue;
    if (occupied.some((o) => !(box[2] < o[0] || box[0] > o[2] || box[3] < o[1] || box[1] > o[3]))) continue;
    chosen = [ox, oy];
    occupied.push(box);
    break;
  }
  if (marker) {
    const markerR = Math.max(7, fontPx * 0.24);
    ctx.beginPath();
    ctx.arc(x, y, markerR, 0, Math.PI * 2);
    ctx.fillStyle = PAPER;
    ctx.fill();
    ctx.strokeStyle = '#2e2a23';
    ctx.lineWidth = Math.max(3, fontPx * 0.1);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, markerR * 0.46, 0, Math.PI * 2);
    ctx.fillStyle = markerColor;
    ctx.fill();
  }
  if (chosen) {
    ctx.textAlign = 'left';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = halo;
    ctx.lineWidth = Math.max(8, fontPx * 0.26);
    ctx.strokeText(text, x + chosen[0], y + chosen[1] + height / 2);
    ctx.fillStyle = color;
    ctx.fillText(text, x + chosen[0], y + chosen[1] + height / 2);
  }
  ctx.restore();
}

function drawPlayerArrow(
  ctx: CanvasRenderingContext2D, px: number, py: number, headingRad: number, scale = 1,
): void {
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(-headingRad);
  ctx.scale(scale, scale);
  ctx.beginPath();
  ctx.moveTo(0, 15);
  ctx.lineTo(-9, -10);
  ctx.lineTo(0, -5);
  ctx.lineTo(9, -10);
  ctx.closePath();
  ctx.fillStyle = '#ad4129';
  ctx.strokeStyle = '#fdf7e8';
  ctx.lineWidth = 3.2;
  ctx.lineJoin = 'round';
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 22, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(173,65,41,0.42)';
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();
}

function drawCheckpoints(
  ctx: CanvasRenderingContext2D, event: RaceEventDef | null, nextIdx: number, scale = 1,
): void {
  if (!event) return;
  event.checkpoints.forEach((cp: RaceCheckpoint, i) => {
    const x = mapX(cp.x), y = mapZ(cp.z);
    const isNext = i === nextIdx;
    ctx.beginPath();
    ctx.arc(x, y, (isNext ? 11 : 6) * scale, 0, Math.PI * 2);
    ctx.fillStyle = isNext ? '#ad4129' : 'rgba(247,241,226,0.95)';
    ctx.fill();
    ctx.strokeStyle = isNext ? '#f8f1df' : '#5b4a35';
    ctx.lineWidth = 2.4 * scale;
    ctx.stroke();
  });
}

export interface MapPlayerState {
  x: number;
  z: number;
  headingRad: number;
}

function drawBaseCrop(
  ctx: CanvasRenderingContext2D, base: HTMLCanvasElement, x: number, z: number,
  viewRadiusMeters: number, destW: number, destH: number,
): void {
  ctx.fillStyle = 'rgba(240,234,220,1)';
  ctx.fillRect(0, 0, destW, destH);
  const cx = mapX(x), cz = mapZ(z);
  const half = viewRadiusMeters * MAP_SCALE;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(base, cx - half, cz - half, half * 2, half * 2, 0, 0, destW, destH);
}

export function drawMinimap(
  canvas: HTMLCanvasElement,
  player: MapPlayerState,
  raceEvent: RaceEventDef | null,
  nextCheckpoint: number,
  raceActive: boolean,
): void {
  const art = ensureArtwork();
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  drawBaseCrop(ctx, art.base, player.x, player.z, 248, w, h);

  // Mark authored landmarks in the nearby crop as small ink dots.
  const centerX = player.x, centerZ = player.z;
  for (const lm of coreLandmarks) {
    const dx = (lm.x - centerX) * MAP_SCALE;
    const dz = (lm.z - centerZ) * MAP_SCALE;
    const sx = w / 2 + dx * (w / (2 * 248 * MAP_SCALE));
    const sy = h / 2 + dz * (h / (2 * 248 * MAP_SCALE));
    if (sx < 12 || sy < 12 || sx > w - 12 || sy > h - 12) continue;
    const dist = Math.hypot(lm.x - centerX, lm.z - centerZ);
    if (dist < 20) continue;
    ctx.beginPath();
    ctx.arc(sx, sy, 7, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(247,241,226,0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(45,40,33,0.82)';
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Draw checkpoint dots in the minimap's local projection.
  if (raceEvent && raceActive) {
    const scale = w / (2 * 248);
    for (let i = 0; i < raceEvent.checkpoints.length; i++) {
      const cp = raceEvent.checkpoints[i];
      const sx = w / 2 + (cp.x - centerX) * scale;
      const sy = h / 2 + (cp.z - centerZ) * scale;
      if (sx < -20 || sy < -20 || sx > w + 20 || sy > h + 20) continue;
      const next = i === nextCheckpoint;
      ctx.beginPath();
      ctx.arc(sx, sy, next ? 10 : 5.5, 0, Math.PI * 2);
      ctx.fillStyle = next ? '#ad4129' : 'rgba(247,241,226,0.95)';
      ctx.fill();
      ctx.strokeStyle = next ? '#fbf4e3' : 'rgba(91,74,53,0.9)';
      ctx.lineWidth = next ? 3 : 2.2;
      ctx.stroke();
    }
  }

  drawPlayerArrow(ctx, w / 2, h / 2, player.headingRad, 1.18);
}

export interface FullMapOptions {
  player: MapPlayerState;
  raceEvent: RaceEventDef | null;
  nextCheckpoint: number;
  raceActive: boolean;
  locationName?: string;
}

export function drawFullMap(canvas: HTMLCanvasElement, options: FullMapOptions): void {
  const art = ensureArtwork();
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(art.base, 0, 0, w, h);

  const occupied: Array<[number, number, number, number]> = [];
  const displayWidth = canvas.getBoundingClientRect().width || 720;
  const cssScale = displayWidth / w;
  const labelCss = cssScale < 0.3 ? 10.5 : cssScale < 0.4 ? 12 : 13;
  const labelPx = Math.max(28, Math.min(68, labelCss / Math.max(0.001, cssScale)));
  // Reserve title-corner space and the bottom legend strip.
  occupied.push([0, 0, 430, 120]);
  occupied.push([0, h - 120, w, h]);
  occupied.push([w - 440, 0, w, 130]);

  if (options.raceEvent && options.raceActive) {
    drawCheckpoints(ctx, options.raceEvent, options.nextCheckpoint, 1.45);
  }

  // Subtle outer map frame and graticule ticks.
  ctx.save();
  ctx.strokeStyle = 'rgba(44,38,30,0.75)';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 18, w - 36, h - 36);
  ctx.restore();

  for (const lm of coreLandmarks) {
    const x = mapX(lm.x), y = mapZ(lm.z);
    const prefer = x > w * 0.74 ? 'left' : x < w * 0.16 ? 'right' : 'right';
    drawLabel(
      ctx, lm.name, x, y, occupied, labelPx,
      '#28231c', prefer, true, lm.color,
    );
  }

  // North arrow, title cartouche and scale bar.
  ctx.save();
  ctx.fillStyle = '#2d261d';
  ctx.font = '700 25px "Georgia", "Songti SC", serif';
  ctx.textAlign = 'center';
  ctx.fillText('北', w - 72, 80);
  ctx.beginPath();
  ctx.moveTo(w - 72, 98);
  ctx.lineTo(w - 84, 126);
  ctx.lineTo(w - 72, 116);
  ctx.lineTo(w - 60, 126);
  ctx.closePath();
  ctx.fillStyle = '#ad4129';
  ctx.fill();
  ctx.font = '500 24px "Songti SC", "Noto Serif SC", "SimSun", serif';
  ctx.fillStyle = 'rgba(48,40,31,0.8)';
  ctx.textAlign = 'left';
  ctx.fillText('青川山河总图', 52, 74);
  ctx.font = '400 18px "Songti SC", "Noto Serif SC", "SimSun", serif';
  ctx.fillStyle = 'rgba(48,40,31,0.6)';
  ctx.fillText('霁江三江汇流 · 岚山南北 · 城市与郊野', 52, 106);
  // Scale bar: 500 m.
  const barX = w - 400, barY = h - 62, barLen = 500 * MAP_SCALE;
  ctx.strokeStyle = '#2b241c';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(barX, barY);
  ctx.lineTo(barX + barLen, barY);
  ctx.moveTo(barX, barY - 9);
  ctx.lineTo(barX, barY + 9);
  ctx.moveTo(barX + barLen, barY - 9);
  ctx.lineTo(barX + barLen, barY + 9);
  ctx.stroke();
  ctx.font = '500 22px "Georgia", "Songti SC", serif';
  ctx.fillStyle = '#2b241c';
  ctx.textAlign = 'center';
  ctx.fillText('500 m', barX + barLen / 2, barY - 18);
  ctx.restore();

  drawPlayerArrow(
    ctx, mapX(options.player.x), mapZ(options.player.z),
    options.player.headingRad, cssScale < 0.3 ? 2.8 : 1.85,
  );
}
