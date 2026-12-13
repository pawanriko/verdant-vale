import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Terrain } from './terrain.ts';
import { riverCenterX, riverSurfaceY } from './river-path.ts';

// Six color-pass calls, no shadow passes/textures, 160 pollen particles.
// Against PLAN: <80 mobile calls, <120k triangles, <=1200 active particles.
// If fill-bound, reduce pollen count/size and waterfall width before geometry.
const LIFE = { flowers: 192, birds: 9, pollen: 160, pollenRadius: 23 };

export class WorldLife {
  readonly waterfallPosition: THREE.Vector3;
  private readonly group = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly player = { value: new THREE.Vector3() };

  constructor(scene: THREE.Scene, terrain: Terrain) {
    this.group.name = 'valley-life';
    const spawn = terrain.findSpawn();
    this.player.value.copy(spawn);
    this.waterfallPosition = this.chooseWaterfall(terrain, spawn);
    this.buildFlowers(terrain, spawn);
    this.buildBirds(spawn);
    this.buildPollen();
    this.buildWaterfall(terrain);
    scene.add(this.group);
  }

  /** time is absolute elapsed seconds; dt is retained for the integration contract. */
  update(time: number, _dt: number, playerPosition: THREE.Vector3): void {
    this.time.value = time;
    this.player.value.copy(playerPosition);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse(object => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        object.geometry.dispose();
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        for (const material of materials) material.dispose();
        if (object instanceof THREE.InstancedMesh) object.dispose();
      }
    });
  }

  private chooseWaterfall(terrain: Terrain, spawn: THREE.Vector3): THREE.Vector3 {
    let best: THREE.Vector3 | undefined;
    let score = Infinity;
    // Search real dry banks with an uninterrupted downhill path into the river.
    for (let z = -180; z <= 180; z += 12) for (const side of [-1, 1]) {
      for (let bank = 30; bank <= 46; bank += 4) {
        const x = riverCenterX(z) + side * bank;
        const h = terrain.heightAt(x, z);
        if (h < riverSurfaceY(z) + 1.8 || h > riverSurfaceY(z) + 7) continue;
        let previous = h;
        let downhill = true;
        for (let step = 1; step <= 12; step++) {
          const sampleX = x + (riverCenterX(z) - x) * step / 12;
          const next = terrain.heightAt(sampleX, z);
          if (next > previous + 0.15) downhill = false;
          previous = next;
        }
        if (!downhill) continue;
        const candidateScore = Math.hypot(x - spawn.x, z - spawn.z) + Math.abs(h - 4) * 2;
        if (candidateScore < score) {
          score = candidateScore;
          best = new THREE.Vector3(x, h, z);
        }
      }
    }
    if (!best) throw new Error('WorldLife: no dry downhill river bank found for waterfall');
    return best;
  }

  private buildFlowers(terrain: Terrain, spawn: THREE.Vector3): void {
    const parts: THREE.BufferGeometry[] = [];
    const stem = colorGeometry(new THREE.CylinderGeometry(0.018, 0.025, 0.46, 3), '#658977');
    stem.translate(0, 0.23, 0);
    parts.push(stem);
    for (let petal = 0; petal < 5; petal++) {
      const a = petal / 5 * Math.PI * 2;
      const geometry = colorGeometry(new THREE.OctahedronGeometry(1, 0), '#f2c69a');
      geometry.scale(0.085, 0.025, 0.14);
      geometry.rotateY(a);
      geometry.translate(Math.sin(a) * 0.09, 0.46, Math.cos(a) * 0.09);
      parts.push(geometry);
    }
    const center = colorGeometry(new THREE.OctahedronGeometry(0.045, 0), '#e1b55f');
    center.translate(0, 0.49, 0);
    parts.push(center);
    const material = new THREE.MeshLambertMaterial({ vertexColors: true });
    const flowers = new THREE.InstancedMesh(merge(parts), material, LIFE.flowers);
    flowers.name = 'meadow-flowers';
    const transform = new THREE.Object3D();
    const random = seeded(413);
    let count = 0;
    for (let attempt = 0; attempt < LIFE.flowers * 6 && count < LIFE.flowers; attempt++) {
      const nearSpawn = attempt % 3 !== 0;
      const z = nearSpawn ? spawn.z + (random() - 0.5) * 65 : (random() - 0.5) * 300;
      const x = nearSpawn ? spawn.x + (random() - 0.5) * 65
        : riverCenterX(z) + (random() < 0.5 ? -1 : 1) * (33 + random() * 30);
      const y = terrain.heightAt(x, z);
      if (y < riverSurfaceY(z) + 1.1 ||
          Math.abs(terrain.heightAt(x + 1, z) - y) > 0.5 ||
          Math.abs(terrain.heightAt(x, z + 1) - y) > 0.5 ||
          Math.hypot(x - this.waterfallPosition.x, z - this.waterfallPosition.z) < 11) continue;
      transform.position.set(x, y - 0.015, z);
      transform.rotation.y = random() * Math.PI * 2;
      transform.scale.setScalar(0.75 + random() * 0.9);
      transform.updateMatrix();
      flowers.setMatrixAt(count++, transform.matrix);
    }
    flowers.count = count;
    flowers.instanceMatrix.needsUpdate = true;
    flowers.computeBoundingSphere();
    this.group.add(flowers);
  }

  private buildBirds(spawn: THREE.Vector3): void {
    // Wing tips deform on the GPU; transforms and flock membership stay static.
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([
      0, 0, -0.3, -0.85, 0, 0.15, 0, 0, 0.2,
      0, 0, -0.3, 0, 0, 0.2, 0.85, 0, 0.15,
      -0.08, 0.025, -0.32, 0.08, 0.025, -0.32, 0, 0.025, 0.4,
    ], 3));
    const ids = new Float32Array(LIFE.birds);
    for (let i = 0; i < ids.length; i++) ids[i] = i;
    geometry.setAttribute('birdId', new THREE.InstancedBufferAttribute(ids, 1));
    geometry.instanceCount = LIFE.birds;
    const material = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, fog: true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        time: this.time, origin: { value: new THREE.Vector3(spawn.x, spawn.y + 24, spawn.z) },
        tint: { value: new THREE.Color('#807965') },
      },
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        attribute float birdId;
        uniform float time;
        uniform vec3 origin;
        void main() {
          float phase = time * 0.15 + birdId * 0.13;
          float radius = 28.0 + birdId * 0.8;
          vec3 p = position;
          p.y += abs(p.x) * sin(time * 5.5 + birdId * 0.9) * 0.48;
          p.xz = mat2(cos(phase), -sin(phase), sin(phase), cos(phase)) * p.xz;
          p += origin + vec3(cos(phase) * radius,
            sin(time * 0.6 + birdId) * 0.8 + birdId * 0.35, sin(phase) * radius);
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: solidFragment,
    });
    const flock = new THREE.Mesh(geometry, material);
    flock.name = 'meadow-birds';
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(spawn.x, spawn.y + 26, spawn.z), 42);
    this.group.add(flock);
  }

  private buildPollen(): void {
    const random = seeded(931);
    const positions = new Float32Array(LIFE.pollen * 3);
    for (let i = 0; i < positions.length; i += 3) {
      positions[i] = (random() - 0.5) * LIFE.pollenRadius * 2;
      positions[i + 1] = random() * 9;
      positions[i + 2] = (random() - 0.5) * LIFE.pollenRadius * 2;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        time: this.time, player: this.player, tint: { value: new THREE.Color('#f3d49e') },
      },
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        uniform float time;
        uniform vec3 player;
        varying float fade;
        void main() {
          vec3 p = position + vec3(time * 0.32, sin(time * 0.4 + position.x), time * 0.13);
          p.xz = mod(p.xz - player.xz + 23.0, 46.0) - 23.0 + player.xz;
          p.y += player.y - 2.0;
          fade = 1.0 - smoothstep(12.0, 23.0, length(p.xz - player.xz));
          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = clamp(24.0 / max(1.0, -mvPosition.z), 1.0, 3.0);
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        uniform vec3 tint;
        varying float fade;
        void main() {
          float alpha = (1.0 - smoothstep(0.1, 0.5, length(gl_PointCoord - 0.5))) * fade * 0.5;
          if (alpha < 0.005) discard;
          gl_FragColor = vec4(tint, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    const pollen = new THREE.Points(geometry, material);
    pollen.name = 'ambient-pollen';
    pollen.frustumCulled = false;
    this.group.add(pollen);
  }

  private buildWaterfall(terrain: Terrain): void {
    const p = this.waterfallPosition;
    const toward = Math.sign(riverCenterX(p.z) - p.x);
    const rockParts: THREE.BufferGeometry[] = [];
    // A grounded spring outcrop, not an unsupported ribbon on a hillside.
    for (let i = 0; i < 7; i++) {
      const x = p.x - toward * (3.5 + i % 3 * 1.7);
      const z = p.z + (i - 3) * 1.3;
      const ground = terrain.heightAt(x, z);
      const rock = colorGeometry(new THREE.IcosahedronGeometry(1, 1), i % 2 ? '#859184' : '#a0a18a');
      rock.scale(3.4, 3.9 + (i % 2) * 0.6, 2.7);
      rock.rotateY(i * 0.7);
      rock.translate(x, ground + 1.5, z);
      rockParts.push(rock);
    }
    const top = terrain.heightAt(p.x - toward * 3, p.z) + 5.1;
    // Broad lip reaches from the spring outcrop to the falling sheet.
    const lip = colorGeometry(new THREE.BoxGeometry(5, 0.8, 5), '#969a85');
    lip.translate(p.x - toward * 2.1, top - 0.5, p.z);
    rockParts.push(lip);
    const rocks = new THREE.Mesh(merge(rockParts), new THREE.MeshLambertMaterial({ vertexColors: true }));
    rocks.name = 'spring-waterfall-outcrop';
    this.group.add(rocks);

    const geometry = new THREE.PlaneGeometry(3.4, top - p.y, 8, 16);
    geometry.rotateY(Math.PI / 2);
    geometry.translate(p.x + toward * 0.5, (top + p.y) / 2, p.z);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      forceSinglePass: true, fog: true,
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        time: this.time, tint: { value: new THREE.Color('#e4eee0') },
      },
      vertexShader: `
        #include <common>
        #include <fog_pars_vertex>
        uniform float time;
        varying vec2 waterUv;
        void main() {
          waterUv = uv;
          vec3 p = position;
          p.x += sin(uv.y * 15.0 + time * 3.0 + uv.x * 5.0) * 0.10 * sin(uv.y * 3.14159);
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        #include <common>
        #include <fog_pars_fragment>
        uniform float time;
        uniform vec3 tint;
        varying vec2 waterUv;
        void main() {
          float thread = pow(0.5 + 0.5 * sin(waterUv.x * 82.0 + sin(waterUv.y * 9.0 + time * 5.0)), 3.0);
          float fall = 0.5 + 0.5 * sin(waterUv.y * 45.0 + time * 13.0 + waterUv.x * 15.0);
          float edge = smoothstep(0.0, 0.13, waterUv.x) * smoothstep(0.0, 0.13, 1.0 - waterUv.x);
          float foam = 1.0 - smoothstep(0.0, 0.16, waterUv.y);
          gl_FragColor = vec4(tint * (0.85 + 0.15 * fall), edge * (0.34 + thread * 0.35 + foam * 0.22));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    const curtain = new THREE.Mesh(geometry, material);
    curtain.name = 'falling-spring-ribbon';
    this.group.add(curtain);

    // Conforming pool/runoff: sample both banks, not just the centerline.
    const vertices: number[] = [];
    const indices: number[] = [];
    const steps = 64;
    const columns = 8;
    const end = riverCenterX(p.z);
    for (let row = 0; row <= steps; row++) {
      const t = row / steps;
      const x = p.x + (end - p.x) * t;
      const width = 1.1 + Math.exp(-Math.pow((t - 0.10) * 12, 2)) * 2.8;
      for (let col = 0; col <= columns; col++) {
        const z = p.z + (col / columns * 2 - 1) * width;
        vertices.push(x, Math.max(terrain.heightAt(x, z) + 0.09, riverSurfaceY(z) + 0.035), z);
        if (row < steps && col < columns) {
          const a = row * (columns + 1) + col;
          indices.push(a, a + 1, a + columns + 1, a + 1, a + columns + 2, a + columns + 1);
        }
      }
    }
    const runoff = new THREE.BufferGeometry();
    runoff.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    runoff.setIndex(indices);
    runoff.computeVertexNormals();
    const poolMaterial = new THREE.MeshLambertMaterial({
      color: '#91b9ac', transparent: true, opacity: 0.78,
      side: THREE.DoubleSide, forceSinglePass: true, depthWrite: false,
    });
    const spring = new THREE.CircleGeometry(1, 16);
    spring.rotateX(-Math.PI / 2);
    spring.scale(2.2, 1, 1.65);
    spring.translate(p.x - toward * 1.5, top + 0.015, p.z);
    spring.deleteAttribute('uv');
    const poolGeometry = mergeGeometries([runoff, spring]);
    runoff.dispose();
    spring.dispose();
    if (!poolGeometry) throw new Error('WorldLife: failed to join spring and runoff');
    const pool = new THREE.Mesh(poolGeometry, poolMaterial);
    pool.name = 'spring-pool-and-river-runoff';
    this.group.add(pool);
  }
}

const solidFragment = `
  #include <common>
  #include <fog_pars_fragment>
  uniform vec3 tint;
  void main() {
    gl_FragColor = vec4(tint, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }`;

function seeded(initial: number): () => number {
  let seed = initial;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function colorGeometry(geometry: THREE.BufferGeometry, hex: string): THREE.BufferGeometry {
  const color = new THREE.Color(hex);
  const colors = new Float32Array(geometry.getAttribute('position').count * 3);
  for (let i = 0; i < colors.length; i += 3) colors.set([color.r, color.g, color.b], i);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  // Icosahedra are non-indexed, while cylinders/boxes are indexed.
  const result = geometry.index ? geometry.toNonIndexed() : geometry;
  result.deleteAttribute('uv');
  if (result !== geometry) geometry.dispose();
  return result;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const merged = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  if (!merged) throw new Error('WorldLife: incompatible procedural geometry');
  return merged;
}
