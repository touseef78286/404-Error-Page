import * as THREE from 'three';
import { EnvironmentState, MAX_DISTURBANCES } from './environmentState';
import { seabedHeightAt } from './terrain';

export interface AquaticPlantsSystem {
  group: THREE.Group;
  update: (env: EnvironmentState) => void;
  dispose: () => void;
}

export function createAquaticPlants(
  clusterCount: number,
  bladesPerCluster: number,
): AquaticPlantsSystem {
  const group = new THREE.Group();

  // Tapered organic kelp/eelgrass ribbon blade anchored at bottom-center (y = 0)
  const heightSegs = 10;
  const bladeGeo = new THREE.PlaneGeometry(0.24, 1.0, 1, heightSegs);
  bladeGeo.translate(0, 0.5, 0);

  const pos = bladeGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // Natural leaf taper toward tip + slight organic S-curve camber
    const taper = Math.sin(Math.min(1, y * 1.04) * Math.PI * 0.72 + 0.25);
    const tipPinch = 1.0 - Math.pow(y, 2.2) * 0.88;
    const widthScale = Math.max(0.06, taper * tipPinch);
    const zCurve = Math.sin(y * Math.PI) * 0.04;
    pos.setXYZ(i, x * widthScale, y, zCurve);
  }
  bladeGeo.computeVertexNormals();

  const totalInstances = clusterCount * bladesPerCluster;
  const phases = new Float32Array(totalInstances);
  const flexes = new Float32Array(totalInstances);

  const uniforms = {
    uTime: { value: 0 },
    uCurrent: { value: new THREE.Vector2(0.4, 0.1) },
    uTurbulence: { value: 0.28 },
    uPointerWorld: { value: new THREE.Vector3(0, 0, 0) },
    uPointerVel: { value: new THREE.Vector3(0, 0, 0) },
    uPointerActive: { value: 0 },
    uDistPos: { value: Array.from({ length: MAX_DISTURBANCES }, () => new THREE.Vector4()) },
    uDistMeta: { value: Array.from({ length: MAX_DISTURBANCES }, () => new THREE.Vector4()) },
  };

  const plantMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color('#ffffff'),
    roughness: 0.62,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });

  plantMat.customProgramCacheKey = () => 'aquatic-kelp-sway-v1';
  plantMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.uniforms.uCurrent = uniforms.uCurrent;
    shader.uniforms.uTurbulence = uniforms.uTurbulence;
    shader.uniforms.uPointerWorld = uniforms.uPointerWorld;
    shader.uniforms.uPointerVel = uniforms.uPointerVel;
    shader.uniforms.uPointerActive = uniforms.uPointerActive;
    shader.uniforms.uDistPos = uniforms.uDistPos;
    shader.uniforms.uDistMeta = uniforms.uDistMeta;

    shader.vertexShader =
      `
      attribute float aPhase;
      attribute float aFlex;
      uniform float uTime;
      uniform vec2 uCurrent;
      uniform float uTurbulence;
      uniform vec3 uPointerWorld;
      uniform vec3 uPointerVel;
      uniform float uPointerActive;
      uniform vec4 uDistPos[${MAX_DISTURBANCES}];
      uniform vec4 uDistMeta[${MAX_DISTURBANCES}];
      varying float vHeightNorm;
      varying vec3 vPlantWorldPos;
      ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        float hNorm = clamp(position.y, 0.0, 1.0);
        vHeightNorm = hNorm;
        float bendFactor = pow(hNorm, 1.68) * aFlex;

        // World position of the blade root from instanceMatrix
        vec3 rootPos = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;

        // Multi-frequency organic underwater sway + secondary wave traveling up the frond
        float t = uTime;
        float wave1 = sin(t * 1.15 + aPhase - hNorm * 2.4);
        float wave2 = cos(t * 1.85 + aPhase * 1.7 - hNorm * 3.8) * 0.35;
        float ripple = sin(t * 2.9 + rootPos.x * 0.7 - hNorm * 5.2) * 0.14 * (0.5 + uTurbulence);

        // Environmental current deflection
        vec2 swayXZ = uCurrent * 0.82;
        swayXZ.x += (wave1 + wave2 + ripple) * (0.34 + uTurbulence * 0.25);
        swayXZ.y += (cos(t * 0.95 + aPhase * 1.3 - hNorm * 2.1) * 0.24) + ripple * 0.6;

        // Pointer wake deflection
        if (uPointerActive > 0.5) {
          vec2 toRoot = rootPos.xz - uPointerWorld.xz;
          float pDist = length(toRoot);
          if (pDist < 4.5) {
            float pFalloff = exp(-pDist * pDist * 0.35);
            swayXZ += uPointerVel.xz * pFalloff * 0.18;
            swayXZ += normalize(toRoot + vec2(0.001)) * pFalloff * 0.35;
          }
        }

        // Click / Shake shockwave bending
        for (int i = 0; i < ${MAX_DISTURBANCES}; i++) {
          if (uDistMeta[i].w > 0.5) {
            float age = uDistMeta[i].x;
            float speed = uDistMeta[i].y;
            float env = uDistPos[i].w;
            vec2 dVec = rootPos.xz - uDistPos[i].xz;
            float dist = length(dVec);
            float front = age * speed;
            float ring = exp(-pow((dist - front) * 0.75, 2.0));
            swayXZ += normalize(dVec + vec2(0.001)) * ring * env * 1.25;
          }
        }

        transformed.x += swayXZ.x * bendFactor;
        transformed.z += swayXZ.y * bendFactor;
        // Slight vertical foreshortening as blade bends horizontally
        float bendMag = length(swayXZ) * bendFactor;
        transformed.y -= min(0.28, bendMag * bendMag * 0.16);
        `,
      ).replace(
        '#include <project_vertex>',
        `
        #include <project_vertex>
        vPlantWorldPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
        `,
      );

    shader.fragmentShader =
      `
      varying float vHeightNorm;
      varying vec3 vPlantWorldPos;
      uniform float uTime;
      ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        // Richer dark olive near root, translucent sunlit emerald at tips
        vec3 rootTint = vec3(0.18, 0.36, 0.28);
        vec3 tipTint = vec3(0.42, 0.78, 0.58);
        diffuseColor.rgb *= mix(rootTint, tipTint, smoothstep(0.0, 0.9, vHeightNorm));
        `,
      ).replace(
        '#include <emissivemap_fragment>',
        `
        #include <emissivemap_fragment>
        // Subtle subsurface sunlight transmission near upper fronds
        float trans = pow(vHeightNorm, 1.8) * (0.12 + 0.05 * sin(uTime * 1.5 + vPlantWorldPos.x));
        totalEmissiveRadiance += vec3(0.14, 0.42, 0.35) * trans;
        `,
      );
  };

  const instancedMesh = new THREE.InstancedMesh(bladeGeo, plantMat, totalInstances);
  instancedMesh.castShadow = true;
  instancedMesh.receiveShadow = true;
  instancedMesh.frustumCulled = false;

  // Curated natural reef cluster locations (framing the 404, foreground flanks, and background ridges)
  const clusterSpots = [
    { x: -6.4, z: -1.6, height: 3.1, spread: 0.9 },
    { x: -7.6, z: -3.4, height: 3.8, spread: 1.1 },
    { x: 6.5, z: -1.8, height: 2.9, spread: 0.9 },
    { x: 7.8, z: -3.7, height: 3.9, spread: 1.1 },
    { x: -4.8, z: -5.4, height: 4.1, spread: 1.2 },
    { x: 4.9, z: -5.8, height: 4.2, spread: 1.2 },
    { x: -2.1, z: -4.6, height: 2.3, spread: 0.7 },
    { x: 2.3, z: -4.8, height: 2.4, spread: 0.7 },
    { x: -5.6, z: 1.8, height: 1.9, spread: 0.75 },
    { x: 5.5, z: 1.7, height: 1.85, spread: 0.75 },
    { x: -9.2, z: -0.6, height: 3.3, spread: 1.0 },
    { x: 9.1, z: -0.9, height: 3.2, spread: 1.0 },
    { x: -1.6, z: 1.2, height: 1.25, spread: 0.55 },
    { x: 1.9, z: 1.1, height: 1.2, spread: 0.55 },
    { x: -8.6, z: -6.8, height: 4.4, spread: 1.3 },
    { x: 8.7, z: -6.6, height: 4.3, spread: 1.3 },
  ];

  const dummy = new THREE.Object3D();
  const color = new THREE.Color();
  const palette = ['#2a6b4e', '#327c5a', '#245846', '#3c8862', '#2b6a5d'];

  let idx = 0;
  for (let c = 0; c < clusterCount; c++) {
    const spot = clusterSpots[c % clusterSpots.length];
    for (let b = 0; b < bladesPerCluster; b++) {
      const angle = (b / bladesPerCluster) * Math.PI * 2 + (c * 1.1);
      const radius = (0.12 + ((b * 0.618) % 1) * spot.spread);
      const bx = spot.x + Math.cos(angle) * radius;
      const bz = spot.z + Math.sin(angle) * radius;
      const by = seabedHeightAt(bx, bz) - 0.08;

      const bladeHeight = spot.height * (0.62 + ((b * 0.381) % 0.65));
      const bladeWidth = 0.8 + ((b * 0.71) % 0.55);

      dummy.position.set(bx, by, bz);
      dummy.rotation.set(
        ((b % 3) - 1) * 0.06,
        angle + (b * 0.85),
        ((b % 5) - 2) * 0.04,
      );
      dummy.scale.set(bladeWidth, bladeHeight, 1.0);
      dummy.updateMatrix();
      instancedMesh.setMatrixAt(idx, dummy.matrix);

      color.set(palette[(c + b) % palette.length]);
      color.offsetHSL(((b % 7) - 3) * 0.008, 0, ((c % 5) - 2) * 0.015);
      instancedMesh.setColorAt(idx, color);

      phases[idx] = c * 1.73 + b * 0.91;
      flexes[idx] = 0.75 + ((b * 0.29) % 0.55);
      idx++;
    }
  }

  bladeGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases, 1));
  bladeGeo.setAttribute('aFlex', new THREE.InstancedBufferAttribute(flexes, 1));
  instancedMesh.instanceMatrix.needsUpdate = true;
  if (instancedMesh.instanceColor) instancedMesh.instanceColor.needsUpdate = true;

  group.add(instancedMesh);

  const update = (env: EnvironmentState) => {
    uniforms.uTime.value = env.time;
    uniforms.uCurrent.value.set(env.current.x, env.current.z);
    uniforms.uTurbulence.value = env.turbulence;
    uniforms.uPointerWorld.value.copy(env.pointerWorld);
    uniforms.uPointerVel.value.copy(env.pointerVelocity);
    uniforms.uPointerActive.value = env.pointerActive ? 1.0 : 0.0;

    for (let i = 0; i < MAX_DISTURBANCES; i++) {
      uniforms.uDistPos.value[i].copy(env.shaderDisturbancePos[i]);
      uniforms.uDistMeta.value[i].copy(env.shaderDisturbanceMeta[i]);
    }
  };

  const dispose = () => {
    bladeGeo.dispose();
    plantMat.dispose();
  };

  return { group, update, dispose };
}
