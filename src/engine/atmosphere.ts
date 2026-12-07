import * as THREE from 'three';
import { EnvironmentState } from './environmentState';

export interface AtmosphereSystem {
  group: THREE.Group;
  update: (env: EnvironmentState) => void;
  dispose: () => void;
}

interface GodRayData {
  mesh: THREE.Mesh;
  baseX: number;
  baseZ: number;
  phase: number;
  speed: number;
  baseOpacity: number;
}

export function createAtmosphere(rayTexture: THREE.Texture, rayCount: number): AtmosphereSystem {
  const group = new THREE.Group();

  // 1. Deep ocean enclosing gradient dome (seamless depth scattering skybox)
  const domeGeo = new THREE.SphereGeometry(58, 32, 24);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      uZenithColor: { value: new THREE.Color('#0c4f63') },
      uHorizonColor: { value: new THREE.Color('#052636') },
      uAbyssColor: { value: new THREE.Color('#02131d') },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenithColor;
      uniform vec3 uHorizonColor;
      uniform vec3 uAbyssColor;
      varying vec3 vDir;

      void main() {
        float h = vDir.y;
        vec3 col = mix(uHorizonColor, uZenithColor, smoothstep(0.0, 0.72, h));
        col = mix(col, uAbyssColor, smoothstep(0.0, -0.55, h));
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const dome = new THREE.Mesh(domeGeo, domeMat);
  group.add(dome);

  // 2. Volumetric Sunlight Shafts (God-Rays penetrating from the surface)
  const rayGeo = new THREE.PlaneGeometry(3.4, 15.5, 1, 1);
  // Shift pivot to top of beam near water surface
  rayGeo.translate(0, -7.75, 0);

  const rays: GodRayData[] = [];
  const rayMats: THREE.MeshBasicMaterial[] = [];

  for (let i = 0; i < rayCount; i++) {
    const t = i / Math.max(1, rayCount - 1);
    const x = THREE.MathUtils.lerp(-11, 11, t) + (Math.sin(i * 3.7) * 1.1);
    const z = -2.5 - Math.abs(Math.cos(i * 2.3)) * 7.5;
    const widthScale = 0.75 + (i % 3) * 0.45;
    const baseOpacity = 0.13 + (i % 2) * 0.06;

    const mat = new THREE.MeshBasicMaterial({
      map: rayTexture,
      color: new THREE.Color('#92e5f2'),
      transparent: true,
      opacity: baseOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });
    rayMats.push(mat);

    const mesh = new THREE.Mesh(rayGeo, mat);
    mesh.position.set(x, 6.4, z);
    mesh.scale.set(widthScale, 1.0, 1.0);
    mesh.rotation.z = -0.14 + Math.sin(i * 1.9) * 0.06;
    mesh.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.18;
    mesh.renderOrder = 3;

    group.add(mesh);
    rays.push({
      mesh,
      baseX: x,
      baseZ: z,
      phase: i * 1.37,
      speed: 0.45 + (i % 4) * 0.14,
      baseOpacity,
    });
  }

  const update = (env: EnvironmentState) => {
    const t = env.time;
    const currentTilt = env.current.x * 0.06;
    for (let i = 0; i < rays.length; i++) {
      const r = rays[i];
      const sway = Math.sin(t * r.speed + r.phase) * 0.045;
      r.mesh.rotation.z = -0.14 + sway + currentTilt;
      r.mesh.position.x = r.baseX + Math.sin(t * 0.35 + r.phase) * 0.4;

      // Shimmer opacity with overhead wave intensity & disturbance
      const shimmer =
        0.78 +
        0.22 * Math.sin(t * 1.45 + r.phase * 2.1) +
        0.15 * Math.cos(t * 2.3 + r.phase);
      const mat = r.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = r.baseOpacity * shimmer * THREE.MathUtils.clamp(env.waveIntensity, 0.85, 1.45);
    }
  };

  const dispose = () => {
    domeGeo.dispose();
    domeMat.dispose();
    rayGeo.dispose();
    rayMats.forEach((m) => m.dispose());
  };

  return { group, update, dispose };
}
