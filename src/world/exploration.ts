import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Terrain } from './terrain.ts';
import { riverCenterX, riverSurfaceY } from './river-path.ts';
import type { CollectBursts } from '../vfx/collect-burst.ts';
import RAPIER from '@dimforge/rapier3d-compat';

export type MaterialKind = 'feather' | 'bloom' | 'stone';

export interface ExplorationHooks {
  onToast(text: string): void;
  onShrine(id: string): void;
  onNote(id: string): void;
  onLoot(id: string, material: MaterialKind): void;
  onDiscover(id: string): void;
  onVendor(): void;
  onForge(): void;
}

export interface ExplorationPOI {
  id: string;
  position: THREE.Vector3;
}

interface ShrineState {
  id: string;
  crystal: THREE.Mesh;
  beam: THREE.Mesh;
  crystalMaterial: THREE.MeshStandardMaterial;
  beamMaterial: THREE.MeshBasicMaterial;
  baseY: number;
  phase: number;
  lit: boolean;
}

interface NoteState {
  id: string;
  position: THREE.Vector3;
  line: string;
}

interface LootState {
  id: string;
  material: MaterialKind;
  mesh: THREE.Mesh;
  collected: boolean;
  baseY: number;
  phase: number;
}

interface NpcState {
  mesh: THREE.Mesh;
  position: THREE.Vector3;
  baseY: number;
  homeYaw: number;
  phase: number;
  role: 'vendor' | 'villager';
  lastGreet: number;
  greetLines: readonly string[];
  greetIndex: number;
  arm?: THREE.Mesh;
}

interface SpotOptions {
  radius?: number;
  minRiverDist?: number;
  maxSlope?: number;
  minSlope?: number;
  maxHeight?: number;
  minAboveRiver?: number;
  avoid?: readonly THREE.Vector3[];
  avoidDist?: number;
  attempts?: number;
}

const LORE_LINES: readonly string[] = [
  'The vale remembers every footstep that crosses its grass.',
  'When the river sings at dawn, the old shrines answer with light.',
  'Hands older than any road built these halls from river stone.',
  'Travel light and tread soft — the valley provides for the patient.',
];

const SHRINE_COLORS: readonly string[] = ['#62d9c5', '#ffd166', '#8ecbff', '#ff9d7a', '#c3a6ff'];
const LOOT_KINDS: readonly MaterialKind[] = [
  'feather', 'bloom', 'stone', 'feather', 'stone',
  'bloom', 'feather', 'bloom', 'stone', 'feather',
];
const RING_HEIGHTS: readonly number[] = [8, 11, 7, 12, 9, 10];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampNum(value: number, lo: number, hi: number): number {
  return value < lo ? lo : value > hi ? hi : value;
}

/** Bake a solid vertex colour into a geometry and make it merge-compatible. */
function colorize(geometry: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const geo = geometry.index ? geometry.toNonIndexed() : geometry;
  geo.deleteAttribute('uv');
  const count = geo.getAttribute('position').count;
  const color = new THREE.Color(hex);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function makeTexture(
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.Texture {
  if (typeof document === 'undefined') {
    const fallback = new THREE.DataTexture(new Uint8Array([232, 211, 168, 255]), 1, 1);
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.needsUpdate = true;
    return fallback;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    const fallback = new THREE.DataTexture(new Uint8Array([232, 211, 168, 255]), 1, 1);
    fallback.colorSpace = THREE.SRGBColorSpace;
    fallback.needsUpdate = true;
    return fallback;
  }
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function parchmentTexture(): THREE.Texture {
  return makeTexture(128, 176, (ctx, w, h) => {
    const rng = mulberry32(1234);
    ctx.fillStyle = '#e7d3a1';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(150,110,60,0.18)';
    for (let i = 0; i < 40; i++) {
      ctx.fillRect(rng() * w, rng() * h, 2 + rng() * 8, 1 + rng() * 3);
    }
    ctx.strokeStyle = '#8a6a42';
    ctx.lineWidth = 4;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.strokeStyle = 'rgba(107,74,47,0.85)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let row = 0; row < 9; row++) {
      const y = 28 + row * 15;
      const end = 96 + rng() * 14;
      ctx.beginPath();
      ctx.moveTo(14, y);
      for (let x = 18; x < end; x += 7) {
        ctx.lineTo(x, y + (rng() - 0.5) * 3);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = '#a34a34';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(96, 152, 9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(96, 152, 4, 0, Math.PI * 2);
    ctx.stroke();
  });
}

function muralTexture(kind: number): THREE.Texture {
  return makeTexture(256, 256, (ctx, w, h) => {
    const rng = mulberry32(900 + kind * 137);
    ctx.fillStyle = '#877a66';
    ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) {
      ctx.fillStyle = rng() < 0.5 ? 'rgba(60,50,38,0.13)' : 'rgba(210,198,170,0.13)';
      ctx.fillRect(rng() * w, rng() * h, 2 + rng() * 4, 1 + rng() * 3);
    }
    ctx.strokeStyle = '#453322';
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#3d2c1c';
    if (kind === 0) {
      // Concentric circles with sun rays.
      ctx.lineWidth = 7;
      for (const r of [16, 32, 50]) {
        ctx.beginPath();
        ctx.arc(128, 122, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.strokeStyle = '#b5533c';
      ctx.lineWidth = 5;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(128 + Math.cos(a) * 60, 122 + Math.sin(a) * 60);
        ctx.lineTo(128 + Math.cos(a) * 80, 122 + Math.sin(a) * 80);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(38, 212);
      ctx.bezierCurveTo(88, 196, 168, 228, 218, 212);
      ctx.stroke();
    } else if (kind === 1) {
      // Waves under a small sun.
      ctx.lineWidth = 6;
      for (let row = 0; row < 4; row++) {
        const baseY = 92 + row * 38;
        ctx.beginPath();
        for (let x = 28; x <= 228; x += 8) {
          const y = baseY + Math.sin(x * 0.09 + row * 1.3) * 10;
          if (x === 28) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.strokeStyle = '#b5533c';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(196, 52, 14, 0, Math.PI * 2);
      ctx.stroke();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(196 + Math.cos(a) * 20, 52 + Math.sin(a) * 20);
        ctx.lineTo(196 + Math.cos(a) * 29, 52 + Math.sin(a) * 29);
        ctx.stroke();
      }
    } else {
      // Sun over a horizon wave.
      ctx.fillStyle = '#c88a3a';
      ctx.beginPath();
      ctx.arc(128, 104, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#3d2c1c';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.arc(128, 104, 34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = '#b5533c';
      ctx.lineWidth = 5;
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(128 + Math.cos(a) * 44, 104 + Math.sin(a) * 44);
        ctx.lineTo(128 + Math.cos(a) * 66, 104 + Math.sin(a) * 66);
        ctx.stroke();
      }
      ctx.strokeStyle = '#3d2c1c';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(30, 188);
      for (let x = 30; x <= 226; x += 8) {
        ctx.lineTo(x, 188 + Math.sin(x * 0.08) * 9);
      }
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(52, 216);
      for (let x = 52; x <= 204; x += 8) {
        ctx.lineTo(x, 216 + Math.sin(x * 0.08 + 2) * 7);
      }
      ctx.stroke();
    }
  });
}

/**
 * Exploration layer: shrines, lore notes, ruins, murals, a hidden cave,
 * loot, a village with NPCs, and a rowing boat on the river.
 *
 * Every static stone/wood structure is baked into ONE merged vertex-coloured
 * mesh. Animated or emissive pieces (crystals, beams, loot, NPCs, boat,
 * smoke) stay as a small number of extra meshes (~26 draw calls in total).
 */
export class Exploration {
  readonly group = new THREE.Group();
  readonly shrines: ExplorationPOI[] = [];
  readonly notes: ExplorationPOI[] = [];
  readonly loot: ExplorationPOI[] = [];
  readonly raceRings: THREE.Vector3[] = [];
  /** Outer-region landmarks on the 2 km map (giant tree, castle spires, …). */
  readonly landmarkPositions: THREE.Vector3[] = [];
  readonly landmarkIds: string[] = [];
  /** Mid-route POIs (rest spots, route ruins, lakes) between districts. */
  readonly routePositions: THREE.Vector3[] = [];
  readonly routeIds: string[] = [];
  private readonly routeLakes: THREE.Vector3[] = [];
  private readonly landmarkToasts: string[] = [];
  readonly villagePosition = new THREE.Vector3();
  readonly cavePosition = new THREE.Vector3();

  private readonly terrain: Terrain;
  private readonly hooks: ExplorationHooks;
  private readonly discoveries = new Set<string>();
  private readonly shrineStates: ShrineState[] = [];
  private readonly noteStates: NoteState[] = [];
  private readonly lootStates: LootState[] = [];
  private readonly npcStates: NpcState[] = [];
  private readonly ruinPositions: THREE.Vector3[] = [];
  private readonly ruinIds: string[] = [];
  private readonly muralPositions: THREE.Vector3[] = [];
  private readonly muralIds: string[] = [];
  private readonly spawnPosition = new THREE.Vector3();
  private readonly forgePosition = new THREE.Vector3();
  private readonly staticMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.04,
  });
  private readonly npcMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.9,
    metalness: 0,
  });
  private readonly smokeTime = { value: 0 };
  private readonly smokeLight = { value: new THREE.Color(1, 1, 1) };
  private readonly collectedLootIds: Set<string>;
  private readonly bursts?: CollectBursts;
  private readonly physics?: { world: RAPIER.World; body: RAPIER.RigidBody };
  private readonly colliders: RAPIER.Collider[] = [];

  private caveOutYaw = 0;
  private isBoating = false;
  private boatZ = 0;
  private boatYaw = 0;
  private dockSide = 1;
  private readonly boatPosition = new THREE.Vector3();
  private readonly boatGroup = new THREE.Group();
  private readonly seatPosition = new THREE.Vector3();

  get boating(): boolean {
    return this.isBoating;
  }

  constructor(
    scene: THREE.Scene,
    terrain: Terrain,
    hooks: ExplorationHooks,
    initial: { litShrines: ReadonlySet<string>; discoveries: ReadonlySet<string>; collectedLoot: ReadonlySet<string> },
    bursts?: CollectBursts,
    physics?: { world: RAPIER.World; body: RAPIER.RigidBody },
  ) {
    this.terrain = terrain;
    this.hooks = hooks;
    this.bursts = bursts;
    this.physics = physics;
    this.collectedLootIds = new Set(initial.collectedLoot);
    for (const id of initial.discoveries) this.discoveries.add(id);
    if (initial.discoveries.has('mural')) {
      this.discoveries.add('mural-0');
      this.discoveries.add('mural-1');
      this.discoveries.add('mural-2');
    }

    this.group.name = 'exploration';
    const rng = mulberry32(71337);
    const spawn = terrain.findSpawn();
    this.spawnPosition.copy(spawn);

    // ---- Plan every POI position from the terrain before building meshes.
    const reserved: THREE.Vector3[] = [spawn.clone()];

    // Village: a flat, dry clearing on the spawn side of the river.
    const side = spawn.x >= riverCenterX(spawn.z) ? 1 : -1;
    const villageFound = this.findSpot(spawn.x + side * 26, spawn.z + 14, {
      radius: 18, minRiverDist: 40, maxSlope: 1.15, avoid: reserved, avoidDist: 19, attempts: 140,
    });
    this.villagePosition.copy(villageFound);
    reserved.push(villageFound);

    // Cave: prefer a genuine slope so the rocks read as a hillside mouth.
    const caveFound = this.findSpot(
      spawn.x + Math.cos(2.25) * 150,
      spawn.z + Math.sin(2.25) * 150,
      {
        radius: 65, minRiverDist: 36, minSlope: 1.3, maxSlope: 7, maxHeight: 95,
        avoid: reserved, avoidDist: 34, attempts: 170,
      },
    );
    this.cavePosition.copy(caveFound);
    this.caveOutYaw = Math.atan2(spawn.x - caveFound.x, spawn.z - caveFound.z);
    reserved.push(caveFound);

    // Shrines spread around the valley at increasing radii.
    const shrineAnchors = [
      { angle: 0.5, dist: 85 }, { angle: 1.7, dist: 140 }, { angle: 2.9, dist: 110 },
      { angle: 4.2, dist: 180 }, { angle: 5.5, dist: 95 },
    ];
    for (let i = 0; i < shrineAnchors.length; i++) {
      const a = shrineAnchors[i];
      const found = this.findSpot(
        spawn.x + Math.cos(a.angle) * a.dist,
        spawn.z + Math.sin(a.angle) * a.dist,
        { radius: 32, minRiverDist: 34, maxSlope: 2.4, avoid: reserved, avoidDist: 36, attempts: 120 },
      );
      this.shrines.push({ id: `shrine-${i}`, position: found });
      reserved.push(found);
    }

    // Outer-region shrines (appended ids shrine-5..8; existing ids unchanged
    // so saves stay valid). One in each far district of the 2 km map.
    const outerShrineAnchors = [
      { x: 620, z: -620 },   // NE forest district
      { x: -620, z: -620 },  // NW snow district
      { x: 620, z: 620 },    // SE desert district
      { x: -620, z: 620 },   // SW sky approach
    ];
    for (let i = 0; i < outerShrineAnchors.length; i++) {
      const a = outerShrineAnchors[i];
      const found = this.findSpot(a.x, a.z, {
        radius: 70, minRiverDist: 34, maxSlope: 2.6, avoid: reserved, avoidDist: 36, attempts: 160,
      });
      this.shrines.push({ id: `shrine-${5 + i}`, position: found });
      reserved.push(found);
    }

    // Far-visible landmarks anchoring each outer district.
    const landmarkAnchors = [
      { id: 'giant-tree', x: 545, z: -545, toast: 'The Great Tree of the NE forest.' },
      { id: 'castle-spires', x: -555, z: -555, toast: 'Castle spires above Frostmere.' },
      { id: 'broken-obelisks', x: 555, z: 555, toast: 'Broken obelisks in the dunes.' },
      { id: 'sky-crystals', x: -555, z: 555, toast: 'Sky crystals humming in the SW.' },
    ];
    for (const lm of landmarkAnchors) {
      const found = this.findSpot(lm.x, lm.z, {
        radius: 55, minRiverDist: 34, maxSlope: 3.2, avoid: reserved, avoidDist: 30, attempts: 150,
      });
      this.landmarkPositions.push(found);
      this.landmarkIds.push(lm.id);
      this.landmarkToasts.push(lm.toast);
      reserved.push(found);
    }

    // Mid-route POIs along each spawn→district trail (the recharge routes):
    // rest spots, waymarker ruins and still lakes fill the long walks/flights
    // between the centre and the quadrant districts.
    const routeAnchors = [
      { x: -500, z: -500 }, { x: 500, z: 500 }, { x: -500, z: 500 }, { x: 500, z: -500 },
    ];
    let restIndex = 0;
    for (let ri = 0; ri < routeAnchors.length; ri++) {
      const anchor = routeAnchors[ri];
      const dx = anchor.x - spawn.x;
      const dz = anchor.z - spawn.z;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len, uz = dz / len;
      const px = -uz, pz = ux;
      const at = (t: number, off: number) => ({
        x: spawn.x + dx * t + px * off,
        z: spawn.z + dz * t + pz * off,
      });
      const flip = ri % 2 === 0 ? 1 : -1;
      for (const [t, off] of [[0.35, 28 * flip], [0.72, -26 * flip]] as const) {
        const c = at(t, off);
        const found = this.findSpot(c.x, c.z, {
          radius: 50, minRiverDist: 36, maxSlope: 2.4, avoid: reserved, avoidDist: 30, attempts: 150,
        });
        this.routePositions.push(found);
        this.routeIds.push(`rest-${restIndex++}`);
        reserved.push(found);
      }
      {
        const c = at(0.55, -32 * flip);
        const found = this.findSpot(c.x, c.z, {
          radius: 50, minRiverDist: 36, maxSlope: 3.0, avoid: reserved, avoidDist: 32, attempts: 150,
        });
        this.routePositions.push(found);
        this.routeIds.push(`route-ruin-${ri}`);
        reserved.push(found);
      }
      {
        const c = at(0.48, 48 * flip);
        const found = this.findSpot(c.x, c.z, {
          radius: 45, minRiverDist: 30, maxSlope: 2.2, avoid: reserved, avoidDist: 30, attempts: 130,
        });
        this.routePositions.push(found);
        this.routeIds.push(`route-lake-${ri}`);
        this.routeLakes.push(found);
        reserved.push(found);
      }
    }

    // Lore notes closer in, along likely walking lines.
    const noteAnchors = [
      { angle: 1.1, dist: 55 }, { angle: 2.4, dist: 120 }, { angle: 3.8, dist: 70 }, { angle: 5.1, dist: 150 },
    ];
    for (let i = 0; i < noteAnchors.length; i++) {
      const a = noteAnchors[i];
      const found = this.findSpot(
        spawn.x + Math.cos(a.angle) * a.dist,
        spawn.z + Math.sin(a.angle) * a.dist,
        { radius: 28, minRiverDist: 34, maxSlope: 2.0, avoid: reserved, avoidDist: 26, attempts: 110 },
      );
      this.notes.push({ id: `note-${i}`, position: found });
      reserved.push(found);
    }

    // Ruin clusters further out.
    const ruinAnchors = [
      { angle: 0.9, dist: 190 }, { angle: 3.1, dist: 230 }, { angle: 4.8, dist: 165 },
    ];
    for (let i = 0; i < ruinAnchors.length; i++) {
      const a = ruinAnchors[i];
      const found = this.findSpot(
        spawn.x + Math.cos(a.angle) * a.dist,
        spawn.z + Math.sin(a.angle) * a.dist,
        { radius: 36, minRiverDist: 34, maxSlope: 3.0, avoid: reserved, avoidDist: 38, attempts: 130 },
      );
      this.ruinPositions.push(found);
      this.ruinIds.push(`ruins-${i}`);
      reserved.push(found);
    }

    // One mural slab near each ruin, a few metres toward the spawn approach.
    for (let i = 0; i < this.ruinPositions.length; i++) {
      const ruin = this.ruinPositions[i];
      const dx = spawn.x - ruin.x;
      const dz = spawn.z - ruin.z;
      const len = Math.hypot(dx, dz) || 1;
      const avoidFiltered = reserved.filter((p) => p !== ruin);
      const found = this.findSpot(ruin.x + (dx / len) * 8, ruin.z + (dz / len) * 8, {
        radius: 7, minRiverDist: 32, maxSlope: 2.4, avoid: avoidFiltered, avoidDist: 15, attempts: 80,
      });
      this.muralPositions.push(found);
      this.muralIds.push(`mural-${i}`);
      reserved.push(found);
    }

    // Race rings: six aerial points looping up and down the valley.
    for (let i = 0; i < 6; i++) {
      const z = -220 + i * 88;
      const ringSide = i % 2 === 0 ? -1 : 1;
      const x = clampNum(riverCenterX(z) + ringSide * (62 + (i % 3) * 10), -430, 430);
      this.raceRings.push(new THREE.Vector3(x, terrain.heightAt(x, z) + RING_HEIGHTS[i], z));
    }

    // Boat moored on the river just south of the spawn.
    this.boatZ = clampNum(spawn.z + 30, -940, 940);
    const boatX = riverCenterX(this.boatZ);
    this.boatPosition.set(boatX, riverSurfaceY(this.boatZ) + 0.35, this.boatZ);
    this.boatYaw = Math.atan2(
      (riverCenterX(this.boatZ + 2) - riverCenterX(this.boatZ - 2)) * 0.25, 1,
    );
    this.dockSide = spawn.x >= riverCenterX(this.boatZ) ? 1 : -1;

    // Loot: one inside the cave, the rest tucked near other landmarks.
    const lootReserved: THREE.Vector3[] = [];
    const caveInX = caveFound.x - Math.sin(this.caveOutYaw) * 1.7;
    const caveInZ = caveFound.z - Math.cos(this.caveOutYaw) * 1.7;
    const caveLoot = new THREE.Vector3(caveInX, terrain.heightAt(caveInX, caveInZ), caveInZ);
    this.loot.push({ id: 'loot-0', position: caveLoot });
    lootReserved.push(caveLoot);

    const lootAnchors: THREE.Vector3[] = [
      this.shrines[0].position, this.ruinPositions[0], this.villagePosition,
      this.notes[0].position, this.shrines[2].position, this.muralPositions[1],
      this.ruinPositions[2], this.shrines[4].position, this.notes[2].position,
    ];
    const lootOffsets = [
      { x: 6, z: 4 }, { x: -8, z: 6 }, { x: 12, z: -5 }, { x: 5, z: -4 }, { x: -6, z: 5 },
      { x: 5, z: 3 }, { x: 8, z: -6 }, { x: -5, z: -5 }, { x: 4, z: 5 },
    ];
    for (let i = 0; i < lootAnchors.length; i++) {
      const anchor = lootAnchors[i];
      const off = lootOffsets[i];
      const found = this.findSpot(anchor.x + off.x, anchor.z + off.z, {
        radius: 7, minRiverDist: 30, maxSlope: 3.5, avoid: lootReserved, avoidDist: 11, attempts: 70,
      });
      this.loot.push({ id: `loot-${i + 1}`, position: found });
      lootReserved.push(found);
    }

    // Outer loot tucked by the new shrines (ids loot-10..13, appended safely).
    for (let i = 0; i < 4; i++) {
      const anchor = this.shrines[5 + i].position;
      const found = this.findSpot(anchor.x + 7, anchor.z - 5, {
        radius: 9, minRiverDist: 30, maxSlope: 3.5, avoid: lootReserved, avoidDist: 11, attempts: 80,
      });
      this.loot.push({ id: `loot-${10 + i}`, position: found });
      lootReserved.push(found);
    }

    // ---- Build geometry. All static dressing goes into one merged mesh.
    const staticParts: THREE.BufferGeometry[] = [];
    this.buildVillage(staticParts, rng);
    this.buildShrines(staticParts, initial.litShrines);
    this.buildNotes(staticParts);
    this.buildRuins(staticParts, rng);
    this.buildMurals(staticParts);
    this.buildCave(staticParts, rng);
    this.buildLandmarks(staticParts);
    this.buildRoutePOIs(staticParts);
    this.buildDock(staticParts);

    const staticGeo = mergeGeometries(staticParts, false);
    if (!staticGeo) throw new Error('Exploration: failed to merge static geometry');
    const staticMesh = new THREE.Mesh(staticGeo, this.staticMaterial);
    staticMesh.name = 'exploration-static';
    staticMesh.castShadow = true;
    staticMesh.receiveShadow = true;
    staticMesh.frustumCulled = false;
    staticMesh.matrixAutoUpdate = false;
    staticMesh.updateMatrix();
    this.group.add(staticMesh);

    this.buildLoot();
    this.buildBoat();

    scene.add(this.group);
  }

  getBoatPosition(): THREE.Vector3 {
    return this.boatPosition.clone();
  }

  getVendorPosition(): THREE.Vector3 {
    return this.npcStates[0].position.clone();
  }

  getForgePosition(): THREE.Vector3 {
    return this.forgePosition.clone();
  }

  /** Day/night tint for chimney smoke so it never glows after dark. */
  setLighting(color: THREE.Color, intensity: number): void {
    const clamped = Math.min(1.6, Math.max(0.03, intensity));
    this.smokeLight.value.setRGB(color.r * clamped, color.g * clamped, color.b * clamped);
  }

  private addBoxCollider(x: number, y: number, z: number, hx: number, hy: number, hz: number, yaw = 0): void {
    if (!this.physics) return;
    this.colliders.push(this.physics.world.createCollider(
      RAPIER.ColliderDesc.cuboid(hx, hy, hz)
        .setTranslation(x, y, z)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }),
      this.physics.body,
    ));
  }

  private addCylinderCollider(x: number, y: number, z: number, halfHeight: number, radius: number): void {
    if (!this.physics) return;
    this.colliders.push(this.physics.world.createCollider(
      RAPIER.ColliderDesc.cylinder(halfHeight, radius).setTranslation(x, y, z),
      this.physics.body,
    ));
  }

  /** End boating without interact (teleports, respawn, realm travel). */
  cancelBoating(): void {
    if (!this.isBoating) return;
    this.isBoating = false;
    this.boatGroup.rotation.x = 0;
    this.boatGroup.rotation.z = 0;
  }

  update(
    time: number,
    dt: number,
    player: { position: THREE.Vector3 },
    moveAxis: { x: number; y: number },
    interact: boolean,
    /** False at the home screen: ambient animation runs, but loot pickups and
     * discovery triggers never fire while the player is on the title screen. */
    triggersEnabled = true,
  ): { consumed: boolean; seat?: THREE.Vector3 } {
    const px = player.position.x;
    const py = player.position.y;
    const pz = player.position.z;

    // Shrine crystals hover and turn; lit beams pulse.
    for (let i = 0; i < this.shrineStates.length; i++) {
      const st = this.shrineStates[i];
      st.crystal.position.y = st.baseY + Math.sin(time * 1.25 + st.phase) * 0.12;
      st.crystal.rotation.y = time * 0.7 + st.phase;
      if (st.lit) st.beamMaterial.opacity = 0.15 + 0.04 * Math.sin(time * 2 + st.phase);
    }

    // Loot bobs, spins, and is picked up on touch.
    for (let i = 0; i < this.lootStates.length; i++) {
      const st = this.lootStates[i];
      if (st.collected) continue;
      st.mesh.position.y = st.baseY + Math.sin(time * 1.9 + st.phase) * 0.18;
      st.mesh.rotation.y = time * 1.6 + st.phase;
      const dx = px - st.mesh.position.x;
      const dz = pz - st.mesh.position.z;
      if (triggersEnabled && dx * dx + dz * dz < 4.84 && Math.abs(py - st.mesh.position.y) <= 3) {
        st.collected = true;
        this.collectedLootIds.add(st.id);
        st.mesh.visible = false;
        const burstColor = st.material === 'feather' ? '#fff3d0' : st.material === 'bloom' ? '#ffb7c9' : '#d7e3e8';
        this.bursts?.emit(st.mesh.position.x, st.mesh.position.y, st.mesh.position.z, burstColor, 16, 2.4, 0.7);
        this.hooks.onLoot(st.id, st.material);
      }
    }

    // NPCs idle-bob and turn to face the player when close.
    for (let i = 0; i < this.npcStates.length; i++) {
      const npc = this.npcStates[i];
      npc.mesh.position.y = npc.baseY + Math.sin(time * 2.1 + npc.phase) * 0.045;
      const dx = px - npc.position.x;
      const dz = pz - npc.position.z;
      if (npc.arm) {
        const nearPlayer = dx * dx + dz * dz < 81;
        npc.arm.rotation.z = nearPlayer
          ? -2.1 + Math.sin(time * 3.2 + npc.phase) * 0.35
          : Math.sin(time * 1.3 + npc.phase) * 0.12;
      }
      const targetYaw = dx * dx + dz * dz < 81 ? Math.atan2(dx, dz) : npc.homeYaw;
      let diff = targetYaw - npc.mesh.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      const step = dt > 0 ? Math.min(1, dt * 7) : 1;
      npc.mesh.rotation.y += diff * step;
    }

    this.smokeTime.value = time;

    // First-time discoveries (never while the home screen is up).
    if (triggersEnabled) {
      const vdx = px - this.villagePosition.x;
      const vdz = pz - this.villagePosition.z;
      if (vdx * vdx + vdz * vdz < 100 && Math.abs(py - this.villagePosition.y) <= 6) this.discover('village');
      const cdx = px - this.cavePosition.x;
      const cdz = pz - this.cavePosition.z;
      if (cdx * cdx + cdz * cdz < 81 && Math.abs(py - this.cavePosition.y) <= 6) this.discover('cave', 'Hidden cave discovered.');
      for (let i = 0; i < this.ruinPositions.length; i++) {
        const p = this.ruinPositions[i];
        const dx = px - p.x;
        const dz = pz - p.z;
        if (dx * dx + dz * dz < 100 && Math.abs(py - p.y) <= 6) this.discover(this.ruinIds[i], 'Ancient ruins discovered.');
      }
      for (let i = 0; i < this.muralPositions.length; i++) {
        const p = this.muralPositions[i];
        const dx = px - p.x;
        const dz = pz - p.z;
        if (dx * dx + dz * dz < 100 && Math.abs(py - p.y) <= 6) this.discover(this.muralIds[i], 'An old mural — stories in stone.');
      }
      for (let i = 0; i < this.landmarkPositions.length; i++) {
        const p = this.landmarkPositions[i];
        const dx = px - p.x;
        const dz = pz - p.z;
        if (dx * dx + dz * dz < 144 && Math.abs(py - p.y) <= 8) this.discover(this.landmarkIds[i], this.landmarkToasts[i]);
      }
      for (let i = 0; i < this.routePositions.length; i++) {
        const p = this.routePositions[i];
        const dx = px - p.x;
        const dz = pz - p.z;
        if (dx * dx + dz * dz < 100 && Math.abs(py - p.y) <= 7) {
          const id = this.routeIds[i];
          const toast = id.startsWith('rest-') ? 'A quiet rest spot on the trail.'
            : id.startsWith('route-ruin') ? 'Route ruins — old waymarkers.'
            : 'A still lake along the trail.';
          this.discover(id, toast);
        }
      }
    }

    // Boating: interact disembarks, otherwise sail along the river.
    if (this.isBoating) {
      if (interact) {
        this.isBoating = false;
        this.boatGroup.rotation.x = 0;
        this.boatGroup.rotation.z = 0;
        return { consumed: true };
      }
      this.boatZ = clampNum(this.boatZ + moveAxis.y * 7 * dt, -960, 960);
      const offset = clampNum(moveAxis.x * 10, -12, 12);
      const bx = riverCenterX(this.boatZ) + offset;
      this.boatPosition.set(bx, riverSurfaceY(this.boatZ) + 0.35, this.boatZ);
      if (moveAxis.y > 0.0001 || moveAxis.y < -0.0001) {
        const slope = (riverCenterX(this.boatZ + 2) - riverCenterX(this.boatZ - 2)) * 0.25;
        this.boatYaw = Math.atan2(slope * moveAxis.y, moveAxis.y);
      }
      this.boatGroup.position.copy(this.boatPosition);
      this.boatGroup.rotation.y = this.boatYaw;
      this.boatGroup.rotation.z = Math.sin(time * 1.4) * 0.03;
      this.boatGroup.rotation.x = Math.sin(time * 1.9 + 0.7) * 0.015;
      this.seatPosition.set(bx, this.boatPosition.y + 1.15, this.boatZ);
      return { consumed: false, seat: this.seatPosition };
    }

    if (!interact) return { consumed: false };

    // Board the boat.
    {
      const dx = px - this.boatPosition.x;
      const dz = pz - this.boatPosition.z;
      if (dx * dx + dz * dz < 20.25 && Math.abs(py - this.boatPosition.y) <= 5) {
        this.isBoating = true;
        return { consumed: true };
      }
    }

    // Light an unlit shrine.
    for (let i = 0; i < this.shrineStates.length; i++) {
      const st = this.shrineStates[i];
      if (st.lit) continue;
      const poi = this.shrines[i];
      const dx = px - poi.position.x;
      const dz = pz - poi.position.z;
      if (dx * dx + dz * dz < 16 && Math.abs(py - poi.position.y) <= 5) {
        st.lit = true;
        st.beam.visible = true;
        st.beamMaterial.opacity = 0.16;
        st.crystalMaterial.emissiveIntensity = 2.4;
        this.bursts?.emit(poi.position.x, poi.position.y + 3, poi.position.z, '#ffd98a', 34, 3.4, 1.0);
        this.hooks.onShrine(st.id);
        this.hooks.onToast('The shrine awakens, and a pillar of light rises.');
        return { consumed: true };
      }
    }

    // Read a lore note.
    for (let i = 0; i < this.noteStates.length; i++) {
      const st = this.noteStates[i];
      const dx = px - st.position.x;
      const dz = pz - st.position.z;
      if (dx * dx + dz * dz < 12.25 && Math.abs(py - st.position.y) <= 5) {
        this.hooks.onNote(st.id);
        this.hooks.onToast(st.line);
        return { consumed: true };
      }
    }

    // Vendor NPC at the stall.
    if (this.npcStates.length > 0) {
      const vendor = this.npcStates[0];
      const dx = px - vendor.position.x;
      const dz = pz - vendor.position.z;
      if (dx * dx + dz * dz < 12.25 && Math.abs(py - vendor.position.y) <= 5) {
        this.hooks.onVendor();
        return { consumed: true };
      }
    }

    // Forge anvil.
    {
      const dx = px - this.forgePosition.x;
      const dz = pz - this.forgePosition.z;
      if (dx * dx + dz * dz < 12.25 && Math.abs(py - this.forgePosition.y) <= 5) {
        this.hooks.onForge();
        return { consumed: true };
      }
    }

    // Other villagers greet, on a cooldown.
    for (let i = 0; i < this.npcStates.length; i++) {
      const npc = this.npcStates[i];
      if (npc.role !== 'villager') continue;
      const dx = px - npc.position.x;
      const dz = pz - npc.position.z;
      if (dx * dx + dz * dz < 12.25 && Math.abs(py - npc.position.y) <= 5 && time - npc.lastGreet > 6) {
        npc.lastGreet = time;
        this.hooks.onToast(npc.greetLines[npc.greetIndex % npc.greetLines.length]);
        npc.greetIndex++;
        return { consumed: true };
      }
    }

    return { consumed: false };
  }

  dispose(): void {
    if (this.physics) {
      for (const collider of this.colliders) this.physics.world.removeCollider(collider, false);
      this.colliders.length = 0;
    }
    this.group.removeFromParent();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) {
          const map = (material as THREE.MeshStandardMaterial).map;
          if (map) map.dispose();
          material.dispose();
        }
      }
    });
  }

  // ------------------------------------------------------------------ helpers

  private discover(id: string, toastText?: string): void {
    if (this.discoveries.has(id)) return;
    this.discoveries.add(id);
    this.hooks.onDiscover(id);
    if (toastText) this.hooks.onToast(toastText);
  }

  private slopeAt(x: number, z: number, step: number): number {
    const h = this.terrain.heightAt(x, z);
    return (
      Math.abs(this.terrain.heightAt(x + step, z) - h) +
      Math.abs(this.terrain.heightAt(x, z + step) - h)
    );
  }

  /**
   * Golden-spiral search around an anchor for a dry, safe spot. The first
   * candidate with zero penalty wins; otherwise the least-bad candidate is
   * returned so POIs always land somewhere sane.
   */
  private findSpot(centerX: number, centerZ: number, options: SpotOptions): THREE.Vector3 {
    const attempts = options.attempts ?? 110;
    const radius = options.radius ?? 30;
    const minRiver = options.minRiverDist ?? 34;
    const maxSlope = options.maxSlope ?? 2.4;
    const minSlope = options.minSlope ?? 0;
    const maxHeight = options.maxHeight ?? 90;
    const minAbove = options.minAboveRiver ?? 1.5;

    let bestX = clampNum(centerX, -960, 960);
    let bestZ = clampNum(centerZ, -960, 960);
    let bestScore = Infinity;

    for (let i = 0; i < attempts; i++) {
      const angle = i * 2.399963 + 0.83;
      const r = radius * Math.sqrt((i + 0.5) / attempts);
      const x = centerX + Math.cos(angle) * r;
      const z = centerZ + Math.sin(angle) * r;
      if (this.terrain.builtUp(x,z)) continue;
      const h = this.terrain.heightAt(x, z);
      const riverY = riverSurfaceY(z);
      const riverDist = Math.abs(x - riverCenterX(z));
      const slope = this.slopeAt(x, z, 3);

      let penalty = 0;
      if (Math.abs(x) > 960) penalty += (Math.abs(x) - 960) * 2;
      if (Math.abs(z) > 960) penalty += (Math.abs(z) - 960) * 2;
      if (h < riverY + minAbove) penalty += (riverY + minAbove - h) * 30;
      if (riverDist < minRiver) penalty += (minRiver - riverDist) * 1.6;
      if (slope > maxSlope) penalty += (slope - maxSlope) * 9;
      if (slope < minSlope) penalty += (minSlope - slope) * 7;
      if (h > maxHeight) penalty += (h - maxHeight) * 2;
      if (options.avoid) {
        const avoidDist = options.avoidDist ?? 20;
        for (let k = 0; k < options.avoid.length; k++) {
          const p = options.avoid[k];
          const dx = x - p.x;
          const dz = z - p.z;
          const d = Math.sqrt(dx * dx + dz * dz);
          if (d < avoidDist) penalty += (avoidDist - d) * 2.5;
        }
      }

      const score = penalty + r * 0.015;
      if (score < bestScore) {
        bestScore = score;
        bestX = x;
        bestZ = z;
      }
      if (penalty === 0) break;
    }

    bestX = clampNum(bestX, -960, 960);
    bestZ = clampNum(bestZ, -960, 960);
    return new THREE.Vector3(bestX, this.terrain.heightAt(bestX, bestZ), bestZ);
  }

  private addPart(
    parts: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    color: string,
    x: number,
    y: number,
    z: number,
    yaw = 0,
    rx = 0,
    rz = 0,
  ): void {
    if (rz) geo.rotateZ(rz);
    if (rx) geo.rotateX(rx);
    if (yaw) geo.rotateY(yaw);
    geo.translate(x, y, z);
    parts.push(colorize(geo, color));
  }

  /** Place a part in a structure-local frame (origin + yaw) into world parts. */
  private addLocalPart(
    parts: THREE.BufferGeometry[],
    geo: THREE.BufferGeometry,
    color: string,
    origin: THREE.Vector3,
    baseYaw: number,
    lx: number,
    ly: number,
    lz: number,
    extraYaw = 0,
    rx = 0,
    rz = 0,
  ): void {
    const c = Math.cos(baseYaw);
    const s = Math.sin(baseYaw);
    const wx = origin.x + lx * c + lz * s;
    const wz = origin.z - lx * s + lz * c;
    this.addPart(parts, geo, color, wx, origin.y + ly, wz, baseYaw + extraYaw, rx, rz);
  }

  // ------------------------------------------------------------------ builders

  /** Far-visible landmark silhouettes anchoring the four outer districts. */
  private buildLandmarks(parts: THREE.BufferGeometry[]): void {
    for (let i = 0; i < this.landmarkPositions.length; i++) {
      const pos = this.landmarkPositions[i];
      const id = this.landmarkIds[i];
      if (id === 'giant-tree') {
        this.addLocalPart(parts, new THREE.CylinderGeometry(1.7, 3.4, 27, 9), '#5a4632', pos, 0, 0, 13.5, 0);
        for (let k = 0; k < 5; k++) {
          const a = (k / 5) * Math.PI * 2;
          const root = new THREE.DodecahedronGeometry(2.4, 0);
          root.scale(1, 0.55, 1);
          this.addLocalPart(parts, root, '#6b543c', pos, 0, Math.cos(a) * 3.4, 0.8, Math.sin(a) * 3.4, a);
        }
        const canopy1 = new THREE.IcosahedronGeometry(1, 1); canopy1.scale(15, 7.5, 15);
        this.addLocalPart(parts, canopy1, '#3f6b3a', pos, 0, 0, 31, 0);
        const canopy2 = new THREE.IcosahedronGeometry(1, 1); canopy2.scale(10, 6, 10);
        this.addLocalPart(parts, canopy2, '#4c7a42', pos, 0, 8, 36, -4);
        const canopy3 = new THREE.IcosahedronGeometry(1, 1); canopy3.scale(9, 5.5, 9);
        this.addLocalPart(parts, canopy3, '#38603a', pos, 0, -9, 35, 5);
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + 0.4;
          this.addLocalPart(parts, new THREE.OctahedronGeometry(0.45, 0), '#ffd98a', pos, 0, Math.cos(a) * 6.5, 21 + (k % 2) * 3, Math.sin(a) * 6.5, a);
        }
        this.addCylinderCollider(pos.x, pos.y + 8, pos.z, 8, 2.6);
      } else if (id === 'castle-spires') {
        this.addLocalPart(parts, new THREE.BoxGeometry(11, 17, 11), '#9aa3ad', pos, 0.4, 0, 8.5, 0, 0.4);
        for (const [ox, oz] of [[-7, -7], [7, -7], [-7, 7], [7, 7]] as const) {
          this.addLocalPart(parts, new THREE.CylinderGeometry(2.1, 2.5, 23, 8), '#aab4bf', pos, 0, ox, 11.5, oz);
          this.addLocalPart(parts, new THREE.ConeGeometry(3.1, 8, 8), '#5d6f83', pos, 0, ox, 27, oz);
        }
        this.addLocalPart(parts, new THREE.ConeGeometry(4.2, 10, 8), '#54677d', pos, 0, 0, 21.5, 0);
        this.addLocalPart(parts, new THREE.BoxGeometry(18, 5, 2), '#8b95a1', pos, 0.4, 0, 2.5, 10, 0.4);
        this.addCylinderCollider(pos.x, pos.y + 8, pos.z, 8, 6.5);
      } else if (id === 'broken-obelisks') {
        const specs = [
          { x: 0, z: 0, h: 15, c: '#c9a86f', rz: 0.16 },
          { x: 7, z: 3, h: 10, c: '#bd9c64', rz: -0.1 },
          { x: -6, z: 5, h: 7.5, c: '#d3b47e', rz: 0.28 },
          { x: 3, z: -7, h: 5, c: '#c9a86f', rz: -0.35 },
        ];
        for (const s of specs) {
          this.addLocalPart(parts, new THREE.BoxGeometry(2.3, s.h, 2.3), s.c, pos, 0, s.x, s.h / 2 - 0.8, s.z, s.x, 0, s.rz);
          this.addLocalPart(parts, new THREE.CylinderGeometry(2.4, 2.9, 1.1, 6), '#a98a5a', pos, 0, s.x, 0.4, s.z);
        }
        this.addCylinderCollider(pos.x, pos.y + 5, pos.z, 5, 2.2);
      } else if (id === 'sky-crystals') {
        this.addLocalPart(parts, new THREE.CylinderGeometry(5, 7, 2.2, 7), '#7a6a9a', pos, 0, 0, 1, 0);
        const specs = [
          { x: 0, z: 0, s: 1.25, c: '#b18fe0', ly: 7 },
          { x: 5, z: 2, s: 0.85, c: '#8ecbff', ly: 5 },
          { x: -4.5, z: 3, s: 0.7, c: '#c3a6ff', ly: 4 },
          { x: 2, z: -5, s: 0.6, c: '#b18fe0', ly: 3.5 },
        ];
        for (const s of specs) {
          const cry = new THREE.OctahedronGeometry(1.6, 0);
          cry.scale(1, 3.1, 1);
          this.addLocalPart(parts, cry, s.c, pos, 0, s.x, s.ly, s.z, s.x * 1.3);
        }
        this.addCylinderCollider(pos.x, pos.y + 3, pos.z, 3, 3.4);
      }
    }
  }

  /** Mid-route dressing: rest-spot stone circles + lanterns, waymarker ruins, still lakes. */
  private buildRoutePOIs(parts: THREE.BufferGeometry[]): void {
    const rand = mulberry32(20240);
    for (let i = 0; i < this.routePositions.length; i++) {
      const pos = this.routePositions[i];
      const id = this.routeIds[i];
      const yaw = rand() * Math.PI * 2;
      if (id.startsWith('rest-')) {
        this.addLocalPart(parts, new THREE.CylinderGeometry(2.7, 2.9, 0.25, 14), '#a99f8d', pos, yaw, 0, 0.12, 0);
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2 + rand() * 0.3;
          const stone = new THREE.DodecahedronGeometry(0.55, 0);
          stone.scale(1, 0.65, 1);
          this.addLocalPart(parts, stone, '#8b877d', pos, yaw, Math.cos(a) * 3.4, 0.3, Math.sin(a) * 3.4, a);
        }
        this.addLocalPart(parts, new THREE.CylinderGeometry(0.09, 0.13, 2.4, 5), '#6d675c', pos, yaw, 2.4, 1.2, 0);
        this.addLocalPart(parts, new THREE.BoxGeometry(0.5, 0.44, 0.5), '#e8d9a8', pos, yaw, 2.4, 2.55, 0, yaw);
        this.addLocalPart(parts, new THREE.ConeGeometry(0.5, 0.42, 4), '#57534c', pos, yaw, 2.4, 2.95, 0, yaw + Math.PI / 4);
        this.addCylinderCollider(pos.x + Math.cos(yaw) * 2.4, pos.y + 1.2, pos.z - Math.sin(yaw) * 2.4, 1.2, 0.35);
      } else if (id.startsWith('route-ruin')) {
        const specs = [
          { x: -3.2, z: 0, h: 5.2, rz: 0.1 }, { x: 0.4, z: 2.2, h: 3.4, rz: -0.07 }, { x: 3.6, z: -1.2, h: 4.4, rz: 0.19 },
        ];
        for (const s of specs) {
          this.addLocalPart(parts, new THREE.BoxGeometry(0.95, s.h, 0.95), '#9a917f', pos, yaw, s.x, s.h / 2 - 0.3, s.z, yaw + s.x, 0, s.rz);
          this.addLocalPart(parts, new THREE.BoxGeometry(1.5, 0.5, 1.5), '#8b8d86', pos, yaw, s.x, 0.2, s.z, yaw + s.x);
        }
        this.addLocalPart(parts, new THREE.BoxGeometry(6.4, 0.75, 1.05), '#a39a86', pos, yaw, 0.2, 4.9, 0.4, yaw + 0.1, 0, 0.05);
        for (let k = 0; k < 5; k++) {
          const a = rand() * Math.PI * 2;
          this.addLocalPart(parts, new THREE.DodecahedronGeometry(0.7, 0), '#8f8878', pos, yaw, Math.cos(a) * (3 + rand() * 2.5), 0.3, Math.sin(a) * (3 + rand() * 2.5), a);
        }
        this.addCylinderCollider(pos.x, pos.y + 2, pos.z, 2, 1.1);
      }
    }
    // Still lakes: terrain-following discs with a radial alpha edge.
    const lakeCanvas = document.createElement('canvas');
    lakeCanvas.width = lakeCanvas.height = 128;
    const lctx = lakeCanvas.getContext('2d')!;
    const grad = lctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, 'rgb(255,255,255)');
    grad.addColorStop(0.75, 'rgb(230,230,230)');
    grad.addColorStop(1, 'rgb(0,0,0)');
    lctx.fillStyle = grad;
    lctx.fillRect(0, 0, 128, 128);
    const lakeAlpha = new THREE.CanvasTexture(lakeCanvas);
    this.routeLakes.forEach((pos, i) => {
      const geo = new THREE.CircleGeometry(16, 28);
      geo.rotateX(-Math.PI / 2);
      const positions = geo.getAttribute('position');
      for (let v = 0; v < positions.count; v++) {
        const wx = pos.x + positions.getX(v);
        const wz = pos.z + positions.getZ(v);
        positions.setXYZ(v, wx, this.terrain.heightAt(wx, wz) + 0.14, wz);
      }
      geo.computeVertexNormals();
      const lake = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        color: '#5fa8c4', roughness: 0.18, metalness: 0.05, transparent: true, opacity: 0.9,
        alphaMap: lakeAlpha, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      }));
      lake.name = `route-lake-${i}`;
      lake.receiveShadow = true;
      lake.renderOrder = 1;
      this.group.add(lake);
    });
  }

  private buildShrines(parts: THREE.BufferGeometry[], litShrines: ReadonlySet<string>): void {
    const crystalGeo = new THREE.OctahedronGeometry(0.55, 0);
    crystalGeo.scale(1, 1.75, 1);
    const beamGeo = new THREE.CylinderGeometry(0.55, 1.05, 16, 12, 1, true);

    for (let i = 0; i < this.shrines.length; i++) {
      const poi = this.shrines[i];
      const pos = poi.position;
      const yaw = Math.atan2(this.spawnPosition.x - pos.x, this.spawnPosition.z - pos.z);

      this.addLocalPart(parts, new THREE.CylinderGeometry(2.3, 2.7, 0.7, 8), '#6f7268', pos, yaw, 0, 0.2, 0);
      this.addLocalPart(parts, new THREE.CylinderGeometry(1.7, 2.0, 0.55, 8), '#8b8d86', pos, yaw, 0, 0.65, 0);
      this.addLocalPart(parts, new THREE.BoxGeometry(1.5, 0.5, 1.5), '#a3a292', pos, yaw, 0, 1.1, 0, Math.PI / 4);
      this.addLocalPart(parts, new THREE.CylinderGeometry(0.32, 0.48, 2.2, 8), '#8b8d86', pos, yaw, 0, 2.3, 0);
      this.addLocalPart(parts, new THREE.CylinderGeometry(0.85, 0.55, 0.4, 8), '#6f7268', pos, yaw, 0, 3.55, 0);
      this.addLocalPart(parts, new THREE.BoxGeometry(0.12, 0.7, 0.12), '#7a5230', pos, yaw, 0.8, 3.2, 0);
      this.addLocalPart(parts, new THREE.BoxGeometry(0.12, 0.7, 0.12), '#7a5230', pos, yaw, -0.8, 3.2, 0);
      for (const sx of [-2.6, 2.6]) {
        for (const sz of [-2.6, 2.6]) {
          const stone = new THREE.DodecahedronGeometry(0.5, 0);
          stone.scale(1, 0.65, 1);
          this.addLocalPart(parts, stone, '#7d7f76', pos, yaw, sx, 0.2, sz, sx + sz);
        }
      }

      this.addCylinderCollider(pos.x, pos.y + 0.35, pos.z, 0.35, 2.7);
      this.addCylinderCollider(pos.x, pos.y + 2.3, pos.z, 1.1, 0.5);
      const hex = SHRINE_COLORS[i % SHRINE_COLORS.length];
      const lit = litShrines.has(poi.id);
      const crystalMaterial = new THREE.MeshStandardMaterial({
        color: hex,
        emissive: hex,
        emissiveIntensity: lit ? 2.4 : 0.25,
        roughness: 0.25,
        metalness: 0.1,
      });
      const crystal = new THREE.Mesh(crystalGeo, crystalMaterial);
      crystal.name = `shrine-${i}-crystal`;
      const baseY = pos.y + 4.4;
      crystal.position.set(pos.x, baseY, pos.z);
      crystal.castShadow = true;
      this.group.add(crystal);

      const beamMaterial = new THREE.MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity: lit ? 0.16 : 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      });
      const beam = new THREE.Mesh(beamGeo, beamMaterial);
      beam.name = `shrine-${i}-beam`;
      beam.position.set(pos.x, pos.y + 12, pos.z);
      beam.visible = lit;
      this.group.add(beam);

      this.shrineStates.push({
        id: poi.id,
        crystal,
        beam,
        crystalMaterial,
        beamMaterial,
        baseY,
        phase: i * 1.37,
        lit,
      });
    }
  }

  private buildNotes(parts: THREE.BufferGeometry[]): void {
    const parchmentParts: THREE.BufferGeometry[] = [];
    const texture = parchmentTexture();

    for (let i = 0; i < this.notes.length; i++) {
      const poi = this.notes[i];
      const pos = poi.position;
      const yaw = Math.atan2(this.spawnPosition.x - pos.x, this.spawnPosition.z - pos.z);

      this.addPart(parts, new THREE.BoxGeometry(0.16, 1.6, 0.16), '#5d3d24', pos.x, pos.y + 0.75, pos.z);
      this.addPart(parts, new THREE.BoxGeometry(1.25, 0.12, 0.12), '#7a5230', pos.x, pos.y + 1.62, pos.z, yaw);
      const baseStone = new THREE.DodecahedronGeometry(0.38, 0);
      baseStone.scale(1, 0.6, 1);
      this.addPart(parts, baseStone, '#7d7f76', pos.x + 0.45, pos.y + 0.15, pos.z + 0.3, yaw);

      const fx = Math.sin(yaw);
      const fz = Math.cos(yaw);
      const plane = new THREE.PlaneGeometry(0.95, 1.25);
      plane.rotateX(-0.32);
      plane.rotateY(yaw);
      plane.translate(pos.x + fx * 0.16, pos.y + 1.18, pos.z + fz * 0.16);
      parchmentParts.push(plane);

      this.noteStates.push({ id: poi.id, position: pos, line: LORE_LINES[i] });
    }

    const merged = mergeGeometries(parchmentParts, false);
    if (merged) {
      const mesh = new THREE.Mesh(
        merged,
        new THREE.MeshStandardMaterial({ map: texture, roughness: 0.9, side: THREE.DoubleSide }),
      );
      mesh.name = 'note-parchments';
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  private buildRuins(parts: THREE.BufferGeometry[], rng: () => number): void {
    const shades = ['#8b8d86', '#7d7f76', '#a3a292', '#6f7268'];
    for (let i = 0; i < this.ruinPositions.length; i++) {
      const pos = this.ruinPositions[i];
      const baseYaw = Math.atan2(this.spawnPosition.x - pos.x, this.spawnPosition.z - pos.z) + i * 0.7;

      // Ring of broken pillars, each seated on its own ground height.
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2 + rng() * 0.5;
        const r = 4.5 + rng() * 1.8;
        const wx = pos.x + Math.cos(a) * r;
        const wz = pos.z + Math.sin(a) * r;
        const gy = this.terrain.heightAt(wx, wz);
        const height = 0.9 + rng() * 2.3;
        this.addPart(
          parts, new THREE.CylinderGeometry(0.42, 0.5, height, 7),
          shades[(k + i) % shades.length], wx, gy + height / 2 - 0.25, wz, rng() * Math.PI,
        );
        this.addCylinderCollider(wx, gy + height / 2 - 0.25, wz, height / 2, 0.5);
      }

      // Fallen segments lying in the grass.
      for (let k = 0; k < 3; k++) {
        const a = rng() * Math.PI * 2;
        const r = 2.5 + rng() * 2.5;
        const wx = pos.x + Math.cos(a) * r;
        const wz = pos.z + Math.sin(a) * r;
        const gy = this.terrain.heightAt(wx, wz);
        this.addPart(
          parts, new THREE.CylinderGeometry(0.42, 0.42, 2.2 + rng(), 7),
          shades[(k + 1) % shades.length], wx, gy + 0.32, wz, rng() * Math.PI, 0, Math.PI / 2,
        );
      }

      // Rubble.
      for (let k = 0; k < 5; k++) {
        const a = rng() * Math.PI * 2;
        const r = 2 + rng() * 4.5;
        const wx = pos.x + Math.cos(a) * r;
        const wz = pos.z + Math.sin(a) * r;
        const gy = this.terrain.heightAt(wx, wz);
        const rock = new THREE.DodecahedronGeometry(0.35 + rng() * 0.4, 0);
        rock.scale(1, 0.7, 1);
        this.addPart(parts, rock, shades[k % shades.length], wx, gy + 0.15, wz, rng() * Math.PI);
      }

      // Standing arch with a cracked lintel and a fallen lintel piece.
      this.addLocalPart(parts, new THREE.CylinderGeometry(0.5, 0.58, 3.4, 8), '#8b8d86', pos, baseYaw, -2.3, 1.55, 0);
      this.addLocalPart(parts, new THREE.CylinderGeometry(0.5, 0.58, 3.4, 8), '#7d7f76', pos, baseYaw, 2.3, 1.55, 0);
      for (const lx of [-2.3, 2.3]) {
        const wx = pos.x + lx * Math.cos(baseYaw);
        const wz = pos.z - lx * Math.sin(baseYaw);
        this.addCylinderCollider(wx, pos.y + 1.55, wz, 1.7, 0.55);
      }
      this.addLocalPart(parts, new THREE.BoxGeometry(6.0, 0.75, 1.1), '#a3a292', pos, baseYaw, 0, 3.55, 0, 0, 0, 0.03);
      this.addLocalPart(parts, new THREE.BoxGeometry(2.2, 0.7, 1.0), '#6f7268', pos, baseYaw, 3.4, 0.28, 1.9, 0.5);
    }
  }

  private buildMurals(parts: THREE.BufferGeometry[]): void {
    for (let i = 0; i < this.muralPositions.length; i++) {
      const pos = this.muralPositions[i];
      const yaw = Math.atan2(this.spawnPosition.x - pos.x, this.spawnPosition.z - pos.z);

      this.addLocalPart(parts, new THREE.BoxGeometry(4.8, 0.7, 1.4), '#6f7268', pos, yaw, 0, 0.25, 0);
      this.addLocalPart(parts, new THREE.BoxGeometry(4.2, 3.1, 0.65), '#a3a292', pos, yaw, 0, 1.95, 0);
      this.addLocalPart(parts, new THREE.BoxGeometry(4.5, 0.4, 0.9), '#7d7f76', pos, yaw, 0, 3.65, 0);
      this.addLocalPart(parts, new THREE.BoxGeometry(0.8, 2.2, 0.5), '#6f7268', pos, yaw, -1.5, 0.9, -0.8, 0, -0.4);
      this.addLocalPart(parts, new THREE.BoxGeometry(0.8, 2.2, 0.5), '#6f7268', pos, yaw, 1.5, 0.9, -0.8, 0, -0.4);

      this.addBoxCollider(pos.x, pos.y + 1.95, pos.z, 2.1, 1.55, 0.45, yaw);
      const face = new THREE.Mesh(
        new THREE.PlaneGeometry(3.5, 2.4),
        new THREE.MeshStandardMaterial({ map: muralTexture(i), roughness: 0.95 }),
      );
      face.name = `mural-${i}`;
      face.position.set(
        pos.x + Math.sin(yaw) * 0.42,
        pos.y + 2.0,
        pos.z + Math.cos(yaw) * 0.42,
      );
      face.rotation.y = yaw;
      face.receiveShadow = true;
      this.group.add(face);
    }
  }

  private buildCave(parts: THREE.BufferGeometry[], rng: () => number): void {
    const pos = this.cavePosition;
    const yaw = this.caveOutYaw;
    const outX = Math.sin(yaw);
    const outZ = Math.cos(yaw);
    const perpX = Math.cos(yaw);
    const perpZ = -Math.sin(yaw);

    // Two large boulders flanking the mouth.
    const rockA = new THREE.DodecahedronGeometry(2.3, 0);
    rockA.scale(1.25, 1.0, 0.95);
    const ax = pos.x + perpX * 3.3 + outX * 0.2;
    const az = pos.z + perpZ * 3.3 + outZ * 0.2;
    this.addPart(parts, rockA, '#6f7268', ax, this.terrain.heightAt(ax, az) + 0.9, az, rng() * Math.PI);
    this.addCylinderCollider(ax, this.terrain.heightAt(ax, az) + 0.9, az, 0.95, 1.9);

    const rockB = new THREE.DodecahedronGeometry(2.3, 0);
    rockB.scale(1.05, 1.25, 1.0);
    const bx = pos.x - perpX * 3.3 + outX * 0.2;
    const bz = pos.z - perpZ * 3.3 + outZ * 0.2;
    this.addPart(parts, rockB, '#7d7f76', bx, this.terrain.heightAt(bx, bz) + 1.0, bz, rng() * Math.PI);
    this.addCylinderCollider(bx, this.terrain.heightAt(bx, bz) + 1.0, bz, 1.05, 1.9);

    // A real walk-in tunnel: side walls, stepped roof slabs and a back wall
    // enclose a small chamber the player can enter on foot (loot inside).
    for (const sideSign of [-1, 1]) {
      const wx = pos.x + perpX * 1.9 * sideSign - outX * 1.1;
      const wz = pos.z + perpZ * 1.9 * sideSign - outZ * 1.1;
      this.addPart(
        parts, new THREE.BoxGeometry(0.9, 3.4, 4.4), sideSign < 0 ? '#676a5f' : '#74776c',
        wx, this.terrain.heightAt(wx, wz) + 1.05, wz, yaw,
      );
      this.addBoxCollider(wx, this.terrain.heightAt(wx, wz) + 1.05, wz, 0.45, 1.7, 2.2, yaw);
    }
    const roofSteps: Array<[number, number]> = [[0.35, 2.95], [1.55, 3.15], [2.75, 3.35]];
    for (const [inward, height] of roofSteps) {
      const rx = pos.x - outX * inward;
      const rz = pos.z - outZ * inward;
      this.addPart(
        parts, new THREE.BoxGeometry(4.7, 0.75, 1.7), '#5f6258',
        rx, this.terrain.heightAt(rx, rz) + height, rz, yaw + (rng() - 0.5) * 0.12,
      );
      this.addBoxCollider(rx, this.terrain.heightAt(rx, rz) + height, rz, 2.35, 0.375, 0.85, yaw);
    }
    const backX = pos.x - outX * 3.5;
    const backZ = pos.z - outZ * 3.5;
    this.addPart(
      parts, new THREE.BoxGeometry(4.9, 3.6, 0.9), '#55584f',
      backX, this.terrain.heightAt(backX, backZ) + 1.55, backZ, yaw,
    );
    this.addBoxCollider(backX, this.terrain.heightAt(backX, backZ) + 1.55, backZ, 2.45, 1.8, 0.45, yaw);

    // Small rubble around the mouth.
    for (const off of [-3.6, -1.9, 2.1, 3.7]) {
      const wx = pos.x + perpX * off + outX * (0.8 + rng() * 0.8);
      const wz = pos.z + perpZ * off + outZ * (0.8 + rng() * 0.8);
      const rock = new THREE.DodecahedronGeometry(0.45 + rng() * 0.35, 0);
      rock.scale(1, 0.7, 1);
      this.addPart(parts, rock, '#7d7f76', wx, this.terrain.heightAt(wx, wz) + 0.2, wz, rng() * Math.PI);
    }
  }

  private buildDock(parts: THREE.BufferGeometry[]): void {
    const z = this.boatZ;
    const centerX = riverCenterX(z);
    const riverY = riverSurfaceY(z);
    const shades = ['#7a5230', '#8a6138', '#6d4a2c'];
    for (let s = 0; s < 8; s++) {
      const x = centerX + this.dockSide * (20 + s * 2.3);
      const deckY = Math.max(riverY + 0.85, this.terrain.heightAt(x, z) + 0.35);
      this.addPart(parts, new THREE.BoxGeometry(2.5, 0.18, 3.2), shades[s % shades.length], x, deckY, z);
      if (s % 2 === 0) {
        for (const dz of [-1.35, 1.35]) {
          this.addPart(
            parts, new THREE.CylinderGeometry(0.16, 0.2, 2.6, 7), '#5d3d24',
            x, deckY - 1.1, z + dz,
          );
        }
      }
    }
    this.addBoxCollider(centerX + this.dockSide * 28, riverY + 0.9, z, 8, 0.45, 1.6);
    const moorX = centerX + this.dockSide * 20.5;
    this.addPart(
      parts, new THREE.CylinderGeometry(0.2, 0.24, 1.6, 7), '#5d3d24',
      moorX, riverY + 1.1, z + 2.3,
    );

    // Stepping-stone crossing beside the dock: flat-topped pillars with real
    // colliders so the river can be crossed on foot without wading speed.
    // The chain is centred on the river AS IT IS at the stones' z (the
    // meander shifts the centreline several metres over the dock offset) and
    // runs bank-to-bank to ±40 m. Desired tops follow the terrain (+0.05 m)
    // wherever the bank rises above water, but a slope-limit pass caps the
    // rise between consecutive stones at 0.38 m (inside the 0.42 m autostep),
    // anchored flat at river level mid-channel — so both ends grade smoothly
    // into their banks and every step is climbable on foot. Stones are 1 m
    // apart (merged into the same single draw call), forming a stone
    // causeway rather than isolated pillars.
    const stoneZ = z + 7;
    const stoneCenterX = riverCenterX(stoneZ);
    const stoneRiverY = riverSurfaceY(stoneZ);
    const riverTop = stoneRiverY + 0.35;
    const baseY = stoneRiverY - 2.4;
    const STEP = 1;
    const HALF = 40;
    const count = Math.round((HALF * 2) / STEP) + 1;
    const desired = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const sx = stoneCenterX - HALF + i * STEP;
      desired[i] = Math.max(riverTop, this.terrain.heightAt(sx, stoneZ) + 0.05);
    }
    const tops = new Float32Array(desired);
    const mid = Math.floor(count / 2);
    for (let i = mid + 1; i < count; i++) tops[i] = Math.min(desired[i], tops[i - 1] + 0.38);
    for (let i = mid - 1; i >= 0; i--) tops[i] = Math.min(desired[i], tops[i + 1] + 0.38);
    for (let i = 0; i < count; i++) {
      const sx = stoneCenterX - HALF + i * STEP;
      const topY = tops[i];
      const height = Math.max(0.8, topY - baseY);
      const centerY = baseY + height / 2;
      this.addPart(
        parts, new THREE.CylinderGeometry(1.7, 2.0, height, 10), '#8d8578',
        sx, centerY, stoneZ,
      );
      if (this.physics) {
        this.colliders.push(this.physics.world.createCollider(
          RAPIER.ColliderDesc.cylinder(height / 2, 1.6).setTranslation(sx, centerY, stoneZ),
          this.physics.body,
        ));
      }
    }
  }

  private buildLoot(): void {
    const geometries: Record<MaterialKind, THREE.BufferGeometry> = {
      feather: new THREE.ConeGeometry(0.22, 0.95, 7),
      bloom: new THREE.SphereGeometry(0.32, 10, 8),
      stone: new THREE.OctahedronGeometry(0.38, 0),
    };
    const materials: Record<MaterialKind, THREE.MeshStandardMaterial> = {
      feather: new THREE.MeshStandardMaterial({
        color: '#a8e6d5', emissive: '#2f8f7a', emissiveIntensity: 0.45, roughness: 0.6,
      }),
      bloom: new THREE.MeshStandardMaterial({
        color: '#ff8fb3', emissive: '#c23a68', emissiveIntensity: 0.5, roughness: 0.55,
      }),
      stone: new THREE.MeshStandardMaterial({
        color: '#f2c14e', emissive: '#a86f12', emissiveIntensity: 0.35, roughness: 0.35, metalness: 0.2,
      }),
    };

    for (let i = 0; i < this.loot.length; i++) {
      const poi = this.loot[i];
      const kind = LOOT_KINDS[i % LOOT_KINDS.length];
      const mesh = new THREE.Mesh(geometries[kind], materials[kind]);
      mesh.name = poi.id;
      const baseY = poi.position.y + 1.05;
      mesh.position.set(poi.position.x, baseY, poi.position.z);
      if (kind === 'feather') mesh.rotation.set(0.5, 0, 0.3);
      mesh.castShadow = true;
      const alreadyCollected = this.collectedLootIds.has(poi.id);
      mesh.visible = !alreadyCollected;
      this.group.add(mesh);
      this.lootStates.push({
        id: poi.id,
        material: kind,
        mesh,
        collected: alreadyCollected,
        baseY,
        phase: i * 0.83,
      });
    }
  }

  private buildNpcMesh(robe: string, accent: string, skin: string, hatKind: number): THREE.Mesh {
    const parts: THREE.BufferGeometry[] = [];
    this.addPart(parts, new THREE.CylinderGeometry(0.3, 0.44, 0.85, 8), robe, 0, 0.43, 0);
    this.addPart(parts, new THREE.CylinderGeometry(0.34, 0.46, 0.85, 8), accent, 0, 1.22, 0);
    this.addPart(parts, new THREE.CylinderGeometry(0.47, 0.49, 0.18, 8), '#5d3d24', 0, 0.92, 0);
    this.addPart(parts, new THREE.BoxGeometry(0.95, 0.35, 0.45), robe, 0, 1.55, 0);
    this.addPart(parts, new THREE.BoxGeometry(0.18, 0.75, 0.18), robe, -0.55, 1.18, 0.02, 0, 0, 0.12);
    this.addPart(parts, new THREE.SphereGeometry(0.11, 8, 6), skin, -0.62, 0.8, 0.05);
    // Right arm is the separate animated arm added by buildVillage.

    const head = new THREE.SphereGeometry(0.26, 12, 10);
    head.scale(0.9, 1.05, 0.95);
    this.addPart(parts, head, skin, 0, 1.92, 0);

    if (hatKind === 0) {
      // Vendor: cream cap and a grey beard.
      this.addPart(parts, new THREE.CylinderGeometry(0.34, 0.36, 0.12, 10), '#e8dcc0', 0, 2.14, 0);
      const cap = new THREE.SphereGeometry(0.24, 10, 8);
      cap.scale(1, 0.6, 1);
      this.addPart(parts, cap, '#e8dcc0', 0, 2.22, 0);
      this.addPart(parts, new THREE.BoxGeometry(0.2, 0.28, 0.08), '#b8b8b0', 0, 1.76, 0.24);
    } else if (hatKind === 1) {
      this.addPart(parts, new THREE.ConeGeometry(0.44, 0.5, 10), '#c9a86a', 0, 2.24, 0);
    } else {
      this.addPart(parts, new THREE.ConeGeometry(0.37, 0.68, 10), robe, 0, 2.2, 0);
    }

    const merged = mergeGeometries(parts, false);
    if (!merged) throw new Error('Exploration: failed to merge NPC geometry');
    const mesh = new THREE.Mesh(merged, this.npcMaterial);
    mesh.castShadow = true;
    return mesh;
  }

  private buildVillage(parts: THREE.BufferGeometry[], rng: () => number): void {
    const center = this.villagePosition;
    const baseYaw = Math.atan2(this.spawnPosition.x - center.x, this.spawnPosition.z - center.z);
    const cos = Math.cos(baseYaw);
    const sin = Math.sin(baseYaw);
    const toWorld = (lx: number, lz: number): THREE.Vector3 => {
      const wx = center.x + lx * cos + lz * sin;
      const wz = center.z - lx * sin + lz * cos;
      return new THREE.Vector3(wx, this.terrain.heightAt(wx, wz), wz);
    };

    const smokeEmitters: THREE.Vector3[] = [];

    // Five houses with plaster walls, timber posts and pyramid roofs.
    const houseSpecs = [
      { x: -9, z: -7, dyaw: 0.25, wall: '#e6d7b8', roof: '#a85f41', smoke: true },
      { x: 9, z: -8, dyaw: -0.2, wall: '#dcc7a0', roof: '#8a6f3f', smoke: true },
      { x: -12, z: 4, dyaw: 1.2, wall: '#ead9ba', roof: '#5f6d72', smoke: false },
      { x: 11, z: 5, dyaw: 2.8, wall: '#e0cda6', roof: '#a85f41', smoke: true },
      { x: 0, z: -14, dyaw: 0.05, wall: '#e6d7b8', roof: '#8a6f3f', smoke: false },
    ];
    for (const spec of houseSpecs) {
      const origin = toWorld(spec.x, spec.z);
      origin.y -= 0.12;
      const yaw = baseYaw + spec.dyaw;
      this.addBoxCollider(origin.x, origin.y + 1.95, origin.z, 2.5, 1.55, 2.25, yaw);

      this.addLocalPart(parts, new THREE.BoxGeometry(5.3, 0.6, 4.8), '#6f7268', origin, yaw, 0, 0.3, 0);
      this.addLocalPart(parts, new THREE.BoxGeometry(5, 3, 4.5), spec.wall, origin, yaw, 0, 1.95, 0);
      for (const cx of [-2.45, 2.45]) {
        for (const cz of [-2.2, 2.2]) {
          this.addLocalPart(parts, new THREE.BoxGeometry(0.25, 3, 0.25), '#5d3d24', origin, yaw, cx, 1.95, cz);
        }
      }
      const roof = new THREE.ConeGeometry(4.0, 2.1, 4, 1);
      roof.rotateY(Math.PI / 4);
      roof.scale(1.02, 1, 0.88);
      this.addLocalPart(parts, roof, spec.roof, origin, yaw, 0, 4.45, 0);

      this.addLocalPart(parts, new THREE.BoxGeometry(1.1, 2.1, 0.15), '#5d3d24', origin, yaw, -1.2, 1.5, 2.3);
      this.addLocalPart(parts, new THREE.BoxGeometry(1.6, 0.25, 0.7), '#7d7f76', origin, yaw, -1.2, 0.45, 2.6);
      this.addLocalPart(parts, new THREE.BoxGeometry(0.8, 0.8, 0.14), '#ffd98a', origin, yaw, 1.3, 2.3, 2.3);
      this.addLocalPart(parts, new THREE.BoxGeometry(0.8, 0.8, 0.14), '#ffd98a', origin, yaw, -1.9, 2.3, 2.3);
      this.addLocalPart(parts, new THREE.BoxGeometry(0.14, 0.8, 0.8), '#ffd98a', origin, yaw, 2.53, 2.3, 0);

      this.addLocalPart(parts, new THREE.BoxGeometry(0.65, 1.7, 0.65), '#6f7268', origin, yaw, 1.6, 4.8, -0.8);
      this.addLocalPart(parts, new THREE.BoxGeometry(0.85, 0.25, 0.85), '#5d5d57', origin, yaw, 1.6, 5.65, -0.8);

      if (spec.smoke) {
        const hc = Math.cos(yaw);
        const hs = Math.sin(yaw);
        smokeEmitters.push(new THREE.Vector3(
          origin.x + 1.6 * hc + -0.8 * hs,
          origin.y + 5.8,
          origin.z - 1.6 * hs + -0.8 * hc,
        ));
      }

      // A crate or barrel by the door.
      const crateX = spec.x + 2.8;
      const crateZ = spec.z + 2.4;
      const cratePos = toWorld(crateX, crateZ);
      if (rng() < 0.6) {
        this.addPart(parts, new THREE.BoxGeometry(0.9, 0.9, 0.9), '#7a5230', cratePos.x, cratePos.y + 0.45, cratePos.z, rng() * Math.PI);
      } else {
        this.addPart(parts, new THREE.CylinderGeometry(0.42, 0.48, 1.0, 8), '#8a6138', cratePos.x, cratePos.y + 0.5, cratePos.z);
      }
    }

    // Market stall with a striped canopy.
    const stall = toWorld(3, 3);
    stall.y -= 0.05;
    {
      const sCos = Math.cos(baseYaw);
      const sSin = Math.sin(baseYaw);
      const counterX = stall.x + 0.55 * sSin;
      const counterZ = stall.z + 0.55 * sCos;
      this.addBoxCollider(counterX, stall.y + 0.55, counterZ, 2.2, 0.55, 0.65, baseYaw);
      for (const px of [-2, 2]) {
        for (const pz of [-1.1, 1.1]) {
          this.addCylinderCollider(
            stall.x + px * sCos + pz * sSin, stall.y + 1.3, stall.z - px * sSin + pz * sCos, 1.3, 0.18,
          );
        }
      }
    }
    for (const px of [-2, 2]) {
      for (const pz of [-1.1, 1.1]) {
        this.addLocalPart(parts, new THREE.BoxGeometry(0.18, 2.6, 0.18), '#5d3d24', stall, baseYaw, px, 1.3, pz);
      }
    }
    this.addLocalPart(parts, new THREE.BoxGeometry(4.4, 1.05, 1.3), '#7a5230', stall, baseYaw, 0, 0.55, 0.55);
    this.addLocalPart(parts, new THREE.BoxGeometry(4.7, 0.12, 1.6), '#5d3d24', stall, baseYaw, 0, 1.12, 0.55);
    const canopyColors = ['#b5533c', '#e8dcc0', '#b5533c'];
    for (let k = 0; k < 3; k++) {
      this.addLocalPart(
        parts, new THREE.BoxGeometry(4.8, 0.1, 1.0), canopyColors[k],
        stall, baseYaw, 0, 2.75, -0.85 + k * 0.85, 0, -0.38,
      );
    }
    const fruitColors = ['#c23a34', '#e08a2e', '#7da05a', '#c23a68', '#e0b53a'];
    for (let k = 0; k < 5; k++) {
      const fruit = new THREE.OctahedronGeometry(0.17, 0);
      this.addLocalPart(parts, fruit, fruitColors[k], stall, baseYaw, -1.6 + k * 0.8, 1.32, 0.55);
    }
    this.addLocalPart(parts, new THREE.BoxGeometry(1.0, 1.0, 1.0), '#8a6138', stall, baseYaw, -2.8, 0.5, 0.6, 0.3);
    this.addLocalPart(parts, new THREE.CylinderGeometry(0.42, 0.48, 1.0, 8), '#7a5230', stall, baseYaw, 2.8, 0.5, 0.4);

    // Forge: stone hearth, hood and chimney, with the anvil out front.
    const forge = toWorld(-5, 11);
    forge.y -= 0.05;
    {
      const fCos = Math.cos(baseYaw);
      const fSin = Math.sin(baseYaw);
      const forgeLocalX = (lx: number, lz: number) => forge.x + lx * fCos + lz * fSin;
      const forgeLocalZ = (lx: number, lz: number) => forge.z - lx * fSin + lz * fCos;
      this.addBoxCollider(forgeLocalX(0, 0), forge.y + 0.5, forgeLocalZ(0, 0), 1.7, 0.5, 1.2, baseYaw);
      this.addBoxCollider(forgeLocalX(0, -1.0), forge.y + 1.8, forgeLocalZ(0, -1.0), 1.7, 1.3, 0.25, baseYaw);
      for (const sideSign of [-1, 1]) {
        this.addBoxCollider(
          forgeLocalX(sideSign * 1.55, 0), forge.y + 1.6, forgeLocalZ(sideSign * 1.55, 0), 0.25, 1.1, 1.1, baseYaw,
        );
      }
    }
    this.addLocalPart(parts, new THREE.BoxGeometry(3.4, 1.0, 2.4), '#6f7268', forge, baseYaw, 0, 0.5, 0);
    this.addLocalPart(parts, new THREE.BoxGeometry(3.4, 2.6, 0.5), '#7d7f76', forge, baseYaw, 0, 1.8, -1.0);
    this.addLocalPart(parts, new THREE.BoxGeometry(0.5, 2.2, 2.2), '#7d7f76', forge, baseYaw, -1.55, 1.6, 0);
    this.addLocalPart(parts, new THREE.BoxGeometry(0.5, 2.2, 2.2), '#7d7f76', forge, baseYaw, 1.55, 1.6, 0);
    const hood = new THREE.ConeGeometry(2.6, 1.6, 4, 1);
    hood.rotateY(Math.PI / 4);
    hood.scale(1.05, 1, 0.85);
    this.addLocalPart(parts, hood, '#5d5d57', forge, baseYaw, 0, 3.4, -0.2);
    this.addLocalPart(parts, new THREE.BoxGeometry(0.7, 1.8, 0.7), '#6f7268', forge, baseYaw, 0, 4.6, -0.2);
    // Glowing coal bed inside the hearth.
    this.addLocalPart(parts, new THREE.BoxGeometry(1.6, 0.35, 1.0), '#ff7a26', forge, baseYaw, 0, 1.1, -0.3);
    this.addLocalPart(parts, new THREE.BoxGeometry(1.1, 0.3, 0.7), '#ffb84d', forge, baseYaw, 0.2, 1.35, -0.3);
    // Anvil on a stump, in front of the forge.
    this.addLocalPart(parts, new THREE.CylinderGeometry(0.42, 0.5, 0.7, 8), '#7a5230', forge, baseYaw, 0, 0.35, 1.9);
    this.addLocalPart(parts, new THREE.BoxGeometry(0.5, 0.4, 0.5), '#4b4f55', forge, baseYaw, 0, 0.9, 1.9);
    this.addLocalPart(parts, new THREE.BoxGeometry(1.4, 0.35, 0.55), '#6a6f76', forge, baseYaw, 0, 1.25, 1.9);
    this.addLocalPart(
      parts, new THREE.ConeGeometry(0.22, 0.75, 8), '#6a6f76',
      forge, baseYaw, 1.0, 1.25, 1.9, 0, 0, -Math.PI / 2,
    );
    this.addLocalPart(parts, new THREE.CylinderGeometry(0.45, 0.5, 1.0, 8), '#7a5230', forge, baseYaw, 2.2, 0.5, 1.6);
    this.forgePosition.copy(toWorld(-5, 12.9));
    this.addCylinderCollider(this.forgePosition.x, this.forgePosition.y + 0.6, this.forgePosition.z, 0.6, 0.5);

    // Village well.
    const well = toWorld(0, 0);
    this.addCylinderCollider(well.x, well.y + 0.5, well.z, 0.5, 1.0);
    this.addLocalPart(parts, new THREE.CylinderGeometry(0.9, 1.0, 1.0, 8), '#7d7f76', well, baseYaw, 0, 0.5, 0);
    this.addLocalPart(parts, new THREE.CylinderGeometry(0.75, 0.75, 0.1, 8), '#1c2b33', well, baseYaw, 0, 0.98, 0);
    this.addLocalPart(parts, new THREE.BoxGeometry(0.16, 2.8, 0.16), '#5d3d24', well, baseYaw, -0.95, 1.4, 0);
    this.addLocalPart(parts, new THREE.BoxGeometry(0.16, 2.8, 0.16), '#5d3d24', well, baseYaw, 0.95, 1.4, 0);
    const wellRoof = new THREE.ConeGeometry(1.7, 0.9, 4, 1);
    wellRoof.rotateY(Math.PI / 4);
    this.addLocalPart(parts, wellRoof, '#a85f41', well, baseYaw, 0, 3.15, 0);
    this.addLocalPart(parts, new THREE.CylinderGeometry(0.09, 0.09, 2.0, 6), '#7a5230', well, baseYaw, 0, 2.35, 0, 0, 0, Math.PI / 2);

    // Split-rail fences along the village lanes.
    const fenceRuns: Array<[number, number, number, number]> = [
      [-6, -2, 6, -3], [-8, 8, -2, 11],
    ];
    for (const [x0, z0, x1, z1] of fenceRuns) {
      const a = toWorld(x0, z0);
      const b = toWorld(x1, z1);
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      const yaw = Math.atan2(dx, dz);
      const posts = Math.max(2, Math.round(len / 2));
      for (let p = 0; p <= posts; p++) {
        const t = p / posts;
        const wx = a.x + dx * t;
        const wz = a.z + dz * t;
        this.addPart(
          parts, new THREE.BoxGeometry(0.16, 1.1, 0.16), '#7a5230',
          wx, this.terrain.heightAt(wx, wz) + 0.5, wz, yaw,
        );
      }
      const midY = (a.y + b.y) / 2;
      this.addPart(parts, new THREE.BoxGeometry(0.12, 0.12, len), '#8a6138', (a.x + b.x) / 2, midY + 0.95, (a.z + b.z) / 2, yaw);
      this.addPart(parts, new THREE.BoxGeometry(0.12, 0.12, len), '#8a6138', (a.x + b.x) / 2, midY + 0.55, (a.z + b.z) / 2, yaw);
      this.addBoxCollider((a.x + b.x) / 2, midY + 0.55, (a.z + b.z) / 2, 0.09, 0.55, len / 2, yaw);
    }

    // Flat stepping stones around the green.
    for (let k = 0; k < 16; k++) {
      const p = toWorld((rng() - 0.5) * 16, (rng() - 0.5) * 16);
      const stone = new THREE.CylinderGeometry(0.5 + rng() * 0.4, 0.55 + rng() * 0.4, 0.12, 7);
      stone.scale(1, 1, 0.75);
      this.addPart(parts, stone, '#9a9a8e', p.x, p.y + 0.05, p.z, rng() * Math.PI);
    }

    // NPCs: the vendor behind the stall, two villagers about the green.
    const npcSpecs = [
      {
        pos: toWorld(3, 2.1), yaw: baseYaw, role: 'vendor' as const,
        robe: '#b5533c', accent: '#e8dcc0', skin: '#e8b98d', hat: 0,
        lines: [] as readonly string[],
      },
      {
        pos: toWorld(0.5, -2.5), yaw: baseYaw + 0.7, role: 'villager' as const,
        robe: '#4f7d6a', accent: '#6fa08a', skin: '#d9a06b', hat: 1,
        lines: [
          'Morning! Mind the river path — it is slick after rain.',
          'Fine day for the vale. The east trail is quiet this time of year.',
          'If you hear singing near the ruins at dusk, walk the other way.',
        ] as readonly string[],
      },
      {
        pos: toWorld(1.5, 7.5), yaw: baseYaw - 0.9, role: 'villager' as const,
        robe: '#7a5a78', accent: '#9a7a9a', skin: '#f0c8a0', hat: 2,
        lines: [
          'The shrines have been dark a long while. Light one, if you dare.',
          'Boots dry quicker if you hang them by the forge. Mostly.',
          'Old Mara swears the cave below the hill breathes cold air.',
        ] as readonly string[],
      },
    ];
    for (let i = 0; i < npcSpecs.length; i++) {
      const spec = npcSpecs[i];
      const mesh = this.buildNpcMesh(spec.robe, spec.accent, spec.skin, spec.hat);
      mesh.name = spec.role === 'vendor' ? 'npc-vendor' : `npc-villager-${i - 1}`;
      mesh.position.set(spec.pos.x, spec.pos.y, spec.pos.z);
      mesh.rotation.y = spec.yaw;
      const armGeometry = new THREE.CylinderGeometry(0.07, 0.06, 0.62, 6);
      armGeometry.translate(0, -0.31, 0);
      const arm = new THREE.Mesh(armGeometry, new THREE.MeshLambertMaterial({ color: spec.robe }));
      arm.position.set(0.34, 1.52, 0);
      mesh.add(arm);
      this.group.add(mesh);
      this.npcStates.push({
        mesh,
        position: spec.pos.clone(),
        baseY: spec.pos.y,
        homeYaw: spec.yaw,
        phase: i * 1.9,
        role: spec.role,
        lastGreet: -Infinity,
        greetLines: spec.lines,
        greetIndex: 0,
        arm,
      });
      this.addCylinderCollider(spec.pos.x, spec.pos.y + 0.9, spec.pos.z, 0.9, 0.45);
    }

    // Chimney smoke: one Points draw, particles rise in the vertex shader.
    if (smokeEmitters.length > 0) {
      const perEmitter = 14;
      const count = smokeEmitters.length * perEmitter;
      const positions = new Float32Array(count * 3);
      const seeds = new Float32Array(count);
      let ptr = 0;
      for (let e = 0; e < smokeEmitters.length; e++) {
        const emitter = smokeEmitters[e];
        for (let p = 0; p < perEmitter; p++) {
          positions[ptr * 3] = emitter.x;
          positions[ptr * 3 + 1] = emitter.y;
          positions[ptr * 3 + 2] = emitter.z;
          seeds[ptr] = p / perEmitter + e * 0.37;
          ptr++;
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
      const material = new THREE.ShaderMaterial({
        uniforms: { uTime: this.smokeTime, uLightColor: this.smokeLight },
        transparent: true,
        depthWrite: false,
        vertexShader: `
          attribute float aSeed;
          uniform float uTime;
          varying float vCycle;
          void main() {
            float cycle = fract(uTime * 0.10 + aSeed);
            vCycle = cycle;
            vec3 p = position;
            p.y += cycle * 6.5;
            p.x += sin(uTime * 0.7 + aSeed * 40.0 + cycle * 5.0) * 0.35 + cycle * 1.8;
            p.z += cos(uTime * 0.5 + aSeed * 31.0) * 0.25 + cycle * 0.8;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            gl_PointSize = (8.0 + cycle * 30.0) * (24.0 / max(1.0, -mv.z));
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          uniform vec3 uLightColor;
          varying float vCycle;
          void main() {
            vec2 uv = gl_PointCoord - 0.5;
            float d = length(uv) * 2.0;
            float alpha = smoothstep(1.0, 0.15, d) * 0.32 * (1.0 - vCycle)
              * (0.35 + 0.65 * smoothstep(0.0, 0.15, vCycle));
            if (alpha < 0.003) discard;
            gl_FragColor = vec4(vec3(0.82, 0.82, 0.80) * uLightColor, alpha);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      });
      const smoke = new THREE.Points(geo, material);
      smoke.name = 'chimney-smoke';
      smoke.frustumCulled = false;
      this.group.add(smoke);
    }
  }

  private buildBoat(): void {
    this.boatGroup.name = 'boat';
    const parts: THREE.BufferGeometry[] = [];

    // Hull, bow wedge and gunwales (forward is +Z).
    this.addPart(parts, new THREE.BoxGeometry(1.7, 0.5, 5.6), '#5d3d24', 0, 0.1, 0);
    this.addPart(parts, new THREE.BoxGeometry(2.4, 0.8, 6.2), '#7c4f2a', 0, 0.55, 0);
    this.addPart(parts, new THREE.BoxGeometry(2.4, 0.8, 2.2), '#7c4f2a', 0, 0.55, 3.4, Math.PI / 4);
    this.addPart(parts, new THREE.BoxGeometry(0.18, 0.25, 6.6), '#5d3d24', -1.15, 1.0, 0.2);
    this.addPart(parts, new THREE.BoxGeometry(0.18, 0.25, 6.6), '#5d3d24', 1.15, 1.0, 0.2);
    this.addPart(parts, new THREE.BoxGeometry(2.0, 0.18, 0.7), '#8a6138', 0, 0.85, -2.2);
    this.addPart(parts, new THREE.BoxGeometry(2.0, 0.18, 0.7), '#8a6138', 0, 0.85, 1.6);
    this.addPart(parts, new THREE.BoxGeometry(0.7, 0.5, 0.15), '#5d3d24', 0, 0.45, -3.2);
    // Mast, boom and lantern post.
    this.addPart(parts, new THREE.CylinderGeometry(0.07, 0.11, 4.6, 6), '#5d3d24', 0, 2.9, 0.55);
    this.addPart(parts, new THREE.CylinderGeometry(0.05, 0.06, 2.9, 6), '#5d3d24', 0, 1.5, -0.85, 0, Math.PI / 2);
    this.addPart(parts, new THREE.CylinderGeometry(0.06, 0.08, 1.6, 6), '#5d3d24', 0, 1.6, -3.0);

    // Triangular sail along the mast, wound both ways so it reads from either side.
    const sailGeo = new THREE.BufferGeometry();
    sailGeo.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 4.9, 0.55, 0, 1.6, 0.55, 0, 1.62, -2.25,
      0, 4.9, 0.55, 0, 1.62, -2.25, 0, 1.6, 0.55,
    ], 3));
    sailGeo.computeVertexNormals();
    this.addPart(parts, sailGeo, '#f2e3c2', 0, 0, 0);

    const hullGeo = mergeGeometries(parts, false);
    if (!hullGeo) throw new Error('Exploration: failed to merge boat geometry');
    const hull = new THREE.Mesh(hullGeo, this.staticMaterial);
    hull.name = 'boat-hull';
    hull.castShadow = true;
    hull.receiveShadow = true;
    this.boatGroup.add(hull);

    const lanternGeo = new THREE.OctahedronGeometry(0.24, 0);
    lanternGeo.scale(1, 1.3, 1);
    const lantern = new THREE.Mesh(
      lanternGeo,
      new THREE.MeshStandardMaterial({
        color: '#ffca7a', emissive: '#ff9d2e', emissiveIntensity: 2.2, roughness: 0.4,
      }),
    );
    lantern.name = 'boat-lantern';
    lantern.position.set(0, 2.45, -3.0);
    this.boatGroup.add(lantern);

    this.boatGroup.position.copy(this.boatPosition);
    this.boatGroup.rotation.y = this.boatYaw;
    this.group.add(this.boatGroup);
  }
}
