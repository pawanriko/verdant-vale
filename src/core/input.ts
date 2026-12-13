/**
 * Input abstraction. Keyboard + mouse-look today; touch/gamepad drivers can be
 * added behind the same interface in Phase 1 without touching gameplay code.
 */
export class Input {
  private readonly keys = new Set<string>();
  private lookDelta = { x: 0, y: 0 };
  private jumpBufferedAt = -Infinity;
  private jumpHeld = false;

  readonly element: HTMLElement;
  pointerLocked = false;

  constructor(element: HTMLElement) {
    this.element = element;

    window.addEventListener('keydown', (e) => {
      // Ignore repeat: jump buffering is driven by the initial press only.
      if (e.repeat) return;
      this.keys.add(e.code);
      if (e.code === 'Space') this.jumpBufferedAt = performance.now();
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        e.preventDefault();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Space') this.jumpHeld = false;
    });

    window.addEventListener('blur', () => this.keys.clear());

    element.addEventListener('click', () => {
      if (!this.pointerLocked) void element.requestPointerLock();
    });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === element;
      document.body.classList.toggle('locked', this.pointerLocked);
    });

    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked) return;
      this.lookDelta.x += e.movementX;
      this.lookDelta.y += e.movementY;
    });
  }

  isDown(...codes: string[]): boolean {
    return codes.some((c) => this.keys.has(c));
  }

  /** Axis intent in local space: x = strafe, y = forward. */
  moveAxis(): { x: number; y: number } {
    let x = 0;
    let y = 0;
    if (this.isDown('KeyW', 'ArrowUp')) y += 1;
    if (this.isDown('KeyS', 'ArrowDown')) y -= 1;
    if (this.isDown('KeyD', 'ArrowRight')) x += 1;
    if (this.isDown('KeyA', 'ArrowLeft')) x -= 1;

    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    return { x, y };
  }

  get running(): boolean {
    return this.isDown('ShiftLeft', 'ShiftRight');
  }

  /** True when Space was pressed within `windowMs` — forgiving jump input. */
  consumeJump(windowMs = 130): boolean {
    if (performance.now() - this.jumpBufferedAt <= windowMs) {
      this.jumpBufferedAt = -Infinity;
      this.jumpHeld = true;
      return true;
    }
    return false;
  }

  get jumpHeldDown(): boolean {
    return this.jumpHeld && this.isDown('Space');
  }

  consumeLook(): { x: number; y: number } {
    const out = { ...this.lookDelta };
    this.lookDelta.x = 0;
    this.lookDelta.y = 0;
    return out;
  }
}
