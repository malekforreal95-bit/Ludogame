import { TEAM_BY_COLOR, TOKENS_PER_PLAYER } from './BoardGeometry.ts';
import { GameMode, PlayerColor, PlayerState, TeamId } from './types.ts';

export interface WinCheckResult {
  hasWinner: boolean;
  winnerColor: PlayerColor | null;
  winnerTeam: TeamId | null;
}

export function countFinishedTokens(player: PlayerState | null): number {
  if (!player) return 0;
  return player.tokens.reduce((sum, t) => sum + (t.finished ? 1 : 0), 0);
}

/**
 * Checks win conditions strictly:
 * - Classic FFA: First player with all 4 tokens finished wins.
 * - 2 vs 2 Teams: First team where BOTH teammates have all 4 tokens finished (8/8) wins.
 */
export function checkWinCondition(
  players: Record<PlayerColor, PlayerState | null>,
  mode: GameMode,
  lastActor: PlayerColor
): WinCheckResult {
  if (mode === 'teams') {
    for (const team of [1, 2] as TeamId[]) {
      const teamPlayers = (['red', 'yellow', 'green', 'blue'] as PlayerColor[])
        .map((c) => players[c])
        .filter((p): p is PlayerState => p !== null && TEAM_BY_COLOR[p.color] === team);

      if (
        teamPlayers.length === 2 &&
        teamPlayers.every((p) => countFinishedTokens(p) === TOKENS_PER_PLAYER)
      ) {
        return {
          hasWinner: true,
          winnerColor: lastActor,
          winnerTeam: team,
        };
      }
    }
    return { hasWinner: false, winnerColor: null, winnerTeam: null };
  }

  // Classic / 2P FFA
  const actor = players[lastActor];
  if (actor && countFinishedTokens(actor) === TOKENS_PER_PLAYER) {
    return {
      hasWinner: true,
      winnerColor: lastActor,
      winnerTeam: TEAM_BY_COLOR[lastActor],
    };
  }

  return { hasWinner: false, winnerColor: null, winnerTeam: null };
}
