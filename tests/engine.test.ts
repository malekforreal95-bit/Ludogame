import assert from 'node:assert/strict';
import {
  ARROW_RULES,
  BOARD_SIZE,
  CLASSIC_RULES,
  CLOCKWISE_TURN_ORDER,
  COLOR_ENTRY_ARROWS,
  HOME_ENTRY_BY_COLOR,
  OUTER_TRACK,
  OUTER_TRACK_LENGTH,
  START_INDEX_BY_COLOR,
  STEPS_GOAL,
  STEPS_IN_YARD,
  YARDS,
  chooseBestMove,
  chooseBestMoveFromPool,
  createInitialGameState,
  deriveDirection,
  findCapturableTokens,
  getLegalMoves,
  getLegalMovesAcrossPool,
  getLegalMovesForPlayer,
  getLegalMovesForRollId,
  getOuterTrackIndex,
  getScreenCornerForColor,
  getSquareProtectionSummary,
  getStackPlacement,
  getStepByStepPath,
  getUnusedRollsForPlayer,
  inverseTransformPoint,
  isColorStackProtectedAtTrackIndex,
  isTokenProtectedByStack,
  isTokenSafe,
  isTrackIndexSafe,
  performAcknowledgeTripleSixLoss,
  performChooseMove,
  performChooseRollAgain,
  performMoveToken,
  performRollDice,
  performTurnTimeout,
  resolveTokenLocation,
  setPlayerAutoPlay,
  transformCellToView,
  transformDirectionToView,
  transformPointToView,
  updatePlayerSkins,
  updateTurnDuration,
} from '../src/engine/index.ts';
import fs from 'node:fs';
import path from 'node:path';
import type { BoardVariant, BotDifficulty, GameState, PlayerColor } from '../src/engine/types.ts';
import { TOKEN_SKINS, getDiceSkin, getTokenAssetPath, getTokenSkin, registerTokenSkin } from '../src/skins/index.ts';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(err);
  }
}

function make4PState(mode: 'classic' | 'teams' = 'classic'): GameState {
  return createInitialGameState({
    mode,
    playerCount: 4,
    botDifficulty: 'hard',
    seatAssignments: [
      { id: 'p1', name: 'Malek', avatarId: 'malek', color: 'red', isBot: false, isHost: true, connected: true },
      { id: 'p2', name: 'Lina', avatarId: 'lina', color: 'yellow', isBot: true, isHost: false, connected: true },
      { id: 'p3', name: 'Khaled', avatarId: 'khaled', color: 'green', isBot: true, isHost: false, connected: true },
      { id: 'p4', name: 'Nour', avatarId: 'nour', color: 'blue', isBot: true, isHost: false, connected: true },
    ],
  });
}

function make2PState(): GameState {
  return createInitialGameState({
    mode: 'classic',
    playerCount: 2,
    botDifficulty: 'normal',
    seatAssignments: [
      { id: 'p1', name: 'Malek', avatarId: 'malek', color: 'red', isBot: false, isHost: true, connected: true },
      { id: 'p2', name: 'Lina', avatarId: 'lina', color: 'yellow', isBot: true, isHost: false, connected: true },
    ],
  });
}

console.log('\n=== LUDO ENGINE TEST SUITE ===\n');

// 1. BOARD GEOMETRY & PATH TESTS
test('Outer track has exactly 52 unique cells inside 15x15 grid', () => {
  assert.equal(OUTER_TRACK.length, 52);
  const seen = new Set<string>();
  for (const cell of OUTER_TRACK) {
    assert.ok(cell.col >= 0 && cell.col < BOARD_SIZE, `col out of range: ${cell.col}`);
    assert.ok(cell.row >= 0 && cell.row < BOARD_SIZE, `row out of range: ${cell.row}`);
    const key = `${cell.col},${cell.row}`;
    assert.ok(!seen.has(key), `Duplicate outer track coordinate: ${key}`);
    seen.add(key);
  }
});

test('Every outer track cell connects continuously to nextIndex with no jumps', () => {
  for (let i = 0; i < OUTER_TRACK_LENGTH; i++) {
    const curr = OUTER_TRACK[i];
    const next = OUTER_TRACK[curr.nextIndex];
    const prev = OUTER_TRACK[curr.prevIndex];
    assert.equal(curr.nextIndex, (i + 1) % OUTER_TRACK_LENGTH);
    assert.equal(curr.prevIndex, (i - 1 + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH);
    const dc = Math.abs(next.col - curr.col);
    const dr = Math.abs(next.row - curr.row);
    // Standard 15x15 Ludo bends diagonally at inner corners (dc=1, dr=1); straight steps have dc+dr=1
    assert.ok(Math.max(dc, dr) === 1, `Gap between ${i} (${curr.col},${curr.row}) and ${next.index} (${next.col},${next.row})`);
    assert.ok(Math.max(Math.abs(curr.col - prev.col), Math.abs(curr.row - prev.row)) === 1);
  }
});

test('Home columns have 5 unique cells leading directly into center goal (6 steps total)', () => {
  const outerKeys = new Set(OUTER_TRACK.map((c) => `${c.col},${c.row}`));
  const allHomeKeys = new Set<string>();

  for (const color of CLOCKWISE_TURN_ORDER) {
    const yard = YARDS[color];
    assert.equal(yard.homeColumnCells.length, 5);
    const entry = OUTER_TRACK[HOME_ENTRY_BY_COLOR[color]];
    const firstHome = yard.homeColumnCells[0];
    // First home cell must be orthogonally adjacent to entry cell
    const manhattan = Math.abs(firstHome.col - entry.col) + Math.abs(firstHome.row - entry.row);
    assert.equal(manhattan, 1, `${color} entry does not touch home column`);

    for (let i = 0; i < 5; i++) {
      const c = yard.homeColumnCells[i];
      const k = `${c.col},${c.row}`;
      assert.ok(!outerKeys.has(k), `Home col overlaps outer track at ${k}`);
      assert.ok(!allHomeKeys.has(k), `Home cols overlap each other at ${k}`);
      allHomeKeys.add(k);
      if (i > 0) {
        const prev = yard.homeColumnCells[i - 1];
        assert.equal(Math.abs(c.col - prev.col) + Math.abs(c.row - prev.row), 1);
      }
    }

    // Last home cell must touch 3x3 center block (6..8, 6..8)
    const last = yard.homeColumnCells[4];
    const touchesCenter =
      (last.col >= 6 && last.col <= 8 && (last.row === 5 || last.row === 9)) ||
      (last.row >= 6 && last.row <= 8 && (last.col === 5 || last.col === 9));
    assert.ok(touchesCenter, `${color} final home cell (${last.col},${last.row}) must border center`);
  }
});

test('Color entry arrows point directly into each color home lane', () => {
  assert.equal(COLOR_ENTRY_ARROWS.length, 4);
  for (const entry of COLOR_ENTRY_ARROWS) {
    const firstHome = YARDS[entry.color].homeColumnCells[0];
    const expectedDir = deriveDirection({ col: entry.col, row: entry.row }, firstHome);
    assert.equal(entry.direction, expectedDir);
  }
});

test('Safe squares contain exactly 4 start squares + 4 star squares (8 total)', () => {
  const safeCells = OUTER_TRACK.filter((c) => c.isSafe);
  const starCells = OUTER_TRACK.filter((c) => c.isStar);
  const startCells = OUTER_TRACK.filter((c) => c.startColor !== null);
  assert.equal(safeCells.length, 8);
  assert.equal(starCells.length, 4);
  assert.equal(startCells.length, 4);
  for (const color of CLOCKWISE_TURN_ORDER) {
    assert.ok(isTrackIndexSafe(START_INDEX_BY_COLOR[color]));
    assert.ok(isTokenSafe(color, 51));
    assert.ok(isTokenSafe(color, 55));
    assert.ok(isTokenSafe(color, 56));
  }
});

// 2. MIRROR PERSPECTIVE TESTS
test('Mirror Perspective places EVERY color at bottom-left from its own viewpoint', () => {
  for (const viewer of CLOCKWISE_TURN_ORDER) {
    assert.equal(
      getScreenCornerForColor(viewer, viewer),
      'bottom-left',
      `${viewer} must appear bottom-left from ${viewer} perspective`
    );
  }
});

test('Mirror Perspective preserves point invertibility and track connectivity for all 4 views', () => {
  for (const viewer of CLOCKWISE_TURN_ORDER) {
    for (let i = 0; i < OUTER_TRACK_LENGTH; i++) {
      const c = OUTER_TRACK[i];
      const next = OUTER_TRACK[c.nextIndex];
      const vc = transformCellToView(c, viewer);
      const vn = transformCellToView(next, viewer);
      assert.ok(vc.col >= 0 && vc.col < 15 && vc.row >= 0 && vc.row < 15);
      assert.equal(Math.max(Math.abs(vn.col - vc.col), Math.abs(vn.row - vc.row)), 1);

      // Inverse transform round-trip
      const pt = { x: c.col + 0.5, y: c.row + 0.5 };
      const viewPt = transformPointToView(pt, viewer);
      const roundTrip = inverseTransformPoint(viewPt, viewer);
      assert.ok(Math.abs(roundTrip.x - pt.x) < 1e-9);
      assert.ok(Math.abs(roundTrip.y - pt.y) < 1e-9);

      // Arrow direction transform matches actual visual delta to next cell
      if (!c.homeEntryColor) {
        const dc = Math.abs(vn.col - vc.col);
        const dr = Math.abs(vn.row - vc.row);
        if (dc + dr === 1) {
          const expectedVisualDir = deriveDirection(vc, vn);
          assert.equal(
            transformDirectionToView(c.arrowDir, viewer),
            expectedVisualDir,
            `Arrow mismatch at track ${i} for viewer ${viewer}`
          );
        } else {
          // 4 inner corner bends (4->5, 17->18, 30->31, 43->44): rotated vector still advances diagonally by (1,1)
          assert.equal(dc, 1);
          assert.equal(dr, 1);
        }
      } else {
        const firstHome = YARDS[c.homeEntryColor].homeColumnCells[0];
        const vh = transformCellToView(firstHome, viewer);
        assert.equal(
          transformDirectionToView(c.arrowDir, viewer),
          deriveDirection(vc, vh),
          `Home entry arrow mismatch for ${c.homeEntryColor} in viewer ${viewer}`
        );
      }
    }
  }
});

// 3. SYSTEM 1: MULTIPLE INDEPENDENT DICE RESULTS & 666 RULE TESTS
test('Dice-1: Rolling 1..5 creates single independent available roll and resets consecutiveSixes', () => {
  for (let face = 1; face <= 5; face++) {
    const s = make2PState();
    s.players.red!.tokens[0].steps = 5;
    s.consecutiveSixes = 2;
    const res = performRollDice(s, 'red', { forcedValue: face });
    assert.ok(res.ok);
    assert.equal(res.state.diceValue, face);
    assert.equal(res.state.accumulatedTotal, 0);
    assert.equal(res.state.consecutiveSixes, 0);
    assert.equal(res.state.phase, 'AWAITING_MOVE');
    assert.equal(res.state.availableRolls.length, 1);
    assert.equal(res.state.availableRolls[0].value, face);
    assert.equal(res.state.availableRolls[0].status, 'available');
    assert.equal(res.state.availableRolls[0].owner, 'red');
  }
});

test('Dice-2: Rolling 6 then 4 stores TWO independent results [6, 4] and NEVER combines into 10 or auto-moves', () => {
  const s = make2PState();
  const r1 = performRollDice(s, 'red', { forcedValue: 6 });
  assert.ok(r1.ok);
  assert.equal(r1.state.phase, 'AWAITING_ROLL');
  assert.equal(r1.state.accumulatedTotal, 0);
  assert.equal(r1.state.consecutiveSixes, 1);
  assert.equal(r1.state.availableRolls.length, 1);
  assert.equal(r1.state.availableRolls[0].value, 6);
  assert.equal(r1.state.availableRolls[0].status, 'available');
  // Never auto-exits yard on 6!
  assert.ok(r1.state.players.red!.tokens.every((t) => t.steps === STEPS_IN_YARD));

  // Moving before rolling final 1..5 is rejected; legacy choose helpers rejected
  assert.equal(performMoveToken(r1.state, 'red', 0).ok, false);
  assert.equal(performChooseMove(r1.state, 'red').ok, false);
  assert.equal(performChooseRollAgain(r1.state, 'red').ok, false);

  const r2 = performRollDice(r1.state, 'red', { forcedValue: 4 });
  assert.ok(r2.ok);
  assert.equal(r2.state.phase, 'AWAITING_MOVE');
  assert.equal(r2.state.accumulatedTotal, 0);
  assert.deepEqual(r2.state.currentTurnRolls, [6, 4]);
  assert.equal(r2.state.availableRolls.length, 2);
  assert.deepEqual(
    r2.state.availableRolls.map((r) => ({ v: r.value, st: r.status })),
    [
      { v: 6, st: 'available' },
      { v: 4, st: 'available' },
    ]
  );

  // Double-roll while AWAITING_MOVE is rejected
  assert.equal(performRollDice(r2.state, 'red', { forcedValue: 3 }).ok, false);
});

test('Dice-3: Consuming 6 exits yard to step 0 (NOT step 4) and preserves independent 4 for subsequent selection', () => {
  const s = make2PState();
  const r1 = performRollDice(s, 'red', { forcedValue: 6 }).state;
  const r2 = performRollDice(r1, 'red', { forcedValue: 4 }).state;
  const roll6 = r2.availableRolls[0];
  const roll4 = r2.availableRolls[1];

  // Trying to use 4 while all tokens are in yard MUST fail without consuming 4!
  const illegal4 = performMoveToken(r2, 'red', 0, { rollId: roll4.id });
  assert.equal(illegal4.ok, false);
  assert.equal(r2.availableRolls[1].status, 'available');

  // Use 6 to exit token 0 -> lands strictly on step 0, roll6 consumed, roll4 still available!
  const m1 = performMoveToken(r2, 'red', 0, { rollId: roll6.id });
  assert.ok(m1.ok);
  assert.equal(m1.state.players.red!.tokens[0].steps, 0);
  assert.equal(m1.state.currentTurn, 'red');
  assert.equal(m1.state.phase, 'AWAITING_MOVE');
  assert.equal(m1.state.availableRolls.find((r) => r.id === roll6.id)?.status, 'consumed');
  assert.equal(m1.state.availableRolls.find((r) => r.id === roll4.id)?.status, 'available');

  // Duplicate consumption of already-consumed roll6 MUST fail!
  const dupUse = performMoveToken(m1.state, 'red', 1, { rollId: roll6.id });
  assert.equal(dupUse.ok, false);

  // Now use 4 on token 0 -> moves 0 -> 4 and passes turn to yellow!
  const m2 = performMoveToken(m1.state, 'red', 0, { rollId: roll4.id });
  assert.ok(m2.ok);
  assert.equal(m2.state.players.red!.tokens[0].steps, 4);
  assert.equal(m2.state.currentTurn, 'yellow');
  assert.equal(m2.state.phase, 'AWAITING_ROLL');
  assert.equal(m2.state.availableRolls.length, 0);
});

test('Dice-4: Player can spend [6, 4] in reverse order (4 first on active token, then 6 on yard token)', () => {
  const s = make2PState();
  s.players.red!.tokens[1].steps = 2;

  const r1 = performRollDice(s, 'red', { forcedValue: 6 }).state;
  const r2 = performRollDice(r1, 'red', { forcedValue: 4 }).state;
  const [roll6, roll4] = r2.availableRolls;

  // Spend 4 FIRST on token 1 (2 -> 6)
  const m1 = performMoveToken(r2, 'red', 1, { rollId: roll4.id });
  assert.ok(m1.ok);
  assert.equal(m1.state.players.red!.tokens[1].steps, 6);
  assert.equal(m1.state.currentTurn, 'red');
  assert.equal(m1.state.phase, 'AWAITING_MOVE');
  assert.equal(m1.state.availableRolls.find((r) => r.id === roll4.id)?.status, 'consumed');
  assert.equal(m1.state.availableRolls.find((r) => r.id === roll6.id)?.status, 'available');

  // Then spend 6 on yard token 0 (-1 -> 0)
  const m2 = performMoveToken(m1.state, 'red', 0, { rollId: roll6.id });
  assert.ok(m2.ok);
  assert.equal(m2.state.players.red!.tokens[0].steps, 0);
  assert.equal(m2.state.currentTurn, 'yellow');
});

test('Dice-5: Two consecutive sixes + 4 (6 -> 6 -> 4) provide three independent results without summing', () => {
  let s = make2PState();
  s.players.red!.tokens[1].steps = 3;

  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;

  assert.equal(s.phase, 'AWAITING_MOVE');
  assert.equal(s.accumulatedTotal, 0);
  assert.deepEqual(
    s.availableRolls.map((r) => r.value),
    [6, 6, 4]
  );

  // Move token 1 by 6 (3 -> 9), token 0 exits yard on second 6 (-1 -> 0), token 1 moves by 4 (9 -> 13)
  const [rA, rB, rC] = s.availableRolls;
  s = performMoveToken(s, 'red', 1, { rollId: rA.id }).state;
  assert.equal(s.players.red!.tokens[1].steps, 9);
  s = performMoveToken(s, 'red', 0, { rollId: rB.id }).state;
  assert.equal(s.players.red!.tokens[0].steps, 0);
  const finalRes = performMoveToken(s, 'red', 1, { rollId: rC.id });
  assert.ok(finalRes.ok);
  assert.equal(finalRes.state.players.red!.tokens[1].steps, 13);
  assert.equal(finalRes.state.currentTurn, 'yellow');
});

test('Dice-6: Three consecutive sixes (6 -> 6 -> 6) cancel unused sequence results & preserve prior capture', () => {
  let s = make4PState('classic');
  s.players.red!.tokens[1].steps = 2;
  s.players.green!.tokens[0].steps = 45; // Red step 6 = outer track 6
  assert.equal(getOuterTrackIndex('red', 6), getOuterTrackIndex('green', 45));

  // Earlier completed move & capture on roll 4 -> earns bonus roll!
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;
  s = performMoveToken(s, 'red', 1).state;
  assert.equal(s.players.red!.tokens[1].steps, 6);
  assert.equal(s.players.green!.tokens[0].steps, STEPS_IN_YARD);
  assert.equal(s.players.red!.stats.captures, 1);
  assert.equal(s.currentTurn, 'red');
  assert.equal(s.phase, 'AWAITING_ROLL');

  // On bonus roll sequence: 6 -> 6 -> 6
  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  const third = performRollDice(s, 'red', { forcedValue: 6 });

  assert.ok(third.ok);
  assert.equal(third.state.phase, 'THREE_SIXES_LOST');
  assert.equal(third.state.accumulatedTotal, 0);
  assert.equal(third.state.consecutiveSixes, 0);
  assert.equal(third.state.pendingExtraRoll, false);
  // All three 6s in that sequence are marked 'cancelled' (zero 'available' left!)
  assert.equal(getUnusedRollsForPlayer(third.state, 'red').length, 0);
  const cancelledSixes = third.state.availableRolls.filter((r) => r.status === 'cancelled');
  assert.equal(cancelledSixes.length, 3);
  assert.equal(third.state.players.red!.stats.tripleSixesLost, 1);

  // Earlier completed move & capture remain strictly intact!
  assert.equal(third.state.players.red!.tokens[1].steps, 6);
  assert.equal(third.state.players.green!.tokens[0].steps, STEPS_IN_YARD);
  assert.equal(third.state.players.red!.stats.captures, 1);

  // Cannot roll or move on cancelled sequence
  assert.equal(performRollDice(third.state, 'red', { forcedValue: 2 }).ok, false);
  assert.equal(performMoveToken(third.state, 'red', 1).ok, false);

  // Acknowledge loss advances turn cleanly to Green
  const after = performAcknowledgeTripleSixLoss(third.state);
  assert.ok(after.ok);
  assert.equal(after.state.currentTurn, 'green');
  assert.equal(after.state.phase, 'AWAITING_ROLL');
  assert.equal(after.state.availableRolls.length, 0);
});

test('Dice-7: Turn timer initializes, refreshes on bonus roll, clamps bounds, and enables persistent AUTO PLAY on timeout without forfeiting turn', () => {
  let s = make2PState();
  assert.ok(s.turnEndsAt > s.turnStartedAt);
  s = updateTurnDuration(s, 3000);
  assert.equal(s.turnDurationMs, 10000);
  s = updateTurnDuration(s, 120000);
  assert.equal(s.turnDurationMs, 60000);
  s = updateTurnDuration(s, 25000);
  assert.equal(s.turnDurationMs, 25000);

  const t0 = 1_700_000_000_000;
  const rolled = performRollDice(s, 'red', { forcedValue: 6, now: t0 }).state;
  assert.equal(rolled.turnStartedAt, t0);
  assert.equal(rolled.turnEndsAt, t0 + 25000);

  const timedOut = performTurnTimeout(rolled, { now: t0 + 26000 });
  assert.ok(timedOut.ok);
  assert.equal(timedOut.state.currentTurn, 'red');
  assert.equal(timedOut.state.players.red?.autoPlay, true);
  assert.equal(timedOut.state.consecutiveSixes, 1);
  assert.equal(timedOut.state.availableRolls.length, 1);
  assert.equal(timedOut.state.availableRolls[0].value, 6);
});

test('Dice-8: Rolling 6 then 2 with all tokens at step 55 passes turn cleanly when neither roll is legal', () => {
  const s = make2PState();
  for (const t of s.players.red!.tokens) {
    t.steps = 55;
  }
  const first6 = performRollDice(s, 'red', { forcedValue: 6 });
  assert.ok(first6.ok);
  assert.equal(first6.state.phase, 'AWAITING_ROLL');

  const final2 = performRollDice(first6.state, 'red', { forcedValue: 2 });
  assert.ok(final2.ok);
  assert.equal(final2.state.currentTurn, 'yellow');
  assert.equal(final2.state.phase, 'AWAITING_ROLL');
  assert.equal(final2.state.availableRolls.length, 0);
  assert.equal(getLegalMovesForPlayer(final2.state, 'red', 6).length, 0);
  assert.equal(getLegalMovesForPlayer(final2.state, 'red', 2).length, 0);
});

test('Dice-9: Unusable leftover roll after partial move passes turn cleanly without soft-lock', () => {
  const s = make2PState();
  s.players.red!.tokens[0].steps = 56;
  s.players.red!.tokens[0].finished = true;
  s.players.red!.tokens[1].steps = 56;
  s.players.red!.tokens[1].finished = true;
  s.players.red!.tokens[2].steps = 54; // Needs 2 (cannot use 6)
  s.players.red!.tokens[3].steps = 50; // Moves to 54 with 4 (then cannot use 6)

  const r1 = performRollDice(s, 'red', { forcedValue: 6 }).state;
  const r2 = performRollDice(r1, 'red', { forcedValue: 4 }).state;
  const [, roll4] = r2.availableRolls;

  const mv = performMoveToken(r2, 'red', 3, { rollId: roll4.id });
  assert.ok(mv.ok);
  assert.equal(mv.state.players.red!.tokens[3].steps, 54);
  // Remaining 6 has zero legal moves (tokens at 56,56,54,54) -> turn passes cleanly!
  assert.equal(mv.state.currentTurn, 'yellow');
});

test('Dice-10: Invalid, unowned, or wrong-player rollId is rejected cleanly', () => {
  let s = make2PState();
  s.players.red!.tokens[0].steps = 2;
  s = performRollDice(s, 'red', { forcedValue: 3 }).state;

  assert.equal(performMoveToken(s, 'red', 0, { rollId: 'non-existent' }).ok, false);
  assert.equal(performMoveToken(s, 'yellow', 0, { rollId: s.availableRolls[0].id }).ok, false);
  // Roll stays intact after rejected calls
  assert.equal(s.availableRolls[0].status, 'available');
  assert.equal(getLegalMovesForRollId(s, s.availableRolls[0].id).length, 1);
});

// 4. TOKEN MOVEMENT, CAPTURES, SAFE ZONES & EXACT GOAL
test('Token cannot exit yard on 1..5', () => {
  const s = make2PState();
  const res = performRollDice(s, 'red', { forcedValue: 5 });
  assert.ok(res.ok);
  assert.equal(res.state.currentTurn, 'yellow');
  assert.ok(res.state.players.red!.tokens.every((t) => t.steps === STEPS_IN_YARD));
});

test('Capture sends vulnerable single opponent back to yard AND awards an extra roll', () => {
  let s = make4PState('classic');
  s.players.red!.tokens[0].steps = 1;
  s.players.green!.tokens[0].steps = 43; // Red step 4 = outer track 4
  s.players.yellow!.tokens[0].steps = 33; // Red step 7 = outer track 7
  assert.equal(getOuterTrackIndex('red', 4), getOuterTrackIndex('green', 43));
  assert.equal(getOuterTrackIndex('red', 7), getOuterTrackIndex('yellow', 33));

  s = performRollDice(s, 'red', { forcedValue: 3 }).state;
  const move = performMoveToken(s, 'red', 0);
  assert.ok(move.ok);
  assert.equal(move.state.players.red!.tokens[0].steps, 4);
  assert.equal(move.state.players.green!.tokens[0].steps, STEPS_IN_YARD);
  assert.equal(move.state.players.red!.stats.captures, 1);
  assert.equal(move.state.players.green!.stats.capturedByOthers, 1);
  assert.equal(move.state.currentTurn, 'red');
  assert.equal(move.state.phase, 'AWAITING_ROLL');
  assert.equal(move.state.consecutiveSixes, 0);

  const r2 = performRollDice(move.state, 'red', { forcedValue: 3 }).state;
  const move2 = performMoveToken(r2, 'red', 0);
  assert.ok(move2.ok);
  assert.equal(move2.state.players.yellow!.tokens[0].steps, STEPS_IN_YARD);
  assert.equal(move2.state.currentTurn, 'red');
  assert.equal(move2.state.phase, 'AWAITING_ROLL');
});

test('Capture on 4 from [6, 4] preserves unspent 6 while granting bonus roll for capture', () => {
  let s = make4PState('classic');
  s.players.red!.tokens[0].steps = 2;
  // Red step 6 = outer track 6 -> Green start=13 => greenSteps=45
  s.players.green!.tokens[0].steps = 45;
  assert.equal(getOuterTrackIndex('red', 6), getOuterTrackIndex('green', 45));

  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;
  const [roll6, roll4] = s.availableRolls;

  const move = performMoveToken(s, 'red', 0, { rollId: roll4.id });
  assert.ok(move.ok);
  assert.equal(move.state.players.red!.tokens[0].steps, 6);
  assert.equal(move.state.players.green!.tokens[0].steps, STEPS_IN_YARD);
  assert.equal(move.state.currentTurn, 'red');
  assert.equal(move.state.phase, 'AWAITING_ROLL');
  // roll4 is consumed, roll6 remains available!
  assert.equal(move.state.availableRolls.find((r) => r.id === roll4.id)?.status, 'consumed');
  assert.equal(move.state.availableRolls.find((r) => r.id === roll6.id)?.status, 'available');
  assert.deepEqual(move.events[0]?.extraRollReasons, ['CAPTURE']);

  // Player rolls bonus 4 -> available pool now has [6 (available), 4 (consumed), 4 (available)]
  const afterBonusRoll = performRollDice(move.state, 'red', { forcedValue: 4 }).state;
  assert.equal(afterBonusRoll.phase, 'AWAITING_MOVE');
  assert.deepEqual(
    afterBonusRoll.availableRolls.map((r) => ({ v: r.value, st: r.status })),
    [
      { v: 6, st: 'available' },
      { v: 4, st: 'consumed' },
      { v: 4, st: 'available' },
    ]
  );
  assert.equal(getLegalMovesAcrossPool(afterBonusRoll, 'red').length > 0, true);
});

test('Safe square (star) strictly blocks capture', () => {
  let s = make4PState('classic');
  // Red token 0 at step 5 -> lands on step 8 (track index 8 = safe star!)
  s.players.red!.tokens[0].steps = 5;
  // Put Yellow token 0 on track index 8 (Yellow start=26 -> yellowSteps=34)
  s.players.yellow!.tokens[0].steps = 34;
  assert.equal(getOuterTrackIndex('red', 8), getOuterTrackIndex('yellow', 34));

  s = performRollDice(s, 'red', { forcedValue: 3 }).state;
  const move = performMoveToken(s, 'red', 0);
  assert.ok(move.ok);
  assert.equal(move.state.players.red!.tokens[0].steps, 8);
  // Yellow MUST remain uncaptured on the star!
  assert.equal(move.state.players.yellow!.tokens[0].steps, 34);
});

test('2v2 Team mode prevents teammates from capturing each other', () => {
  let s = make4PState('teams');
  // Red (Team 1) lands on Yellow (Team 1) at non-safe outer index 4
  s.players.red!.tokens[0].steps = 1;
  // Yellow start = 26 -> (26 + yellowSteps) % 52 = 4 => yellowSteps = 30
  s.players.yellow!.tokens[0].steps = 30;
  assert.equal(getOuterTrackIndex('red', 4), getOuterTrackIndex('yellow', 30));

  s = performRollDice(s, 'red', { forcedValue: 3 }).state;
  const move = performMoveToken(s, 'red', 0);
  assert.ok(move.ok);
  assert.equal(move.state.players.yellow!.tokens[0].steps, 30); // Teammate protected!
});

test('Exact roll required to reach goal (56) awards extra roll; overshooting is illegal', () => {
  let s = make2PState();
  s.players.red!.tokens[0].steps = 54;
  s = performRollDice(s, 'red', { forcedValue: 3 }).state;
  // 54 + 3 = 57 > 56 -> illegal! Turn passes automatically
  assert.equal(s.currentTurn, 'yellow');
  assert.equal(s.players.red!.tokens[0].steps, 54);

  // Now test exact landing with roll 2 (not yet game over -> awards extra roll!)
  let s2 = make2PState();
  s2.players.red!.tokens[0].steps = 54;
  s2 = performRollDice(s2, 'red', { forcedValue: 2 }).state;
  const res = performMoveToken(s2, 'red', 0);
  assert.ok(res.ok);
  assert.equal(res.state.players.red!.tokens[0].steps, STEPS_GOAL);
  assert.equal(res.state.players.red!.tokens[0].finished, true);
  assert.equal(res.state.currentTurn, 'red');
  assert.equal(res.state.phase, 'AWAITING_ROLL');
  assert.equal(res.state.consecutiveSixes, 0);
});

test('Step-by-step path includes every intermediate square from start to finish', () => {
  const path = getStepByStepPath('red', 0, 48, 53);
  assert.equal(path.length, 5); // steps 49, 50, 51, 52, 53
  assert.deepEqual(path[0], resolveTokenLocation('red', 0, 49).center);
  assert.deepEqual(path[1], resolveTokenLocation('red', 0, 50).center);
  assert.deepEqual(path[2], resolveTokenLocation('red', 0, 51).center);
  assert.deepEqual(path[4], resolveTokenLocation('red', 0, 53).center);
});

// 5. WIN CONDITIONS
test('Classic win triggers when all 4 tokens reach goal', () => {
  let s = make2PState();
  s.players.red!.tokens[0].steps = 56;
  s.players.red!.tokens[0].finished = true;
  s.players.red!.tokens[1].steps = 56;
  s.players.red!.tokens[1].finished = true;
  s.players.red!.tokens[2].steps = 56;
  s.players.red!.tokens[2].finished = true;
  s.players.red!.tokens[3].steps = 55;

  s = performRollDice(s, 'red', { forcedValue: 1 }).state;
  const win = performMoveToken(s, 'red', 3);
  assert.ok(win.ok);
  assert.equal(win.state.phase, 'GAME_OVER');
  assert.equal(win.state.winnerColor, 'red');
});

test('2v2 Team win requires BOTH teammates to finish all 8 tokens', () => {
  let s = make4PState('teams');
  for (const t of s.players.red!.tokens) {
    t.steps = 56;
    t.finished = true;
  }
  s.players.red!.tokens[3].steps = 55;
  s.players.red!.tokens[3].finished = false;
  // Yellow only has 3 finished -> NOT a team win yet!
  for (let i = 0; i < 3; i++) {
    s.players.yellow!.tokens[i].steps = 56;
    s.players.yellow!.tokens[i].finished = true;
  }
  s.players.yellow!.tokens[3].steps = 55;

  s = performRollDice(s, 'red', { forcedValue: 1 }).state;
  let res = performMoveToken(s, 'red', 3);
  assert.ok(res.ok);
  assert.notEqual(res.state.phase, 'GAME_OVER');

  // Advance to Yellow's turn and finish Yellow's last token -> TEAM 1 WINS!
  let s2 = res.state;
  s2.currentTurnIndex = 2; // yellow in CLOCKWISE_TURN_ORDER
  s2.currentTurn = 'yellow';
  s2.phase = 'AWAITING_ROLL';
  s2 = performRollDice(s2, 'yellow', { forcedValue: 1 }).state;
  res = performMoveToken(s2, 'yellow', 3);
  assert.ok(res.ok);
  assert.equal(res.state.phase, 'GAME_OVER');
  assert.equal(res.state.winnerTeam, 1);
});

// 6. BOT AI STRATEGIC TESTS
test('Hard/Expert Bot prioritizes capturing enemy token over random safe advance', () => {
  let s = make4PState('classic');
  s.players.red!.tokens[0].steps = 1; // Can capture Green at index 4 with roll 3
  s.players.red!.tokens[1].steps = 10; // Plain move to 13
  s.players.green!.tokens[0].steps = 43; // Outer index 4

  s = performRollDice(s, 'red', { forcedValue: 3 }).state;
  const hardPick = chooseBestMove(s, 'hard');
  const expertPick = chooseBestMove(s, 'expert');
  assert.equal(hardPick?.tokenId, 0);
  assert.equal(expertPick?.tokenId, 0);
});

test('Same-color tokens stack cleanly on the same square without capturing each other', () => {
  let s = make2PState();
  s.players.red!.tokens[0].steps = 4;
  s.players.red!.tokens[1].steps = 1;
  s = performRollDice(s, 'red', { forcedValue: 3 }).state;
  const res = performMoveToken(s, 'red', 1);
  assert.ok(res.ok);
  assert.equal(res.state.players.red!.tokens[0].steps, 4);
  assert.equal(res.state.players.red!.tokens[1].steps, 4);
  assert.equal(res.state.players.red!.stats.captures, 0);
  assert.equal(res.state.currentTurn, 'yellow');
});

// 7. IDEMPOTENCY & SEQUENCE NUMBER TESTS
test('Duplicate actionId is idempotent and stale version is rejected', () => {
  const s = make2PState();
  const first = performRollDice(s, 'red', { forcedValue: 6, actionId: 'act-1', expectedVersion: 1 });
  assert.ok(first.ok);
  assert.equal(first.state.version, 2);

  // Duplicate event delivery does not corrupt state
  const dup = performRollDice(first.state, 'red', { forcedValue: 4, actionId: 'act-1', expectedVersion: 1 });
  assert.ok(dup.ok);
  assert.equal(dup.duplicate, true);
  assert.equal(dup.state.version, 2);
  assert.equal(dup.state.availableRolls.length, 1);
  assert.equal(dup.state.availableRolls[0].value, 6);

  // Stale expectedVersion with new actionId is rejected
  const stale = performRollDice(first.state, 'red', { forcedValue: 4, actionId: 'act-2', expectedVersion: 1 });
  assert.equal(stale.ok, false);
});

// 8. SKINS, BOT LOCK & TOKEN CENTERING TESTS
test('Token registry contains strictly the 5 supplied designs & all 20 PNG assets exist (clover removed)', () => {
  // Dice skins untouched
  assert.equal(getDiceSkin('nonexistent-skin').id, 'classic');
  assert.equal(getDiceSkin(undefined).id, 'classic');
  assert.equal(getDiceSkin('caravan').id, 'caravan');
  assert.equal(getDiceSkin('royal-gold').id, 'royal-gold');

  // Legacy & missing clover token skins MUST fall back to 'agaric'
  const legacyIds = ['clover', 'classic', 'crown', 'diamond', 'shield', 'missing-token', undefined];
  for (const legacy of legacyIds) {
    assert.equal(getTokenSkin(legacy).id, 'agaric', `Legacy token ${String(legacy)} must fall back to agaric`);
  }

  // Strictly the 5 designs extracted from the supplied 5x4 RGBA sheet
  const requiredIds = ['agaric', 'alarm', 'goldbar', 'scarekro', 'xmastrain'];
  assert.deepEqual(
    TOKEN_SKINS.map((s) => s.id),
    requiredIds
  );

  // Verify old clover folder is gone & all 20 new PNG variant files exist on disk
  assert.equal(fs.existsSync(path.join(process.cwd(), 'public', 'assets', 'tokens', 'clover')), false);
  for (const id of requiredIds) {
    const def = getTokenSkin(id);
    assert.deepEqual(def.anchor, [0.5, 0.22], `Token skin ${id} must share unified bottom-center anchor`);
    assert.equal(def.scale, 1, `Token skin ${id} must keep uniform scale`);
    for (const color of CLOCKWISE_TURN_ORDER) {
      const rel = getTokenAssetPath(id, color);
      const diskPath = path.join(process.cwd(), 'public', rel.replace(/^\//, ''));
      assert.ok(fs.existsSync(diskPath), `Missing PNG asset on disk: ${diskPath}`);
    }
  }

  // Registry stays scalable for future skins without modifying GameEngine
  registerTokenSkin({
    id: 'future-test-token',
    name: 'Future',
    subtitle: 'Test',
    accentHex: '#ffffff',
    variants: {
      red: '/assets/tokens/agaric/agaric_red.png',
      green: '/assets/tokens/agaric/agaric_green.png',
      yellow: '/assets/tokens/agaric/agaric_yellow.png',
      blue: '/assets/tokens/agaric/agaric_blue.png',
    },
    previewAsset: '/assets/tokens/agaric/agaric_yellow.png',
    scale: 1,
    anchor: [0.5, 0.22],
  });
  assert.equal(getTokenSkin('future-test-token').id, 'future-test-token');
});

test('updatePlayerSkins updates real human player and strictly locks bots to default skins', () => {
  let s = make4PState('classic');
  s = updatePlayerSkins(s, 'red', 'caravan', 'scarekro');
  assert.equal(s.players.red?.diceSkinId, 'caravan');
  assert.equal(s.players.red?.tokenSkinId, 'scarekro');

  // Attempt to customize a bot seat (yellow) -> MUST stay strictly default (dice: 'classic', token: 'agaric')!
  s = updatePlayerSkins(s, 'yellow', 'caravan', 'goldbar');
  assert.equal(s.players.yellow?.diceSkinId, 'classic');
  assert.equal(s.players.yellow?.tokenSkinId, 'agaric');
});

test('Token centering & multi-token stacks (1..8) stay cleanly inside square boundaries', () => {
  for (const color of CLOCKWISE_TURN_ORDER) {
    // Yard slots must be strictly centered at cell midpoints inside 15x15 grid
    for (let t = 0; t < 4; t++) {
      const yardPos = resolveTokenLocation(color, t, STEPS_IN_YARD);
      assert.ok(yardPos.center.x > 0 && yardPos.center.x < BOARD_SIZE);
      assert.ok(yardPos.center.y > 0 && yardPos.center.y < BOARD_SIZE);
    }
    // Outer track & home column & goal centers
    for (let step = 0; step <= STEPS_GOAL; step++) {
      const loc = resolveTokenLocation(color, 0, step);
      assert.ok(loc.center.x > 0 && loc.center.x < BOARD_SIZE);
      assert.ok(loc.center.y > 0 && loc.center.y < BOARD_SIZE);
      if (step < STEPS_GOAL) {
        // Track/home cells align precisely at cell center (n + 0.5)
        assert.ok(Math.abs((loc.center.x % 1) - 0.5) < 1e-6);
        assert.ok(Math.abs((loc.center.y % 1) - 0.5) < 1e-6);
      }
    }
  }

  for (let total = 1; total <= 8; total++) {
    for (let idx = 0; idx < total; idx++) {
      const p = getStackPlacement(idx, total);
      assert.ok(Math.abs(p.offsetX) <= 0.25, `offsetX out of bounds for ${idx}/${total}: ${p.offsetX}`);
      assert.ok(Math.abs(p.offsetY) <= 0.25, `offsetY out of bounds for ${idx}/${total}: ${p.offsetY}`);
      assert.ok(p.scale > 0 && p.scale <= 1);
    }
  }
});

// 9. UPGRADED 4-TIER SMART AI TESTS
test('All 4 AI tiers return strictly legal moves without cheating in single-roll mode', () => {
  const tiers: BotDifficulty[] = ['easy', 'normal', 'hard', 'expert'];
  let s = make4PState('classic');
  s.players.red!.tokens[0].steps = 2;
  s.players.red!.tokens[1].steps = 52;
  s.players.green!.tokens[0].steps = 44; // Outer index 5 (vulnerable)
  s = performRollDice(s, 'red', { forcedValue: 3 }).state;

  const legalIds = new Set(getLegalMoves(s).map((m) => m.tokenId));
  for (const tier of tiers) {
    const pick = chooseBestMove(s, tier);
    assert.ok(pick !== null, `${tier} must find a legal move`);
    assert.ok(legalIds.has(pick!.tokenId), `${tier} returned illegal tokenId`);
  }
});

test('Expert AI strongly prefers immediate goal finish over ordinary forward move', () => {
  let s = make2PState();
  s.players.red!.tokens[0].steps = 53; // Needs 3 to reach goal (56)
  s.players.red!.tokens[1].steps = 10;
  s = performRollDice(s, 'red', { forcedValue: 3 }).state;
  const pick = chooseBestMove(s, 'expert');
  assert.equal(pick?.tokenId, 0);
});

function make4PRuleState(ruleSet: BoardVariant, mode: 'classic' | 'teams' = 'classic'): GameState {
  return createInitialGameState({
    mode,
    ruleSet,
    playerCount: 4,
    botDifficulty: 'hard',
    seatAssignments: [
      { id: 'p1', name: 'Malek', avatarId: 'malek', color: 'red', isBot: false, isHost: true, connected: true },
      { id: 'p2', name: 'Lina', avatarId: 'lina', color: 'yellow', isBot: true, isHost: false, connected: true },
      { id: 'p3', name: 'Khaled', avatarId: 'khaled', color: 'green', isBot: true, isHost: false, connected: true },
      { id: 'p4', name: 'Nour', avatarId: 'nour', color: 'blue', isBot: true, isHost: false, connected: true },
    ],
  });
}

// 10. CLASSIC VS ARROW MODE SEPARATION & ARROW GAMEPLAY TESTS
test('RulesConfig cleanly separates Classic (0 arrows) vs Arrow (4 main + 4 home arrows)', () => {
  assert.equal(CLASSIC_RULES.arrowsEnabled, false);
  assert.equal(CLASSIC_RULES.extraRollOnArrow, false);
  assert.equal(CLASSIC_RULES.sharedMainArrows.length, 0);
  assert.equal(CLASSIC_RULES.homeEntryArrows.length, 0);

  assert.equal(ARROW_RULES.arrowsEnabled, true);
  assert.equal(ARROW_RULES.extraRollOnArrow, true);
  assert.equal(ARROW_RULES.sharedMainArrows.length, 4);
  assert.equal(ARROW_RULES.homeEntryArrows.length, 4);

  assert.equal(make4PRuleState('classic').ruleSet, 'classic');
  assert.equal(make4PRuleState('arrow').ruleSet, 'arrow');
});

test('All 4 player colors can activate all 4 shared main arrows in Arrow Mode and receive 1 extra roll', () => {
  for (const color of CLOCKWISE_TURN_ORDER) {
    for (const mainArrow of ARROW_RULES.sharedMainArrows) {
      // Find player's preArrowSteps that lands on mainArrow.triggerTrackIndex
      const startIdx = START_INDEX_BY_COLOR[color];
      const triggerSteps = (mainArrow.triggerTrackIndex - startIdx + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH;
      // Only test outer track steps 2..50 where rolling 2 from (triggerSteps - 2) lands directly on tail
      if (triggerSteps < 2 || triggerSteps > 50) continue;

      let s = make4PRuleState('arrow');
      s.currentTurnIndex = s.turnOrder.indexOf(color);
      s.currentTurn = color;
      s.players[color]!.tokens[0].steps = triggerSteps - 2;

      s = performRollDice(s, color, { forcedValue: 2 }).state;
      const move = performMoveToken(s, color, 0);
      assert.ok(move.ok, `${color} should activate ${mainArrow.id}`);
      assert.equal(move.moveOption?.preArrowSteps, triggerSteps);
      assert.equal(move.moveOption?.arrowTriggered?.kind, 'main');
      assert.equal(move.moveOption?.arrowTriggered?.id, mainArrow.id);
      assert.equal(move.state.players[color]!.tokens[0].steps, triggerSteps + 1);
      // Stage 1 path visits only outer squares up to arrow tail (disappear -> appear handles jump cleanly)
      assert.equal(move.moveOption?.pathCoords.length, 2);
      assert.deepEqual(
        move.moveOption?.pathCoords[move.moveOption.pathCoords.length - 1],
        move.moveOption?.arrowTriggered?.fromPoint
      );
      assert.deepEqual(
        move.moveOption?.arrowTriggered?.toPoint,
        resolveTokenLocation(color, 0, triggerSteps + 1).center
      );
      // Grants extra roll to the same player without incrementing consecutiveSixes on roll=2
      assert.equal(move.state.currentTurn, color);
      assert.equal(move.state.phase, 'AWAITING_ROLL');
      assert.equal(move.state.consecutiveSixes, 0);
      assert.deepEqual(move.events[0]?.extraRollReasons, ['ARROW']);
    }
  }
});

test('Passing over a main arrow tail without landing directly on it does NOT trigger arrow or extra roll', () => {
  let s = make4PRuleState('arrow');
  s.players.red!.tokens[0].steps = 2; // Roll 4 passes step 4 (main arrow tail) and lands on step 6
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;
  const res = performMoveToken(s, 'red', 0);
  assert.ok(res.ok);
  assert.equal(res.moveOption?.arrowTriggered, null);
  assert.equal(res.state.players.red!.tokens[0].steps, 6);
  assert.equal(res.state.currentTurn, 'green');
  assert.deepEqual(res.events[0]?.extraRollReasons, []);
});

test('Color-specific home-entry arrows work exclusively for matching color and reject wrong colors', () => {
  for (const color of CLOCKWISE_TURN_ORDER) {
    // 1. Matching color lands on step 48 -> glides U-curve directly to step 51 (first home col cell) + extra roll
    let s = make4PRuleState('arrow');
    s.currentTurnIndex = s.turnOrder.indexOf(color);
    s.currentTurn = color;
    s.players[color]!.tokens[0].steps = 46; // Roll 2 -> preArrowSteps 48
    s = performRollDice(s, color, { forcedValue: 2 }).state;
    const res = performMoveToken(s, color, 0);
    assert.ok(res.ok);
    assert.equal(res.moveOption?.arrowTriggered?.kind, 'home_entry');
    assert.equal(res.state.players[color]!.tokens[0].steps, 51);
    assert.equal(res.state.currentTurn, color);
    assert.equal(res.state.phase, 'AWAITING_ROLL');
    assert.deepEqual(res.events[0]?.extraRollReasons, ['ARROW']);
  }

  // 2. Wrong color (Green landing on Red's home-entry tail at track 48) MUST NOT enter Red's home column!
  let wrong = make4PRuleState('arrow');
  const greenAtRedTailSteps = (48 - START_INDEX_BY_COLOR.green + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH;
  assert.equal(getOuterTrackIndex('green', greenAtRedTailSteps), 48);
  wrong.currentTurnIndex = wrong.turnOrder.indexOf('green');
  wrong.currentTurn = 'green';
  wrong.players.green!.tokens[0].steps = greenAtRedTailSteps - 2;
  wrong = performRollDice(wrong, 'green', { forcedValue: 2 }).state;
  const wrongRes = performMoveToken(wrong, 'green', 0);
  assert.ok(wrongRes.ok);
  assert.equal(wrongRes.moveOption?.arrowTriggered, null);
  assert.equal(wrongRes.state.players.green!.tokens[0].steps, greenAtRedTailSteps);
  assert.equal(wrongRes.state.currentTurn, 'yellow'); // Turn passes cleanly
});

test('Arrow move processes capture at post-arrow destination and preserves safe squares', () => {
  // 1. Red rolls 2 from step 2 -> lands on main arrow tail (step 4 -> track 4) -> slides to step 5 (track 5) capturing Green
  let s = make4PRuleState('arrow');
  s.players.red!.tokens[0].steps = 2;
  const greenOnTrack5 = (5 - START_INDEX_BY_COLOR.green + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH;
  s.players.green!.tokens[0].steps = greenOnTrack5;
  assert.equal(getOuterTrackIndex('red', 5), getOuterTrackIndex('green', greenOnTrack5));

  s = performRollDice(s, 'red', { forcedValue: 2 }).state;
  const capRes = performMoveToken(s, 'red', 0);
  assert.ok(capRes.ok);
  assert.equal(capRes.moveOption?.arrowTriggered?.kind, 'main');
  assert.equal(capRes.state.players.red!.tokens[0].steps, 5);
  assert.equal(capRes.state.players.green!.tokens[0].steps, STEPS_IN_YARD);
  assert.equal(capRes.state.players.red!.stats.captures, 1);
  // Simultaneous Arrow + Capture yields ONE roll with both reasons recorded distinctly
  assert.equal(capRes.state.currentTurn, 'red');
  assert.equal(capRes.state.phase, 'AWAITING_ROLL');
  assert.equal(capRes.state.availableRolls.filter((r) => r.status === 'available').length, 0);
  assert.equal(capRes.state.availableRolls[0]?.status, 'consumed');
  assert.deepEqual(capRes.events[0]?.extraRollReasons, ['CAPTURE', 'ARROW']);

  // Simultaneous 6 -> 4 move: use 6 first (or 4 first) on home-entry arrow grants ONE ARROW extra roll while preserving remaining roll
  let s6 = make4PRuleState('arrow');
  s6.players.red!.tokens[0].steps = 44; // +4 = 48 (Red home-entry arrow -> 51)
  s6 = performRollDice(s6, 'red', { forcedValue: 6 }).state;
  s6 = performRollDice(s6, 'red', { forcedValue: 4 }).state;
  const [r6, r4] = s6.availableRolls;
  const sixArrowRes = performMoveToken(s6, 'red', 0, { rollId: r4.id });
  assert.ok(sixArrowRes.ok);
  assert.equal(sixArrowRes.state.players.red!.tokens[0].steps, 51);
  assert.equal(sixArrowRes.state.currentTurn, 'red');
  assert.equal(sixArrowRes.state.phase, 'AWAITING_ROLL');
  assert.equal(sixArrowRes.state.availableRolls.find((r) => r.id === r4.id)?.status, 'consumed');
  assert.equal(sixArrowRes.state.availableRolls.find((r) => r.id === r6.id)?.status, 'available');
  assert.deepEqual(sixArrowRes.events[0]?.extraRollReasons, ['ARROW']);
});

test('Classic Mode completely ignores Arrow Mode tails on both outer track and home entry', () => {
  let sMain = make4PRuleState('classic');
  sMain.players.red!.tokens[0].steps = 2; // +2 = 4 (main arrow tail in Arrow Mode, normal cell in Classic)
  sMain = performRollDice(sMain, 'red', { forcedValue: 2 }).state;
  const resMain = performMoveToken(sMain, 'red', 0);
  assert.ok(resMain.ok);
  assert.equal(resMain.moveOption?.arrowTriggered, null);
  assert.equal(resMain.state.players.red!.tokens[0].steps, 4);
  assert.equal(resMain.state.currentTurn, 'green');

  let sHome = make4PRuleState('classic');
  sHome.players.red!.tokens[0].steps = 46; // +2 = 48 (home arrow tail in Arrow Mode, normal cell in Classic)
  sHome = performRollDice(sHome, 'red', { forcedValue: 2 }).state;
  const resHome = performMoveToken(sHome, 'red', 0);
  assert.ok(resHome.ok);
  assert.equal(resHome.moveOption?.arrowTriggered, null);
  assert.equal(resHome.state.players.red!.tokens[0].steps, 48);
  assert.equal(resHome.state.currentTurn, 'green');
});

test('Arrow Mode waypoints remain strictly inside board boundaries under all 4 Mirror Perspectives', () => {
  for (const viewer of CLOCKWISE_TURN_ORDER) {
    for (const mainA of ARROW_RULES.sharedMainArrows) {
      for (const wp of mainA.waypoints) {
        const vp = transformPointToView(wp, viewer);
        assert.ok(vp.x > 0 && vp.x < BOARD_SIZE && vp.y > 0 && vp.y < BOARD_SIZE);
      }
    }
    for (const homeA of ARROW_RULES.homeEntryArrows) {
      for (const wp of homeA.waypoints) {
        const vp = transformPointToView(wp, viewer);
        assert.ok(vp.x > 0 && vp.x < BOARD_SIZE && vp.y > 0 && vp.y < BOARD_SIZE);
      }
    }
  }
});

test('Arrow Mode smart Bot AI prioritizes landing on home-entry arrow cleanly', () => {
  let s = make4PRuleState('arrow');
  s.players.red!.tokens[0].steps = 46; // +2 = 48 -> home-entry arrow to 51 + extra roll!
  s.players.red!.tokens[1].steps = 10; // plain move 10 -> 12
  s = performRollDice(s, 'red', { forcedValue: 2 }).state;
  const pick = chooseBestMove(s, 'hard');
  assert.equal(pick?.tokenId, 0);
});

test('Independent rolls reject overshooting goal and permit exact 56 arrival with HOME bonus roll', () => {
  let s = make2PState();
  s.players.red!.tokens[0].steps = 52; // +6 = 58 > 56 -> illegal for 6
  s.players.red!.tokens[1].steps = 50; // +6 = 56 -> exact goal!

  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;
  const [roll6] = s.availableRolls;

  assert.equal(performMoveToken(s, 'red', 0, { rollId: roll6.id }).ok, false);

  const goalRes = performMoveToken(s, 'red', 1, { rollId: roll6.id });
  assert.ok(goalRes.ok);
  assert.equal(goalRes.state.players.red!.tokens[1].steps, STEPS_GOAL);
  assert.equal(goalRes.state.players.red!.tokens[1].finished, true);
  assert.equal(goalRes.state.currentTurn, 'red');
  assert.equal(goalRes.state.phase, 'AWAITING_ROLL');
  assert.deepEqual(goalRes.events[0]?.extraRollReasons, ['HOME']);
});

test('Arrow teleport transition stops pathCoords at fromPoint and provides exact toPoint for home-entry', () => {
  let s = make4PRuleState('arrow');
  s.players.red!.tokens[0].steps = 45; // +3 = 48 -> Red home-entry arrow -> 51
  s = performRollDice(s, 'red', { forcedValue: 3 }).state;
  const mv = performMoveToken(s, 'red', 0);
  assert.ok(mv.ok);
  const opt = mv.moveOption!;
  assert.equal(opt.preArrowSteps, 48);
  assert.equal(opt.toSteps, 51);
  assert.equal(opt.pathCoords.length, 3);
  assert.deepEqual(opt.arrowTriggered?.fromPoint, resolveTokenLocation('red', 0, 48).center);
  assert.deepEqual(opt.arrowTriggered?.toPoint, resolveTokenLocation('red', 0, 51).center);
});

// 11. SYSTEM 2: DYNAMIC TOKEN STACK PROTECTION TESTS (10 TESTS)
test('Stack-1: Lone token (count=1) on non-safe outer square has NO stack protection and is captured', () => {
  const s = make4PState('classic');
  // Track index 4 is non-safe. Green token 0 at Red step 4 (greenSteps=43)
  s.players.green!.tokens[0].steps = 43;
  assert.equal(isTokenProtectedByStack(s.players, s.players.green!.tokens[0]), false);
  assert.equal(isColorStackProtectedAtTrackIndex(s.players, 'green', 4), false);

  const targets = findCapturableTokens(s.players, 'classic', 'red', 4);
  assert.deepEqual(targets, [{ color: 'green', tokenId: 0 }]);
});

test('Stack-2: Two same-color tokens (count=2) on non-safe square form a protected stack immune to capture', () => {
  let s = make4PState('classic');
  s.players.red!.tokens[0].steps = 1; // -> lands on step 4 (track 4)
  s.players.green!.tokens[0].steps = 43; // track 4
  s.players.green!.tokens[1].steps = 43; // track 4 (2 Green tokens!)
  assert.equal(isColorStackProtectedAtTrackIndex(s.players, 'green', 4), true);
  assert.equal(isTokenProtectedByStack(s.players, s.players.green!.tokens[0]), true);
  assert.equal(isTokenSafe('green', 43, s.players), true);

  s = performRollDice(s, 'red', { forcedValue: 3 }).state;
  const mv = performMoveToken(s, 'red', 0);
  assert.ok(mv.ok);
  assert.equal(mv.moveOption?.willCapture, false);
  assert.equal(mv.state.players.red!.tokens[0].steps, 4);
  assert.equal(mv.state.players.green!.tokens[0].steps, 43);
  assert.equal(mv.state.players.green!.tokens[1].steps, 43);
  assert.equal(mv.state.players.red!.stats.captures, 0);
  // No capture -> no extra roll -> turn passes to Green
  assert.equal(mv.state.currentTurn, 'green');
});

test('Stack-3: Three and four same-color tokens (count=3,4) remain protected stacks against enemy capture', () => {
  const s3 = make4PState('classic');
  s3.players.green!.tokens[0].steps = 43;
  s3.players.green!.tokens[1].steps = 43;
  s3.players.green!.tokens[2].steps = 43;
  assert.equal(isColorStackProtectedAtTrackIndex(s3.players, 'green', 4), true);
  assert.deepEqual(findCapturableTokens(s3.players, 'classic', 'red', 4), []);

  s3.players.green!.tokens[3].steps = 43;
  assert.equal(isColorStackProtectedAtTrackIndex(s3.players, 'green', 4), true);
  assert.deepEqual(findCapturableTokens(s3.players, 'classic', 'red', 4), []);
});

test('Stack-4: Opponent can legally land on a protected stack square and stand alongside without capture', () => {
  let s = make4PState('classic');
  s.players.red!.tokens[0].steps = 2; // +2 = 4 (non-safe track 4)
  s.players.yellow!.tokens[0].steps = 30; // track 4
  s.players.yellow!.tokens[1].steps = 30; // track 4 (2 Yellow tokens)

  s = performRollDice(s, 'red', { forcedValue: 2 }).state;
  const legal = getLegalMovesForPlayer(s, 'red', 2);
  assert.equal(legal.length, 1);
  assert.equal(legal[0].toSteps, 4);
  assert.equal(legal[0].willCapture, false);

  const mv = performMoveToken(s, 'red', 0);
  assert.ok(mv.ok);
  assert.equal(mv.state.players.red!.tokens[0].steps, 4);
  assert.equal(mv.state.players.yellow!.tokens[0].steps, 30);
  assert.equal(mv.state.players.yellow!.tokens[1].steps, 30);
  assert.equal(mv.state.currentTurn, 'green');
});

test('Stack-5: Moving 1 token out of a 2-token stack moves ONLY that token and removes protection from remaining token', () => {
  let s = make4PState('classic');
  // Red has 2 tokens at step 4 (track 4) -> protected stack
  s.players.red!.tokens[0].steps = 4;
  s.players.red!.tokens[1].steps = 4;
  assert.equal(isColorStackProtectedAtTrackIndex(s.players, 'red', 4), true);

  // Red rolls 3 and moves ONLY token 0 away (4 -> 7)
  s = performRollDice(s, 'red', { forcedValue: 3 }).state;
  const mv = performMoveToken(s, 'red', 0);
  assert.ok(mv.ok);
  assert.equal(mv.state.players.red!.tokens[0].steps, 7);
  assert.equal(mv.state.players.red!.tokens[1].steps, 4);

  // Remaining lone Red token 1 at track 4 immediately loses stack protection!
  assert.equal(isColorStackProtectedAtTrackIndex(mv.state.players, 'red', 4), false);
  assert.equal(isTokenProtectedByStack(mv.state.players, mv.state.players.red!.tokens[1]), false);

  // Green rolls 2 from greenSteps=41 -> lands on track 4 (greenSteps=43) -> CAPTURES remaining lone Red token!
  let sGreen = mv.state;
  sGreen.players.green!.tokens[0].steps = 41;
  sGreen = performRollDice(sGreen, 'green', { forcedValue: 2 }).state;
  const cap = performMoveToken(sGreen, 'green', 0);
  assert.ok(cap.ok);
  assert.equal(cap.state.players.red!.tokens[1].steps, STEPS_IN_YARD);
  assert.equal(cap.state.players.green!.stats.captures, 1);
  assert.equal(cap.state.currentTurn, 'green'); // capture bonus!
});

test('Stack-6: Mixed-color lone tokens (1 Red + 1 Blue) NEVER combine into a protected stack', () => {
  let s = make4PState('classic');
  // Track index 4: Red at steps=4, Blue start=39 => (39+17)%52 = 4 -> blueSteps=17
  s.players.red!.tokens[0].steps = 4;
  s.players.blue!.tokens[0].steps = 17;
  assert.equal(getOuterTrackIndex('red', 4), 4);
  assert.equal(getOuterTrackIndex('blue', 17), 4);

  const summary = getSquareProtectionSummary(s.players, 4);
  assert.deepEqual(summary.protectedStackColors, []);
  assert.equal(summary.countsByColor.red, 1);
  assert.equal(summary.countsByColor.blue, 1);

  // Green moves onto track 4 (greenSteps=43) -> captures BOTH unstacked opponents!
  s.currentTurnIndex = s.turnOrder.indexOf('green');
  s.currentTurn = 'green';
  s.players.green!.tokens[0].steps = 41;
  s = performRollDice(s, 'green', { forcedValue: 2 }).state;
  const mv = performMoveToken(s, 'green', 0);
  assert.ok(mv.ok);
  assert.equal(mv.state.players.red!.tokens[0].steps, STEPS_IN_YARD);
  assert.equal(mv.state.players.blue!.tokens[0].steps, STEPS_IN_YARD);
  assert.equal(mv.state.players.green!.stats.captures, 2);
});

test('Stack-7: Mixed occupancy (2 Red + 1 Blue) protects Red stack while capturing lone Blue', () => {
  let s = make4PState('classic');
  s.players.red!.tokens[0].steps = 4;
  s.players.red!.tokens[1].steps = 4;
  s.players.blue!.tokens[0].steps = 17;

  const summary = getSquareProtectionSummary(s.players, 4);
  assert.deepEqual(summary.protectedStackColors, ['red']);

  // Green lands on track 4 -> does NOT capture the 2 Red tokens, DOES capture lone Blue!
  s.currentTurnIndex = s.turnOrder.indexOf('green');
  s.currentTurn = 'green';
  s.players.green!.tokens[0].steps = 41;
  s = performRollDice(s, 'green', { forcedValue: 2 }).state;
  const mv = performMoveToken(s, 'green', 0);
  assert.ok(mv.ok);
  assert.equal(mv.state.players.red!.tokens[0].steps, 4);
  assert.equal(mv.state.players.red!.tokens[1].steps, 4);
  assert.equal(mv.state.players.blue!.tokens[0].steps, STEPS_IN_YARD);
  assert.equal(mv.state.players.green!.stats.captures, 1);
  assert.equal(mv.state.currentTurn, 'green');
});

test('Stack-8: Original safe squares protect even a single token (isTrackIndexSafe === true)', () => {
  const s = make4PState('classic');
  s.players.green!.tokens[0].steps = 47; // Track index 8 (star safe square!)
  assert.equal(isTrackIndexSafe(8), true);
  assert.equal(findCapturableTokens(s.players, 'classic', 'red', 8).length, 0);
});

test('Stack-9: 2v2 Team mode prevents teammates from capturing each other even when count === 1', () => {
  const s = make4PState('teams');
  s.players.yellow!.tokens[0].steps = 30; // Track index 4 (Yellow is Team 1 with Red)
  assert.equal(findCapturableTokens(s.players, 'teams', 'red', 4).length, 0);
});

test('Stack-10: Bot AI (Hard/Expert) exploits multi-roll unlock [6, 4] and values forming own stack while avoiding non-capturable stacks', () => {
  // Multi-roll unlock: all tokens in yard except 1; [6, 4] -> Hard/Expert picks 6 first if all in yard
  let s = make4PState('classic');
  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;
  const poolPick = chooseBestMoveFromPool(s, 'expert');
  assert.ok(poolPick !== null);
  assert.equal(poolPick!.option.isExitFromYard, true);

  // Stack formation awareness: Red has token 0 at step 7 and token 1 at step 4 (threatened by Green),
  // rolling 3 prefers stacking token 1 -> 7 over leaving it unstacked
  let sStack = make4PState('classic');
  sStack.players.red!.tokens[0].steps = 7;
  sStack.players.red!.tokens[1].steps = 4;
  sStack.players.green!.tokens[0].steps = 41; // Behind token 1 at track 2 (dist 2)
  sStack = performRollDice(sStack, 'red', { forcedValue: 3 }).state;
  const stackPick = chooseBestMoveFromPool(sStack, 'expert');
  assert.equal(stackPick?.option.tokenId, 1);
});

// 12. INTEGRATION TESTS: INDEPENDENT DICE + STACK PROTECTION + ARROW MODE
test('Integration: 6 -> 4 turn forms stack on roll 1 and safely visits enemy 2-stack on roll 2 without false capture', () => {
  let s = make4PState('classic');
  s.players.red!.tokens[0].steps = 6;
  s.players.red!.tokens[1].steps = 0; // +6 -> 6 (forms Red 2-stack!)
  s.players.green!.tokens[0].steps = 49; // Track index 10 (Red step 10)
  s.players.green!.tokens[1].steps = 49; // Green 2-stack on track 10!

  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;
  const [roll6, roll4] = s.availableRolls;

  // Move token 1 by 6 -> lands on step 6, stacking with token 0 -> Red 2-stack protected!
  const m1 = performMoveToken(s, 'red', 1, { rollId: roll6.id });
  assert.ok(m1.ok);
  assert.equal(isTokenProtectedByStack(m1.state.players, m1.state.players.red!.tokens[0]), true);
  assert.equal(m1.state.phase, 'AWAITING_MOVE');

  // Move token 0 by 4 -> 6 -> 10 onto Green's 2-stack: legal move, ZERO captures, leaves token 1 unstacked at step 6, passes turn cleanly!
  const m2 = performMoveToken(m1.state, 'red', 0, { rollId: roll4.id });
  assert.ok(m2.ok);
  assert.equal(m2.state.players.red!.tokens[0].steps, 10);
  assert.equal(m2.state.players.green!.tokens[0].steps, 49);
  assert.equal(m2.state.players.green!.tokens[1].steps, 49);
  assert.equal(isTokenProtectedByStack(m2.state.players, m2.state.players.red!.tokens[1]), false);
  assert.equal(m2.state.currentTurn, 'green');
});

test('Integration: Arrow Mode main arrow respects Dynamic Stack Protection at post-arrow landing square', () => {
  let s = make4PRuleState('arrow');
  s.players.red!.tokens[0].steps = 2; // +2 = 4 (main arrow tail -> teleports to track 5!)
  const greenOnTrack5 = (5 - START_INDEX_BY_COLOR.green + OUTER_TRACK_LENGTH) % OUTER_TRACK_LENGTH;
  s.players.green!.tokens[0].steps = greenOnTrack5;
  s.players.green!.tokens[1].steps = greenOnTrack5; // Green 2-stack on track 5!

  s = performRollDice(s, 'red', { forcedValue: 2 }).state;
  const mv = performMoveToken(s, 'red', 0);
  assert.ok(mv.ok);
  assert.equal(mv.state.players.red!.tokens[0].steps, 5);
  // Green's 2-stack is NOT captured, though Red still earns 1 ARROW bonus roll!
  assert.equal(mv.state.players.green!.tokens[0].steps, greenOnTrack5);
  assert.equal(mv.state.players.green!.tokens[1].steps, greenOnTrack5);
  assert.equal(mv.state.players.red!.stats.captures, 0);
  assert.deepEqual(mv.events[0]?.extraRollReasons, ['ARROW']);
});

test('AUTO PLAY: Persists across turns until explicitly turned OFF', () => {
  let s = make2PState();
  s.players.red!.tokens[0].steps = 5;
  const onRes = setPlayerAutoPlay(s, 'red', true, { actionId: 'auto-on-1' });
  assert.ok(onRes.ok);
  assert.equal(onRes.state.players.red?.autoPlay, true);
  assert.equal(onRes.events[0]?.type, 'AUTO_PLAY_CHANGED');
  assert.equal(onRes.events[0]?.autoPlay, true);

  // Red rolls 3 and moves -> turn passes to Yellow, Red's autoPlay MUST stay true!
  s = performRollDice(onRes.state, 'red', { forcedValue: 3 }).state;
  s = performMoveToken(s, 'red', 0).state;
  assert.equal(s.currentTurn, 'yellow');
  assert.equal(s.players.red?.autoPlay, true);

  // Yellow rolls 2 with no legal moves -> turn passes back to Red, still autoPlay === true
  s = performRollDice(s, 'yellow', { forcedValue: 2 }).state;
  assert.equal(s.currentTurn, 'red');
  assert.equal(s.players.red?.autoPlay, true);

  // Turning OFF clears autoPlay explicitly
  const offRes = setPlayerAutoPlay(s, 'red', false, { actionId: 'auto-off-1' });
  assert.ok(offRes.ok);
  assert.equal(offRes.state.players.red?.autoPlay, false);
  assert.equal(offRes.events[0]?.type, 'AUTO_PLAY_CHANGED');
  assert.equal(offRes.events[0]?.autoPlay, false);
});

console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
if (failed > 0) process.exit(1);
