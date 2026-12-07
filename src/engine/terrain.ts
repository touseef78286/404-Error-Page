import * as THREE from 'three';
import { applyUnderwaterCaustics, CausticUniforms } from './caustics';
import { ProceduralTextureSet } from './textures';

export interface TerrainSystem {
  group: THREE.Group;
  update: () => void;
  dispose: () => void;
}

/**
 * Deterministic seabed elevation function used by terrain, rocks, plants, and 404 anchors
 * so every object sits flush on the seabed with zero floating or clipping.
 */
export function seabedHeightAt(x: number, z: number): number {
  const baseY = -3.35;
  const dune1 = Math.sin(x * 0.18 + 0.4) * Math.cos(z * 0.16 - 0.3) * 0.42;
  const dune2 = Math.sin(x * 0.45 - z * 0.32) * 0.14;
  const ridge = Math.cos(x * 0.09 + z * 0.12) * 0.25;
  // Slightly bowl the center basin so the 404 sits in a natural amphitheater
  const basinDist = Math.hypot(x * 0.85, z + 1.5);
  const basinBowl = THREE.MathUtils.smoothstep(basinDist, 3.5, 18.0) * 0.85;
  return baseY + dune1 + dune2 + ridge + basinBowl;
}

function createBoulderGeometry(seed: number, radius: number, detail = 2): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);
    const n =
      Math.sin(vx * 2.1 + seed) * Math.cos(vy * 2.4 - seed * 1.3) * 0.18 +
      Math.sin(vz * 3.1 + seed * 0.7) * 0.12;
    const flattenBottom = vy < 0 ? 0.62 : 0.92;
    const scale = 1.0 + n;
    pos.setXYZ(i, vx * scale, vy * scale * flattenBottom, vz * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createTerrain(
  textures: ProceduralTextureSet,
  causticUniforms: CausticUniforms,
  terrainSegments: number,
  rockCount: number,
): TerrainSystem {
  const group = new THREE.Group();

  // 1. Displaced sandy ocean floor
  const width = 72;
  const depth = 64;
  const sandGeo = new THREE.PlaneGeometry(width, depth, terrainSegments, terrainSegments);
  sandGeo.rotateX(-Math.PI / 2);

  const posAttr = sandGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = posAttr.getX(i);
    const z = posAttr.getZ(i) - 4;
    posAttr.setZ(i, z);
    posAttr.setY(i, seabedHeightAt(x, z));
  }
  sandGeo.computeVertexNormals();

  const sandMat = new THREE.MeshStandardMaterial({
    map: textures.sandAlbedo,
    normalMap: textures.sandNormal,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughnessMap: textures.sandRoughness,
    roughness: 0.88,
    metalness: 0.04,
  });
  applyUnderwaterCaustics(sandMat, causticUniforms, {
    intensity: 0.62,
    mossPatina: 0.0,
    cacheKey: 'seabed-sand-caustics',
  });

  const sandMesh = new THREE.Mesh(sandGeo, sandMat);
  sandMesh.receiveShadow = true;
  group.add(sandMesh);

  // 2. Layered Reef Rocks & Boulders (multi-part composite outcrops grounded to seabedHeightAt)
  const rockMat = new THREE.MeshStandardMaterial({
    map: textures.stoneAlbedo,
    normalMap: textures.stoneNormal,
    normalScale: new THREE.Vector2(1.1, 1.1),
    roughnessMap: textures.stoneRoughness,
    roughness: 0.84,
    metalness: 0.06,
    color: new THREE.Color('#6b7b76'),
  });
  applyUnderwaterCaustics(rockMat, causticUniforms, {
    intensity: 0.45,
    mossPatina: 0.35,
    cacheKey: 'reef-rock-caustics',
  });

  const rockGeos: THREE.BufferGeometry[] = [
    createBoulderGeometry(1.7, 1.0, 2),
    createBoulderGeometry(4.3, 0.85, 2),
    createBoulderGeometry(9.1, 0.65, 1),
  ];

  // Curated rock cluster coordinates framing the reef without blocking the 404
  const rockClusters = [
    { x: -6.8, z: -2.2, scale: 1.55 },
    { x: 6.9, z: -2.8, scale: 1.45 },
    { x: -4.2, z: -6.5, scale: 1.85 },
    { x: 4.5, z: -7.2, scale: 1.95 },
    { x: -9.5, z: -5.5, scale: 2.3 },
    { x: 9.8, z: -4.8, scale: 2.1 },
    { x: -2.4, z: 1.8, scale: 0.72 },
    { x: 2.9, z: 1.6, scale: 0.68 },
    { x: -7.8, z: 0.9, scale: 1.05 },
    { x: 7.4, z: 1.2, scale: 0.95 },
    { x: 0.0, z: -9.2, scale: 2.4 },
    { x: -12.5, z: -9.0, scale: 2.8 },
    { x: 12.8, z: -8.6, scale: 2.6 },
    { x: -5.5, z: 3.1, scale: 0.62 },
    { x: 5.4, z: 2.9, scale: 0.58 },
  ].slice(0, rockCount);

  const rockMeshes: THREE.Mesh[] = [];
  rockClusters.forEach((cluster, idx) => {
    const clusterGroup = new THREE.Group();
    const groundY = seabedHeightAt(cluster.x, cluster.z);
    clusterGroup.position.set(cluster.x, groundY - 0.18, cluster.z);

    // Primary boulder + 2 companion stones per outcrop for realistic geological layering
    const mainMesh = new THREE.Mesh(rockGeos[idx % rockGeos.length], rockMat);
    mainMesh.scale.set(cluster.scale * 1.15, cluster.scale * 0.72, cluster.scale);
    mainMesh.rotation.set(0.08 * idx, idx * 1.2, 0.05);
    mainMesh.castShadow = true;
    mainMesh.receiveShadow = true;
    clusterGroup.add(mainMesh);
    rockMeshes.push(mainMesh);

    const subMesh = new THREE.Mesh(rockGeos[(idx + 1) % rockGeos.length], rockMat);
    subMesh.position.set(cluster.scale * 0.65, -0.08, cluster.scale * 0.35);
    subMesh.scale.setScalar(cluster.scale * 0.56);
    subMesh.rotation.set(0.2, idx * 2.1, -0.1);
    subMesh.castShadow = true;
    subMesh.receiveShadow = true;
    clusterGroup.add(subMesh);
    rockMeshes.push(subMesh);

    group.add(clusterGroup);
  });

  const dispose = () => {
    sandGeo.dispose();
    sandMat.dispose();
    rockMat.dispose();
    rockGeos.forEach((g) => g.dispose());
  };

  return { group, update: () => {}, dispose };
}
