import * as THREE from 'three';

/**
 * Procedural weather: smooth condition transitions plus one precipitation
 * draw call. No textures, no per-frame allocations after construction.
 *
 * Performance budget (Android target): one THREE.Points draw call with
 * 1400 particles, hidden entirely when precipitation reaches zero.
 */

export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'fog' | 'snow' | 'thunderstorm';

export interface WeatherSnapshot {
  kind: WeatherKind;
  /** 0..1 */
  cloudCover: number;
  /** 0..1, also drives precipitation opacity. */
  precipitation: number;
  fogNear: number;
  fogFar: number;
  /** Normalised wind strength, roughly 0..1. */
  wind: number;
  /** 0..1 lightning flash envelope; decays after each strike. */
  lightning: number;
}

interface WeatherTarget {
  cloudCover: number;
  precipitation: number;
  fogNear: number;
  fogFar: number;
  wind: number;
}

const TARGETS: Record<WeatherKind, WeatherTarget> = {
  clear: { cloudCover: 0.08, precipitation: 0, fogNear: 190, fogFar: 820, wind: 0.12 },
  cloudy: { cloudCover: 0.72, precipitation: 0, fogNear: 150, fogFar: 640, wind: 0.28 },
  rain: { cloudCover: 0.85, precipitation: 0.72, fogNear: 85, fogFar: 430, wind: 0.42 },
  fog: { cloudCover: 0.55, precipitation: 0, fogNear: 7, fogFar: 95, wind: 0.06 },
  snow: { cloudCover: 0.68, precipitation: 0.62, fogNear: 55, fogFar: 330, wind: 0.32 },
  thunderstorm: { cloudCover: 0.98, precipitation: 1, fogNear: 65, fogFar: 370, wind: 0.75 },
};

const KINDS: readonly WeatherKind[] = ['clear', 'cloudy', 'rain', 'fog', 'snow', 'thunderstorm'];
const WEIGHTS: readonly number[] = [30, 22, 17, 11, 10, 10];

/** Precipitation field: 90 x 90 units around the player, 36 units tall. */
const PARTICLE_COUNT = 1400;
const FIELD_SIZE = 90;
const FIELD_HEIGHT = 36;

const AUTO_MIN_SECONDS = 50;
const AUTO_MAX_SECONDS = 90;

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

export class WeatherSystem {
  mode: WeatherKind | 'auto' = 'auto';
  current: WeatherKind = 'clear';
  /** Active realm id; auto/manual kinds are remapped to realm-sensible weather. */
  realm = 'valley';
  onThunder?: () => void;

  /** Single reused snapshot returned by update()/getSnapshot(). */
  private readonly snapshot: WeatherSnapshot = {
    kind: 'clear',
    cloudCover: TARGETS.clear.cloudCover,
    precipitation: 0,
    fogNear: TARGETS.clear.fogNear,
    fogFar: TARGETS.clear.fogFar,
    wind: TARGETS.clear.wind,
    lightning: 0,
  };

  private readonly points: THREE.Points;
  private readonly material: THREE.ShaderMaterial;
  private readonly rainMesh: THREE.Mesh;
  private readonly rainMaterial: THREE.ShaderMaterial;
  private readonly sceneRef: THREE.Scene;
  private boltMesh?: THREE.Mesh;
  private boltMaterial?: THREE.MeshBasicMaterial;
  private readonly uniforms: {
    uTime: { value: number };
    uPlayer: { value: THREE.Vector3 };
    uPrecipitation: { value: number };
    uWind: { value: number };
    uSnow: { value: number };
    uFallSpeed: { value: number };
    uLightning: { value: number };
  };

  private autoTimer = AUTO_MIN_SECONDS + Math.random() * (AUTO_MAX_SECONDS - AUTO_MIN_SECONDS);
  private strikeTimer = 5 + Math.random() * 9;
  /** Smoothed precipitation flavour: 0 = rain streaks, 1 = snowflakes. */
  private snowAmount = 0;
  private fallSpeed = 20;
  private disposed = false;

  constructor(scene: THREE.Scene) {
    this.sceneRef = scene;
    this.uniforms = {
      uTime: { value: 0 },
      uPlayer: { value: new THREE.Vector3() },
      uPrecipitation: { value: 0 },
      uWind: { value: 0 },
      uSnow: { value: 0 },
      uFallSpeed: { value: 20 },
      uLightning: { value: 0 },
    };

    // Deterministic pseudo-random field (same LCG family as Atmosphere),
    // so the layout is stable between runs and needs no texture upload.
    const positions = new Float32Array(PARTICLE_COUNT * 3);
    const seeds = new Float32Array(PARTICLE_COUNT * 3);
    let seed = 148193;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      positions[i * 3] = random() * FIELD_SIZE;
      positions[i * 3 + 1] = random() * FIELD_HEIGHT;
      positions[i * 3 + 2] = random() * FIELD_SIZE;
      seeds[i * 3] = random();
      seeds[i * 3 + 1] = random();
      seeds[i * 3 + 2] = random();
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));

    this.material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform vec3 uPlayer;
        uniform float uWind;
        uniform float uSnow;
        uniform float uFallSpeed;
        varying float vFade;
        varying float vDistFade;

        void main() {
          vec3 p = position;

          // Per-particle fall speed jitter.
          float fall = uFallSpeed * (0.75 + aSeed.y * 0.5);

          // Snow sways and drifts sideways; rain mostly falls straight,
          // with a small tremble so streaks do not march in lockstep.
          float swayAmp = mix(0.35, 2.4, uSnow);
          float swaySpeed = mix(0.7, 1.15, uSnow);
          p.x += sin(uTime * swaySpeed + aSeed.x * 39.0) * swayAmp;
          p.z += cos(uTime * swaySpeed * 0.83 + aSeed.z * 47.0) * swayAmp;

          // Wind advection over time, then wrap the field around the player
          // in a torus so the precipitation volume follows them seamlessly.
          vec2 windDir = normalize(vec2(0.83, 0.55));
          vec2 xz = p.xz + windDir * (uTime * uWind * 5.0);
          p.xz = mod(xz - uPlayer.xz + ${FIELD_SIZE / 2}.0, ${FIELD_SIZE}.0)
            - ${FIELD_SIZE / 2}.0 + uPlayer.xz;

          // Wrap height from just below the feet to above the camera.
          p.y = uPlayer.y - 3.0 + mod(position.y - uTime * fall, ${FIELD_HEIGHT}.0);

          float radial = length(p.xz - uPlayer.xz);
          vFade = 1.0 - smoothstep(38.0, 45.0, radial);
          float dist = length(p - cameraPosition);
          vDistFade = smoothstep(1.2, 5.0, dist);

          vec4 mvPosition = viewMatrix * vec4(p, 1.0);
          float size = mix(3.0, 2.0, uSnow) * (0.7 + aSeed.y * 0.6);
          gl_PointSize = clamp(size * 90.0 / max(1.0, -mvPosition.z), 1.0, 30.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uPrecipitation;
        uniform float uSnow;
        uniform float uWind;
        uniform float uLightning;
        varying float vFade;
        varying float vDistFade;

        void main() {
          vec2 uv = gl_PointCoord * 2.0 - 1.0;

          // Rain: a slanted streak sheared by wind.
          vec2 ruv = uv;
          ruv.x += uv.y * (0.18 + uWind * 0.5);
          float rainShape = smoothstep(0.9, 0.15, abs(ruv.x))
            * smoothstep(1.0, 0.3, abs(uv.y));

          // Snow: a soft round flake.
          float snowShape = smoothstep(1.0, 0.2, length(uv));

          float shape = mix(rainShape, snowShape, uSnow);
          float alpha = shape * vFade * vDistFade * uPrecipitation
            * uSnow * 0.85;
          if (alpha < 0.004) discard;

          vec3 rainColor = vec3(0.62, 0.71, 0.82);
          vec3 snowColor = vec3(0.96, 0.98, 1.0);
          vec3 color = mix(rainColor, snowColor, uSnow);
          // Lightning briefly backlights the precipitation.
          color += uLightning * vec3(0.25, 0.3, 0.45);

          gl_FragColor = vec4(color, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.points = new THREE.Points(geometry, this.material);
    this.points.name = 'weather-precipitation';
    // Positions are wrapped around the player in the shader, so the CPU
    // bounding sphere at the origin would cull incorrectly.
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.visible = false;
    scene.add(this.points);

    // Rain streaks: instanced cylindrical billboards (thin, wind-slanted
    // quads) — square points read as chunky confetti at any size.
    const rainGeometry = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    rainGeometry.index = quad.index;
    rainGeometry.setAttribute('position', quad.getAttribute('position'));
    rainGeometry.setAttribute('uv', quad.getAttribute('uv'));
    rainGeometry.setAttribute('aBase', new THREE.InstancedBufferAttribute(positions, 3));
    rainGeometry.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 3));
    rainGeometry.instanceCount = PARTICLE_COUNT;
    this.rainMaterial = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec3 aBase;
        attribute vec3 aSeed;
        uniform float uTime;
        uniform vec3 uPlayer;
        uniform float uWind;
        uniform float uFallSpeed;
        varying vec2 vUvR;
        varying float vFadeR;
        void main() {
          vUvR = uv;
          vec2 windDir = normalize(vec2(0.83, 0.55));
          vec2 xz = aBase.xz + windDir * (uTime * uWind * 5.0);
          vec3 p;
          p.xz = mod(xz - uPlayer.xz + ${(FIELD_SIZE / 2).toFixed(1)}, ${FIELD_SIZE.toFixed(1)})
            - ${(FIELD_SIZE / 2).toFixed(1)} + uPlayer.xz;
          float fall = uFallSpeed * (0.8 + aSeed.y * 0.4);
          p.y = uPlayer.y - 3.0 + mod(aBase.y - uTime * fall, ${FIELD_HEIGHT.toFixed(1)});
          float radial = length(p.xz - uPlayer.xz);
          vFadeR = (1.0 - smoothstep(38.0, 45.0, radial)) * smoothstep(1.2, 5.0, length(p - cameraPosition));
          vec3 viewDir = normalize(cameraPosition - p);
          vec3 down = normalize(vec3(windDir.x * uWind * 0.55, -1.0, windDir.y * uWind * 0.55));
          vec3 right = normalize(cross(down, viewDir));
          float len = mix(0.55, 1.15, aSeed.x);
          float wid = 0.016 + aSeed.z * 0.012;
          vec3 world = p + right * (position.x * wid) + down * (position.y * len);
          gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uPrecipitation;
        uniform float uSnow;
        uniform float uLightning;
        varying vec2 vUvR;
        varying float vFadeR;
        void main() {
          float edge = smoothstep(0.0, 0.35, vUvR.x) * smoothstep(1.0, 0.65, vUvR.x);
          float ends = smoothstep(0.0, 0.25, vUvR.y) * smoothstep(1.0, 0.75, vUvR.y);
          float alpha = edge * ends * vFadeR * uPrecipitation * (1.0 - uSnow) * 0.55;
          if (alpha < 0.004) discard;
          vec3 color = vec3(0.62, 0.72, 0.85) + uLightning * vec3(0.3, 0.35, 0.5);
          gl_FragColor = vec4(color, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.rainMesh = new THREE.Mesh(rainGeometry, this.rainMaterial);
    this.rainMesh.name = 'weather-rain-streaks';
    this.rainMesh.frustumCulled = false;
    this.rainMesh.renderOrder = 5;
    this.rainMesh.visible = false;
    scene.add(this.rainMesh);
  }

  setRealm(id: string): void {
    this.realm = id;
    // Manual modes re-derive from the requested mode so returning to a realm
    // where it is allowed restores it; auto mode remaps the live kind.
    this.current = this.mode === 'auto' ? this.remap(this.current) : this.remap(this.mode);
  }

  /**
   * Kinds a realm cannot have: no snow/rain/thunder in the desert, rain
   * becomes snow up north, and no rain/thunder/snow in the floating isles
   * (drizzle never falls there by design). Applies to auto AND manual modes.
   */
  private remap(kind: WeatherKind): WeatherKind {
    if (this.realm === 'desert') {
      if (kind === 'thunderstorm') return 'cloudy';
      if (kind === 'rain' || kind === 'snow') return 'clear';
    }
    if (this.realm === 'snow' && (kind === 'rain' || kind === 'thunderstorm')) return 'snow';
    if (this.realm === 'floating') {
      if (kind === 'rain' || kind === 'thunderstorm') return 'cloudy';
      if (kind === 'snow') return 'clear';
    }
    return kind;
  }

  setMode(mode: WeatherKind | 'auto'): void {
    this.mode = mode;
    if (mode === 'auto') {
      // Restart the dwell timer so re-entering auto does not switch at once.
      this.autoTimer = AUTO_MIN_SECONDS + Math.random() * (AUTO_MAX_SECONDS - AUTO_MIN_SECONDS);
    } else {
      // The reported kind switches immediately; the numeric snapshot values
      // ease toward this kind's targets in update().
      this.current = this.remap(mode);
    }
  }

  update(dt: number, time: number, playerPosition: THREE.Vector3): WeatherSnapshot {
    const step = dt > 0 && Number.isFinite(dt) ? dt : 0;
    const previousKind = this.current;

    // --- Auto cycling: change condition every 50..90 seconds. ----------
    if (this.mode === 'auto' && step > 0) {
      this.autoTimer -= step;
      if (this.autoTimer <= 0) {
        this.current = this.pickNextKind();
        this.autoTimer += AUTO_MIN_SECONDS + Math.random() * (AUTO_MAX_SECONDS - AUTO_MIN_SECONDS);
        // A very large dt (tab refocus) should not queue up missed changes.
        if (this.autoTimer <= 0) {
          this.autoTimer = AUTO_MIN_SECONDS + Math.random() * (AUTO_MAX_SECONDS - AUTO_MIN_SECONDS);
        }
      }
    }

    // First strike of a new storm arrives soon; later strikes are spaced out.
    if (this.current === 'thunderstorm' && previousKind !== 'thunderstorm') {
      this.strikeTimer = 1.5 + Math.random() * 3;
    }

    const target = TARGETS[this.current];
    const snap = this.snapshot;
    snap.kind = this.current;

    // --- Smooth transitions (exponential damp, ~3s time constant). -----
    if (step > 0) {
      const k = 1 - Math.exp(-step * 0.3);
      snap.cloudCover += (target.cloudCover - snap.cloudCover) * k;
      snap.precipitation += (target.precipitation - snap.precipitation) * k;
      snap.fogNear += (target.fogNear - snap.fogNear) * k;
      snap.fogFar += (target.fogFar - snap.fogFar) * k;
      snap.wind += (target.wind - snap.wind) * k;

      const snowK = 1 - Math.exp(-step * 2);
      this.snowAmount += ((this.current === 'snow' ? 1 : 0) - this.snowAmount) * snowK;
      const targetFall = this.current === 'thunderstorm' ? 34 : this.current === 'rain' ? 27 : 20;
      this.fallSpeed += (targetFall - this.fallSpeed) * snowK;
    }

    // --- Lightning: fast exponential decay, decays before any new strike
    // triggers so the strike frame shows a full-strength flash. ----------
    if (step > 0) {
      snap.lightning *= Math.exp(-step * 5);
      if (snap.lightning < 0.003) snap.lightning = 0;

      if (this.current === 'thunderstorm') {
        this.strikeTimer -= step;
        if (this.strikeTimer <= 0) {
          snap.lightning = 0.7 + Math.random() * 0.3;
          this.strikeTimer = 5 + Math.random() * 9;
          this.spawnBolt(playerPosition);
          this.onThunder?.();
        }
      }
    }

    // --- Precipitation shader state (all values copied, nothing allocated).
    const u = this.uniforms;
    u.uTime.value = time;
    u.uPlayer.value.copy(playerPosition);
    u.uPrecipitation.value = clamp01(snap.precipitation);
    u.uWind.value = snap.wind;
    u.uSnow.value = clamp01(this.snowAmount);
    u.uFallSpeed.value = this.fallSpeed * (1 - u.uSnow.value) + 2.4 * u.uSnow.value;
    u.uLightning.value = snap.lightning;
    this.points.visible = snap.precipitation > 0.015 && this.snowAmount > 0.03;
    this.rainMesh.visible = snap.precipitation > 0.015 && this.snowAmount < 0.9;
    if (this.boltMesh && this.boltMaterial) {
      this.boltMaterial.opacity = Math.min(1, snap.lightning) * 0.95;
      this.boltMesh.visible = snap.lightning > 0.03;
    }

    return snap;
  }

  getSnapshot(): WeatherSnapshot {
    return this.snapshot;
  }

  /** Regenerates a jagged bolt tube around the player for each strike. */
  private spawnBolt(at: THREE.Vector3): void {
    const angle = Math.random() * Math.PI * 2;
    const dist = 90 + Math.random() * 70;
    const topX = at.x + Math.cos(angle) * dist;
    const topZ = at.z + Math.sin(angle) * dist;
    const points: THREE.Vector3[] = [];
    const segments = 9;
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      const jitter = 10 * (1 - t * 0.4);
      points.push(new THREE.Vector3(
        topX + (Math.random() - 0.5) * jitter,
        at.y + 85 - t * 105,
        topZ + (Math.random() - 0.5) * jitter,
      ));
    }
    const geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 28, 0.22, 5, false);
    if (!this.boltMesh || !this.boltMaterial) {
      this.boltMaterial = new THREE.MeshBasicMaterial({
        color: '#dfe9ff', transparent: true, opacity: 0.95,
        blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
      });
      this.boltMesh = new THREE.Mesh(geometry, this.boltMaterial);
      this.boltMesh.name = 'lightning-bolt';
      this.boltMesh.frustumCulled = false;
      this.boltMesh.renderOrder = 6;
      this.sceneRef.add(this.boltMesh);
    } else {
      this.boltMesh.geometry.dispose();
      this.boltMesh.geometry = geometry;
    }
    this.boltMesh.visible = true;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.points.removeFromParent();
    this.points.geometry.dispose();
    this.material.dispose();
    this.rainMesh.removeFromParent();
    this.rainMesh.geometry.dispose();
    this.rainMaterial.dispose();
    if (this.boltMesh) {
      this.boltMesh.removeFromParent();
      this.boltMesh.geometry.dispose();
      this.boltMaterial?.dispose();
    }
  }

  /** Weighted pick excluding the current kind, so auto mode always changes. */
  private pickNextKind(): WeatherKind {
    const weights = WEIGHTS.map((weight, i) => this.remap(KINDS[i]) === KINDS[i] ? weight : 0);
    if (this.realm === 'snow') weights[KINDS.indexOf('snow')] += 25;
    const total = weights.reduce((sum, weight) => sum + weight, 0) - weights[KINDS.indexOf(this.current)];
    let roll = Math.random() * Math.max(1, total);
    for (let i = 0; i < KINDS.length; i++) {
      if (KINDS[i] === this.current) continue;
      roll -= weights[i];
      if (roll <= 0) return KINDS[i];
    }
    return this.current === 'clear' ? 'cloudy' : 'clear';
  }
}
