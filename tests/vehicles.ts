import assert from 'node:assert/strict';
import * as THREE from 'three';
import { vehicleBounds } from '../src/world/contacts';
import { VEHICLES } from '../src/data/vehicles';
import { buildCarVisual } from '../src/vehicles/carMesh';

// Node 测试环境没有 DOM：车底接触阴影只调用 2D canvas 绘制接口，补最小桩。
if (typeof (globalThis as { document?: unknown }).document === 'undefined') {
  (globalThis as { document?: unknown }).document = {
    createElement: () => ({
      width: 0,
      height: 0,
      getContext: () => ({
        fillStyle: '',
        createRadialGradient: () => ({ addColorStop: () => undefined }),
        fillRect: () => undefined,
      }),
    }),
  };
}

for (const spec of VEHICLES) {
  const rig = buildCarVisual(spec);
  assert.equal(rig.cockpitGroup.visible, false);
  assert.equal(rig.cockpitOccluders.length, 7);
  const car = new THREE.Box3();
  let triangles = 0;
  rig.root.updateMatrixWorld();
  rig.root.traverseVisible(mesh => {
    if (!(mesh instanceof THREE.Mesh) || mesh.name === 'contactShadow') return;
    const geometry = mesh.geometry;
    assert.ok(rig.cockpitOccluders.includes(mesh));
    assert.ok(geometry.attributes.position.array.every(Number.isFinite));
    assert.ok(geometry.attributes.normal.array.every(Number.isFinite));
    assert.equal(geometry.attributes.color.count, geometry.attributes.position.count);
    car.expandByObject(mesh, true);
    triangles += geometry.attributes.position.count / 3;
  });
  const { rx: width, rz: length } = vehicleBounds[spec.bodyStyle];
  assert.ok(car.min.x >= -width && car.max.x <= width, spec.id + ' width');
  assert.ok(car.min.z >= -length && car.max.z <= length, spec.id + ' length');
  assert.ok(Math.abs(car.min.y) < .001, spec.id + ' tyre contact');
  const radius = spec.bodyStyle === 'offroad' ? .46 : .36;
  const sample = new THREE.Vector3();
  for (const angle of [-.3264, 0, .3264]) {
    rig.wheelSteerFL.rotation.y = rig.wheelSteerFR.rotation.y = angle;
    rig.root.updateMatrixWorld();
    for (const wheel of [rig.wheelSpinFL, rig.wheelSpinFR]) {
      const positions = (wheel.children[0] as THREE.Mesh).geometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        sample.fromBufferAttribute(positions, i).applyMatrix4(wheel.matrixWorld);
        assert.ok(Math.abs(sample.x) < width, spec.id + ' tyre at steering lock');
        assert.ok(Math.abs(sample.x) > .575, spec.id + ' floor clearance');
        const distance = Math.hypot(sample.z - spec.wheelbase / 2, sample.y - radius);
        assert.ok(distance < (radius + .055) * Math.cos(Math.PI / 24), spec.id + ' arch clearance');
      }
    }
  }
  console.log(spec.id, triangles, 'exterior triangles');
}
