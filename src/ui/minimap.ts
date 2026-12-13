import type { Player } from '../gameplay/player.ts';
import type { Terrain } from '../world/terrain.ts';
import type { Journey } from '../tasks/journey.ts';
import { riverCenterX } from '../world/river-path.ts';
export class Minimap {
  readonly canvas = document.createElement('canvas');
  private readonly background = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private timer = 0;
  private readonly size: number;
  constructor(terrain: Terrain) {
    this.size = terrain.size;
    this.canvas.width = this.canvas.height = 160;
    this.background.width = this.background.height = 160;
    this.canvas.id = 'minimap';
    this.canvas.setAttribute('aria-label', 'Valley map: your position and the four wind gardens');
    this.ctx = this.canvas.getContext('2d')!;
    const ctx = this.background.getContext('2d')!;
    for (let z = 0; z < 160; z += 2) for (let x = 0; x < 160; x += 2) {
      const h = terrain.heightAt((x / 160 - .5) * this.size, (z / 160 - .5) * this.size);
      ctx.fillStyle = `hsl(115 16% ${25 + Math.max(0, h) * .16}%)`;
      ctx.fillRect(x, z, 2, 2);
    }
    ctx.strokeStyle = '#8ab8b3'; ctx.lineWidth = 5; ctx.beginPath();
    for (let z = 0; z <= 160; z++) {
      const x = (riverCenterX((z / 160 - .5) * this.size) / this.size + .5) * 160;
      if (z === 0) ctx.moveTo(x, z); else ctx.lineTo(x, z);
    }
    ctx.stroke();
    document.body.append(this.canvas);
  }
  update(dt: number, player: Player, journey: Journey, visible: boolean): void {
    this.canvas.hidden = !visible;
    this.timer -= dt;
    if (!visible || this.timer > 0) return;
    this.timer = .15;
    const ctx = this.ctx;
    ctx.drawImage(this.background, 0, 0);
    for (const marker of journey.landmarks) {
      ctx.fillStyle = journey.save.progress.tasks.includes(marker.id) ? '#fff1bb' : '#b7bea8';
      ctx.fillRect((marker.position.x / this.size + .5) * 160 - 2, (marker.position.z / this.size + .5) * 160 - 2, 4, 4);
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc((player.position.x / this.size + .5) * 160, (player.position.z / this.size + .5) * 160, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = '10px sans-serif'; ctx.fillText('N', 76, 12);
  }
}
