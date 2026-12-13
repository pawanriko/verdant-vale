import { createTouchControls } from './touch.ts';

/** Keyboard and touch share intents; gameplay never reads DOM events. */
export class Input {
  private readonly keys = new Set<string>();
  private readonly touchKeys = new Set<string>();
  private touchAxis = { x: 0, y: 0 };
  private lookDelta = { x: 0, y: 0 };
  private jumpBufferedAt = -Infinity;
  private interactPending = false;
  private rest = false;
  private resetTouch?: () => void;
  readonly element: HTMLElement;
  pointerLocked = false;

  constructor(element: HTMLElement) {
    this.element = element;
    const touch = matchMedia('(pointer: coarse)').matches ||
      new URLSearchParams(location.search).get('touch') === '1';
    if (touch) this.resetTouch = createTouchControls(element, {
      move: (x, y) => { this.touchAxis = { x, y }; if (x || y) this.rest = false; },
      look: (x, y) => { this.lookDelta.x += x; this.lookDelta.y += y; },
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
    const wasDown = this.isDown(code);
    if (down) source.add(code); else source.delete(code);
    if (!down || wasDown) return;
    if (code === 'Space') { this.jumpBufferedAt = performance.now(); this.rest = false; }
    if (code === 'KeyE') this.interactPending = true;
    if (code === 'KeyQ') this.rest = !this.rest;
    if (this.moveAxis().x || this.moveAxis().y) this.rest = false;
  }

  reset(): void {
    this.keys.clear();
    this.touchKeys.clear();
    this.touchAxis = { x: 0, y: 0 };
    this.lookDelta = { x: 0, y: 0 };
    this.jumpBufferedAt = -Infinity;
    this.interactPending = false;
    this.rest = false;
    this.resetTouch?.();
  }

  isDown(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c) || this.touchKeys.has(c));
  }

  /** Local space: x = strafe, y = forward; preserves joystick magnitude. */
  moveAxis(): { x: number; y: number } {
    let x = this.touchAxis.x;
    let y = this.touchAxis.y;
    if (this.isDown('KeyW', 'ArrowUp')) y += 1;
    if (this.isDown('KeyS', 'ArrowDown')) y -= 1;
    if (this.isDown('KeyD', 'ArrowRight')) x += 1;
    if (this.isDown('KeyA', 'ArrowLeft')) x -= 1;
    const length = Math.max(1, Math.hypot(x, y));
    return { x: x / length, y: y / length };
  }

  get running(): boolean { return this.isDown('ShiftLeft', 'ShiftRight'); }
  get resting(): boolean { return this.rest; }
  get jumpHeldDown(): boolean { return this.isDown('Space'); }

  /** Call only after determining an action is eligible, retaining landing buffers. */
  consumeJump(windowMs = 130): boolean {
    if (performance.now() - this.jumpBufferedAt > windowMs) return false;
    this.jumpBufferedAt = -Infinity;
    return true;
  }

  consumeInteract(): boolean {
    const pending = this.interactPending;
    this.interactPending = false;
    return pending;
  }

  consumeLook(): { x: number; y: number } {
    const delta = this.lookDelta;
    this.lookDelta = { x: 0, y: 0 };
    return delta;
  }
}
