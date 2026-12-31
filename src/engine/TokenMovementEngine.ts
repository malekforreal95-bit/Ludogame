import { getStepByStepPath } from './BoardCoordinates.ts';
import {
  STEPS_FIRST_HOME_COL,
  STEPS_GOAL,
  STEPS_IN_YARD,
  STEPS_LAST_OUTER,
} from './BoardGeometry.ts';
import { getOuterTrackIndex } from './BoardPath.ts';
import { findCapturableTokens } from './CaptureEngine.ts';
import { resolveArrowActivation } from './RulesConfig.ts';
import { isTrackIndexSafe } from './SafeZoneManager.ts';
import {
  AccumulatedRoll,
  ArrowMoveMeta,
  GameState,
  MoveOption,
  PlayerColor,
  TokenState,
} from './types.ts';

/**
 * Computes destination steps for a single token using ONE independent dice result (`rollValue` in 1..6).
 * Never combines multiple dice results into one movement.
 * - If token is in yard (-1): ONLY exits onto starting square 0 when `rollValue === 6`.
 * - If token is already on the board (>= 0): advances by exact `rollValue`.
 * - Exact roll required to enter goal (56); overshooting is strictly illegal.
 */
export function computeDestinationSteps(
  token: TokenState,
  rollValue: number
): number | null {
  if (token.finished || token.steps >= STEPS_GOAL) return null;
  if (!Number.isInteger(rollValue) || rollValue < 1 || rollValue > 6) return null;

  if (token.steps === STEPS_IN_YARD) {
    return rollValue === 6 ? 0 : null;
  }

  const dest = token.steps + rollValue;
  if (dest > STEPS_GOAL) return null;
  return dest;
}

export function getLegalMovesForPlayer(
  state: GameState,
  color: PlayerColor,
  rollValue: number
): MoveOption[] {
  const player = state.players[color];
  if (!player || !Number.isInteger(rollValue) || rollValue < 1 || rollValue > 6) return [];

  const options: MoveOption[] = [];

  for (const token of player.tokens) {
    const preArrowSteps = computeDestinationSteps(token, rollValue);
    if (preArrowSteps === null) continue;

    const isExitFromYard = token.steps === STEPS_IN_YARD;

    // Arrow Mode check (strictly isolated behind state.ruleSet === 'arrow' via RulesConfig)
    // Evaluated at the completed move's landing square `preArrowSteps`.
    const arrowRes = resolveArrowActivation(
      state.ruleSet,
      color,
      preArrowSteps,
      getOuterTrackIndex
    );

    const arrowTriggered: ArrowMoveMeta | null = arrowRes
      ? {
          id: arrowRes.id,
          kind: arrowRes.kind,
          fromTrackIndex: arrowRes.fromTrackIndex,
          toSteps: arrowRes.toSteps,
          fromPoint: arrowRes.fromPoint,
          toPoint: arrowRes.toPoint,
          waypoints: arrowRes.waypoints,
        }
      : null;

    const toSteps = arrowTriggered ? arrowTriggered.toSteps : preArrowSteps;

    // Capture evaluation respects original safe squares, 2v2 teams, and Dynamic Stack Protection
    const capturedTargets = findCapturableTokens(state.players, state.mode, color, toSteps);
    const willFinish = toSteps === STEPS_GOAL;
    const landsInHomeColumn = toSteps >= STEPS_FIRST_HOME_COL && toSteps < STEPS_GOAL;

    let landsOnSafe = willFinish || landsInHomeColumn;
    if (toSteps >= 0 && toSteps <= STEPS_LAST_OUTER) {
      const idx = getOuterTrackIndex(color, toSteps);
      if (idx !== null && isTrackIndexSafe(idx)) {
        landsOnSafe = true;
      }
    }

    const pathCoords = getStepByStepPath(color, token.id, token.steps, preArrowSteps);

    options.push({
      tokenId: token.id,
      color,
      fromSteps: token.steps,
      preArrowSteps,
      toSteps,
      isExitFromYard,
      willCapture: capturedTargets.length > 0,
      capturedTargets,
      willFinish,
      landsOnSafe,
      landsInHomeColumn,
      arrowTriggered,
      pathCoords,
    });
  }

  return options;
}

/** Returns all unused ('available') independent rolls owned by `color` in the current turn. */
export function getUnusedRollsForPlayer(
  state: GameState,
  color: PlayerColor = state.currentTurn
): AccumulatedRoll[] {
  return state.availableRolls.filter(
    (r) =>
      r.owner === color &&
      r.status === 'available' &&
      !r.used &&
      r.turnNumber === state.turnNumber
  );
}

/** Returns legal token moves strictly for a specific available `rollId`. */
export function getLegalMovesForRollId(
  state: GameState,
  rollId: string
): MoveOption[] {
  const roll = state.availableRolls.find(
    (r) =>
      r.id === rollId &&
      r.owner === state.currentTurn &&
      r.status === 'available' &&
      !r.used &&
      r.turnNumber === state.turnNumber
  );
  if (!roll) return [];
  return getLegalMovesForPlayer(state, roll.owner, roll.value);
}

export function getLegalMoves(state: GameState): MoveOption[] {
  const unused = getUnusedRollsForPlayer(state, state.currentTurn);
  for (const roll of unused) {
    const opts = getLegalMovesForPlayer(state, state.currentTurn, roll.value);
    if (opts.length > 0) return opts;
  }
  return [];
}

/** Returns every available roll that allows `tokenId` to make a legal move right now. */
export function getLegalRollsForToken(
  state: GameState,
  color: PlayerColor,
  tokenId: number
): AccumulatedRoll[] {
  const player = state.players[color];
  if (!player) return [];
  const token = player.tokens.find((t) => t.id === tokenId);
  if (!token) return [];
  return getUnusedRollsForPlayer(state, color).filter(
    (r) => computeDestinationSteps(token, r.value) !== null
  );
}

/** Returns all legal (roll, MoveOption) pairs across every available roll owned by `color`. */
export function getLegalMovesAcrossPool(
  state: GameState,
  color: PlayerColor = state.currentTurn
): Array<{ roll: AccumulatedRoll; option: MoveOption }> {
  const unused = getUnusedRollsForPlayer(state, color);
  const pairs: Array<{ roll: AccumulatedRoll; option: MoveOption }> = [];
  for (const roll of unused) {
    const opts = getLegalMovesForPlayer(state, color, roll.value);
    for (const option of opts) {
      pairs.push({ roll, option });
    }
  }
  return pairs;
}

export function hasAnyLegalMoveInPool(
  state: GameState,
  color: PlayerColor = state.currentTurn
): boolean {
  const unused = getUnusedRollsForPlayer(state, color);
  for (const roll of unused) {
    if (getLegalMovesForPlayer(state, color, roll.value).length > 0) return true;
  }
  return false;
}

