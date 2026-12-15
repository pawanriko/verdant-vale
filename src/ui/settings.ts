import type { Soundscape } from '../audio/soundscape.ts';
import type { Journey } from '../tasks/journey.ts';
import type { Accessory, Cape, CharacterVariant } from '../core/save.ts';
import {
  PreferenceStore,
  type AndroidPreferences,
  type QualityPreset,
} from '../core/preferences.ts';

export interface SettingsHooks {
  onPreferencesChanged(prefs: AndroidPreferences): void;
  onResetInput(): void;
  onResetJourney(): void;
  onBuyTalent(kind: 'swift' | 'wings' | 'deepLight'): void;
  onCraft(item: 'windCharm' | 'stoneBoots'): void;
  onBuySecondWind(): void;
}

export class Settings {
  readonly dialog = document.createElement('dialog');
  readonly button = document.createElement('button');
  private readonly cape: HTMLSelectElement;
  private capeList = '';
  private resetArmed = false;

  private readonly sound: Soundscape;
  private readonly journey: Journey;
  private readonly store: PreferenceStore;
  private readonly hooks: SettingsHooks;

  constructor(
    sound: Soundscape,
    journey: Journey,
    store: PreferenceStore,
    hooks: SettingsHooks,
  ) {
    this.sound = sound;
    this.journey = journey;
    this.store = store;
    this.hooks = hooks;
    this.button.className = 'settings-button hud-icon-button';
    this.button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><span class="visually-hidden">Settings</span>`;
    this.button.setAttribute('aria-label', 'Settings');
    this.button.title = 'Settings';
    this.button.type = 'button';
    this.dialog.className = 'settings-panel';
    this.dialog.innerHTML = `
      <div class="settings-head"><h2>Settings</h2><small>Android landscape recommended</small></div>
      <section><h3>Display & performance</h3>
        <label>Graphics preset <select id="quality"><option value="economy">Low</option><option value="balanced">Medium</option><option value="high">High</option><option value="ultra">Ultra</option></select></label>
        <label>Frame rate limit <select id="fpsLimit"><option value="0">Display</option><option value="60">60 FPS</option><option value="90">90 FPS</option><option value="120">120 FPS</option><option value="144">144 FPS</option></select></label>
        <label>Render resolution <span><input id="renderScale" type="range" min="60" max="125" step="5"> <output id="renderScaleValue"></output></span></label>
        <label><input id="adaptive" type="checkbox"> Adaptive resolution</label>
        <label><input id="shadows" type="checkbox"> Shadows</label>
        <label><input id="effects" type="checkbox"> Bloom & glow effects</label>
        <label>Bloom strength <input id="bloom" type="range" min="0" max="90" step="5"></label>
        <label>Colour grade <select id="grade"><option value="natural">Natural</option><option value="golden">Golden hour</option><option value="vivid">Vivid</option><option value="dusk">Dusk</option><option value="mono">Mono</option></select></label>
      </section>
      <section><h3>World</h3>
        <label>Weather <select id="weather"><option value="auto">Auto forecast</option><option value="clear">Clear</option><option value="cloudy">Cloudy</option><option value="rain">Rain</option><option value="fog">Fog</option><option value="snow">Snow</option><option value="thunderstorm">Thunderstorm</option></select></label>
        <label><input id="lockTime" type="checkbox"> Lock time of day</label>
        <label>Time <span><input id="timeOfDay" type="range" min="0" max="24" step="0.25"> <output id="timeValue"></output></span></label>
        <label>Day length <select id="dayLength"><option value="300">5 minutes</option><option value="600">10 minutes</option><option value="1200">20 minutes</option></select></label>
        <label><input id="map" type="checkbox"> Show live minimap</label>
        <button type="button" id="fullscreen">Fullscreen landscape</button>
      </section>
      <section><h3>Controls</h3>
        <label>Camera sensitivity <input id="cameraSensitivity" type="range" min="40" max="200" step="5"></label>
        <label>Movement sensitivity <input id="movementSensitivity" type="range" min="50" max="150" step="5"></label>
        <label><input id="invertY" type="checkbox"> Invert camera Y</label>
        <label>Camera distance <input id="cameraDistance" type="range" min="4.5" max="9.5" step="0.1"></label>
        <label>Touch handedness <select id="handedness"><option value="right">Stick left</option><option value="left">Stick right</option></select></label>
        <label>Button / stick size <input id="controlScale" type="range" min="80" max="130" step="5"></label>
        <label>Control opacity <input id="controlOpacity" type="range" min="55" max="100" step="5"></label>
        <label>Stick position <input id="stickShift" type="range" min="-40" max="90" step="5"></label>
        <label>Buttons position <input id="actionsShift" type="range" min="-40" max="90" step="5"></label>
      </section>
      <section><h3>Sound</h3>
        <label>Master volume <input id="volume" type="range" min="0" max="100" step="5"></label>
        <label>Music volume <input id="musicVolume" type="range" min="0" max="100" step="5"></label>
        <label>Effects volume <input id="effectsVolume" type="range" min="0" max="100" step="5"></label>
        <label>Wind & rain volume <input id="windVolume" type="range" min="0" max="150" step="5"></label>
        <label><input id="mute" type="checkbox"> Mute all sound</label>
        <label><input id="music" type="checkbox"> Soft music</label>
      </section>
      <section id="growth"><h3>Growth · Level <span id="levelValue"></span></h3>
        <p id="growthSummary"></p>
        <div class="growth-row"><span>Swift Stride <output id="swiftRank"></output></span><button type="button" id="buySwift"></button></div>
        <div class="growth-row"><span>Great Wings <output id="wingsRank"></output></span><button type="button" id="buyWings"></button></div>
        <div class="growth-row"><span>Deep Light <output id="deepRank"></output></span><button type="button" id="buyDeep"></button></div>
        <p id="materialSummary"></p>
        <div class="growth-row"><span>Forge</span><button type="button" id="craftCharm"></button></div>
        <div class="growth-row"><span>Forge</span><button type="button" id="craftBoots"></button></div>
        <div class="growth-row"><span>Vendor · Lantern stall</span><button type="button" id="buySecondWind"></button></div>
      </section>
      <section><h3>Traveller</h3>
        <label>Player name <input id="playerName" type="text" maxlength="16" autocomplete="off"></label>
        <label>Character <select id="character"><option value="sprout">Sprout</option><option value="wanderer">Wanderer</option><option value="starling">Starling</option><option value="stonekeeper">Stonekeeper</option></select></label>
        <label>Outfit colour <input id="outfit" type="color"></label>
        <label>Hair colour <input id="hair" type="color"></label>
        <label>Accessory <select id="accessory"><option value="none">None</option><option value="leaf-crown">Leaf crown</option><option value="lantern">Lantern</option><option value="scarf">Scarf</option><option value="staff">Staff</option></select></label>
        <label>Cape colour <select id="cape"></select></label>
      </section>
      <section class="danger"><h3>Journey data</h3>
        <p>Light, gardens, realms and cape unlocks are saved on this device.</p>
        <button type="button" id="resetJourney">Reset journey</button>
      </section>
      <button type="button" id="resume">Return to the valley</button>`;
    document.body.append(this.button, this.dialog);

    const q = <T extends HTMLElement>(id: string) => this.dialog.querySelector<T>(id)!;
    const prefs = this.store.prefs;
    const persist = () => {
      this.store.persist();
      this.hooks.onPreferencesChanged(this.store.prefs);
    };
    const select = <T extends string>(id: string, apply: (value: T) => void) => {
      const element = q<HTMLSelectElement>(id);
      element.addEventListener('change', () => { apply(element.value as T); persist(); });
      return element;
    };
    const range = (id: string, apply: (value: number) => void, output?: string) => {
      const element = q<HTMLInputElement>(id);
      const show = () => { if (output) q<HTMLOutputElement>(output).textContent = element.value; };
      element.addEventListener('input', () => { apply(Number(element.value)); show(); persist(); });
      show();
      return element;
    };
    const check = (id: string, apply: (value: boolean) => void) => {
      const element = q<HTMLInputElement>(id);
      element.addEventListener('change', () => { apply(element.checked); persist(); });
      return element;
    };

    select<QualityPreset>('#quality', v => { prefs.quality = v; this.refresh(); });
    select<string>('#fpsLimit', v => { prefs.fpsLimit = Number(v) as AndroidPreferences['fpsLimit']; });
    range('#renderScale', v => { prefs.renderScale = v / 100; }, '#renderScaleValue');
    check('#adaptive', v => { prefs.adaptiveResolution = v; });
    check('#shadows', v => { prefs.shadows = v; });
    check('#effects', v => { prefs.effects = v; });
    range('#bloom', v => { prefs.bloomStrength = v / 100; });
    select<AndroidPreferences['grade']>('#grade', v => { prefs.grade = v; });
    select<AndroidPreferences['weatherMode']>('#weather', v => { prefs.weatherMode = v; });
    check('#lockTime', v => { prefs.lockTime = v; });
    range('#timeOfDay', v => {
      prefs.timeOfDay = (v % 24) / 24;
      // Moving the slider locks time so the change is visible immediately.
      prefs.lockTime = true;
      const lock = q<HTMLInputElement>('#lockTime');
      if (lock) lock.checked = true;
    }, '#timeValue');
    select<string>('#dayLength', v => { prefs.dayLength = Number(v); });
    check('#map', v => { prefs.mapVisible = v; });
    range('#cameraSensitivity', v => { prefs.cameraSensitivity = v / 100; });
    range('#movementSensitivity', v => { prefs.movementSensitivity = v / 100; });
    check('#invertY', v => { prefs.invertY = v; });
    range('#cameraDistance', v => { prefs.cameraDistance = v; });
    select<'right' | 'left'>('#handedness', v => { prefs.controlLayout.handedness = v; });
    range('#controlScale', v => { prefs.controlLayout.scale = v / 100; });
    range('#controlOpacity', v => { prefs.controlLayout.opacity = v / 100; });
    range('#stickShift', v => { prefs.controlLayout.stickShift = v; });
    range('#actionsShift', v => { prefs.controlLayout.actionsShift = v; });
    range('#volume', v => { prefs.volume = v / 100; this.sound.volume = prefs.volume; });
    range('#musicVolume', v => { prefs.musicVolume = v / 100; this.sound.musicVolume = prefs.musicVolume; });
    range('#effectsVolume', v => { prefs.effectsVolume = v / 100; this.sound.effectsVolume = prefs.effectsVolume; });
    range('#windVolume', v => { prefs.windVolume = v / 100; this.sound.windVolume = prefs.windVolume; });
    check('#mute', v => { prefs.muted = v; this.sound.muted = v; });
    check('#music', v => { prefs.musicEnabled = v; this.sound.musicEnabled = v; });

    this.cape = q<HTMLSelectElement>('#cape');
    this.cape.addEventListener('change', () => this.journey.selectCape(this.cape.value as Cape));
    q<HTMLInputElement>('#playerName').addEventListener('input', e => {
      this.journey.updateProfile({ name: (e.target as HTMLInputElement).value });
    });
    q<HTMLSelectElement>('#character').addEventListener('change', e => {
      this.journey.updateProfile({ character: (e.target as HTMLSelectElement).value as CharacterVariant });
    });
    q<HTMLInputElement>('#outfit').addEventListener('change', e => {
      this.journey.updateProfile({ outfit: (e.target as HTMLInputElement).value });
    });
    q<HTMLInputElement>('#hair').addEventListener('change', e => {
      this.journey.updateProfile({ hair: (e.target as HTMLInputElement).value });
    });
    q<HTMLSelectElement>('#accessory').addEventListener('change', e => {
      this.journey.updateProfile({ accessory: (e.target as HTMLSelectElement).value as Accessory });
    });
    q<HTMLButtonElement>('#fullscreen').addEventListener('click', async () => {
      try {
        await document.documentElement.requestFullscreen(
          { navigationUI: 'hide' } as FullscreenOptions,
        );
        await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> })
          .lock?.('landscape').catch(() => {});
      } catch { /* Browsers/WebViews without fullscreen keep the normal layout. */ }
    });
    const reset = q<HTMLButtonElement>('#resetJourney');
    reset.addEventListener('click', () => {
      if (!this.resetArmed) {
        this.resetArmed = true;
        reset.textContent = 'Tap again to erase journey';
        window.setTimeout(() => { this.resetArmed = false; reset.textContent = 'Reset journey'; }, 4000);
        return;
      }
      this.resetArmed = false;
      reset.textContent = 'Reset journey';
      this.hooks.onResetJourney();
      this.refresh();
    });

    this.button.addEventListener('click', () => this.show());
    q<HTMLButtonElement>('#buySwift').addEventListener('click', () => { this.hooks.onBuyTalent('swift'); this.refresh(); });
    q<HTMLButtonElement>('#buyWings').addEventListener('click', () => { this.hooks.onBuyTalent('wings'); this.refresh(); });
    q<HTMLButtonElement>('#buyDeep').addEventListener('click', () => { this.hooks.onBuyTalent('deepLight'); this.refresh(); });
    q<HTMLButtonElement>('#craftCharm').addEventListener('click', () => { this.hooks.onCraft('windCharm'); this.refresh(); });
    q<HTMLButtonElement>('#craftBoots').addEventListener('click', () => { this.hooks.onCraft('stoneBoots'); this.refresh(); });
    q<HTMLButtonElement>('#buySecondWind').addEventListener('click', () => { this.hooks.onBuySecondWind(); this.refresh(); });
    q('#resume').addEventListener('click', () => this.dialog.close());
    this.dialog.addEventListener('close', () => this.hooks.onResetInput());
    this.refresh();
    this.hooks.onPreferencesChanged(this.store.prefs);
  }

  /** Opens the dialog (from the HUD button or the home screen). */
  show(sectionId?: string): void {
    this.button.blur();
    document.exitPointerLock?.();
    this.hooks.onResetInput();
    this.refresh();
    if (!this.dialog.open) this.dialog.showModal();
    if (sectionId) this.dialog.querySelector(sectionId)?.scrollIntoView({ block: 'start' });
  }

  get paused(): boolean { return this.dialog.open; }
  get quality(): QualityPreset { return this.store.prefs.quality; }
  get mapVisible(): boolean { return this.store.prefs.mapVisible; }

  refresh(): void {
    const prefs = this.store.prefs;
    const q = <T extends HTMLElement>(id: string) => this.dialog.querySelector<T>(id)!;
    const setSelect = (id: string, value: string) => { q<HTMLSelectElement>(id).value = value; };
    const setRange = (id: string, value: number) => { q<HTMLInputElement>(id).value = String(value); };
    const setCheck = (id: string, value: boolean) => { q<HTMLInputElement>(id).checked = value; };
    setSelect('#quality', prefs.quality);
    setSelect('#fpsLimit', String(prefs.fpsLimit));
    setRange('#renderScale', Math.round(prefs.renderScale * 100));
    q<HTMLOutputElement>('#renderScaleValue').textContent = `${Math.round(prefs.renderScale * 100)}%`;
    setCheck('#adaptive', prefs.adaptiveResolution);
    setCheck('#shadows', prefs.shadows);
    setCheck('#effects', prefs.effects);
    // Bloom is definitionally off on Balanced (it bypasses the post chain for
    // weaker phones), so its controls are disabled there instead of looking dead.
    q<HTMLInputElement>('#bloom').disabled = ['balanced','economy'].includes(prefs.quality);
    q<HTMLInputElement>('#effects').disabled = ['balanced','economy'].includes(prefs.quality);
    setRange('#bloom', Math.round(prefs.bloomStrength * 100));
    setSelect('#grade', prefs.grade);
    setSelect('#weather', prefs.weatherMode);
    setCheck('#lockTime', prefs.lockTime);
    const hour = prefs.timeOfDay * 24;
    setRange('#timeOfDay', hour);
    q<HTMLOutputElement>('#timeValue').textContent =
      `${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor((hour % 1) * 60)).padStart(2, '0')}`;
    setSelect('#dayLength', String(prefs.dayLength));
    setCheck('#map', prefs.mapVisible);
    setRange('#cameraSensitivity', Math.round(prefs.cameraSensitivity * 100));
    setRange('#movementSensitivity', Math.round(prefs.movementSensitivity * 100));
    setCheck('#invertY', prefs.invertY);
    setRange('#cameraDistance', prefs.cameraDistance);
    setSelect('#handedness', prefs.controlLayout.handedness);
    setRange('#controlScale', Math.round(prefs.controlLayout.scale * 100));
    setRange('#controlOpacity', Math.round(prefs.controlLayout.opacity * 100));
    setRange('#stickShift', prefs.controlLayout.stickShift);
    setRange('#actionsShift', prefs.controlLayout.actionsShift);
    setRange('#volume', Math.round(prefs.volume * 100));
    setRange('#musicVolume', Math.round(prefs.musicVolume * 100));
    setRange('#effectsVolume', Math.round(prefs.effectsVolume * 100));
    setRange('#windVolume', Math.round(prefs.windVolume * 100));
    setCheck('#mute', prefs.muted);
    setCheck('#music', prefs.musicEnabled);

    const profile = this.journey.profile;
    q<HTMLInputElement>('#playerName').value = profile.name;
    setSelect('#character', profile.character);
    q<HTMLInputElement>('#outfit').value = profile.outfit;
    q<HTMLInputElement>('#hair').value = profile.hair;
    setSelect('#accessory', profile.accessory);
    const list = this.journey.availableCapes.join(',');
    if (list !== this.capeList) {
      this.capeList = list;
      this.cape.replaceChildren(...this.journey.availableCapes.map(value => {
        const option = document.createElement('option');
        option.value = value;
        option.textContent = value[0].toUpperCase() + value.slice(1);
        return option;
      }));
    }
    this.cape.value = this.journey.save.progress.cape;

    const progress = this.journey.save.progress;
    q('#levelValue').textContent = String(Math.floor(progress.xp / 300) + 1);
    q('#growthSummary').textContent = `${progress.xp} XP · ${progress.currency} sunshards`;
    const costs = [40, 80, 140];
    const talentButton = (id: string, rank: number, ranksId: string) => {
      const button = q<HTMLButtonElement>(id);
      q(ranksId).textContent = `${'●'.repeat(rank)}${'○'.repeat(3 - rank)}`;
      button.textContent = rank >= 3 ? 'Max' : `Upgrade · ${costs[rank]} shards`;
      button.disabled = rank >= 3 || progress.currency < costs[rank];
    };
    talentButton('#buySwift', progress.talents.swift, '#swiftRank');
    talentButton('#buyWings', progress.talents.wings, '#wingsRank');
    talentButton('#buyDeep', progress.talents.deepLight, '#deepRank');
    q('#materialSummary').textContent =
      `Feathers ${progress.materials.feather} · Blooms ${progress.materials.bloom} · Stones ${progress.materials.stone}`;
    const charm = q<HTMLButtonElement>('#craftCharm');
    charm.textContent = progress.gear.windCharm ? 'Wind Charm equipped' : 'Craft Wind Charm · 3 feathers + 2 blooms';
    charm.disabled = progress.gear.windCharm || progress.materials.feather < 3 || progress.materials.bloom < 2;
    const boots = q<HTMLButtonElement>('#craftBoots');
    boots.textContent = progress.gear.stoneBoots ? 'Stone Boots equipped' : 'Craft Stone Boots · 3 stones';
    boots.disabled = progress.gear.stoneBoots || progress.materials.stone < 3;
    const secondWind = q<HTMLButtonElement>('#buySecondWind');
    secondWind.textContent = progress.gear.secondWind ? 'Second Wind owned' : 'Buy Second Wind · 90 shards';
    secondWind.disabled = progress.gear.secondWind || progress.currency < 90;
  }
}
