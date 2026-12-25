import type { RoadDefinition, RoadNode } from '../types/game';

interface DraftNode {
  x: number;
  y: number;
  z: number;
}

/**
 * Chaikin corner cutting for the authored road centrelines.
 *
 * The reference roads are polylines simplified for data compactness; at their
 * original spacing a 45° bend is rendered as two long mitred strips. Two
 * smoothing passes give every bend a short rounded transition, and the extra
 * nodes also make the road-bank terrain cut follow the curve closely instead
 * of zig-zagging around it.
 *
 * Tunnel corridors keep their authored nodes because several systems address
 * the tunnel nodes by index. Endpoints of open roads are preserved so route
 * starts, bridges and junctions stay connected.
 */
function smoothOnce(
  points: DraftNode[],
  closed: boolean,
  segmentFlags: boolean[],
): { points: DraftNode[]; segmentFlags: boolean[] } {
  const n = points.length;
  const segCount = closed ? n : n - 1;
  const next: DraftNode[] = [];
  const sources: number[] = [];

  if (closed) {
    for (let i = 0; i < n; i++) {
      const a = points[i];
      const b = points[(i + 1) % n];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25, z: a.z * 0.75 + b.z * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75, z: a.z * 0.25 + b.z * 0.75 });
      sources.push(i, i);
    }
  } else {
    const first = points[0];
    next.push({ x: first.x, y: first.y, z: first.z });
    sources.push(0);
    for (let i = 0; i < segCount; i++) {
      const a = points[i];
      const b = points[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25, z: a.z * 0.75 + b.z * 0.25 });
      next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75, z: a.z * 0.25 + b.z * 0.75 });
      sources.push(i, i);
    }
    const last = points[points.length - 1];
    next.push({ x: last.x, y: last.y, z: last.z });
    sources.push(segCount - 1);
  }

  const nextSegCount = closed ? next.length : next.length - 1;
  const nextFlags: boolean[] = new Array(nextSegCount);
  for (let i = 0; i < nextSegCount; i++) {
    const a = sources[i];
    const b = closed ? sources[(i + 1) % next.length] : sources[i + 1];
    // A new segment which cuts across a node inherits the bridge state if
    // either of the two original road pieces was on a bridge.
    nextFlags[i] = a === b ? segmentFlags[a] : segmentFlags[a] || segmentFlags[b];
  }
  return { points: next, segmentFlags: nextFlags };
}

interface TightTurnInfo {
  count: number;
  minRadius: number;
}

/**
 * Count interior bends whose curvature radius is smaller than the road
 * clearance. Compressed map geometry and OSM's one-way carriageway loops can
 * leave bends tighter than a 10+ m wide ribbon, which makes the inner edge
 * fold back across the carriageway. Such roads receive extra relaxation in
 * addition to the corner-cutting passes.
 */
function tightTurns(points: DraftNode[], closed: boolean, clearance: number): TightTurnInfo {
  const n = points.length;
  let count = 0;
  let minRadius = Infinity;
  // Only interior nodes have two neighbours; open-road endpoints must not wrap
  // around to the opposite end of the polyline.
  const first = closed ? 0 : 1;
  const last = closed ? n - 1 : n - 2;
  for (let i = first; i <= last; i++) {
    const a = points[(i - 1 + n) % n];
    const b = points[i];
    const c = points[(i + 1) % n];
    const l1 = Math.hypot(b.x - a.x, b.z - a.z);
    const l2 = Math.hypot(c.x - b.x, c.z - b.z);
    if (l1 < 0.2 || l2 < 0.2) continue;
    const dot = Math.max(-1, Math.min(1, ((b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)) / (l1 * l2)));
    const turn = Math.acos(dot);
    if (turn < 0.1) continue;
    const radius = (l1 + l2) / (2 * Math.tan(Math.min(Math.PI - 0.001, turn) / 2));
    minRadius = Math.min(minRadius, radius);
    if (radius < clearance) count++;
  }
  return { count, minRadius };
}

/** One Laplacian relaxation pass; endpoints of open roads stay fixed. */
function relaxOnce(points: DraftNode[], closed: boolean): DraftNode[] {
  const n = points.length;
  const out = points.map((point) => ({ ...point }));
  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) continue;
    const prev = points[(i - 1 + n) % n];
    const next = points[(i + 1) % n];
    out[i] = {
      x: points[i].x + ((prev.x + next.x) * 0.5 - points[i].x) * 0.5,
      y: points[i].y + ((prev.y + next.y) * 0.5 - points[i].y) * 0.5,
      z: points[i].z + ((prev.z + next.z) * 0.5 - points[i].z) * 0.5,
    };
  }
  return out;
}

export function smoothRoadCenterline(road: RoadDefinition, iterations = 2): RoadDefinition {
  // Tunnel geometry is referenced by node index from camera, contacts and HUD.
  if (road.isTunnel || road.nodes.length < 3) return road;
  const closed = !!road.closed;
  const segCount = closed ? road.nodes.length : road.nodes.length - 1;
  let points: DraftNode[] = road.nodes.map((node) => ({ x: node.x, y: node.y, z: node.z }));
  let flags: boolean[] = new Array(segCount).fill(false);
  if (road.isBridge) {
    flags.fill(true);
  } else if (road.bridgeFrom) {
    for (const i of road.bridgeFrom) {
      if (i >= 0 && i < segCount) flags[i] = true;
    }
  }

  for (let pass = 0; pass < iterations; pass++) {
    const out = smoothOnce(points, closed, flags);
    points = out.points;
    flags = out.segmentFlags;
  }

  // Mountain/rural roads carry the tightest switchbacks after compression.
  // Relax only the interior until the ribbon can no longer fold, with a hard
  // displacement budget so the alignment stays close to the reviewed layout.
  if (road.kind === 'mountain' || road.kind === 'rural') {
    const clearance = road.width * 0.5 + 1.7;
    const before = tightTurns(points, closed, clearance);
    if (before.count > 0) {
      const start = points;
      let current = points;
      let best = points;
      let bestDanger = before.count;
      const cap = road.kind === 'mountain' ? 10 : 6;
      let stale = 0;
      for (let pass = 1; pass <= 30; pass++) {
        current = relaxOnce(current, closed);
        const danger = tightTurns(current, closed, clearance).count;
        if (danger < bestDanger) {
          best = current;
          bestDanger = danger;
          stale = 0;
        } else {
          stale++;
        }
        let displacement = 0;
        for (let i = 0; i < current.length; i++) {
          displacement = Math.max(
            displacement,
            Math.hypot(current[i].x - start[i].x, current[i].z - start[i].z),
          );
        }
        if (displacement > cap) break;
        if (bestDanger === 0 || stale > 7) break;
      }
      if (bestDanger < before.count) points = best;
    }
  }

  const anyBridge = flags.some(Boolean);
  const allBridge = anyBridge && flags.every(Boolean);
  const nodes: RoadNode[] = points.map((node) => ({
    x: Math.round(node.x * 1000) / 1000,
    y: Math.round(node.y * 1000) / 1000,
    z: Math.round(node.z * 1000) / 1000,
  }));
  const result: RoadDefinition = { ...road, nodes };
  delete result.bridgeFrom;
  delete result.isBridge;
  if (anyBridge) {
    if (allBridge) result.isBridge = true;
    else result.bridgeFrom = flags.map((flag, i) => (flag ? i : -1)).filter((i) => i >= 0);
  }
  return result;
}

export function smoothRoads(roads: RoadDefinition[], iterations = 2): RoadDefinition[] {
  return roads.map((road) => smoothRoadCenterline(road, iterations));
}
