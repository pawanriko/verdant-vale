export type QualityPreset = 'economy' | 'balanced' | 'high' | 'ultra';
export type ColorGrade = 'natural' | 'golden' | 'vivid' | 'dusk' | 'mono';
export type WeatherMode = 'auto' | 'clear' | 'cloudy' | 'rain' | 'fog' | 'snow' | 'thunderstorm';
export type FpsLimit = 0 | 60 | 90 | 120 | 144;

export interface TouchLayoutPreferences {
  scale: number;
  opacity: number;
  stickShift: number;
  actionsShift: number;
  handedness: 'right' | 'left';
}

export interface AndroidPreferences {
  quality: QualityPreset;
  fpsLimit: FpsLimit;
  renderScale: number;
  adaptiveResolution: boolean;
  shadows: boolean;
  effects: boolean;
  bloomStrength: number;
  grade: ColorGrade;
  weatherMode: WeatherMode;
  lockTime: boolean;
  timeOfDay: number;
  dayLength: number;
  mapVisible: boolean;
  cameraSensitivity: number;
  movementSensitivity: number;
  invertY: boolean;
  cameraDistance: number;
  volume: number;
  musicVolume: number;
  effectsVolume: number;
  windVolume: number;
  muted: boolean;
  musicEnabled: boolean;
  controlLayout: TouchLayoutPreferences;
}

const KEY = 'verdant-vale-android-settings-v1';
const LEGACY_KEY = 'verdant-vale-settings';

export function defaultPreferences(): AndroidPreferences {
  const coarse = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
  return {
    quality: coarse ? (navigator.hardwareConcurrency <= 4 ? 'economy' : 'balanced') : 'high',
    fpsLimit: coarse ? 120 : 0,
    renderScale: coarse ? 0.85 : 1,
    adaptiveResolution: true,
    shadows: true,
    effects: true,
    bloomStrength: 0.45,
    grade: 'natural',
    weatherMode: 'auto',
    lockTime: false,
    timeOfDay: 0.36,
    dayLength: 600,
    mapVisible: true,
    cameraSensitivity: 1,
    movementSensitivity: 1,
    invertY: false,
    cameraDistance: 6.4,
    volume: 0.55,
    musicVolume: 0.3,
    effectsVolume: 0.4,
    windVolume: 1,
    muted: false,
    musicEnabled: true,
    controlLayout: { scale: 1, opacity: 1, stickShift: 0, actionsShift: 0, handedness: 'right' },
  };
}

function number(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value)) : fallback;
}
function boolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}
function oneOf<T extends string>(value: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(value as T) ? value as T : fallback;
}

export function decodePreferences(raw: string | null): AndroidPreferences {
  const prefs = defaultPreferences();
  if (!raw) return prefs;
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return prefs; }
  if (!data || typeof data !== 'object') return prefs;
  const value = data as Record<string, unknown>;
  const legacyQuality = value.quality === 'low' ? 'balanced' : value.quality === 'high' ? 'high' : value.quality;
  prefs.quality = oneOf(legacyQuality, ['economy','balanced', 'high', 'ultra'], prefs.quality);
  const fps = value.fpsLimit;
  prefs.fpsLimit = fps === 60 || fps === 90 || fps === 120 || fps === 144 || fps === 0 ? fps : prefs.fpsLimit;
  prefs.renderScale = number(value.renderScale, 0.6, 1.25, prefs.renderScale);
  prefs.adaptiveResolution = boolean(value.adaptiveResolution, prefs.adaptiveResolution);
  prefs.shadows = boolean(value.shadows, prefs.shadows);
  prefs.effects = boolean(value.effects, prefs.effects);
  prefs.bloomStrength = number(value.bloomStrength, 0, 0.9, prefs.bloomStrength);
  prefs.grade = oneOf(value.grade, ['natural', 'golden', 'vivid', 'dusk', 'mono'], prefs.grade);
  prefs.weatherMode = oneOf(value.weatherMode, ['auto', 'clear', 'cloudy', 'rain', 'fog', 'snow', 'thunderstorm'], prefs.weatherMode);
  prefs.lockTime = boolean(value.lockTime, prefs.lockTime);
  prefs.timeOfDay = number(value.timeOfDay, 0, 0.999, prefs.timeOfDay);
  prefs.dayLength = value.dayLength === 300 || value.dayLength === 600 || value.dayLength === 1200
    ? value.dayLength : prefs.dayLength;
  prefs.mapVisible = boolean(value.mapVisible ?? value.map, prefs.mapVisible);
  prefs.cameraSensitivity = number(value.cameraSensitivity, 0.4, 2, prefs.cameraSensitivity);
  prefs.movementSensitivity = number(value.movementSensitivity, 0.5, 1.5, prefs.movementSensitivity);
  prefs.invertY = boolean(value.invertY, prefs.invertY);
  prefs.cameraDistance = number(value.cameraDistance, 4.5, 9.5, prefs.cameraDistance);
  prefs.volume = number(value.volume, 0, 1, prefs.volume);
  prefs.musicVolume = number(value.musicVolume, 0, 1, prefs.musicVolume);
  prefs.effectsVolume = number(value.effectsVolume, 0, 1, prefs.effectsVolume);
  prefs.windVolume = number(value.windVolume, 0, 1.5, prefs.windVolume);
  prefs.muted = boolean(value.muted, prefs.muted);
  prefs.musicEnabled = boolean(value.musicEnabled ?? value.music, prefs.musicEnabled);
  const layout = value.controlLayout && typeof value.controlLayout === 'object'
    ? value.controlLayout as Record<string, unknown> : {};
  prefs.controlLayout = {
    scale: number(layout.scale, 0.8, 1.3, prefs.controlLayout.scale),
    opacity: number(layout.opacity, 0.55, 1, prefs.controlLayout.opacity),
    stickShift: number(layout.stickShift, -40, 90, prefs.controlLayout.stickShift),
    actionsShift: number(layout.actionsShift, -40, 90, prefs.controlLayout.actionsShift),
    handedness: oneOf(layout.handedness, ['right', 'left'], prefs.controlLayout.handedness),
  };
  return prefs;
}

export class PreferenceStore {
  readonly prefs: AndroidPreferences;
  available = true;
  constructor() {
    let raw: string | null = null;
    try {
      raw = localStorage.getItem(KEY) ?? localStorage.getItem(LEGACY_KEY);
    } catch { this.available = false; }
    this.prefs = decodePreferences(raw);
  }
  persist(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.prefs)); this.available = true; }
    catch { this.available = false; }
  }
}
