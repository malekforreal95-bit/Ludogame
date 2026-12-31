import { STEPS_IN_YARD } from '../engine/BoardGeometry.ts';
import {
  getLegalMovesAcrossPool,
  getLegalMovesForPlayer,
  getUnusedRollsForPlayer,
} from '../engine/TokenMovementEngine.ts';
import type {
  AccumulatedRoll,
  GameState,
  MoveOption,
  PlayerColor,
} from '../engine/types.ts';

export interface AutoMoveCandidate {
  color: PlayerColor;
  tokenId: number;
  rollId: string;
  option: MoveOption;
}

export interface TokenDiceBadge {
  rollId: string;
  value: number;
}

export interface MiniTokenPickerAnchor {
  placement: 'above' | 'left' | 'right';
  leftPct: number;
  topPct: number;
}

export interface SelectionView {
  usableRolls: AccumulatedRoll[];
  /** Always false: dice results bubble never renders above the dice button. */
  showBubble: boolean;
  legalRollIds: ReadonlySet<string>;
  validRollIdsForSelectedToken: ReadonlySet<string>;
  legalTokenKeys: ReadonlySet<string>;
  /**
   * Deduplicated legal dice results keyed by `${color}:${tokenId}`.
   * Empty until the player explicitly taps a movable token that has 2+ distinct legal dice choices.
   */
  tokenDiceBadges: Record<string, TokenDiceBadge[]>;
  selectedTokenKey: string | null;
  selectedRollId: string | null;
  /** Roll value to show directly on the 3D die face when 1 roll remains. */
  singleOrArmedRollValue: number | null;
  /**
   * Populated ONLY when strictly 1 distinct track token is legally movable,
   * has strictly 1 unique legal dice value, and AUTO PLAY is OFF.
   * Never auto-exits a yard token on 6 and never fires when multiple tokens or choices exist.
   */
  autoMoveCandidate: AutoMoveCandidate | null;
}

export type TokenTapDecision =
  | { kind: 'ignore' }
  | { kind: 'deselect' }
  | { kind: 'select_token'; tokenKey: string }
  | { kind: 'move'; tokenId: number; rollId: string; option: MoveOption };

export type RollTapDecision =
  | { kind: 'ignore' }
  | { kind: 'move'; tokenId: number; rollId: string; option: MoveOption };

/** Returns strictly unused/available rolls for the active turn (never during THREE_SIXES_LOST or GAME_OVER). */
export function getUsableTurnRolls(
  state: GameState,
  color: PlayerColor = state.currentTurn
): AccumulatedRoll[] {
  if (state.phase === 'GAME_OVER' || state.phase === 'THREE_SIXES_LOST') return [];
  if (state.currentTurn !== color) return [];
  return getUnusedRollsForPlayer(state, color);
}

/** Bubble above the dice button is permanently disabled. */
export function shouldShowDiceBubble(
  _usableRolls: AccumulatedRoll[],
  _isCurrentTurn: boolean,
  _isRolling: boolean
): boolean {
  return false;
}

/**
 * Computes responsive screen-percentage placement for the mini-token picker:
 * - Primary: directly ABOVE the selected token, horizontally clamped within board bounds.
 * - Tight top-edge fallback (`viewY < 2.2`): cleanly BESIDE the token (inward toward center).
 * - NEVER below the token and NEVER above the dice button.
 */
export function getMiniTokenPickerAnchor(
  viewX: number,
  viewY: number,
  boardSize = 15,
  optionCount = 2
): MiniTokenPickerAnchor {
  const tokenLeftPct = (viewX / boardSize) * 100;
  const tokenTopPct = (viewY / boardSize) * 100;
  const cellPct = 100 / boardSize;

  if (viewY < 2.2) {
    const placeRight = viewX < boardSize / 2;
    return {
      placement: placeRight ? 'right' : 'left',
      leftPct: placeRight
        ? Math.min(92, tokenLeftPct + cellPct * 0.68)
        : Math.max(8, tokenLeftPct - cellPct * 0.68),
      topPct: Math.max(6, Math.min(92, tokenTopPct - cellPct * 0.12)),
    };
  }

  const halfClusterPct = Math.min(26, Math.max(8.5, optionCount * 5.8 + 1.5));
  const leftPct = Math.max(halfClusterPct + 1.5, Math.min(100 - halfClusterPct - 1.5, tokenLeftPct));
  const topPct = Math.max(6, tokenTopPct - cellPct * 0.92);

  return {
    placement: 'above',
    leftPct,
    topPct,
  };
}

export function computeSelectionView(params: {
  state: GameState;
  viewerColor: PlayerColor;
  explicitlySelectedRollId: string | null;
  selectedTokenKey: string | null;
  locked: boolean;
  isRolling: boolean;
  autoPlayEnabled?: boolean;
}): SelectionView {
  const {
    state,
    viewerColor,
    selectedTokenKey,
    locked,
    isRolling,
    autoPlayEnabled = false,
  } = params;

  const usableRolls = getUsableTurnRolls(state, state.currentTurn);

  const isViewerMoveTurn =
    !autoPlayEnabled &&
    !locked &&
    !isRolling &&
    state.phase === 'AWAITING_MOVE' &&
    state.currentTurn === viewerColor &&
    usableRolls.length > 0;

  if (!isViewerMoveTurn) {
    const singleRollVal = usableRolls.length === 1 ? usableRolls[0].value : null;
    return {
      usableRolls,
      showBubble: false,
      legalRollIds: new Set<string>(),
      validRollIdsForSelectedToken: new Set<string>(),
      legalTokenKeys: new Set<string>(),
      tokenDiceBadges: {},
      selectedTokenKey: null,
      selectedRollId: null,
      singleOrArmedRollValue: singleRollVal,
      autoMoveCandidate: null,
    };
  }

  const allPairs = getLegalMovesAcrossPool(state, viewerColor);
  const legalRollIds = new Set<string>();
  const legalTokenKeys = new Set<string>();
  const distinctAllValues = new Set<number>();

  for (const p of allPairs) {
    legalRollIds.add(p.roll.id);
    legalTokenKeys.add(`${p.option.color}:${p.option.tokenId}`);
    distinctAllValues.add(p.roll.value);
  }

  // Keep selectedTokenKey ONLY if it is still legal and actually has 2+ distinct dice choices
  let validSelectedTokenKey: string | null = null;
  const tokenDiceBadges: Record<string, TokenDiceBadge[]> = {};
  const validRollIdsForSelectedToken = new Set<string>();

  if (selectedTokenKey && legalTokenKeys.has(selectedTokenKey)) {
    const seenVals = new Set<number>();
    const list: TokenDiceBadge[] = [];
    for (const p of allPairs) {
      const key = `${p.option.color}:${p.option.tokenId}`;
      if (key !== selectedTokenKey) continue;
      validRollIdsForSelectedToken.add(p.roll.id);
      if (!seenVals.has(p.roll.value)) {
        seenVals.add(p.roll.value);
        list.push({ rollId: p.roll.id, value: p.roll.value });
      }
    }
    if (list.length >= 2) {
      validSelectedTokenKey = selectedTokenKey;
      tokenDiceBadges[validSelectedTokenKey] = list;
    } else {
      validRollIdsForSelectedToken.clear();
    }
  }

  // 3-second single-token auto-move:
  // ONLY when strictly 1 movable track token exists AND strictly 1 unique legal dice value exists.
  // Never auto-exits a yard token on 6 and never fires when multiple tokens or choices exist.
  let autoMoveCandidate: AutoMoveCandidate | null = null;
  if (
    legalTokenKeys.size === 1 &&
    distinctAllValues.size === 1 &&
    !validSelectedTokenKey &&
    allPairs.length >= 1
  ) {
    const first = allPairs[0];
    if (first.option.fromSteps !== STEPS_IN_YARD) {
      autoMoveCandidate = {
        color: first.option.color,
        tokenId: first.option.tokenId,
        rollId: first.roll.id,
        option: first.option,
      };
    }
  }

  const singleOrArmedRollValue = usableRolls.length === 1 ? usableRolls[0].value : null;

  return {
    usableRolls,
    showBubble: false,
    legalRollIds,
    validRollIdsForSelectedToken,
    legalTokenKeys,
    tokenDiceBadges,
    selectedTokenKey: validSelectedTokenKey,
    selectedRollId: null,
    singleOrArmedRollValue,
    autoMoveCandidate,
  };
}

/**
 * Resolves tapping a token on the board:
 * - 0 legal moves (or wrong turn / AUTO PLAY ON): ignore.
 * - Exactly 1 distinct legal dice value: execute IMMEDIATELY on 1 tap (no mini-tokens, no extra tap).
 * - 2+ distinct legal dice values: select token to display mini-tokens above it (or deselect if tapped again).
 */
export function resolveTokenTapDecision(params: {
  state: GameState;
  viewerColor: PlayerColor;
  color: PlayerColor;
  tokenId: number;
  explicitlySelectedRollId: string | null;
  selectedTokenKey: string | null;
}): TokenTapDecision {
  const { state, viewerColor, color, tokenId, selectedTokenKey } = params;

  if (color !== viewerColor || state.currentTurn !== viewerColor) return { kind: 'ignore' };
  if (state.phase !== 'AWAITING_MOVE') return { kind: 'ignore' };
  if (state.players[viewerColor]?.autoPlay) return { kind: 'ignore' };

  const usableRolls = getUsableTurnRolls(state, viewerColor);
  if (usableRolls.length === 0) return { kind: 'ignore' };

  const matches: Array<{ roll: AccumulatedRoll; option: MoveOption }> = [];
  for (const roll of usableRolls) {
    const opt = getLegalMovesForPlayer(state, viewerColor, roll.value).find(
      (m) => m.tokenId === tokenId
    );
    if (opt) matches.push({ roll, option: opt });
  }

  if (matches.length === 0) return { kind: 'ignore' };

  const distinctValues = new Set(matches.map((m) => m.roll.value));
  if (distinctValues.size === 1) {
    const chosen = matches[0];
    return {
      kind: 'move',
      tokenId,
      rollId: chosen.roll.id,
      option: chosen.option,
    };
  }

  const tokenKey = `${color}:${tokenId}`;
  if (selectedTokenKey === tokenKey) {
    return { kind: 'deselect' };
  }
  return { kind: 'select_token', tokenKey };
}

/**
 * Resolves tapping a specific mini-token dice option above the selected token.
 * Requires an active selectedTokenKey and rejects any roll that token cannot legally use.
 */
export function resolveRollTapDecision(params: {
  state: GameState;
  viewerColor: PlayerColor;
  rollId: string;
  explicitlySelectedRollId: string | null;
  selectedTokenKey: string | null;
}): RollTapDecision {
  const { state, viewerColor, rollId, selectedTokenKey } = params;

  if (!selectedTokenKey) return { kind: 'ignore' };
  if (state.currentTurn !== viewerColor || state.phase !== 'AWAITING_MOVE') {
    return { kind: 'ignore' };
  }
  if (state.players[viewerColor]?.autoPlay) return { kind: 'ignore' };

  const usableRolls = getUsableTurnRolls(state, viewerColor);
  const targetRoll = usableRolls.find((r) => r.id === rollId);
  if (!targetRoll) return { kind: 'ignore' };

  const [selColor, selIdStr] = selectedTokenKey.split(':');
  const selTokenId = Number(selIdStr);
  if (selColor !== viewerColor || !Number.isInteger(selTokenId)) {
    return { kind: 'ignore' };
  }

  const legalOpt = getLegalMovesForPlayer(state, viewerColor, targetRoll.value).find(
    (m) => m.tokenId === selTokenId
  );
  if (!legalOpt) return { kind: 'ignore' };

  return { kind: 'move', tokenId: selTokenId, rollId: targetRoll.id, option: legalOpt };
}
