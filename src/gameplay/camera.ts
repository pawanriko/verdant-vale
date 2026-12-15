import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Input } from '../core/input.ts';
import { clamp } from '../core/noise.ts';

const SENSITIVITY = 0.0026;
const MIN_PITCH = -0.45;
const MAX_PITCH = 1.15;
const FIXED_DT = 1 / 60;

/**
 * Orbiting third-person camera with terrain/wall collision.
 *
 * The collision ray is cast in the physics world rather than the render scene,
 * so it costs a single Rapier query and never needs a BVH rebuild.
 */
export class ThirdPersonCamera {
  readonly camera: THREE.PerspectiveCamera;

  yaw = 0;
  pitch = 0.26;
  distance = 6.4;
  /** Extra look-target offset (home-vista framing; zero in gameplay). */
  readonly lookOffset = new THREE.Vector3();

  private readonly target = new THREE.Vector3();
  private readonly desired = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly smoothedTarget = new THREE.Vector3();
  private readonly rayDirection = new THREE.Vector3();
  private firstFrame = true;

  constructor(camera: THREE.PerspectiveCamera) {
    this.camera = camera;
  }

  /** Places the camera exactly behind the player — used on spawn/respawn. */
  snap(focus: THREE.Vector3, world: RAPIER.World, playerCollider: RAPIER.Collider): void {
    this.firstFrame = true;
    this.update(FIXED_DT, { consumeLook: () => ({ x: 0, y: 0 }) } as Input, focus, world, playerCollider);
  }

  update(
    dt: number,
    input: Input,
    focus: THREE.Vector3,
    world: RAPIER.World,
    playerCollider: RAPIER.Collider,
  ): void {
    const look = input.consumeLook();
    this.yaw -= look.x * SENSITIVITY;
    this.pitch = clamp(this.pitch + look.y * SENSITIVITY, MIN_PITCH, MAX_PITCH);

    // Aim at chest height, not the capsule origin.
    this.target.copy(focus).add(this.lookOffset);
    this.target.y += 0.55;
    const snapping = this.firstFrame;

    if (this.firstFrame) {
      this.smoothedTarget.copy(this.target);
      this.firstFrame = false;
    } else {
      const k = 1 - Math.exp(-14 * dt);
      this.smoothedTarget.lerp(this.target, k);
    }

    const cosPitch = Math.cos(this.pitch);
    this.offset.set(
      Math.sin(this.yaw) * cosPitch,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cosPitch,
    );

    const origin = this.smoothedTarget;
    const dir = this.rayDirection.copy(this.offset).normalize();
    const ray = new RAPIER.Ray(origin, dir);
    const hit = world.castRay(ray, this.distance + 0.4, true, undefined, undefined, playerCollider);

    let dist = this.distance;
    if (hit) dist = Math.max(0.9, hit.timeOfImpact - 0.28);

    this.desired.copy(origin).addScaledVector(dir, dist);

    const k = snapping ? 1 : 1 - Math.exp(-22 * dt);
    this.camera.position.lerp(this.desired, k);
    // Keep the interpolated camera on the near side of terrain as well.
    const cameraDir = this.rayDirection.copy(this.camera.position).sub(origin);
    const cameraDistance = cameraDir.length();
    if (cameraDistance > 0.001) {
      cameraDir.divideScalar(cameraDistance);
      const obstruction = world.castRay(new RAPIER.Ray(origin, cameraDir), cameraDistance + 0.28, true, undefined, undefined, playerCollider);
      if (obstruction) this.camera.position.copy(origin).addScaledVector(cameraDir, Math.max(0.1, obstruction.timeOfImpact - 0.28));
    }
    this.camera.lookAt(origin);
  }

  /** Horizontal facing used to convert stick/WASD input into world space. */
  get yawForMovement(): number {
    return this.yaw;
  }
}
