import React, { useEffect, useRef } from 'react';
import { getDiceSkin } from '../skins/diceRegistry.ts';
import {
  createDiceThrowProfile,
  drawFallbackDie2D,
  sharedDiceEngine,
} from '../three/sharedDiceEngine.ts';

interface MiniDieProps {
  value: number;
  skinId?: string;
  size?: number;
}

const STATIC_PROFILE_BY_SKIN = new Map<string, ReturnType<typeof createDiceThrowProfile>>();

function getStaticProfile(skinId: string) {
  let profile = STATIC_PROFILE_BY_SKIN.get(skinId);
  if (!profile) {
    profile = createDiceThrowProfile(1, skinId);
    STATIC_PROFILE_BY_SKIN.set(skinId, profile);
  }
  return profile;
}

/**
 * Crisp front-facing die rendered using the EXACT same shared 3D dice skin engine
 * (and automatic 2D fallback) as the main player die, with clear depth shadow
 * and full face readability. Strictly read-only (pointer-events-none).
 */
export const MiniDie: React.FC<MiniDieProps> = ({ value, skinId = 'classic', size = 32 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const safeSkinId = getDiceSkin(skinId).id;
  const safeValue = value >= 1 && value <= 6 ? value : 1;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const px = Math.round(size * dpr);
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }

    const ok = sharedDiceEngine.drawDieToCanvas(canvas, safeValue, {
      skinId: safeSkinId,
      isRolling: false,
      rollProgress: 1,
      settleBounce: 0,
      profile: getStaticProfile(safeSkinId),
      frontFacing: true,
    });
    if (!ok) {
      drawFallbackDie2D(canvas, safeValue, safeSkinId, true);
    }
  }, [safeValue, safeSkinId, size]);

  return (
    <div
      style={{ width: size, height: size }}
      className="relative shrink-0 flex items-center justify-center rounded-[7px] pointer-events-none"
    >
      <canvas
        ref={canvasRef}
        width={size}
        height={size}
        aria-label={`Dice result ${safeValue}`}
        style={{ width: size, height: size }}
        className="block shrink-0 pointer-events-none drop-shadow-[0_2px_4px_rgba(0,0,0,0.62)]"
      />
    </div>
  );
};
