import assert from 'node:assert/strict';
import { ROADS, WATER_LEVEL, WEST_TUNNEL, WORLD_HALF_SIZE } from '../src/data/worldConfig';
import { RACE_EVENTS } from '../src/data/events';
import { VEHICLES } from '../src/data/vehicles';
import { solids, roundSites, palace } from '../src/world/sites';
import { getRoadShoulderHalfWidth, getRoadTopOffset } from '../src/world/roadStyle';
import {
  getTerrainHeight,
  getTerrainMeshHeights,
  sampleDrivingSurface,
  TERRAIN_MESH_SEGMENTS,
} from '../src/world/terrain';
import { driveWithContacts } from '../src/world/contacts';

const issues = new Map<string, string>();
function check(pass: boolean, kind: string, x: number, z: number) {
  if (!pass && !issues.has(kind)) issues.set(kind, [x.toFixed(2), z.toFixed(2)].join(','));
}
function distance(x: number, z: number, b: typeof solids[number]) {
  return Math.hypot(Math.max(0, Math.abs(x - b.x) - b.halfX), Math.max(0, Math.abs(z - b.z) - b.halfZ));
}
for (const [i, b] of solids.entries()) {
  check(getTerrainHeight(b.x, b.z) > WATER_LEVEL, 'submerged building', b.x, b.z);
  for (const c of solids.slice(i + 1)) {
    check(Math.abs(b.x - c.x) >= b.halfX + c.halfX || Math.abs(b.z - c.z) >= b.halfZ + c.halfZ,
      'overlapping buildings', b.x, b.z);
  }
  for (const c of roundSites) check(distance(c.x, c.z, b) > c.radius, 'landmark collision', b.x, b.z);
}

// Reconstruct the rendered terrain's two triangles per cell, including the
// diagonal. The shared grid in terrain.ts is the same one worldBuilder renders.
const spacing = 2 * WORLD_HALF_SIZE / TERRAIN_MESH_SEGMENTS;
const meshHeights = getTerrainMeshHeights();
const meshStride = TERRAIN_MESH_SEGMENTS + 1;
function height(i: number, j: number) {
  return meshHeights[j * meshStride + i];
}
function triangleHeight(x: number, z: number) {
  const a = (x + WORLD_HALF_SIZE) / spacing, b = (z + WORLD_HALF_SIZE) / spacing;
  const i = Math.max(0, Math.min(TERRAIN_MESH_SEGMENTS - 1, Math.floor(a)));
  const j = Math.max(0, Math.min(TERRAIN_MESH_SEGMENTS - 1, Math.floor(b)));
  const u = Math.max(0, Math.min(1, a - i)), v = Math.max(0, Math.min(1, b - j));
  return u + v < 1
    ? height(i, j) * (1 - u - v) + height(i + 1, j) * u + height(i, j + 1) * v
    : height(i + 1, j + 1) * (u + v - 1) + height(i + 1, j) * (1 - v) + height(i, j + 1) * (1 - u);
}

let samples = 0, meshSamples = 0;
for (const r of ROADS) {
  const clearance = getRoadShoulderHalfWidth(r);
  for (let i = 0; i < r.nodes.length - (r.closed ? 0 : 1); i++) {
    const a = r.nodes[i], b = r.nodes[(i + 1) % r.nodes.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const count = Math.ceil(length * 2);
    for (let j = 0; j <= count; j++) {
      const t = j / count;
      const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
      const y = a.y + (b.y - a.y) * t + getRoadTopOffset(r);
      const ground = sampleDrivingSurface(x, z, y, false, true);
      for (const lane of [-0.42, 0, 0.42]) {
        const px = x + lane * r.width * (b.z - a.z) / length;
        const pz = z - lane * r.width * (b.x - a.x) / length;
        // Tunnel interiors are clipped by the terrain shader.
        if (r.tunnelRange && pz >= r.tunnelRange[0] - 2 && pz <= r.tunnelRange[1] + 2) continue;
        meshSamples++;
        check(triangleHeight(px, pz) < y, r.id + ' terrain triangle above lane', px, pz);
      }
      samples++;
      check(
        !!ground.onRamp || (ground.surface === 'bridge' && !ground.onBridge) ||
          Math.abs(ground.groundY - y) <= 0.4,
        r.id + ' wrong layer', x, z,
      );
      check(r.isTunnel || getTerrainHeight(x, z) <= y + 0.1, r.id + ' buried deck', x, z);
      for (const site of solids) check(distance(x, z, site) > clearance, r.id + ' blocked', x, z);
      for (const site of roundSites) {
        // Compare heights at the pier along the road, so a slope several
        // metres before the pier does not count as a collision at the pier.
        const u = Math.max(0, Math.min(1, ((site.x - a.x) * (b.x - a.x) +
          (site.z - a.z) * (b.z - a.z)) / (length * length)));
        const deck = a.y + u * (b.y - a.y) + getRoadTopOffset(r);
        check(deck > site.top + 0.2 || Math.hypot(site.x - x, site.z - z) > site.radius + clearance,
          r.id + ' landmark on road', x, z);
      }
    }
  }
}
for (const race of RACE_EVENTS) {
  for (const p of [race.start, ...race.checkpoints]) {
    for (const b of solids) check(distance(p.x, p.z, b) > 2.5, race.id + ' gate', p.x, p.z);
    for (const b of roundSites) check(Math.hypot(p.x - b.x, p.z - b.z) > b.radius + 2.5, race.id + ' rock', p.x, p.z);
  }
}
for (const { bodyStyle } of VEHICLES) {
  // A head-on hit at 360 km/h must stop before the facade, even at 22 Hz.
  const palaceBase = getTerrainHeight(palace.x, palace.z);
  for (const dt of [1/120, 1/60, 1/30, 0.045]) {
    const p = { x: palace.x - palace.w / 2 - 10, y: palaceBase + 0.5, z: palace.z };
    const v = { x: 100, y: 0, z: 0 };
    let impact = 0;
    for (let i = 0; i < 0.12 / dt; i++) {
      impact = Math.max(impact, driveWithContacts(p, v, Math.PI / 2, dt, bodyStyle));
      assert.ok(p.x < palace.x - palace.w / 2 + 1, 'front bumper crossed the wall');
    }
    assert.ok(impact > 0 && v.x <= 0);
  }
  const tunnelZ = (WEST_TUNNEL.start + WEST_TUNNEL.end) * 0.5;
  const tunnel = { x: WEST_TUNNEL.x + 5, y: WEST_TUNNEL.floor + 0.4, z: tunnelZ };
  driveWithContacts(tunnel, { x: 100, y: 0, z: 0 }, Math.PI / 2, 0.045, bodyStyle, 'tunnel');
  assert.ok(tunnel.x < WEST_TUNNEL.x + 5.5);
}
assert.deepEqual([...issues], []);
console.log({ roads: ROADS.length, samples, meshSamples, solids: solids.length, round: roundSites.length, cars: VEHICLES.length });


