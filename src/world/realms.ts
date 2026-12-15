import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp } from '../core/noise.ts';
import type { Terrain } from './terrain.ts';
import { riverCenterX, riverSurfaceY } from './river-path.ts';
import type { RealmAmbience } from './sky-cycle.ts';

export type RealmId = 'valley' | 'snow' | 'desert' | 'floating';

export interface RealmDefinition {
  id: RealmId;
  name: string;
  tagline: string;
  portalPosition: THREE.Vector3;
  spawnPosition: THREE.Vector3;
  ambience: RealmAmbience;
}

export interface PortalTraveller {
  position: THREE.Vector3;
  teleport(x: number, y: number, z: number): void;
}

/**
 * Four realms laid over the one existing heightfield.
 *
 * Layout budget: 22 render meshes in total (3 per portal, one merged dressing
 * mesh per ground realm plus the snow lake sheet, and seven island meshes),
 * sharing a single vertex-colour material for all opaque dressing. Physics is
 * deliberately sparse: pillar cylinders (8), fountain cylinders (2) and island
 * top cylinders (7) only - dressing props are visual only.
 */
export class RealmPortals {
  readonly group = new THREE.Group();
  readonly definitions: RealmDefinition[];
  current: RealmId = 'valley';
  onTravel?: (realm: RealmDefinition) => void;

  private readonly world: RAPIER.World;
  private readonly groundBody: RAPIER.RigidBody;
  private readonly opaqueMaterial = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });
  private readonly colliders: RAPIER.Collider[] = [];
  private readonly fountainJets: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  private readonly portals: PortalEntry[] = [];
  private readonly islands: IslandEntry[] = [];
  private disposed = false;

  constructor(
    scene: THREE.Scene,
    terrain: Terrain,
    world: RAPIER.World,
    groundBody: RAPIER.RigidBody,
  ) {
    this.world = world;
    this.groundBody = groundBody;
    this.group.name = 'realm-portals';

    const layouts = this.planLayouts(terrain);
    this.definitions = layouts.map((layout) => ({
      id: layout.id,
      name: REALM_INFO[layout.id].name,
      tagline: REALM_INFO[layout.id].tagline,
      portalPosition: layout.portalPosition.clone(),
      spawnPosition: layout.spawnPosition.clone(),
      ambience: { ...REALM_INFO[layout.id].ambience },
    }));

    const stoneGeometry = buildPortalStoneGeometry();
    const ringGeometry = new THREE.TorusGeometry(1.85, 0.17, 10, 30);
    const discGeometry = new THREE.CircleGeometry(1.68, 30);

    for (const layout of layouts) {
      const definition = this.definitions.find((d) => d.id === layout.id)!;
      this.buildPortal(definition, layout.yaw, stoneGeometry, ringGeometry, discGeometry);
      if (layout.id === 'valley') this.buildValley(layout, terrain);
      else if (layout.id === 'snow') this.buildSnow(layout, terrain);
      else if (layout.id === 'desert') this.buildDesert(layout, terrain);
      else this.buildFloating(layout, terrain);
    }

    scene.add(this.group);
  }

  /** Sets the active realm without teleporting; unknown ids are ignored. */
  setCurrent(id: RealmId): void {
    if (this.definitions.some((d) => d.id === id)) this.current = id;
  }

  /** Teleports the traveller to a realm spawn, then notifies listeners. */
  travelTo(id: RealmId, player: PortalTraveller): boolean {
    if (this.disposed) return false;
    const definition = this.definitions.find((d) => d.id === id);
    if (!definition || !player || typeof player.teleport !== 'function') return false;
    this.current = id;
    player.teleport(definition.spawnPosition.x, definition.spawnPosition.y, definition.spawnPosition.z);
    this.onTravel?.(definition);
    return true;
  }

  /**
   * Pulses every portal, bobs the floating islands, and - when `interact` is
   * pressed within 4.5 m (horizontal) of a portal - travels onward to the next
   * realm in the valley -> snow -> desert -> floating cycle. The portal the
   * player actually touches decides the departure realm. Returns true when a
   * trip happened this call.
   */
  update(time: number, player: PortalTraveller, interact: boolean): boolean {
    if (this.disposed || !player?.position) return false;
    const t = Number.isFinite(time) ? time : 0;

    // Fountain jets pulse like pouring water.
    for (const jet of this.fountainJets) {
      jet.mesh.scale.y = 1 + Math.sin(t * 9 + jet.phase) * 0.16;
      (jet.mesh.material as THREE.MeshBasicMaterial).opacity = 0.52 + Math.sin(t * 13 + jet.phase) * 0.16;
    }

    // Islands and the floating portal stay put: their Rapier colliders are
    // static, so any vertical bob would desync feet from the disc tops.
    for (const portal of this.portals) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + portal.phase);
      portal.ring.scale.setScalar(1 + pulse * 0.045);
      portal.disc.scale.setScalar(1 + pulse * 0.06);
      portal.discMaterial.opacity = 0.32 + pulse * 0.22;
    }

    if (!interact) return false;

    let sourceIndex = -1;
    let bestDistanceSq = Infinity;
    for (let i = 0; i < this.definitions.length; i++) {
      const portal = this.definitions[i].portalPosition;
      const dx = player.position.x - portal.x;
      const dz = player.position.z - portal.z;
      const horizontalSq = dx * dx + dz * dz;
      if (
        horizontalSq <= 4.5 * 4.5 &&
        Math.abs(player.position.y - portal.y) <= 4.5 &&
        horizontalSq < bestDistanceSq
      ) {
        bestDistanceSq = horizontalSq;
        sourceIndex = i;
      }
    }
    if (sourceIndex < 0) return false;

    const destination = this.definitions[(sourceIndex + 1) % this.definitions.length];
    return this.travelTo(destination.id, player);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    for (const collider of this.colliders) this.world.removeCollider(collider, false);
    this.colliders.length = 0;
    this.portals.length = 0;
    this.islands.length = 0;

    this.group.removeFromParent();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    this.group.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        geometries.add(object.geometry);
        const mats = Array.isArray(object.material) ? object.material : [object.material];
        for (const mat of mats) materials.add(mat);
      }
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    this.opaqueMaterial.dispose();
    this.group.clear();
  }

  // ------------------------------------------------------------------ layout

  private planLayouts(terrain: Terrain): RealmLayout[] {
    const spawn = terrain.findSpawn();
    const clearing = { x:spawn.x, z:spawn.z, radius:17 };
    const valleyYaw = REALM_INFO.valley.yaw;
    const valleyPortal = this.findSafeSpot(terrain, 8, 8, 150, {
      minRiverDistance: 52,
      avoid:[clearing],
      heightBand: [3, 34],
    });
    const valleyFountain = this.findSafeSpot(terrain, valleyPortal.x - 11, valleyPortal.z + 8, 20, {
      minRiverDistance: 44,
      heightBand: [3, 34],
      avoid: [clearing,{ x: valleyPortal.x, z: valleyPortal.z, radius: 8 }],
    });
    const valleySpawn = this.spawnNear(terrain, valleyPortal, valleyYaw, {
      heightBand: [3, 34],
      avoid: [{ x: valleyFountain.x, z: valleyFountain.z, radius: 4.5 }],
    });

    const snowYaw = REALM_INFO.snow.yaw;
    const snowPortal = this.findSafeSpot(terrain, -500, -500, 140, {
      minRiverDistance: 44,
      heightBand: [24, 95],
    });
    const lakeCentre = this.findSafeSpot(terrain, snowPortal.x + 18, snowPortal.z - 13, 24, {
      minRiverDistance: 44,
      heightBand: [24, 95],
      avoid: [{ x: snowPortal.x, z: snowPortal.z, radius: 21 }],
    });
    const snowSpawn = this.spawnNear(terrain, snowPortal, snowYaw, {
      heightBand: [24, 95],
      avoid: [{ x: lakeCentre.x, z: lakeCentre.z, radius: 16 }],
    });

    const desertYaw = REALM_INFO.desert.yaw;
    const desertPortal = this.findSafeSpot(terrain, 500, 500, 140, {
      minRiverDistance: 44,
      heightBand: [0, 42],
    });
    const oasisCentre = this.findSafeSpot(terrain, desertPortal.x - 16, desertPortal.z + 12, 24, {
      minRiverDistance: 44,
      heightBand: [0, 42],
      avoid: [{ x: desertPortal.x, z: desertPortal.z, radius: 9 }],
    });
    const desertSpawn = this.spawnNear(terrain, desertPortal, desertYaw, {
      heightBand: [0, 42],
      avoid: [{ x: oasisCentre.x, z: oasisCentre.z, radius: 8.5 }],
    });

    const floatingYaw = REALM_INFO.floating.yaw;
    const islandAnchor = this.findSafeSpot(terrain, -500, 500, 140, {
      minRiverDistance: 44,
      heightBand: [0, 65],
    });
    const largest = ISLANDS[0];
    const islandTopY = islandAnchor.y + largest.altitude;
    const floatingPortal = new THREE.Vector3(islandAnchor.x, islandTopY + 0.18, islandAnchor.z);
    const floatingSpawn = new THREE.Vector3(
      floatingPortal.x + Math.sin(floatingYaw) * 7,
      floatingPortal.y + 1.05,
      floatingPortal.z + Math.cos(floatingYaw) * 7,
    );

    return [
      {
        id: 'valley',
        yaw: valleyYaw,
        portalPosition: valleyPortal,
        spawnPosition: valleySpawn,
        fountainPosition: valleyFountain,
      },
      {
        id: 'snow',
        yaw: snowYaw,
        portalPosition: snowPortal,
        spawnPosition: snowSpawn,
        lakePosition: lakeCentre,
      },
      {
        id: 'desert',
        yaw: desertYaw,
        portalPosition: desertPortal,
        spawnPosition: desertSpawn,
        oasisPosition: oasisCentre,
      },
      {
        id: 'floating',
        yaw: floatingYaw,
        portalPosition: floatingPortal,
        spawnPosition: floatingSpawn,
        islandAnchor,
      },
    ];
  }

  /** Spawn spot a short walk in front of a portal, on dry flat terrain. */
  private spawnNear(
    terrain: Terrain,
    portal: THREE.Vector3,
    yaw: number,
    options: SafeSearchOptions = {},
  ): THREE.Vector3 {
    const spot = this.findSafeSpot(
      terrain,
      portal.x + Math.sin(yaw) * 6.5,
      portal.z + Math.cos(yaw) * 6.5,
      16,
      {
        ...options,
        avoid: [
          { x: portal.x, z: portal.z, radius: 5.8 },
          ...(options.avoid ?? []),
        ],
      },
    );
    spot.y += 1.05; // capsule-centre height above the surface, as in main.ts spawns
    return spot;
  }

  /**
   * Deterministic golden-spiral search for a dry, flat spot inside the map bounds.
   * River proximity, exclusion discs and a preferred height band are soft
   * penalties, so a usable point is always returned even on awkward terrain.
   */
  private findSafeSpot(
    terrain: Terrain,
    preferredX: number,
    preferredZ: number,
    searchRadius: number,
    options: SafeSearchOptions = {},
  ): THREE.Vector3 {
    const bound = Math.max(0, terrain.size * 0.5 - 30);
    const samples = options.samples ?? 520;
    let bestX = clamp(preferredX, -bound, bound);
    let bestZ = clamp(preferredZ, -bound, bound);
    let bestY = terrain.heightAt(bestX, bestZ);
    let bestScore = -Infinity;

    for (let i = 0; i < samples; i++) {
      const angle = i * 2.399963;
      const r = searchRadius * Math.sqrt((i + 1) / samples);
      const x = clamp(preferredX + Math.cos(angle) * r, -bound, bound);
      const z = clamp(preferredZ + Math.sin(angle) * r, -bound, bound);
      const h = terrain.heightAt(x, z);
      if (h < riverSurfaceY(z) + 1.8) continue; // dry only

      const slope =
        Math.abs(terrain.heightAt(x + 3, z) - h) +
        Math.abs(terrain.heightAt(x - 3, z) - h) +
        Math.abs(terrain.heightAt(x, z + 3) - h) +
        Math.abs(terrain.heightAt(x, z - 3) - h) +
        Math.abs(terrain.heightAt(x + 6, z) - h) * 0.4 +
        Math.abs(terrain.heightAt(x, z + 6) - h) * 0.4;

      let score = -slope * 3 - Math.hypot(x - preferredX, z - preferredZ) * 0.045;

      const minRiver = options.minRiverDistance ?? 44;
      const riverDistance = Math.abs(x - riverCenterX(z));
      if (riverDistance < minRiver) score -= (minRiver - riverDistance) * 2.5 + 50;

      for (const zone of options.avoid ?? []) {
        const d = Math.hypot(x - zone.x, z - zone.z);
        if (d < zone.radius) score -= (zone.radius - d) * 3 + 60;
      }

      if (options.heightBand) {
        const [lo, hi] = options.heightBand;
        if (h < lo) score -= (lo - h) * 0.4;
        else if (h > hi) score -= (h - hi) * 0.4;
      }

      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestY = h;
        bestZ = z;
      }
    }

    return new THREE.Vector3(bestX, bestY, bestZ);
  }

  // ------------------------------------------------------------------ portals

  private buildPortal(
    definition: RealmDefinition,
    yaw: number,
    stoneGeometry: THREE.BufferGeometry,
    ringGeometry: THREE.BufferGeometry,
    discGeometry: THREE.BufferGeometry,
  ): void {
    const group = new THREE.Group();
    group.name = `portal-${definition.id}`;
    group.position.copy(definition.portalPosition);
    group.rotation.y = yaw;

    const stone = new THREE.Mesh(stoneGeometry, this.opaqueMaterial);
    stone.name = `portal-stone-${definition.id}`;
    stone.castShadow = true;
    stone.receiveShadow = true;
    group.add(stone);

    const ringMaterial = new THREE.MeshStandardMaterial({
      color: REALM_INFO[definition.id].ring,
      emissive: REALM_INFO[definition.id].ring,
      emissiveIntensity: 0.55,
      roughness: 0.35,
      metalness: 0.25,
    });
    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    ring.name = `portal-ring-${definition.id}`;
    ring.position.y = 2.7;
    group.add(ring);

    const discMaterial = new THREE.MeshBasicMaterial({
      color: REALM_INFO[definition.id].ring,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const disc = new THREE.Mesh(discGeometry, discMaterial);
    disc.name = `portal-disc-${definition.id}`;
    disc.position.y = 2.7;
    group.add(disc);

    this.group.add(group);
    this.portals.push({
      definition,
      group,
      ring,
      disc,
      discMaterial,
      phase: this.portals.length * 1.37,
      baseY: definition.portalPosition.y,
    });

    // Simple colliders for the two pillars only.
    for (const side of [-1, 1]) {
      const offset = new THREE.Vector3(side * 2.05, 0, 0).applyAxisAngle(UP, yaw);
      this.addCollider(
        RAPIER.ColliderDesc.cylinder(2.2, 0.55).setTranslation(
          definition.portalPosition.x + offset.x,
          definition.portalPosition.y + 2.4,
          definition.portalPosition.z + offset.z,
        ),
      );
    }
  }

  private addCollider(desc: RAPIER.ColliderDesc): void {
    this.colliders.push(this.world.createCollider(desc, this.groundBody));
  }

  /** Hull collider matching a scaled-icosahedron visual (dunes, icebergs). */
  private addScaledHullCollider(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): void {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const positions = geo.getAttribute('position');
    const points = new Float32Array(positions.count * 3);
    for (let i = 0; i < positions.count; i++) {
      points[i * 3] = cx + positions.getX(i) * sx;
      points[i * 3 + 1] = cy + positions.getY(i) * sy;
      points[i * 3 + 2] = cz + positions.getZ(i) * sz;
    }
    geo.dispose();
    const desc = RAPIER.ColliderDesc.convexHull(points);
    if (desc) this.addCollider(desc);
  }

  // ------------------------------------------------------------------ dressing

  private buildFountain(
    batch: GeoBatch,
    centre: THREE.Vector3,
    groundY: number,
    scale: number,
    stoneHex: string,
    waterHex: string,
  ): void {
    const s = scale;
    batch.add(new THREE.CylinderGeometry(2.6 * s, 2.85 * s, 0.75 * s, 14), stoneHex, centre.x, groundY + 0.37 * s, centre.z);
    const rim = new THREE.TorusGeometry(2.45 * s, 0.28 * s, 8, 20);
    rim.rotateX(Math.PI / 2);
    batch.add(rim, '#a79b87', centre.x, groundY + 0.78 * s, centre.z);
    batch.add(new THREE.CylinderGeometry(2.2 * s, 2.2 * s, 0.14 * s, 18), waterHex, centre.x, groundY + 0.66 * s, centre.z);
    batch.add(new THREE.CylinderGeometry(0.42 * s, 0.62 * s, 1.5 * s, 8), stoneHex, centre.x, groundY + 1.35 * s, centre.z);
    batch.add(new THREE.CylinderGeometry(1.1 * s, 0.62 * s, 0.38 * s, 12), '#a79b87', centre.x, groundY + 2.2 * s, centre.z);
    batch.add(new THREE.OctahedronGeometry(0.3 * s, 0), '#b3a78f', centre.x, groundY + 2.7 * s, centre.z);
    // Animated jet (not merged) so the water visibly pours and shimmers.
    const jetGeometry = new THREE.ConeGeometry(0.2 * s, 1.05 * s, 8);
    jetGeometry.translate(0, 0.525 * s, 0);
    const jet = new THREE.Mesh(jetGeometry, new THREE.MeshBasicMaterial({
      color: waterHex, transparent: true, opacity: 0.6, depthWrite: false,
    }));
    jet.name = 'fountain-jet';
    jet.position.set(centre.x, groundY + 2.1 * s, centre.z);
    this.group.add(jet);
    this.fountainJets.push({ mesh: jet, phase: centre.x * 0.13 + centre.z * 0.07 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      batch.add(
        new THREE.SphereGeometry(0.11 * s, 6, 5),
        '#cfe9e2',
        centre.x + Math.cos(a) * 0.85 * s,
        groundY + 2.15 * s,
        centre.z + Math.sin(a) * 0.85 * s,
      );
    }
  }

  private buildValley(layout: RealmLayout, terrain: Terrain): void {
    const portal = layout.portalPosition;
    const fountain = layout.fountainPosition;
    if (!fountain) return;
    const batch = new GeoBatch();
    const rand = mulberry32(4101);

    // Plaza pad under the portal and stepping stones toward the fountain.
    batch.add(new THREE.CylinderGeometry(9, 9.6, 0.35, 18), '#a99f8d', portal.x, portal.y + 0.1, portal.z);
    for (let i = 1; i <= 4; i++) {
      const t = i / 5;
      const x = portal.x + (fountain.x - portal.x) * t;
      const z = portal.z + (fountain.z - portal.z) * t;
      batch.add(new THREE.CylinderGeometry(1.3, 1.45, 0.22, 10), '#b3a78f', x, terrain.heightAt(x, z) + 0.08, z, { ry: rand() * 3 });
    }

    const fountainY = terrain.heightAt(fountain.x, fountain.z);
    this.buildFountain(batch, fountain, fountainY, 1, '#8d8578', '#7fc4bd');

    // Stone lanterns around the plaza.
    for (const a of [0.4, 1.9, 3.4, 5.0]) {
      const x = portal.x + Math.cos(a) * 7.8;
      const z = portal.z + Math.sin(a) * 7.8;
      const y = terrain.heightAt(x, z);
      batch.add(new THREE.CylinderGeometry(0.09, 0.13, 2.2, 5), '#6d675c', x, y + 1.1, z);
      batch.add(new THREE.BoxGeometry(0.48, 0.42, 0.48), '#e8d9a8', x, y + 2.35, z, { ry: a });
      batch.add(new THREE.ConeGeometry(0.48, 0.4, 4), '#57534c', x, y + 2.75, z, { ry: a + Math.PI / 4 });
    }

    // Light scatter of shrubs and rocks, each rooted with heightAt.
    let placed = 0;
    for (let attempt = 0; attempt < 40 && placed < 12; attempt++) {
      const a = rand() * Math.PI * 2;
      const r = 13 + rand() * 29;
      const x = portal.x + Math.cos(a) * r;
      const z = portal.z + Math.sin(a) * r;
      if (Math.abs(x) > terrain.size * 0.5 - 30 || Math.abs(z) > terrain.size * 0.5 - 30) continue;
      if (Math.hypot(x - fountain.x, z - fountain.z) < 5) continue;
      if (Math.abs(x - riverCenterX(z)) < 34) continue;
      const y = terrain.heightAt(x, z);
      if (y < riverSurfaceY(z) + 1.2) continue;
      const s = 0.6 + rand() * 1.1;
      if (rand() < 0.5) {
        batch.add(new THREE.IcosahedronGeometry(1, 0), '#7d8a6a', x, y + 0.3 * s, z, { ry: rand() * 3, sx: s, sy: s * 0.65, sz: s });
      } else {
        batch.add(new THREE.IcosahedronGeometry(1, 0), '#8b877d', x, y + 0.18 * s, z, { ry: rand() * 3, sx: s, sy: s * 0.7, sz: s * 0.85 });
      }
      placed++;
    }

    this.group.add(batch.build('valley-hub-dressing', this.opaqueMaterial));
    this.addCollider(
      RAPIER.ColliderDesc.cylinder(0.55, 2.45).setTranslation(fountain.x, fountainY + 0.65, fountain.z),
    );
  }

  /** Terrain-following ground tint so snow/desert read as different ground. */
  private buildGroundTint(terrain: Terrain, center: THREE.Vector3, radius: number, color: string, name: string): void {
    const geometry = new THREE.PlaneGeometry(radius * 2, radius * 2, 28, 28);
    geometry.rotateX(-Math.PI / 2);
    const positions = geometry.getAttribute('position');
    for (let i = 0; i < positions.count; i++) {
      const x = center.x + positions.getX(i);
      const z = center.z + positions.getZ(i);
      positions.setXYZ(i, x, terrain.heightAt(x, z) + 0.07, z);
    }
    geometry.computeVertexNormals();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
    gradient.addColorStop(0, 'rgb(255,255,255)');
    gradient.addColorStop(0.65, 'rgb(205,205,205)');
    gradient.addColorStop(1, 'rgb(0,0,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 128, 128);
    const material = new THREE.MeshLambertMaterial({
      color, transparent: true, opacity: 0.92,
      alphaMap: new THREE.CanvasTexture(canvas),
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    mesh.renderOrder = 1;
    this.group.add(mesh);
  }

  private buildSnow(layout: RealmLayout, terrain: Terrain): void {
    const portal = layout.portalPosition;
    const lake = layout.lakePosition;
    if (!lake) return;
    const batch = new GeoBatch();
    const rand = mulberry32(7207);
    this.buildGroundTint(terrain, lake, 58, '#e9f2f6', 'snow-ground-tint');
    // Frozen lake follows the terrain (no floating/buried flat disc), with a
    // radial alpha edge; icebergs seat on their local ground height.
    const lakeGeometry = new THREE.PlaneGeometry(25, 25, 20, 20);
    lakeGeometry.rotateX(-Math.PI / 2);
    {
      const positions = lakeGeometry.getAttribute('position');
      for (let i = 0; i < positions.count; i++) {
        const x = lake.x + positions.getX(i);
        const z = lake.z + positions.getZ(i);
        positions.setXYZ(i, x, terrain.heightAt(x, z) + 0.1, z);
      }
      lakeGeometry.computeVertexNormals();
    }
    const lakeCanvas = document.createElement('canvas');
    lakeCanvas.width = lakeCanvas.height = 128;
    const lakeCtx = lakeCanvas.getContext('2d')!;
    const lakeGradient = lakeCtx.createRadialGradient(64, 64, 8, 64, 64, 64);
    lakeGradient.addColorStop(0, 'rgb(255,255,255)');
    lakeGradient.addColorStop(0.8, 'rgb(255,255,255)');
    lakeGradient.addColorStop(1, 'rgb(0,0,0)');
    lakeCtx.fillStyle = lakeGradient;
    lakeCtx.fillRect(0, 0, 128, 128);
    const lakeMesh = new THREE.Mesh(
      lakeGeometry,
      new THREE.MeshStandardMaterial({
        color: '#b7d9e8',
        roughness: 0.22,
        metalness: 0.05,
        transparent: true,
        opacity: 0.95,
        alphaMap: new THREE.CanvasTexture(lakeCanvas),
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      }),
    );
    lakeMesh.name = 'snow-frozen-lake';
    lakeMesh.receiveShadow = true;
    lakeMesh.renderOrder = 2;
    this.group.add(lakeMesh);

    // Icebergs riding on the frozen sheet.
    const icebergColours = ['#cfe7f2', '#e8f4f9', '#a9cade'];
    for (let i = 0; i < 5; i++) {
      const a = rand() * Math.PI * 2;
      const r = rand() * 8;
      const x = lake.x + Math.cos(a) * r;
      const z = lake.z + Math.sin(a) * r;
      const sx = 2 + rand() * 2;
      const sy = 2.4 + rand() * 2.6;
      const sz = 1.8 + rand() * 1.6;
      const icebergY = terrain.heightAt(x, z) + 0.1 + sy * 0.35;
      batch.add(new THREE.IcosahedronGeometry(1, 0), icebergColours[i % 3], x, icebergY, z, {
        ry: rand() * 3,
        sx,
        sy,
        sz,
      });
      this.addScaledHullCollider(x, icebergY, z, sx, sy, sz);
    }

    // Snowy rim rocks and pale cracks across the ice.
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + rand() * 0.2;
      const x = lake.x + Math.cos(a) * 13.4;
      const z = lake.z + Math.sin(a) * 13.4;
      const s = 1.4 + rand() * 1.3;
      batch.add(new THREE.IcosahedronGeometry(1, 0), '#e9f1f4', x, terrain.heightAt(x, z) + 0.25 * s, z, {
        ry: rand() * 3,
        sx: s,
        sy: s * 0.55,
        sz: s,
      });
    }
    for (let i = 0; i < 5; i++) {
      const a = rand() * Math.PI * 2;
      const x = lake.x + Math.cos(a) * rand() * 6;
      const z = lake.z + Math.sin(a) * rand() * 6;
      batch.add(new THREE.BoxGeometry(3 + rand() * 2.5, 0.07, 0.2), '#eef6fa', x, terrain.heightAt(x, z) + 0.16, z, { ry: rand() * 3 });
    }

    // Frost pines ringing the portal clearing.
    let pines = 0;
    for (let attempt = 0; attempt < 70 && pines < 14; attempt++) {
      const a = rand() * Math.PI * 2;
      const r = 20 + rand() * 38;
      const x = portal.x + Math.cos(a) * r;
      const z = portal.z + Math.sin(a) * r;
      if (Math.abs(x) > terrain.size * 0.5 - 30 || Math.abs(z) > terrain.size * 0.5 - 30) continue;
      if (Math.hypot(x - lake.x, z - lake.z) < 17) continue;
      const y = terrain.heightAt(x, z);
      if (y < riverSurfaceY(z) + 1.2) continue;
      const s = 0.9 + rand() * 0.8;
      const ry = rand() * Math.PI * 2;
      batch.add(new THREE.CylinderGeometry(0.16, 0.24, 2.2, 5), '#4a3a2c', x, y + 1.1 * s, z, { ry, sx: s, sy: s, sz: s });
      batch.add(new THREE.ConeGeometry(1.6, 2.8, 7), '#58766a', x, y + 3.4 * s, z, { ry, sx: s, sy: s, sz: s });
      batch.add(new THREE.ConeGeometry(1.15, 2.3, 7), '#6f9182', x, y + 5.0 * s, z, { ry, sx: s, sy: s, sz: s });
      batch.add(new THREE.ConeGeometry(0.7, 1.4, 7), '#eef4f2', x, y + 6.2 * s, z, { ry, sx: s, sy: s, sz: s });
      pines++;
    }

    // Blue-grey rocks.
    for (let i = 0; i < 10; i++) {
      const a = rand() * Math.PI * 2;
      const r = 14 + rand() * 40;
      const x = portal.x + Math.cos(a) * r;
      const z = portal.z + Math.sin(a) * r;
      if (Math.hypot(x - lake.x, z - lake.z) < 15) continue;
      const s = 0.8 + rand() * 1.6;
      batch.add(new THREE.IcosahedronGeometry(1, 0), '#8fa0a8', x, terrain.heightAt(x, z) + 0.25 * s, z, {
        ry: rand() * 3,
        sx: s,
        sy: s * 0.7,
        sz: s * 0.9,
      });
    }

    this.group.add(batch.build('snow-realm-dressing', this.opaqueMaterial));
  }

  private buildDesert(layout: RealmLayout, terrain: Terrain): void {
    const portal = layout.portalPosition;
    const oasis = layout.oasisPosition;
    if (!oasis) return;
    this.buildGroundTint(terrain, oasis, 58, '#dbb57f', 'desert-ground-tint');
    const batch = new GeoBatch();
    const rand = mulberry32(9301);

    // Half-buried dune mounds.
    const dunes: Array<{ dx: number; dz: number; rx: number; ry: number; rz: number }> = [
      { dx: -38, dz: -20, rx: 20, ry: 4, rz: 11 },
      { dx: 30, dz: -34, rx: 24, ry: 5, rz: 12 },
      { dx: 44, dz: 18, rx: 18, ry: 3.5, rz: 10 },
      { dx: -30, dz: 34, rx: 22, ry: 4.5, rz: 12 },
      { dx: 0, dz: -52, rx: 26, ry: 5, rz: 13 },
      { dx: -52, dz: 28, rx: 16, ry: 3, rz: 9 },
      { dx: 58, dz: -6, rx: 15, ry: 3, rz: 9 },
    ];
    for (const dune of dunes) {
      const x = portal.x + dune.dx;
      const z = portal.z + dune.dz;
      batch.add(new THREE.SphereGeometry(1, 12, 7), '#e3c184', x, terrain.heightAt(x, z) - dune.ry * 0.35, z, {
        sx: dune.rx,
        sy: dune.ry,
        sz: dune.rz,
      });
      this.addScaledHullCollider(x, terrain.heightAt(x, z) - dune.ry * 0.35, z, dune.rx, dune.ry, dune.rz);
    }
    const insideDune = (x: number, z: number): boolean =>
      dunes.some((d) => Math.hypot((x - (portal.x + d.dx)) / (d.rx * 0.85), (z - (portal.z + d.dz)) / (d.rz * 0.85)) < 1);

    // Saguaro cacti.
    let cacti = 0;
    for (let attempt = 0; attempt < 60 && cacti < 9; attempt++) {
      const a = rand() * Math.PI * 2;
      const r = 16 + rand() * 44;
      const x = portal.x + Math.cos(a) * r;
      const z = portal.z + Math.sin(a) * r;
      if (Math.abs(x) > terrain.size * 0.5 - 30 || Math.abs(z) > terrain.size * 0.5 - 30) continue;
      if (Math.hypot(x - oasis.x, z - oasis.z) < 10 || insideDune(x, z)) continue;
      const y = terrain.heightAt(x, z);
      const s = 0.8 + rand() * 0.7;
      const ry = rand() * Math.PI * 2;
      const leanX = Math.cos(ry);
      const leanZ = -Math.sin(ry);
      batch.add(new THREE.CylinderGeometry(0.34 * s, 0.4 * s, 3.2 * s, 7), '#5d8a52', x, y + 1.6 * s, z, { ry });
      this.addCollider(RAPIER.ColliderDesc.cylinder(1.6 * s, 0.42 * s).setTranslation(x, y + 1.6 * s, z));
      batch.add(new THREE.SphereGeometry(0.34 * s, 7, 5), '#5d8a52', x, y + 3.2 * s, z);
      for (const side of [-1, 1]) {
        if (rand() < 0.25) continue;
        const armX = x + leanX * side * 0.62 * s;
        const armZ = z + leanZ * side * 0.62 * s;
        const elbowX = x + leanX * side * 1.05 * s;
        const elbowZ = z + leanZ * side * 1.05 * s;
        const horizontal = new THREE.CylinderGeometry(0.2 * s, 0.2 * s, 0.95 * s, 6);
        horizontal.rotateZ(Math.PI / 2);
        batch.add(horizontal, '#63915a', armX, y + 1.85 * s, armZ, { ry });
        batch.add(new THREE.CylinderGeometry(0.2 * s, 0.22 * s, 1.25 * s, 6), '#63915a', elbowX, y + 2.35 * s, elbowZ, { ry });
        batch.add(new THREE.SphereGeometry(0.2 * s, 6, 5), '#63915a', elbowX, y + 2.98 * s, elbowZ);
      }
      cacti++;
    }

    // Sandstone arches.
    const arches: Array<{ dx: number; dz: number; ry: number }> = [
      { dx: 18, dz: -14, ry: 0.5 },
      { dx: -24, dz: -8, ry: -0.7 },
      { dx: 6, dz: 26, ry: 2.4 },
    ];
    for (const arch of arches) {
      const cx = portal.x + arch.dx;
      const cz = portal.z + arch.dz;
      const centreY = terrain.heightAt(cx, cz);
      const dirX = Math.cos(arch.ry);
      const dirZ = -Math.sin(arch.ry);
      for (const side of [-1, 1]) {
        const px = cx + dirX * side * 1.7;
        const pz = cz + dirZ * side * 1.7;
        batch.add(new THREE.BoxGeometry(0.9, 3.6, 0.9), '#c9a86f', px, terrain.heightAt(px, pz) + 1.8, pz, { ry: arch.ry });
      }
      batch.add(new THREE.TorusGeometry(1.7, 0.38, 8, 14, Math.PI), '#d3b47e', cx, centreY + 3.35, cz, { ry: arch.ry });
      batch.add(new THREE.BoxGeometry(4.6, 0.7, 1.0), '#bd9c64', cx, centreY + 3.8, cz, { ry: arch.ry });
    }

    // Oasis pool with a small fountain and leaning palms.
    const oasisY = terrain.heightAt(oasis.x, oasis.z);
    batch.add(new THREE.CylinderGeometry(5.4, 5.7, 0.22, 18), '#5fb3ac', oasis.x, oasisY + 0.11, oasis.z);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + rand() * 0.15;
      const x = oasis.x + Math.cos(a) * 5.7;
      const z = oasis.z + Math.sin(a) * 5.7;
      const s = 0.5 + rand() * 0.45;
      batch.add(new THREE.IcosahedronGeometry(1, 0), '#c2a878', x, terrain.heightAt(x, z) + 0.18 * s, z, {
        ry: rand() * 3,
        sx: s,
        sy: s * 0.7,
        sz: s,
      });
    }
    this.buildFountain(batch, oasis, oasisY + 0.12, 0.82, '#c9a86f', '#6fc4bb');

    for (let i = 0; i < 4; i++) {
      const a = 0.7 + i * 1.62;
      const x = oasis.x + Math.cos(a) * 7.8;
      const z = oasis.z + Math.sin(a) * 7.8;
      const y = terrain.heightAt(x, z);
      const ry = rand() * Math.PI * 2;
      const leanX = Math.cos(ry) * 0.85;
      const leanZ = -Math.sin(ry) * 0.85;
      const trunk = new THREE.CylinderGeometry(0.15, 0.24, 3.6, 5);
      trunk.rotateZ(0.24);
      batch.add(trunk, '#8a6b48', x + leanX * 0.4, y + 1.7, z + leanZ * 0.4, { ry });
      const topX = x + leanX;
      const topZ = z + leanZ;
      const topY = y + 3.45;
      for (let k = 0; k < 5; k++) {
        const frond = new THREE.ConeGeometry(0.26, 2.4, 4);
        droopPalmFrond(frond, k);
        batch.add(frond, '#5f8f4e', topX, topY + 0.15, topZ, { ry: ry + (k / 5) * Math.PI * 2, sz: 0.4 });
      }
    }

    this.group.add(batch.build('desert-realm-dressing', this.opaqueMaterial));
    this.addCollider(
      RAPIER.ColliderDesc.cylinder(0.62, 1.95).setTranslation(oasis.x, oasisY + 0.12 + 0.7, oasis.z),
    );
  }

  private buildFloating(layout: RealmLayout, terrain: Terrain): void {
    const anchor = layout.islandAnchor;
    if (!anchor) return;
    const rand = mulberry32(5150);

    ISLANDS.forEach((spec, index) => {
      const cx = anchor.x + spec.dx;
      const cz = anchor.z + spec.dz;
      // The cluster hangs from the anchor height sampled in the layout, but
      // never less than 18 m above the terrain directly below each isle.
      const topY = Math.max(anchor.y + spec.altitude, terrain.heightAt(cx, cz) + 18);
      const batch = new GeoBatch();
      const r = spec.topRadius;

      batch.add(new THREE.CylinderGeometry(r, r * 0.94, 0.55, 9), '#8fb573', 0, -0.28, 0);
      batch.add(new THREE.CylinderGeometry(r * 0.94, r * 0.7, 2.0, 9), '#77685a', 0, -1.5, 0);
      const underside = new THREE.ConeGeometry(r * 0.72, spec.depth, 9);
      underside.rotateX(Math.PI);
      batch.add(underside, '#8a7a68', 0, -0.5 - spec.depth / 2 + 0.6, 0);
      const tip = new THREE.ConeGeometry(r * 0.34, spec.depth * 0.55, 7);
      tip.rotateX(Math.PI);
      batch.add(tip, '#6d5f54', 0, -0.5 - spec.depth - spec.depth * 0.45, 0);
      for (let i = 0; i < 3; i++) {
        const a = rand() * Math.PI * 2;
        const s = r * 0.16;
        batch.add(new THREE.IcosahedronGeometry(1, 0), '#7d6c5c', Math.cos(a) * r * 0.5, -spec.depth * 0.45, Math.sin(a) * r * 0.5, {
          ry: rand() * 3,
          sx: s,
          sy: s * 1.6,
          sz: s,
        });
      }

      if (index === 0) {
        // Stone path disc the floating portal stands on.
        batch.add(new THREE.CylinderGeometry(4.5, 4.8, 0.18, 14), '#a79b87', 0, 0.09, 0);
        for (const [tx, tz] of [[7.5, -6], [-8, -3.5]] as const) {
          batch.add(new THREE.CylinderGeometry(0.14, 0.2, 1.8, 5), '#4a3a2c', tx, 0.9, tz);
          batch.add(new THREE.ConeGeometry(1.25, 2.2, 7), '#6f9a72', tx, 2.6, tz);
          batch.add(new THREE.ConeGeometry(0.85, 1.7, 7), '#87b184', tx, 3.8, tz);
        }
      } else {
        batch.add(new THREE.IcosahedronGeometry(1, 0), '#7d8a6a', r * 0.4, 0.3, r * 0.25, { sx: 0.9, sy: 0.6, sz: 0.9 });
      }
      // A violet crystal on each isle.
      const ca = rand() * Math.PI * 2;
      batch.add(
        new THREE.OctahedronGeometry(0.55, 0),
        '#b18fe0',
        Math.cos(ca) * r * 0.55,
        0.55,
        Math.sin(ca) * r * 0.55,
        { ry: rand() * 3, sy: 1.5 },
      );
      for (let i = 0; i < 2; i++) {
        const a = rand() * Math.PI * 2;
        const rr = r * (0.3 + rand() * 0.4);
        const s = 0.5 + rand() * 0.7;
        batch.add(new THREE.IcosahedronGeometry(1, 0), '#8b877d', Math.cos(a) * rr, 0.15 * s, Math.sin(a) * rr, {
          ry: rand() * 3,
          sx: s,
          sy: s * 0.7,
          sz: s,
        });
      }

      const mesh = batch.build(`floating-island-${index}`, this.opaqueMaterial);
      mesh.position.set(cx, topY, cz);
      this.group.add(mesh);
      this.islands.push({ mesh, baseY: topY, phase: spec.phase });

      this.addCollider(
        RAPIER.ColliderDesc.cylinder(1.05, r * 0.9).setTranslation(cx, topY - 0.95, cz),
      );
    });
  }
}

// ---------------------------------------------------------------------- layout data

interface SafeZone {
  x: number;
  z: number;
  radius: number;
}

interface SafeSearchOptions {
  minRiverDistance?: number;
  heightBand?: readonly [number, number];
  avoid?: SafeZone[];
  samples?: number;
}

interface RealmLayout {
  id: RealmId;
  yaw: number;
  portalPosition: THREE.Vector3;
  spawnPosition: THREE.Vector3;
  fountainPosition?: THREE.Vector3;
  lakePosition?: THREE.Vector3;
  oasisPosition?: THREE.Vector3;
  islandAnchor?: THREE.Vector3;
}

interface PortalEntry {
  definition: RealmDefinition;
  group: THREE.Group;
  ring: THREE.Mesh;
  disc: THREE.Mesh;
  discMaterial: THREE.MeshBasicMaterial;
  phase: number;
  baseY: number;
}

interface IslandEntry {
  mesh: THREE.Mesh;
  baseY: number;
  phase: number;
}

const UP = new THREE.Vector3(0, 1, 0);

const REALM_INFO: Record<
  RealmId,
  { name: string; tagline: string; yaw: number; ring: string; ambience: RealmAmbience }
> = {
  valley: {
    name: 'Verdant Vale',
    tagline: 'The home meadow and its fountain hub.',
    yaw: 0.7,
    ring: '#62c7b4',
    ambience: {
      skyTop: '#79aecd',
      horizon: '#f2e3c2',
      fog: '#eedcc6',
      sun: '#ffd5a0',
      moon: '#dfe8dd',
      hemiSky: '#fff0d9',
      hemiGround: '#69816b',
      sunIntensity: 2.0,
      hemiIntensity: 1.5,
      fogNear: 190,
      fogFar: 820,
    },
  },
  snow: {
    name: 'Frostmere',
    tagline: 'A frozen lake beneath frost-white pines.',
    yaw: -0.8,
    ring: '#8fd0ee',
    ambience: {
      skyTop: '#7d9fc4',
      horizon: '#dfeaf2',
      fog: '#d7e5ef',
      sun: '#eaf2ff',
      moon: '#ffffff',
      hemiSky: '#dcecff',
      hemiGround: '#9fb2c4',
      sunIntensity: 1.4,
      hemiIntensity: 1.15,
      fogNear: 120,
      fogFar: 620,
    },
  },
  desert: {
    name: 'Sunfall Dunes',
    tagline: 'Warm sand, stone arches and a desert oasis.',
    yaw: 2.4,
    ring: '#f2a84e',
    ambience: {
      skyTop: '#6ea8d8',
      horizon: '#f7c98b',
      fog: '#f2cf9f',
      sun: '#ffb066',
      moon: '#ffe9c4',
      hemiSky: '#ffe3b3',
      hemiGround: '#b08954',
      sunIntensity: 2.6,
      hemiIntensity: 1.25,
      fogNear: 160,
      fogFar: 760,
    },
  },
  floating: {
    name: 'Skyroot Isles',
    tagline: 'Grass-topped islands drifting above the vale.',
    yaw: -0.6,
    ring: '#c39bea',
    ambience: {
      skyTop: '#5d6fb8',
      horizon: '#f0b8c9',
      fog: '#cdb4d9',
      sun: '#ffc4d6',
      moon: '#e8e4ff',
      hemiSky: '#cfd4ff',
      hemiGround: '#7a6a9a',
      sunIntensity: 1.5,
      hemiIntensity: 1.35,
      fogNear: 140,
      fogFar: 700,
    },
  },
};

const ISLANDS = [
  { dx: 0, dz: 0, topRadius: 13, depth: 9, altitude: 52, phase: 0 },
  { dx: 27, dz: -15, topRadius: 7, depth: 6, altitude: 44, phase: 0.9 },
  { dx: -25, dz: -19, topRadius: 6, depth: 5.5, altitude: 40, phase: 1.7 },
  { dx: 21, dz: 21, topRadius: 5, depth: 4.5, altitude: 60, phase: 2.6 },
  { dx: -29, dz: 13, topRadius: 4.5, depth: 4, altitude: 58, phase: 3.4 },
  { dx: 9, dz: -31, topRadius: 4, depth: 3.5, altitude: 66, phase: 4.2 },
  { dx: -11, dz: 29, topRadius: 3.5, depth: 3, altitude: 38, phase: 5.1 },
] as const;

// ---------------------------------------------------------------------- geometry helpers

/** Rotate a palm frond cone so it droops outward before yaw is applied. */
function droopPalmFrond(geometry: THREE.ConeGeometry, index: number): void {
  geometry.rotateZ(1.9 + index * 0.08);
}

/** Deterministic 32-bit PRNG so the dressing is identical every load. */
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

/** Paint a geometry with one flat colour (plus a whisper of per-vertex jitter). */
function painted(source: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const geo = source.index ? source.toNonIndexed() : source;
  if (geo !== source) source.dispose();
  geo.deleteAttribute('uv');
  const base = new THREE.Color(hex);
  const count = geo.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const k = 1 + (((i * 37) % 11) - 5) * 0.008;
    colors[i * 3] = clamp(base.r * k, 0, 1);
    colors[i * 3 + 1] = clamp(base.g * k, 0, 1);
    colors[i * 3 + 2] = clamp(base.b * k, 0, 1);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return geo;
}

interface PartTransform {
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
}

/** Accumulates painted parts and merges them into a single low-call mesh. */
class GeoBatch {
  private parts: THREE.BufferGeometry[] = [];

  add(
    geometry: THREE.BufferGeometry,
    hex: string,
    x = 0,
    y = 0,
    z = 0,
    transform: PartTransform = {},
  ): this {
    const geo = painted(geometry, hex);
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z),
      new THREE.Quaternion().setFromEuler(
        new THREE.Euler(transform.rx ?? 0, transform.ry ?? 0, transform.rz ?? 0),
      ),
      new THREE.Vector3(transform.sx ?? 1, transform.sy ?? 1, transform.sz ?? 1),
    );
    geo.applyMatrix4(matrix);
    this.parts.push(geo);
    return this;
  }

  buildGeometry(): THREE.BufferGeometry {
    if (this.parts.length === 0) return new THREE.BufferGeometry();
    const merged = mergeGeometries(this.parts, false);
    for (const part of this.parts) part.dispose();
    this.parts.length = 0;
    if (!merged) throw new Error('realms: failed to merge dressing geometry');
    return merged;
  }

  build(name: string, material: THREE.Material): THREE.Mesh {
    const mesh = new THREE.Mesh(this.buildGeometry(), material);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }
}

/** Shared local-space stonework for every portal (base, pillars, lintel). */
function buildPortalStoneGeometry(): THREE.BufferGeometry {
  const batch = new GeoBatch();
  batch.add(new THREE.BoxGeometry(5.6, 0.45, 2.1), '#8d8578', 0, 0.22, 0);
  batch.add(new THREE.BoxGeometry(4.6, 0.32, 1.6), '#9c9282', 0, 0.58, 0);
  for (const side of [-1, 1]) {
    const x = side * 2.05;
    batch.add(new THREE.BoxGeometry(0.9, 4.5, 0.9), '#948a78', x, 2.65, 0);
    batch.add(new THREE.BoxGeometry(1.3, 0.45, 1.1), '#a89d89', x, 4.95, 0);
    batch.add(new THREE.BoxGeometry(1.22, 0.55, 1.08), '#867d6d', x, 0.72, 0);
    batch.add(new THREE.OctahedronGeometry(0.22, 0), '#d8cdb4', x, 3.1, 0.5, { ry: 0.4 });
    batch.add(new THREE.OctahedronGeometry(0.18, 0), '#d8cdb4', x, 1.7, 0.5, { ry: 0.4 });
  }
  batch.add(new THREE.BoxGeometry(5.2, 0.55, 0.95), '#9c9282', 0, 5.25, 0);
  batch.add(new THREE.ConeGeometry(0.42, 0.9, 4), '#a89d89', 0, 5.95, 0, { ry: Math.PI / 4 });
  return batch.buildGeometry();
}
