import * as THREE from 'three';
import { PaintFinish, VehicleSpec } from '../types';
import { TextureBundle } from '../world/TextureFactory';

export interface BuiltVehicle {
  root: THREE.Group;        // World-positioned vehicle transform
  bodyGroup: THREE.Group;   // Pitched/rolled sprung chassis
  steeringWheel: THREE.Group;
  wheels: THREE.Group[];    // [FL, FR, RL, RR] positioned for suspension travel
  wheelSpinMeshes: THREE.Group[]; // rotate around local X for spin
  frontSteerPivots: THREE.Group[]; // [FL, FR] rotate around Y for steering
  brakeLightMat: THREE.MeshBasicMaterial;
  headlightMat: THREE.MeshBasicMaterial;
  reverseLightMat: THREE.MeshBasicMaterial;
  headlightBeamLeft?: THREE.SpotLight;
  headlightBeamRight?: THREE.SpotLight;
  paintMat: THREE.MeshPhysicalMaterial;
  frontBumperGroup: THREE.Group;
  exhaustPositions: THREE.Vector3[]; // local body positions
  cockpitCameraOffset: THREE.Vector3;
  hoodCameraOffset: THREE.Vector3;
  bumperCameraOffset: THREE.Vector3;
  setPaint: (color: string, finish: PaintFinish) => void;
  setLights: (headlightsOn: boolean, braking: boolean, reversing: boolean, damage: number) => void;
  setDamageVisual: (damage: number) => void;
}

let cachedClusterTex: THREE.CanvasTexture | null = null;
function getClusterTexture(): THREE.CanvasTexture {
  if (cachedClusterTex) return cachedClusterTex;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#090c11';
  ctx.fillRect(0, 0, 256, 96);
  // Subtle bezel
  ctx.strokeStyle = '#29303d';
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, 252, 92);
  // Left RPM arc
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(68, 56, 28, Math.PI * 0.85, Math.PI * 2.15);
  ctx.stroke();
  ctx.strokeStyle = '#ff5a26';
  ctx.beginPath();
  ctx.arc(68, 56, 28, Math.PI * 0.85, Math.PI * 1.55);
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 14px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('RPM', 68, 62);
  // Center gear + speed readout
  ctx.fillStyle = '#ff5a26';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('N', 136, 56);
  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 12px monospace';
  ctx.fillText('HORIZON', 136, 78);
  // Right fuel/temp bars
  ctx.fillStyle = '#10b981';
  ctx.fillRect(184, 30, 44, 6);
  ctx.fillStyle = '#38bdf8';
  ctx.fillRect(184, 46, 36, 6);
  ctx.fillStyle = '#f59e0b';
  ctx.fillRect(184, 62, 48, 6);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  cachedClusterTex = tex;
  return tex;
}

function getFinishParams(finish: PaintFinish): { metalness: number; roughness: number; clearcoat: number; clearcoatRoughness: number } {
  switch (finish) {
    case 'matte':
      return { metalness: 0.15, roughness: 0.72, clearcoat: 0.05, clearcoatRoughness: 0.6 };
    case 'satin':
      return { metalness: 0.45, roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.35 };
    case 'pearl':
      return { metalness: 0.62, roughness: 0.16, clearcoat: 1.0, clearcoatRoughness: 0.05 };
    case 'chrome':
      return { metalness: 0.96, roughness: 0.08, clearcoat: 1.0, clearcoatRoughness: 0.04 };
    case 'metallic':
    default:
      return { metalness: 0.74, roughness: 0.2, clearcoat: 0.95, clearcoatRoughness: 0.06 };
  }
}

/** Lower body slab shape extruded full width (clean sleek wedge/haunches, no roof yet!) */
function createLowerHullShape(spec: VehicleSpec): THREE.Shape {
  const d = spec.dimensions;
  const hl = d.length * 0.5;
  const base = 0.0;
  const belt = (d.height - d.groundClearance) * (spec.bodyStyle.includes('offroad') ? 0.54 : 0.56);
  const s = new THREE.Shape();

  if (spec.bodyStyle === 'super_mid' || spec.bodyStyle === 'hyper_aero') {
    s.moveTo(-hl, base + 0.06);
    s.lineTo(-hl, belt * 0.96);
    s.lineTo(-hl + 0.3, belt * 1.08);
    s.lineTo(hl * 0.18, belt * 1.02);
    s.quadraticCurveTo(hl * 0.72, belt * 0.84, hl * 0.96, belt * 0.54);
    s.lineTo(hl, base + 0.1);
    s.lineTo(-hl, base + 0.06);
  } else if (spec.bodyStyle.includes('offroad')) {
    s.moveTo(-hl, base + 0.06);
    s.lineTo(-hl, belt * 0.98);
    s.lineTo(hl * 0.94, belt * 0.98);
    s.lineTo(hl, belt * 0.72);
    s.lineTo(hl, base + 0.14);
    s.lineTo(-hl, base + 0.06);
  } else {
    s.moveTo(-hl, base + 0.05);
    s.lineTo(-hl, belt * 0.95);
    s.lineTo(-hl * 0.72, belt * 1.04);
    s.lineTo(hl * 0.25, belt * 0.98);
    s.quadraticCurveTo(hl * 0.8, belt * 0.82, hl * 0.98, belt * 0.58);
    s.lineTo(hl, base + 0.12);
    s.lineTo(-hl, base + 0.05);
  }
  return s;
}

/** Upper tapered cabin greenhouse shape (narrower width than lower body for authentic sports car shoulders!) */
function createCabinShape(spec: VehicleSpec): THREE.Shape {
  const d = spec.dimensions;
  const hl = d.length * 0.5;
  const belt = (d.height - d.groundClearance) * (spec.bodyStyle.includes('offroad') ? 0.52 : 0.53);
  const top = d.height - d.groundClearance;
  const cStart = d.length * d.cabinStart;
  const cEnd = d.length * d.cabinEnd;
  const s = new THREE.Shape();

  if (spec.bodyStyle === 'super_mid' || spec.bodyStyle === 'hyper_aero') {
    s.moveTo(cStart - 0.55, belt);
    s.quadraticCurveTo(cStart, top * 0.98, (cStart + cEnd) * 0.55, top);
    s.quadraticCurveTo(cEnd + 0.18, top * 0.92, cEnd + 0.56, belt);
    s.lineTo(cStart - 0.55, belt);
  } else if (spec.bodyStyle === 'offroad_truck') {
    s.moveTo(cStart, belt);
    s.lineTo(cStart + 0.05, top);
    s.lineTo(cEnd, top);
    s.lineTo(cEnd + 0.42, belt);
    s.lineTo(cStart, belt);
  } else if (spec.bodyStyle === 'offroad_suv') {
    s.moveTo(-hl + 0.14, belt);
    s.lineTo(-hl + 0.24, top);
    s.lineTo(cEnd - 0.05, top);
    s.lineTo(cEnd + 0.42, belt);
    s.lineTo(-hl + 0.14, belt);
  } else if (spec.bodyStyle === 'rally_hatch') {
    s.moveTo(-hl + 0.16, belt);
    s.lineTo(-hl + 0.48, top);
    s.lineTo(cEnd - 0.08, top);
    s.lineTo(cEnd + 0.48, belt);
    s.lineTo(-hl + 0.16, belt);
  } else {
    s.moveTo(cStart - 0.48, belt);
    s.quadraticCurveTo(cStart - 0.05, top * 0.97, cStart + 0.25, top);
    s.lineTo(cEnd - 0.12, top);
    s.quadraticCurveTo(cEnd + 0.16, top * 0.9, cEnd + 0.52, belt);
    s.lineTo(cStart - 0.48, belt);
  }
  return s;
}

export function buildVehicle(
  spec: VehicleSpec,
  textures: TextureBundle,
  options?: {
    color?: string;
    finish?: PaintFinish;
    isPlayer?: boolean;
    lowDetail?: boolean;
  }
): BuiltVehicle {
  const color = options?.color ?? spec.defaultColor;
  const finish = options?.finish ?? spec.defaultFinish;
  const isPlayer = !!options?.isPlayer;
  const lowDetail = !!options?.lowDetail;

  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const d = spec.dimensions;
  const beltY = d.groundClearance + (d.height - d.groundClearance) * (spec.bodyStyle.includes('offroad') ? 0.54 : 0.56);
  const fp = getFinishParams(finish);

  const paintMat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(color),
    metalness: fp.metalness,
    roughness: fp.roughness,
    clearcoat: fp.clearcoat,
    clearcoatRoughness: fp.clearcoatRoughness,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: '#17191f',
    bumpMap: textures.carbonBump,
    bumpScale: 0.015,
    metalness: 0.35,
    roughness: 0.42,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#0c131f',
    metalness: 0.25,
    roughness: 0.06,
    transparent: true,
    opacity: isPlayer ? 0.62 : 0.85,
    clearcoat: 1.0,
    side: THREE.DoubleSide,
  });

  const accentMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor,
    roughness: 0.38,
    metalness: 0.45,
  });

  const headlightMat = new THREE.MeshBasicMaterial({ color: '#eef6ff' });
  const brakeLightMat = new THREE.MeshBasicMaterial({ color: '#6b1218' });
  const reverseLightMat = new THREE.MeshBasicMaterial({ color: '#333740' });

  // 1. Lower sculpted extruded chassis hull (full muscular width with bevels)
  const lowerShape = createLowerHullShape(spec);
  const lowerW = d.width * 0.88;
  const lowerGeo = new THREE.ExtrudeGeometry(lowerShape, {
    depth: lowerW,
    bevelEnabled: !lowDetail,
    bevelSegments: 2,
    bevelSize: 0.08,
    bevelThickness: 0.1,
    curveSegments: lowDetail ? 4 : 8,
  });
  lowerGeo.translate(0, 0, -lowerW * 0.5);
  lowerGeo.rotateY(-Math.PI / 2);
  const lowerHull = new THREE.Mesh(lowerGeo, paintMat);
  lowerHull.position.y = d.groundClearance;
  lowerHull.castShadow = true;
  lowerHull.receiveShadow = !lowDetail;
  bodyGroup.add(lowerHull);

  // 2. Tapered greenhouse glass canopy (narrower than shoulders for sleek AAA look!)
  const cabinShape = createCabinShape(spec);
  const cabinW = d.width * (spec.bodyStyle.includes('offroad') ? 0.78 : 0.72);
  const cabinGeo = new THREE.ExtrudeGeometry(cabinShape, {
    depth: cabinW,
    bevelEnabled: !lowDetail,
    bevelSegments: 2,
    bevelSize: 0.06,
    bevelThickness: 0.07,
    curveSegments: lowDetail ? 3 : 6,
  });
  cabinGeo.translate(0, 0, -cabinW * 0.5);
  cabinGeo.rotateY(-Math.PI / 2);
  const canopy = new THREE.Mesh(cabinGeo, isPlayer ? glassMat : paintMat);
  canopy.position.y = d.groundClearance;
  canopy.castShadow = true;
  bodyGroup.add(canopy);

  // Painted roof cap panel so top looks sleek & solid from Chase/Garage angles
  const roofCapLen = Math.max(0.75, d.length * (d.cabinEnd - d.cabinStart) * 0.65);
  const roofCap = new THREE.Mesh(
    new THREE.BoxGeometry(cabinW * 0.94, 0.055, roofCapLen),
    spec.bodyStyle === 'hyper_aero' || spec.bodyStyle === 'super_mid' ? carbonMat : paintMat
  );
  roofCap.position.set(0, d.height - 0.015, d.length * (d.cabinStart + d.cabinEnd) * 0.48);
  bodyGroup.add(roofCap);

  // On low-detail AI/traffic cars, add crisp dark tinted window band
  if (!isPlayer) {
    const bandLen = Math.max(0.95, d.length * (d.cabinEnd - d.cabinStart) * 0.92);
    const band = new THREE.Mesh(
      new THREE.BoxGeometry(cabinW + 0.16, d.cabinHeight * 0.56, bandLen),
      glassMat
    );
    band.position.set(0, d.height - d.cabinHeight * 0.44, d.length * (d.cabinStart + d.cabinEnd) * 0.5);
    bodyGroup.add(band);
  }

  // Dark underbody pan
  const underbody = new THREE.Mesh(
    new THREE.BoxGeometry(d.width * 0.9, 0.09, d.length * 0.92),
    carbonMat
  );
  underbody.position.y = d.groundClearance + 0.04;
  bodyGroup.add(underbody);

  // Sculpted wide fender haunches over wheel wells
  if (!lowDetail) {
    const fz = d.wheelbase * 0.5;
    const flareGeo = new THREE.BoxGeometry(0.12, d.wheelRadius * 0.92, d.wheelRadius * 2.05);
    for (const zPos of [fz, -fz]) {
      for (const side of [-1, 1]) {
        const flare = new THREE.Mesh(flareGeo, spec.bodyStyle.includes('offroad') ? carbonMat : paintMat);
        flare.position.set(side * (d.trackWidth * 0.5 + 0.03), d.groundClearance + d.wheelRadius * 0.7, zPos);
        bodyGroup.add(flare);
      }
    }
  }

  // Front Bumper / Splitter group (moves/deforms slightly on damage!)
  const frontBumperGroup = new THREE.Group();
  frontBumperGroup.position.set(0, d.groundClearance + 0.09, d.length * 0.5);
  const splitter = new THREE.Mesh(
    new THREE.BoxGeometry(d.width * 0.95, 0.055, 0.32),
    spec.bodyStyle.includes('offroad') ? new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.7, roughness: 0.35 }) : carbonMat
  );
  splitter.position.set(0, -0.02, 0.02);
  frontBumperGroup.add(splitter);

  // Recessed front intake grille
  const grille = new THREE.Mesh(
    new THREE.BoxGeometry(d.width * 0.56, spec.bodyStyle.includes('offroad') ? 0.3 : 0.18, 0.08),
    new THREE.MeshStandardMaterial({ color: '#0c0e12', roughness: 0.85 })
  );
  grille.position.set(0, spec.bodyStyle.includes('offroad') ? 0.32 : 0.14, 0.0);
  frontBumperGroup.add(grille);

  if (!lowDetail && !spec.bodyStyle.includes('offroad')) {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.95, 0.022, 0.04), accentMat);
    lip.position.set(0, -0.005, 0.175);
    frontBumperGroup.add(lip);
  }
  bodyGroup.add(frontBumperGroup);

  // Rear carbon diffuser
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.84, 0.16, 0.18), carbonMat);
  diffuser.position.set(0, d.groundClearance + 0.12, -d.length * 0.5);
  bodyGroup.add(diffuser);

  // Side Skirts
  for (const side of [-1, 1]) {
    const skirt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.065, d.wheelbase * 0.68), carbonMat);
    skirt.position.set(side * (d.width * 0.46), d.groundClearance + 0.075, 0);
    bodyGroup.add(skirt);
  }

  // Side Mirrors
  if (!lowDetail) {
    const mirrorGeo = new THREE.BoxGeometry(0.2, 0.095, 0.14);
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(mirrorGeo, carbonMat);
      m.position.set(side * (cabinW * 0.58 + 0.08), beltY + 0.08, d.length * d.cabinEnd + 0.14);
      bodyGroup.add(m);
    }
  }

  // Detailed Interior safely tucked INSIDE cabin (never protrudes through hood!)
  const steeringWheel = new THREE.Group();
  const driverX = 0.34;
  const dashZ = Math.min(d.length * d.cabinEnd - 0.08, d.length * 0.18);
  const dashY = beltY + 0.08;

  if (isPlayer && !lowDetail) {
    const dashMat = new THREE.MeshStandardMaterial({ color: '#14171c', roughness: 0.8 });
    const dash = new THREE.Mesh(new THREE.BoxGeometry(cabinW * 0.9, 0.18, 0.34), dashMat);
    dash.position.set(0, dashY, dashZ);
    bodyGroup.add(dash);

    // Sleek instrument binnacle with real canvas RPM/gear cluster texture
    const cluster = new THREE.Mesh(
      new THREE.PlaneGeometry(0.3, 0.115),
      new THREE.MeshBasicMaterial({ map: getClusterTexture() })
    );
    cluster.position.set(driverX, dashY + 0.075, dashZ - 0.175);
    cluster.rotation.y = Math.PI;
    bodyGroup.add(cluster);

    // Compact center console screen
    const centerScreen = new THREE.Mesh(
      new THREE.BoxGeometry(0.18, 0.11, 0.02),
      new THREE.MeshBasicMaterial({ color: '#1e293b' })
    );
    centerScreen.position.set(0, dashY + 0.06, dashZ - 0.175);
    bodyGroup.add(centerScreen);

    // Bucket seats behind steering wheel
    const seatMat = new THREE.MeshStandardMaterial({ color: '#1b1f26', roughness: 0.92 });
    for (const sx of [driverX, -driverX]) {
      const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.5, 0.11), seatMat);
      seatBack.position.set(sx, dashY - 0.08, dashZ - 0.68);
      seatBack.rotation.x = -0.18;
      bodyGroup.add(seatBack);
    }

    // Working 3-Spoke Racing Steering Wheel (clearly visible above beltline in Cockpit camera!)
    steeringWheel.position.set(driverX, dashY + 0.1, dashZ - 0.32);
    steeringWheel.rotation.x = -0.22;
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(0.165, 0.024, 10, 24),
      new THREE.MeshStandardMaterial({ color: '#181a20', roughness: 0.55 })
    );
    steeringWheel.add(rim);
    const hub = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.03, 12),
      new THREE.MeshStandardMaterial({ color: '#272c35', metalness: 0.6 })
    );
    hub.rotation.x = Math.PI / 2;
    steeringWheel.add(hub);
    const spokeH = new THREE.Mesh(
      new THREE.BoxGeometry(0.31, 0.034, 0.02),
      new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.8 })
    );
    steeringWheel.add(spokeH);
    const spokeV = new THREE.Mesh(
      new THREE.BoxGeometry(0.034, 0.15, 0.02),
      new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.8 })
    );
    spokeV.position.y = -0.08;
    steeringWheel.add(spokeV);
    const topMark = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.054, 0.035), accentMat);
    topMark.position.y = 0.165;
    steeringWheel.add(topMark);
    bodyGroup.add(steeringWheel);
  }

  // Sleek flush LED Headlights nestled into front nose
  const hlY = d.groundClearance + (spec.bodyStyle.includes('offroad') ? 0.52 : 0.28);
  const hlZ = d.length * 0.5 - 0.015;
  for (const side of [-1, 1]) {
    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, spec.bodyStyle.includes('offroad') ? 0.14 : 0.075, 0.06),
      carbonMat
    );
    housing.position.set(side * (d.width * 0.31), hlY, hlZ - 0.02);
    bodyGroup.add(housing);
    const hl = new THREE.Mesh(
      new THREE.BoxGeometry(0.32, spec.bodyStyle.includes('offroad') ? 0.1 : 0.048, 0.04),
      headlightMat
    );
    hl.position.set(side * (d.width * 0.31), hlY, hlZ + 0.015);
    bodyGroup.add(hl);
  }

  // Rear LED Tail-light Bar & Reverse Lights
  const tlY = d.groundClearance + (spec.bodyStyle.includes('offroad') ? 0.62 : 0.44);
  const tlZ = -d.length * 0.5 + 0.005;
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.82, 0.075, 0.06), brakeLightMat);
  tailBar.position.set(0, tlY, tlZ);
  bodyGroup.add(tailBar);

  for (const side of [-1, 1]) {
    const rev = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.045, 0.07), reverseLightMat);
    rev.position.set(side * (d.width * 0.25), tlY - 0.085, tlZ);
    bodyGroup.add(rev);
  }

  // Player Real SpotLight Headlight Beams
  let headlightBeamLeft: THREE.SpotLight | undefined;
  let headlightBeamRight: THREE.SpotLight | undefined;
  if (isPlayer) {
    const mkBeam = (side: number) => {
      const spot = new THREE.SpotLight('#e8f2ff', 0, 110, Math.PI / 5.2, 0.48, 1.35);
      spot.position.set(side * (d.width * 0.31), hlY + 0.05, hlZ + 0.15);
      spot.target.position.set(side * 1.4, -0.4, hlZ + 48);
      bodyGroup.add(spot);
      bodyGroup.add(spot.target);
      return spot;
    };
    headlightBeamLeft = mkBeam(1);
    headlightBeamRight = mkBeam(-1);
  }

  // Rear Wings / Roof Rack / Rally Lightbar
  if (spec.hasWing === 'gt' || spec.hasWing === 'swan' || spec.hasWing === 'rally') {
    const wingY = spec.hasWing === 'swan' ? beltY + 0.34 : spec.hasWing === 'rally' ? d.height - 0.06 : beltY + 0.24;
    const wingZ = -d.length * 0.44;
    const wingW = d.width * (spec.hasWing === 'swan' ? 1.02 : 0.94);
    const blade = new THREE.Mesh(new THREE.BoxGeometry(wingW, 0.045, 0.26), carbonMat);
    blade.position.set(0, wingY, wingZ);
    blade.rotation.x = 0.09;
    blade.castShadow = true;
    bodyGroup.add(blade);
    for (const side of [-1, 1]) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.3, 0.18), carbonMat);
      pylon.position.set(side * wingW * 0.28, wingY - 0.14, wingZ);
      bodyGroup.add(pylon);
      const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.19, 0.32), accentMat);
      endplate.position.set(side * wingW * 0.5, wingY, wingZ);
      bodyGroup.add(endplate);
    }
  } else if (spec.hasWing === 'lip') {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.84, 0.065, 0.15), carbonMat);
    lip.position.set(0, beltY + 0.04, -d.length * 0.47);
    bodyGroup.add(lip);
  } else if (spec.hasWing === 'roof_rack') {
    const rack = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.66, 0.075, 1.3), carbonMat);
    rack.position.set(0, d.height + 0.06, -0.32);
    bodyGroup.add(rack);
  }

  if (spec.hasRoofScoop) {
    const scoop = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.09, 0.44), carbonMat);
    scoop.position.set(0, d.height + 0.03, d.length * (d.cabinStart + d.cabinEnd) * 0.46);
    bodyGroup.add(scoop);
  }

  if (spec.hasLightbar) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(d.width * 0.64, 0.085, 0.1), headlightMat);
    bar.position.set(0, d.height + 0.045, d.length * d.cabinEnd - 0.1);
    bodyGroup.add(bar);
  }

  // Exhaust tips
  const exhaustPositions: THREE.Vector3[] = [];
  const exMat = new THREE.MeshStandardMaterial({ color: '#a8b2bd', metalness: 0.9, roughness: 0.2 });
  const exGeo = new THREE.CylinderGeometry(0.055, 0.062, 0.16, 10);
  exGeo.rotateX(Math.PI / 2);
  const exOffsets =
    spec.exhaustCount === 4
      ? [-0.52, -0.34, 0.34, 0.52]
      : spec.exhaustCount === 2
        ? [-0.46, 0.46]
        : [0.46];
  for (const ox of exOffsets) {
    const tip = new THREE.Mesh(exGeo, exMat);
    const ey = d.groundClearance + 0.13;
    const ez = -d.length * 0.5 - 0.02;
    tip.position.set(ox, ey, ez);
    bodyGroup.add(tip);
    exhaustPositions.push(new THREE.Vector3(ox, ey, ez - 0.08));
  }

  // 4 Animated Wheels
  const wheels: THREE.Group[] = [];
  const frontSteerPivots: THREE.Group[] = [];
  const wheelSpinMeshes: THREE.Group[] = [];

  const tireMat = new THREE.MeshStandardMaterial({
    color: '#181a1f',
    map: textures.tireTread,
    roughness: 0.88,
    metalness: 0.05,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: spec.vehicleClass === 'Rally' ? '#f8fafc' : spec.vehicleClass === 'Hypercar' ? '#2a2e38' : '#cbd5e1',
    metalness: 0.85,
    roughness: 0.22,
  });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: spec.accentColor === '#15181f' ? '#ff491c' : spec.accentColor,
    roughness: 0.4,
  });

  const tireGeo = new THREE.CylinderGeometry(d.wheelRadius, d.wheelRadius, d.wheelWidth, lowDetail ? 12 : 20);
  tireGeo.rotateZ(Math.PI / 2);
  const rimGeo = new THREE.CylinderGeometry(d.wheelRadius * 0.64, d.wheelRadius * 0.64, d.wheelWidth + 0.02, lowDetail ? 8 : 12);
  rimGeo.rotateZ(Math.PI / 2);
  const spokeGeo = new THREE.BoxGeometry(d.wheelWidth + 0.035, d.wheelRadius * 1.18, 0.05);
  const rotorGeo = new THREE.CylinderGeometry(d.wheelRadius * 0.48, d.wheelRadius * 0.48, 0.05, 10);
  rotorGeo.rotateZ(Math.PI / 2);

  const halfWB = d.wheelbase * 0.5;
  const halfTW = d.trackWidth * 0.5;
  const wheelCoords: [number, number, boolean][] = [
    [halfTW, halfWB, true],
    [-halfTW, halfWB, true],
    [halfTW, -halfWB, false],
    [-halfTW, -halfWB, false],
  ];

  for (const [wx, wz, isFront] of wheelCoords) {
    const wheelSlot = new THREE.Group();
    wheelSlot.position.set(wx, d.wheelRadius, wz);
    const steerPivot = new THREE.Group();
    wheelSlot.add(steerPivot);
    if (isFront) frontSteerPivots.push(steerPivot);

    if (!lowDetail) {
      const cal = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.09), caliperMat);
      cal.position.set(wx > 0 ? -0.04 : 0.04, 0.06, -d.wheelRadius * 0.36);
      steerPivot.add(cal);
    }

    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    spinGroup.add(tire);
    const rim = new THREE.Mesh(rimGeo, rimMat);
    spinGroup.add(rim);
    if (!lowDetail) {
      for (let s = 0; s < 3; s++) {
        const spoke = new THREE.Mesh(spokeGeo, rimMat);
        spoke.rotation.x = (s * Math.PI) / 3;
        spinGroup.add(spoke);
      }
      const rotor = new THREE.Mesh(rotorGeo, new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.8, roughness: 0.35 }));
      spinGroup.add(rotor);
    }
    steerPivot.add(spinGroup);
    wheels.push(wheelSlot);
    wheelSpinMeshes.push(spinGroup);
    root.add(wheelSlot);
  }

  // Camera offsets tuned so Cockpit frames wheel + gauges + road clearly, and Hood shows sculpted fenders!
  const cockpitCameraOffset = new THREE.Vector3(driverX, dashY + 0.24, dashZ - 0.84);
  const hoodCameraOffset = new THREE.Vector3(0, beltY + 0.28, d.length * 0.2);
  const bumperCameraOffset = new THREE.Vector3(0, d.groundClearance + 0.38, d.length * 0.54);

  return {
    root,
    bodyGroup,
    steeringWheel,
    wheels,
    wheelSpinMeshes,
    frontSteerPivots,
    brakeLightMat,
    headlightMat,
    reverseLightMat,
    headlightBeamLeft,
    headlightBeamRight,
    paintMat,
    frontBumperGroup,
    exhaustPositions,
    cockpitCameraOffset,
    hoodCameraOffset,
    bumperCameraOffset,
    setPaint: (newColor: string, newFinish: PaintFinish) => {
      paintMat.color.set(newColor);
      const p = getFinishParams(newFinish);
      paintMat.metalness = p.metalness;
      paintMat.roughness = p.roughness;
      paintMat.clearcoat = p.clearcoat;
      paintMat.clearcoatRoughness = p.clearcoatRoughness;
    },
    setLights: (headlightsOn: boolean, braking: boolean, reversing: boolean) => {
      headlightMat.color.set(headlightsOn ? '#ffffff' : '#94a3b8');
      brakeLightMat.color.set(braking ? '#ff1e2d' : headlightsOn ? '#b91c1c' : '#581116');
      reverseLightMat.color.set(reversing ? '#f8fafc' : '#333740');
      if (headlightBeamLeft && headlightBeamRight) {
        const intensity = headlightsOn ? 24 : 0;
        headlightBeamLeft.intensity = intensity;
        headlightBeamRight.intensity = intensity;
      }
    },
    setDamageVisual: (damage: number) => {
      const dClamp = THREE.MathUtils.clamp(damage, 0, 1);
      frontBumperGroup.rotation.z = dClamp * 0.06;
      frontBumperGroup.rotation.x = dClamp * 0.04;
      frontBumperGroup.position.z = d.length * 0.5 - dClamp * 0.07;
      paintMat.roughness = Math.min(0.85, fp.roughness + dClamp * 0.35);
    },
  };
}
