import type { Soundscape } from '../audio/soundscape.ts';
import type { Journey } from '../tasks/journey.ts';
import type { Cape } from '../core/save.ts';
export type Quality = 'low' | 'high';
export class Settings {
  readonly dialog = document.createElement('dialog');
  readonly button = document.createElement('button');
  quality: Quality = matchMedia('(pointer: coarse)').matches ? 'low' : 'high';
  mapVisible = true;
  private readonly cape: HTMLSelectElement;
  private capeList = '';
  get paused(): boolean { return this.dialog.open; }

  constructor(sound: Soundscape, journey: Journey, applyQuality: (quality: Quality) => void, resetInput: () => void) {
    try {
      const value = JSON.parse(localStorage.getItem('verdant-vale-settings') ?? '{}');
      if (value.quality === 'low' || value.quality === 'high') this.quality = value.quality;
      if (typeof value.volume === 'number' && Number.isFinite(value.volume)) sound.volume = Math.max(0, Math.min(1, value.volume));
      sound.muted = value.muted === true;
      sound.musicEnabled = value.music !== false;
      this.mapVisible = value.map !== false;
    } catch { /* Defaults keep private browsing and malformed saves playable. */ }
    this.button.className = 'settings-button';
    this.button.textContent = 'Settings';
    this.button.type = 'button';
    this.dialog.className = 'settings-panel';
    this.dialog.innerHTML = `<h2>A moment of quiet</h2>
      <label>Graphics <select id="quality"><option value="high">High</option><option value="low">Balanced / mobile</option></select></label>
      <label>Sound level <input id="volume" type="range" min="0" max="1" step=".05"></label>
      <label><input id="mute" type="checkbox"> Mute all sound</label>
      <label><input id="music" type="checkbox"> Soft music</label>
      <label><input id="map" type="checkbox"> Show minimap</label>
      <label>Cape colour <select id="cape"></select></label>
      <p>WASD move · Shift run · Space jump / hold glide / tap flap · E interact · Q rest</p>
      <small>Progress saves in this browser. Sound starts after your first interaction.</small>
      <button type="button" id="resume">Return to the valley</button>`;
    document.body.append(this.button, this.dialog);
    const query = <T extends HTMLElement>(id: string) => this.dialog.querySelector<T>(id)!;
    const quality = query<HTMLSelectElement>('#quality'), volume = query<HTMLInputElement>('#volume');
    const mute = query<HTMLInputElement>('#mute'), music = query<HTMLInputElement>('#music'), map = query<HTMLInputElement>('#map');
    this.cape = query<HTMLSelectElement>('#cape');
    quality.value = this.quality; volume.value = String(sound.volume);
    mute.checked = sound.muted; music.checked = sound.musicEnabled; map.checked = this.mapVisible;
    const persist = () => {
      try { localStorage.setItem('verdant-vale-settings', JSON.stringify({
        quality: this.quality, volume: sound.volume, muted: sound.muted, music: sound.musicEnabled, map: this.mapVisible,
      })); } catch { /* Settings remain active for this visit. */ }
    };
    quality.addEventListener('change', () => { this.quality = quality.value as Quality; applyQuality(this.quality); persist(); });
    volume.addEventListener('input', () => { sound.volume = Number(volume.value); persist(); });
    mute.addEventListener('change', () => { sound.muted = mute.checked; persist(); });
    music.addEventListener('change', () => { sound.musicEnabled = music.checked; persist(); });
    map.addEventListener('change', () => { this.mapVisible = map.checked; persist(); });
    this.cape.addEventListener('change', () => journey.selectCape(this.cape.value as Cape));
    this.button.addEventListener('click', () => {
      document.exitPointerLock?.();
      resetInput();
      this.refresh(journey);
      this.dialog.showModal();
    });
    query('#resume').addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('close', resetInput);
    applyQuality(this.quality);
  }
  refresh(journey: Journey): void {
    const list = journey.availableCapes.join(',');
    if (list !== this.capeList) {
      this.capeList = list;
      this.cape.replaceChildren(...journey.availableCapes.map(value => {
        const option = document.createElement('option');
        option.value = value; option.textContent = value[0].toUpperCase() + value.slice(1); return option;
      }));
    }
    this.cape.value = journey.save.progress.cape;
  }
}
