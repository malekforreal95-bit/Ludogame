import { DEFAULT_DICE_SKIN_ID, type DiceSkinDef } from './types.ts';

/**
 * Extensible Dice Skin Registry.
 * To add a new die in the future, register a new DiceSkinDef entry here and its
 * material/model builder in src/three/diceSkinBuilders.ts — ZERO changes to GameEngine!
 */
export const DICE_SKINS: readonly DiceSkinDef[] = [
  {
    id: 'classic',
    name: 'Classic',
    subtitle: 'Ivory Casino',
    source: 'builtin',
    chipStyle: 'ivory',
    accentHex: '#f5b942',
    bgPreview: 'linear-gradient(135deg, #ffffff 0%, #e5ded2 100%)',
  },
  {
    id: 'caravan',
    name: 'Caravan',
    subtitle: 'Camper 3D',
    source: 'video-reconstructed',
    chipStyle: 'caravan',
    accentHex: '#ff6b2b',
    bgPreview: 'linear-gradient(135deg, #38bdf8 0%, #fef3c7 48%, #f97316 100%)',
    audio: {
      rollClips: [
        '/assets/audio/caravan-roll-1.mp3',
        '/assets/audio/caravan-roll-2.mp3',
        '/assets/audio/caravan-roll-3.mp3',
      ],
    },
    throwProfileBias: {
      minTurns: 3,
      arcPeakBonus: 0.08,
      durationMs: 790,
    },
  },
  {
    id: 'royal-gold',
    name: 'Royal Gold',
    subtitle: 'Obsidian & Gold',
    source: 'builtin',
    chipStyle: 'gold',
    accentHex: '#facc15',
    bgPreview: 'linear-gradient(135deg, #fde047 0%, #1e1b4b 55%, #0f172a 100%)',
  },
];

const DICE_SKIN_MAP = new Map<string, DiceSkinDef>(DICE_SKINS.map((s) => [s.id, s]));

/** Always returns a valid DiceSkinDef, safely falling back to 'classic' if missing. */
export function getDiceSkin(skinId?: string | null): DiceSkinDef {
  if (!skinId) return DICE_SKIN_MAP.get(DEFAULT_DICE_SKIN_ID)!;
  return DICE_SKIN_MAP.get(skinId) ?? DICE_SKIN_MAP.get(DEFAULT_DICE_SKIN_ID)!;
}

export function isValidDiceSkinId(skinId: unknown): skinId is string {
  return typeof skinId === 'string' && DICE_SKIN_MAP.has(skinId);
}

/** Register additional dice skins dynamically at runtime without modifying game logic. */
export function registerDiceSkin(def: DiceSkinDef): void {
  DICE_SKIN_MAP.set(def.id, def);
}
