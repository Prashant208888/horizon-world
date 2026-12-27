import { VehicleInput } from '../vehicles/VehiclePhysics';

export class InputManager {
  private keys = new Set<string>();
  public touchSteer = 0; // -1..+1 (from virtual buttons or steering wheel)
  public touchThrottle = 0;
  public touchBrake = 0;
  public touchHandbrake = false;
  public touchNitro = false;
  public touchShiftUp = false;
  public touchShiftDown = false;
  public lookBack = false;

  public onCameraSwitch?: () => void;
  public onPauseToggle?: () => void;
  public onResetCar?: () => void;
  public onGarageToggle?: () => void;
  public onMapToggle?: () => void;
  public onInteractEvent?: () => void;

  private smoothSteer = 0;

  constructor() {
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', () => this.keys.clear());
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    const wasDown = this.keys.has(code);
    this.keys.add(code);
    if (!wasDown) {
      if (code === 'KeyC') this.onCameraSwitch?.();
      if (code === 'Escape' || code === 'KeyP') this.onPauseToggle?.();
      if (code === 'KeyR') this.onResetCar?.();
      if (code === 'KeyG') this.onGarageToggle?.();
      if (code === 'KeyM' || code === 'Tab') {
        e.preventDefault();
        this.onMapToggle?.();
      }
      if (code === 'Enter') this.onInteractEvent?.();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  public isKeyDown(code: string): boolean {
    return this.keys.has(code);
  }

  public sample(dt: number): VehicleInput {
    // Keyboard
    let throttle = (this.keys.has('KeyW') || this.keys.has('ArrowUp')) ? 1 : 0;
    let brake = (this.keys.has('KeyS') || this.keys.has('ArrowDown')) ? 1 : 0;
    // In right-handed coords (+Z forward, +Y up): turning LEFT increases yaw (+1), turning RIGHT decreases yaw (-1)
    let rawSteer = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) rawSteer += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) rawSteer -= 1;

    let handbrake = this.keys.has('Space');
    let nitro = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('KeyN');
    let shiftUp = this.keys.has('KeyE') || this.keys.has('BracketRight');
    let shiftDown = this.keys.has('KeyQ') || this.keys.has('BracketLeft');
    this.lookBack = this.keys.has('KeyB');

    // Merge Gamepad if connected
    const pads = navigator.getGamepads?.();
    if (pads && pads[0]) {
      const gp = pads[0];
      if (Math.abs(gp.axes[0]) > 0.1) rawSteer = -gp.axes[0];
      if (gp.buttons[7]?.value > 0.05) throttle = Math.max(throttle, gp.buttons[7].value);
      if (gp.buttons[6]?.value > 0.05) brake = Math.max(brake, gp.buttons[6].value);
      if (gp.buttons[0]?.pressed) handbrake = true;
      if (gp.buttons[1]?.pressed) nitro = true;
      if (gp.buttons[5]?.pressed) shiftUp = true;
      if (gp.buttons[4]?.pressed) shiftDown = true;
    }

    // Merge Touch controls
    throttle = Math.max(throttle, this.touchThrottle);
    brake = Math.max(brake, this.touchBrake);
    if (Math.abs(this.touchSteer) > 0.01) {
      rawSteer = -this.touchSteer; // touchSteer -1=left -> yaw +1
    }
    if (this.touchHandbrake) handbrake = true;
    if (this.touchNitro) nitro = true;
    if (this.touchShiftUp) shiftUp = true;
    if (this.touchShiftDown) shiftDown = true;

    // Smooth steering attack/return so digital keys feel crisp & controllable
    const rate = Math.abs(rawSteer) > 0.05 ? 7.8 : 9.8;
    this.smoothSteer += (rawSteer - this.smoothSteer) * Math.min(1, dt * rate);

    return {
      throttle,
      brake,
      steer: Math.max(-1, Math.min(1, this.smoothSteer)),
      handbrake,
      nitro,
      shiftUp,
      shiftDown,
    };
  }

  public dispose() {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
  }
}
