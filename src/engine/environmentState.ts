import * as THREE from 'three';
import { Disturbance } from './types';

export const MAX_DISTURBANCES = 6;

const _tmpVec = new THREE.Vector3();

/**
 * Shared environmental simulation state.
 * Every subsystem (water surface, caustics, plants, fish, particles, 404 numerals, camera)
 * reads from and reacts to this single coherent physical state.
 */
export class EnvironmentState {
  public time = 0;
  public delta = 0.016;

  // Coherent ocean current vector in world space (x, y, z)
  public readonly baseCurrent = new THREE.Vector3(0.42, 0.02, 0.14);
  public readonly current = new THREE.Vector3(0.42, 0.02, 0.14);

  // Global energy states (0 = calm equilibrium, >1 = stirred)
  public waveIntensity = 1.0;
  public turbulence = 0.28;
  public shakeEnergy = 0.0;
  public targetShakeEnergy = 0.0;

  // Pointer & cursor wake in world space
  public readonly pointerNdc = new THREE.Vector2(0, 0);
  public readonly pointerWorld = new THREE.Vector3(0, 0, 0);
  public readonly prevPointerWorld = new THREE.Vector3(0, 0, 0);
  public readonly pointerVelocity = new THREE.Vector3(0, 0, 0);
  public pointerActive = false;
  public pointerSpeed = 0;

  // Fixed-size disturbance ring buffer (zero GC)
  public readonly disturbances: Disturbance[] = [];
  private nextDisturbanceIdx = 0;

  // Pre-packed shader uniforms (vec4[MAX_DISTURBANCES]: xyz = pos, w = strength * envelope)
  public readonly shaderDisturbancePos: THREE.Vector4[] = [];
  // vec4[MAX_DISTURBANCES]: x = age, y = speed, z = maxAge, w = active (0 or 1)
  public readonly shaderDisturbanceMeta: THREE.Vector4[] = [];

  public reducedMotion = false;

  constructor() {
    for (let i = 0; i < MAX_DISTURBANCES; i++) {
      this.disturbances.push({
        active: false,
        position: new THREE.Vector3(0, 0, 0),
        strength: 0,
        age: 0,
        maxAge: 3.5,
        speed: 4.5,
      });
      this.shaderDisturbancePos.push(new THREE.Vector4(0, 0, 0, 0));
      this.shaderDisturbanceMeta.push(new THREE.Vector4(0, 4.5, 3.5, 0));
    }
  }

  public setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
  }

  public addDisturbance(
    x: number,
    y: number,
    z: number,
    strength = 1.0,
    speed = 4.6,
    maxAge = 3.6,
  ): void {
    const d = this.disturbances[this.nextDisturbanceIdx];
    this.nextDisturbanceIdx = (this.nextDisturbanceIdx + 1) % MAX_DISTURBANCES;

    d.active = true;
    d.position.set(x, y, z);
    d.strength = THREE.MathUtils.clamp(strength, 0.1, 2.5);
    d.age = 0;
    d.maxAge = maxAge;
    d.speed = speed;

    this.targetShakeEnergy = Math.min(2.2, this.targetShakeEnergy + strength * 0.24);
  }

  public stirWater(intensity = 1.6): void {
    this.targetShakeEnergy = Math.min(2.5, this.targetShakeEnergy + intensity);
    // Spawn overlapping ripples across the basin
    this.addDisturbance(
      (Math.random() - 0.5) * 8,
      2.5 + Math.random() * 2.5,
      (Math.random() - 0.5) * 4,
      1.35 * Math.min(intensity, 1.5),
      5.2,
      4.2,
    );
    this.addDisturbance(
      (Math.random() - 0.5) * 7,
      -1.2 + Math.random() * 2.0,
      (Math.random() - 0.5) * 3,
      1.1 * Math.min(intensity, 1.5),
      4.4,
      4.0,
    );
  }

  public resetEquilibrium(): void {
    this.targetShakeEnergy = 0;
    this.shakeEnergy = 0;
    this.turbulence = 0.28;
    this.waveIntensity = 1.0;
    this.pointerVelocity.set(0, 0, 0);
    this.pointerSpeed = 0;
    for (let i = 0; i < MAX_DISTURBANCES; i++) {
      this.disturbances[i].active = false;
      this.shaderDisturbancePos[i].set(0, 0, 0, 0);
      this.shaderDisturbanceMeta[i].set(0, 4.5, 3.5, 0);
    }
  }

  public update(rawDelta: number): void {
    const clampedDelta = Math.min(rawDelta, 0.05);
    const motionScale = this.reducedMotion ? 0.18 : 1.0;
    const dt = clampedDelta * motionScale;

    this.delta = dt;
    this.time += dt;

    // Smoothly decay shake / disturbance energy
    this.targetShakeEnergy = THREE.MathUtils.damp(this.targetShakeEnergy, 0, 1.4, clampedDelta);
    this.shakeEnergy = THREE.MathUtils.damp(this.shakeEnergy, this.targetShakeEnergy, 5.5, clampedDelta);

    // Slowly meandering ocean current (non-repetitive superposition of incommensurate frequencies)
    const t = this.time;
    this.baseCurrent.set(
      0.38 + Math.sin(t * 0.21) * 0.22 + Math.cos(t * 0.083) * 0.14,
      Math.sin(t * 0.37) * 0.035,
      0.1 + Math.cos(t * 0.17) * 0.15 + Math.sin(t * 0.071) * 0.09,
    );

    // Combine base current with turbulence surge from stir/shake
    const surge = 1.0 + this.shakeEnergy * 1.45;
    this.current.copy(this.baseCurrent).multiplyScalar(surge);

    // Add subtle swirling cross-current when stirred
    if (this.shakeEnergy > 0.01) {
      this.current.x += Math.sin(t * 2.7) * this.shakeEnergy * 0.65;
      this.current.z += Math.cos(t * 2.1) * this.shakeEnergy * 0.45;
    }

    this.turbulence = 0.26 + this.shakeEnergy * 0.95 + Math.min(0.45, this.pointerSpeed * 0.03);
    this.waveIntensity = 1.0 + this.shakeEnergy * 0.85;

    // Damp pointer velocity smoothly
    this.pointerVelocity.multiplyScalar(Math.exp(-8.0 * clampedDelta));
    this.pointerSpeed = this.pointerVelocity.length();

    // Update disturbances & pack GPU uniforms
    for (let i = 0; i < MAX_DISTURBANCES; i++) {
      const d = this.disturbances[i];
      if (!d.active) {
        this.shaderDisturbancePos[i].w = 0;
        this.shaderDisturbanceMeta[i].w = 0;
        continue;
      }

      d.age += clampedDelta;
      if (d.age >= d.maxAge) {
        d.active = false;
        this.shaderDisturbancePos[i].w = 0;
        this.shaderDisturbanceMeta[i].w = 0;
        continue;
      }

      const progress = d.age / d.maxAge;
      // Smooth attack & exponential decay envelope
      const attack = THREE.MathUtils.smoothstep(d.age, 0, 0.12);
      const decay = (1.0 - progress) * (1.0 - progress);
      const envelope = d.strength * attack * decay;

      this.shaderDisturbancePos[i].set(d.position.x, d.position.y, d.position.z, envelope);
      this.shaderDisturbanceMeta[i].set(d.age, d.speed, d.maxAge, 1.0);
    }
  }

  /**
   * Samples the continuous 3D water velocity field at any point in world space.
   * Used by particles, fish, and floating numerals so everything moves in the same medium.
   */
  public sampleFluidVelocity(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    const t = this.time;
    out.copy(this.current);

    // Subtle spatial eddies & depth-dependent attenuation (stronger near surface, calmer near seabed)
    const depthFactor = THREE.MathUtils.clamp((y + 4.5) / 10.5, 0.25, 1.15);
    out.multiplyScalar(depthFactor);

    out.x += Math.sin(y * 0.55 + z * 0.35 + t * 0.85) * 0.14 * (1 + this.shakeEnergy);
    out.y += Math.cos(x * 0.42 + z * 0.4 + t * 0.7) * 0.08 * (1 + this.shakeEnergy);
    out.z += Math.sin(x * 0.38 - y * 0.45 + t * 0.63) * 0.12 * (1 + this.shakeEnergy);

    // Localized wake from active pointer movement
    if (this.pointerActive && this.pointerSpeed > 0.15) {
      _tmpVec.set(x - this.pointerWorld.x, y - this.pointerWorld.y, z - this.pointerWorld.z);
      const distSq = _tmpVec.lengthSq();
      if (distSq < 20.0 && distSq > 0.001) {
        const falloff = Math.exp(-distSq * 0.25);
        out.addScaledVector(this.pointerVelocity, falloff * 0.22);
      }
    }

    // Radial shockwave push from active click/shake disturbances
    for (let i = 0; i < MAX_DISTURBANCES; i++) {
      const d = this.disturbances[i];
      if (!d.active) continue;
      const env = this.shaderDisturbancePos[i].w;
      if (env < 0.01) continue;

      _tmpVec.set(x - d.position.x, y - d.position.y, z - d.position.z);
      const dist = _tmpVec.length();
      if (dist > 0.001 && dist < 14.0) {
        const waveFront = d.age * d.speed;
        const ringBand = Math.exp(-Math.pow((dist - waveFront) * 0.75, 2));
        const push = ringBand * env * 2.4;
        out.addScaledVector(_tmpVec, push / dist);
      }
    }

    return out;
  }
}
