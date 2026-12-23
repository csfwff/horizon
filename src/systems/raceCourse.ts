import { ROADS } from '../data/worldConfig';
import type { RaceEventDef } from '../types/game';
import { getRampElevation, sampleDrivingSurface } from '../world/terrain';

type Point = { x: number; z: number };
type Node = Point & { y: number };
const length = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
const mix = (a: Node, b: Node, t: number): Node => ({
  x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y), z: a.z + t * (b.z - a.z),
});
const road = (id: string) => ROADS.find(r => r.id === id)!.nodes;
const flat = (x: number, z: number) => ({ x, z, y: 0.2 });

// Keep the vertical layer of every road. At grade-separated crossings two
// valid surfaces can have the same x/z and be more than ten metres apart.
function itinerary(event: RaceEventDef): Node[] {
  const start = flat(event.start.x, event.start.z);
  const end = event.checkpoints[event.checkpoints.length - 1];
  const finish = flat(end.x, end.z);
  const twin = road('shuanglong_bridge').slice().reverse();
  switch (event.id) {
    case 'railway_dash': return [start, finish];
    case 'shuanglong_run': return [start, ...twin, finish];
    case 'danxia_sprint': return road('southwest_offroad').slice().reverse();
    case 'shanhe_circuit': {
      const city = road('city_ring');
      return [
        { ...start, y: 1.67 }, ...road('red_bridge').slice(1), ...road('mountain_climb'),
        ...road('dragon_tunnel').slice(1), ...city.slice(2, 7).reverse(),
        flat(68, 155), ...twin, flat(68, -105), ...road('railway_drag').slice(-2).reverse(), finish,
      ];
    }
  }
}

export class RaceCourse {
  readonly points: Node[] = [];
  readonly distances: number[] = [];
  readonly bends: { at: number; limit: number }[] = [];
  readonly gates: number[] = [];
  readonly total: number;

  constructor(readonly event: RaceEventDef) {
    const nodes = itinerary(event);
    const add = (node: Node) => {
      const i = this.points.length;
      const distance = i ? this.distances[i - 1] + length(node, this.points[i - 1]) : 0;
      if (i && distance - this.distances[i - 1] < 0.001) return;
      this.points.push(node);
      this.distances.push(distance);
    };
    add(nodes[0]);
    for (let i = 1; i < nodes.length - 1; i++) {
      const a = nodes[i - 1], b = nodes[i], c = nodes[i + 1];
      const incoming = length(a, b), outgoing = length(b, c);
      const dot = ((b.x - a.x) * (c.x - b.x) + (b.z - a.z) * (c.z - b.z)) / (incoming * outgoing);
      if (dot > 0.995) { add(b); continue; }
      const cut = Math.min(7, incoming * 0.35, outgoing * 0.35);
      const entry = mix(b, a, cut / incoming), exit = mix(b, c, cut / outgoing);
      for (let j = 0; j <= 12; j++) {
        const t = j / 12;
        add(mix(mix(entry, b, t), mix(b, exit, t), t));
        if (j === 6) this.bends.push({
          at: this.distances[this.distances.length - 1],
          limit: Math.min(36, 10 / Math.sqrt(1 - dot)),
        });
      }
    }
    add(nodes[nodes.length - 1]);
    this.total = this.distances[this.distances.length - 1];
    for (const gate of event.checkpoints) {
      this.gates.push(this.project(gate, this.gates[this.gates.length - 1] ?? 0, this.total));
    }
  }

  private segment(distance: number): number {
    let lo = 0, hi = this.points.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.distances[mid] <= distance) lo = mid;
      else hi = mid;
    }
    return lo;
  }

  at(distance: number): Node {
    const d = Math.min(this.total, Math.max(0, distance));
    const i = this.segment(d);
    return mix(this.points[i], this.points[i + 1], (d - this.distances[i]) / (this.distances[i + 1] - this.distances[i]));
  }

  private project(p: Point, from: number, to: number): number {
    let nearest = Infinity, best = from;
    for (let i = this.segment(from); i < this.points.length - 1 && this.distances[i] <= to; i++) {
      const a = this.points[i], b = this.points[i + 1];
      const span = this.distances[i + 1] - this.distances[i];
      const along = ((p.x - a.x) * (b.x - a.x) + (p.z - a.z) * (b.z - a.z)) / span;
      const d = Math.max(from, Math.min(to, this.distances[i] + Math.max(0, Math.min(span, along))));
      const error = length(p, mix(a, b, (d - this.distances[i]) / span));
      if (error < nearest) { nearest = error; best = d; }
    }
    return best;
  }

  progress(p: Point, nextGate: number): number {
    return this.project(p, this.gates[nextGate - 1] ?? 0, this.gates[nextGate] ?? this.total);
  }

  pose(d: number, offset = 0) {
    const point = this.at(d), before = this.at(d - 2), after = this.at(d + 2);
    const heading = Math.atan2(after.x - before.x, after.z - before.z);
    const x = point.x + Math.cos(heading) * offset, z = point.z - Math.sin(heading) * offset;
    const ground = sampleDrivingSurface(x, z, point.y, false, false);
    const ramp = getRampElevation(x, z);
    // Trust the authored deck when the adjacent hairpin is closer in plan.
    const deviation = ground.groundY - point.y - 0.05;
    const weight = Math.max(0, Math.min(1, (0.45 - Math.abs(deviation)) / 0.3));
    const y = ramp.onRamp ? ramp.y :
      point.y + 0.05 + deviation * weight;
    return { x, z, y, heading, pitch: -Math.atan2(after.y - before.y, length(before, after)),
      tunnel: ground.inTunnel, ramp: ramp.onRamp };
  }
}

export const GRID = [
  { lane: -1, pace: 1.31, acceleration: 33, lead: 18 },
  { lane: 1, pace: 1.18, acceleration: 30, lead: 10 },
  { lane: -1, pace: 1.05, acceleration: 27, lead: 2 },
];

export class Competitor {
  distance: number;
  velocity = 0;
  offset: number;
  finishTime = 0;
  elapsed = 0;
  braking = false;
  pose: ReturnType<RaceCourse['pose']>;
  private side: number;
  private climb = 0;
  private jumping = false;

  constructor(readonly course: RaceCourse, readonly grid: typeof GRID[number]) {
    this.distance = grid.lead;
    this.side = grid.lane;
    this.offset = this.side * 2.55;
    this.pose = course.pose(this.distance, this.offset);
  }

  advance(dt: number, winter: boolean, player?: Point, ahead?: Competitor) {
    if (this.finishTime) return;
    const grip = winter ? 0.86 : 1;
    const { course, grid } = this;
    let target = course.event.rivalPace * grid.pace * grip;
    let lateral = 2.55;
    for (const bend of course.bends) {
      const delta = bend.at - this.distance;
      if (delta < -15) continue;
      if (delta > 125) break;
      lateral = Math.min(lateral, Math.max(0, (Math.abs(delta) - 6) / 8));
      if (delta > -5) {
        // Brake early enough to meet the corner speed at entry.
        target = Math.min(target, Math.sqrt((bend.limit * grip) ** 2 + 32 * Math.max(0, delta - 5)));
      }
    }
    if (player) {
      const center = course.at(this.distance);
      const dx = player.x - center.x, dz = player.z - center.z;
      const side = dx * Math.cos(this.pose.heading) - dz * Math.sin(this.pose.heading);
      if (Math.hypot(dx, dz) < 24 && Math.abs(side) > 0.65 && Math.abs(side) < 5) {
        this.side = -Math.sign(side);
      }
    }
    this.offset += Math.max(-6 * dt, Math.min(6 * dt, lateral * this.side - this.offset));
    const previous = this.velocity;
    const acceleration = grid.acceleration * grip;
    this.velocity += Math.min(acceleration * dt, Math.max(-22 * dt, target - this.velocity));
    const gap = ahead && !ahead.finishTime ? ahead.distance - this.distance : Infinity;
    const moved = Math.max(0, Math.min(this.velocity * dt, gap - 7));
    this.velocity = moved / dt;
    this.braking = this.velocity < previous - 0.01;
    this.distance += moved;
    this.elapsed += dt;
    const pose = course.pose(this.distance, this.offset);
    // Carry the take-off velocity across a drop instead of snapping to the dirt.
    if (this.pose.ramp && !pose.ramp) this.jumping = true;
    if (this.jumping && pose.y < this.pose.y + (this.climb - 24.5 * dt) * dt) {
      this.climb -= 24.5 * dt;
      pose.y = this.pose.y + this.climb * dt;
      pose.pitch = Math.max(-0.4, Math.min(0.4, -this.climb * 0.026));
    } else {
      this.jumping = false;
      this.climb = Math.min(14, (pose.y - this.pose.y) / dt);
      if (pose.ramp) pose.pitch = -Math.atan2(this.climb, this.velocity);
    }
    this.pose = pose;
    const finish = course.event.checkpoints[course.event.checkpoints.length - 1];
    if (length(pose, finish) < finish.width * 0.72 || this.distance >= course.total) this.finishTime = this.elapsed;
  }
}



