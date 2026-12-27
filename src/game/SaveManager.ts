import {
  AchievementDef,
  GameSettings,
  OwnedVehicleConfig,
  SaveState,
  VehicleUpgrades,
} from '../types';
import { VEHICLES } from '../data/vehicles';
import { ACHIEVEMENTS } from '../data/achievements';

const SAVE_KEY = 'horizon_world_save_v1';

export function defaultVehicleConfig(vehicleId: string): OwnedVehicleConfig {
  const spec = VEHICLES.find((v) => v.id === vehicleId) || VEHICLES[0];
  return {
    color: spec.defaultColor,
    finish: spec.defaultFinish,
    upgrades: { engine: 0, turbo: 0, tires: 0, suspension: 0, brakes: 0, weight: 0, nitro: 0 },
    tuning: {
      rideHeight: 0,
      stiffness: 1.0,
      frontRearBias: 0.55,
      diffLock: 0.55,
      aeroBalance: 1.0,
      steeringSensitivity: 1.0,
    },
  };
}

function defaultSettings(): GameSettings {
  const isTouch = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);
  return {
    graphicsPreset: isTouch ? 'medium' : 'high',
    resolutionScale: isTouch ? 0.85 : 1.0,
    units: 'kmh',
    transmission: 'auto',
    absEnabled: true,
    tcsEnabled: true,
    counterSteerAssist: true,
    cameraFov: 68,
    masterVolume: 0.72,
    engineVolume: 0.78,
    sfxVolume: 0.72,
    musicVolume: 0.36,
    musicEnabled: true,
    timeCycleSpeed: 1,
    touchMode: isTouch ? 'buttons' : 'off',
    touchOpacity: 0.78,
    touchScale: 1.0,
    showFps: false,
    unlockAllSandbox: false,
  };
}

export class SaveManager {
  public state: SaveState;

  constructor() {
    this.state = this.load();
  }

  private createFreshState(): SaveState {
    const owned: Record<string, OwnedVehicleConfig> = {};
    for (const v of VEHICLES) {
      if (v.starter) {
        owned[v.id] = defaultVehicleConfig(v.id);
      }
    }
    return {
      version: 1,
      playerName: 'Driver',
      credits: 45000,
      xp: 0,
      level: 1,
      totalDistanceKm: 0,
      totalDriftPoints: 0,
      topSpeedEverKmh: 0,
      racesWon: 0,
      ownedVehicles: owned,
      selectedVehicleId: 'kurokawa_rxs',
      eventRecords: {},
      achievements: [],
      settings: defaultSettings(),
    };
  }

  private load(): SaveState {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return this.createFreshState();
      const parsed = JSON.parse(raw) as Partial<SaveState>;
      const fresh = this.createFreshState();
      return {
        ...fresh,
        ...parsed,
        ownedVehicles: { ...fresh.ownedVehicles, ...(parsed.ownedVehicles || {}) },
        settings: { ...fresh.settings, ...(parsed.settings || {}) },
        eventRecords: parsed.eventRecords || {},
        achievements: parsed.achievements || [],
      };
    } catch {
      return this.createFreshState();
    }
  }

  public save() {
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(this.state));
    } catch {
      // Ignore quota errors in restricted webviews
    }
  }

  public resetAll() {
    this.state = this.createFreshState();
    this.save();
  }

  public ownsVehicle(id: string): boolean {
    return this.state.settings.unlockAllSandbox || !!this.state.ownedVehicles[id];
  }

  public getVehicleConfig(id: string): OwnedVehicleConfig {
    if (!this.state.ownedVehicles[id]) {
      this.state.ownedVehicles[id] = defaultVehicleConfig(id);
    }
    return this.state.ownedVehicles[id];
  }

  public buyVehicle(id: string, price: number): boolean {
    if (this.state.ownedVehicles[id]) return true;
    if (this.state.credits < price) return false;
    this.state.credits -= price;
    this.state.ownedVehicles[id] = defaultVehicleConfig(id);
    this.state.selectedVehicleId = id;
    this.save();
    return true;
  }

  public getUpgradeCost(currentLevel: number): number {
    return 3500 + currentLevel * 4200;
  }

  public buyUpgrade(vehicleId: string, key: keyof VehicleUpgrades): boolean {
    const cfg = this.getVehicleConfig(vehicleId);
    const cur = cfg.upgrades[key];
    if (cur >= 5) return false;
    const cost = this.getUpgradeCost(cur);
    if (this.state.credits < cost) return false;
    this.state.credits -= cost;
    cfg.upgrades[key] = cur + 1;
    this.unlockAchievement('tuner');
    this.save();
    return true;
  }

  public addXpAndCredits(xp: number, credits: number) {
    this.state.credits += Math.round(credits);
    this.state.xp += Math.round(xp);
    const newLevel = 1 + Math.floor(this.state.xp / 650);
    if (newLevel > this.state.level) {
      this.state.level = newLevel;
    }
    this.save();
  }

  public unlockAchievement(id: string): AchievementDef | null {
    if (this.state.achievements.includes(id)) return null;
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (!def) return null;
    this.state.achievements.push(id);
    this.state.credits += def.rewardCredits;
    this.save();
    return def;
  }

  public checkProgressAchievements(nightWin = false, lastDriftCombo = 0): AchievementDef[] {
    const unlocked: AchievementDef[] = [];
    const tryUnlock = (id: string) => {
      const a = this.unlockAchievement(id);
      if (a) unlocked.push(a);
    };
    if (this.state.totalDistanceKm >= 1) tryUnlock('first_drive');
    if (this.state.totalDistanceKm >= 20) tryUnlock('explorer_20');
    if (this.state.topSpeedEverKmh >= 250) tryUnlock('speed_250');
    if (this.state.topSpeedEverKmh >= 340) tryUnlock('speed_340');
    if (this.state.racesWon >= 1) tryUnlock('first_win');
    if (this.state.totalDriftPoints >= 25000) tryUnlock('drift_king');
    if (lastDriftCombo >= 4000) tryUnlock('big_combo');
    const ownedCount = Object.keys(this.state.ownedVehicles).length;
    if (ownedCount >= 5) tryUnlock('collector_5');
    if (ownedCount >= 10) tryUnlock('collector_10');
    if (nightWin) tryUnlock('night_runner');
    return unlocked;
  }
}
