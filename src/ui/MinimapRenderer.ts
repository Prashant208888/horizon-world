import { RoadNetwork } from '../world/RoadNetwork';
import { RACE_EVENTS } from '../data/events';
import { AIRacer } from '../game/RacingAI';

export class MinimapRenderer {
  private ctx: CanvasRenderingContext2D;
  private dpr = Math.min(window.devicePixelRatio || 1, 2);

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly roadNetwork: RoadNetwork
  ) {
    this.ctx = canvas.getContext('2d')!;
    this.resize(190, 190);
  }

  public resize(w: number, h: number) {
    this.canvas.width = w * this.dpr;
    this.canvas.height = h * this.dpr;
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  public render(params: {
    px: number;
    pz: number;
    yaw: number;
    speedKmh: number;
    aiRacers: AIRacer[];
    activeCheckpoint: { x: number; z: number } | null;
    nextCheckpoints: { x: number; z: number }[];
    raceRoadId: string | null;
  }) {
    const ctx = this.ctx;
    const w = this.canvas.width / this.dpr;
    const h = this.canvas.height / this.dpr;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const zoom = 0.24 - Math.min(0.06, (params.speedKmh / 350) * 0.06); // meters -> px zoom out subtly at high speed

    ctx.clearRect(0, 0, w, h);

    // Circular radar mask
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2);
    ctx.clip();

    // Ocean / dark graphite base
    ctx.fillStyle = 'rgba(11, 18, 28, 0.88)';
    ctx.fillRect(0, 0, w, h);

    // Rotate map so player forward (+Z) always points UP
    ctx.translate(cx, cy + 16);
    ctx.scale(zoom, zoom);
    ctx.rotate(params.yaw);
    ctx.scale(-1, -1); // Match world orientation: left stays left, right stays right when heading up!
    ctx.translate(-params.px, -params.pz);

    // Subtle island silhouette fill
    ctx.fillStyle = 'rgba(34, 48, 42, 0.72)';
    ctx.beginPath();
    ctx.arc(0, 0, 880, 0, Math.PI * 2);
    ctx.fill();

    // Draw all roads
    for (const [id, info] of this.roadNetwork.roads) {
      ctx.beginPath();
      info.segments.forEach((s, idx) => {
        if (idx === 0) ctx.moveTo(s.x, s.z);
        else ctx.lineTo(s.x, s.z);
      });
      if (info.def.closed) ctx.closePath();

      const isRaceRoad = params.raceRoadId === id;
      ctx.strokeStyle =
        isRaceRoad
          ? 'rgba(255, 90, 38, 0.85)'
          : info.def.surface === 'gravel'
            ? 'rgba(168, 134, 96, 0.75)'
            : 'rgba(198, 208, 220, 0.62)';
      ctx.lineWidth = isRaceRoad ? info.def.width * 1.4 : info.def.width * 1.05;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.stroke();
    }

    // Active GPS route path to next checkpoints
    if (params.nextCheckpoints.length > 0) {
      ctx.beginPath();
      ctx.moveTo(params.px, params.pz);
      for (const cp of params.nextCheckpoints.slice(0, 4)) {
        ctx.lineTo(cp.x, cp.z);
      }
      ctx.strokeStyle = '#ff7b2e';
      ctx.lineWidth = 10;
      ctx.stroke();
    }

    // Event beacons (in Free Roam)
    if (!params.raceRoadId) {
      for (const ev of RACE_EVENTS) {
        ctx.fillStyle = ev.mode === 'drift' ? '#f59e0b' : ev.mode === 'street' ? '#38bdf8' : ev.mode === 'offroad' ? '#fb923c' : '#ff5a26';
        ctx.beginPath();
        ctx.arc(ev.markerX, ev.markerZ, 24, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#0d0f14';
        ctx.lineWidth = 6;
        ctx.stroke();
      }
    }

    // Active checkpoint dot
    if (params.activeCheckpoint) {
      ctx.fillStyle = '#ff5a26';
      ctx.beginPath();
      ctx.arc(params.activeCheckpoint.x, params.activeCheckpoint.z, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 8;
      ctx.stroke();
    }

    // AI racers
    for (const r of params.aiRacers) {
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.arc(r.pos.x, r.pos.z, 19, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // Player heading chevron centered cleanly
    ctx.save();
    ctx.translate(cx, cy + 16);
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ff5a26';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, -10);
    ctx.lineTo(7, 8);
    ctx.lineTo(0, 4);
    ctx.lineTo(-7, 8);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    // Outer hairline ring
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, cx - 2, 0, Math.PI * 2);
    ctx.stroke();
  }
}

/** Shared helper to draw full interactive island map inside WorldMapModal */
export function renderFullIslandMap(
  canvas: HTMLCanvasElement,
  roadNetwork: RoadNetwork,
  px: number,
  pz: number,
  selectedEventId: string | null
) {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;
  const scale = Math.min(w, h) / 2100;
  const toX = (wx: number) => w * 0.5 + wx * scale;
  const toY = (wz: number) => h * 0.5 + wz * scale;

  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = '#0c1a2a';
  ctx.fillRect(0, 0, w, h);

  // Island terrain contour rings
  ctx.fillStyle = '#1b2c25';
  ctx.beginPath();
  ctx.ellipse(toX(40), toY(-10), 960 * scale, 820 * scale, -0.04, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#25392c';
  ctx.beginPath();
  ctx.ellipse(toX(620), toY(10), 390 * scale, 380 * scale, 0.08, 0, Math.PI * 2);
  ctx.fill();
  // City footprint
  ctx.fillStyle = 'rgba(54, 65, 82, 0.65)';
  ctx.fillRect(toX(-620), toY(-480), 540 * scale, 300 * scale);
  // Bay carve
  ctx.fillStyle = '#0c1a2a';
  ctx.beginPath();
  ctx.ellipse(toX(-820), toY(-60), 190 * scale, 230 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  // Draw road network
  for (const [, info] of roadNetwork.roads) {
    ctx.beginPath();
    info.segments.forEach((s, idx) => {
      if (idx === 0) ctx.moveTo(toX(s.x), toY(s.z));
      else ctx.lineTo(toX(s.x), toY(s.z));
    });
    if (info.def.closed) ctx.closePath();
    ctx.strokeStyle =
      info.def.surface === 'gravel'
        ? '#b58d60'
        : info.def.isCircuit
          ? '#ff5a26'
          : '#cbd5e1';
    ctx.lineWidth = info.def.isCircuit ? 4.5 : 3.2;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Biome Labels with dark translucent pill backdrop so roads never obscure text
  ctx.font = '700 10px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labels: [string, number, number][] = [
    ['SAKURA NEON CITY', -340, -520],
    ['CEDAR FOREST & VILLAGE', 420, -490],
    ['MOUNT KUROI TOUGE', 745, 225],
    ['KUROI GP CIRCUIT', -30, 195],
    ['SHONAN COAST', -610, 585],
    ['DRAG STRIP', -260, 695],
    ['BAY BRIDGE', -810, -70],
  ];
  for (const [text, lx, lz] of labels) {
    const px = toX(lx);
    const py = toY(lz);
    const tw = ctx.measureText(text).width + 10;
    ctx.fillStyle = 'rgba(11, 16, 24, 0.82)';
    ctx.fillRect(px - tw * 0.5, py - 7, tw, 14);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(text, px, py + 0.5);
  }

  // Event markers
  for (const ev of RACE_EVENTS) {
    const isSel = ev.id === selectedEventId;
    const x = toX(ev.markerX);
    const y = toY(ev.markerZ);
    ctx.fillStyle = isSel ? '#ffffff' : ev.mode === 'drift' ? '#f59e0b' : ev.mode === 'street' ? '#38bdf8' : ev.mode === 'offroad' ? '#fb923c' : '#ff5a26';
    ctx.beginPath();
    ctx.arc(x, y, isSel ? 9 : 6.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = isSel ? '#ff5a26' : '#0b0e14';
    ctx.lineWidth = isSel ? 3 : 2;
    ctx.stroke();
  }

  // Player position dot
  ctx.fillStyle = '#22c55e';
  ctx.beginPath();
  ctx.arc(toX(px), toY(pz), 6, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.stroke();
}
