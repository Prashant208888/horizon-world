import * as THREE from 'three';
import {
  OwnedVehicleConfig,
  SurfaceSample,
  SurfaceType,
  VehicleSpec,
  VehicleTelemetry,
} from '../types';
import { computeEffectiveStats } from '../data/vehicles';
import { RoadNetwork } from '../world/RoadNetwork';
import { BoxCollider } from '../world/WorldManager';

export interface VehicleInput {
  throttle: number; // 0..1
  brake: number;    // 0..1
  steer: number;    // -1 (left) .. +1 (right)
  handbrake: boolean;
  nitro: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
}

export interface PhysicsCallbacks {
  onCollision?: (impactSpeed: number, point: THREE.Vector3) => void;
  onShift?: (gear: number, upshift: boolean) => void;
  onDriftBank?: (points: number, combo: number) => void;
  onBlowOff?: () => void;
}

const SURFACE_GRIP: Record<SurfaceType, number> = {
  asphalt: 1.0,
  concrete: 1.02,
  curb: 0.9,
  wet: 0.72,
  gravel: 0.62,
  sand: 0.5,
  grass: 0.55,
  water: 0.35,
};

const SURFACE_DRAG: Record<SurfaceType, number> = {
  asphalt: 0.012,
  concrete: 0.011,
  curb: 0.025,
  wet: 0.018,
  gravel: 0.045,
  sand: 0.095,
  grass: 0.055,
  water: 0.32,
};

export class VehiclePhysics {
  public readonly pos = new THREE.Vector3();
  public readonly vel = new THREE.Vector3();
  public yaw = 0; // radians, 0 faces +Z
  public yawRate = 0;
  public pitch = 0;
  public roll = 0;
  public pitchVel = 0;
  public rollVel = 0;

  public gear = 1; // -1 = R, 0 = N, 1..N
  public rpm = 900;
  public turboBar = 0;
  public nitro = 100;
  public nitroCapacity = 100;
  public damage = 0; // 0..1
  public wheelSpinAngle = 0;
  public visualSteerAngle = 0;
  public wheelCompression: [number, number, number, number] = [0, 0, 0, 0];
  public wheelSlip: [number, number, number, number] = [0, 0, 0, 0];

  public absActive = false;
  public tcsActive = false;
  public isDrifting = false;
  public driftAngleDeg = 0;
  public driftPointsPending = 0;
  public driftCombo = 1;
  private driftTimer = 0;
  private driftCooldown = 0;

  public surface: SurfaceSample;
  public distanceDrivenM = 0;
  public lastShiftTimer = 0;
  public shiftCutTimer = 0;
  public backfireFlash = 0;
  public screenShake = 0;
  public frozen = false; // for race countdown

  private prevThrottle = 0;
  private prevShiftUp = false;
  private prevShiftDown = false;
  private lastGroundNormal = new THREE.Vector3(0, 1, 0);
  private spec: VehicleSpec;
  private config: OwnedVehicleConfig;
  private stats: ReturnType<typeof computeEffectiveStats>;

  constructor(
    spec: VehicleSpec,
    config: OwnedVehicleConfig,
    private readonly roadNetwork: RoadNetwork,
    private readonly colliders: BoxCollider[],
    private readonly callbacks: PhysicsCallbacks = {}
  ) {
    this.spec = spec;
    this.config = config;
    this.stats = computeEffectiveStats(spec, config.upgrades);
    this.nitroCapacity = this.stats.nitroCapacity;
    this.nitro = this.nitroCapacity;
    this.rpm = spec.idleRpm;
    this.surface = roadNetwork.sampleGround(0, 0, 4.5);
  }

  public setVehicle(spec: VehicleSpec, config: OwnedVehicleConfig) {
    this.spec = spec;
    this.config = config;
    this.stats = computeEffectiveStats(spec, config.upgrades);
    this.nitroCapacity = this.stats.nitroCapacity;
    this.nitro = this.nitroCapacity;
    this.gear = 1;
    this.rpm = spec.idleRpm;
    this.turboBar = 0;
  }

  public updateConfig(config: OwnedVehicleConfig) {
    this.config = config;
    this.stats = computeEffectiveStats(this.spec, config.upgrades);
    this.nitroCapacity = this.stats.nitroCapacity;
    this.nitro = Math.min(this.nitro, this.nitroCapacity);
  }

  public repair() {
    this.damage = 0;
  }

  public teleport(x: number, y: number, z: number, yaw: number) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.yaw = yaw;
    this.yawRate = 0;
    this.pitch = 0;
    this.roll = 0;
    this.pitchVel = 0;
    this.rollVel = 0;
    this.gear = 1;
    this.rpm = this.spec.idleRpm;
    this.turboBar = 0;
    this.driftPointsPending = 0;
    this.driftCombo = 1;
    this.isDrifting = false;
    this.surface = this.roadNetwork.sampleGround(x, z, y + 0.5);
    this.pos.y = this.surface.height;
  }

  /** Step simulation with fixed dt sub-stepping (120Hz internal physics clock!) */
  public step(
    frameDt: number,
    input: VehicleInput,
    options: {
      transmission: 'auto' | 'manual';
      absEnabled: boolean;
      tcsEnabled: boolean;
      counterSteerAssist: boolean;
      roadWetness: number;
    }
  ) {
    const clamped = Math.min(frameDt, 0.05);
    const subSteps = 2;
    const dt = clamped / subSteps;

    // Edge-trigger manual shifts
    const shiftUpPressed = input.shiftUp && !this.prevShiftUp;
    const shiftDownPressed = input.shiftDown && !this.prevShiftDown;
    this.prevShiftUp = input.shiftUp;
    this.prevShiftDown = input.shiftDown;

    if (shiftUpPressed && this.gear < this.spec.gearRatios.length) {
      this.gear = this.gear === -1 ? 1 : this.gear + 1;
      this.shiftCutTimer = 0.14;
      this.backfireFlash = 0.12;
      this.callbacks.onShift?.(this.gear, true);
    } else if (shiftDownPressed && this.gear > -1) {
      this.gear = this.gear === 1 ? -1 : this.gear - 1;
      this.shiftCutTimer = 0.11;
      this.backfireFlash = 0.15;
      this.callbacks.onShift?.(this.gear, false);
    }

    for (let s = 0; s < subSteps; s++) {
      this.stepSub(dt, input, options);
    }

    this.prevThrottle = input.throttle;
    this.screenShake = Math.max(0, this.screenShake - frameDt * 3.8);
    this.backfireFlash = Math.max(0, this.backfireFlash - frameDt);
  }

  private torqueCurve(rpmRatio: number): number {
    // Realistic naturally-aspirated/turbo bell-shaped torque curve peaking ~0.58-0.78 redline
    if (rpmRatio < 0.12) return 0.52;
    if (rpmRatio < 0.6) return 0.68 + 0.36 * ((rpmRatio - 0.12) / 0.48);
    if (rpmRatio < 0.85) return 1.04 - 0.1 * ((rpmRatio - 0.6) / 0.25);
    return Math.max(0.58, 0.94 - 0.36 * ((rpmRatio - 0.85) / 0.2));
  }

  private stepSub(
    dt: number,
    input: VehicleInput,
    options: {
      transmission: 'auto' | 'manual';
      absEnabled: boolean;
      tcsEnabled: boolean;
      counterSteerAssist: boolean;
      roadWetness: number;
    }
  ) {
    const spec = this.spec;
    const tuning = this.config.tuning;
    const mass = this.stats.massKg;

    // Sample ground at center
    const ground = this.roadNetwork.sampleGround(this.pos.x, this.pos.z, this.pos.y + 0.8);
    this.surface = ground;

    // Smooth surface normal orientation
    this.lastGroundNormal.lerp(new THREE.Vector3(ground.normalX, ground.normalY, ground.normalZ), Math.min(1, dt * 16));

    // Forward (+Z) and right (-X in right-handed coord where +Z is forward and +Y is up -> right = forward × up = (sin(yaw), 0, cos(yaw)) × (0,1,0) = (-cos(yaw), 0, sin(yaw)))
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const rightX = -Math.cos(this.yaw);
    const rightZ = Math.sin(this.yaw);

    // Local velocities
    let vFwd = this.vel.x * fwdX + this.vel.z * fwdZ;
    let vLat = this.vel.x * rightX + this.vel.z * rightZ;
    const speedMs = Math.hypot(vFwd, vLat);
    const speedKmh = speedMs * 3.6;

    // Determine effective surface type (wet asphalt when raining!)
    let surfType = ground.surface;
    if ((surfType === 'asphalt' || surfType === 'concrete') && options.roadWetness > 0.35 && !ground.isTunnel) {
      surfType = 'wet';
    }

    // Surface grip modifier blended smoothly with vehicle's off-road capability
    const rawSurfGrip = SURFACE_GRIP[surfType];
    const isOffroadSurf = surfType === 'gravel' || surfType === 'sand' || surfType === 'grass';
    const effectiveSurfGrip = isOffroadSurf
      ? THREE.MathUtils.lerp(rawSurfGrip, 0.98, Math.max(0, this.stats.offroadGrip - 0.35))
      : surfType === 'wet'
        ? THREE.MathUtils.lerp(1.0, rawSurfGrip, options.roadWetness)
        : rawSurfGrip;

    // Compute steering angle (speed-sensitive progressive rack so high-speed driving stays planted)
    const maxSteer = THREE.MathUtils.lerp(0.62, 0.24, THREE.MathUtils.clamp(speedKmh / 280, 0, 1));
    let targetSteer = input.steer * maxSteer * tuning.steeringSensitivity;

    // Optional gentle counter-steer assist for smooth controllable drifts
    if (options.counterSteerAssist && speedKmh > 30 && Math.abs(vLat) > 1.8) {
      const slipRad = Math.atan2(vLat, Math.max(6, Math.abs(vFwd)));
      targetSteer += THREE.MathUtils.clamp(slipRad * 0.28, -0.18, 0.18);
    }
    this.visualSteerAngle = THREE.MathUtils.lerp(this.visualSteerAngle, targetSteer, Math.min(1, dt * 11));

    // Frozen on race countdown — rev engine freely!
    if (this.frozen) {
      this.vel.set(0, 0, 0);
      this.yawRate = 0;
      const targetRpm = spec.idleRpm + input.throttle * (spec.redlineRpm * 0.88 - spec.idleRpm);
      this.rpm = THREE.MathUtils.lerp(this.rpm, targetRpm, dt * 9);
      this.turboBar = spec.hasTurbo ? THREE.MathUtils.lerp(this.turboBar, input.throttle * spec.turboBoostBar * 0.65, dt * 4) : 0;
      this.pos.y = ground.height;
      return;
    }

    // Shift timers
    this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
    this.lastShiftTimer += dt;

    // Throttle / Brake / Reverse intent handling
    let throttle = input.throttle;
    let brake = input.brake;
    if (options.transmission === 'auto') {
      if (brake > 0.15 && vFwd < 1.2 && throttle < 0.05) {
        // Automatic shift into Reverse
        this.gear = -1;
        throttle = brake;
        brake = 0;
      } else if (this.gear === -1 && input.throttle > 0.1 && vFwd > -1.5) {
        this.gear = 1;
      } else if (this.gear === -1 && vFwd < -1.0 && input.throttle > 0.1) {
        // Braking while reversing
        brake = input.throttle;
        throttle = 0;
      }
    }

    // Engine RPM & Gear calculation
    const wheelCircum = 2 * Math.PI * spec.dimensions.wheelRadius;
    const gearRatio = this.gear === -1 ? -3.45 : this.gear === 0 ? 0 : spec.gearRatios[Math.min(this.gear - 1, spec.gearRatios.length - 1)];
    const wheelRpm = Math.abs(vFwd) / Math.max(0.1, wheelCircum) * 60;
    const coupledRpm = wheelRpm * Math.abs(gearRatio) * spec.finalDrive;

    const freeRevRpm = spec.idleRpm + throttle * (spec.redlineRpm - spec.idleRpm);
    const targetRpm = Math.max(spec.idleRpm, this.gear === 0 ? freeRevRpm : coupledRpm);
    const rpmLerp = this.shiftCutTimer > 0 ? 14 : 11;
    this.rpm = THREE.MathUtils.lerp(this.rpm, Math.min(spec.redlineRpm + 180, targetRpm), Math.min(1, dt * rpmLerp));

    // Automatic transmission shifting
    if (options.transmission === 'auto' && this.gear >= 1 && this.lastShiftTimer > 0.34) {
      if (this.rpm > spec.redlineRpm * 0.92 && this.gear < spec.gearRatios.length && throttle > 0.15) {
        this.gear++;
        this.shiftCutTimer = 0.12;
        this.lastShiftTimer = 0;
        this.backfireFlash = 0.1;
        this.callbacks.onShift?.(this.gear, true);
      } else if (this.rpm < spec.redlineRpm * 0.36 && this.gear > 1) {
        this.gear--;
        this.lastShiftTimer = 0;
        this.callbacks.onShift?.(this.gear, false);
      }
    }

    // Turbo boost spool & blow-off valve audio cue
    if (spec.hasTurbo) {
      const load = throttle * THREE.MathUtils.clamp((this.rpm - 2200) / (spec.redlineRpm * 0.6), 0, 1);
      const targetBoost = load * spec.turboBoostBar * (1 + this.config.upgrades.turbo * 0.08);
      if (this.prevThrottle > 0.6 && throttle < 0.2 && this.turboBar > 0.45) {
        this.callbacks.onBlowOff?.();
        this.backfireFlash = 0.11;
      }
      this.turboBar = THREE.MathUtils.lerp(this.turboBar, targetBoost, dt * (targetBoost > this.turboBar ? 3.5 : 8.5));
    } else {
      this.turboBar = 0;
    }

    // Nitro boost
    const nitroActive = input.nitro && this.nitro > 1.0 && throttle > 0.1 && this.gear >= 1;
    if (nitroActive) {
      this.nitro = Math.max(0, this.nitro - dt * 26);
    } else {
      // Passive slow trickle + bonus refill while drifting or high speed
      const driftRefill = this.isDrifting ? 14 : 0;
      const speedRefill = speedKmh > 140 ? 2.5 : 0.8;
      this.nitro = Math.min(this.nitroCapacity, this.nitro + dt * (driftRefill + speedRefill));
    }

    // Engine Drive Force
    const dmgPowerMult = 1 - this.damage * 0.18;
    const revLimCut = this.rpm >= spec.redlineRpm * 0.995 && this.gear >= spec.gearRatios.length ? 0.15 : 1.0;
    const shiftCut = this.shiftCutTimer > 0 ? 0.2 : 1.0;
    const rpmNorm = THREE.MathUtils.clamp(this.rpm / spec.redlineRpm, 0, 1.05);
    const torqueNm = this.stats.torqueNm * this.torqueCurve(rpmNorm);
    const totalRatio = Math.abs(gearRatio) * spec.finalDrive;
    const boostMult = spec.hasTurbo ? 0.85 + (this.turboBar / Math.max(0.1, spec.turboBoostBar)) * 0.25 : 1.0;
    const nitroMult = nitroActive ? this.stats.nitroPowerMult : 1.0;

    let driveForce =
      throttle *
      (torqueNm * totalRatio * 0.72 / spec.dimensions.wheelRadius) *
      boostMult *
      nitroMult *
      dmgPowerMult *
      revLimCut *
      shiftCut;

    if (this.gear === -1) {
      driveForce = -driveForce * 0.55;
      if (speedKmh > 55) driveForce = 0;
    } else if (this.gear === 0) {
      driveForce = 0;
    }

    // Soft top-speed aero cap matching car's rating
    const effectiveTopMs = (this.stats.topSpeedKmh * (nitroActive ? 1.12 : 1.0)) / 3.6;
    if (vFwd > effectiveTopMs) {
      driveForce *= Math.max(0, 1 - (vFwd - effectiveTopMs) * 0.25);
    }

    // Aerodynamic Downforce & Drag
    const aeroScale = tuning.aeroBalance;
    const downforceN = spec.downforceFactor * aeroScale * 0.5 * 1.225 * 2.1 * (speedMs * speedMs) * 0.42;
    const normalForce = mass * 9.81 + downforceN;
    const baseGripN = normalForce * this.stats.gripBase * effectiveSurfGrip * 1.02;

    // Traction Control (TCS) cuts wheelspin if drive force exceeds tire longitudinal grip
    this.tcsActive = false;
    const maxDriveTraction = baseGripN * (spec.drivetrain === 'AWD' ? 1.12 : 0.84);
    if (Math.abs(driveForce) > maxDriveTraction) {
      if (options.tcsEnabled && !input.handbrake) {
        driveForce = Math.sign(driveForce) * maxDriveTraction * 0.96;
        this.tcsActive = true;
      } else {
        // Wheelspin loses slightly more longitudinal push & loosens rear
        this.wheelSlip[2] = Math.min(1, (Math.abs(driveForce) - maxDriveTraction) / Math.max(1000, maxDriveTraction));
        this.wheelSlip[3] = this.wheelSlip[2];
        driveForce = Math.sign(driveForce) * maxDriveTraction * 0.9;
      }
    } else {
      this.wheelSlip[2] = Math.max(0, this.wheelSlip[2] - dt * 5);
      this.wheelSlip[3] = this.wheelSlip[2];
    }

    // Braking & ABS
    this.absActive = false;
    let brakeForceN = brake * this.stats.maxBrakeForce;
    if (input.handbrake) brakeForceN = Math.max(brakeForceN, this.stats.maxBrakeForce * 0.85);
    if (brakeForceN > baseGripN * 0.98 && speedKmh > 18 && !input.handbrake) {
      if (options.absEnabled) {
        const pulse = 0.88 + Math.sin(performance.now() * 0.045) * 0.1;
        brakeForceN = baseGripN * 0.97 * pulse;
        this.absActive = true;
      } else {
        brakeForceN = baseGripN * 0.84;
      }
    }

    let longForce = driveForce - Math.sign(vFwd) * brakeForceN;
    if (Math.abs(vFwd) < 0.8 && throttle < 0.05 && brake > 0.1) {
      longForce = 0;
      vFwd = 0;
    }

    // Drag & rolling resistance & gravity slope component
    const dragCoeff = 0.34 * aeroScale;
    const airDrag = 0.5 * 1.225 * dragCoeff * 2.15 * vFwd * Math.abs(vFwd);
    const rollingDrag = SURFACE_DRAG[surfType] * normalForce * Math.sign(vFwd);
    const slopeGravity = -mass * 9.81 * (ground.normalX * fwdX + ground.normalZ * fwdZ) * 0.85;
    longForce -= airDrag + rollingDrag;
    longForce += slopeGravity;

    // Lateral Grip & Drift Physics (Pacejka-inspired smooth curve)
    const driftFactor = input.handbrake
      ? 0.36
      : (this.tcsActive ? 0.95 : 1.0) * (1 - this.wheelSlip[2] * 0.32 * spec.driftTendency);
    const latGripLimit = baseGripN * 0.92 * driftFactor;
    const slipAngle = Math.atan2(vLat, Math.max(3.5, Math.abs(vFwd)));
    const cornerStiffness = 7.8 * (spec.drivetrain === 'AWD' ? 1.08 : 0.98);
    let rawLatForce = -Math.sin(THREE.MathUtils.clamp(slipAngle * cornerStiffness, -Math.PI * 0.5, Math.PI * 0.5)) * latGripLimit;
    if (speedMs < 1.0) {
      rawLatForce = -vLat * mass * 8;
    }

    // Yaw Turning Torque (bicycle model blended with drift oversteer kick)
    const turnSpeedFactor = THREE.MathUtils.clamp(speedMs / 7.5, 0, 1);
    const directionSign = vFwd >= -0.2 ? 1 : -1;
    let targetYawRate = (Math.tan(this.visualSteerAngle) * vFwd) / spec.dimensions.wheelbase;
    // Slight drift oversteer when handbraking or hard throttle in RWD
    if (input.handbrake && speedKmh > 25) {
      targetYawRate *= 1.55;
      targetYawRate += Math.sign(this.visualSteerAngle || this.yawRate) * 0.55;
    } else if (spec.drivetrain === 'RWD' && throttle > 0.7 && Math.abs(this.visualSteerAngle) > 0.14 && !options.tcsEnabled) {
      targetYawRate *= 1.16 * spec.driftTendency;
    }
    const maxYaw = input.handbrake ? 2.5 : 1.85;
    targetYawRate = THREE.MathUtils.clamp(targetYawRate * directionSign, -maxYaw, maxYaw);
    const yawResp = (input.handbrake ? 7.5 : 9.2) * (0.6 + tuning.diffLock * 0.45);
    this.yawRate = THREE.MathUtils.lerp(this.yawRate, targetYawRate * turnSpeedFactor, Math.min(1, dt * yawResp));

    // Integrate local velocity
    const aFwd = longForce / mass;
    const aLat = rawLatForce / mass;
    vFwd += aFwd * dt;
    vLat += aLat * dt;

    // Gentle damp on tiny residual drift when nearly stopped
    if (Math.hypot(vFwd, vLat) < 0.35 && throttle < 0.05) {
      vFwd *= 0.85;
      vLat *= 0.85;
      this.yawRate *= 0.7;
    }

    // Front wheel slip indicators for tire smoke/audio
    const latSlipRatio = THREE.MathUtils.clamp(Math.abs(vLat) / Math.max(8, speedMs * 0.55), 0, 1);
    this.wheelSlip[0] = Math.max(latSlipRatio * (brake > 0.3 ? 1.2 : 0.7), this.absActive ? 0.65 : 0);
    this.wheelSlip[1] = this.wheelSlip[0];
    this.wheelSlip[2] = Math.max(this.wheelSlip[2], input.handbrake && speedKmh > 18 ? 0.95 : latSlipRatio);
    this.wheelSlip[3] = this.wheelSlip[2];

    // Rotate yaw & reconstruct world velocity
    this.yaw += this.yawRate * dt;
    const nFwdX = Math.sin(this.yaw);
    const nFwdZ = Math.cos(this.yaw);
    const nRightX = -Math.cos(this.yaw);
    const nRightZ = Math.sin(this.yaw);

    this.vel.x = nFwdX * vFwd + nRightX * vLat;
    this.vel.z = nFwdZ * vFwd + nRightZ * vLat;

    // Integrate world position
    const dx = this.vel.x * dt;
    const dz = this.vel.z * dt;
    this.pos.x += dx;
    this.pos.z += dz;
    this.distanceDrivenM += Math.hypot(dx, dz);

    // Guardrail Boundary Enforcement (keeps bumpers from clipping through bridges/mountain rails!)
    if (ground.onRoad && ground.hasGuardrail) {
      const perp = Math.abs(Math.sin(this.yaw) * ground.roadNormalX + Math.cos(this.yaw) * ground.roadNormalZ);
      const effectiveHalfExtent = THREE.MathUtils.lerp(spec.dimensions.width * 0.52, spec.dimensions.length * 0.5, perp);
      const limit = Math.max(2.0, ground.roadHalfWidth - effectiveHalfExtent);
      if (Math.abs(ground.roadDistFromCenter) > limit) {
        const pushSign = Math.sign(ground.roadDistFromCenter);
        const penetration = Math.abs(ground.roadDistFromCenter) - limit;
        this.pos.x -= ground.roadNormalX * pushSign * penetration;
        this.pos.z -= ground.roadNormalZ * pushSign * penetration;
        // Reflect lateral velocity component along guardrail
        const vN = this.vel.x * ground.roadNormalX + this.vel.z * ground.roadNormalZ;
        if (vN * pushSign > 0) {
          this.vel.x -= ground.roadNormalX * vN * 1.25;
          this.vel.z -= ground.roadNormalZ * vN * 1.25;
          this.vel.multiplyScalar(0.92);
          const impact = Math.abs(vN);
          if (impact > 4.0) {
            this.damage = Math.min(1, this.damage + impact * 0.008);
            this.screenShake = Math.min(0.65, impact * 0.035);
            this.callbacks.onCollision?.(impact, this.pos.clone());
          }
        }
      }
    }

    // Building & Grandstand AABB Collisions
    const carRadius = spec.dimensions.width * 0.56;
    for (let i = 0; i < this.colliders.length; i++) {
      const c = this.colliders[i];
      if (this.pos.y > c.maxY) continue;
      const cx = THREE.MathUtils.clamp(this.pos.x, c.minX, c.maxX);
      const cz = THREE.MathUtils.clamp(this.pos.z, c.minZ, c.maxZ);
      const diffX = this.pos.x - cx;
      const diffZ = this.pos.z - cz;
      const distSq = diffX * diffX + diffZ * diffZ;
      if (distSq < carRadius * carRadius) {
        const dist = Math.sqrt(distSq) || 0.001;
        const nx = diffX / dist;
        const nz = diffZ / dist;
        this.pos.x += nx * (carRadius - dist + 0.02);
        this.pos.z += nz * (carRadius - dist + 0.02);
        const vn = this.vel.x * nx + this.vel.z * nz;
        if (vn < 0) {
          this.vel.x -= nx * vn * 1.45;
          this.vel.z -= nz * vn * 1.45;
          this.vel.multiplyScalar(0.75);
          const impact = Math.abs(vn);
          if (impact > 3) {
            this.damage = Math.min(1, this.damage + impact * 0.015);
            this.screenShake = Math.min(0.9, impact * 0.055);
            this.callbacks.onCollision?.(impact, new THREE.Vector3(cx, this.pos.y + 0.7, cz));
          }
        }
      }
    }

    // Keep car inside world island ocean boundary
    const distFromOrigin = Math.hypot(this.pos.x, this.pos.z);
    if (distFromOrigin > 1020) {
      const scale = 1020 / distFromOrigin;
      this.pos.x *= scale;
      this.pos.z *= scale;
      this.vel.multiplyScalar(0.6);
    }

    // Vertical suspension & ground height tracking
    const nextGround = this.roadNetwork.sampleGround(this.pos.x, this.pos.z, this.pos.y + 0.8);
    this.pos.y = THREE.MathUtils.lerp(this.pos.y, nextGround.height + tuning.rideHeight, Math.min(1, dt * 18));

    // Dynamic Body Pitch (squat/dive) & Roll (corner lean) spring-damper!
    const targetPitch = THREE.MathUtils.clamp(-aFwd * 0.0055 / tuning.stiffness, -0.075, 0.075);
    const targetRoll = THREE.MathUtils.clamp(aLat * 0.009 / (tuning.stiffness * (spec.rollStiffness / 14)), -0.11, 0.11);
    const stiff = 28 * tuning.stiffness;
    const damp = 7.2;
    this.pitchVel += ((targetPitch - this.pitch) * stiff - this.pitchVel * damp) * dt;
    this.rollVel += ((targetRoll - this.roll) * stiff - this.rollVel * damp) * dt;
    this.pitch += this.pitchVel * dt;
    this.roll += this.rollVel * dt;

    // Slight bump oscillation on gravel / curb
    const bumpMag = surfType === 'curb' ? 0.035 : surfType === 'gravel' ? 0.028 : 0;
    const bumpWave = bumpMag > 0 ? Math.sin(this.distanceDrivenM * 3.8) * bumpMag * Math.min(1, speedKmh / 45) : 0;

    // Per-wheel visual suspension travel
    const suspMax = spec.suspensionTravel;
    this.wheelCompression[0] = THREE.MathUtils.clamp(this.pitch * 0.8 + this.roll * 0.9 + bumpWave, -suspMax, suspMax);
    this.wheelCompression[1] = THREE.MathUtils.clamp(this.pitch * 0.8 - this.roll * 0.9 - bumpWave, -suspMax, suspMax);
    this.wheelCompression[2] = THREE.MathUtils.clamp(-this.pitch * 0.8 + this.roll * 0.9 - bumpWave, -suspMax, suspMax);
    this.wheelCompression[3] = THREE.MathUtils.clamp(-this.pitch * 0.8 - this.roll * 0.9 + bumpWave, -suspMax, suspMax);

    // Wheel spin angle
    this.wheelSpinAngle += (vFwd / spec.dimensions.wheelRadius) * dt;

    // Drift detection & scoring combo!
    const slipDeg = Math.abs(THREE.MathUtils.radToDeg(Math.atan2(vLat, Math.max(4, Math.abs(vFwd)))));
    this.driftAngleDeg = slipDeg;
    if (slipDeg > 13 && speedKmh > 32 && ground.onRoad && this.gear >= 1) {
      this.isDrifting = true;
      this.driftCooldown = 0.85;
      this.driftTimer += dt;
      this.driftCombo = Math.min(6, 1 + Math.floor(this.driftTimer / 1.8));
      this.driftPointsPending += slipDeg * speedKmh * dt * 0.24 * this.driftCombo;
    } else {
      this.isDrifting = false;
      if (this.driftPointsPending > 0) {
        this.driftCooldown -= dt;
        if (this.driftCooldown <= 0) {
          if (this.driftPointsPending >= 120) {
            this.callbacks.onDriftBank?.(Math.round(this.driftPointsPending), this.driftCombo);
          }
          this.driftPointsPending = 0;
          this.driftCombo = 1;
          this.driftTimer = 0;
        }
      }
    }
  }

  public getSpeedKmh(): number {
    return Math.hypot(this.vel.x, this.vel.z) * 3.6;
  }

  public getTelemetry(): VehicleTelemetry {
    const speedKmh = this.getSpeedKmh();
    const headingDeg = ((THREE.MathUtils.radToDeg(this.yaw) % 360) + 360) % 360;
    return {
      speedKmh,
      rpm: this.rpm,
      redlineRpm: this.spec.redlineRpm,
      gear: this.gear,
      gearLabel: this.gear === -1 ? 'R' : this.gear === 0 ? 'N' : String(this.gear),
      throttle: this.prevThrottle,
      brake: 0,
      handbrake: false,
      steerAngle: this.visualSteerAngle,
      turboBar: this.turboBar,
      nitro: (this.nitro / Math.max(1, this.nitroCapacity)) * 100,
      nitroActive: false,
      absActive: this.absActive,
      tcsActive: this.tcsActive,
      isDrifting: this.isDrifting,
      driftAngleDeg: this.driftAngleDeg,
      driftPointsPending: Math.round(this.driftPointsPending),
      driftCombo: this.driftCombo,
      damage: this.damage,
      surface: this.surface.surface,
      headingDeg,
      altitudeM: this.pos.y,
      biome: this.roadNetwork.getBiomeName(this.pos.x, this.pos.z),
      wheelSlip: [...this.wheelSlip] as [number, number, number, number],
    };
  }
}
