import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  STEPS_GOAL,
  STEPS_IN_YARD,
  chooseBestMoveFromPool,
  createInitialGameState,
  performMoveToken,
  performRollDice,
} from '../src/engine/index.ts';
import { configureEngineEndpoints, resolveAssetUrl, resolveWebSocketUrl } from '../src/config/assetPaths.ts';
import { TOKEN_SKINS, getTokenAssetPath } from '../src/skins/tokenRegistry.ts';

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

console.log('=== PORTABILITY & STANDALONE ENGINE TEST SUITE ===');

test('1. src/engine has ZERO UI, DOM, network, Three.js, or AI Studio dependencies', () => {
  const engineDir = path.resolve('src/engine');
  const files = fs.readdirSync(engineDir).filter((f) => f.endsWith('.ts'));
  assert.ok(files.length >= 10, 'Engine modules exist');

  const forbidden = [
    /from\s+['"]\.\.\//,
    /from\s+['"](react|three|lucide-react|express|ws|@google\/genai)['"]/,
    /\b(window|document|localStorage|sessionStorage|HTMLAudioElement)\b/,
    /aistudio|GEMINI_API_KEY|googleapis/i,
  ];

  for (const file of files) {
    const src = fs.readFileSync(path.join(engineDir, file), 'utf8');
    for (const pattern of forbidden) {
      assert.equal(
        pattern.test(src),
        false,
        `Engine file ${file} must not match forbidden dependency ${pattern}`
      );
    }
  }
});

test('2. Runtime source, server, and env template have zero AI Studio coupling or secrets', () => {
  const scanFiles = [
    'server.ts',
    'server/roomManager.ts',
    '.env.example',
    'src/App.tsx',
    'src/config/assetPaths.ts',
    'src/utils/soundEngine.ts',
    'src/skins/tokenRegistry.ts',
    'src/hooks/useLudoGame.ts',
  ];
  for (const rel of scanFiles) {
    const content = fs.readFileSync(rel, 'utf8');
    assert.equal(content.includes('GEMINI_API_KEY'), false, `${rel} must not require GEMINI_API_KEY`);
    assert.equal(content.includes('@google/genai'), false, `${rel} must not import @google/genai`);
    assert.equal(content.includes('assets/aistudio'), false, `${rel} must not reference assets/aistudio`);
  }
});

test('3. All referenced token PNG and audio MP3 runtime assets exist on disk', () => {
  let tokenCount = 0;
  for (const skin of TOKEN_SKINS) {
    for (const color of ['red', 'green', 'yellow', 'blue'] as const) {
      const assetPath = skin.variants[color];
      const diskPath = path.resolve('public', assetPath.replace(/^\/+/, ''));
      assert.ok(fs.existsSync(diskPath), `Missing token asset: ${diskPath}`);
      tokenCount++;
    }
  }
  assert.equal(tokenCount, 20, 'All 20 token PNG assets exist');

  const soundSrc = fs.readFileSync('src/utils/soundEngine.ts', 'utf8');
  const mp3Matches = [...soundSrc.matchAll(/'(\/assets\/audio\/[^']+\.mp3)'/g)].map((m) => m[1]);
  assert.ok(mp3Matches.length >= 15, 'Audio manifest entries found');
  for (const relUrl of mp3Matches) {
    const diskPath = path.resolve('public', relUrl.replace(/^\/+/, ''));
    assert.ok(fs.existsSync(diskPath), `Missing audio asset: ${diskPath}`);
  }
});

test('4. Portable endpoint resolver handles root, subpath, CDN, and custom WebSocket URLs', () => {
  configureEngineEndpoints({ assetBaseUrl: null, wsUrl: null });
  assert.equal(
    resolveAssetUrl('/assets/tokens/agaric/agaric_red.png'),
    '/assets/tokens/agaric/agaric_red.png'
  );
  assert.equal(
    resolveAssetUrl('/assets/audio/bell-win.mp3', 'https://cdn.example.com/ludo/'),
    'https://cdn.example.com/ludo/assets/audio/bell-win.mp3'
  );
  assert.equal(
    resolveAssetUrl('assets/audio/bell-win.mp3', '/games/ludo'),
    '/games/ludo/assets/audio/bell-win.mp3'
  );
  assert.equal(
    resolveWebSocketUrl('wss://game-api.example.com/ws'),
    'wss://game-api.example.com/ws'
  );

  // Programmatic override applies cleanly to getTokenAssetPath and resets cleanly
  configureEngineEndpoints({ assetBaseUrl: 'https://static.mysite.com/ludo/' });
  assert.equal(
    getTokenAssetPath('agaric', 'yellow'),
    'https://static.mysite.com/ludo/assets/tokens/agaric/agaric_yellow.png'
  );
  configureEngineEndpoints({ assetBaseUrl: null, wsUrl: null });
  assert.equal(
    getTokenAssetPath('agaric', 'yellow'),
    '/assets/tokens/agaric/agaric_yellow.png'
  );
});

test('5. Headless end-to-end match + JSON serialization round-trip in pure Node.js', () => {
  let state = createInitialGameState({
    mode: 'classic',
    ruleSet: 'arrow',
    playerCount: 4,
    botDifficulty: 'normal',
    seatAssignments: [
      { id: 'r', name: 'Red', avatarId: 'malek', color: 'red', isBot: false, isHost: true, connected: true },
      { id: 'g', name: 'Green', avatarId: 'khaled', color: 'green', isBot: true, isHost: false, connected: true },
      { id: 'y', name: 'Yellow', avatarId: 'lina', color: 'yellow', isBot: true, isHost: false, connected: true },
      { id: 'b', name: 'Blue', avatarId: 'nour', color: 'blue', isBot: true, isHost: false, connected: true },
    ],
  });

  // Exit yard with 6, roll 4, serialize & restore via JSON cleanly
  state = performRollDice(state, 'red', { forcedValue: 6 }).state;
  state = performRollDice(state, 'red', { forcedValue: 4 }).state;
  const serialized = JSON.stringify(state);
  state = JSON.parse(serialized);
  assert.equal(state.availableRolls.filter((r) => r.status === 'available').length, 2);

  // Play using Bot AI cleanly without DOM/React
  const pick = chooseBestMoveFromPool(state, 'hard');
  assert.ok(pick !== null, 'Bot AI returns legal move headlessly');
  const after = performMoveToken(state, 'red', pick.option.tokenId, { rollId: pick.rollId });
  assert.ok(after.ok);
  state = after.state;

  // Verify exact win condition headlessly
  for (let i = 0; i < 3; i++) {
    state.players.red!.tokens[i].steps = STEPS_GOAL;
    state.players.red!.tokens[i].finished = true;
  }
  state.players.red!.tokens[3].steps = STEPS_GOAL - 2;
  state.players.red!.tokens[3].finished = false;
  state.currentTurn = 'red';
  state.currentTurnIndex = state.turnOrder.indexOf('red');
  state.phase = 'AWAITING_ROLL';
  state.availableRolls = [];

  // Ensure no unused token blocks victory flow
  assert.equal(state.players.red!.tokens.filter((t) => t.steps === STEPS_IN_YARD).length, 0);
  const rollWin = performRollDice(state, 'red', { forcedValue: 2 });
  assert.ok(rollWin.ok);
  const moveWin = performMoveToken(rollWin.state, 'red', 3, {
    rollId: rollWin.state.availableRolls[0].id,
  });
  assert.ok(moveWin.ok);
  assert.equal(moveWin.state.phase, 'GAME_OVER');
  assert.equal(moveWin.state.winnerColor, 'red');
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
