import * as THREE from 'three';

export interface TextureBundle {
  asphaltMap: THREE.CanvasTexture;
  asphaltRough: THREE.CanvasTexture;
  asphaltBump: THREE.CanvasTexture;
  circuitMap: THREE.CanvasTexture;
  gravelMap: THREE.CanvasTexture;
  gravelBump: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  tunnelWallMap: THREE.CanvasTexture;
  buildingMaps: { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture }[];
  neonSigns: THREE.CanvasTexture[];
  gantryBanner: THREE.CanvasTexture;
  carbonBump: THREE.CanvasTexture;
  tireTread: THREE.CanvasTexture;
  smokeSprite: THREE.CanvasTexture;
  sparkSprite: THREE.CanvasTexture;
  glowSprite: THREE.CanvasTexture;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function configureRepeat(tex: THREE.CanvasTexture, rx: number, ry: number, srgb = true): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.anisotropy = 8;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createTextures(): TextureBundle {
  const rand = seededRand(20261227);

  // 1. Weathered Asphalt (diffuse + roughness + bump)
  const [ac, actx] = makeCanvas(512, 512);
  const [ar, artx] = makeCanvas(512, 512);
  const [ab, abtx] = makeCanvas(512, 512);

  actx.fillStyle = '#2d3138';
  actx.fillRect(0, 0, 512, 512);
  artx.fillStyle = '#c8c8c8';
  artx.fillRect(0, 0, 512, 512);
  abtx.fillStyle = '#808080';
  abtx.fillRect(0, 0, 512, 512);

  // Tire wear tracks
  for (const laneX of [145, 367]) {
    const grad = actx.createLinearGradient(laneX - 50, 0, laneX + 50, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(18,20,25,0.42)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    actx.fillStyle = grad;
    actx.fillRect(laneX - 50, 0, 100, 512);

    const rgrad = artx.createLinearGradient(laneX - 50, 0, laneX + 50, 0);
    rgrad.addColorStop(0, 'rgba(0,0,0,0)');
    rgrad.addColorStop(0.5, 'rgba(90,90,90,0.45)');
    rgrad.addColorStop(1, 'rgba(0,0,0,0)');
    artx.fillStyle = rgrad;
    artx.fillRect(laneX - 50, 0, 100, 512);
  }

  // Aggregate mineral grain
  for (let i = 0; i < 24000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const v = 30 + Math.floor(rand() * 44);
    actx.fillStyle = `rgba(${v},${v + 2},${v + 5},${0.25 + rand() * 0.45})`;
    const sz = rand() > 0.85 ? 2 : 1;
    actx.fillRect(x, y, sz, sz);

    const bv = 90 + Math.floor(rand() * 90);
    abtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    abtx.fillRect(x, y, sz, sz);
  }

  // Subtle tar crack seams
  actx.strokeStyle = 'rgba(16,18,22,0.55)';
  actx.lineWidth = 1.5;
  for (let c = 0; c < 4; c++) {
    actx.beginPath();
    let x = rand() * 512;
    let y = rand() * 512;
    actx.moveTo(x, y);
    for (let s = 0; s < 12; s++) {
      x += (rand() - 0.5) * 40;
      y += rand() * 30;
      actx.lineTo(x, y);
    }
    actx.stroke();
  }

  // White shoulder edge lines + amber/white center dashed line
  actx.fillStyle = 'rgba(236, 240, 245, 0.9)';
  actx.fillRect(22, 0, 10, 512);
  actx.fillRect(480, 0, 10, 512);
  // Japanese subtle amber-white center line
  actx.fillStyle = 'rgba(245, 194, 72, 0.9)';
  for (let y = 18; y < 512; y += 96) {
    actx.fillRect(252, y, 8, 56);
  }

  const asphaltMap = configureRepeat(new THREE.CanvasTexture(ac), 1, 1, true);
  const asphaltRough = configureRepeat(new THREE.CanvasTexture(ar), 1, 1, false);
  const asphaltBump = configureRepeat(new THREE.CanvasTexture(ab), 1, 1, false);

  // 2. Racing Circuit Asphalt (wider crisp track lines + rubbered racing groove)
  const [cc, cctx] = makeCanvas(512, 512);
  cctx.drawImage(ac, 0, 0);
  // Remove center yellow dashes and paint clean dark groove
  cctx.fillStyle = '#262930';
  cctx.fillRect(240, 0, 32, 512);
  const groove = cctx.createLinearGradient(120, 0, 390, 0);
  groove.addColorStop(0, 'rgba(0,0,0,0)');
  groove.addColorStop(0.5, 'rgba(12,14,18,0.48)');
  groove.addColorStop(1, 'rgba(0,0,0,0)');
  cctx.fillStyle = groove;
  cctx.fillRect(120, 0, 270, 512);
  cctx.fillStyle = '#f8fafc';
  cctx.fillRect(18, 0, 14, 512);
  cctx.fillRect(480, 0, 14, 512);
  const circuitMap = configureRepeat(new THREE.CanvasTexture(cc), 1, 1, true);

  // 3. Gravel / Off-road Rally Trail
  const [gc, gctx] = makeCanvas(512, 512);
  const [gb, gbtx] = makeCanvas(512, 512);
  gctx.fillStyle = '#755c42';
  gctx.fillRect(0, 0, 512, 512);
  gbtx.fillStyle = '#808080';
  gbtx.fillRect(0, 0, 512, 512);
  for (const rX of [150, 362]) {
    const rGrad = gctx.createLinearGradient(rX - 65, 0, rX + 65, 0);
    rGrad.addColorStop(0, 'rgba(0,0,0,0)');
    rGrad.addColorStop(0.5, 'rgba(72,54,36,0.55)');
    rGrad.addColorStop(1, 'rgba(0,0,0,0)');
    gctx.fillStyle = rGrad;
    gctx.fillRect(rX - 65, 0, 130, 512);
  }
  for (let i = 0; i < 20000; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const t = rand();
    const r = 92 + Math.floor(t * 72);
    const g = 74 + Math.floor(t * 58);
    const b = 52 + Math.floor(t * 42);
    const sz = 1 + Math.floor(rand() * 3);
    gctx.fillStyle = `rgba(${r},${g},${b},${0.4 + rand() * 0.5})`;
    gctx.fillRect(x, y, sz, sz);
    const bv = 60 + Math.floor(t * 145);
    gbtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    gbtx.fillRect(x, y, sz, sz);
  }
  const gravelMap = configureRepeat(new THREE.CanvasTexture(gc), 1, 1, true);
  const gravelBump = configureRepeat(new THREE.CanvasTexture(gb), 1, 1, false);

  // 4. Red/White Rumble Curb
  const [kc, kctx] = makeCanvas(128, 256);
  for (let i = 0; i < 4; i++) {
    kctx.fillStyle = i % 2 === 0 ? '#d92626' : '#f1f5f9';
    kctx.fillRect(0, i * 64, 128, 64);
  }
  kctx.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = 0; y < 256; y += 16) kctx.fillRect(0, y, 128, 3);
  const curbMap = configureRepeat(new THREE.CanvasTexture(kc), 1, 1, true);

  // 5. Tunnel Ribbed Concrete Wall
  const [tc, tctx] = makeCanvas(512, 256);
  tctx.fillStyle = '#474c54';
  tctx.fillRect(0, 0, 512, 256);
  for (let x = 0; x < 512; x += 64) {
    tctx.fillStyle = '#333840';
    tctx.fillRect(x, 0, 10, 256);
    tctx.fillStyle = '#5c626b';
    tctx.fillRect(x + 10, 0, 4, 256);
  }
  // Yellow hazard chevron stripe along lower wall
  tctx.fillStyle = '#f59e0b';
  tctx.fillRect(0, 195, 512, 14);
  tctx.fillStyle = '#1e2229';
  for (let x = 0; x < 512; x += 36) {
    tctx.beginPath();
    tctx.moveTo(x, 195);
    tctx.lineTo(x + 18, 195);
    tctx.lineTo(x + 8, 209);
    tctx.lineTo(x - 10, 209);
    tctx.fill();
  }
  const tunnelWallMap = configureRepeat(new THREE.CanvasTexture(tc), 1, 1, true);

  // 6. Skyscraper Curtain Wall Styles (3 distinct architectural themes)
  const buildingThemes = [
    { wall: '#202b3a', frame: '#3b4a5e', warm: '#ffd59a', cool: '#93c5fd', litProb: 0.42 },
    { wall: '#2b2d34', frame: '#4a4e59', warm: '#fde68a', cool: '#bae6fd', litProb: 0.36 },
    { wall: '#25313c', frame: '#556878', warm: '#ffb86c', cool: '#67e8f9', litProb: 0.48 },
  ];
  const buildingMaps = buildingThemes.map((theme) => {
    const [bc, bctx] = makeCanvas(256, 512);
    const [ec, ectx] = makeCanvas(256, 512);
    bctx.fillStyle = theme.wall;
    bctx.fillRect(0, 0, 256, 512);
    ectx.fillStyle = '#000000';
    ectx.fillRect(0, 0, 256, 512);

    const cols = 8;
    const rows = 20;
    const cw = 256 / cols;
    const ch = 512 / rows;

    for (let r = 0; r < rows; r++) {
      const floorLit = rand() > 0.2;
      for (let c = 0; c < cols; c++) {
        const px = c * cw + 3;
        const py = r * ch + 4;
        const pw = cw - 6;
        const ph = ch - 8;
        bctx.fillStyle = theme.frame;
        bctx.fillRect(px - 1, py - 1, pw + 2, ph + 2);
        const lit = floorLit && rand() < theme.litProb;
        if (lit) {
          const color = rand() > 0.35 ? theme.warm : theme.cool;
          bctx.fillStyle = color;
          bctx.globalAlpha = 0.72 + rand() * 0.28;
          bctx.fillRect(px, py, pw, ph);
          bctx.globalAlpha = 1;
          ectx.fillStyle = color;
          ectx.globalAlpha = 0.55 + rand() * 0.45;
          ectx.fillRect(px, py, pw, ph);
          ectx.globalAlpha = 1;
        } else {
          bctx.fillStyle = '#141c27';
          bctx.fillRect(px, py, pw, ph);
        }
      }
      // Subtle floor slab ledge
      bctx.fillStyle = 'rgba(0,0,0,0.35)';
      bctx.fillRect(0, r * ch, 256, 2);
    }
    return {
      map: configureRepeat(new THREE.CanvasTexture(bc), 1, 1, true),
      emissive: configureRepeat(new THREE.CanvasTexture(ec), 1, 1, true),
    };
  });

  // 7. Vertical Japanese Neon Signs (original brand names)
  const signConfigs = [
    { bg: '#0c1220', fg: '#ff491c', border: '#ff7b4a', text: '桜湾岸', sub: 'SAKURA' },
    { bg: '#10141f', fg: '#38bdf8', border: '#7dd3fc', text: '黒井車', sub: 'MOTORS' },
    { bg: '#1a0c14', fg: '#f43f5e', border: '#fb7185', text: '光速道', sub: 'WANGAN' },
    { bg: '#0c1b18', fg: '#34d399', border: '#6ee7b7', text: '峠工房', sub: 'TOUGE' },
    { bg: '#1a1509', fg: '#fbbf24', border: '#fde68a', text: '鉄馬館', sub: 'APEX' },
  ];
  const neonSigns = signConfigs.map((cfg) => {
    const [sc, sctx] = makeCanvas(128, 384);
    sctx.fillStyle = cfg.bg;
    sctx.fillRect(0, 0, 128, 384);
    sctx.strokeStyle = cfg.border;
    sctx.lineWidth = 6;
    sctx.strokeRect(8, 8, 112, 368);
    sctx.fillStyle = cfg.fg;
    sctx.font = 'bold 72px sans-serif';
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    const chars = Array.from(cfg.text);
    chars.forEach((ch, idx) => {
      sctx.fillText(ch, 64, 78 + idx * 82);
    });
    sctx.fillStyle = '#f8fafc';
    sctx.font = 'bold 22px monospace';
    sctx.fillText(cfg.sub, 64, 344);
    const tex = new THREE.CanvasTexture(sc);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  });

  // 8. Start/Finish Gantry Banner
  const [gc2, gctx2] = makeCanvas(1024, 192);
  gctx2.fillStyle = '#111419';
  gctx2.fillRect(0, 0, 1024, 192);
  // Checkered edges
  for (let side = 0; side < 2; side++) {
    const sx = side === 0 ? 0 : 896;
    for (let y = 0; y < 192; y += 32) {
      for (let x = 0; x < 128; x += 32) {
        gctx2.fillStyle = ((x / 32 + y / 32) % 2 === 0) ? '#f8fafc' : '#111419';
        gctx2.fillRect(sx + x, y, 32, 32);
      }
    }
  }
  gctx2.fillStyle = '#ff5a26';
  gctx2.fillRect(128, 0, 768, 14);
  gctx2.fillRect(128, 178, 768, 14);
  gctx2.fillStyle = '#ffffff';
  gctx2.font = '800 68px sans-serif';
  gctx2.textAlign = 'center';
  gctx2.textBaseline = 'middle';
  gctx2.fillText('HORIZON WORLD', 512, 86);
  gctx2.fillStyle = '#ff7b4a';
  gctx2.font = '700 28px monospace';
  gctx2.fillText('KUROI GP CIRCUIT  //  START • FINISH', 512, 142);
  const gantryBanner = new THREE.CanvasTexture(gc2);
  gantryBanner.colorSpace = THREE.SRGBColorSpace;

  // 9. Carbon Fiber Bump
  const [cf, cftx] = makeCanvas(64, 64);
  cftx.fillStyle = '#404040';
  cftx.fillRect(0, 0, 64, 64);
  for (let y = 0; y < 64; y += 8) {
    for (let x = 0; x < 64; x += 8) {
      cftx.fillStyle = ((x + y) / 8) % 2 === 0 ? '#a8a8a8' : '#303030';
      cftx.fillRect(x, y, 8, 4);
    }
  }
  const carbonBump = configureRepeat(new THREE.CanvasTexture(cf), 4, 4, false);

  // 10. Tire Tread
  const [tt, tttx] = makeCanvas(128, 256);
  tttx.fillStyle = '#181a1f';
  tttx.fillRect(0, 0, 128, 256);
  tttx.fillStyle = '#0c0d10';
  for (const gx of [26, 62, 98]) {
    tttx.fillRect(gx, 0, 6, 256);
  }
  for (let y = 0; y < 256; y += 22) {
    tttx.fillRect(0, y, 26, 4);
    tttx.fillRect(32, y + 8, 30, 4);
    tttx.fillRect(68, y + 4, 30, 4);
    tttx.fillRect(104, y + 12, 24, 4);
  }
  const tireTread = configureRepeat(new THREE.CanvasTexture(tt), 1, 2, true);

  // 11. Soft radial sprites (smoke, spark, glow)
  const [smC, smCtx] = makeCanvas(128, 128);
  const smGrad = smCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
  smGrad.addColorStop(0, 'rgba(255,255,255,0.85)');
  smGrad.addColorStop(0.5, 'rgba(235,238,242,0.42)');
  smGrad.addColorStop(1, 'rgba(255,255,255,0)');
  smCtx.fillStyle = smGrad;
  smCtx.fillRect(0, 0, 128, 128);
  const smokeSprite = new THREE.CanvasTexture(smC);

  const [spC, spCtx] = makeCanvas(64, 64);
  const spGrad = spCtx.createRadialGradient(32, 32, 1, 32, 32, 30);
  spGrad.addColorStop(0, 'rgba(255,250,220,1)');
  spGrad.addColorStop(0.4, 'rgba(255,145,40,0.8)');
  spGrad.addColorStop(1, 'rgba(255,80,10,0)');
  spCtx.fillStyle = spGrad;
  spCtx.fillRect(0, 0, 64, 64);
  const sparkSprite = new THREE.CanvasTexture(spC);

  const [glC, glCtx] = makeCanvas(128, 128);
  const glGrad = glCtx.createRadialGradient(64, 64, 2, 64, 64, 62);
  glGrad.addColorStop(0, 'rgba(255,255,255,0.95)');
  glGrad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  glGrad.addColorStop(1, 'rgba(255,255,255,0)');
  glCtx.fillStyle = glGrad;
  glCtx.fillRect(0, 0, 128, 128);
  const glowSprite = new THREE.CanvasTexture(glC);

  return {
    asphaltMap,
    asphaltRough,
    asphaltBump,
    circuitMap,
    gravelMap,
    gravelBump,
    curbMap,
    tunnelWallMap,
    buildingMaps,
    neonSigns,
    gantryBanner,
    carbonBump,
    tireTread,
    smokeSprite,
    sparkSprite,
    glowSprite,
  };
}
