import { buildShell, wheelMesh } from './shell';
import * as THREE from 'three';
import type { VehicleSpec } from '../types/game';

export interface CarVisualRig {
  root: THREE.Group;
  chassis: THREE.Group;
  wheelSteerFL: THREE.Group;
  wheelSteerFR: THREE.Group;
  wheelSpinFL: THREE.Group;
  wheelSpinFR: THREE.Group;
  wheelSpinRL: THREE.Group;
  wheelSpinRR: THREE.Group;
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightLeft: THREE.SpotLight;
  headlightRight: THREE.SpotLight;
  headlightMat: THREE.MeshStandardMaterial;
  boostFlames: THREE.Mesh[];
  /** Driver-eye anchor and look target for the cockpit view. */
  cockpitEye: THREE.Object3D;
  cockpitLook: THREE.Object3D;
  /** Rotated by the physics controller with the steering input. */
  cockpitSteeringWheel: THREE.Object3D;
  /** The dashboard / interior shell; only shown in the cockpit camera. */
  cockpitGroup: THREE.Group;
  /** Body panels that would block an interior camera and are hidden in cockpit view. */
  cockpitOccluders: THREE.Mesh[];
}

interface CockpitFrame {
  eyeX: number;
  eyeY: number;
  eyeZ: number;
  lookDrop: number;
  wheelX: number;
  wheelY: number;
  wheelZ: number;
  wheelRadius: number;
  dashY: number;
  dashZ: number;
  headerY: number;
  headerZ: number;
  pillarX: number;
  pillarY: number;
}

function getCockpitFrame(spec: VehicleSpec): CockpitFrame {
  switch (spec.bodyStyle) {
    case 'shooting_brake':
      return {
        eyeX: -0.14,
        eyeY: 1.23,
        eyeZ: -0.1,
        lookDrop: 0.095,
        wheelX: -0.36,
        wheelY: 0.96,
        wheelZ: 0.8,
        wheelRadius: 0.175,
        dashY: 0.91,
        dashZ: 0.91,
        headerY: 1.33,
        headerZ: 0.86,
        pillarX: 0.83,
        pillarY: 1.12,
      };
    case 'van':
      return {
        eyeX: -0.16,
        eyeY: 1.3,
        eyeZ: -0.16,
        lookDrop: 0.08,
        wheelX: -0.33,
        wheelY: 1.04,
        wheelZ: 0.68,
        wheelRadius: 0.19,
        dashY: 0.97,
        dashZ: 0.84,
        headerY: 1.33,
        headerZ: 0.82,
        pillarX: 0.8,
        pillarY: 1.17,
      };
    case 'offroad':
      return {
        eyeX: -0.16,
        eyeY: 1.64,
        eyeZ: -0.12,
        lookDrop: 0.09,
        wheelX: -0.36,
        wheelY: 1.38,
        wheelZ: 0.66,
        wheelRadius: 0.19,
        dashY: 1.31,
        dashZ: 0.82,
        headerY: 1.79,
        headerZ: 0.86,
        pillarX: 0.81,
        pillarY: 1.58,
      };
    default:
      return {
        eyeX: -0.14,
        eyeY: 1.25,
        eyeZ: -0.1,
        lookDrop: 0.095,
        wheelX: -0.34,
        wheelY: 0.95,
        wheelZ: 0.64,
        wheelRadius: 0.17,
        dashY: 0.9,
        dashZ: 0.74,
        headerY: 1.33,
        headerZ: 0.72,
        pillarX: 0.78,
        pillarY: 1.13,
      };
  }
}

function buildCockpit(spec: VehicleSpec): {
  group: THREE.Group;
  eye: THREE.Object3D;
  look: THREE.Object3D;
  steeringWheel: THREE.Object3D;
} {
  const f = getCockpitFrame(spec);
  const group = new THREE.Group();

  const dashMat = new THREE.MeshStandardMaterial({
    color: 0x2b3239,
    roughness: 0.8,
    metalness: 0.15,
    emissive: 0x070b10,
    emissiveIntensity: 0.45,
  });
  const doorMat = new THREE.MeshStandardMaterial({ color: 0x232a31, roughness: 0.9, metalness: 0.08 });
  const hoodMat = new THREE.MeshStandardMaterial({
    color: spec.secondaryColor,
    roughness: 0.9,
    metalness: 0,
  });
  const hoodStripeMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    roughness: 0.42,
    metalness: 0.2,
    emissive: spec.accentColor,
    emissiveIntensity: 0.12,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    emissive: spec.accentColor,
    emissiveIntensity: 0.35,
    roughness: 0.4,
    metalness: 0.3,
  });
  const gaugeMat = new THREE.MeshStandardMaterial({
    color: 0x0b1c21,
    emissive: spec.isElectric ? 0x2fd9d1 : 0x7fa9b4,
    emissiveIntensity: 0.42,
    roughness: 0.3,
    metalness: 0.3,
  });
  const dialFaceMat = new THREE.MeshStandardMaterial({
    color: 0x080e13,
    roughness: 0.55,
    metalness: 0.3,
  });
  const dialGlowMat = new THREE.MeshStandardMaterial({
    color: 0x352315,
    emissive: spec.isElectric ? 0x54f2e4 : 0xffb45c,
    emissiveIntensity: 0.95,
    roughness: 0.35,
    metalness: 0.1,
  });

  // 仪表台与中央扶手
  const dashboard = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.16, 0.5), dashMat);
  dashboard.position.set(0, f.dashY, f.dashZ);
  dashboard.castShadow = false;
  group.add(dashboard);

  const lowerConsole = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.42, 0.46), dashMat);
  lowerConsole.position.set(0, f.dashY - 0.28, f.dashZ + 0.03);
  group.add(lowerConsole);

  const trim = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.025, 0.03), trimMat);
  trim.position.set(0, f.dashY + 0.08, f.dashZ - 0.25);
  group.add(trim);

  // 中控屏：小面积冷光，让深色仪表台有层次
  const centerScreen = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.046, 0.014), gaugeMat);
  centerScreen.position.set(0.18, f.dashY + 0.135, f.dashZ - 0.2);
  group.add(centerScreen);

  // 驾驶侧双圆仪表：暗色表盘 + 一圈微光 + 指针，比整块发光面板更像车
  const bezelMat = new THREE.MeshStandardMaterial({ color: 0x0b1014, roughness: 0.45, metalness: 0.55 });
  const gaugeHood = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.055, 0.2), dashMat);
  gaugeHood.position.set(f.wheelX, f.dashY + 0.205, f.dashZ - 0.08);
  group.add(gaugeHood);
  for (let gi = 0; gi < 2; gi++) {
    const gx = gi === 0 ? -0.063 : 0.063;
    const dial = new THREE.Group();
    dial.position.set(f.wheelX + gx, f.dashY + 0.155, f.dashZ - 0.22);
    const face = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 20), dialFaceMat);
    face.rotation.x = Math.PI / 2;
    dial.add(face);
    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.053, 0.007, 8, 22), bezelMat);
    bezel.position.z = 0.008;
    dial.add(bezel);
    const rimGlow = new THREE.Mesh(new THREE.TorusGeometry(0.043, 0.0025, 6, 24), dialGlowMat);
    rimGlow.position.z = 0.01;
    dial.add(rimGlow);
    const needlePivot = new THREE.Group();
    needlePivot.rotation.z = gi === 0 ? 1.05 : -0.85;
    const needle = new THREE.Mesh(new THREE.BoxGeometry(0.005, 0.038, 0.004), dialGlowMat);
    needle.position.y = 0.017;
    needle.position.z = 0.012;
    needlePivot.add(needle);
    dial.add(needlePivot);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.012, 10), bezelMat);
    hub.rotation.x = Math.PI / 2;
    hub.position.z = 0.014;
    dial.add(hub);
    group.add(dial);
  }

  // 方向盘（绕本地 Z 轴随转向旋转）
  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(f.wheelX, f.wheelY, f.wheelZ);
  steeringWheel.rotation.x = -0.22;
  group.add(steeringWheel);

  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x0d1114, roughness: 0.62, metalness: 0.15 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(f.wheelRadius, 0.03, 10, 30), wheelMat);
  steeringWheel.add(rim);

  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.08, 14), dashMat);
  hub.rotation.x = Math.PI / 2;
  steeringWheel.add(hub);

  const spokeH = new THREE.Mesh(
    new THREE.BoxGeometry(f.wheelRadius * 1.72, 0.035, 0.04),
    dashMat,
  );
  steeringWheel.add(spokeH);
  const spokeV = new THREE.Mesh(
    new THREE.BoxGeometry(0.035, f.wheelRadius, 0.04),
    dashMat,
  );
  spokeV.position.y = -f.wheelRadius * 0.38;
  steeringWheel.add(spokeV);
  const accentTick = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.08, 0.02), trimMat);
  accentTick.position.y = f.wheelRadius;
  steeringWheel.add(accentTick);

  // A 柱与上沿：给第一人称一个真实的车窗框
  for (const sx of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.58, 0.06), dashMat);
    pillar.position.set(sx * f.pillarX * 0.98, f.pillarY + 0.18, f.headerZ - 0.02);
    pillar.rotation.z = sx * 0.16;
    group.add(pillar);
  }
  const header = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.035, 0.09), dashMat);
  header.position.set(0, f.headerY + 0.29, f.headerZ - 0.02);
  group.add(header);

  // 前舱盖：外部车壳隐藏后由它在座舱视角里接住引擎盖的视线
  const hoodLength = 1.0;
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.075, hoodLength), hoodMat);
  hood.position.set(0, f.dashY + 0.02, f.dashZ + 0.25 + hoodLength / 2);
  hood.castShadow = false;
  group.add(hood);
  const hoodStripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.012, hoodLength * 0.92), hoodStripeMat);
  hoodStripe.position.set(0, f.dashY + 0.06, f.dashZ + 0.25 + hoodLength / 2);
  hoodStripe.castShadow = false;
  group.add(hoodStripe);

  // 两侧门板：把座舱下缘收成一条完整的暗色边界
  for (const sx of [-1, 1]) {
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.42, 1.86), doorMat);
    door.position.set(sx * (spec.trackWidth * 0.5 - 0.06), f.dashY + 0.09, f.eyeZ + 0.42);
    door.castShadow = false;
    group.add(door);
  }

  // 一点很弱的舱内灯光，避免仪表台在树荫下变成纯黑剪影
  const cabinLight = new THREE.PointLight(0xffedda, 2.2, 4.4, 2);
  cabinLight.position.set(0, f.eyeY + 0.24, f.eyeZ + 0.18);
  group.add(cabinLight);

  const eye = new THREE.Object3D();
  eye.position.set(f.eyeX, f.eyeY, f.eyeZ);
  eye.name = 'cockpitEye';
  const look = new THREE.Object3D();
  look.position.set(f.eyeX, f.eyeY - f.lookDrop, 12);
  look.name = 'cockpitLook';

  return { group, eye, look, steeringWheel };
}

export function buildCarVisual(spec: VehicleSpec): CarVisualRig {
  const root = new THREE.Group();
  const chassis = new THREE.Group();
  root.add(chassis);

  // 车底接触阴影盘：径向渐变的假 AO，兜住车底与背光面的死黑。
  // 只有一个 DirectionalLight 投影时，底盘下方会变成纯黑剪影；
  // 这张贴图把阴影边缘软化成椭圆光晕，任何季节/时段都不穿帮。
  const blobCanvas = document.createElement('canvas');
  blobCanvas.width = 128;
  blobCanvas.height = 128;
  const blobCtx = blobCanvas.getContext('2d') as CanvasRenderingContext2D;
  const blobGrad = blobCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
  blobGrad.addColorStop(0, 'rgba(10, 14, 16, 0.42)');
  blobGrad.addColorStop(0.55, 'rgba(10, 14, 16, 0.22)');
  blobGrad.addColorStop(1, 'rgba(10, 14, 16, 0)');
  blobCtx.fillStyle = blobGrad;
  blobCtx.fillRect(0, 0, 128, 128);
  const blobTexture = new THREE.CanvasTexture(blobCanvas);
  blobTexture.colorSpace = THREE.SRGBColorSpace;
  const contactShadow = new THREE.Mesh(
    // PlaneGeometry 宽沿 X（左右轨距）、高沿 Y，rotateX(-90°) 后高轴即对齐车前后向。
    new THREE.PlaneGeometry(spec.trackWidth + 1.7, spec.wheelbase + 2.6),
    new THREE.MeshBasicMaterial({
      map: blobTexture,
      transparent: true,
      depthWrite: false,
      opacity: 0.85,
    }),
  );
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.03;
  contactShadow.renderOrder = 1;
  contactShadow.name = 'contactShadow';
  root.add(contactShadow);

  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    emissive: 0xfff6d8,
    emissiveIntensity: 0.9,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xff2a2a,
    emissive: 0xff1111,
    emissiveIntensity: 0.45,
  });
  const cockpitOccluders: THREE.Mesh[] = [];

  const { frontZ, rearZ, lightY } = buildShell(spec, chassis, headlightMat, brakeLightMat);

  const headlightLeft = new THREE.SpotLight(0xfff3d2, 0, 95, Math.PI / 5.2, 0.55, 1.25);
  headlightLeft.position.set(-0.65, lightY + 0.1, frontZ);
  const targetL = new THREE.Object3D();
  targetL.position.set(-0.65, 0, frontZ + 22);
  chassis.add(headlightLeft, targetL);
  headlightLeft.target = targetL;

  const headlightRight = new THREE.SpotLight(0xfff3d2, 0, 95, Math.PI / 5.2, 0.55, 1.25);
  headlightRight.position.set(0.65, lightY + 0.1, frontZ);
  const targetR = new THREE.Object3D();
  targetR.position.set(0.65, 0, frontZ + 22);
  chassis.add(headlightRight, targetR);
  headlightRight.target = targetR;

  // 氮气加速尾焰
  const boostFlames: THREE.Mesh[] = [];
  const flameGeo = new THREE.ConeGeometry(0.14, 0.9, 8);
  flameGeo.rotateX(-Math.PI / 2);
  const flameMat = new THREE.MeshBasicMaterial({
    color: spec.isElectric ? 0x00f0ff : 0xff7722,
    transparent: true,
    opacity: 0.9,
  });
  for (const fx of [-0.45, 0.45]) {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(fx, 0.36, rearZ - 0.38);
    flame.visible = false;
    chassis.add(flame);
    boostFlames.push(flame);
  }

  // 4 个独立转向/旋转车轮
  const wheelRadius = spec.bodyStyle === 'offroad' ? 0.46 : 0.36;
  const wheelWidth = spec.bodyStyle === 'offroad' ? 0.3 : 0.24;
  const halfTrack = spec.trackWidth * 0.5;
  const halfBase = spec.wheelbase * 0.5;

  const wheel = wheelMesh(wheelRadius, wheelWidth, spec.accentColor);
  const createWheel = () => new THREE.Group().add(wheel.clone());
  const wheelSteerFL = new THREE.Group();
  wheelSteerFL.position.set(halfTrack, wheelRadius, halfBase);
  const wheelSpinFL = createWheel();
  wheelSteerFL.add(wheelSpinFL);
  root.add(wheelSteerFL);

  const wheelSteerFR = new THREE.Group();
  wheelSteerFR.position.set(-halfTrack, wheelRadius, halfBase);
  const wheelSpinFR = createWheel();
  wheelSteerFR.add(wheelSpinFR);
  root.add(wheelSteerFR);

  const wheelSpinRL = createWheel();
  wheelSpinRL.position.set(halfTrack, wheelRadius, -halfBase);
  root.add(wheelSpinRL);

  const wheelSpinRR = createWheel();
  wheelSpinRR.position.set(-halfTrack, wheelRadius, -halfBase);
  root.add(wheelSpinRR);

  // 第一人称座舱：车身外壳不透明，从外面看不到内部；座舱镜头置于舱内
  // 座舱视角整体隐藏外部车壳，只留下本组的仪表台、方向盘与 A 柱。
  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    if (boostFlames.includes(obj as THREE.Mesh)) return;
    if (obj === contactShadow) return; // 假 AO 盘不属于车壳遮挡器
    cockpitOccluders.push(obj as THREE.Mesh);
  });
  const cockpit = buildCockpit(spec);
  cockpit.group.visible = false;
  chassis.add(cockpit.group);
  root.add(cockpit.eye, cockpit.look);

  return {
    root,
    chassis,
    wheelSteerFL,
    wheelSteerFR,
    wheelSpinFL,
    wheelSpinFR,
    wheelSpinRL,
    wheelSpinRR,
    brakeLightMat,
    headlightLeft,
    headlightRight,
    headlightMat,
    boostFlames,
    cockpitEye: cockpit.eye,
    cockpitLook: cockpit.look,
    cockpitSteeringWheel: cockpit.steeringWheel,
    cockpitGroup: cockpit.group,
    cockpitOccluders,
  };
}
