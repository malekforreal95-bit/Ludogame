import { getDiceSkin } from './diceRegistry.ts';
import { getTokenSkin } from './tokenRegistry.ts';
import {
  DEFAULT_DICE_SKIN_ID,
  DEFAULT_TOKEN_SKIN_ID,
  type PlayerCustomization,
} from './types.ts';

const STORAGE_KEY = 'ludo_engine_player_skins_v1';

type SkinStore = Record<string, PlayerCustomization>;

function normalizeProfileKey(playerKey: string): string {
  return playerKey.trim().toLowerCase().slice(0, 48) || 'local-player';
}

function readStore(): SkinStore {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as SkinStore;
  } catch {
    return {};
  }
}

function writeStore(store: SkinStore): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Ignore storage quota/privacy failures gracefully
  }
}

export function loadPlayerCustomization(playerKey = 'local-player'): PlayerCustomization {
  const store = readStore();
  const key = normalizeProfileKey(playerKey);
  const entry = store[key];
  if (!entry) {
    return {
      diceSkinId: DEFAULT_DICE_SKIN_ID,
      tokenSkinId: DEFAULT_TOKEN_SKIN_ID,
    };
  }
  // Safe validation with automatic fallback to classic if a skin is missing/removed
  return {
    diceSkinId: getDiceSkin(entry.diceSkinId).id,
    tokenSkinId: getTokenSkin(entry.tokenSkinId).id,
  };
}

export function savePlayerCustomization(
  customization: PlayerCustomization,
  playerKey = 'local-player'
): PlayerCustomization {
  const validated: PlayerCustomization = {
    diceSkinId: getDiceSkin(customization.diceSkinId).id,
    tokenSkinId: getTokenSkin(customization.tokenSkinId).id,
  };
  const store = readStore();
  store[normalizeProfileKey(playerKey)] = validated;
  writeStore(store);
  return validated;
}
