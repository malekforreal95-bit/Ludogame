import { resolveAssetUrl } from '../config/assetPaths.ts';
import type { PlayerColor } from '../engine/types.ts';
import { DEFAULT_TOKEN_SKIN_ID, type TokenSkinDef } from './types.ts';

/**
 * Scalable Token Skin Registry containing ONLY the 5 authoritative extracted designs
 * from the supplied 5×4 transparent RGBA master sheet (20 PNG assets, 4 exact colors each).
 * Clover (absent from the supplied sheet) and all legacy skins have been completely removed.
 * Additional skins can be registered dynamically via `registerTokenSkin()` without touching GameEngine.
 */
export const TOKEN_SKINS: readonly TokenSkinDef[] = [
  {
    id: 'agaric',
    name: 'Agaric',
    subtitle: 'Spotted Trio',
    accentHex: '#f43f5e',
    variants: {
      red: '/assets/tokens/agaric/agaric_red.png',
      green: '/assets/tokens/agaric/agaric_green.png',
      yellow: '/assets/tokens/agaric/agaric_yellow.png',
      blue: '/assets/tokens/agaric/agaric_blue.png',
    },
    previewAsset: '/assets/tokens/agaric/agaric_yellow.png',
    scale: 1,
    anchor: [0.5, 0.22],
  },
  {
    id: 'alarm',
    name: 'Alarm',
    subtitle: 'Beacon Siren',
    accentHex: '#38bdf8',
    variants: {
      red: '/assets/tokens/alarm/alarm_red.png',
      green: '/assets/tokens/alarm/alarm_green.png',
      yellow: '/assets/tokens/alarm/alarm_yellow.png',
      blue: '/assets/tokens/alarm/alarm_blue.png',
    },
    previewAsset: '/assets/tokens/alarm/alarm_yellow.png',
    scale: 1,
    anchor: [0.5, 0.22],
  },
  {
    id: 'goldbar',
    name: 'Goldbar',
    subtitle: 'Bullion Stack',
    accentHex: '#facc15',
    variants: {
      red: '/assets/tokens/goldbar/goldbar_red.png',
      green: '/assets/tokens/goldbar/goldbar_green.png',
      yellow: '/assets/tokens/goldbar/goldbar_yellow.png',
      blue: '/assets/tokens/goldbar/goldbar_blue.png',
    },
    previewAsset: '/assets/tokens/goldbar/goldbar_yellow.png',
    scale: 1,
    anchor: [0.5, 0.22],
  },
  {
    id: 'scarekro',
    name: 'Scarekro',
    subtitle: 'Harvest Pumpkin',
    accentHex: '#f97316',
    variants: {
      red: '/assets/tokens/scarekro/scarekro_red.png',
      green: '/assets/tokens/scarekro/scarekro_green.png',
      yellow: '/assets/tokens/scarekro/scarekro_yellow.png',
      blue: '/assets/tokens/scarekro/scarekro_blue.png',
    },
    previewAsset: '/assets/tokens/scarekro/scarekro_yellow.png',
    scale: 1,
    anchor: [0.5, 0.22],
  },
  {
    id: 'xmastrain',
    name: 'Xmastrain',
    subtitle: 'Steam Express',
    accentHex: '#fb7185',
    variants: {
      red: '/assets/tokens/xmastrain/xmastrain_red.png',
      green: '/assets/tokens/xmastrain/xmastrain_green.png',
      yellow: '/assets/tokens/xmastrain/xmastrain_yellow.png',
      blue: '/assets/tokens/xmastrain/xmastrain_blue.png',
    },
    previewAsset: '/assets/tokens/xmastrain/xmastrain_yellow.png',
    scale: 1,
    anchor: [0.5, 0.22],
  },
];

const TOKEN_SKIN_MAP = new Map<string, TokenSkinDef>(TOKEN_SKINS.map((s) => [s.id, s]));

/** Always returns a valid TokenSkinDef, safely falling back to DEFAULT_TOKEN_SKIN_ID ('agaric'). */
export function getTokenSkin(skinId?: string | null): TokenSkinDef {
  if (!skinId) return TOKEN_SKIN_MAP.get(DEFAULT_TOKEN_SKIN_ID)!;
  return TOKEN_SKIN_MAP.get(skinId) ?? TOKEN_SKIN_MAP.get(DEFAULT_TOKEN_SKIN_ID)!;
}

/** Returns the exact transparent PNG asset path for a given token skin & player color. */
export function getTokenAssetPath(skinId: string | null | undefined, color: PlayerColor): string {
  const def = getTokenSkin(skinId);
  return resolveAssetUrl(def.variants[color] ?? def.previewAsset);
}

export function isValidTokenSkinId(skinId: unknown): skinId is string {
  return typeof skinId === 'string' && TOKEN_SKIN_MAP.has(skinId);
}

export function registerTokenSkin(def: TokenSkinDef): void {
  TOKEN_SKIN_MAP.set(def.id, def);
}

export function listTokenSkins(): TokenSkinDef[] {
  return Array.from(TOKEN_SKIN_MAP.values());
}
