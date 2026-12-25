import assert from 'node:assert/strict';
import { VEHICLES } from '../src/data/vehicles';
import { driveWithContacts } from '../src/world/contacts';
import {
  clearTreeColliders,
  registerTreeCollider,
  treeColliderCount,
  treeColliderSnapshot,
} from '../src/world/treeColliders';

// Far outside the authored world so no building/pillar interferes.
const TREE_X = 2000;
const TREE_Z = 2000;

function driveThrough(): { impact: number; z: number } {
  const p = { x: TREE_X, y: 0.3, z: TREE_Z + 5 };
  const v = { x: 0, y: 0, z: -70 };
  let impact = 0;
  for (let i = 0; i < 60; i++) {
    impact = Math.max(impact, driveWithContacts(
      p, v, Math.PI, 0.02, VEHICLES[0].bodyStyle, 'asphalt', [],
    ));
  }
  return { impact, z: p.z };
}

clearTreeColliders();
const openRoad = driveThrough();
assert.ok(openRoad.z < TREE_Z - 10, 'control run should drive past the tree spot');
assert.equal(openRoad.impact, 0);

registerTreeCollider(TREE_X, TREE_Z, 0.62, 0.1, 12);
assert.equal(treeColliderCount(), 1);
assert.equal(treeColliderSnapshot(4).length, 1);
const blocked = driveThrough();
assert.ok(blocked.impact > 0, `tree trunk should produce a collision impact ${JSON.stringify(blocked)}`);
// Front bumper half-length is 2.25 m; the collision must stop/bounce the car
// on the approach side of the trunk circle rather than letting it through.
// (A high-speed head-on hit may bounce the un-damped contact test backward.)
assert.ok(blocked.z > TREE_Z + 0.62 + 1.9, `car passed through the tree trunk (${blocked.z})`);

clearTreeColliders();
assert.equal(treeColliderCount(), 0);
const afterClear = driveThrough();
assert.ok(afterClear.z < TREE_Z - 10 && afterClear.impact === 0);

console.log('tree collision', {
  trunkRadius: 0.62,
  controlZ: +openRoad.z.toFixed(2),
  blockedZ: +blocked.z.toFixed(2),
  impact: +blocked.impact.toFixed(2),
});
