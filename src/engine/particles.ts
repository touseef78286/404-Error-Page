import * as THREE from 'three';
import { EnvironmentState, MAX_DISTURBANCES } from './environmentState';
import { ProceduralTextureSet } from './textures';

export interface ParticleSystems {
  group: THREE.Group;
  spawnBubblesAt: (x: number, y: number, z: number, count: number) => void;
  update: (env: EnvironmentState) => void;
  dispose: () => void;
}

const _tmpVel = new THREE.Vector3();

export function createParticleSystems(
  textures: ProceduralTextureSet,
  snowCount: number,
  bubbleCount: number,
  pixelRatio: number,
): ParticleSystems {
  const group = new THREE.Group();

  // =========================================================================
  // 1. Suspended Marine Snow & Organic Sediment (3D space, fluid-advected)
  // =========================================================================
  const snowBounds = { x: 24, y: 11, z: 16 };
  const snowPos = new Float32Array(snowCount * 3);
  const snowSizes = new Float32Array(snowCount);
  const snowPhases = new Float32Array(snowCount);
  const snowAlphas = new Float32Array(snowCount);

  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = (Math.random() - 0.5) * snowBounds.x;
    snowPos[i * 3 + 1] = -3.2 + Math.random() * 9.2;
    snowPos[i * 3 + 2] = -9.5 + Math.random() * snowBounds.z;
    snowSizes[i] = 0.09 + Math.random() * 0.22;
    snowPhases[i] = Math.random() * Math.PI * 2;
    snowAlphas[i] = 0.25 + Math.random() * 0.55;
  }

  const snowGeo = new THREE.BufferGeometry();
  const snowPosAttr = new THREE.BufferAttribute(snowPos, 3);
  snowPosAttr.setUsage(THREE.DynamicDrawUsage);
  snowGeo.setAttribute('position', snowPosAttr);
  snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
  snowGeo.setAttribute('aAlpha', new THREE.BufferAttribute(snowAlphas, 1));

  const snowMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uMap: { value: textures.particleSprite },
      uPixelRatio: { value: pixelRatio },
      uTime: { value: 0 },
      uColorNear: { value: new THREE.Color('#c8f2fa') },
      uColorDeep: { value: new THREE.Color('#2f8599') },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      uniform float uPixelRatio;
      varying float vAlpha;
      varying float vDepth;
      varying float vHeight;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.0, -mvPosition.z);
        gl_PointSize = aSize * 210.0 * uPixelRatio / dist;
        vAlpha = aAlpha * smoothstep(22.0, 4.0, dist);
        vDepth = smoothstep(2.0, 18.0, dist);
        vHeight = smoothstep(-3.4, 5.5, position.y);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform vec3 uColorNear;
      uniform vec3 uColorDeep;
      varying float vAlpha;
      varying float vDepth;
      varying float vHeight;

      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        if (tex.a < 0.02) discard;
        vec3 col = mix(uColorNear, uColorDeep, vDepth * 0.72);
        col *= (0.65 + 0.45 * vHeight);
        gl_FragColor = vec4(col, tex.a * vAlpha * 0.78);
      }
    `,
  });

  const snowPoints = new THREE.Points(snowGeo, snowMat);
  snowPoints.frustumCulled = false;
  snowPoints.renderOrder = 2;
  group.add(snowPoints);

  // =========================================================================
  // 2. Buoyant Rising Air Bubbles (with interactive click/drag burst pool)
  // =========================================================================
  const bubblePos = new Float32Array(bubbleCount * 3);
  const bubbleSizes = new Float32Array(bubbleCount);
  const bubbleAlphas = new Float32Array(bubbleCount);
  const bubbleRiseSpeed = new Float32Array(bubbleCount);
  const bubblePhases = new Float32Array(bubbleCount);

  const resetAmbientBubble = (i: number, randomHeight: boolean) => {
    // Cluster gently around rock vents and basin floor
    const ventX = (i % 4 === 0 ? -4.2 : i % 4 === 1 ? 4.4 : (Math.random() - 0.5) * 14);
    const ventZ = (i % 4 < 2 ? -3.0 : -1.5 + (Math.random() - 0.5) * 8);
    bubblePos[i * 3] = ventX + (Math.random() - 0.5) * 2.2;
    bubblePos[i * 3 + 1] = randomHeight ? -3.2 + Math.random() * 9.0 : -3.2 - Math.random() * 0.6;
    bubblePos[i * 3 + 2] = ventZ + (Math.random() - 0.5) * 1.8;
    bubbleSizes[i] = 0.08 + Math.random() * 0.16;
    bubbleAlphas[i] = 0.55 + Math.random() * 0.4;
    bubbleRiseSpeed[i] = 0.75 + Math.random() * 0.95;
    bubblePhases[i] = Math.random() * Math.PI * 2;
  };

  for (let i = 0; i < bubbleCount; i++) {
    resetAmbientBubble(i, true);
  }

  const bubbleGeo = new THREE.BufferGeometry();
  const bubblePosAttr = new THREE.BufferAttribute(bubblePos, 3);
  bubblePosAttr.setUsage(THREE.DynamicDrawUsage);
  const bubbleSizeAttr = new THREE.BufferAttribute(bubbleSizes, 1);
  bubbleSizeAttr.setUsage(THREE.DynamicDrawUsage);
  const bubbleAlphaAttr = new THREE.BufferAttribute(bubbleAlphas, 1);
  bubbleAlphaAttr.setUsage(THREE.DynamicDrawUsage);

  bubbleGeo.setAttribute('position', bubblePosAttr);
  bubbleGeo.setAttribute('aSize', bubbleSizeAttr);
  bubbleGeo.setAttribute('aAlpha', bubbleAlphaAttr);

  const bubbleMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    uniforms: {
      uMap: { value: textures.bubbleSprite },
      uPixelRatio: { value: pixelRatio },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      uniform float uPixelRatio;
      varying float vAlpha;

      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        float dist = max(1.0, -mvPosition.z);
        gl_PointSize = aSize * 240.0 * uPixelRatio / dist;
        vAlpha = aAlpha * smoothstep(22.0, 3.0, dist);
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      varying float vAlpha;

      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        if (tex.a < 0.02) discard;
        gl_FragColor = vec4(tex.rgb, tex.a * vAlpha);
      }
    `,
  });

  const bubblePoints = new THREE.Points(bubbleGeo, bubbleMat);
  bubblePoints.frustumCulled = false;
  bubblePoints.renderOrder = 4;
  group.add(bubblePoints);

  let nextBurstIdx = 0;
  const spawnBubblesAt = (x: number, y: number, z: number, count: number) => {
    for (let k = 0; k < count; k++) {
      const i = nextBurstIdx;
      nextBurstIdx = (nextBurstIdx + 1) % bubbleCount;
      bubblePos[i * 3] = x + (Math.random() - 0.5) * 0.75;
      bubblePos[i * 3 + 1] = y + (Math.random() - 0.5) * 0.55;
      bubblePos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.75;
      bubbleSizes[i] = 0.09 + Math.random() * 0.19;
      bubbleAlphas[i] = 0.75 + Math.random() * 0.25;
      bubbleRiseSpeed[i] = 1.2 + Math.random() * 1.1;
    }
    bubblePosAttr.needsUpdate = true;
    bubbleSizeAttr.needsUpdate = true;
    bubbleAlphaAttr.needsUpdate = true;
  };

  const update = (env: EnvironmentState) => {
    const dt = Math.min(env.delta, 0.04);
    if (dt <= 0) return;

    const t = env.time;
    snowMat.uniforms.uTime.value = t;

    // 1. Advect suspended marine snow through the shared fluid velocity field
    const halfX = snowBounds.x * 0.5;
    for (let i = 0; i < snowCount; i++) {
      const idx = i * 3;
      let px = snowPos[idx];
      let py = snowPos[idx + 1];
      let pz = snowPos[idx + 2];

      env.sampleFluidVelocity(px, py, pz, _tmpVel);

      // Add subtle individual buoyancy/settling micro-drift
      const ph = snowPhases[i];
      px += (_tmpVel.x * 0.55 + Math.sin(t * 0.6 + ph) * 0.08) * dt;
      py += (_tmpVel.y * 0.55 - 0.035 + Math.cos(t * 0.48 + ph) * 0.05) * dt;
      pz += (_tmpVel.z * 0.55 + Math.sin(t * 0.52 + ph * 1.3) * 0.06) * dt;

      // Wrap seamlessly within aquarium volume
      if (px > halfX) px -= snowBounds.x;
      else if (px < -halfX) px += snowBounds.x;

      if (py < -3.3) py = 5.9;
      else if (py > 6.0) py = -3.2;

      if (pz > 6.5) pz -= snowBounds.z;
      else if (pz < -9.5) pz += snowBounds.z;

      snowPos[idx] = px;
      snowPos[idx + 1] = py;
      snowPos[idx + 2] = pz;
    }
    snowPosAttr.needsUpdate = true;

    // 2. Advect buoyant rising bubbles
    for (let i = 0; i < bubbleCount; i++) {
      const idx = i * 3;
      let bx = bubblePos[idx];
      let by = bubblePos[idx + 1];
      let bz = bubblePos[idx + 2];

      env.sampleFluidVelocity(bx, by, bz, _tmpVel);
      const ph = bubblePhases[i];
      const wobbleX = Math.sin(t * 3.4 + ph + by * 1.2) * 0.24;
      const wobbleZ = Math.cos(t * 2.9 + ph + by * 1.1) * 0.18;

      bx += (_tmpVel.x * 0.45 + wobbleX) * dt;
      by += (bubbleRiseSpeed[i] + _tmpVel.y * 0.35 + env.shakeEnergy * 0.45) * dt;
      bz += (_tmpVel.z * 0.45 + wobbleZ) * dt;

      // Pop at water surface (y ~ 6.1)
      if (by > 6.05) {
        resetAmbientBubble(i, false);
      } else {
        bubblePos[idx] = bx;
        bubblePos[idx + 1] = by;
        bubblePos[idx + 2] = bz;
      }

      // Check active disturbances to give nearby bubbles a gentle pop boost
      for (let dIdx = 0; dIdx < MAX_DISTURBANCES; dIdx++) {
        const d = env.disturbances[dIdx];
        if (!d.active || d.age > 0.25) continue;
        const dx = bx - d.position.x;
        const dy = by - d.position.y;
        const dz = bz - d.position.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq < 4.0 && distSq > 0.001) {
          const push = 1.6 * dt;
          bubblePos[idx] += dx * push;
          bubblePos[idx + 2] += dz * push;
        }
      }
    }
    bubblePosAttr.needsUpdate = true;
  };

  const dispose = () => {
    snowGeo.dispose();
    snowMat.dispose();
    bubbleGeo.dispose();
    bubbleMat.dispose();
  };

  return { group, spawnBubblesAt, update, dispose };
}
