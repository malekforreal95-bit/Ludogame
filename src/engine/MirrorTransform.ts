import { BOARD_SIZE } from './BoardGeometry.ts';
import { ArrowDirection, GridCoord, PlayerColor, Point2D } from './types.ts';

/**
 * Mirror Perspective Rotation Degrees (Clockwise) so the local viewer's color
 * ALWAYS appears at the BOTTOM-LEFT corner of the screen:
 *
 * Canonical board (0°):
 *   TL = Green, TR = Yellow, BL = Red, BR = Blue
 *
 * Rotations:
 *   red    ->   0° CW  (BL = Red)
 *   blue   ->  90° CW  (BL = Blue,   TL = Red,    TR = Green,  BR = Yellow)
 *   yellow -> 180° CW  (BL = Yellow, TL = Blue,   TR = Red,    BR = Green)
 *   green  -> 270° CW  (BL = Green,  TL = Yellow, TR = Blue,   BR = Red)
 */
export type RotationDegrees = 0 | 90 | 180 | 270;

export const PERSPECTIVE_ROTATION: Record<PlayerColor, RotationDegrees> = {
  red: 0,
  blue: 90,
  yellow: 180,
  green: 270,
};

export type ScreenCorner = 'bottom-left' | 'top-left' | 'top-right' | 'bottom-right';

export function getPerspectiveRotation(viewerColor: PlayerColor): RotationDegrees {
  return PERSPECTIVE_ROTATION[viewerColor];
}

/**
 * Rotates a continuous point (in 0..15 board space) from Canonical -> Viewer Screen space.
 */
export function transformPointToView(point: Point2D, viewerColor: PlayerColor): Point2D {
  const rot = PERSPECTIVE_ROTATION[viewerColor];
  switch (rot) {
    case 0:
      return { x: point.x, y: point.y };
    case 90:
      return { x: BOARD_SIZE - point.y, y: point.x };
    case 180:
      return { x: BOARD_SIZE - point.x, y: BOARD_SIZE - point.y };
    case 270:
      return { x: point.y, y: BOARD_SIZE - point.x };
  }
}

/**
 * Inverse transform: maps Viewer Screen space point back to Canonical 0..15 space.
 */
export function inverseTransformPoint(point: Point2D, viewerColor: PlayerColor): Point2D {
  const rot = PERSPECTIVE_ROTATION[viewerColor];
  switch (rot) {
    case 0:
      return { x: point.x, y: point.y };
    case 90:
      return { x: point.y, y: BOARD_SIZE - point.x };
    case 180:
      return { x: BOARD_SIZE - point.x, y: BOARD_SIZE - point.y };
    case 270:
      return { x: BOARD_SIZE - point.y, y: point.x };
  }
}

/**
 * Rotates a discrete 15x15 grid cell (col, row in 0..14) from Canonical -> Viewer Screen space.
 */
export function transformCellToView(coord: GridCoord, viewerColor: PlayerColor): GridCoord {
  const maxIdx = BOARD_SIZE - 1;
  const rot = PERSPECTIVE_ROTATION[viewerColor];
  switch (rot) {
    case 0:
      return { col: coord.col, row: coord.row };
    case 90:
      return { col: maxIdx - coord.row, row: coord.col };
    case 180:
      return { col: maxIdx - coord.col, row: maxIdx - coord.row };
    case 270:
      return { col: coord.row, row: maxIdx - coord.col };
  }
}

/**
 * Rotates a discrete directional arrow using the EXACT same transformation
 * as the board geometry, guaranteeing arrows always point to the visual next square.
 */
export function transformDirectionToView(
  direction: ArrowDirection,
  viewerColor: PlayerColor
): ArrowDirection {
  const order: ArrowDirection[] = ['up', 'right', 'down', 'left'];
  const idx = order.indexOf(direction);
  const steps = PERSPECTIVE_ROTATION[viewerColor] / 90;
  return order[(idx + steps) % 4];
}

export function directionToAngleDeg(direction: ArrowDirection): number {
  switch (direction) {
    case 'right':
      return 0;
    case 'down':
      return 90;
    case 'left':
      return 180;
    case 'up':
      return 270;
  }
}

/**
 * Returns which visual screen corner each player color sits in for a given viewer.
 * Guarantee: getScreenCornerForColor(viewer, viewer) === 'bottom-left' ALWAYS.
 */
export function getScreenCornerForColor(
  targetColor: PlayerColor,
  viewerColor: PlayerColor
): ScreenCorner {
  const canonicalPoints: Record<PlayerColor, Point2D> = {
    green: { x: 2, y: 2 },
    yellow: { x: 12, y: 2 },
    red: { x: 2, y: 12 },
    blue: { x: 12, y: 12 },
  };
  const viewPt = transformPointToView(canonicalPoints[targetColor], viewerColor);
  const isLeft = viewPt.x < BOARD_SIZE / 2;
  const isTop = viewPt.y < BOARD_SIZE / 2;

  if (isLeft && !isTop) return 'bottom-left';
  if (isLeft && isTop) return 'top-left';
  if (!isLeft && isTop) return 'top-right';
  return 'bottom-right';
}

export function getColorAtScreenCorner(
  corner: ScreenCorner,
  viewerColor: PlayerColor
): PlayerColor {
  const colors: PlayerColor[] = ['red', 'yellow', 'green', 'blue'];
  return colors.find((c) => getScreenCornerForColor(c, viewerColor) === corner) ?? viewerColor;
}

/**
 * Converts a continuous 0..15 point into exact percentage coordinates (0..100%)
 * for zero-drift DOM overlay positioning at any screen size.
 */
export function pointToPercent(point: Point2D): { leftPct: number; topPct: number } {
  return {
    leftPct: (point.x / BOARD_SIZE) * 100,
    topPct: (point.y / BOARD_SIZE) * 100,
  };
}
