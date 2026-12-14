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

export type CharacterVariant = 'sprout' | 'wanderer' | 'starling' | 'stonekeeper';

export type Accessory = 'none' | 'leaf-crown' | 'lantern' | 'scarf' | 'staff';

export interface TravellerAppearance {
  variant: CharacterVariant;
  outfit: string;
  hair: string;
  accessory: Accessory;
  capeColor: string;
}

/**
 * Per-variant defaults. `wanderer` preserves the original traveller palette
 * (jacket `#3f6f66`, hair `#33241b`) at unit scale; the other variants trade
 * stature for silhouette: sprout is small, starling is tall/slim, and the
 * stonekeeper is broad/heavy.
 */
export const CHARACTER_PRESETS: Record<
  CharacterVariant,
  { outfit: string; hair: string; scale: [number, number, number] }
> = {
  sprout: { outfit: '#6fae5a', hair: '#8a5a33', scale: [0.8, 0.85, 0.8] },
  wanderer: { outfit: '#3f6f66', hair: '#33241b', scale: [1, 1, 1] },
  starling: { outfit: '#3e5c76', hair: '#1f2a44', scale: [0.92, 1.07, 0.92] },
  stonekeeper: { outfit: '#716c5f', hair: '#a39d92', scale: [1.15, 1.02, 1.15] },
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
  private collectT = 0;
  private readonly capeMaterial = new THREE.MeshStandardMaterial({
    color: '#79a892', vertexColors: true, roughness: 0.95,
    side: THREE.DoubleSide, emissive: '#dca654',
  });
  private readonly capeGeometry = new THREE.BufferGeometry();
  private capeRest = new Float32Array();

  private bodyMesh: THREE.Mesh | null = null;

  private appearanceState: TravellerAppearance = {
    variant: 'wanderer',
    outfit: CHARACTER_PRESETS.wanderer.outfit,
    hair: CHARACTER_PRESETS.wanderer.hair,
    accessory: 'none',
    // Matches the cape material's initial colour below.
    capeColor: '#79a892',
  };

  // Accessory groups. Only one is visible at a time (see setAccessory).
  // Leaf crown and scarf ride on the chest; lantern and staff hang from the
  // right elbow pivot and are re-attached whenever the arms are rebuilt.
  private readonly leafCrown = new THREE.Group();
  private readonly lantern = new THREE.Group();
  private readonly scarf = new THREE.Group();
  private readonly staff = new THREE.Group();
  private readonly scarfMaterial = new THREE.MeshStandardMaterial({
    color: '#3f6f66', roughness: 0.95, metalness: 0, flatShading: true,
  });
  private readonly lanternGlassMaterial = new THREE.MeshStandardMaterial({
    color: '#ffb85c', emissive: '#ff9a2e', emissiveIntensity: 1.6,
    roughness: 0.4, metalness: 0, flatShading: true,
  });
  private readonly lanternMetalMaterial = new THREE.MeshStandardMaterial({
    color: '#3a332b', roughness: 0.6, metalness: 0.25, flatShading: true,
  });

  constructor() {
    this.group.name = 'traveller';

    this.chest.position.y = HIP_Y;
    this.group.add(this.chest);

    this.bodyMesh = this.buildBody();
    this.chest.add(this.bodyMesh);
    this.buildArms();
    this.buildLegs();
    this.buildCape();

    this.buildLeafCrown();
    this.buildScarf();
    this.buildLantern();
    this.buildStaff();
    this.attachHandAccessories();
    this.applyVariantScale();
    this.applyAccessoryVisibility();
    this.updateScarfColor();
  }

  // ------------------------------------------------------------------ build

  /** Per-variant silhouette factors (proportions beyond the group scale). */
  private variantFactors(): {
    torsoW: number; torsoH: number; headS: number; armR: number; armLen: number;
    legR: number; hipX: number; shoulderX: number; hood: 'leaf' | 'round' | 'point' | 'beard';
  } {
    switch (this.appearanceState.variant) {
      case 'sprout': return { torsoW: 1.18, torsoH: 0.9, headS: 1.14, armR: 0.9, armLen: 0.85, legR: 0.95, hipX: 0.105, shoulderX: 0.215, hood: 'leaf' };
      case 'starling': return { torsoW: 0.82, torsoH: 1.15, headS: 0.92, armR: 0.8, armLen: 1.15, legR: 0.8, hipX: 0.1, shoulderX: 0.2, hood: 'point' };
      case 'stonekeeper': return { torsoW: 1.35, torsoH: 0.95, headS: 1.05, armR: 1.35, armLen: 0.95, legR: 1.3, hipX: 0.14, shoulderX: 0.27, hood: 'beard' };
      default: return { torsoW: 1, torsoH: 1, headS: 1, armR: 1, armLen: 1, legR: 1, hipX: 0.115, shoulderX: 0.235, hood: 'round' };
    }
  }

  private buildBody(): THREE.Mesh {
    const palette = paletteFor(this.appearanceState.outfit, this.appearanceState.hair);
    const f = this.variantFactors();

    const torso = tinted(new THREE.CylinderGeometry(0.19 * f.torsoW, 0.22 * f.torsoW, 0.56 * f.torsoH, 7), palette.jacket);
    torso.translate(0, 0.3 * f.torsoH, 0);

    const belt = tinted(new THREE.CylinderGeometry(0.225 * f.torsoW, 0.225 * f.torsoW, 0.07, 7), palette.belt);
    belt.translate(0, 0.04, 0);

    const bag = tinted(new THREE.IcosahedronGeometry(0.16, 1), palette.pack);
    bag.rotateX(-0.08);
    bag.translate(0, 0.34, 0.2);

    const roll = tinted(new THREE.CylinderGeometry(0.025, 0.04, 0.22, 5), palette.jacket);
    roll.rotateZ(Math.PI * 0.5);
    roll.translate(0, 0.52, 0.21);

    const neck = tinted(new THREE.CylinderGeometry(0.07, 0.08, 0.09, 6), palette.skin);
    neck.translate(0, 0.6, 0);

    const head = tinted(new THREE.IcosahedronGeometry(0.155, 1), palette.skin);
    head.scale(0.92 * f.headS, 1.05 * f.headS, 0.95 * f.headS);
    head.translate(0, 0.73, 0);

    // Open hood: the forward hemisphere remains uncovered, not a face mask.
    const cap = tinted(new THREE.SphereGeometry(0.205, 12, 8, 0, Math.PI), palette.jacket);
    cap.scale(1.05 * f.headS, 1.2 * f.headS, f.headS);
    cap.translate(0, 0.74, 0.015);
    const hoodRim = tinted(new THREE.TorusGeometry(0.185, 0.025, 4, 12), palette.trim);
    hoodRim.scale(f.headS, 1.18 * f.headS, 1);
    hoodRim.translate(0, 0.74, -0.035);

    const parts = [torso, belt, bag, roll, neck, head, cap, hoodRim];

    // Hair tufts fan over the front/top of the head, clear of the hood's
    // back shell, so the hair colour has a visible silhouette. Tuft entries
    // are [x, y, z, tiltX, tiltZ] in chest space.
    const tufts: Array<[number, number, number, number, number]> = [
      [0, 0.885, -0.085, -0.55, 0],
      [-0.075, 0.865, -0.065, -0.45, 0.45],
      [0.075, 0.865, -0.065, -0.45, -0.45],
      [-0.045, 0.905, -0.015, -0.15, 0.25],
      [0.045, 0.905, -0.015, -0.15, -0.25],
    ];
    for (const [x, y, z, tiltX, tiltZ] of tufts) {
      const tuft = tinted(new THREE.ConeGeometry(0.038, 0.15, 5), palette.hair);
      tuft.translate(0, 0.05, 0);
      tuft.rotateX(tiltX);
      tuft.rotateZ(tiltZ);
      tuft.translate(x, y, z);
      parts.push(tuft);
    }

    // Variant-defining headwear silhouettes.
    if (f.hood === 'leaf') {
      for (const [lx, tilt] of [[-0.09, 0.5], [0, 0.1], [0.09, -0.5]] as Array<[number, number]>) {
        const leaf = tinted(new THREE.ConeGeometry(0.055, 0.24, 5), '#5d9276');
        leaf.translate(0, 0.1, 0);
        leaf.rotateZ(tilt);
        leaf.translate(lx, 0.9 * f.headS, 0.02);
        parts.push(leaf);
      }
    } else if (f.hood === 'point') {
      const point = tinted(new THREE.ConeGeometry(0.1, 0.38, 7), palette.jacket);
      point.rotateX(0.35);
      point.translate(0, 0.98 * f.headS, 0.06);
      parts.push(point);
    } else if (f.hood === 'beard') {
      const beard = tinted(new THREE.ConeGeometry(0.13, 0.3, 7), palette.hair);
      beard.rotateX(Math.PI);
      beard.translate(0, 0.58 * f.headS, -0.13);
      parts.push(beard);
      const brow = tinted(new THREE.BoxGeometry(0.2, 0.05, 0.06), palette.hair);
      brow.translate(0, 0.82 * f.headS, -0.14);
      parts.push(brow);
    }

    const mesh = new THREE.Mesh(mergeOrThrow(parts, 'body'), characterMaterial);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  private buildArms(): void {
    // Detach hand-held accessories first so they survive the rebuild (and are
    // never disposed with the old arm geometry); attachHandAccessories()
    // re-parents them onto the new right elbow afterwards.
    this.staff.removeFromParent();
    this.lantern.removeFromParent();
    // Preserve the current pose across a rebuild so a colour change does not
    // snap the arms back to rest for a frame.
    const previous = this.arms.map((arm) => ({
      pivot: arm.pivot.rotation.clone(),
      elbow: (arm.elbow as THREE.Group).rotation.clone(),
    }));
    for (const arm of this.arms) {
      this.chest.remove(arm.pivot);
      disposeMeshGeometries(arm.pivot);
    }
    this.arms.length = 0;

    const palette = paletteFor(this.appearanceState.outfit, this.appearanceState.hair);
    const f = this.variantFactors();
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * f.shoulderX, 0.48, 0);
      this.chest.add(shoulder);

      const upper = new THREE.Mesh(
        tinted(new THREE.CylinderGeometry(0.062 * f.armR, 0.055 * f.armR, 0.3 * f.armLen, 6), palette.jacket)
          .translate(0, -0.15 * f.armLen, 0),
        characterMaterial,
      );
      upper.castShadow = true;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.y = -0.3 * f.armLen;
      shoulder.add(elbow);

      const fore = tinted(new THREE.CylinderGeometry(0.05 * f.armR, 0.045 * f.armR, 0.27 * f.armLen, 6), palette.jacket).translate(
        0,
        -0.135 * f.armLen,
        0,
      );
      const hand = tinted(new THREE.IcosahedronGeometry(0.055, 0), palette.skin).translate(0, -0.29 * f.armLen, 0);

      const lower = new THREE.Mesh(mergeOrThrow([fore, hand], 'forearm'), characterMaterial);
      lower.castShadow = true;
      elbow.add(lower);

      this.arms.push({ pivot: shoulder, elbow });
    }

    this.arms.forEach((arm, i) => {
      const prev = previous[i];
      if (!prev) return;
      arm.pivot.rotation.copy(prev.pivot);
      (arm.elbow as THREE.Group).rotation.copy(prev.elbow);
    });
  }

  private buildLegs(): void {
    // Preserve the current pose across a rebuild (see buildArms).
    const previous = this.legs.map((leg) => ({
      pivot: leg.pivot.rotation.clone(),
      elbow: (leg.elbow as THREE.Group).rotation.clone(),
    }));
    for (const leg of this.legs) {
      this.group.remove(leg.pivot);
      disposeMeshGeometries(leg.pivot);
    }
    this.legs.length = 0;

    const palette = paletteFor(this.appearanceState.outfit, this.appearanceState.hair);
    const f = this.variantFactors();
    for (const side of [-1, 1]) {
      const hip = new THREE.Group();
      hip.position.set(side * f.hipX, HIP_Y, 0);
      this.group.add(hip);

      const thigh = new THREE.Mesh(
        tinted(new THREE.CylinderGeometry(0.085 * f.legR, 0.07 * f.legR, 0.38, 6), palette.pants).translate(0, -0.19, 0),
        characterMaterial,
      );
      thigh.castShadow = true;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.y = -0.38;
      hip.add(knee);

      const shin = tinted(new THREE.CylinderGeometry(0.07 * f.legR, 0.055 * f.legR, 0.36, 6), palette.pants).translate(
        0,
        -0.18,
        0,
      );
      const foot = tinted(new THREE.BoxGeometry(0.13, 0.09, 0.24), palette.boot);
      foot.translate(0, -0.39, -0.045);

      const lower = new THREE.Mesh(mergeOrThrow([shin, foot], 'shin'), characterMaterial);
      lower.castShadow = true;
      knee.add(lower);

      this.legs.push({ pivot: hip, elbow: knee });
    }

    this.legs.forEach((leg, i) => {
      const prev = previous[i];
      if (!prev) return;
      leg.pivot.rotation.copy(prev.pivot);
      (leg.elbow as THREE.Group).rotation.copy(prev.elbow);
    });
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

  // -------------------------------------------------------------- accessories

  private buildLeafCrown(): void {
    this.leafCrown.name = 'leaf-crown';
    const parts: THREE.BufferGeometry[] = [];

    const band = tinted(new THREE.TorusGeometry(0.175, 0.022, 5, 14), '#6b4a2b');
    band.rotateX(Math.PI / 2);
    parts.push(band);

    // Seven leaves tilted radially outward, alternating shades. Tilting +X
    // sends the cone tip towards +Z; rotateY(angle) then points that tilt
    // along (sin(angle), 0, cos(angle)), matching each leaf's ring position.
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2;
      const leaf = tinted(
        new THREE.ConeGeometry(0.045, 0.16, 5),
        i % 2 === 0 ? '#5da65f' : '#3e7d46',
      );
      leaf.translate(0, 0.07, 0);
      leaf.rotateX(0.55);
      leaf.rotateY(angle);
      leaf.translate(Math.sin(angle) * 0.165, 0, Math.cos(angle) * 0.165);
      parts.push(leaf);
    }

    const mesh = new THREE.Mesh(mergeOrThrow(parts, 'leaf crown'), characterMaterial);
    mesh.name = 'leaf-crown';
    mesh.castShadow = true;
    this.leafCrown.position.set(0, 0.835, -0.005);
    this.leafCrown.rotation.x = -0.1;
    this.leafCrown.add(mesh);
    this.chest.add(this.leafCrown);
  }

  private buildScarf(): void {
    this.scarf.name = 'scarf';
    const wrap = new THREE.TorusGeometry(0.15, 0.055, 6, 14);
    wrap.rotateX(Math.PI / 2);

    // Tail hangs down the front of the chest (forward is -Z).
    const tail = new THREE.BoxGeometry(0.12, 0.3, 0.045);
    tail.rotateX(0.08);
    tail.translate(0.07, -0.18, -0.195);
    const tailEnd = new THREE.BoxGeometry(0.13, 0.06, 0.05);
    tailEnd.rotateX(0.08);
    tailEnd.translate(0.07, -0.32, -0.21);

    const mesh = new THREE.Mesh(mergePlain([wrap, tail, tailEnd], 'scarf'), this.scarfMaterial);
    mesh.name = 'scarf';
    mesh.castShadow = true;
    this.scarf.position.set(0, 0.595, 0);
    this.scarf.add(mesh);
    this.chest.add(this.scarf);
  }

  private buildLantern(): void {
    this.lantern.name = 'lantern';
    // Group origin is the grip point in the right hand; the lantern hangs
    // below it. Frame parts merge into one mesh, the glass is a second one.
    const handle = new THREE.TorusGeometry(0.045, 0.011, 5, 10, Math.PI);
    handle.translate(0, -0.055, 0);
    const topCap = new THREE.CylinderGeometry(0.035, 0.065, 0.045, 6);
    topCap.translate(0, -0.075, 0);
    const bottomCap = new THREE.CylinderGeometry(0.065, 0.05, 0.04, 6);
    bottomCap.translate(0, -0.235, 0);
    const frameParts: THREE.BufferGeometry[] = [handle, topCap, bottomCap];
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2;
      const bar = new THREE.BoxGeometry(0.014, 0.13, 0.014);
      bar.translate(Math.sin(angle) * 0.06, -0.155, Math.cos(angle) * 0.06);
      frameParts.push(bar);
    }
    const frame = new THREE.Mesh(mergePlain(frameParts, 'lantern frame'), this.lanternMetalMaterial);
    frame.name = 'lantern';
    frame.castShadow = true;

    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.052, 0.058, 0.12, 6).translate(0, -0.155, 0),
      this.lanternGlassMaterial,
    );
    glass.name = 'lantern-glass';

    this.lantern.add(frame, glass);
  }

  private buildStaff(): void {
    this.staff.name = 'staff';
    // Group origin is the grip in the right hand. The shaft runs along the
    // forearm axis: its foot lands near the ground when the arm hangs down.
    const shaft = tinted(new THREE.CylinderGeometry(0.021, 0.027, 1.15, 6), '#7a5230');
    shaft.translate(0, -0.03, 0);
    const grip = tinted(new THREE.CylinderGeometry(0.031, 0.031, 0.1, 6), '#4d3520');
    const gripLow = tinted(new THREE.CylinderGeometry(0.031, 0.031, 0.07, 6), '#4d3520');
    gripLow.translate(0, -0.16, 0);
    const pommel = tinted(new THREE.IcosahedronGeometry(0.045, 0), '#dca654');
    pommel.translate(0, 0.575, 0);
    const parts = [shaft, grip, gripLow, pommel];
    for (const side of [-1, 1]) {
      const leaf = tinted(new THREE.ConeGeometry(0.032, 0.11, 5), '#5da65f');
      leaf.translate(0, 0.05, 0);
      leaf.rotateZ(-side * 0.6);
      leaf.translate(side * 0.025, 0.6, 0);
      parts.push(leaf);
    }

    const mesh = new THREE.Mesh(mergeOrThrow(parts, 'staff'), characterMaterial);
    mesh.name = 'staff';
    mesh.castShadow = true;
    this.staff.add(mesh);
  }

  /**
   * Parents the hand-held accessories onto the current right elbow pivot.
   * Called after buildArms() (initial build and every rebuild), because the
   * elbow group is recreated each time; THREE's add() first detaches the
   * accessories from the disposed elbow.
   */
  private attachHandAccessories(): void {
    const rightElbow = this.arms[1]?.elbow as THREE.Group | undefined;
    if (!rightElbow) return;
    rightElbow.add(this.lantern);
    rightElbow.add(this.staff);
    this.lantern.position.set(0.06, -0.3, -0.05);
    this.staff.position.set(0.075, -0.28, -0.015);
    this.staff.rotation.set(0.04, 0, -0.07);
  }

  // ---------------------------------------------------------------- appearance

  /** Current appearance. Returns a copy; mutate it via the setters below. */
  get appearance(): TravellerAppearance {
    return { ...this.appearanceState };
  }

  /**
   * Applies a partial appearance. Supplying `variant` loads that variant's
   * preset outfit/hair and scale, then any explicit `outfit`/`hair` in the
   * same call overrides the preset. Invalid `#RRGGBB` colours and unknown
   * variant/accessory values are ignored. Body, arms and legs are rebuilt
   * only when the effective outfit or hair colour actually changes; the cape
   * mesh and its animation state are never touched by a rebuild.
   */
  setAppearance(partial: Partial<TravellerAppearance>): void {
    if (!partial) return;
    const prevOutfit = this.appearanceState.outfit;
    const prevHair = this.appearanceState.hair;

    if (partial.variant !== undefined && isCharacterVariant(partial.variant)) {
      this.appearanceState.variant = partial.variant;
      const preset = CHARACTER_PRESETS[partial.variant];
      this.appearanceState.outfit = preset.outfit;
      this.appearanceState.hair = preset.hair;
      this.applyVariantScale();
    }

    if (isValidHexColor(partial.outfit)) this.appearanceState.outfit = partial.outfit;
    if (isValidHexColor(partial.hair)) this.appearanceState.hair = partial.hair;
    if (partial.capeColor !== undefined && isValidHexColor(partial.capeColor)) {
      this.capeMaterial.color.set(partial.capeColor);
      this.appearanceState.capeColor = partial.capeColor;
    }
    if (partial.accessory !== undefined && isAccessory(partial.accessory)) {
      this.appearanceState.accessory = partial.accessory;
    }

    const outfitOrHairChanged =
      !isSameColor(prevOutfit, this.appearanceState.outfit) ||
      !isSameColor(prevHair, this.appearanceState.hair);
    if (outfitOrHairChanged) this.rebuildCharacter();
    this.applyAccessoryVisibility();
  }

  /** Switches variant, loading its preset outfit/hair and applying its scale. */
  setCharacterVariant(variant: CharacterVariant): void {
    if (!isCharacterVariant(variant)) return;
    this.setAppearance({ variant });
  }

  /** Sets the outfit colour (`#RRGGBB`); invalid values are ignored. */
  setOutfitColor(hex: string): void {
    if (!isValidHexColor(hex)) return;
    const prev = this.appearanceState.outfit;
    this.appearanceState.outfit = hex;
    if (!isSameColor(prev, hex)) this.rebuildCharacter();
  }

  /** Sets the hair colour (`#RRGGBB`); invalid values are ignored. */
  setHairColor(hex: string): void {
    if (!isValidHexColor(hex)) return;
    const prev = this.appearanceState.hair;
    this.appearanceState.hair = hex;
    if (!isSameColor(prev, hex)) this.rebuildCharacter();
  }

  /** Shows exactly one accessory (`'none'` hides them all). */
  setAccessory(accessory: Accessory): void {
    if (!isAccessory(accessory)) return;
    this.appearanceState.accessory = accessory;
    this.applyAccessoryVisibility();
  }

  private applyVariantScale(): void {
    const [x, y, z] = CHARACTER_PRESETS[this.appearanceState.variant].scale;
    this.group.scale.set(x, y, z);
  }

  private applyAccessoryVisibility(): void {
    const active = this.appearanceState.accessory;
    this.leafCrown.visible = active === 'leaf-crown';
    this.lantern.visible = active === 'lantern';
    this.scarf.visible = active === 'scarf';
    this.staff.visible = active === 'staff';
  }

  private updateScarfColor(): void {
    this.scarfMaterial.color.set(mixedColor(this.appearanceState.outfit, '#dca654', 0.22));
  }

  /**
   * Rebuilds body, arms and legs from the current outfit/hair palette. The
   * cape (mesh, geometry, material and animation state) is deliberately left
   * untouched, and arm/leg poses are carried over by buildArms/buildLegs.
   */
  private rebuildCharacter(): void {
    if (this.bodyMesh) {
      this.chest.remove(this.bodyMesh);
      this.bodyMesh.geometry.dispose();
    }
    this.bodyMesh = this.buildBody();
    this.chest.add(this.bodyMesh);

    this.buildArms();
    this.buildLegs();
    this.attachHandAccessories();
    this.updateScarfColor();
  }

  setCapeColor(hex: string): void {
    if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Cape color must be #RRGGBB');
    this.capeMaterial.color.set(hex);
    this.appearanceState.capeColor = hex;
  }

  playCollectFeedback(): void {
    this.collection = 1;
    this.collectT = 1;
  }

  // --------------------------------------------------------------- animate

  update(
    dt: number, speed: number, grounded: boolean, verticalVelocity: number,
    flightMode: FlightMode = grounded ? 'ground' : 'fall', resting = false, seated = false,
    windX = 0, windZ = 0,
  ): void {
    dt = clamp(dt, 0, 0.1);
    // Compensate variant group scaling so feet stay on the capsule bottom.
    this.group.position.y += (CHARACTER_PRESETS[this.appearanceState.variant].scale[1] - 1) * 0.9;
    this.time += dt;
    if (grounded && this.airborne) this.landing = 1;
    this.airborne = !grounded;
    this.landing *= Math.exp(-dt * 9);
    this.collection *= Math.exp(-dt * 4);
    if (this.collectT > 0) this.collectT = Math.max(0, this.collectT - dt / 0.55);
    const blend = 1 - Math.exp(-dt * 7);
    this.flight += ((flightMode === 'glide' || flightMode === 'fly' ? 1 : 0) - this.flight) * blend;
    this.sitting += (((resting && grounded) || seated ? 1 : 0) - this.sitting) * blend;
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
    // The collect gesture folds into the damp targets (never added after
    // damping, which would accumulate into a spin): right arm raises forward.
    const collectK = this.collectT > 0 ? Math.sin((1 - this.collectT) * Math.PI) : 0;
    const armL = grounded ? swingB * (0.5 * lift) : -0.9;
    const armR = (grounded ? swing * (0.5 * lift) : -0.55) + 1.2 * collectK;
    this.damp(this.arms[0].pivot.rotation, 'x', armL, dt, 12);
    this.damp(this.arms[1].pivot.rotation, 'x', armR, dt, 12);

    for (const arm of this.arms) {
      const target = grounded ? -0.18 - this.gait * 0.55 : -0.75;
      this.damp((arm.elbow as THREE.Group).rotation, 'x', target, dt, 12);
    }
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1;
      const flap = flightMode === 'fly' ? Math.sin(this.time * 4.5) * 0.16 : 0;
      this.damp(this.arms[i].pivot.rotation, 'z',
        side * (0.08 + this.flight * (1.1 + flap)) + (i === 1 ? -0.45 * collectK : 0), dt, 8);
      this.damp(this.legs[i].pivot.rotation, 'z', side * this.sitting * 0.35, dt, 8);
      this.legs[i].pivot.position.y = HIP_Y - this.sitting * 0.43 - this.landing * 0.07;
    }

    // Whole-body bob + forward lean. Bob runs at twice stride frequency because
    // every step compresses the body once.
    const bob = grounded ? Math.abs(Math.sin(this.phase)) * 0.045 * this.gait : 0.02;
    const breathe = Math.sin(this.time * 1.8) * 0.006;
    this.chest.position.y = HIP_Y + bob + breathe - this.sitting * 0.43 - this.landing * 0.07 + collectK * 0.05;
    this.damp(this.chest.rotation, 'x', (grounded ? -0.02 - this.gait * 0.14 : -0.1) - this.flight * 0.3, dt, 8);
    this.capeMaterial.emissiveIntensity = this.collection * 0.6;
    const windMag = Math.min(3, Math.hypot(windX, windZ));
    const positions = this.capeGeometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const x = this.capeRest[i * 3];
      const y = this.capeRest[i * 3 + 1];
      const z = this.capeRest[i * 3 + 2];
      const t = (i % 21 - i % 3) / 18;
      const ripple = Math.sin(this.time * (3 + this.gait * 4) - t * 5 + x * 6);
      // Wind streams the cape sideways/downstream in proportion to live gusts.
      const flutter = Math.sin(this.time * 6.5 - t * 7 + x * 5 + z * 4) * t * 0.035 * (0.4 + windMag);
      positions.setXYZ(i, x * (1 + this.flight * t * 1.1) + flutter + windZ * t * 0.05,
        y + this.flight * t * 0.62 + ripple * t * 0.025 - windMag * t * 0.012,
        z + t * (this.gait * 0.16 + this.flight * 0.25 + ripple * 0.045) + windX * t * 0.04);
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

/** Merges geometries for a plain (non-vertex-coloured) material. */
function mergePlain(parts: THREE.BufferGeometry[], label: string): THREE.BufferGeometry {
  const prepared = parts.map((part) => {
    const geo = part.index ? part.toNonIndexed() : part;
    geo.deleteAttribute('uv');
    return geo;
  });
  return mergeOrThrow(prepared, label);
}

/** Disposes geometries under `root` (materials are shared and kept alive). */
function disposeMeshGeometries(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) mesh.geometry.dispose();
  });
}

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;

function isValidHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_COLOR_RE.test(value);
}

/** Case-insensitive `#RRGGBB` comparison (both inputs are validated first). */
function isSameColor(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

const CHARACTER_VARIANT_SET: ReadonlySet<string> = new Set(Object.keys(CHARACTER_PRESETS));

function isCharacterVariant(value: unknown): value is CharacterVariant {
  return typeof value === 'string' && CHARACTER_VARIANT_SET.has(value);
}

const ACCESSORY_SET: ReadonlySet<string> = new Set<Accessory>([
  'none',
  'leaf-crown',
  'lantern',
  'scarf',
  'staff',
]);

function isAccessory(value: unknown): value is Accessory {
  return typeof value === 'string' && ACCESSORY_SET.has(value);
}

function mixedColor(from: string, to: string, t: number): string {
  const color = new THREE.Color(from).lerp(new THREE.Color(to), t);
  return `#${color.getHexString()}`;
}

function shadedColor(hex: string, factor: number): string {
  const color = new THREE.Color(hex);
  color.multiplyScalar(factor);
  return `#${color.getHexString()}`;
}

interface CharacterPalette {
  jacket: string;
  pants: string;
  boot: string;
  skin: string;
  hair: string;
  pack: string;
  belt: string;
  trim: string;
}

/**
 * Derives the full body/arm/leg palette from the outfit and hair colours.
 * The outfit drives jacket/hood/sleeves directly and, darkened and blended
 * towards slate/brown, the trousers, boots, belt and pack; the trim stays a
 * muted gold. Skin is constant so outfit changes do not repaint the face.
 */
function paletteFor(outfit: string, hair: string): CharacterPalette {
  return {
    jacket: outfit,
    pants: mixedColor(shadedColor(outfit, 0.72), '#39404c', 0.55),
    boot: mixedColor(shadedColor(outfit, 0.4), '#2b2620', 0.55),
    skin: '#c08558',
    hair,
    pack: mixedColor(outfit, '#7a5230', 0.48),
    belt: mixedColor(shadedColor(outfit, 0.55), '#4d3520', 0.5),
    trim: mixedColor(outfit, '#c69a51', 0.45),
  };
}
