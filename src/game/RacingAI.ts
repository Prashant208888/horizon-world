import * as THREE from 'three';
import { RoadNetwork } from '../world/RoadNetwork';
import { TextureBundle } from '../world/TextureFactory';
import { VEHICLES } from '../data/vehicles';
import { buildVehicle, BuiltVehicle } from '../vehicles/VehicleBuilder';

export interface AIRacer {
  id: string;
  name: string;
  vehicle: BuiltVehicle;
  roadId: string;
  distance: number;
  startDistance: number;
  totalProgress: number;
  laneOffset: number;
  targetLaneOffset: number;
  baseSpeedMs: number;
  currentSpeedMs: number;
  finished: boolean;
  finishTimeSec: number;
  lap: number;
  pos: THREE.Vector3;
  yaw: number;
}

const RIVAL_NAMES = ['Kenji T.', 'Haruka S.', 'Marco V.', 'Elena R.', 'Sora K.'];
const RIVAL_COLORS = ['#ff491c', '#1d4ed8', '#f5be18', '#e2e8f0', '#2b7a78'];

export class RacingAI {
  public readonly group = new THREE.Group();
  public racers: AIRacer[] = [];

  constructor(
    private readonly roadNetwork: RoadNetwork,
    private readonly textures: TextureBundle
  ) {}

  public clear() {
    while (this.group.children.length > 0) {
      this.group.remove(this.group.children[0]);
    }
    this.racers = [];
  }

  public spawnForEvent(params: {
    roadId: string;
    count: number;
    startDistance: number;
    difficulty: 'easy' | 'medium' | 'hard';
    isDrag: boolean;
    playerClass: string;
  }) {
    this.clear();
    if (params.count <= 0) return;

    const road = this.roadNetwork.getRoad(params.roadId);
    const diffMult = params.difficulty === 'hard' ? 1.07 : params.difficulty === 'medium' ? 0.96 : 0.85;

    // Pick rivals matched to class flavor
    const pool = VEHICLES.filter((v) =>
      params.isDrag
        ? v.vehicleClass === 'Muscle' || v.vehicleClass === 'Supercar'
        : params.playerClass === 'Off-Road'
          ? v.vehicleClass === 'Off-Road' || v.vehicleClass === 'Rally'
          : v.vehicleClass !== 'Off-Road'
    );

    for (let i = 0; i < params.count; i++) {
      const spec = pool[(i * 3) % pool.length] || VEHICLES[i % VEHICLES.length];
      const built = buildVehicle(spec, this.textures, {
        color: RIVAL_COLORS[i % RIVAL_COLORS.length],
        finish: 'metallic',
        lowDetail: true,
      });
      this.group.add(built.root);

      const gridRow = params.isDrag ? 0 : Math.floor(i / 2);
      const gridSide = params.isDrag ? -3.4 : (i % 2 === 0 ? -3.4 : 3.4);
      // Stagger rivals cleanly ahead/beside on wide lane spacing so zero overlap with player!
      const d = params.isDrag
        ? params.startDistance
        : params.startDistance + (gridRow === 0 ? 7.5 : gridRow * 8.5 + 7.5);
      const lane = gridSide;
      const s = this.roadNetwork.sampleRoadAtDistance(params.roadId, d);
      const x = s.x + s.nx * lane;
      const z = s.z + s.nz * lane;
      const yaw = Math.atan2(s.tx, s.tz);
      built.root.position.set(x, s.y, z);
      built.root.rotation.set(0, yaw, 0);

      // Speed calibrated to car's actual top speed
      const baseSpeed = params.isDrag
        ? (spec.topSpeedKmh / 3.6) * 0.72 * diffMult
        : THREE.MathUtils.clamp((spec.topSpeedKmh / 3.6) * 0.62 * diffMult, 34, 72) * (0.94 + (i % 3) * 0.04);

      this.racers.push({
        id: `ai_${i}`,
        name: RIVAL_NAMES[i % RIVAL_NAMES.length],
        vehicle: built,
        roadId: params.roadId,
        distance: d,
        startDistance: params.startDistance,
        totalProgress: -gridRow * 8.5,
        laneOffset: lane,
        targetLaneOffset: lane,
        baseSpeedMs: baseSpeed,
        currentSpeedMs: 0,
        finished: false,
        finishTimeSec: 0,
        lap: 1,
        pos: new THREE.Vector3(x, s.y, z),
        yaw,
      });
    }
    void road;
  }

  public update(
    dt: number,
    frozen: boolean,
    elapsedSec: number,
    laps: number,
    isDrag: boolean,
    playerProgress: number,
    nightFactor: number
  ) {
    for (const r of this.racers) {
      const road = this.roadNetwork.getRoad(r.roadId);
      if (frozen) {
        r.vehicle.setLights(nightFactor > 0.25, true, false, 0);
        continue;
      }

      // Compute curvature ahead for realistic braking into corners!
      const sNow = this.roadNetwork.sampleRoadAtDistance(r.roadId, r.distance);
      const sAhead = this.roadNetwork.sampleRoadAtDistance(r.roadId, r.distance + 32);
      const dot = Math.max(-1, Math.min(1, sNow.tx * sAhead.tx + sNow.tz * sAhead.tz));
      const cornerSharpness = 1 - dot; // 0 = straight, 0.4+ = sharp turn

      let targetSpeed = isDrag
        ? Math.min(r.baseSpeedMs * 1.45, r.currentSpeedMs + 11.5 * dt + 22)
        : r.baseSpeedMs * THREE.MathUtils.clamp(1 - cornerSharpness * 2.1, 0.48, 1.08);

      // Gentle competitive rubber-banding (never unfair/psychic!)
      if (!isDrag && !r.finished) {
        const delta = playerProgress - r.totalProgress;
        if (delta > 65) targetSpeed *= 1.1;
        else if (delta < -90) targetSpeed *= 0.88;
      }

      const accel = isDrag ? 10.5 : 14;
      const braking = targetSpeed < r.currentSpeedMs - 3;
      r.currentSpeedMs = THREE.MathUtils.lerp(r.currentSpeedMs, targetSpeed, Math.min(1, dt * (braking ? 3.5 : accel * 0.14)));

      // Smooth lane shifting to avoid bunching
      if (!isDrag && Math.random() < dt * 0.25) {
        r.targetLaneOffset = (Math.random() - 0.5) * (road.def.width * 0.55);
      }
      r.laneOffset = THREE.MathUtils.lerp(r.laneOffset, r.targetLaneOffset, dt * 1.5);

      const move = r.currentSpeedMs * dt;
      r.distance += move;
      r.totalProgress += move;

      const targetDist = road.def.closed ? road.totalLength * laps : road.totalLength - 18;
      if (!r.finished && r.totalProgress >= targetDist) {
        r.finished = true;
        r.finishTimeSec = elapsedSec;
      }

      r.lap = Math.min(laps, 1 + Math.floor(Math.max(0, r.totalProgress) / road.totalLength));

      const s = this.roadNetwork.sampleRoadAtDistance(r.roadId, r.distance);
      r.pos.set(s.x + s.nx * r.laneOffset, s.y, s.z + s.nz * r.laneOffset);
      r.yaw = Math.atan2(s.tx, s.tz);

      r.vehicle.root.position.copy(r.pos);
      r.vehicle.root.rotation.set(0, r.yaw, 0);
      r.vehicle.setLights(nightFactor > 0.25 || s.isTunnel, braking, false, 0);

      for (const wm of r.vehicle.wheelSpinMeshes) {
        wm.rotation.x += (r.currentSpeedMs / 0.34) * dt;
      }
    }
  }

  /** Soft collision push against player vehicle so AI rivals never clip through player */
  public resolvePlayerCollision(
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    onImpact: (impact: number, point: THREE.Vector3) => void
  ) {
    const minDist = 3.0;
    for (const r of this.racers) {
      const dx = playerPos.x - r.pos.x;
      const dz = playerPos.z - r.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDist * minDist && d2 > 0.001) {
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;
        const push = minDist - d;
        playerPos.x += nx * push * 0.65;
        playerPos.z += nz * push * 0.65;
        r.pos.x -= nx * push * 0.35;
        r.pos.z -= nz * push * 0.35;
        const vn = playerVel.x * nx + playerVel.z * nz;
        if (vn < 0) {
          playerVel.x -= nx * vn * 1.25;
          playerVel.z -= nz * vn * 1.25;
          playerVel.multiplyScalar(0.92);
          if (Math.abs(vn) > 2.5) {
            onImpact(Math.abs(vn), r.pos.clone().add(new THREE.Vector3(0, 0.7, 0)));
          }
        }
      }
    }
  }
}
