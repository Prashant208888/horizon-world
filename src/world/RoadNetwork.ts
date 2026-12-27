import * as THREE from 'three';
import { RoadSegment, SurfaceSample, SurfaceType } from '../types';

export interface RoadDef {
  id: string;
  closed: boolean;
  width: number;
  surface: SurfaceType;
  isCircuit?: boolean;
  samples: number;
  hasGuardrailDefault: boolean;
  points: [number, number, number][]; // [x, y, z]
  bridgeRanges?: [number, number][];  // [tStart, tEnd] 0..1
  tunnelRanges?: [number, number][];  // [tStart, tEnd] 0..1
}

export interface RoadCurveInfo {
  def: RoadDef;
  curve: THREE.CatmullRomCurve3;
  segments: RoadSegment[];
  totalLength: number;
}

export const WORLD_HALF = 1100;
export const GRID_RES = 221; // 10m per cell across 2200m
export const CELL_SIZE = (WORLD_HALF * 2) / (GRID_RES - 1);

export class RoadNetwork {
  public readonly roads = new Map<string, RoadCurveInfo>();
  public readonly allSegments: RoadSegment[] = [];
  private readonly spatialBuckets = new Map<number, RoadSegment[]>();
  private readonly bucketSize = 36;
  public readonly heightGrid: Float32Array;
  public readonly biomeGrid: Uint8Array; // 0=water, 1=sand, 2=grass, 3=city, 4=forest, 5=mountain

  constructor() {
    this.buildAllRoads();
    this.heightGrid = new Float32Array(GRID_RES * GRID_RES);
    this.biomeGrid = new Uint8Array(GRID_RES * GRID_RES);
    this.bakeTerrainGrid();
  }

  private buildAllRoads() {
    const defs: RoadDef[] = [
      // 1. Main Island Loop — connects Coastal Beach, Suspension Bridge, Sakura City, Cedar Forest, Village, Mountain Tunnel & Kuroi GP entry
      {
        id: 'islandLoop',
        closed: true,
        width: 15,
        surface: 'asphalt',
        samples: 340,
        hasGuardrailDefault: true,
        bridgeRanges: [[0.145, 0.27]], // West bay suspension bridge
        tunnelRanges: [[0.675, 0.745]], // South-East mountain tunnel
        points: [
          // Start at South-West Coastal Highway heading West -> North across bay bridge
          [-480, 3.6, 510],
          [-660, 3.8, 430],
          [-760, 4.4, 290],
          [-790, 9.5, 110],
          [-770, 14.2, -70],  // Bridge peak over Sakura Bay
          [-700, 10.2, -230],
          [-560, 4.6, -370],  // Entering Modern Japanese City (Sakura Bay)
          [-340, 4.4, -470],
          [-60, 4.6, -500],
          [220, 7.2, -460],   // Entering Cedar Forest & Countryside
          [480, 11.8, -360],  // Rural Village
          [680, 17.5, -180],
          [750, 26.0, 50],    // Ascending Mountain Touge
          [680, 32.0, 260],   // Mountain Tunnel zone
          [520, 24.5, 430],
          [280, 11.5, 530],   // Descending toward Kuroi GP
          [20, 4.6, 560],
          [-240, 3.8, 545],
        ],
      },
      // 2. Kuroi GP Racing Circuit (smooth closed loop in south-central basin)
      {
        id: 'circuitLoop',
        closed: true,
        width: 16,
        surface: 'asphalt',
        isCircuit: true,
        samples: 200,
        hasGuardrailDefault: true,
        points: [
          [-180, 4.5, 340],  // Start/Finish straight heading East
          [100, 4.5, 340],
          [240, 4.8, 285],   // Turn 1 fast sweeper
          [270, 5.4, 150],
          [175, 5.8, 60],    // Hairpin entry
          [45, 5.0, 110],
          [-45, 4.8, 30],    // Esses
          [-185, 4.8, 20],
          [-295, 4.6, 120],
          [-305, 4.5, 275],  // Final corner back to straight
        ],
      },
      // 3. Sakura Neon Boulevard (city straight / street race)
      {
        id: 'cityCross',
        closed: false,
        width: 18,
        surface: 'asphalt',
        samples: 140,
        hasGuardrailDefault: false,
        points: [
          [-640, 4.6, -340],
          [-470, 4.6, -320],
          [-300, 4.6, -290],
          [-140, 4.6, -250],
          [20, 4.8, -210],
          [170, 6.2, -165],
          [320, 8.8, -110],
          [460, 11.4, -50],
        ],
      },
      // 4. Mount Kuroi Drift Touge (scenic switchbacks up the eastern peak)
      {
        id: 'tougeBranch',
        closed: false,
        width: 12.5,
        surface: 'asphalt',
        samples: 160,
        hasGuardrailDefault: true,
        points: [
          [420, 11.0, 80],
          [530, 18.0, 35],
          [605, 26.0, -35],
          [535, 34.0, -105],
          [645, 43.0, -185],
          [790, 50.0, -120],
          [820, 58.0, -10],
          [745, 64.0, 110],
          [620, 68.0, 195],
        ],
      },
      // 5. Highland Dirt Rally Trail (unpaved gravel forest/countryside track)
      {
        id: 'offroadTrail',
        closed: false,
        width: 11.5,
        surface: 'gravel',
        samples: 160,
        hasGuardrailDefault: false,
        points: [
          [160, 6.2, -320],
          [245, 8.8, -245],
          [330, 11.4, -305],
          [425, 13.8, -220],
          [520, 15.2, -260],
          [610, 18.5, -350],
          [540, 19.2, -485],
          [390, 14.5, -555],
          [240, 11.2, -595],
          [90, 7.6, -540],
        ],
      },
      // 6. Bayfront 400m Drag Strip (reclaimed coastal straightaway)
      {
        id: 'dragStrip',
        closed: false,
        width: 17,
        surface: 'concrete',
        samples: 80,
        hasGuardrailDefault: true,
        points: [
          [-500, 3.6, 645],
          [-260, 3.6, 645],
          [-20, 3.6, 645],
        ],
      },
    ];

    let segId = 0;
    for (const def of defs) {
      const vecs = def.points.map(([x, y, z]) => new THREE.Vector3(x, y, z));
      const curve = new THREE.CatmullRomCurve3(vecs, def.closed, 'catmullrom', 0.45);
      const totalLength = curve.getLength();
      const segments: RoadSegment[] = [];
      let accum = 0;
      let prevPt = curve.getPointAt(0);

      for (let i = 0; i < def.samples; i++) {
        const t = def.closed ? i / def.samples : i / (def.samples - 1);
        const pt = curve.getPointAt(t);
        const tan = curve.getTangentAt(t).normalize();
        if (i > 0) accum += pt.distanceTo(prevPt);
        prevPt = pt;

        // Right perpendicular in XZ plane
        const lenXZ = Math.hypot(tan.x, tan.z) || 1;
        const txz = tan.x / lenXZ;
        const tzz = tan.z / lenXZ;
        const nx = -tzz;
        const nz = txz;

        const isBridge = (def.bridgeRanges || []).some(([a, b]) => t >= a && t <= b);
        const isTunnel = (def.tunnelRanges || []).some(([a, b]) => t >= a && t <= b);

        const seg: RoadSegment = {
          id: segId++,
          roadId: def.id,
          x: pt.x,
          y: pt.y,
          z: pt.z,
          tx: tan.x,
          ty: tan.y,
          tz: tan.z,
          nx,
          nz,
          width: def.width,
          surface: def.surface,
          distance: accum,
          totalLength,
          isBridge,
          isTunnel,
          hasGuardrail: def.hasGuardrailDefault && !isTunnel,
          isCircuit: !!def.isCircuit,
        };
        segments.push(seg);
        this.allSegments.push(seg);
        this.insertBucket(seg);
      }
      this.roads.set(def.id, { def, curve, segments, totalLength });
    }
  }

  private bucketKey(bx: number, bz: number): number {
    return (bx + 500) * 1000 + (bz + 500);
  }

  private insertBucket(seg: RoadSegment) {
    const r = Math.ceil(seg.width * 0.65) + 4;
    const minBx = Math.floor((seg.x - r) / this.bucketSize);
    const maxBx = Math.floor((seg.x + r) / this.bucketSize);
    const minBz = Math.floor((seg.z - r) / this.bucketSize);
    const maxBz = Math.floor((seg.z + r) / this.bucketSize);
    for (let bx = minBx; bx <= maxBx; bx++) {
      for (let bz = minBz; bz <= maxBz; bz++) {
        const k = this.bucketKey(bx, bz);
        let arr = this.spatialBuckets.get(k);
        if (!arr) {
          arr = [];
          this.spatialBuckets.set(k, arr);
        }
        arr.push(seg);
      }
    }
  }

  /** Fast procedural island elevation before road blending */
  private rawTerrainHeight(x: number, z: number): number {
    const dist = Math.hypot(x, z);
    // Island shoreline mask — wider toward east/north, bay carving on west
    const bayCarve = Math.exp(-(((x + 810) ** 2) / (230 ** 2) + ((z + 60) ** 2) / (280 ** 2))) * 16;
    const southCoast = Math.max(0, (z - 670) / 140) * 14;
    const outerFalloff = Math.max(0, (dist - 880) / 210);
    const islandMask = 1 - Math.min(1, outerFalloff * outerFalloff);

    let h = 4.2;
    // Gentle hills across the island
    h += Math.sin(x * 0.0042) * Math.cos(z * 0.0038) * 5.5;
    h += Math.sin((x + z) * 0.009) * 2.2;
    h += Math.cos((x - z * 0.7) * 0.017) * 1.1;

    // Eastern Mountain peak for Touge Pass & Tunnel
    const m1 = Math.exp(-(((x - 740) ** 2) / (300 ** 2) + ((z - 40) ** 2) / (340 ** 2))) * 64;
    const m2 = Math.exp(-(((x - 660) ** 2) / (240 ** 2) + ((z - 250) ** 2) / (230 ** 2))) * 44;
    const m3 = Math.exp(-(((x - 810) ** 2) / (220 ** 2) + ((z + 240) ** 2) / (220 ** 2))) * 32;
    h += m1 + m2 + m3;

    // Flatten Sakura Bay city basin (NW)
    const cityFlat = Math.exp(-(((x + 330) ** 2) / (290 ** 2) + ((z + 320) ** 2) / (200 ** 2)));
    h = h * (1 - cityFlat * 0.88) + 4.4 * (cityFlat * 0.88);

    // Flatten Kuroi GP Circuit plateau (south-central)
    const gpFlat = Math.exp(-(((x - 0) ** 2) / (320 ** 2) + ((z - 190) ** 2) / (210 ** 2)));
    h = h * (1 - gpFlat * 0.92) + 4.4 * (gpFlat * 0.92);

    // Flatten Drag Strip pier
    const dragFlat = Math.exp(-(((x + 260) ** 2) / (310 ** 2) + ((z - 645) ** 2) / (55 ** 2)));
    h = h * (1 - dragFlat * 0.95) + 3.4 * (dragFlat * 0.95);

    // Beach & Bay carving
    h -= bayCarve + southCoast;
    // Slight west beach slope
    if (x < -640 && z > 180) {
      h -= Math.min(10, ((-640 - x) / 140) * 6.5);
    }

    // Apply island outer ocean drop
    h = h * islandMask - 10 * (1 - islandMask);
    return h;
  }

  private findClosestRoadRaw(x: number, z: number, radius = 34): {
    seg: RoadSegment;
    dist: number;
    signedOffset: number;
  } | null {
    const r = Math.ceil(radius / this.bucketSize);
    const cbx = Math.floor(x / this.bucketSize);
    const cbz = Math.floor(z / this.bucketSize);
    let bestSeg: RoadSegment | null = null;
    let bestDistSq = radius * radius;
    let bestSigned = 0;

    for (let dx = -r; dx <= r; dx++) {
      for (let dz = -r; dz <= r; dz++) {
        const arr = this.spatialBuckets.get(this.bucketKey(cbx + dx, cbz + dz));
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          const s = arr[i];
          const px = x - s.x;
          const pz = z - s.z;
          const d2 = px * px + pz * pz;
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestSeg = s;
            bestSigned = px * s.nx + pz * s.nz;
          }
        }
      }
    }
    if (!bestSeg) return null;
    return { seg: bestSeg, dist: Math.sqrt(bestDistSq), signedOffset: bestSigned };
  }

  private bakeTerrainGrid() {
    for (let gz = 0; gz < GRID_RES; gz++) {
      const z = -WORLD_HALF + gz * CELL_SIZE;
      for (let gx = 0; gx < GRID_RES; gx++) {
        const x = -WORLD_HALF + gx * CELL_SIZE;
        let h = this.rawTerrainHeight(x, z);

        // Blend terrain cleanly to nearby roads (skip bridge so water shows beneath, raise over tunnel!)
        const near = this.findClosestRoadRaw(x, z, 36);
        if (near) {
          const { seg, dist } = near;
          const halfW = seg.width * 0.5;
          if (seg.isBridge) {
            // Ensure bay water sits beneath bridge
            h = Math.min(h, -4.5);
          } else if (seg.isTunnel) {
            // Keep terrain mound arched high above tunnel ceiling
            if (dist < halfW + 10) {
              h = Math.max(h, seg.y + 13.5);
            }
          } else {
            const inner = halfW + 2.5;
            const outer = halfW + 24;
            if (dist <= inner) {
              h = seg.y - 0.14;
            } else if (dist < outer) {
              const t = (dist - inner) / (outer - inner);
              const smooth = t * t * (3 - 2 * t);
              h = (seg.y - 0.14) * (1 - smooth) + h * smooth;
            }
          }
        }

        const idx = gz * GRID_RES + gx;
        this.heightGrid[idx] = h;

        // Biome classification for terrain vertex coloring
        let biome = 2; // grass
        if (h < -0.3) biome = 0; // water
        else if (h < 2.3 || (x < -580 && z > 180 && h < 4.5)) biome = 1; // sand
        else if (x < -50 && z < -170 && x > -680 && z > -550) biome = 3; // city
        else if (h > 25) biome = 5; // mountain rock
        else if (x > 120 && z < -150) biome = 4; // cedar forest
        this.biomeGrid[idx] = biome;
      }
    }
  }

  public getTerrainHeight(x: number, z: number): number {
    const fx = (x + WORLD_HALF) / CELL_SIZE;
    const fz = (z + WORLD_HALF) / CELL_SIZE;
    const x0 = Math.max(0, Math.min(GRID_RES - 2, Math.floor(fx)));
    const z0 = Math.max(0, Math.min(GRID_RES - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - x0));
    const tz = Math.max(0, Math.min(1, fz - z0));

    const h00 = this.heightGrid[z0 * GRID_RES + x0];
    const h10 = this.heightGrid[z0 * GRID_RES + x0 + 1];
    const h01 = this.heightGrid[(z0 + 1) * GRID_RES + x0];
    const h11 = this.heightGrid[(z0 + 1) * GRID_RES + x0 + 1];

    const h0 = h00 + (h10 - h00) * tx;
    const h1 = h01 + (h11 - h01) * tx;
    return h0 + (h1 - h0) * tz;
  }

  public getBiomeName(x: number, z: number): string {
    if (x < -640 && z > -240 && z < 160) return 'Sakura Bay Bridge';
    if (x < -60 && z < -160 && x > -660 && z > -550) return 'Sakura Neon District';
    if (z > 590 && x < 20 && x > -560) return 'Bayfront Drag Strip';
    if (x > -340 && x < 310 && z > 0 && z < 390) return 'Kuroi GP Circuit';
    if (x > 460 && z > 180 && z < 360) return 'Kuroi Mountain Tunnel';
    if (x > 400 && z > -200 && z < 280) return 'Mount Kuroi Touge';
    if (x > 160 && z <= -160) return 'Cedar Forest & Village';
    if (x < -420 && z >= 160) return 'Shonan Coast Highway';
    return 'Horizon Countryside';
  }

  /**
   * Single source of truth ground sampling used by VehiclePhysics & TrafficSystem.
   * Properly prioritizes road decks (including bridges over ocean & tunnels under mountain).
   */
  public sampleGround(x: number, z: number, currentY = 5): SurfaceSample {
    const terrainY = this.getTerrainHeight(x, z);
    const near = this.findClosestRoadRaw(x, z, 20);

    if (near) {
      const { seg, dist, signedOffset } = near;
      const halfW = seg.width * 0.5;
      const isOnDeck = dist <= halfW + 1.05;
      const heightMatches = Math.abs(currentY - seg.y) < 6.5 || seg.isBridge || seg.isTunnel;

      if (isOnDeck && (heightMatches || !seg.isTunnel)) {
        // Determine curb vs main surface
        let surf: SurfaceType = seg.surface;
        if (seg.isCircuit && Math.abs(signedOffset) > halfW - 1.35) {
          surf = 'curb';
        }
        // Compute road surface normal (cross tangent with right normal)
        const upX = -seg.ty * seg.nz;
        const upY = seg.tx * seg.nz - seg.tz * seg.nx;
        const upZ = seg.ty * seg.nx;
        const uLen = Math.hypot(upX, upY, upZ) || 1;
        // Ensure upward normal
        const sign = upY >= 0 ? 1 : -1;

        return {
          height: seg.y,
          normalX: (upX / uLen) * sign,
          normalY: (upY / uLen) * sign,
          normalZ: (upZ / uLen) * sign,
          surface: surf,
          onRoad: true,
          roadId: seg.roadId,
          roadDistFromCenter: signedOffset,
          roadHalfWidth: halfW,
          isBridge: seg.isBridge,
          isTunnel: seg.isTunnel,
          hasGuardrail: seg.hasGuardrail,
          roadNormalX: seg.nx,
          roadNormalZ: seg.nz,
          roadTangentX: seg.tx,
          roadTangentZ: seg.tz,
        };
      }
    }

    // Off-road terrain normal from finite differences
    const eps = 1.6;
    const hL = this.getTerrainHeight(x - eps, z);
    const hR = this.getTerrainHeight(x + eps, z);
    const hD = this.getTerrainHeight(x, z - eps);
    const hU = this.getTerrainHeight(x, z + eps);
    const nx = hL - hR;
    const ny = 2 * eps;
    const nz = hD - hU;
    const nLen = Math.hypot(nx, ny, nz) || 1;

    let surf: SurfaceType = 'grass';
    if (terrainY < -0.25) surf = 'water';
    else if (terrainY < 2.2 || (x < -560 && z > 180 && terrainY < 4.5)) surf = 'sand';
    else if (terrainY > 25) surf = 'gravel';

    return {
      height: Math.max(-1.2, terrainY),
      normalX: nx / nLen,
      normalY: ny / nLen,
      normalZ: nz / nLen,
      surface: surf,
      onRoad: false,
      roadId: null,
      roadDistFromCenter: near ? near.signedOffset : 999,
      roadHalfWidth: near ? near.seg.width * 0.5 : 0,
      isBridge: false,
      isTunnel: false,
      hasGuardrail: false,
      roadNormalX: near ? near.seg.nx : 1,
      roadNormalZ: near ? near.seg.nz : 0,
      roadTangentX: near ? near.seg.tx : 0,
      roadTangentZ: near ? near.seg.tz : 1,
    };
  }

  public getRoad(id: string): RoadCurveInfo {
    const r = this.roads.get(id);
    if (!r) throw new Error(`Unknown roadId: ${id}`);
    return r;
  }

  /** Helper to sample position/tangent/normal smoothly along any road spline */
  public sampleRoadAtDistance(roadId: string, distance: number): {
    x: number;
    y: number;
    z: number;
    tx: number;
    ty: number;
    tz: number;
    nx: number;
    nz: number;
    width: number;
    isBridge: boolean;
    isTunnel: boolean;
    t: number;
  } {
    const road = this.getRoad(roadId);
    let d = distance;
    if (road.def.closed) {
      d = ((d % road.totalLength) + road.totalLength) % road.totalLength;
    } else {
      d = Math.max(0, Math.min(road.totalLength - 0.01, d));
    }
    const t = d / road.totalLength;
    const pt = road.curve.getPointAt(t);
    const tan = road.curve.getTangentAt(t).normalize();
    const lenXZ = Math.hypot(tan.x, tan.z) || 1;
    const nx = -tan.z / lenXZ;
    const nz = tan.x / lenXZ;
    const isBridge = (road.def.bridgeRanges || []).some(([a, b]) => t >= a && t <= b);
    const isTunnel = (road.def.tunnelRanges || []).some(([a, b]) => t >= a && t <= b);

    return {
      x: pt.x,
      y: pt.y,
      z: pt.z,
      tx: tan.x,
      ty: tan.y,
      tz: tan.z,
      nx,
      nz,
      width: road.def.width,
      isBridge,
      isTunnel,
      t,
    };
  }
}
