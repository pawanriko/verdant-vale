import * as THREE from 'three';
import {
  CAPES, PROFILE_PRESETS, SaveStore, sanitizeProfile, blankThread,
  type Cape, type Profile,
} from '../core/save.ts';
import type { Terrain } from '../world/terrain.ts';
import { riverSurfaceY } from '../world/river-path.ts';
import type { Player } from '../gameplay/player.ts';
import type { Traveller } from '../gameplay/character.ts';
import type { CollectBursts } from '../vfx/collect-burst.ts';

export interface Landmark {
  id: 'lantern' | 'spirit' | 'bell' | 'star';
  name: string;
  area: string;
  position: THREE.Vector3;
  object: THREE.Group;
}
export type JourneyEvent = 'light' | 'task' | 'bell';
/** Progress is authoritative here; UI only reads it and sends interaction intent. */
export class Journey {
  readonly save: SaveStore;
  readonly landmarks: Landmark[] = [];
  readonly lights: THREE.Vector3[] = [];
  readonly spiritPosition = new THREE.Vector3();
  message = 'Follow the golden seeds to the meadow lantern.';
  objective = '';
  area = 'Hearth Meadow';
  onEvent: (event: JourneyEvent) => void = () => {};
  private readonly motes: THREE.InstancedMesh;
  private readonly cooldown: number[] = [];
  private readonly spirit: THREE.Group;
  private guiding = false;
  private messageTime = 7;
  private readonly matrix = new THREE.Object3D();
  private readonly glow = new THREE.MeshBasicMaterial({ color: '#ffe0a0' });
  private readonly stone = new THREE.MeshLambertMaterial({ color: '#b8bb9a' });
  private readonly brass = new THREE.MeshStandardMaterial({ color: '#cfa864', roughness: .6 });
  private readonly lastSafe = new THREE.Vector3();
  private readonly terrain: Terrain;
  private readonly player: Player;
  private readonly traveller: Traveller;
  private readonly bursts?: CollectBursts;

  constructor(
    scene: THREE.Scene, terrain: Terrain,
    player: Player, traveller: Traveller, bursts?: CollectBursts, save = new SaveStore(),
  ) {
    this.save = save;
    this.terrain = terrain;
    this.player = player;
    this.traveller = traveller;
    this.bursts = bursts;
    const spawn = terrain.findSpawn();
    const dry = (x: number, z: number) => {
      for (let i = 0; i < 30 && terrain.heightAt(x, z) < riverSurfaceY(z) + 2; i++) x += 3;
      return new THREE.Vector3(x, terrain.heightAt(x, z), z);
    };
    const start = dry(spawn.x + 9, spawn.z - 12);
    const home = dry(spawn.x + 65, spawn.z + 62);
    const ridge = dry(190, -180);
    const garden = dry(275, -265);
    for (const [id, name, area, position] of [
      ['lantern', 'Seed lantern', 'Hearth Meadow', start],
      ['spirit', 'Seed spirit home', 'Reedwater Bend', home],
      ['bell', 'Wind bell', 'Bellweather Ridge', ridge],
      ['star', 'Evening star', 'Cloud Garden', garden],
    ] as const) {
      const object = this.buildLandmark(id);
      object.position.copy(position);
      scene.add(object);
      this.landmarks.push({ id, name, area, position, object });
    }
    this.lastSafe.copy(spawn).y += 1;
    this.spiritPosition.copy(start).add(new THREE.Vector3(7, 1.4, 6));
    this.spirit = new THREE.Group();
    const body = new THREE.Mesh(new THREE.OctahedronGeometry(.42), this.glow);
    body.scale.set(.8, 1.5, .8);
    this.spirit.add(body);
    const wing = new THREE.Mesh(new THREE.TorusGeometry(.7, .035, 4, 24), this.brass);
    wing.rotation.x = .5;
    this.spirit.add(wing);
    scene.add(this.spirit);
    // A continuous, ground-accessible route: no progression reward gates its own fuel.
    const waypoints = [spawn, start, home, ridge, garden];
    for (let route = 0; route < waypoints.length - 1; route++) {
      const a = waypoints[route], b = waypoints[route + 1];
      const count = Math.max(4, Math.ceil(a.distanceTo(b) / 12));
      for (let i = 1; i <= count; i++) {
        const p = a.clone().lerp(b, i / count);
        p.y = Math.max(terrain.heightAt(p.x, p.z), riverSurfaceY(p.z)) + 1.5;
        this.lights.push(p);
      }
    }
    // Final suspended star requires a short flight from the garden landing.
    const star = this.landmarks[3];
    star.object.getObjectByName('star')!.position.y = 7;
    this.motes = new THREE.InstancedMesh(new THREE.OctahedronGeometry(.22), this.glow, this.lights.length);
    this.motes.frustumCulled = false;
    this.motes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.motes.name = 'light-seeds';
    scene.add(this.motes);
    this.applyProfile();
    this.syncCompleted();
  }

  get lightCount(): number { return this.save.progress.lights.length; }
  get completed(): number { return this.save.progress.tasks.length; }
  get availableCapes(): Cape[] {
    return ['scarlet', 'fern', ...(this.done('spirit') || this.save.progress.cosmeticsOwned.includes('amber') ? ['amber'] : []), ...(this.done('star') || this.save.progress.cosmeticsOwned.includes('dusk') ? ['dusk'] : []),
      ...(this.save.progress.cosmeticsOwned.includes('comet') ? ['comet'] : [])] as Cape[];
  }
  showMessage(text: string): void { this.say(text); }
  selectCape(cape: Cape): void {
    if (!this.availableCapes.includes(cape)) return;
    this.save.progress.cape = cape;
    this.traveller.setCapeColor(CAPES[cape]);
    this.save.persist();
  }
  get profile(): Profile { return this.save.progress.profile; }
  applyProfile(): void {
    const profile = this.save.progress.profile;
    this.traveller.setAppearance({
      variant: profile.character,
      outfit: profile.outfit,
      hair: profile.hair,
      accessory: profile.accessory,
      capeColor: CAPES[this.save.progress.cape],
    });
  }
  updateProfile(partial: Partial<Profile>): void {
    const merged = { ...this.save.progress.profile, ...partial };
    if (partial.character && partial.character !== this.save.progress.profile.character &&
        partial.outfit === undefined && partial.hair === undefined) {
      const preset = PROFILE_PRESETS[partial.character];
      merged.outfit = preset.outfit;
      merged.hair = preset.hair;
    }
    this.save.progress.profile = sanitizeProfile(merged);
    this.applyProfile();
    this.save.persist();
  }
  resetProgress(): void {
    this.save.progress.lights = [];
    this.save.progress.tasks = [];
    this.save.progress.thread = blankThread();
    this.save.progress.cape = 'scarlet';
    this.save.progress.realm = 'valley';
    this.save.progress.realmsVisited = ['valley'];
    this.save.progress.xp = 0;
    this.save.progress.currency = 0;
    this.save.progress.materials = { feather: 0, bloom: 0, stone: 0 };
    this.save.progress.talents = { swift: 0, wings: 0, deepLight: 0 };
    this.save.progress.gear = { windCharm: false, stoneBoots: false, secondWind: false };
    this.save.progress.shrines = [];
    this.save.progress.notes = [];
    this.save.progress.discoveries = [];
    this.save.progress.sideQuests = [];
    this.save.progress.raceBest = null;
    this.save.progress.raceRings = [];
    this.save.progress.raceBonuses = 0;
    this.save.progress.waypoint = null;
    this.save.progress.position = null;
    this.save.progress.cosmeticsOwned = ['fern'];
    this.save.progress.loot = [];
    this.guiding = false;
    this.spiritPosition.copy(this.landmarks[0].position).add(new THREE.Vector3(7, 1.4, 6));
    this.applyProfile();
    this.syncCompleted();
    this.say('Follow the golden seeds to the meadow lantern.');
    this.save.persist();
  }
  private done(id: string): boolean { return this.save.progress.tasks.includes(id); }
  private say(text: string): void { this.message = text; this.messageTime = 4.5; }

  update(dt: number, time: number, interact: boolean): void {
    const pos = this.player.position;
    const target = this.landmarks[Math.min(this.completed, 3)];
    this.messageTime -= dt;
    if (this.messageTime <= 0) this.message = '';
    // The garden is an actual gated region, clearly marked by its arch and HUD.
    const garden = this.landmarks[3].position;
    const distanceToGarden = Math.hypot(pos.x - garden.x, pos.z - garden.z);
    if (!this.done('bell') && distanceToGarden < 24) {
      this.player.teleport(this.lastSafe.x, this.lastSafe.y, this.lastSafe.z);
      this.say('Cloud Garden is resting. Ring the ridge bell to open its winds.');
    } else if (distanceToGarden > 30 && this.player.isGrounded) this.lastSafe.copy(pos);
    const nearest = [...this.landmarks].sort((a, b) => a.position.distanceToSquared(pos) - b.position.distanceToSquared(pos))[0];
    this.area = nearest.area;
    let promptPosition = target.position;
    if (target.id === 'spirit' && !this.guiding) promptPosition = this.spiritPosition;
    if (target.id === 'star') promptPosition = target.position.clone().add(new THREE.Vector3(0, 7, 0));
    const distance = pos.distanceTo(promptPosition);
    this.objective = this.completed === 4 ? 'The wind gardens are awake. Wander freely.'
      : target.id === 'lantern' && this.lightCount < 3 ? `Gather light ${this.lightCount}/3 · Seed lantern ${Math.ceil(distance)} m`
        : target.id === 'spirit' && this.guiding ? `Guide the seed spirit home · ${Math.ceil(pos.distanceTo(target.position))} m`
          : `${distance < 4 ? 'E · ' : ''}${target.id === 'spirit' ? 'Meet the seed spirit' : target.name} · ${Math.ceil(distance)} m`;
    for (let i = 0; i < this.lights.length; i++) {
      const p = this.lights[i];
      this.cooldown[i] = Math.max(0, (this.cooldown[i] ?? 0) - dt);
      const collected = this.save.progress.lights.includes(`light-${i}`);
      if (this.cooldown[i] === 0 && pos.distanceToSquared(p) < 5) {
        if (!collected) {
          this.save.progress.lights.push(`light-${i}`);
          this.save.persist();
          this.onEvent('light');
        }
        this.player.rechargeCape(.35);
        this.traveller.playCollectFeedback();
        this.bursts?.emit(p.x, p.y, p.z, '#ffd98a', 16, 2.2, 0.7);
        this.cooldown[i] = 18;
      }
      this.matrix.position.copy(p);
      this.matrix.position.y += Math.sin(time * 1.7 + i) * .18;
      this.matrix.rotation.y = time * .5 + i;
      this.matrix.scale.setScalar(this.cooldown[i] > 0 ? 0 : collected ? .6 : 1);
      this.matrix.updateMatrix();
      this.motes.setMatrixAt(i, this.matrix.matrix);
    }
    this.motes.instanceMatrix.needsUpdate = true;
    this.spirit.visible = this.done('lantern') && !this.done('spirit');
    if (this.guiding && this.spirit.visible) {
      const separation = this.spiritPosition.distanceTo(pos);
      if (separation > 2 && separation < 28) {
        const desired = pos.clone();
        desired.y = Math.max(this.terrain.heightAt(pos.x, pos.z) + 1.4, pos.y);
        this.spiritPosition.lerp(desired, 1 - Math.exp(-dt * 1.1));
      }
      if (separation >= 28) this.objective = 'Your seed spirit is waiting · return to its glow';
      if (this.spiritPosition.distanceTo(this.landmarks[1].position) < 5 && pos.distanceTo(this.landmarks[1].position) < 6) {
        this.finish('spirit', 'The seed spirit is home. Amber cape unlocked.');
        this.guiding = false;
      }
    }
    this.spirit.position.copy(this.spiritPosition);
    this.spirit.position.y += Math.sin(time * 2) * .18;
    this.spirit.rotation.y = time * .6;
    if (interact && this.completed < 4) {
      if (distance >= 4) this.say('Follow the golden seeds toward your next landmark.');
      else if (target.id === 'lantern') {
        if (this.lightCount < 3) this.say('Gather three golden seeds to kindle the lantern.');
        else this.finish('lantern', 'The seed lantern wakes. A lost spirit calls nearby.');
      } else if (target.id === 'spirit') {
        this.guiding = true;
        this.say('Walk with the seed spirit to its garden. Stay near its glow.');
      } else if (target.id === 'bell') this.finish('bell', 'The wind bell sings. Cloud Garden is open.');
      else this.finish('star', 'You brought the evening star home. Dusk cape unlocked.');
    }
    const star = this.landmarks[3].object.getObjectByName('star')!;
    star.rotation.y = time * .6;
    star.rotation.z = Math.sin(time) * .15;
  }

  private finish(id: string, text: string): void {
    if (this.done(id)) return;
    this.save.progress.tasks.push(id);
    this.save.persist();
    this.player.rechargeCape(1);
    this.traveller.playCollectFeedback();
    this.bursts?.emit(this.player.position.x, this.player.position.y + 1.2, this.player.position.z, '#ffe6a8', 34, 3.2, 1.0);
    this.say(text);
    this.onEvent(id === 'bell' ? 'bell' : 'task');
    this.syncCompleted();
  }
  private syncCompleted(): void {
    for (const landmark of this.landmarks) {
      const glow = landmark.object.getObjectByName('beacon') as THREE.Mesh;
      glow.visible = this.done(landmark.id);
    }
  }
  private buildLandmark(id: Landmark['id']): THREE.Group {
    const group = new THREE.Group();
    const base = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 3, .45, 12), this.stone);
    base.position.y = .2;
    group.add(base);
    for (const side of [-1, 1]) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(.25, .4, 3.4, 7), this.stone);
      pillar.position.set(side * 1.7, 1.9, 0);
      group.add(pillar);
    }
    const arch = new THREE.Mesh(new THREE.TorusGeometry(1.7, .24, 5, 16, Math.PI), this.brass);
    arch.position.y = 3.5;
    group.add(arch);
    const centerpiece = new THREE.Mesh(id === 'bell'
      ? new THREE.CylinderGeometry(.4, .85, 1.2, 12, 1, true)
      : id === 'star' ? new THREE.OctahedronGeometry(.8) : new THREE.DodecahedronGeometry(.55), this.brass);
    centerpiece.name = id === 'star' ? 'star' : 'centerpiece';
    centerpiece.position.y = 2.4;
    group.add(centerpiece);
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(.3, 8, 6), this.glow);
    beacon.position.y = 3.8;
    beacon.name = 'beacon';
    group.add(beacon);
    group.name = `landmark-${id}`;
    return group;
  }
}
