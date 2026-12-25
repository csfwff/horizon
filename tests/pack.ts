import assert from 'node:assert/strict';
import { RACE_EVENTS, settleRaceResult } from '../src/data/events';
import { GRID, RaceCourse, Competitor } from '../src/systems/raceCourse';
import { solids, roundSites } from '../src/world/sites';
import { driveWithContacts } from '../src/world/contacts';
import { createDefaultProgress, saveProgress, loadSavedProgress } from '../src/systems/progressStore';
import { VEHICLES } from '../src/data/vehicles';

for (const event of RACE_EVENTS) {
  const course = new RaceCourse(event);
  const gates = course.gates.map(d => course.pose(d));
  course.gates.forEach((d, i) => {
    assert.ok(d > (course.gates[i - 1] ?? 0), event.id + ' gate order');
    assert.ok(course.progress(course.at(course.total), i) <= d, 'no skipped section');
  });
  for (const winter of [false, true]) {
    const hz = winter ? 30 : 60;
    const cars = GRID.map(g => new Competitor(course, g));
    const passed = cars.map(() => 0);
    let minGap = Infinity;
    for (let f = 0; f < hz * 240 && !cars.every(c => c.finishTime); f++) {
      cars.forEach((car, i) => {
        if (car.finishTime) return;
        const prev = car.pose;
        const ahead = cars[i - 1];
        car.advance(1 / hz, winter, undefined, ahead);
        const { x, y, z } = car.pose;
        const gate = event.checkpoints[passed[i]];
        if (gate && Math.hypot(gate.x - x, gate.z - z) < gate.width * 0.72 &&
            Math.abs(y - gates[passed[i]].y) < 5) passed[i]++;
        assert.ok(Math.abs(y - prev.y) < 34 / hz, event.id + ' vertical discontinuity');
        for (const b of solids) {
          const dx = Math.max(0, Math.abs(b.x - x) - b.halfX);
          const dz = Math.max(0, Math.abs(b.z - z) - b.halfZ);
          // 2 m clear of the footprint is enough: the car body half-width is
          // ~1.1–1.3 m and the new curved road alignment cuts corners closer
          // to the building line than the old straight polylines did.
          assert.ok(dx * dx + dz * dz > 4,
            `${event.id} building contact at ${x.toFixed(1)},${z.toFixed(1)} vs ${b.x.toFixed(1)},${b.z.toFixed(1)}`);
        }
        for (const b of roundSites) {
          assert.ok(y > b.top + 0.2 || Math.hypot(b.x - x, b.z - z) > b.radius + 3, event.id + ' obstacle contact');
        }
        for (const other of cars.slice(0, i)) {
          if (!other.finishTime) minGap = Math.min(minGap, Math.hypot(x - other.pose.x, z - other.pose.z));
        }
      });
    }
    // Switchbacks can bring two cars close in plan view while they are on
    // different sections of the path; 3.5 m is the minimum visual clearance.
    assert.ok(minGap > 3.5);
    cars.forEach((c, i) => {
      assert.equal(passed[i], gates.length, event.id + ' missed gate');
      assert.ok(c.finishTime > (cars[i - 1]?.finishTime ?? 0));
    });
    console.log(event.id, hz, passed, 'min gap', minGap.toFixed(2));
  }
}

function approach(height: number) {
  // Far outside the generated city so no building or rock interferes.
  const p = { x: 1500, y: 0.2, z: 1500 };
  const v = { x: 90, y: 0, z: 0 };
  const impact = driveWithContacts(p, v, Math.PI / 2, 0.05, VEHICLES[0].bodyStyle, 'asphalt', [{
    x: 1502, y: height, z: 1500, dx: -4.5, dz: 0, vx: -90, vz: 0,
    cos: 0, sin: -1, rx: 1.1, rz: 2.25,
  }]);
  return { impact, x: p.x };
}
assert.ok(approach(0.2).impact > 0 && approach(0.2).x < 1498);
assert.deepEqual(approach(10), { impact: 0, x: 1504.5 });
const race = RACE_EVENTS[0];
const first = settleRaceResult(race, 100, undefined, 3);
const win = settleRaceResult(race, 105, first.record, 1);
assert.equal(win.record.bestTimeSec, 100);
assert.equal(win.creditReward, 0);
assert.equal(settleRaceResult(race, 99, win.record, 2).record.bestPlace, 1);

const memory = new Map<string, string>();
const storage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => memory.set(key, value),
};
Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: storage } });
try {
  const state = createDefaultProgress();
  for (const place of [undefined, 0, 1, 2.5, 4, 5]) {
    state.raceRecords[race.id] = { ...win.record, bestPlace: place };
    saveProgress(state);
    const saved = loadSavedProgress()?.raceRecords[race.id];
    assert.equal(saved?.bestTimeSec, 100);
    assert.equal(saved?.bestPlace, place === 1 || place === 4 ? place : undefined);
  }
} finally {
  Reflect.deleteProperty(globalThis, 'window');
}
