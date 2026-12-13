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

/** Independent pointer ownership permits move + look + flight simultaneously. */
export function createTouchControls(canvas: HTMLElement, intents: TouchIntents): TouchControlsHandle {
  const root = document.createElement('div');
  root.className = 'touch-controls';
  document.body.classList.add('touch-mode');
  root.setAttribute('aria-label', 'Touch controls');
  const stick = document.createElement('div');
  stick.className = 'touch-stick';
  stick.setAttribute('aria-label', 'Move joystick');
  const knob = document.createElement('span');
  stick.append(knob);
  root.append(stick);
  const actions = document.createElement('div');
  actions.className = 'touch-actions';
  root.append(actions);
  document.body.append(root);
  const resets: Array<() => void> = [];

  function track(element: HTMLElement, start: (e: PointerEvent) => void,
    move: (e: PointerEvent) => void, end: () => void): void {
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
  });
  let lastX = 0;
  let lastY = 0;
  canvas.classList.add('touch-look');
  track(canvas, (e) => { lastX = e.clientX; lastY = e.clientY; }, (e) => {
    intents.look(e.clientX - lastX, e.clientY - lastY);
    lastX = e.clientX;
    lastY = e.clientY;
  }, () => {});

  for (const [label, code] of [
    ['Jump / Flight', 'Space'], ['Run', 'ShiftLeft'], ['Dash', 'KeyF'],
    ['Interact', 'KeyE'], ['Rest', 'KeyQ'], ['Photo', 'KeyP'],
  ]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.setAttribute('aria-label', label);
    actions.append(button);
    track(button, () => {
      button.classList.add('pressed');
      intents.action(code, true);
    }, () => {}, () => {
      button.classList.remove('pressed');
      button.blur();
      intents.action(code, false);
    });
    // Keyboard/assistive activation produces a click without a pointer gesture.
    button.addEventListener('click', (e) => {
      if (e.detail === 0) { intents.action(code, true); intents.action(code, false); }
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
    reset: () => resets.forEach((reset) => reset()),
    applyLayout,
  };
}
