import type { Vector3 } from 'three';
import type { VehicleSpec } from '../types/game';
import { ROADS } from '../data/worldConfig';
import { solids, roundSites } from './sites';
import { forEachTreeColliderNear } from './treeColliders';

type Body = Pick<Vector3, 'x' | 'y' | 'z'>;

export interface MovingCar extends Body {
  rx: number; rz: number; cos: number; sin: number;
  dx: number; dz: number; vx: number; vz: number;
}

// Half extents include the mirrors, rear spare, tailpipes and tyres at full lock.
export const vehicleBounds = {
  coupe: { rx: 1.13, rz: 2.25 },
  shooting_brake: { rx: 1.19, rz: 2.43 },
  van: { rx: 1.11, rz: 2.2 },
  offroad: { rx: 1.27, rz: 2.26 },
} satisfies Record<VehicleSpec['bodyStyle'], { rx: number; rz: number }>;

const corridors = ROADS.filter(r => r.isTunnel || r.id === 'red_bridge')
  .map(r => {
    const zs = r.nodes.map(node => node.z);
    return {
      x: r.nodes[1].x,
      z0: Math.min(...zs),
      z1: Math.max(...zs),
      half: r.width / 2,
      tunnel: !!r.isTunnel,
    };
  });

// Preserve the controller's single handling step. Only split translation so a
// fast car cannot cross a wall or a narrow train carriage between contacts.
export function driveWithContacts(p: Body, v: Body, heading: number, dt: number, style: VehicleSpec['bodyStyle'], surface?: string, moving: readonly MovingCar[] = []): number {
  const { rx: halfWidth, rz: halfLength } = vehicleBounds[style];
  const cos = Math.cos(heading), sin = Math.sin(heading);
  let travel = Math.hypot(v.x, v.z) * dt;
  for (const car of moving) travel = Math.max(travel, Math.hypot(v.x * dt - car.dx, v.z * dt - car.dz));
  const steps = Math.max(1, Math.ceil(travel / 0.75));
  const step = dt / steps;
  let impact = 0;
  let otherX = 0, otherZ = 0;
  const push = (nx: number, nz: number, depth: number) => {
    p.x += nx * (depth + 0.001);
    p.z += nz * (depth + 0.001);
    const approach = -(nx * (v.x - otherX) + nz * (v.z - otherZ));
    if (approach <= 0) return;
    impact = Math.max(impact, Math.min(1, approach / 24));
    const impulse = approach * (approach > 4 ? 1.18 : 1);
    v.x += impulse * nx;
    v.z += impulse * nz;
  };

  function resolve(b: Pick<MovingCar, 'rx' | 'rz' | 'cos' | 'sin'>, x: number, z: number) {
    // Separating axes of the two oriented rectangles, in world space.
    const c = Math.abs(cos * b.cos + sin * b.sin);
    const s = Math.abs(sin * b.cos - cos * b.sin);
    const bx = x * b.cos - z * b.sin, bz = x * b.sin + z * b.cos;
    const cx = x * cos - z * sin, cz = x * sin + z * cos;
    const dx = b.rx + halfWidth * c + halfLength * s - Math.abs(bx);
    const dz = b.rz + halfWidth * s + halfLength * c - Math.abs(bz);
    const side = halfWidth + b.rx * c + b.rz * s - Math.abs(cx);
    const end = halfLength + b.rx * s + b.rz * c - Math.abs(cz);
    const depth = Math.min(dx, dz, side, end);
    if (depth <= 0) return;
    if (depth === dx) push(b.cos * (bx < 0 ? -1 : 1), -b.sin * (bx < 0 ? -1 : 1), depth);
    else if (depth === dz) push(b.sin * (bz < 0 ? -1 : 1), b.cos * (bz < 0 ? -1 : 1), depth);
    else if (depth === side) push(cos * (cx < 0 ? -1 : 1), -sin * (cx < 0 ? -1 : 1), depth);
    else push(sin * (cz < 0 ? -1 : 1), cos * (cz < 0 ? -1 : 1), depth);
  }

  for (let i = 0; i < steps; i++) {
    p.x += v.x * step;
    p.z += v.z * step;
    p.y += v.y * step;
    // Sweep both bodies over the same time interval, including head-on passes.
    for (const car of moving) {
      if (Math.abs(p.y - car.y) > 1.8) continue;
      const remaining = 1 - (i + 1) / steps;
      const x = p.x - car.x + car.dx * remaining, z = p.z - car.z + car.dz * remaining;
      if (Math.abs(x) > 6 || Math.abs(z) > 6) continue;
      otherX = car.vx;
      otherZ = car.vz;
      resolve(car, x, z);
      otherX = otherZ = 0;
    }
    // Keep cars on their own level. A street below a bridge has no side rails.
    if (surface === 'bridge' || surface === 'tunnel') {
      for (const lane of corridors) {
        if (lane.tunnel !== (surface === 'tunnel') || p.z < lane.z0 || p.z > lane.z1) continue;
        const offset = p.x - lane.x;
        if (Math.abs(offset) > lane.half + 2) continue;
        const depth = Math.abs(offset) + Math.abs(cos) * halfWidth + Math.abs(sin) * halfLength - lane.half;
        if (depth > 0) push(-Math.sign(offset), 0, depth);
      }
    }
    for (const b of solids) {
      const x = p.x - b.x, z = p.z - b.z;
      if (Math.abs(x) > b.halfX + 3 || Math.abs(z) > b.halfZ + 3 || p.y > b.top) continue;
      resolve(b, x, z);
    }
    const resolveCircle = (cx: number, cz: number, radius: number) => {
      const x = p.x - cx, z = p.z - cz;
      if (Math.abs(x) > radius + 3 || Math.abs(z) > radius + 3) return;
      const side = Math.max(-halfWidth, Math.min(halfWidth, x * cos - z * sin));
      const end = Math.max(-halfLength, Math.min(halfLength, x * sin + z * cos));
      const dx = x - side * cos - end * sin, dz = z + side * sin - end * cos;
      const distance = Math.hypot(dx, dz);
      if (distance >= radius) return;
      if (distance < 0.0001) {
        // Dead-centre front/rear hits have no lateral component in (dx,dz);
        // fall back to the centre-to-centre direction so the car is pushed
        // straight back instead of being ejected sideways or slipping through.
        const cdx = p.x - cx, cdz = p.z - cz;
        const centreDistance = Math.hypot(cdx, cdz);
        if (centreDistance > 0.0001) push(cdx / centreDistance, cdz / centreDistance, radius + 0.02);
        else push(0, 1, radius + 0.02);
      } else {
        push(dx / distance, dz / distance, radius - distance);
      }
    };
    for (const b of roundSites) {
      if (p.y > b.top) continue;
      resolveCircle(b.x, b.z, b.radius);
    }
    // Trees and large shrubs. The sparse index means only trunks in the
    // neighbouring cells are tested, regardless of total forest size.
    forEachTreeColliderNear(p.x, p.z, 7.2, (b) => {
      if (p.y > b.top + 0.3 || p.y < b.baseY - 6) return;
      resolveCircle(b.x, b.z, b.radius);
    });
  }
  return impact;
}
