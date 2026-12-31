import { GridCoord, PlayerColor, Point2D, TeamId } from './types.ts';

/**
 * Canonical 15x15 Ludo Board Geometry (Top-Down 2D)
 * Fixed orientation:
 *   Top-Left:     Green  (cols 0..5,  rows 0..5)
 *   Top-Right:    Yellow (cols 9..14, rows 0..5)
 *   Bottom-Left:  Red    (cols 0..5,  rows 9..14)
 *   Bottom-Right: Blue   (cols 9..14, rows 9..14)
 */
export const BOARD_SIZE = 15;
export const OUTER_TRACK_LENGTH = 52;
export const HOME_COLUMN_LENGTH = 5;
export const TOKENS_PER_PLAYER = 4;

/**
 * Token progress scale:
 *   -1     = In Yard
 *    0..50 = On Outer Track (51 squares around board before turning into home column)
 *   51..55 = Inside 5-cell colored Home Column
 *   56     = Inside Center Goal Triangle (6th finishing step)
 */
export const STEPS_IN_YARD = -1;
export const STEPS_LAST_OUTER = 50;
export const STEPS_FIRST_HOME_COL = 51;
export const STEPS_LAST_HOME_COL = 55;
export const STEPS_GOAL = 56;

/**
 * Atomic seat join assignment order (strictly no manual color picker):
 *   1st player -> Red (Host, Team 1)
 *   2nd player -> Yellow (Team 1 in 2v2; opponent in 2P)
 *   3rd player -> Green (Team 2)
 *   4th player -> Blue (Team 2)
 */
export const JOIN_COLOR_ORDER: readonly PlayerColor[] = ['red', 'yellow', 'green', 'blue'];

/**
 * Clockwise turn rotation around the physical board perimeter.
 * In 2v2 Teams mode this naturally alternates Team 1 -> Team 2 -> Team 1 -> Team 2.
 */
export const CLOCKWISE_TURN_ORDER: readonly PlayerColor[] = ['red', 'green', 'yellow', 'blue'];

export const TWO_PLAYER_TURN_ORDER: readonly PlayerColor[] = ['red', 'yellow'];

export const TEAM_BY_COLOR: Record<PlayerColor, TeamId> = {
  red: 1,
  yellow: 1,
  green: 2,
  blue: 2,
};

export interface ColorVisualTheme {
  id: PlayerColor;
  label: string;
  primary: string;
  light: string;
  dark: string;
  accent: string;
  trackTint: string;
  border: string;
  glow: string;
}

export const COLOR_THEMES: Record<PlayerColor, ColorVisualTheme> = {
  red: {
    id: 'red',
    label: 'Red',
    primary: '#dc2626',
    light: '#ff5f5f',
    dark: '#8f1313',
    accent: '#fecaca',
    trackTint: '#fee2e2',
    border: '#7f1d1d',
    glow: 'rgba(239, 68, 68, 0.72)',
  },
  yellow: {
    id: 'yellow',
    label: 'Yellow',
    primary: '#f5b800',
    light: '#ffe45e',
    dark: '#b37e00',
    accent: '#fef3c7',
    trackTint: '#fef9c3',
    border: '#92400e',
    glow: 'rgba(250, 204, 21, 0.78)',
  },
  green: {
    id: 'green',
    label: 'Green',
    primary: '#16a34a',
    light: '#4ade80',
    dark: '#0f6b30',
    accent: '#bbf7d0',
    trackTint: '#dcfce7',
    border: '#14532d',
    glow: 'rgba(34, 197, 94, 0.72)',
  },
  blue: {
    id: 'blue',
    label: 'Blue',
    primary: '#2563eb',
    light: '#60a5fa',
    dark: '#163b96',
    accent: '#bfdbfe',
    trackTint: '#dbeafe',
    border: '#1e3a8a',
    glow: 'rgba(59, 130, 246, 0.76)',
  },
};

export interface YardDefinition {
  color: PlayerColor;
  originCol: number;
  originRow: number;
  size: number;
  /** Exact canonical center coordinates (in 0..15 space) for the 4 base slots. */
  slotCenters: [Point2D, Point2D, Point2D, Point2D];
  /** Exact canonical center inside the 3x3 center goal triangle. */
  goalCenter: Point2D;
  /** Corner position of the 3x3 triangle polygon vertices (in 0..15 space). */
  goalTrianglePoints: [Point2D, Point2D, Point2D];
  startTrackIndex: number;
  homeEntryTrackIndex: number;
  homeColumnCells: GridCoord[];
}

export const YARDS: Record<PlayerColor, YardDefinition> = {
  green: {
    color: 'green',
    originCol: 0,
    originRow: 0,
    size: 6,
    // Inner white plate spans [1..5, 1..5]; slots symmetrically at center 3 ± 0.95
    slotCenters: [
      { x: 2.05, y: 2.05 },
      { x: 3.95, y: 2.05 },
      { x: 2.05, y: 3.95 },
      { x: 3.95, y: 3.95 },
    ],
    goalCenter: { x: 6.55, y: 7.5 },
    goalTrianglePoints: [
      { x: 6, y: 6 },
      { x: 6, y: 9 },
      { x: 7.5, y: 7.5 },
    ],
    startTrackIndex: 13,
    homeEntryTrackIndex: 11,
    homeColumnCells: [
      { col: 1, row: 7 },
      { col: 2, row: 7 },
      { col: 3, row: 7 },
      { col: 4, row: 7 },
      { col: 5, row: 7 },
    ],
  },
  yellow: {
    color: 'yellow',
    originCol: 9,
    originRow: 0,
    size: 6,
    slotCenters: [
      { x: 11.05, y: 2.05 },
      { x: 12.95, y: 2.05 },
      { x: 11.05, y: 3.95 },
      { x: 12.95, y: 3.95 },
    ],
    goalCenter: { x: 7.5, y: 6.55 },
    goalTrianglePoints: [
      { x: 6, y: 6 },
      { x: 9, y: 6 },
      { x: 7.5, y: 7.5 },
    ],
    startTrackIndex: 26,
    homeEntryTrackIndex: 24,
    homeColumnCells: [
      { col: 7, row: 1 },
      { col: 7, row: 2 },
      { col: 7, row: 3 },
      { col: 7, row: 4 },
      { col: 7, row: 5 },
    ],
  },
  red: {
    color: 'red',
    originCol: 0,
    originRow: 9,
    size: 6,
    slotCenters: [
      { x: 2.05, y: 11.05 },
      { x: 3.95, y: 11.05 },
      { x: 2.05, y: 12.95 },
      { x: 3.95, y: 12.95 },
    ],
    goalCenter: { x: 7.5, y: 8.45 },
    goalTrianglePoints: [
      { x: 6, y: 9 },
      { x: 9, y: 9 },
      { x: 7.5, y: 7.5 },
    ],
    startTrackIndex: 0,
    homeEntryTrackIndex: 50,
    homeColumnCells: [
      { col: 7, row: 13 },
      { col: 7, row: 12 },
      { col: 7, row: 11 },
      { col: 7, row: 10 },
      { col: 7, row: 9 },
    ],
  },
  blue: {
    color: 'blue',
    originCol: 9,
    originRow: 9,
    size: 6,
    slotCenters: [
      { x: 11.05, y: 11.05 },
      { x: 12.95, y: 11.05 },
      { x: 11.05, y: 12.95 },
      { x: 12.95, y: 12.95 },
    ],
    goalCenter: { x: 8.45, y: 7.5 },
    goalTrianglePoints: [
      { x: 9, y: 6 },
      { x: 9, y: 9 },
      { x: 7.5, y: 7.5 },
    ],
    startTrackIndex: 39,
    homeEntryTrackIndex: 37,
    homeColumnCells: [
      { col: 13, row: 7 },
      { col: 12, row: 7 },
      { col: 11, row: 7 },
      { col: 10, row: 7 },
      { col: 9, row: 7 },
    ],
  },
};

export function gridCellCenter(coord: GridCoord): Point2D {
  return { x: coord.col + 0.5, y: coord.row + 0.5 };
}
