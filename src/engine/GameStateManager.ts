import {
  STEPS_GOAL,
  STEPS_IN_YARD,
  TEAM_BY_COLOR,
  TOKENS_PER_PLAYER,
} from './BoardGeometry.ts';
import { applyCaptures } from './CaptureEngine.ts';
import { evaluateRoll, rollFairDie } from './DiceEngine.ts';
import { getRulesConfig, sanitizeBoardVariant } from './RulesConfig.ts';
import {
  getLegalMovesForPlayer,
  hasAnyLegalMoveInPool,
} from './TokenMovementEngine.ts';
import { buildTurnOrder, getNextTurnIndex } from './TurnManager.ts';
import { checkWinCondition, countFinishedTokens } from './WinConditionManager.ts';
import {
  AccumulatedRoll,
  ActionResult,
  DEFAULT_TURN_DURATION_MS,
  ExtraRollReason,
  GameConfig,
  GameState,
  LastActionEvent,
  MAX_TURN_DURATION_SEC,
  MIN_TURN_DURATION_SEC,
  PlayerColor,
  PlayerState,
  TokenState,
  TurnRollRecord,
  TurnSnapshotPlayer,
  TurnStartSnapshot,
} from './types.ts';

const MAX_ACTION_ID_HISTORY = 200;

export function clampTurnDurationMs(rawMs?: number): number {
  if (typeof rawMs !== 'number' || !Number.isFinite(rawMs)) {
    return DEFAULT_TURN_DURATION_MS;
  }
  const minMs = MIN_TURN_DURATION_SEC * 1000;
  const maxMs = MAX_TURN_DURATION_SEC * 1000;
  return Math.max(minMs, Math.min(maxMs, Math.round(rawMs)));
}

function createInitialTokens(color: PlayerColor): TokenState[] {
  return Array.from({ length: TOKENS_PER_PLAYER }, (_, id) => ({
    id,
    color,
    steps: STEPS_IN_YARD,
    finished: false,
  }));
}

function captureTurnSnapshot(
  players: Record<PlayerColor, PlayerState | null>,
  actor: PlayerColor,
  turnNumber: number
): TurnStartSnapshot {
  const snapPlayers: Record<PlayerColor, TurnSnapshotPlayer | null> = {
    red: null,
    yellow: null,
    green: null,
    blue: null,
  };
  for (const c of ['red', 'yellow', 'green', 'blue'] as PlayerColor[]) {
    const p = players[c];
    if (!p) continue;
    snapPlayers[c] = {
      tokens: p.tokens.map((t) => ({ ...t })),
      captures: p.stats.captures,
      capturedByOthers: p.stats.capturedByOthers,
      tokensFinished: p.stats.tokensFinished,
    };
  }
  return { turnNumber, actor, players: snapPlayers };
}


function recordActionId(state: GameState, actionId?: string): string[] {
  if (!actionId) return state.processedActionIds;
  const next = [...state.processedActionIds, actionId];
  if (next.length > MAX_ACTION_ID_HISTORY) {
    return next.slice(next.length - MAX_ACTION_ID_HISTORY);
  }
  return next;
}

function isDuplicateAction(state: GameState, actionId?: string): boolean {
  if (!actionId) return false;
  return state.processedActionIds.includes(actionId);
}

export function createInitialGameState(config: GameConfig): GameState {
  const turnOrder = buildTurnOrder(config.playerCount);
  const players: Record<PlayerColor, PlayerState | null> = {
    red: null,
    yellow: null,
    green: null,
    blue: null,
  };

  for (const seat of config.seatAssignments) {
    if (!turnOrder.includes(seat.color)) continue;
    players[seat.color] = {
      id: seat.id,
      name: seat.name,
      avatarId: seat.avatarId,
      color: seat.color,
      team: TEAM_BY_COLOR[seat.color],
      isBot: seat.isBot,
      isHost: seat.isHost,
      connected: seat.connected,
      autoPlay: false,
      diceSkinId: seat.isBot ? 'classic' : seat.diceSkinId ?? 'classic',
      tokenSkinId: seat.isBot ? 'agaric' : seat.tokenSkinId ?? 'agaric',
      tokens: createInitialTokens(seat.color),
      stats: {
        rolls: 0,
        sixes: 0,
        tripleSixesLost: 0,
        captures: 0,
        capturedByOthers: 0,
        tokensFinished: 0,
      },
    };
  }

  const now = Date.now();
  const turnDurationMs = clampTurnDurationMs(config.turnDurationMs);
  const firstColor = turnOrder[0];
  const startEvent: LastActionEvent = {
    type: 'GAME_START',
    actor: firstColor,
    timestamp: now,
  };

  return {
    version: 1,
    mode: config.playerCount === 2 ? 'classic' : config.mode,
    ruleSet: sanitizeBoardVariant(config.ruleSet),
    playerCount: config.playerCount,
    botDifficulty: config.botDifficulty,
    players,
    turnOrder,
    currentTurnIndex: 0,
    currentTurn: firstColor,
    phase: 'AWAITING_ROLL',
    diceValue: null,
    lastRollValue: null,
    accumulatedTotal: 0,
    consecutiveSixes: 0,
    rollSequenceIndex: 0,
    pendingExtraRoll: false,
    availableRolls: [],
    currentTurnRolls: [],
    currentTurnRollRecords: [],
    turnStartSnapshot: captureTurnSnapshot(players, firstColor, 1),
    turnDurationMs,
    turnStartedAt: now,
    turnEndsAt: now + turnDurationMs,
    turnNumber: 1,
    rollHistory: [],
    winnerColor: null,
    winnerTeam: null,
    lastEvent: startEvent,
    processedActionIds: [],
    startedAt: now,
    endedAt: null,
  };
}

function advanceTurn(
  state: GameState,
  actionId: string | undefined,
  reason: string,
  now: number
): { nextState: GameState; event: LastActionEvent } {
  const nextIndex = getNextTurnIndex(state.currentTurnIndex, state.turnOrder);
  const nextColor = state.turnOrder[nextIndex];
  const nextTurnNumber = state.turnNumber + 1;
  const event: LastActionEvent = {
    type: 'TURN_PASS',
    actor: nextColor,
    reason,
    timestamp: now,
  };
  return {
    nextState: {
      ...state,
      version: state.version + 1,
      currentTurnIndex: nextIndex,
      currentTurn: nextColor,
      phase: 'AWAITING_ROLL',
      diceValue: null,
      accumulatedTotal: 0,
      consecutiveSixes: 0,
      rollSequenceIndex: 0,
      pendingExtraRoll: false,
      availableRolls: [],
      currentTurnRolls: [],
      currentTurnRollRecords: [],
      turnStartSnapshot: captureTurnSnapshot(state.players, nextColor, nextTurnNumber),
      turnStartedAt: now,
      turnEndsAt: now + state.turnDurationMs,
      turnNumber: nextTurnNumber,
      lastEvent: event,
      processedActionIds: recordActionId(state, actionId),
    },
    event,
  };
}

export function updateTurnDuration(state: GameState, durationMs: number): GameState {
  const clamped = clampTurnDurationMs(durationMs);
  if (clamped === state.turnDurationMs) return state;
  const now = Date.now();
  return {
    ...state,
    version: state.version + 1,
    turnDurationMs: clamped,
    turnStartedAt: now,
    turnEndsAt: now + clamped,
  };
}

/**
 * Authoritative Ludo dice roll action with independent dice results:
 * - Every roll creates an independent result entry (`AccumulatedRoll` with unique `id`, `value`, `owner`, `status: 'available'`).
 * - Never combines multiple dice results into a single summed move total (`accumulatedTotal` always stays 0).
 * - Rolling 1st or 2nd 6 keeps `phase = 'AWAITING_ROLL'` and grants another roll immediately (storing 6 as `'available'`).
 * - Rolling a 3rd consecutive 6 (`6 -> 6 -> 6`) cancels the 3rd six AND marks all unused dice results belonging
 *   to that consecutive-six sequence as `'cancelled'`, ending the turn cleanly via `THREE_SIXES_LOST`
 *   without reversing any movements already legally completed before the 3rd six.
 * - Rolling 1..5 transitions to `AWAITING_MOVE` if at least one `'available'` roll has a legal token move,
 *   else passes the turn cleanly (`NO_LEGAL_MOVES`).
 */
export function performRollDice(
  state: GameState,
  actor: PlayerColor,
  options?: { forcedValue?: number; actionId?: string; expectedVersion?: number; now?: number }
): ActionResult {
  const actionId = options?.actionId;
  if (isDuplicateAction(state, actionId)) {
    return { ok: true, state, events: [], duplicate: true };
  }
  if (options?.expectedVersion !== undefined && options.expectedVersion !== state.version) {
    return { ok: false, error: 'Stale game state version', state, events: [] };
  }
  if (state.phase === 'GAME_OVER') {
    return { ok: false, error: 'Game is already over', state, events: [] };
  }
  if (state.currentTurn !== actor) {
    return { ok: false, error: 'Not your turn', state, events: [] };
  }
  if (state.phase !== 'AWAITING_ROLL') {
    return { ok: false, error: `Cannot roll dice during phase ${state.phase}`, state, events: [] };
  }

  const player = state.players[actor];
  if (!player) {
    return { ok: false, error: 'Player not found', state, events: [] };
  }

  const value = options?.forcedValue ?? rollFairDie();
  const evaluation = evaluateRoll(value, state.consecutiveSixes);
  const now = options?.now ?? Date.now();

  const updatedPlayer: PlayerState = {
    ...player,
    stats: {
      ...player.stats,
      rolls: player.stats.rolls + 1,
      sixes: player.stats.sixes + (evaluation.isSix ? 1 : 0),
      tripleSixesLost:
        player.stats.tripleSixesLost + (evaluation.triggeredTripleSixLoss ? 1 : 0),
    },
  };

  const nextPlayers: Record<PlayerColor, PlayerState | null> = {
    ...state.players,
    [actor]: updatedPlayer,
  };

  const rollIndex = state.currentTurnRollRecords.length;
  const rollId = `t${state.turnNumber}-r${rollIndex}-${evaluation.value}`;

  const rollHistory = [
    ...state.rollHistory.slice(-49),
    {
      color: actor,
      value: evaluation.value,
      consecutiveSixes: evaluation.triggeredTripleSixLoss ? 3 : evaluation.nextConsecutiveSixes,
      triggeredTripleSixLoss: evaluation.triggeredTripleSixLoss,
      timestamp: now,
    },
  ];

  const nextTurnRolls = [...state.currentTurnRolls, evaluation.value];
  const nextRollRecords: TurnRollRecord[] = [
    ...state.currentTurnRollRecords,
    {
      rollIndex,
      rollId,
      value: evaluation.value,
      moved: false,
      timestamp: now,
    },
  ];

  const rollEvent: LastActionEvent = {
    type: 'ROLL',
    actor,
    diceValue: evaluation.value,
    accumulatedTotal: 0,
    currentTurnRolls: nextTurnRolls,
    rollId,
    timestamp: now,
  };

  // CASE 1: THREE CONSECUTIVE SIXES (6 -> 6 -> 6)
  // Cancel the 3rd six & mark unused results belonging to the cancelled sequence as 'cancelled'.
  // Never reverses prior legally completed moves!
  if (evaluation.triggeredTripleSixLoss) {
    const cancelledSeq = state.rollSequenceIndex;
    const cancelledPool: AccumulatedRoll[] = [
      ...state.availableRolls.map((r) =>
        r.sequenceIndex === cancelledSeq && r.status === 'available'
          ? { ...r, status: 'cancelled' as const, used: true }
          : r
      ),
      {
        id: rollId,
        value: 6,
        owner: actor,
        status: 'cancelled',
        used: true,
        turnNumber: state.turnNumber,
        rollIndex,
        sequenceIndex: cancelledSeq,
        timestamp: now,
      },
    ];

    const lossEvent: LastActionEvent = {
      type: 'TRIPLE_SIX_LOST',
      actor,
      diceValue: 6,
      accumulatedTotal: 0,
      currentTurnRolls: nextTurnRolls,
      rollId,
      rolledBackTokens: [],
      reason: 'THREE_SIXES',
      timestamp: now,
    };

    const nextState: GameState = {
      ...state,
      version: state.version + 1,
      players: nextPlayers,
      phase: 'THREE_SIXES_LOST',
      diceValue: null,
      lastRollValue: 6,
      accumulatedTotal: 0,
      consecutiveSixes: 0,
      pendingExtraRoll: false,
      availableRolls: cancelledPool,
      currentTurnRolls: nextTurnRolls,
      currentTurnRollRecords: nextRollRecords,
      rollHistory,
      lastEvent: lossEvent,
      processedActionIds: recordActionId(state, actionId),
    };

    return { ok: true, state: nextState, events: [rollEvent, lossEvent] };
  }

  // Create independent available dice entry (never combined with earlier rolls!)
  const newRollEntry: AccumulatedRoll = {
    id: rollId,
    value: evaluation.value,
    owner: actor,
    status: 'available',
    used: false,
    turnNumber: state.turnNumber,
    rollIndex,
    sequenceIndex: state.rollSequenceIndex,
    timestamp: now,
  };
  const nextAvailableRolls = [...state.availableRolls, newRollEntry];

  // CASE 2: 1st or 2nd Six -> store independent 6 as 'available' and grant another roll immediately.
  if (evaluation.isSix) {
    const nextState: GameState = {
      ...state,
      version: state.version + 1,
      players: nextPlayers,
      phase: 'AWAITING_ROLL',
      diceValue: 6,
      lastRollValue: 6,
      accumulatedTotal: 0,
      consecutiveSixes: evaluation.nextConsecutiveSixes,
      pendingExtraRoll: true,
      availableRolls: nextAvailableRolls,
      currentTurnRolls: nextTurnRolls,
      currentTurnRollRecords: nextRollRecords,
      turnStartedAt: now,
      turnEndsAt: now + state.turnDurationMs,
      rollHistory,
      lastEvent: rollEvent,
      processedActionIds: recordActionId(state, actionId),
    };

    return { ok: true, state: nextState, events: [rollEvent] };
  }

  // CASE 3: Final non-6 roll (1..5) -> check if ANY available independent roll has a legal move
  const probeState: GameState = {
    ...state,
    players: nextPlayers,
    diceValue: evaluation.value,
    accumulatedTotal: 0,
    availableRolls: nextAvailableRolls,
    currentTurnRolls: nextTurnRolls,
    currentTurnRollRecords: nextRollRecords,
  };

  if (!hasAnyLegalMoveInPool(probeState, actor)) {
    const baseState: GameState = {
      ...state,
      players: nextPlayers,
      lastRollValue: evaluation.value,
      rollHistory,
    };
    const { nextState, event: passEvent } = advanceTurn(
      baseState,
      actionId,
      'NO_LEGAL_MOVES',
      now
    );
    return {
      ok: true,
      state: { ...nextState, lastRollValue: evaluation.value, lastEvent: rollEvent },
      events: [rollEvent, passEvent],
    };
  }

  // Transition to AWAITING_MOVE: player picks which available roll & eligible token to move
  const nextState: GameState = {
    ...state,
    version: state.version + 1,
    players: nextPlayers,
    phase: 'AWAITING_MOVE',
    diceValue: evaluation.value,
    lastRollValue: evaluation.value,
    accumulatedTotal: 0,
    consecutiveSixes: 0,
    pendingExtraRoll: false,
    availableRolls: nextAvailableRolls,
    currentTurnRolls: nextTurnRolls,
    currentTurnRollRecords: nextRollRecords,
    turnStartedAt: now,
    turnEndsAt: now + state.turnDurationMs,
    rollHistory,
    lastEvent: rollEvent,
    processedActionIds: recordActionId(state, actionId),
  };

  return { ok: true, state: nextState, events: [rollEvent] };
}

/**
 * Legacy helper retained for API compatibility; rolling 6 grants next roll automatically.
 */
export function performChooseMove(
  state: GameState,
  _actor: PlayerColor,
  _options?: { actionId?: string; expectedVersion?: number }
): ActionResult {
  return {
    ok: false,
    error: 'Independent dice mode active; select an available dice result and a legal token.',
    state,
    events: [],
  };
}

/**
 * Legacy helper retained for API compatibility; sixes automatically continue rolling.
 */
export function performChooseRollAgain(
  state: GameState,
  _actor: PlayerColor,
  _options?: { actionId?: string; expectedVersion?: number; now?: number }
): ActionResult {
  return {
    ok: false,
    error: 'Rolling 6 grants another roll automatically.',
    state,
    events: [],
  };
}

/**
 * Moves a single eligible token using ONE specific independent available dice result (`rollId`).
 * Validation & post-move pipeline (Engine = Single Source of Truth):
 *  1. Validate `rollId` is owned by `actor`, belongs to current turn, and has `status === 'available'`.
 *  2. Validate `tokenId` can legally move by `chosenRoll.value`.
 *  3. Commit token move and dynamically evaluate & apply captures (with stack protection).
 *  4. Mark ONLY `chosenRoll.id` as `'consumed'` (`used: true`), keeping all other `'available'` rolls intact.
 *  5. Check victory -> `GAME_OVER`.
 *  6. If `CAPTURE` / `HOME` / `ARROW` bonus roll triggered -> transition to `AWAITING_ROLL` (preserving unconsumed `'available'` rolls!).
 *  7. Else if any remaining `'available'` roll still has a legal move -> remain in `AWAITING_MOVE`.
 *  8. Else -> advance turn cleanly to next player.
 */
export function performMoveToken(
  state: GameState,
  actor: PlayerColor,
  tokenId: number,
  options?: { rollId?: string; actionId?: string; expectedVersion?: number; now?: number }
): ActionResult {
  const actionId = options?.actionId;
  if (isDuplicateAction(state, actionId)) {
    return { ok: true, state, events: [], duplicate: true };
  }
  if (options?.expectedVersion !== undefined && options.expectedVersion !== state.version) {
    return { ok: false, error: 'Stale game state version', state, events: [] };
  }
  if (state.phase === 'GAME_OVER') {
    return { ok: false, error: 'Game is already over', state, events: [] };
  }
  if (state.currentTurn !== actor) {
    return { ok: false, error: 'Not your turn', state, events: [] };
  }
  if (state.phase !== 'AWAITING_MOVE') {
    return { ok: false, error: `Cannot move token during phase ${state.phase}`, state, events: [] };
  }

  const unusedRolls = state.availableRolls.filter(
    (r) =>
      r.owner === actor &&
      r.status === 'available' &&
      !r.used &&
      r.turnNumber === state.turnNumber
  );

  let chosenRoll: AccumulatedRoll | undefined;
  if (options?.rollId !== undefined) {
    const explicit = state.availableRolls.find((r) => r.id === options.rollId);
    if (!explicit) {
      return { ok: false, error: 'Selected dice result not found', state, events: [] };
    }
    if (explicit.owner !== actor || explicit.turnNumber !== state.turnNumber) {
      return { ok: false, error: 'Selected dice result does not belong to active turn', state, events: [] };
    }
    if (explicit.status !== 'available' || explicit.used) {
      return { ok: false, error: 'Selected dice result is already consumed or cancelled', state, events: [] };
    }
    chosenRoll = explicit;
  } else {
    if (unusedRolls.length === 0) {
      return { ok: false, error: 'No available dice roll', state, events: [] };
    }
    // Find first available roll where `tokenId` is legal (if none, fall back to unusedRolls[0] to return clean error)
    chosenRoll =
      unusedRolls.find((r) =>
        getLegalMovesForPlayer(state, actor, r.value).some((m) => m.tokenId === tokenId)
      ) ?? unusedRolls[0];
  }

  const legalMoves = getLegalMovesForPlayer(state, actor, chosenRoll.value);
  const chosen = legalMoves.find((m) => m.tokenId === tokenId);
  if (!chosen) {
    return { ok: false, error: 'Illegal token move for selected dice result', state, events: [] };
  }

  const player = state.players[actor];
  if (!player) {
    return { ok: false, error: 'Player not found', state, events: [] };
  }

  const now = options?.now ?? Date.now();

  // 1. Update token position
  const movedPlayer: PlayerState = {
    ...player,
    tokens: player.tokens.map((t) =>
      t.id === tokenId
        ? { ...t, steps: chosen.toSteps, finished: chosen.toSteps === STEPS_GOAL }
        : t
    ),
  };
  movedPlayer.stats = {
    ...movedPlayer.stats,
    tokensFinished: countFinishedTokens(movedPlayer),
  };

  let nextPlayers: Record<PlayerColor, PlayerState | null> = {
    ...state.players,
    [actor]: movedPlayer,
  };

  const rules = getRulesConfig(state.ruleSet);
  const extraRollReasons: ExtraRollReason[] = [];
  if (chosen.willCapture && rules.extraRollOnCapture) extraRollReasons.push('CAPTURE');
  if (chosen.willFinish && rules.extraRollOnHome) extraRollReasons.push('HOME');
  if (chosen.arrowTriggered && rules.extraRollOnArrow) extraRollReasons.push('ARROW');

  const events: LastActionEvent[] = [];

  const moveEvent: LastActionEvent = {
    type: 'MOVE',
    actor,
    diceValue: chosenRoll.value,
    accumulatedTotal: 0,
    currentTurnRolls: [...state.currentTurnRolls],
    rollId: chosenRoll.id,
    tokenId,
    fromSteps: chosen.fromSteps,
    preArrowSteps: chosen.preArrowSteps,
    toSteps: chosen.toSteps,
    pathCoords: chosen.pathCoords,
    arrowTriggered: chosen.arrowTriggered,
    extraRollReasons,
    captured: chosen.capturedTargets,
    finishedToken: chosen.willFinish,
    timestamp: now,
  };
  events.push(moveEvent);

  // 2. Mark ONLY the committed rollId as 'consumed', preserving all other available rolls!
  const updatedAvailableRolls: AccumulatedRoll[] = state.availableRolls.map((r) =>
    r.id === chosenRoll!.id ? { ...r, status: 'consumed' as const, used: true } : r
  );

  const updatedRollRecords = state.currentTurnRollRecords.map((rec) =>
    rec.rollId === chosenRoll!.id
      ? {
          ...rec,
          moved: true,
          tokenId,
          fromSteps: chosen.fromSteps,
          toSteps: chosen.toSteps,
          captured: chosen.capturedTargets,
        }
      : rec
  );

  // 3. Process captures (stack protection & safe zones already enforced via findCapturableTokens)
  if (chosen.willCapture) {
    nextPlayers = applyCaptures(nextPlayers, actor, chosen.capturedTargets);
    events.push({
      type: 'CAPTURE',
      actor,
      tokenId,
      captured: chosen.capturedTargets,
      timestamp: now,
    });
  }

  // 4. Check victory
  const win = checkWinCondition(nextPlayers, state.mode, actor);
  if (win.hasWinner) {
    events.push({ type: 'WIN', actor, timestamp: now });
    const nextState: GameState = {
      ...state,
      version: state.version + 1,
      players: nextPlayers,
      phase: 'GAME_OVER',
      diceValue: null,
      accumulatedTotal: 0,
      pendingExtraRoll: false,
      consecutiveSixes: 0,
      availableRolls: updatedAvailableRolls,
      currentTurnRolls: [...state.currentTurnRolls],
      currentTurnRollRecords: updatedRollRecords,
      winnerColor: win.winnerColor,
      winnerTeam: win.winnerTeam,
      lastEvent: moveEvent,
      processedActionIds: recordActionId(state, actionId),
      endedAt: now,
    };
    return { ok: true, state: nextState, events, moveOption: chosen };
  }

  // 5. Post-move bonus roll (CAPTURE / HOME / ARROW):
  // Transition to AWAITING_ROLL while preserving all remaining 'available' rolls from earlier in the turn!
  const earnedExtraRoll = extraRollReasons.length > 0;
  if (earnedExtraRoll) {
    const nextState: GameState = {
      ...state,
      version: state.version + 1,
      players: nextPlayers,
      phase: 'AWAITING_ROLL',
      diceValue: null,
      accumulatedTotal: 0,
      consecutiveSixes: 0,
      rollSequenceIndex: state.rollSequenceIndex + 1,
      pendingExtraRoll: false,
      availableRolls: updatedAvailableRolls,
      currentTurnRolls: [...state.currentTurnRolls],
      currentTurnRollRecords: updatedRollRecords,
      turnStartedAt: now,
      turnEndsAt: now + state.turnDurationMs,
      lastEvent: moveEvent,
      processedActionIds: recordActionId(state, actionId),
    };
    return { ok: true, state: nextState, events, moveOption: chosen };
  }

  // 6. Re-evaluate remaining 'available' dice results after updated token positions
  const remainingProbe: GameState = {
    ...state,
    players: nextPlayers,
    availableRolls: updatedAvailableRolls,
  };

  if (hasAnyLegalMoveInPool(remainingProbe, actor)) {
    const nextUsableRoll = updatedAvailableRolls.find(
      (r) =>
        r.owner === actor &&
        r.status === 'available' &&
        !r.used &&
        getLegalMovesForPlayer(remainingProbe, actor, r.value).length > 0
    );
    const nextState: GameState = {
      ...state,
      version: state.version + 1,
      players: nextPlayers,
      phase: 'AWAITING_MOVE',
      diceValue: nextUsableRoll?.value ?? null,
      accumulatedTotal: 0,
      consecutiveSixes: 0,
      pendingExtraRoll: false,
      availableRolls: updatedAvailableRolls,
      currentTurnRolls: [...state.currentTurnRolls],
      currentTurnRollRecords: updatedRollRecords,
      turnStartedAt: now,
      turnEndsAt: now + state.turnDurationMs,
      lastEvent: moveEvent,
      processedActionIds: recordActionId(state, actionId),
    };
    return { ok: true, state: nextState, events, moveOption: chosen };
  }

  // 7. No usable 'available' rolls remain -> pass turn cleanly to the next player!
  const nextIndex = getNextTurnIndex(state.currentTurnIndex, state.turnOrder);
  const nextColor = state.turnOrder[nextIndex];
  const nextTurnNumber = state.turnNumber + 1;
  const passEvent: LastActionEvent = {
    type: 'TURN_PASS',
    actor: nextColor,
    reason: 'MOVE_COMPLETE',
    timestamp: now,
  };
  events.push(passEvent);

  const nextState: GameState = {
    ...state,
    version: state.version + 1,
    players: nextPlayers,
    currentTurnIndex: nextIndex,
    currentTurn: nextColor,
    phase: 'AWAITING_ROLL',
    diceValue: null,
    accumulatedTotal: 0,
    consecutiveSixes: 0,
    rollSequenceIndex: 0,
    pendingExtraRoll: false,
    availableRolls: [],
    currentTurnRolls: [],
    currentTurnRollRecords: [],
    turnStartSnapshot: captureTurnSnapshot(nextPlayers, nextColor, nextTurnNumber),
    turnStartedAt: now,
    turnEndsAt: now + state.turnDurationMs,
    turnNumber: nextTurnNumber,
    lastEvent: moveEvent,
    processedActionIds: recordActionId(state, actionId),
  };

  return { ok: true, state: nextState, events, moveOption: chosen };
}

/**
 * Transitions from THREE_SIXES_LOST to the next player's AWAITING_ROLL phase.
 */
export function performAcknowledgeTripleSixLoss(
  state: GameState,
  options?: { actionId?: string; expectedVersion?: number; now?: number }
): ActionResult {
  const actionId = options?.actionId;
  if (isDuplicateAction(state, actionId)) {
    return { ok: true, state, events: [], duplicate: true };
  }
  if (state.phase !== 'THREE_SIXES_LOST') {
    return { ok: false, error: 'Not in THREE_SIXES_LOST phase', state, events: [] };
  }
  const { nextState, event } = advanceTurn(
    state,
    actionId,
    'THREE_SIXES_LOST',
    options?.now ?? Date.now()
  );
  return { ok: true, state: nextState, events: [event] };
}

/**
 * Authoritative turn-expiration policy:
 * - On `THREE_SIXES_LOST`: advances turn cleanly as before.
 * - For a real human player whose timer expired during `AWAITING_ROLL` or `AWAITING_MOVE`:
 *   activates persistent `AUTO PLAY` (`autoPlay = true`) WITHOUT forfeiting their turn or available rolls,
 *   so the AI plays their legal move(s) immediately and continues playing on future turns until disabled manually.
 */
export function performTurnTimeout(
  state: GameState,
  options?: { actionId?: string; now?: number }
): ActionResult {
  const actionId = options?.actionId;
  if (isDuplicateAction(state, actionId)) {
    return { ok: true, state, events: [], duplicate: true };
  }
  if (state.phase === 'GAME_OVER') {
    return { ok: false, error: 'Game is already over', state, events: [] };
  }
  const now = options?.now ?? Date.now();
  if (state.phase === 'THREE_SIXES_LOST') {
    return performAcknowledgeTripleSixLoss(state, { actionId, now });
  }
  const expiredActor = state.currentTurn;
  const expiredPlayer = state.players[expiredActor];

  if (expiredPlayer && !expiredPlayer.isBot) {
    const updatedPlayer: PlayerState = {
      ...expiredPlayer,
      autoPlay: true,
    };
    const nextPlayers: Record<PlayerColor, PlayerState | null> = {
      ...state.players,
      [expiredActor]: updatedPlayer,
    };
    const timeoutEvent: LastActionEvent = {
      type: 'TURN_TIMEOUT',
      actor: expiredActor,
      autoPlay: true,
      reason: 'AUTO_PLAY_ENABLED',
      timestamp: now,
    };
    const autoEvent: LastActionEvent = {
      type: 'AUTO_PLAY_CHANGED',
      actor: expiredActor,
      autoPlay: true,
      reason: 'TIME_EXPIRED',
      timestamp: now,
    };
    const nextState: GameState = {
      ...state,
      version: state.version + 1,
      players: nextPlayers,
      turnStartedAt: now,
      turnEndsAt: now + state.turnDurationMs,
      lastEvent: autoEvent,
      processedActionIds: recordActionId(state, actionId),
    };
    return { ok: true, state: nextState, events: [timeoutEvent, autoEvent] };
  }

  // Fallback for bots (should normally be driven by bot scheduler)
  const timeoutEvent: LastActionEvent = {
    type: 'TURN_TIMEOUT',
    actor: expiredActor,
    reason: 'TIME_EXPIRED',
    timestamp: now,
  };
  const { nextState, event: passEvent } = advanceTurn(state, actionId, 'TURN_TIMEOUT', now);
  return {
    ok: true,
    state: { ...nextState, lastEvent: timeoutEvent },
    events: [timeoutEvent, passEvent],
  };
}

/**
 * Toggles persistent smart AUTO PLAY for a real human player.
 * Stays ON across subsequent turns until explicitly turned OFF.
 */
export function setPlayerAutoPlay(
  state: GameState,
  color: PlayerColor,
  enabled: boolean,
  options?: { actionId?: string; now?: number }
): ActionResult {
  const actionId = options?.actionId;
  if (isDuplicateAction(state, actionId)) {
    return { ok: true, state, events: [], duplicate: true };
  }
  const player = state.players[color];
  if (!player) {
    return { ok: false, error: 'Player not found', state, events: [] };
  }
  if (player.isBot) {
    return { ok: false, error: 'Bots are always automated', state, events: [] };
  }
  const currentEnabled = Boolean(player.autoPlay);
  if (currentEnabled === enabled) {
    return { ok: true, state, events: [] };
  }
  const now = options?.now ?? Date.now();
  const nextPlayers: Record<PlayerColor, PlayerState | null> = {
    ...state.players,
    [color]: { ...player, autoPlay: enabled },
  };
  const event: LastActionEvent = {
    type: 'AUTO_PLAY_CHANGED',
    actor: color,
    autoPlay: enabled,
    reason: enabled ? 'MANUAL_ON' : 'MANUAL_OFF',
    timestamp: now,
  };
  const nextState: GameState = {
    ...state,
    version: state.version + 1,
    players: nextPlayers,
    turnStartedAt: state.currentTurn === color && !enabled ? now : state.turnStartedAt,
    turnEndsAt:
      state.currentTurn === color && !enabled ? now + state.turnDurationMs : state.turnEndsAt,
    lastEvent: event,
    processedActionIds: recordActionId(state, actionId),
  };
  return { ok: true, state: nextState, events: [event] };
}

export function setPlayerConnection(
  state: GameState,
  color: PlayerColor,
  connected: boolean
): GameState {
  const player = state.players[color];
  if (!player || player.connected === connected) return state;
  return {
    ...state,
    version: state.version + 1,
    players: {
      ...state.players,
      [color]: { ...player, connected },
    },
  };
}

/**
 * Updates cosmetic skins for a REAL human player ONLY.
 * Bots are strictly locked to default skins (dice: 'classic', token: 'agaric').
 */
export function updatePlayerSkins(
  state: GameState,
  color: PlayerColor,
  diceSkinId: string,
  tokenSkinId: string
): GameState {
  const player = state.players[color];
  if (!player || player.isBot) return state;
  if (player.diceSkinId === diceSkinId && player.tokenSkinId === tokenSkinId) return state;
  return {
    ...state,
    version: state.version + 1,
    players: {
      ...state.players,
      [color]: {
        ...player,
        diceSkinId,
        tokenSkinId,
      },
    },
  };
}
