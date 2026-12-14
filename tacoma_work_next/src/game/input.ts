import { InputState } from './types';

function applyDeadzone(value: number, deadzone = 0.14): number {
  if (Math.abs(value) < deadzone) return 0;
  const sign = Math.sign(value);
  const normalized = (Math.abs(value) - deadzone) / (1 - deadzone);
  return sign * Math.pow(normalized, 1.35);
}

export interface TouchInputValues {
  throttle: number;
  brake: number;
  steer: number;
  handbrake: boolean;
  moveX: number;
  moveY: number;
  sprint: boolean;
  fireHeld: boolean;
  aimHeld: boolean;
  camYawDelta: number;
  camPitchDelta: number;
}

export class GameInputManager {
  private keys = new Set<string>();
  private prevPadButtons: boolean[] = [];
  private activeGamepad: Gamepad | null = null;
  private lastRumbleTime = 0;

  // Mouse camera & combat state
  private mouseFireHeld = false;
  private mouseAimHeld = false;
  private isMouseDragging = false;
  private mouseDragMoved = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private queuedCamYaw = 0;
  private queuedCamPitch = 0;
  private queuedFirePressed = false;
  private queuedWeaponSwitchIdx: number | null = null;
  private queuedWeaponCycleDelta = 0;

  private touchState: TouchInputValues = {
    throttle: 0,
    brake: 0,
    steer: 0,
    handbrake: false,
    moveX: 0,
    moveY: 0,
    sprint: false,
    fireHeld: false,
    aimHeld: false,
    camYawDelta: 0,
    camPitchDelta: 0,
  };

  // One-shot presses queued until read
  private queuedEnterExit = false;
  private queuedInteract = false;
  private queuedSirenHorn = false;
  private queuedMapToggle = false;
  private queuedPause = false;
  private queuedWeather = false;
  private queuedZoom = false;

  constructor() {
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mousemove', this.handleMouseMove);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('wheel', this.handleWheel, { passive: true });
    window.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
  }

  public destroy(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('mousedown', this.handleMouseDown);
    window.removeEventListener('mousemove', this.handleMouseMove);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('gamepadconnected', this.handleGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
  }

  public setTouchValues(partial: Partial<TouchInputValues>): void {
    if (typeof partial.camYawDelta === 'number') {
      this.touchState.camYawDelta += partial.camYawDelta;
    }
    if (typeof partial.camPitchDelta === 'number') {
      this.touchState.camPitchDelta += partial.camPitchDelta;
    }
    const { camYawDelta: _cy, camPitchDelta: _cp, ...rest } = partial;
    void _cy;
    void _cp;
    if (partial.fireHeld && !this.touchState.fireHeld) {
      this.queuedFirePressed = true;
    }
    Object.assign(this.touchState, rest);
  }

  public resetTouchValues(): void {
    this.touchState = {
      throttle: 0,
      brake: 0,
      steer: 0,
      handbrake: false,
      moveX: 0,
      moveY: 0,
      sprint: false,
      fireHeld: false,
      aimHeld: false,
      camYawDelta: 0,
      camPitchDelta: 0,
    };
  }

  public triggerTouchAction(
    action: 'ENTER_EXIT' | 'INTERACT' | 'SIREN_HORN' | 'MAP' | 'PAUSE' | 'WEAPON_CYCLE'
  ): void {
    if (action === 'ENTER_EXIT') this.queuedEnterExit = true;
    else if (action === 'INTERACT') this.queuedInteract = true;
    else if (action === 'SIREN_HORN') this.queuedSirenHorn = true;
    else if (action === 'MAP') this.queuedMapToggle = true;
    else if (action === 'PAUSE') this.queuedPause = true;
    else if (action === 'WEAPON_CYCLE') this.queuedWeaponCycleDelta += 1;
  }

  private handleBlur = (): void => {
    this.keys.clear();
    this.mouseFireHeld = false;
    this.mouseAimHeld = false;
    this.isMouseDragging = false;
    this.resetTouchValues();
  };

  private handleContextMenu = (e: MouseEvent): void => {
    const target = e.target as HTMLElement | null;
    if (target && target.tagName === 'CANVAS') {
      e.preventDefault();
    }
  };

  private handleMouseDown = (e: MouseEvent): void => {
    const target = e.target as HTMLElement | null;
    if (!target || target.tagName !== 'CANVAS') return;

    if (e.button === 0) {
      this.mouseFireHeld = true;
      this.queuedFirePressed = true;
      this.isMouseDragging = true;
      this.mouseDragMoved = false;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    } else if (e.button === 2) {
      this.mouseAimHeld = true;
      this.isMouseDragging = true;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
    }
  };

  private handleMouseMove = (e: MouseEvent): void => {
    if (document.pointerLockElement) {
      this.queuedCamYaw += e.movementX * 0.0042;
      this.queuedCamPitch += e.movementY * 0.0032;
      return;
    }
    if (this.isMouseDragging) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      if (Math.hypot(dx, dy) > 2) this.mouseDragMoved = true;
      this.queuedCamYaw += dx * 0.0055;
      this.queuedCamPitch += dy * 0.004;
    }
  };

  private handleMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseFireHeld = false;
      this.isMouseDragging = false;
      void this.mouseDragMoved;
    } else if (e.button === 2) {
      this.mouseAimHeld = false;
      this.isMouseDragging = false;
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    const target = e.target as HTMLElement | null;
    if (!target || target.tagName !== 'CANVAS') return;
    if (Math.abs(e.deltaY) > 4) {
      this.queuedWeaponCycleDelta += e.deltaY > 0 ? 1 : -1;
    }
  };

  private handleGamepadConnected = (e: GamepadEvent): void => {
    this.activeGamepad = e.gamepad;
  };

  private handleGamepadDisconnected = (e: GamepadEvent): void => {
    if (this.activeGamepad?.index === e.gamepad.index) {
      this.activeGamepad = null;
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }

    const code = e.code;
    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(code)
    ) {
      e.preventDefault();
    }

    if (!this.keys.has(code)) {
      if (code === 'KeyF' || code === 'KeyE') this.queuedEnterExit = true;
      if (code === 'KeyR' || code === 'Enter') this.queuedInteract = true;
      if (code === 'KeyQ' || code === 'KeyH') this.queuedSirenHorn = true;
      if (code === 'KeyM') this.queuedMapToggle = true;
      if (code === 'Escape' || code === 'KeyP') this.queuedPause = true;
      if (code === 'KeyT') this.queuedWeather = true;
      if (code === 'KeyZ' || code === 'KeyC') this.queuedZoom = true;
      if (code === 'KeyG' || code === 'KeyJ') this.queuedFirePressed = true;
      if (code === 'Tab') this.queuedWeaponCycleDelta += 1;
      if (code === 'Digit1') this.queuedWeaponSwitchIdx = 0;
      if (code === 'Digit2') this.queuedWeaponSwitchIdx = 1;
      if (code === 'Digit3') this.queuedWeaponSwitchIdx = 2;
      if (code === 'Digit4') this.queuedWeaponSwitchIdx = 3;
      if (code === 'Digit5') this.queuedWeaponSwitchIdx = 4;
    }
    this.keys.add(code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  public triggerRumble(strongMagnitude: number, weakMagnitude: number, durationMs: number): void {
    const now = performance.now();
    if (now - this.lastRumbleTime < 75) return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const pad of pads) {
      if (pad && pad.connected && pad.vibrationActuator) {
        this.lastRumbleTime = now;
        try {
          pad.vibrationActuator.playEffect('dual-rumble', {
            startDelay: 0,
            duration: Math.min(350, Math.max(40, durationMs)),
            weakMagnitude: Math.min(1, Math.max(0, weakMagnitude)),
            strongMagnitude: Math.min(1, Math.max(0, strongMagnitude)),
          });
        } catch {
          // Ignore browsers without dual-rumble support
        }
        break;
      }
    }
  }

  public poll(inVehicle: boolean): InputState {
    const kbUp = this.keys.has('KeyW') || this.keys.has('ArrowUp');
    const kbDown = this.keys.has('KeyS') || this.keys.has('ArrowDown');
    const kbLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft');
    const kbRight = this.keys.has('KeyD') || this.keys.has('ArrowRight');
    const kbSpace = this.keys.has('Space');
    const kbShift = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const kbFire = this.keys.has('KeyG') || this.keys.has('KeyJ');
    const kbAim = this.keys.has('KeyV');

    let throttle = Math.max(kbUp ? 1 : 0, this.touchState.throttle);
    let brake = Math.max(kbDown ? 1 : 0, this.touchState.brake);
    let steer = (kbRight ? 1 : 0) - (kbLeft ? 1 : 0);
    if (Math.abs(this.touchState.steer) > 0.02) {
      steer = this.touchState.steer;
    }
    let handbrake = kbSpace || this.touchState.handbrake;
    let moveX = (kbRight ? 1 : 0) - (kbLeft ? 1 : 0);
    let moveY = (kbDown ? 1 : 0) - (kbUp ? 1 : 0);
    if (Math.hypot(this.touchState.moveX, this.touchState.moveY) > 0.05) {
      moveX = this.touchState.moveX;
      moveY = this.touchState.moveY;
    }
    let sprint = kbShift || this.touchState.sprint;

    let camYawDelta = this.queuedCamYaw + this.touchState.camYawDelta;
    let camPitchDelta = this.queuedCamPitch + this.touchState.camPitchDelta;
    this.queuedCamYaw = 0;
    this.queuedCamPitch = 0;
    this.touchState.camYawDelta = 0;
    this.touchState.camPitchDelta = 0;

    let fireHeld = this.mouseFireHeld || kbFire || this.touchState.fireHeld;
    let firePressed = this.queuedFirePressed;
    let aimHeld = this.mouseAimHeld || kbAim || this.touchState.aimHeld;
    this.queuedFirePressed = false;

    const weaponSwitchIdx = this.queuedWeaponSwitchIdx;
    let weaponCycleDelta = this.queuedWeaponCycleDelta;
    this.queuedWeaponSwitchIdx = null;
    this.queuedWeaponCycleDelta = 0;

    let enterExitPressed = this.queuedEnterExit;
    let interactPressed = this.queuedInteract;
    let sirenHornPressed = this.queuedSirenHorn;
    let mapTogglePressed = this.queuedMapToggle;
    let pausePressed = this.queuedPause;
    let weatherCyclePressed = this.queuedWeather;
    let zoomCyclePressed = this.queuedZoom;

    this.queuedEnterExit = false;
    this.queuedInteract = false;
    this.queuedSirenHorn = false;
    this.queuedMapToggle = false;
    this.queuedPause = false;
    this.queuedWeather = false;
    this.queuedZoom = false;

    // Poll Gamepad API (Standard Xbox Controller Mapping)
    let gamepadConnected = false;
    let gamepadName = '';
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let pad: Gamepad | null = null;
    for (const p of pads) {
      if (p && p.connected) {
        pad = p;
        break;
      }
    }

    if (pad) {
      gamepadConnected = true;
      gamepadName = pad.id || 'Xbox Controller';

      const lx = applyDeadzone(pad.axes[0] ?? 0, 0.14);
      const ly = applyDeadzone(pad.axes[1] ?? 0, 0.14);
      const rx = applyDeadzone(pad.axes[2] ?? 0, 0.16);
      const ry = applyDeadzone(pad.axes[3] ?? 0, 0.16);

      // Right stick smoothly orbits the 3D GTA camera
      camYawDelta += rx * 0.048;
      camPitchDelta += ry * 0.032;

      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;

      if (inVehicle) {
        if (rt > 0.05) throttle = Math.max(throttle, rt);
        if (lt > 0.05) brake = Math.max(brake, lt);
        if (Math.abs(lx) > 0.01) steer = lx;
      } else {
        // On foot: RT = Shoot / Punch, LT = Aim
        if (rt > 0.35) {
          fireHeld = true;
          if ((this.prevPadButtons[7] ?? false) === false) firePressed = true;
        }
        if (lt > 0.25) aimHeld = true;
      }

      if (Math.abs(lx) > 0.01 || Math.abs(ly) > 0.01) {
        moveX = lx;
        moveY = ly;
      }

      const btnStates = pad.buttons.map((b, i) =>
        i === 7 ? (b.value ?? 0) > 0.35 : b.pressed
      );
      const justPressed = (idx: number) =>
        Boolean(btnStates[idx] && !this.prevPadButtons[idx]);

      if (btnStates[0] || btnStates[5]) {
        handbrake = true;
        sprint = true;
      }
      // LB (4) fires drive-by weapon in car, or cycles weather if D-Pad Up pressed
      if (inVehicle && btnStates[4]) {
        fireHeld = true;
        if (justPressed(4)) firePressed = true;
      } else if (justPressed(12)) {
        weatherCyclePressed = true;
      }

      if (justPressed(3)) enterExitPressed = true;
      if (justPressed(1)) interactPressed = true;
      if (justPressed(2)) sirenHornPressed = true;
      if (justPressed(8)) mapTogglePressed = true;
      if (justPressed(9)) pausePressed = true;
      if (justPressed(13)) zoomCyclePressed = true;
      if (justPressed(14)) weaponCycleDelta -= 1;
      if (justPressed(15)) weaponCycleDelta += 1;

      this.prevPadButtons = btnStates;
    } else {
      this.prevPadButtons = [];
    }

    const moveLen = Math.hypot(moveX, moveY);
    if (moveLen > 1) {
      moveX /= moveLen;
      moveY /= moveLen;
    }

    return {
      throttle,
      brake,
      steer,
      handbrake,
      moveX,
      moveY,
      sprint,
      camYawDelta,
      camPitchDelta,
      fireHeld,
      firePressed,
      aimHeld,
      weaponSwitchIdx,
      weaponCycleDelta,
      enterExitPressed,
      interactPressed,
      sirenHornPressed,
      mapTogglePressed,
      pausePressed,
      weatherCyclePressed,
      zoomCyclePressed,
      gamepadConnected,
      gamepadName,
    };
  }
}
