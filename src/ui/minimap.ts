import type { Player } from '../gameplay/player.ts';
import type { Terrain } from '../world/terrain.ts';
import { riverCenterX, riverSurfaceY, RIVER_HALF_WIDTH } from '../world/river-path.ts';

export interface MapMarker {
  x: number;
  z: number;
  label: string;
  color?: string;
  active?: boolean;
  id?: string;
  fastTravel?: boolean;
  waypoint?: boolean;
}

const MINI_SIZE = 192;
const FULL_SIZE = 720;
/** ~12 Hz for the minimap; the full map redraws on every update while open. */
const MINI_INTERVAL = 1 / 12;
const NO_MARKERS: readonly MapMarker[] = [];

/**
 * Live minimap + full-map overlay.
 *
 * Terrain/river (and, for the full map, the 100 m grid) are baked into
 * background canvases once in the constructor. Per-update drawing only
 * blits that background and stamps markers/player, so it allocates
 * nothing beyond the trivial (coordinate strings at ~12 Hz).
 *
 * World -> map: x grows right, z grows DOWN the canvas, so north (-z,
 * the river spring) is up. Facing comes from player.mesh.rotation.y;
 * its forward vector in world xz is (-sin yaw, -cos yaw).
 */
export class Minimap {
  readonly canvas: HTMLCanvasElement = document.createElement('canvas');

  onWaypoint?: (x: number, z: number) => void;
  onFastTravel?: (marker: MapMarker) => void;
  onClearWaypoint?: () => void;

  private readonly background = document.createElement('canvas');
  private readonly fullBackground = document.createElement('canvas');
  private readonly fullCanvas = document.createElement('canvas');
  private readonly overlay = document.createElement('div');
  private readonly panel = document.createElement('div');
  private readonly closeButton = document.createElement('button');
  private readonly clearButton = document.createElement('button');
  private readonly coords = document.createElement('span');

  private readonly miniCtx: CanvasRenderingContext2D;
  private readonly fullCtx: CanvasRenderingContext2D;
  private readonly terrainSize: number;

  private openFull = false;
  private readonly labelRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  private disposed = false;
  private miniTimer = 0;
  private elapsed = 0;
  private lastPlayer: Player | null = null;
  private lastMarkers: readonly MapMarker[] = NO_MARKERS;
  route: {x:number;z:number}[] = [];
  private zoom=1;
  private left=0;
  private top=0;
  private vx=0;
  private vy=0;
  private dragged=false;
  private fingers=new Map<number,PointerEvent>();

  private project(m:number,offset:number){
    return (m/this.terrainSize+.5)*FULL_SIZE*this.zoom+offset;
  }
  private transform(x:number,y:number,scale:number,dx=0,dy=0){
    const next=clamp(this.zoom*scale,1,12);
    const min=FULL_SIZE*(1-next);
    this.left=clamp(x+dx-(x-this.left)*next/this.zoom,min,0);
    this.top=clamp(y+dy-(y-this.top)*next/this.zoom,min,0);
    this.zoom=next;
    if(this.lastPlayer)this.drawFullMap(this.lastPlayer,this.lastMarkers);
  }
  private gestures(){
    const c=this.fullCanvas;
    c.style.touchAction='none';
    c.onwheel=e=>{
      e.preventDefault();
      this.vx=this.vy=0;
      const k=FULL_SIZE/c.getBoundingClientRect().width;
      this.transform(e.offsetX*k,e.offsetY*k,Math.exp(-e.deltaY*.002));
    };
    c.onpointerdown=e=>{
      if(this.fingers.size>=2)return;
      c.setPointerCapture(e.pointerId);
      this.dragged=this.fingers.size>0;
      this.fingers.set(e.pointerId,e);
      this.vx=this.vy=0;
    };
    c.onpointermove=e=>{
      const old=this.fingers.get(e.pointerId);
      if(!old)return;
      const dx=e.clientX-old.clientX,dy=e.clientY-old.clientY;
      if(!this.dragged&&Math.hypot(dx,dy)<5)return;
      this.dragged=true;
      this.fingers.set(e.pointerId,e);
      const other=[...this.fingers.values()].find(p=>p!==e);
      const r=c.getBoundingClientRect(),k=FULL_SIZE/r.width;
      if(other){
        const x=other.clientX-old.clientX,y=other.clientY-old.clientY;
        this.transform((old.clientX+x/2-r.left)*k,(old.clientY+y/2-r.top)*k,
          Math.hypot(x-dx,y-dy)/Math.max(1,Math.hypot(x,y)),dx*k/2,dy*k/2);
      }else{
        const dt=Math.max(12,e.timeStamp-old.timeStamp);
        this.vx=clamp(dx*k/dt,-2,2);this.vy=clamp(dy*k/dt,-2,2);
        this.transform(0,0,1,dx*k,dy*k);
      }
    };
    c.onlostpointercapture=c.onpointercancel=c.onpointerup=e=>{
      if(!this.fingers.delete(e.pointerId))return;
      if(e.type!=='pointerup'||matchMedia('(prefers-reduced-motion: reduce)').matches)this.vx=this.vy=0;
    };
    const tools=document.createElement('div');
    tools.id='map-tools';
    tools.innerHTML='<button aria-label="Zoom out">−</button><button aria-label="Zoom in">+</button><button>Fit</button><span>◆ Story · ◇ Travel<br>Residents in teal · Tap to pin</span>';
    tools.querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{
      this.vx=this.vy=0;
      this.transform(FULL_SIZE/2,FULL_SIZE/2,[.5,2,0][i]);
    });
    this.panel.append(tools);
  }

  private readonly onCanvasClick = (): void => {
    this.setOpen(true);
  };
  private readonly onCloseClick = (): void => {
    this.setOpen(false);
  };
  private readonly onClearClick = (event: MouseEvent): void => {
    (event.currentTarget as HTMLElement).blur();
    this.onClearWaypoint?.();
  };
  private readonly onOverlayClick = (event: MouseEvent): void => {
    if (event.target === this.overlay) this.setOpen(false);
  };
  private readonly onFullCanvasClick = (event: MouseEvent): void => {
    if (!this.openFull || this.disposed || this.dragged) return;
    const rect = this.fullCanvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    // Click offset in displayed pixels -> internal FULL_SIZE pixels -> world.
    const internalX = ((event.clientX - rect.left) / rect.width) * FULL_SIZE;
    const internalY = ((event.clientY - rect.top) / rect.height) * FULL_SIZE;
    const worldX = ((internalX-this.left) / (FULL_SIZE*this.zoom) - 0.5) * this.terrainSize;
    const worldZ = ((internalY-this.top) / (FULL_SIZE*this.zoom) - 0.5) * this.terrainSize;

    let nearest: MapMarker | null = null;
    let nearestDistSq = (13*this.terrainSize/(rect.width*this.zoom))**2;
    for (const marker of this.lastMarkers) {
      if (!marker.fastTravel || !Number.isFinite(marker.x) || !Number.isFinite(marker.z)) continue;
      const dx = marker.x - worldX;
      const dz = marker.z - worldZ;
      const distSq = dx * dx + dz * dz;
      if (distSq <= nearestDistSq) {
        nearest = marker;
        nearestDistSq = distSq;
      }
    }
    if (nearest) {
      this.onFastTravel?.(nearest);
      this.setOpen(false);
      return;
    }
    const wb = this.terrainSize * 0.5 - 10;
    this.onWaypoint?.(clamp(worldX, -wb, wb), clamp(worldZ, -wb, wb));
  };
  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if ((event.key === 'Escape' || event.code === 'Escape') && this.openFull) {
      this.setOpen(false);
    }
  };

  get fullMapOpen(): boolean {
    return this.openFull;
  }

  constructor(terrain: Terrain) {
    this.terrainSize = terrain.size;

    // --- Minimap canvas (192 internal) -----------------------------------
    this.canvas.width = this.canvas.height = MINI_SIZE;
    this.background.width = this.background.height = MINI_SIZE;
    this.canvas.id = 'minimap';
    this.canvas.className = 'minimap-canvas';
    this.canvas.setAttribute('aria-label', 'Minimap: position, facing and active markers. Activate to open the full map.');
    this.canvas.setAttribute('aria-haspopup', 'dialog');
    this.canvas.setAttribute('aria-controls', 'full-map');
    this.canvas.title = 'Open map';
    // Fallbacks until stylesheet rules land; harmless if CSS later wins/loses.
    this.canvas.style.cursor = 'pointer';
    this.canvas.style.pointerEvents = 'auto';
    this.miniCtx = this.canvas.getContext('2d')!;

    // --- Full-map overlay (720 internal canvas) ----------------------------
    this.fullCanvas.width = this.fullCanvas.height = FULL_SIZE;
    this.fullBackground.width = this.fullBackground.height = FULL_SIZE;
    this.fullCanvas.id = 'full-map-canvas';
    this.fullCanvas.className = 'full-map-canvas';
    this.fullCanvas.setAttribute('aria-label', 'Full valley map with grid coordinates, river, markers and your position');
    this.fullCtx = this.fullCanvas.getContext('2d')!;

    const title = document.createElement('span');
    title.id = 'full-map-title';
    title.textContent = 'Verdant Vale — N ↑';
    title.style.fontWeight = '600';
    title.style.letterSpacing = '0.04em';

    this.coords.className = 'full-map-coords';
    this.coords.style.fontFamily = 'ui-monospace, Consolas, monospace';
    this.coords.style.fontSize = '12px';
    this.coords.style.opacity = '0.85';

    this.closeButton.type = 'button';
    this.closeButton.className = 'full-map-close';
    this.closeButton.textContent = 'Close';
    this.closeButton.setAttribute('aria-label', 'Close map');
    this.closeButton.style.cursor = 'pointer';
    this.closeButton.style.padding = '6px 14px';
    this.closeButton.style.borderRadius = '4px';
    this.closeButton.style.border = '1px solid #a0b58d';
    this.closeButton.style.background = '#365646';
    this.closeButton.style.color = '#fff4d4';
    this.clearButton.type = 'button';
    this.clearButton.className = 'full-map-clear';
    this.clearButton.textContent = 'Clear waypoint';
    this.clearButton.setAttribute('aria-label', 'Clear waypoint');
    this.clearButton.style.cursor = 'pointer';
    this.clearButton.style.padding = '6px 14px';
    this.clearButton.style.borderRadius = '4px';
    this.clearButton.style.border = '1px solid #a0b58d';
    this.clearButton.style.background = '#365646';
    this.clearButton.style.color = '#fff4d4';

    const header = document.createElement('div');
    header.className = 'full-map-header';
    header.style.display = 'flex';
    header.style.alignItems = 'center';
    header.style.gap = '14px';
    header.style.marginBottom = '10px';
    header.append(title, this.coords, this.clearButton, this.closeButton);
    // Push the close button to the far end of the header row.
    title.style.marginRight = 'auto';

    this.panel.className = 'full-map-panel';
    this.panel.id = 'full-map-panel';
    this.panel.setAttribute('role', 'dialog');
    this.panel.setAttribute('aria-modal', 'true');
    this.panel.setAttribute('aria-labelledby', 'full-map-title');
    this.panel.style.background = 'rgba(13, 26, 18, 0.97)';
    this.panel.style.border = '1px solid rgba(235, 223, 184, 0.45)';
    this.panel.style.borderRadius = '10px';
    this.panel.style.padding = '14px';
    this.panel.style.color = '#f4ebd3';
    this.panel.style.boxShadow = '0 20px 80px rgba(0, 0, 0, 0.55)';
    this.panel.style.maxWidth = '94vw';
    this.panel.append(header, this.fullCanvas);
    this.gestures();

    this.fullCanvas.style.display = 'block';
    this.fullCanvas.style.width = 'min(720px, 92vw, calc(100dvh - 130px))';
    this.fullCanvas.style.height = 'auto';
    this.fullCanvas.style.borderRadius = '6px';

    this.overlay.id = 'full-map';
    this.overlay.className = 'full-map-overlay';
    this.overlay.style.position = 'fixed';
    this.overlay.style.inset = '0';
    this.overlay.style.zIndex = '46';
    this.overlay.style.placeItems = 'center';
    this.overlay.style.background = 'rgba(6, 12, 8, 0.72)';
    this.overlay.style.overflowY = 'auto';
    this.overlay.style.padding = '16px';
    this.overlay.style.boxSizing = 'border-box';
    this.overlay.append(this.panel);
    this.overlay.hidden = true;
    this.overlay.style.display = 'none';

    // --- Baked backgrounds (terrain + river once; grid on the full map) ----
    this.paintBackground(this.background.getContext('2d')!, terrain, MINI_SIZE, 3, false);
    this.paintBackground(this.fullBackground.getContext('2d')!, terrain, FULL_SIZE, 4, true);
    this.miniCtx.drawImage(this.background, 0, 0);
    this.fullCtx.drawImage(this.fullBackground, 0, 0);

    document.body.append(this.canvas, this.overlay);

    this.canvas.addEventListener('click', this.onCanvasClick);
    this.fullCanvas.addEventListener('click', this.onFullCanvasClick);
    this.closeButton.addEventListener('click', this.onCloseClick);
    this.clearButton.addEventListener('click', this.onClearClick);
    this.overlay.addEventListener('click', this.onOverlayClick);
    window.addEventListener('keydown', this.onKeyDown);
  }

  setOpen(open: boolean): void {
    if (this.disposed) return;
    this.openFull = open;
    this.fingers.clear();
    this.vx=this.vy=0;
    this.overlay.hidden = !open;
    this.overlay.style.display = open ? 'grid' : 'none';
    this.canvas.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      // Free the cursor so Close/Esc are reachable; mirrors Settings.
      document.exitPointerLock?.();
      // Don't leave a blank map waiting for the next frame.
      if (this.lastPlayer) this.drawFullMap(this.lastPlayer, this.lastMarkers);
    }
  }

  toggle(): void {
    this.setOpen(!this.openFull);
  }

  update(dt: number, player: Player, markers: readonly MapMarker[], visible: boolean): void {
    if (this.disposed) return;
    this.lastPlayer = player;
    this.lastMarkers = markers ?? NO_MARKERS;
    if (Number.isFinite(dt) && dt > 0) this.elapsed += dt;

    this.canvas.hidden = !visible;

    const needMini = visible;
    const needFull = this.openFull;
    if (!needMini && !needFull) {
      this.miniTimer = 0; // redraw immediately when shown again
      return;
    }

    if (needMini) {
      this.miniTimer -= dt;
      if (this.miniTimer <= 0) {
        this.miniTimer = MINI_INTERVAL;
        this.drawMinimap(player, this.lastMarkers);
      }
    }
    // Full map redraws on every update while open (spec), regardless of
    // the minimap throttle / visibility flag.
    if (needFull) {
      if(!this.fingers.size&&Math.hypot(this.vx,this.vy)>.01){
        const decay=Math.exp(-dt*9),step=(1-decay)*1000/9;
        this.transform(0,0,1,this.vx*step,this.vy*step);
        this.vx*=decay;this.vy*=decay;
      }else this.drawFullMap(player, this.lastMarkers);
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.openFull = false;
    this.canvas.removeEventListener('click', this.onCanvasClick);
    this.fullCanvas.removeEventListener('click', this.onFullCanvasClick);
    this.closeButton.removeEventListener('click', this.onCloseClick);
    this.clearButton.removeEventListener('click', this.onClearClick);
    this.overlay.removeEventListener('click', this.onOverlayClick);
    window.removeEventListener('keydown', this.onKeyDown);
    this.overlay.remove();
    this.canvas.remove();
  }

  // --- Background painting (constructor only) ------------------------------

  private paintBackground(
    ctx: CanvasRenderingContext2D,
    terrain: Terrain,
    size: number,
    step: number,
    withGrid: boolean,
  ): void {
    const world = this.terrainSize;
    const smooth = (edge0: number, edge1: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
      return t * t * (3 - 2 * t);
    };
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    for (let py = 0; py < size; py += step) {
      const wz = (py / size - 0.5) * world;
      const riverX = riverCenterX(wz);
      const waterY = riverSurfaceY(wz);
      for (let px = 0; px < size; px += step) {
        const wx = (px / size - 0.5) * world;
        const h = terrain.heightAt(wx, wz);
        let hue = 112;
        let sat = 24;
        let light = 24 + Math.max(0, h) * 0.28;
        if (h > 115) { hue = 205; sat = 10; light = Math.max(light, 58); }
        else if (h > 78) { hue = 95; sat = 14; light = 28 + h * 0.2; }
        else if (h < waterY + 2 && Math.abs(wx - riverX) < 60) { hue = 42; sat = 28; light = 42; }

        // Realm colour-coding: desert sand, snow blue-white, floating teal.
        // Centres match realms.ts anchors (±500) on the 2 km map.
        const desert = smooth(210, 95, Math.hypot(wx - 500, wz - 500));
        const snowRealm = smooth(210, 95, Math.hypot(wx + 500, wz + 500));
        const floatingRealm = smooth(170, 70, Math.hypot(wx + 500, wz - 500));
        const forestRealm = smooth(260, 110, Math.hypot(wx - 500, wz + 500));
        const riverKeep = (1 - smooth(18, 52, Math.abs(wx - riverX))) * (1 - smooth(waterY + 0.5, waterY + 4, h));
        if (desert > 0) {
          const t = desert * (1 - riverKeep);
          hue = mix(hue, 38, t); sat = mix(sat, 40, t); light = mix(light, 54 + Math.max(0, h) * 0.14, t);
        }
        if (snowRealm > 0) {
          const t = snowRealm * (1 - riverKeep * 0.55);
          hue = mix(hue, 196, t); sat = mix(sat, 12, t); light = mix(light, 56 + Math.max(0, h) * 0.18, t);
        }
        if (floatingRealm > 0) {
          const t = floatingRealm * 0.7;
          hue = mix(hue, 165, t); sat = mix(sat, 22, t); light = mix(light, 42 + Math.max(0, h) * 0.15, t);
        }
        if (forestRealm > 0) {
          const t = forestRealm * (1 - riverKeep) * 0.7;
          hue = mix(hue, 128, t); sat = mix(sat, 30, t); light = mix(light, 30, t);
        }

        light = Math.min(74, Math.max(16, light));
        ctx.fillStyle = `hsl(${hue.toFixed(0)} ${sat.toFixed(0)}% ${light.toFixed(0)}%)`;
        ctx.fillRect(px, py, step, step);
      }
    }

    // River: outer water then a lighter centreline, same path.
    const riverWidth = (size * RIVER_HALF_WIDTH * 2) / world;
    this.strokeRiver(ctx, size, riverWidth, '#6ea8b8');
    this.strokeRiver(ctx, size, riverWidth * 0.55, '#9fc9c9');

    if (withGrid) this.paintGrid(ctx, size);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(0.5, 0.5, size - 1, size - 1);
  }

  private strokeRiver(ctx: CanvasRenderingContext2D, size: number, width: number, color: string): void {
    const world = this.terrainSize;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let py = 0; py <= size; py += 2) {
      const wz = (py / size - 0.5) * world;
      const px = (riverCenterX(wz) / world + 0.5) * size;
      if (py === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
  }

  /** Grid lines + axis labels every 200 m across the full world extent. */
  private paintGrid(ctx: CanvasRenderingContext2D, size: number): void {
    const world = this.terrainSize;
    const half = world * 0.5;
    ctx.strokeStyle = 'rgba(12, 32, 22, 0.28)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let w = -half; w <= half; w += 200) {
      const p = (w / world + 0.5) * size;
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
    }
    ctx.stroke();

    ctx.font = '11px ui-monospace, Consolas, monospace';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.strokeStyle = 'rgba(10, 25, 18, 0.85)';
    ctx.lineWidth = 3;
    for (let w = -half; w <= half; w += 200) {
      const label = String(Math.round(w));
      const p = (w / world + 0.5) * size;
      const topX = Math.min(Math.max(p, 18), size - 18);
      ctx.textAlign = 'center';
      ctx.strokeText(label, topX, 14);
      ctx.fillText(label, topX, 14);
      const leftY = Math.min(Math.max(p, 12), size - 4);
      ctx.textAlign = 'left';
      ctx.strokeText(label, 5, leftY);
      ctx.fillText(label, 5, leftY);
    }
    ctx.textAlign = 'left';
  }

  // --- Per-update drawing ----------------------------------------------------

  private drawMinimap(player: Player, markers: readonly MapMarker[]): void {
    const ctx = this.miniCtx;
    const size = MINI_SIZE;
    ctx.drawImage(this.background, 0, 0);

    for (const marker of markers) {
      if ((!marker.active && !marker.waypoint) || !Number.isFinite(marker.x) || !Number.isFinite(marker.z)) continue;
      const px = clamp((marker.x / this.terrainSize + 0.5) * size, 6, size - 6);
      const py = clamp((marker.z / this.terrainSize + 0.5) * size, 6, size - 6);
      if (marker.waypoint) {
        this.drawWaypoint(ctx, px, py, 5, marker.color ?? '#ffd166');
      } else {
        this.drawDiamond(ctx, px, py, 5, marker.color ?? '#ffd166');
      }
      if (marker.label) {
        ctx.font = '600 10px system-ui, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = 'rgba(8, 20, 12, 0.85)';
        ctx.lineWidth = 3;
        const rightSide = px > size - 56;
        ctx.textAlign = rightSide ? 'right' : 'left';
        const labelOffset = marker.waypoint ? 11 : 8;
        const lx = rightSide ? px - labelOffset : px + labelOffset;
        ctx.strokeText(marker.label, lx, py + 3);
        ctx.fillText(marker.label, lx, py + 3);
      }
    }
    ctx.textAlign = 'left';

    const pos = player?.position;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
      const px = clamp((pos.x / this.terrainSize + 0.5) * size, 8, size - 8);
      const py = clamp((pos.z / this.terrainSize + 0.5) * size, 8, size - 8);
      this.drawPlayerArrow(ctx, px, py, facingAngle(player), 9, 6);
      drawCoords(ctx, pos.x, pos.z, size);
    }

    this.drawNorth(ctx, size / 2, 14, 1);
  }

  private drawFullMap(player: Player, markers: readonly MapMarker[]): void {
    const ctx = this.fullCtx;
    const size = FULL_SIZE;
    ctx.drawImage(this.fullBackground,this.left,this.top,size*this.zoom,size*this.zoom);
    if(this.route.length>1){
      ctx.save();
      ctx.beginPath();
      for(const p of this.route)ctx.lineTo(this.project(p.x,this.left),this.project(p.z,this.top));
      ctx.strokeStyle='#fff6b7';ctx.shadowColor='#ffc360';ctx.shadowBlur=9;ctx.lineWidth=5;
      ctx.setLineDash([12,5]);ctx.lineDashOffset=-this.elapsed*18;
      ctx.stroke();ctx.restore();
    }
    this.labelRects.length = 0;

    for (const marker of [...markers].sort((a,b)=>Number(!!b.active)-Number(!!a.active))) {
      if (!Number.isFinite(marker.x) || !Number.isFinite(marker.z)) continue;
      const active = marker.active === true;
      const px=this.project(marker.x,this.left),py=this.project(marker.z,this.top);
      if(px<0||py<0||px>size||py>size)continue;
      if(!active&&this.zoom<3&&marker.id?.startsWith('npc-'))continue;
      const pulse = active ? Math.sin(this.elapsed * 2.6) * 1.3 : 0;
      const r = (active ? 13 : 7) + pulse;
      if(marker.fastTravel)this.drawDiamond(ctx,px,py,r+6,'#fffce0');
      if (marker.waypoint) {
        this.drawWaypoint(ctx, px, py, r, marker.color ?? (active ? '#ffd166' : 'rgba(232, 238, 222, 0.9)'));
      } else {
        this.drawDiamond(ctx, px, py, r, marker.color ?? (active ? '#ffd166' : 'rgba(232, 238, 222, 0.9)'));
      }
      const label = marker.label || (marker.waypoint ? 'Waypoint' : '');
      if (label && (this.zoom>=2||active||marker.fastTravel||marker.waypoint||marker.id?.startsWith('site-'))) {
        ctx.font = active ? '600 25px system-ui, sans-serif' : '21px system-ui, sans-serif';
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = 'rgba(8, 20, 12, 0.9)';
        ctx.lineWidth = 3;
        const rightSide = px > size - ctx.measureText(label).width - 28;
        ctx.textAlign = rightSide ? 'right' : 'left';
        const markerR = marker.waypoint ? r + 4 : r;
        const lx = rightSide ? px - markerR - 8 : px + markerR + 8;
        // Stagger labels that would collide (e.g. the clustered centre
        // markers) instead of overprinting them.
        const w = ctx.measureText(label).width;
        const h = 24, start=rightSide?lx-w:lx;
        let ly = NaN;
        for (const offset of [0, 30, -30, 60, -60]) {
          const candidate = py + 4 + offset;
          if(candidate<h||candidate>size-6)continue;
          const collides = this.labelRects.some(rect =>
            start < rect.x + rect.w + 3 && start + w > rect.x - 3 &&
            candidate > rect.y && candidate - h < rect.y + rect.h + 3);
          if (!collides) { ly = candidate; break; }
        }
        if(!Number.isFinite(ly))continue;
        this.labelRects.push({ x:start, y: ly - h, w, h: h + 3 });
        ctx.strokeText(label, lx, ly);
        ctx.fillText(label, lx, ly);
      }
    }
    ctx.textAlign = 'left';

    const pos = player?.position;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
      const px=this.project(pos.x,this.left),py=this.project(pos.z,this.top);
      this.drawPlayerArrow(ctx, px, py, facingAngle(player), 16, 10);
      this.coords.textContent = formatCoords(pos.x, pos.z);
    } else {
      this.coords.textContent = '';
    }

    this.drawNorth(ctx, size - 20, size - 22, 1.4);
  }

  /** Pulsing ring + X for a player-set waypoint (instead of a diamond). */
  private drawWaypoint(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
    const ringR = r + 3 + Math.sin(this.elapsed * 3.2) * 1.5;
    ctx.beginPath();
    ctx.arc(x, y, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(8, 20, 12, 0.9)';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, ringR, 0, Math.PI * 2);
    ctx.strokeStyle = fill;
    ctx.lineWidth = 2;
    ctx.stroke();

    const half = Math.max(2.5, r * 0.65);
    ctx.beginPath();
    ctx.moveTo(x - half, y - half);
    ctx.lineTo(x + half, y + half);
    ctx.moveTo(x + half, y - half);
    ctx.lineTo(x - half, y + half);
    ctx.strokeStyle = 'rgba(8, 20, 12, 0.9)';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x - half, y - half);
    ctx.lineTo(x + half, y + half);
    ctx.moveTo(x + half, y - half);
    ctx.lineTo(x - half, y + half);
    ctx.strokeStyle = fill;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  private drawDiamond(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
    ctx.beginPath();
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y);
    ctx.lineTo(x, y + r);
    ctx.lineTo(x - r, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = 'rgba(8, 20, 12, 0.9)';
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }

  /** Clear white arrow, tip toward facing, dark outline + hub dot for contrast. */
  private drawPlayerArrow(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angle: number,
    len: number,
    halfWidth: number,
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.beginPath();
    ctx.moveTo(0, -len);
    ctx.lineTo(halfWidth, len * 0.75);
    ctx.lineTo(0, len * 0.35);
    ctx.lineTo(-halfWidth, len * 0.75);
    ctx.closePath();
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.strokeStyle = '#10281a';
    ctx.lineWidth = 1.6;
    ctx.lineJoin = 'round';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 1.8, 0, Math.PI * 2);
    ctx.fillStyle = '#10281a';
    ctx.fill();
    ctx.restore();
  }

  private drawNorth(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number): void {
    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = 'rgba(8, 20, 12, 0.9)';
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(cx, cy - 10 * scale);
    ctx.lineTo(cx - 5 * scale, cy - 2 * scale);
    ctx.lineTo(cx + 5 * scale, cy - 2 * scale);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.font = `700 ${Math.round(13 * scale)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.strokeText('N', cx, cy + 14 * scale);
    ctx.fillText('N', cx, cy + 14 * scale);
    ctx.restore();
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Canvas rotation for an arrow drawn pointing up (0, -len):
 * rotated direction is (sin a, -cos a); facing in canvas space is
 * (fx, fz) = (-sin yaw, -cos yaw), so a = atan2(fx, -fz).
 */
function facingAngle(player: Player): number {
  const yaw = player?.mesh?.rotation?.y ?? 0;
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  return Math.atan2(fx, -fz);
}

function formatCoords(x: number, z: number): string {
  return `X ${x.toFixed(0)} · Z ${z.toFixed(0)}`;
}

/** Centred coordinate pill along the bottom of the minimap. */
function drawCoords(ctx: CanvasRenderingContext2D, x: number, z: number, size: number): void {
  ctx.font = '10px ui-monospace, Consolas, monospace';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(8, 20, 12, 0.72)';
  // Lifted off the very bottom so the existing circular #minimap clip keeps it readable.
  ctx.fillRect(size / 2 - 53, size - 36, 106, 16);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(formatCoords(x, z), size / 2, size - 24);
  ctx.textAlign = 'left';
}
