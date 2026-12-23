import assert from 'node:assert/strict';
import { ROADS, WATER_LEVEL, WEST_TUNNEL, WORLD_HALF_SIZE } from '../src/data/worldConfig';
import { RACE_EVENTS } from '../src/data/events';
import { VEHICLES } from '../src/data/vehicles';
import { solids, roundSites } from '../src/world/sites';
import { getRoadShoulderHalfWidth, getRoadTopOffset } from '../src/world/roadStyle';
import { getTerrainHeight, sampleDrivingSurface } from '../src/world/terrain';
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

// Reconstruct the two PlaneGeometry triangles per cell, including their
// diagonal. Checking getTerrainHeight at the wheel alone misses long faces.
const spacing = 2 * WORLD_HALF_SIZE / 240;
const vertices = new Map<number, number>();
function height(i: number, j: number) {
  const key = i + 241 * j;
  if (!vertices.has(key)) {
    vertices.set(key, getTerrainHeight(i * spacing - WORLD_HALF_SIZE, j * spacing - WORLD_HALF_SIZE));
  }
  return vertices.get(key)!;
}
function triangleHeight(x: number, z: number) {
  const a = (x + WORLD_HALF_SIZE) / spacing, b = (z + WORLD_HALF_SIZE) / spacing;
  const i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j;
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
      check(!!ground.onRamp || Math.abs(ground.groundY - y) <= 0.4, r.id + ' wrong layer', x, z);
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
  for (const dt of [1/120, 1/60, 1/30, 0.045]) {
    const p = { x: 69, y: 0.25, z: 298 }, v = { x: 100, y: 0, z: 0 };
    let impact = 0;
    for (let i = 0; i < 0.12 / dt; i++) {
      impact = Math.max(impact, driveWithContacts(p, v, Math.PI / 2, dt, bodyStyle));
      assert.ok(p.x < 76, 'front bumper crossed the wall');
    }
    assert.ok(impact > 0 && v.x <= 0);
    const q = { x: 68, y: 7, z: 55 }, w = { x: 90, y: 0, z: 0 };
    for (let i = 0; i < 0.1 / dt; i++) driveWithContacts(q, w, Math.PI / 2, dt, bodyStyle, 'bridge');
    assert.ok(q.x < 73 && w.x <= 0);
  }
  const p = { x: 76.8, y: 0.25, z: 296 }, v = { x: 20, y: 0, z: 12 };
  driveWithContacts(p, v, 0, 0.045, bodyStyle);
  assert.ok(v.x <= 0 && v.z === 12, 'scraping a wall must preserve tangential speed');
  const tunnel = { x: WEST_TUNNEL.x + 5, y: 0.3, z: 250 };
  driveWithContacts(tunnel, { x: 100, y: 0, z: 0 }, Math.PI / 2, 0.045, bodyStyle, 'tunnel');
  assert.ok(tunnel.x < WEST_TUNNEL.x + 5.5);
}
assert.deepEqual([...issues], []);
console.log({ roads: ROADS.length, samples, meshSamples, solids: solids.length, round: roundSites.length, cars: VEHICLES.length });


