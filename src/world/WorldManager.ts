import * as THREE from 'three';
import { CELL_SIZE, GRID_RES, RoadNetwork, WORLD_HALF } from './RoadNetwork';
import { TextureBundle } from './TextureFactory';
import { WeatherType } from '../types';
import { RACE_EVENTS } from '../data/events';

export interface BoxCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  maxY: number;
}

export class WorldManager {
  public readonly group = new THREE.Group();
  public readonly colliders: BoxCollider[] = [];
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fillLight: THREE.DirectionalLight;

  private readonly skyMesh: THREE.Mesh;
  private readonly skyUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uStarAlpha: { value: number };
  };
  private readonly oceanUniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uWaterColor: { value: THREE.Color };
    uSkyColor: { value: THREE.Color };
  };
  private readonly roadMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly lampMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly buildingMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly neonMaterials: THREE.MeshBasicMaterial[] = [];
  private readonly turbines: THREE.Object3D[] = [];
  private readonly eventBeacons: { id: string; group: THREE.Group; ring: THREE.Mesh; pillar: THREE.Mesh }[] = [];
  private readonly fog: THREE.FogExp2;
  private checkpointGroup = new THREE.Group();

  public timeOfDay = 16.4; // Golden hour start!
  public weather: WeatherType = 'clear';
  public nightFactor = 0; // 0 = bright day, 1 = deep night
  public roadWetness = 0; // 0 = dry, 1 = wet rain

  constructor(
    private readonly scene: THREE.Scene,
    private readonly roadNetwork: RoadNetwork,
    private readonly textures: TextureBundle
  ) {
    this.fog = new THREE.FogExp2('#c9d9eb', 0.00058);
    this.scene.fog = this.fog;

    // Sky dome with Rayleigh/Mie style horizon + stars + sun + moon
    this.skyUniforms = {
      uTopColor: { value: new THREE.Color('#1d4f91') },
      uHorizonColor: { value: new THREE.Color('#f4c7a0') },
      uSunDir: { value: new THREE.Vector3(0.6, 0.35, -0.7).normalize() },
      uSunColor: { value: new THREE.Color('#ffd8a3') },
      uStarAlpha: { value: 0.0 },
    };
    const skyGeo = new THREE.SphereGeometry(2800, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.skyUniforms,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uStarAlpha;
        varying vec3 vWorldDir;

        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }

        void main() {
          vec3 d = normalize(vWorldDir);
          float h = clamp(d.y, 0.0, 1.0);
          float grad = pow(h, 0.52);
          vec3 col = mix(uHorizonColor, uTopColor, grad);

          // Mie glow & sun disc
          float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
          col += uSunColor * pow(sunAmt, 12.0) * 0.42;
          col += uSunColor * smoothstep(0.997, 0.9993, sunAmt) * 2.2;

          // Subtle moon opposite sun at night
          float moonAmt = max(dot(d, -normalize(uSunDir)), 0.0);
          col += vec3(0.82, 0.88, 1.0) * smoothstep(0.9975, 0.9992, moonAmt) * uStarAlpha * 1.4;

          // Crisp starfield
          if (uStarAlpha > 0.02 && d.y > 0.04) {
            vec2 sp = floor(d.xz / (d.y + 0.12) * 170.0);
            float n = hash(sp);
            if (n > 0.994) {
              float tw = 0.65 + 0.35 * fract(n * 31.7);
              col += vec3(0.92, 0.95, 1.0) * uStarAlpha * smoothstep(0.04, 0.25, d.y) * tw;
            }
          }

          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.group.add(this.skyMesh);

    // Primary Sun/Moon Directional Light with Shadow Map
    this.sunLight = new THREE.DirectionalLight('#ffe4c4', 2.6);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 10;
    this.sunLight.shadow.camera.far = 420;
    const sc = 95;
    this.sunLight.shadow.camera.left = -sc;
    this.sunLight.shadow.camera.right = sc;
    this.sunLight.shadow.camera.top = sc;
    this.sunLight.shadow.camera.bottom = -sc;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.06;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Soft Hemisphere Bounce + Cool Rim Fill
    this.hemiLight = new THREE.HemisphereLight('#9ec5f0', '#485042', 0.95);
    this.scene.add(this.hemiLight);
    this.fillLight = new THREE.DirectionalLight('#7aa8e8', 0.45);
    this.fillLight.position.set(-120, 80, 140);
    this.scene.add(this.fillLight);

    // Animated Ocean Shader
    this.oceanUniforms = {
      uTime: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0.6, 0.35, -0.7).normalize() },
      uSunColor: { value: new THREE.Color('#ffd8a3') },
      uWaterColor: { value: new THREE.Color('#0c4f6e') },
      uSkyColor: { value: new THREE.Color('#8ec5eb') },
    };

    this.buildTerrain();
    this.buildOcean();
    this.buildRoads();
    this.buildBridgeDetails();
    this.buildTunnelShell();
    this.buildCircuitProps();
    this.buildCity();
    this.buildVillageAndTorii();
    this.buildForestAndDetails();
    this.buildWindTurbines();
    this.buildStreetlamps();
    this.buildEventBeacons();
    this.group.add(this.checkpointGroup);

    this.scene.add(this.group);
    this.updateAtmosphere(0, new THREE.Vector3(0, 4, 0));
  }

  private buildTerrain() {
    const geo = new THREE.PlaneGeometry(WORLD_HALF * 2, WORLD_HALF * 2, GRID_RES - 1, GRID_RES - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const col = new THREE.Color();

    for (let gz = 0; gz < GRID_RES; gz++) {
      for (let gx = 0; gx < GRID_RES; gx++) {
        const idx = gz * GRID_RES + gx;
        const h = this.roadNetwork.heightGrid[idx];
        const b = this.roadNetwork.biomeGrid[idx];
        pos.setY(idx, h);

        const jitter = ((Math.sin(gx * 12.9 + gz * 78.2) * 43758.5) % 1) * 0.04;
        if (b === 0) {
          col.setRGB(0.16, 0.24, 0.22); // wet seabed
        } else if (b === 1) {
          col.setRGB(0.76 + jitter, 0.69 + jitter, 0.52 + jitter); // warm beach sand
        } else if (b === 3) {
          col.setRGB(0.24 + jitter * 0.4, 0.26 + jitter * 0.4, 0.29 + jitter * 0.4); // urban concrete
        } else if (b === 5) {
          const rock = Math.min(1, (h - 22) / 38);
          col.setRGB(0.28 + rock * 0.14 + jitter, 0.31 + rock * 0.1 + jitter, 0.26 + rock * 0.12 + jitter);
        } else if (b === 4) {
          col.setRGB(0.16 + jitter, 0.30 + jitter, 0.15 + jitter); // deep cedar forest floor
        } else {
          col.setRGB(0.24 + jitter, 0.40 + jitter, 0.19 + jitter); // lush countryside grass
        }
        colors[idx * 3] = col.r;
        colors[idx * 3 + 1] = col.g;
        colors[idx * 3 + 2] = col.b;
      }
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      metalness: 0.04,
    });
    const terrain = new THREE.Mesh(geo, mat);
    terrain.receiveShadow = true;
    this.group.add(terrain);
  }

  private buildOcean() {
    const geo = new THREE.PlaneGeometry(5800, 5800, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      uniforms: this.oceanUniforms,
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec3 uWaterColor;
        uniform vec3 uSkyColor;
        varying vec3 vWorldPos;

        void main() {
          vec2 p = vWorldPos.xz;
          float w1 = sin(p.x * 0.08 + uTime * 1.1) * cos(p.y * 0.07 + uTime * 0.9);
          float w2 = sin((p.x * 0.14 - p.y * 0.11) + uTime * 1.7) * 0.5;
          float w3 = cos((p.x * 0.25 + p.y * 0.21) - uTime * 2.1) * 0.25;
          vec3 n = normalize(vec3((w1 + w2) * 0.12, 1.0, (w2 + w3) * 0.12));

          vec3 v = normalize(cameraPosition - vWorldPos);
          float fresnel = pow(1.0 - max(dot(v, n), 0.0), 3.2);
          vec3 base = mix(uWaterColor, uSkyColor, clamp(fresnel * 0.85, 0.08, 0.88));

          vec3 r = reflect(-normalize(uSunDir), n);
          float spec = pow(max(dot(v, r), 0.0), 90.0);
          base += uSunColor * spec * 1.45;

          float dist = length(vWorldPos.xz - cameraPosition.xz);
          float fogAmt = 1.0 - exp(-pow(dist * 0.00052, 2.0));
          base = mix(base, uSkyColor, clamp(fogAmt, 0.0, 0.92));

          gl_FragColor = vec4(base, 0.92);
        }
      `,
    });
    const water = new THREE.Mesh(geo, mat);
    water.position.y = 0.0;
    this.group.add(water);
  }

  private buildRoads() {
    for (const [, info] of this.roadNetwork.roads) {
      const segs = info.segments;
      const count = info.def.closed ? segs.length + 1 : segs.length;
      const positions = new Float32Array(count * 2 * 3);
      const uvs = new Float32Array(count * 2 * 2);
      const indices: number[] = [];

      const halfW = info.def.width * 0.5;
      const tileMeters = 18;
      let accum = 0;

      for (let i = 0; i < count; i++) {
        const s = segs[i % segs.length];
        if (i === segs.length && info.def.closed) {
          accum = info.totalLength;
        } else {
          accum = s.distance;
        }

        const lx = s.x - s.nx * halfW;
        const lz = s.z - s.nz * halfW;
        const rx = s.x + s.nx * halfW;
        const rz = s.z + s.nz * halfW;

        const vi = i * 2;
        positions[vi * 3] = lx;
        positions[vi * 3 + 1] = s.y + 0.05;
        positions[vi * 3 + 2] = lz;
        positions[(vi + 1) * 3] = rx;
        positions[(vi + 1) * 3 + 1] = s.y + 0.05;
        positions[(vi + 1) * 3 + 2] = rz;

        const vCoord = accum / tileMeters;
        uvs[vi * 2] = 0;
        uvs[vi * 2 + 1] = vCoord;
        uvs[(vi + 1) * 2] = 1;
        uvs[(vi + 1) * 2 + 1] = vCoord;

        if (i < count - 1) {
          const a = vi;
          const b = vi + 1;
          const c = vi + 2;
          const d = vi + 3;
          indices.push(a, c, b, b, c, d);
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();

      const isGravel = info.def.surface === 'gravel';
      const isCircuit = !!info.def.isCircuit;

      const map = isGravel
        ? this.textures.gravelMap
        : isCircuit
          ? this.textures.circuitMap
          : this.textures.asphaltMap;

      const mat = new THREE.MeshStandardMaterial({
        map,
        bumpMap: isGravel ? this.textures.gravelBump : this.textures.asphaltBump,
        bumpScale: isGravel ? 0.14 : 0.05,
        roughnessMap: isGravel ? undefined : this.textures.asphaltRough,
        roughness: isGravel ? 0.94 : 0.72,
        metalness: isGravel ? 0.02 : 0.08,
        side: THREE.DoubleSide,
      });
      if (!isGravel) this.roadMaterials.push(mat);

      const mesh = new THREE.Mesh(geo, mat);
      mesh.receiveShadow = true;
      this.group.add(mesh);

      // Guardrails along outer edges for elevated roads & touge
      if (info.def.hasGuardrailDefault && info.def.id !== 'dragStrip') {
        this.buildGuardrails(segs, halfW + 0.55);
      }

      // Solid underside skirt on bridges so deck looks thick & structural
      if (info.def.bridgeRanges && info.def.bridgeRanges.length > 0) {
        const bPos: number[] = [];
        const bIdx: number[] = [];
        let k = 0;
        for (let i = 0; i < segs.length - 1; i++) {
          const s0 = segs[i];
          const s1 = segs[i + 1];
          if (!s0.isBridge && !s1.isBridge) continue;
          const deckDepth = 1.4;
          for (const side of [-1, 1]) {
            const o = side * (halfW + 0.6);
            bPos.push(
              s0.x + s0.nx * o, s0.y + 0.08, s0.z + s0.nz * o,
              s1.x + s1.nx * o, s1.y + 0.08, s1.z + s1.nz * o,
              s0.x + s0.nx * o, s0.y - deckDepth, s0.z + s0.nz * o,
              s1.x + s1.nx * o, s1.y - deckDepth, s1.z + s1.nz * o,
            );
            bIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
            k += 4;
          }
        }
        if (bPos.length > 0) {
          const bGeo = new THREE.BufferGeometry();
          bGeo.setAttribute('position', new THREE.Float32BufferAttribute(bPos, 3));
          bGeo.setIndex(bIdx);
          bGeo.computeVertexNormals();
          const bMesh = new THREE.Mesh(
            bGeo,
            new THREE.MeshStandardMaterial({ color: '#9aa5b1', roughness: 0.65, metalness: 0.25, side: THREE.DoubleSide })
          );
          this.group.add(bMesh);
        }
      }
    }
  }

  private buildGuardrails(segs: { x: number; y: number; z: number; nx: number; nz: number; isTunnel: boolean; isCircuit: boolean }[], offset: number) {
    const railMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.6, roughness: 0.35 });
    const step = 3;
    const dummy = new THREE.Object3D();
    const validPairs: { x: number; y: number; z: number; len: number; yaw: number }[] = [];

    for (let i = 0; i < segs.length - step; i += step) {
      const a = segs[i];
      const b = segs[i + step];
      if (a.isTunnel || b.isTunnel) continue;
      // Sparse guardrails on circuit straight so grandstands remain visible
      if (a.isCircuit && i < 20) continue;
      for (const side of [-1, 1]) {
        const ax = a.x + a.nx * offset * side;
        const az = a.z + a.nz * offset * side;
        const bx = b.x + b.nx * offset * side;
        const bz = b.z + b.nz * offset * side;
        const mx = (ax + bx) * 0.5;
        const my = (a.y + b.y) * 0.5 + 0.55;
        const mz = (az + bz) * 0.5;
        const dx = bx - ax;
        const dz = bz - az;
        validPairs.push({ x: mx, y: my, z: mz, len: Math.hypot(dx, dz), yaw: Math.atan2(dx, dz) });
      }
    }
    if (validPairs.length === 0) return;
    const railGeo = new THREE.BoxGeometry(0.18, 0.36, 1);
    const inst = new THREE.InstancedMesh(railGeo, railMat, validPairs.length);
    validPairs.forEach((p, idx) => {
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.set(1, 1, p.len + 0.2);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    this.group.add(inst);
  }

  private buildBridgeDetails() {
    const road = this.roadNetwork.getRoad('islandLoop');
    const towerMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.45, metalness: 0.3 });
    const cableMat = new THREE.MeshStandardMaterial({ color: '#c43129', roughness: 0.4, metalness: 0.55 });
    const pierMat = new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.85 });

    const bridgeSegs = road.segments.filter((s) => s.isBridge);
    if (bridgeSegs.length < 4) return;

    // Two grand suspension pylons at 1/3 and 2/3 along bridge
    const towerIndices = [Math.floor(bridgeSegs.length * 0.3), Math.floor(bridgeSegs.length * 0.7)];
    const cablePtsLeft: THREE.Vector3[] = [];
    const cablePtsRight: THREE.Vector3[] = [];

    const startS = bridgeSegs[0];
    cablePtsLeft.push(new THREE.Vector3(startS.x - startS.nx * 8.6, startS.y + 1.5, startS.z - startS.nz * 8.6));
    cablePtsRight.push(new THREE.Vector3(startS.x + startS.nx * 8.6, startS.y + 1.5, startS.z + startS.nz * 8.6));

    for (const idx of towerIndices) {
      const s = bridgeSegs[idx];
      const yaw = Math.atan2(s.tx, s.tz);
      const pylon = new THREE.Group();
      pylon.position.set(s.x, s.y, s.z);
      pylon.rotation.y = yaw;

      // Left and right legs down into ocean
      for (const side of [-8.6, 8.6]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(2.0, 56, 2.2), towerMat);
        leg.position.set(side, 14, 0);
        leg.castShadow = true;
        pylon.add(leg);
        const pier = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 3.0, 20, 8), pierMat);
        pier.position.set(side, -16, 0);
        pylon.add(pier);
      }
      // Crossbeams (iconic Akashi / Rainbow Bridge red-white accent)
      for (const cy of [22, 36]) {
        const beam = new THREE.Mesh(new THREE.BoxGeometry(19, 2.2, 1.8), cableMat);
        beam.position.set(0, cy, 0);
        pylon.add(beam);
      }
      this.group.add(pylon);

      cablePtsLeft.push(new THREE.Vector3(s.x - s.nx * 8.6, s.y + 40, s.z - s.nz * 8.6));
      cablePtsRight.push(new THREE.Vector3(s.x + s.nx * 8.6, s.y + 40, s.z + s.nz * 8.6));
    }

    const endS = bridgeSegs[bridgeSegs.length - 1];
    cablePtsLeft.push(new THREE.Vector3(endS.x - endS.nx * 8.6, endS.y + 1.5, endS.z - endS.nz * 8.6));
    cablePtsRight.push(new THREE.Vector3(endS.x + endS.nx * 8.6, endS.y + 1.5, endS.z + endS.nz * 8.6));

    // Curved catenary suspension cables
    for (const pts of [cablePtsLeft, cablePtsRight]) {
      const mid = pts[1].clone().lerp(pts[2], 0.5);
      mid.y -= 17;
      const curve = new THREE.CatmullRomCurve3([pts[0], pts[1], mid, pts[2], pts[3]]);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.34, 6, false), cableMat);
      this.group.add(tube);
    }
  }

  private buildTunnelShell() {
    const road = this.roadNetwork.getRoad('islandLoop');
    const tunnelSegs = road.segments.filter((s) => s.isTunnel);
    if (tunnelSegs.length < 2) return;

    const wallMat = new THREE.MeshStandardMaterial({
      map: this.textures.tunnelWallMap,
      roughness: 0.85,
      side: THREE.BackSide,
    });
    const portalMat = new THREE.MeshStandardMaterial({ color: '#4c525c', roughness: 0.8 });
    const lightMat = new THREE.MeshBasicMaterial({ color: '#ffd384' });

    const pts = tunnelSegs.map((s) => new THREE.Vector3(s.x, s.y + 0.6, s.z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeGeo = new THREE.TubeGeometry(curve, 28, 9.2, 12, false);
    const shell = new THREE.Mesh(tubeGeo, wallMat);
    this.group.add(shell);

    // Entry & exit stone portals + glowing warm ceiling strips
    for (let i = 0; i < tunnelSegs.length; i += 3) {
      const s = tunnelSegs[i];
      const strip = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.2, 4.2), lightMat);
      strip.position.set(s.x, s.y + 8.1, s.z);
      strip.rotation.y = Math.atan2(s.tx, s.tz);
      this.group.add(strip);
    }
    for (const endSeg of [tunnelSegs[0], tunnelSegs[tunnelSegs.length - 1]]) {
      const portal = new THREE.Mesh(new THREE.BoxGeometry(22, 13, 2.2), portalMat);
      portal.position.set(endSeg.x, endSeg.y + 5.8, endSeg.z);
      portal.rotation.y = Math.atan2(endSeg.tx, endSeg.tz);
      // Hollow look via darker rim frame
      const frame = new THREE.Mesh(new THREE.TorusGeometry(8.8, 1.4, 8, 16, Math.PI), portalMat);
      frame.position.set(endSeg.x, endSeg.y + 0.3, endSeg.z);
      frame.rotation.y = Math.atan2(endSeg.tx, endSeg.tz);
      this.group.add(frame);
      void portal;
    }
  }

  private buildCircuitProps() {
    const road = this.roadNetwork.getRoad('circuitLoop');
    const segs = road.segments;
    const halfW = road.def.width * 0.5;

    // Red/white rumble curbs on corners
    const curbMat = new THREE.MeshStandardMaterial({ map: this.textures.curbMap, roughness: 0.78 });
    const dummy = new THREE.Object3D();
    const curbList: { x: number; y: number; z: number; yaw: number }[] = [];
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (i % 2 !== 0) continue;
      for (const side of [-1, 1]) {
        curbList.push({
          x: s.x + s.nx * (halfW - 0.15) * side,
          y: s.y + 0.08,
          z: s.z + s.nz * (halfW - 0.15) * side,
          yaw: Math.atan2(s.tx, s.tz),
        });
      }
    }
    const curbGeo = new THREE.BoxGeometry(1.4, 0.1, 7.6);
    const curbInst = new THREE.InstancedMesh(curbGeo, curbMat, curbList.length);
    curbList.forEach((c, idx) => {
      dummy.position.set(c.x, c.y, c.z);
      dummy.rotation.set(0, c.yaw, 0);
      dummy.updateMatrix();
      curbInst.setMatrixAt(idx, dummy.matrix);
    });
    curbInst.instanceMatrix.needsUpdate = true;
    curbInst.receiveShadow = true;
    this.group.add(curbInst);

    // Grand Start/Finish Gantry at segment 12 (straight)
    const s = segs[10];
    const gantry = new THREE.Group();
    gantry.position.set(s.x, s.y, s.z);
    gantry.rotation.y = Math.atan2(s.tx, s.tz);
    const metalMat = new THREE.MeshStandardMaterial({ color: '#1e2229', metalness: 0.65, roughness: 0.35 });
    for (const side of [-10.2, 10.2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(1.2, 9.2, 1.4), metalMat);
      post.position.set(side, 4.6, 0);
      post.castShadow = true;
      gantry.add(post);
    }
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(22.2, 3.6, 1.2),
      new THREE.MeshStandardMaterial({ map: this.textures.gantryBanner, emissive: '#ffffff', emissiveMap: this.textures.gantryBanner, emissiveIntensity: 0.35 })
    );
    board.position.set(0, 8.2, 0);
    gantry.add(board);
    this.group.add(gantry);

    // Checkered start line strip on road
    const stripGeo = new THREE.PlaneGeometry(15.5, 3.2);
    stripGeo.rotateX(-Math.PI / 2);
    const strip = new THREE.Mesh(
      stripGeo,
      new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.6 })
    );
    strip.position.set(s.x, s.y + 0.08, s.z);
    strip.rotation.y = Math.atan2(s.tx, s.tz);
    this.group.add(strip);

    // Spectator Grandstands & Pit Building along South Straight
    const gsMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.65 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', roughness: 0.4 });
    for (const gx of [-110, -25, 60]) {
      const stand = new THREE.Group();
      stand.position.set(gx, 4.4, 372);
      const base = new THREE.Mesh(new THREE.BoxGeometry(58, 9, 18), gsMat);
      base.position.y = 4.5;
      base.castShadow = true;
      base.receiveShadow = true;
      stand.add(base);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(60, 1.2, 22), roofMat);
      canopy.position.set(0, 13.5, -2);
      canopy.rotation.x = 0.08;
      stand.add(canopy);
      this.group.add(stand);
      this.colliders.push({ minX: gx - 29, maxX: gx + 29, minZ: 363, maxZ: 381, maxY: 18 });
    }
  }

  private buildCity() {
    let seed = 918273;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const roofMat = new THREE.MeshStandardMaterial({ color: '#1e242e', roughness: 0.75 });
    const neonMats = this.textures.neonSigns.map((tex) => {
      const m = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
      this.neonMaterials.push(m);
      return m;
    });

    this.textures.buildingMaps.forEach((bm) => {
      const m = new THREE.MeshStandardMaterial({
        map: bm.map,
        emissive: new THREE.Color('#ffffff'),
        emissiveMap: bm.emissive,
        emissiveIntensity: 0.2,
        roughness: 0.35,
        metalness: 0.45,
      });
      this.buildingMaterials.push(m);
    });

    const placed: { x: number; z: number; w: number; d: number }[] = [];

    for (let attempt = 0; attempt < 220 && placed.length < 58; attempt++) {
      const bx = -610 + rand() * 540;
      const bz = -470 + rand() * 290;
      const w = 22 + rand() * 28;
      const d = 22 + rand() * 28;
      const h = 28 + Math.pow(rand(), 1.35) * 98;

      // Ensure clear of roads
      const near = this.roadNetwork.sampleGround(bx, bz, 4.6);
      if (near.onRoad || Math.abs(near.roadDistFromCenter) < near.roadHalfWidth + Math.max(w, d) * 0.65 + 4) {
        continue;
      }
      // Also check distance to neighboring buildings
      let overlap = false;
      for (const p of placed) {
        if (Math.abs(bx - p.x) < (w + p.w) * 0.62 && Math.abs(bz - p.z) < (d + p.d) * 0.62) {
          overlap = true;
          break;
        }
      }
      if (overlap) continue;

      const groundY = this.roadNetwork.getTerrainHeight(bx, bz);
      if (groundY < 2.5) continue;

      placed.push({ x: bx, z: bz, w, d });

      const mat = this.buildingMaterials[Math.floor(rand() * this.buildingMaterials.length)];
      const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      body.position.set(bx, groundY + h * 0.5, bz);
      body.castShadow = h < 85;
      body.receiveShadow = true;
      this.group.add(body);

      // Rooftop mechanical crown
      const crown = new THREE.Mesh(new THREE.BoxGeometry(w * 0.55, 3.5 + rand() * 4, d * 0.55), roofMat);
      crown.position.set(bx, groundY + h + 2, bz);
      this.group.add(crown);

      // Vertical Japanese Neon Sign on face facing city boulevard
      if (rand() < 0.72) {
        const signMat = neonMats[Math.floor(rand() * neonMats.length)];
        const signH = 12 + rand() * 14;
        const signW = signH * 0.34;
        const sign = new THREE.Mesh(new THREE.PlaneGeometry(signW, signH), signMat);
        sign.position.set(bx + (rand() > 0.5 ? w * 0.5 + 1.2 : -w * 0.5 - 1.2), groundY + 11 + rand() * Math.min(24, h * 0.4), bz + (rand() - 0.5) * d * 0.5);
        sign.rotation.y = rand() > 0.5 ? 0 : Math.PI * 0.5;
        this.group.add(sign);
      }

      // Red aviation warning beacon on tall towers
      if (h > 65) {
        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(0.9, 6, 6),
          new THREE.MeshBasicMaterial({ color: '#ff2b2b' })
        );
        beacon.position.set(bx, groundY + h + 6.5, bz);
        this.group.add(beacon);
      }

      this.colliders.push({
        minX: bx - w * 0.5,
        maxX: bx + w * 0.5,
        minZ: bz - d * 0.5,
        maxZ: bz + d * 0.5,
        maxY: groundY + h,
      });
    }
  }

  private buildVillageAndTorii() {
    // Iconic Giant Red Torii Gate welcoming drivers into Cedar Forest & Village
    const road = this.roadNetwork.getRoad('islandLoop');
    const gateSeg = road.segments[Math.floor(road.segments.length * 0.52)];
    const torii = new THREE.Group();
    torii.position.set(gateSeg.x, gateSeg.y, gateSeg.z);
    torii.rotation.y = Math.atan2(gateSeg.tx, gateSeg.tz);
    const redMat = new THREE.MeshStandardMaterial({ color: '#b91c1c', roughness: 0.45 });
    const darkMat = new THREE.MeshStandardMaterial({ color: '#1e1b18', roughness: 0.65 });
    for (const side of [-8.8, 8.8]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.65, 0.78, 12.2, 10), redMat);
      pillar.position.set(side, 6.1, 0);
      pillar.castShadow = true;
      torii.add(pillar);
    }
    const beamLow = new THREE.Mesh(new THREE.BoxGeometry(20.5, 0.9, 0.9), redMat);
    beamLow.position.set(0, 9.8, 0);
    torii.add(beamLow);
    const beamTop = new THREE.Mesh(new THREE.BoxGeometry(23.6, 1.15, 1.4), redMat);
    beamTop.position.set(0, 11.9, 0);
    torii.add(beamTop);
    const cap = new THREE.Mesh(new THREE.BoxGeometry(24.6, 0.55, 1.8), darkMat);
    cap.position.set(0, 12.7, 0);
    torii.add(cap);
    this.group.add(torii);

    // Traditional Japanese Village Houses around NE rural district
    const plasterMat = new THREE.MeshStandardMaterial({ color: '#dfd6c7', roughness: 0.88 });
    const tileRoofMat = new THREE.MeshStandardMaterial({ color: '#2b303a', roughness: 0.72 });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#5c4033', roughness: 0.85 });

    const houseCoords: [number, number][] = [
      [420, -400], [455, -390], [500, -415], [535, -340], [440, -325],
      [390, -355], [475, -305], [565, -390], [340, -430], [295, -495],
      [600, -295], [375, -495],
    ];
    for (const [hx, hz] of houseCoords) {
      const s = this.roadNetwork.sampleGround(hx, hz, 12);
      if (s.onRoad || Math.abs(s.roadDistFromCenter) < s.roadHalfWidth + 8) continue;
      const house = new THREE.Group();
      house.position.set(hx, s.height, hz);
      house.rotation.y = ((hx * 7 + hz * 3) % 628) / 100;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(10, 4.8, 8), plasterMat);
      wall.position.y = 2.4;
      wall.castShadow = true;
      wall.receiveShadow = true;
      house.add(wall);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(8.2, 3.6, 4), tileRoofMat);
      roof.position.y = 6.5;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      house.add(roof);
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.8, 2.6, 0.2), woodMat);
      door.position.set(0, 1.3, 4.05);
      house.add(door);
      this.group.add(house);
      this.colliders.push({ minX: hx - 5, maxX: hx + 5, minZ: hz - 4, maxZ: hz + 4, maxY: s.height + 8 });
    }
  }

  private buildForestAndDetails() {
    let seed = 424242;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const cedarMatrices: THREE.Matrix4[] = [];
    const sakuraMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < 1600; i++) {
      const x = -820 + rand() * 1680;
      const z = -760 + rand() * 1440;
      const dist = Math.hypot(x, z);
      if (dist > 870) continue;

      // Avoid city center, drag strip & GP infield/grandstands
      if (x < -80 && x > -650 && z < -180 && z > -510) continue;
      if (x > -340 && x < 290 && z > -10 && z < 415) continue;

      const sample = this.roadNetwork.sampleGround(x, z, 20);
      if (sample.onRoad || sample.height < 2.6 || sample.height > 54) continue;
      if (Math.abs(sample.roadDistFromCenter) < sample.roadHalfWidth + 8.5) continue;

      const isSakura = rand() < 0.16 && sample.height < 26;
      const sc = 0.78 + rand() * 0.85;
      dummy.position.set(x, sample.height - 0.3, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(sc, sc * (0.9 + rand() * 0.35), sc);
      dummy.updateMatrix();
      if (isSakura) sakuraMatrices.push(dummy.matrix.clone());
      else cedarMatrices.push(dummy.matrix.clone());
    }

    const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 4.5, 5);
    trunkGeo.translate(0, 2.25, 0);
    const trunkMat = new THREE.MeshStandardMaterial({ color: '#4d382a', roughness: 0.92 });

    // Instanced Multi-Tiered Cedar Trees (layered foliage reads much more realistically!)
    if (cedarMatrices.length > 0) {
      const cedarTrunk = new THREE.InstancedMesh(trunkGeo, trunkMat, cedarMatrices.length);
      const tier1Geo = new THREE.ConeGeometry(3.3, 6.2, 7);
      tier1Geo.translate(0, 6.2, 0);
      const tier2Geo = new THREE.ConeGeometry(2.45, 5.8, 7);
      tier2Geo.translate(0, 9.4, 0);
      const tier3Geo = new THREE.ConeGeometry(1.55, 4.6, 7);
      tier3Geo.translate(0, 12.2, 0);
      const cedarCrownMat = new THREE.MeshStandardMaterial({ color: '#1f4224', roughness: 0.88 });
      const cedarCrownMatTop = new THREE.MeshStandardMaterial({ color: '#27522c', roughness: 0.86 });
      const t1 = new THREE.InstancedMesh(tier1Geo, cedarCrownMat, cedarMatrices.length);
      const t2 = new THREE.InstancedMesh(tier2Geo, cedarCrownMat, cedarMatrices.length);
      const t3 = new THREE.InstancedMesh(tier3Geo, cedarCrownMatTop, cedarMatrices.length);
      cedarMatrices.forEach((m, i) => {
        cedarTrunk.setMatrixAt(i, m);
        t1.setMatrixAt(i, m);
        t2.setMatrixAt(i, m);
        t3.setMatrixAt(i, m);
      });
      cedarTrunk.instanceMatrix.needsUpdate = true;
      t1.instanceMatrix.needsUpdate = true;
      t2.instanceMatrix.needsUpdate = true;
      t3.instanceMatrix.needsUpdate = true;
      this.group.add(cedarTrunk, t1, t2, t3);
    }

    // Instanced Sakura Cherry Blossom Trees (soft pink-white canopy!)
    if (sakuraMatrices.length > 0) {
      const sTrunk = new THREE.InstancedMesh(trunkGeo, trunkMat, sakuraMatrices.length);
      const sCrownGeo = new THREE.DodecahedronGeometry(3.4, 0);
      sCrownGeo.scale(1.15, 0.72, 1.15);
      sCrownGeo.translate(0, 6.4, 0);
      const sCrownMat = new THREE.MeshStandardMaterial({ color: '#f4b6c9', roughness: 0.82 });
      const sCrown = new THREE.InstancedMesh(sCrownGeo, sCrownMat, sakuraMatrices.length);
      sakuraMatrices.forEach((m, i) => {
        sTrunk.setMatrixAt(i, m);
        sCrown.setMatrixAt(i, m);
      });
      sTrunk.instanceMatrix.needsUpdate = true;
      sCrown.instanceMatrix.needsUpdate = true;
      this.group.add(sTrunk, sCrown);
    }
  }

  private buildWindTurbines() {
    const towerMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', roughness: 0.45 });
    const coords: [number, number][] = [
      [180, -610], [260, -630], [340, -615], [-210, -595],
    ];
    for (const [x, z] of coords) {
      const y = this.roadNetwork.getTerrainHeight(x, z);
      const g = new THREE.Group();
      g.position.set(x, y, z);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 1.4, 42, 8), towerMat);
      pole.position.y = 21;
      g.add(pole);
      const hub = new THREE.Group();
      hub.position.set(0, 42, 1.6);
      for (let b = 0; b < 3; b++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.9, 15, 0.25), towerMat);
        blade.position.y = 7.5;
        const arm = new THREE.Group();
        arm.rotation.z = (b * Math.PI * 2) / 3;
        arm.add(blade);
        hub.add(arm);
      }
      g.add(hub);
      this.turbines.push(hub);
      this.group.add(g);
    }
  }

  private buildStreetlamps() {
    const poleMat = new THREE.MeshStandardMaterial({ color: '#2e3440', metalness: 0.6, roughness: 0.45 });
    const bulbMat = new THREE.MeshBasicMaterial({ color: '#ffe1a8' });
    this.lampMaterials.push(bulbMat);

    const poleGeo = new THREE.CylinderGeometry(0.11, 0.16, 8.2, 5);
    const bulbGeo = new THREE.BoxGeometry(1.1, 0.22, 0.55);
    const matrices: THREE.Matrix4[] = [];
    const bulbMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    const roadsToLight = ['islandLoop', 'cityCross', 'dragStrip'];
    for (const rId of roadsToLight) {
      const road = this.roadNetwork.getRoad(rId);
      const stride = rId === 'cityCross' ? 6 : 8;
      for (let i = 0; i < road.segments.length; i += stride) {
        const s = road.segments[i];
        if (s.isTunnel) continue;
        const side = (i / stride) % 2 === 0 ? 1 : -1;
        const dist = s.width * 0.5 + 1.6;
        const lx = s.x + s.nx * dist * side;
        const lz = s.z + s.nz * dist * side;
        const yaw = Math.atan2(s.tx, s.tz);
        dummy.position.set(lx, s.y + 4.1, lz);
        dummy.rotation.set(0, yaw, 0);
        dummy.updateMatrix();
        matrices.push(dummy.matrix.clone());

        dummy.position.set(lx - s.nx * 1.1 * side, s.y + 8.1, lz - s.nz * 1.1 * side);
        dummy.updateMatrix();
        bulbMatrices.push(dummy.matrix.clone());
      }
    }

    const poles = new THREE.InstancedMesh(poleGeo, poleMat, matrices.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, bulbMat, bulbMatrices.length);
    matrices.forEach((m, i) => poles.setMatrixAt(i, m));
    bulbMatrices.forEach((m, i) => bulbs.setMatrixAt(i, m));
    poles.instanceMatrix.needsUpdate = true;
    bulbs.instanceMatrix.needsUpdate = true;
    this.group.add(poles, bulbs);
  }

  private buildEventBeacons() {
    const modeColors: Record<string, string> = {
      circuit: '#ff5a26',
      street: '#38bdf8',
      drift: '#f59e0b',
      time_trial: '#22c55e',
      drag: '#ef4444',
      checkpoint: '#eab308',
      offroad: '#fb923c',
      championship: '#f8fafc',
    };
    for (const ev of RACE_EVENTS) {
      const g = new THREE.Group();
      const s = this.roadNetwork.sampleGround(ev.markerX, ev.markerZ, 12);
      g.position.set(ev.markerX, s.height, ev.markerZ);
      const col = modeColors[ev.mode] || '#ff5a26';

      const ring = new THREE.Mesh(
        new THREE.RingGeometry(4.2, 5.4, 28),
        new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
      );
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.16;
      g.add(ring);

      const pillar = new THREE.Mesh(
        new THREE.CylinderGeometry(0.45, 2.2, 48, 12, 1, true),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false })
      );
      pillar.position.y = 24;
      g.add(pillar);

      this.eventBeacons.push({ id: ev.id, group: g, ring, pillar });
      this.group.add(g);
    }
  }

  public setBeaconsVisible(visible: boolean) {
    for (const b of this.eventBeacons) {
      b.group.visible = visible;
    }
  }

  /** Renders live glowing checkpoint arches for active race events */
  public setRaceCheckpoints(points: { x: number; y: number; z: number; yaw: number; width: number }[], activeIndex: number) {
    while (this.checkpointGroup.children.length > 0) {
      const child = this.checkpointGroup.children.pop()!;
      child.traverse((o) => {
        if ((o as THREE.Mesh).geometry) (o as THREE.Mesh).geometry.dispose();
      });
    }
    if (points.length === 0) return;

    const end = Math.min(points.length, activeIndex + 3);
    for (let i = Math.max(0, activeIndex); i < end; i++) {
      const p = points[i];
      const isNext = i === activeIndex;
      const isFinish = i === points.length - 1;
      const col = isFinish ? '#f8fafc' : isNext ? '#ff5a26' : '#f59e0b';

      const gate = new THREE.Group();
      gate.position.set(p.x, p.y, p.z);
      gate.rotation.y = p.yaw;

      const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: isNext ? 0.85 : 0.38 });
      for (const side of [-p.width * 0.55, p.width * 0.55]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.45, isNext ? 10 : 6.5, 0.45), mat);
        post.position.set(side, (isNext ? 10 : 6.5) * 0.5, 0);
        gate.add(post);
      }
      if (isNext) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(p.width * 1.15, 0.65, 0.45), mat);
        bar.position.y = 9.5;
        gate.add(bar);
        const beam = new THREE.Mesh(
          new THREE.PlaneGeometry(p.width * 1.05, 8.8),
          new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.14, side: THREE.DoubleSide, depthWrite: false })
        );
        beam.position.y = 4.4;
        gate.add(beam);
      }
      this.checkpointGroup.add(gate);
    }
  }

  public updateAtmosphere(dt: number, focusPos: THREE.Vector3) {
    // Rotate wind turbines & pulse event beacons
    const t = performance.now() * 0.001;
    for (const hub of this.turbines) {
      hub.rotation.z -= dt * 0.9;
    }
    for (const b of this.eventBeacons) {
      if (!b.group.visible) continue;
      const s = 1 + Math.sin(t * 3.0) * 0.08;
      b.ring.scale.set(s, s, 1);
    }

    // Keep sky dome centered on camera/player
    this.skyMesh.position.set(focusPos.x, 0, focusPos.z);

    // Sun angle from timeOfDay (0..24)
    const angle = ((this.timeOfDay - 6) / 24) * Math.PI * 2;
    const sunY = Math.sin(angle);
    const sunX = Math.cos(angle) * 0.85;
    const sunZ = -0.52;
    const sunDir = new THREE.Vector3(sunX, sunY, sunZ).normalize();

    const dayFactor = THREE.MathUtils.clamp((sunY + 0.15) / 0.45, 0, 1);
    const sunsetFactor = THREE.MathUtils.clamp(1 - Math.abs(sunY - 0.12) / 0.28, 0, 1);
    this.nightFactor = 1 - dayFactor;

    // Weather modifiers
    const isOvercast = this.weather === 'overcast' || this.weather === 'rain';
    const isFog = this.weather === 'fog';
    const targetWet = this.weather === 'rain' ? 1 : 0;
    this.roadWetness = THREE.MathUtils.lerp(this.roadWetness, targetWet, Math.min(1, dt * 1.2 + 0.02));

    // Sky palette blending
    const topDay = new THREE.Color(isOvercast ? '#506070' : '#1b4f91');
    const horDay = new THREE.Color(isOvercast ? '#9aa6b2' : isFog ? '#cfd8e3' : '#9cc7ea');
    const topSunset = new THREE.Color('#253159');
    const horSunset = new THREE.Color('#f48b53');
    const topNight = new THREE.Color('#050914');
    const horNight = new THREE.Color('#132138');

    const topCol = topNight.clone().lerp(topDay, dayFactor).lerp(topSunset, sunsetFactor * (isOvercast ? 0.25 : 0.65));
    const horCol = horNight.clone().lerp(horDay, dayFactor).lerp(horSunset, sunsetFactor * (isOvercast ? 0.2 : 0.78));
    const sunCol = new THREE.Color('#ffaa66').lerp(new THREE.Color('#fff5e4'), Math.max(0, sunY));

    this.skyUniforms.uTopColor.value.copy(topCol);
    this.skyUniforms.uHorizonColor.value.copy(horCol);
    this.skyUniforms.uSunDir.value.copy(sunDir);
    this.skyUniforms.uSunColor.value.copy(sunCol);
    this.skyUniforms.uStarAlpha.value = isOvercast ? 0 : THREE.MathUtils.clamp((0.2 - sunY) / 0.35, 0, 0.95);

    this.oceanUniforms.uTime.value = t;
    this.oceanUniforms.uSunDir.value.copy(sunDir);
    this.oceanUniforms.uSunColor.value.copy(sunCol);
    this.oceanUniforms.uSkyColor.value.copy(horCol);
    this.oceanUniforms.uWaterColor.value.set(dayFactor > 0.3 ? '#0a4f6e' : '#061c2e');

    // Fog matching horizon
    this.fog.color.copy(horCol);
    this.fog.density = isFog ? 0.0022 : this.weather === 'rain' ? 0.0011 : isOvercast ? 0.00085 : 0.00052;

    // Position sun shadow camera smoothly around player
    const shadowDir = sunY > 0.05 ? sunDir : new THREE.Vector3(-sunX, 0.6, -sunZ).normalize();
    this.sunLight.position.copy(focusPos).addScaledVector(shadowDir, 150);
    this.sunLight.target.position.copy(focusPos);
    this.sunLight.color.copy(sunY > 0.05 ? sunCol : new THREE.Color('#6f93cc'));
    const sunStrength = sunY > 0.05
      ? (isOvercast ? 1.15 : 2.55) * dayFactor
      : 0.62;
    this.sunLight.intensity = sunStrength;
    this.hemiLight.intensity = 0.42 + dayFactor * 0.62;
    this.hemiLight.color.copy(horCol);

    // Dynamic building window emissive, neon signs & streetlamps at dusk/night
    const bEmissive = 0.12 + this.nightFactor * 1.15;
    for (const m of this.buildingMaterials) {
      m.emissiveIntensity = bEmissive;
    }
    const lampCol = this.nightFactor > 0.25 ? '#ffd699' : '#64748b';
    for (const m of this.lampMaterials) {
      m.color.set(lampCol);
    }
    const neonTint = 0.72 + this.nightFactor * 0.35;
    for (const m of this.neonMaterials) {
      m.color.setRGB(neonTint, neonTint, neonTint);
    }

    // Wet asphalt sheen during rain
    const rough = THREE.MathUtils.lerp(0.74, 0.24, this.roadWetness);
    const metal = THREE.MathUtils.lerp(0.08, 0.28, this.roadWetness);
    for (const rm of this.roadMaterials) {
      rm.roughness = rough;
      rm.metalness = metal;
    }
  }
}
