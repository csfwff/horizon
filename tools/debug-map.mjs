import { createServer } from 'vite';

const vite = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
try {
  const { ROADS, WATER_LEVEL } = await vite.ssrLoadModule('/src/data/worldConfig.ts');
  const { solids, roundSites } = await vite.ssrLoadModule('/src/world/sites.ts');
  const { getRoadShoulderHalfWidth, getRoadTopOffset } = await vite.ssrLoadModule('/src/world/roadStyle.ts');
  const { getTerrainHeight, sampleDrivingSurface } = await vite.ssrLoadModule('/src/world/terrain.ts');
  const { CITY_BUILDINGS, CITY_CAMPUSES } = await vite.ssrLoadModule('/src/data/cityWorld.ts');
  const buildingOf = (b) => CITY_BUILDINGS.find((x) => Math.abs(x.x - b.x) < 0.01 && Math.abs(x.z - b.z) < 0.01);
  function distToSolid(x, z, b) {
    return Math.hypot(Math.max(0, Math.abs(x - b.x) - b.halfX), Math.max(0, Math.abs(z - b.z) - b.halfZ));
  }
  // 1. road blockers
  const blocked = [];
  for (const r of ROADS) {
    const clearance = getRoadShoulderHalfWidth(r);
    for (let i = 0; i < r.nodes.length - (r.closed ? 0 : 1); i++) {
      const a = r.nodes[i], b = r.nodes[(i + 1) % r.nodes.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      for (let k = 0; k <= Math.ceil(len * 2); k++) {
        const t = k / Math.max(1, Math.ceil(len * 2));
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        for (const s of solids) {
          const d = distToSolid(x, z, s);
          if (d <= clearance) {
            blocked.push({ road: r.id, x: +x.toFixed(1), z: +z.toFixed(1), d: +d.toFixed(2), clearance: +clearance.toFixed(2), solid: s, building: buildingOf(s) });
            break;
          }
        }
      }
    }
  }
  console.log('blocked count', blocked.length);
  for (const b of blocked.slice(0, 40)) console.log('BLOCK', b.road, b.x, b.z, 'd', b.d, 'roadClear', b.clearance, 'solid', b.solid.x, b.solid.z, b.solid.w, b.solid.d, b.solid.h, 'kind', b.building?.kind, b.building?.name, 'yaw', b.solid.yaw ?? 0);
  // 2. overlapping solids
  const overlaps = [];
  for (let i = 0; i < solids.length; i++) {
    for (let j = i + 1; j < solids.length; j++) {
      const a = solids[i], b = solids[j];
      if (Math.abs(a.x - b.x) < a.halfX + b.halfX && Math.abs(a.z - b.z) < a.halfZ + b.halfZ) {
        overlaps.push({ a, b, ba: buildingOf(a), bb: buildingOf(b) });
      }
    }
  }
  console.log('overlap pairs', overlaps.length);
  for (const o of overlaps.slice(0, 20)) console.log('OVERLAP', o.a.x, o.a.z, o.a.w, o.a.d, o.ba?.kind, o.ba?.name, '|', o.b.x, o.b.z, o.b.w, o.b.d, o.bb?.kind, o.bb?.name);
  // 3. landmark collisions
  const land = [];
  for (const s of solids) {
    for (const c of roundSites) {
      const d = distToSolid(c.x, c.z, s);
      // test checks distance from round site center to solid footprint > radius
      const d2 = Math.hypot(Math.max(0, Math.abs(c.x - s.x) - s.halfX), Math.max(0, Math.abs(c.z - s.z) - s.halfZ));
      if (d2 <= c.radius) land.push({ solid: s, round: c, d: d2 });
    }
  }
  console.log('landmark collisions', land.length);
  for (const l of land.slice(0, 20)) console.log('LAND', l.solid.x, l.solid.z, l.solid.w, l.solid.d, l.solid.h, 'building', buildingOf(l.solid)?.kind, buildingOf(l.solid)?.name, 'round', l.round.x, l.round.z, l.round.radius, 'd', l.d.toFixed(1));
  // 4. submerged / overlapping campus internal? 
  for (const b of CITY_BUILDINGS) {
    const y = getTerrainHeight(b.x, b.z);
    if (y <= WATER_LEVEL) console.log('SUBMERGED', b.x, b.z, b.kind, b.name, y.toFixed(1));
  }
  // 5. wrong layers
  const wrong = [];
  for (const r of ROADS) {
    const clearance = getRoadShoulderHalfWidth(r);
    for (let i = 0; i < r.nodes.length - (r.closed ? 0 : 1); i++) {
      const a = r.nodes[i], b = r.nodes[(i + 1) % r.nodes.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const count = Math.ceil(len * 0.4);
      for (let k = 0; k <= count; k += 3) {
        const t = k / Math.max(1, count);
        const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t;
        const y = a.y + (b.y - a.y) * t + getRoadTopOffset(r);
        const ground = sampleDrivingSurface(x, z, y, false, true);
        if (Math.abs(ground.groundY - y) > 0.4) {
          const near = ROADS.filter((o) => {
            if (o === r) return false;
            const c2 = getRoadShoulderHalfWidth(o);
            for (let j = 0; j < o.nodes.length - (o.closed ? 0 : 1); j++) {
              const p = o.nodes[j], q = o.nodes[(j + 1) % o.nodes.length];
              const dx = q.x - p.x, dz = q.z - p.z, l2 = dx * dx + dz * dz;
              const tt = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / l2));
              const px = p.x + dx * tt, pz = p.z + dz * tt;
              if (Math.hypot(x - px, z - pz) < c2 + 1) return true;
            }
            return false;
          }).map((o) => o.id);
          wrong.push({ road: r.id, x: +x.toFixed(1), z: +z.toFixed(1), y: +y.toFixed(1), got: ground.groundY.toFixed(1), surface: ground.surface, layer: ground.onBridge ? 'bridge' : ground.inTunnel ? 'tunnel' : 'ground', near });
          break;
        }
      }
      if (wrong.length > 30) break;
    }
    if (wrong.length > 30) break;
  }
  console.log('wrong count (first found per road)', wrong.length);
  for (const w of wrong) console.log('WRONG', w.road, w.x, w.z, 'y', w.y, 'got', w.got, w.surface, w.layer, 'near', w.near.join(','));
} finally {
  await vite.close();
}
