import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  BOARD_SIZE,
  TEAM_BY_COLOR,
  getOccupancyKey,
  getStackPlacement,
  isTokenProtectedByStack,
  resolveTokenLocation,
  transformPointToView,
} from '../engine/index.ts';
import type { GameState, PlayerColor, Point2D, TokenState } from '../engine/types.ts';
import { getTokenAssetPath, getTokenSkin } from '../skins/tokenRegistry.ts';
import { DEFAULT_TOKEN_SKIN_ID } from '../skins/types.ts';
import { detectSoftwareWebGL, isWebGLAvailable } from './gpuDetect.ts';

export interface TokenAnimOverride {
  key: string; // `${color}:${tokenId}`
  canonicalPoint: Point2D;
  hopHeight: number; // 0..1
  scaleBoost?: number;
  phase?: 'hop' | 'arrow_fade_out' | 'arrow_fade_in';
  opacity?: number;
}

interface BoardTokens3DProps {
  gameState: GameState;
  viewerColor: PlayerColor;
  legalTokenKeys: ReadonlySet<string>;
  selectedTokenKey?: string | null;
  animatedToken: TokenAnimOverride | null;
  interactive: boolean;
  onTokenClick: (color: PlayerColor, tokenId: number) => void;
  onTokenHover?: (tokenKey: string | null) => void;
  onWebGLUnavailable: () => void;
}

interface TokenRig {
  key: string;
  color: PlayerColor;
  tokenId: number;
  root: THREE.Group;
  sprite: THREE.Sprite;
  spriteMat: THREE.SpriteMaterial;
  shadowMesh: THREE.Mesh;
  haloMesh: THREE.Mesh;
  haloMat: THREE.MeshBasicMaterial;
  selectRingMesh: THREE.Mesh;
  selectRingMat: THREE.MeshBasicMaterial;
  stackRingMesh: THREE.Mesh;
  stackRingMat: THREE.MeshBasicMaterial;
  skinId: string;
  assetPath: string;
  currentX: number;
  currentZ: number;
  targetX: number;
  targetZ: number;
  lastSteps: number;
  returnAnim: {
    active: boolean;
    startX: number;
    startZ: number;
    endX: number;
    endZ: number;
    startTime: number;
    durationMs: number;
  } | null;
  finishPopStart: number | null;
}

const CAMERA_TILT_RAD = (22 * Math.PI) / 180;
const COS_TILT = Math.cos(CAMERA_TILT_RAD);
const SIN_TILT = Math.sin(CAMERA_TILT_RAD);
const CAM_DIST = 18;
// Symmetric bleed margin (in canonical grid units) so tall top-row/jumping tokens never clip at board edges
const MARGIN_UNITS = 1.5;
const FRUSTUM_SCALE = (BOARD_SIZE + MARGIN_UNITS * 2) / BOARD_SIZE; // 18 / 15 = 1.2 (matches -10% inset)
// Uniform sprite visual size matching cell size cleanly with full circular base grounded on cell center
const BASE_SPRITE_SIZE = 1.44;
// Bottom-center anchor in normalized sprite space (matches the 256×256 PNG canvas base center)
const SPRITE_ANCHOR_X = 0.5;
const SPRITE_ANCHOR_Y = 0.22;

function createShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0,0,0,0.44)');
  grad.addColorStop(0.55, 'rgba(0,0,0,0.18)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function createBaseGlowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 10, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
  grad.addColorStop(0.42, 'rgba(255, 246, 198, 0.78)');
  grad.addColorStop(0.68, 'rgba(253, 212, 72, 0.42)');
  grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function createSelectionRingTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  ctx.clearRect(0, 0, size, size);
  // Soft outer golden ambient bloom
  const bloom = ctx.createRadialGradient(cx, cy, size * 0.22, cx, cy, size * 0.49);
  bloom.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
  bloom.addColorStop(0.58, 'rgba(253, 224, 71, 0.48)');
  bloom.addColorStop(1, 'rgba(253, 224, 71, 0)');
  ctx.fillStyle = bloom;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.49, 0, Math.PI * 2);
  ctx.fill();
  // Crisp luminous golden halo stroke
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.36, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(253, 224, 71, 0.92)';
  ctx.lineWidth = 7;
  ctx.stroke();
  // Pure white inner highlight ring around circular token base
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.36, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.98)';
  ctx.lineWidth = 3.2;
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

function createStackProtectionTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;
  ctx.clearRect(0, 0, size, size);
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.4, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.4, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(125, 211, 252, 0.45)';
  ctx.lineWidth = 12;
  ctx.stroke();
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Renders the 20 authoritative transparent RGBA PNG token assets inside the existing
 * orthographic WebGL overlay with:
 *  - deduplicated texture caching (each asset loaded ONCE)
 *  - exact pixel-faithful artwork (no procedural simplification or recoloring)
 *  - symmetric unclipped bleed margin around [0..15] with isolated hit-test overlay
 *  - uniform bottom-center anchor aligned squarely on every board cell & yard circle
 *  - grounded contact shadow, soft centered base-glow on legal moves, hop arcs, and arrow disappear/appear transitions
 */
export const BoardTokens3D: React.FC<BoardTokens3DProps> = ({
  gameState,
  viewerColor,
  legalTokenKeys,
  selectedTokenKey = null,
  animatedToken,
  interactive,
  onTokenClick,
  onTokenHover,
  onWebGLUnavailable,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const hitOverlayRef = useRef<HTMLDivElement | null>(null);
  const propsRef = useRef({
    gameState,
    viewerColor,
    legalTokenKeys,
    selectedTokenKey,
    animatedToken,
    interactive,
    onTokenClick,
    onTokenHover,
    onWebGLUnavailable,
  });
  const hoveredKeyRef = useRef<string | null>(null);
  const tokensRef = useRef<Map<string, TokenRig>>(new Map());
  const requestDrawRef = useRef<() => void>(() => {});

  useEffect(() => {
    propsRef.current = {
      gameState,
      viewerColor,
      legalTokenKeys,
      selectedTokenKey,
      animatedToken,
      interactive,
      onTokenClick,
      onTokenHover,
      onWebGLUnavailable,
    };
    requestDrawRef.current();
  }, [gameState, viewerColor, legalTokenKeys, selectedTokenKey, animatedToken, interactive, onTokenClick, onTokenHover, onWebGLUnavailable]);

  useEffect(() => {
    const container = containerRef.current;
    const hitOverlay = hitOverlayRef.current;
    if (!container || !hitOverlay) return;

    if (!isWebGLAvailable()) {
      propsRef.current.onWebGLUnavailable();
      return;
    }

    const isSw = detectSoftwareWebGL();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        alpha: true,
        antialias: !isSw,
        powerPreference: 'high-performance',
      });
    } catch {
      propsRef.current.onWebGLUnavailable();
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setPixelRatio(isSw ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.pointerEvents = 'none';
    container.appendChild(canvas);

    let contextLost = false;
    const onContextLost = (e: Event) => {
      e.preventDefault();
      contextLost = true;
    };
    const onContextRestored = () => {
      contextLost = false;
      requestDrawRef.current();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();

    // Expanded orthographic projection: [0..15] maps strictly inside center 10/12 of expanded canvas,
    // leaving 1.5 grid units of unclipped headroom on all 4 sides!
    const half = BOARD_SIZE / 2;
    const frustumHalf = half * FRUSTUM_SCALE;
    const camera = new THREE.OrthographicCamera(
      -frustumHalf,
      frustumHalf,
      frustumHalf * COS_TILT,
      -frustumHalf * COS_TILT,
      0.1,
      60
    );
    camera.position.set(half, CAM_DIST * COS_TILT, half + CAM_DIST * SIN_TILT);
    camera.lookAt(half, 0, half);
    camera.updateProjectionMatrix();

    // Shared geometries & soft radial textures
    const shadowGeo = new THREE.PlaneGeometry(1.04, 1.04);
    shadowGeo.rotateX(-Math.PI / 2);
    const haloGeo = new THREE.PlaneGeometry(1.26, 1.26);
    haloGeo.rotateX(-Math.PI / 2);
    const shadowTex = createShadowTexture();
    const baseGlowTex = createBaseGlowTexture();
    const selectRingTex = createSelectionRingTexture();
    const stackProtectTex = createStackProtectionTexture();

    // Deduplicated Texture Cache — every PNG loaded ONCE and reused across all 16 tokens
    const loader = new THREE.TextureLoader();
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textureCache = new Map<string, THREE.Texture>();
    let isDisposed = false;

    const getTexture = (assetPath: string): THREE.Texture => {
      let tex = textureCache.get(assetPath);
      if (!tex) {
        tex = loader.load(
          assetPath,
          () => {
            if (!isDisposed) requestDrawRef.current();
          },
          undefined,
          () => {
            const fallbackPath = getTokenAssetPath(DEFAULT_TOKEN_SKIN_ID, 'yellow');
            if (assetPath !== fallbackPath) {
              console.warn(`[TokenSkin] Failed to load asset: ${assetPath}`);
            }
          }
        );
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = Math.min(8, maxAniso);
        textureCache.set(assetPath, tex);
      }
      return tex;
    };

    const tokens = tokensRef.current;
    tokens.clear();

    const getOrCreateToken = (
      color: PlayerColor,
      tokenId: number,
      x: number,
      z: number,
      steps: number,
      skinId: string
    ): TokenRig => {
      const key = `${color}:${tokenId}`;
      const safeSkinId = getTokenSkin(skinId).id;
      const assetPath = getTokenAssetPath(safeSkinId, color);
      const existing = tokens.get(key);
      if (existing) {
        if (existing.assetPath !== assetPath) {
          existing.spriteMat.map = getTexture(assetPath);
          existing.spriteMat.needsUpdate = true;
          existing.skinId = safeSkinId;
          existing.assetPath = assetPath;
        }
        return existing;
      }

      const root = new THREE.Group();
      root.position.set(x, 0, z);

      // Ground contact shadow plane
      const shadowMat = new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      });
      const shadowMesh = new THREE.Mesh(shadowGeo, shadowMat);
      shadowMesh.position.y = 0.008;
      root.add(shadowMesh);

      // Soft centered base glow beneath circular token base
      const haloMat = new THREE.MeshBasicMaterial({
        map: baseGlowTex,
        color: 0xfffbeb,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const haloMesh = new THREE.Mesh(haloGeo, haloMat);
      haloMesh.position.y = 0.012;
      root.add(haloMesh);

      // Luminous crisp white-and-gold circular ring for selected & legal token base
      const selectRingMat = new THREE.MeshBasicMaterial({
        map: selectRingTex,
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const selectRingMesh = new THREE.Mesh(haloGeo, selectRingMat);
      selectRingMesh.position.y = 0.015;
      root.add(selectRingMesh);

      // Subtle protection ring beneath tokens in a >=2 same-color stack on the outer track
      const stackRingMat = new THREE.MeshBasicMaterial({
        map: stackProtectTex,
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const stackRingMesh = new THREE.Mesh(haloGeo, stackRingMat);
      stackRingMesh.position.y = 0.011;
      root.add(stackRingMesh);

      // Exact pixel-faithful transparent PNG sprite anchored at bottom-center
      const spriteMat = new THREE.SpriteMaterial({
        map: getTexture(assetPath),
        transparent: true,
        opacity: 1,
        alphaTest: 0.005,
        depthTest: false,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(spriteMat);
      sprite.center.set(SPRITE_ANCHOR_X, SPRITE_ANCHOR_Y);
      sprite.position.set(0, 0.02, 0);
      sprite.scale.set(BASE_SPRITE_SIZE, BASE_SPRITE_SIZE, 1);
      root.add(sprite);

      scene.add(root);

      const rig: TokenRig = {
        key,
        color,
        tokenId,
        root,
        sprite,
        spriteMat,
        shadowMesh,
        haloMesh,
        haloMat,
        selectRingMesh,
        selectRingMat,
        stackRingMesh,
        stackRingMat,
        skinId: safeSkinId,
        assetPath,
        currentX: x,
        currentZ: z,
        targetX: x,
        targetZ: z,
        lastSteps: steps,
        returnAnim: null,
        finishPopStart: null,
      };
      tokens.set(key, rig);
      return rig;
    };

    const syncSize = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      renderer.setSize(rect.width, rect.height, false);
    };
    syncSize();

    const resizeObs = new ResizeObserver(() => {
      syncSize();
      requestDrawRef.current();
    });
    resizeObs.observe(container);

    let frameId = 0;
    let lastTime = performance.now();
    let activeLoopRunning = false;

    const tick = (now: number) => {
      if (isDisposed) return;
      if (contextLost || document.hidden) {
        activeLoopRunning = false;
        return;
      }

      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      const {
        gameState: gs,
        viewerColor: vc,
        legalTokenKeys: legals,
        selectedTokenKey: selectedKey,
        animatedToken: anim,
        interactive: canInteract,
      } = propsRef.current;

      const allTokens: TokenState[] = [];
      for (const c of gs.turnOrder) {
        const p = gs.players[c];
        if (!p) continue;
        for (const t of p.tokens) allTokens.push(t);
      }

      const activeKeys = new Set<string>();
      const groups = new Map<string, TokenState[]>();
      for (const t of allTokens) {
        const k = `${t.color}:${t.id}`;
        activeKeys.add(k);
        if (anim && anim.key === k) continue;
        const gk = getOccupancyKey(t);
        const arr = groups.get(gk) ?? [];
        arr.push(t);
        groups.set(gk, arr);
      }

      for (const [k, rig] of tokens.entries()) {
        rig.root.visible = activeKeys.has(k);
      }

      let needsMoreFrames = false;

      for (const group of groups.values()) {
        group.forEach((tok, idx) => {
          const loc = resolveTokenLocation(tok.color, tok.id, tok.steps);
          const vp = transformPointToView(loc.center, vc);
          const placement = getStackPlacement(idx, group.length);
          const tx = vp.x + placement.offsetX;
          const tz = vp.y + placement.offsetY;
          const owner = gs.players[tok.color];
          // Bots strictly use default token skin ('agaric')
          const skinId = owner && !owner.isBot ? owner.tokenSkinId ?? DEFAULT_TOKEN_SKIN_ID : DEFAULT_TOKEN_SKIN_ID;
          const rig = getOrCreateToken(tok.color, tok.id, tx, tz, tok.steps, skinId);

          // Detect capture return (steps jumped from >= 0 back to -1)
          if (rig.lastSteps >= 0 && tok.steps === -1) {
            rig.returnAnim = {
              active: true,
              startX: rig.currentX,
              startZ: rig.currentZ,
              endX: tx,
              endZ: tz,
              startTime: now,
              durationMs: 460,
            };
          }
          // Detect individual goal arrival pop (triggered once on transition <56 -> 56)
          if (rig.lastSteps < 56 && tok.steps === 56) {
            rig.finishPopStart = now;
          }
          rig.lastSteps = tok.steps;
          rig.targetX = tx;
          rig.targetZ = tz;

          const baseSize = BASE_SPRITE_SIZE * placement.scale * getTokenSkin(rig.skinId).scale;
          let liftY = 0;
          let scaleX = baseSize;
          let scaleY = baseSize;
          let rotZ = 0;

          if (rig.returnAnim?.active) {
            const p = Math.min(1, (now - rig.returnAnim.startTime) / rig.returnAnim.durationMs);
            const reactPhase = p < 0.14 ? p / 0.14 : 1;
            const glide = p < 0.14 ? 0 : (p - 0.14) / 0.86;
            const ease = 1 - Math.pow(1 - glide, 2.2);
            rig.currentX = THREE.MathUtils.lerp(rig.returnAnim.startX, rig.returnAnim.endX, ease);
            rig.currentZ = THREE.MathUtils.lerp(rig.returnAnim.startZ, rig.returnAnim.endZ, ease);
            const jolt = p < 0.14 ? Math.sin(reactPhase * Math.PI) * 0.18 : 0;
            liftY = jolt + Math.sin(glide * Math.PI) * 1.05;
            const glideScale = 1 - Math.sin(glide * Math.PI) * 0.12;
            const landBounce = p > 0.88 ? 1 + Math.sin(((p - 0.88) / 0.12) * Math.PI) * 0.1 : 1;
            scaleX = baseSize * glideScale * landBounce;
            scaleY = baseSize * glideScale * (p > 0.88 ? 1.94 - landBounce * 0.94 : 1);
            rotZ = Math.sin(glide * Math.PI * 2) * (1 - p) * 0.14;
            if (p >= 1) rig.returnAnim = null;
            else needsMoreFrames = true;
          } else {
            rig.currentX = THREE.MathUtils.damp(rig.currentX, rig.targetX, 16, dt);
            rig.currentZ = THREE.MathUtils.damp(rig.currentZ, rig.targetZ, 16, dt);
            if (
              Math.abs(rig.currentX - rig.targetX) > 0.004 ||
              Math.abs(rig.currentZ - rig.targetZ) > 0.004
            ) {
              needsMoreFrames = true;
            }
          }

          let showFinishGlow = false;
          if (rig.finishPopStart !== null) {
            const fp = Math.min(1, (now - rig.finishPopStart) / 720);
            liftY += Math.sin(fp * Math.PI) * 0.45;
            const pop = 1 + Math.sin(fp * Math.PI) * 0.18;
            scaleX = baseSize * pop;
            scaleY = baseSize * pop;
            showFinishGlow = true;
            if (fp >= 1) rig.finishPopStart = null;
            else needsMoreFrames = true;
          }

          const isGameVictoryToken =
            gs.phase === 'GAME_OVER' &&
            tok.finished &&
            (gs.mode === 'teams'
              ? gs.winnerTeam !== null && TEAM_BY_COLOR[tok.color] === gs.winnerTeam
              : gs.winnerColor === tok.color);

          const isLegal = canInteract && legals.has(rig.key);
          const hasAnySelection = Boolean(selectedKey && canInteract && legals.has(selectedKey));
          const isSelected = hasAnySelection && selectedKey === rig.key;
          const isHovered = isLegal && hoveredKeyRef.current === rig.key;
          const isStackProtected = isTokenProtectedByStack(gs.players, tok);

          if (isStackProtected) {
            rig.stackRingMat.opacity = 0.56;
            const ringScale = 0.86 * Math.max(0.72, placement.scale);
            rig.stackRingMesh.scale.set(ringScale, 1, ringScale);
          } else {
            rig.stackRingMat.opacity = 0;
          }

          if (isSelected) {
            // Selected token ONLY: luminous pulsing white-and-gold circular ring + soft ambient glow + slight lift
            const pulse = 0.5 + 0.5 * Math.sin(now * 0.0072);
            rig.haloMat.opacity = 0.74 + pulse * 0.24;
            const hScale = (1.16 + pulse * 0.1) * Math.max(0.86, placement.scale);
            rig.haloMesh.scale.set(hScale, 1, hScale);

            rig.selectRingMat.opacity = 0.88 + pulse * 0.12;
            const rScale = (1.08 + pulse * 0.09) * Math.max(0.88, placement.scale);
            rig.selectRingMesh.scale.set(rScale, 1, rScale);

            liftY += 0.2 + pulse * 0.045;
            scaleX *= 1.07;
            scaleY *= 1.07;
            needsMoreFrames = true;
          } else if (isLegal && !hasAnySelection) {
            // No token selected yet: gentle circular white-gold glow beneath each movable token
            const pulse = 0.5 + 0.5 * Math.sin(now * 0.0052);
            rig.haloMat.opacity = (isHovered ? 0.68 : 0.48) + pulse * 0.26;
            const hScale = (isHovered ? 1.06 : 0.96 + pulse * 0.08) * Math.max(0.84, placement.scale);
            rig.haloMesh.scale.set(hScale, 1, hScale);

            rig.selectRingMat.opacity = (isHovered ? 0.72 : 0.42) + pulse * 0.22;
            const rScale = (isHovered ? 1.01 : 0.94 + pulse * 0.06) * Math.max(0.82, placement.scale);
            rig.selectRingMesh.scale.set(rScale, 1, rScale);

            if (isHovered) {
              liftY += 0.14;
              scaleX *= 1.04;
              scaleY *= 1.04;
            }
            needsMoreFrames = true;
          } else if (showFinishGlow || isGameVictoryToken) {
            const pulse = 0.5 + 0.5 * Math.sin(now * 0.0055);
            rig.haloMat.opacity = showFinishGlow ? 0.56 : 0.34 + pulse * 0.26;
            const hScale = (showFinishGlow ? 1.08 : 0.98) + pulse * 0.08;
            rig.haloMesh.scale.set(hScale, 1, hScale);
            rig.selectRingMat.opacity = 0;
            needsMoreFrames = true;
          } else {
            rig.haloMat.opacity = 0;
            rig.selectRingMat.opacity = 0;
          }

          rig.root.position.set(rig.currentX, 0, rig.currentZ);
          rig.sprite.position.y = 0.02 + liftY;
          rig.sprite.scale.set(scaleX, scaleY, 1);
          rig.spriteMat.opacity = 1;
          rig.spriteMat.rotation = rotZ;
          rig.sprite.renderOrder =
            (rig.returnAnim?.active ? 900 : 0) +
            (isSelected ? 520 : isLegal ? 400 : 0) +
            Math.round(rig.currentZ * 20) +
            idx;

          const shScale = Math.max(0.45, placement.scale * (isSelected ? 1.06 - liftY * 0.12 : 1 - liftY * 0.22));
          rig.shadowMesh.scale.set(shScale, 1, shScale);
          (rig.shadowMesh.material as THREE.MeshBasicMaterial).opacity = Math.max(
            0.2,
            (isSelected ? 0.72 : 0.62) - liftY * 0.2
          );
        });
      }

      // Actively animating token (hop OR arrow disappear/appear teleport transition)
      if (anim) {
        const [colorStr, idStr] = anim.key.split(':');
        const tok = allTokens.find((t) => t.color === colorStr && t.id === Number(idStr));
        if (tok) {
          const vp = transformPointToView(anim.canonicalPoint, vc);
          const owner = gs.players[tok.color];
          const skinId = owner && !owner.isBot ? owner.tokenSkinId ?? DEFAULT_TOKEN_SKIN_ID : DEFAULT_TOKEN_SKIN_ID;
          const rig = getOrCreateToken(tok.color, tok.id, vp.x, vp.y, tok.steps, skinId);
          rig.returnAnim = null;

          const isArrowTeleport =
            anim.phase === 'arrow_fade_out' || anim.phase === 'arrow_fade_in';

          if (isArrowTeleport) {
            // Strictly stay pinned at fromPoint during disappear and snap directly to toPoint before appear
            rig.currentX = vp.x;
            rig.currentZ = vp.y;
          } else {
            rig.currentX = THREE.MathUtils.damp(rig.currentX, vp.x, 24, dt);
            rig.currentZ = THREE.MathUtils.damp(rig.currentZ, vp.y, 24, dt);
          }
          rig.targetX = vp.x;
          rig.targetZ = vp.y;

          const tokenOpacity = Math.max(0, Math.min(1, anim.opacity ?? 1));
          const liftY = anim.hopHeight * 0.85;
          const sb = (anim.scaleBoost ?? 1.0) * BASE_SPRITE_SIZE;
          const sy = sb * (1 + anim.hopHeight * 0.1 - (1 - anim.hopHeight) * 0.03);
          const sx = sb * (1 - anim.hopHeight * 0.04 + (1 - anim.hopHeight) * 0.02);

          rig.root.position.set(rig.currentX, 0, rig.currentZ);
          rig.sprite.position.y = 0.02 + liftY;
          rig.sprite.scale.set(sx, sy, 1);
          rig.spriteMat.opacity = tokenOpacity;
          rig.spriteMat.rotation = 0;
          rig.sprite.renderOrder = 1000;

          rig.selectRingMat.opacity = 0;
          if (anim.phase === 'arrow_fade_in' && tokenOpacity > 0.08) {
            rig.haloMat.opacity = (1 - tokenOpacity) * 0.55 + 0.14;
            rig.haloMesh.scale.set(1.05, 1, 1.05);
          } else {
            rig.haloMat.opacity = 0;
          }

          const shScale = Math.max(0.45, 1 - liftY * 0.28);
          rig.shadowMesh.scale.set(shScale, 1, shScale);
          (rig.shadowMesh.material as THREE.MeshBasicMaterial).opacity =
            Math.max(0.2, 0.65 - liftY * 0.28) * tokenOpacity;
          needsMoreFrames = true;
        }
      }

      renderer.render(scene, camera);

      if (needsMoreFrames && !isDisposed) {
        frameId = requestAnimationFrame(tick);
      } else {
        activeLoopRunning = false;
      }
    };

    const scheduleFrame = () => {
      if (isDisposed || contextLost || document.hidden || activeLoopRunning) return;
      activeLoopRunning = true;
      lastTime = performance.now();
      frameId = requestAnimationFrame(tick);
    };

    requestDrawRef.current = scheduleFrame;
    scheduleFrame();

    const onVisibility = () => {
      if (!document.hidden) scheduleFrame();
    };
    document.addEventListener('visibilitychange', onVisibility);

    // Hit-testing locked strictly to [0..15]x[0..15] overlay so expanded WebGL canvas never steals outer clicks
    const findClosestLegalToken = (clientX: number, clientY: number): TokenRig | null => {
      const { interactive: canInteract, legalTokenKeys: legals } = propsRef.current;
      if (!canInteract || legals.size === 0) return null;
      const rect = hitOverlay.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const bx = ((clientX - rect.left) / rect.width) * BOARD_SIZE;
      const bz = ((clientY - rect.top) / rect.height) * BOARD_SIZE;

      let best: TokenRig | null = null;
      let bestDist = 0.88;

      for (const rig of tokens.values()) {
        if (!rig.root.visible || !legals.has(rig.key)) continue;
        const dx = rig.currentX - bx;
        const dz = rig.currentZ - 0.16 - bz;
        const d = Math.hypot(dx, dz);
        if (d < bestDist) {
          bestDist = d;
          best = rig;
        }
      }
      return best;
    };

    const onPointerMove = (e: PointerEvent) => {
      const hit = findClosestLegalToken(e.clientX, e.clientY);
      const nextHover = hit ? hit.key : null;
      if (nextHover !== hoveredKeyRef.current) {
        hoveredKeyRef.current = nextHover;
        hitOverlay.style.cursor = nextHover ? 'pointer' : 'default';
        propsRef.current.onTokenHover?.(nextHover);
        scheduleFrame();
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      const hit = findClosestLegalToken(e.clientX, e.clientY);
      if (hit) {
        e.preventDefault();
        propsRef.current.onTokenClick(hit.color, hit.tokenId);
      }
    };

    const onPointerLeave = () => {
      if (hoveredKeyRef.current !== null) {
        hoveredKeyRef.current = null;
        hitOverlay.style.cursor = 'default';
        propsRef.current.onTokenHover?.(null);
        scheduleFrame();
      }
    };

    hitOverlay.addEventListener('pointermove', onPointerMove);
    hitOverlay.addEventListener('pointerdown', onPointerDown);
    hitOverlay.addEventListener('pointerleave', onPointerLeave);

    return () => {
      isDisposed = true;
      cancelAnimationFrame(frameId);
      resizeObs.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      hitOverlay.removeEventListener('pointermove', onPointerMove);
      hitOverlay.removeEventListener('pointerdown', onPointerDown);
      hitOverlay.removeEventListener('pointerleave', onPointerLeave);

      tokens.forEach((rig) => {
        rig.spriteMat.dispose();
        (rig.shadowMesh.material as THREE.Material).dispose();
        rig.haloMat.dispose();
        rig.selectRingMat.dispose();
        rig.stackRingMat.dispose();
        scene.remove(rig.root);
      });
      tokens.clear();
      textureCache.forEach((tex) => tex.dispose());
      textureCache.clear();
      shadowGeo.dispose();
      haloGeo.dispose();
      shadowTex.dispose();
      baseGlowTex.dispose();
      selectRingTex.dispose();
      stackProtectTex.dispose();
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  return (
    <>
      <div
        ref={containerRef}
        className="pointer-events-none absolute z-20"
        style={{ inset: '-10%' }}
        aria-hidden="true"
      />
      <div
        ref={hitOverlayRef}
        className="absolute inset-0 z-20 pointer-events-auto"
        aria-label="Tokens overlay"
      />
    </>
  );
};

export default BoardTokens3D;
