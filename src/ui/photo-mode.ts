export type PhotoGrade = 'natural' | 'golden' | 'vivid' | 'dusk' | 'mono';

export interface PhotoHooks {
  /**
   * Zoom step requested by the Zoom − / Zoom + buttons.
   * Positive = zoom in one step, negative = zoom out one step (magnitude 1
   * per click); the consumer owns scaling, e.g. narrowing the camera FOV.
   */
  onZoom(delta: number): void;
  onGrade(grade: PhotoGrade): void;
  onEnabledChange(enabled: boolean): void;
  capture(): void;
}

const GRADES: readonly PhotoGrade[] = ['natural', 'golden', 'vivid', 'dusk', 'mono'];

/** One click of Zoom + / Zoom −; see {@link PhotoHooks.onZoom}. */
const ZOOM_STEP = 1;

/**
 * Photo mode UI: a Photo toggle button plus a bottom-centre control bar.
 *
 * Visual styling lives in style.css under `.photo-button`, `.photo-bar` and
 * `.photo-bar-btn`; this class only adds the minimal inline positioning the
 * bar needs to sit bottom-centre before/without that CSS. While enabled the
 * body carries the `photo-mode` class so CSS can hide HUD chrome for captures.
 * Escape (window keydown) exits photo mode.
 */
export class PhotoMode {
  enabled = false;

  readonly button: HTMLButtonElement = document.createElement('button');
  readonly bar: HTMLDivElement = document.createElement('div');

  private readonly hooks: PhotoHooks;
  private readonly zoomOutButton: HTMLButtonElement = document.createElement('button');
  private readonly zoomInButton: HTMLButtonElement = document.createElement('button');
  private readonly filterButton: HTMLButtonElement = document.createElement('button');
  private readonly captureButton: HTMLButtonElement = document.createElement('button');
  private readonly closeButton: HTMLButtonElement = document.createElement('button');
  private currentGrade: PhotoGrade = 'natural';
  private disposed = false;

  /** Current filter grade; assigning syncs the Filter button label. */
  get grade(): PhotoGrade {
    return this.currentGrade;
  }

  set grade(value: PhotoGrade) {
    if (!GRADES.includes(value)) return;
    this.currentGrade = value;
    this.filterButton.textContent = `Filter: ${value}`;
    this.filterButton.setAttribute('aria-label', `Cycle photo filter (current filter: ${value})`);
  }

  private readonly onToggleClick = (event: MouseEvent): void => {
    (event.currentTarget as HTMLElement).blur();
    this.toggle();
  };
  private readonly onZoomOutClick = (event: MouseEvent): void => {
    (event.currentTarget as HTMLElement).blur();
    this.hooks.onZoom(-ZOOM_STEP);
  };
  private readonly onZoomInClick = (event: MouseEvent): void => {
    (event.currentTarget as HTMLElement).blur();
    this.hooks.onZoom(ZOOM_STEP);
  };
  private readonly onFilterClick = (event: MouseEvent): void => {
    (event.currentTarget as HTMLElement).blur();
    const next = GRADES[(GRADES.indexOf(this.currentGrade) + 1) % GRADES.length];
    this.grade = next;
    this.hooks.onGrade(next);
  };
  private readonly onCaptureClick = (event: MouseEvent): void => {
    (event.currentTarget as HTMLElement).blur();
    this.hooks.capture();
  };
  private readonly onCloseClick = (event: MouseEvent): void => {
    (event.currentTarget as HTMLElement).blur();
    this.setEnabled(false);
  };
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if ((event.key === 'Escape' || event.code === 'Escape') && this.enabled) {
      // The full map owns Escape while it is open.
      if (document.querySelector('#full-map:not([hidden])')) return;
      this.setEnabled(false);
    }
  };

  constructor(hooks: PhotoHooks) {
    this.hooks = hooks;

    // --- Photo toggle button (positioned by .photo-button in style.css) --
    this.button.type = 'button';
    this.button.className = 'photo-button';
    this.button.textContent = 'Photo';
    this.button.setAttribute('aria-label', 'Toggle photo mode');
    this.button.setAttribute('aria-expanded', 'false');
    this.button.setAttribute('aria-controls', 'photo-bar');
    this.button.style.minHeight = '48px';
    this.button.style.minWidth = '48px';
    this.button.style.touchAction = 'manipulation';

    // --- Bottom-centre bar -------------------------------------------------
    this.configureBarButton(this.zoomOutButton, 'Zoom −', 'Zoom out');
    this.configureBarButton(this.zoomInButton, 'Zoom +', 'Zoom in');
    this.configureBarButton(this.filterButton, 'Filter: natural', 'Cycle photo filter (current filter: natural)');
    this.configureBarButton(this.captureButton, 'Capture', 'Capture photo');
    this.configureBarButton(this.closeButton, 'Close', 'Close photo mode');

    this.bar.className = 'photo-bar';
    this.bar.id = 'photo-bar';
    this.bar.setAttribute('role', 'toolbar');
    this.bar.setAttribute('aria-label', 'Photo mode controls');
    this.bar.setAttribute('aria-hidden', 'true');
    this.bar.hidden = true;
    this.bar.append(this.zoomOutButton, this.zoomInButton, this.filterButton, this.captureButton, this.closeButton);
    // Minimal inline positioning only; colours/padding/borders come from CSS.
    this.bar.style.position = 'fixed';
    this.bar.style.left = '50%';
    this.bar.style.bottom = 'max(16px, env(safe-area-inset-bottom))';
    this.bar.style.transform = 'translateX(-50%)';
    this.bar.style.display = 'none';
    this.bar.style.alignItems = 'center';
    this.bar.style.justifyContent = 'center';
    this.bar.style.gap = '8px';
    this.bar.style.flexWrap = 'wrap';
    this.bar.style.maxWidth = 'calc(100vw - 24px)';
    this.bar.style.boxSizing = 'border-box';
    this.bar.style.zIndex = '40';

    document.body.append(this.button, this.bar);

    this.button.addEventListener('click', this.onToggleClick);
    this.zoomOutButton.addEventListener('click', this.onZoomOutClick);
    this.zoomInButton.addEventListener('click', this.onZoomInClick);
    this.filterButton.addEventListener('click', this.onFilterClick);
    this.captureButton.addEventListener('click', this.onCaptureClick);
    this.closeButton.addEventListener('click', this.onCloseClick);
    window.addEventListener('keydown', this.onKeyDown);
  }

  toggle(): void {
    this.setEnabled(!this.enabled);
  }

  setEnabled(v: boolean): void {
    if (this.disposed || this.enabled === v) return;
    this.enabled = v;
    document.body.classList.toggle('photo-mode', v);
    this.bar.hidden = !v;
    this.bar.style.display = v ? 'flex' : 'none';
    this.bar.setAttribute('aria-hidden', v ? 'false' : 'true');
    this.button.setAttribute('aria-expanded', v ? 'true' : 'false');
    this.hooks.onEnabledChange(v);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.enabled = false;
    window.removeEventListener('keydown', this.onKeyDown);
    this.button.removeEventListener('click', this.onToggleClick);
    this.zoomOutButton.removeEventListener('click', this.onZoomOutClick);
    this.zoomInButton.removeEventListener('click', this.onZoomInClick);
    this.filterButton.removeEventListener('click', this.onFilterClick);
    this.captureButton.removeEventListener('click', this.onCaptureClick);
    this.closeButton.removeEventListener('click', this.onCloseClick);
    document.body.classList.remove('photo-mode');
    this.button.remove();
    this.bar.remove();
  }

  private configureBarButton(button: HTMLButtonElement, label: string, ariaLabel: string): void {
    button.type = 'button';
    button.className = 'photo-bar-btn';
    button.textContent = label;
    button.setAttribute('aria-label', ariaLabel);
    button.style.minHeight = '48px';
    button.style.minWidth = '48px';
    button.style.touchAction = 'manipulation';
  }
}
