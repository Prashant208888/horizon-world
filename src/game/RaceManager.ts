import * as THREE from 'three';
import {
  GameModeId,
  RaceEvent,
  RaceHUDState,
  RaceResult,
} from '../types';
import { EVENT_MAP, RACE_EVENTS } from '../data/events';
import { RoadNetwork } from '../world/RoadNetwork';
import { WorldManager } from '../world/WorldManager';
import { RacingAI } from './RacingAI';
import { VehiclePhysics } from '../vehicles/VehiclePhysics';
import { SaveManager } from './SaveManager';

interface CheckpointNode {
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
  distanceAlong: number;
}

export class RaceManager {
  public activeEvent: RaceEvent | null = null;
  public checkpoints: CheckpointNode[] = [];
  public checkpointIdx = 0;
  public lap = 1;
  public countdown = 0; // 3.4 -> 0
  public elapsedSec = 0;
  public checkpointTimeLeft = 22;
  public driftScore = 0;
  public playerProgress = 0;
  public dragTreeStage = 0;
  public nearbyFreeRoamEvent: RaceEvent | null = null;

  // Championship state
  private championshipQueue: string[] = [];
  private championshipRound = 0;
  private championshipPoints = 0;
  private isChampionshipRun = false;

  constructor(
    private readonly roadNetwork: RoadNetwork,
    private readonly world: WorldManager,
    private readonly ai: RacingAI,
    private readonly save: SaveManager
  ) {}

  public startEvent(
    eventId: string,
    physics: VehiclePhysics,
    playerClass: string,
    continueChampionship = false
  ): RaceEvent | null {
    const ev = EVENT_MAP.get(eventId);
    if (!ev) return null;

    if (ev.mode === 'championship' && ev.championshipEvents && ev.championshipEvents.length > 0 && !continueChampionship) {
      this.isChampionshipRun = true;
      this.championshipQueue = [...ev.championshipEvents];
      this.championshipRound = 1;
      this.championshipPoints = 0;
      return this.startEvent(this.championshipQueue[0], physics, playerClass, true);
    }

    if (!continueChampionship) {
      this.isChampionshipRun = false;
      this.championshipQueue = [];
      this.championshipRound = 0;
      this.championshipPoints = 0;
    }

    this.activeEvent = ev;
    this.lap = 1;
    this.checkpointIdx = 0;
    this.elapsedSec = 0;
    this.driftScore = 0;
    this.countdown = ev.mode === 'drag' ? 3.5 : 3.2;
    this.checkpointTimeLeft = 24;
    this.dragTreeStage = ev.mode === 'drag' ? 1 : 0;
    this.playerProgress = 0;

    // Set event atmosphere
    this.world.timeOfDay = ev.timeOfDay;
    this.world.weather = ev.weather;
    this.world.setBeaconsVisible(false);

    // Build checkpoints along road spline
    const road = this.roadNetwork.getRoad(ev.roadId);
    const startDist = ev.startDistanceOffset ?? (ev.isReverse ? road.totalLength - 20 : 12);
    const isDrag = ev.mode === 'drag';
    const cpCount = isDrag ? 2 : Math.max(8, Math.floor(road.totalLength / 135));
    this.checkpoints = [];

    for (let i = 1; i <= cpCount; i++) {
      const d = isDrag
        ? startDist + (i === 1 ? 200 : 400)
        : startDist + (road.totalLength * (i / cpCount));
      const s = this.roadNetwork.sampleRoadAtDistance(ev.roadId, d);
      this.checkpoints.push({
        x: s.x,
        y: s.y,
        z: s.z,
        yaw: Math.atan2(s.tx, s.tz),
        width: s.width,
        distanceAlong: d - startDist,
      });
    }

    // Place player on starting grid
    const startS = this.roadNetwork.sampleRoadAtDistance(ev.roadId, startDist);
    const playerLane = isDrag ? 3.4 : ev.aiCount > 0 ? 2.6 : 0;
    physics.teleport(
      startS.x + startS.nx * playerLane,
      startS.y,
      startS.z + startS.nz * playerLane,
      Math.atan2(startS.tx, startS.tz)
    );
    physics.repair();
    physics.nitro = physics.nitroCapacity;
    physics.frozen = true;

    // Spawn AI opponents
    this.ai.spawnForEvent({
      roadId: ev.roadId,
      count: ev.aiCount,
      startDistance: startDist,
      difficulty: ev.difficulty,
      isDrag,
      playerClass,
    });

    this.world.setRaceCheckpoints(this.checkpoints, this.checkpointIdx);
    return ev;
  }

  public stopEvent(physics: VehiclePhysics) {
    this.activeEvent = null;
    this.checkpoints = [];
    this.world.setRaceCheckpoints([], 0);
    this.world.setBeaconsVisible(true);
    this.ai.clear();
    physics.frozen = false;
    this.isChampionshipRun = false;
  }

  public addDriftPoints(points: number) {
    if (this.activeEvent?.mode === 'drift') {
      this.driftScore += points;
    }
  }

  public update(
    dt: number,
    physics: VehiclePhysics,
    onCountdownBeep?: (stage: number) => void,
    onCheckpoint?: () => void
  ): { hud: RaceHUDState; finishedResult?: RaceResult } {
    const ev = this.activeEvent;

    // Free roam event beacon detection
    if (!ev) {
      let closest: RaceEvent | null = null;
      let bestD = 26;
      for (const candidate of RACE_EVENTS) {
        const d = Math.hypot(physics.pos.x - candidate.markerX, physics.pos.z - candidate.markerZ);
        if (d < bestD) {
          bestD = d;
          closest = candidate;
        }
      }
      this.nearbyFreeRoamEvent = closest;

      return {
        hud: {
          active: false,
          mode: 'free_roam' as GameModeId,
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
      };
    }

    // Countdown handling
    if (this.countdown > 0) {
      const prevInt = Math.ceil(this.countdown);
      this.countdown -= dt;
      const newInt = Math.ceil(this.countdown);
      if (newInt !== prevInt && newInt >= 0) {
        onCountdownBeep?.(newInt);
      }
      if (ev.mode === 'drag') {
        if (this.countdown > 2.0) this.dragTreeStage = 1;
        else if (this.countdown > 1.0) this.dragTreeStage = 2;
        else if (this.countdown > 0.0) this.dragTreeStage = 3;
        else this.dragTreeStage = 4;
      }
      if (this.countdown <= 0) {
        this.countdown = 0;
        physics.frozen = false;
        if (ev.mode === 'drag') this.dragTreeStage = 4;
      }
    } else {
      this.elapsedSec += dt;
      if (ev.mode === 'checkpoint' || ev.mode === 'drift') {
        this.checkpointTimeLeft -= dt;
      }
    }

    // Update AI
    const road = this.roadNetwork.getRoad(ev.roadId);
    const totalTargetDist = ev.mode === 'drag' ? 400 : road.totalLength * ev.laps;
    this.ai.update(
      dt,
      this.countdown > 0,
      this.elapsedSec,
      ev.laps,
      ev.mode === 'drag',
      this.playerProgress,
      this.world.nightFactor
    );

    // Check active checkpoint proximity
    const cp = this.checkpoints[this.checkpointIdx];
    let wrongWay = false;
    let distRemaining = totalTargetDist - this.playerProgress;

    if (cp) {
      const d = Math.hypot(physics.pos.x - cp.x, physics.pos.z - cp.z);
      // Wrong-way check
      const toCpX = cp.x - physics.pos.x;
      const toCpZ = cp.z - physics.pos.z;
      const len = Math.hypot(toCpX, toCpZ) || 1;
      const fwdX = Math.sin(physics.yaw);
      const fwdZ = Math.cos(physics.yaw);
      const align = (toCpX / len) * fwdX + (toCpZ / len) * fwdZ;
      wrongWay = this.countdown <= 0 && physics.getSpeedKmh() > 18 && align < -0.55;

      const hitRadius = Math.max(13, cp.width * 0.92);
      if (this.countdown <= 0 && d < hitRadius) {
        onCheckpoint?.();
        this.checkpointIdx++;
        if (ev.mode === 'checkpoint') {
          this.checkpointTimeLeft = Math.min(35, this.checkpointTimeLeft + 10);
        }
        if (this.checkpointIdx >= this.checkpoints.length) {
          if (this.lap < ev.laps) {
            this.lap++;
            this.checkpointIdx = 0;
          } else {
            // Event finished!
            const res = this.completeEvent(ev, physics);
            return {
              hud: this.buildHud(ev, 1, wrongWay, 0),
              finishedResult: res,
            };
          }
        }
        this.world.setRaceCheckpoints(this.checkpoints, this.checkpointIdx);
      }

      // Compute continuous player progress for standings
      const cpSpan = this.checkpoints.length > 0 ? totalTargetDist / (this.checkpoints.length * ev.laps) : 100;
      const lapBase = (this.lap - 1) * (totalTargetDist / ev.laps);
      const cpProgress = this.checkpointIdx * cpSpan + Math.max(0, cpSpan - d);
      this.playerProgress = Math.min(totalTargetDist, lapBase + cpProgress);
      distRemaining = Math.max(0, totalTargetDist - this.playerProgress);
    }

    // Timeout condition for Checkpoint / Drift modes
    if (
      this.countdown <= 0 &&
      ((ev.mode === 'checkpoint' && this.checkpointTimeLeft <= 0) ||
        (ev.mode === 'drift' && ev.targetTimeSec && this.elapsedSec >= ev.targetTimeSec))
    ) {
      const res = this.completeEvent(ev, physics, ev.mode === 'checkpoint');
      return {
        hud: this.buildHud(ev, 1, false, distRemaining),
        finishedResult: res,
      };
    }

    // Compute live Position against AI
    let ahead = 0;
    for (const r of this.ai.racers) {
      if (r.finished || r.totalProgress > this.playerProgress) ahead++;
    }
    const position = 1 + ahead;

    return {
      hud: this.buildHud(ev, position, wrongWay, distRemaining),
    };
  }

  private buildHud(ev: RaceEvent, position: number, wrongWay: boolean, distRemaining: number): RaceHUDState {
    const road = this.roadNetwork.getRoad(ev.roadId);
    const totalDist = ev.mode === 'drag' ? 400 : road.totalLength * ev.laps;
    return {
      active: true,
      mode: ev.mode,
      eventName: ev.name,
      countdown: this.countdown,
      elapsedSec: this.elapsedSec,
      position,
      totalRacers: 1 + this.ai.racers.length,
      lap: this.lap,
      totalLaps: ev.laps,
      checkpointIndex: this.checkpointIdx + 1,
      totalCheckpoints: this.checkpoints.length,
      checkpointTimeLeft: ev.mode === 'checkpoint' ? Math.max(0, this.checkpointTimeLeft) : undefined,
      progressPct: Math.min(100, (this.playerProgress / Math.max(1, totalDist)) * 100),
      distanceRemainingM: Math.round(distRemaining),
      driftScore: Math.round(this.driftScore),
      driftTarget: ev.targetDriftScore || 0,
      targetTimeSec: ev.targetTimeSec,
      wrongWay,
      dragTreeStage: ev.mode === 'drag' ? this.dragTreeStage : undefined,
      championshipRound: this.isChampionshipRun ? this.championshipRound : undefined,
      championshipTotal: this.isChampionshipRun ? this.championshipQueue.length : undefined,
      championshipPoints: this.isChampionshipRun ? this.championshipPoints : undefined,
    };
  }

  private completeEvent(ev: RaceEvent, physics: VehiclePhysics, timedOut = false): RaceResult {
    // Include any pending unbanked drift score on drift finish
    if (ev.mode === 'drift' && physics.driftPointsPending > 0) {
      this.driftScore += Math.round(physics.driftPointsPending);
      physics.driftPointsPending = 0;
    }

    let position = 1;
    for (const r of this.ai.racers) {
      if (r.finished || r.totalProgress > this.playerProgress) position++;
    }
    if (timedOut) position = 2;

    let medal: 'gold' | 'silver' | 'bronze' | 'none' = 'none';
    if (ev.mode === 'drift') {
      const target = ev.targetDriftScore || 10000;
      if (this.driftScore >= target) medal = 'gold';
      else if (this.driftScore >= target * 0.65) medal = 'silver';
      else if (this.driftScore >= target * 0.35) medal = 'bronze';
    } else if (ev.mode === 'time_trial' || ev.mode === 'checkpoint') {
      const target = ev.targetTimeSec || 70;
      if (!timedOut && this.elapsedSec <= target) medal = 'gold';
      else if (!timedOut && this.elapsedSec <= target * 1.18) medal = 'silver';
      else if (!timedOut) medal = 'bronze';
    } else {
      if (position === 1) medal = 'gold';
      else if (position === 2) medal = 'silver';
      else if (position === 3) medal = 'bronze';
    }

    const medalMult = medal === 'gold' ? 1.0 : medal === 'silver' ? 0.72 : medal === 'bronze' ? 0.5 : 0.25;
    const creditsEarned = Math.round(ev.rewardCredits * medalMult);
    const xpEarned = Math.round(ev.rewardXp * medalMult);

    // Save record
    const prev = this.save.state.eventRecords[ev.id] || { completions: 0 };
    const isNewBest =
      ev.mode === 'drift'
        ? this.driftScore > (prev.bestDriftScore || 0)
        : !timedOut && (!prev.bestTimeSec || this.elapsedSec < prev.bestTimeSec);

    const medalRank = { none: 0, bronze: 1, silver: 2, gold: 3 };
    const bestMedal = medalRank[medal] > medalRank[prev.medal || 'none'] ? medal : prev.medal;
    this.save.state.eventRecords[ev.id] = {
      bestTimeSec: !timedOut ? Math.min(prev.bestTimeSec ?? Infinity, this.elapsedSec) : prev.bestTimeSec,
      bestDriftScore: ev.mode === 'drift' ? Math.max(prev.bestDriftScore || 0, this.driftScore) : prev.bestDriftScore,
      bestPosition: Math.min(prev.bestPosition ?? 99, position),
      medal: bestMedal === 'none' ? undefined : bestMedal,
      completions: prev.completions + 1,
    };

    const isNightWin = position === 1 && ev.mode === 'street' && (ev.timeOfDay >= 20 || ev.timeOfDay <= 5);
    if (medal === 'gold' && position === 1) {
      this.save.state.racesWon++;
    }
    this.save.addXpAndCredits(xpEarned, creditsEarned);

    // Handle Championship series progression
    let champStanding: RaceResult['championshipStanding'] = undefined;
    if (this.isChampionshipRun) {
      const ptsTable = [25, 18, 15, 12, 10, 8];
      this.championshipPoints += ptsTable[Math.min(5, position - 1)] || 6;
      const nextEventId = this.championshipQueue[this.championshipRound];
      champStanding = {
        round: this.championshipRound,
        total: this.championshipQueue.length,
        points: this.championshipPoints,
        nextEventId,
      };
      if (nextEventId) {
        this.championshipRound++;
      } else {
        this.save.unlockAchievement('champion');
        this.save.addXpAndCredits(400, 30000);
        this.isChampionshipRun = false;
      }
    }

    const achievementsUnlocked = this.save.checkProgressAchievements(isNightWin, 0);

    // Cleanup world markers
    this.activeEvent = null;
    this.checkpoints = [];
    this.world.setRaceCheckpoints([], 0);
    this.world.setBeaconsVisible(true);
    this.ai.clear();
    physics.frozen = true;

    return {
      eventId: ev.id,
      eventName: ev.name,
      mode: ev.mode,
      position,
      totalRacers: 1 + this.ai.racers.length,
      finishTimeSec: this.elapsedSec,
      driftScore: Math.round(this.driftScore),
      medal,
      creditsEarned,
      xpEarned,
      isNewBest,
      achievementsUnlocked,
      championshipStanding: champStanding,
    };
  }
}
