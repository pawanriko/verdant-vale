import './home-screen.css';
import {currentSlot} from '../core/save.ts';

export interface HomeHooks {
  /** Play = start fresh (main confirms/resets when progress exists). */
  onPlay(): void;
  /** Continue = resume exactly at the saved position/realm. */
  onContinue(): void;
  onSettings(): void;
  onCharacters(): void;
  /** Hardware back on home asks first; Exit confirms leaving the app. */
  onExit?(): void;
}

/**
 * Title/home screen over the live valley (the 3D scene keeps rendering behind
 * it with a slow golden-hour camera pan driven by main).
 */
export class HomeScreen {
  readonly root = document.createElement('div');
  private readonly continueButton: HTMLButtonElement;
  private readonly creditsPanel: HTMLElement;
  private freshPanel!: HTMLElement;
  private exitPanel!: HTMLElement;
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
        <div class="home-credits" id="home-fresh-panel" hidden>
          <h2>Start fresh?</h2>
          <p>Play replaces the journey in slot ${currentSlot()}. Continue keeps your progress.</p>
          <button type="button" id="home-fresh-begin" class="home-btn home-btn-primary">Begin fresh</button>
          <button type="button" id="home-fresh-keep" class="home-btn">Keep playing</button>
        </div>
        <div class="home-credits" id="home-exit-panel" hidden>
          <h2>Leave Verdant Vale?</h2>
          <p>Your place is saved — Continue will bring you right back here.</p>
          <button type="button" id="home-exit-yes" class="home-btn home-btn-primary">Exit</button>
          <button type="button" id="home-exit-stay" class="home-btn">Stay</button>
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
    const slots=document.createElement('select');
    slots.id='save-slot';
    slots.setAttribute('aria-label','Save slot');
    for(const n of [1,2,3])slots.add(new Option(`Slot ${n}`,String(n)));
    slots.value=String(currentSlot());
    slots.onchange=()=>{
      try{
        localStorage.setItem('vale-slot',slots.value);
        location.reload();
      }catch{slots.value=String(currentSlot());slots.disabled=true}
    };
    this.root.append(slots);
    const q = <T extends HTMLElement>(id: string) => this.root.querySelector<T>(id)!;
    this.continueButton = q<HTMLButtonElement>('#home-continue');
    this.creditsPanel = q('#home-credits-panel');
    const wire = (id: string, action: () => void) => {
      q<HTMLButtonElement>(id).addEventListener('click', event => {
        (event.currentTarget as HTMLElement).blur();
        action();
      });
    };
    const freshPanel = q('#home-fresh-panel');
    const play = () => { this.hide(); hooks.onPlay(); };
    const resume = () => { this.hide(); hooks.onContinue(); };
    wire('#home-play', () => {
      if (this.hasProgress()) { freshPanel.hidden = false; }
      else play();
    });
    wire('#home-fresh-begin', play);
    wire('#home-fresh-keep', () => { freshPanel.hidden = true; });
    wire('#home-continue', resume);
    wire('#home-settings', () => hooks.onSettings());
    wire('#home-characters', () => hooks.onCharacters());
    wire('#home-credits', () => { this.creditsPanel.hidden = false; });
    wire('#home-credits-close', () => { this.creditsPanel.hidden = true; });
    wire('#home-exit-stay', () => { q('#home-exit-panel').hidden = true; });
    wire('#home-exit-yes', () => hooks.onExit?.());
    this.exitPanel = q('#home-exit-panel');
    this.freshPanel = freshPanel;
    this.hasProgress = hasProgress;
  }

  private readonly hasProgress: () => boolean;

  get visible(): boolean { return !this.root.hidden; }

  get exitConfirmVisible(): boolean { return this.visible && !this.exitPanel.hidden; }

  /** Hardware back on the home screen asks before leaving the app. */
  showExitConfirm(): void {
    this.freshPanel.hidden = true;
    this.creditsPanel.hidden = true;
    this.exitPanel.hidden = false;
  }

  show(): void {
    this.continueButton.hidden = !this.hasProgress();
    this.creditsPanel.hidden = true;
    this.freshPanel.hidden = true;
    this.exitPanel.hidden = true;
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
