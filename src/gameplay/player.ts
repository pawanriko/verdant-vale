import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import type { Input } from '../core/input.ts';
import type { MountMotion } from './companions.ts';
import { clamp } from '../core/noise.ts';
import defaults from './player-tuning.json' with { type: 'json' };

export type PlayerTuning = typeof defaults;
export type FlightMode = 'ground' | 'fall' | 'glide' | 'fly';

/** Phase 1 approved cape rules. Every state may land; only powered air states use energy. */
export const FLIGHT_TRANSITIONS: Record<FlightMode, readonly FlightMode[]> = {
  ground: ['ground', 'fall', 'glide', 'fly'],
  fall: ['ground', 'fall', 'glide', 'fly'],
  glide: ['ground', 'fall', 'glide', 'fly'],
  fly: ['ground', 'fall', 'glide', 'fly'],
};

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

  readonly tuning: PlayerTuning = { ...defaults };

  private velocity = new THREE.Vector3();
  private grounded = false;
  private timeSinceGrounded = Infinity;
  private facing = 0;
  private energy = 1;
  private mode: FlightMode = 'fall';
  private dashCooldown = 0;
  private dashAirUsed = 0;
  /** Air dashes allowed per airborne spell (level 3+ grants a second). */
  airDashCharges = 1;
  /** Set by main while boating/riding: dash is unavailable from a seat. */
  seated = false;
  private dashTime = 0;
  private dashDirX = 0;
  private dashDirZ = -1;

  get capeEnergy(): number { return this.energy; }
  /** 0 = dash ready, 1 = fully cooling (HUD sweep + touch input blocking). */
  get dashCooldownFraction(): number {
    if (this.dashCooldown <= 0 && (this.grounded || this.dashAirUsed < this.airDashCharges)) return 0;
    return this.dashCooldown > 0 ? clamp(this.dashCooldown / 1.0, 0, 1) : 1;
  }
  /** 0 = flap available, 1 = no cape light for a flap (HUD sweep). */
  get flapCooldownFraction(): number {
    if (this.grounded || this.energy >= this.tuning.flapCost) return 0;
    return clamp((this.tuning.flapCost - this.energy) / this.tuning.flapCost, 0, 1);
  }
  get flightMode(): FlightMode { return this.mode; }
  /** Normalized energy units; negative/non-finite requests cannot drain or corrupt it. */
  rechargeCape(amount: number): void {
    if (Number.isFinite(amount) && amount > 0) this.energy = clamp(this.energy + amount, 0, 1);
  }

  private setMode(mode: FlightMode): void {
    if (FLIGHT_TRANSITIONS[this.mode].includes(mode)) this.mode = mode;
  }

  /** External movement modifier: water slows the character, mud could later. */
  speedMultiplier = 1;
  /** Thread phase 3: independent of boating and environmental speed modifiers. */
  mount: MountMotion | null = null;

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
      RAPIER.ColliderDesc.capsule(this.tuning.halfHeight, this.tuning.radius).setFriction(this.tuning.friction),
      this.body,
    );

    const controller = world.createCharacterController(this.tuning.controllerOffset);
    controller.enableAutostep(this.tuning.stepHeight, this.tuning.stepWidth, true);
    controller.enableSnapToGround(this.tuning.snapDistance);
    controller.setMaxSlopeClimbAngle((this.tuning.maxClimbDegrees * Math.PI) / 180);
    controller.setMinSlopeSlideAngle((this.tuning.minSlideDegrees * Math.PI) / 180);
    controller.setApplyImpulsesToDynamicBodies(true);
    controller.setCharacterMass(this.tuning.mass);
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
    if (!Number.isFinite(dt) || dt <= 0) return;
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

    const hasInput = wish.lengthSq() > this.tuning.movementThreshold;
    const mount = this.mount;
    const powered = !mount && !this.grounded && input.jumpHeldDown && this.energy > 0;

    const speed = mount ? mount.speed * (input.running ? mount.sprint : 1) : (powered ? this.tuning.glideSpeed :
      input.running ? this.tuning.runSpeed : this.tuning.walkSpeed) * this.speedMultiplier;
    const accel = mount?.response ?? (this.grounded ? this.tuning.groundAccel : this.tuning.airAccel);

    // Exponential approach keeps acceleration framerate independent.
    const blend = 1 - Math.exp(-accel * dt);
    const targetX = wish.x * speed;
    const targetZ = wish.z * speed;
    const drag = this.grounded || mount ? accel * this.tuning.groundDragMultiplier : this.tuning.airDrag;
    this.velocity.x += (targetX - this.velocity.x) * (hasInput ? blend : 1 - Math.exp(-drag * dt));
    this.velocity.z += (targetZ - this.velocity.z) * (hasInput ? blend : 1 - Math.exp(-drag * dt));
    if (!this.grounded) {
      this.velocity.x += this.tuning.windX * dt;
      this.velocity.z += this.tuning.windZ * dt;
    }
    // Soft turn-back wind near the world edge: a gentle headwind that grows
    // toward the boundary (never a visible wall; the hard clamp remains the
    // last resort at tuning.worldBoundary).
    {
      const edge = 860;
      const push = (v: number, p: number): number => {
        const over = Math.abs(p) - edge;
        if (over <= 0) return v;
        const accel = Math.min(42, over * 0.55);
        return v - Math.sign(p) * accel * dt;
      };
      this.velocity.x = push(this.velocity.x, this.position.x);
      this.velocity.z = push(this.velocity.z, this.position.z);
    }

    // Dash (F / touch): a short burst along wish or facing direction.
    this.dashCooldown -= dt;
    if (this.grounded) this.dashAirUsed = 0;
    const dashPressed = typeof input.consumeDash === 'function' ? input.consumeDash() : false;
    if (mount) this.dashTime = 0;
    else if (dashPressed && !this.seated && !input.resting && this.dashCooldown <= 0 &&
      (this.grounded || this.dashAirUsed < this.airDashCharges)) {
      const wishLen = Math.hypot(wish.x, wish.z) || 1;
      const dirX = hasInput ? wish.x / wishLen : -Math.sin(this.facing);
      const dirZ = hasInput ? wish.z / wishLen : -Math.cos(this.facing);
      this.velocity.x += dirX * 7.5;
      this.velocity.z += dirZ * 7.5;
      this.dashDirX = dirX;
      this.dashDirZ = dirZ;
      this.dashTime = 0.22;
      this.dashCooldown = 1.0;
      if (!this.grounded) this.dashAirUsed++;
    } else if (this.dashTime > 0) {
      // Hold dash velocity briefly so the burst reads as a dash, not a nudge
      // that ground friction immediately eats.
      this.dashTime -= dt;
      this.velocity.x = this.dashDirX * 11;
      this.velocity.z = this.dashDirZ * 11;
    }
    const horizontal = Math.hypot(this.velocity.x, this.velocity.z);
    const limit = mount ? mount.speed * mount.sprint : this.tuning.maxHorizontalSpeed;
    if (horizontal > limit) {
      this.velocity.x *= limit / horizontal;
      this.velocity.z *= limit / horizontal;
    }

    // Gravity + coyote time.
    this.timeSinceGrounded = this.grounded ? 0 : this.timeSinceGrounded + dt;
    const canJump =
      this.grounded || this.timeSinceGrounded <= this.tuning.coyoteTime;

    let launched = false;
    if (mount?.climb) {
      const rising = input.consumeJump() || input.jumpHeldDown;
      const target = rising ? mount.climb : -mount.sink;
      this.velocity.y = THREE.MathUtils.damp(this.velocity.y, target, mount.response, dt);
      this.velocity.y = Math.max(-mount.sink, this.velocity.y);
      this.grounded = false;
      launched = true;
    } else if (canJump && input.consumeJump()) {
      this.velocity.y = this.tuning.jumpVelocity;
      this.grounded = false;
      this.timeSinceGrounded = Infinity;
      launched = true;
    } else if (!mount && !canJump && this.energy >= this.tuning.flapCost && input.consumeJump()) {
      this.velocity.y = Math.max(0, this.velocity.y) + this.tuning.flapVelocity;
      this.energy = Math.max(0, this.energy - this.tuning.flapCost);
      launched = true;
    }
    const gliding = !mount && !this.grounded && input.jumpHeldDown && this.energy > 0;
    if (!launched) this.velocity.y -= (gliding ? this.tuning.glideGravity : this.tuning.gravity) * dt;
    if (!this.grounded && !mount?.climb) {
      // Thermals (set by main from slope/altitude) and wading buoyancy (set
      // while the body is in the river) both add gentle upward acceleration.
      const lift = clamp(this.tuning.thermalLift || 0, 0, 8) + clamp(this.tuning.waterLift || 0, 0, 16);
      if (lift > 0) this.velocity.y += lift * dt;
    }
    if (gliding) this.energy = Math.max(0, this.energy - this.tuning.glideDrain * dt);
    this.velocity.y = clamp(this.velocity.y,
      -(gliding && this.energy > 0 ? this.tuning.glideFallSpeed : this.tuning.maxFallSpeed),
      this.tuning.maxRiseSpeed);
    this.setMode(this.grounded ? 'ground' :
      gliding && this.energy > 0 ? (this.velocity.y > 0 ? 'fly' : 'glide') : 'fall');

    const desired = {
      x: this.velocity.x * dt,
      y: this.velocity.y * dt,
      z: this.velocity.z * dt,
    };

    this.controller.computeColliderMovement(this.collider, desired);
    const moved = this.controller.computedMovement();

    // Cancel velocity that the controller refused to apply (walls, ceilings).
    if (Math.abs(moved.x) < Math.abs(desired.x) * this.tuning.collisionThreshold) this.velocity.x *= this.tuning.collisionDamping;
    if (Math.abs(moved.z) < Math.abs(desired.z) * this.tuning.collisionThreshold) this.velocity.z *= this.tuning.collisionDamping;
    if (desired.y > 0 && moved.y < desired.y * this.tuning.collisionThreshold) this.velocity.y = 0;

    const t = this.body.translation();
    const next = { x: t.x + moved.x, y: t.y + moved.y, z: t.z + moved.z };
    for (const axis of ['x', 'z'] as const) {
      next[axis] = clamp(next[axis], -this.tuning.worldBoundary, this.tuning.worldBoundary);
      if (Math.abs(next[axis]) >= this.tuning.worldBoundary && next[axis] * this.velocity[axis] > 0) {
        this.velocity[axis] = 0;
      }
    }
    if (next.y >= this.tuning.maxAltitude) {
      next.y = this.tuning.maxAltitude;
      this.velocity.y = Math.min(0, this.velocity.y);
    }
    this.body.setNextKinematicTranslation(next);
    this.currPosition.set(next.x, next.y, next.z);

    this.grounded = this.controller.computedGrounded();
    if (this.grounded && this.velocity.y < 0) this.velocity.y = 0;
    if (this.grounded) {
      this.setMode('ground');
      this.rechargeCape((input.resting && !hasInput ? this.tuning.restRecharge : this.tuning.groundRecharge) * dt);
    } else if (mount?.climb) {
      this.setMode(this.velocity.y > 0 ? 'fly' : 'glide');
    } else if (this.mode === 'fly' && this.velocity.y <= 0) {
      this.setMode(this.energy > 0 && input.jumpHeldDown ? 'glide' : 'fall');
    }

    // Face the direction of travel.
    const hs = Math.hypot(this.velocity.x, this.velocity.z);
    if (hs > this.tuning.facingThreshold) {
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

  get verticalSpeed(): number {
    return this.velocity.y;
  }

  get horizontalSpeed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z);
  }

  /** Orient the traveller (and facing state) toward a world point. */
  faceToward(x: number, z: number): void {
    const dx = x - this.currPosition.x;
    const dz = z - this.currPosition.z;
    if (Math.hypot(dx, dz) < 0.01) return;
    this.facing = Math.atan2(-dx, -dz);
    this.mesh.rotation.y = this.facing;
  }

  teleport(x: number, y: number, z: number): void {
    if (![x, y, z].every(Number.isFinite)) return;
    x = clamp(x, -this.tuning.worldBoundary, this.tuning.worldBoundary);
    z = clamp(z, -this.tuning.worldBoundary, this.tuning.worldBoundary);
    y = Math.min(y, this.tuning.maxAltitude);
    this.body.setTranslation({ x, y, z }, true);
    this.currPosition.set(x, y, z);
    this.prevPosition.set(x, y, z);
    this.velocity.set(0, 0, 0);
    this.grounded = false;
    this.timeSinceGrounded = Infinity;
    this.setMode('fall');
  }
}
