import type { PlayerColor } from '../engine/types.ts';
import type { DiceThrowProfile } from '../three/sharedDiceEngine.ts';

export type DiceSkinId = 'classic' | 'caravan' | 'royal-gold' | (string & {});
export type TokenSkinId =
  | 'agaric'
  | 'alarm'
  | 'goldbar'
  | 'scarekro'
  | 'xmastrain'
  | (string & {});

export interface DiceSkinAudioSet {
  /** Real recorded roll/rattle MP3 files (empty = use default Kenney Foley) */
  rollClips?: string[];
  pickupClip?: string;
  settleClip?: string;
}

export interface DiceSkinDef {
  id: string;
  name: string;
  subtitle: string;
  source: 'builtin' | 'video-reconstructed';
  /** Face label style for miniature accumulated-roll chips & previews */
  chipStyle: 'ivory' | 'caravan' | 'gold';
  accentHex: string;
  bgPreview: string;
  audio?: DiceSkinAudioSet;
  throwProfileBias?: Partial<{
    minTurns: number;
    arcPeakBonus: number;
    durationMs: number;
  }>;
  createCustomThrowProfile?: (seed: number) => DiceThrowProfile;
}

export interface TokenSkinDef {
  id: string;
  name: string;
  subtitle: string;
  accentHex: string;
  /** Exact extracted transparent PNG asset paths for all 4 player colors */
  variants: Record<PlayerColor, string>;
  /** Default preview image path (e.g., yellow or red showcase variant) */
  previewAsset: string;
  /** Uniform display scale multiplier keeping identical board cell footprint */
  scale: number;
  /** Bottom-center normalized UV anchor ([0.5, 0] = bottom-center of base) */
  anchor: [number, number];
}

export interface PlayerCustomization {
  diceSkinId: string;
  tokenSkinId: string;
}

export const DEFAULT_DICE_SKIN_ID = 'classic';
export const DEFAULT_TOKEN_SKIN_ID = 'agaric';
