import * as THREE from 'three';
import { CameraViewId } from './types';

export interface CameraPreset {
  position: THREE.Vector3;
  target: THREE.Vector3;
}

export function createCameraPreset(view: CameraViewId, aspect: number): CameraPreset {
  // Pull back slightly on narrow/portrait viewports so the full 404 remains framed
  const narrowPullback = aspect < 0.75 ? 4.4 : aspect < 1.05 ? 2.2 : 0.0;

  switch (view) {
    case 'surface':
      return {
        position: new THREE.Vector3(0.2, -1.7, 7.6 + narrowPullback * 0.6),
        target: new THREE.Vector3(0, 3.8, -2.6),
      };
    case 'seabed':
      return {
        position: new THREE.Vector3(-2.6, -1.45, 7.4 + narrowPullback * 0.65),
        target: new THREE.Vector3(0.4, -1.35, -1.0),
      };
    case 'overview':
    default:
      return {
        position: new THREE.Vector3(0, 0.35, 11.4 + narrowPullback),
        target: new THREE.Vector3(0, -0.42, -0.65),
      };
  }
}
