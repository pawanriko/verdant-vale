import type { Journey } from '../tasks/journey.ts';
import { CAPES } from '../core/save.ts';

const COMPASS_PX_PER_DEG = 2.4;
const COMPASS_SEGMENT = 360 * COMPASS_PX_PER_DEG;
const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function highlightObjective(text: string): string {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return escaped.replace(/(\d+(?:\.\d+)?\s*(?:m|s|%|✧)?|\bWaypoint\b[^<]*?(?=\s·|$))/g, '<strong class="hud-hl">$1</strong>');
}

/**
 * Premium HUD furniture: traveller portrait card (top-left), rotating compass
 * strip with quest banner (top-centre). The live minimap and touch controls
 * live in their own modules; this class only owns text/chrome it can source
 * from Journey + cape energy + camera yaw.
 */
export class JourneyHud {
  private readonly area = document.createElement('div');
  private readonly objective = document.createElement('div');
  private readonly message = document.createElement('div');
  private readonly count = document.createElement('div');
  private readonly playerName: HTMLElement;
  private readonly level: HTMLElement;
  private readonly energyValue: HTMLElement;
  private readonly compassTrack: HTMLElement;
  private lastObjective = '';
  private readonly portraitParts: Record<string, SVGElement | null>;
  private portraitKey = '';

  constructor() {
    const card = document.querySelector<HTMLElement>('#journey-hud')!;
    this.playerName = document.querySelector<HTMLElement>('#player-name')!;
    this.level = document.querySelector<HTMLElement>('#hud-level')!;
    this.energyValue = document.querySelector<HTMLElement>('#cape-energy-value')!;

    this.area.id = 'area-name';
    this.objective.id = 'objective';
    this.objective.className = 'hud-quest-banner';
    this.message.id = 'journey-message';
    this.message.setAttribute('role', 'status');
    this.count.id = 'light-count';
    document.body.append(this.area, this.objective, this.message, this.count);
    // The static portrait card in index.html now hosts the name/level/energy.
    void card;

    const compass = document.createElement('div');
    compass.id = 'hud-compass';
    compass.setAttribute('aria-hidden', 'true');
    const track = document.createElement('div');
    track.className = 'compass-track';
    const segment = CARDINALS.map(d => `<span>${d}</span>`).join('');
    track.innerHTML = `<div class="compass-segment">${segment}</div><div class="compass-segment">${segment}</div><div class="compass-segment">${segment}</div>`;
    compass.append(track);
    const marker = document.createElement('div');
    marker.className = 'compass-marker';
    compass.append(marker);
    document.body.append(compass);
    this.compassTrack = track;
    const q = (id: string) => document.querySelector<SVGElement>(`#${id}`);
    this.portraitParts = {
      hood: q('hud-hood'), tip: q('hud-tip'), beard: q('hud-beard'), scarf: q('hud-scarf'),
      cape: q('hud-cape'), chest: q('hud-chest'), crown: q('hud-crown'), staff: q('hud-staff'), lantern: q('hud-lantern'),
    };
  }

  /** Portrait mirrors the chosen character, outfit/hair colours, cape and accessory. */
  private syncPortrait(journey: Journey): void {
    const progress = journey.save.progress;
    const profile = journey.profile;
    const key = `${profile.character}|${profile.outfit}|${profile.hair}|${profile.accessory}|${progress.cape}`;
    if (key === this.portraitKey) return;
    this.portraitKey = key;
    const parts = this.portraitParts;
    const capeColor = CAPES[progress.cape];
    const hoodD = profile.character === 'starling'
      ? 'M22 28 Q25 7 34 5 Q40 13 42 28 Q32 20 22 28 Z'
      : profile.character === 'stonekeeper'
        ? 'M16 28 Q18 12 32 11 Q46 12 48 28 Q38 20 32 21 Q26 20 16 28 Z'
        : 'M20 26 Q22 12 32 12 Q42 12 44 26 Q38 19 32 20 Q26 19 20 26 Z';
    parts.hood?.setAttribute('d', hoodD);
    parts.hood?.setAttribute('fill', capeColor);
    parts.tip?.setAttribute('fill', capeColor);
    parts.tip?.style.setProperty('display', profile.character === 'starling' ? 'none' : '');
    parts.cape?.setAttribute('fill', capeColor);
    parts.chest?.setAttribute('fill', profile.outfit);
    parts.beard?.style.setProperty('display', profile.character === 'stonekeeper' ? '' : 'none');
    parts.beard?.setAttribute('fill', profile.hair);
    parts.scarf?.style.setProperty('display', profile.accessory === 'scarf' ? '' : 'none');
    parts.crown?.style.setProperty('display', profile.accessory === 'leaf-crown' ? '' : 'none');
    parts.staff?.style.setProperty('display', profile.accessory === 'staff' ? '' : 'none');
    parts.lantern?.style.setProperty('display', profile.accessory === 'lantern' ? '' : 'none');
  }

  update(journey: Journey, capeEnergy = 1, yaw = 0): void {
    this.playerName.textContent = journey.profile.name;
    this.syncPortrait(journey);
    const progress = journey.save.progress;
    const level = Math.floor(progress.xp / 300) + 1;
    this.level.textContent = `Lv ${level}`;
    const pct = Math.round(Math.max(0, Math.min(1, capeEnergy)) * 100);
    this.energyValue.textContent = `${pct}%`;
    this.area.textContent = journey.area;
    if (journey.objective !== this.lastObjective) {
      this.lastObjective = journey.objective;
      this.objective.innerHTML = highlightObjective(journey.objective);
    }
    this.count.textContent = `✧ ${journey.lightCount} · ${journey.completed}/4 gardens`;
    this.message.textContent = journey.save.available ? journey.message : 'Saving unavailable in this browser. Progress is kept for this visit.';
    this.message.hidden = !this.message.textContent;

    // Bearing from north (-z), clockwise: forward = (-sin yaw, -cos yaw).
    const headingDeg = (((-yaw * 180) / Math.PI) % 360 + 360) % 360;
    const viewport = this.compassTrack.parentElement;
    const centre = viewport ? viewport.clientWidth / 2 : 140;
    // Half a cardinal span (54 px) so label CENTRES sit on the marker.
    const x = centre - COMPASS_SEGMENT - COMPASS_SEGMENT / 16 - headingDeg * COMPASS_PX_PER_DEG;
    this.compassTrack.style.transform = `translateX(${x.toFixed(1)}px)`;
  }
}
