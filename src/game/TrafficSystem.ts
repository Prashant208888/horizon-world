import * as THREE from 'three';
import { RoadNetwork } from '../world/RoadNetwork';
import { TextureBundle } from '../world/TextureFactory';
import { VEHICLES } from '../data/vehicles';
import { buildVehicle, BuiltVehicle } from '../vehicles/VehicleBuilder';

interface TrafficCar {
  mesh: BuiltVehicle;
  roadId: string;
  distance: number;
  speedMs: number;
  laneOffset: number; // +right / -left
  direction: 1 | -1;
  pos: THREE.Vector3;
}

const TRAFFIC_COLORS = ['#dce3e8', '#1e293b', '#334155', '#64748b', '#991b1b', '#1d4ed8', '#d97706', '#0f766e'];

export class TrafficSystem {
  public readonly group = new THREE.Group();
  private cars: TrafficCar[] = [];
  public enabled = true;

  constructor(
    private readonly roadNetwork: RoadNetwork,
    private readonly textures: TextureBundle
  ) {
    this.spawnTraffic(14);
  }

  public setCount(target: number) {
    this.group.visible = target > 0;
    this.enabled = target > 0;
    for (let i = 0; i < this.cars.length; i++) {
      this.cars[i].mesh.root.visible = i < target;
    }
  }

  private spawnTraffic(count: number) {
    const specs = [VEHICLES[0], VEHICLES[4], VEHICLES[6], VEHICLES[11], VEHICLES[18]];
    const roads = ['islandLoop', 'cityCross'];

    for (let i = 0; i < count; i++) {
      const roadId = i < 10 ? roads[0] : roads[1];
      const road = this.roadNetwork.getRoad(roadId);
      const spec = specs[i % specs.length];
      const color = TRAFFIC_COLORS[i % TRAFFIC_COLORS.length];
      const built = buildVehicle(spec, this.textures, { color, finish: 'metallic', lowDetail: true });
      this.group.add(built.root);

      const dir: 1 | -1 = i % 2 === 0 ? 1 : -1;
      const dist = (i / count) * road.totalLength;
      this.cars.push({
        mesh: built,
        roadId,
        distance: dist,
        speedMs: 13 + (i % 5) * 2.6,
        laneOffset: dir * 3.4,
        direction: dir,
        pos: new THREE.Vector3(),
      });
    }
  }

  public update(dt: number, playerPos: THREE.Vector3, nightFactor: number) {
    if (!this.enabled) return;
    const lightsOn = nightFactor > 0.25;

    for (const c of this.cars) {
      if (!c.mesh.root.visible) continue;
      const road = this.roadNetwork.getRoad(c.roadId);

      // Slow gently if player is right ahead
      const toPlayer = playerPos.distanceTo(c.pos);
      const speed = toPlayer < 16 ? c.speedMs * 0.35 : c.speedMs;

      c.distance += speed * c.direction * dt;
      if (road.def.closed) {
        c.distance = ((c.distance % road.totalLength) + road.totalLength) % road.totalLength;
      } else {
        if (c.distance > road.totalLength - 10) c.direction = -1;
        if (c.distance < 10) c.direction = 1;
        c.laneOffset = c.direction * 3.4;
      }

      const sample = this.roadNetwork.sampleRoadAtDistance(c.roadId, c.distance);
      const x = sample.x + sample.nx * c.laneOffset;
      const z = sample.z + sample.nz * c.laneOffset;
      c.pos.set(x, sample.y, z);

      c.mesh.root.position.copy(c.pos);
      const yaw = Math.atan2(sample.tx * c.direction, sample.tz * c.direction);
      c.mesh.root.rotation.set(0, yaw, 0);
      c.mesh.setLights(lightsOn || sample.isTunnel, toPlayer < 16, false, 0);

      // Spin wheels
      const spinDelta = (speed / 0.34) * dt;
      for (const wm of c.mesh.wheelSpinMeshes) {
        wm.rotation.x += spinDelta;
      }
    }
  }

  /** Soft collision push against player vehicle */
  public resolvePlayerCollision(
    playerPos: THREE.Vector3,
    playerVel: THREE.Vector3,
    onImpact: (impact: number, point: THREE.Vector3) => void
  ) {
    if (!this.enabled) return;
    const minDist = 2.9;
    for (const c of this.cars) {
      if (!c.mesh.root.visible) continue;
      const dx = playerPos.x - c.pos.x;
      const dz = playerPos.z - c.pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < minDist * minDist && d2 > 0.001) {
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;
        playerPos.x += nx * (minDist - d);
        playerPos.z += nz * (minDist - d);
        const vn = playerVel.x * nx + playerVel.z * nz;
        if (vn < 0) {
          playerVel.x -= nx * vn * 1.4;
          playerVel.z -= nz * vn * 1.4;
          playerVel.multiplyScalar(0.84);
          onImpact(Math.abs(vn) + 2, c.pos.clone().add(new THREE.Vector3(0, 0.8, 0)));
        }
      }
    }
  }
}
