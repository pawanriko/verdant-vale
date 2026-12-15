import * as THREE from 'three';
import type { Terrain } from './terrain.ts';

/**
 * Traversal layer for the 2 km world (PART 3 follow-up):
 * - **Thermal columns**: visible rising-air shafts near cliffs, the mountain
 *   ring, shrines and along realm routes. Inside one, a gliding traveller is
 *   lifted and cape energy refills.
 * - **Recharge trails**: chains of light motes along each centre→district
 *   route. Touching a mote refills cape energy; motes respawn, so a route can
 *   be flown mostly airborne with zero forced landings.
 *
 * Both systems are cheap: one Points draw for all thermals, one InstancedMesh
 * for all motes, and O(zones + motes) distance checks per fixed step.
 */

export interface ThermalZone {
  x: number;
  z: number;
  radius: number;
  strength: number; // upward acceleration near the core (m/s², player caps at 8)
  baseY: number;
  topY: number;
}

export interface ThermalInfluence {
  lift: number; // set player.tuning.thermalLift
  energyRate: number; // cape units per second to recharge
}

const THERMAL_HEIGHT = 58;
const MOTES_PER_ROUTE_STEP = 55; // metres between trail motes
const MOTE_RESPAWN_S = 18;
const MOTE_REFILL = 0.45;

export class ThermalField {
  readonly group = new THREE.Group();
  readonly zones: ThermalZone[] = [];
  private readonly uniforms = { uTime: { value: 0 } };

  constructor(terrain: Terrain, routeTargets: readonly THREE.Vector3[], shrinePositions: readonly THREE.Vector3[]) {
    this.group.name = 'thermals';

    const addZone = (x: number, z: number, radius: number, strength: number) => {
      const baseY = terrain.heightAt(x, z) + 1.5;
      this.zones.push({ x, z, radius, strength, baseY, topY: baseY + THERMAL_HEIGHT });
    };

    // Route thermals: alternating offsets along each centre→district line so a
    // climbing turn finds the next column without a forced landing.
    for (const target of routeTargets) {
      const dirX = target.x, dirZ = target.z;
      const len = Math.hypot(dirX, dirZ) || 1;
      const ux = dirX / len, uz = dirZ / len;
      const px = -uz, pz = ux; // perpendicular
      for (const [t, off] of [[0.2, 8], [0.42, -10], [0.64, 9], [0.85, -7]] as const) {
        addZone(ux * len * t + px * off, uz * len * t + pz * off, 19, 7.2);
      }
    }

    // Mountain-ring thermals: rising air off the high ring slopes.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.35;
      const r = 760 + ((i * 37) % 5) * 28;
      addZone(Math.cos(a) * r, Math.sin(a) * r, 20, 7.6);
    }

    // Shrine updrafts: kindled shrines breathe warm air.
    for (const s of shrinePositions) addZone(s.x, s.z, 13, 5.2);

    this.buildParticles();
  }

  /** Strongest influence at a world position (0 outside every column). */
  influenceAt(pos: THREE.Vector3): ThermalInfluence {
    let lift = 0;
    let energyRate = 0;
    for (const z of this.zones) {
      const dx = pos.x - z.x;
      const dz = pos.z - z.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > z.radius * z.radius) continue;
      if (pos.y < z.baseY - 4 || pos.y > z.topY + 6) continue;
      const core = Math.sqrt(d2) / z.radius; // 0 centre → 1 edge
      const horizontal = 1 - core * core * 0.75;
      const heightFrac = THREE.MathUtils.clamp((pos.y - z.baseY) / THERMAL_HEIGHT, 0, 1);
      const vertical = heightFrac < 0.1 ? 0.4 + heightFrac * 6 : Math.max(0.25, 1 - (heightFrac - 0.7) / 0.3 * 0.75);
      const value = z.strength * horizontal * vertical;
      if (value > lift) {
        lift = value;
        energyRate = 0.13 * horizontal * vertical;
      }
    }
    return { lift, energyRate };
  }

  updateVisual(time: number): void {
    this.uniforms.uTime.value = time;
  }

  private buildParticles(): void {
    const perZone = 26;
    const positions = new Float32Array(this.zones.length * perZone * 3);
    const seeds = new Float32Array(this.zones.length * perZone);
    let p = 0;
    let s = 0;
    this.zones.forEach((zone, zi) => {
      for (let i = 0; i < perZone; i++) {
        positions[p++] = zone.x;
        positions[p++] = zone.baseY;
        positions[p++] = zone.z;
        seeds[s++] = ((zi * 131 + i * 57) % 100) / 100; // deterministic 0..1
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute('aZone', (() => {
      const arr = new Float32Array(this.zones.length * perZone);
      this.zones.forEach((_zone, zi) => {
        for (let i = 0; i < perZone; i++) arr[zi * perZone + i] = zi;
      });
      return new THREE.BufferAttribute(arr, 1);
    })());
    // Zone centres as uniforms would need a fixed-size array; instead bake the
    // column origin into position (done above) and swirl around it in-shader
    // using a per-point radius encoded in aSeed.
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime;
        varying float vFade;
        void main() {
          float speed = 5.0 + aSeed * 4.0;
          float h = mod(aSeed * 58.0 + uTime * speed, 58.0);
          float frac = h / 58.0;
          float ang = aSeed * 40.0 + uTime * (0.7 + aSeed * 0.5) + frac * 5.0;
          float rad = (2.0 + frac * 9.0) * (0.35 + aSeed * 0.65);
          vec3 pos = position;
          pos.x += cos(ang) * rad;
          pos.z += sin(ang) * rad;
          pos.y += h;
          vFade = (1.0 - frac) * smoothstep(0.0, 0.12, frac);
          vec4 mv = modelViewMatrix * vec4(pos, 1.0);
          gl_PointSize = (140.0 * (0.5 + frac)) / max(1.0, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        varying float vFade;
        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          float a = smoothstep(0.5, 0.05, d) * vFade * 0.5;
          gl_FragColor = vec4(1.0, 0.87, 0.58, a);
        }`,
    });
    const points = new THREE.Points(geo, mat);
    points.name = 'thermal-particles';
    points.frustumCulled = false;
    this.group.add(points);
  }
}

interface Mote {
  pos: THREE.Vector3;
  collected: boolean;
  timer: number;
  phase: number;
}

export class TrailMotes {
  readonly group = new THREE.Group();
  readonly motes: Mote[] = [];
  private readonly mesh: THREE.InstancedMesh;
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  collectedCount = 0;

  constructor(terrain: Terrain, routeTargets: readonly THREE.Vector3[], start: THREE.Vector3) {
    this.group.name = 'recharge-trails';
    for (const target of routeTargets) {
      const len = Math.hypot(target.x - start.x, target.z - start.z);
      const steps = Math.max(4, Math.round(len / MOTES_PER_ROUTE_STEP));
      for (let i = 1; i < steps; i++) {
        const t = i / steps;
        const x = start.x + (target.x - start.x) * t;
        const z = start.z + (target.z - start.z) * t;
        // Motes ride ~9 m above the ground (smoothed by sampling ahead too).
        const y = (terrain.heightAt(x, z) + terrain.heightAt(x + 8, z) + terrain.heightAt(x, z + 8)) / 3 + 9;
        this.motes.push({ pos: new THREE.Vector3(x, y, z), collected: false, timer: 0, phase: (i * 1.37 + target.x * 0.01) % (Math.PI * 2) });
      }
    }
    const geo = new THREE.SphereGeometry(0.42, 10, 8);
    const mat = new THREE.MeshStandardMaterial({
      color: '#ffdf9e', emissive: '#ffc966', emissiveIntensity: 2.2, roughness: 0.4, metalness: 0,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, this.motes.length));
    this.mesh.name = 'trail-motes';
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    this.refreshInstances(0, true);
  }

  reset(): void {
    for (const m of this.motes) { m.collected = false; m.timer = 0; }
    this.collectedCount = 0;
    this.refreshInstances(0, true);
  }

  /** Fixed-step: collect + respawn. `onCollect` refills the traveller's cape. */
  update(dt: number, playerPos: THREE.Vector3, onCollect: (amount: number) => void): void {
    let dirty = false;
    for (const m of this.motes) {
      if (m.collected) {
        m.timer -= dt;
        if (m.timer <= 0) { m.collected = false; dirty = true; }
        continue;
      }
      const dx = playerPos.x - m.pos.x;
      const dy = playerPos.y - m.pos.y;
      const dz = playerPos.z - m.pos.z;
      if (dx * dx + dy * dy + dz * dz < 49) { // within 7 m
        m.collected = true;
        m.timer = MOTE_RESPAWN_S;
        this.collectedCount++;
        onCollect(MOTE_REFILL);
        dirty = true;
      }
    }
    if (dirty) this.refreshInstances(0, false);
  }

  updateVisual(time: number): void {
    this.refreshInstances(time, false);
  }

  private refreshInstances(time: number, _snap: boolean): void {
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      const bob = Math.sin(time * 2 + m.phase) * 0.35;
      const scale = m.collected ? 0.35 : 1;
      this.dummy.position.set(m.pos.x, m.pos.y + bob, m.pos.z);
      this.dummy.scale.setScalar(scale);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.color.set(m.collected ? '#6b5636' : '#ffdf9e');
      this.mesh.setColorAt(i, this.color);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
