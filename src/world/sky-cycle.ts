import * as THREE from 'three';
import type { WeatherSnapshot } from './weather.ts';

/**
 * Day/night sky cycle: owns the sky dome (gradient + sun/moon discs in one
 * shader), a star field, and the sun/hemisphere/fog rig it is handed.
 *
 * Performance budget (Android target): 2 draw calls (dome + stars, stars
 * hidden by day), no textures, 24x16 dome sphere, 650 star points.
 * update() performs no allocations: all colours/vectors are reused fields
 * and realm colour strings are only re-parsed when they actually change.
 *
 * timeOfDay convention: 0 = midnight, 0.25 = sunrise, 0.5 = noon,
 * 0.75 = sunset, wrapping back to 1 = midnight.
 */

export interface RealmAmbience {
  skyTop: string;
  horizon: string;
  fog: string;
  sun: string;
  moon: string;
  hemiSky: string;
  hemiGround: string;
  sunIntensity: number;
  hemiIntensity: number;
  fogNear?: number;
  fogFar?: number;
}

const TAU = Math.PI * 2;
/** Northward tilt of the sun path so noon sun is not perfectly overhead. */
const SUN_TILT_Z = 0.18;
const SUN_DISTANCE = 120;
const DEFAULT_FOG_NEAR = 190;
const DEFAULT_FOG_FAR = 820;
const STAR_COUNT = 650;

function clamp01(value: number): number {
  return value <= 0 ? 0 : value >= 1 ? 1 : value;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function wrap01(value: number): number {
  const wrapped = value % 1;
  return wrapped < 0 ? wrapped + 1 : wrapped;
}

export class SkyCycle {
  timeOfDay = 0.36;
  dayLength = 600;
  locked = false;
  readonly sunDirection = new THREE.Vector3(0, 1, 0);

  private readonly sun: THREE.DirectionalLight;
  private readonly hemi: THREE.HemisphereLight;
  private readonly fog: THREE.Fog;

  private readonly group = new THREE.Group();
  private readonly dome: THREE.Mesh;
  private readonly stars: THREE.Points;
  private readonly domeMaterial: THREE.ShaderMaterial;
  private readonly starMaterial: THREE.ShaderMaterial;
  private readonly uniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uMoonColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uMoonDir: { value: THREE.Vector3 };
    uSunDisc: { value: number };
    uMoonDisc: { value: number };
  };
  private readonly starUniforms: {
    uTime: { value: number };
    uOpacity: { value: number };
  };

  private readonly moonDirection = new THREE.Vector3(0, -1, 0);
  private readonly lightDirection = new THREE.Vector3(0, 1, 0);
  private elapsed = 0;
  private disposed = false;
  /** Graphics-quality fog range scale (far view on capable devices). */
  private fogScale = 1;

  /** Scales fog far distance: <1 pulls fog in (perf), >1 reveals landmarks. */
  setFogScale(scale: number): void {
    this.fogScale = Math.min(1.6, Math.max(0.55, Number.isFinite(scale) ? scale : 1));
  }

  // Parsed realm colours, re-parsed only when the source strings change.
  private readonly realmSkyTop = new THREE.Color('#87b5d9');
  private readonly realmHorizon = new THREE.Color('#eedcc6');
  private readonly realmFog = new THREE.Color('#eedcc6');
  private readonly realmSun = new THREE.Color('#ffd5a0');
  private readonly realmMoon = new THREE.Color('#9db8e8');
  private readonly realmHemiSky = new THREE.Color('#fff0d9');
  private readonly realmHemiGround = new THREE.Color('#69816b');
  private lastSkyTop = '';
  private lastHorizon = '';
  private lastFog = '';
  private lastSun = '';
  private lastMoon = '';
  private lastHemiSky = '';
  private lastHemiGround = '';

  // Scratch colours reused every frame (never allocated in update).
  private readonly workTop = new THREE.Color();
  private readonly workHorizon = new THREE.Color();
  private readonly workFog = new THREE.Color();
  private readonly workSun = new THREE.Color();
  private readonly workHemiSky = new THREE.Color();
  private readonly workHemiGround = new THREE.Color();

  // Fixed night / weather colours blended toward by time and conditions.
  private readonly nightTop = new THREE.Color('#0a0f24');
  private readonly nightHorizon = new THREE.Color('#18222e');
  private readonly nightFog = new THREE.Color('#11161f');
  private readonly nightHemiSky = new THREE.Color('#1d2c4a');
  private readonly nightHemiGround = new THREE.Color('#10161c');
  private readonly cloudGrey = new THREE.Color('#8496a6');
  private readonly duskWarm = new THREE.Color('#ff9a44');

  constructor(scene: THREE.Scene, sun: THREE.DirectionalLight, hemi: THREE.HemisphereLight, fog: THREE.Fog) {
    this.sun = sun;
    this.hemi = hemi;
    this.fog = fog;

    // DirectionalLight shadows are computed from target.matrixWorld, which
    // only updates when the target is inside the scene graph.
    if (sun.target.parent === null) scene.add(sun.target);

    this.uniforms = {
      uTopColor: { value: new THREE.Color('#87b5d9') },
      uHorizonColor: { value: new THREE.Color('#eedcc6') },
      uFogColor: { value: new THREE.Color('#eedcc6') },
      uSunColor: { value: new THREE.Color('#ffd5a0') },
      uMoonColor: { value: new THREE.Color('#9db8e8') },
      // Shared references: mutating the vectors updates the shader for free.
      uSunDir: { value: this.sunDirection },
      uMoonDir: { value: this.moonDirection },
      uSunDisc: { value: 0 },
      uMoonDisc: { value: 0 },
    };

    // --- Sky dome: gradient + sun/moon discs in a single fragment pass. --
    this.domeMaterial = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      transparent: false,
      toneMapped: false,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uFogColor;
        uniform vec3 uSunColor;
        uniform vec3 uMoonColor;
        uniform vec3 uSunDir;
        uniform vec3 uMoonDir;
        uniform float uSunDisc;
        uniform float uMoonDisc;
        varying vec3 vDir;

        void main() {
          vec3 dir = normalize(vDir);

          // Vertical gradient, settling to the fog colour below the horizon
          // so the dome meets fogged terrain without a visible seam.
          float h = smoothstep(-0.12, 0.55, dir.y);
          vec3 color = mix(uHorizonColor, uTopColor, pow(h, 0.8));
          color = mix(uFogColor, color, smoothstep(-0.25, 0.02, dir.y));

          // Sun: tight disc + warm halo. Angles are stylised larger than
          // real (0.53 deg) so the discs survive mobile MSAA downsampling.
          float sunDot = dot(dir, uSunDir);
          float sunDisc = smoothstep(0.9993, 0.99975, sunDot);
          float sunHalo = pow(max(sunDot, 0.0), 90.0) * 0.35
            + pow(max(sunDot, 0.0), 6.0) * 0.12;
          color += uSunColor * (sunDisc * 1.15 + sunHalo * 0.8) * uSunDisc;
          // Warm forward-scatter band hugging the horizon toward the sun:
          // this is what sells golden hour before the disc itself is visible.
          color += uSunColor * pow(max(sunDot, 0.0), 3.0)
            * (1.0 - smoothstep(0.0, 0.35, dir.y)) * 0.10 * uSunDisc;

          // Moon: slightly larger pale disc with a soft rim.
          float moonDot = dot(dir, uMoonDir);
          float moonDisc = smoothstep(0.9982, 0.9992, moonDot);
          float moonHalo = pow(max(moonDot, 0.0), 220.0) * 0.18;
          color += uMoonColor * (moonDisc * 0.9 + moonHalo) * uMoonDisc;

          // ±0.5/255 hash dither: sky gradients band visibly on 8-bit
          // mobile panels (especially at dusk); this breaks the steps up
          // for one hash per pixel on a single fullscreen-ish dome.
          float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
          gl_FragColor = vec4(color + dither, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    const domeGeometry = new THREE.SphereGeometry(3000, 24, 16);
    this.dome = new THREE.Mesh(domeGeometry, this.domeMaterial);
    this.dome.name = 'sky-dome';
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -10;
    this.group.add(this.dome);

    // --- Stars: points pinned to the inside of the dome. ----------------
    this.starUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
    };
    const starPositions = new Float32Array(STAR_COUNT * 3);
    const starSeeds = new Float32Array(STAR_COUNT * 2);
    let seed = 97531;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < STAR_COUNT; i++) {
      // Uniform direction on the upper hemisphere (y uniform in solid angle).
      const y = random() * 0.98 + 0.02;
      const theta = random() * TAU;
      const radius = Math.sqrt(Math.max(0, 1 - y * y));
      starPositions[i * 3] = Math.cos(theta) * radius * 2650;
      starPositions[i * 3 + 1] = y * 2650;
      starPositions[i * 3 + 2] = Math.sin(theta) * radius * 2650;
      starSeeds[i * 2] = 0.7 + random() * 1.3;
      starSeeds[i * 2 + 1] = random() * TAU;
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    starGeometry.setAttribute('aSeed', new THREE.BufferAttribute(starSeeds, 2));

    this.starMaterial = new THREE.ShaderMaterial({
      uniforms: this.starUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec2 aSeed;
        uniform float uTime;
        varying float vTwinkle;
        void main() {
          vTwinkle = 0.75 + 0.25 * sin(uTime * (0.6 + aSeed.x * 0.7) + aSeed.y);
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSeed.x * 2.1, 1.0, 4.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uOpacity;
        varying float vTwinkle;
        void main() {
          vec2 uv = gl_PointCoord * 2.0 - 1.0;
          float alpha = smoothstep(1.0, 0.15, length(uv)) * uOpacity * vTwinkle;
          if (alpha < 0.004) discard;
          gl_FragColor = vec4(vec3(0.9, 0.94, 1.0), alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });

    this.stars = new THREE.Points(starGeometry, this.starMaterial);
    this.stars.name = 'sky-stars';
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -9;
    this.stars.visible = false;
    this.group.add(this.stars);

    this.group.name = 'sky-cycle';
    scene.add(this.group);
  }

  setTimeOfDay(value: number): void {
    this.timeOfDay = Number.isFinite(value) ? wrap01(value) : 0;
  }

  setLocked(locked: boolean): void {
    this.locked = locked;
  }

  /** Sine of the sun's elevation of the normalised sun direction, -1..1. */
  get sunElevation(): number {
    // sunDirection is normalize(cos, sin, SUN_TILT_Z), whose length is
    // sqrt(cos^2 + sin^2 + tilt^2) = sqrt(1 + tilt^2).
    return Math.sin((this.timeOfDay - 0.25) * TAU) / Math.sqrt(1 + SUN_TILT_Z * SUN_TILT_Z);
  }

  get dayAmount(): number {
    return smoothstep(-0.08, 0.32, this.sunElevation);
  }

  get nightAmount(): number {
    return 1 - this.dayAmount;
  }

  update(dt: number, weather: WeatherSnapshot, realm: RealmAmbience, focus: THREE.Vector3): void {
    const step = dt > 0 && Number.isFinite(dt) ? dt : 0;
    this.elapsed += step;

    if (!this.locked) {
      const length = this.dayLength > 0 && Number.isFinite(this.dayLength) ? this.dayLength : 600;
      this.timeOfDay = wrap01(this.timeOfDay + step / length);
    }

    // --- Sun / moon geometry ---------------------------------------------
    const theta = (this.timeOfDay - 0.25) * TAU;
    const cosTheta = Math.cos(theta);
    const sinTheta = Math.sin(theta);
    this.sunDirection.set(cosTheta, sinTheta, SUN_TILT_Z).normalize();
    this.moonDirection.copy(this.sunDirection).multiplyScalar(-1);

    const elevation = this.sunElevation;
    const day = this.dayAmount;
    const night = 1 - day;
    // Deep night lags dayAmount: sky colours stay dusky just after sunset
    // and only fully darken once the sun is well below the horizon.
    const deepNight = 1 - smoothstep(-0.4, -0.12, elevation);
    const dusk = clamp01(1 - Math.abs(elevation) / 0.22);

    const cloud = clamp01(weather.cloudCover);
    const precip = clamp01(weather.precipitation);
    const lightning = clamp01(weather.lightning);

    this.syncRealmColors(realm);

    // --- Fog colour: realm -> weather grey -> night. ---------------------
    const fogColor = this.workFog.copy(this.realmFog);
    fogColor.lerp(this.cloudGrey, clamp01(cloud * 0.5 + precip * 0.25));
    fogColor.lerp(this.nightFog, deepNight * 0.9);
    this.fog.color.copy(fogColor);
    this.uniforms.uFogColor.value.copy(fogColor);

    // --- Sky dome colours --------------------------------------------------
    const top = this.workTop.copy(this.realmSkyTop);
    top.lerp(this.cloudGrey, cloud * 0.45);
    top.lerp(this.nightTop, deepNight * 0.92);
    this.uniforms.uTopColor.value.copy(top);

    // Warm sun colour (also drives the dusk horizon glow).
    const sunColor = this.workSun.copy(this.realmSun);
    sunColor.lerp(this.duskWarm, dusk * 0.45 * (1 - cloud * 0.5));

    const horizon = this.workHorizon.copy(this.realmHorizon);
    horizon.lerp(sunColor, dusk * 0.5 * (1 - cloud * 0.6));
    horizon.lerp(this.cloudGrey, cloud * 0.4);
    horizon.lerp(this.nightHorizon, deepNight * 0.85);
    // Pull the horizon toward the fog colour so the seam disappears.
    horizon.lerp(fogColor, 0.35);
    this.uniforms.uHorizonColor.value.copy(horizon);

    this.uniforms.uSunColor.value.copy(sunColor);
    this.uniforms.uMoonColor.value.copy(this.realmMoon);

    // Disc/halo visibility: sun by day, moon by night, both dimmed by cloud.
    const sunVisibility = clamp01((elevation + 0.04) / 0.18);
    const moonVisibility = clamp01((-elevation + 0.03) / 0.2);
    this.uniforms.uSunDisc.value = day * sunVisibility * (1 - cloud * 0.75);
    this.uniforms.uMoonDisc.value = night * moonVisibility * (1 - cloud * 0.8);

    // --- Sun light (moonlight at night, reusing the one shadow light). ----
    const nightBlend = 1 - smoothstep(-0.18, 0.08, elevation);
    this.sun.color.copy(sunColor).lerp(this.realmMoon, nightBlend);

    const cloudDim = 1 - cloud * 0.62;
    const precipDim = 1 - precip * 0.38;
    const dayIntensity = realm.sunIntensity * Math.pow(day, 0.9) * cloudDim * precipDim;
    const moonIntensity = realm.sunIntensity * 0.3 * night * (1 - cloud * 0.45);
    this.sun.intensity = dayIntensity + moonIntensity + lightning * 0.45 * (0.3 + cloud * 0.7);

    // The light sits along the sun direction by day and the (opposite) moon
    // direction by night, clamped just above the horizon plane.
    if (elevation >= 0) {
      this.lightDirection.copy(this.sunDirection);
    } else {
      this.lightDirection.copy(this.moonDirection);
    }
    if (this.lightDirection.y < 0.12) this.lightDirection.y = 0.12;
    this.lightDirection.normalize();
    this.sun.position.copy(focus).addScaledVector(this.lightDirection, SUN_DISTANCE);
    this.sun.target.position.copy(focus);
    this.sun.target.updateMatrixWorld();

    // --- Hemisphere fill ----------------------------------------------------
    const hemiSky = this.workHemiSky.copy(this.realmHemiSky);
    hemiSky.lerp(this.cloudGrey, cloud * 0.3);
    hemiSky.lerp(this.nightHemiSky, deepNight * 0.85);
    this.hemi.color.copy(hemiSky);

    const hemiGround = this.workHemiGround.copy(this.realmHemiGround);
    hemiGround.lerp(this.nightHemiGround, deepNight * 0.8);
    this.hemi.groundColor.copy(hemiGround);

    this.hemi.intensity = realm.hemiIntensity * (0.5 + 0.5 * day) * (1 - cloud * 0.28)
      + lightning * 0.25;

    // --- Fog distances --------------------------------------------------------
    // Weather distances are expressed relative to the clear defaults
    // (190/820), so realms with tighter/wider base fog keep their character
    // while foggy/rainy weather still pulls the range in proportionally.
    const baseNear = realm.fogNear !== undefined && realm.fogNear > 0 ? realm.fogNear : DEFAULT_FOG_NEAR;
    const baseFar = realm.fogFar !== undefined && realm.fogFar > 0 ? realm.fogFar : DEFAULT_FOG_FAR;
    const nearRatio = weather.fogNear > 0 ? clamp01(weather.fogNear / DEFAULT_FOG_NEAR) : 1;
    const farRatio = weather.fogFar > 0 ? clamp01(weather.fogFar / DEFAULT_FOG_FAR) : 1;
    let fogNear = baseNear * Math.max(nearRatio, 0.03) * (0.7 + this.fogScale * 0.3);
    let fogFar = baseFar * Math.max(farRatio, 0.05) * this.fogScale;
    fogNear *= 1 - 0.1 * night;
    fogFar *= 1 - 0.18 * night;
    if (fogFar < fogNear + 10) fogFar = fogNear + 10;
    // Rain/fog should visibly close in.
    fogNear *= 1 - precip * 0.22;
    fogFar *= 1 - precip * 0.28;
    this.fog.near = Math.max(2, fogNear);
    this.fog.far = fogFar;

    // --- Stars + dome follows the focus point --------------------------------
    const starOpacity = Math.pow(deepNight, 1.3)
      * (1 - cloud * 0.85)
      * (1 - precip * 0.6)
      * clamp01((-elevation + 0.02) / 0.18);
    this.starUniforms.uOpacity.value = clamp01(starOpacity);
    this.starUniforms.uTime.value = this.elapsed;
    this.stars.visible = this.starUniforms.uOpacity.value > 0.01;

    this.group.position.copy(focus);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();
    this.dome.geometry.dispose();
    this.domeMaterial.dispose();
    this.stars.geometry.dispose();
    this.starMaterial.dispose();
    // Sun/hemi/fog are owned by the caller and intentionally left untouched.
  }

  /** Re-parse realm colour strings only when they change (no steady-state cost). */
  private syncRealmColors(realm: RealmAmbience): void {
    if (realm.skyTop !== this.lastSkyTop) {
      this.lastSkyTop = realm.skyTop;
      this.realmSkyTop.set(realm.skyTop);
    }
    if (realm.horizon !== this.lastHorizon) {
      this.lastHorizon = realm.horizon;
      this.realmHorizon.set(realm.horizon);
    }
    if (realm.fog !== this.lastFog) {
      this.lastFog = realm.fog;
      this.realmFog.set(realm.fog);
    }
    if (realm.sun !== this.lastSun) {
      this.lastSun = realm.sun;
      this.realmSun.set(realm.sun);
    }
    if (realm.moon !== this.lastMoon) {
      this.lastMoon = realm.moon;
      this.realmMoon.set(realm.moon);
    }
    if (realm.hemiSky !== this.lastHemiSky) {
      this.lastHemiSky = realm.hemiSky;
      this.realmHemiSky.set(realm.hemiSky);
    }
    if (realm.hemiGround !== this.lastHemiGround) {
      this.lastHemiGround = realm.hemiGround;
      this.realmHemiGround.set(realm.hemiGround);
    }
  }
}
