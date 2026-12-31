import React, { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import {
  ARROW_RULES,
  BOARD_SIZE,
  COLOR_ENTRY_ARROWS,
  COLOR_THEMES,
  OUTER_TRACK,
  TEAM_BY_COLOR,
  YARDS,
  directionToAngleDeg,
  getOccupancyKey,
  getStackPlacement,
  isTokenProtectedByStack,
  pointToPercent,
  resolveTokenLocation,
  transformCellToView,
  transformDirectionToView,
  transformPointToView,
} from '../engine/index.ts';
import type { GameState, PlayerColor, Point2D, TokenState } from '../engine/types.ts';
import { getTokenAssetPath } from '../skins/tokenRegistry.ts';
import { DEFAULT_TOKEN_SKIN_ID } from '../skins/types.ts';
import { getMiniTokenPickerAnchor, type TokenDiceBadge } from '../utils/diceSelection.ts';

const LazyBoardTokens3D = lazy(() => import('../three/BoardTokens3D.tsx'));

export interface AnimatedTokenOverride {
  key: string; // `${color}:${tokenId}`
  canonicalPoint: Point2D;
  hopHeight: number; // 0..1 elevation factor for jump arc + shadow scaling
  scaleBoost?: number;
  phase?: 'hop' | 'arrow_fade_out' | 'arrow_fade_in';
  opacity?: number;
}

export interface CaptureBurstEffect {
  id: string;
  canonicalPoint: Point2D;
  color: PlayerColor;
}

export interface WinningTokenBurstEffect {
  id: string;
  canonicalPoint: Point2D;
  color: PlayerColor;
}

interface LudoBoardProps {
  gameState: GameState;
  viewerColor: PlayerColor;
  legalTokenKeys: ReadonlySet<string>;
  selectedTokenKey?: string | null;
  tokenDiceBadges?: Record<string, TokenDiceBadge[]>;
  onTokenBadgeClick?: (color: PlayerColor, tokenId: number, rollId: string) => void;
  onClearSelection?: () => void;
  animatedToken: AnimatedTokenOverride | null;
  captureBursts: CaptureBurstEffect[];
  winningTokenBursts?: WinningTokenBurstEffect[];
  onTokenClick: (color: PlayerColor, tokenId: number) => void;
  interactive: boolean;
  bannerText?: { title: string; subtitle?: string; tone: 'gold' | 'danger' } | null;
}

const ALL_COLORS: PlayerColor[] = ['green', 'yellow', 'red', 'blue'];

const SPARKLE_STAR_OFFSETS = [
  { dx: -24, dy: -26, delay: 0, size: 12, gold: true },
  { dx: 24, dy: -24, delay: 40, size: 11, gold: false },
  { dx: -32, dy: 2, delay: 75, size: 10, gold: false },
  { dx: 32, dy: 4, delay: 55, size: 12, gold: true },
  { dx: -20, dy: 26, delay: 95, size: 11, gold: true },
  { dx: 22, dy: 24, delay: 115, size: 10, gold: false },
  { dx: 0, dy: -34, delay: 25, size: 13, gold: true },
];

function starPoints(cx: number, cy: number, outerR: number, innerR: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 5) * i - Math.PI / 2;
    pts.push(`${cx + Math.cos(angle) * r},${cy + Math.sin(angle) * r}`);
  }
  return pts.join(' ');
}

function fourPointStarPath(cx: number, cy: number, outerR: number, innerR: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (Math.PI / 4) * i - Math.PI / 2;
    pts.push(`${cx + Math.cos(angle) * r},${cy + Math.sin(angle) * r}`);
  }
  return `M ${pts[0]} L ${pts.slice(1).join(' L ')} Z`;
}

/** Builds SVG geometry in view coordinates for one straight fletched diagonal arrow (feather tail -> arrowhead). */
function buildViewStraightArrow(fromPt: Point2D, toPt: Point2D) {
  const dx = toPt.x - fromPt.x;
  const dy = toPt.y - fromPt.y;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy;
  const py = ux;

  // Start slightly inside tail cell near corner, end cleanly inside target cell
  const tail = { x: fromPt.x + ux * 0.24, y: fromPt.y + uy * 0.24 };
  const tip = { x: toPt.x - ux * 0.20, y: toPt.y - uy * 0.20 };
  const shaftEnd = { x: tip.x - ux * 0.16, y: tip.y - uy * 0.16 };

  const headLeft = { x: shaftEnd.x + px * 0.11, y: shaftEnd.y + py * 0.11 };
  const headRight = { x: shaftEnd.x - px * 0.11, y: shaftEnd.y - py * 0.11 };

  // 3 crisp chevron fletching barbs at the tail matching Ludo STAR Arrow Mode artwork
  const feathers = [0.02, 0.09, 0.16].map((offset) => {
    const base = { x: tail.x + ux * offset, y: tail.y + uy * offset };
    const tipF = { x: base.x - ux * 0.07, y: base.y - uy * 0.07 };
    return `M ${base.x + px * 0.10} ${base.y + py * 0.10} L ${tipF.x} ${tipF.y} L ${
      base.x - px * 0.10
    } ${base.y - py * 0.10}`;
  });

  return {
    shaftD: `M ${tail.x} ${tail.y} L ${shaftEnd.x} ${shaftEnd.y}`,
    headPts: `${tip.x},${tip.y} ${headLeft.x},${headLeft.y} ${headRight.x},${headRight.y}`,
    feathers,
  };
}

/** Builds SVG geometry in view coordinates for one U-shaped curved home-entry arrow. */
function buildViewCurvedHomeArrow(
  fromCell: { col: number; row: number },
  toCell: { col: number; row: number },
  viewerColor: PlayerColor
) {
  const startC = { x: fromCell.col + 0.5, y: fromCell.row + 0.5 };
  const endC = { x: toCell.col + 0.5, y: toCell.row + 0.5 };
  // Canonical outward direction perpendicular to vector (start -> end): outward is away from board center (7.5,7.5)
  const midX = (startC.x + endC.x) / 2;
  const midY = (startC.y + endC.y) / 2;
  const ox = Math.abs(midX - 7.5) >= Math.abs(midY - 7.5) ? Math.sign(midX - 7.5) : 0;
  const oy = ox === 0 ? Math.sign(midY - 7.5) : 0;

  // Curve leaves feather center, loops 1.25 cells out into outer tip & curves cleanly into home cell center
  const p0 = { x: startC.x - ox * 0.05, y: startC.y - oy * 0.05 };
  const p1 = { x: startC.x + ox * 0.65, y: startC.y + oy * 0.65 };
  const c1 = { x: startC.x + ox * 1.38, y: startC.y + oy * 1.38 };
  const c2 = { x: endC.x + ox * 1.38, y: endC.y + oy * 1.38 };
  const p2 = { x: endC.x + ox * 0.65, y: endC.y + oy * 0.65 };
  const tip = { x: endC.x + ox * 0.04, y: endC.y + oy * 0.04 };
  const shaftEnd = { x: tip.x + ox * 0.16, y: tip.y + oy * 0.16 };

  // Transform all canonical points cleanly to active viewer perspective
  const vp0 = transformPointToView(p0, viewerColor);
  const vp1 = transformPointToView(p1, viewerColor);
  const vc1 = transformPointToView(c1, viewerColor);
  const vc2 = transformPointToView(c2, viewerColor);
  const vp2 = transformPointToView(p2, viewerColor);
  const vTip = transformPointToView(tip, viewerColor);
  const vShaftEnd = transformPointToView(shaftEnd, viewerColor);

  // Tangent along entry leg (vp2 -> vTip) for arrowhead
  const adx = vTip.x - vp2.x;
  const ady = vTip.y - vp2.y;
  const alen = Math.hypot(adx, ady) || 1;
  const apx = -ady / alen;
  const apy = adx / alen;
  const headLeft = { x: vShaftEnd.x + apx * 0.125, y: vShaftEnd.y + apy * 0.125 };
  const headRight = { x: vShaftEnd.x - apx * 0.125, y: vShaftEnd.y - apy * 0.125 };

  // Tangent along exit leg (vp0 -> vp1) for tail chevron feathers
  const fdx = vp1.x - vp0.x;
  const fdy = vp1.y - vp0.y;
  const flen = Math.hypot(fdx, fdy) || 1;
  const fux = fdx / flen;
  const fuy = fdy / flen;
  const fpx = -fuy;
  const fpy = fux;

  const feathers = [-0.05, 0.04, 0.13].map((offset) => {
    const base = { x: vp0.x + fux * offset, y: vp0.y + fuy * offset };
    const tipF = { x: base.x - fux * 0.075, y: base.y - fuy * 0.075 };
    return `M ${base.x + fpx * 0.11} ${base.y + fpy * 0.11} L ${tipF.x} ${tipF.y} L ${
      base.x - fpx * 0.11
    } ${base.y - fpy * 0.11}`;
  });

  return {
    curveD: `M ${vp0.x} ${vp0.y} L ${vp1.x} ${vp1.y} C ${vc1.x} ${vc1.y}, ${vc2.x} ${vc2.y}, ${vp2.x} ${vp2.y} L ${vShaftEnd.x} ${vShaftEnd.y}`,
    headPts: `${vTip.x},${vTip.y} ${headLeft.x},${headLeft.y} ${headRight.x},${headRight.y}`,
    feathers,
  };
}

export const LudoBoard: React.FC<LudoBoardProps> = ({
  gameState,
  viewerColor,
  legalTokenKeys,
  selectedTokenKey = null,
  tokenDiceBadges = {},
  onTokenBadgeClick,
  onClearSelection,
  animatedToken,
  captureBursts,
  winningTokenBursts = [],
  onTokenClick,
  interactive,
  bannerText,
}) => {
  const [useFallback2D, setUseFallback2D] = useState(false);
  const handleWebGLUnavailable = useCallback(() => {
    setUseFallback2D(true);
  }, []);

  const isArrowMode = gameState.ruleSet === 'arrow';

  // Pre-transform static board geometry strictly through MirrorTransform
  const viewTrackCells = useMemo(
    () =>
      OUTER_TRACK.map((cell) => ({
        ...cell,
        viewCoord: transformCellToView(cell, viewerColor),
        viewArrowDir: transformDirectionToView(cell.arrowDir, viewerColor),
      })),
    [viewerColor]
  );

  const viewYards = useMemo(
    () =>
      ALL_COLORS.map((color) => {
        const y = YARDS[color];
        const tl = transformPointToView({ x: y.originCol, y: y.originRow }, viewerColor);
        const br = transformPointToView(
          { x: y.originCol + y.size, y: y.originRow + y.size },
          viewerColor
        );
        const minX = Math.min(tl.x, br.x);
        const minY = Math.min(tl.y, br.y);
        const viewSlots = y.slotCenters.map((pt) => transformPointToView(pt, viewerColor));
        const viewHomeCells = y.homeColumnCells.map((c) => transformCellToView(c, viewerColor));
        const viewGoalPoly = y.goalTrianglePoints
          .map((pt) => {
            const vp = transformPointToView(pt, viewerColor);
            return `${vp.x},${vp.y}`;
          })
          .join(' ');
        const viewGoalCenter = transformPointToView(y.goalCenter, viewerColor);
        return {
          color,
          minX,
          minY,
          size: y.size,
          viewSlots,
          viewHomeCells,
          viewGoalPoly,
          viewGoalCenter,
        };
      }),
    [viewerColor]
  );

  const viewEntryArrows = useMemo(
    () =>
      COLOR_ENTRY_ARROWS.map((entry) => ({
        ...entry,
        viewCoord: transformCellToView(entry, viewerColor),
        viewDir: transformDirectionToView(entry.direction, viewerColor),
      })),
    [viewerColor]
  );

  const viewArrowBoardOverlay = useMemo(() => {
    if (!isArrowMode) return null;
    const mainArrows = ARROW_RULES.sharedMainArrows.map((arrow) => {
      const fromPt = transformPointToView(
        { x: arrow.fromCell.col + 0.5, y: arrow.fromCell.row + 0.5 },
        viewerColor
      );
      const toPt = transformPointToView(
        { x: arrow.toCell.col + 0.5, y: arrow.toCell.row + 0.5 },
        viewerColor
      );
      return { id: arrow.id, ...buildViewStraightArrow(fromPt, toPt) };
    });
    const homeArrows = ARROW_RULES.homeEntryArrows.map((arrow) => ({
      id: arrow.id,
      allowedColor: arrow.allowedColor,
      ...buildViewCurvedHomeArrow(arrow.fromCell, arrow.toCell, viewerColor),
    }));
    return { mainArrows, homeArrows };
  }, [isArrowMode, viewerColor]);

  // Winning goal highlights shown ONLY after GAME_OVER confirmed by the Engine
  const victoryGoalColors = useMemo(() => {
    if (gameState.phase !== 'GAME_OVER') return new Set<PlayerColor>();
    const winners = new Set<PlayerColor>();
    for (const c of gameState.turnOrder) {
      if (gameState.mode === 'teams') {
        if (gameState.winnerTeam !== null && TEAM_BY_COLOR[c] === gameState.winnerTeam) {
          winners.add(c);
        }
      } else if (gameState.winnerColor === c) {
        winners.add(c);
      }
    }
    return winners;
  }, [gameState.mode, gameState.phase, gameState.turnOrder, gameState.winnerColor, gameState.winnerTeam]);

  // Collect all tokens and group overlapping tokens cleanly
  const renderedTokens = useMemo(() => {
    const allTokens: TokenState[] = [];
    for (const color of gameState.turnOrder) {
      const p = gameState.players[color];
      if (!p) continue;
      for (const tok of p.tokens) {
        allTokens.push(tok);
      }
    }

    // Group by occupancy key (using resting state; animating token renders detached on top)
    const groups = new Map<string, TokenState[]>();
    for (const tok of allTokens) {
      const tokKey = `${tok.color}:${tok.id}`;
      if (animatedToken && animatedToken.key === tokKey) continue;
      const gKey = getOccupancyKey(tok);
      const arr = groups.get(gKey) ?? [];
      arr.push(tok);
      groups.set(gKey, arr);
    }

    const items: Array<{
      token: TokenState;
      viewPoint: Point2D;
      scale: number;
      hopHeight: number;
      opacity: number;
      isArrowTeleport: boolean;
      isAnimating: boolean;
      zIndex: number;
    }> = [];

    for (const group of groups.values()) {
      group.forEach((tok, idx) => {
        const loc = resolveTokenLocation(tok.color, tok.id, tok.steps);
        const viewCenter = transformPointToView(loc.center, viewerColor);
        const placement = getStackPlacement(idx, group.length);
        const isLegal = legalTokenKeys.has(`${tok.color}:${tok.id}`);
        items.push({
          token: tok,
          viewPoint: {
            x: viewCenter.x + placement.offsetX,
            y: viewCenter.y + placement.offsetY,
          },
          scale: placement.scale,
          hopHeight: 0,
          opacity: 1,
          isArrowTeleport: false,
          isAnimating: false,
          zIndex: isLegal ? 30 + idx : 10 + Math.round(viewCenter.y) + idx,
        });
      });
    }

    if (animatedToken) {
      const [colorStr, idStr] = animatedToken.key.split(':');
      const found = allTokens.find((t) => t.color === colorStr && t.id === Number(idStr));
      if (found) {
        const vp = transformPointToView(animatedToken.canonicalPoint, viewerColor);
        const isArrowTeleport =
          animatedToken.phase === 'arrow_fade_out' || animatedToken.phase === 'arrow_fade_in';
        items.push({
          token: found,
          viewPoint: vp,
          scale: animatedToken.scaleBoost ?? 1.08,
          hopHeight: animatedToken.hopHeight,
          opacity: animatedToken.opacity ?? 1,
          isArrowTeleport,
          isAnimating: true,
          zIndex: 60,
        });
      }
    }

    return items.sort((a, b) => a.zIndex - b.zIndex);
  }, [gameState, viewerColor, legalTokenKeys, animatedToken]);

  return (
    <div className="relative w-full h-full aspect-square ludo-board-frame rounded-[16px] p-[4px] sm:p-[7px]">
      <div className="relative w-full h-full rounded-[10px] bg-[#f8f5ee] shadow-inner">
        {/* Layer 1: Pure 2D Top-Down 15x15 SVG Board clipped cleanly to rounded inner corners */}
        <div
          className="absolute inset-0 rounded-[10px] overflow-hidden"
          onClick={() => {
            if (selectedTokenKey && onClearSelection) onClearSelection();
          }}
        >
          <svg
            viewBox={`0 0 ${BOARD_SIZE} ${BOARD_SIZE}`}
            className="w-full h-full block"
            shapeRendering="geometricPrecision"
            aria-label="Ludo game board"
          >
          <defs>
            {ALL_COLORS.map((c) => (
              <linearGradient key={c} id={`yardGrad_${c}`} x1="0" y1="0" x2="1" y2="1">
                <stop offset="0%" stopColor={COLOR_THEMES[c].light} />
                <stop offset="55%" stopColor={COLOR_THEMES[c].primary} />
                <stop offset="100%" stopColor={COLOR_THEMES[c].dark} />
              </linearGradient>
            ))}
          </defs>

          {/* Warm ivory canvas behind arms */}
          <rect x="0" y="0" width={BOARD_SIZE} height={BOARD_SIZE} fill="#fcfaf5" />

          {/* 4 Colored Yards (transformed to viewer perspective) */}
          {viewYards.map(({ color, minX, minY, size, viewSlots }) => {
            const theme = COLOR_THEMES[color];
            const isTurnYard = gameState.currentTurn === color && gameState.phase !== 'GAME_OVER';
            return (
              <g key={color}>
                <rect
                  x={minX}
                  y={minY}
                  width={size}
                  height={size}
                  fill={`url(#yardGrad_${color})`}
                  stroke={theme.border}
                  strokeWidth="0.06"
                />
                {/* Subtle highlight frame for active player's home yard */}
                {isTurnYard && (
                  <rect
                    x={minX + 0.14}
                    y={minY + 0.14}
                    width={size - 0.28}
                    height={size - 0.28}
                    rx="0.28"
                    fill="none"
                    stroke="#fff3b0"
                    strokeWidth="0.11"
                    strokeOpacity="0.88"
                  />
                )}
                {/* Crisp white inner plate */}
                <rect
                  x={minX + 0.92}
                  y={minY + 0.92}
                  width={size - 1.84}
                  height={size - 1.84}
                  rx="0.52"
                  fill="#ffffff"
                  stroke="rgba(0,0,0,0.14)"
                  strokeWidth="0.05"
                />
                {/* 4 Exact circular home slots */}
                {viewSlots.map((slot, idx) => (
                  <g key={idx}>
                    <circle
                      cx={slot.x}
                      cy={slot.y}
                      r="0.62"
                      fill={theme.trackTint}
                      stroke={theme.primary}
                      strokeWidth="0.09"
                    />
                    <circle
                      cx={slot.x}
                      cy={slot.y}
                      r="0.46"
                      fill={theme.primary}
                      fillOpacity="0.14"
                    />
                  </g>
                ))}
              </g>
            );
          })}

          {/* 52 Outer Track Cells */}
          {viewTrackCells.map((cell) => {
            const { col, row } = cell.viewCoord;
            const fill = cell.startColor
              ? COLOR_THEMES[cell.startColor].primary
              : isArrowMode && cell.isStar
                ? '#b8aeae'
                : '#fdfcf8';
            return (
              <g key={cell.index}>
                <rect
                  x={col}
                  y={row}
                  width="1"
                  height="1"
                  fill={fill}
                  stroke={isArrowMode ? '#1c1917' : '#c7c2b6'}
                  strokeWidth={isArrowMode ? '0.055' : '0.045'}
                />
                {/* Start Square: Globe icon in Arrow Mode, directional arrow in Classic Mode */}
                {cell.startColor &&
                  (isArrowMode ? (
                    <g transform={`translate(${col + 0.5}, ${row + 0.5})`}>
                      <circle r="0.34" fill="#18181b" fillOpacity="0.34" />
                      <circle
                        r="0.34"
                        fill="none"
                        stroke="#18181b"
                        strokeOpacity="0.45"
                        strokeWidth="0.045"
                      />
                      <ellipse
                        cx="0"
                        cy="0"
                        rx="0.16"
                        ry="0.33"
                        fill="none"
                        stroke="#ffffff"
                        strokeOpacity="0.42"
                        strokeWidth="0.032"
                      />
                      <line
                        x1="-0.32"
                        y1="-0.08"
                        x2="0.32"
                        y2="-0.08"
                        stroke="#ffffff"
                        strokeOpacity="0.4"
                        strokeWidth="0.03"
                      />
                      <line
                        x1="-0.28"
                        y1="0.12"
                        x2="0.28"
                        y2="0.12"
                        stroke="#ffffff"
                        strokeOpacity="0.38"
                        strokeWidth="0.03"
                      />
                    </g>
                  ) : (
                    <g
                      transform={`translate(${col + 0.5}, ${row + 0.5}) rotate(${directionToAngleDeg(
                        cell.viewArrowDir
                      )})`}
                    >
                      <path
                        d="M -0.22 -0.15 L 0.08 -0.15 L 0.08 -0.26 L 0.28 0 L 0.08 0.26 L 0.08 0.15 L -0.22 0.15 Z"
                        fill="#ffffff"
                        fillOpacity="0.92"
                      />
                    </g>
                  ))}
                {/* Safe Star Square */}
                {cell.isStar && (
                  <polygon
                    points={starPoints(col + 0.5, row + 0.5, 0.34, 0.15)}
                    fill={isArrowMode ? '#655d5d' : '#94a3b8'}
                    fillOpacity={isArrowMode ? '0.9' : '0.72'}
                    stroke={isArrowMode ? '#4a4343' : '#64748b'}
                    strokeWidth="0.03"
                    strokeLinejoin="round"
                  />
                )}
              </g>
            );
          })}

          {/* 4 Colored 5-Cell Home Columns */}
          {viewYards.map(({ color, viewHomeCells }) => {
            const theme = COLOR_THEMES[color];
            return viewHomeCells.map((vc, idx) => (
              <rect
                key={`${color}-home-${idx}`}
                x={vc.col}
                y={vc.row}
                width="1"
                height="1"
                fill={theme.primary}
                stroke={isArrowMode ? '#1c1917' : '#ffffff'}
                strokeWidth={isArrowMode ? '0.055' : '0.05'}
                strokeOpacity={isArrowMode ? '0.92' : '0.55'}
              />
            ));
          })}

          {/* Classic Mode: Derived Entry Arrows pointing straight into each color's home lane */}
          {!isArrowMode &&
            viewEntryArrows.map((entry) => {
              const theme = COLOR_THEMES[entry.color];
              return (
                <g
                  key={`entry-arrow-${entry.color}`}
                  transform={`translate(${entry.viewCoord.col + 0.5}, ${
                    entry.viewCoord.row + 0.5
                  }) rotate(${directionToAngleDeg(entry.viewDir)})`}
                >
                  <path
                    d="M -0.25 -0.12 L 0.03 -0.12 L 0.03 -0.25 L 0.27 0 L 0.03 0.25 L 0.03 0.12 L -0.25 0.12 Z"
                    fill={theme.primary}
                    stroke={theme.dark}
                    strokeWidth="0.025"
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}

          {/* Arrow Mode Overlay: 4 Shared Inner-Corner Diagonal Arrows + 4 U-Shaped Curved Home-Entry Arrows */}
          {isArrowMode && viewArrowBoardOverlay && (
            <g className="pointer-events-none">
              {viewArrowBoardOverlay.mainArrows.map((arrow) => (
                <g key={arrow.id} stroke="#57534e" fill="#57534e" strokeLinecap="round" strokeLinejoin="round">
                  <path d={arrow.shaftD} fill="none" strokeWidth="0.048" />
                  <polygon points={arrow.headPts} stroke="none" />
                  {arrow.feathers.map((fd, fIdx) => (
                    <path key={fIdx} d={fd} fill="none" strokeWidth="0.038" />
                  ))}
                </g>
              ))}
              {viewArrowBoardOverlay.homeArrows.map((arrow) => (
                <g key={arrow.id} stroke="#3f3a36" fill="#3f3a36" strokeLinecap="round" strokeLinejoin="round">
                  <path d={arrow.curveD} fill="none" strokeWidth="0.052" />
                  <polygon points={arrow.headPts} stroke="none" />
                  {arrow.feathers.map((fd, fIdx) => (
                    <path key={fIdx} d={fd} fill="none" strokeWidth="0.04" />
                  ))}
                </g>
              ))}
            </g>
          )}

          {/* Center 3x3 Finish Triangles */}
          <g>
            {viewYards.map(({ color, viewGoalPoly }) => (
              <polygon
                key={`goal-${color}`}
                points={viewGoalPoly}
                fill={COLOR_THEMES[color].primary}
                stroke={isArrowMode ? '#1c1917' : '#ffffff'}
                strokeWidth="0.05"
                strokeOpacity={isArrowMode ? '0.88' : '0.7'}
              />
            ))}
            {/* Subtle Golden Glow Overlay on Winning Player Goal Triangle(s) at GAME_OVER */}
            {viewYards
              .filter(({ color }) => victoryGoalColors.has(color))
              .map(({ color, viewGoalPoly }) => (
                <polygon
                  key={`victory-glow-${color}`}
                  points={viewGoalPoly}
                  fill="#fde047"
                  fillOpacity="0.28"
                  stroke="#fef08a"
                  strokeWidth="0.11"
                />
              ))}
            {/* Subtle center crown jewel */}
            <circle cx="7.5" cy="7.5" r="0.24" fill="#ffe066" stroke="#854d0e" strokeWidth="0.04" />
          </g>
        </svg>
        </div>

        {/* Layer 2: No capture circles, rings, or explosion overlays — captured tokens return directly to base */}
        {void captureBursts}

        {/* Layer 2b: Individual Winning-Token Sparkling Stars (around ONLY that finishing token) */}
        {winningTokenBursts.map((burst) => {
          const vp = transformPointToView(burst.canonicalPoint, viewerColor);
          const { leftPct, topPct } = pointToPercent(vp);
          const theme = COLOR_THEMES[burst.color];
          return (
            <div
              key={burst.id}
              className="pointer-events-none absolute z-[65]"
              style={{ left: `${leftPct}%`, top: `${topPct}%`, width: 0, height: 0 }}
            >
              {/* Soft brief golden/player-color aura glow */}
              <div
                className="absolute left-0 top-0 -translate-x-1/2 -translate-y-1/2 rounded-full animate-capture-burst"
                style={{
                  width: '44px',
                  height: '44px',
                  background: `radial-gradient(circle, rgba(254,240,138,0.75) 0%, ${theme.glow} 45%, transparent 72%)`,
                }}
              />
              {SPARKLE_STAR_OFFSETS.map((sp, idx) => (
                <svg
                  key={idx}
                  viewBox="0 0 24 24"
                  className="pointer-events-none absolute left-0 top-0 animate-token-win-star"
                  style={
                    {
                      width: `${sp.size}px`,
                      height: `${sp.size}px`,
                      animationDelay: `${sp.delay}ms`,
                      '--dx': `${sp.dx}px`,
                      '--dy': `${sp.dy}px`,
                    } as React.CSSProperties
                  }
                >
                  <path
                    d={fourPointStarPath(12, 12, 11, 4.2)}
                    fill={sp.gold ? '#fde047' : theme.light}
                    stroke="#ffffff"
                    strokeWidth="1"
                  />
                </svg>
              ))}
            </div>
          );
        })}

        {/* Layer 2c: Complete GAME_OVER Victory Stars around Winning Finished Token(s) */}
        {victoryGoalColors.size > 0 &&
          viewYards
            .filter(({ color }) => victoryGoalColors.has(color))
            .map(({ color, viewGoalCenter }) => {
              const { leftPct, topPct } = pointToPercent(viewGoalCenter);
              const offsets = [
                { x: -16, y: -14, d: '0ms', s: 12 },
                { x: 16, y: -12, d: '280ms', s: 11 },
                { x: 0, y: -20, d: '520ms', s: 13 },
                { x: -14, y: 14, d: '740ms', s: 10 },
                { x: 14, y: 14, d: '380ms', s: 11 },
              ];
              return (
                <div
                  key={`vic-stars-${color}`}
                  className="pointer-events-none absolute z-[66]"
                  style={{ left: `${leftPct}%`, top: `${topPct}%`, width: 0, height: 0 }}
                >
                  {offsets.map((o, idx) => (
                    <svg
                      key={idx}
                      viewBox="0 0 24 24"
                      className="pointer-events-none absolute animate-victory-star"
                      style={{
                        left: `${o.x}px`,
                        top: `${o.y}px`,
                        width: `${o.s}px`,
                        height: `${o.s}px`,
                        animationDelay: o.d,
                      }}
                    >
                      <path
                        d={fourPointStarPath(12, 12, 11, 4.2)}
                        fill={idx % 2 === 0 ? '#fde047' : '#ffffff'}
                        stroke="#f59e0b"
                        strokeWidth="0.8"
                      />
                    </svg>
                  ))}
                </div>
              );
            })}

        {/* Layer 3: Real Three.js 3D Pawn Tokens (lazy-loaded) with graceful SVG fallback */}
        {!useFallback2D && (
          <Suspense fallback={null}>
            <LazyBoardTokens3D
              gameState={gameState}
              viewerColor={viewerColor}
              legalTokenKeys={legalTokenKeys}
              selectedTokenKey={selectedTokenKey}
              animatedToken={animatedToken}
              interactive={interactive}
              onTokenClick={onTokenClick}
              onWebGLUnavailable={handleWebGLUnavailable}
            />
          </Suspense>
        )}

        {useFallback2D &&
          renderedTokens.map(
            ({ token, viewPoint, scale, hopHeight, opacity, isArrowTeleport, isAnimating, zIndex }) => {
              const { leftPct, topPct } = pointToPercent(viewPoint);
              const tokKey = `${token.color}:${token.id}`;
              const isLegal = interactive && legalTokenKeys.has(tokKey);
              const isSelected = isLegal && selectedTokenKey === tokKey;
              const isStackProtected = !isAnimating && isTokenProtectedByStack(gameState.players, token);
              const theme = COLOR_THEMES[token.color];
              const jumpOffsetPct = hopHeight * 19;
              const selectLiftPct = isSelected ? 9 : 0;
              const shadowScale = Math.max(0.45, (isSelected ? 1.06 : 1) - hopHeight * 0.45);

              return (
                <div
                  key={tokKey}
                  className="absolute"
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    width: `${(1 / BOARD_SIZE) * 100}%`,
                    height: `${(1 / BOARD_SIZE) * 100}%`,
                    transform: 'translate(-50%, -50%)',
                    zIndex: isSelected ? Math.max(zIndex, 48) : zIndex,
                    opacity,
                    pointerEvents: isLegal ? 'auto' : 'none',
                    transition: isArrowTeleport
                      ? 'opacity 90ms ease-out'
                      : isAnimating
                        ? 'left 95ms linear, top 95ms linear'
                        : 'left 180ms cubic-bezier(0.22, 1, 0.36, 1), top 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                >
                  {isStackProtected && (
                    <div
                      className="pointer-events-none absolute left-1/2 top-[58%] -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-sky-200/80"
                      style={{
                        width: `${94 * Math.max(0.75, scale)}%`,
                        height: `${68 * Math.max(0.75, scale)}%`,
                        boxShadow: '0 0 6px rgba(125,211,252,0.45)',
                      }}
                    />
                  )}
                  {isLegal && (!selectedTokenKey || isSelected) && (
                    <div
                      className={[
                        'pointer-events-none absolute left-1/2 top-[58%] rounded-full',
                        isSelected ? 'token-selected-glow border-2 border-white' : 'token-legal-glow border border-white/80',
                      ].join(' ')}
                      style={{
                        width: isSelected ? '138%' : '124%',
                        height: isSelected ? '100%' : '90%',
                        background: isSelected
                          ? 'radial-gradient(circle, rgba(255,255,255,0.96) 0%, rgba(253,224,71,0.68) 46%, rgba(251,191,36,0) 76%)'
                          : 'radial-gradient(circle, rgba(255,255,255,0.88) 0%, rgba(255,224,102,0.52) 48%, rgba(251,191,36,0) 75%)',
                        boxShadow: isSelected
                          ? '0 0 12px rgba(255,255,255,0.92), 0 0 20px rgba(250,204,21,0.72)'
                          : '0 0 8px rgba(253,224,71,0.55)',
                      }}
                    />
                  )}
                  <div
                    className="pointer-events-none absolute left-1/2 bottom-[8%] rounded-full bg-black/35 blur-[1.5px]"
                    style={{
                      width: `${68 * scale * shadowScale}%`,
                      height: `${24 * scale * shadowScale}%`,
                      transform: 'translateX(-50%)',
                      opacity: isSelected ? 0.85 : 0.72,
                    }}
                  />
                  <button
                    type="button"
                    disabled={!isLegal}
                    onClick={() => isLegal && onTokenClick(token.color, token.id)}
                    aria-label={`${theme.label} token ${token.id + 1}`}
                    aria-pressed={isSelected}
                    className={[
                      'w-full h-full flex items-center justify-center p-0 border-0 bg-transparent focus-visible:outline-2 focus-visible:outline-amber-300 rounded-full',
                      isLegal ? 'cursor-pointer hover:scale-105' : 'cursor-default',
                    ].join(' ')}
                    style={{
                      transform: `translateY(${-12 - jumpOffsetPct - selectLiftPct}%) scale(${scale * (isSelected ? 1.07 : 1) * (1 + hopHeight * 0.12)})`,
                      transition: isAnimating ? 'transform 60ms ease-out' : 'transform 140ms ease',
                    }}
                  >
                    <div className="w-[125%] h-[125%] -mt-[26%] flex items-end justify-center pointer-events-none">
                      <img
                        src={getTokenAssetPath(
                          gameState.players[token.color]?.isBot
                            ? DEFAULT_TOKEN_SKIN_ID
                            : gameState.players[token.color]?.tokenSkinId,
                          token.color
                        )}
                        alt=""
                        draggable={false}
                        className="w-full h-full object-contain drop-shadow-[0_3px_4px_rgba(0,0,0,0.45)]"
                      />
                    </div>
                  </button>
                </div>
              );
            }
          )}

        {/* Layer 3b: Authentic Mini-Token Dice Options directly ABOVE selected token (beside if near top edge) */}
        {interactive &&
          !animatedToken &&
          selectedTokenKey &&
          renderedTokens
            .filter(({ token, isAnimating }) => {
              if (isAnimating) return false;
              const tokKey = `${token.color}:${token.id}`;
              if (tokKey !== selectedTokenKey) return false;
              const badges = tokenDiceBadges[tokKey];
              return Boolean(badges && badges.length >= 2);
            })
            .map(({ token, viewPoint }) => {
              const tokKey = `${token.color}:${token.id}`;
              const badges = tokenDiceBadges[tokKey] ?? [];
              const anchor = getMiniTokenPickerAnchor(
                viewPoint.x,
                viewPoint.y,
                BOARD_SIZE,
                badges.length
              );
              const player = gameState.players[token.color];
              const skinSrc = getTokenAssetPath(
                player?.isBot ? DEFAULT_TOKEN_SKIN_ID : player?.tokenSkinId,
                token.color
              );
              const transformValue =
                anchor.placement === 'above'
                  ? 'translate(-50%, -100%)'
                  : anchor.placement === 'right'
                    ? 'translate(0%, -50%)'
                    : 'translate(-100%, -50%)';

              return (
                <div
                  key={`mini-picker-${tokKey}`}
                  className="pointer-events-auto absolute flex items-center justify-center gap-1 sm:gap-1.5"
                  style={{
                    left: `${anchor.leftPct}%`,
                    top: `${anchor.topPct}%`,
                    transform: transformValue,
                    zIndex: 75,
                  }}
                  role="group"
                  aria-label={`Choose dice value for ${COLOR_THEMES[token.color].label} token ${token.id + 1}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  {badges.map((badge, idx) => (
                    <button
                      key={badge.rollId}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (onTokenBadgeClick) {
                          onTokenBadgeClick(token.color, token.id, badge.rollId);
                        }
                      }}
                      style={{ animationDelay: `${idx * 45}ms` }}
                      aria-label={`Move token ${token.id + 1} by ${badge.value}`}
                      className="mini-token-option relative w-[36px] h-[36px] sm:w-[44px] sm:h-[44px] p-0 border-0 bg-transparent flex items-center justify-center cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-200 rounded-full shrink-0"
                    >
                      <img
                        src={skinSrc}
                        alt=""
                        draggable={false}
                        className="w-full h-full object-contain pointer-events-none select-none"
                      />
                      <span className="mini-token-number pointer-events-none absolute inset-0 flex items-center justify-center pt-[10%] font-display font-black text-[18px] sm:text-[22px] leading-none tabular-nums select-none">
                        {badge.value}
                      </span>
                    </button>
                  ))}
                </div>
              );
            })}

        {/* Layer 4: Brief Non-Blocking Center Notice (strictly NO capture messages) */}
        {bannerText && (
          <div
            key={bannerText.title + (bannerText.subtitle ?? '')}
            className="pointer-events-none absolute left-1/2 top-1/2 animate-banner-pop z-[80] px-5 py-2.5 rounded-2xl text-center border-2 shadow-2xl"
            style={{
              background:
                bannerText.tone === 'danger'
                  ? 'linear-gradient(180deg, #991b1b 0%, #450a0a 100%)'
                  : 'linear-gradient(180deg, #4b2434 0%, #1d0c35 100%)',
              borderColor: bannerText.tone === 'danger' ? '#fca5a5' : '#fde047',
            }}
          >
            <div className="font-display font-extrabold text-base sm:text-xl tracking-wide text-white whitespace-nowrap">
              {bannerText.title}
            </div>
            {bannerText.subtitle && (
              <div className="font-display font-semibold text-xs sm:text-sm text-amber-200 whitespace-nowrap mt-0.5">
                {bannerText.subtitle}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
