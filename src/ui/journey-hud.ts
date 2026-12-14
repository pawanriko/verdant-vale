import type { Journey } from '../tasks/journey.ts';
export class JourneyHud {
  private readonly area = document.createElement('div');
  private readonly objective = document.createElement('div');
  private readonly message = document.createElement('div');
  private readonly count = document.createElement('div');
  private readonly playerName = document.createElement('div');
  constructor() {
    this.area.id = 'area-name';
    this.objective.id = 'objective';
    this.message.id = 'journey-message';
    this.message.setAttribute('role', 'status');
    this.count.id = 'light-count';
    this.playerName.id = 'player-name';
    document.body.append(this.area, this.objective, this.message, this.count, this.playerName);
  }
  update(journey: Journey): void {
    this.playerName.textContent = journey.profile.name;
    this.area.textContent = journey.area;
    this.objective.textContent = journey.objective;
    this.count.textContent = `✧ ${journey.lightCount} · ${journey.completed}/4 gardens`;
    this.message.textContent = journey.save.available ? journey.message : 'Saving unavailable in this browser. Progress is kept for this visit.';
    this.message.hidden = !this.message.textContent;
  }
}
