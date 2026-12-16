import '../ui/touch.css';

interface TouchIntents {
  move(x: number, y: number): void;
  look(x: number, y: number): void;
  zoom(delta:number):void;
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
  /** Real cooldown fraction 0..1 for an action code; >0.02 blocks presses. */
  setCooldown(code: string, fraction: number): void;
}

const ICONS: Record<string, string> = {
  Space: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20V7M6.5 12.5 12 6.8l5.5 5.7M5 20h14" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  ShiftLeft: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h9M7 12h13M4 16h9" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="m14 5 4 3.5L14 12M16 13l4 3.5-4 3.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  KeyF: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 3 5.5 13H11l-1.5 8L18 11h-5.5L13 3Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  KeyE: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  KeyQ: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 14.5A8 8 0 1 1 9.5 5a6.5 6.5 0 0 0 9.5 9.5Z" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
  KeyP: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="7" width="17" height="12" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.9"/><circle cx="12" cy="13" r="3.4" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M8.5 7 10 4.5h4L15.5 7" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/></svg>',
};

const ACTIONS: Array<{ label: string; code: string; iconCode: string; cls: string }> = [
  { label: 'Jump / Flight', code: 'Space', iconCode: 'Space', cls: 'touch-btn-primary' },
  { label: 'Run', code: 'ShiftLeft', iconCode: 'ShiftLeft', cls: 'touch-btn-medium' },
  { label: 'Dash', code: 'KeyF', iconCode: 'KeyF', cls: 'touch-btn-medium' },
  { label: 'Interact', code: 'KeyE', iconCode: 'KeyE', cls: 'touch-btn-medium' },
  { label: 'Rest', code: 'KeyQ', iconCode: 'KeyQ', cls: 'touch-btn-small' },
  { label: 'Photo', code: 'KeyP', iconCode: 'KeyP', cls: 'touch-btn-small' },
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
  const cooldowns = new Map<string, number>();
  const cooldownEls = new Map<string, HTMLButtonElement>();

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
  const zone=document.createElement('div');
  zone.className='stick-zone';
  root.prepend(zone);
  zone.append(stick);
  track(zone, e=>{
    const r=stick.getBoundingClientRect();
    stick.style.translate=`${e.clientX-r.left-r.width/2}px ${e.clientY-r.top-r.height/2}px`;
    intents.move(0,0);
  }, moveStick, () => {
    intents.move(0, 0);
    stick.style.translate='';
    knob.style.transform = '';
  });
  canvas.classList.add('touch-look');
  const fingers=new Map<number,PointerEvent>();
  canvas.addEventListener('pointerdown',e=>{
    if(fingers.size>=2||e.button!==0)return;
    fingers.set(e.pointerId,e);
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    const prev=fingers.get(e.pointerId);
    if(!prev)return;
    fingers.set(e.pointerId,e);
    if(fingers.size===1)intents.look(e.clientX-prev.clientX,e.clientY-prev.clientY);
    else for(const p of fingers.values())if(p!==e){
      const span=(q:PointerEvent)=>Math.hypot(p.clientX-q.clientX,p.clientY-q.clientY);
      intents.zoom((span(prev)-span(e))*.025);
    }
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])
    canvas.addEventListener(event,e=>fingers.delete((e as PointerEvent).pointerId));
  resets.push(()=>fingers.clear());

  for (const action of ACTIONS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `touch-action-btn ${action.cls}`;
    button.dataset.action = action.code;
    button.innerHTML = `${ICONS[action.iconCode] ?? ''}<span>${action.label}</span><i class="cooldown-sweep" aria-hidden="true"></i>`;
    button.setAttribute('aria-label', action.label);
    actions.append(button);
    cooldownEls.set(action.code, button);
    // Low cape energy must limit flight duration, never block glide/jump input.
    // Space cooldown is visual-only; Dash remains hard-blocked while cooling down.
    const blocked = () => action.code !== 'Space' && (cooldowns.get(action.code) ?? 0) > 0.02;
    track(button, () => {
      if (blocked()) return;
      button.classList.add('pressed');
      intents.action(action.code, true);
    }, () => {}, () => {
      button.classList.remove('pressed');
      button.blur();
      intents.action(action.code, false);
    }, true);
    // Keyboard/assistive activation produces a click without a pointer gesture.
    button.addEventListener('click', (e) => {
      if (e.detail === 0 && !blocked()) { intents.action(action.code, true); intents.action(action.code, false); }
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
      cooldowns.clear();
      cooldownEls.forEach(el => {
        el.style.removeProperty('--cd');
        el.classList.remove('on-cooldown');
        el.removeAttribute('aria-disabled');
      });
    },
    applyLayout,
    setCooldown: (code, fraction) => {
      const frac = Math.min(1, Math.max(0, Number.isFinite(fraction) ? fraction : 0));
      const prev = cooldowns.get(code) ?? 0;
      if (Math.abs(frac - prev) < 0.01 && (frac > 0.02) === (prev > 0.02)) return;
      cooldowns.set(code, frac);
      const el = cooldownEls.get(code);
      if (!el) return;
      el.style.setProperty('--cd', frac.toFixed(3));
      el.classList.toggle('on-cooldown', frac > 0.02);
      // Space must remain usable at low energy (duration-limited, not input-blocked).
      if (frac > 0.02 && code !== 'Space') el.setAttribute('aria-disabled', 'true');
      else el.removeAttribute('aria-disabled');
    },
  };
}
