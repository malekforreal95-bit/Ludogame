import { STEPS_LAST_OUTER } from './BoardGeometry.ts';
import { getOuterTrackCell, getOuterTrackIndex } from './BoardPath.ts';
import { PlayerColor, PlayerState, TokenState } from './types.ts';

const ALL_COLORS: PlayerColor[] = ['red', 'green', 'yellow', 'blue'];

/**
 * Single source of truth for safe squares and dynamic same-color stack protection.
 * Driven strictly by OUTER_TRACK metadata and live GameState occupancy — never hardcoded in UI.
 */
export function isTrackIndexSafe(trackIndex: number): boolean {
  return getOuterTrackCell(trackIndex).isSafe;
}

export function isTrackIndexStar(trackIndex: number): boolean {
  return getOuterTrackCell(trackIndex).isStar;
}

export function isTrackIndexStartSquare(trackIndex: number): boolean {
  return getOuterTrackCell(trackIndex).startColor !== null;
}

/**
 * Groups all outer-track tokens sitting on `trackIndex` (0..51) strictly by color.
 * Mixed-color tokens on the same square never merge into one stack.
 */
export function getOuterTrackOccupancyByColor(
  players: Record<PlayerColor, PlayerState | null>,
  trackIndex: number
): Record<PlayerColor, TokenState[]> {
  const byColor: Record<PlayerColor, TokenState[]> = {
    red: [],
    green: [],
    yellow: [],
    blue: [],
  };
  for (const color of ALL_COLORS) {
    const player = players[color];
    if (!player) continue;
    for (const token of player.tokens) {
      if (token.steps < 0 || token.steps > STEPS_LAST_OUTER) continue;
      if (getOuterTrackIndex(color, token.steps) === trackIndex) {
        byColor[color].push(token);
      }
    }
  }
  return byColor;
}

/**
 * Dynamic same-color stack rule:
 * >= 2 tokens of the SAME color on the same outer-track square form a protected stack.
 * 0 or 1 token of that color has NO stack protection.
 */
export function isColorStackProtectedAtTrackIndex(
  players: Record<PlayerColor, PlayerState | null>,
  color: PlayerColor,
  trackIndex: number
): boolean {
  const player = players[color];
  if (!player) return false;
  let count = 0;
  for (const token of player.tokens) {
    if (token.steps < 0 || token.steps > STEPS_LAST_OUTER) continue;
    if (getOuterTrackIndex(color, token.steps) === trackIndex) {
      count++;
      if (count >= 2) return true;
    }
  }
  return false;
}

/**
 * Returns true if `token` is currently part of a same-color protected stack (>= 2 same-color tokens)
 * on an outer-track square (0..50). Yard, home column, and goal tokens return false here since
 * they are inherently safe rather than stack-protected.
 */
export function isTokenProtectedByStack(
  players: Record<PlayerColor, PlayerState | null>,
  token: Pick<TokenState, 'color' | 'steps'>
): boolean {
  if (token.steps < 0 || token.steps > STEPS_LAST_OUTER) return false;
  const trackIndex = getOuterTrackIndex(token.color, token.steps);
  if (trackIndex === null) return false;
  return isColorStackProtectedAtTrackIndex(players, token.color, trackIndex);
}

export interface SquareProtectionSummary {
  trackIndex: number;
  isOriginalSafeSquare: boolean;
  countsByColor: Record<PlayerColor, number>;
  protectedStackColors: PlayerColor[];
}

/**
 * Full protection breakdown for an outer-track square (0..51), computed strictly from live occupancy.
 */
export function getSquareProtectionSummary(
  players: Record<PlayerColor, PlayerState | null>,
  trackIndex: number
): SquareProtectionSummary {
  const occupancy = getOuterTrackOccupancyByColor(players, trackIndex);
  const countsByColor: Record<PlayerColor, number> = {
    red: occupancy.red.length,
    green: occupancy.green.length,
    yellow: occupancy.yellow.length,
    blue: occupancy.blue.length,
  };
  const protectedStackColors = ALL_COLORS.filter((c) => countsByColor[c] >= 2);
  return {
    trackIndex,
    isOriginalSafeSquare: isTrackIndexSafe(trackIndex),
    countsByColor,
    protectedStackColors,
  };
}

export function isTokenSafe(
  color: PlayerColor,
  steps: number,
  players?: Record<PlayerColor, PlayerState | null>
): boolean {
  // Yard, Home Column (51..55), and Goal (56) are always immune to capture.
  if (steps < 0 || steps > STEPS_LAST_OUTER) return true;
  const trackIndex = getOuterTrackIndex(color, steps);
  if (trackIndex === null) return true;
  if (isTrackIndexSafe(trackIndex)) return true;
  if (players) {
    return isColorStackProtectedAtTrackIndex(players, color, trackIndex);
  }
  return false;
}

