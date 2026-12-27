import * as THREE from 'three';
import { TextureBundle } from './TextureFactory';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  grow: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  kind: 'smoke' | 'spark' | 'flame';
}

export class ParticleSystem {
  public readonly group = new THREE.Group();
  private readonly smokeMax = 260;
  private readonly sparkMax = 120;
  private readonly smokeParticles: Particle[] = [];
  private readonly sparkParticles: Particle[] = [];

  private readonly smokeGeo: THREE.BufferGeometry;
  private readonly smokePos: Float32Array;
  private readonly smokeCol: Float32Array;
  private readonly smokePoints: THREE.Points;

  private readonly sparkGeo: THREE.BufferGeometry;
  private readonly sparkPos: Float32Array;
  private readonly sparkCol: Float32Array;
  private readonly sparkPoints: THREE.Points;

  private readonly rainCount = 1400;
  private readonly rainGeo: THREE.BufferGeometry;
  private readonly rainPos: Float32Array;
  private readonly rainLines: THREE.LineSegments;
  public rainIntensity = 0;

  private smokeIdx = 0;
  private sparkIdx = 0;

  constructor(textures: TextureBundle) {
    // Smoke / Dust / Spray Points
    this.smokePos = new Float32Array(this.smokeMax * 3);
    this.smokeCol = new Float32Array(this.smokeMax * 3);
    for (let i = 0; i < this.smokeMax; i++) {
      this.smokeParticles.push({
        active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 1, size: 1, grow: 1, r: 1, g: 1, b: 1, alpha: 0, kind: 'smoke',
      });
      this.smokePos[i * 3 + 1] = -999;
    }
    this.smokeGeo = new THREE.BufferGeometry();
    this.smokeGeo.setAttribute('position', new THREE.BufferAttribute(this.smokePos, 3));
    this.smokeGeo.setAttribute('color', new THREE.BufferAttribute(this.smokeCol, 3));
    const smokeMat = new THREE.PointsMaterial({
      size: 2.3,
      map: textures.smokeSprite,
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.smokePoints = new THREE.Points(this.smokeGeo, smokeMat);
    this.smokePoints.frustumCulled = false;
    this.group.add(this.smokePoints);

    // Sparks & Exhaust Flames
    this.sparkPos = new Float32Array(this.sparkMax * 3);
    this.sparkCol = new Float32Array(this.sparkMax * 3);
    for (let i = 0; i < this.sparkMax; i++) {
      this.sparkParticles.push({
        active: false, x: 0, y: -999, z: 0, vx: 0, vy: 0, vz: 0,
        life: 0, maxLife: 0.4, size: 0.6, grow: 0, r: 1, g: 0.7, b: 0.2, alpha: 1, kind: 'spark',
      });
      this.sparkPos[i * 3 + 1] = -999;
    }
    this.sparkGeo = new THREE.BufferGeometry();
    this.sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3));
    this.sparkGeo.setAttribute('color', new THREE.BufferAttribute(this.sparkCol, 3));
    const sparkMat = new THREE.PointsMaterial({
      size: 0.42,
      map: textures.sparkSprite,
      vertexColors: true,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.sparkPoints = new THREE.Points(this.sparkGeo, sparkMat);
    this.sparkPoints.frustumCulled = false;
    this.group.add(this.sparkPoints);

    // Rain Streaks (LineSegments around camera)
    this.rainPos = new Float32Array(this.rainCount * 6);
    for (let i = 0; i < this.rainCount; i++) {
      const rx = (Math.random() - 0.5) * 90;
      const ry = Math.random() * 45;
      const rz = (Math.random() - 0.5) * 90;
      this.rainPos[i * 6] = rx;
      this.rainPos[i * 6 + 1] = ry;
      this.rainPos[i * 6 + 2] = rz;
      this.rainPos[i * 6 + 3] = rx;
      this.rainPos[i * 6 + 4] = ry - 1.5;
      this.rainPos[i * 6 + 5] = rz;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPos, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    this.rainLines = new THREE.LineSegments(this.rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.group.add(this.rainLines);
  }

  public emitSmoke(x: number, y: number, z: number, vx: number, vy: number, vz: number, r = 0.9, g = 0.92, b = 0.95, maxLife = 0.85) {
    const p = this.smokeParticles[this.smokeIdx];
    this.smokeIdx = (this.smokeIdx + 1) % this.smokeMax;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = 0;
    p.maxLife = maxLife;
    p.r = r;
    p.g = g;
    p.b = b;
  }

  public emitSpark(x: number, y: number, z: number, vx: number, vy: number, vz: number, isNitro = false) {
    const p = this.sparkParticles[this.sparkIdx];
    this.sparkIdx = (this.sparkIdx + 1) % this.sparkMax;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = 0;
    p.maxLife = isNitro ? 0.14 : 0.25 + Math.random() * 0.22;
    p.kind = isNitro ? 'flame' : 'spark';
    if (isNitro) {
      p.r = 0.25;
      p.g = 0.72;
      p.b = 1.0;
    } else {
      p.r = 1.0;
      p.g = 0.7 + Math.random() * 0.3;
      p.b = 0.25;
    }
  }

  public update(dt: number, focusPos: THREE.Vector3, qualityRainFactor = 1) {
    // Update smoke/dust
    for (let i = 0; i < this.smokeMax; i++) {
      const p = this.smokeParticles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.smokePos[i * 3 + 1] = -999;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vx *= 0.94;
      p.vz *= 0.94;
      p.vy += 0.7 * dt;
      const fade = 1 - p.life / p.maxLife;
      this.smokePos[i * 3] = p.x;
      this.smokePos[i * 3 + 1] = p.y;
      this.smokePos[i * 3 + 2] = p.z;
      this.smokeCol[i * 3] = p.r * fade;
      this.smokeCol[i * 3 + 1] = p.g * fade;
      this.smokeCol[i * 3 + 2] = p.b * fade;
    }
    this.smokeGeo.attributes.position.needsUpdate = true;
    this.smokeGeo.attributes.color.needsUpdate = true;

    // Update sparks/flames
    for (let i = 0; i < this.sparkMax; i++) {
      const p = this.sparkParticles[i];
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.sparkPos[i * 3 + 1] = -999;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.kind === 'spark') p.vy -= 14 * dt;
      const fade = 1 - p.life / p.maxLife;
      this.sparkPos[i * 3] = p.x;
      this.sparkPos[i * 3 + 1] = p.y;
      this.sparkPos[i * 3 + 2] = p.z;
      this.sparkCol[i * 3] = p.r * fade;
      this.sparkCol[i * 3 + 1] = p.g * fade;
      this.sparkCol[i * 3 + 2] = p.b * fade;
    }
    this.sparkGeo.attributes.position.needsUpdate = true;
    this.sparkGeo.attributes.color.needsUpdate = true;

    // Update rain streaks
    const rainMat = this.rainLines.material as THREE.LineBasicMaterial;
    const activeRain = this.rainIntensity * qualityRainFactor;
    rainMat.opacity = activeRain * 0.42;
    this.rainLines.visible = activeRain > 0.02;
    if (this.rainLines.visible) {
      const drawCount = Math.floor(this.rainCount * Math.min(1, qualityRainFactor));
      this.rainGeo.setDrawRange(0, drawCount * 2);
      const fall = 38 * dt;
      for (let i = 0; i < drawCount; i++) {
        let rx = this.rainPos[i * 6];
        let ry = this.rainPos[i * 6 + 1] - fall;
        let rz = this.rainPos[i * 6 + 2];
        if (ry < focusPos.y - 3 || Math.abs(rx - focusPos.x) > 48 || Math.abs(rz - focusPos.z) > 48) {
          rx = focusPos.x + (Math.random() - 0.5) * 90;
          ry = focusPos.y + 18 + Math.random() * 24;
          rz = focusPos.z + (Math.random() - 0.5) * 90;
        }
        this.rainPos[i * 6] = rx;
        this.rainPos[i * 6 + 1] = ry;
        this.rainPos[i * 6 + 2] = rz;
        this.rainPos[i * 6 + 3] = rx - 0.14;
        this.rainPos[i * 6 + 4] = ry - 1.55;
        this.rainPos[i * 6 + 5] = rz - 0.06;
      }
      this.rainGeo.attributes.position.needsUpdate = true;
    }
  }
}
