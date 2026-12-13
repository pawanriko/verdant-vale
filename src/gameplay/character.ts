import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp } from '../core/noise.ts';

/**
 * Procedural low-poly traveller.
 *
 * No GLB, no rig import, no retargeting: the character is built from primitives
 * with real hip/knee/shoulder/elbow pivots and animated by hand. That keeps the
 * download at zero bytes and removes the biggest asset-pipeline failure mode
 * for a browser game.
 *
 * Every part is vertex-coloured and merged per moving segment, so the whole
 * character costs 9 body meshes plus one deforming botanical cape.
 * Phase 2 can swap the visual for a GLB while keeping this update() contract.
 *
 * The group origin is the centre of the 1.8 m capsule collider, so feet sit at
 * y = -0.9 and the head tops out at +0.9. Forward is -Z.
 */

const HIP_Y = -0.12;
export type FlightMode = 'ground' | 'fall' | 'glide' | 'fly';

const PALETTE = {
  jacket: '#3f6f66',
  pants: '#39404c',
  boot: '#2b2620',
  skin: '#c08558',
  hair: '#33241b',
  pack: '#7a5230',
  belt: '#4d3520',
};

const characterMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.88,
  metalness: 0,
  flatShading: true,
});

interface MovingPart {
  pivot: THREE.Group;
  elbow?: THREE.Group;
}

export class Traveller {
  readonly group = new THREE.Group();

  private readonly chest = new THREE.Group();
  private readonly legs: MovingPart[] = [];
  private readonly arms: MovingPart[] = [];

  private phase = 0;
  private gait = 0;
  private time = 0;
  private airborne = false;
  private landing = 0;
  private flight = 0;
  private sitting = 0;
  private collection = 0;
  private readonly capeMaterial = new THREE.MeshStandardMaterial({
    color: '#79a892', vertexColors: true, roughness: 0.95,
    side: THREE.DoubleSide, emissive: '#dca654',
  });
  private readonly capeGeometry = new THREE.BufferGeometry();
  private capeRest = new Float32Array();

  constructor() {
    this.group.name = 'traveller';

    this.chest.position.y = HIP_Y;
    this.group.add(this.chest);

    this.chest.add(this.buildBody());
    this.buildArms();
    this.buildLegs();
    this.buildCape();
  }

  // ------------------------------------------------------------------ build

  private buildBody(): THREE.Mesh {
    const torso = tinted(new THREE.CylinderGeometry(0.19, 0.22, 0.56, 7), PALETTE.jacket);
    torso.translate(0, 0.3, 0);

    const belt = tinted(new THREE.CylinderGeometry(0.225, 0.225, 0.07, 7), PALETTE.belt);
    belt.translate(0, 0.04, 0);

    const bag = tinted(new THREE.IcosahedronGeometry(0.16, 1), PALETTE.pack);
    bag.rotateX(-0.08);
    bag.translate(0, 0.34, 0.2);

    const roll = tinted(new THREE.CylinderGeometry(0.025, 0.04, 0.22, 5), PALETTE.jacket);
    roll.rotateZ(Math.PI * 0.5);
    roll.translate(0, 0.52, 0.21);

    const neck = tinted(new THREE.CylinderGeometry(0.07, 0.08, 0.09, 6), PALETTE.skin);
    neck.translate(0, 0.6, 0);

    const head = tinted(new THREE.IcosahedronGeometry(0.155, 1), PALETTE.skin);
    head.scale(0.92, 1.05, 0.95);
    head.translate(0, 0.73, 0);

    // Open hood: the forward hemisphere remains uncovered, not a face mask.
    const cap = tinted(new THREE.SphereGeometry(0.205, 12, 8, 0, Math.PI), PALETTE.jacket);
    cap.scale(1.05, 1.2, 1);
    cap.translate(0, 0.74, 0.015);
    const hoodRim = tinted(new THREE.TorusGeometry(0.185, 0.025, 4, 12), '#c69a51');
    hoodRim.scale(1, 1.18, 1);
    hoodRim.translate(0, 0.74, -0.035);

    const mesh = new THREE.Mesh(
      mergeOrThrow([torso, belt, bag, roll, neck, head, cap, hoodRim], 'body'),
      characterMaterial,
    );
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildArms(): void {
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.235, 0.48, 0);
      this.chest.add(shoulder);

      const upper = new THREE.Mesh(
        tinted(new THREE.CylinderGeometry(0.062, 0.055, 0.3, 6), PALETTE.jacket).translate(0, -0.15, 0),
        characterMaterial,
      );
      upper.castShadow = true;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.y = -0.3;
      shoulder.add(elbow);

      const fore = tinted(new THREE.CylinderGeometry(0.05, 0.045, 0.27, 6), PALETTE.jacket).translate(
        0,
        -0.135,
        0,
      );
      const hand = tinted(new THREE.IcosahedronGeometry(0.055, 0), PALETTE.skin).translate(0, -0.29, 0);

      const lower = new THREE.Mesh(mergeOrThrow([fore, hand], 'forearm'), characterMaterial);
      lower.castShadow = true;
      elbow.add(lower);

      this.arms.push({ pivot: shoulder, elbow });
    }
  }

  private buildLegs(): void {
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * 0.115, HIP_Y, 0);
      this.group.add(hip);

      const thigh = new THREE.Mesh(
        tinted(new THREE.CylinderGeometry(0.085, 0.07, 0.38, 6), PALETTE.pants).translate(0, -0.19, 0),
        characterMaterial,
      );
      thigh.castShadow = true;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.y = -0.38;
      hip.add(knee);

      const shin = tinted(new THREE.CylinderGeometry(0.07, 0.055, 0.36, 6), PALETTE.pants).translate(
        0,
        -0.18,
        0,
      );
      const foot = tinted(new THREE.BoxGeometry(0.13, 0.09, 0.24), PALETTE.boot);
      foot.translate(0, -0.39, -0.045);

      const lower = new THREE.Mesh(mergeOrThrow([shin, foot], 'shin'), characterMaterial);
      lower.castShadow = true;
      knee.add(lower);

      this.legs.push({ pivot: hip, elbow: knee });
    }
  }

  private buildCape(): void {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const edge = new THREE.Color('#d6ae63');
    const leaf = new THREE.Color('#ffffff');
    // Seven separate tapered lobes share one draw call (147 vertices, 168 triangles).
    for (let petal = 0; petal < 7; petal++) {
      const angle = (petal / 6 - 0.5) * 2.3;
      const start = positions.length / 3;
      for (let row = 0; row <= 6; row++) {
        const t = row / 6;
        const width = 0.025 + Math.sin(Math.PI * t) * 0.15;
        for (let column = -1; column <= 1; column++) {
          const spread = 0.19 + t * 0.43;
          positions.push(
            Math.sin(angle) * spread + Math.cos(angle) * column * width,
            0.53 - t * (0.79 + Math.cos(angle) * 0.12),
            Math.cos(angle) * spread + 0.045 - Math.sin(angle) * column * width,
          );
          const color = column === 0 && row < 6 ? leaf : edge;
          colors.push(color.r, color.g, color.b);
        }
        if (row < 6) for (let column = 0; column < 2; column++) {
          const a = start + row * 3 + column;
          indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
        }
      }
    }
    this.capeRest = new Float32Array(positions);
    this.capeGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    this.capeGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    this.capeGeometry.setIndex(indices);
    this.capeGeometry.computeVertexNormals();
    this.capeGeometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.2, 0.4), 2);
    const cape = new THREE.Mesh(this.capeGeometry, this.capeMaterial);
    cape.castShadow = true;
    cape.receiveShadow = true;
    this.chest.add(cape);
  }

  setCapeColor(hex: string): void {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Cape color must be #RRGGBB');
    this.capeMaterial.color.set(hex);
  }

  playCollectFeedback(): void { this.collection = 1; }

  // --------------------------------------------------------------- animate

  update(
    dt: number, speed: number, grounded: boolean, verticalVelocity: number,
    flightMode: FlightMode = grounded ? 'ground' : 'fall', resting = false,
  ): void {
    dt = clamp(dt, 0, 0.1);
    this.time += dt;
    if (grounded && this.airborne) this.landing = 1;
    this.airborne = !grounded;
    this.landing *= Math.exp(-dt * 9);
    this.collection *= Math.exp(-dt * 4);
    const blend = 1 - Math.exp(-dt * 7);
    this.flight += ((flightMode === 'glide' || flightMode === 'fly' ? 1 : 0) - this.flight) * blend;
    this.sitting += ((resting && grounded ? 1 : 0) - this.sitting) * blend;
    const targetGait = clamp(speed / 6.6, 0, 1);
    this.gait += (targetGait - this.gait) * Math.min(1, dt * 9);

    // Stride frequency rises with speed; ~2 steps/s walking, ~3.6 running.
    // Speed-driven foot timing is what stops the character ice-skating.
    const strideHz = 1.7 + this.gait * 1.9;
    if (grounded) {
      this.phase += dt * strideHz * Math.PI * 2 * (speed > 0.2 ? 1 : 0.35);
      if (this.phase > Math.PI * 2) this.phase -= Math.PI * 2;
    } else {
      this.phase += dt * 1.6;
    }

    const swing = Math.sin(this.phase);
    const swingB = Math.sin(this.phase + Math.PI);
    const lift = this.gait;

    // Legs: hip swing plus a knee that folds on the trailing half of the stride.
    const hipL = grounded ? swing * (0.62 * lift) : -0.55 - clamp(verticalVelocity * 0.04, -0.2, 0.35);
    const hipR = grounded ? swingB * (0.62 * lift) : 0.42;
    const kneeL = grounded
      ? -Math.max(0, -swing) * (1.05 * lift) - 0.06 - Math.max(0, swing) * 0.12 * lift
      : -0.85;
    const kneeR = grounded
      ? -Math.max(0, -swingB) * (1.05 * lift) - 0.06 - Math.max(0, swingB) * 0.12 * lift
      : -0.55;

    this.damp(this.legs[0].pivot.rotation, 'x', THREE.MathUtils.lerp(hipL, 1.35, this.sitting), dt, 14);
    this.damp(this.legs[1].pivot.rotation, 'x', THREE.MathUtils.lerp(hipR, 1.35, this.sitting), dt, 14);
    this.damp((this.legs[0].elbow as THREE.Group).rotation, 'x', kneeL, dt, 16);
    this.damp((this.legs[1].elbow as THREE.Group).rotation, 'x', kneeR, dt, 16);

    // Arms counter-swing; a small elbow bend stops them reading as sticks.
    const armL = grounded ? swingB * (0.5 * lift) : -0.9;
    const armR = grounded ? swing * (0.5 * lift) : -0.55;
    this.damp(this.arms[0].pivot.rotation, 'x', armL, dt, 12);
    this.damp(this.arms[1].pivot.rotation, 'x', armR, dt, 12);

    for (const arm of this.arms) {
      const target = grounded ? -0.18 - this.gait * 0.55 : -0.75;
      this.damp((arm.elbow as THREE.Group).rotation, 'x', target, dt, 12);
    }
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const flap = flightMode === 'fly' ? Math.sin(this.time * 4.5) * 0.16 : 0;
      this.damp(this.arms[i].pivot.rotation, 'z', side * (0.08 + this.flight * (1.1 + flap)), dt, 8);
      this.damp(this.legs[i].pivot.rotation, 'z', side * this.sitting * 0.35, dt, 8);
      this.legs[i].pivot.position.y = HIP_Y - this.sitting * 0.43 - this.landing * 0.07;
    }

    // Whole-body bob + forward lean. Bob runs at twice stride frequency because
    // every step compresses the body once.
    const bob = grounded ? Math.abs(Math.sin(this.phase)) * 0.045 * this.gait : 0.02;
    const breathe = Math.sin(this.time * 1.8) * 0.006;
    this.chest.position.y = HIP_Y + bob + breathe - this.sitting * 0.43 - this.landing * 0.07;
    this.damp(this.chest.rotation, 'x', (grounded ? -0.02 - this.gait * 0.14 : -0.1) - this.flight * 0.3, dt, 8);
    this.capeMaterial.emissiveIntensity = this.collection * 0.6;
    const positions = this.capeGeometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const x = this.capeRest[i * 3];
      const y = this.capeRest[i * 3 + 1];
      const z = this.capeRest[i * 3 + 2];
      const t = (i % 21 - i % 3) / 18;
      const ripple = Math.sin(this.time * (3 + this.gait * 4) - t * 5 + x * 6);
      positions.setXYZ(i, x * (1 + this.flight * t * 1.1),
        y + this.flight * t * 0.62 + ripple * t * 0.025,
        z + t * (this.gait * 0.16 + this.flight * 0.25 + ripple * 0.045));
    }
    positions.needsUpdate = true;
    this.capeGeometry.computeVertexNormals();
  }

  private damp(target: THREE.Euler, axis: 'x' | 'z', value: number, dt: number, rate: number): void {
    target[axis] += (value - target[axis]) * (1 - Math.exp(-dt * rate));
  }
}

// ------------------------------------------------------------------ helpers

/** Bakes a flat colour into the geometry as vertex colours. */
function tinted(source: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const geo = source.index ? source.toNonIndexed() : source;
  geo.deleteAttribute('uv');

  const base = new THREE.Color(color);
  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = base.r;
    colors[i * 3 + 1] = base.g;
    colors[i * 3 + 2] = base.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

function mergeOrThrow(parts: THREE.BufferGeometry[], label: string): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  if (!merged) throw new Error(`character: failed to merge ${label}`);
  return merged;
}
