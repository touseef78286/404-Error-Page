import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EnvironmentState } from './environmentState';

export interface LightingSystem {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  bounceLight: THREE.DirectionalLight;
  envTexture: THREE.Texture;
  update: (env: EnvironmentState) => void;
  dispose: () => void;
}

export function createUnderwaterLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  enableShadows: boolean,
  shadowMapSize: number,
): LightingSystem {
  // Procedural PMREM environment map for crisp metallic/mineral/water reflections
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRenderTarget = pmremGenerator.fromScene(roomEnv, 0.04);
  const envTexture = envRenderTarget.texture;
  scene.environment = envTexture;
  scene.environmentIntensity = 0.55;
  roomEnv.dispose();
  pmremGenerator.dispose();

  // Horizon-matched underwater exponential depth fog
  scene.background = new THREE.Color('#052636');
  scene.fog = new THREE.FogExp2('#052636', 0.036);

  // 1. Key Light: Sun penetrating from above surface (warm aqua-ivory tint)
  const sunLight = new THREE.DirectionalLight('#bfeef7', 2.4);
  sunLight.position.set(3.5, 14.0, 5.5);
  sunLight.castShadow = enableShadows;
  if (enableShadows) {
    sunLight.shadow.mapSize.set(shadowMapSize, shadowMapSize);
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 32;
    const d = 11.5;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.025;
  }
  scene.add(sunLight);

  // 2. Fill Light: Cool ocean sky / deep seabed hemisphere scattering
  const hemiLight = new THREE.HemisphereLight('#5dc9db', '#041e29', 1.15);
  scene.add(hemiLight);

  // 3. Rim / Seabed Bounce Light: subtle upward sand reflection onto undersides of 404 & fish
  const bounceLight = new THREE.DirectionalLight('#3b8a99', 0.55);
  bounceLight.position.set(-4.0, -5.0, 4.0);
  scene.add(bounceLight);

  const update = (env: EnvironmentState) => {
    const t = env.time;
    // Subtle sunbeam drift matching surface wave refraction
    sunLight.position.x = 3.5 + Math.sin(t * 0.48) * 0.85;
    sunLight.position.z = 5.5 + Math.cos(t * 0.37) * 0.65;
    sunLight.intensity = 2.35 + Math.sin(t * 1.7) * 0.14 * env.waveIntensity;
  };

  const dispose = () => {
    envRenderTarget.dispose();
    sunLight.dispose();
    hemiLight.dispose();
    bounceLight.dispose();
  };

  return { sunLight, hemiLight, bounceLight, envTexture, update, dispose };
}
