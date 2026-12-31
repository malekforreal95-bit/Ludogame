import { OUTER_TRACK_LENGTH, YARDS } from './BoardGeometry.ts';
import { ArrowDirection, GridCoord, PlayerColor, TrackCell } from './types.ts';

/**
 * Exact 52-cell clockwise outer loop in canonical 15x15 coordinates.
 * Starting at Red's exit square (index 0 = (6,13)).
 */
const RAW_OUTER_COORDS: readonly GridCoord[] = [
  // Quarter 0 — Red side (0..12)
  { col: 6, row: 13 }, // 0  RED START
  { col: 6, row: 12 }, // 1
  { col: 6, row: 11 }, // 2
  { col: 6, row: 10 }, // 3
  { col: 6, row: 9 },  // 4
  { col: 5, row: 8 },  // 5
  { col: 4, row: 8 },  // 6
  { col: 3, row: 8 },  // 7
  { col: 2, row: 8 },  // 8  SAFE STAR
  { col: 1, row: 8 },  // 9
  { col: 0, row: 8 },  // 10
  { col: 0, row: 7 },  // 11 GREEN HOME ENTRY
  { col: 0, row: 6 },  // 12

  // Quarter 1 — Green side (13..25)
  { col: 1, row: 6 },  // 13 GREEN START
  { col: 2, row: 6 },  // 14
  { col: 3, row: 6 },  // 15
  { col: 4, row: 6 },  // 16
  { col: 5, row: 6 },  // 17
  { col: 6, row: 5 },  // 18
  { col: 6, row: 4 },  // 19
  { col: 6, row: 3 },  // 20
  { col: 6, row: 2 },  // 21 SAFE STAR
  { col: 6, row: 1 },  // 22
  { col: 6, row: 0 },  // 23
  { col: 7, row: 0 },  // 24 YELLOW HOME ENTRY
  { col: 8, row: 0 },  // 25

  // Quarter 2 — Yellow side (26..38)
  { col: 8, row: 1 },  // 26 YELLOW START
  { col: 8, row: 2 },  // 27
  { col: 8, row: 3 },  // 28
  { col: 8, row: 4 },  // 29
  { col: 8, row: 5 },  // 30
  { col: 9, row: 6 },  // 31
  { col: 10, row: 6 }, // 32
  { col: 11, row: 6 }, // 33
  { col: 12, row: 6 }, // 34 SAFE STAR
  { col: 13, row: 6 }, // 35
  { col: 14, row: 6 }, // 36
  { col: 14, row: 7 }, // 37 BLUE HOME ENTRY
  { col: 14, row: 8 }, // 38

  // Quarter 3 — Blue side (39..51)
  { col: 13, row: 8 }, // 39 BLUE START
  { col: 12, row: 8 }, // 40
  { col: 11, row: 8 }, // 41
  { col: 10, row: 8 }, // 42
  { col: 9, row: 8 },  // 43
  { col: 8, row: 9 },  // 44
  { col: 8, row: 10 }, // 45
  { col: 8, row: 11 }, // 46
  { col: 8, row: 12 }, // 47 SAFE STAR
  { col: 8, row: 13 }, // 48
  { col: 8, row: 14 }, // 49
  { col: 7, row: 14 }, // 50 RED HOME ENTRY
  { col: 6, row: 14 }, // 51
];

export const START_INDEX_BY_COLOR: Record<PlayerColor, number> = {
  red: YARDS.red.startTrackIndex,       // 0
  green: YARDS.green.startTrackIndex,   // 13
  yellow: YARDS.yellow.startTrackIndex, // 26
  blue: YARDS.blue.startTrackIndex,     // 39
};

export const HOME_ENTRY_BY_COLOR: Record<PlayerColor, number> = {
  red: YARDS.red.homeEntryTrackIndex,       // 50
  green: YARDS.green.homeEntryTrackIndex,   // 11
  yellow: YARDS.yellow.homeEntryTrackIndex, // 24
  blue: YARDS.blue.homeEntryTrackIndex,     // 37
};

export const SAFE_STAR_INDICES: ReadonlySet<number> = new Set([8, 21, 34, 47]);
export const SAFE_START_INDICES: ReadonlySet<number> = new Set([0, 13, 26, 39]);

export function deriveDirection(from: GridCoord, to: GridCoord): ArrowDirection {
  const dc = to.col - from.col;
  const dr = to.row - from.row;
  if (Math.abs(dc) >= Math.abs(dr)) {
    return dc >= 0 ? 'right' : 'left';
  }
  return dr >= 0 ? 'down' : 'up';
}

function findStartColor(index: number): PlayerColor | null {
  for (const color of ['red', 'green', 'yellow', 'blue'] as PlayerColor[]) {
    if (START_INDEX_BY_COLOR[color] === index) return color;
  }
  return null;
}

function findHomeEntryColor(index: number): PlayerColor | null {
  for (const color of ['red', 'green', 'yellow', 'blue'] as PlayerColor[]) {
    if (HOME_ENTRY_BY_COLOR[color] === index) return color;
  }
  return null;
}

/**
 * Centralized single source of truth for the entire 52-cell outer loop.
 * Every cell knows its coordinates, neighbors, start/entry role, safe flag,
 * and arrow direction derived mathematically from (current -> next).
 */
export const OUTER_TRACK: readonly TrackCell[] = RAW_OUTER_COORDS.map((coord, index) => {
  const prevIndex = (index - 1 + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH;
  const nextIndex = (index + 1) % OUTER_TRACK_LENGTH;
  const homeEntryColor = findHomeEntryColor(index);
  const startColor = findStartColor(index);
  const isStar = SAFE_STAR_INDICES.has(index);
  const isSafe = isStar || startColor !== null;

  // Arrow on home-entry cells points into the color's home column;
  // arrow on all other track cells points strictly to nextIndex on the outer loop.
  const arrowDir: ArrowDirection = homeEntryColor
    ? deriveDirection(coord, YARDS[homeEntryColor].homeColumnCells[0])
    : deriveDirection(coord, RAW_OUTER_COORDS[nextIndex]);

  return {
    index,
    col: coord.col,
    row: coord.row,
    prevIndex,
    nextIndex,
    arrowDir,
    startColor,
    homeEntryColor,
    isSafe,
    isStar,
    zone: 'outer',
  };
});

/**
 * Pre-computed entry arrows for each color:
 * Positioned on the outer home-entry cell pointing straight into that color's home lane.
 */
export const COLOR_ENTRY_ARROWS: readonly {
  color: PlayerColor;
  col: number;
  row: number;
  direction: ArrowDirection;
}[] = (['red', 'green', 'yellow', 'blue'] as PlayerColor[]).map((color) => {
  const entryCell = OUTER_TRACK[HOME_ENTRY_BY_COLOR[color]];
  const firstHome = YARDS[color].homeColumnCells[0];
  return {
    color,
    col: entryCell.col,
    row: entryCell.row,
    direction: deriveDirection(entryCell, firstHome),
  };
});

export function getOuterTrackIndex(color: PlayerColor, steps: number): number | null {
  if (steps < 0 || steps > 50) return null;
  return (START_INDEX_BY_COLOR[color] + steps) % OUTER_TRACK_LENGTH;
}

export function getHomeColumnCoord(color: PlayerColor, steps: number): GridCoord | null {
  if (steps < 51 || steps > 55) return null;
  return YARDS[color].homeColumnCells[steps - 51];
}

export function getOuterTrackCell(trackIndex: number): TrackCell {
  const normalized = ((trackIndex % OUTER_TRACK_LENGTH) + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH;
  return OUTER_TRACK[normalized];
}
