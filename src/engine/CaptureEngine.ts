import { STEPS_IN_YARD, STEPS_LAST_OUTER, TEAM_BY_COLOR } from './BoardGeometry.ts';
import { getOuterTrackIndex } from './BoardPath.ts';
import { getOuterTrackOccupancyByColor, isTrackIndexSafe } from './SafeZoneManager.ts';
import { GameMode, PlayerColor, PlayerState } from './types.ts';

export interface CaptureTarget {
  color: PlayerColor;
  tokenId: number;
}

/**
 * Determines which opponent tokens (if any) would be captured when `attackerColor`
 * lands on canonical progress `destinationSteps`.
 * Respects:
 *   1. Safe zones (start squares + stars + home columns + goal)
 *   2. Team mode teammate protection (2v2 teammates cannot capture each other)
 *   3. Dynamic same-color stack protection:
 *      - Evaluated strictly per opponent color independently.
 *      - >= 2 tokens of the SAME color on the destination square form a protected stack (immune to capture).
 *      - Strictly 1 vulnerable opponent token of a given color is capturable (even alongside a protected stack of another color).
 */
export function findCapturableTokens(
  players: Record<PlayerColor, PlayerState | null>,
  mode: GameMode,
  attackerColor: PlayerColor,
  destinationSteps: number
): CaptureTarget[] {
  // Captures only happen on outer track (0..50)
  if (destinationSteps < 0 || destinationSteps > STEPS_LAST_OUTER) return [];

  const targetTrackIndex = getOuterTrackIndex(attackerColor, destinationSteps);
  if (targetTrackIndex === null) return [];

  // Safe squares strictly prevent capture
  if (isTrackIndexSafe(targetTrackIndex)) return [];

  const attackerTeam = TEAM_BY_COLOR[attackerColor];
  const occupancyByColor = getOuterTrackOccupancyByColor(players, targetTrackIndex);
  const targets: CaptureTarget[] = [];

  for (const color of ['red', 'green', 'yellow', 'blue'] as PlayerColor[]) {
    if (color === attackerColor) continue;
    const player = players[color];
    if (!player) continue;

    // In 2v2 Team mode, teammates never capture each other
    if (mode === 'teams' && TEAM_BY_COLOR[color] === attackerTeam) continue;

    const sameColorTokensAtDest = occupancyByColor[color];
    // Dynamic Stack Protection: 2+ same-color tokens are protected; only a lone token (=== 1) is capturable!
    if (sameColorTokensAtDest.length === 1) {
      targets.push({ color, tokenId: sameColorTokensAtDest[0].id });
    }
  }

  return targets;
}

/**
 * Returns cloned player map with captured tokens reset back to STEPS_IN_YARD (-1)
 * and player capture statistics updated cleanly.
 */
export function applyCaptures(
  players: Record<PlayerColor, PlayerState | null>,
  attackerColor: PlayerColor,
  targets: CaptureTarget[]
): Record<PlayerColor, PlayerState | null> {
  if (targets.length === 0) return players;

  const next: Record<PlayerColor, PlayerState | null> = { ...players };

  for (const target of targets) {
    const victim = next[target.color];
    if (!victim) continue;
    next[target.color] = {
      ...victim,
      tokens: victim.tokens.map((t) =>
        t.id === target.tokenId ? { ...t, steps: STEPS_IN_YARD, finished: false } : t
      ),
      stats: {
        ...victim.stats,
        capturedByOthers: victim.stats.capturedByOthers + 1,
      },
    };
  }

  const attacker = next[attackerColor];
  if (attacker) {
    next[attackerColor] = {
      ...attacker,
      stats: {
        ...attacker.stats,
        captures: attacker.stats.captures + targets.length,
      },
    };
  }

  return next;
}
