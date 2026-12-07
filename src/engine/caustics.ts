import * as THREE from 'three';
import { EnvironmentState, MAX_DISTURBANCES } from './environmentState';

export interface CausticUniforms {
  uTime: { value: number };
  uCurrent: { value: THREE.Vector2 };
  uWaveIntensity: { value: number };
  uDistPos: { value: THREE.Vector4[] };
  uDistMeta: { value: THREE.Vector4[] };
}

export function createCausticUniforms(env: EnvironmentState): CausticUniforms {
  return {
    uTime: { value: 0 },
    uCurrent: { value: new THREE.Vector2(env.current.x, env.current.z) },
    uWaveIntensity: { value: env.waveIntensity },
    uDistPos: { value: env.shaderDisturbancePos },
    uDistMeta: { value: env.shaderDisturbanceMeta },
  };
}

export function updateCausticUniforms(uniforms: CausticUniforms, env: EnvironmentState): void {
  uniforms.uTime.value = env.time;
  uniforms.uCurrent.value.set(env.current.x, env.current.z);
  uniforms.uWaveIntensity.value = env.waveIntensity;
}

const CAUSTIC_GLSL = /* glsl */ `
uniform float uTime;
uniform vec2 uCurrent;
uniform float uWaveIntensity;
uniform vec4 uDistPos[${MAX_DISTURBANCES}];
uniform vec4 uDistMeta[${MAX_DISTURBANCES}];

float causticCell(vec2 p, float t) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float minDist = 1.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 neighbor = vec2(float(x), float(y));
      vec2 pt = fract(sin(vec2(dot(i + neighbor, vec2(127.1, 311.7)), dot(i + neighbor, vec2(269.5, 183.3)))) * 43758.5453);
      pt = 0.5 + 0.45 * sin(t * 1.15 + 6.2831 * pt);
      vec2 diff = neighbor + pt - f;
      minDist = min(minDist, length(diff));
    }
  }
  return minDist;
}

float computeCaustics(vec3 worldPos, vec3 worldNormal) {
  // Project along slightly angled sunlight direction
  vec2 uv = worldPos.xz * 0.24 - worldPos.y * 0.08 - uCurrent * uTime * 0.14;

  // Ripple distortion from localized water disturbances
  vec2 warp = vec2(0.0);
  for (int i = 0; i < ${MAX_DISTURBANCES}; i++) {
    if (uDistMeta[i].w > 0.5) {
      float age = uDistMeta[i].x;
      float speed = uDistMeta[i].y;
      float env = uDistPos[i].w;
      vec2 dVec = worldPos.xz - uDistPos[i].xz;
      float d = length(dVec);
      float front = age * speed;
      float ring = exp(-pow((d - front) * 0.9, 2.0));
      float wave = sin((d - front) * 4.5);
      warp += normalize(dVec + vec2(0.0001)) * ring * wave * env * 0.28;
    }
  }

  float c1 = causticCell(uv + warp, uTime * 0.85);
  float c2 = causticCell(uv * 1.37 - warp * 0.7 + vec2(3.1, 1.7), -uTime * 0.65);

  float web = pow(clamp(1.0 - min(c1, c2), 0.0, 1.0), 3.4);
  float shimmer = pow(clamp(c1 * c2 * 2.2, 0.0, 1.0), 2.2);

  // Upward-facing surfaces catch stronger sunlight caustics
  float upMask = smoothstep(-0.15, 0.75, worldNormal.y);
  // Depth attenuation from surface (y ~ 6.0) down to seabed (y ~ -3.5)
  float depthAtten = smoothstep(-6.5, 4.5, worldPos.y);

  return (web * 0.85 + shimmer * 0.25) * upMask * depthAtten * (0.75 + 0.25 * uWaveIntensity);
}
`;

/**
 * Injects synchronized underwater caustics and subtle depth-based blue-teal patina
 * into any MeshStandardMaterial or MeshPhysicalMaterial via onBeforeCompile.
 */
export function applyUnderwaterCaustics(
  material: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial,
  uniforms: CausticUniforms,
  options: { intensity?: number; mossPatina?: number; cacheKey: string },
): void {
  const intensity = options.intensity ?? 0.55;
  const mossPatina = options.mossPatina ?? 0.0;

  material.customProgramCacheKey = () => options.cacheKey;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uCurrent = uniforms.uCurrent;
    shader.uniforms.uWaveIntensity = uniforms.uWaveIntensity;
    shader.uniforms.uDistPos = uniforms.uDistPos;
    shader.uniforms.uDistMeta = uniforms.uDistMeta;

    shader.vertexShader =
      `varying vec3 vCausticWorldPos;\nvarying vec3 vCausticWorldNormal;\n` +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 cWorldPos = modelMatrix * vec4(transformed, 1.0);
        vCausticWorldPos = cWorldPos.xyz;
        vCausticWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader =
      `varying vec3 vCausticWorldPos;\nvarying vec3 vCausticWorldNormal;\n${CAUSTIC_GLSL}\n` +
      shader.fragmentShader;

    if (mossPatina > 0) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float seabedProximity = smoothstep(-0.6, -2.7, vCausticWorldPos.y);
        float topMineral = smoothstep(0.1, 0.9, vCausticWorldNormal.y);
        vec3 algaeTint = vec3(0.14, 0.30, 0.24);
        diffuseColor.rgb = mix(diffuseColor.rgb, algaeTint, clamp(seabedProximity * ${mossPatina.toFixed(2)} + topMineral * 0.14, 0.0, 0.65));`,
      );
    }

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      float causticVal = computeCaustics(vCausticWorldPos, normalize(vCausticWorldNormal));
      totalEmissiveRadiance += vec3(0.28, 0.72, 0.80) * causticVal * ${intensity.toFixed(2)};`,
    );
  };
}
