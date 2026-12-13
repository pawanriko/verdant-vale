import '../ui/touch.css';

interface TouchIntents {
  move(x: number, y: number): void;
  look(x: number, y: number): void;
  action(code: string, down: boolean): void;
}

/** Independent pointer ownership permits move + look + flight simultaneously. */
export function createTouchControls(canvas: HTMLElement, intents: TouchIntents): () => void {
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
    const length = Math.max(1, Math.hypot(x, y));
    intents.move(x / length, -y / length);
    knob.style.transform = `translate(${x / length * radius}px, ${y / length * radius}px)`;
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
    ['Jump / Flight', 'Space'], ['Run', 'ShiftLeft'], ['Interact', 'KeyE'], ['Rest', 'KeyQ'],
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
      intents.action(code, false);
    });
    // Keyboard/assistive activation produces a click without a pointer gesture.
    button.addEventListener('click', (e) => {
      if (e.detail === 0) { intents.action(code, true); intents.action(code, false); }
    });
  }
  return () => resets.forEach((reset) => reset());
}
