import * as THREE from 'three';
import { vehicleBounds, type MovingCar } from '../world/contacts';
import { VEHICLES } from '../data/vehicles';
import type { RaceEventDef } from '../types/game';
import { Competitor, GRID, RaceCourse } from '../systems/raceCourse';
import { buildCarVisual } from './carMesh';

type Location = { x: number; z: number };

const rivals = [VEHICLES[1], VEHICLES[3], VEHICLES[0]];
export class RacePack {
  private readonly rigs = [0xd93829, 0xf5b432, 0x269b9a].map((color, i) =>
    buildCarVisual({ ...rivals[i], primaryColor: color, accentColor: 0xffedce }));
  readonly contacts: MovingCar[] = [];
  gates: { x: number; y: number; z: number; heading: number; width: number }[] = [];
  private drivers: Competitor[] = [];
  private course?: RaceCourse;
  private readonly guide: THREE.InstancedMesh;
  private readonly marker = new THREE.Object3D();
  private lastMarker = -1;

  constructor(scene: THREE.Scene) {
    for (const rig of this.rigs) {
      // The pack uses emissive headlights without adding six shadow lights.
      rig.headlightLeft.removeFromParent();
      rig.headlightRight.removeFromParent();
      scene.add(rig.root);
    }
    const arrow = new THREE.BufferGeometry();
    arrow.setAttribute('position', new THREE.Float32BufferAttribute([
      -0.85,0,-0.38, 0,0,0.44, 0.85,0,-0.38, 0.85,0,-0.05, 0,0,0.8, -0.85,0,-0.05,
    ], 3));
    arrow.setIndex([0,1,5, 5,1,4, 1,2,3, 1,3,4]);
    this.guide = new THREE.InstancedMesh(arrow, new THREE.MeshBasicMaterial({
      side: THREE.DoubleSide, transparent: true, opacity: 0.78, depthWrite: false,
    }), 12);
    this.guide.frustumCulled = false;
    scene.add(this.guide);
    this.stop();
  }

  start(event: RaceEventDef) {
    const course = this.course = new RaceCourse(event);
    this.gates = course.event.checkpoints.map((gate, i) => {
      const { heading, y } = course.pose(course.gates[i]);
      return { ...gate, heading, y };
    });
    this.drivers = GRID.map(g => new Competitor(course, g));
    this.guide.visible = true;
    this.lastMarker = -1;
    this.render(0);
    this.guidePlayer(0);
    return course.at(0).y;
  }

  stop() {
    for (const rig of this.rigs) rig.root.visible = false;
    this.guide.visible = false;
    this.contacts.length = 0;
    this.drivers = [];
    this.course = undefined;
  }

  update(dt: number, winter: boolean, player: Location) {
    if (dt <= 0) return;
    this.contacts.length = 0;
    this.drivers.forEach((d, i) => {
      if (d.finishTime) return;
      const before = d.pose;
      d.advance(dt, winter, player, this.drivers[i - 1]);
      const { x, y, z, heading } = d.pose;
      const dx = x - before.x, dz = z - before.z;
      this.contacts.push({ x, y, z, dx, dz, vx: dx / dt, vz: dz / dt,
        cos: Math.cos(heading), sin: Math.sin(heading), ...vehicleBounds[rivals[i].bodyStyle] });
    });
    this.render(dt);
  }

  private render(dt: number) {
    this.drivers.forEach((driver, i) => {
      const car = this.rigs[i];
      const { x, y, z, pitch, heading, tunnel } = driver.pose;
      car.root.visible = !driver.finishTime;
      car.root.position.set(x, y, z);
      car.root.rotation.set(pitch, heading, 0, 'YXZ');
      car.brakeLightMat.emissiveIntensity = driver.braking ? 2.5 : 0.42;
      car.headlightMat.emissiveIntensity = tunnel ? 2 : 0.55;
      const spin = driver.velocity * dt * 2.5;
      car.wheelSpinFL.rotation.x += spin;
      car.wheelSpinFR.rotation.x += spin;
      car.wheelSpinRL.rotation.x += spin;
      car.wheelSpinRR.rotation.x += spin;
    });
  }

  private guidePlayer(distance: number) {
    const course = this.course!;
    const start = Math.floor(distance / 8) * 8;
    if (this.lastMarker === start) return;
    this.lastMarker = start;
    this.guide.count = 0;
    for (let d = start + 8; d < course.total && d <= start + 96; d += 8) {
      const p = course.pose(d);
      const nearBend = course.bends.some(b => b.at >= d && b.at < d + 28 && b.limit < 24);
      this.marker.position.set(p.x, p.y + 0.09, p.z);
      this.marker.rotation.set(p.pitch, p.heading, 0, 'YXZ');
      this.marker.updateMatrix();
      const i = this.guide.count++;
      this.guide.setMatrixAt(i, this.marker.matrix);
      this.guide.setColorAt(i, new THREE.Color(nearBend ? 0xff9935 : 0xffefae));
    }
    this.guide.instanceMatrix.needsUpdate = true;
    if (this.guide.instanceColor) this.guide.instanceColor.needsUpdate = true;
  }

  standing(player: Location, nextGate: number) {
    if (!this.course || !this.drivers.length) return null;
    const distance = this.course.progress(player, nextGate);
    this.guidePlayer(distance);
    const ahead = this.drivers.filter(d => d.finishTime || d.distance > distance);
    const closest = ahead.length ? ahead[ahead.length - 1] : this.drivers[0];
    const gap = Math.round(Math.abs(closest.distance - distance));
    return { place: ahead.length + 1, count: this.drivers.length + 1,
      gap: closest.finishTime ? '前车已冲线' : (ahead.length ? '落后' : '领先') + gap + 'm' };
  }

  get result() {
    return 1 + this.drivers.filter(d => d.finishTime).length;
  }
}
