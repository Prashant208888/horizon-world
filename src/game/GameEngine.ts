import * as THREE from 'three';
import {
  CameraMode,
  GraphicsPreset,
  PaintFinish,
  RaceHUDState,
  RaceResult,
  ScreenState,
  VehicleSpec,
  VehicleTelemetry,
  VehicleUpgrades,
  WeatherType,
} from '../types';
import { VEHICLE_MAP, VEHICLES } from '../data/vehicles';
import { createTextures, TextureBundle } from '../world/TextureFactory';
import { RoadNetwork } from '../world/RoadNetwork';
import { WorldManager } from '../world/WorldManager';
import { ParticleSystem } from '../world/ParticleSystem';
import { buildVehicle, BuiltVehicle } from '../vehicles/VehicleBuilder';
import { VehiclePhysics } from '../vehicles/VehiclePhysics';
import { AudioManager } from '../audio/AudioManager';
import { SaveManager } from './SaveManager';
import { InputManager } from './InputManager';
import { CameraController } from './CameraController';
import { TrafficSystem } from './TrafficSystem';
import { RacingAI } from './RacingAI';
import { RaceManager } from './RaceManager';

export interface EngineSnapshot {
  screen: ScreenState;
  telemetry: VehicleTelemetry;
  raceHud: RaceHUDState;
  cameraMode: CameraMode;
  fps: number;
  timeOfDay: number;
  weather: WeatherType;
  nearbyEventName: string | null;
  nearbyEventId: string | null;
  selectedVehicle: VehicleSpec;
}

export class GameEngine {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly textures: TextureBundle;
  public readonly roadNetwork: RoadNetwork;
  public readonly world: WorldManager;
  public readonly particles: ParticleSystem;
  public readonly audio: AudioManager;
  public readonly save: SaveManager;
  public readonly input: InputManager;
  public readonly cameraCtrl: CameraController;
  public readonly traffic: TrafficSystem;
  public readonly ai: RacingAI;
  public readonly raceManager: RaceManager;

  public vehicle: BuiltVehicle;
  public physics: VehiclePhysics;
  public currentSpec: VehicleSpec;
  public screen: ScreenState = 'title';

  public onSnapshot?: (snap: EngineSnapshot) => void;
  public onRaceFinish?: (result: RaceResult) => void;
  public onToast?: (msg: string, accent?: string) => void;

  private lastTime = 0;
  private rafId = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private uiTick = 0;
  private saveTick = 0;
  private savedPreGaragePos = { x: 0, y: 4, z: 0, yaw: 0 };
  private smokeTimer = 0;
  private qualityRainFactor = 1.0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.save = new SaveManager();
    this.audio = new AudioManager();
    this.input = new InputManager();

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: this.save.state.settings.graphicsPreset !== 'low',
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      this.save.state.settings.cameraFov,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.25,
      3600
    );

    this.textures = createTextures();
    this.roadNetwork = new RoadNetwork();
    this.world = new WorldManager(this.scene, this.roadNetwork, this.textures);
    this.particles = new ParticleSystem(this.textures);
    this.scene.add(this.particles.group);

    this.traffic = new TrafficSystem(this.roadNetwork, this.textures);
    this.scene.add(this.traffic.group);

    this.ai = new RacingAI(this.roadNetwork, this.textures);
    this.scene.add(this.ai.group);

    this.raceManager = new RaceManager(this.roadNetwork, this.world, this.ai, this.save);
    this.cameraCtrl = new CameraController(this.camera);

    // Build player vehicle at coastal/city scenic viewpoint
    this.currentSpec = VEHICLE_MAP.get(this.save.state.selectedVehicleId) || VEHICLES[0];
    const cfg = this.save.getVehicleConfig(this.currentSpec.id);
    this.audio.setSoundType(this.currentSpec.soundType);

    this.vehicle = buildVehicle(this.currentSpec, this.textures, {
      color: cfg.color,
      finish: cfg.finish,
      isPlayer: true,
    });
    this.scene.add(this.vehicle.root);

    this.physics = new VehiclePhysics(this.currentSpec, cfg, this.roadNetwork, this.world.colliders, {
      onCollision: (impact, pt) => {
        this.audio.playImpact(impact);
        for (let i = 0; i < 10; i++) {
          this.particles.emitSpark(
            pt.x,
            pt.y + 0.3,
            pt.z,
            (Math.random() - 0.5) * 14,
            3 + Math.random() * 8,
            (Math.random() - 0.5) * 14
          );
        }
      },
      onShift: (_g, upshift) => {
        this.audio.playShift(upshift);
      },
      onBlowOff: () => {
        this.audio.playBlowOff();
      },
      onDriftBank: (pts, combo) => {
        this.save.state.totalDriftPoints += pts;
        this.raceManager.addDriftPoints(pts);
        if (this.screen === 'playing') {
          this.onToast?.(`DRIFT +${pts.toLocaleString()} (×${combo})`, '#f59e0b');
        }
        const unlocked = this.save.checkProgressAchievements(false, pts);
        unlocked.forEach((a) => this.onToast?.(`ACHIEVEMENT: ${a.name} (+${a.rewardCredits.toLocaleString()} CR)`, '#22c55e'));
      },
    });

    // Scenic spawn facing coastal highway toward suspension bridge & sunset!
    const spawnS = this.roadNetwork.sampleRoadAtDistance('islandLoop', 25);
    this.physics.teleport(spawnS.x, spawnS.y, spawnS.z, Math.atan2(spawnS.tx, spawnS.tz));
    this.syncVehicleMesh();

    this.applyGraphicsPreset(this.save.state.settings.graphicsPreset);
    this.syncAudioSettings();

    // Input hooks
    this.input.onCameraSwitch = () => {
      if (this.screen !== 'playing') return;
      const mode = this.cameraCtrl.cycleMode();
      this.audio.playUiBeep(720, 0.05);
      this.onToast?.(`CAMERA: ${mode.toUpperCase()}`);
    };
    this.input.onResetCar = () => {
      if (this.screen !== 'playing') return;
      this.resetToNearestRoad();
    };
    this.input.onInteractEvent = () => {
      if (this.screen === 'playing' && !this.raceManager.activeEvent && this.raceManager.nearbyFreeRoamEvent) {
        this.startEvent(this.raceManager.nearbyFreeRoamEvent.id);
      }
    };

    window.addEventListener('resize', this.handleResize);
    this.handleResize();
    this.lastTime = performance.now();
    this.loop(this.lastTime);
  }

  private handleResize = () => {
    const w = window.innerWidth;
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const scale = this.save.state.settings.resolutionScale;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * scale);
    this.renderer.setSize(w, h, false);
  };

  public applyGraphicsPreset(preset: GraphicsPreset) {
    this.save.state.settings.graphicsPreset = preset;
    switch (preset) {
      case 'low':
        this.save.state.settings.resolutionScale = 0.65;
        this.renderer.shadowMap.enabled = false;
        this.traffic.setCount(4);
        this.qualityRainFactor = 0.35;
        break;
      case 'medium':
        this.save.state.settings.resolutionScale = 0.85;
        this.renderer.shadowMap.enabled = true;
        this.world.sunLight.shadow.mapSize.set(1024, 1024);
        this.traffic.setCount(8);
        this.qualityRainFactor = 0.65;
        break;
      case 'high':
        this.save.state.settings.resolutionScale = 1.0;
        this.renderer.shadowMap.enabled = true;
        this.world.sunLight.shadow.mapSize.set(2048, 2048);
        this.traffic.setCount(12);
        this.qualityRainFactor = 1.0;
        break;
      case 'ultra':
        this.save.state.settings.resolutionScale = 1.2;
        this.renderer.shadowMap.enabled = true;
        this.world.sunLight.shadow.mapSize.set(2048, 2048);
        this.traffic.setCount(14);
        this.qualityRainFactor = 1.3;
        break;
    }
    this.handleResize();
    this.save.save();
  }

  public syncAudioSettings() {
    const s = this.save.state.settings;
    this.audio.masterVolume = s.masterVolume;
    this.audio.engineVolume = s.engineVolume;
    this.audio.sfxVolume = s.sfxVolume;
    this.audio.musicVolume = s.musicVolume;
    this.audio.musicEnabled = s.musicEnabled;
    this.cameraCtrl.baseFov = s.cameraFov;
  }

  public setScreen(screen: ScreenState) {
    this.audio.unlock();
    const prev = this.screen;
    this.screen = screen;

    if (screen === 'garage' && prev !== 'garage') {
      this.savedPreGaragePos = {
        x: this.physics.pos.x,
        y: this.physics.pos.y,
        z: this.physics.pos.z,
        yaw: this.physics.yaw,
      };
      // Park cleanly on scenic Kuroi GP straight for showroom feel
      const s = this.roadNetwork.sampleRoadAtDistance('circuitLoop', 35);
      this.physics.teleport(s.x, s.y, s.z, Math.atan2(s.tx, s.tz) + 0.35);
      this.traffic.group.visible = false;
    } else if (prev === 'garage' && screen === 'playing') {
      this.traffic.group.visible = this.traffic.enabled;
      if (!this.raceManager.activeEvent) {
        this.physics.teleport(
          this.savedPreGaragePos.x,
          this.savedPreGaragePos.y,
          this.savedPreGaragePos.z,
          this.savedPreGaragePos.yaw
        );
      }
    }

    if (screen === 'playing' && !this.raceManager.activeEvent) {
      this.physics.frozen = false;
    }
  }

  public selectVehicle(id: string) {
    const spec = VEHICLE_MAP.get(id);
    if (!spec) return;
    if (!this.save.ownsVehicle(id)) return;
    this.currentSpec = spec;
    this.save.state.selectedVehicleId = id;
    this.save.save();

    const cfg = this.save.getVehicleConfig(id);
    const keepPos = this.physics.pos.clone();
    const keepYaw = this.physics.yaw;

    this.scene.remove(this.vehicle.root);
    this.vehicle = buildVehicle(spec, this.textures, {
      color: cfg.color,
      finish: cfg.finish,
      isPlayer: true,
    });
    this.scene.add(this.vehicle.root);

    this.physics.setVehicle(spec, cfg);
    this.physics.teleport(keepPos.x, keepPos.y, keepPos.z, keepYaw);
    this.audio.setSoundType(spec.soundType);
    this.syncVehicleMesh();
    this.audio.playUiBeep(820, 0.08);
  }

  public previewVehicleInGarage(id: string) {
    const spec = VEHICLE_MAP.get(id);
    if (!spec) return;
    const cfg = this.save.getVehicleConfig(id);
    const keepPos = this.physics.pos.clone();
    const keepYaw = this.physics.yaw;
    this.currentSpec = spec;

    this.scene.remove(this.vehicle.root);
    this.vehicle = buildVehicle(spec, this.textures, {
      color: cfg.color,
      finish: cfg.finish,
      isPlayer: true,
    });
    this.scene.add(this.vehicle.root);
    this.physics.setVehicle(spec, cfg);
    this.physics.teleport(keepPos.x, keepPos.y, keepPos.z, keepYaw);
    this.audio.setSoundType(spec.soundType);
    this.syncVehicleMesh();
  }

  public updateCurrentPaint(color: string, finish: PaintFinish) {
    const cfg = this.save.getVehicleConfig(this.currentSpec.id);
    cfg.color = color;
    cfg.finish = finish;
    this.vehicle.setPaint(color, finish);
    this.save.save();
  }

  public buyVehicle(id: string): boolean {
    const spec = VEHICLE_MAP.get(id);
    if (!spec) return false;
    const ok = this.save.buyVehicle(id, spec.price);
    if (ok) {
      this.selectVehicle(id);
      this.onToast?.(`PURCHASED ${spec.brand.toUpperCase()} ${spec.name.toUpperCase()}!`, '#22c55e');
      const unlocked = this.save.checkProgressAchievements();
      unlocked.forEach((a) => this.onToast?.(`ACHIEVEMENT: ${a.name} (+${a.rewardCredits.toLocaleString()} CR)`, '#22c55e'));
    } else {
      this.onToast?.('NOT ENOUGH CREDITS', '#ef4444');
    }
    return ok;
  }

  public buyUpgrade(key: keyof VehicleUpgrades): boolean {
    const ok = this.save.buyUpgrade(this.currentSpec.id, key);
    if (ok) {
      this.physics.updateConfig(this.save.getVehicleConfig(this.currentSpec.id));
      this.audio.playUiBeep(920, 0.08);
      this.onToast?.(`UPGRADED ${key.toUpperCase()}!`, '#ff5a26');
    }
    return ok;
  }

  public startEvent(eventId: string, continueChamp = false) {
    this.audio.unlock();
    // Ensure selected vehicle is an owned one if leaving garage after previewing locked car
    if (!this.save.ownsVehicle(this.currentSpec.id)) {
      this.selectVehicle(this.save.state.selectedVehicleId);
    }
    const ev = this.raceManager.startEvent(eventId, this.physics, this.currentSpec.vehicleClass, continueChamp);
    if (ev) {
      this.screen = 'playing';
      this.traffic.group.visible = ev.mode === 'street' ? true : false;
      this.syncVehicleMesh();
      this.onToast?.(`${ev.name.toUpperCase()} — ${ev.subtitle}`, '#ff5a26');
    }
  }

  public fastTravel(x: number, z: number) {
    const s = this.roadNetwork.sampleGround(x, z, 15);
    this.raceManager.stopEvent(this.physics);
    this.physics.teleport(x, s.height, z, Math.atan2(s.roadTangentX, s.roadTangentZ));
    this.traffic.group.visible = this.traffic.enabled;
    this.screen = 'playing';
    this.syncVehicleMesh();
    this.onToast?.(`ARRIVED: ${this.roadNetwork.getBiomeName(x, z).toUpperCase()}`);
  }

  public resetToNearestRoad() {
    const s = this.physics.surface;
    if (s.onRoad) {
      this.physics.teleport(this.physics.pos.x, s.height, this.physics.pos.z, Math.atan2(s.roadTangentX, s.roadTangentZ));
    } else {
      const spawn = this.roadNetwork.sampleRoadAtDistance('islandLoop', 25);
      this.physics.teleport(spawn.x, spawn.y, spawn.z, Math.atan2(spawn.tx, spawn.tz));
    }
    this.onToast?.('VEHICLE RESET TO ROAD');
  }

  private syncVehicleMesh() {
    this.vehicle.root.position.copy(this.physics.pos);
    this.vehicle.root.rotation.set(0, this.physics.yaw, 0);
    this.vehicle.bodyGroup.rotation.set(this.physics.pitch, 0, this.physics.roll);
    this.vehicle.bodyGroup.position.y = this.save.getVehicleConfig(this.currentSpec.id).tuning.rideHeight * 0.5;

    // Working interior steering wheel rotates with wheel angle!
    this.vehicle.steeringWheel.rotation.z = -this.physics.visualSteerAngle * 3.1;

    // Animate 4 wheels (steering, rolling spin, vertical suspension travel)
    const r = this.currentSpec.dimensions.wheelRadius;
    for (let i = 0; i < 4; i++) {
      this.vehicle.wheels[i].position.y = r + this.physics.wheelCompression[i] * 0.6;
      this.vehicle.wheelSpinMeshes[i].rotation.x = this.physics.wheelSpinAngle;
    }
    this.vehicle.frontSteerPivots[0].rotation.y = this.physics.visualSteerAngle;
    this.vehicle.frontSteerPivots[1].rotation.y = this.physics.visualSteerAngle;

    this.vehicle.setDamageVisual(this.physics.damage);
  }

  private loop = (now: number) => {
    this.rafId = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) * 0.001));
    this.lastTime = now;

    // FPS tracking
    this.fpsAccum += dt;
    this.fpsFrames++;
    if (this.fpsAccum >= 0.4) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      this.fpsAccum = 0;
      this.fpsFrames = 0;
    }

    const settings = this.save.state.settings;
    const isPlaying = this.screen === 'playing';

    // Advance dynamic day/night cycle
    if (settings.timeCycleSpeed > 0 && this.screen !== 'pause') {
      this.world.timeOfDay = (this.world.timeOfDay + dt * 0.05 * settings.timeCycleSpeed) % 24;
    }

    // Physics step
    const inp = isPlaying
      ? this.input.sample(dt)
      : { throttle: 0, brake: 0, steer: 0, handbrake: false, nitro: false, shiftUp: false, shiftDown: false };

    const nitroActive = isPlaying && inp.nitro && this.physics.nitro > 1 && inp.throttle > 0.1 && !this.physics.frozen;
    if (isPlaying) {
      const prevDist = this.physics.distanceDrivenM;
      this.physics.step(dt, inp, {
        transmission: settings.transmission,
        absEnabled: settings.absEnabled,
        tcsEnabled: settings.tcsEnabled,
        counterSteerAssist: settings.counterSteerAssist,
        roadWetness: this.world.roadWetness,
      });

      const deltaKm = (this.physics.distanceDrivenM - prevDist) / 1000;
      this.save.state.totalDistanceKm += deltaKm;
      const spd = this.physics.getSpeedKmh();
      if (spd > this.save.state.topSpeedEverKmh) this.save.state.topSpeedEverKmh = spd;

      // Traffic collision
      if (this.traffic.group.visible) {
        this.traffic.resolvePlayerCollision(this.physics.pos, this.physics.vel, (impact, pt) => {
          this.physics.damage = Math.min(1, this.physics.damage + impact * 0.01);
          this.physics.screenShake = Math.min(0.8, impact * 0.05);
          this.audio.playImpact(impact);
          for (let i = 0; i < 8; i++) {
            this.particles.emitSpark(pt.x, pt.y, pt.z, (Math.random() - 0.5) * 12, 3 + Math.random() * 6, (Math.random() - 0.5) * 12);
          }
        });
      }
      // AI rival collision
      if (this.ai.racers.length > 0 && !this.physics.frozen) {
        this.ai.resolvePlayerCollision(this.physics.pos, this.physics.vel, (impact, pt) => {
          this.physics.damage = Math.min(1, this.physics.damage + impact * 0.008);
          this.physics.screenShake = Math.min(0.65, impact * 0.04);
          this.audio.playImpact(impact);
          for (let i = 0; i < 6; i++) {
            this.particles.emitSpark(pt.x, pt.y, pt.z, (Math.random() - 0.5) * 10, 2 + Math.random() * 5, (Math.random() - 0.5) * 10);
          }
        });
      }
    }

    this.syncVehicleMesh();

    // Update functional headlights & brake lights
    const lightsOn = this.world.nightFactor > 0.25 || this.physics.surface.isTunnel || this.world.weather === 'fog' || this.world.weather === 'rain';
    this.vehicle.setLights(lightsOn, inp.brake > 0.1 || inp.handbrake, this.physics.gear === -1, this.physics.damage);

    // Emit tire smoke / gravel dust / nitro flames / damage smoke
    this.smokeTimer += dt;
    if (this.smokeTimer >= 0.032) {
      this.smokeTimer = 0;
      const spd = this.physics.getSpeedKmh();
      const surf = this.physics.surface.surface;
      const rearSlip = Math.max(this.physics.wheelSlip[2], this.physics.wheelSlip[3]);
      if (isPlaying && spd > 22 && (rearSlip > 0.36 || surf === 'gravel' || surf === 'sand')) {
        for (const wi of [2, 3]) {
          const wp = new THREE.Vector3();
          this.vehicle.wheels[wi].getWorldPosition(wp);
          if (surf === 'gravel' || surf === 'sand') {
            this.particles.emitSmoke(wp.x, wp.y - 0.1, wp.z, (Math.random() - 0.5) * 2, 1.2 + Math.random(), (Math.random() - 0.5) * 2, 0.72, 0.58, 0.42, 0.75);
          } else {
            this.particles.emitSmoke(wp.x, wp.y - 0.1, wp.z, (Math.random() - 0.5) * 1.4, 0.9 + Math.random(), (Math.random() - 0.5) * 1.4, 0.9, 0.92, 0.96, 0.85);
          }
        }
      }
      // Exhaust nitro flames & shift backfire
      if (nitroActive || this.physics.backfireFlash > 0) {
        for (const ex of this.vehicle.exhaustPositions) {
          const wp = ex.clone().applyMatrix4(this.vehicle.bodyGroup.matrixWorld);
          this.particles.emitSpark(wp.x, wp.y, wp.z, -Math.sin(this.physics.yaw) * 8, 0.3, -Math.cos(this.physics.yaw) * 8, nitroActive);
        }
      }
      // Engine damage smoke if heavily damaged
      if (this.physics.damage > 0.65) {
        const hood = new THREE.Vector3(0, 0.9, 1.8).applyMatrix4(this.vehicle.bodyGroup.matrixWorld);
        this.particles.emitSmoke(hood.x, hood.y, hood.z, 0, 2.2, 0, 0.25, 0.25, 0.28, 1.1);
      }
    }

    // Update World, Traffic, Particles & Camera
    this.world.updateAtmosphere(dt, this.physics.pos);
    this.particles.rainIntensity = this.world.weather === 'rain' ? 1.0 : 0.0;
    this.particles.update(dt, this.physics.pos, this.qualityRainFactor);
    if (this.screen !== 'pause' && this.screen !== 'garage') {
      this.traffic.update(dt, this.physics.pos, this.world.nightFactor);
    }

    const camMode = this.screen === 'title' ? 'title' : this.screen === 'garage' ? 'garage' : 'playing';
    this.cameraCtrl.update(dt, this.physics, this.vehicle, this.input.lookBack, camMode, nitroActive);

    // Update Race Manager
    const { hud, finishedResult } = isPlaying
      ? this.raceManager.update(
          dt,
          this.physics,
          (stage) => this.audio.playUiBeep(stage === 0 ? 960 : 480, stage === 0 ? 0.22 : 0.12),
          () => this.audio.playUiBeep(880, 0.09)
        )
      : {
          hud: {
            active: false,
            mode: 'free_roam' as const,
            eventName: 'Free Roam',
            countdown: 0,
            elapsedSec: 0,
            position: 1,
            totalRacers: 1,
            lap: 1,
            totalLaps: 1,
            checkpointIndex: 0,
            totalCheckpoints: 0,
            progressPct: 0,
            distanceRemainingM: 0,
            driftScore: 0,
            driftTarget: 0,
            wrongWay: false,
          },
          finishedResult: undefined,
        };

    if (finishedResult) {
      this.screen = 'results';
      this.onRaceFinish?.(finishedResult);
    }

    // Audio synth update
    const maxSlip = Math.max(...this.physics.wheelSlip);
    this.audio.update({
      rpm: this.physics.rpm,
      redlineRpm: this.currentSpec.redlineRpm,
      throttle: inp.throttle,
      speedKmh: this.physics.getSpeedKmh(),
      turboBar: this.physics.turboBar,
      slip: maxSlip,
      surface: this.physics.surface.surface,
      rainIntensity: this.particles.rainIntensity,
      paused: this.screen === 'pause' || this.screen === 'title' || this.screen === 'map' || this.screen === 'settings',
    });

    // Periodic save
    this.saveTick += dt;
    if (this.saveTick >= 6) {
      this.saveTick = 0;
      const ach = this.save.checkProgressAchievements();
      ach.forEach((a) => this.onToast?.(`ACHIEVEMENT: ${a.name} (+${a.rewardCredits.toLocaleString()} CR)`, '#22c55e'));
      this.save.save();
    }

    // Render 3D scene!
    this.renderer.render(this.scene, this.camera);

    // Throttled UI telemetry push (~30Hz keeps DOM ultra crisp & zero frame hitch)
    this.uiTick += dt;
    if (this.uiTick >= 0.032) {
      this.uiTick = 0;
      const tel = this.physics.getTelemetry();
      tel.throttle = inp.throttle;
      tel.brake = inp.brake;
      tel.handbrake = inp.handbrake;
      tel.nitroActive = nitroActive;

      this.onSnapshot?.({
        screen: this.screen,
        telemetry: tel,
        raceHud: hud,
        cameraMode: this.cameraCtrl.mode,
        fps: this.currentFps,
        timeOfDay: this.world.timeOfDay,
        weather: this.world.weather,
        nearbyEventName: this.raceManager.nearbyFreeRoamEvent?.name || null,
        nearbyEventId: this.raceManager.nearbyFreeRoamEvent?.id || null,
        selectedVehicle: this.currentSpec,
      });
    }
  };

  public dispose() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.input.dispose();
    this.renderer.dispose();
  }
}
