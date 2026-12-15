export const CAPES = { scarlet: '#d72e34', fern: '#779e80', amber: '#dca65d', dusk: '#9a8cb6', comet: '#7fd4c1' } as const;
export type MaterialKind = 'feather' | 'bloom' | 'stone';
export interface Talents { swift: number; wings: number; deepLight: number }
export interface Gear { windCharm: boolean; stoneBoots: boolean; secondWind: boolean }
export type Cape = keyof typeof CAPES;
export type CharacterVariant = 'sprout' | 'wanderer' | 'starling' | 'stonekeeper';
export type Accessory = 'none' | 'leaf-crown' | 'lantern' | 'scarf' | 'staff';
export type RealmId = 'valley' | 'snow' | 'desert' | 'floating';

export interface Profile {
  name: string;
  character: CharacterVariant;
  outfit: string;
  hair: string;
  accessory: Accessory;
}

export interface Progress {
  thread: Thread;
  version: 3;
  /** Monotonic revision incremented on every persist; newest tab wins. */
  rev: number;
  lights: string[];
  tasks: string[];
  cape: Cape;
  profile: Profile;
  realm: RealmId;
  realmsVisited: RealmId[];
  xp: number;
  currency: number;
  materials: Record<MaterialKind, number>;
  talents: Talents;
  gear: Gear;
  shrines: string[];
  notes: string[];
  discoveries: string[];
  sideQuests: string[];
  raceBest: number | null;
  raceRings: string[];
  raceBonuses: number;
  waypoint: { x: number; z: number } | null;
  /** Last playing position (Continue resumes exactly here); null before first play. */
  position: { x: number; y: number; z: number } | null;
  cosmeticsOwned: string[];
  loot: string[];
}

export const WORLDS = ['Verdant Vale', 'Amberfall', 'Umbral Hollow', 'Frostmere Reach', 'Skyhaven Isles'];
export const GATES = ['Ring the Great Tree bell', 'Lead the sunset flock', 'Light the Hollow Heart', 'Wake the aurora', 'Retie the last knot'];
const LOCAL = ['realm','realmsVisited','shrines','notes','discoveries','loot','position','waypoint','lights','tasks','sideQuests','raceBest','raceBonuses','raceRings'] as const;
type LocalState = Pick<Progress, typeof LOCAL[number]>;
export interface Thread {
  world: number;
  knots: number;
  pages: Record<number, LocalState>;
  flags: string[];
  pet: string;
  petName: string;
}
export function blankThread(): Thread {
  return {world:0, knots:0, pages:{}, flags:[], pet:'', petName:''};
}
function localState(p: Progress): LocalState {
  return Object.fromEntries(LOCAL.map(key => [key, p[key]])) as LocalState;
}
function readThread(raw?: Thread): Thread {
  const t = blankThread();
  if (!raw) return t;
  t.knots = nonNegativeInt(raw.knots, WORLDS.length);
  t.world = nonNegativeInt(raw.world, Math.min(t.knots, WORLDS.length - 1));
  t.flags = idList(raw.flags, 500);
  t.pet = idList([raw.pet])[0] ?? '';
  t.petName = typeof raw.petName === 'string' ? raw.petName.replace(/[<>\u0000-\u001f]/g,'').slice(0,16) : '';
  for (let i=0; i<=t.knots && i<WORLDS.length; i++) {
    const page = raw.pages?.[i];
    if (page && i !== t.world) {
      t.pages[i] = localState(decodeProgress(JSON.stringify({...page, version:3, thread:undefined})));
    }
  }
  return t;
}
export function travel(p: Progress, next: number): boolean {
  const t = p.thread;
  if (!Number.isInteger(next) || next < 0 || next >= WORLDS.length || next > t.knots || next === t.world) return false;
  t.pages[t.world] = localState(p);
  if (p.tasks.includes('spirit') && !p.cosmeticsOwned.includes('amber')) p.cosmeticsOwned.push('amber');
  if (p.tasks.includes('star') && !p.cosmeticsOwned.includes('dusk')) p.cosmeticsOwned.push('dusk');
  Object.assign(p, t.pages[next] ?? localState(decodeProgress(null)));
  delete t.pages[next];
  t.world = next;
  return true;
}
export function tieKnot(t: Thread): boolean {
  if (t.world !== t.knots || t.knots >= WORLDS.length || !t.flags.includes(`ready-${t.world}`)) return false;
  t.knots++;
  return true;
}
export function currentSlot(): number {
  if (typeof window==='undefined') return 1;
  try { return [2,3].includes(Number(localStorage.getItem('vale-slot'))) ? Number(localStorage.getItem('vale-slot')) : 1; }
  catch { return 1; }
}
export function slotKey(slot:number):string {
  return 'verdant-vale-progress-v1' + (slot === 1 ? '' : `-slot-${slot}`);
}
const KEY = slotKey(currentSlot());
const BACKUP_KEY = KEY + '-backup';

function isUsableSave(raw: string | null): boolean {
  if (!raw) return false;
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object') return false;
    const version = (data as { version?: unknown }).version;
    return version === 1 || version === 2 || version === 3;
  } catch { return false; }
}
export const TASK_IDS = ['lantern', 'spirit', 'bell', 'star'] as const;
const CHARACTERS: CharacterVariant[] = ['sprout', 'wanderer', 'starling', 'stonekeeper'];
const ACCESSORIES: Accessory[] = ['none', 'leaf-crown', 'lantern', 'scarf', 'staff'];
const REALMS: RealmId[] = ['valley', 'snow', 'desert', 'floating'];
export const PROFILE_PRESETS: Record<CharacterVariant, { outfit: string; hair: string }> = {
  sprout: { outfit: '#6fae5a', hair: '#8a5a33' },
  wanderer: { outfit: '#3f6f66', hair: '#33241b' },
  starling: { outfit: '#3e5c76', hair: '#1f2a44' },
  stonekeeper: { outfit: '#716c5f', hair: '#a39d92' },
};

export function defaultProfile(): Profile {
  return {
    name: 'Aira',
    character: 'wanderer',
    outfit: PROFILE_PRESETS.wanderer.outfit,
    hair: PROFILE_PRESETS.wanderer.hair,
    accessory: 'none',
  };
}

function hex(value: unknown, fallback: string): string {
  return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
}

export function sanitizeProfile(value: unknown): Profile {
  const profile = defaultProfile();
  if (!value || typeof value !== 'object') return profile;
  const data = value as Partial<Profile>;
  const character = CHARACTERS.includes(data.character as CharacterVariant)
    ? data.character as CharacterVariant : profile.character;
  const preset = PROFILE_PRESETS[character];
  const rawName = typeof data.name === 'string'
    ? data.name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16) : '';
  return {
    name: rawName || profile.name,
    character,
    outfit: hex(data.outfit, preset.outfit),
    hair: hex(data.hair, preset.hair),
    accessory: ACCESSORIES.includes(data.accessory as Accessory)
      ? data.accessory as Accessory : profile.accessory,
  };
}

function nonNegativeInt(value: unknown, max = 999999): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(0, Math.floor(value))) : 0;
}
function idList(value: unknown, max = 60): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((id): id is string => typeof id === 'string' && /^[a-z0-9-]+$/.test(id)))].slice(0, max)
    : [];
}

export function decodeProgress(raw: string | null): Progress {
  const fresh: Progress = {
    thread: blankThread(), version: 3, rev: 0, lights: [], tasks: [], cape: 'fern',
    profile: defaultProfile(), realm: 'valley', realmsVisited: ['valley'],
    xp: 0, currency: 0, materials: { feather: 0, bloom: 0, stone: 0 },
    talents: { swift: 0, wings: 0, deepLight: 0 },
    gear: { windCharm: false, stoneBoots: false, secondWind: false },
    shrines: [], notes: [], discoveries: [], sideQuests: [],
    raceBest: null, raceRings: [], raceBonuses: 0, waypoint: null, position: null, cosmeticsOwned: ['fern'], loot: [],
  };
  if (!raw) return fresh;
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object' || !('version' in data)) return fresh;
    const version = (data as { version?: unknown }).version;
    if (version !== 1 && version !== 2 && version !== 3) return fresh;
    const value = data as Partial<Progress>;
    const tasks = Array.isArray(value.tasks)
      ? TASK_IDS.filter((_, i) => TASK_IDS.slice(0, i + 1).every(key => value.tasks!.includes(key))) : [];
    const lights = Array.isArray(value.lights)
      ? [...new Set(value.lights.filter(id => typeof id === 'string' && /^light-(?:[0-9]|[1-9][0-9])$/.test(id)))].slice(0, 100) : [];
    const ownedCosmetics = idList(value.cosmeticsOwned).filter(id => id in CAPES);
    const capeOptions: string[] = ['fern', 'scarlet', ...(tasks.includes('spirit') ? ['amber'] : []),
      ...(tasks.includes('star') ? ['dusk'] : []), ...ownedCosmetics];
    const cape = capeOptions.includes(value.cape as string) ? value.cape as Cape : 'fern';
    const realm = REALMS.includes(value.realm as RealmId) ? value.realm as RealmId : 'valley';
    const visited = Array.isArray(value.realmsVisited)
      ? [...new Set(value.realmsVisited.filter((id): id is RealmId => REALMS.includes(id as RealmId)))]
      : [];
    if (!visited.includes(realm)) visited.push(realm);
    const waypoint = value.waypoint && typeof value.waypoint === 'object' &&
      Number.isFinite(value.waypoint.x) && Number.isFinite(value.waypoint.z)
      ? {
        x: Math.min(990, Math.max(-990, value.waypoint.x)),
        z: Math.min(990, Math.max(-990, value.waypoint.z)),
      } : null;
    const position = value.position && typeof value.position === 'object' &&
      Number.isFinite(value.position.x) && Number.isFinite(value.position.y) && Number.isFinite(value.position.z)
      ? {
        x: Math.min(990, Math.max(-990, value.position.x)),
        y: Math.min(220, Math.max(-100, value.position.y)),
        z: Math.min(990, Math.max(-990, value.position.z)),
      } : null;
    return {
      thread: readThread(value.thread), version: 3, rev: nonNegativeInt(value.rev), tasks, lights, cape,
      profile: sanitizeProfile(value.profile),
      realm, realmsVisited: visited,
      xp: nonNegativeInt(value.xp),
      currency: nonNegativeInt(value.currency),
      materials: {
        feather: nonNegativeInt(value.materials?.feather, 999),
        bloom: nonNegativeInt(value.materials?.bloom, 999),
        stone: nonNegativeInt(value.materials?.stone, 999),
      },
      talents: {
        swift: nonNegativeInt(value.talents?.swift, 3),
        wings: nonNegativeInt(value.talents?.wings, 3),
        deepLight: nonNegativeInt(value.talents?.deepLight, 3),
      },
      gear: {
        windCharm: value.gear?.windCharm === true,
        stoneBoots: value.gear?.stoneBoots === true,
        secondWind: value.gear?.secondWind === true,
      },
      shrines: idList(value.shrines), notes: idList(value.notes),
      discoveries: idList(value.discoveries), sideQuests: idList(value.sideQuests),
      raceBest: typeof value.raceBest === 'number' && Number.isFinite(value.raceBest) && value.raceBest > 0
        ? value.raceBest : null,
      raceRings: idList(value.raceRings),
      raceBonuses: nonNegativeInt(value.raceBonuses, 999),
      waypoint,
      position,
      cosmeticsOwned: [...new Set(['fern', ...ownedCosmetics])],
      loot: idList(value.loot),
    };
  } catch { return fresh; }
}

export class SaveStore {
  readonly progress: Progress;
  available = true;
  /** Re-apply profile/talents/etc. after adopting another tab's newer save. */
  onAdopt?: () => void;
  constructor() {
    let restored: Progress | undefined;
    try {
      const raw = localStorage.getItem(KEY);
      const backup = localStorage.getItem(BACKUP_KEY);
      if (isUsableSave(raw)) restored = decodeProgress(raw);
      else if (backup !== null && isUsableSave(backup)) {
        // Primary is corrupt/missing: recover the backup slot and heal primary.
        restored = decodeProgress(backup);
        try { localStorage.setItem(KEY, backup); } catch { /* keep playing from memory */ }
      }
    } catch { this.available = false; }
    this.progress = restored ?? decodeProgress(null);
    if (!restored) this.progress.cape = 'scarlet';
    // Two-tab guard: adopt a newer revision written by another tab instead of
    // later overwriting it with this tab's stale state.
    (globalThis as { addEventListener?: Window['addEventListener'] }).addEventListener?.(
      'storage',
      (event: StorageEvent) => {
        if (event.key !== KEY || !event.newValue || !isUsableSave(event.newValue)) return;
        const incoming = decodeProgress(event.newValue);
        if (incoming.rev > this.progress.rev) {
          Object.assign(this.progress, incoming);
          this.onAdopt?.();
        }
      },
    );
  }
  persist(): void {
    this.progress.rev++;
    try {
      const current = localStorage.getItem(KEY);
      // Two-tab guard: if storage holds a revision at least as new as ours,
      // another tab won the race — adopt it and abort this write.
      if (current && isUsableSave(current)) {
        const stored = decodeProgress(current);
        if (stored.rev >= this.progress.rev) {
          Object.assign(this.progress, stored);
          this.onAdopt?.();
          return;
        }
        // Rotate the previous good primary into the backup slot first, so one
        // corrupt/torn write can never wipe progress.
        localStorage.setItem(BACKUP_KEY, current);
      }
      localStorage.setItem(KEY, JSON.stringify(this.progress));
      this.available = true;
    } catch { this.available = false; }
  }
}
