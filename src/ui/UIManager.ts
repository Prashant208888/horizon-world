import {
  GraphicsPreset,
  PaintFinish,
  RaceResult,
  TouchControlMode,
  VehicleClass,
  VehicleUpgrades,
  WeatherType,
} from '../types';
import { computeEffectiveStats, PAINT_SWATCHES, VEHICLES } from '../data/vehicles';
import { RACE_EVENTS } from '../data/events';
import { ACHIEVEMENTS } from '../data/achievements';
import { EngineSnapshot, GameEngine } from '../game/GameEngine';
import { MinimapRenderer, renderFullIslandMap } from './MinimapRenderer';

function fmtTime(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toFixed(2).padStart(5, '0')}`;
}

function fmtClock(hours: number): string {
  const h = Math.floor(hours) % 24;
  const m = Math.floor((hours - Math.floor(hours)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export class UIManager {
  private root: HTMLElement;
  private speedLines = document.getElementById('speed-lines')!;
  private damageVignette = document.getElementById('damage-vignette')!;
  private rainOverlay = document.getElementById('rain-overlay')!;

  private toastWrap: HTMLElement;
  private minimapCanvas: HTMLCanvasElement | null = null;
  private minimap: MinimapRenderer | null = null;

  private activeClassFilter: VehicleClass | 'All' = 'All';
  private activeGarageRightTab: 'paint' | 'upgrade' | 'tune' = 'paint';
  private selectedMapEventId: string = RACE_EVENTS[0].id;
  private lastResult: RaceResult | null = null;
  private currentViewKey = '';

  // Cached HUD DOM refs for 30fps zero-layout-thrash updates
  private hudRefs: {
    speed?: HTMLElement;
    unit?: HTMLElement;
    gear?: HTMLElement;
    rpmFill?: HTMLElement;
    nitroFill?: HTMLElement;
    pipAbs?: HTMLElement;
    pipTcs?: HTMLElement;
    pipDrf?: HTMLElement;
    biome?: HTMLElement;
    clock?: HTMLElement;
    fps?: HTMLElement;
    credits?: HTMLElement;
    camLabel?: HTMLElement;
    raceBanner?: HTMLElement;
    racePos?: HTMLElement;
    raceLap?: HTMLElement;
    raceTimer?: HTMLElement;
    raceExtraLabel?: HTMLElement;
    raceExtraVal?: HTMLElement;
    countdown?: HTMLElement;
    dragTree?: HTMLElement;
    driftBadge?: HTMLElement;
    driftPts?: HTMLElement;
    driftCombo?: HTMLElement;
    wrongWay?: HTMLElement;
    eventPrompt?: HTMLElement;
    eventPromptName?: HTMLElement;
    shiftControls?: HTMLElement;
  } = {};

  private wheelEl: HTMLElement | null = null;
  private draggingWheel = false;
  private wheelCenterX = 0;
  private wheelCenterY = 0;
  private lastNearbyEventId: string | null = null;

  constructor(private readonly engine: GameEngine) {
    this.root = document.getElementById('ui-root')!;
    this.toastWrap = document.createElement('div');
    this.toastWrap.className = 'toast-container';
    document.body.appendChild(this.toastWrap);

    this.engine.onSnapshot = (snap) => this.onSnapshot(snap);
    this.engine.onToast = (msg, accent) => this.showToast(msg, accent);
    this.engine.onRaceFinish = (res) => {
      this.lastResult = res;
      this.renderScreen('results');
    };

    // Global keyboard toggles wired through engine.input
    this.engine.input.onPauseToggle = () => {
      if (this.engine.screen === 'playing') {
        this.engine.setScreen('pause');
        this.renderScreen('pause');
      } else if (['pause', 'map', 'settings', 'garage'].includes(this.engine.screen)) {
        this.engine.setScreen('playing');
        this.renderScreen('playing');
      }
    };
    this.engine.input.onGarageToggle = () => {
      if (this.engine.screen === 'playing') {
        this.engine.setScreen('garage');
        this.renderScreen('garage');
      } else if (this.engine.screen === 'garage') {
        this.engine.setScreen('playing');
        this.renderScreen('playing');
      }
    };
    this.engine.input.onMapToggle = () => {
      if (this.engine.screen === 'playing') {
        this.engine.setScreen('map');
        this.renderScreen('map');
      } else if (this.engine.screen === 'map') {
        this.engine.setScreen('playing');
        this.renderScreen('playing');
      }
    };

    this.renderScreen('title');
  }

  public showToast(msg: string, accent = '#ff5a26') {
    const el = document.createElement('div');
    el.className = 'toast';
    el.style.borderLeftColor = accent;
    el.textContent = msg;
    this.toastWrap.appendChild(el);
    window.setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.25s';
      window.setTimeout(() => el.remove(), 260);
    }, 2600);
  }

  private renderScreen(screen: string) {
    this.currentViewKey = screen;
    this.hudRefs = {};
    this.minimapCanvas = null;
    this.minimap = null;
    this.wheelEl = null;

    if (screen === 'title') {
      this.renderTitle();
    } else if (screen === 'playing') {
      this.renderHUD();
    } else if (screen === 'garage') {
      this.renderGarage();
    } else if (screen === 'map') {
      this.renderMapModal();
    } else if (screen === 'settings') {
      this.renderSettingsModal();
    } else if (screen === 'pause') {
      this.renderPauseModal();
    } else if (screen === 'results') {
      this.renderResultsModal();
    }
  }

  private renderTitle() {
    const s = this.engine.save.state;
    const ownedCount = Object.keys(s.ownedVehicles).length;
    this.root.innerHTML = `
      <div class="title-screen">
        <div>
          <div class="title-brand-eyebrow">OPEN-WORLD RACING • JAPANESE ISLAND</div>
          <h1 class="title-logo">HORIZON<br/>WORLD</h1>
          <p class="title-sub">
            Seamless 2.2km island featuring Sakura Neon City, Mount Kuroi Touge,
            Shonan Coast, suspension bridge, mountain tunnel, cedar forests,
            village roads, and Kuroi GP Circuit.
          </p>
          <div class="title-actions">
            <button id="btn-play" class="btn btn-primary">Free Roam</button>
            <button id="btn-quick-race" class="btn">Kuroi GP Race</button>
            <button id="btn-title-garage" class="btn">Garage (${ownedCount}/${VEHICLES.length})</button>
            <button id="btn-title-map" class="btn">Events &amp; Map</button>
            <button id="btn-title-settings" class="btn">Settings</button>
          </div>
        </div>
        <div class="title-footer">
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            <span class="kbd-hint">W/A/S/D or Arrows — Drive</span>
            <span class="kbd-hint">Space — Handbrake</span>
            <span class="kbd-hint">Shift — Nitro</span>
            <span class="kbd-hint">C — Camera (5 Views)</span>
            <span class="kbd-hint">G — Garage</span>
            <span class="kbd-hint">M — World Map</span>
            <span class="kbd-hint">R — Reset</span>
          </div>
          <div>LVL ${s.level} &nbsp;•&nbsp; ${s.credits.toLocaleString()} CR &nbsp;•&nbsp; ${s.achievements.length}/${ACHIEVEMENTS.length} ACH</div>
        </div>
      </div>
    `;

    this.root.querySelector('#btn-play')!.addEventListener('click', () => {
      this.engine.setScreen('playing');
      this.renderScreen('playing');
      this.showToast('SAKURA ISLAND — PRESS M FOR EVENTS OR DRIVE INTO BEACONS');
    });
    this.root.querySelector('#btn-quick-race')!.addEventListener('click', () => {
      this.engine.startEvent('kuroi_gp_circuit');
      this.renderScreen('playing');
    });
    this.root.querySelector('#btn-title-garage')!.addEventListener('click', () => {
      this.engine.setScreen('garage');
      this.renderScreen('garage');
    });
    this.root.querySelector('#btn-title-map')!.addEventListener('click', () => {
      this.engine.setScreen('map');
      this.renderScreen('map');
    });
    this.root.querySelector('#btn-title-settings')!.addEventListener('click', () => {
      this.engine.setScreen('settings');
      this.renderScreen('settings');
    });
  }

  private renderHUD() {
    const settings = this.engine.save.state.settings;
    this.root.innerHTML = `
      <div class="hud-layer">
        <div class="hud-top-left">
          <div class="hud-biome" id="hud-biome">Shonan Coast Highway</div>
          <div class="hud-strip">
            <span id="hud-clock">16:24</span>
            <span>•</span>
            <span id="hud-weather">${this.engine.world.weather.toUpperCase()}</span>
            <span id="hud-fps" style="display:${settings.showFps ? 'inline' : 'none'}">• 60 FPS</span>
          </div>
        </div>

        <div class="hud-top-center">
          <div class="race-banner" id="hud-race-banner" style="display:none">
            <div class="race-stat">
              <span class="race-stat-label">POS</span>
              <span class="race-stat-val" id="hud-race-pos">1/6</span>
            </div>
            <div class="race-stat">
              <span class="race-stat-label">LAP</span>
              <span class="race-stat-val" id="hud-race-lap">1/2</span>
            </div>
            <div class="race-stat">
              <span class="race-stat-label">TIME</span>
              <span class="race-stat-val" id="hud-race-timer">0:00.00</span>
            </div>
            <div class="race-stat">
              <span class="race-stat-label" id="hud-race-extra-label">DIST</span>
              <span class="race-stat-val" id="hud-race-extra-val">1.2km</span>
            </div>
          </div>
          <div class="drag-tree" id="hud-drag-tree" style="display:none">
            <div class="tree-bulb" data-t="1"></div>
            <div class="tree-bulb" data-t="2"></div>
            <div class="tree-bulb" data-t="3"></div>
            <div class="tree-bulb" data-t="4"></div>
          </div>
          <div class="wrong-way-banner" id="hud-wrong-way" style="display:none">WRONG WAY</div>
        </div>

        <div class="hud-top-right">
          <div class="hud-credits" id="hud-credits">${this.engine.save.state.credits.toLocaleString()} CR</div>
          <button id="btn-hud-cam" class="btn btn-sm" title="Camera (C)">CAM</button>
          <button id="btn-hud-map" class="btn btn-sm" title="World Map (M)">MAP</button>
          <button id="btn-hud-garage" class="btn btn-sm" title="Garage (G)">GARAGE</button>
          <button id="btn-hud-pause" class="btn btn-sm" title="Pause (Esc)">II</button>
        </div>

        <div class="countdown-overlay" id="hud-countdown" style="display:none"></div>

        <div class="drift-badge" id="hud-drift-badge" style="display:none">
          <div class="pts" id="hud-drift-pts">+0</div>
          <div class="combo" id="hud-drift-combo">DRIFT ×1</div>
        </div>

        <div class="event-prompt" id="hud-event-prompt" style="display:none">
          <div>
            <div style="font-size:10px;font-family:var(--font-mono);color:var(--accent);letter-spacing:0.14em">EVENT AVAILABLE</div>
            <div id="hud-event-prompt-name" style="font-family:var(--font-display);font-size:20px;font-weight:800"></div>
          </div>
          <button id="btn-enter-event" class="btn btn-primary btn-sm">Start (Enter)</button>
        </div>

        <div class="hud-minimap-wrap" style="display:${settings.touchMode === 'off' ? 'flex' : 'none'}">
          <canvas id="minimap-canvas" class="minimap-canvas"></canvas>
        </div>

        <div class="hud-cluster" style="display:${settings.touchMode === 'off' ? 'block' : 'none'}">
          <div class="cluster-main">
            <div>
              <div class="cluster-speed" id="hud-speed">0</div>
              <div class="cluster-unit" id="hud-unit">${settings.units === 'mph' ? 'MPH' : 'KM/H'} • ${this.engine.currentSpec.name.toUpperCase()}</div>
            </div>
            <div class="cluster-gear" id="hud-gear">1</div>
          </div>
          <div class="rpm-bar-track"><div class="rpm-bar-fill" id="hud-rpm-fill"></div></div>
          <div class="nitro-bar-track"><div class="nitro-bar-fill" id="hud-nitro-fill"></div></div>
          <div class="cluster-pips">
            <div style="display:flex;gap:4px">
              <span class="pip" id="pip-abs">ABS</span>
              <span class="pip" id="pip-tcs">TCS</span>
              <span class="pip" id="pip-drf">DRF</span>
            </div>
            <span id="hud-cam-label">CHASE</span>
          </div>
        </div>

        ${this.renderTouchLayerHtml(settings.touchMode, settings.touchOpacity, settings.touchScale, settings.transmission)}
      </div>
    `;

    // Cache refs
    this.hudRefs = {
      speed: this.root.querySelector('#hud-speed') as HTMLElement,
      unit: this.root.querySelector('#hud-unit') as HTMLElement,
      gear: this.root.querySelector('#hud-gear') as HTMLElement,
      rpmFill: this.root.querySelector('#hud-rpm-fill') as HTMLElement,
      nitroFill: this.root.querySelector('#hud-nitro-fill') as HTMLElement,
      pipAbs: this.root.querySelector('#pip-abs') as HTMLElement,
      pipTcs: this.root.querySelector('#pip-tcs') as HTMLElement,
      pipDrf: this.root.querySelector('#pip-drf') as HTMLElement,
      biome: this.root.querySelector('#hud-biome') as HTMLElement,
      clock: this.root.querySelector('#hud-clock') as HTMLElement,
      fps: this.root.querySelector('#hud-fps') as HTMLElement,
      credits: this.root.querySelector('#hud-credits') as HTMLElement,
      camLabel: this.root.querySelector('#hud-cam-label') as HTMLElement,
      raceBanner: this.root.querySelector('#hud-race-banner') as HTMLElement,
      racePos: this.root.querySelector('#hud-race-pos') as HTMLElement,
      raceLap: this.root.querySelector('#hud-race-lap') as HTMLElement,
      raceTimer: this.root.querySelector('#hud-race-timer') as HTMLElement,
      raceExtraLabel: this.root.querySelector('#hud-race-extra-label') as HTMLElement,
      raceExtraVal: this.root.querySelector('#hud-race-extra-val') as HTMLElement,
      countdown: this.root.querySelector('#hud-countdown') as HTMLElement,
      dragTree: this.root.querySelector('#hud-drag-tree') as HTMLElement,
      driftBadge: this.root.querySelector('#hud-drift-badge') as HTMLElement,
      driftPts: this.root.querySelector('#hud-drift-pts') as HTMLElement,
      driftCombo: this.root.querySelector('#hud-drift-combo') as HTMLElement,
      wrongWay: this.root.querySelector('#hud-wrong-way') as HTMLElement,
      eventPrompt: this.root.querySelector('#hud-event-prompt') as HTMLElement,
      eventPromptName: this.root.querySelector('#hud-event-prompt-name') as HTMLElement,
    };

    // Init minimap
    this.minimapCanvas = this.root.querySelector('#minimap-canvas') as HTMLCanvasElement;
    if (this.minimapCanvas) {
      this.minimap = new MinimapRenderer(this.minimapCanvas, this.engine.roadNetwork);
    }

    // Wire HUD quick buttons
    this.root.querySelector('#btn-hud-cam')!.addEventListener('click', () => {
      const m = this.engine.cameraCtrl.cycleMode();
      this.showToast(`CAMERA: ${m.toUpperCase()}`);
    });
    this.root.querySelector('#btn-hud-map')!.addEventListener('click', () => {
      this.engine.setScreen('map');
      this.renderScreen('map');
    });
    this.root.querySelector('#btn-hud-garage')!.addEventListener('click', () => {
      this.engine.setScreen('garage');
      this.renderScreen('garage');
    });
    this.root.querySelector('#btn-hud-pause')!.addEventListener('click', () => {
      this.engine.setScreen('pause');
      this.renderScreen('pause');
    });
    this.root.querySelector('#btn-enter-event')!.addEventListener('click', () => {
      if (this.lastNearbyEventId) {
        this.engine.startEvent(this.lastNearbyEventId);
        this.renderScreen('playing');
      }
    });

    this.bindTouchControls();
  }

  private renderTouchLayerHtml(mode: TouchControlMode, opacity: number, scale: number, transmission: string): string {
    if (mode === 'off') return '';
    return `
      <div class="touch-layer" style="opacity:${opacity}">
        <div class="touch-steer-left" style="transform:scale(${scale});transform-origin:bottom left">
          ${
            mode === 'wheel'
              ? `<div id="touch-wheel" class="touch-wheel"></div>`
              : `<button id="touch-left" class="touch-btn">◀</button><button id="touch-right" class="touch-btn">▶</button>`
          }
        </div>
        <div class="touch-pedals-right" style="transform:scale(${scale});transform-origin:bottom right">
          ${
            transmission === 'manual'
              ? `<div style="display:flex;flex-direction:column;gap:8px"><button id="touch-shift-up" class="touch-btn" style="width:52px;height:46px">+</button><button id="touch-shift-dn" class="touch-btn" style="width:52px;height:46px">-</button></div>`
              : ''
          }
          <button id="touch-nitro" class="touch-btn" style="border-color:rgba(56,189,248,0.65);height:58px">NOS</button>
          <button id="touch-hb" class="touch-btn" style="height:58px">HB</button>
          <button id="touch-brake" class="touch-btn touch-pedal-brake">BRK</button>
          <button id="touch-gas" class="touch-btn touch-pedal-gas">GAS</button>
        </div>
      </div>
    `;
  }

  private bindTouchControls() {
    const inp = this.engine.input;
    const bindHold = (id: string, onChange: (down: boolean) => void) => {
      const el = this.root.querySelector(id) as HTMLElement | null;
      if (!el) return;
      const start = (e: Event) => {
        e.preventDefault();
        el.classList.add('pressed');
        onChange(true);
      };
      const end = (e: Event) => {
        e.preventDefault();
        el.classList.remove('pressed');
        onChange(false);
      };
      el.addEventListener('pointerdown', start);
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('pointerleave', end);
    };

    bindHold('#touch-gas', (d) => (inp.touchThrottle = d ? 1 : 0));
    bindHold('#touch-brake', (d) => (inp.touchBrake = d ? 1 : 0));
    bindHold('#touch-hb', (d) => (inp.touchHandbrake = d));
    bindHold('#touch-nitro', (d) => (inp.touchNitro = d));
    bindHold('#touch-shift-up', (d) => (inp.touchShiftUp = d));
    bindHold('#touch-shift-dn', (d) => (inp.touchShiftDown = d));
    bindHold('#touch-left', (d) => (inp.touchSteer = d ? -1 : inp.touchSteer === -1 ? 0 : inp.touchSteer));
    bindHold('#touch-right', (d) => (inp.touchSteer = d ? 1 : inp.touchSteer === 1 ? 0 : inp.touchSteer));

    // Interactive draggable Steering Wheel
    const wheel = this.root.querySelector('#touch-wheel') as HTMLElement | null;
    if (wheel) {
      this.wheelEl = wheel;
      const updateAngle = (clientX: number, clientY: number) => {
        const dx = clientX - this.wheelCenterX;
        const dy = clientY - this.wheelCenterY;
        const angle = Math.atan2(dx, -dy);
        const clamped = Math.max(-1.6, Math.min(1.6, angle));
        inp.touchSteer = clamped / 1.4;
        wheel.style.transform = `rotate(${clamped * 57.3}deg)`;
      };
      wheel.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        const rect = wheel.getBoundingClientRect();
        this.wheelCenterX = rect.left + rect.width * 0.5;
        this.wheelCenterY = rect.top + rect.height * 0.5;
        this.draggingWheel = true;
        wheel.setPointerCapture(e.pointerId);
        updateAngle(e.clientX, e.clientY);
      });
      wheel.addEventListener('pointermove', (e) => {
        if (!this.draggingWheel) return;
        e.preventDefault();
        updateAngle(e.clientX, e.clientY);
      });
      const release = () => {
        this.draggingWheel = false;
        inp.touchSteer = 0;
        wheel.style.transform = 'rotate(0deg)';
      };
      wheel.addEventListener('pointerup', release);
      wheel.addEventListener('pointercancel', release);
    }
  }

  private renderGarage() {
    const s = this.engine.save.state;
    const spec = this.engine.currentSpec;
    const owned = this.engine.save.ownsVehicle(spec.id);
    const cfg = this.engine.save.getVehicleConfig(spec.id);
    const eff = computeEffectiveStats(spec, cfg.upgrades);

    const classes: (VehicleClass | 'All')[] = ['All', 'JDM', 'Sports', 'Muscle', 'Supercar', 'Hypercar', 'Rally', 'Off-Road'];
    const filtered = this.activeClassFilter === 'All' ? VEHICLES : VEHICLES.filter((v) => v.vehicleClass === this.activeClassFilter);

    const upgradeKeys: { key: keyof VehicleUpgrades; label: string }[] = [
      { key: 'engine', label: 'Engine Block' },
      { key: 'turbo', label: 'Turbo / Intake' },
      { key: 'tires', label: 'Tire Compound' },
      { key: 'suspension', label: 'Coilover Susp.' },
      { key: 'brakes', label: 'Carbon Brakes' },
      { key: 'weight', label: 'Weight Reduct.' },
      { key: 'nitro', label: 'Nitro System' },
    ];

    this.root.innerHTML = `
      <div class="garage-overlay">
        <div class="garage-panel">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div class="section-heading">Garage</div>
            <span style="font-family:var(--font-mono);color:var(--gold);font-size:13px">${s.credits.toLocaleString()} CR</span>
          </div>
          <div class="class-tabs">
            ${classes.map((c) => `<button class="class-tab ${c === this.activeClassFilter ? 'active' : ''}" data-class="${c}">${c}</button>`).join('')}
          </div>
          <div class="car-list">
            ${filtered
              .map((v) => {
                const isOwned = this.engine.save.ownsVehicle(v.id);
                const isSel = v.id === spec.id;
                return `
                  <div class="car-card ${isSel ? 'selected' : ''}" data-car="${v.id}">
                    <div>
                      <div style="font-size:10px;color:var(--text-muted);font-family:var(--font-mono)">${v.brand.toUpperCase()} • ${v.vehicleClass}</div>
                      <div style="font-family:var(--font-display);font-size:18px;font-weight:700">${v.name}</div>
                    </div>
                    <div style="font-family:var(--font-mono);font-size:11px;color:${isOwned ? 'var(--green)' : 'var(--gold)'}">
                      ${isOwned ? (s.selectedVehicleId === v.id ? 'ACTIVE' : 'OWNED') : `${v.price.toLocaleString()} CR`}
                    </div>
                  </div>
                `;
              })
              .join('')}
          </div>
        </div>

        <div class="garage-center-drag" id="garage-orbit">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;text-shadow:0 2px 14px rgba(0,0,0,0.85)">
            <div style="background:rgba(12,15,21,0.58);backdrop-filter:blur(6px);padding:10px 16px;border-radius:4px;border:1px solid rgba(255,255,255,0.12)">
              <div style="font-family:var(--font-mono);font-size:12px;color:var(--accent);letter-spacing:0.14em">${spec.year} • ${spec.vehicleClass.toUpperCase()} • ${spec.drivetrain}</div>
              <div style="font-family:var(--font-display);font-size:44px;font-style:italic;font-weight:800;line-height:0.95">${spec.brand} ${spec.name}</div>
              <div style="font-family:var(--font-mono);font-size:12px;color:#e2e8f0;margin-top:6px">
                ${eff.horsepower} HP &nbsp;•&nbsp; ${eff.torqueNm} Nm &nbsp;•&nbsp; ${eff.massKg} kg &nbsp;•&nbsp; ${eff.topSpeedKmh} km/h
              </div>
            </div>
            <button id="btn-garage-back" class="btn btn-sm">${owned ? 'Close' : 'Back'}</button>
          </div>
          <div style="display:flex;justify-content:center;gap:12px;align-items:center">
            ${
              owned
                ? `<button id="btn-garage-select" class="btn btn-primary">${s.selectedVehicleId === spec.id ? 'Drive This Car' : 'Equip & Drive'}</button>
                   ${this.engine.physics.damage > 0.05 ? `<button id="btn-garage-repair" class="btn">Repair (${Math.round(this.engine.physics.damage * 100)}%)</button>` : ''}`
                : `<button id="btn-garage-buy" class="btn btn-primary">Buy for ${spec.price.toLocaleString()} CR</button>`
            }
          </div>
        </div>

        <div class="garage-panel garage-panel-right">
          <div class="section-heading">Specs &amp; Custom</div>
          <div style="display:flex;flex-direction:column;gap:6px">
            ${(['speed', 'accel', 'handling', 'braking', 'offroad'] as const)
              .map(
                (k) => `
              <div class="stat-row">
                <span style="text-transform:uppercase;color:var(--text-muted);font-family:var(--font-mono);font-size:10px">${k}</span>
                <div class="stat-bar"><div class="stat-bar-fill" style="width:${eff.rating[k]}%"></div></div>
                <span style="font-family:var(--font-mono);text-align:right">${eff.rating[k]}</span>
              </div>`
              )
              .join('')}
          </div>

          <div class="class-tabs">
            <button class="class-tab ${this.activeGarageRightTab === 'paint' ? 'active' : ''}" data-rtab="paint">Paint</button>
            <button class="class-tab ${this.activeGarageRightTab === 'upgrade' ? 'active' : ''}" data-rtab="upgrade">Upgrades</button>
            <button class="class-tab ${this.activeGarageRightTab === 'tune' ? 'active' : ''}" data-rtab="tune">Tuning</button>
          </div>

          ${
            this.activeGarageRightTab === 'paint'
              ? `
            <div class="swatch-grid">
              ${PAINT_SWATCHES.map(
                (sw) => `<button class="swatch ${cfg.color.toLowerCase() === sw.hex.toLowerCase() ? 'active' : ''}" style="background:${sw.hex}" title="${sw.name}" data-swatch="${sw.hex}"></button>`
              ).join('')}
            </div>
            <div style="font-size:11px;color:var(--text-muted);font-family:var(--font-mono);margin-top:4px">FINISH</div>
            <div class="class-tabs">
              ${(['metallic', 'pearl', 'satin', 'matte', 'chrome'] as PaintFinish[])
                .map((f) => `<button class="class-tab ${cfg.finish === f ? 'active' : ''}" data-finish="${f}">${f.toUpperCase()}</button>`)
                .join('')}
            </div>
          `
              : this.activeGarageRightTab === 'upgrade'
                ? `
            <div style="display:flex;flex-direction:column;gap:6px">
              ${upgradeKeys
                .map(({ key, label }) => {
                  const lvl = cfg.upgrades[key];
                  const cost = this.engine.save.getUpgradeCost(lvl);
                  return `
                    <div class="upgrade-row">
                      <div>
                        <div style="font-weight:600">${label}</div>
                        <div style="font-size:10px;color:var(--text-muted);font-family:var(--font-mono)">LVL ${lvl}/5</div>
                      </div>
                      ${
                        lvl >= 5
                          ? `<span style="color:var(--green);font-family:var(--font-mono);font-size:11px">MAX</span>`
                          : owned
                            ? `<button class="btn btn-sm" data-upg="${key}">${cost.toLocaleString()} CR</button>`
                            : `<span style="color:var(--text-muted);font-size:10px">LOCKED</span>`
                      }
                    </div>
                  `;
                })
                .join('')}
            </div>
          `
                : `
            <div style="display:flex;flex-direction:column;gap:10px">
              <div class="slider-row"><span>Ride Height (${(cfg.tuning.rideHeight * 100).toFixed(1)} cm)</span><input type="range" min="-0.04" max="0.07" step="0.005" value="${cfg.tuning.rideHeight}" data-tune="rideHeight"/></div>
              <div class="slider-row"><span>Suspension Stiffness (${Math.round(cfg.tuning.stiffness * 100)}%)</span><input type="range" min="0.75" max="1.35" step="0.05" value="${cfg.tuning.stiffness}" data-tune="stiffness"/></div>
              <div class="slider-row"><span>Differential Lock (${Math.round(cfg.tuning.diffLock * 100)}%)</span><input type="range" min="0.1" max="1.0" step="0.05" value="${cfg.tuning.diffLock}" data-tune="diffLock"/></div>
              <div class="slider-row"><span>Aero Downforce (${Math.round(cfg.tuning.aeroBalance * 100)}%)</span><input type="range" min="0.7" max="1.4" step="0.05" value="${cfg.tuning.aeroBalance}" data-tune="aeroBalance"/></div>
              <div class="slider-row"><span>Steering Sensitivity (${Math.round(cfg.tuning.steeringSensitivity * 100)}%)</span><input type="range" min="0.7" max="1.3" step="0.05" value="${cfg.tuning.steeringSensitivity}" data-tune="steeringSensitivity"/></div>
            </div>
          `
          }
        </div>
      </div>
    `;

    // Orbit drag on center canvas
    const orbit = this.root.querySelector('#garage-orbit') as HTMLElement;
    let dragging = false;
    let lx = 0;
    let ly = 0;
    orbit.addEventListener('pointerdown', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      dragging = true;
      lx = e.clientX;
      ly = e.clientY;
    });
    window.addEventListener('pointermove', (e) => {
      if (!dragging || this.engine.screen !== 'garage') return;
      this.engine.cameraCtrl.adjustGarageOrbit(e.clientX - lx, e.clientY - ly);
      lx = e.clientX;
      ly = e.clientY;
    });
    window.addEventListener('pointerup', () => (dragging = false));

    // Wire tabs, cars, paint, upgrades, tuning
    this.root.querySelectorAll('[data-class]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.activeClassFilter = btn.getAttribute('data-class') as VehicleClass | 'All';
        this.renderGarage();
      })
    );
    this.root.querySelectorAll('[data-car]').forEach((card) =>
      card.addEventListener('click', () => {
        this.engine.previewVehicleInGarage(card.getAttribute('data-car')!);
        this.renderGarage();
      })
    );
    this.root.querySelectorAll('[data-rtab]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.activeGarageRightTab = btn.getAttribute('data-rtab') as 'paint' | 'upgrade' | 'tune';
        this.renderGarage();
      })
    );
    this.root.querySelectorAll('[data-swatch]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.engine.updateCurrentPaint(btn.getAttribute('data-swatch')!, cfg.finish);
        this.renderGarage();
      })
    );
    this.root.querySelectorAll('[data-finish]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.engine.updateCurrentPaint(cfg.color, btn.getAttribute('data-finish') as PaintFinish);
        this.renderGarage();
      })
    );
    this.root.querySelectorAll('[data-upg]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.engine.buyUpgrade(btn.getAttribute('data-upg') as keyof VehicleUpgrades);
        this.renderGarage();
      })
    );
    this.root.querySelectorAll('[data-tune]').forEach((inp) =>
      inp.addEventListener('input', () => {
        const key = inp.getAttribute('data-tune') as keyof typeof cfg.tuning;
        cfg.tuning[key] = parseFloat((inp as HTMLInputElement).value);
        this.engine.physics.updateConfig(cfg);
        this.engine.save.save();
      })
    );
    this.root.querySelector('#btn-garage-back')!.addEventListener('click', () => {
      if (!this.engine.save.ownsVehicle(this.engine.currentSpec.id)) {
        this.engine.selectVehicle(this.engine.save.state.selectedVehicleId);
      }
      this.engine.setScreen('playing');
      this.renderScreen('playing');
    });
    this.root.querySelector('#btn-garage-select')?.addEventListener('click', () => {
      this.engine.selectVehicle(spec.id);
      this.engine.setScreen('playing');
      this.renderScreen('playing');
    });
    this.root.querySelector('#btn-garage-buy')?.addEventListener('click', () => {
      this.engine.buyVehicle(spec.id);
      this.renderGarage();
    });
    this.root.querySelector('#btn-garage-repair')?.addEventListener('click', () => {
      this.engine.physics.repair();
      this.showToast('VEHICLE REPAIRED', '#22c55e');
      this.renderGarage();
    });
  }

  private renderMapModal() {
    const sel = RACE_EVENTS.find((e) => e.id === this.selectedMapEventId) || RACE_EVENTS[0];
    const rec = this.engine.save.state.eventRecords[sel.id];

    this.root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div class="section-heading">Horizon Island Map &amp; Events</div>
            <button id="btn-map-close" class="btn btn-sm">Close</button>
          </div>
          <div class="map-layout">
            <canvas id="full-map-canvas" width="560" height="440" style="width:100%;height:auto;border-radius:4px;border:1px solid var(--border);cursor:pointer"></canvas>
            <div style="display:flex;flex-direction:column;gap:10px;max-height:440px;overflow-y:auto">
              ${RACE_EVENTS.map((ev) => {
                const r = this.engine.save.state.eventRecords[ev.id];
                return `
                  <div class="car-card ${ev.id === sel.id ? 'selected' : ''}" data-ev="${ev.id}">
                    <div>
                      <div style="font-size:10px;font-family:var(--font-mono);color:var(--accent)">${ev.mode.replace('_', ' ').toUpperCase()}</div>
                      <div style="font-family:var(--font-display);font-size:17px;font-weight:700">${ev.name}</div>
                      <div style="font-size:11px;color:var(--text-muted)">${ev.subtitle}</div>
                    </div>
                    <div style="font-size:11px;font-family:var(--font-mono);color:var(--gold)">
                      ${r?.medal ? r.medal.toUpperCase() : `${(ev.rewardCredits / 1000).toFixed(0)}K`}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          </div>
          <div style="display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:12px;border-top:1px solid var(--border);padding-top:14px">
            <div>
              <div style="font-family:var(--font-display);font-size:22px;font-weight:800">${sel.name}</div>
              <div style="font-size:12px;color:var(--text-muted)">
                Reward: ${sel.rewardCredits.toLocaleString()} CR &nbsp;•&nbsp; ${sel.weather.toUpperCase()} &nbsp;•&nbsp; ${fmtClock(sel.timeOfDay)}
                ${rec?.bestTimeSec ? ` • Best ${fmtTime(rec.bestTimeSec)}` : rec?.bestDriftScore ? ` • Best ${rec.bestDriftScore.toLocaleString()} pts` : ''}
              </div>
            </div>
            <div style="display:flex;gap:8px">
              <button id="btn-fast-travel" class="btn">Fast Travel</button>
              <button id="btn-launch-event" class="btn btn-primary">Launch Event</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const fullCanvas = this.root.querySelector('#full-map-canvas') as HTMLCanvasElement;
    renderFullIslandMap(fullCanvas, this.engine.roadNetwork, this.engine.physics.pos.x, this.engine.physics.pos.z, sel.id);

    this.root.querySelector('#btn-map-close')!.addEventListener('click', () => {
      this.engine.setScreen('playing');
      this.renderScreen('playing');
    });
    this.root.querySelectorAll('[data-ev]').forEach((el) =>
      el.addEventListener('click', () => {
        this.selectedMapEventId = el.getAttribute('data-ev')!;
        this.renderMapModal();
      })
    );
    this.root.querySelector('#btn-fast-travel')!.addEventListener('click', () => {
      this.engine.fastTravel(sel.markerX, sel.markerZ);
      this.renderScreen('playing');
    });
    this.root.querySelector('#btn-launch-event')!.addEventListener('click', () => {
      this.engine.startEvent(sel.id);
      this.renderScreen('playing');
    });
  }

  private renderSettingsModal() {
    const s = this.engine.save.state.settings;
    this.root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box">
          <div style="display:flex;justify-content:space-between;align-items:center">
            <div class="section-heading">Settings &amp; Controls</div>
            <button id="btn-settings-close" class="btn btn-primary btn-sm">Apply &amp; Close</button>
          </div>
          <div class="settings-grid">
            <div class="setting-item">
              <label>Graphics Preset (FPS Optimization)</label>
              <select id="set-graphics">
                ${(['low', 'medium', 'high', 'ultra'] as GraphicsPreset[])
                  .map((p) => `<option value="${p}" ${s.graphicsPreset === p ? 'selected' : ''}>${p.toUpperCase()}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="setting-item">
              <label>Weather Condition</label>
              <select id="set-weather">
                ${(['clear', 'overcast', 'rain', 'fog'] as WeatherType[])
                  .map((w) => `<option value="${w}" ${this.engine.world.weather === w ? 'selected' : ''}>${w.toUpperCase()}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="setting-item">
              <label>Time of Day (${fmtClock(this.engine.world.timeOfDay)})</label>
              <input id="set-tod" type="range" min="0" max="23.9" step="0.1" value="${this.engine.world.timeOfDay}"/>
            </div>
            <div class="setting-item">
              <label>Day/Night Cycle Speed</label>
              <select id="set-cycle">
                <option value="0" ${s.timeCycleSpeed === 0 ? 'selected' : ''}>Paused</option>
                <option value="1" ${s.timeCycleSpeed === 1 ? 'selected' : ''}>Realistic (1x)</option>
                <option value="4" ${s.timeCycleSpeed === 4 ? 'selected' : ''}>Fast (4x)</option>
              </select>
            </div>
            <div class="setting-item">
              <label>Transmission</label>
              <select id="set-trans">
                <option value="auto" ${s.transmission === 'auto' ? 'selected' : ''}>Automatic</option>
                <option value="manual" ${s.transmission === 'manual' ? 'selected' : ''}>Manual (E / Q Shift)</option>
              </select>
            </div>
            <div class="setting-item">
              <label>Speed Units</label>
              <select id="set-units">
                <option value="kmh" ${s.units === 'kmh' ? 'selected' : ''}>KM/H</option>
                <option value="mph" ${s.units === 'mph' ? 'selected' : ''}>MPH</option>
              </select>
            </div>
            <div class="setting-item">
              <label>Mobile / Android Touch Controls</label>
              <select id="set-touch">
                <option value="off" ${s.touchMode === 'off' ? 'selected' : ''}>Off (Keyboard / Gamepad)</option>
                <option value="buttons" ${s.touchMode === 'buttons' ? 'selected' : ''}>Touch Buttons + Pedals</option>
                <option value="wheel" ${s.touchMode === 'wheel' ? 'selected' : ''}>Virtual Steering Wheel</option>
              </select>
            </div>
            <div class="setting-item">
              <label>Touch Control Opacity (${Math.round(s.touchOpacity * 100)}%)</label>
              <input id="set-touch-op" type="range" min="0.35" max="1" step="0.05" value="${s.touchOpacity}"/>
            </div>
            <div class="setting-item">
              <label>Camera FOV (${s.cameraFov}°)</label>
              <input id="set-fov" type="range" min="58" max="82" step="1" value="${s.cameraFov}"/>
            </div>
            <div class="setting-item">
              <label>Master Volume (${Math.round(s.masterVolume * 100)}%)</label>
              <input id="set-vol" type="range" min="0" max="1" step="0.05" value="${s.masterVolume}"/>
            </div>
            <div class="setting-item" style="flex-direction:row;align-items:center;justify-content:space-between">
              <label>ABS Braking</label>
              <input id="set-abs" type="checkbox" ${s.absEnabled ? 'checked' : ''}/>
            </div>
            <div class="setting-item" style="flex-direction:row;align-items:center;justify-content:space-between">
              <label>Traction Control (TCS)</label>
              <input id="set-tcs" type="checkbox" ${s.tcsEnabled ? 'checked' : ''}/>
            </div>
            <div class="setting-item" style="flex-direction:row;align-items:center;justify-content:space-between">
              <label>Soundtrack Music</label>
              <input id="set-music" type="checkbox" ${s.musicEnabled ? 'checked' : ''}/>
            </div>
            <div class="setting-item" style="flex-direction:row;align-items:center;justify-content:space-between">
              <label>Show FPS Counter</label>
              <input id="set-fps" type="checkbox" ${s.showFps ? 'checked' : ''}/>
            </div>
            <div class="setting-item" style="flex-direction:row;align-items:center;justify-content:space-between">
              <label>Unlock All 20 Cars (Sandbox)</label>
              <input id="set-sandbox" type="checkbox" ${s.unlockAllSandbox ? 'checked' : ''}/>
            </div>
          </div>
          <div style="font-size:12px;color:var(--text-muted);border-top:1px solid var(--border);padding-top:10px">
            <strong>Achievements Unlocked:</strong> ${this.engine.save.state.achievements.length} / ${ACHIEVEMENTS.length} &nbsp;•&nbsp;
            <strong>Total Distance:</strong> ${this.engine.save.state.totalDistanceKm.toFixed(1)} km &nbsp;•&nbsp;
            <strong>Top Speed:</strong> ${Math.round(this.engine.save.state.topSpeedEverKmh)} km/h
          </div>
        </div>
      </div>
    `;

    this.root.querySelector('#set-graphics')!.addEventListener('change', (e) => {
      this.engine.applyGraphicsPreset((e.target as HTMLSelectElement).value as GraphicsPreset);
    });
    this.root.querySelector('#set-weather')!.addEventListener('change', (e) => {
      this.engine.world.weather = (e.target as HTMLSelectElement).value as WeatherType;
    });
    this.root.querySelector('#set-tod')!.addEventListener('input', (e) => {
      this.engine.world.timeOfDay = parseFloat((e.target as HTMLInputElement).value);
    });
    this.root.querySelector('#set-cycle')!.addEventListener('change', (e) => {
      s.timeCycleSpeed = parseFloat((e.target as HTMLSelectElement).value);
    });
    this.root.querySelector('#set-trans')!.addEventListener('change', (e) => {
      s.transmission = (e.target as HTMLSelectElement).value as 'auto' | 'manual';
    });
    this.root.querySelector('#set-units')!.addEventListener('change', (e) => {
      s.units = (e.target as HTMLSelectElement).value as 'kmh' | 'mph';
    });
    this.root.querySelector('#set-touch')!.addEventListener('change', (e) => {
      s.touchMode = (e.target as HTMLSelectElement).value as TouchControlMode;
    });
    this.root.querySelector('#set-touch-op')!.addEventListener('input', (e) => {
      s.touchOpacity = parseFloat((e.target as HTMLInputElement).value);
    });
    this.root.querySelector('#set-fov')!.addEventListener('input', (e) => {
      s.cameraFov = parseInt((e.target as HTMLInputElement).value, 10);
      this.engine.syncAudioSettings();
    });
    this.root.querySelector('#set-vol')!.addEventListener('input', (e) => {
      s.masterVolume = parseFloat((e.target as HTMLInputElement).value);
      this.engine.syncAudioSettings();
    });
    this.root.querySelector('#set-abs')!.addEventListener('change', (e) => (s.absEnabled = (e.target as HTMLInputElement).checked));
    this.root.querySelector('#set-tcs')!.addEventListener('change', (e) => (s.tcsEnabled = (e.target as HTMLInputElement).checked));
    this.root.querySelector('#set-music')!.addEventListener('change', (e) => {
      s.musicEnabled = (e.target as HTMLInputElement).checked;
      this.engine.syncAudioSettings();
    });
    this.root.querySelector('#set-fps')!.addEventListener('change', (e) => (s.showFps = (e.target as HTMLInputElement).checked));
    this.root.querySelector('#set-sandbox')!.addEventListener('change', (e) => {
      s.unlockAllSandbox = (e.target as HTMLInputElement).checked;
    });
    this.root.querySelector('#btn-settings-close')!.addEventListener('click', () => {
      this.engine.save.save();
      this.engine.setScreen('playing');
      this.renderScreen('playing');
    });
  }

  private renderPauseModal() {
    const active = this.engine.raceManager.activeEvent;
    this.root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box modal-box-sm">
          <div class="section-heading">Paused</div>
          <div style="display:flex;flex-direction:column;gap:8px">
            <button id="btn-p-resume" class="btn btn-primary">Resume</button>
            <button id="btn-p-garage" class="btn">Garage &amp; Customization</button>
            <button id="btn-p-map" class="btn">World Map &amp; Events</button>
            <button id="btn-p-settings" class="btn">Settings</button>
            <button id="btn-p-reset" class="btn">Reset Car to Road</button>
            ${active ? `<button id="btn-p-quit" class="btn" style="border-color:var(--danger);color:#fca5a5">Quit Current Event</button>` : ''}
            <button id="btn-p-title" class="btn btn-ghost">Return to Title</button>
          </div>
        </div>
      </div>
    `;
    this.root.querySelector('#btn-p-resume')!.addEventListener('click', () => {
      this.engine.setScreen('playing');
      this.renderScreen('playing');
    });
    this.root.querySelector('#btn-p-garage')!.addEventListener('click', () => {
      this.engine.setScreen('garage');
      this.renderScreen('garage');
    });
    this.root.querySelector('#btn-p-map')!.addEventListener('click', () => {
      this.engine.setScreen('map');
      this.renderScreen('map');
    });
    this.root.querySelector('#btn-p-settings')!.addEventListener('click', () => {
      this.engine.setScreen('settings');
      this.renderScreen('settings');
    });
    this.root.querySelector('#btn-p-reset')!.addEventListener('click', () => {
      this.engine.resetToNearestRoad();
      this.engine.setScreen('playing');
      this.renderScreen('playing');
    });
    this.root.querySelector('#btn-p-quit')?.addEventListener('click', () => {
      this.engine.raceManager.stopEvent(this.engine.physics);
      this.engine.setScreen('playing');
      this.renderScreen('playing');
    });
    this.root.querySelector('#btn-p-title')!.addEventListener('click', () => {
      this.engine.raceManager.stopEvent(this.engine.physics);
      this.engine.setScreen('title');
      this.renderScreen('title');
    });
  }

  private renderResultsModal() {
    const r = this.lastResult;
    if (!r) return;
    const medalColor = r.medal === 'gold' ? '#f5be18' : r.medal === 'silver' ? '#cbd5e1' : r.medal === 'bronze' ? '#d97706' : '#64748b';
    this.root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal-box modal-box-sm" style="text-align:center">
          <div style="font-family:var(--font-mono);font-size:12px;color:${medalColor};letter-spacing:0.2em">${r.medal.toUpperCase()} MEDAL ${r.isNewBest ? '• NEW BEST!' : ''}</div>
          <div style="font-family:var(--font-display);font-size:44px;font-weight:800;font-style:italic">${r.eventName}</div>
          <div style="display:flex;justify-content:space-around;padding:12px 0;border-y:1px solid var(--border)">
            <div><div class="race-stat-label">POS</div><div style="font-family:var(--font-display);font-size:32px;font-weight:800">${r.position}/${r.totalRacers}</div></div>
            <div><div class="race-stat-label">${r.mode === 'drift' ? 'SCORE' : 'TIME'}</div><div style="font-family:var(--font-display);font-size:32px;font-weight:800">${r.mode === 'drift' ? r.driftScore.toLocaleString() : fmtTime(r.finishTimeSec)}</div></div>
            <div><div class="race-stat-label">REWARD</div><div style="font-family:var(--font-display);font-size:32px;font-weight:800;color:var(--gold)">+${(r.creditsEarned / 1000).toFixed(1)}K</div></div>
          </div>
          ${r.championshipStanding ? `<div style="font-size:13px;color:var(--accent)">Championship Round ${r.championshipStanding.round}/${r.championshipStanding.total} • ${r.championshipStanding.points} PTS</div>` : ''}
          ${r.achievementsUnlocked.length > 0 ? `<div style="font-size:12px;color:var(--green)">Unlocked: ${r.achievementsUnlocked.map((a) => a.name).join(', ')}</div>` : ''}
          <div style="display:flex;flex-direction:column;gap:8px">
            ${
              r.championshipStanding?.nextEventId
                ? `<button id="btn-res-next" class="btn btn-primary">Next Championship Round</button>`
                : `<button id="btn-res-retry" class="btn btn-primary">Race Again</button>`
            }
            <button id="btn-res-roam" class="btn">Return to Free Roam</button>
          </div>
        </div>
      </div>
    `;
    this.root.querySelector('#btn-res-next')?.addEventListener('click', () => {
      this.engine.startEvent(r.championshipStanding!.nextEventId!, true);
      this.renderScreen('playing');
    });
    this.root.querySelector('#btn-res-retry')?.addEventListener('click', () => {
      this.engine.startEvent(r.eventId);
      this.renderScreen('playing');
    });
    this.root.querySelector('#btn-res-roam')!.addEventListener('click', () => {
      this.engine.setScreen('playing');
      this.renderScreen('playing');
    });
  }

  private onSnapshot(snap: EngineSnapshot) {
    if (snap.screen !== this.currentViewKey) {
      this.renderScreen(snap.screen);
    }
    if (snap.screen !== 'playing') {
      this.speedLines.style.opacity = '0';
      return;
    }

    const t = snap.telemetry;
    const s = this.engine.save.state.settings;
    const dispSpeed = s.units === 'mph' ? Math.round(t.speedKmh * 0.621371) : Math.round(t.speedKmh);

    if (this.hudRefs.speed) this.hudRefs.speed.textContent = String(dispSpeed);
    if (this.hudRefs.gear) this.hudRefs.gear.textContent = t.gearLabel;
    if (this.hudRefs.rpmFill) this.hudRefs.rpmFill.style.width = `${Math.min(100, (t.rpm / t.redlineRpm) * 100)}%`;
    if (this.hudRefs.nitroFill) this.hudRefs.nitroFill.style.width = `${Math.max(0, Math.min(100, t.nitro))}%`;
    if (this.hudRefs.biome) this.hudRefs.biome.textContent = t.biome;
    if (this.hudRefs.clock) this.hudRefs.clock.textContent = fmtClock(snap.timeOfDay);
    if (this.hudRefs.fps) this.hudRefs.fps.textContent = `• ${snap.fps} FPS`;
    if (this.hudRefs.credits) this.hudRefs.credits.textContent = `${this.engine.save.state.credits.toLocaleString()} CR`;
    if (this.hudRefs.camLabel) this.hudRefs.camLabel.textContent = snap.cameraMode.toUpperCase();

    this.hudRefs.pipAbs?.classList.toggle('active', t.absActive);
    this.hudRefs.pipTcs?.classList.toggle('active', t.tcsActive);
    this.hudRefs.pipDrf?.classList.toggle('active', t.isDrifting);

    // Subtle motion speed vignette & damage tint
    this.speedLines.style.opacity = String(Math.max(0, Math.min(0.85, (t.speedKmh - 140) / 180 + (t.nitroActive ? 0.3 : 0))));
    this.damageVignette.style.opacity = String(this.engine.physics.screenShake * 0.85);
    this.rainOverlay.style.opacity = snap.weather === 'rain' ? '1' : '0';

    // Drift live popup
    if (this.hudRefs.driftBadge) {
      const showDrift = t.driftPointsPending > 80;
      this.hudRefs.driftBadge.style.display = showDrift ? 'block' : 'none';
      if (showDrift) {
        this.hudRefs.driftPts!.textContent = `+${t.driftPointsPending.toLocaleString()}`;
        this.hudRefs.driftCombo!.textContent = `DRIFT ×${t.driftCombo} • ${Math.round(t.driftAngleDeg)}°`;
      }
    }

    // Active race banner & countdown
    const rh = snap.raceHud;
    if (this.hudRefs.raceBanner) {
      this.hudRefs.raceBanner.style.display = rh.active ? 'flex' : 'none';
      if (rh.active) {
        this.hudRefs.racePos!.textContent = `${rh.position}/${rh.totalRacers}`;
        this.hudRefs.raceLap!.textContent = `${rh.lap}/${rh.totalLaps}`;
        this.hudRefs.raceTimer!.textContent = fmtTime(rh.mode === 'checkpoint' && rh.checkpointTimeLeft !== undefined ? rh.checkpointTimeLeft : rh.elapsedSec);
        if (rh.mode === 'drift') {
          this.hudRefs.raceExtraLabel!.textContent = 'DRIFT';
          this.hudRefs.raceExtraVal!.textContent = `${rh.driftScore.toLocaleString()}`;
        } else {
          this.hudRefs.raceExtraLabel!.textContent = 'LEFT';
          this.hudRefs.raceExtraVal!.textContent = rh.distanceRemainingM >= 1000 ? `${(rh.distanceRemainingM / 1000).toFixed(1)}km` : `${rh.distanceRemainingM}m`;
        }
      }
    }

    if (this.hudRefs.countdown) {
      if (rh.active && rh.countdown > 0) {
        this.hudRefs.countdown.style.display = 'block';
        this.hudRefs.countdown.textContent = String(Math.ceil(rh.countdown));
      } else {
        this.hudRefs.countdown.style.display = 'none';
      }
    }

    if (this.hudRefs.dragTree) {
      const showTree = rh.active && rh.mode === 'drag' && rh.elapsedSec < 2.2;
      this.hudRefs.dragTree.style.display = showTree ? 'flex' : 'none';
      if (showTree) {
        const st = rh.dragTreeStage || 0;
        this.hudRefs.dragTree.querySelectorAll('.tree-bulb').forEach((b) => {
          const lvl = parseInt(b.getAttribute('data-t')!, 10);
          b.className = 'tree-bulb';
          if (st === 4 && lvl === 4) b.classList.add('green');
          else if (lvl < 4 && st >= lvl && st < 4) b.classList.add('amber');
        });
      }
    }

    if (this.hudRefs.wrongWay) {
      this.hudRefs.wrongWay.style.display = rh.active && rh.wrongWay ? 'block' : 'none';
    }

    // Free roam event prompt
    this.lastNearbyEventId = snap.nearbyEventId;
    if (this.hudRefs.eventPrompt) {
      const showPrompt = !rh.active && !!snap.nearbyEventName;
      this.hudRefs.eventPrompt.style.display = showPrompt ? 'flex' : 'none';
      if (showPrompt && this.hudRefs.eventPromptName) {
        this.hudRefs.eventPromptName.textContent = snap.nearbyEventName!;
      }
    }

    // Update Minimap
    if (this.minimap) {
      const rm = this.engine.raceManager;
      const nextCps = rm.activeEvent ? rm.checkpoints.slice(rm.checkpointIdx) : [];
      this.minimap.render({
        px: this.engine.physics.pos.x,
        pz: this.engine.physics.pos.z,
        yaw: this.engine.physics.yaw,
        speedKmh: t.speedKmh,
        aiRacers: this.engine.ai.racers,
        activeCheckpoint: nextCps[0] || null,
        nextCheckpoints: nextCps,
        raceRoadId: rm.activeEvent?.roadId || null,
      });
    }
  }
}
