import { YARDS, gridCellCenter } from './BoardGeometry.ts';
import { getOuterTrackCell } from './BoardPath.ts';
import { BoardVariant, PlayerColor, Point2D } from './types.ts';

export interface SharedMainArrowDef {
  id: string;
  kind: 'main';
  triggerTrackIndex: number;
  targetTrackIndex: number;
  stepDelta: number;
  /**Tail cell (canonical grid) where the feather end starts */
  fromCell: { col: number; row: number };
  /**Head cell (canonical grid) where the arrowhead lands */
  toCell: { col: number; row: number };
  /**Canonical center waypoints followed smoothly by the moving token */
  waypoints: Point2D[];
}

export interface HomeEntryArrowDef {
  id: string;
  kind: 'home_entry';
  allowedColor: PlayerColor;
  /**Activation step in the color's canonical progress (48 = one square past star) */
  triggerPlayerSteps: number;
  /**Canonical outer track index matching `triggerPlayerSteps` for `allowedColor` */
  triggerTrackIndex: number;
  /**Destination steps inside that color's home column (51 = first home column cell) */
  targetPlayerSteps: number;
  fromCell: { col: number; row: number };
  toCell: { col: number; row: number };
  /**Smooth U-curve center waypoints through the outer tip straight into home cell 0 */
  waypoints: Point2D[];
}

export interface ModeRulesConfig {
  id: BoardVariant;
  label: string;
  arrowsEnabled: boolean;
  extraRollOnSix: boolean;
  extraRollOnCapture: boolean;
  extraRollOnHome: boolean;
  extraRollOnArrow: boolean;
  cancelThirdConsecutiveSixOnly: boolean;
  exactHomeEntryRequired: boolean;
  allowSameColorStacking: boolean;
  sharedMainArrows: readonly SharedMainArrowDef[];
  homeEntryArrows: readonly HomeEntryArrowDef[];
}

/**
 * Authoritative shared diagonal inner-corner arrows from Ludo STAR Arrow Mode reference:
 *   - (6,9) [track 4]  -> (5,8) [track 5]
 *   - (5,6) [track 17] -> (6,5) [track 18]
 *   - (8,5) [track 30] -> (9,6) [track 31]
 *   - (9,8) [track 43] -> (8,9) [track 44]
 * Every color traverses all 4 corners and may activate any of these 4 shared arrows.
 */
const ARROW_SHARED_MAIN_DEFS: readonly SharedMainArrowDef[] = [
  { triggerTrackIndex: 4, targetTrackIndex: 5, id: 'main_bottom_left' },
  { triggerTrackIndex: 17, targetTrackIndex: 18, id: 'main_top_left' },
  { triggerTrackIndex: 30, targetTrackIndex: 31, id: 'main_top_right' },
  { triggerTrackIndex: 43, targetTrackIndex: 44, id: 'main_bottom_right' },
].map(({ id, triggerTrackIndex, targetTrackIndex }) => {
  const fromCell = getOuterTrackCell(triggerTrackIndex);
  const toCell = getOuterTrackCell(targetTrackIndex);
  const p0 = gridCellCenter(fromCell);
  const p2 = gridCellCenter(toCell);
  const mid = { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 };
  return {
    id,
    kind: 'main' as const,
    triggerTrackIndex,
    targetTrackIndex,
    stepDelta: 1,
    fromCell: { col: fromCell.col, row: fromCell.row },
    toCell: { col: toCell.col, row: toCell.row },
    waypoints: [mid, p2],
  };
});

/**
 * Authoritative U-shaped curved home-entry arrows from Ludo STAR Arrow Mode reference:
 *   - Red:    (8,13) [track 48, steps 48] -> U-curve around bottom tip -> (7,13) [Red home cell 0, steps 51]
 *   - Green:  (1,8)  [track 9,  steps 48] -> U-curve around left tip   -> (1,7)  [Green home cell 0, steps 51]
 *   - Yellow: (6,1)  [track 22, steps 48] -> U-curve around top tip    -> (7,1)  [Yellow home cell 0, steps 51]
 *   - Blue:   (13,6) [track 35, steps 48] -> U-curve around right tip  -> (13,7) [Blue home cell 0, steps 51]
 * Strictly color-exclusive: no opponent token may use another color's home-entry arrow.
 */
const ARROW_HOME_ENTRY_DEFS: readonly HomeEntryArrowDef[] = [
  {
    id: 'home_red',
    kind: 'home_entry',
    allowedColor: 'red',
    triggerPlayerSteps: 48,
    triggerTrackIndex: 48,
    targetPlayerSteps: 51,
    fromCell: { col: 8, row: 13 },
    toCell: YARDS.red.homeColumnCells[0],
    waypoints: [
      { x: 8.5, y: 14.18 },
      { x: 8.0, y: 14.56 },
      { x: 7.5, y: 14.18 },
      gridCellCenter(YARDS.red.homeColumnCells[0]),
    ],
  },
  {
    id: 'home_green',
    kind: 'home_entry',
    allowedColor: 'green',
    triggerPlayerSteps: 48,
    triggerTrackIndex: 9,
    targetPlayerSteps: 51,
    fromCell: { col: 1, row: 8 },
    toCell: YARDS.green.homeColumnCells[0],
    waypoints: [
      { x: 0.82, y: 8.5 },
      { x: 0.44, y: 8.0 },
      { x: 0.82, y: 7.5 },
      gridCellCenter(YARDS.green.homeColumnCells[0]),
    ],
  },
  {
    id: 'home_yellow',
    kind: 'home_entry',
    allowedColor: 'yellow',
    triggerPlayerSteps: 48,
    triggerTrackIndex: 22,
    targetPlayerSteps: 51,
    fromCell: { col: 6, row: 1 },
    toCell: YARDS.yellow.homeColumnCells[0],
    waypoints: [
      { x: 6.5, y: 0.82 },
      { x: 7.0, y: 0.44 },
      { x: 7.5, y: 0.82 },
      gridCellCenter(YARDS.yellow.homeColumnCells[0]),
    ],
  },
  {
    id: 'home_blue',
    kind: 'home_entry',
    allowedColor: 'blue',
    triggerPlayerSteps: 48,
    triggerTrackIndex: 35,
    targetPlayerSteps: 51,
    fromCell: { col: 13, row: 6 },
    toCell: YARDS.blue.homeColumnCells[0],
    waypoints: [
      { x: 14.18, y: 6.5 },
      { x: 14.56, y: 7.0 },
      { x: 14.18, y: 7.5 },
      gridCellCenter(YARDS.blue.homeColumnCells[0]),
    ],
  },
];

export const CLASSIC_RULES: ModeRulesConfig = Object.freeze({
  id: 'classic',
  label: 'Classic',
  arrowsEnabled: false,
  extraRollOnSix: true,
  extraRollOnCapture: true,
  extraRollOnHome: true,
  extraRollOnArrow: false,
  cancelThirdConsecutiveSixOnly: true,
  exactHomeEntryRequired: true,
  allowSameColorStacking: true,
  sharedMainArrows: Object.freeze([]),
  homeEntryArrows: Object.freeze([]),
});

export const ARROW_RULES: ModeRulesConfig = Object.freeze({
  id: 'arrow',
  label: 'Arrow',
  arrowsEnabled: true,
  extraRollOnSix: true,
  extraRollOnCapture: true,
  extraRollOnHome: true,
  extraRollOnArrow: true,
  cancelThirdConsecutiveSixOnly: true,
  exactHomeEntryRequired: true,
  allowSameColorStacking: true,
  sharedMainArrows: Object.freeze(ARROW_SHARED_MAIN_DEFS),
  homeEntryArrows: Object.freeze(ARROW_HOME_ENTRY_DEFS),
});

export function getRulesConfig(ruleSet?: BoardVariant): ModeRulesConfig {
  return ruleSet === 'arrow' ? ARROW_RULES : CLASSIC_RULES;
}

export function sanitizeBoardVariant(raw: unknown): BoardVariant {
  return raw === 'arrow' ? 'arrow' : 'classic';
}

export type ResolvedArrowActivation =
  | {
      kind: 'main';
      id: string;
      fromTrackIndex: number;
      toSteps: number;
      fromPoint: Point2D;
      toPoint: Point2D;
      waypoints: Point2D[];
    }
  | {
      kind: 'home_entry';
      id: string;
      allowedColor: PlayerColor;
      fromTrackIndex: number;
      toSteps: number;
      fromPoint: Point2D;
      toPoint: Point2D;
      waypoints: Point2D[];
    };

/**
 * Evaluates whether landing on `preArrowSteps` activates an Arrow Mode shortcut.
 * Strictly returns `null` when `ruleSet !== 'arrow'`, when on safe-only home paths,
 * or when a token attempts to enter a home-entry arrow belonging to a DIFFERENT color.
 */
export function resolveArrowActivation(
  ruleSet: BoardVariant | undefined,
  color: PlayerColor,
  preArrowSteps: number,
  getOuterIndexFn: (c: PlayerColor, s: number) => number | null
): ResolvedArrowActivation | null {
  const rules = getRulesConfig(ruleSet);
  if (!rules.arrowsEnabled) return null;
  if (preArrowSteps < 0 || preArrowSteps > 50) return null;

  const trackIndex = getOuterIndexFn(color, preArrowSteps);
  if (trackIndex === null) return null;

  // 1. Check 4 color-specific home-entry arrows first (strictly own color only)
  for (const homeArrow of rules.homeEntryArrows) {
    if (trackIndex === homeArrow.triggerTrackIndex) {
      if (homeArrow.allowedColor !== color || preArrowSteps !== homeArrow.triggerPlayerSteps) {
        // Explicit protection: reject wrong-color entry into opponent's final home column
        return null;
      }
      return {
        kind: 'home_entry',
        id: homeArrow.id,
        allowedColor: homeArrow.allowedColor,
        fromTrackIndex: homeArrow.triggerTrackIndex,
        toSteps: homeArrow.targetPlayerSteps,
        fromPoint: gridCellCenter(homeArrow.fromCell),
        toPoint: gridCellCenter(homeArrow.toCell),
        waypoints: homeArrow.waypoints.map((p) => ({ ...p })),
      };
    }
  }

  // 2. Check 4 shared main arrows usable by ALL 4 player colors
  for (const mainArrow of rules.sharedMainArrows) {
    if (trackIndex === mainArrow.triggerTrackIndex) {
      return {
        kind: 'main',
        id: mainArrow.id,
        fromTrackIndex: mainArrow.triggerTrackIndex,
        toSteps: preArrowSteps + mainArrow.stepDelta,
        fromPoint: gridCellCenter(mainArrow.fromCell),
        toPoint: gridCellCenter(mainArrow.toCell),
        waypoints: mainArrow.waypoints.map((p) => ({ ...p })),
      };
    }
  }

  return null;
}
