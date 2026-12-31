import React, { useEffect, useRef } from 'react';
import { COLOR_THEMES } from '../engine/BoardGeometry.ts';
import type { PlayerColor } from '../engine/types.ts';
import { getDiceSkin } from '../skins/diceRegistry.ts';
import {
  createDiceThrowProfile,
  drawFallbackDie2D,
  sharedDiceEngine,
  type DiceThrowProfile,
} from '../three/sharedDiceEngine.ts';

interface Dice3DProps {
  value: number;
  rolling: boolean;
  canRoll: boolean;
  locked?: boolean;
  color: PlayerColor;
  skinId?: string;
  size?: number;
  onClick?: () => void;
  title?: string;
  /** Synchronized animation callbacks fired on physical throw milestones for Foley audio. */
  onPickup?: () => void;
  onImpact?: () => void;
  onBounce?: () => void;
  onSettle?: (value: number) => void;
}

export const DICE_ROLL_ANIM_MS = 760;
const SETTLE_BOUNCE_MS = 180;

/**
 * Interactive Three.js 3D Die rendered on a transparent floating canvas.
 * Supports ANY registered Dice Skin (Classic, video-reconstructed Caravan, Royal Gold, etc.)
 * with safe automatic fallback to 'classic' and 2D canvas if WebGL is unavailable.
 */
export const Dice3D: React.FC<Dice3DProps> = ({
  value,
  rolling,
  canRoll,
  locked = false,
  color,
  skinId = 'classic',
  size = 62,
  onClick,
  title,
  onPickup,
  onImpact,
  onBounce,
  onSettle,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const seedRef = useRef<number>(Math.floor(Math.random() * 1000) + 1);
  const safeSkin = getDiceSkin(skinId);
  const profileRef = useRef<DiceThrowProfile>(createDiceThrowProfile(seedRef.current, safeSkin.id));
  const prevRollingRef = useRef<boolean>(false);

  const safeValue = value >= 1 && value <= 6 ? value : 1;
  const theme = COLOR_THEMES[color];
  const rollDurationMs = safeSkin.throwProfileBias?.durationMs ?? DICE_ROLL_ANIM_MS;

  const cbRef = useRef({ onPickup, onImpact, onBounce, onSettle });
  useEffect(() => {
    cbRef.current = { onPickup, onImpact, onBounce, onSettle };
  }, [onPickup, onImpact, onBounce, onSettle]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(size * dpr);
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }

    const cancelAnim = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };

    const drawStatic = () => {
      const ok = sharedDiceEngine.drawDieToCanvas(canvas, safeValue, {
        skinId: safeSkin.id,
        isRolling: false,
        rollProgress: 1,
        settleBounce: 0,
        profile: profileRef.current,
      });
      if (!ok) drawFallbackDie2D(canvas, safeValue, safeSkin.id);
    };

    if (rolling) {
      seedRef.current += 1 + Math.floor(Math.random() * 17);
      const profile = createDiceThrowProfile(seedRef.current, safeSkin.id);
      profileRef.current = profile;
      const start = performance.now();
      prevRollingRef.current = true;

      let firedImpact = false;
      let firedBounce1 = false;
      let firedBounce2 = false;

      cbRef.current.onPickup?.();

      const tick = (now: number) => {
        if (document.hidden) {
          rafRef.current = requestAnimationFrame(tick);
          return;
        }
        const progress = Math.min(1, (now - start) / rollDurationMs);

        if (!firedImpact && progress >= 0.46) {
          firedImpact = true;
          cbRef.current.onImpact?.();
        }
        if (!firedBounce1 && progress >= 0.72) {
          firedBounce1 = true;
          cbRef.current.onBounce?.();
        }
        if (!firedBounce2 && progress >= 0.88) {
          firedBounce2 = true;
          cbRef.current.onBounce?.();
        }

        const ok = sharedDiceEngine.drawDieToCanvas(canvas, safeValue, {
          skinId: safeSkin.id,
          isRolling: true,
          rollProgress: progress,
          settleBounce: 0,
          profile,
        });
        if (!ok) {
          drawFallbackDie2D(canvas, safeValue, safeSkin.id);
          return;
        }
        if (progress < 1) {
          rafRef.current = requestAnimationFrame(tick);
        }
      };
      rafRef.current = requestAnimationFrame(tick);
      return cancelAnim;
    }

    if (prevRollingRef.current && !rolling) {
      prevRollingRef.current = false;
      cbRef.current.onSettle?.(safeValue);
      const start = performance.now();
      const tickBounce = (now: number) => {
        const bp = Math.min(1, (now - start) / SETTLE_BOUNCE_MS);
        const ok = sharedDiceEngine.drawDieToCanvas(canvas, safeValue, {
          skinId: safeSkin.id,
          isRolling: false,
          rollProgress: 1,
          settleBounce: bp,
          profile: profileRef.current,
        });
        if (!ok) {
          drawFallbackDie2D(canvas, safeValue, safeSkin.id);
          return;
        }
        if (bp < 1) {
          rafRef.current = requestAnimationFrame(tickBounce);
        } else {
          drawStatic();
        }
      };
      rafRef.current = requestAnimationFrame(tickBounce);
      return cancelAnim;
    }

    drawStatic();
    return cancelAnim;
  }, [safeValue, rolling, size, safeSkin.id, rollDurationMs]);

  return (
    <button
      type="button"
      onClick={canRoll && !rolling && !locked ? onClick : undefined}
      disabled={!canRoll || rolling || locked}
      title={title}
      aria-label={
        canRoll && !locked
          ? `Roll dice (${theme.label})`
          : `${theme.label} dice showing ${safeValue}`
      }
      style={{ width: size, height: size }}
      className={[
        'relative shrink-0 p-0 border-0 bg-transparent rounded-2xl flex items-center justify-center transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-amber-300',
        canRoll && !rolling && !locked
          ? 'cursor-pointer hover:scale-105 active:scale-95 dice-ready-halo'
          : 'cursor-default',
        locked && !rolling ? 'dice-locked-halo' : '',
      ].join(' ')}
    >
      <canvas
        ref={canvasRef}
        style={{ width: size, height: size }}
        className={`block pointer-events-none transition-opacity duration-150 ${
          canRoll || rolling || locked ? 'opacity-100' : 'opacity-80'
        }`}
      />
    </button>
  );
};
