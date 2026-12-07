import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EnvironmentState, MAX_DISTURBANCES } from './environmentState';

export interface FishSimulationSystem {
  group: THREE.Group;
  update: (env: EnvironmentState) => void;
  dispose: () => void;
}

interface FishAgent {
  mesh: THREE.Mesh;
  swimUniform: { value: number };
  ampUniform: { value: number };
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  baseSpeed: number;
  maxSpeed: number;
  swimPhase: number;
  isHero: boolean;
  orbitPhase: number;
  orbitRadiusX: number;
  orbitRadiusZ: number;
  preferredY: number;
  panic: number;
}

const _desired = new THREE.Vector3();
const _steer = new THREE.Vector3();
const _sep = new THREE.Vector3();
const _ali = new THREE.Vector3();
const _coh = new THREE.Vector3();
const _diff = new THREE.Vector3();
const _fluidVel = new THREE.Vector3();
const _lookTarget = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _rotMat = new THREE.Matrix4();
const _targetQuat = new THREE.Quaternion();

/**
 * Builds an anatomical multi-part marine fish geometry (fusiform body + dorsal fin + forked caudal tail + pectoral fins)
 * oriented along +Z (nose at +Z, tail at -Z) for clean lookAt alignment and vertex spine undulation.
 */
function createFishGeometry(slenderness = 1.0): THREE.BufferGeometry {
  // 1. Fusiform body via deformed SphereGeometry
  const bodyGeo = new THREE.SphereGeometry(0.18, 16, 12);
  const bPos = bodyGeo.attributes.position;
  for (let i = 0; i < bPos.count; i++) {
    let x = bPos.getX(i);
    let y = bPos.getY(i);
    let z = bPos.getZ(i);

    // Stretch along Z: nose at +0.42, tail peduncle at -0.45
    z *= 2.45;
    const t = (z + 0.45) / 0.88; // 0 = tail, 1 = nose
    const profile = Math.sin(Math.pow(THREE.MathUtils.clamp(t, 0.02, 0.99), 0.72) * Math.PI);
    x *= 0.48 * slenderness * (0.4 + 0.7 * profile);
    y *= 0.95 * (0.32 + 0.78 * profile);

    bPos.setXYZ(i, x, y, z);
  }
  bodyGeo.computeVertexNormals();

  // 2. Forked Caudal Tail Fin
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0.02);
  tailShape.lineTo(-0.34, 0.19);
  tailShape.quadraticCurveTo(-0.22, 0.0, -0.34, -0.19);
  tailShape.lineTo(0, -0.02);
  tailShape.closePath();

  const tailGeo = new THREE.ExtrudeGeometry(tailShape, {
    depth: 0.012,
    bevelEnabled: false,
    curveSegments: 8,
  });
  tailGeo.rotateY(Math.PI / 2);
  tailGeo.translate(-0.006, 0, -0.41);

  // 3. Dorsal Fin
  const dorsalShape = new THREE.Shape();
  dorsalShape.moveTo(0.14, 0.08);
  dorsalShape.quadraticCurveTo(0.02, 0.24, -0.18, 0.18);
  dorsalShape.lineTo(-0.15, 0.05);
  dorsalShape.closePath();

  const dorsalGeo = new THREE.ExtrudeGeometry(dorsalShape, {
    depth: 0.01,
    bevelEnabled: false,
    curveSegments: 6,
  });
  dorsalGeo.rotateY(-Math.PI / 2);
  dorsalGeo.translate(0.005, 0.02, 0.04);

  // 4. Pectoral Fins (Left & Right)
  const pecShape = new THREE.Shape();
  pecShape.moveTo(0, 0);
  pecShape.lineTo(-0.13, -0.04);
  pecShape.lineTo(-0.09, -0.09);
  pecShape.closePath();

  const pecL = new THREE.ExtrudeGeometry(pecShape, { depth: 0.008, bevelEnabled: false });
  pecL.rotateX(Math.PI / 2);
  pecL.rotateY(0.45);
  pecL.translate(0.05, -0.03, 0.12);

  const pecR = pecL.clone();
  pecR.scale(-1, 1, 1);

  // Ensure uniform attributes before merging
  const parts = [bodyGeo, tailGeo, dorsalGeo, pecL, pecR].map((g) => {
    const nonIdx = g.index ? g.toNonIndexed() : g;
    if (!nonIdx.attributes.uv) {
      const count = nonIdx.attributes.position.count;
      nonIdx.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(count * 2), 2));
    }
    return nonIdx;
  });

  const merged = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  bodyGeo.dispose();
  tailGeo.dispose();
  dorsalGeo.dispose();
  pecL.dispose();
  pecR.dispose();

  merged.computeVertexNormals();
  return merged;
}

function createFishMaterial(
  baseHex: string,
  sheenHex: string,
  swimUniform: { value: number },
  ampUniform: { value: number },
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(baseHex),
    roughness: 0.28,
    metalness: 0.36,
    envMapIntensity: 0.9,
  });

  mat.customProgramCacheKey = () => `fish-swim-${baseHex}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSwimPhase = swimUniform;
    shader.uniforms.uSwimAmp = ampUniform;

    shader.vertexShader =
      `
      uniform float uSwimPhase;
      uniform float uSwimAmp;
      varying float vBodyZ;
      ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vBodyZ = position.z;
        // Spine undulation increases quadratically from head (+0.42) to tail (-0.75)
        float spineT = clamp((0.35 - position.z) / 1.1, 0.0, 1.0);
        float wave = sin(uSwimPhase - position.z * 5.2);
        transformed.x += wave * pow(spineT, 1.45) * uSwimAmp;
        `,
      );

    shader.fragmentShader =
      `
      varying float vBodyZ;
      ` +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        // Natural dorsal-ventral countershading (darker back, silvery belly)
        vec3 bellyColor = vec3(${new THREE.Color(sheenHex).r.toFixed(3)}, ${new THREE.Color(sheenHex).g.toFixed(3)}, ${new THREE.Color(sheenHex).b.toFixed(3)});
        float tailGrad = smoothstep(-0.65, 0.3, vBodyZ);
        diffuseColor.rgb = mix(bellyColor * 0.72, diffuseColor.rgb, tailGrad);
        `,
      );
  };

  return mat;
}

export function createFishSimulation(
  schoolCount: number,
  heroCount: number,
): FishSimulationSystem {
  const group = new THREE.Group();
  const schoolGeo = createFishGeometry(0.92);
  const heroGeo = createFishGeometry(1.12);
  const materials: THREE.Material[] = [];
  const agents: FishAgent[] = [];

  // 1. Schooling Silvery-Teal Chromis
  const schoolColors = [
    { body: '#69a8b8', sheen: '#a9dce6' },
    { body: '#5897ab', sheen: '#9cd1de' },
    { body: '#75b5c2', sheen: '#bde6ee' },
  ];

  for (let i = 0; i < schoolCount; i++) {
    const palette = schoolColors[i % schoolColors.length];
    const swimUniform = { value: i * 1.4 };
    const ampUniform = { value: 0.065 };
    const mat = createFishMaterial(palette.body, palette.sheen, swimUniform, ampUniform);
    materials.push(mat);

    const mesh = new THREE.Mesh(schoolGeo, mat);
    const scale = 0.72 + ((i * 0.37) % 0.38);
    mesh.scale.setScalar(scale);
    mesh.castShadow = true;

    const angle = (i / schoolCount) * Math.PI * 2;
    const pos = new THREE.Vector3(
      Math.cos(angle) * 4.5 + (Math.random() - 0.5) * 2.0,
      0.2 + ((i % 5) - 2) * 0.55,
      -2.2 + Math.sin(angle) * 2.4,
    );
    const vel = new THREE.Vector3(-Math.sin(angle), 0, Math.cos(angle)).multiplyScalar(1.3);
    mesh.position.copy(pos);
    group.add(mesh);

    agents.push({
      mesh,
      swimUniform,
      ampUniform,
      pos,
      vel,
      baseSpeed: 1.25 + (i % 3) * 0.2,
      maxSpeed: 3.4,
      swimPhase: i * 1.3,
      isHero: false,
      orbitPhase: angle,
      orbitRadiusX: 5.5 + (i % 3) * 1.1,
      orbitRadiusZ: 2.8 + (i % 2) * 0.9,
      preferredY: 0.4 + ((i % 4) - 1.5) * 0.65,
      panic: 0,
    });
  }

  // 2. Hero Accent Reef Fish (larger golden-amber & deep sea-slate fish cruising independent paths)
  const heroColors = [
    { body: '#d48d46', sheen: '#f0c48d' },
    { body: '#4b7e8c', sheen: '#8ec7d4' },
    { body: '#c97e42', sheen: '#ecc08c' },
    { body: '#5f9ea0', sheen: '#a8dadc' },
  ];

  for (let i = 0; i < heroCount; i++) {
    const palette = heroColors[i % heroColors.length];
    const swimUniform = { value: i * 2.1 };
    const ampUniform = { value: 0.085 };
    const mat = createFishMaterial(palette.body, palette.sheen, swimUniform, ampUniform);
    materials.push(mat);

    const mesh = new THREE.Mesh(heroGeo, mat);
    const scale = 1.22 + (i % 2) * 0.24;
    mesh.scale.setScalar(scale);
    mesh.castShadow = true;

    const phase = i * 1.9;
    const pos = new THREE.Vector3(
      Math.cos(phase) * 6.0,
      -0.4 + (i - 1.5) * 0.85,
      -1.2 - i * 0.9,
    );
    const vel = new THREE.Vector3(1.1, 0, 0.3);
    mesh.position.copy(pos);
    group.add(mesh);

    agents.push({
      mesh,
      swimUniform,
      ampUniform,
      pos,
      vel,
      baseSpeed: 0.95 + (i % 2) * 0.22,
      maxSpeed: 2.8,
      swimPhase: phase,
      isHero: true,
      orbitPhase: phase,
      orbitRadiusX: 6.2 + i * 0.9,
      orbitRadiusZ: 3.1 + (i % 2) * 1.2,
      preferredY: -0.3 + (i % 3) * 1.05,
      panic: 0,
    });
  }

  // 404 obstacle repulsion centers so fish weave around and between the numerals naturally
  const numeralCenters = [
    new THREE.Vector3(-3.55, -1.4, -0.75),
    new THREE.Vector3(0.0, -1.3, -0.35),
    new THREE.Vector3(3.55, -1.4, -0.85),
  ];

  const update = (env: EnvironmentState) => {
    const dt = Math.min(env.delta, 0.04);
    if (dt <= 0) return;

    const t = env.time;

    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      _steer.set(0, 0, 0);

      // Decay dart/panic state
      a.panic = THREE.MathUtils.damp(a.panic, 0, 1.8, dt);

      if (!a.isHero) {
        // Boids schooling behavior among non-hero fish
        _sep.set(0, 0, 0);
        _ali.set(0, 0, 0);
        _coh.set(0, 0, 0);
        let sepCount = 0;
        let neighCount = 0;

        for (let j = 0; j < agents.length; j++) {
          if (i === j || agents[j].isHero) continue;
          const b = agents[j];
          _diff.subVectors(a.pos, b.pos);
          const distSq = _diff.lengthSq();

          if (distSq > 0.0001 && distSq < 1.8) {
            _sep.addScaledVector(_diff, 1.0 / distSq);
            sepCount++;
          }
          if (distSq < 9.5) {
            _ali.add(b.vel);
            _coh.add(b.pos);
            neighCount++;
          }
        }

        if (sepCount > 0) _steer.addScaledVector(_sep, 1.45 / sepCount);
        if (neighCount > 0) {
          _ali.divideScalar(neighCount).normalize().multiplyScalar(a.baseSpeed);
          _steer.addScaledVector(_ali.sub(a.vel), 0.75);

          _coh.divideScalar(neighCount).sub(a.pos);
          _steer.addScaledVector(_coh, 0.28);
        }

        // Gentle figure-8 / elliptical reef patrol target
        const orbitAngle = t * 0.26 + a.orbitPhase;
        _desired.set(
          Math.sin(orbitAngle) * a.orbitRadiusX,
          a.preferredY + Math.sin(t * 0.45 + a.orbitPhase) * 0.75,
          -1.8 + Math.sin(orbitAngle * 2.0) * a.orbitRadiusZ * 0.65,
        );
        _desired.sub(a.pos).multiplyScalar(0.28);
        _steer.add(_desired);
      } else {
        // Independent meandering spline-like path for hero accent fish
        const pAngle = t * (0.19 + (i % 2) * 0.06) + a.orbitPhase;
        _desired.set(
          Math.cos(pAngle) * a.orbitRadiusX,
          a.preferredY + Math.sin(t * 0.38 + a.orbitPhase) * 0.85,
          -1.4 + Math.sin(pAngle * 1.5) * a.orbitRadiusZ,
        );
        _desired.sub(a.pos).multiplyScalar(0.45);
        _steer.add(_desired);
      }

      // Avoid 3D 404 numerals smoothly
      for (let k = 0; k < numeralCenters.length; k++) {
        _diff.subVectors(a.pos, numeralCenters[k]);
        const d = _diff.length();
        if (d < 2.25 && d > 0.001) {
          _steer.addScaledVector(_diff, ((2.25 - d) / d) * 3.8);
        }
      }

      // Keep within aquarium water column (above seabed, below water surface)
      if (a.pos.y < -2.35) _steer.y += (-2.35 - a.pos.y) * 4.5;
      if (a.pos.y > 4.35) _steer.y -= (a.pos.y - 4.35) * 4.5;
      if (a.pos.x < -9.8) _steer.x += (-9.8 - a.pos.x) * 2.5;
      if (a.pos.x > 9.8) _steer.x -= (a.pos.x - 9.8) * 2.5;
      if (a.pos.z < -7.5) _steer.z += (-7.5 - a.pos.z) * 2.5;
      if (a.pos.z > 3.2) _steer.z -= (a.pos.z - 3.2) * 2.5;

      // React to cursor wake & pointer proximity
      if (env.pointerActive) {
        _diff.subVectors(a.pos, env.pointerWorld);
        const pDist = _diff.length();
        const triggerRadius = 2.6 + Math.min(2.0, env.pointerSpeed * 0.35);
        if (pDist < triggerRadius && pDist > 0.01) {
          const flee = ((triggerRadius - pDist) / triggerRadius) * (1.8 + env.pointerSpeed * 0.3);
          _steer.addScaledVector(_diff.normalize(), flee * 2.6);
          a.panic = Math.max(a.panic, Math.min(1.0, flee * 0.45));
        }
      }

      // React to click / shake disturbances
      for (let dIdx = 0; dIdx < MAX_DISTURBANCES; dIdx++) {
        const d = env.disturbances[dIdx];
        if (!d.active) continue;
        const envStrength = env.shaderDisturbancePos[dIdx].w;
        if (envStrength < 0.05) continue;

        _diff.subVectors(a.pos, d.position);
        const dist = _diff.length();
        const front = d.age * d.speed;
        if (dist > 0.01 && Math.abs(dist - front) < 2.2) {
          _steer.addScaledVector(_diff.normalize(), envStrength * 4.8);
          a.panic = Math.max(a.panic, Math.min(1.0, envStrength * 0.85));
        }
      }

      // Couple with ambient water current drift
      env.sampleFluidVelocity(a.pos.x, a.pos.y, a.pos.z, _fluidVel);
      _steer.addScaledVector(_fluidVel, 0.42);

      // Integrate velocity smoothly
      a.vel.addScaledVector(_steer, dt);
      const targetSpeed = a.baseSpeed + a.panic * (a.maxSpeed - a.baseSpeed);
      const speed = a.vel.length();
      if (speed > 0.001) {
        const desiredSpeed = THREE.MathUtils.clamp(speed, a.baseSpeed * 0.75, targetSpeed);
        const nextSpeed = THREE.MathUtils.lerp(speed, desiredSpeed, 1.0 - Math.exp(-5.0 * dt));
        a.vel.multiplyScalar(nextSpeed / speed);
      }

      a.pos.addScaledVector(a.vel, dt);
      a.mesh.position.copy(a.pos);

      // Smoothly orient nose (+Z) along swimming velocity
      if (speed > 0.05) {
        _lookTarget.copy(a.pos).add(a.vel);
        _rotMat.lookAt(_lookTarget, a.pos, _up);
        _targetQuat.setFromRotationMatrix(_rotMat);
        a.mesh.quaternion.slerp(_targetQuat, 1.0 - Math.exp(-6.5 * dt));
      }

      // Advance sinusoidal tail beat proportional to swimming velocity
      const tailRate = 5.5 + speed * 4.2 + a.panic * 7.0;
      a.swimPhase += dt * tailRate;
      a.swimUniform.value = a.swimPhase;
      a.ampUniform.value = THREE.MathUtils.clamp(0.055 + speed * 0.018 + a.panic * 0.045, 0.04, 0.14);
    }
  };

  const dispose = () => {
    schoolGeo.dispose();
    heroGeo.dispose();
    materials.forEach((m) => m.dispose());
  };

  return { group, update, dispose };
}
