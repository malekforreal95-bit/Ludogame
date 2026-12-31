import {
  OUTER_TRACK_LENGTH,
  STEPS_FIRST_HOME_COL,
  STEPS_GOAL,
  STEPS_IN_YARD,
  STEPS_LAST_OUTER,
  TEAM_BY_COLOR,
} from './BoardGeometry.ts';
import { getOuterTrackIndex } from './BoardPath.ts';
import { isColorStackProtectedAtTrackIndex, isTrackIndexSafe } from './SafeZoneManager.ts';
import { getLegalMovesForPlayer, getUnusedRollsForPlayer } from './TokenMovementEngine.ts';
import { BotDifficulty, GameState, MoveOption, PlayerColor } from './types.ts';

/**
 * Pure, Fair, Decoupled Smart AI Engine for LUDO ENGINE.
 * - Zero cheating: never reads future dice, never modifies dice, never plays illegal moves.
 * - 4 distinct strategic tiers: Easy, Normal, Hard, Expert.
 * - Multi-roll sequence lookahead across accumulated roll pools (e.g. 6 -> 4, 6 -> 6 -> 4).
 * - Exact 1..6 opponent probability threat analysis & triple-six rollback risk awareness.
 */

export interface AIScoringWeights {
  progressPerStep: number;
  finishBonus: number;
  homeColEntryBonus: number;
  homeColStepBonus: number;
  captureBaseBonus: number;
  captureProgressFactor: number;
  exitYardBase: number;
  safeSquareBonus: number;
  threatPenaltyWeight: number;
  escapeBonusWeight: number;
  leaveSafePenalty: number;
  preyAheadWeight: number;
  teamSynergyWeight: number;
  stackSafeBonus: number;
  lookaheadWeight: number;
  noiseRange: number;
}

const TIER_WEIGHTS: Record<BotDifficulty, AIScoringWeights> = {
  easy: {
    progressPerStep: 0.9,
    finishBonus: 80,
    homeColEntryBonus: 30,
    homeColStepBonus: 18,
    captureBaseBonus: 45,
    captureProgressFactor: 0.6,
    exitYardBase: 55,
    safeSquareBonus: 15,
    threatPenaltyWeight: 0,
    escapeBonusWeight: 0,
    leaveSafePenalty: 0,
    preyAheadWeight: 0,
    teamSynergyWeight: 0,
    stackSafeBonus: 0,
    lookaheadWeight: 0,
    noiseRange: 65,
  },
  normal: {
    progressPerStep: 1.4,
    finishBonus: 165,
    homeColEntryBonus: 85,
    homeColStepBonus: 40,
    captureBaseBonus: 105,
    captureProgressFactor: 1.5,
    exitYardBase: 105,
    safeSquareBonus: 34,
    threatPenaltyWeight: 18,
    escapeBonusWeight: 20,
    leaveSafePenalty: 20,
    preyAheadWeight: 4,
    teamSynergyWeight: 0.5,
    stackSafeBonus: 6,
    lookaheadWeight: 0,
    noiseRange: 10,
  },
  hard: {
    progressPerStep: 1.65,
    finishBonus: 210,
    homeColEntryBonus: 105,
    homeColStepBonus: 52,
    captureBaseBonus: 135,
    captureProgressFactor: 2.0,
    exitYardBase: 120,
    safeSquareBonus: 44,
    threatPenaltyWeight: 34,
    escapeBonusWeight: 36,
    leaveSafePenalty: 28,
    preyAheadWeight: 14,
    teamSynergyWeight: 1.0,
    stackSafeBonus: 16,
    lookaheadWeight: 0.4,
    noiseRange: 0,
  },
  expert: {
    progressPerStep: 1.85,
    finishBonus: 260,
    homeColEntryBonus: 125,
    homeColStepBonus: 60,
    captureBaseBonus: 160,
    captureProgressFactor: 2.4,
    exitYardBase: 130,
    safeSquareBonus: 52,
    threatPenaltyWeight: 46,
    escapeBonusWeight: 48,
    leaveSafePenalty: 42,
    preyAheadWeight: 22,
    teamSynergyWeight: 1.35,
    stackSafeBonus: 20,
    lookaheadWeight: 1.0,
    noiseRange: 0,
  },
};

function isEnemyColor(state: GameState, me: PlayerColor, other: PlayerColor): boolean {
  if (me === other) return false;
  if (state.mode === 'teams' && TEAM_BY_COLOR[me] === TEAM_BY_COLOR[other]) return false;
  return true;
}

/**
 * Estimates danger score: how many enemy tokens are 1..6 squares behind `steps`.
 * Accounts for original safe squares AND Dynamic Same-Color Stack Protection.
 */
export function calculateThreatAt(
  state: GameState,
  me: PlayerColor,
  steps: number,
  movingTokenId?: number
): number {
  if (steps < 0 || steps > STEPS_LAST_OUTER) return 0;
  const myTrackIdx = getOuterTrackIndex(me, steps);
  if (myTrackIdx === null || isTrackIndexSafe(myTrackIdx)) return 0;

  // Check if landing/standing here has >= 1 OTHER ally on this square (forming a protected stack >= 2!)
  const mePlayer = state.players[me];
  if (mePlayer) {
    const alliesAtSquare = mePlayer.tokens.filter(
      (t) =>
        t.id !== movingTokenId &&
        t.steps >= 0 &&
        t.steps <= STEPS_LAST_OUTER &&
        getOuterTrackIndex(me, t.steps) === myTrackIdx
    ).length;
    if (alliesAtSquare >= 1) return 0;
  }

  let threats = 0;
  for (const color of state.turnOrder) {
    if (!isEnemyColor(state, me, color)) continue;
    const enemy = state.players[color];
    if (!enemy) continue;
    for (const token of enemy.tokens) {
      if (token.steps < 0 || token.steps > STEPS_LAST_OUTER) continue;
      const enemyIdx = getOuterTrackIndex(color, token.steps);
      if (enemyIdx === null) continue;
      const distAhead = (myTrackIdx - enemyIdx + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH;
      if (distAhead >= 1 && distAhead <= 6) {
        threats += 1 + (6 - distAhead) * 0.14;
        if (token.steps + distAhead > 44) threats += 0.35;
      }
    }
  }
  return threats;
}

/**
 * Counts how many vulnerable (non-safe, non-stacked) enemy tokens sit 1..6 squares ahead.
 */
function calculatePreyAhead(state: GameState, me: PlayerColor, steps: number): number {
  if (steps < 0 || steps > STEPS_LAST_OUTER) return 0;
  const myTrackIdx = getOuterTrackIndex(me, steps);
  if (myTrackIdx === null) return 0;

  let prey = 0;
  for (const color of state.turnOrder) {
    if (!isEnemyColor(state, me, color)) continue;
    const enemy = state.players[color];
    if (!enemy) continue;
    for (const token of enemy.tokens) {
      if (token.steps < 0 || token.steps > STEPS_LAST_OUTER) continue;
      const enemyIdx = getOuterTrackIndex(color, token.steps);
      if (enemyIdx === null || isTrackIndexSafe(enemyIdx)) continue;
      if (isColorStackProtectedAtTrackIndex(state.players, color, enemyIdx)) continue;
      const distAhead = (enemyIdx - myTrackIdx + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH;
      if (distAhead >= 1 && distAhead <= 6) {
        prey += 1 + token.steps / 52;
      }
    }
  }
  return prey;
}

/**
 * Exact probability fraction (distinct dice faces 1..6) allowing ANY opponent to capture `destSteps`.
 */
function estimateExactCaptureProbability(
  state: GameState,
  me: PlayerColor,
  destSteps: number,
  movingTokenId?: number
): number {
  if (destSteps < 0 || destSteps > STEPS_LAST_OUTER) return 0;
  const destIdx = getOuterTrackIndex(me, destSteps);
  if (destIdx === null || isTrackIndexSafe(destIdx)) return 0;

  // Protected stack (>= 2 same-color tokens) cannot be captured
  const mePlayer = state.players[me];
  if (mePlayer) {
    const alliesAtDest = mePlayer.tokens.filter(
      (t) =>
        t.id !== movingTokenId &&
        t.steps >= 0 &&
        t.steps <= STEPS_LAST_OUTER &&
        getOuterTrackIndex(me, t.steps) === destIdx
    ).length;
    if (alliesAtDest >= 1) return 0;
  }

  let totalRisk = 0;
  for (const color of state.turnOrder) {
    if (!isEnemyColor(state, me, color)) continue;
    const enemy = state.players[color];
    if (!enemy) continue;
    const enemyFaces = new Set<number>();
    for (const tok of enemy.tokens) {
      if (tok.steps === STEPS_IN_YARD && destIdx === getOuterTrackIndex(color, 0)) {
        enemyFaces.add(6);
      } else if (tok.steps >= 0 && tok.steps <= STEPS_LAST_OUTER) {
        const eIdx = getOuterTrackIndex(color, tok.steps);
        if (eIdx === null) continue;
        const dist = (destIdx - eIdx + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH;
        if (dist >= 1 && dist <= 6 && tok.steps + dist <= STEPS_GOAL) {
          enemyFaces.add(dist);
        }
      }
    }
    totalRisk += enemyFaces.size / 6;
  }
  return Math.min(1.5, totalRisk);
}

/**
 * Checks whether a teammate benefits in 2v2 Teams mode.
 */
function calculateTeamSynergy(state: GameState, me: PlayerColor, move: MoveOption): number {
  if (state.mode !== 'teams') return 0;
  let bonus = 0;
  if (move.willCapture) {
    for (const t of move.capturedTargets) {
      const victim = state.players[t.color]?.tokens.find((tok) => tok.id === t.tokenId);
      if (victim) bonus += 26 + victim.steps * 0.85;
    }
  }
  const mePlayer = state.players[me];
  if (mePlayer && move.isExitFromYard) {
    bonus += 18;
  }
  // Reward getting a pawn safely into home column while teammate fights outside
  if (move.landsInHomeColumn && move.fromSteps < STEPS_FIRST_HOME_COL) {
    bonus += 22;
  }
  return bonus;
}

/**
 * Pure non-mutating simulation of a single move for multi-roll sequence lookahead.
 */
function cloneStateAfterMove(state: GameState, move: MoveOption): GameState {
  const me = move.color;
  const player = state.players[me];
  if (!player) return state;

  const updatedPlayers = { ...state.players };
  updatedPlayers[me] = {
    ...player,
    tokens: player.tokens.map((t) =>
      t.id === move.tokenId
        ? { ...t, steps: move.toSteps, finished: move.toSteps === STEPS_GOAL }
        : t
    ),
  };

  if (move.willCapture) {
    for (const cap of move.capturedTargets) {
      const victim = updatedPlayers[cap.color];
      if (!victim) continue;
      updatedPlayers[cap.color] = {
        ...victim,
        tokens: victim.tokens.map((t) =>
          t.id === cap.tokenId ? { ...t, steps: STEPS_IN_YARD, finished: false } : t
        ),
      };
    }
  }

  return { ...state, players: updatedPlayers };
}

export function scoreMove(state: GameState, move: MoveOption, difficulty: BotDifficulty): number {
  const me = move.color;
  const player = state.players[me];
  if (!player) return 0;

  const w = TIER_WEIGHTS[difficulty];
  let score = 0;

  // Progress weight
  const progressDelta = move.toSteps - move.fromSteps;
  score += progressDelta * w.progressPerStep;
  score += Math.max(0, move.toSteps) * 0.35;

  // Finishing a token is top priority
  if (move.willFinish) {
    score += w.finishBonus;
  }

  // Arrow Mode shortcut & bonus roll value
  if (move.arrowTriggered) {
    score += move.arrowTriggered.kind === 'home_entry' ? 92 : 68;
  }

  // Entering or advancing inside the safe colored home column
  if (move.landsInHomeColumn && move.fromSteps < STEPS_FIRST_HOME_COL) {
    score += w.homeColEntryBonus;
  } else if (move.landsInHomeColumn) {
    score += w.homeColStepBonus + move.toSteps * 0.85;
  }

  // Capturing enemy token(s)
  if (move.willCapture) {
    for (const target of move.capturedTargets) {
      const victimToken = state.players[target.color]?.tokens.find((t) => t.id === target.tokenId);
      const victimProgress = victimToken ? Math.max(0, victimToken.steps) : 0;
      score += w.captureBaseBonus + victimProgress * w.captureProgressFactor;
    }
  }

  // Exiting yard on a 6 — higher priority when few tokens are active
  if (move.isExitFromYard) {
    const activeOutside = player.tokens.filter((t) => t.steps >= 0 && !t.finished).length;
    score +=
      activeOutside === 0
        ? w.exitYardBase
        : activeOutside === 1
          ? w.exitYardBase * 0.65
          : activeOutside === 2
            ? w.exitYardBase * 0.42
            : w.exitYardBase * 0.24;
  }

  // Safe square bonus
  if (move.landsOnSafe && !move.willFinish) {
    score += w.safeSquareBonus;
  }

  // Easy tier stops here with friendly random noise
  if (difficulty === 'easy') {
    return score + Math.random() * w.noiseRange;
  }

  // Threat analysis (Normal, Hard, Expert) with stack protection awareness
  const threatBefore = calculateThreatAt(state, me, move.fromSteps, move.tokenId);
  const threatAfter = calculateThreatAt(state, me, move.toSteps, move.tokenId);

  if (threatBefore > 0 && threatAfter === 0) {
    score += threatBefore * w.escapeBonusWeight * (1 + Math.max(0, move.fromSteps) / 52);
  }
  if (threatAfter > 0) {
    score -= threatAfter * w.threatPenaltyWeight * (1 + Math.max(0, move.toSteps) / 38);
  }

  const wasSafe =
    move.fromSteps >= 0 &&
    move.fromSteps <= STEPS_LAST_OUTER &&
    (() => {
      const idx = getOuterTrackIndex(me, move.fromSteps);
      return idx !== null && isTrackIndexSafe(idx);
    })();
  if (wasSafe && threatAfter > 0) {
    score -= w.leaveSafePenalty;
  }

  // Offensive prey-ahead positioning
  if (w.preyAheadWeight > 0) {
    score += calculatePreyAhead(state, me, move.toSteps) * w.preyAheadWeight;
  }

  // 2v2 Team synergy
  if (w.teamSynergyWeight > 0) {
    score += calculateTeamSynergy(state, me, move) * w.teamSynergyWeight;
  }

  // Endgame push: advance tokens near home entry safely
  if ((difficulty === 'hard' || difficulty === 'expert') && move.toSteps > 40 && threatAfter === 0) {
    score += (move.toSteps - 40) * (difficulty === 'expert' ? 2.2 : 1.7);
  }

  // Avoid over-committing a pawn past exact home column entry opportunity
  if (
    difficulty === 'expert' &&
    move.toSteps >= STEPS_FIRST_HOME_COL - 3 &&
    move.toSteps < STEPS_FIRST_HOME_COL &&
    threatAfter === 0
  ) {
    score += 24;
  }

  // Stack formation defense bonus (forming a >= 2 same-color stack grants dynamic protection!)
  if (w.stackSafeBonus > 0 && move.toSteps >= 0 && move.toSteps <= STEPS_LAST_OUTER) {
    const destTrack = getOuterTrackIndex(me, move.toSteps);
    if (destTrack !== null) {
      const alliesThere = player.tokens.filter(
        (t) =>
          t.id !== move.tokenId &&
          t.steps >= 0 &&
          t.steps <= STEPS_LAST_OUTER &&
          getOuterTrackIndex(me, t.steps) === destTrack
      ).length;
      if (alliesThere >= 1) {
        score += isTrackIndexSafe(destTrack) ? w.stackSafeBonus : w.stackSafeBonus * 1.45;
      }
    }
  }

  // Breaking a 2-token stack on a non-safe square leaves 1 lone ally exposed
  if (
    w.leaveSafePenalty > 0 &&
    move.fromSteps >= 0 &&
    move.fromSteps <= STEPS_LAST_OUTER
  ) {
    const fromTrack = getOuterTrackIndex(me, move.fromSteps);
    if (fromTrack !== null && !isTrackIndexSafe(fromTrack)) {
      const remainingAllies = player.tokens.filter(
        (t) =>
          t.id !== move.tokenId &&
          t.steps >= 0 &&
          t.steps <= STEPS_LAST_OUTER &&
          getOuterTrackIndex(me, t.steps) === fromTrack
      );
      if (remainingAllies.length === 1) {
        // Removing 1 leaves the remaining ally unstacked — estimate exposure without current token
        const loneAlly = remainingAllies[0];
        const exposure = calculateThreatAt(state, me, loneAlly.steps, loneAlly.id);
        if (exposure > 0) score -= exposure * w.threatPenaltyWeight * 0.45;
      }
    }
  }

  // Exact opponent 1..6 probability lookahead (Hard partial, Expert full)
  if (w.lookaheadWeight > 0 && !move.landsOnSafe && move.toSteps >= 0 && move.toSteps <= STEPS_LAST_OUTER) {
    const prob = estimateExactCaptureProbability(state, me, move.toSteps, move.tokenId);
    score -= prob * (38 + move.toSteps * 1.45) * w.lookaheadWeight;
  }

  if (w.noiseRange > 0) {
    score += Math.random() * w.noiseRange;
  }

  return score;
}

export function chooseBestMove(
  state: GameState,
  difficulty: BotDifficulty = state.botDifficulty
): MoveOption | null {
  return chooseBestMoveFromPool(state, difficulty)?.option ?? null;
}

/**
 * Multi-roll strategic pool planner for independent dice results:
 * - Evaluates every 'available' roll in the pool individually (never combined!).
 * - Hard / Expert: simulates spending roll A first, then evaluates the BEST follow-up
 *   move unlocked by remaining 'available' rolls (e.g., exiting yard with 6 so 4 can capture or hit a star!).
 */
export function chooseBestMoveFromPool(
  state: GameState,
  difficulty: BotDifficulty = state.botDifficulty
): { rollId: string; option: MoveOption } | null {
  const unused = getUnusedRollsForPlayer(state, state.currentTurn);
  if (unused.length === 0) return null;

  let best: { rollId: string; option: MoveOption } | null = null;
  let bestTotalScore = -Infinity;

  for (let i = 0; i < unused.length; i++) {
    const roll = unused[i];
    const legal = getLegalMovesForPlayer(state, state.currentTurn, roll.value);
    for (const opt of legal) {
      let totalScore = scoreMove(state, opt, difficulty);

      // Multi-roll lookahead for Hard & Expert tiers when >= 2 rolls are available
      if ((difficulty === 'hard' || difficulty === 'expert') && unused.length > 1) {
        const afterState = cloneStateAfterMove(state, opt);
        const remaining = unused.filter((r) => r.id !== roll.id);
        let bestFollowUp = 0;
        const followDiscount = difficulty === 'expert' ? 0.92 : 0.65;

        for (const nextRoll of remaining) {
          const nextLegal = getLegalMovesForPlayer(
            afterState,
            state.currentTurn,
            nextRoll.value
          );
          for (const nextOpt of nextLegal) {
            const fs = scoreMove(afterState, nextOpt, difficulty);
            if (fs > bestFollowUp) bestFollowUp = fs;
          }
        }
        // Strongly reward unlocking an otherwise stuck roll (e.g. 6 unlocks 4 when all pawns in yard!)
        totalScore += bestFollowUp * followDiscount;
      }

      if (totalScore > bestTotalScore) {
        bestTotalScore = totalScore;
        best = { rollId: roll.id, option: opt };
      }
    }
  }
  return best;
}

/**
 * Decides whether a bot should MOVE_TOKEN or ROLL_AGAIN when it holds a pending extra roll on a 6.
 * Respects triple-six rollback risk and never cheats.
 */
export function decideSixAction(
  state: GameState,
  difficulty: BotDifficulty = state.botDifficulty
): 'MOVE_TOKEN' | 'ROLL_AGAIN' {
  const best = chooseBestMoveFromPool(state, difficulty);
  if (!best) return 'ROLL_AGAIN';

  // Expert & Hard always secure huge immediate value (finish / capture / yard exit)
  if (best.option.willFinish || best.option.willCapture || best.option.isExitFromYard) {
    return 'MOVE_TOKEN';
  }

  // On 2nd consecutive 6, smart bots avoid greedy 6-6-6 rollbacks when holding gains
  if (state.consecutiveSixes >= 2 && difficulty !== 'easy') {
    return 'MOVE_TOKEN';
  }

  // On 1st 6, accumulate strategically on occasion like a skilled human player
  const rollAgainChance =
    difficulty === 'easy'
      ? 0.35
      : difficulty === 'normal'
        ? 0.25
        : difficulty === 'hard'
          ? 0.2
          : 0.16;

  if (Math.random() < rollAgainChance) {
    return 'ROLL_AGAIN';
  }

  return 'MOVE_TOKEN';
}
