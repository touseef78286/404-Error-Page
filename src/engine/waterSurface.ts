import * as THREE from 'three';
import { EnvironmentState, MAX_DISTURBANCES } from './environmentState';

export interface WaterSurfaceSystem {
  mesh: THREE.Mesh;
  surfaceY: number;
  update: (env: EnvironmentState) => void;
  dispose: () => void;
}

export function createWaterSurface(segments: number): WaterSurfaceSystem {
  const surfaceY = 6.2;
  const geometry = new THREE.PlaneGeometry(80, 70, segments, segments);
  geometry.rotateX(Math.PI / 2);

  const uniforms = {
    uTime: { value: 0 },
    uCurrent: { value: new THREE.Vector2(0.4, 0.1) },
    uWaveIntensity: { value: 1.0 },
    uTurbulence: { value: 0.28 },
    uDistPos: { value: Array.from({ length: MAX_DISTURBANCES }, () => new THREE.Vector4()) },
    uDistMeta: { value: Array.from({ length: MAX_DISTURBANCES }, () => new THREE.Vector4()) },
    uDeepColor: { value: new THREE.Color('#042434') },
    uMidColor: { value: new THREE.Color('#0f596e') },
    uSkyColor: { value: new THREE.Color('#8ee0ec') },
    uSunColor: { value: new THREE.Color('#e6fbff') },
    uFogColor: { value: new THREE.Color('#052636') },
    uFogDensity: { value: 0.036 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.DoubleSide,
    transparent: true,
    depthWrite: true,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uCurrent;
      uniform float uWaveIntensity;
      uniform float uTurbulence;
      uniform vec4 uDistPos[${MAX_DISTURBANCES}];
      uniform vec4 uDistMeta[${MAX_DISTURBANCES}];

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vWaveHeight;
      varying float vViewDepth;

      float waveHeightAt(vec2 p, float t) {
        vec2 drift = uCurrent * t * 0.55;
        vec2 q = p - drift;

        float h = 0.0;
        h += sin(q.x * 0.34 + q.y * 0.19 + t * 1.15) * 0.24;
        h += sin(q.x * -0.22 + q.y * 0.41 + t * 1.48) * 0.17;
        h += cos(q.x * 0.67 + q.y * 0.53 - t * 1.92) * 0.09;
        h += sin(q.x * 1.25 - q.y * 0.95 + t * 2.55) * 0.045 * (0.6 + uTurbulence);
        h *= uWaveIntensity;

        // Localized propagating ripple rings from clicks / cursor wake / shake
        for (int i = 0; i < ${MAX_DISTURBANCES}; i++) {
          if (uDistMeta[i].w > 0.5) {
            float age = uDistMeta[i].x;
            float speed = uDistMeta[i].y;
            float env = uDistPos[i].w;
            float dist = length(p - uDistPos[i].xz);
            float front = age * speed;
            float ring = exp(-pow((dist - front) * 0.68, 2.0));
            h += sin((dist - front) * 3.6) * ring * env * 0.42;
          }
        }
        return h;
      }

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        float h = waveHeightAt(worldPos.xz, uTime);
        worldPos.y += h;

        // Finite difference normal for crisp underwater light refraction & reflection
        float eps = 0.22;
        float hx = waveHeightAt(worldPos.xz + vec2(eps, 0.0), uTime);
        float hz = waveHeightAt(worldPos.xz + vec2(0.0, eps), uTime);
        vec3 n = normalize(vec3(h - hx, eps, h - hz));
        // Flip normal downward since camera views the surface from underneath
        vWorldNormal = -n;
        vWorldPos = worldPos.xyz;
        vWaveHeight = h;

        vec4 mvPos = viewMatrix * worldPos;
        vViewDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec2 uCurrent;
      uniform vec3 uDeepColor;
      uniform vec3 uMidColor;
      uniform vec3 uSkyColor;
      uniform vec3 uSunColor;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vWaveHeight;
      varying float vViewDepth;

      // Subtle micro-ripple normal detail
      float microNoise(vec2 p) {
        return sin(p.x * 3.1 + uTime * 2.1) * cos(p.y * 2.8 - uTime * 1.7) * 0.5 +
               sin(p.x * 5.7 - p.y * 4.3 + uTime * 2.9) * 0.25;
      }

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec2 microP = vWorldPos.xz - uCurrent * uTime * 0.4;
        N.x += microNoise(microP) * 0.085;
        N.z += microNoise(microP.yx + 4.2) * 0.085;
        N = normalize(N);

        vec3 V = normalize(cameraPosition - vWorldPos);
        // Snell's window: looking steeply upward sees refracted sky; shallow angles experience total internal reflection
        float cosTheta = clamp(dot(V, -N), 0.0, 1.0);
        float snellWindow = smoothstep(0.26, 0.72, cosTheta);

        // Sun zenith direction
        vec3 sunDir = normalize(vec3(0.18, 0.96, -0.15));
        vec3 R = reflect(-V, N);
        float sunSpec = pow(max(dot(R, -sunDir), 0.0), 42.0);
        float sunCore = pow(max(dot(V, sunDir + N * 0.25), 0.0), 14.0);

        // Total internal reflection reflects deep abyssal teal & wave crests
        vec3 tirColor = mix(uDeepColor, uMidColor, smoothstep(-0.25, 0.35, vWaveHeight) * 0.85);
        vec3 skyRefract = mix(uMidColor * 1.25, uSkyColor, snellWindow);

        vec3 col = mix(tirColor, skyRefract, snellWindow * 0.88);
        col += uSunColor * (sunCore * 0.45 + sunSpec * 0.55);

        // Distance exponential fog matching scene.fog
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vViewDepth * vViewDepth);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        gl_FragColor = vec4(col, 0.94);
      }
    `,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(0, surfaceY, -4);
  mesh.renderOrder = 1;

  const update = (env: EnvironmentState) => {
    uniforms.uTime.value = env.time;
    uniforms.uCurrent.value.set(env.current.x, env.current.z);
    uniforms.uWaveIntensity.value = env.waveIntensity;
    uniforms.uTurbulence.value = env.turbulence;
    for (let i = 0; i < MAX_DISTURBANCES; i++) {
      uniforms.uDistPos.value[i].copy(env.shaderDisturbancePos[i]);
      uniforms.uDistMeta.value[i].copy(env.shaderDisturbanceMeta[i]);
    }
  };

  const dispose = () => {
    geometry.dispose();
    material.dispose();
  };

  return { mesh, surfaceY, update, dispose };
}
