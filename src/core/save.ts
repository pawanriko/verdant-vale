export const CAPES = { fern: '#779e80', amber: '#dca65d', dusk: '#9a8cb6' } as const;
export type Cape = keyof typeof CAPES;
export interface Progress {
  version: 1;
  lights: string[];
  tasks: string[];
  cape: Cape;
}
const KEY = 'verdant-vale-progress-v1';
export const TASK_IDS = ['lantern', 'spirit', 'bell', 'star'] as const;
export function decodeProgress(raw: string | null): Progress {
  const fresh: Progress = { version: 1, lights: [], tasks: [], cape: 'fern' };
  if (!raw) return fresh;
  try {
    const data: unknown = JSON.parse(raw);
    if (!data || typeof data !== 'object' || !('version' in data) || data.version !== 1) return fresh;
    const value = data as Partial<Progress>;
    const tasks = Array.isArray(value.tasks)
      ? TASK_IDS.filter((_, i) => TASK_IDS.slice(0, i + 1).every(key => value.tasks!.includes(key))) : [];
    const lights = Array.isArray(value.lights)
      ? [...new Set(value.lights.filter(id => typeof id === 'string' && /^light-(?:[0-9]|[1-9][0-9])$/.test(id)))].slice(0, 100) : [];
    const cape = value.cape === 'dusk' && tasks.includes('star') ? 'dusk'
      : value.cape === 'amber' && tasks.includes('spirit') ? 'amber' : 'fern';
    return { version: 1, tasks, lights, cape };
  } catch { return fresh; }
}
export class SaveStore {
  readonly progress: Progress;
  available = true;
  constructor() {
    try { this.progress = decodeProgress(localStorage.getItem(KEY)); }
    catch { this.available = false; this.progress = decodeProgress(null); }
  }
  persist(): void {
    try { localStorage.setItem(KEY, JSON.stringify(this.progress)); this.available = true; }
    catch { this.available = false; }
  }
}
