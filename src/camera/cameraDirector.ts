import * as THREE from 'three';
import { solids, roundSites } from '../world/sites';
import { ROADS } from '../data/worldConfig';
import { getTerrainMeshHeight } from '../world/terrain';

const tunnels = ROADS.flatMap(road => road.tunnelRange ? [{
  x: road.nodes[1].x, halfWidth: road.width / 2,
  start: road.tunnelRange[0], end: road.tunnelRange[1],
}] : []);
import type { CameraMode, GameMode } from '../types/game';
import type { CarVisualRig } from '../vehicles/carMesh';
import type { SimcadeCarController } from '../vehicles/physics';

type DriveCamera = Exclude<CameraMode, 'orbit'>;

/**
 * Owns every camera pose in the game: the living title shot, the spring
 * follow / far / cockpit views, impact shake, and the photo-mode orbit.
 */
export class CameraDirector {
  public driveMode: DriveCamera = 'chase';
  public photoYaw = 0.55;
  public photoPitch = 0.24;
  public photoDist = 9.5;
  public reducedMotion = false;

  private readonly camera: THREE.PerspectiveCamera;
  private readonly camPos = new THREE.Vector3(-10, 5, 144);
  private readonly camLook = new THREE.Vector3(-21, 2, 98);
  private readonly desiredPos = new THREE.Vector3();
  private readonly desiredLook = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly eyeWorld = new THREE.Vector3();
  private readonly lookWorld = new THREE.Vector3();
  private readonly shakeRight = new THREE.Vector3();
  private readonly shakeUp = new THREE.Vector3();

  private readonly sight = new THREE.Ray();
  private readonly wall = new THREE.Box3();
  private readonly contact = new THREE.Vector3();
  private readonly focus = new THREE.Vector3();

  // Retract the rendered camera only. The spring keeps following the car
  // outside the wall, so its steering and speed response remain unchanged.
  private placeExterior(car: SimcadeCarController): void {
    const origin = this.sight.origin.copy(car.position);
    origin.y += 1.15;
    const dir = this.sight.direction.subVectors(this.camPos, origin);
    const distance = dir.length();
    dir.normalize();
    let reach = distance;
    for (const b of solids) {
      const rx = b.halfX + 0.22, rz = b.halfZ + 0.22;
      if (Math.abs(b.x - origin.x) > reach + rx || Math.abs(b.z - origin.z) > reach + rz) continue;
      this.wall.min.set(b.x - rx, b.top - b.h - 1, b.z - rz);
      this.wall.max.set(b.x + rx, b.top + 0.2, b.z + rz);
      if (this.sight.intersectBox(this.wall, this.contact)) {
        reach = Math.min(reach, origin.distanceTo(this.contact));
      }
    }
    for (const b of roundSites) {
      const x = b.x - origin.x, z = b.z - origin.z;
      const u = x * dir.x + z * dir.z, v = dir.x ** 2 + dir.z ** 2;
      const discriminant = u * u - v * (x * x + z * z - (b.radius + 0.25) ** 2);
      if (u <= 0 || v < 0.0001 || discriminant < 0) continue;
      const t = (u - Math.sqrt(discriminant)) / v;
      if (t > 0 && origin.y + dir.y * t < b.top) reach = Math.min(reach, t);
    }

    // Terrain occlusion / floor: the chase camera may sit on the uphill side
    // of a cut, on a switchback bank or behind a ridge. Sample the sightline
    // against the rendered mesh and pull in, then keep the lens above ground.
    // Tunnel interiors are exempt so the camera can follow the car under the
    // mountain (the bore shader cuts the visible hill).
    const cameraInTunnel = (x: number, z: number): boolean => tunnels.some((tunnel) =>
      Math.abs(x - tunnel.x) < tunnel.halfWidth + 6 &&
      z > tunnel.start - 8 && z < tunnel.end + 8,
    );
    const carInTunnel = cameraInTunnel(car.position.x, car.position.z) ||
      tunnels.some((tunnel) =>
        Math.abs(car.position.x - tunnel.x) < tunnel.halfWidth + 9 &&
        car.position.z > tunnel.start - 10 && car.position.z < tunnel.end + 10,
      );
    if (!carInTunnel) {
      const samples = 8;
      for (let i = 1; i <= samples; i++) {
        const t = i / samples;
        const px = origin.x + dir.x * distance * t;
        const py = origin.y + dir.y * distance * t;
        const pz = origin.z + dir.z * distance * t;
        const meshY = getTerrainMeshHeight(px, pz);
        if (py < meshY + 0.42) {
          reach = Math.min(reach, distance * Math.max(0.14, (i - 1) / samples - 0.035));
          break;
        }
      }
    }

    this.camera.position.copy(this.camPos);
    this.focus.copy(this.camLook);
    if (reach < distance) {
      this.sight.at(Math.max(0.1, reach - 0.25), this.camera.position);
      const squeeze = 1 - reach / distance;
      this.camera.position.y += squeeze * 3;
      this.focus.lerp(origin, squeeze);
    }
    if (!cameraInTunnel(this.camera.position.x, this.camera.position.z)) {
      const floor = getTerrainMeshHeight(this.camera.position.x, this.camera.position.z) + 0.64;
      if (this.camera.position.y < floor) this.camera.position.y = floor;
    }
    this.camera.lookAt(this.focus);
  }

  private camYaw = Math.PI;
  private fov = 60;
  private roll = 0;
  private trauma = 0;
  private shakeClock = 0;
  private titleClock = 0;
  private rig: CarVisualRig | null = null;

  constructor(camera: THREE.PerspectiveCamera, rig: CarVisualRig | null = null) {
    this.camera = camera;
    this.rig = rig;
  }

  public setRig(rig: CarVisualRig): void {
    this.rig = rig;
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    if (reduced) this.trauma = Math.min(this.trauma, 0.08);
  }

  /** Cut the follow spring to the car after teleports, resets and race starts. */
  public snapToCar(car: SimcadeCarController): void {
    const far = this.driveMode === 'far';
    // 跟车镜头略抬高、略后撤，让路肩、林带与河水一起入画，接近微缩沙盘视角。
    const dist = far ? 12.4 : 8.9;
    const height = far ? 4.75 : 3.45;
    this.camYaw = car.headingRad;
    this.camPos.set(
      car.position.x - Math.sin(car.headingRad) * dist,
      car.position.y + height,
      car.position.z - Math.cos(car.headingRad) * dist,
    );
    this.camLook.set(
      car.position.x + Math.sin(car.headingRad) * 5.6,
      car.position.y + 1.35,
      car.position.z + Math.cos(car.headingRad) * 5.6,
    );
    this.trauma = 0;
    this.roll = 0;
    this.placeExterior(car);
    if (this.driveMode === 'rally') this.updateRally(car, 0, 0, true);
  }

  // Keep translation locked to the car. Only the heading trails the steering,
  // so speed and frame rate do not change the size of the car on screen.
  private updateRally(car: SimcadeCarController, speed: number, dt: number, snap = false): void {
    const { x, y, z } = car.position;
    let portal = Infinity;
    for (const t of tunnels) {
      portal = Math.min(portal, Math.max(Math.abs(x - t.x) - t.halfWidth, t.start - z, z - t.end));
    }
    const open = THREE.MathUtils.smoothstep(portal, 5, 34);
    const yawError = car.headingRad - this.camYaw;
    this.camYaw += Math.atan2(Math.sin(yawError), Math.cos(yawError)) * (1 - Math.exp(-4 * dt));
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw);
    const distance = 7 + open * (15 + speed * 2);
    const height = 3 + open * (16 + speed * 2);
    const lead = 4 + open * (2 + speed);
    this.camPos.set(x - fx * distance, y + height, z - fz * distance);
    this.camLook.set(x + fx * lead, y + 0.8, z + fz * lead);
    this.placeExterior(car);
    const target = 60 - open * 16;
    this.fov += (target - this.fov) * (snap ? 1 : 1 - Math.exp(-7 * dt));
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }

  /** First frame of the title screen: the bridge, the car and the open road. */
  public snapToTitle(car: SimcadeCarController): void {
    this.titleClock = 0;
    this.camPos.set(car.position.x - 5.0, car.position.y + 4.2, car.position.z + 11.0);
    this.camLook.set(car.position.x + 1.8, car.position.y + 2.0, car.position.z - 36);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.fov = 54;
    this.roll = 0;
    this.trauma = 0;
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }

  public addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  public cycleDriveMode(): DriveCamera {
    const order: DriveCamera[] = ['rally', 'chase', 'far', 'cockpit'];
    this.driveMode = order[(order.indexOf(this.driveMode) + 1) % order.length];
    return this.driveMode;
  }

  public setDriveMode(mode: DriveCamera): void {
    this.driveMode = mode;
  }

  public orbitPhoto(dx: number, dy: number): void {
    this.photoYaw -= dx * 0.008;
    this.photoPitch = THREE.MathUtils.clamp(this.photoPitch + dy * 0.006, 0.04, 1.08);
  }

  public zoomPhoto(delta: number): void {
    this.photoDist = THREE.MathUtils.clamp(this.photoDist + delta * 0.01, 4.5, 22);
  }

  public update(
    dt: number,
    time: number,
    mode: GameMode,
    car: SimcadeCarController,
    speedKmh: number,
    boosting: boolean,
  ): void {
    const clampedDt = Math.min(dt, 0.05);
    const motion = this.reducedMotion ? 0.18 : 1;

    this.forward.set(Math.sin(car.headingRad), 0, Math.cos(car.headingRad));
    this.right.set(Math.cos(car.headingRad), 0, -Math.sin(car.headingRad));
    const speedNorm = THREE.MathUtils.clamp(speedKmh / 240, 0, 1.25);

    if (mode === 'photo') {
      this.updatePhoto(clampedDt, car);
      return;
    }

    if (mode === 'title') {
      this.updateTitle(clampedDt, car);
      return;
    }

    if (this.driveMode === 'rally') {
      this.updateRally(car, speedNorm, clampedDt);
      this.applyShake(clampedDt, mode, speedNorm, motion * 0.4);
      return;
    }

    if (this.driveMode === 'cockpit') {
      this.updateCockpit(clampedDt, speedNorm, boosting);
      this.applyShake(clampedDt, mode, speedNorm, motion);
      return;
    }

    const far = this.driveMode === 'far';
    const baseDist = far ? 12.4 : 8.9;
    const baseHeight = far ? 4.75 : 3.45;
    const dist = baseDist + speedNorm * (far ? 1.7 : 2.6) + (boosting ? 0.8 : 0);

    // Lateral slip swings the chase yaw gently, then settles back.
    const lateralVel = car.velocity.x * this.right.x + car.velocity.z * this.right.z;
    const slipYaw = THREE.MathUtils.clamp(lateralVel * 0.012, -0.32, 0.32);
    const desiredYaw = car.headingRad + slipYaw;
    let yawDiff = desiredYaw - this.camYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.camYaw += yawDiff * (1 - Math.exp(-4.4 * clampedDt));

    const fx = Math.sin(this.camYaw);
    const fz = Math.cos(this.camYaw);
    const roadBob =
      mode === 'driving'
        ? Math.sin(time * 8.5 + speedNorm * 3) * 0.012 * speedNorm * motion +
          Math.sin(time * 17.0) * 0.006 * speedNorm * motion
        : 0;

    this.desiredPos.set(
      car.position.x - fx * dist,
      car.position.y + baseHeight + speedNorm * 0.35 + roadBob,
      car.position.z - fz * dist,
    );

    // Lead the gaze into the road and widen it with speed.
    const lookAhead = (far ? 7.2 : 5.6) + speedNorm * 6.5 + (boosting ? 2.2 : 0);
    const slide = THREE.MathUtils.clamp(lateralVel * 0.035, -1.4, 1.4);
    this.desiredLook.set(
      car.position.x + Math.sin(car.headingRad) * lookAhead + this.right.x * slide,
      car.position.y + 1.35 + speedNorm * 0.12,
      car.position.z + Math.cos(car.headingRad) * lookAhead + this.right.z * slide,
    );

    this.camPos.lerp(this.desiredPos, 1 - Math.exp(-5.6 * clampedDt));
    this.camLook.lerp(this.desiredLook, 1 - Math.exp(-9.0 * clampedDt));

    const targetFov =
      (far ? 65 : 59) + speedNorm * (far ? 17 : 14) + (boosting ? 3.4 : 0);
    this.fov += (targetFov - this.fov) * (1 - Math.exp(-5.0 * clampedDt));

    const targetRoll =
      (-car.angularVel * 0.016 - lateralVel * 0.0022) * speedNorm * motion;
    this.roll +=
      (THREE.MathUtils.clamp(targetRoll, -0.045, 0.045) - this.roll) *
      (1 - Math.exp(-6.0 * clampedDt));

    this.placeExterior(car);
    this.camera.rotateZ(this.roll);

    this.applyShake(clampedDt, mode, speedNorm, motion);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }

  private updateCockpit(dt: number, speedNorm: number, boosting: boolean): void {
    const rig = this.rig;
    if (!rig) return;
    rig.cockpitEye.getWorldPosition(this.eyeWorld);
    rig.cockpitLook.getWorldPosition(this.lookWorld);

    // A world-space spring falls behind the seat by several metres at speed.
    this.camPos.copy(this.eyeWorld);
    this.camLook.copy(this.lookWorld);

    const targetFov = 67 + speedNorm * 9 + (boosting ? 3 : 0);
    this.fov += (targetFov - this.fov) * (1 - Math.exp(-5 * dt));

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.roll *= 1 - Math.min(1, dt * 8);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }

  private updatePhoto(dt: number, car: SimcadeCarController): void {
    const cx = car.position.x + Math.sin(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist;
    const cy = car.position.y + 1.15 + Math.sin(this.photoPitch) * this.photoDist;
    const cz = car.position.z + Math.cos(this.photoYaw) * Math.cos(this.photoPitch) * this.photoDist;

    if (this.camPos.distanceToSquared(car.position) < 5) {
      this.camPos.set(cx, cy, cz);
      this.camLook.set(car.position.x, car.position.y + 1, car.position.z);
    }
    this.camPos.lerp(this.tmp.set(cx, cy, cz), 1 - Math.exp(-12 * dt));
    this.camLook.lerp(
      this.tmp.set(car.position.x, car.position.y + 1.0, car.position.z),
      1 - Math.exp(-14 * dt),
    );
    this.placeExterior(car);
    this.fov += (52 - this.fov) * (1 - Math.exp(-4 * dt));
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }

  private updateTitle(dt: number, car: SimcadeCarController): void {
    this.titleClock += dt;
    const t = this.titleClock;
    const drift = this.reducedMotion ? 0.35 : 1;

    const desired = this.tmp.set(
      car.position.x - 5.0 - Math.sin(t * 0.055) * 0.9 * drift,
      car.position.y + 4.2 + Math.sin(t * 0.08) * 0.16 * drift,
      car.position.z + 11.0 + Math.cos(t * 0.045) * 0.5 * drift,
    );
    this.camPos.lerp(desired, 1 - Math.exp(-1.5 * dt));

    const look = this.tmp.set(
      car.position.x + 1.8,
      car.position.y + 2.0 + Math.sin(t * 0.07) * 0.1,
      car.position.z - 36,
    );
    this.camLook.lerp(look, 1 - Math.exp(-1.5 * dt));

    const targetFov = 54;
    this.fov += (targetFov - this.fov) * (1 - Math.exp(-1.8 * dt));
    this.roll *= 1 - Math.min(1, dt * 3);

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this.trauma = Math.max(0, this.trauma - dt * 1.8);
  }

  /**
   * Impact-only shake, applied after lookAt so it never feeds back into the
   * follow spring. Trauma stores up to 1 and decays in real time.
   */
  private applyShake(dt: number, mode: GameMode, speedNorm: number, motion: number): void {
    this.shakeClock += dt * 24;
    this.trauma = Math.max(0, this.trauma - dt * 1.8 * (this.reducedMotion ? 2.2 : 1));
    const boostBuzz = mode === 'driving' && speedNorm > 0.55 ? 0.018 * speedNorm * motion : 0;
    const amount = (this.trauma * this.trauma + boostBuzz) * motion;
    if (amount <= 0.0001) return;

    const sx = Math.sin(this.shakeClock * 1.7) + Math.sin(this.shakeClock * 2.9 + 1.3) * 0.45;
    const sy = Math.sin(this.shakeClock * 2.3 + 0.7) + Math.sin(this.shakeClock * 3.7 + 2.1) * 0.35;

    this.camera.getWorldDirection(this.tmp);
    this.shakeRight.crossVectors(this.tmp, this.camera.up).normalize();
    this.shakeUp.crossVectors(this.shakeRight, this.tmp).normalize();

    this.camera.position.addScaledVector(this.shakeRight, sx * amount * 0.34);
    this.camera.position.addScaledVector(this.shakeUp, sy * amount * 0.24);
    this.camera.rotateZ(sx * amount * 0.02);
  }
}

