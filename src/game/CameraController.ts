import * as THREE from 'three';
import { CameraMode } from '../types';
import { BuiltVehicle } from '../vehicles/VehicleBuilder';
import { VehiclePhysics } from '../vehicles/VehiclePhysics';

const CAMERA_MODES: CameraMode[] = ['chase', 'cockpit', 'hood', 'bumper', 'cinematic'];

export class CameraController {
  public mode: CameraMode = 'chase';
  private readonly currentPos = new THREE.Vector3(0, 8, -14);
  private readonly currentLook = new THREE.Vector3(0, 5, 0);
  private orbitAngle = 0.65;
  private garageYaw = 0.65;
  private garagePitch = 0.24;
  private garageDist = 7.8;
  private initialized = false;
  public baseFov = 68;

  constructor(private readonly camera: THREE.PerspectiveCamera) {}

  public cycleMode(): CameraMode {
    const idx = CAMERA_MODES.indexOf(this.mode);
    this.mode = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length];
    return this.mode;
  }

  public adjustGarageOrbit(deltaX: number, deltaY: number) {
    this.garageYaw -= deltaX * 0.0075;
    this.garagePitch = THREE.MathUtils.clamp(this.garagePitch + deltaY * 0.005, 0.08, 0.68);
  }

  public adjustGarageZoom(delta: number) {
    this.garageDist = THREE.MathUtils.clamp(this.garageDist + delta * 0.004, 5.2, 11.5);
  }

  public update(
    dt: number,
    physics: VehiclePhysics,
    vehicle: BuiltVehicle,
    lookBack: boolean,
    viewState: 'title' | 'playing' | 'garage',
    nitroActive: boolean
  ) {
    const speedKmh = physics.getSpeedKmh();
    const fwd = new THREE.Vector3(Math.sin(physics.yaw), 0, Math.cos(physics.yaw));
    const carPos = physics.pos.clone();

    if (viewState === 'title') {
      this.orbitAngle += dt * 0.14;
      const desired = new THREE.Vector3(
        carPos.x + Math.sin(this.orbitAngle) * 8.4 + 1.8,
        carPos.y + 2.25 + Math.sin(this.orbitAngle * 0.7) * 0.25,
        carPos.z + Math.cos(this.orbitAngle) * 8.4
      );
      // Look slightly left of car so car rests cleanly in right half opposite Title UI!
      const lookLeft = new THREE.Vector3(carPos.x - 1.65, carPos.y + 0.9, carPos.z + 0.4);
      this.currentPos.lerp(desired, Math.min(1, dt * 4));
      this.currentLook.lerp(lookLeft, Math.min(1, dt * 6));
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 46, dt * 4);
      this.camera.updateProjectionMatrix();
      return;
    }

    if (viewState === 'garage') {
      this.garageYaw += dt * 0.12;
      const desired = new THREE.Vector3(
        carPos.x + Math.sin(this.garageYaw) * Math.cos(this.garagePitch) * this.garageDist,
        carPos.y + Math.sin(this.garagePitch) * this.garageDist + 0.55,
        carPos.z + Math.cos(this.garageYaw) * Math.cos(this.garagePitch) * this.garageDist
      );
      this.currentPos.lerp(desired, Math.min(1, dt * 7));
      this.currentLook.lerp(new THREE.Vector3(carPos.x, carPos.y + 0.72, carPos.z), Math.min(1, dt * 8));
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, 42, dt * 6);
      this.camera.updateProjectionMatrix();
      return;
    }

    // Dynamic FOV expansion with speed & nitro
    const speedFovBoost = THREE.MathUtils.clamp((speedKmh / 290) * 18, 0, 18) + (nitroActive ? 7.5 : 0);
    const targetFov = this.baseFov + (this.mode === 'cockpit' ? speedFovBoost * 0.4 : speedFovBoost);
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 6));
    this.camera.updateProjectionMatrix();

    // Subtle impact screen shake
    const shake = physics.screenShake * 0.18;
    const sx = (Math.random() - 0.5) * shake;
    const sy = (Math.random() - 0.5) * shake;

    if (this.mode === 'cockpit') {
      const worldEye = vehicle.cockpitCameraOffset.clone().applyMatrix4(vehicle.bodyGroup.matrixWorld);
      const lookDir = lookBack ? -1 : 1;
      const worldTarget = worldEye.clone().addScaledVector(fwd, 28 * lookDir);
      worldTarget.y += lookBack ? 0.1 : -0.35;
      this.camera.position.copy(worldEye);
      this.camera.position.x += sx * 0.3;
      this.camera.position.y += sy * 0.3;
      this.camera.lookAt(worldTarget);
      return;
    }

    if (this.mode === 'hood') {
      const worldEye = vehicle.hoodCameraOffset.clone().applyMatrix4(vehicle.bodyGroup.matrixWorld);
      const worldTarget = worldEye.clone().addScaledVector(fwd, lookBack ? -25 : 32);
      worldTarget.y -= 0.45;
      this.camera.position.copy(worldEye);
      this.camera.lookAt(worldTarget);
      return;
    }

    if (this.mode === 'bumper') {
      const worldEye = vehicle.bumperCameraOffset.clone().applyMatrix4(vehicle.bodyGroup.matrixWorld);
      const worldTarget = worldEye.clone().addScaledVector(fwd, lookBack ? -25 : 32);
      worldTarget.y += 0.1;
      this.camera.position.copy(worldEye);
      this.camera.lookAt(worldTarget);
      return;
    }

    if (this.mode === 'cinematic') {
      this.orbitAngle += dt * 0.48;
      const radius = 8.4 + Math.sin(this.orbitAngle * 0.6) * 1.4;
      const desired = new THREE.Vector3(
        carPos.x + Math.sin(this.orbitAngle + physics.yaw) * radius,
        carPos.y + 2.8 + Math.sin(this.orbitAngle * 0.9) * 1.1,
        carPos.z + Math.cos(this.orbitAngle + physics.yaw) * radius
      );
      this.currentPos.lerp(desired, Math.min(1, dt * 6));
      this.currentLook.lerp(new THREE.Vector3(carPos.x, carPos.y + 1.0, carPos.z), Math.min(1, dt * 10));
      this.camera.position.copy(this.currentPos);
      this.camera.lookAt(this.currentLook);
      return;
    }

    // Default: Spring-damped Third-Person Chase Camera with turn look-ahead
    const dirSign = lookBack ? -1 : 1;
    const dist = 6.9 + THREE.MathUtils.clamp(speedKmh / 240, 0, 1.8);
    const height = 2.55 + THREE.MathUtils.clamp(speedKmh / 350, 0, 0.45);
    const sideLag = physics.yawRate * 0.55;
    const right = new THREE.Vector3(-Math.cos(physics.yaw), 0, Math.sin(physics.yaw));

    const desiredPos = carPos
      .clone()
      .addScaledVector(fwd, -dist * dirSign)
      .addScaledVector(right, sideLag)
      .add(new THREE.Vector3(sx, height + sy, 0));

    const desiredLook = carPos
      .clone()
      .addScaledVector(fwd, 5.8 * dirSign)
      .add(new THREE.Vector3(0, 1.05, 0));

    if (!this.initialized) {
      this.currentPos.copy(desiredPos);
      this.currentLook.copy(desiredLook);
      this.initialized = true;
    } else {
      const followRate = lookBack ? 18 : 8.5 + Math.min(6, speedKmh / 45);
      this.currentPos.lerp(desiredPos, Math.min(1, dt * followRate));
      this.currentLook.lerp(desiredLook, Math.min(1, dt * 14));
    }

    // Keep camera above ground slightly
    this.camera.position.copy(this.currentPos);
    this.camera.lookAt(this.currentLook);
  }
}
