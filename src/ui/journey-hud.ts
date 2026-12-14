import type { Journey } from '../tasks/journey.ts';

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
  }

  update(journey: Journey, capeEnergy = 1, yaw = 0): void {
    this.playerName.textContent = journey.profile.name;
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
