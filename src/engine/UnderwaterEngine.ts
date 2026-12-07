import * as THREE from 'three';
import { createAquaticPlants, AquaticPlantsSystem } from './aquaticPlants';
import { createAtmosphere, AtmosphereSystem } from './atmosphere';
import { UnderwaterAudio } from './audio';
import { createCausticUniforms, updateCausticUniforms } from './caustics';
import { EnvironmentState } from './environmentState';
import { createFishSimulation, FishSimulationSystem } from './fishSimulation';
import { createUnderwaterLighting, LightingSystem } from './lighting';
import { createParticleSystems, ParticleSystems } from './particles';
import { createTerrain, TerrainSystem } from './terrain';
import { createProceduralTextures, ProceduralTextureSet } from './textures';
import { createCameraPreset, CameraPreset } from './cameraPresets';
import { createTypography404, Typography404System } from './typography404';
import { CameraViewId, DeviceTier, EngineCallbacks, QualityProfile } from './types';
import { createWaterSurface, WaterSurfaceSystem } from './waterSurface';

function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function resolveQualityProfile(width: number, isSoftwareGl: boolean): QualityProfile {
  let tier: DeviceTier = 'desktop';
  if (width <= 640) tier = 'mobile';
  else if (width <= 1024) tier = 'tablet';

  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;

  if (tier === 'mobile') {
    return {
      tier,
      isSoftwareGl,
      pixelRatio: isSoftwareGl ? 1 : Math.min(dpr, 1.5),
      enableShadows: false,
      shadowMapSize: 512,
      waterSegments: 42,
      terrainSegments: 48,
      kelpClusterCount: 8,
      kelpBladesPerCluster: 7,
      schoolFishCount: 7,
      heroFishCount: 2,
      marineSnowCount: 180,
      bubbleCount: 35,
      godRayCount: 5,
      rockCount: 9,
    };
  }

  if (tier === 'tablet') {
    return {
      tier,
      isSoftwareGl,
      pixelRatio: isSoftwareGl ? 1 : Math.min(dpr, 1.75),
      enableShadows: !isSoftwareGl,
      shadowMapSize: 1024,
      waterSegments: 56,
      terrainSegments: 64,
      kelpClusterCount: 12,
      kelpBladesPerCluster: 9,
      schoolFishCount: 10,
      heroFishCount: 3,
      marineSnowCount: 300,
      bubbleCount: 55,
      godRayCount: 7,
      rockCount: 12,
    };
  }

  return {
    tier,
    isSoftwareGl,
    pixelRatio: isSoftwareGl ? 1 : Math.min(dpr, 2),
    enableShadows: !isSoftwareGl,
    shadowMapSize: 1024,
    waterSegments: 72,
    terrainSegments: 80,
    kelpClusterCount: 16,
    kelpBladesPerCluster: 11,
    schoolFishCount: 13,
    heroFishCount: 4,
    marineSnowCount: 460,
    bubbleCount: 75,
    godRayCount: 9,
    rockCount: 15,
  };
}

export class UnderwaterEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private quality: QualityProfile;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;

  public readonly env: EnvironmentState;
  public readonly audio: UnderwaterAudio;

  private textures: ProceduralTextureSet;
  private lighting: LightingSystem;
  private waterSurface: WaterSurfaceSystem;
  private atmosphere: AtmosphereSystem;
  private terrain: TerrainSystem;
  private typography404: Typography404System;
  private plants: AquaticPlantsSystem;
  private fish: FishSimulationSystem;
  private particles: ParticleSystems;
  private causticUniforms: ReturnType<typeof createCausticUniforms>;

  private frameId = 0;
  private lastTimestamp = 0;
  private paused = false;
  private disposed = false;

  // Camera state
  private currentView: CameraViewId = 'overview';
  private activePreset: CameraPreset;
  private camPos = new THREE.Vector3(0, 0.45, 11.8);
  private camLookAt = new THREE.Vector3(0, -0.35, -0.6);
  private parallaxTarget = new THREE.Vector2(0, 0);
  private parallaxCurrent = new THREE.Vector2(0, 0);
  private tiltOffset = new THREE.Vector2(0, 0);

  // Interaction & raycasting
  private raycaster = new THREE.Raycaster();
  private interactionPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0.65);
  private dragPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0.65);
  private tmpIntersect = new THREE.Vector3();
  private isDragging404 = false;
  private isHovered404 = false;
  private lastHoverCheck = 0;
  private pointerDownPos = new THREE.Vector2();

  // Rapid mouse-shake detection
  private prevPointerDir = 0;
  private shakeFlipCount = 0;
  private lastShakeFlipTime = 0;

  // DeviceMotion listener
  private motionEnabled = false;
  private lastAccel = new THREE.Vector3();

  private reducedMotionQuery: MediaQueryList | null = null;

  constructor(container: HTMLElement, callbacks: EngineCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;
    const isSoftwareGl = detectSoftwareWebGL();
    this.quality = resolveQualityProfile(width, isSoftwareGl);

    this.env = new EnvironmentState();
    this.audio = new UnderwaterAudio();

    if (typeof window !== 'undefined' && window.matchMedia) {
      this.reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.env.setReducedMotion(this.reducedMotionQuery.matches);
    }

    // 1. Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      alpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.quality.pixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = this.quality.enableShadows;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    // 2. Scene & Camera
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(44, width / Math.max(1, height), 0.1, 100);
    this.activePreset = createCameraPreset('overview', width / Math.max(1, height));
    this.camPos.copy(this.activePreset.position);
    this.camLookAt.copy(this.activePreset.target);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);

    // 3. Shared Textures, Lighting & Caustics
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.lighting = createUnderwaterLighting(
      this.scene,
      this.renderer,
      this.quality.enableShadows,
      this.quality.shadowMapSize,
    );
    this.causticUniforms = createCausticUniforms(this.env);

    // 4. Underwater World Layers
    this.atmosphere = createAtmosphere(this.textures.rayGradient, this.quality.godRayCount);
    this.scene.add(this.atmosphere.group);

    this.waterSurface = createWaterSurface(this.quality.waterSegments);
    this.scene.add(this.waterSurface.mesh);

    this.terrain = createTerrain(
      this.textures,
      this.causticUniforms,
      this.quality.terrainSegments,
      this.quality.rockCount,
    );
    this.scene.add(this.terrain.group);

    this.typography404 = createTypography404(this.textures, this.causticUniforms);
    this.scene.add(this.typography404.group);

    this.plants = createAquaticPlants(
      this.quality.kelpClusterCount,
      this.quality.kelpBladesPerCluster,
    );
    this.scene.add(this.plants.group);

    this.fish = createFishSimulation(
      this.quality.schoolFishCount,
      this.quality.heroFishCount,
    );
    this.scene.add(this.fish.group);

    this.particles = createParticleSystems(
      this.textures,
      this.quality.marineSnowCount,
      this.quality.bubbleCount,
      this.quality.pixelRatio,
    );
    this.scene.add(this.particles.group);

    // Pre-compile shaders on hardware GPUs so first interaction has zero stutter
    if (!isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.lastTimestamp = performance.now();
    this.startLoop();
  }

  public setCameraView(view: CameraViewId): void {
    this.currentView = view;
    const aspect =
      (this.container.clientWidth || window.innerWidth) /
      Math.max(1, this.container.clientHeight || window.innerHeight);
    this.activePreset = createCameraPreset(view, aspect);
    this.callbacks.onViewChange?.(view);
  }

  public getCameraView(): CameraViewId {
    return this.currentView;
  }

  public stirWater(intensity = 1.65): void {
    this.env.stirWater(intensity);
    this.typography404.impulseAll(intensity * 0.7);
    this.particles.spawnBubblesAt((Math.random() - 0.5) * 4.5, -1.8, -0.5, 16);
    this.audio.playBubblePlop(0.9);
  }

  public resetScene(): void {
    this.env.resetEquilibrium();
    this.typography404.reset();
    this.parallaxTarget.set(0, 0);
    this.tiltOffset.set(0, 0);
    this.setCameraView('overview');
  }

  public async requestMotionPermission(): Promise<boolean> {
    if (typeof window === 'undefined' || !('DeviceMotionEvent' in window)) {
      return false;
    }
    const dme = DeviceMotionEvent as unknown as {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    if (typeof dme.requestPermission === 'function') {
      try {
        const res = await dme.requestPermission();
        if (res === 'granted') {
          this.attachMotionListener();
          return true;
        }
        return false;
      } catch {
        return false;
      }
    }
    this.attachMotionListener();
    return true;
  }

  private attachMotionListener(): void {
    if (this.motionEnabled) return;
    this.motionEnabled = true;
    window.addEventListener('devicemotion', this.onDeviceMotion, { passive: true });
    window.addEventListener('deviceorientation', this.onDeviceOrientation, { passive: true });
  }

  private onDeviceMotion = (e: DeviceMotionEvent): void => {
    const acc = e.accelerationIncludingGravity || e.acceleration;
    if (!acc) return;
    const ax = acc.x ?? 0;
    const ay = acc.y ?? 0;
    const az = acc.z ?? 0;
    const delta = Math.hypot(
      ax - this.lastAccel.x,
      ay - this.lastAccel.y,
      az - this.lastAccel.z,
    );
    this.lastAccel.set(ax, ay, az);
    if (delta > 11.5) {
      this.stirWater(Math.min(2.0, delta * 0.09));
    }
  };

  private onDeviceOrientation = (e: DeviceOrientationEvent): void => {
    if (e.gamma === null || e.beta === null) return;
    const nx = THREE.MathUtils.clamp(e.gamma / 35, -1, 1);
    const ny = THREE.MathUtils.clamp((e.beta - 45) / 35, -1, 1);
    this.tiltOffset.set(nx * 0.65, -ny * 0.45);
  };

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('resize', this.onResize);
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
    this.reducedMotionQuery?.addEventListener('change', this.onReducedMotionChange);
  }

  private updatePointerCoords(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const nx = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ny = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;

    this.env.pointerNdc.set(nx, ny);
    this.parallaxTarget.set(nx, ny);

    this.raycaster.setFromCamera(this.env.pointerNdc, this.camera);
    if (this.raycaster.ray.intersectPlane(this.interactionPlane, this.tmpIntersect)) {
      this.env.prevPointerWorld.copy(this.env.pointerWorld);
      this.env.pointerWorld.copy(this.tmpIntersect);
      const dt = Math.max(0.008, this.env.delta || 0.016);
      this.env.pointerVelocity
        .subVectors(this.env.pointerWorld, this.env.prevPointerWorld)
        .divideScalar(dt)
        .clampLength(0, 14);
      this.env.pointerActive = true;
    }
  }

  private onPointerDown = (e: PointerEvent): void => {
    this.pointerDownPos.set(e.clientX, e.clientY);
    this.updatePointerCoords(e.clientX, e.clientY);

    this.raycaster.setFromCamera(this.env.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.typography404.colliders, false);

    if (hits.length > 0) {
      const hit = hits[0];
      this.isDragging404 = true;
      this.callbacks.onDragStateChange?.(true);
      this.renderer.domElement.style.cursor = 'grabbing';
      // Align drag plane to the hit numeral depth
      const camDir = new THREE.Vector3();
      this.camera.getWorldDirection(camDir);
      this.dragPlane.setFromNormalAndCoplanarPoint(camDir.negate(), hit.point);
      this.typography404.startDrag(hit.object as THREE.Mesh, hit.point);
      this.particles.spawnBubblesAt(hit.point.x, hit.point.y, hit.point.z, 8);
      this.env.addDisturbance(hit.point.x, hit.point.y, hit.point.z, 0.8, 4.5, 3.0);
      this.audio.playBubblePlop(1.1);
      this.callbacks.onInteractHintDismiss?.();
      return;
    }

    // Clicked water / seabed / reef: spawn localized disturbance + bubbles
    this.env.addDisturbance(
      this.env.pointerWorld.x,
      this.env.pointerWorld.y,
      this.env.pointerWorld.z,
      1.15,
      4.8,
      3.5,
    );
    this.particles.spawnBubblesAt(
      this.env.pointerWorld.x,
      this.env.pointerWorld.y,
      this.env.pointerWorld.z,
      10,
    );
    this.audio.playBubblePlop(0.95 + Math.random() * 0.25);
    this.callbacks.onInteractHintDismiss?.();
  };

  private onPointerMove = (e: PointerEvent): void => {
    const prevX = this.env.pointerNdc.x;
    this.updatePointerCoords(e.clientX, e.clientY);

    // Detect vigorous cursor shaking to stir the water naturally on desktop
    const dx = this.env.pointerNdc.x - prevX;
    if (Math.abs(dx) > 0.045) {
      const dir = Math.sign(dx);
      const now = performance.now();
      if (this.prevPointerDir !== 0 && dir !== this.prevPointerDir && now - this.lastShakeFlipTime < 280) {
        this.shakeFlipCount++;
        if (this.shakeFlipCount >= 4) {
          this.shakeFlipCount = 0;
          this.stirWater(1.25);
        }
      } else if (now - this.lastShakeFlipTime > 360) {
        this.shakeFlipCount = 0;
      }
      this.prevPointerDir = dir;
      this.lastShakeFlipTime = now;
    }

    if (this.isDragging404) {
      this.raycaster.setFromCamera(this.env.pointerNdc, this.camera);
      if (this.raycaster.ray.intersectPlane(this.dragPlane, this.tmpIntersect)) {
        this.typography404.moveDrag(this.tmpIntersect, this.env);
      }
      return;
    }

    // Throttled hover raycast for grab cursor on 404 numerals
    const now = performance.now();
    if (now - this.lastHoverCheck > 60) {
      this.lastHoverCheck = now;
      this.raycaster.setFromCamera(this.env.pointerNdc, this.camera);
      const hits = this.raycaster.intersectObjects(this.typography404.colliders, false);
      const hovering = hits.length > 0;
      if (hovering !== this.isHovered404) {
        this.isHovered404 = hovering;
        this.renderer.domElement.style.cursor = hovering ? 'grab' : 'default';
      }
    }
  };

  private onPointerUp = (): void => {
    if (this.isDragging404) {
      this.isDragging404 = false;
      this.callbacks.onDragStateChange?.(false);
      this.typography404.endDrag();
      this.renderer.domElement.style.cursor = this.isHovered404 ? 'grab' : 'default';
    }
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const width = this.container.clientWidth || window.innerWidth;
    const height = this.container.clientHeight || window.innerHeight;
    const aspect = width / Math.max(1, height);

    this.camera.aspect = aspect;
    // Widen FOV gracefully on narrow portrait viewports so the full 404 remains visible
    this.camera.fov = aspect < 0.75 ? 60 : aspect < 1.05 ? 52 : 44;
    this.camera.updateProjectionMatrix();

    this.quality = resolveQualityProfile(width, this.quality.isSoftwareGl);
    this.renderer.setPixelRatio(this.quality.pixelRatio);
    this.renderer.setSize(width, height);
    this.activePreset = createCameraPreset(this.currentView, aspect);
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.paused = true;
      cancelAnimationFrame(this.frameId);
      clearTimeout(this.frameId);
    } else {
      this.paused = false;
      this.lastTimestamp = performance.now();
      this.startLoop();
    }
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
    this.paused = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    this.callbacks.onContextLost?.();
  };

  private onContextRestored = (): void => {
    this.paused = false;
    this.lastTimestamp = performance.now();
    this.callbacks.onContextRestored?.();
    this.startLoop();
  };

  private onReducedMotionChange = (e: MediaQueryListEvent): void => {
    this.env.setReducedMotion(e.matches);
  };

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed || this.paused) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private startLoop(): void {
    if (this.disposed || this.paused) return;
    this.onResize();
    if (this.quality.isSoftwareGl) {
      this.tick();
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = (): void => {
    if (this.disposed || this.paused) return;

    const now = performance.now();
    const rawDelta = Math.min(0.05, Math.max(0.001, (now - this.lastTimestamp) / 1000));
    this.lastTimestamp = now;

    // 1. Advance shared environmental simulation
    this.env.update(rawDelta);
    updateCausticUniforms(this.causticUniforms, this.env);
    this.audio.updateTurbulence(this.env.turbulence);

    // 2. Update all underwater subsystems coherently
    this.lighting.update(this.env);
    this.waterSurface.update(this.env);
    this.atmosphere.update(this.env);
    this.typography404.update(this.env);
    this.plants.update(this.env);
    this.fish.update(this.env);
    this.particles.update(this.env);

    // 3. Smooth damped cinematic camera + subtle environmental sway + mouse parallax
    const parallaxScale = this.env.reducedMotion ? 0.25 : 1.0;
    this.parallaxCurrent.x = THREE.MathUtils.damp(
      this.parallaxCurrent.x,
      this.parallaxTarget.x + this.tiltOffset.x,
      3.4,
      rawDelta,
    );
    this.parallaxCurrent.y = THREE.MathUtils.damp(
      this.parallaxCurrent.y,
      this.parallaxTarget.y + this.tiltOffset.y,
      3.4,
      rawDelta,
    );

    const swayX = Math.sin(this.env.time * 0.34) * 0.12 * parallaxScale;
    const swayY = Math.cos(this.env.time * 0.27) * 0.08 * parallaxScale;
    const shakeJoltX = Math.sin(this.env.time * 5.2) * this.env.shakeEnergy * 0.06 * parallaxScale;
    const shakeJoltY = Math.cos(this.env.time * 4.4) * this.env.shakeEnergy * 0.04 * parallaxScale;

    const targetCamX =
      this.activePreset.position.x + this.parallaxCurrent.x * 0.92 * parallaxScale + swayX + shakeJoltX;
    const targetCamY =
      this.activePreset.position.y + this.parallaxCurrent.y * 0.48 * parallaxScale + swayY + shakeJoltY;
    const targetCamZ = this.activePreset.position.z;

    this.camPos.x = THREE.MathUtils.damp(this.camPos.x, targetCamX, 4.2, rawDelta);
    this.camPos.y = THREE.MathUtils.damp(this.camPos.y, targetCamY, 4.2, rawDelta);
    this.camPos.z = THREE.MathUtils.damp(this.camPos.z, targetCamZ, 3.6, rawDelta);

    this.camLookAt.x = THREE.MathUtils.damp(
      this.camLookAt.x,
      this.activePreset.target.x + this.parallaxCurrent.x * 0.22 * parallaxScale,
      4.2,
      rawDelta,
    );
    this.camLookAt.y = THREE.MathUtils.damp(
      this.camLookAt.y,
      this.activePreset.target.y + this.parallaxCurrent.y * 0.14 * parallaxScale,
      4.2,
      rawDelta,
    );
    this.camLookAt.z = THREE.MathUtils.damp(this.camLookAt.z, this.activePreset.target.z, 3.6, rawDelta);

    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLookAt);

    // 4. Render frame
    this.renderer.render(this.scene, this.camera);

    if (this.quality.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);
    this.reducedMotionQuery?.removeEventListener('change', this.onReducedMotionChange);
    if (this.motionEnabled) {
      window.removeEventListener('devicemotion', this.onDeviceMotion);
      window.removeEventListener('deviceorientation', this.onDeviceOrientation);
    }

    this.audio.dispose();
    this.atmosphere.dispose();
    this.waterSurface.dispose();
    this.terrain.dispose();
    this.typography404.dispose();
    this.plants.dispose();
    this.fish.dispose();
    this.particles.dispose();
    this.lighting.dispose();
    this.textures.dispose();
    this.renderer.dispose();

    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
