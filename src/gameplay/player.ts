import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Input } from '../core/input.ts';
import { clamp } from '../core/noise.ts';

export interface PlayerTuning {
  walkSpeed: number;
  runSpeed: number;
  groundAccel: number;
  airAccel: number;
  gravity: number;
  jumpVelocity: number;
  coyoteTime: number;
  turnSpeed: number;
}

const DEFAULTS: PlayerTuning = {
  walkSpeed: 4.4,
  runSpeed: 7.4,
  groundAccel: 13,
  airAccel: 2.6,
  gravity: 26,
  jumpVelocity: 8.6, // ≈ 1.42 m apex
  coyoteTime: 0.12,
  turnSpeed: 12,
};

const RADIUS = 0.35;
const HALF_HEIGHT = 0.55; // total capsule height = 1.8 m

/**
 * Kinematic character controller on top of Rapier.
 *
 * Fixed-step only: main.ts calls update() once per 1/60 s, then steps the world.
 * Rapier handles slopes, steps and collisions; we own acceleration, gravity,
 * coyote time and the jump arc so the movement has weight.
 */
export class Player {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly controller: RAPIER.KinematicCharacterController;
  readonly mesh: THREE.Group;

  readonly tuning: PlayerTuning = { ...DEFAULTS };

  private velocity = new THREE.Vector3();
  private grounded = false;
  private timeSinceGrounded = 0;
  private facing = 0;

  /** Interpolation snapshots for smooth rendering between physics steps. */
  prevPosition = new THREE.Vector3();
  currPosition = new THREE.Vector3();

  constructor(
    world: RAPIER.World,
    spawn: THREE.Vector3,
    mesh: THREE.Group,
  ) {
    this.mesh = mesh;
    this.mesh.position.copy(spawn);

    this.body = world.createRigidBody(
      RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(
        spawn.x,
        spawn.y,
        spawn.z,
      ),
    );

    this.collider = world.createCollider(
      RAPIER.ColliderDesc.capsule(HALF_HEIGHT, RADIUS).setFriction(0.4),
      this.body,
    );

    const controller = world.createCharacterController(0.02);
    controller.enableAutostep(0.42, 0.25, true);
    controller.enableSnapToGround(0.5);
    controller.setMaxSlopeClimbAngle((52 * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((36 * Math.PI) / 180);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(78);
    this.controller = controller;

    this.prevPosition.copy(spawn);
    this.currPosition.copy(spawn);
  }

  get position(): THREE.Vector3 {
    return this.currPosition;
  }

  get isGrounded(): boolean {
    return this.grounded;
  }

  /** Called once per fixed step, before world.step(). */
  update(dt: number, input: Input, cameraYaw: number): void {
    this.prevPosition.copy(this.currPosition);

    // Camera-relative movement basis.
    const sin = Math.sin(cameraYaw);
    const cos = Math.cos(cameraYaw);
    const forward = new THREE.Vector3(-sin, 0, -cos);
    const right = new THREE.Vector3(cos, 0, -sin);

    const axis = input.moveAxis();
    const wish = new THREE.Vector3()
      .addScaledVector(forward, axis.y)
      .addScaledVector(right, axis.x);

    const hasInput = wish.lengthSq() > 0.0001;
    if (hasInput) wish.normalize();

    const speed = input.running ? this.tuning.runSpeed : this.tuning.walkSpeed;
    const accel = this.grounded ? this.tuning.groundAccel : this.tuning.airAccel;

    // Exponential approach keeps acceleration framerate independent.
    const blend = 1 - Math.exp(-accel * dt);
    const targetX = wish.x * speed;
    const targetZ = wish.z * speed;
    this.velocity.x += (targetX - this.velocity.x) * (hasInput ? blend : 1 - Math.exp(-accel * 1.6 * dt));
    this.velocity.z += (targetZ - this.velocity.z) * (hasInput ? blend : 1 - Math.exp(-accel * 1.6 * dt));

    // Gravity + coyote time.
    this.timeSinceGrounded = this.grounded ? 0 : this.timeSinceGrounded + dt;
    const canJump =
      this.grounded || this.timeSinceGrounded <= this.tuning.coyoteTime;

    if (input.consumeJump() && canJump) {
      this.velocity.y = this.tuning.jumpVelocity;
      this.grounded = false;
      this.timeSinceGrounded = Infinity;
    } else {
      this.velocity.y -= this.tuning.gravity * dt;
    }
    this.velocity.y = Math.max(this.velocity.y, -55);

    const desired = {
      x: this.velocity.x * dt,
      y: this.velocity.y * dt,
      z: this.velocity.z * dt,
    };

    this.controller.computeColliderMovement(this.collider, desired);
    const moved = this.controller.computedMovement();

    // Cancel velocity that the controller refused to apply (walls, ceilings).
    if (Math.abs(moved.x) < Math.abs(desired.x) * 0.5) this.velocity.x *= 0.4;
    if (Math.abs(moved.z) < Math.abs(desired.z) * 0.5) this.velocity.z *= 0.4;
    if (desired.y > 0 && moved.y < desired.y * 0.5) this.velocity.y = 0;

    const t = this.body.translation();
    const next = { x: t.x + moved.x, y: t.y + moved.y, z: t.z + moved.z };
    this.body.setNextKinematicTranslation(next);
    this.currPosition.set(next.x, next.y, next.z);

    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.velocity.y < 0) this.velocity.y = 0;

    // Face the direction of travel.
    const hs = Math.hypot(this.velocity.x, this.velocity.z);
    if (hs > 0.4) {
      const target = Math.atan2(-this.velocity.x, -this.velocity.z);
      let delta = target - this.facing;
      delta = Math.atan2(Math.sin(delta), Math.cos(delta));
      this.facing += delta * clamp(this.tuning.turnSpeed * dt, 0, 1);
    }
    this.mesh.rotation.y = this.facing;
  }

  /** Renders between the last two physics positions. */
  syncVisuals(alpha: number): void {
    this.mesh.position.lerpVectors(this.prevPosition, this.currPosition, alpha);
  }

  teleport(x: number, y: number, z: number): void {
    this.body.setTranslation({ x, y, z }, true);
    this.currPosition.set(x, y, z);
    this.prevPosition.set(x, y, z);
    this.velocity.set(0, 0, 0);
  }

  /** Builds the Phase 0 stand-in body (replaced by a GLB in Phase 1). */
  static createPlaceholderMesh(): THREE.Group {
    const group = new THREE.Group();

    const body = new THREE.Mesh(
      new THREE.CapsuleGeometry(RADIUS, HALF_HEIGHT * 2, 6, 14),
      new THREE.MeshStandardMaterial({ color: '#e8e2d5', roughness: 0.7 }),
    );
    body.castShadow = true;
    body.position.y = 0;
    group.add(body);

    // Nose marker so facing direction is readable while testing.
    const nose = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.16, 0.3),
      new THREE.MeshStandardMaterial({ color: '#c2553a', roughness: 0.6 }),
    );
    nose.position.set(0, 0.28, -0.34);
    nose.castShadow = true;
    group.add(nose);

    return group;
  }
}
