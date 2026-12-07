import * as THREE from 'three';
import { applyUnderwaterCaustics, CausticUniforms } from './caustics';
import { EnvironmentState } from './environmentState';
import { seabedHeightAt } from './terrain';
import { ProceduralTextureSet } from './textures';

export interface NumeralBody {
  id: string;
  mesh: THREE.Mesh;
  proxyCollider: THREE.Mesh;
  restPos: THREE.Vector3;
  restRot: THREE.Euler;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rotOffset: THREE.Vector3;
  angVel: THREE.Vector3;
  phase: number;
  isDragging: boolean;
  dragTarget: THREE.Vector3;
}

export interface Typography404System {
  group: THREE.Group;
  colliders: THREE.Mesh[];
  bodies: NumeralBody[];
  startDrag: (collider: THREE.Mesh, hitPoint: THREE.Vector3) => void;
  moveDrag: (worldPoint: THREE.Vector3, env: EnvironmentState) => void;
  endDrag: () => void;
  impulseAll: (strength: number) => void;
  reset: () => void;
  update: (env: EnvironmentState) => void;
  dispose: () => void;
}

function createRoundedFourShape(): THREE.Shape {
  // Modern sculptural '4' with generous rounded bevel silhouette
  const shape = new THREE.Shape();
  const s = 1.0;

  // Outer contour (counter-clockwise)
  shape.moveTo(0.28 * s, -1.85 * s);
  shape.lineTo(1.02 * s, -1.85 * s);
  shape.quadraticCurveTo(1.16 * s, -1.85 * s, 1.16 * s, -1.71 * s);
  shape.lineTo(1.16 * s, -1.06 * s);
  shape.lineTo(1.48 * s, -1.06 * s);
  shape.quadraticCurveTo(1.62 * s, -1.06 * s, 1.62 * s, -0.92 * s);
  shape.lineTo(1.62 * s, -0.44 * s);
  shape.quadraticCurveTo(1.62 * s, -0.30 * s, 1.48 * s, -0.30 * s);
  shape.lineTo(1.16 * s, -0.30 * s);
  shape.lineTo(1.16 * s, 1.71 * s);
  shape.quadraticCurveTo(1.16 * s, 1.85 * s, 1.02 * s, 1.85 * s);
  shape.lineTo(0.24 * s, 1.85 * s);
  shape.quadraticCurveTo(0.08 * s, 1.85 * s, -0.02 * s, 1.70 * s);
  shape.lineTo(-1.42 * s, -0.36 * s);
  shape.quadraticCurveTo(-1.52 * s, -0.50 * s, -1.52 * s, -0.68 * s);
  shape.lineTo(-1.52 * s, -0.92 * s);
  shape.quadraticCurveTo(-1.52 * s, -1.06 * s, -1.38 * s, -1.06 * s);
  shape.lineTo(0.28 * s, -1.06 * s);
  shape.lineTo(0.28 * s, -1.71 * s);
  shape.quadraticCurveTo(0.28 * s, -1.85 * s, 0.28 * s, -1.85 * s);

  // Inner triangular counter hole (clockwise)
  const hole = new THREE.Path();
  hole.moveTo(0.28 * s, -0.30 * s);
  hole.lineTo(-0.56 * s, -0.30 * s);
  hole.lineTo(0.28 * s, 0.94 * s);
  hole.closePath();
  shape.holes.push(hole);

  return shape;
}

function createRoundedZeroShape(): THREE.Shape {
  const shape = new THREE.Shape();
  const w = 1.28;
  const h = 1.88;
  const r = 1.12;

  // Outer stadium / rounded oval
  shape.moveTo(-w + r, -h);
  shape.lineTo(w - r, -h);
  shape.quadraticCurveTo(w, -h, w, -h + r);
  shape.lineTo(w, h - r);
  shape.quadraticCurveTo(w, h, w - r, h);
  shape.lineTo(-w + r, h);
  shape.quadraticCurveTo(-w, h, -w, h - r);
  shape.lineTo(-w, -h + r);
  shape.quadraticCurveTo(-w, -h, -w + r, -h);

  // Inner oval counter hole
  const iw = 0.52;
  const ih = 1.08;
  const ir = 0.46;
  const hole = new THREE.Path();
  hole.moveTo(-iw + ir, -ih);
  hole.quadraticCurveTo(-iw, -ih, -iw, -ih + ir);
  hole.lineTo(-iw, ih - ir);
  hole.quadraticCurveTo(-iw, ih, -iw + ir, ih);
  hole.lineTo(iw - ir, ih);
  hole.quadraticCurveTo(iw, ih, iw, ih - ir);
  hole.lineTo(iw, -ih + ir);
  hole.quadraticCurveTo(iw, -ih, iw - ir, -ih);
  hole.closePath();
  shape.holes.push(hole);

  return shape;
}

export function createTypography404(
  textures: ProceduralTextureSet,
  causticUniforms: CausticUniforms,
): Typography404System {
  const group = new THREE.Group();
  const bodies: NumeralBody[] = [];
  const colliders: THREE.Mesh[] = [];
  const geometries: THREE.BufferGeometry[] = [];

  const extrudeSettings: THREE.ExtrudeGeometryOptions = {
    depth: 0.78,
    bevelEnabled: true,
    bevelSegments: 8,
    steps: 2,
    bevelSize: 0.22,
    bevelThickness: 0.28,
    curveSegments: 24,
  };

  const fourGeo = new THREE.ExtrudeGeometry(createRoundedFourShape(), extrudeSettings);
  fourGeo.center();
  fourGeo.computeVertexNormals();
  geometries.push(fourGeo);

  const zeroGeo = new THREE.ExtrudeGeometry(createRoundedZeroShape(), extrudeSettings);
  zeroGeo.center();
  zeroGeo.computeVertexNormals();
  geometries.push(zeroGeo);

  // Sculptural weathered mineral-stone / submerged ceramic material
  const material = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color('#9fb3b5'),
    map: textures.stoneAlbedo,
    normalMap: textures.stoneNormal,
    normalScale: new THREE.Vector2(0.7, 0.7),
    roughnessMap: textures.stoneRoughness,
    roughness: 0.52,
    metalness: 0.14,
    clearcoat: 0.28,
    clearcoatRoughness: 0.42,
    envMapIntensity: 0.85,
  });

  applyUnderwaterCaustics(material, causticUniforms, {
    intensity: 0.72,
    mossPatina: 0.52,
    cacheKey: 'hero-404-caustics',
  });

  const colliderGeo = new THREE.BoxGeometry(3.2, 4.1, 1.7);
  const colliderMat = new THREE.MeshBasicMaterial({ visible: false });
  geometries.push(colliderGeo);

  const specs = [
    {
      id: '4-left',
      geo: fourGeo,
      x: -3.55,
      z: -0.75,
      yOffset: 1.65,
      rot: new THREE.Euler(-0.05, 0.16, 0.045),
      phase: 0.0,
    },
    {
      id: '0-center',
      geo: zeroGeo,
      x: 0.0,
      z: -0.35,
      yOffset: 1.78,
      rot: new THREE.Euler(0.03, -0.04, -0.025),
      phase: 1.85,
    },
    {
      id: '4-right',
      geo: fourGeo,
      x: 3.55,
      z: -0.85,
      yOffset: 1.68,
      rot: new THREE.Euler(-0.04, -0.18, -0.055),
      phase: 3.7,
    },
  ];

  specs.forEach((spec) => {
    const floorY = seabedHeightAt(spec.x, spec.z);
    const restPos = new THREE.Vector3(spec.x, floorY + spec.yOffset, spec.z);

    const mesh = new THREE.Mesh(spec.geo, material);
    mesh.position.copy(restPos);
    mesh.rotation.copy(spec.rot);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);

    const proxyCollider = new THREE.Mesh(colliderGeo, colliderMat);
    proxyCollider.userData.numeralId = spec.id;
    mesh.add(proxyCollider);
    colliders.push(proxyCollider);

    bodies.push({
      id: spec.id,
      mesh,
      proxyCollider,
      restPos,
      restRot: spec.rot.clone(),
      pos: restPos.clone(),
      vel: new THREE.Vector3(),
      rotOffset: new THREE.Vector3(),
      angVel: new THREE.Vector3(),
      phase: spec.phase,
      isDragging: false,
      dragTarget: restPos.clone(),
    });
  });

  let activeBody: NumeralBody | null = null;
  let lastWakeTime = 0;

  const startDrag = (collider: THREE.Mesh, hitPoint: THREE.Vector3) => {
    const body = bodies.find((b) => b.proxyCollider === collider);
    if (!body) return;
    activeBody = body;
    body.isDragging = true;
    body.dragTarget.copy(body.pos);
    // Subtle initial grab tilt toward hit point
    const dx = hitPoint.x - body.pos.x;
    body.angVel.z -= dx * 0.25;
  };

  const moveDrag = (worldPoint: THREE.Vector3, env: EnvironmentState) => {
    if (!activeBody) return;
    // Constrain drag excursion so typography remains legible & anchored in the basin
    const maxOffset = 1.65;
    const dx = THREE.MathUtils.clamp(worldPoint.x - activeBody.restPos.x, -maxOffset, maxOffset);
    const dy = THREE.MathUtils.clamp(worldPoint.y - activeBody.restPos.y, -0.45, 1.45);
    const dz = THREE.MathUtils.clamp(worldPoint.z - activeBody.restPos.z, -1.0, 1.1);

    activeBody.dragTarget.set(
      activeBody.restPos.x + dx,
      activeBody.restPos.y + dy,
      activeBody.restPos.z + dz,
    );

    if (env.time - lastWakeTime > 0.14) {
      lastWakeTime = env.time;
      env.addDisturbance(activeBody.pos.x, activeBody.pos.y, activeBody.pos.z, 0.45, 4.0, 2.4);
    }
  };

  const endDrag = () => {
    if (!activeBody) return;
    activeBody.isDragging = false;
    activeBody = null;
  };

  const impulseAll = (strength: number) => {
    bodies.forEach((b, i) => {
      const dir = i % 2 === 0 ? 1 : -1;
      b.vel.x += Math.sin(i * 2.1) * strength * 0.45;
      b.vel.y += Math.abs(Math.cos(i)) * strength * 0.35;
      b.angVel.z += dir * strength * 0.22;
      b.angVel.x += (i - 1) * strength * 0.12;
    });
  };

  const reset = () => {
    activeBody = null;
    bodies.forEach((b) => {
      b.isDragging = false;
      b.dragTarget.copy(b.restPos);
      b.vel.set(0, 0, 0);
      b.angVel.set(0, 0, 0);
    });
  };

  const update = (env: EnvironmentState) => {
    const dt = Math.min(env.delta, 0.04);
    if (dt <= 0) return;

    const t = env.time;

    for (let i = 0; i < bodies.length; i++) {
      const b = bodies[i];

      // Ambient underwater buoyancy & current pressure
      const currentPushX = env.current.x * 0.085;
      const currentPushZ = env.current.z * 0.065;
      const buoyantY = Math.sin(t * 0.72 + b.phase) * 0.055;
      const swayRoll = Math.sin(t * 0.58 + b.phase) * 0.024 + env.current.x * 0.032;
      const swayPitch = Math.cos(t * 0.49 + b.phase * 0.8) * 0.018;

      if (b.isDragging) {
        // Spring toward drag cursor target with hydrodynamic damping
        const kDrag = 38.0;
        const cDrag = 8.5;
        const fx = (b.dragTarget.x - b.pos.x) * kDrag - b.vel.x * cDrag;
        const fy = (b.dragTarget.y - b.pos.y) * kDrag - b.vel.y * cDrag;
        const fz = (b.dragTarget.z - b.pos.z) * kDrag - b.vel.z * cDrag;
        b.vel.x += fx * dt;
        b.vel.y += fy * dt;
        b.vel.z += fz * dt;
        b.pos.addScaledVector(b.vel, dt);

        // Tilt naturally with drag velocity
        const targetRotZ = THREE.MathUtils.clamp(-b.vel.x * 0.09, -0.35, 0.35);
        const targetRotX = THREE.MathUtils.clamp(b.vel.z * 0.08, -0.25, 0.25);
        b.rotOffset.z = THREE.MathUtils.damp(b.rotOffset.z, targetRotZ, 7.0, dt);
        b.rotOffset.x = THREE.MathUtils.damp(b.rotOffset.x, targetRotX, 7.0, dt);
      } else {
        // Heavy submerged spring-back to seabed anchor + environmental current reaction
        const targetX = b.restPos.x + currentPushX;
        const targetY = b.restPos.y + buoyantY;
        const targetZ = b.restPos.z + currentPushZ;

        const stiffness = 11.5;
        const damping = 4.2;
        const fx = (targetX - b.pos.x) * stiffness - b.vel.x * damping;
        const fy = (targetY - b.pos.y) * stiffness - b.vel.y * damping;
        const fz = (targetZ - b.pos.z) * stiffness - b.vel.z * damping;

        b.vel.x += fx * dt;
        b.vel.y += fy * dt;
        b.vel.z += fz * dt;
        b.pos.addScaledVector(b.vel, dt);

        // Prevent sinking below seabed floor
        const minFloorY = seabedHeightAt(b.pos.x, b.pos.z) + 1.45;
        if (b.pos.y < minFloorY) {
          b.pos.y = minFloorY;
          if (b.vel.y < 0) b.vel.y *= -0.2;
        }

        const rotStiff = 9.0;
        const rotDamp = 3.8;
        const ax = (swayPitch - b.rotOffset.x) * rotStiff - b.angVel.x * rotDamp;
        const az = (swayRoll - b.rotOffset.z) * rotStiff - b.angVel.z * rotDamp;
        b.angVel.x += ax * dt;
        b.angVel.z += az * dt;
        b.rotOffset.x += b.angVel.x * dt;
        b.rotOffset.z += b.angVel.z * dt;
      }

      b.mesh.position.copy(b.pos);
      b.mesh.rotation.set(
        b.restRot.x + b.rotOffset.x,
        b.restRot.y + Math.sin(t * 0.41 + b.phase) * 0.015,
        b.restRot.z + b.rotOffset.z,
      );
    }
  };

  const dispose = () => {
    geometries.forEach((g) => g.dispose());
    material.dispose();
    colliderMat.dispose();
  };

  return {
    group,
    colliders,
    bodies,
    startDrag,
    moveDrag,
    endDrag,
    impulseAll,
    reset,
    update,
    dispose,
  };
}
