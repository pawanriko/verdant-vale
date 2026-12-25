import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { Input } from './core/input.ts';
import { FrameStats } from './core/frame-stats.ts';
import { FrameLimiter } from './core/frame-limiter.ts';
import { Terrain } from './world/terrain.ts';
import { River } from './world/water.ts';
import { riverCenterX, riverSurfaceY } from './world/river-path.ts';
import { Vegetation } from './world/vegetation.ts';
import { GrassField } from './world/grass.ts';
import { SplashSystem } from './vfx/splash.ts';
import { CollectBursts } from './vfx/collect-burst.ts';
import { Player } from './gameplay/player.ts';
import { Traveller } from './gameplay/character.ts';
import { ThirdPersonCamera } from './gameplay/camera.ts';
import { Atmosphere } from './world/atmosphere.ts';
import { WorldLife, type GrazerState } from './world/life.ts';
import { Journey } from './tasks/journey.ts';
import { JourneyHud } from './ui/journey-hud.ts';
import { Soundscape } from './audio/soundscape.ts';
import { Settings } from './ui/settings.ts';
import { Minimap, type MapMarker } from './ui/minimap.ts';
import { PreferenceStore, type AndroidPreferences } from './core/preferences.ts';
import { anisotropyFor, graphicsTier, pixelRatioFor, shadowMapSizeFor } from './core/graphics-quality.ts';
import { SkyCycle } from './world/sky-cycle.ts';
import { WeatherSystem } from './world/weather.ts';
import { RealmPortals, type RealmDefinition, type RealmId } from './world/realms.ts';
import { ThermalField, TrailMotes } from './world/traversal.ts';
import { PostProcessing } from './world/post-processing.ts';
import { Exploration } from './world/exploration.ts';
import { SideQuests } from './tasks/side-quests.ts';
import { PhotoMode } from './ui/photo-mode.ts';
import { HomeScreen } from './ui/home-screen.ts';
import { AssetLoader } from './world/asset-loader.ts';
import { ASSET_MANIFEST, AMBIENT_ASSET_IDS, CRITICAL_ASSET_IDS } from './world/asset-manifest.ts';
import { App } from '@capacitor/app';
import './style.css';
import './worlds.css';
import { SaveStore, travel, WORLDS } from './core/save.ts';
import { WindGate } from './world/wind-gate.ts';
import { Biome } from './world/biomes.ts';
import { planSites } from './world/sites.ts';
import { Residents } from './world/residents.ts';
import { Wildlife } from './world/wildlife.ts';
import { Companions } from './gameplay/companions.ts';
import { bindThread } from './tasks/thread.ts';

const FIXED_DT = 1 / 60;
const MAX_STEPS = 5;

async function boot(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  const hud = document.querySelector<HTMLDivElement>('#hud')!;
  const loader = document.querySelector<HTMLDivElement>('#loader')!;
  const loaderText = document.querySelector<HTMLDivElement>('#loader-text')!;
  const loaderBar = document.querySelector<HTMLSpanElement>('#loader-bar-fill')!;
  const loaderPct = document.querySelector<HTMLSpanElement>('#loader-pct')!;
  const loaderTip = document.querySelector<HTMLParagraphElement>('#loader-tip')!;
  let loaderStagePct = 0;
  let loaderDone = false;
  const setProgress = (pct: number, label: string) => {
    if (loaderDone) return;
    const next = Math.max(0, Math.min(100, Math.round(pct)));
    if (next < loaderStagePct) return;
    loaderStagePct = next;
    loaderText.textContent = label;
    loaderBar.style.width = `${loaderStagePct}%`;
    loaderPct.textContent = `${loaderStagePct}%`;
  };
  const LOADING_TIPS = [
    'Hold Space in the air to glide — tap again to flap higher.',
    'Golden light seeds refill your cape. Landing also restores it.',
    'Rest with Q to recharge, or kindle shrines for sunshards.',
    'Tap the full map anywhere to drop a waypoint.',
    'Ride a grazer, sail the river, or dash with F.',
    'Photo mode (P) hides the HUD — frame the perfect sunset.',
  ];
  let tipIndex = 0;
  loaderTip.textContent = LOADING_TIPS[0];
  const tipTimer = window.setInterval(() => {
    tipIndex = (tipIndex + 1) % LOADING_TIPS.length;
    loaderTip.textContent = LOADING_TIPS[tipIndex];
  }, 2600);
  // Yield to the browser between boot stages so the progress bar and tips
  // actually paint (rAF + a macrotask turn flushes the frame and timers).
  const paint = () => new Promise<void>(resolve => requestAnimationFrame(() => window.setTimeout(resolve, 0)));
  const energy = document.querySelector<HTMLMeterElement>('#cape-energy')!;
  const flightLabel = document.querySelector<HTMLElement>('#flight-label')!;
  const preferenceStore = new PreferenceStore();
  const prefs = preferenceStore.prefs;
  const save = new SaveStore();
  const progress = save.progress;
  const biomeIndex = progress.thread.world;
  const low = () => prefs.quality === 'economy' || prefs.quality === 'balanced';
  const portrait = matchMedia('(orientation:portrait)');
  const frameLimiter = new FrameLimiter(prefs.fpsLimit);
  let adaptiveScale = 1;
  let wasTimeLocked = prefs.lockTime;
  let lastPrefTimeOfDay = prefs.timeOfDay;

  // --- Physics ------------------------------------------------------------
  setProgress(12, 'Starting physics...');
  await paint();
  await RAPIER.init();

  const world = new RAPIER.World({ x: 0, y: -26, z: 0 });
  world.timestep = FIXED_DT;

  // --- Renderer & scene ---------------------------------------------------
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  const bootTier = graphicsTier(prefs.quality);
  renderer.setPixelRatio(pixelRatioFor(prefs.quality, window.devicePixelRatio, prefs.renderScale, 1));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  // Soft shadows only where the tier can afford the wider PCF kernel;
  // Economy/Balanced keep plain PCF (and Economy disables casting below).
  renderer.shadowMap.type = bootTier.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  // Explicit even though it is the current three.js default: the custom
  // sky/water/grass shaders include colorspace_fragment and assume sRGB out.
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(new THREE.Color('#eedcc6'), 190, 820);

  const camera = new THREE.PerspectiveCamera(
    62,
    window.innerWidth / window.innerHeight,
    0.1,
    4200,
  );

  const atmosphere = new Atmosphere(scene);

  const hemi = new THREE.HemisphereLight('#fff0d9', '#69816b', 1.5);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight('#ffd5a0', 2.0);
  sun.castShadow = prefs.shadows && prefs.quality !== 'economy';
  const bootShadowSize = shadowMapSizeFor(prefs.quality, renderer.capabilities.maxTextureSize);
  sun.shadow.mapSize.set(bootShadowSize, bootShadowSize);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 320;
  // Mutable: applyPreferences retunes the extent per quality tier, and the
  // per-frame texel snap below reads the live value.
  let shadowExtent = bootTier.shadowExtent;
  sun.shadow.camera.left = -shadowExtent;
  sun.shadow.camera.right = shadowExtent;
  sun.shadow.camera.top = shadowExtent;
  sun.shadow.camera.bottom = -shadowExtent;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.35;
  scene.add(sun);
  scene.add(sun.target);
  const skyCycle = new SkyCycle(scene, sun, hemi, scene.fog as THREE.Fog);
  skyCycle.setFogScale(bootTier.fogScale);

  // --- Realism foundation: streamed assets (real progress, non-blocking optional) ---
  setProgress(18, 'Loading realism assets...');
  await paint();
  const assets = new AssetLoader(ASSET_MANIFEST, renderer);
  await assets.loadGroup(CRITICAL_ASSET_IDS, (p) => {
    const pct = 18 + Math.round(p.percent * 18);
    setProgress(pct, `Loading ${p.label}...`);
  });
  const groundDetail = assets.getTexture('ground-detail');
  const rockDetail = assets.getTexture('rock-detail');
  // Terrain detail is viewed at grazing angles almost everywhere; anisotropy
  // is what keeps it from smearing into mush a few metres ahead. Tier-capped
  // and device-clamped, re-applied when the quality preset changes.
  const detailTextures = [groundDetail, rockDetail, assets.getTexture('terrain-normal')]
    .filter((t): t is THREE.Texture => t !== null);
  const applyAnisotropy = (quality: AndroidPreferences['quality']) => {
    const value = anisotropyFor(quality, renderer.capabilities.getMaxAnisotropy());
    for (const texture of detailTextures) {
      if (texture.anisotropy !== value) {
        texture.anisotropy = value;
        texture.needsUpdate = true;
      }
    }
  };
  applyAnisotropy(prefs.quality);
  // Environment lighting: real HDR sky when present, PNG equirect as fallback.
  const skyHdrTex = assets.getHDR('sky-hdr');
  const skyEnvTex = assets.getTexture('sky-env');
  const envSource = skyHdrTex ?? skyEnvTex;
  if (envSource) {
    envSource.mapping = THREE.EquirectangularReflectionMapping;
    if (envSource === skyEnvTex) envSource.colorSpace = THREE.SRGBColorSpace;
    const pmrem = new THREE.PMREMGenerator(renderer);
    const env = pmrem.fromEquirectangular(envSource).texture;
    scene.environment = env;
    scene.environmentIntensity = 0.28;
    pmrem.dispose();
  }
  // Stream non-critical ambience in the background (does not block first playable
  // frame). The promise is chained to the soundscape AFTER it is constructed
  // below, so a fast decode can never hit a TDZ reference.
  const ambientLoad = assets.loadGroup(AMBIENT_ASSET_IDS, (p) => {
    // Only nudge the bar during boot; never regress or override final stages.
    if (!loaderDone && loaderStagePct >= 92 && loaderStagePct < 96) {
      const pct = Math.min(95, 92 + Math.round(p.percent * 3));
      setProgress(pct, `Streaming ambience (${p.label})...`);
    }
  });

  // --- Terrain ------------------------------------------------------------
  setProgress(38, `Sculpting ${WORLDS[biomeIndex]}...`);
  await paint();
  const seed = 20261313 + biomeIndex * 7919;
  const sites = planSites(biomeIndex);
  const noise = biomeIndex ? new (await import('fastnoise-lite')).default(seed) : null;
  const terrain = new Terrain({ size: 2000, resolution: 384, seed, detailTexture: groundDetail, rockTexture: rockDetail,
    sites, normalTexture: assets.getTexture('terrain-normal'),
    relief: noise ? (x,z) => noise.GetNoise(x*.6,z*.6)*[0,6,12,18,9][biomeIndex] : undefined });
  scene.add(terrain.mesh);

  const groundBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  world.createCollider(terrain.colliderDesc(), groundBody);
  // Probe just the heightfield, before ice, rooftops and floating islands can intercept rays.
  verifyColliderAlignment(terrain, world);

  // --- World dressing ------------------------------------------------------
  setProgress(52, 'Carving the river...');
  await paint();
  const river = new River(terrain.size);
  scene.add(river.mesh);
  river.update(0, scene.fog as THREE.Fog);

  setProgress(68, `Planting ${WORLDS[biomeIndex]}...`);
  await paint();
  const vegetation = new Vegetation(terrain, world, {
    biomeIndex,
    density: low() ? 0.55 : prefs.quality === 'ultra' ? 1.25 : 1,
  });
  scene.add(vegetation.group);
  const terrainMaterial = (terrain.mesh.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial;
  const vegetationMaterials = new Set<THREE.MeshStandardMaterial>();
  vegetation.group.traverse(object => {
    if (object instanceof THREE.InstancedMesh) {
      vegetationMaterials.add(object.material as THREE.MeshStandardMaterial);
    }
  });
  const applyVegetationTint = (id: RealmId) => {
    const tint = id === 'snow' ? '#cfe2ee' : id === 'desert' ? '#eccf9a' : id === 'floating' ? '#c2dcc8' : '#ffffff';
    for (const material of vegetationMaterials) material.color.set(tint);
  };

  setProgress(80, 'Growing grass...');
  await paint();
  let grassTier: 'low' | 'high' | 'ultra' = low() ? 'low' : prefs.quality === 'ultra' ? 'ultra' : 'high';
  let grass = new GrassField(terrain, {
    biomeIndex,
    quality: grassTier,
    radius: grassTier === 'low' ? 24 : grassTier === 'ultra' ? 36 : 30,
    tufts: grassTier === 'low' ? 3500 : grassTier === 'ultra' ? 12000 : 8000,
  });
  scene.add(grass.mesh);
  const life = new WorldLife(scene, terrain);

  const splash = new SplashSystem();
  const bursts = new CollectBursts();
  scene.add(bursts.points);
  splash.attachTo(scene);

  // --- Player -------------------------------------------------------------
  setProgress(92, 'Placing the traveller...');
  await paint();
  const spawn = terrain.findSpawn();
  spawn.y += 1.1;

  const traveller = new Traveller();
  scene.add(traveller.group);
  const player = new Player(world, spawn, traveller.group);
  const journey = new Journey(scene, terrain, player, traveller, bursts, save);
  const journeyHud = new JourneyHud();
  const sound = new Soundscape();
  sound.chapter = biomeIndex;
  void ambientLoad.then(() => {
    // Actually play the streamed loops (gesture-gated inside the soundscape).
    sound.setAmbientLoop('wind-loop', assets.getAudio('wind-loop'), 0.14);
    sound.setAmbientLoop('water-loop', assets.getAudio('water-loop'), 0.0);
  });
  const baseTuning = { ...player.tuning };
  let recentDiscovery = 0;
  let mountedAnimal: GrazerState | null = null;
  let sideQuests: SideQuests | undefined;
  const award = (xp: number, currency: number) => {
    const before = Math.floor(progress.xp / 300) + 1;
    progress.xp += xp;
    progress.currency += currency;
    const after = Math.floor(progress.xp / 300) + 1;
    if (after > before) {
      // Real level-up rewards: sunshards, a full cape, and at milestones a
      // second air dash (level 3) / the Comet cape (level 5).
      progress.currency += (after - before) * 30;
      if (after >= 5 && !progress.cosmeticsOwned.includes('comet')) {
        progress.cosmeticsOwned.push('comet');
      }
    }
    journey.save.persist();
    if (after > before) {
      player.rechargeCape(1);
      player.airDashCharges = after >= 3 ? 2 : 1;
      const extras = after >= 5 ? ' Comet cape unlocked in Settings!' : after >= 3 ? ' Second air dash unlocked!' : '';
      journey.showMessage(`Level ${after}! Cape refilled, +${(after - before) * 30} sunshards.${extras}`);
      sound.play('bell');
    }
  };
  const applyTalents = () => {
    const talents = progress.talents;
    const gear = progress.gear;
    player.tuning.runSpeed = baseTuning.runSpeed * (1 + 0.07 * talents.swift);
    player.tuning.glideSpeed = baseTuning.glideSpeed * (1 + 0.06 * talents.wings) * (gear.windCharm ? 1.1 : 1);
    player.tuning.glideDrain = baseTuning.glideDrain * (1 - 0.12 * talents.wings);
    player.tuning.flapCost = baseTuning.flapCost * (1 - 0.1 * talents.wings);
    player.tuning.groundRecharge = baseTuning.groundRecharge * (1 + 0.25 * talents.deepLight);
    player.tuning.restRecharge = baseTuning.restRecharge * (1 + 0.25 * talents.deepLight);
    player.tuning.jumpVelocity = baseTuning.jumpVelocity * (gear.stoneBoots ? 1.08 : 1);
  };
  applyTalents();
  player.airDashCharges = Math.floor(progress.xp / 300) + 1 >= 3 ? 2 : 1;
  journey.save.onAdopt = () => {
    if (progress.thread.world !== biomeIndex) { location.reload(); return; }
    journey.applyProfile();
    applyTalents();
    player.airDashCharges = Math.floor(progress.xp / 300) + 1 >= 3 ? 2 : 1;
  };
  if (Math.floor(progress.xp / 300) + 1 >= 5 && !progress.cosmeticsOwned.includes('comet')) {
    progress.cosmeticsOwned.push('comet');
    journey.save.persist();
  }
  const buySecondWind = () => {
    if (progress.gear.secondWind) { journey.showMessage('Second Wind is already yours.'); return; }
    if (progress.currency < 90) { journey.showMessage('Second Wind costs 90 sunshards — shrines and quests leave them like dew.'); return; }
    progress.currency -= 90;
    progress.gear.secondWind = true;
    journey.save.persist();
    sound.play('task');
    journey.showMessage('Second Wind bought — an empty cape will fill itself once, high above the ground.');
  };
  const craftItem = (item: 'windCharm' | 'stoneBoots') => {
    if (item === 'windCharm') {
      if (progress.gear.windCharm) { journey.showMessage('Wind Charm already hums at your belt.'); return; }
      if (progress.materials.feather < 3 || progress.materials.bloom < 2) {
        journey.showMessage('Wind Charm needs 3 feathers and 2 blooms.'); return;
      }
      progress.materials.feather -= 3; progress.materials.bloom -= 2; progress.gear.windCharm = true;
    } else {
      if (progress.gear.stoneBoots) { journey.showMessage('Stone Boots already grip every ledge.'); return; }
      if (progress.materials.stone < 3) { journey.showMessage('Stone Boots need 3 river stones.'); return; }
      progress.materials.stone -= 3; progress.gear.stoneBoots = true;
    }
    applyTalents();
    journey.save.persist();
    sound.play('task');
    journey.showMessage(item === 'windCharm' ? 'Wind Charm crafted — gliding feels lighter.' : 'Stone Boots crafted — leaps reach a little higher.');
  };
  const buyVendor = () => {
    if (!progress.cosmeticsOwned.includes('comet')) {
      if (progress.currency >= 120) {
        progress.currency -= 120;
        progress.cosmeticsOwned.push('comet');
        journey.save.persist();
        sound.play('task');
        journey.showMessage('Comet cape bought! Choose it in Settings → Traveller.');
        return;
      }
      journey.showMessage('The vendor turns a teal-green cape in the light. "120 sunshards, traveller."');
      return;
    }
    buySecondWind();
  };
  const exploration = new Exploration(scene, terrain, {
    onToast: text => journey.showMessage(text),
    onShrine: id => sideQuests?.onShrine(id),
    onNote: id => sideQuests?.onNote(id),
    onLoot: (id, material) => {
      if (progress.loot.includes(id)) return;
      progress.loot.push(id);
      progress.materials[material] += 1;
      award(15, 5);
      recentDiscovery = 1;
      journey.showMessage(`Found ${material} (+1)`);
    },
    onDiscover: id => {
      sideQuests?.onDiscover(id);
      if (id.startsWith('rest-') || id.startsWith('route-')) sideQuests?.onRoute();
      recentDiscovery = 1;
    },
    onVendor: buyVendor,
    onForge: () => {
      if (!progress.gear.windCharm && progress.materials.feather >= 3 && progress.materials.bloom >= 2) craftItem('windCharm');
      else if (!progress.gear.stoneBoots && progress.materials.stone >= 3) craftItem('stoneBoots');
      else journey.showMessage('The forge is cold. Wind Charm: 3 feathers + 2 blooms · Stone Boots: 3 stones.');
    },
  }, {
    litShrines: new Set(progress.shrines),
    discoveries: new Set(progress.discoveries),
    collectedLoot: new Set(progress.loot),
  }, bursts, { world, body: groundBody });
  sideQuests = new SideQuests(scene, exploration.raceRings, progress, () => journey.save.persist(), {
    toast: text => journey.showMessage(text),
    award,
  });
  await paint();
  journey.onEvent = event => {
    sound.play(event);
    if (event === 'light') { award(10, 0); sideQuests?.onLight(); }
    else if (event === 'task') award(60, 25);
    else if (event === 'bell') award(80, 40);
  };

  const camRig = new ThirdPersonCamera(camera);
  // Face spawn toward the first landmark so the opening steps have purpose.
  const firstGoal = journey.landmarks[0]?.position;
  if (firstGoal) {
    player.faceToward(firstGoal.x, firstGoal.z);
    camRig.yaw = Math.atan2(-(firstGoal.x - spawn.x), -(firstGoal.z - spawn.z));
  } else {
    camRig.yaw = Math.PI * 0.15;
  }
  camRig.pitch = 0.28;
  camRig.snap(spawn, world, player.collider);

  const realms = new RealmPortals(scene, terrain, world, groundBody);
  // Real GLB prop (original stone lantern, loaded via the asset pipeline):
  // clones ring the valley portal spawn. Optional at runtime if missing.
  const lanternGltf = assets.getGLTF('stone-lantern-meshopt');
  if (lanternGltf) {
    const valleySpawn = realms.definitions[0].spawnPosition;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const lx = valleySpawn.x + Math.cos(a) * 6.5;
      const lz = valleySpawn.z + Math.sin(a) * 6.5;
      const lantern = lanternGltf.scene.clone(true);
      lantern.position.set(lx, terrain.heightAt(lx, lz), lz);
      lantern.rotation.y = a;
      lantern.traverse((o) => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; } });
      scene.add(lantern);
    }
  }
  let currentRealm: RealmDefinition = realms.definitions[0];
  // Traversal layer: thermal columns + recharge mote trails from the valley
  // hub to each district (and the Great Tree), so the 2 km world is flyable
  // mostly airborne. Routes fan out from the valley portal spawn.
  const routeTargets = [
    ...realms.definitions.slice(1).map(d => d.spawnPosition),
    ...exploration.landmarkPositions.filter((_, i) => exploration.landmarkIds[i] === 'giant-tree'),
  ];
  const thermalField = new ThermalField(terrain, routeTargets, exploration.shrines.map(s => s.position));
  scene.add(thermalField.group);
  const trailMotes = new TrailMotes(terrain, routeTargets, realms.definitions[0].spawnPosition);
  scene.add(trailMotes.group);
  realms.onTravel = realm => {
    currentRealm = realm;
    const progress = journey.save.progress;
    progress.realm = realm.id;
    if (!progress.realmsVisited.includes(realm.id)) progress.realmsVisited.push(realm.id);
    journey.save.persist();
    weather.setRealm(realm.id);
    applyVegetationTint(realm.id);
    camRig.snap(player.position, world, player.collider);
  };
  const weather = new WeatherSystem(scene);
  weather.onThunder = () => sound.playThunder();
  const post = new PostProcessing(renderer, scene, camera);
  const photo = new PhotoMode({
    onZoom: delta => { camRig.distance = Math.min(22, Math.max(3, camRig.distance - delta)); },
    onGrade: grade => post.setGrade(grade),
    onEnabledChange: enabled => { if (!enabled) { post.setGrade(prefs.grade); camRig.distance = prefs.cameraDistance; } },
    capture: () => {
      post.render(scene, camera);
      const dataUrl = canvas.toDataURL('image/png');
      const downloadFallback = (url: string) => {
        const link = document.createElement('a');
        link.href = url;
        link.download = 'verdant-vale-photo.png';
        link.click();
      };
      const capacitor = (window as unknown as {
        Capacitor?: { isNativePlatform?: () => boolean };
      }).Capacitor;
      if (capacitor?.isNativePlatform?.()) {
        // Android WebView silently drops <a download>; write via Filesystem
        // and hand the file to the system share sheet instead.
        void (async () => {
          try {
            const { Filesystem, Directory } = await import('@capacitor/filesystem');
            const written = await Filesystem.writeFile({
              path: 'verdant-vale-share.png',
              data: dataUrl.split(',')[1] ?? '',
              directory: Directory.Cache,
            });
            const { Share } = await import('@capacitor/share');
            await Share.share({ title: 'Verdant Vale photo', files: [written.uri] });
          } catch {
            downloadFallback(dataUrl);
          }
        })();
        return;
      }
      canvas.toBlob(blob => {
        if (!blob) { downloadFallback(dataUrl); return; }
        const url = URL.createObjectURL(blob);
        downloadFallback(url);
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      });
    },
  });
  const minimap = new Minimap(terrain);
  document.querySelector('#full-map-title')!.textContent=WORLDS[biomeIndex]+' · N ↑';
  document.querySelector('#journey-hud .eyebrow')!.textContent=WORLDS[biomeIndex];
  const biome = new Biome(scene, terrain, world, biomeIndex);
  setProgress(94,'Raising halls and carving crystal chambers…');
  await paint();
  const { district } = await import('./world/district.ts');
  const town = district(scene,world,terrain,sites,biomeIndex,progress);
  const residents=new Residents(scene,terrain,sites,biomeIndex,exploration.landmarkPositions[0]);
  const wildlife=new Wildlife(scene,world,terrain,sites,biomeIndex,exploration.loot.map(o=>o.position));
  const rides=new Companions(scene,player,terrain,progress);
  const creak = () => sound.creak();
  let transferring = false;
  const changeWorld = (n:number) => {
    if (transferring || gameState !== 'playing' || n===biomeIndex) return;
    persistPosition();
    if (!travel(progress,n)) return;
    transferring = true;
    save.persist();
    if (!save.available || progress.thread.world !== n) {
      if (progress.thread.world === n) travel(progress,biomeIndex);
      transferring=false;
      journey.showMessage('The Wind Map could not be saved. Free some storage to travel.');
      return;
    }
    sessionStorage.setItem('wind-arrival','1');
    location.reload();
  };
  const gate = new WindGate(scene,terrain,biomeIndex === 4 ? biome.islands.at(-1)! :
    exploration.landmarkPositions[[0,2,3,1][biomeIndex]],progress,changeWorld);
  await paint();
  const spiritMarker: MapMarker = {
    x: journey.spiritPosition.x, z: journey.spiritPosition.z,
    label: 'Seed spirit', color: '#ffe9a8', active: false,
  };
  const waypointMarker: MapMarker = {
    x: NaN, z: NaN, label: 'Waypoint', color: '#8dff9a', active: false, waypoint: true,
  };
  const mapMarkers: MapMarker[] = [
    ...journey.landmarks.map(landmark => ({
      id: landmark.id, fastTravel: false,
      x: landmark.position.x, z: landmark.position.z,
      label: landmark.name, color: '#ffd166', active: false,
    })),
    ...realms.definitions.map(realm => ({
      id: `realm:${realm.id}`, fastTravel: false,
      x: realm.portalPosition.x, z: realm.portalPosition.z,
      label: `${realm.name} portal`, color: '#9be7ff', active: false,
    })),
    ...exploration.landmarkPositions.map((p, i) => ({
      id: exploration.landmarkIds[i], fastTravel: false,
      x: p.x, z: p.z,
      label: ({ 'giant-tree': 'Great Tree', 'castle-spires': 'Castle Spires', 'broken-obelisks': 'Broken Obelisks', 'sky-crystals': 'Sky Crystals' } as Record<string, string>)[exploration.landmarkIds[i]] ?? exploration.landmarkIds[i],
      color: '#c3a6ff', active: false,
    })),
    ...exploration.routePositions.map((p, i) => ({
      id: exploration.routeIds[i], fastTravel: false,
      x: p.x, z: p.z,
      label: exploration.routeIds[i].startsWith('rest-') ? 'Rest spot'
        : exploration.routeIds[i].startsWith('route-ruin') ? 'Route ruins' : 'Still lake',
      color: '#ffd98a', active: false,
    })),
    spiritMarker,
    waypointMarker,
    gate.marker,
    ...town.markers,
    ...exploration.shrines.map(({position,id})=>({id,x:position.x,z:position.z,label:'Shrine',color:'#ffe1ae',fastTravel:progress.shrines.includes(id)})),
  ];
  minimap.onWaypoint = (x, z) => {
    progress.waypoint = { x, z };
    journey.save.persist();
    journey.showMessage(`Waypoint set · ${Math.round(Math.hypot(player.position.x - x, player.position.z - z))} m`);
  };
  minimap.onClearWaypoint = () => {
    if (!progress.waypoint) return;
    progress.waypoint = null;
    journey.save.persist();
    journey.showMessage('Waypoint cleared.');
  };
  minimap.onFastTravel = marker => {
    if (!marker.fastTravel || !marker.id) return;
    rides.summon('');
    mountedAnimal = null;
    exploration.cancelBoating();
    if (marker.id.startsWith('site-')) {
      const index=Number(marker.id.slice(5));
      const place=town.places[index];
      player.teleport(place.x,place.y+1.3,place.z+[25,32,24,14][index]);
      camRig.yaw=0;
      camRig.snap(player.position,world,player.collider);
    } else if (marker.id === 'gate' || marker.id.startsWith('shrine-')) {
      const z=marker.z+3;
      player.teleport(marker.x,(marker.id==='gate'?gate.position.y:terrain.heightAt(marker.x,z))+1.5,z);
      camRig.snap(player.position,world,player.collider);
    } else if (marker.id.startsWith('realm:')) {
      realms.travelTo(marker.id.slice(6) as RealmId, player);
      journey.showMessage(`Fast travel · ${currentRealm.name}`);
    } else {
      const landmark = journey.landmarks.find(entry => entry.id === marker.id);
      if (landmark) {
        realms.setCurrent('valley');
        currentRealm = realms.definitions[0];
        progress.realm = 'valley';
        journey.save.persist();
        weather.setRealm('valley');
        applyVegetationTint('valley');
        player.teleport(landmark.position.x, landmark.position.y + 2, landmark.position.z);
        camRig.snap(player.position, world, player.collider);
        journey.showMessage(`Fast travel · ${landmark.area}`);
      }
    }
  };
  if (journey.save.progress.realm !== 'valley') {
    realms.travelTo(journey.save.progress.realm, player);
  }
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

  // A few dynamic props so "real physics" is visible from the first minute.
  spawnProps(world, scene, terrain);

  // --- Input --------------------------------------------------------------
  const input = new Input(canvas);
  input.onZoom=delta=>{
    if(gameState==='playing'&&!photo.enabled&&!preferences.paused)
      prefs.cameraDistance=THREE.MathUtils.clamp(prefs.cameraDistance+delta,4.5,9.5);
  };
  const frameStats = new FrameStats();
  const applyPixelRatio = () => {
    renderer.setPixelRatio(pixelRatioFor(prefs.quality, window.devicePixelRatio, prefs.renderScale, adaptiveScale));
    post.setSize(window.innerWidth, window.innerHeight, renderer.getPixelRatio());
  };
  const applyPreferences = (next: AndroidPreferences) => {
    prefs.quality = next.quality;
    const tier: 'low' | 'high' | 'ultra' = low() ? 'low' : next.quality === 'ultra' ? 'ultra' : 'high';
    terrain.setQuality(tier);
    // View distance by quality: fog range scales so far landmarks read on
    // capable devices without paying for them on weaker ones.
    skyCycle.setFogScale(graphicsTier(next.quality).fogScale);
    if (tier !== grassTier) {
      grass.mesh.removeFromParent();
      grass.mesh.geometry.dispose();
      (grass.mesh.material as THREE.ShaderMaterial).uniforms.uMap.value.dispose();
      (grass.mesh.material as THREE.Material).dispose();
      grass = new GrassField(terrain, {
        biomeIndex,
        quality: tier,
        radius: tier === 'low' ? 24 : tier === 'ultra' ? 36 : 30,
        tufts: tier === 'low' ? 3500 : tier === 'ultra' ? 12000 : 8000,
      });
      scene.add(grass.mesh);
      grassTier = tier;
    }
    const tierConfig = graphicsTier(next.quality);
    const shadowSize = shadowMapSizeFor(next.quality, renderer.capabilities.maxTextureSize);
    if (sun.shadow.mapSize.x !== shadowSize) {
      sun.shadow.mapSize.set(shadowSize, shadowSize);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    if (shadowExtent !== tierConfig.shadowExtent) {
      shadowExtent = tierConfig.shadowExtent;
      sun.shadow.camera.left = -shadowExtent;
      sun.shadow.camera.right = shadowExtent;
      sun.shadow.camera.top = shadowExtent;
      sun.shadow.camera.bottom = -shadowExtent;
      sun.shadow.camera.updateProjectionMatrix();
    }
    const shadowType = tierConfig.softShadows ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (renderer.shadowMap.type !== shadowType) {
      renderer.shadowMap.type = shadowType;
      // The shadow-filter define is baked into every lit material's program;
      // without this the type change silently does nothing until reload.
      scene.traverse(object => {
        const material = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach(m => { m.needsUpdate = true; });
        else if (material) material.needsUpdate = true;
      });
    }
    sun.castShadow = next.shadows && next.quality !== 'economy';
    applyAnisotropy(next.quality);
    frameLimiter.setLimit(next.fpsLimit);
    if (!next.adaptiveResolution) adaptiveScale = 1;
    applyPixelRatio();
    post.setEffects(
      next.effects && !low(),
      Math.min(1.2, next.bloomStrength * tierConfig.bloomScale),
    );
    post.setGrade(next.grade);
    sound.volume = next.volume;
    sound.musicVolume = next.musicVolume;
    sound.effectsVolume = next.effectsVolume;
    sound.windVolume = next.windVolume;
    sound.muted = next.muted;
    sound.musicEnabled = next.musicEnabled;
    input.lookSensitivity = next.cameraSensitivity;
    input.movementSensitivity = next.movementSensitivity;
    input.invertY = next.invertY;
    input.applyTouchLayout(next.controlLayout);
    camRig.distance = next.cameraDistance;
    weather.setMode(next.weatherMode);
    skyCycle.dayLength = next.dayLength;
    // Locking via the checkbox captures the current sky time — but not when
    // the time slider itself was just moved (it sets lock+time together).
    if (next.lockTime && !wasTimeLocked && next.timeOfDay === lastPrefTimeOfDay) {
      next.timeOfDay = skyCycle.timeOfDay;
      preferenceStore.persist();
    }
    lastPrefTimeOfDay = next.timeOfDay;
    wasTimeLocked = next.lockTime;
    skyCycle.setLocked(next.lockTime);
    if (next.lockTime) skyCycle.setTimeOfDay(next.timeOfDay);
  };
  const preferences = new Settings(sound, journey, preferenceStore, {
    onPreferencesChanged: applyPreferences,
    onResetInput: () => input.reset(),
    onResetJourney: () => {
      transferring=true;
      journey.resetProgress();
      realms.travelTo('valley', player);
      window.setTimeout(() => location.reload(), 80);
    },
    onBuyTalent: kind => {
      const rank = progress.talents[kind];
      const cost = [40, 80, 140][rank];
      if (rank >= 3 || progress.currency < cost) return;
      progress.currency -= cost;
      progress.talents[kind] = rank + 1;
      applyTalents();
      journey.save.persist();
      sound.play('task');
      journey.showMessage(`${kind[0].toUpperCase()}${kind.slice(1)} improved to rank ${rank + 1}.`);
    },
    onCraft: craftItem,
    onBuySecondWind: buySecondWind,
  });

  // Premium top-right chrome: Bag (satchel: growth/talents/forge/vendor) + FPS badge.
  const bagButton = document.createElement('button');
  bagButton.type = 'button';
  bagButton.className = 'hud-icon-button bag-button';
  bagButton.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8h14l-1.2 11a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 8Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8M9.5 12.5h5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><span class="visually-hidden">Bag</span>`;
  bagButton.setAttribute('aria-label', 'Bag');
  bagButton.title = 'Bag — talents, forge and vendor';
  bagButton.addEventListener('click', event => {
    (event.currentTarget as HTMLElement).blur();
    preferences.show('#growth');
  });
  document.body.append(bagButton);
  const fpsBadge = document.createElement('div');
  fpsBadge.id = 'hud-fps';
  fpsBadge.textContent = '— FPS';
  document.body.append(fpsBadge);

  // Android back button: close the topmost layer instead of exiting the app.
  // (No-op listener registration on plain web; guarded in case of failure.)
  void App.addListener('backButton', ({ canGoBack }) => {
    if(story.dialog.open){story.dialog.close();return}
    if (preferences.paused) { preferences.dialog.close(); return; }
    if (photo.enabled) { photo.setEnabled(false); return; }
    if (minimap.fullMapOpen) { minimap.setOpen(false); return; }
    // In game: back goes home. On home: back confirms exit (or exits if already confirming).
    if (gameState === 'playing') { showHome(); return; }
    if (gameState === 'home') {
      if (home.exitConfirmVisible) { void App.exitApp().catch(() => { /* browser/WebView without the native bridge */ }); return; }
      home.showExitConfirm();
      return;
    }
    if (canGoBack) window.history.back();
    else void App.exitApp();
  }).catch(() => { /* browser/WebView without the native bridge */ });

  let gameState: 'home' | 'playing' = 'home';
  const story=bindThread({journey,player,residents,wildlife,rides,sites,terrain,scene,exploration,input,gate,islands:biome.islands,
    award:(xp,money)=>{applyTalents();award(xp,money)},chime:()=>sound.play('bell'),shop:buyVendor,
    sky:time=>{
      skyCycle.setLocked(time!==null||prefs.lockTime);
      if(time!==null||prefs.lockTime)skyCycle.setTimeOfDay(time??prefs.timeOfDay);
    },
    canOpen:()=>gameState==='playing'&&!preferences.paused&&!photo.enabled&&!minimap.fullMapOpen&&!exploration.boating&&!mountedAnimal,
  });
  document.body.classList.add('at-home');
  let lastSavedPos = progress.position ? { ...progress.position } : null;
  const persistPosition = () => {
    const p = player.position;
    if (transferring || (lastSavedPos && Math.hypot(p.x - lastSavedPos.x, p.y - lastSavedPos.y, p.z - lastSavedPos.z) < 2)) return;
    lastSavedPos = { x: p.x, y: p.y, z: p.z };
    progress.position = { ...lastSavedPos };
    journey.save.persist();
  };
  window.addEventListener('pagehide',()=>{ if (gameState==='playing') persistPosition(); });
  // Curated home backdrop: east-bank overlook across the river toward the
  // sunset hills, regardless of where the player left off.
  const goHomeVista = () => {
    const z = spawn.z;
    const cx = riverCenterX(z) + 26;
    player.teleport(cx, terrain.heightAt(cx, z) + 2.2, z);
    camRig.yaw = 1.0;
    camRig.pitch = 0.32;
    camRig.distance = 8;
    // Frame the traveller off-centre (left third) so they never stand
    // directly behind the Play button in the home backdrop.
    const dirX = Math.sin(camRig.yaw);
    const dirZ = Math.cos(camRig.yaw);
    camRig.lookOffset.set(dirZ * 2.6, -0.7, -dirX * 2.6);
    camRig.snap(player.position, world, player.collider);
  };
  const enterGameCommon = () => {
    if (gameState === 'playing') return;
    gameState = 'playing';
    document.body.classList.remove('at-home');
    home.hide();
    skyCycle.setLocked(prefs.lockTime);
    if (prefs.lockTime) skyCycle.setTimeOfDay(prefs.timeOfDay);
    camRig.lookOffset.set(0, 0, 0);
    camRig.distance=prefs.cameraDistance;
    story.sync();
    if(!progress.position){
      const first=story.targets[story.active];
      if(first) {
        camRig.yaw=Math.atan2(player.position.x-first.x,player.position.z-first.z);
        player.faceToward(first.x,first.z);
      }
    }
    journey.showMessage(story.active?'Follow the gold diamond · Interact to talk':'The Wind Map is open to you.');
    camRig.snap(player.position, world, player.collider);
    input.reset();
  };
  // Play = fresh start. With saved progress the home screen confirms first;
  // confirming resets the journey and reloads into a clean spawn.
  const enterGame = () => {
    if (gameState === 'playing') return;
    if (progress.thread.knots || progress.thread.flags.length || progress.lights.length > 0 || progress.tasks.length > 0 || progress.xp > 0 || progress.position) {
      transferring=true;
      journey.resetProgress();
      sessionStorage.setItem('wind-arrival','1');
      location.reload();
      return;
    }
    player.teleport(spawn.x, spawn.y, spawn.z);
    const firstGoal = journey.landmarks[0]?.position;
    if (firstGoal) {
      player.faceToward(firstGoal.x, firstGoal.z);
      camRig.yaw = Math.atan2(-(firstGoal.x - spawn.x), -(firstGoal.z - spawn.z));
      camRig.pitch = 0.28;
    }
    enterGameCommon();
  };
  // Continue = resume exactly at the saved position/realm.
  const continueGame = () => {
    if (gameState === 'playing') return;
    mountedAnimal = null;
    exploration.cancelBoating();
    const savedRealm = progress.realm ?? 'valley';
    realms.setCurrent(savedRealm);
    currentRealm = realms.definitions.find(realm => realm.id === savedRealm) ?? realms.definitions[0];
    progress.realm = currentRealm.id;
    weather.setRealm(currentRealm.id);
    applyVegetationTint(currentRealm.id);
    const saved = progress.position;
    // Save migration for the 2 km expansion: pre-expansion saves parked near
    // the OLD realm anchors (±215) now sit in central meadow. Redirect those
    // to the new far realm spawn instead of stranding the realm ambience.
    const OLD_ANCHORS = [
      { id: 'snow' as const, x: -215, z: -215 },
      { id: 'desert' as const, x: 215, z: 215 },
      { id: 'floating' as const, x: -215, z: 215 },
    ];
    const oldAnchor = saved && savedRealm !== 'valley'
      ? OLD_ANCHORS.find(a => a.id === savedRealm && Math.hypot(saved.x - a.x, saved.z - a.z) < 120)
      : undefined;
    if (oldAnchor && realms.travelTo(oldAnchor.id, player)) {
      camRig.distance = prefs.cameraDistance;
      camRig.pitch = 0.28;
      enterGameCommon();
      return;
    }
    if (saved) {
      // Re-ground on the resampled heightfield (heights shifted slightly);
      // floating-island saves legitimately sit well above the terrain.
      const groundY = terrain.heightAt(saved.x, saved.z) + 1.1;
      const y = savedRealm === 'floating' && saved.y > groundY + 16 ? saved.y : Math.max(saved.y, groundY);
      player.teleport(saved.x, y, saved.z);
    } else {
      player.teleport(spawn.x, spawn.y, spawn.z);
      camRig.yaw = Math.atan2(spawn.x-firstGoal.x, spawn.z-firstGoal.z);
    }
    camRig.distance = prefs.cameraDistance;
    camRig.pitch = 0.28;
    enterGameCommon();
  };
  const showHome = () => {
    if (gameState === 'home') return;
    rides.summon('');
    persistPosition();
    mountedAnimal = null;
    exploration.cancelBoating();
    gameState = 'home';
    document.body.classList.add('at-home');
    input.reset();
    goHomeVista();
    skyCycle.setLocked(true);
    skyCycle.setTimeOfDay(0.72);
    home.show();
  };
  const home = new HomeScreen({
    onPlay: enterGame,
    onContinue: continueGame,
    onSettings: () => preferences.show(),
    onCharacters: () => preferences.show('#character'),
    onExit: () => { void App.exitApp().catch(() => { /* browser/WebView without the native bridge */ }); },
  }, () => progress.thread.knots>0 || progress.thread.flags.length>0 || progress.lights.length > 0 || progress.tasks.length > 0 || progress.xp > 0 || progress.position !== null);
  document.querySelector<HTMLButtonElement>('#home-button')?.addEventListener('click', event => {
    (event.currentTarget as HTMLElement).blur();
    showHome();
  });

  let guiVisible = false;
  window.addEventListener('keydown', (e) => {
    const target = e.target;
    if (story.dialog.open || minimap.fullMapOpen || preferences.paused || (target instanceof HTMLElement &&
      (target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(target.tagName)))) return;
    if (e.code === 'KeyH') {
      guiVisible = !guiVisible;
      hud.hidden = !guiVisible;
    }
    if (e.code === 'KeyR' && gameState === 'playing') {
      rides.summon('');
      mountedAnimal = null;
      exploration.cancelBoating();
      realms.setCurrent('valley');
      currentRealm = realms.definitions[0];
      progress.realm = 'valley';
      journey.save.persist();
      weather.setRealm('valley');
      applyVegetationTint('valley');
      spawn.y = terrain.heightAt(spawn.x, spawn.z) + 1.1;
      player.teleport(spawn.x, spawn.y, spawn.z);
      camRig.snap(player.position, world, player.collider);
    }
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    post.setSize(window.innerWidth, window.innerHeight, renderer.getPixelRatio());
  });

  // Dev-only handle for poking the scene from the console / automation.
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__vv = {
      scene, gate, biome, assets, sites, town, residents, wildlife, rides, story,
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
      preferenceStore,
      prefs,
      sound,
      skyCycle,
      weather,
      realms,
      post,
      minimap,
      mapMarkers,
      exploration,
      thermals: thermalField,
      trails: trailMotes,
      bursts,
      photo,
      home,
      get gameState() { return gameState; },
      get sideQuests() { return sideQuests; },
      get mountedAnimal() { return mountedAnimal; },
    };
  }

  setProgress(96, 'Finalizing world...');
  await paint();
  setProgress(98, 'Preparing interface...');
  await paint();
  setProgress(100, 'Ready');
  loaderDone = true;
  window.clearInterval(tipTimer);
  loader.style.opacity = '0';
  window.setTimeout(() => loader.remove(), 600);
  goHomeVista();
  skyCycle.setLocked(true);
  skyCycle.setTimeOfDay(0.72);
  home.show();
  if (sessionStorage.getItem('wind-arrival')) {
    sessionStorage.removeItem('wind-arrival');
    continueGame();
    journey.showMessage(WORLDS[biomeIndex]);
  }

  // --- Loop ---------------------------------------------------------------
  let accumulator = 0;
  let lastFrame = performance.now();
  let lastRender = 0;
  let frames = 0;
  let fpsTimer = 0;
  let fps = 0;
  let splashTimer = 0;
  let adaptiveTimer = 0;
  // Shortest RAF interval seen ≈ display vsync period. Adaptive resolution
  // must never target faster than the panel can present frames.
  let minRafMs = Infinity;
  let weatherSnapshot = weather.getSnapshot();
  const snappedFocus = new THREE.Vector3();
  const lightDir = new THREE.Vector3(0, 1, 0);
  let stepDistance = 0;
  const lastStepPos = player.position.clone();
  let lastUiActive = performance.now();
  window.addEventListener('pointerdown', () => {
    lastUiActive = performance.now();
    document.body.classList.remove('ui-idle');
  });
  window.addEventListener('keydown', () => {
    lastUiActive = performance.now();
    document.body.classList.remove('ui-idle');
  });
  let lastCamYaw = camRig.yaw;
  let positionTimer = 0;
  let secondWindUsed = false;
  let wasGrounded = true;
  let prevVerticalSpeed = 0;
  let landingDip = 0;
  const nearestAnimal = (): GrazerState | null => {
    let best: GrazerState | null = null;
    let bestSq = 12.25;
    for (const animal of life.animals) {
      if (Math.abs(player.position.y - (terrain.heightAt(animal.x, animal.z) + 1)) > 4) continue;
      const dx = animal.x - player.position.x;
      const dz = animal.z - player.position.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < bestSq) { bestSq = distSq; best = animal; }
    }
    return best;
  };

  function frame(now: number): void {
    requestAnimationFrame(frame);
    if (transferring || portrait.matches) { lastFrame=now; return; }
    const rawDt = Math.max(0, (now - lastFrame) / 1000);
    lastFrame = now;
    if (rawDt > 0.002 && rawDt < 0.05) minRafMs = Math.min(minRafMs, rawDt * 1000);
    const dt = Math.min(rawDt, 0.25);
    sound.update(player.horizontalSpeed, player.flightMode === 'glide' || player.flightMode === 'fly',
      River.contains(player.position.x, player.position.y, player.position.z), preferences.paused, weatherSnapshot.precipitation);
    // Spatial-ish ambience: water loop swells near the river, wind by realm/rain.
    sound.updateAmbience(
      Math.abs(player.position.x - riverCenterX(player.position.z)) < 46,
      weatherSnapshot.precipitation,
      currentRealm.id,
    );
    if (preferences.paused || story.dialog.open) {
      accumulator = 0;
      frameLimiter.reset();
      return;
    }
    if (minimap.fullMapOpen && !input.suspended) {
      input.suspended = true;
      input.reset();
      input.suspended = true;
    } else {
      input.suspended = minimap.fullMapOpen;
    }

    accumulator += dt;
    let steps = 0;
    let inWater = false;
    while (accumulator >= FIXED_DT && steps < MAX_STEPS) {
      inWater = River.contains(player.position.x, player.position.y, player.position.z);
      player.speedMultiplier = inWater ? 0.52 : mountedAnimal ? 1.7 : 1;
      player.seated = mountedAnimal !== null;
      {
        const realmWind = currentRealm.id === 'snow' ? { x: -0.5, z: 0.35 }
          : currentRealm.id === 'desert' ? { x: 0.85, z: 0.15 }
          : currentRealm.id === 'floating' ? { x: 1.25, z: -0.65 }
          : { x: 0.35, z: -0.2 };
        const windTime = now * 0.001;
        const altScale = 1 + Math.max(0, player.position.y - 40) / 120;
        const weatherScale = 0.6 + weatherSnapshot.wind * 1.2;
        player.tuning.windX = realmWind.x * weatherScale * altScale * (1 + Math.sin(windTime * 0.7) * 0.3);
        player.tuning.windZ = realmWind.z * weatherScale * altScale * (1 + Math.sin(windTime * 0.9 + 2) * 0.3);
        // Thermals: rising air on sun-warmed slopes near the ground lifts a
        // gliding traveller; strongest low over steep faces, desert noon best.
        const px = player.position.x;
        const pz = player.position.z;
        const groundHere = terrain.heightAt(px, pz);
        const gradX = terrain.heightAt(px + 3, pz) - terrain.heightAt(px - 3, pz);
        const gradZ = terrain.heightAt(px, pz + 3) - terrain.heightAt(px, pz - 3);
        const slopeMag = Math.hypot(gradX, gradZ) / 6;
        const aboveGround = Math.max(0, player.position.y - groundHere);
        const thermalBand = Math.max(0, 1 - Math.abs(aboveGround - 9) / 16);
        const slopeFactor = Math.min(1, Math.max(0, (slopeMag - 0.3) / 1.1));
        const slopeThermal = slopeFactor * thermalBand * 7.5 *
          (0.35 + weatherSnapshot.wind * 0.55) * (currentRealm.id === 'desert' ? 1.45 : 1);
        // Explicit thermal columns (routes, ring, shrines) dominate when inside.
        const thermal = thermalField.influenceAt(player.position);
        player.tuning.thermalLift = Math.max(slopeThermal, thermal.lift);
        if (!player.isGrounded && thermal.energyRate > 0) player.rechargeCape(thermal.energyRate * FIXED_DT);
        // Recharge-trail motes along the district routes.
        trailMotes.update(FIXED_DT, player.position, (amount) => player.rechargeCape(amount));
        // Buoyancy while wading/swimming: partly offsets gravity in the river.
        player.tuning.waterLift = inWater && !player.isGrounded ? 13 : 0;
      }

      if (!exploration.boating && gameState === 'playing') player.update(FIXED_DT, input, camRig.yawForMovement);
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

    // FPS limit: physics above has already consumed real elapsed time; only
    // rendering/visual updates wait for the next allowed frame slot. The
    // phase-accumulator limiter averages the requested rate exactly on
    // high-refresh panels (see FrameLimiter).
    if (!frameLimiter.shouldRender(rawDt * 1000)) return;
    const renderDt = lastRender > 0 ? Math.min((now - lastRender) / 1000, 0.25) : dt;
    lastRender = now;
    if (renderDt > 0) frameStats.record(renderDt * 1000);

    const t = now * 0.001;
    if (gameState === 'playing' && input.consumePhoto() && !minimap.fullMapOpen) photo.toggle();
    const interact = input.consumeInteract();
    let interactUsed = false;
    if(interact && gameState==='playing' && !exploration.boating && story.interact()){
      interactUsed=true;
    } else if (interact && gameState === 'playing' && player.position.distanceTo(gate.position)<6) {
      interactUsed=true;
      if (progress.thread.knots > biomeIndex) {
        if (biomeIndex<4) changeWorld(biomeIndex+1);
        else minimap.setOpen(true);
      } else {
        journey.showMessage('Follow the gold diamond to finish this chapter first.');
      }
    } else if (interact && gameState === 'playing' && sideQuests?.raceRunning) {
      // Race cancel works anywhere on course: Interact abandons the run.
      sideQuests.cancelRace();
      interactUsed = true;
    } else if (interact && gameState === 'playing' && mountedAnimal && !exploration.boating) {
      mountedAnimal = null;
      interactUsed = true;
      journey.showMessage('You slip down from the grazer.');
    } else if (interact && gameState === 'playing' && !exploration.boating) {
      // Mounting never hijacks Interact near a portal, shrine, note, landmark,
      // the boat or the vendor/forge area: those systems answer first.
      const px2 = player.position.x;
      const pz2 = player.position.z;
      const nearPortal = realms.definitions.some(realm =>
        (px2 - realm.portalPosition.x) ** 2 + (pz2 - realm.portalPosition.z) ** 2 <= 20.25);
      const nearShrine = exploration.shrines.some(shrine =>
        (px2 - shrine.position.x) ** 2 + (pz2 - shrine.position.z) ** 2 <= 16);
      const nearNote = exploration.notes.some(note =>
        (px2 - note.position.x) ** 2 + (pz2 - note.position.z) ** 2 <= 12.25);
      const nearLandmark = journey.landmarks.some(landmark =>
        (px2 - landmark.position.x) ** 2 + (pz2 - landmark.position.z) ** 2 <= 16);
      const boatPos = exploration.getBoatPosition();
      const nearBoat = (px2 - boatPos.x) ** 2 + (pz2 - boatPos.z) ** 2 <= 20.25;
      const vendorPos = exploration.getVendorPosition();
      const nearVendor = (px2 - vendorPos.x) ** 2 + (pz2 - vendorPos.z) ** 2 <= 30.25;
      const forgePos = exploration.getForgePosition();
      const nearForge = (px2 - forgePos.x) ** 2 + (pz2 - forgePos.z) ** 2 <= 30.25;
      const nearInteractable = nearPortal || nearShrine || nearNote || nearLandmark || nearBoat || nearVendor || nearForge;
      const target = nearInteractable || rides.riding ? null : nearestAnimal();
      if (target) {
        mountedAnimal = target;
        interactUsed = true;
        journey.showMessage('Riding — Shift to hurry. Space leaps off into a glide.');
      }
    }
    const explorationResult = exploration.update(t, renderDt, player, gameState === 'playing' ? input.moveAxis() : { x: 0, y: 0 }, gameState === 'playing' && interact && !interactUsed, gameState === 'playing');
    interactUsed ||= explorationResult.consumed;
    if (explorationResult.seat && gameState === 'playing') {
      rides.summon('');
      player.teleport(explorationResult.seat.x, explorationResult.seat.y, explorationResult.seat.z);
    }
    if (mountedAnimal && player.verticalSpeed > 4) mountedAnimal = null;

    syncProps();
    const alpha = accumulator / FIXED_DT;
    player.syncVisuals(alpha);
    rides.update(renderDt,t);
    if (mountedAnimal) traveller.group.position.y += 1.0;
    if (player.isGrounded) secondWindUsed = false;
    else if (!secondWindUsed && progress.gear.secondWind && player.capeEnergy <= 0.01 &&
      player.flightMode === 'fall' && player.horizontalSpeed > 2) {
      secondWindUsed = true;
      player.rechargeCape(0.5);
      journey.showMessage('Second Wind! Your cape fills itself once more.');
      sound.play('task');
    }
    const portalUsed = interactUsed || gameState !== 'playing' ? false : realms.update(t, player, interact);
    if (gameState === 'playing') {
      journey.update(renderDt, t, !interactUsed && !portalUsed && interact);
      const discovery=town.update(t,player.position,creak);
      if(discovery) {
        player.rechargeCape(1);
        award(60,22);
        sound.play('bell');
        journey.showMessage(discovery);
      }
      sideQuests?.update(renderDt, player.position);
    }
    if (currentRealm.id !== 'valley') journey.area = currentRealm.name;
    // Suffixes are appended to journey.objective, which journey.update()
    // only resets while playing — never append at the home screen or the
    // string (and its re-highlight) would grow unbounded every frame.
    if (gameState === 'playing') {
      if (progress.waypoint) {
        const dist = Math.round(Math.hypot(player.position.x - progress.waypoint.x, player.position.z - progress.waypoint.z));
        journey.objective += ` · Waypoint ${dist} m`;
      }
      if (sideQuests?.raceRunning) {
        journey.objective += ` · Race ring ${sideQuests.raceNext + 1}/${sideQuests.ringsTotal} · ${sideQuests.raceElapsedSeconds.toFixed(0)}s`;
      } else if (progress.raceBest !== null && exploration.raceRings[0] &&
        player.position.distanceToSquared(exploration.raceRings[0]) <= 625) {
        journey.objective += ` · Best race ${progress.raceBest.toFixed(1)}s`;
      }
    }
    if(gameState==='playing'){
      wildlife.update(t,renderDt,player);
      residents.update(t,renderDt,player.position,camera);
      story.update(t);
    }
    journeyHud.update(journey, player.capeEnergy, camRig.yaw);
    const activeLandmark = Math.min(journey.completed, journey.landmarks.length - 1);
    for (let i = 0; i < mapMarkers.length; i++) {
      mapMarkers[i].active = !story.active && i === activeLandmark;
      const id = mapMarkers[i].id;
      if (id?.startsWith('shrine-')) mapMarkers[i].fastTravel=progress.shrines.includes(id);
    }
    for (let i = 0; i < journey.landmarks.length; i++) {
      mapMarkers[i].fastTravel = progress.tasks.includes(journey.landmarks[i].id);
    }
    for (let i = 0; i < realms.definitions.length; i++) {
      mapMarkers[journey.landmarks.length + i].fastTravel = progress.realmsVisited.includes(realms.definitions[i].id);
    }
    spiritMarker.x = journey.spiritPosition.x;
    spiritMarker.z = journey.spiritPosition.z;
    spiritMarker.active = journey.completed === 1;
    waypointMarker.x = progress.waypoint?.x ?? NaN;
    waypointMarker.z = progress.waypoint?.z ?? NaN;
    if(biomeIndex===1&&minimap.fullMapOpen){
      minimap.route=['sona','flock0','flock1','flock2']
        .filter((_,n)=>progress.thread.flags.includes(`step-1-${n}`)).map(k=>story.targets[k]);
    }
    minimap.update(renderDt, player, mapMarkers.concat(story.markers), prefs.mapVisible);
    traveller.update(renderDt, player.horizontalSpeed, player.isGrounded, player.verticalSpeed, player.flightMode, input.resting, exploration.boating || mountedAnimal !== null || !!rides.riding, player.tuning.windX, player.tuning.windZ);
    if(gameState==='playing'&&!photo.enabled)camRig.distance=THREE.MathUtils.damp(camRig.distance,rides.riding?Math.max(11,prefs.cameraDistance):prefs.cameraDistance,4,renderDt);
    if (gameState === 'home') camRig.yaw += renderDt * 0.055;
    camRig.update(renderDt, input, player.position, world, player.collider);
    // Landing impact: a short camera dip proportional to fall speed.
    if (!wasGrounded && player.isGrounded && prevVerticalSpeed < -7) {
      landingDip = Math.min(0.4, (-prevVerticalSpeed - 7) * 0.035);
    }
    wasGrounded = player.isGrounded;
    prevVerticalSpeed = player.verticalSpeed;
    if (landingDip > 0.004) {
      camera.position.y -= landingDip;
      landingDip *= Math.exp(-renderDt * 7);
    } else landingDip = 0;
    // Underwater tint when the camera itself dips into the river.
    const camUnderwater = camera.position.y < riverSurfaceY(camera.position.z) + 0.15 &&
      Math.abs(camera.position.x - riverCenterX(camera.position.z)) < 26;
    document.body.classList.toggle('underwater', camUnderwater && gameState === 'playing');

    weatherSnapshot = weather.update(renderDt, t, player.position);
    // Snap the shadow focus to texels so shadows do not shimmer while walking.
    const texelNow = (shadowExtent * 2) / sun.shadow.mapSize.x;
    snappedFocus.set(
      Math.round(player.position.x / texelNow) * texelNow,
      player.position.y,
      Math.round(player.position.z / texelNow) * texelNow,
    );
    thermalField.updateVisual(t);
    trailMotes.updateVisual(t);
    gate.update(t);
    biome.update(t,player.position);
    skyCycle.update(renderDt, weatherSnapshot, biomeIndex || currentRealm.id==='valley' ? biome.ambience : currentRealm.ambience, snappedFocus);
    const fog = scene.fog as THREE.Fog;
    lightDir.copy(sun.position).sub(snappedFocus).normalize();
    river.update(t, fog, sun.color, sun.intensity * 0.45 + hemi.intensity * 0.3, lightDir);
    atmosphere.update(t, player.position, player.tuning.windX * 1.7, player.tuning.windZ * 1.7, renderDt);
    life.setRidden(mountedAnimal, player.horizontalSpeed);
    life.update(t, renderDt, player.position);
    if (mountedAnimal) {
      const animal = mountedAnimal;
      animal.x = player.position.x;
      animal.z = player.position.z;
      animal.heading = Math.atan2(-Math.cos(player.mesh.rotation.y), -Math.sin(player.mesh.rotation.y));
      animal.mesh.position.set(animal.x, terrain.heightAt(animal.x, animal.z) + 0.02, animal.z);
      animal.mesh.rotation.y = -animal.heading;
      animal.mesh.rotation.z = 0;
    }
    recentDiscovery *= Math.exp(-renderDt * 0.5);
    sound.musicIntensity = (currentRealm.id === 'floating' ? 1.15 : currentRealm.id === 'snow' ? 0.75 : 0.95) +
      (player.position.y > 70 ? 0.2 : 0) + recentDiscovery * 0.4;
    if (player.isGrounded) {
      stepDistance += Math.hypot(player.position.x - lastStepPos.x, player.position.z - lastStepPos.z);
      if (stepDistance > (input.running ? 3 : 2.2)) {
        stepDistance = 0;
        const px = player.position.x;
        const pz = player.position.z;
        const slope = Math.abs(terrain.heightAt(px + 1.5, pz) - terrain.heightAt(px - 1.5, pz)) +
          Math.abs(terrain.heightAt(px, pz + 1.5) - terrain.heightAt(px, pz - 1.5));
        sound.playFootstep(
          River.contains(px, player.position.y, pz) ? 'water' :
          currentRealm.id === 'snow' || player.position.y > 110 ? 'snow' :
          slope > 1.2 ? 'rock' : 'grass',
        );
      }
    } else {
      stepDistance = 0;
    }
    lastStepPos.copy(player.position);
    if (player.horizontalSpeed > 0.4 || Math.abs(camRig.yaw - lastCamYaw) > 0.002 || interact) lastUiActive = now;
    lastCamYaw = camRig.yaw;
    document.body.classList.toggle('ui-idle',
      !photo.enabled && !preferences.paused && !minimap.fullMapOpen && now - lastUiActive > 5000);
    terrain.update(player.position);
    const windStrength = 0.6 + weatherSnapshot.wind * 1.2;
    vegetation.update(player.position, t, windStrength);
    vegetation.setSunLight(lightDir, sun.color, sun.intensity);
    // Wet ground sheen in rain: roughness eases down while it pours.
    const wetBlend = Math.min(1, renderDt * 2.5);
    const precipNow = Math.max(0, Math.min(1, weatherSnapshot.precipitation));
    terrainMaterial.roughness += (0.96 - precipNow * 0.42 - terrainMaterial.roughness) * wetBlend;
    for (const material of vegetationMaterials) {
      material.roughness += (0.92 - precipNow * 0.3 - material.roughness) * wetBlend;
    }
    grass.mesh.visible = currentRealm.id === 'valley';
    grass.setLighting(sun.color, sun.intensity * 0.5 + hemi.intensity * 0.35, lightDir);
    atmosphere.setLighting(sun.color, sun.intensity * 0.5 + hemi.intensity * 0.35);
    life.setLighting(sun.color, sun.intensity * 0.5 + hemi.intensity * 0.35);
    exploration.setLighting(sun.color, sun.intensity * 0.5 + hemi.intensity * 0.35);
    splash.setLighting(sun.color, sun.intensity * 0.5 + hemi.intensity * 0.35);
    grass.update(t, player.position, fog, windStrength);
    splash.update(renderDt);
    bursts.update(t);
    energy.value = player.capeEnergy;
    input.setButtonCooldown('KeyF', player.dashCooldownFraction);
    input.setButtonCooldown('Space', player.flapCooldownFraction);
    const touchMode = document.body.classList.contains('touch-mode');
    flightLabel.textContent = input.resting ? 'Resting' : player.flightMode === 'ground'
      ? touchMode ? 'Tap Jump / Flight · hold to glide' : 'Space to leap · hold to glide' : player.flightMode === 'fly'
        ? 'Rising' : player.flightMode === 'glide'
          ? touchMode ? 'Gliding · tap Jump / Flight to rise' : 'Gliding · tap Space to rise'
          : touchMode ? 'Hold Jump / Flight to spread your cape' : 'Hold Space to spread your cape';

    if (gameState === 'playing') {
      positionTimer += renderDt;
      if (positionTimer >= 2.5) { positionTimer = 0; persistPosition(); }
    }

    river.prepare(renderer,scene,camera,!low());
    post.render(scene, camera);

    frames++;
    fpsTimer += renderDt;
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
      const frameReport = frameStats.report();
      const frameMs = frameReport.p95Ms > 0 ? frameReport.p95Ms : 1000 / Math.max(fps, 1);
      fpsBadge.textContent = `${fps} FPS · ${frameMs.toFixed(0)} ms`;
    }

    adaptiveTimer += renderDt;
    if (adaptiveTimer >= 2) {
      adaptiveTimer = 0;
      if (prefs.adaptiveResolution) {
        const report = frameStats.report();
        const vsyncMs = Number.isFinite(minRafMs) ? Math.min(minRafMs, 50) : 16.7;
        const targetMs = prefs.fpsLimit > 0
          ? Math.max(1000 / prefs.fpsLimit, vsyncMs)
          : Math.min(Math.max(vsyncMs, 8), 33);
        if (report.samples >= 60) {
          let next = adaptiveScale;
          if (report.p95Ms > targetMs * 1.55) next = Math.max(0.55, adaptiveScale - 0.1);
          else if (report.p95Ms < targetMs * 1.05) next = Math.min(1, adaptiveScale + 0.05);
          if (next !== adaptiveScale) {
            adaptiveScale = next;
            applyPixelRatio();
          }
          frameStats.reset();
        }
      } else {
        frameStats.reset();
      }
    }
  }

  requestAnimationFrame(frame);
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
    [500, 500],
    [-500, -500],
    [500, -500],
    [-500, 500],
    [850, -850],
    [-850, 850],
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


