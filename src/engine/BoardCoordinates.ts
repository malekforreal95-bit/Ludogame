import {
  STEPS_FIRST_HOME_COL,
  STEPS_GOAL,
  STEPS_IN_YARD,
  STEPS_LAST_HOME_COL,
  STEPS_LAST_OUTER,
  YARDS,
  gridCellCenter,
} from './BoardGeometry.ts';
import { getHomeColumnCoord, getOuterTrackCell, getOuterTrackIndex } from './BoardPath.ts';
import { PlayerColor, Point2D, TokenState, TokenZone } from './types.ts';

export interface ResolvedTokenLocation {
  zone: TokenZone;
  col: number | null;
  row: number | null;
  trackIndex: number | null;
  center: Point2D;
}

/**
 * Unified Board Coordinate Mapping:
 * Maps (color, tokenId, steps) strictly to canonical 0..15 board coordinates.
 */
export function resolveTokenLocation(
  color: PlayerColor,
  tokenId: number,
  steps: number
): ResolvedTokenLocation {
  if (steps === STEPS_IN_YARD) {
    const slot = YARDS[color].slotCenters[tokenId] ?? YARDS[color].slotCenters[0];
    return {
      zone: 'yard',
      col: null,
      row: null,
      trackIndex: null,
      center: { x: slot.x, y: slot.y },
    };
  }

  if (steps >= 0 && steps <= STEPS_LAST_OUTER) {
    const trackIndex = getOuterTrackIndex(color, steps)!;
    const cell = getOuterTrackCell(trackIndex);
    return {
      zone: 'outer',
      col: cell.col,
      row: cell.row,
      trackIndex,
      center: gridCellCenter(cell),
    };
  }

  if (steps >= STEPS_FIRST_HOME_COL && steps <= STEPS_LAST_HOME_COL) {
    const coord = getHomeColumnCoord(color, steps)!;
    return {
      zone: 'home_col',
      col: coord.col,
      row: coord.row,
      trackIndex: null,
      center: gridCellCenter(coord),
    };
  }

  // Goal triangle center (steps === STEPS_GOAL === 56)
  const goal = YARDS[color].goalCenter;
  return {
    zone: 'goal',
    col: null,
    row: null,
    trackIndex: null,
    center: { x: goal.x, y: goal.y },
  };
}

/**
 * Returns the exact sequence of canonical center points a token visits
 * step-by-step from `fromSteps` to `toSteps`.
 */
export function getStepByStepPath(
  color: PlayerColor,
  tokenId: number,
  fromSteps: number,
  toSteps: number
): Point2D[] {
  if (fromSteps === STEPS_IN_YARD && toSteps === 0) {
    return [resolveTokenLocation(color, tokenId, 0).center];
  }
  const coords: Point2D[] = [];
  for (let s = fromSteps + 1; s <= toSteps; s++) {
    coords.push(resolveTokenLocation(color, tokenId, s).center);
  }
  return coords;
}

/**
 * Grouping key so overlapping tokens on the exact same board square or goal
 * fan out symmetrically without colliding visually.
 */
export function getOccupancyKey(token: TokenState): string {
  const loc = resolveTokenLocation(token.color, token.id, token.steps);
  if (loc.zone === 'yard') return `yard:${token.color}:${token.id}`;
  if (loc.zone === 'outer') return `outer:${loc.trackIndex}`;
  if (loc.zone === 'home_col') return `home:${token.color}:${token.steps}`;
  return `goal:${token.color}`;
}

export interface StackPlacement {
  offsetX: number; // in board cell units
  offsetY: number;
  scale: number;
}

/**
 * Clean, symmetric offsets when 1..8 tokens occupy the same square or goal.
 */
export function getStackPlacement(indexInStack: number, totalInStack: number): StackPlacement {
  if (totalInStack <= 1) {
    return { offsetX: 0, offsetY: 0, scale: 1 };
  }
  if (totalInStack === 2) {
    const dx = indexInStack === 0 ? -0.17 : 0.17;
    return { offsetX: dx, offsetY: 0, scale: 0.78 };
  }
  if (totalInStack === 3) {
    const positions = [
      { x: 0, y: -0.16 },
      { x: -0.17, y: 0.13 },
      { x: 0.17, y: 0.13 },
    ];
    const p = positions[indexInStack] ?? positions[0];
    return { offsetX: p.x, offsetY: p.y, scale: 0.7 };
  }
  if (totalInStack === 4) {
    const positions = [
      { x: -0.17, y: -0.16 },
      { x: 0.17, y: -0.16 },
      { x: -0.17, y: 0.16 },
      { x: 0.17, y: 0.16 },
    ];
    const p = positions[indexInStack] ?? positions[0];
    return { offsetX: p.x, offsetY: p.y, scale: 0.64 };
  }
  // 5+ tokens arranged tightly in a ring strictly inside the cell
  const angle = (indexInStack / totalInStack) * Math.PI * 2 - Math.PI / 2;
  const r = 0.22;
  return {
    offsetX: Math.cos(angle) * r,
    offsetY: Math.sin(angle) * r,
    scale: 0.56,
  };
}

export const GOAL_STEPS_VALUE = STEPS_GOAL;
