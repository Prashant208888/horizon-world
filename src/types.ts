export type VehicleClass =
  | 'JDM'
  | 'Sports'
  | 'Muscle'
  | 'Supercar'
  | 'Hypercar'
  | 'Rally'
  | 'Off-Road';

export type Drivetrain = 'RWD' | 'AWD' | 'FWD';

export type PaintFinish = 'metallic' | 'matte' | 'pearl' | 'satin' | 'chrome';

export type EngineSoundType =
  | 'i6_turbo'
  | 'rotary'
  | 'v8_muscle'
  | 'v8_flat'
  | 'v10_scream'
  | 'v12_hyper'
  | 'boxer_rally'
  | 'v6_offroad';

export type BodyStyle =
  | 'jdm_coupe'
  | 'jdm_wedge'
  | 'sports_gt'
  | 'muscle_fastback'
  | 'super_mid'
  | 'hyper_aero'
  | 'rally_hatch'
  | 'offroad_truck'
  | 'offroad_suv';

export interface VehicleDimensions {
  length: number;
  width: number;
  height: number;
  wheelbase: number;
  trackWidth: number;
  wheelRadius: number;
  wheelWidth: number;
  groundClearance: number;
  cabinStart: number; // -0.5..0.5 relative Z (+Z is front)
  cabinEnd: number;
  cabinHeight: number;
}

export interface VehicleSpec {
  id: string;
  name: string;
  brand: string;
  year: number;
  vehicleClass: VehicleClass;
  bodyStyle: BodyStyle;
  soundType: EngineSoundType;
  drivetrain: Drivetrain;
  price: number;
  starter?: boolean;
  defaultColor: string;
  defaultFinish: PaintFinish;
  accentColor: string;
  dimensions: VehicleDimensions;
  // Base performance stats
  massKg: number;
  horsepower: number;
  torqueNm: number;
  redlineRpm: number;
  idleRpm: number;
  topSpeedKmh: number;
  maxBrakeForce: number;
  gearRatios: number[];
  finalDrive: number;
  hasTurbo: boolean;
  turboBoostBar: number;
  // Handling character
  gripBase: number;         // tire friction coefficient multiplier
  offroadGrip: number;      // grip retention on gravel/sand/grass
  suspensionStiffness: number;
  suspensionDamping: number;
  suspensionTravel: number;
  rollStiffness: number;
  downforceFactor: number;
  driftTendency: number;    // 0.7..1.4
  // Visual cues
  hasWing: 'none' | 'lip' | 'gt' | 'swan' | 'rally' | 'roof_rack';
  hasRoofScoop: boolean;
  hasLightbar: boolean;
  exhaustCount: 1 | 2 | 4;
  rating: {
    speed: number;
    accel: number;
    handling: number;
    braking: number;
    offroad: number;
  };
}

export interface VehicleUpgrades {
  engine: number;      // 0..5
  turbo: number;       // 0..5
  tires: number;       // 0..5
  suspension: number;  // 0..5
  brakes: number;      // 0..5
  weight: number;      // 0..5
  nitro: number;       // 0..5
}

export interface VehicleTuning {
  rideHeight: number;        // -0.05..0.08 m
  stiffness: number;         // 0.75..1.35
  frontRearBias: number;     // 0.35..0.65 (brake bias)
  diffLock: number;          // 0.1..1.0
  aeroBalance: number;       // 0.7..1.4
  steeringSensitivity: number; // 0.7..1.3
}

export interface OwnedVehicleConfig {
  color: string;
  finish: PaintFinish;
  upgrades: VehicleUpgrades;
  tuning: VehicleTuning;
}

export type SurfaceType = 'asphalt' | 'wet' | 'curb' | 'concrete' | 'gravel' | 'sand' | 'grass' | 'water';

export type WeatherType = 'clear' | 'overcast' | 'rain' | 'fog';

export type CameraMode = 'chase' | 'cockpit' | 'hood' | 'bumper' | 'cinematic';

export type GraphicsPreset = 'low' | 'medium' | 'high' | 'ultra';

export type TouchControlMode = 'off' | 'buttons' | 'wheel';

export type GameModeId =
  | 'free_roam'
  | 'circuit'
  | 'street'
  | 'drift'
  | 'time_trial'
  | 'drag'
  | 'checkpoint'
  | 'offroad'
  | 'championship';

export type ScreenState = 'title' | 'playing' | 'garage' | 'map' | 'settings' | 'pause' | 'results';

export interface RaceEvent {
  id: string;
  name: string;
  subtitle: string;
  mode: Exclude<GameModeId, 'free_roam'>;
  roadId: string;
  laps: number;
  aiCount: number;
  difficulty: 'easy' | 'medium' | 'hard';
  recommendedClass: VehicleClass | 'Any';
  timeOfDay: number; // 0..24
  weather: WeatherType;
  rewardCredits: number;
  rewardXp: number;
  targetTimeSec?: number;     // gold time for time trial / drag / checkpoint
  targetDriftScore?: number;  // gold score for drift
  startDistanceOffset?: number;
  isReverse?: boolean;
  lengthMeters: number;
  markerX: number;
  markerZ: number;
  championshipEvents?: string[];
}

export interface AchievementDef {
  id: string;
  name: string;
  description: string;
  rewardCredits: number;
}

export interface GameSettings {
  graphicsPreset: GraphicsPreset;
  resolutionScale: number; // 0.5..1.5
  units: 'kmh' | 'mph';
  transmission: 'auto' | 'manual';
  absEnabled: boolean;
  tcsEnabled: boolean;
  counterSteerAssist: boolean;
  cameraFov: number; // 58..82
  masterVolume: number;
  engineVolume: number;
  sfxVolume: number;
  musicVolume: number;
  musicEnabled: boolean;
  timeCycleSpeed: number; // 0 = paused, 1 = normal (24h in ~8 min), 4 = fast
  touchMode: TouchControlMode;
  touchOpacity: number; // 0.35..1.0
  touchScale: number;   // 0.8..1.25
  showFps: boolean;
  unlockAllSandbox: boolean;
}

export interface EventRecord {
  bestTimeSec?: number;
  bestDriftScore?: number;
  bestPosition?: number;
  medal?: 'gold' | 'silver' | 'bronze';
  completions: number;
}

export interface SaveState {
  version: number;
  playerName: string;
  credits: number;
  xp: number;
  level: number;
  totalDistanceKm: number;
  totalDriftPoints: number;
  topSpeedEverKmh: number;
  racesWon: number;
  ownedVehicles: Record<string, OwnedVehicleConfig>;
  selectedVehicleId: string;
  eventRecords: Record<string, EventRecord>;
  achievements: string[];
  settings: GameSettings;
}

export interface VehicleTelemetry {
  speedKmh: number;
  rpm: number;
  redlineRpm: number;
  gear: number; // -1 = R, 0 = N, 1..N
  gearLabel: string;
  throttle: number;
  brake: number;
  handbrake: boolean;
  steerAngle: number;
  turboBar: number;
  nitro: number; // 0..100
  nitroActive: boolean;
  absActive: boolean;
  tcsActive: boolean;
  isDrifting: boolean;
  driftAngleDeg: number;
  driftPointsPending: number;
  driftCombo: number;
  damage: number; // 0..1
  surface: SurfaceType;
  headingDeg: number;
  altitudeM: number;
  biome: string;
  wheelSlip: [number, number, number, number];
}

export interface RaceHUDState {
  active: boolean;
  mode: GameModeId;
  eventName: string;
  countdown: number; // >0 means counting down (3, 2, 1, 0 = GO)
  elapsedSec: number;
  position: number;
  totalRacers: number;
  lap: number;
  totalLaps: number;
  checkpointIndex: number;
  totalCheckpoints: number;
  checkpointTimeLeft?: number;
  progressPct: number;
  distanceRemainingM: number;
  driftScore: number;
  driftTarget: number;
  targetTimeSec?: number;
  wrongWay: boolean;
  dragTreeStage?: number; // 0=off, 1..3=amber, 4=green, -1=false start
  championshipRound?: number;
  championshipTotal?: number;
  championshipPoints?: number;
  rivalGapSec?: number;
}

export interface RaceResult {
  eventId: string;
  eventName: string;
  mode: Exclude<GameModeId, 'free_roam'>;
  position: number;
  totalRacers: number;
  finishTimeSec: number;
  driftScore: number;
  medal: 'gold' | 'silver' | 'bronze' | 'none';
  creditsEarned: number;
  xpEarned: number;
  isNewBest: boolean;
  achievementsUnlocked: AchievementDef[];
  championshipStanding?: { round: number; total: number; points: number; nextEventId?: string };
}

export interface RoadSegment {
  id: number;
  roadId: string;
  x: number;
  y: number;
  z: number;
  tx: number; // unit tangent x
  ty: number;
  tz: number; // unit tangent z
  nx: number; // right normal x
  nz: number; // right normal z
  width: number;
  surface: SurfaceType;
  distance: number; // cumulative arc length from start
  totalLength: number;
  isBridge: boolean;
  isTunnel: boolean;
  hasGuardrail: boolean;
  isCircuit: boolean;
}

export interface SurfaceSample {
  height: number;
  normalX: number;
  normalY: number;
  normalZ: number;
  surface: SurfaceType;
  onRoad: boolean;
  roadId: string | null;
  roadDistFromCenter: number;
  roadHalfWidth: number;
  isBridge: boolean;
  isTunnel: boolean;
  hasGuardrail: boolean;
  roadNormalX: number;
  roadNormalZ: number;
  roadTangentX: number;
  roadTangentZ: number;
}
