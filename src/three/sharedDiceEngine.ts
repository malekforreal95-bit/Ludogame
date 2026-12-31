import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { getDiceSkin } from '../skins/diceRegistry.ts';
import { buildDiceSkinAsset, type BuiltDiceSkinAsset } from './diceSkinBuilders.ts';
import { detectSoftwareWebGL, isWebGLAvailable } from './gpuDetect.ts';

/**
 * Shared singleton Three.js 3D Dice Renderer.
 * Renders ANY registered 3D Dice Skin (Classic, video-reconstructed Caravan, Royal Gold, etc.)
 * using ONLY ONE offscreen WebGL context with lazy per-skin asset caching, varied multi-axis
 * throw physics, surface bounce, height-synced contact shadow, and exact landing on the
 * server-authoritative face.
 */

export interface DiceThrowProfile {
  turnsX: number;
  turnsY: number;
  turnsZ: number;
  dirX: number;
  dirY: number;
  dirZ: number;
  launchTiltX: number;
  launchOffsetX: number;
  arcPeak: number;
}

export function createDiceThrowProfile(seed: number, skinId = 'classic'): DiceThrowProfile {
  const skin = getDiceSkin(skinId);
  if (skin.createCustomThrowProfile) {
    return skin.createCustomThrowProfile(seed);
  }
  const minTurns = skin.throwProfileBias?.minTurns ?? 2;
  const arcBonus = skin.throwProfileBias?.arcPeakBonus ?? 0;

  const h = (n: number) => {
    const x = Math.sin(seed * 127.1 + n * 311.7) * 43758.5453123;
    return x - Math.floor(x);
  };
  return {
    turnsX: minTurns + Math.floor(h(1) * 3),
    turnsY: minTurns + Math.floor(h(2) * 2),
    turnsZ: 1 + Math.floor(h(3) * 2),
    dirX: h(4) > 0.5 ? 1 : -1,
    dirY: h(5) > 0.5 ? 1 : -1,
    dirZ: h(6) > 0.5 ? 1 : -1,
    launchTiltX: (h(7) - 0.5) * 0.25,
    launchOffsetX: (h(8) - 0.5) * 0.22,
    arcPeak: 0.56 + arcBonus + h(9) * 0.22,
  };
}

/**
 * Normalized physical elevation curve (0 = resting on table, 1 = peak air height):
 *  - 0.00..0.46: lift-off & high throw arc
 *  - 0.46..0.72: first crisp bounce off the surface
 *  - 0.72..0.88: second smaller bounce
 *  - 0.88..1.00: final settle micro-hop onto resting plane
 */
export function evaluateDiceElevation(progress: number): number {
  const p = Math.min(1, Math.max(0, progress));
  if (p < 0.46) {
    const t = p / 0.46;
    return Math.sin(t * Math.PI);
  }
  if (p < 0.72) {
    const t = (p - 0.46) / 0.26;
    return Math.sin(t * Math.PI) * 0.4;
  }
  if (p < 0.88) {
    const t = (p - 0.72) / 0.16;
    return Math.sin(t * Math.PI) * 0.16;
  }
  const t = (p - 0.88) / 0.12;
  return Math.sin(t * Math.PI) * 0.05;
}

// Exact base rotations so `value` points straight at camera (+Z)
const FACE_EULERS: Record<number, THREE.Euler> = {
  1: new THREE.Euler(0, 0, 0, 'XYZ'),
  6: new THREE.Euler(0, Math.PI, 0, 'XYZ'),
  2: new THREE.Euler(0, -Math.PI / 2, 0, 'XYZ'),
  5: new THREE.Euler(0, Math.PI / 2, 0, 'XYZ'),
  3: new THREE.Euler(Math.PI / 2, 0, 0, 'XYZ'),
  4: new THREE.Euler(-Math.PI / 2, 0, 0, 'XYZ'),
};

// Gentle 3/4 resting bevel tilt so 3D depth & rounded edges are always visible
const REST_TILT_Q = new THREE.Quaternion().setFromEuler(
  new THREE.Euler(0.18, -0.22, 0, 'XYZ')
);

const PIP_COORDS: Record<number, Array<[number, number]>> = {
  1: [[0.5, 0.5]],
  2: [
    [0.27, 0.27],
    [0.73, 0.73],
  ],
  3: [
    [0.27, 0.27],
    [0.5, 0.5],
    [0.73, 0.73],
  ],
  4: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  5: [
    [0.27, 0.27],
    [0.73, 0.27],
    [0.5, 0.5],
    [0.27, 0.73],
    [0.73, 0.73],
  ],
  6: [
    [0.27, 0.22],
    [0.73, 0.22],
    [0.27, 0.5],
    [0.73, 0.5],
    [0.27, 0.78],
    [0.73, 0.78],
  ],
};

function buildShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.48)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

class SharedDiceEngine {
  private renderer: THREE.WebGLRenderer | null = null;
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private shadowMesh: THREE.Mesh | null = null;
  private shadowTex: THREE.CanvasTexture | null = null;
  private shadowGeo: THREE.BufferGeometry | null = null;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private skinAssets = new Map<string, BuiltDiceSkinAsset>();
  private previewCache = new Map<string, string>();
  private maxAniso = 1;
  private renderSize = 160;
  private contextLost = false;
  private failed = false;

  // Reusable scratch math (zero GC per frame)
  private readonly targetQ = new THREE.Quaternion();
  private readonly spinQ = new THREE.Quaternion();
  private readonly spinEuler = new THREE.Euler();

  public ensureInitialized(): boolean {
    if (this.failed || this.contextLost) return false;
    if (this.renderer && this.scene && this.camera) return true;
    if (!isWebGLAvailable()) {
      this.failed = true;
      return false;
    }

    try {
      const isSw = detectSoftwareWebGL();
      const canvas = document.createElement('canvas');
      const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: !isSw,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.12;
      renderer.setPixelRatio(isSw ? 1 : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(this.renderSize, this.renderSize, false);
      renderer.setClearColor(0x000000, 0);

      canvas.addEventListener('webglcontextlost', (e) => {
        e.preventDefault();
        this.contextLost = true;
      });
      canvas.addEventListener('webglcontextrestored', () => {
        this.contextLost = false;
        this.disposeInternal();
      });

      const scene = new THREE.Scene();

      // Studio environment reflections
      const pmrem = new THREE.PMREMGenerator(renderer);
      const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envRT.texture;
      pmrem.dispose();

      // Balanced 3-point warm/cool studio rig
      const hemi = new THREE.HemisphereLight(0xf3e8ff, 0x3b2a58, 1.1);
      scene.add(hemi);

      const key = new THREE.DirectionalLight(0xfff4d6, 2.25);
      key.position.set(3.2, 4.4, 5.2);
      scene.add(key);

      const rim = new THREE.DirectionalLight(0xc4b5fd, 1.2);
      rim.position.set(-3.5, -1.8, 2.5);
      scene.add(rim);

      const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 20);
      camera.position.set(0, 0.25, 3.72);
      camera.lookAt(0, 0, 0);

      // Soft height-synced contact shadow plane beneath the die
      const shadowGeo = new THREE.PlaneGeometry(1.72, 0.72);
      const shadowTex = buildShadowTexture();
      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.7,
      });
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.position.set(0, -0.78, -0.15);
      scene.add(shadowMesh);

      this.maxAniso = renderer.capabilities.getMaxAnisotropy();
      this.renderer = renderer;
      this.scene = scene;
      this.camera = camera;
      this.shadowMesh = shadowMesh;
      this.shadowTex = shadowTex;
      this.shadowGeo = shadowGeo;
      this.envRT = envRT;
      return true;
    } catch {
      this.failed = true;
      return false;
    }
  }

  private getOrBuildSkinAsset(skinId?: string): BuiltDiceSkinAsset | null {
    if (!this.scene) return null;
    const safeId = getDiceSkin(skinId).id;
    let asset = this.skinAssets.get(safeId);
    if (!asset) {
      try {
        asset = buildDiceSkinAsset(safeId, this.maxAniso);
      } catch {
        // Safe fallback to classic if custom skin fails to construct
        if (safeId === 'classic') return null;
        return this.getOrBuildSkinAsset('classic');
      }
      asset.group.visible = false;
      this.scene.add(asset.group);
      this.skinAssets.set(safeId, asset);
    }
    return asset;
  }

  /**
   * Renders the shared 3D rounded die skin into `targetCanvas`:
   *  - When rolling: lift-off, varied multi-axis throw arc, surface bounces, deceleration
   *    converging EXACTLY on `value` at progress = 1.
   *  - At rest: exact authoritative `value` face with crisp 3/4 bevel tilt & soft shadow.
   */
  public drawDieToCanvas(
    targetCanvas: HTMLCanvasElement,
    value: number,
    options: {
      skinId?: string;
      isRolling: boolean;
      rollProgress: number; // 0..1
      settleBounce: number; // 0..1 brief landing pulse
      profile: DiceThrowProfile;
      frontFacing?: boolean;
    }
  ): boolean {
    if (!this.ensureInitialized()) return false;
    const { renderer, scene, camera, shadowMesh } = this;
    if (!renderer || !scene || !camera) return false;

    const activeAsset = this.getOrBuildSkinAsset(options.skinId);
    if (!activeAsset) return false;

    // Show strictly the requested skin mesh
    for (const asset of this.skinAssets.values()) {
      asset.group.visible = asset === activeAsset;
    }
    const dieObj = activeAsset.group;

    const safeVal = value >= 1 && value <= 6 ? value : 1;
    const faceEuler = FACE_EULERS[safeVal];
    if (options.frontFacing) {
      this.targetQ.setFromEuler(faceEuler);
    } else {
      this.targetQ.setFromEuler(faceEuler).premultiply(REST_TILT_Q);
    }

    if (options.isRolling) {
      const p = Math.min(1, Math.max(0, options.rollProgress));
      const { profile } = options;

      // Smooth S-curve acceleration at lift-off transitioning into lively spin & crisp deceleration
      const accel = p < 0.14 ? Math.pow(p / 0.14, 1.8) * 0.16 : 0.16 + 0.84 * (1 - Math.pow(1 - (p - 0.14) / 0.86, 2.65));
      const remaining = 1 - Math.min(1, accel);

      // Subtle micro wobble on final bounce before locking to exact engine face
      const settleWobble = p > 0.72 ? Math.sin((p - 0.72) * Math.PI * 10) * (1 - p) * 0.28 : 0;

      const sx = profile.dirX * Math.PI * 2 * (profile.turnsX + 0.35) * remaining + settleWobble;
      const sy = profile.dirY * Math.PI * 2 * (profile.turnsY + 0.25) * remaining;
      const sz = profile.dirZ * Math.PI * 2 * (profile.turnsZ + 0.15) * remaining - settleWobble * 0.65;
      this.spinEuler.set(sx, sy, sz, 'XYZ');
      this.spinQ.setFromEuler(this.spinEuler);
      dieObj.quaternion.copy(this.targetQ).premultiply(this.spinQ);

      const elev = evaluateDiceElevation(p);
      // Slight anticipation squash at very start of throw
      const squash = p < 0.08 ? 1 - Math.sin((p / 0.08) * Math.PI) * 0.1 : 1;
      dieObj.position.y = elev * (profile.arcPeak * 1.12);
      dieObj.position.x = Math.sin(p * Math.PI * 1.35) * profile.launchOffsetX * (0.35 + remaining * 0.9);
      dieObj.scale.set(
        (1 + elev * 0.16) / Math.sqrt(squash),
        (1 + elev * 0.16) * squash,
        (1 + elev * 0.16) / Math.sqrt(squash)
      );

      if (shadowMesh) {
        const sScale = Math.max(0.38, 1 - elev * 0.52);
        shadowMesh.scale.set(sScale, sScale, 1);
        shadowMesh.position.x = dieObj.position.x * 0.85;
        (shadowMesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0.16, 0.74 - elev * 0.48);
      }
    } else {
      const b = options.settleBounce;
      if (b > 0) {
        const decay = 1 - b;
        const wobbleX = Math.sin(b * Math.PI * 3.5) * decay * 0.11;
        const wobbleZ = Math.cos(b * Math.PI * 3) * decay * 0.08;
        this.spinEuler.set(wobbleX, 0, wobbleZ, 'XYZ');
        this.spinQ.setFromEuler(this.spinEuler);
        dieObj.quaternion.copy(this.targetQ).premultiply(this.spinQ);
        const hopY = Math.sin(b * Math.PI) * 0.14 * decay;
        const bounceScale = 1 + Math.sin(b * Math.PI) * 0.1 * decay;
        dieObj.position.set(0, hopY, 0);
        dieObj.scale.setScalar(bounceScale);
      } else {
        dieObj.quaternion.copy(this.targetQ);
        dieObj.scale.setScalar(1);
        dieObj.position.set(0, 0, 0);
      }

      if (shadowMesh) {
        shadowMesh.scale.set(1, 1, 1);
        shadowMesh.position.x = 0;
        (shadowMesh.material as THREE.MeshBasicMaterial).opacity = 0.68;
      }
    }

    const isFrontFacing = Boolean(options.frontFacing);
    if (isFrontFacing) {
      camera.position.set(0, 0, 2.74);
      camera.lookAt(0, 0, 0);
      if (shadowMesh) shadowMesh.visible = false;
    }

    try {
      renderer.render(scene, camera);
    } finally {
      if (isFrontFacing) {
        camera.position.set(0, 0.25, 3.72);
        camera.lookAt(0, 0, 0);
        if (shadowMesh) shadowMesh.visible = true;
      }
    }

    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return false;
    ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
    ctx.drawImage(renderer.domElement, 0, 0, targetCanvas.width, targetCanvas.height);
    return true;
  }

  /** Generates and caches a crisp 3D preview snapshot URL for CustomizationModal. */
  public getPreviewDataUrl(skinId: string, faceValue = 3): string | null {
    const safeId = getDiceSkin(skinId).id;
    const key = `${safeId}:${faceValue}`;
    const cached = this.previewCache.get(key);
    if (cached) return cached;
    if (typeof document === 'undefined') return null;

    const tmp = document.createElement('canvas');
    tmp.width = 128;
    tmp.height = 128;
    const ok = this.drawDieToCanvas(tmp, faceValue, {
      skinId: safeId,
      isRolling: false,
      rollProgress: 1,
      settleBounce: 0,
      profile: createDiceThrowProfile(1, safeId),
    });
    if (!ok) return null;
    const url = tmp.toDataURL('image/png');
    this.previewCache.set(key, url);
    return url;
  }

  private disposeInternal(): void {
    this.skinAssets.forEach((a) => a.dispose());
    this.skinAssets.clear();
    this.previewCache.clear();
    this.shadowGeo?.dispose();
    this.shadowTex?.dispose();
    this.envRT?.dispose();
    this.renderer?.dispose();
    this.shadowGeo = null;
    this.shadowTex = null;
    this.envRT = null;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.shadowMesh = null;
  }
}

export const sharedDiceEngine = new SharedDiceEngine();

/** Crisp 2D Canvas fallback if WebGL is unavailable on a restricted device. */
export function drawFallbackDie2D(
  canvas: HTMLCanvasElement,
  value: number,
  skinId = 'classic',
  compact = false
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  const pad = w * (compact ? 0.04 : 0.1);
  const size = w - pad * 2;
  const r = size * 0.22;

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = w * 0.12;
  ctx.shadowOffsetY = w * 0.05;
  ctx.fillStyle =
    skinId === 'caravan' ? '#fef3c7' : skinId === 'royal-gold' ? '#1e1b4b' : '#faf8f4';
  ctx.beginPath();
  ctx.roundRect(pad, pad, size, size, r);
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle =
    skinId === 'caravan' ? '#f97316' : skinId === 'royal-gold' ? '#facc15' : 'rgba(0,0,0,0.18)';
  ctx.lineWidth = Math.max(1.5, w * 0.04);
  ctx.beginPath();
  ctx.roundRect(pad, pad, size, size, r);
  ctx.stroke();

  if (skinId === 'caravan') {
    ctx.fillStyle = '#ea580c';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${Math.round(size * 0.6)}px system-ui, sans-serif`;
    ctx.fillText(String(value), w / 2, h / 2 + size * 0.04);
    return;
  }

  const coords = PIP_COORDS[value] ?? PIP_COORDS[1];
  const pipR = value === 1 ? size * 0.12 : size * 0.095;
  ctx.fillStyle =
    skinId === 'royal-gold' ? '#facc15' : value === 1 ? '#dc2626' : '#111827';
  for (const [nx, ny] of coords) {
    ctx.beginPath();
    ctx.arc(pad + nx * size, pad + ny * size, pipR, 0, Math.PI * 2);
    ctx.fill();
  }
}
