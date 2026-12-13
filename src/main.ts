import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import GUI from 'lil-gui';
import { Input } from './core/input.ts';
import { FrameStats } from './core/frame-stats.ts';
import { Terrain } from './world/terrain.ts';
import { River } from './world/water.ts';
import { riverSurfaceY } from './world/river-path.ts';
import { Vegetation } from './world/vegetation.ts';
import { GrassField } from './world/grass.ts';
import { SplashSystem } from './vfx/splash.ts';
import { Player } from './gameplay/player.ts';
import { Traveller } from './gameplay/character.ts';
import { ThirdPersonCamera } from './gameplay/camera.ts';
import { Atmosphere } from './world/atmosphere.ts';
import { WorldLife } from './world/life.ts';
import { Journey } from './tasks/journey.ts';
import { JourneyHud } from './ui/journey-hud.ts';
import { Soundscape } from './audio/soundscape.ts';
import { Settings } from './ui/settings.ts';
import { Minimap } from './ui/minimap.ts';
import './style.css';

const FIXED_DT = 1 / 60;
const MAX_STEPS = 5;

const HORIZON = new THREE.Color('#eedcc6');
const SKY_TOP = new THREE.Color('#81b7c5');

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  const hud = document.querySelector<HTMLDivElement>('#hud')!;
  const loader = document.querySelector<HTMLDivElement>('#loader')!;
  const loaderText = document.querySelector<HTMLDivElement>('#loader-text')!;
  const energy = document.querySelector<HTMLMeterElement>('#cape-energy')!;
  const flightLabel = document.querySelector<HTMLElement>('#flight-label')!;

  // --- Physics ------------------------------------------------------------
  loaderText.textContent = 'Starting physics...';
  await RAPIER.init();

  const world = new RAPIER.World({ x: 0, y: -26, z: 0 });
  world.timestep = FIXED_DT;

  // --- Renderer & scene ---------------------------------------------------
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(HORIZON, 190, 820);

  const camera = new THREE.PerspectiveCamera(
    62,
    window.innerWidth / window.innerHeight,
    0.1,
    4200,
  );

  const sky = buildSky();
  scene.add(sky);
  const atmosphere = new Atmosphere(scene);

  const hemi = new THREE.HemisphereLight('#fff0d9', '#69816b', 1.5);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#ffd5a0', 2.0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 260;
  const shadowExtent = 48;
  sun.shadow.camera.left = -shadowExtent;
  sun.shadow.camera.right = shadowExtent;
  sun.shadow.camera.top = shadowExtent;
  sun.shadow.camera.bottom = -shadowExtent;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.35;
  scene.add(sun);
  scene.add(sun.target);

  // --- Terrain ------------------------------------------------------------
  loaderText.textContent = 'Sculpting terrain...';
  const terrain = new Terrain({ size: 1000, resolution: 256, seed: 20261313 });
  scene.add(terrain.mesh);

  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(terrain.colliderDesc(), groundBody);

  // --- World dressing ------------------------------------------------------
  loaderText.textContent = 'Carving the river...';
  const river = new River(terrain.size);
  scene.add(river.mesh);
  river.update(0, scene.fog as THREE.Fog);

  loaderText.textContent = 'Planting the valley...';
  const vegetation = new Vegetation(terrain, world, { density: 1 });
  scene.add(vegetation.group);

  loaderText.textContent = 'Growing grass...';
  let grass = new GrassField(terrain, { radius: 30, tufts: 8000 });
  scene.add(grass.mesh);
  const life = new WorldLife(scene, terrain);

  const splash = new SplashSystem();
  scene.add(splash.points);

  // --- Player -------------------------------------------------------------
  loaderText.textContent = 'Placing the traveller...';
  const spawn = terrain.findSpawn();
  spawn.y += 1.1;

  const traveller = new Traveller();
  scene.add(traveller.group);
  const player = new Player(world, spawn, traveller.group);
  const journey = new Journey(scene, terrain, player, traveller);
  const journeyHud = new JourneyHud();
  const sound = new Soundscape();
  journey.onEvent = event => sound.play(event);
  const minimap = new Minimap(terrain);
  for (const landmark of journey.landmarks) {
    const p = landmark.position;
    world.createCollider(RAPIER.ColliderDesc.cylinder(.225, 2.5).setTranslation(p.x, p.y + .2, p.z), groundBody);
    for (const side of [-1, 1]) {
      world.createCollider(RAPIER.ColliderDesc.cylinder(1.7, .3).setTranslation(p.x + side * 1.7, p.y + 1.9, p.z), groundBody);
    }
  }
  const outcrop = scene.getObjectByName('spring-waterfall-outcrop') as THREE.Mesh;
  if (outcrop) {
    const vertices = outcrop.geometry.getAttribute('position');
    const indices = outcrop.geometry.index?.array ?? Uint32Array.from({ length: vertices.count }, (_, i) => i);
    world.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(vertices.array), new Uint32Array(indices)), groundBody);
  }

  const camRig = new ThirdPersonCamera(camera);
  camRig.yaw = Math.PI * 0.15;
  camRig.snap(spawn, world, player.collider);

  // A few dynamic props so "real physics" is visible from the first minute.
  spawnProps(world, scene, terrain);

  // --- Input --------------------------------------------------------------
  const input = new Input(canvas);
  const frameStats = new FrameStats();
  const preferences = new Settings(sound, journey, quality => {
    const low = quality === 'low';
    terrain.setQuality(quality);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, low ? 1 : 1.5));
    sun.shadow.mapSize.set(low ? 1024 : 2048, low ? 1024 : 2048);
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    grass.mesh.removeFromParent();
    grass.mesh.geometry.dispose();
    (grass.mesh.material as THREE.ShaderMaterial).uniforms.uMap.value.dispose();
    (grass.mesh.material as THREE.Material).dispose();
    grass = new GrassField(terrain, { quality, radius: low ? 24 : 30 });
    scene.add(grass.mesh);
  }, () => input.reset());

  // --- Debug panel --------------------------------------------------------
  const settings = {
    shadows: true,
    grass: true,
    foliage: true,
    fogNear: 190,
    fogFar: 820,
    pixelRatio: Math.min(window.devicePixelRatio, 1.5),
  };
  const gui = new GUI({ title: 'Verdant Vale' });
  gui.add(settings, 'shadows').onChange((v: boolean) => {
    sun.castShadow = v;
  });
  gui.add(settings, 'grass').onChange((v: boolean) => {
    grass.mesh.visible = v;
  });
  gui.add(settings, 'foliage').onChange((v: boolean) => {
    vegetation.group.visible = v;
  });
  gui.add(settings, 'fogNear', 40, 400).onChange((v: number) => {
    (scene.fog as THREE.Fog).near = v;
  });
  gui.add(settings, 'fogFar', 300, 1400).onChange((v: number) => {
    (scene.fog as THREE.Fog).far = v;
  });
  gui.add(settings, 'pixelRatio', 0.6, 2, 0.05).onChange((v: number) => {
    renderer.setPixelRatio(v);
  });
  gui.close();
  gui.hide();

  let guiVisible = false;
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH') {
      guiVisible = !guiVisible;
      gui.show(guiVisible);
      hud.hidden = !guiVisible;
    }
    if (e.code === 'KeyR') {
      spawn.y = terrain.heightAt(spawn.x, spawn.z) + 1.1;
      player.teleport(spawn.x, spawn.y, spawn.z);
      camRig.snap(player.position, world, player.collider);
    }
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // --- Warm up + verify ---------------------------------------------------
  verifyColliderAlignment(terrain, world);

  // Dev-only handle for poking the scene from the console / automation.
  (window as unknown as Record<string, unknown>).__vv = {
    scene,
    player,
    terrain,
    vegetation,
    get grass() { return grass; },
    river,
    splash,
    renderer,
    world,
    camRig,
    traveller,
    input,
    life,
    frameStats,
    journey,
    preferences,
    sound,
  };

  loader.style.opacity = '0';
  setTimeout(() => loader.remove(), 600);

  // --- Loop ---------------------------------------------------------------
  let accumulator = 0;
  let last = performance.now();
  let frames = 0;
  let fpsTimer = 0;
  let fps = 0;
  let splashTimer = 0;

  const sunOffset = new THREE.Vector3(60, 95, 45);

  function frame(now: number): void {
    const rawDt = (now - last) / 1000;
    frameStats.record(rawDt * 1000);
    last = now;
    const dt = Math.min(rawDt, 0.25);
    sound.update(player.horizontalSpeed, player.flightMode === 'glide' || player.flightMode === 'fly',
      River.contains(player.position.x, player.position.y, player.position.z), preferences.paused);
    if (preferences.paused) {
      accumulator = 0;
      requestAnimationFrame(frame);
      return;
    }

    accumulator += dt;
    let steps = 0;
    let inWater = false;
    while (accumulator >= FIXED_DT && steps < MAX_STEPS) {
      inWater = River.contains(player.position.x, player.position.y, player.position.z);
      player.speedMultiplier = inWater ? 0.52 : 1;

      player.update(FIXED_DT, input, camRig.yawForMovement);
      world.step();
      accumulator -= FIXED_DT;
      steps++;

      if (inWater && player.horizontalSpeed > 1.0) {
        splashTimer -= FIXED_DT;
        if (splashTimer <= 0) {
          splashTimer = 0.09;
          splash.emit(
            player.position.x,
            riverSurfaceY(player.position.z) + 0.06,
            player.position.z,
            3,
            player.horizontalSpeed > 5 ? 1.5 : 1,
          );
        }
      }
    }
    if (steps === MAX_STEPS) accumulator = 0; // drop the backlog, never spiral

    syncProps();

    const alpha = accumulator / FIXED_DT;
    player.syncVisuals(alpha);
    journey.update(dt, now * .001, input.consumeInteract());
    journeyHud.update(journey);
    minimap.update(dt, player, journey, preferences.mapVisible);
    traveller.update(dt, player.horizontalSpeed, player.isGrounded, player.verticalSpeed, player.flightMode, input.resting);
    camRig.update(dt, input, player.position, world, player.collider);

    const t = now * 0.001;
    const fog = scene.fog as THREE.Fog;
    river.update(t, fog);
    atmosphere.update(t, player.position);
    life.update(t, dt, player.position);
    terrain.update(player.position);
    vegetation.update(player.position);
    grass.update(t, player.position, fog);
    splash.update(dt);
    const warmth = 0.5 + Math.sin(t / 150) * 0.5;
    sun.color.setRGB(1, 0.76 + warmth * 0.12, 0.5 + warmth * 0.2);
    sun.intensity = 1.8 + warmth * 0.35;
    energy.value = player.capeEnergy;
    const touchMode = document.body.classList.contains('touch-mode');
    flightLabel.textContent = input.resting ? 'Resting' : player.flightMode === 'ground'
      ? touchMode ? 'Tap Jump / Flight · hold to glide' : 'Space to leap · hold to glide' : player.flightMode === 'fly'
        ? 'Rising' : player.flightMode === 'glide'
          ? touchMode ? 'Gliding · tap Jump / Flight to rise' : 'Gliding · tap Space to rise'
          : touchMode ? 'Hold Jump / Flight to spread your cape' : 'Hold Space to spread your cape';

    // Shadow camera follows the player, snapped to shadow texels to avoid
    // shimmering while walking.
    const texel = (shadowExtent * 2) / sun.shadow.mapSize.x;
    const tx = Math.round(player.position.x / texel) * texel;
    const tz = Math.round(player.position.z / texel) * texel;
    sun.position.set(tx + sunOffset.x, player.position.y + sunOffset.y, tz + sunOffset.z);
    sun.target.position.set(tx, player.position.y, tz);
    sun.target.updateMatrixWorld();

    renderer.render(scene, camera);

    frames++;
    fpsTimer += rawDt;
    if (fpsTimer >= 0.4) {
      fps = Math.round(frames / fpsTimer);
      frames = 0;
      fpsTimer = 0;
      const p = player.position;
      hud.textContent =
        `${fps} fps | ${renderer.info.render.calls} calls | ` +
        `${(renderer.info.render.triangles / 1000).toFixed(0)}k tris | ` +
        `x ${p.x.toFixed(0)} y ${p.y.toFixed(0)} z ${p.z.toFixed(0)}` +
        `${player.isGrounded ? '' : ' | airborne'}`;
    }
    requestAnimationFrame(frame);
  }

  requestAnimationFrame(frame);
}

/** Sky dome with a vertical gradient - cheap and matches the fog colour. */
function buildSky(): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      topColor: { value: SKY_TOP },
      bottomColor: { value: HORIZON },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y * 1.15 + 0.12, 0.0, 1.0);
        gl_FragColor = vec4(mix(bottomColor, topColor, pow(h, 0.85)), 1.0);
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(3000, 24, 16), material);
  mesh.name = 'sky';
  return mesh;
}

/** A handful of dynamic crates/stones: proof that Rapier bodies are alive. */
function spawnProps(world: RAPIER.World, scene: THREE.Scene, terrain: Terrain): void {
  const geo = new THREE.BoxGeometry(0.7, 0.7, 0.7);
  const mat = new THREE.MeshStandardMaterial({ color: '#8a5a34', roughness: 0.85 });

  for (let i = 0; i < 14; i++) {
    const angle = i * 1.7;
    const x = Math.cos(angle) * (5 + i * 0.6);
    const z = Math.sin(angle) * (5 + i * 0.6);
    const y = terrain.heightAt(x, z) + 1.2 + i * 0.35;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    scene.add(mesh);

    const body = world.createRigidBody(
      RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setRotation({ x: Math.random(), y: Math.random(), z: Math.random(), w: 1 }),
    );
    world.createCollider(
      RAPIER.ColliderDesc.cuboid(0.35, 0.35, 0.35).setDensity(280).setFriction(0.9),
      body,
    );

    // Simple visual sync each frame would be per-object; 14 is cheap, and this
    // moves to a pooled batcher in Phase 1.
    props.push({ mesh, body });
  }
}

const props: { mesh: THREE.Mesh; body: RAPIER.RigidBody }[] = [];

function syncProps(): void {
  for (const p of props) {
    const t = p.body.translation();
    const r = p.body.rotation();
    p.mesh.position.set(t.x, t.y, t.z);
    p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
  }
}

/**
 * Compares a downward physics raycast against the mesh grid. If the heightfield
 * were transposed or scaled wrong this reports a huge error immediately.
 */
function verifyColliderAlignment(terrain: Terrain, world: RAPIER.World): void {
  const probes: [number, number][] = [
    [0, 0],
    [120, -80],
    [-200, 150],
    [300, 300],
    [-320, -260],
  ];

  let maxError = 0;
  let hits = 0;

  // Scene-query structures are only built during a step.
  world.step();

  for (const [x, z] of probes) {
    const ray = new RAPIER.Ray({ x, y: 500, z }, { x: 0, y: -1, z: 0 });
    const hit = world.castRay(ray, 1000, true);
    if (!hit) {
      console.warn(`[terrain] no collider under (${x}, ${z})`);
      continue;
    }
    hits++;
    const hitY = 500 - hit.timeOfImpact;
    maxError = Math.max(maxError, Math.abs(hitY - terrain.heightAt(x, z)));
  }

  const msg = `[terrain] collider vs mesh: ${hits}/${probes.length} probes hit, max error ${maxError.toFixed(3)} m`;
  if (hits !== probes.length || maxError > 2) console.error(msg);
  else console.log(msg);
}

boot().catch((err) => {
  console.error(err);
  const el = document.querySelector<HTMLDivElement>('#loader-text');
  if (el) el.textContent = `Failed to start: ${String(err)}`;
});


