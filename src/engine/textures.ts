import * as THREE from 'three';

export interface ProceduralTextureSet {
  sandAlbedo: THREE.CanvasTexture;
  sandNormal: THREE.CanvasTexture;
  sandRoughness: THREE.CanvasTexture;
  stoneAlbedo: THREE.CanvasTexture;
  stoneNormal: THREE.CanvasTexture;
  stoneRoughness: THREE.CanvasTexture;
  particleSprite: THREE.CanvasTexture;
  bubbleSprite: THREE.CanvasTexture;
  rayGradient: THREE.CanvasTexture;
  dispose: () => void;
}

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy);
  const b = hash2D(ix + 1, iy);
  const c = hash2D(ix, iy + 1);
  const d = hash2D(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm(x: number, y: number, octaves = 4): number {
  let val = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i++) {
    val += amp * valueNoise(x * freq, y * freq);
    freq *= 2.02;
    amp *= 0.5;
  }
  return val;
}

function heightFieldToNormalCanvas(
  heights: Float32Array,
  size: number,
  strength: number,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const ym = (y - 1 + size) % size;
      const yp = (y + 1) % size;

      const dx = (heights[y * size + xp] - heights[y * size + xm]) * strength;
      const dy = (heights[yp * size + x] - heights[ym * size + x]) * strength;

      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const textures: THREE.Texture[] = [];

  const configureTex = (
    canvas: HTMLCanvasElement,
    isColor: boolean,
    repeatX = 1,
    repeatY = 1,
  ): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.anisotropy = Math.min(8, maxAnisotropy);
    tex.needsUpdate = true;
    textures.push(tex);
    return tex;
  };

  // 1. Seabed Sand Textures (rippled ocean sand + fine shell mineral grain)
  const sandSize = 256;
  const sandHeights = new Float32Array(sandSize * sandSize);
  const sandAlbedoCanvas = document.createElement('canvas');
  sandAlbedoCanvas.width = sandSize;
  sandAlbedoCanvas.height = sandSize;
  const sandCtx = sandAlbedoCanvas.getContext('2d')!;
  const sandImg = sandCtx.createImageData(sandSize, sandSize);

  const sandRoughCanvas = document.createElement('canvas');
  sandRoughCanvas.width = sandSize;
  sandRoughCanvas.height = sandSize;
  const sandRoughCtx = sandRoughCanvas.getContext('2d')!;
  const sandRoughImg = sandRoughCtx.createImageData(sandSize, sandSize);

  for (let y = 0; y < sandSize; y++) {
    for (let x = 0; x < sandSize; x++) {
      const u = x / sandSize;
      const v = y / sandSize;
      // Seamless-friendly ripple waves + granular fbm
      const ripple =
        Math.sin((u * 8.0 + Math.sin(v * Math.PI * 2) * 0.35) * Math.PI * 2) * 0.5 + 0.5;
      const grain = hash2D(x * 1.37, y * 1.91);
      const patch = fbm(u * 10, v * 10, 3);
      const h = ripple * 0.55 + patch * 0.32 + grain * 0.13;
      sandHeights[y * sandSize + x] = h;

      const idx = (y * sandSize + x) * 4;
      // Natural pale mineral sand tinted slightly cool for underwater depth
      const shade = 0.72 + h * 0.28;
      const shell = grain > 0.96 ? 26 : 0;
      sandImg.data[idx] = Math.min(255, Math.round(138 * shade + shell));
      sandImg.data[idx + 1] = Math.min(255, Math.round(136 * shade + shell));
      sandImg.data[idx + 2] = Math.min(255, Math.round(118 * shade + shell));
      sandImg.data[idx + 3] = 255;

      const roughVal = Math.round(THREE.MathUtils.clamp(210 - h * 35, 145, 242));
      sandRoughImg.data[idx] = roughVal;
      sandRoughImg.data[idx + 1] = roughVal;
      sandRoughImg.data[idx + 2] = roughVal;
      sandRoughImg.data[idx + 3] = 255;
    }
  }
  sandCtx.putImageData(sandImg, 0, 0);
  sandRoughCtx.putImageData(sandRoughImg, 0, 0);
  const sandNormalCanvas = heightFieldToNormalCanvas(sandHeights, sandSize, 2.2);

  const sandAlbedo = configureTex(sandAlbedoCanvas, true, 6, 6);
  const sandNormal = configureTex(sandNormalCanvas, false, 6, 6);
  const sandRoughness = configureTex(sandRoughCanvas, false, 6, 6);

  // 2. Submerged Stone / Mineral Sculpted 404 Texture (weathered travertine + marine patina)
  const stoneSize = 256;
  const stoneHeights = new Float32Array(stoneSize * stoneSize);
  const stoneAlbedoCanvas = document.createElement('canvas');
  stoneAlbedoCanvas.width = stoneSize;
  stoneAlbedoCanvas.height = stoneSize;
  const stoneCtx = stoneAlbedoCanvas.getContext('2d')!;
  const stoneImg = stoneCtx.createImageData(stoneSize, stoneSize);

  const stoneRoughCanvas = document.createElement('canvas');
  stoneRoughCanvas.width = stoneSize;
  stoneRoughCanvas.height = stoneSize;
  const stoneRoughCtx = stoneRoughCanvas.getContext('2d')!;
  const stoneRoughImg = stoneRoughCtx.createImageData(stoneSize, stoneSize);

  for (let y = 0; y < stoneSize; y++) {
    for (let x = 0; x < stoneSize; x++) {
      const u = x / stoneSize;
      const v = y / stoneSize;
      const n1 = fbm(u * 12, v * 12, 4);
      const pitting = hash2D(x * 0.7, y * 0.7);
      const pit = pitting < 0.045 ? -0.22 : 0;
      const h = THREE.MathUtils.clamp(n1 + pit + (pitting - 0.5) * 0.06, 0, 1);
      stoneHeights[y * stoneSize + x] = h;

      const idx = (y * stoneSize + x) * 4;
      // Subtle weathered limestone / brushed mineral slate with organic patina veins
      const algaeMask = THREE.MathUtils.smoothstep(n1, 0.54, 0.78);
      const baseR = 166 * (0.78 + h * 0.28);
      const baseG = 176 * (0.78 + h * 0.28);
      const baseB = 172 * (0.78 + h * 0.28);

      stoneImg.data[idx] = Math.round(THREE.MathUtils.lerp(baseR, 68, algaeMask * 0.42));
      stoneImg.data[idx + 1] = Math.round(THREE.MathUtils.lerp(baseG, 118, algaeMask * 0.42));
      stoneImg.data[idx + 2] = Math.round(THREE.MathUtils.lerp(baseB, 102, algaeMask * 0.42));
      stoneImg.data[idx + 3] = 255;

      const rough = Math.round(THREE.MathUtils.clamp(125 + (1 - h) * 85 + algaeMask * 35, 85, 240));
      stoneRoughImg.data[idx] = rough;
      stoneRoughImg.data[idx + 1] = rough;
      stoneRoughImg.data[idx + 2] = rough;
      stoneRoughImg.data[idx + 3] = 255;
    }
  }
  stoneCtx.putImageData(stoneImg, 0, 0);
  stoneRoughCtx.putImageData(stoneRoughImg, 0, 0);
  const stoneNormalCanvas = heightFieldToNormalCanvas(stoneHeights, stoneSize, 2.8);

  const stoneAlbedo = configureTex(stoneAlbedoCanvas, true, 1, 1);
  const stoneNormal = configureTex(stoneNormalCanvas, false, 1, 1);
  const stoneRoughness = configureTex(stoneRoughCanvas, false, 1, 1);

  // 3. Soft Marine Snow Particle Sprite
  const pCanvas = document.createElement('canvas');
  pCanvas.width = 64;
  pCanvas.height = 64;
  const pCtx = pCanvas.getContext('2d')!;
  const pGrad = pCtx.createRadialGradient(32, 32, 0, 32, 32, 32);
  pGrad.addColorStop(0, 'rgba(225, 248, 255, 1.0)');
  pGrad.addColorStop(0.28, 'rgba(180, 232, 244, 0.7)');
  pGrad.addColorStop(0.7, 'rgba(120, 200, 220, 0.15)');
  pGrad.addColorStop(1, 'rgba(120, 200, 220, 0.0)');
  pCtx.fillStyle = pGrad;
  pCtx.fillRect(0, 0, 64, 64);
  const particleSprite = new THREE.CanvasTexture(pCanvas);
  particleSprite.colorSpace = THREE.SRGBColorSpace;
  particleSprite.needsUpdate = true;
  textures.push(particleSprite);

  // 4. Glossy Micro-Bubble Sprite
  const bCanvas = document.createElement('canvas');
  bCanvas.width = 64;
  bCanvas.height = 64;
  const bCtx = bCanvas.getContext('2d')!;
  const bGrad = bCtx.createRadialGradient(32, 32, 10, 32, 32, 30);
  bGrad.addColorStop(0, 'rgba(200, 245, 255, 0.04)');
  bGrad.addColorStop(0.65, 'rgba(175, 235, 248, 0.24)');
  bGrad.addColorStop(0.88, 'rgba(225, 252, 255, 0.85)');
  bGrad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
  bCtx.fillStyle = bGrad;
  bCtx.beginPath();
  bCtx.arc(32, 32, 30, 0, Math.PI * 2);
  bCtx.fill();

  // Specular highlight crescent
  bCtx.fillStyle = 'rgba(255, 255, 255, 0.92)';
  bCtx.beginPath();
  bCtx.ellipse(22, 20, 6.5, 3.2, -Math.PI / 4, 0, Math.PI * 2);
  bCtx.fill();
  const bubbleSprite = new THREE.CanvasTexture(bCanvas);
  bubbleSprite.colorSpace = THREE.SRGBColorSpace;
  bubbleSprite.needsUpdate = true;
  textures.push(bubbleSprite);

  // 5. Volumetric God-Ray Gradient
  const rCanvas = document.createElement('canvas');
  rCanvas.width = 128;
  rCanvas.height = 256;
  const rCtx = rCanvas.getContext('2d')!;
  const rVert = rCtx.createLinearGradient(0, 0, 0, 256);
  rVert.addColorStop(0, 'rgba(195, 248, 255, 0.55)');
  rVert.addColorStop(0.35, 'rgba(125, 220, 235, 0.25)');
  rVert.addColorStop(0.8, 'rgba(55, 155, 180, 0.06)');
  rVert.addColorStop(1, 'rgba(20, 90, 115, 0.0)');
  rCtx.fillStyle = rVert;
  rCtx.fillRect(0, 0, 128, 256);

  // Multiply by horizontal soft beam falloff
  rCtx.globalCompositeOperation = 'destination-in';
  const rHoriz = rCtx.createLinearGradient(0, 0, 128, 0);
  rHoriz.addColorStop(0, 'rgba(0,0,0,0)');
  rHoriz.addColorStop(0.28, 'rgba(0,0,0,0.65)');
  rHoriz.addColorStop(0.5, 'rgba(0,0,0,1)');
  rHoriz.addColorStop(0.72, 'rgba(0,0,0,0.65)');
  rHoriz.addColorStop(1, 'rgba(0,0,0,0)');
  rCtx.fillStyle = rHoriz;
  rCtx.fillRect(0, 0, 128, 256);

  const rayGradient = new THREE.CanvasTexture(rCanvas);
  rayGradient.colorSpace = THREE.SRGBColorSpace;
  rayGradient.needsUpdate = true;
  textures.push(rayGradient);

  return {
    sandAlbedo,
    sandNormal,
    sandRoughness,
    stoneAlbedo,
    stoneNormal,
    stoneRoughness,
    particleSprite,
    bubbleSprite,
    rayGradient,
    dispose: () => {
      textures.forEach((t) => t.dispose());
    },
  };
}
