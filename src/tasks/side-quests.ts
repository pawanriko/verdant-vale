import * as THREE from 'three';
import type { Progress } from '../core/save.ts';

export interface SideQuestHooks {
  toast(text: string): void;
  award(xp: number, currency: number): void;
}

const RACE_START_DISTANCE = 6;
const RACE_PASS_DISTANCE = 2.8;
const RACE_TIMEOUT_SECONDS = 180;

type RaceState = 'idle' | 'running';

/**
 * Side quests and the wind race, layered over the shared save progress.
 *
 * Quest completion is idempotent via `progress.sideQuests`: each quest id is
 * claimed at most once, even across reloads. Every handler persists after
 * mutating progress, before awarding/toasting, so a saved game never shows a
 * reward that did not also record the underlying find/quest.
 *
 * Race: `raceNext` is the index of the next ring to pass through. Approaching
 * ring 0 within 6 m starts the clock (ring 0 stays the gold target); passing
 * within 2.8 m of `rings[raceNext]` awards 5 XP and advances. Passing the
 * final ring awards the finish bonus, records `raceBest`, and resets to idle
 * with `raceNext` back at 0. Re-running the race is allowed; side quests are
 * not repeatable.
 */
export class SideQuests {
  private readonly scene: THREE.Scene;
  private readonly progress: Progress;
  private readonly persist: () => void;
  private readonly hooks: SideQuestHooks;

  private readonly ringPositions: THREE.Vector3[];
  private readonly ringMeshes: THREE.Mesh[] = [];
  private readonly ringGeometry = new THREE.TorusGeometry(2.2, 0.18, 10, 28);
  private readonly goldMaterial = new THREE.MeshBasicMaterial({ color: '#ffcc55' });
  private readonly paleMaterial = new THREE.MeshBasicMaterial({ color: '#e6dfc4', transparent: true, opacity: 0.82 });
  private readonly lookTarget = new THREE.Vector3();

  private raceState: RaceState = 'idle';
  private raceSuppressed = false;
  private nextRing = 0;
  private raceElapsed = 0;
  private time = 0;
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    raceRingPositions: readonly THREE.Vector3[],
    progress: Progress,
    persist: () => void,
    hooks: SideQuestHooks,
  ) {
    this.scene = scene;
    this.progress = progress;
    this.persist = persist;
    this.hooks = hooks;
    // Copy so later mutation of the caller's vectors cannot move the route.
    this.ringPositions = raceRingPositions.map((position) => position.clone());

    for (let i = 0; i < this.ringPositions.length; i++) {
      const ring = new THREE.Mesh(this.ringGeometry, i === 0 ? this.goldMaterial : this.paleMaterial);
      ring.name = `side-quest-ring-${i}`;
      ring.position.copy(this.ringPositions[i]);
      scene.add(ring);
      this.ringMeshes.push(ring);
    }
    this.syncRings();
  }

  /** Index of the next ring to pass through (0 whenever the race is idle). */
  get raceNext(): number {
    return this.nextRing;
  }

  get raceRunning(): boolean {
    return this.raceState === 'running';
  }

  get raceElapsedSeconds(): number {
    return this.raceElapsed;
  }

  get ringsTotal(): number {
    return this.ringPositions.length;
  }

  /** Cancels a running race with no reward. Exactly one toast per cancel. */
  cancelRace(reason: 'cancel' | 'timeout' = 'cancel'): void {
    if (this.raceState !== 'running') return;
    this.raceState = 'idle';
    this.nextRing = 0;
    this.raceElapsed = 0;
    // Stay cancelled while the player remains at the start ring; approaching
    // again from outside the start radius re-arms the race.
    this.raceSuppressed = true;
    this.syncRings();
    this.hooks.toast(reason === 'timeout'
      ? 'The wind race faded (3 minutes) — return to the golden ring to try again.'
      : 'Wind race cancelled — the rings rest until you return.');
  }

  onNote(id: string): void {
    const added = this.addUnique(this.progress.notes, id);
    const claimed = this.tryClaimQuest('notes', this.uniqueCount(this.progress.notes) >= 3);
    if (!added && !claimed) return;
    this.persist();
    if (claimed) {
      this.hooks.award(120, 60);
      this.hooks.toast('Side quest complete: Keen collector — 3 notes found. (+120 XP, +60 sunshards)');
    }
  }

  onShrine(id: string): void {
    const added = this.addUnique(this.progress.shrines, id);
    const claimed = this.tryClaimQuest('shrines', this.uniqueCount(this.progress.shrines) >= 5);
    if (!added && !claimed) return;
    this.persist();
    if (claimed) {
      this.hooks.award(150, 100);
      this.hooks.toast('Side quest complete: Shrine keeper — 5 shrines lit. (+150 XP, +100 sunshards)');
    }
  }

  /** Route discoveries (rest spots / waymarker ruins / lakes between districts). */
  onRoute(): void {
    const count = this.progress.discoveries.filter(
      d => d.startsWith('rest-') || d.startsWith('route-'),
    ).length;
    const claimed = this.tryClaimQuest('wayfarer', count >= 4);
    if (!claimed) return;
    this.persist();
    this.hooks.award(150, 80);
    this.hooks.toast('Side quest complete: Wayfarer — 4 trail discoveries between districts. (+150 XP, +80 sunshards)');
  }

  onDiscover(id: string): void {
    const added = this.addUnique(this.progress.discoveries, id);
    const claimed = this.tryClaimQuest('explorer', this.uniqueCount(this.progress.discoveries) >= 4);
    if (!added && !claimed) return;
    this.persist();
    if (claimed) {
      this.hooks.award(120, 60);
      this.hooks.toast('Side quest complete: Explorer — 4 discoveries made. (+120 XP, +60 sunshards)');
    }
  }

  onLight(): void {
    // Main calls this on every pickup, including repeats at an already-looted
    // mote. Only the unique lights in progress count, so repeats cannot farm it.
    const claimed = this.tryClaimQuest('gatherer', this.uniqueCount(this.progress.lights) >= 10);
    if (!claimed) return;
    this.persist();
    this.hooks.award(100, 50);
    this.hooks.toast('Side quest complete: Gatherer — 10 lights gathered. (+100 XP, +50 sunshards)');
  }

  update(dt: number, playerPosition: THREE.Vector3): void {
    if (this.disposed) return;
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    this.time += step;
    if (this.ringPositions.length === 0) return;

    if (this.raceState === 'idle') {
      const startDistanceSq = RACE_START_DISTANCE * RACE_START_DISTANCE;
      const startDistSq = this.distanceSq(playerPosition, this.ringPositions[0]);
      if (startDistSq > startDistanceSq) this.raceSuppressed = false;
      if (!this.raceSuppressed && startDistSq <= startDistanceSq) {
        this.raceState = 'running';
        this.nextRing = 0;
        this.raceElapsed = 0;
        this.hooks.toast('Wind race: follow the golden rings — no clock pressure, just the wind.');
      }
    }

    if (this.raceState === 'running') {
      this.raceElapsed += step;
      if (this.raceElapsed > RACE_TIMEOUT_SECONDS) {
        this.cancelRace('timeout');
      } else {
        const passDistanceSq = RACE_PASS_DISTANCE * RACE_PASS_DISTANCE;
        if (this.distanceSq(playerPosition, this.ringPositions[this.nextRing]) <= passDistanceSq) {
          // Per-ring XP is paid once per ring ever (persisted), so repeated
          // race starts cannot farm it.
          const ringId = `ring-${this.nextRing}`;
          if (!this.progress.raceRings.includes(ringId)) {
            this.progress.raceRings.push(ringId);
            this.persist();
            this.hooks.award(5, 0);
          }
          this.nextRing++;
          if (this.nextRing >= this.ringPositions.length) this.finishRace();
        }
      }
    }

    this.syncRings(playerPosition);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const ring of this.ringMeshes) this.scene.remove(ring);
    this.ringMeshes.length = 0;
    this.ringGeometry.dispose();
    this.goldMaterial.dispose();
    this.paleMaterial.dispose();
  }

  private finishRace(): void {
    const elapsed = this.raceElapsed;
    const previousBest = this.progress.raceBest;
    const best = previousBest === null ? elapsed : Math.min(previousBest, elapsed);
    const isRecord = previousBest === null || elapsed < previousBest;
    this.progress.raceBest = best;
    // Repeat-finish rewards are capped (persisted counter): first finish pays
    // full, the next five repeats pay a diminishing bonus, later finishes pay
    // nothing at all — the race can never be farmed for shards/XP forever.
    const paysBonus = previousBest !== null && this.progress.raceBonuses < 5;
    if (paysBonus) this.progress.raceBonuses++;
    this.persist();
    if (previousBest === null) {
      this.hooks.award(100, 50);
      this.hooks.toast(`Wind race complete in ${elapsed.toFixed(1)}s — best ${best.toFixed(1)}s. (+100 XP, +50 sunshards)`);
    } else if (paysBonus && isRecord) {
      this.hooks.award(50, 25);
      this.hooks.toast(`New personal best — ${elapsed.toFixed(1)}s! (+50 XP, +25 sunshards)`);
    } else if (paysBonus) {
      this.hooks.award(10, 5);
      this.hooks.toast(`Wind race complete in ${elapsed.toFixed(1)}s — best ${best.toFixed(1)}s. (+10 XP, +5 sunshards)`);
    } else {
      this.hooks.award(0, 0);
      this.hooks.toast(`Wind race complete in ${elapsed.toFixed(1)}s — best ${best.toFixed(1)}s. The rings rest now; personal bests still count.`);
    }
    this.raceState = 'idle';
    this.nextRing = 0;
    this.raceElapsed = 0;
  }

  private addUnique(list: string[], id: string): boolean {
    if (list.includes(id)) return false;
    list.push(id);
    return true;
  }

  /** Claims a quest id (once) when its threshold is met; the caller persists/awards. */
  private tryClaimQuest(id: string, ready: boolean): boolean {
    if (!ready || this.progress.sideQuests.includes(id)) return false;
    this.progress.sideQuests.push(id);
    return true;
  }

  private uniqueCount(list: readonly string[]): number {
    let count = 0;
    for (let i = 0; i < list.length; i++) {
      if (list.indexOf(list[i]) === i) count++;
    }
    return count;
  }

  private distanceSq(a: THREE.Vector3, b: THREE.Vector3): number {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    const dz = a.z - b.z;
    return dx * dx + dy * dy + dz * dz;
  }

  /**
   * Reuses the scratch target (no per-frame allocation). Each ring faces the
   * next ring along the route; the last ring falls back to the race start
   * (ring 0), or to the player for a single-ring route.
   */
  private syncRings(playerPosition?: THREE.Vector3): void {
    const pulse = 1 + Math.sin(this.time * 3) * 0.12;
    for (let i = 0; i < this.ringMeshes.length; i++) {
      const ring = this.ringMeshes[i];
      ring.material = i === this.nextRing ? this.goldMaterial : this.paleMaterial;
      ring.scale.setScalar(i === this.nextRing ? pulse : 1);

      const nextPosition = this.ringPositions[i + 1];
      if (nextPosition !== undefined) {
        this.lookTarget.copy(nextPosition);
      } else if (this.ringPositions.length > 1) {
        this.lookTarget.copy(this.ringPositions[0]);
      } else if (playerPosition !== undefined) {
        this.lookTarget.copy(playerPosition);
      } else {
        continue;
      }
      if (this.lookTarget.distanceToSquared(ring.position) > 1e-6) ring.lookAt(this.lookTarget);
    }
  }
}
