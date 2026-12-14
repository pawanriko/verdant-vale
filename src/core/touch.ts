import '../ui/touch.css';

interface TouchIntents {
  move(x: number, y: number): void;
  look(x: number, y: number): void;
  action(code: string, down: boolean): void;
}

export interface TouchLayout {
  scale: number;
  opacity: number;
  stickShift: number;
  actionsShift: number;
  handedness: 'right' | 'left';
}

export interface TouchControlsHandle {
  root: HTMLElement;
  reset(): void;
  applyLayout(layout: TouchLayout): void;
}

const ICONS: Record<string, string> = {
  Space: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V7M6.5 12.5 12 6.8l5.5 5.7M5 20h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  ShiftLeft: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h9M7 12h13M4 16h9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="m14 5 4 3.5L14 12M16 13l4 3.5-4 3.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  KeyF: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3 5.5 13H11l-1.5 8L18 11h-5.5L13 3Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  KeyE: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  KeyQ: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 14.5A8 8 0 1 1 9.5 5a6.5 6.5 0 0 0 9.5 9.5Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  KeyP: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="7" width="17" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="12" cy="13" r="3.4" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M8.5 7 10 4.5h4L15.5 7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
};

const ACTIONS: Array<{ label: string; code: string; iconCode: string; cls: string; cooldownMs: number }> = [
  { label: 'Jump / Flight', code: 'Space', iconCode: 'Space', cls: 'touch-btn-primary', cooldownMs: 450 },
  { label: 'Run', code: 'ShiftLeft', iconCode: 'ShiftLeft', cls: 'touch-btn-medium', cooldownMs: 0 },
  { label: 'Dash', code: 'KeyF', iconCode: 'KeyF', cls: 'touch-btn-medium', cooldownMs: 800 },
  { label: 'Interact', code: 'KeyE', iconCode: 'KeyE', cls: 'touch-btn-medium', cooldownMs: 250 },
  { label: 'Rest', code: 'KeyQ', iconCode: 'KeyQ', cls: 'touch-btn-small', cooldownMs: 0 },
  { label: 'Photo', code: 'KeyP', iconCode: 'KeyP', cls: 'touch-btn-small', cooldownMs: 300 },
];

/** Independent pointer ownership permits move + look + flight simultaneously. */
export function createTouchControls(canvas: HTMLElement, intents: TouchIntents): TouchControlsHandle {
  const root = document.createElement('div');
  root.className = 'touch-controls';
  document.body.classList.add('touch-mode');
  root.setAttribute('aria-label', 'Touch controls');
  const stick = document.createElement('div');
  stick.className = 'touch-stick';
  stick.setAttribute('aria-label', 'Move joystick');
  stick.innerHTML = `
    <span class="stick-arrow stick-up" aria-hidden="true">▲</span>
    <span class="stick-arrow stick-down" aria-hidden="true">▼</span>
    <span class="stick-arrow stick-left" aria-hidden="true">◀</span>
    <span class="stick-arrow stick-right" aria-hidden="true">▶</span>`;
  const knob = document.createElement('span');
  knob.className = 'touch-knob';
  stick.append(knob);
  root.append(stick);
  const actions = document.createElement('div');
  actions.className = 'touch-actions';
  root.append(actions);
  document.body.append(root);
  const resets: Array<() => void> = [];
  const cooldownTimers = new Map<HTMLButtonElement, number>();

  function track(element: HTMLElement, start: (e: PointerEvent) => void,
    move: (e: PointerEvent) => void, end: () => void, guardIdle = false): void {
    let pointer: number | undefined;
    const release = () => {
      if (pointer === undefined) return;
      const id = pointer;
      pointer = undefined;
      if (element.hasPointerCapture(id)) element.releasePointerCapture(id);
      end();
    };
    element.addEventListener('pointerdown', (e) => {
      if (pointer !== undefined || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      // First gesture on faded chrome only wakes the HUD: it must not fall
      // through to the canvas look-control or trigger the faded action.
      if (guardIdle && document.body.classList.contains('ui-idle')) {
        document.body.classList.remove('ui-idle');
        window.dispatchEvent(new PointerEvent('pointerdown'));
        return;
      }
      pointer = e.pointerId;
      element.setPointerCapture(pointer);
      start(e);
    });
    element.addEventListener('pointermove', (e) => {
      if (pointer === e.pointerId) { e.preventDefault(); move(e); }
    });
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      element.addEventListener(event, (e) => {
        if ((e as PointerEvent).pointerId === pointer) release();
      });
    }
    resets.push(release);
  }

  const moveStick = (e: PointerEvent) => {
    const rect = stick.getBoundingClientRect();
    const radius = rect.width / 2;
    const x = (e.clientX - rect.left - radius) / radius;
    const y = (e.clientY - rect.top - radius) / radius;
    const length = Math.hypot(x, y);
    const clamped = length > 1 ? 1 / length : 1;
    intents.move(x * clamped, -y * clamped);
    // Knob travel is in unscaled local space; the stick's CSS scale multiplies
    // it visually, so use offsetWidth (layout size), not the scaled rect.
    const knobRadius = stick.offsetWidth / 2;
    knob.style.transform = `translate(${x * clamped * knobRadius}px, ${y * clamped * knobRadius}px)`;
  };
  track(stick, moveStick, moveStick, () => {
    intents.move(0, 0);
    knob.style.transform = '';
  }, true);
  let lastX = 0;
  let lastY = 0;
  canvas.classList.add('touch-look');
  track(canvas, (e) => { lastX = e.clientX; lastY = e.clientY; }, (e) => {
    intents.look(e.clientX - lastX, e.clientY - lastY);
    lastX = e.clientX;
    lastY = e.clientY;
  }, () => {});

  for (const action of ACTIONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `touch-action-btn ${action.cls}`;
    button.dataset.action = action.code;
    button.innerHTML = `${ICONS[action.iconCode] ?? ''}<span>${action.label}</span><i class="cooldown-sweep" aria-hidden="true"></i>`;
    button.setAttribute('aria-label', action.label);
    actions.append(button);
    const startCooldown = () => {
      if (action.cooldownMs <= 0) return;
      const timer = cooldownTimers.get(button);
      if (timer) window.clearTimeout(timer);
      button.classList.remove('cooling');
      // Restart the CSS sweep from zero on each release.
      void button.offsetWidth;
      button.classList.add('cooling');
      button.style.setProperty('--cooldown-ms', `${action.cooldownMs}ms`);
      cooldownTimers.set(button, window.setTimeout(() => button.classList.remove('cooling'), action.cooldownMs));
    };
    track(button, () => {
      button.classList.add('pressed');
      intents.action(action.code, true);
    }, () => {}, () => {
      button.classList.remove('pressed');
      button.blur();
      intents.action(action.code, false);
      startCooldown();
    }, true);
    // Keyboard/assistive activation produces a click without a pointer gesture.
    button.addEventListener('click', (e) => {
      if (e.detail === 0) { intents.action(action.code, true); intents.action(action.code, false); startCooldown(); }
    });
  }
  const applyLayout = (layout: TouchLayout) => {
    root.style.setProperty('--touch-scale', String(layout.scale));
    root.style.setProperty('--touch-opacity', String(layout.opacity));
    root.style.setProperty('--stick-shift', `${layout.stickShift}px`);
    root.style.setProperty('--actions-shift', `${layout.actionsShift}px`);
    root.classList.toggle('left-handed', layout.handedness === 'left');
  };
  return {
    root,
    reset: () => {
      resets.forEach((reset) => reset());
      cooldownTimers.forEach(timer => window.clearTimeout(timer));
      cooldownTimers.clear();
      root.querySelectorAll('.cooling').forEach(el => el.classList.remove('cooling'));
    },
    applyLayout,
  };
}
