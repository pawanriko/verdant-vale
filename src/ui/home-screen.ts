import './home-screen.css';

export interface HomeHooks {
  onPlay(): void;
  onSettings(): void;
  onCharacters(): void;
}

/**
 * Title/home screen over the live valley (the 3D scene keeps rendering behind
 * it with a slow golden-hour camera pan driven by main).
 */
export class HomeScreen {
  readonly root = document.createElement('div');
  private readonly continueButton: HTMLButtonElement;
  private readonly creditsPanel: HTMLElement;
  private hideTimer: number | undefined;

  constructor(hooks: HomeHooks, hasProgress: () => boolean) {
    this.root.id = 'home-screen';
    this.root.hidden = true;
    this.root.innerHTML = `
      <div class="home-inner">
        <img class="home-logo" src="/logo-512.png" alt="Verdant Vale emblem">
        <h1 class="home-title">VERDANT VALE</h1>
        <p class="home-tagline">A quiet journey on borrowed winds</p>
        <div class="home-buttons">
          <button type="button" id="home-continue" class="home-btn home-btn-primary">Continue</button>
          <button type="button" id="home-play" class="home-btn">Play</button>
          <button type="button" id="home-settings" class="home-btn">Settings</button>
          <button type="button" id="home-characters" class="home-btn">Characters</button>
          <button type="button" id="home-credits" class="home-btn">Credits</button>
        </div>
        <div class="home-credits" id="home-credits-panel" hidden>
          <h2>Credits</h2>
          <p>Verdant Vale — an original, peaceful flight-exploration game.</p>
          <p>Built with Three.js, Rapier physics and TypeScript. All artwork, tones and effects are original procedural work; nothing was copied from any other game.</p>
          <p>For walkers, gliders, and anyone who pauses to watch the light.</p>
          <button type="button" id="home-credits-close" class="home-btn">Close</button>
        </div>
      </div>`;
    document.body.append(this.root);
    const q = <T extends HTMLElement>(id: string) => this.root.querySelector<T>(id)!;
    this.continueButton = q<HTMLButtonElement>('#home-continue');
    this.creditsPanel = q('#home-credits-panel');
    const wire = (id: string, action: () => void) => {
      q<HTMLButtonElement>(id).addEventListener('click', event => {
        (event.currentTarget as HTMLElement).blur();
        action();
      });
    };
    const play = () => { this.hide(); hooks.onPlay(); };
    wire('#home-play', play);
    wire('#home-continue', play);
    wire('#home-settings', () => hooks.onSettings());
    wire('#home-characters', () => hooks.onCharacters());
    wire('#home-credits', () => { this.creditsPanel.hidden = false; });
    wire('#home-credits-close', () => { this.creditsPanel.hidden = true; });
    this.hasProgress = hasProgress;
  }

  private readonly hasProgress: () => boolean;

  get visible(): boolean { return !this.root.hidden; }

  show(): void {
    this.continueButton.hidden = !this.hasProgress();
    this.creditsPanel.hidden = true;
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.root.hidden = false;
    requestAnimationFrame(() => this.root.classList.add('visible'));
  }

  hide(): void {
    this.root.classList.remove('visible');
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => { this.root.hidden = true; }, 650);
  }

  dispose(): void {
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.root.remove();
  }
}
