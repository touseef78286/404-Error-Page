import * as THREE from 'three';

export type DeviceTier = 'desktop' | 'tablet' | 'mobile';

export type CameraViewId = 'overview' | 'surface' | 'seabed';

export interface QualityProfile {
  tier: DeviceTier;
  isSoftwareGl: boolean;
  pixelRatio: number;
  enableShadows: boolean;
  shadowMapSize: number;
  waterSegments: number;
  terrainSegments: number;
  kelpClusterCount: number;
  kelpBladesPerCluster: number;
  schoolFishCount: number;
  heroFishCount: number;
  marineSnowCount: number;
  bubbleCount: number;
  godRayCount: number;
  rockCount: number;
}

export interface Disturbance {
  active: boolean;
  position: THREE.Vector3;
  strength: number;
  age: number;
  maxAge: number;
  speed: number;
}

export interface EngineCallbacks {
  onContextLost?: () => void;
  onContextRestored?: () => void;
  onViewChange?: (view: CameraViewId) => void;
  onInteractHintDismiss?: () => void;
  onDragStateChange?: (dragging404: boolean) => void;
}
