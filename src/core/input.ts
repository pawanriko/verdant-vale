import { createTouchControls, type TouchControlsHandle, type TouchLayout } from './touch.ts';

/** Keyboard and touch share intents; gameplay never reads DOM events. */
export class Input {
  private readonly keys = new Set<string>();
  private readonly touchKeys = new Set<string>();
  private touchAxis = { x: 0, y: 0 };
  private lookDelta = { x: 0, y: 0 };
  private jumpBufferedAt = -Infinity;
  private dashBufferedAt = -Infinity;
  private photoBufferedAt = -Infinity;
  private interactPending = false;
  private rest = false;
  private touchControls?: TouchControlsHandle;
  lookSensitivity = 1;
  onZoom?: (delta:number)=>void;
  movementSensitivity = 1;
  stickDeadzone = 0.12;
  invertY = false;
  /** While true (full map open), all gameplay intents are ignored. */
  suspended = false;
  readonly element: HTMLElement;
  pointerLocked = false;

  constructor(element: HTMLElement) {
    this.element = element;
    const touch = matchMedia('(pointer: coarse)').matches ||
      new URLSearchParams(location.search).get('touch') === '1';
    if (touch) this.touchControls = createTouchControls(element, {
      move: (x, y) => { this.touchAxis = { x, y }; if (x || y) this.rest = false; },
      look: (x, y) => { this.lookDelta.x += x; this.lookDelta.y += y; },
      zoom: delta=>{if(!this.suspended)this.onZoom?.(delta)},
      action: (code, down) => this.setAction(code, down, this.touchKeys),
    });

    window.addEventListener('keydown', (e) => {
      if (e.target instanceof HTMLElement &&
        (e.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName))) return;
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!e.repeat) this.setAction(e.code, true, this.keys);
    });
    window.addEventListener('keyup', (e) => this.setAction(e.code, false, this.keys));
    window.addEventListener('blur', () => this.reset());
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.reset(); });
    element.addEventListener('click', () => {
      if (touch || this.pointerLocked || !element.requestPointerLock) return;
      try {
        const result = element.requestPointerLock();
        // Older implementations return void, newer ones return a rejecting promise.
        if (result) void result.catch(() => this.reset());
      } catch { this.reset(); }
    });
    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === element;
      document.body.classList.toggle('locked', this.pointerLocked);
      if (!this.pointerLocked) this.reset();
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      this.lookDelta.x += e.movementX;
      this.lookDelta.y += e.movementY;
    });
  }

  private setAction(code: string, down: boolean, source: Set<string>): void {
    if (this.suspended) {
      if (!down) source.delete(code);
      return;
    }
    const wasDown = this.isDown(code);
    if (down) source.add(code); else source.delete(code);
    if (!down || wasDown) return;
    if (code === 'Space') { this.jumpBufferedAt = performance.now(); this.rest = false; }
    if (code === 'KeyF') this.dashBufferedAt = performance.now();
    if (code === 'KeyP') this.photoBufferedAt = performance.now();
    if (code === 'KeyE') this.interactPending = true;
    if (code === 'KeyQ') this.rest = !this.rest;
    if (this.moveAxis().x || this.moveAxis().y) this.rest = false;
  }

  applyTouchLayout(layout: TouchLayout): void {
    this.touchControls?.applyLayout(layout);
  }

  /** Real gameplay cooldowns (0..1) driving touch-button sweeps + blocking. */
  setButtonCooldown(code: string, fraction: number): void {
    this.touchControls?.setCooldown(code, fraction);
  }

  reset(): void {
    this.keys.clear();
    this.touchKeys.clear();
    this.touchAxis = { x: 0, y: 0 };
    this.lookDelta = { x: 0, y: 0 };
    this.jumpBufferedAt = -Infinity;
    this.dashBufferedAt = -Infinity;
    this.photoBufferedAt = -Infinity;
    this.interactPending = false;
    this.rest = false;
    this.touchControls?.reset();
  }

  isDown(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c) || this.touchKeys.has(c));
  }

  /** Local space: x = strafe, y = forward; preserves joystick magnitude. */
  moveAxis(): { x: number; y: number } {
    if (this.suspended) return { x: 0, y: 0 };
    let x = this.touchAxis.x;
    let y = this.touchAxis.y;
    const touchLength = Math.hypot(x, y);
    if (touchLength <= this.stickDeadzone) { x = 0; y = 0; }
    else {
      const scaled = Math.min(1, (touchLength - this.stickDeadzone) / Math.max(0.001, 1 - this.stickDeadzone));
      const scale = scaled / touchLength;
      x *= scale; y *= scale;
    }
    if (this.isDown('KeyW', 'ArrowUp')) y += 1;
    if (this.isDown('KeyS', 'ArrowDown')) y -= 1;
    if (this.isDown('KeyD', 'ArrowRight')) x += 1;
    if (this.isDown('KeyA', 'ArrowLeft')) x -= 1;
    // Sensitivity scales the combined axis (touch AND keyboard), clamped to 1.
    x *= this.movementSensitivity;
    y *= this.movementSensitivity;
    const length = Math.max(1, Math.hypot(x, y));
    return { x: x / length, y: y / length };
  }

  get running(): boolean { return this.isDown('ShiftLeft', 'ShiftRight'); }
  get resting(): boolean { return this.rest; }
  get jumpHeldDown(): boolean { return this.isDown('Space'); }

  /** Call only after determining an action is eligible, retaining landing buffers. */
  consumeJump(windowMs = 130): boolean {
    if (this.suspended || performance.now() - this.jumpBufferedAt > windowMs) return false;
    this.jumpBufferedAt = -Infinity;
    return true;
  }

  consumeDash(windowMs = 180): boolean {
    if (this.suspended || performance.now() - this.dashBufferedAt > windowMs) return false;
    this.dashBufferedAt = -Infinity;
    return true;
  }

  consumePhoto(windowMs = 250): boolean {
    if (this.suspended || performance.now() - this.photoBufferedAt > windowMs) return false;
    this.photoBufferedAt = -Infinity;
    return true;
  }

  consumeInteract(): boolean {
    if (this.suspended) {
      this.interactPending = false;
      return false;
    }
    const pending = this.interactPending;
    this.interactPending = false;
    return pending;
  }

  consumeLook(): { x: number; y: number } {
    if (this.suspended) {
      this.lookDelta = { x: 0, y: 0 };
      return { x: 0, y: 0 };
    }
    const delta = {
      x: this.lookDelta.x * this.lookSensitivity,
      y: this.lookDelta.y * this.lookSensitivity * (this.invertY ? -1 : 1),
    };
    this.lookDelta = { x: 0, y: 0 };
    return delta;
  }
}
