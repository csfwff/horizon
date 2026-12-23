import * as THREE from 'three';
import { driveWithContacts, type MovingCar } from '../world/contacts';
import { WORLD_HALF_SIZE } from '../data/worldConfig';
import type {
  SeasonConfig,
  SurfaceType,
  TelemetryState,
  VehicleSpec,
} from '../types/game';
import { getSurfaceLabel, sampleDrivingSurface } from '../world/terrain';
import { buildCarVisual, type CarVisualRig } from './carMesh';

export interface InputState {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  handbrake: boolean;
  boost: boolean;
}

export class SimcadeCarController {
  static readonly maxStep = 0.045;
  public spec: VehicleSpec;
  public visual: CarVisualRig;
  public position = new THREE.Vector3(-20, 0.3, 132);
  public velocity = new THREE.Vector3();
  public headingRad = Math.PI; // 默认朝北面向赤龙飞渡红桥！
  public angularVel = 0;

  private steerAngle = 0;
  private wheelSpinAngle = 0;
  private pitchAngle = 0;
  private rollAngle = 0;
  private airborne = false;
  private boostCharge = 100;
  private takeoffPos = new THREE.Vector3();
  public lastJumpDistance = 0;
  public justLandedJump = false;

  // 胎印池
  private skidPool: THREE.Mesh[] = [];
  private skidCursor = 0;
  private skidSpawnAccum = 0;

  constructor(scene: THREE.Scene, spec: VehicleSpec) {
    this.spec = spec;
    this.visual = buildCarVisual(spec);
    scene.add(this.visual.root);

    // 预分配 180 个胎印几何体
    const skidGeo = new THREE.PlaneGeometry(0.32, 0.85);
    skidGeo.rotateX(-Math.PI / 2);
    const skidMat = new THREE.MeshBasicMaterial({
      color: 0x151518,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    for (let i = 0; i < 180; i++) {
      const m = new THREE.Mesh(skidGeo, skidMat);
      m.visible = false;
      scene.add(m);
      this.skidPool.push(m);
    }
  }

  public swapSpec(scene: THREE.Scene, newSpec: VehicleSpec): void {
    if (this.spec.id === newSpec.id) return;
    scene.remove(this.visual.root);
    const resources = new Set<THREE.BufferGeometry | THREE.Material>();
    this.visual.root.traverse(node => {
      if (node instanceof THREE.Mesh) {
        resources.add(node.geometry);
        for (const mat of [node.material].flat()) resources.add(mat);
      }
      if (node instanceof THREE.SpotLight) node.dispose();
    });
    for (const resource of resources) resource.dispose();
    this.spec = newSpec;
    this.visual = buildCarVisual(newSpec);
    this.visual.root.position.copy(this.position);
    this.visual.root.rotation.y = this.headingRad;
    scene.add(this.visual.root);
  }

  public resetTo(
    x: number,
    z: number,
    heading: number,
    isWinter: boolean,
    isSpring: boolean,
    sampleY = 50,
  ): void {
    const sample = sampleDrivingSurface(x, z, sampleY, isWinter, isSpring);
    this.position.set(x, sample.groundY, z);
    this.velocity.set(0, 0, 0);
    this.headingRad = heading;
    this.angularVel = 0;
    this.airborne = false;
    this.pitchAngle = 0;
    this.rollAngle = 0;
  }

  private getSurfaceGrip(surface: SurfaceType, season: SeasonConfig): number {
    const offBonus = this.spec.offroadGripBonus;
    switch (surface) {
      case 'asphalt':
        return season.asphaltGrip;
      case 'wet_asphalt':
        return 0.9;
      case 'bridge':
        return season.id === 'winter' ? 0.82 : 0.98;
      case 'tunnel':
        return 0.96;
      case 'dirt':
        return Math.min(0.95, 0.72 + offBonus);
      case 'grass':
        return Math.min(0.92, 0.64 + offBonus);
      case 'snow':
        return Math.min(0.88, 0.58 + offBonus);
      case 'ice':
        return Math.min(0.68, 0.36 + offBonus * 0.45);
      case 'water':
        return Math.min(0.85, 0.6 + offBonus);
    }
  }

  private spawnSkid(x: number, y: number, z: number, heading: number, colorHex: number): void {
    const m = this.skidPool[this.skidCursor];
    this.skidCursor = (this.skidCursor + 1) % this.skidPool.length;
    m.position.set(x, y + 0.06, z);
    m.rotation.y = heading;
    (m.material as THREE.MeshBasicMaterial).color.setHex(colorHex);
    m.visible = true;
  }

  public update(dt: number, input: InputState, season: SeasonConfig, rivals?: readonly MovingCar[]): TelemetryState {
    const clampedDt = Math.min(dt, SimcadeCarController.maxStep);
    this.justLandedJump = false;
    let landingImpact = 0;
    let collisionImpact = 0;

    const isWinter = season.id === 'winter';
    const isSpring = season.id === 'spring';

    const sample = sampleDrivingSurface(
      this.position.x,
      this.position.z,
      this.position.y,
      isWinter,
      isSpring
    );

    const grip = this.getSurfaceGrip(sample.surface, season);

    // 车辆前向和右向水平单位向量（Three.js 默认前向为 +Z）
    const fwdX = Math.sin(this.headingRad);
    const fwdZ = Math.cos(this.headingRad);
    const rightX = Math.cos(this.headingRad);
    const rightZ = -Math.sin(this.headingRad);

    let vFwd = this.velocity.x * fwdX + this.velocity.z * fwdZ;
    let vLat = this.velocity.x * rightX + this.velocity.z * rightZ;
    const speedMs = Math.sqrt(vFwd * vFwd + vLat * vLat);
    const speedKmh = speedMs * 3.6;

    // 氮气/超频爆发
    const boosting = input.boost && this.boostCharge > 4 && input.throttle && !this.airborne;
    if (boosting) {
      this.boostCharge = Math.max(0, this.boostCharge - 28 * clampedDt);
    } else {
      this.boostCharge = Math.min(100, this.boostCharge + 8 * clampedDt);
    }

    // 转向输入平滑
    const targetSteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, targetSteer * 0.48, clampedDt * 11);

    if (!this.airborne) {
      // 1. 驱动与刹车逻辑
      const maxSpeedMs = (this.spec.maxSpeedKmh / 3.6) * (boosting ? 1.18 : 1.0);
      const waterDrag = sample.surface === 'water' ? 0.42 : 1.0;

      if (input.throttle) {
        const accelFactor = 1 - Math.pow(Math.max(0, vFwd) / maxSpeedMs, 2.2);
        const boostMult = boosting ? 1.48 : 1.0;
        const driveGrip = this.spec.drivetrain === 'AWD' ? Math.min(1.0, grip + 0.12) : grip;
        vFwd += this.spec.accelPower * Math.max(0.05, accelFactor) * boostMult * driveGrip * waterDrag * clampedDt;
      }

      if (input.brake) {
        if (vFwd > 1.5) {
          vFwd -= 48 * grip * clampedDt;
        } else {
          // 倒车
          vFwd = Math.max(-18, vFwd - 20 * clampedDt);
        }
      }

      if (input.handbrake) {
        vFwd *= 1 - 1.35 * clampedDt;
      }

      // 自然空气阻力与涉水阻力
      const rollDrag = sample.surface === 'water' ? 1.45 : sample.surface === 'grass' ? 0.42 : 0.14;
      vFwd *= Math.max(0, 1 - rollDrag * clampedDt);
      if (vFwd > maxSpeedMs) {
        vFwd = THREE.MathUtils.lerp(vFwd, maxSpeedMs, clampedDt * 2.5);
      }

      // 2. Simcade 转向与手刹漂移逻辑
      const speedTurnScale = Math.min(1, speedMs / 5.5) * (1 - Math.min(0.45, speedMs / 105));
      const reverseDir = vFwd >= -0.4 ? 1 : -1;
      const handbrakeTurnBoost = input.handbrake ? 1.42 : 1.0;
      const targetYawRate =
        targetSteer * this.spec.turnRate * speedTurnScale * handbrakeTurnBoost * reverseDir;

      this.angularVel = THREE.MathUtils.lerp(this.angularVel, targetYawRate, clampedDt * 9);
      this.headingRad += this.angularVel * clampedDt;

      // 重新投影局部侧向速度产生可控甩尾（Drift）
      const newFwdX = Math.sin(this.headingRad);
      const newFwdZ = Math.cos(this.headingRad);
      const newRightX = Math.cos(this.headingRad);
      const newRightZ = -Math.sin(this.headingRad);

      // 当前世界速度在更新朝向后的侧滑分量
      const worldVx = vFwd * fwdX + vLat * rightX;
      const worldVz = vFwd * fwdZ + vLat * rightZ;
      vFwd = worldVx * newFwdX + worldVz * newFwdZ;
      vLat = worldVx * newRightX + worldVz * newRightZ;

      // 侧向抓地力决定车辆是咬死弯道还是丝滑横移
      const driftSuppression = input.handbrake ? 0.22 : 1.0;
      const lateralGrip = (5.4 * grip * driftSuppression) / this.spec.driftFactor;
      vLat *= Math.max(0, 1 - Math.min(0.95, lateralGrip * clampedDt));

      this.velocity.x = vFwd * newFwdX + vLat * newRightX;
      this.velocity.z = vFwd * newFwdZ + vLat * newRightZ;
    } else {
      // 空中微调保持滑翔稳定性
      this.headingRad += targetSteer * 0.55 * clampedDt;
      this.velocity.y -= 24.5 * clampedDt; // 重力
    }

    collisionImpact = driveWithContacts(this.position, this.velocity, this.headingRad, clampedDt, this.spec.bodyStyle, sample.surface, rivals);

    // 边界弹性阻挡
    const bound = WORLD_HALF_SIZE - 26;
    if (Math.abs(this.position.x) > bound) {
      this.position.x = Math.sign(this.position.x) * bound;
      collisionImpact = Math.max(collisionImpact, Math.min(1, Math.abs(this.velocity.x) / 28));
      this.velocity.x *= -0.45;
    }
    if (Math.abs(this.position.z) > bound) {
      this.position.z = Math.sign(this.position.z) * bound;
      collisionImpact = Math.max(collisionImpact, Math.min(1, Math.abs(this.velocity.z) / 28));
      this.velocity.z *= -0.45;
    }

    // 重新采样地形支撑（含飞跃腾空判定）
    const postSample = sampleDrivingSurface(
      this.position.x,
      this.position.z,
      this.position.y,
      isWinter,
      isSpring
    );

    const prevGrounded = !this.airborne;
    const gap = this.position.y - postSample.groundY;
    const onRamp = !!sample.onRamp || !!postSample.onRamp;
    const sameGround =
      sample.surface === postSample.surface && sample.roadName === postSample.roadName;
    // 贴地/落地：上台阶（路缘、路肩、从草地切回路面）时只把车身贴到地面，
    // 不把台阶高度换算成垂直速度；只有跳台与连续同类型地形才允许坡度转成腾空速度。
    if (gap <= 0.14 || (prevGrounded && gap <= 0.55)) {
      if (this.airborne) {
        landingImpact = THREE.MathUtils.clamp(-this.velocity.y / 18, 0, 1);
        const airDist = Math.hypot(
          this.position.x - this.takeoffPos.x,
          this.position.z - this.takeoffPos.z
        );
        if (airDist > 8) {
          this.lastJumpDistance = Math.round(airDist);
          this.justLandedJump = true;
        }
      }
      const slopeVy =
        (postSample.groundY - sample.groundY) / Math.max(0.008, clampedDt);
      this.position.y = postSample.groundY;
      if (onRamp) {
        // 跳台：保留原坡度起飞手感
        this.velocity.y = Math.min(22, Math.max(-12, slopeVy));
      } else if (prevGrounded && sameGround && Math.abs(slopeVy) < 7) {
        // 连续地形：限制上抛，坡顶只保留轻微离地
        this.velocity.y = Math.min(3.2, Math.max(-10, slopeVy));
      } else {
        this.velocity.y = 0;
      }
      this.airborne = false;
    } else if (prevGrounded && this.position.y > postSample.groundY + 0.55) {
      // 离开跳台唇口或明显断崖：抛离地面
      this.airborne = true;
      this.takeoffPos.copy(this.position);
    }

    // 采样前后左右车轮高度实现车身仰俯与侧倾贴地
    const fDist = this.spec.wheelbase * 0.5;
    const sDist = this.spec.trackWidth * 0.5;
    const nFwdX = Math.sin(this.headingRad);
    const nFwdZ = Math.cos(this.headingRad);
    const nRightX = Math.cos(this.headingRad);
    const nRightZ = -Math.sin(this.headingRad);

    const hFront = sampleDrivingSurface(
      this.position.x + nFwdX * fDist,
      this.position.z + nFwdZ * fDist,
      this.position.y,
      isWinter,
      isSpring
    ).groundY;
    const hBack = sampleDrivingSurface(
      this.position.x - nFwdX * fDist,
      this.position.z - nFwdZ * fDist,
      this.position.y,
      isWinter,
      isSpring
    ).groundY;
    const hLeft = sampleDrivingSurface(
      this.position.x + nRightX * sDist,
      this.position.z + nRightZ * sDist,
      this.position.y,
      isWinter,
      isSpring
    ).groundY;
    const hRight = sampleDrivingSurface(
      this.position.x - nRightX * sDist,
      this.position.z - nRightZ * sDist,
      this.position.y,
      isWinter,
      isSpring
    ).groundY;

    const targetPitch = this.airborne
      ? THREE.MathUtils.clamp(-this.velocity.y * 0.025, -0.35, 0.35)
      : Math.atan2(hBack - hFront, this.spec.wheelbase) +
        (input.throttle ? -0.028 : input.brake ? 0.036 : 0);
    const targetRoll = this.airborne
      ? 0
      : Math.atan2(hLeft - hRight, this.spec.trackWidth) - targetSteer * Math.min(0.06, speedMs * 0.0018);

    this.pitchAngle = THREE.MathUtils.lerp(this.pitchAngle, targetPitch, clampedDt * 10);
    this.rollAngle = THREE.MathUtils.lerp(this.rollAngle, targetRoll, clampedDt * 10);

    // 同步 3D 车身变换
    this.visual.root.position.copy(this.position);
    this.visual.root.rotation.order = 'YXZ';
    this.visual.root.rotation.y = this.headingRad;
    this.visual.root.rotation.x = this.pitchAngle;
    this.visual.root.rotation.z = this.rollAngle;

    // 车轮转向 & 旋转动画
    this.visual.wheelSteerFL.rotation.y = this.steerAngle * 0.68;
    this.visual.wheelSteerFR.rotation.y = this.steerAngle * 0.68;
    this.visual.cockpitSteeringWheel.rotation.z = this.steerAngle * 2.4;
    this.wheelSpinAngle += (vFwd / 0.38) * clampedDt;
    this.visual.wheelSpinFL.rotation.x = this.wheelSpinAngle;
    this.visual.wheelSpinFR.rotation.x = this.wheelSpinAngle;
    this.visual.wheelSpinRL.rotation.x = this.wheelSpinAngle;
    this.visual.wheelSpinRR.rotation.x = this.wheelSpinAngle;

    // 车灯与尾焰状态
    const lightsOn = season.nightMode || postSample.inTunnel;
    const lightIntensity = lightsOn ? 160 : 0;
    this.visual.headlightLeft.intensity = lightIntensity;
    this.visual.headlightRight.intensity = lightIntensity;
    this.visual.headlightMat.emissiveIntensity = lightsOn ? 2.8 : 0.55;
    this.visual.brakeLightMat.emissiveIntensity = input.brake || input.handbrake ? 2.8 : 0.55;

    for (const flame of this.visual.boostFlames) {
      flame.visible = boosting;
      if (boosting) {
        flame.scale.set(1, 1, 0.7 + Math.random() * 0.7);
      }
    }

    // 计算漂移角与胎印生成
    const driftAngleDeg =
      speedMs > 4.5 ? Math.abs(Math.atan2(vLat, Math.max(2, Math.abs(vFwd))) * (180 / Math.PI)) : 0;
    const drifting = !this.airborne && speedKmh > 26 && (driftAngleDeg > 13 || input.handbrake);

    if (drifting && (Math.abs(vLat) > 2.2 || input.handbrake)) {
      this.skidSpawnAccum += clampedDt;
      if (this.skidSpawnAccum > 0.032) {
        this.skidSpawnAccum = 0;
        const skidCol =
          postSample.surface === 'snow' || postSample.surface === 'ice'
            ? 0xa4b8c7
            : postSample.surface === 'dirt'
              ? 0x5c422c
              : 0x16161a;
        const rearX = this.position.x - nFwdX * (this.spec.wheelbase * 0.48);
        const rearZ = this.position.z - nFwdZ * (this.spec.wheelbase * 0.48);
        const halfT = this.spec.trackWidth * 0.48;
        this.spawnSkid(rearX + nRightX * halfT, postSample.groundY, rearZ + nRightZ * halfT, this.headingRad, skidCol);
        this.spawnSkid(rearX - nRightX * halfT, postSample.groundY, rearZ - nRightZ * halfT, this.headingRad, skidCol);
      }
    }

    // 档位与模拟转速计算
    let gear = '1';
    let rpm = 1200;
    if (this.spec.isElectric) {
      gear = vFwd < -0.5 ? 'R' : 'E';
      rpm = 1200 + (Math.abs(speedKmh) / this.spec.maxSpeedKmh) * 7200;
    } else if (vFwd < -0.5) {
      gear = 'R';
      rpm = 1800 + Math.abs(speedKmh) * 60;
    } else {
      const ratio = Math.min(0.99, speedKmh / this.spec.maxSpeedKmh);
      const gearNum = Math.min(6, Math.max(1, Math.floor(ratio * 6) + 1));
      gear = String(gearNum);
      const gearSpan = 1 / 6;
      const inGear = (ratio - (gearNum - 1) * gearSpan) / gearSpan;
      rpm = 1800 + Math.min(1, Math.max(0.1, inGear)) * 6400;
    }

    return {
      speedKmh: Math.round(speedKmh),
      rpm: Math.round(rpm),
      gear,
      surface: postSample.surface,
      surfaceLabel: getSurfaceLabel(postSample.surface),
      grip,
      drifting,
      driftAngleDeg: Math.round(driftAngleDeg),
      airborne: this.airborne,
      boostCharge: Math.round(this.boostCharge),
      boosting,
      landingImpact,
      collisionImpact,
      x: this.position.x,
      y: this.position.y,
      z: this.position.z,
      headingRad: this.headingRad,
    };
  }
}

