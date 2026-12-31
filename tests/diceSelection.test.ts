import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  STEPS_IN_YARD,
  createInitialGameState,
  performAcknowledgeTripleSixLoss,
  performMoveToken,
  performRollDice,
  performTurnTimeout,
  setPlayerAutoPlay,
} from '../src/engine/index.ts';
import type { GameState } from '../src/engine/types.ts';
import {
  computeSelectionView,
  getMiniTokenPickerAnchor,
  resolveRollTapDecision,
  resolveTokenTapDecision,
} from '../src/utils/diceSelection.ts';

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

function make4PState(): GameState {
  return createInitialGameState({
    mode: 'classic',
    ruleSet: 'classic',
    playerCount: 4,
    botDifficulty: 'normal',
    seatAssignments: [
      { id: 'r', name: 'Red', avatarId: 'malek', color: 'red', isBot: false, isHost: true, connected: true },
      { id: 'g', name: 'Green', avatarId: 'khaled', color: 'green', isBot: true, isHost: false, connected: true },
      { id: 'y', name: 'Yellow', avatarId: 'lina', color: 'yellow', isBot: true, isHost: false, connected: true },
      { id: 'b', name: 'Blue', avatarId: 'nour', color: 'blue', isBot: true, isHost: false, connected: true },
    ],
  });
}

console.log('=== MINI-TOKEN PICKER & TOKEN-FIRST SELECTION TEST SUITE ===');

test('1. Single result & single movable track token: 1-tap immediate move + guarded 3s auto-move', () => {
  let s = make4PState();
  s.players.red!.tokens[0].steps = 3;
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;

  const view = computeSelectionView({
    state: s,
    viewerColor: 'red',
    explicitlySelectedRollId: null,
    selectedTokenKey: null,
    locked: false,
    isRolling: false,
  });
  assert.equal(view.showBubble, false);
  assert.deepEqual(view.tokenDiceBadges, {}, 'Board stays clean until token is tapped');
  assert.ok(view.autoMoveCandidate !== null, 'Single movable track token with 1 legal value sets 3s autoMove');
  assert.equal(view.autoMoveCandidate?.tokenId, 0);

  const tap = resolveTokenTapDecision({
    state: s,
    viewerColor: 'red',
    color: 'red',
    tokenId: 0,
    explicitlySelectedRollId: null,
    selectedTokenKey: null,
  });
  assert.equal(tap.kind, 'move');
  if (tap.kind === 'move') {
    assert.equal(tap.option.toSteps, 7);
  }
});

test('2. Two results [6, 4] & single legal move for a token: executes immediately on 1 tap with zero mini-tokens', () => {
  let s = make4PState();
  s.players.red!.tokens[0].steps = 52; // 4 steps from goal (56): ONLY 4 is legal, 6 overshoots!
  s.players.red!.tokens[1].steps = STEPS_IN_YARD; // Yard token: ONLY 6 is legal!
  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;
  const [r6, r4] = s.availableRolls;

  // Tapping track token 0 (only 4 legal) -> immediate move on 1 tap!
  const tap0 = resolveTokenTapDecision({
    state: s,
    viewerColor: 'red',
    color: 'red',
    tokenId: 0,
    explicitlySelectedRollId: null,
    selectedTokenKey: null,
  });
  assert.equal(tap0.kind, 'move');
  if (tap0.kind === 'move') {
    assert.equal(tap0.rollId, r4.id);
    assert.equal(tap0.option.toSteps, 56);
  }

  // Tapping yard token 1 (only 6 legal) -> immediate exit on 1 tap!
  const tap1 = resolveTokenTapDecision({
    state: s,
    viewerColor: 'red',
    color: 'red',
    tokenId: 1,
    explicitlySelectedRollId: null,
    selectedTokenKey: null,
  });
  assert.equal(tap1.kind, 'move');
  if (tap1.kind === 'move') {
    assert.equal(tap1.rollId, r6.id);
    assert.equal(tap1.option.toSteps, 0);
  }

  // Even if someone forces selectedTokenKey to a 1-move token, zero mini-tokens render
  const forcedView = computeSelectionView({
    state: s,
    viewerColor: 'red',
    explicitlySelectedRollId: null,
    selectedTokenKey: 'red:0',
    locked: false,
    isRolling: false,
  });
  assert.deepEqual(forcedView.tokenDiceBadges, {});
  assert.equal(forcedView.selectedTokenKey, null);
});

test('3. Two results [6, 4] & two distinct legal moves on SAME token: shows mini-tokens [6, 4] and does NOT auto-move', () => {
  let s = make4PState();
  s.players.red!.tokens[0].steps = 5;
  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;
  const [, r4] = s.availableRolls;

  // Before tap: clean board & NO 3s auto-move (2 choices exist!)
  const cleanView = computeSelectionView({
    state: s,
    viewerColor: 'red',
    explicitlySelectedRollId: null,
    selectedTokenKey: null,
    locked: false,
    isRolling: false,
  });
  assert.deepEqual(cleanView.tokenDiceBadges, {});
  assert.equal(cleanView.autoMoveCandidate, null);

  // Tap token 0 -> opens mini-token choices (does not move immediately)
  const tap = resolveTokenTapDecision({
    state: s,
    viewerColor: 'red',
    color: 'red',
    tokenId: 0,
    explicitlySelectedRollId: null,
    selectedTokenKey: null,
  });
  assert.deepEqual(tap, { kind: 'select_token', tokenKey: 'red:0' });

  const openView = computeSelectionView({
    state: s,
    viewerColor: 'red',
    explicitlySelectedRollId: null,
    selectedTokenKey: 'red:0',
    locked: false,
    isRolling: false,
  });
  assert.deepEqual(openView.tokenDiceBadges['red:0']?.map((b) => b.value), [6, 4]);

  // Tap mini-token 4 -> moves token 0 by 4
  const pick4 = resolveRollTapDecision({
    state: s,
    viewerColor: 'red',
    rollId: r4.id,
    explicitlySelectedRollId: null,
    selectedTokenKey: 'red:0',
  });
  assert.equal(pick4.kind, 'move');
  if (pick4.kind === 'move') {
    assert.equal(pick4.option.toSteps, 9);
  }
});

test('4. Multiple movable tokens: switching selection isolates each token and never triggers 3s auto-move', () => {
  let s = make4PState();
  s.players.red!.tokens[0].steps = 5;
  s.players.red!.tokens[1].steps = 12;
  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;

  const before = computeSelectionView({
    state: s,
    viewerColor: 'red',
    explicitlySelectedRollId: null,
    selectedTokenKey: null,
    locked: false,
    isRolling: false,
  });
  assert.equal(before.autoMoveCandidate, null);
  assert.deepEqual(before.tokenDiceBadges, {});

  // Select token 0 -> shows ONLY red:0 mini-tokens
  const v0 = computeSelectionView({
    state: s,
    viewerColor: 'red',
    explicitlySelectedRollId: null,
    selectedTokenKey: 'red:0',
    locked: false,
    isRolling: false,
  });
  assert.deepEqual(Object.keys(v0.tokenDiceBadges), ['red:0']);

  // Tap token 1 -> switches cleanly to red:1
  const switchTap = resolveTokenTapDecision({
    state: s,
    viewerColor: 'red',
    color: 'red',
    tokenId: 1,
    explicitlySelectedRollId: null,
    selectedTokenKey: 'red:0',
  });
  assert.deepEqual(switchTap, { kind: 'select_token', tokenKey: 'red:1' });
  const v1 = computeSelectionView({
    state: s,
    viewerColor: 'red',
    explicitlySelectedRollId: null,
    selectedTokenKey: 'red:1',
    locked: false,
    isRolling: false,
  });
  assert.deepEqual(Object.keys(v1.tokenDiceBadges), ['red:1']);
});

test('5. Rolling 6 NEVER auto-exits a yard token; tapping yard token executes 6 and preserves remaining roll', () => {
  let s = make4PState();
  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 3 }).state;
  const [r6, r3] = s.availableRolls;

  const clean = computeSelectionView({
    state: s,
    viewerColor: 'red',
    explicitlySelectedRollId: null,
    selectedTokenKey: null,
    locked: false,
    isRolling: false,
  });
  assert.equal(clean.autoMoveCandidate, null, 'Must never auto-exit a yard token on 6');
  assert.equal(s.players.red!.tokens[0].steps, STEPS_IN_YARD);

  // Even with 3 finished tokens and 1 yard token on 6, yard token must NOT auto-exit
  let sSingleYard = make4PState();
  sSingleYard.players.red!.tokens[1].steps = 56;
  sSingleYard.players.red!.tokens[2].steps = 56;
  sSingleYard.players.red!.tokens[3].steps = 56;
  sSingleYard = performRollDice(sSingleYard, 'red', { forcedValue: 6 }).state;
  const singleYardView = computeSelectionView({
    state: sSingleYard,
    viewerColor: 'red',
    explicitlySelectedRollId: null,
    selectedTokenKey: null,
    locked: false,
    isRolling: false,
  });
  assert.equal(singleYardView.autoMoveCandidate, null, 'Must never auto-exit yard token on 6 even alone');

  // Clicking roll without selecting token is ignored
  assert.equal(
    resolveRollTapDecision({
      state: s,
      viewerColor: 'red',
      rollId: r6.id,
      explicitlySelectedRollId: null,
      selectedTokenKey: null,
    }).kind,
    'ignore'
  );

  // Tapping yard token 0 exits immediately via 6 and keeps 3 available
  const tapExit = resolveTokenTapDecision({
    state: s,
    viewerColor: 'red',
    color: 'red',
    tokenId: 0,
    explicitlySelectedRollId: null,
    selectedTokenKey: null,
  });
  assert.equal(tapExit.kind, 'move');
  if (tapExit.kind === 'move') {
    const after = performMoveToken(s, 'red', tapExit.tokenId, { rollId: tapExit.rollId });
    assert.ok(after.ok);
    assert.equal(after.state.players.red!.tokens[0].steps, 0);
    assert.equal(after.state.availableRolls.find((r) => r.id === r3.id)?.status, 'available');
  }
});

test('6. Mini-tokens use authentic player token artwork (zero rectangular bubble on board or dice button) & zero golden path squares', () => {
  const cardSrc = fs.readFileSync('src/components/PlayerCard.tsx', 'utf8');
  const boardSrc = fs.readFileSync('src/components/LudoBoard.tsx', 'utf8');
  const cssSrc = fs.readFileSync('src/index.css', 'utf8');
  const tokensSrc = fs.readFileSync('src/three/BoardTokens3D.tsx', 'utf8');

  assert.equal(cardSrc.includes('ludo-dice-bubble'), false, 'No bubble on dice button');
  assert.equal(boardSrc.includes('ludo-dice-bubble'), false, 'No rectangular bubble on LudoBoard');
  assert.equal(boardSrc.includes('mini-token-option'), true, 'Mini-token options render on LudoBoard');
  assert.equal(boardSrc.includes('mini-token-number'), true, 'Centered crisp number on mini-tokens');
  assert.equal(boardSrc.includes('pathHighlights'), false, 'No golden path squares');
  assert.equal(cssSrc.includes('animate-path-dest'), false, 'No path destination CSS animation');
  assert.equal(tokensSrc.includes('else if (isLegal && !hasAnySelection)'), true);
  assert.equal(boardSrc.includes('isLegal && (!selectedTokenKey || isSelected)'), true);
});

test('7. getMiniTokenPickerAnchor places options ABOVE token, switches BESIDE near top edge, never below', () => {
  const center = getMiniTokenPickerAnchor(7.5, 8.0, 15, 2);
  assert.equal(center.placement, 'above');
  assert.ok(center.topPct < (8.0 / 15) * 100);

  const topLeft = getMiniTokenPickerAnchor(1.0, 1.0, 15, 2);
  assert.equal(topLeft.placement, 'right', 'Top-left tight space falls back beside token to the right');

  const topRight = getMiniTokenPickerAnchor(14.0, 1.0, 15, 2);
  assert.equal(topRight.placement, 'left', 'Top-right tight space falls back beside token to the left');
});

test('8. Timeout -> AUTO PLAY ON -> manual OFF, triple-six cancel, and rapid double-consumption guards', () => {
  let s = make4PState();
  s.players.red!.tokens[0].steps = 4;
  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;
  const [r6, r4] = s.availableRolls;

  // Locked state suppresses selection & rapid double clicks
  const lockedView = computeSelectionView({
    state: s,
    viewerColor: 'red',
    explicitlySelectedRollId: null,
    selectedTokenKey: 'red:0',
    locked: true,
    isRolling: false,
  });
  assert.equal(lockedView.selectedTokenKey, null);
  assert.deepEqual(lockedView.tokenDiceBadges, {});
  assert.equal(lockedView.autoMoveCandidate, null);

  // Consuming r4 twice is rejected
  const mv1 = performMoveToken(s, 'red', 0, { rollId: r4.id });
  assert.ok(mv1.ok);
  assert.equal(performMoveToken(mv1.state, 'red', 0, { rollId: r4.id }).ok, false);
  assert.equal(mv1.state.availableRolls.find((r) => r.id === r6.id)?.status, 'available');

  // Timeout enables persistent AUTO PLAY without forfeiting turn
  const timedOut = performTurnTimeout(s).state;
  assert.equal(timedOut.currentTurn, 'red');
  assert.equal(timedOut.players.red?.autoPlay, true);
  assert.equal(
    resolveTokenTapDecision({
      state: timedOut,
      viewerColor: 'red',
      color: 'red',
      tokenId: 0,
      explicitlySelectedRollId: null,
      selectedTokenKey: null,
    }).kind,
    'ignore'
  );

  // Turning AUTO PLAY OFF restores manual control immediately
  const manualBack = setPlayerAutoPlay(timedOut, 'red', false).state;
  assert.equal(manualBack.players.red?.autoPlay, false);
  assert.equal(
    resolveTokenTapDecision({
      state: manualBack,
      viewerColor: 'red',
      color: 'red',
      tokenId: 0,
      explicitlySelectedRollId: null,
      selectedTokenKey: null,
    }).kind,
    'select_token'
  );

  // Triple six cancels options cleanly
  let s3 = make4PState();
  s3.players.red!.tokens[0].steps = 4;
  s3 = performRollDice(s3, 'red', { forcedValue: 6 }).state;
  s3 = performRollDice(s3, 'red', { forcedValue: 6 }).state;
  const lost = performRollDice(s3, 'red', { forcedValue: 6 }).state;
  const viewLost = computeSelectionView({
    state: lost,
    viewerColor: 'red',
    explicitlySelectedRollId: null,
    selectedTokenKey: 'red:0',
    locked: false,
    isRolling: false,
  });
  assert.equal(viewLost.legalTokenKeys.size, 0);
  assert.deepEqual(viewLost.tokenDiceBadges, {});
  assert.equal(performAcknowledgeTripleSixLoss(lost).state.currentTurn, 'green');
});

test('9. Compact Dice History renders tightly adjacent front-facing dice in dedicated fixed strips for all 4 players', () => {
  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  const cardSrc = fs.readFileSync('src/components/PlayerCard.tsx', 'utf8');
  const miniSrc = fs.readFileSync('src/components/MiniDie.tsx', 'utf8');
  const engineSrc = fs.readFileSync('src/three/sharedDiceEngine.ts', 'utf8');

  assert.equal(cardSrc.includes('MiniDie'), false, 'Dice History must NOT sit inside PlayerCard avatar');
  assert.equal(appSrc.includes('renderPlayerDiceHistory'), true, 'Dedicated per-player strip helper in App.tsx');
  assert.equal(appSrc.includes("renderPlayerDiceHistory('top-left', 'left')"), true);
  assert.equal(appSrc.includes("renderPlayerDiceHistory('top-right', 'right')"), true);
  assert.equal(appSrc.includes("renderPlayerDiceHistory('bottom-left', 'left')"), true);
  assert.equal(appSrc.includes("renderPlayerDiceHistory('bottom-right', 'right')"), true);
  assert.equal(appSrc.includes('-space-x-[2px]'), true, 'Adjacent compact dice spacing without wide gaps');
  assert.equal(appSrc.includes('<MiniDie value={roll.value} skinId={diceSkinId} size={32} />'), true);
  assert.equal(appSrc.includes('r.owner === color && r.status === \'available\' && !r.used'), true);
  assert.equal(miniSrc.includes('frontFacing: true'), true, 'Front-facing crystal-clear die face');
  assert.equal(engineSrc.includes('camera.position.set(0, 0, 2.74)'), true, 'Tight camera framing for readable compact dice');

  // Verify strict ordering inside <main>: Top Players -> Top Dice History -> Board -> Bottom Dice History -> Bottom Players
  const idxTopPlayers = appSrc.indexOf("renderCornerPlayer('top-left', 'left')");
  const idxTopHistory = appSrc.indexOf("renderPlayerDiceHistory('top-left', 'left')");
  const idxBoard = appSrc.indexOf('<LudoBoard');
  const idxBottomHistory = appSrc.indexOf("renderPlayerDiceHistory('bottom-left', 'left')");
  const idxBottomPlayers = appSrc.indexOf("renderCornerPlayer('bottom-left', 'left')");
  assert.ok(idxTopPlayers > 0 && idxTopPlayers < idxTopHistory, 'Top dice history sits BELOW top avatars');
  assert.ok(idxTopHistory < idxBoard, 'Top dice history sits ABOVE board');
  assert.ok(idxBoard < idxBottomHistory, 'Bottom dice history sits BELOW board');
  assert.ok(idxBottomHistory < idxBottomPlayers, 'Bottom dice history sits ABOVE bottom avatars');

  // Verify roll pool progression: 6 -> 4 -> consume 6 -> consume 4 -> empty
  let s = make4PState();
  s.players.red!.tokens[0].steps = 5;
  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  assert.deepEqual(
    s.availableRolls.filter((r) => r.owner === 'red' && r.status === 'available' && !r.used).map((r) => r.value),
    [6]
  );

  s = performRollDice(s, 'red', { forcedValue: 4 }).state;
  assert.deepEqual(
    s.availableRolls.filter((r) => r.owner === 'red' && r.status === 'available' && !r.used).map((r) => r.value),
    [6, 4]
  );

  // Other 3 players must NEVER see Red's dice in their strips
  for (const other of ['green', 'yellow', 'blue'] as const) {
    assert.equal(
      s.availableRolls.filter((r) => r.owner === other && r.status === 'available' && !r.used).length,
      0,
      `${other} history must stay isolated from red`
    );
  }

  const [r6] = s.availableRolls;
  s = performMoveToken(s, 'red', 1, { rollId: r6.id }).state;
  assert.deepEqual(
    s.availableRolls.filter((r) => r.owner === 'red' && r.status === 'available' && !r.used).map((r) => r.value),
    [4],
    'Consuming 6 removes only 6 and preserves 4'
  );

  const r4 = s.availableRolls.find((r) => r.status === 'available' && !r.used)!;
  s = performMoveToken(s, 'red', 0, { rollId: r4.id }).state;
  assert.equal(
    s.availableRolls.filter((r) => r.status === 'available' && !r.used).length,
    0,
    'History clears once all rolls are spent and turn passes'
  );
  assert.equal(s.currentTurn, 'green');
});

test('10. Capture animation removes all rings/explosions and deduplicates single crisp sound', () => {
  const boardSrc = fs.readFileSync('src/components/LudoBoard.tsx', 'utf8');
  const hookSrc = fs.readFileSync('src/hooks/useLudoGame.ts', 'utf8');
  const soundSrc = fs.readFileSync('src/utils/soundEngine.ts', 'utf8');

  assert.equal(boardSrc.includes('captureBursts.map'), false, 'Zero capture burst circles/rings on board');
  assert.equal(hookSrc.includes('playedCaptureKeysRef'), true, 'Capture sound deduplicated per capture');
  const captureFnMatch = soundSrc.match(/public playCapture\(\): void \{[\s\S]*?\n  \}/);
  assert.ok(captureFnMatch, 'playCapture method must exist');
  assert.equal(captureFnMatch[0].includes('chipsCollide'), false, 'No secondary collide/explosion sound on capture');
});

test('11. Enlarged board, fixed mobile layout (zero scroll/shift), and 2/3/4 adjacent rolls across independent players', () => {
  const appSrc = fs.readFileSync('src/App.tsx', 'utf8');
  const cssSrc = fs.readFileSync('src/index.css', 'utf8');
  const htmlSrc = fs.readFileSync('index.html', 'utf8');

  // Mobile fixed layout guards
  assert.equal(htmlSrc.includes('viewport-fit=cover'), true);
  assert.equal(htmlSrc.includes('user-scalable=no'), true);
  assert.equal(cssSrc.includes('position: fixed'), true);
  assert.equal(cssSrc.includes('overflow: hidden'), true);
  assert.equal(cssSrc.includes('overscroll-behavior-x: none'), true);
  assert.equal(cssSrc.includes('overscroll-behavior-y: none'), true);
  assert.equal(appSrc.includes('overflow-hidden overscroll-none'), true);
  assert.equal(appSrc.includes('touch-none'), true);

  // Enlarged exact-square board without distortion or overflow
  assert.equal(appSrc.includes('[container-type:size]'), true);
  assert.equal(appSrc.includes('w-[min(100cqw,100cqh)] h-[min(100cqw,100cqh)]'), true);

  // Fixed reserved heights so adding/consuming dice NEVER shifts board or avatars
  assert.equal((appSrc.match(/h-\[32px\] sm:h-\[36px\]/g) ?? []).length >= 3, true);

  // Verify 2, 3, and 4 adjacent unconsumed rolls track cleanly per player color
  let s = make4PState();
  s.players.red!.tokens[0].steps = 2;
  // Pass 1: 2 rolls [6, 4]
  s = performRollDice(s, 'red', { forcedValue: 6 }).state;
  s = performRollDice(s, 'red', { forcedValue: 4 }).state;
  assert.deepEqual(
    s.availableRolls.filter((r) => r.owner === 'red' && r.status === 'available' && !r.used).map((r) => r.value),
    [6, 4]
  );

  // Pass 2: 3 rolls [6, 6, 4]
  let s3 = make4PState();
  s3.players.red!.tokens[0].steps = 2;
  s3 = performRollDice(s3, 'red', { forcedValue: 6 }).state;
  s3 = performRollDice(s3, 'red', { forcedValue: 6 }).state;
  s3 = performRollDice(s3, 'red', { forcedValue: 4 }).state;
  assert.deepEqual(
    s3.availableRolls.filter((r) => r.owner === 'red' && r.status === 'available' && !r.used).map((r) => r.value),
    [6, 6, 4]
  );

  // Pass 3: 4 unconsumed rolls (e.g. bonus roll pool of 4) stay strictly owned by red & isolate other 3 colors
  const fourPoolState: GameState = {
    ...s3,
    availableRolls: [
      ...s3.availableRolls,
      {
        id: 'roll-extra-4th',
        value: 2,
        owner: 'red',
        status: 'available',
        used: false,
        turnNumber: s3.turnNumber,
        rollIndex: 3,
        sequenceIndex: 3,
        timestamp: Date.now(),
      },
    ],
  };
  assert.deepEqual(
    fourPoolState.availableRolls.filter((r) => r.owner === 'red' && r.status === 'available' && !r.used).map((r) => r.value),
    [6, 6, 4, 2]
  );
  for (const other of ['green', 'yellow', 'blue'] as const) {
    assert.equal(
      fourPoolState.availableRolls.filter((r) => r.owner === other && r.status === 'available' && !r.used).length,
      0
    );
  }

  // Advance to Green & verify Green's own strip updates independently
  let sGreen = make4PState();
  sGreen.players.red!.tokens[0].steps = 5;
  sGreen = performRollDice(sGreen, 'red', { forcedValue: 2 }).state;
  const redMove = performMoveToken(sGreen, 'red', 0, { rollId: sGreen.availableRolls[0].id }).state;
  assert.equal(redMove.currentTurn, 'green');
  const greenRolled = performRollDice(redMove, 'green', { forcedValue: 6 }).state;
  const greenRolled2 = performRollDice(greenRolled, 'green', { forcedValue: 3 }).state;
  assert.deepEqual(
    greenRolled2.availableRolls.filter((r) => r.owner === 'green' && r.status === 'available' && !r.used).map((r) => r.value),
    [6, 3]
  );
  assert.equal(
    greenRolled2.availableRolls.filter((r) => r.owner === 'red' && r.status === 'available' && !r.used).length,
    0
  );
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
