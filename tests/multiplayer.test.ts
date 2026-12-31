import assert from 'node:assert/strict';
import type { WebSocket } from 'ws';
import { RoomManager } from '../server/roomManager.ts';
import type { WSServerMessage } from '../src/engine/types.ts';

class MockSocket {
  public readyState = 1;
  public messages: WSServerMessage[] = [];
  public send(data: string) {
    this.messages.push(JSON.parse(data) as WSServerMessage);
  }
  public close() {
    this.readyState = 3;
  }
  public lastMessage(): WSServerMessage | undefined {
    return this.messages[this.messages.length - 1];
  }
  public asWS(): WebSocket {
    return this as unknown as WebSocket;
  }
}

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

console.log('\n=== MULTIPLAYER ROOM MANAGER TEST SUITE ===\n');

test('Create room assigns host as Red atomically', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const id1 = mgr.createRoom(s1.asWS(), {
    playerName: 'Malek',
    avatarId: 'malek',
    mode: 'teams',
    playerCount: 4,
  });
  assert.equal(id1.color, 'red');
  const msg = s1.lastMessage();
  assert.equal(msg?.type, 'room_joined');
  if (msg?.type === 'room_joined') {
    assert.equal(msg.yourColor, 'red');
    assert.equal(msg.room.hostPlayerId, id1.playerId);
    assert.equal(msg.room.inviteCode.length, 6);
  }
});

test('Atomic join reserves Red -> Yellow -> Green -> Blue with no duplicates and blocks 5th', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const s2 = new MockSocket();
  const s3 = new MockSocket();
  const s4 = new MockSocket();
  const s5 = new MockSocket();

  const id1 = mgr.createRoom(s1.asWS(), { playerName: 'Malek', avatarId: 'malek', mode: 'teams', playerCount: 4 });
  const joinedMsg = s1.lastMessage()!;
  assert.equal(joinedMsg.type, 'room_joined');
  const code = joinedMsg.type === 'room_joined' ? joinedMsg.room.inviteCode : '';

  const id2 = mgr.joinRoom(s2.asWS(), { inviteCode: code, playerName: 'Lina', avatarId: 'lina' });
  const id3 = mgr.joinRoom(s3.asWS(), { inviteCode: code, playerName: 'Khaled', avatarId: 'khaled' });
  const id4 = mgr.joinRoom(s4.asWS(), { inviteCode: code, playerName: 'Nour', avatarId: 'nour' });
  const id5 = mgr.joinRoom(s5.asWS(), { inviteCode: code, playerName: 'Extra', avatarId: 'malek' });

  assert.equal(id1.color, 'red');
  assert.equal(id2?.color, 'yellow');
  assert.equal(id3?.color, 'green');
  assert.equal(id4?.color, 'blue');
  assert.equal(id5, null);
  assert.equal(s5.lastMessage()?.type, 'error');
});

test('Non-host cannot modify room settings or start game', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const s2 = new MockSocket();

  mgr.createRoom(s1.asWS(), { playerName: 'Malek', avatarId: 'malek', mode: 'teams', playerCount: 4 });
  const code = (s1.lastMessage() as Extract<WSServerMessage, { type: 'room_joined' }>).room.inviteCode;
  const id2 = mgr.joinRoom(s2.asWS(), { inviteCode: code, playerName: 'Lina', avatarId: 'lina' })!;

  mgr.updateRoomSettings(id2, 'classic', 2);
  assert.equal(s2.lastMessage()?.type, 'error');
  mgr.startRoomGame(id2, true);
  assert.equal(s2.lastMessage()?.type, 'error');
});

test('Lobby leave releases seat so a new player claims that exact color', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const s2 = new MockSocket();
  const s3 = new MockSocket();

  mgr.createRoom(s1.asWS(), { playerName: 'Malek', avatarId: 'malek', mode: 'classic', playerCount: 2 });
  const code = (s1.lastMessage() as Extract<WSServerMessage, { type: 'room_joined' }>).room.inviteCode;
  const id2 = mgr.joinRoom(s2.asWS(), { inviteCode: code, playerName: 'Lina', avatarId: 'lina' })!;
  assert.equal(id2.color, 'yellow');

  mgr.leaveRoom(id2);
  const id3 = mgr.joinRoom(s3.asWS(), { inviteCode: code, playerName: 'Reem', avatarId: 'nour' })!;
  assert.equal(id3.color, 'yellow');
});

test('Mid-match disconnect & reconnect restores exact seat, color, and game state', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const s2 = new MockSocket();
  const s2Re = new MockSocket();

  const id1 = mgr.createRoom(s1.asWS(), { playerName: 'Malek', avatarId: 'malek', mode: 'classic', playerCount: 2 });
  const code = (s1.lastMessage() as Extract<WSServerMessage, { type: 'room_joined' }>).room.inviteCode;
  const id2 = mgr.joinRoom(s2.asWS(), { inviteCode: code, playerName: 'Lina', avatarId: 'lina' })!;

  mgr.startRoomGame(id1, false);
  const startMsg = s1.lastMessage()!;
  assert.equal(startMsg.type, 'game_state_sync');

  // Red rolls server-authoritatively
  mgr.handleGameAction(id1, { type: 'roll', actionId: 'r1', expectedVersion: 1 });
  const afterRoll = s1.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  assert.equal(afterRoll.state.version, 2);

  // Yellow disconnects mid-match
  mgr.handleSocketDisconnect(s2.asWS(), id2);
  const afterDC = s1.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  assert.equal(afterDC.state.players.yellow?.connected, false);

  // Yellow reconnects with secret clientToken -> exact same color & live state!
  const restored = mgr.reconnectRoom(s2Re.asWS(), {
    roomId: id2.roomId,
    clientToken: id2.clientToken,
  });
  assert.equal(restored?.color, 'yellow');
  assert.equal(restored?.playerId, id2.playerId);
  const reMsg = s2Re.messages.find((m) => m.type === 'room_joined');
  assert.equal(reMsg?.type, 'room_joined');
  if (reMsg?.type === 'room_joined') {
    assert.equal(reMsg.yourColor, 'yellow');
    assert.ok(reMsg.room.gameState);
    assert.equal(reMsg.room.gameState.players.yellow?.connected, true);
  }
});

test('Out-of-turn and stale-version actions are rejected cleanly', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const s2 = new MockSocket();

  const id1 = mgr.createRoom(s1.asWS(), { playerName: 'Malek', avatarId: 'malek', mode: 'classic', playerCount: 2 });
  const code = (s1.lastMessage() as Extract<WSServerMessage, { type: 'room_joined' }>).room.inviteCode;
  const id2 = mgr.joinRoom(s2.asWS(), { inviteCode: code, playerName: 'Lina', avatarId: 'lina' })!;
  mgr.startRoomGame(id1, false);

  // Yellow tries to roll on Red's turn
  mgr.handleGameAction(id2, { type: 'roll', actionId: 'bad-turn', expectedVersion: 1 });
  assert.ok(s2.messages.some((m) => m.type === 'error' && m.code === 'ACTION_REJECTED'));

  // Red sends stale expectedVersion
  mgr.handleGameAction(id1, { type: 'roll', actionId: 'bad-ver', expectedVersion: 99 });
  assert.ok(s1.messages.some((m) => m.type === 'error' && m.code === 'ACTION_REJECTED'));
});

test('Room turnDurationSec is clamped server-side and exact turnEndsAt + serverTime survive reconnect', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const s2 = new MockSocket();
  const s1Re = new MockSocket();

  const id1 = mgr.createRoom(s1.asWS(), {
    playerName: 'Malek',
    avatarId: 'malek',
    mode: 'classic',
    playerCount: 2,
    turnDurationSec: 5, // Below minimum -> clamped to 10s
  });
  const joinMsg = s1.lastMessage() as Extract<WSServerMessage, { type: 'room_joined' }>;
  assert.equal(joinMsg.room.turnDurationSec, 10);
  assert.ok(typeof joinMsg.serverTime === 'number');

  mgr.updateRoomSettings(id1, 'classic', 2, 30);
  const code = joinMsg.room.inviteCode;
  mgr.joinRoom(s2.asWS(), { inviteCode: code, playerName: 'Lina', avatarId: 'lina' });
  mgr.startRoomGame(id1, false);
  const startSync = s1.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  assert.equal(startSync.state.turnDurationMs, 30000);
  const origTurnEndsAt = startSync.state.turnEndsAt;

  mgr.handleSocketDisconnect(s1.asWS(), id1);
  mgr.reconnectRoom(s1Re.asWS(), { roomId: id1.roomId, clientToken: id1.clientToken });
  const reJoined = s1Re.messages.find((m) => m.type === 'room_joined') as Extract<
    WSServerMessage,
    { type: 'room_joined' }
  >;
  assert.equal(reJoined.room.gameState?.turnEndsAt, origTurnEndsAt);
  assert.ok(typeof reJoined.serverTime === 'number');
});

test('Real player skins persist through updates and reconnect while bots stay default', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const s1Re = new MockSocket();

  const id1 = mgr.createRoom(s1.asWS(), {
    playerName: 'Malek',
    avatarId: 'malek',
    mode: 'classic',
    playerCount: 2,
    diceSkinId: 'caravan',
    tokenSkinId: 'goldbar',
  });

  // Start match filling empty seat with a Bot
  mgr.startRoomGame(id1, true);
  let sync = s1.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  assert.equal(sync.state.players.red?.diceSkinId, 'caravan');
  assert.equal(sync.state.players.red?.tokenSkinId, 'goldbar');
  assert.equal(sync.state.players.yellow?.isBot, true);
  assert.equal(sync.state.players.yellow?.diceSkinId, 'classic');
  assert.equal(sync.state.players.yellow?.tokenSkinId, 'agaric');

  // Update skins live (and verify unknown/legacy/clover token safely falls back to agaric)
  mgr.updateSkins(id1, 'royal-gold', 'crown');
  sync = s1.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  assert.equal(sync.state.players.red?.diceSkinId, 'royal-gold');
  assert.equal(sync.state.players.red?.tokenSkinId, 'agaric');

  // Switch to 'scarekro' token skin
  mgr.updateSkins(id1, 'caravan', 'scarekro');
  sync = s1.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  assert.equal(sync.state.players.red?.diceSkinId, 'caravan');
  assert.equal(sync.state.players.red?.tokenSkinId, 'scarekro');
  assert.equal(sync.state.players.yellow?.tokenSkinId, 'agaric');

  // Disconnect & reconnect preserves custom skins
  mgr.handleSocketDisconnect(s1.asWS(), id1);
  mgr.reconnectRoom(s1Re.asWS(), { roomId: id1.roomId, clientToken: id1.clientToken });
  const reJoined = s1Re.messages.find((m) => m.type === 'room_joined') as Extract<
    WSServerMessage,
    { type: 'room_joined' }
  >;
  assert.equal(reJoined.room.gameState?.players.red?.diceSkinId, 'caravan');
  assert.equal(reJoined.room.gameState?.players.red?.tokenSkinId, 'scarekro');
});

test('Invalid or unknown rollId on move action is rejected server-side', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const s2 = new MockSocket();

  const id1 = mgr.createRoom(s1.asWS(), { playerName: 'Malek', avatarId: 'malek', mode: 'classic', playerCount: 2 });
  const code = (s1.lastMessage() as Extract<WSServerMessage, { type: 'room_joined' }>).room.inviteCode;
  mgr.joinRoom(s2.asWS(), { inviteCode: code, playerName: 'Lina', avatarId: 'lina' });
  mgr.startRoomGame(id1, false);

  let afterRoll = s1.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  // Roll up to 3 times if needed to hit AWAITING_MOVE or reach a legal move turn
  for (let i = 0; i < 6; i++) {
    const currActor = afterRoll.state.currentTurn === 'red' ? id1 : null;
    if (!currActor) break;
    mgr.handleGameAction(currActor, {
      type: 'roll',
      actionId: `r-ok-${i}`,
      expectedVersion: afterRoll.state.version,
    });
    afterRoll = s1.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
    if (afterRoll.state.phase === 'AWAITING_MOVE') break;
    if (afterRoll.state.phase === 'THREE_SIXES_LOST') {
      mgr.handleGameAction(id1, {
        type: 'ack_triple_six',
        actionId: `ack-${i}`,
        expectedVersion: afterRoll.state.version,
      });
      break;
    }
  }

  mgr.handleGameAction(id1, {
    type: 'move',
    tokenId: 0,
    rollId: 'fake-nonexistent-roll-id',
    actionId: 'm-bad',
    expectedVersion: afterRoll.state.version,
  });
  assert.ok(s1.messages.some((m) => m.type === 'error' && m.code === 'ACTION_REJECTED'));
});

test('Arrow Mode room propagates ruleSet and duplicate roll actionId is ignored safely', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const s2 = new MockSocket();

  const id1 = mgr.createRoom(s1.asWS(), {
    playerName: 'Malek',
    avatarId: 'malek',
    mode: 'classic',
    ruleSet: 'arrow',
    playerCount: 2,
  });
  const joinMsg = s1.lastMessage() as Extract<WSServerMessage, { type: 'room_joined' }>;
  assert.equal(joinMsg.room.ruleSet, 'arrow');

  mgr.joinRoom(s2.asWS(), {
    inviteCode: joinMsg.room.inviteCode,
    playerName: 'Lina',
    avatarId: 'lina',
  });
  const p2Join = s2.lastMessage() as Extract<WSServerMessage, { type: 'room_joined' }>;
  assert.equal(p2Join.room.ruleSet, 'arrow');

  // Host can toggle settings back and forth in lobby before starting
  mgr.updateRoomSettings(id1, 'classic', 2, undefined, 'classic');
  let upd = s2.lastMessage() as Extract<WSServerMessage, { type: 'room_updated' }>;
  assert.equal(upd.room.ruleSet, 'classic');

  mgr.updateRoomSettings(id1, 'classic', 2, undefined, 'arrow');
  upd = s2.lastMessage() as Extract<WSServerMessage, { type: 'room_updated' }>;
  assert.equal(upd.room.ruleSet, 'arrow');

  mgr.startRoomGame(id1, false);
  const startSync = s1.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  assert.equal(startSync.state.ruleSet, 'arrow');
  assert.equal(startSync.room.ruleSet, 'arrow');
  assert.equal(startSync.state.accumulatedTotal, 0);

  // Duplicate roll actionId broadcasts only once
  const msgCountBefore = s2.messages.length;
  mgr.handleGameAction(id1, { type: 'roll', actionId: 'dup-roll-1', expectedVersion: 1 });
  const msgCountAfterFirst = s2.messages.length;
  assert.equal(msgCountAfterFirst, msgCountBefore + 1);
  mgr.handleGameAction(id1, { type: 'roll', actionId: 'dup-roll-1', expectedVersion: 1 });
  assert.equal(s2.messages.length, msgCountAfterFirst);

  // Rematch preserves Arrow ruleSet and clean initial accumulated state
  mgr.rematchRoom(id1);
  const rematchSync = s2.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  assert.equal(rematchSync.state.ruleSet, 'arrow');
  assert.equal(rematchSync.state.accumulatedTotal, 0);
});

test('Independent dice results sync across clients with unique IDs and status=available', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const s2 = new MockSocket();

  const id1 = mgr.createRoom(s1.asWS(), {
    playerName: 'Malek',
    avatarId: 'malek',
    mode: 'classic',
    playerCount: 2,
  });
  const code = (s1.lastMessage() as Extract<WSServerMessage, { type: 'room_joined' }>).room.inviteCode;
  mgr.joinRoom(s2.asWS(), { inviteCode: code, playerName: 'Lina', avatarId: 'lina' });
  mgr.startRoomGame(id1, false);

  mgr.handleGameAction(id1, { type: 'roll', actionId: 'ind-r1', expectedVersion: 1 });
  const sync1 = s1.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  const sync2 = s2.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  assert.equal(sync1.state.version, sync2.state.version);
  assert.equal(sync1.state.accumulatedTotal, 0);
  if (sync1.state.phase === 'AWAITING_MOVE' || sync1.state.phase === 'AWAITING_ROLL') {
    if (sync1.state.currentTurn === 'red') {
      assert.ok(sync1.state.availableRolls.length >= 1);
      assert.equal(sync1.state.availableRolls[0].status, 'available');
    }
  }
});

test('RoomManager.setAutoPlay syncs across clients and blocks manual actions while ON', () => {
  const mgr = new RoomManager();
  const s1 = new MockSocket();
  const s2 = new MockSocket();

  const id1 = mgr.createRoom(s1.asWS(), {
    playerName: 'Malek',
    avatarId: 'malek',
    mode: 'classic',
    playerCount: 2,
  });
  const code = (s1.lastMessage() as Extract<WSServerMessage, { type: 'room_joined' }>).room.inviteCode;
  mgr.joinRoom(s2.asWS(), { inviteCode: code, playerName: 'Lina', avatarId: 'lina' });
  mgr.startRoomGame(id1, false);

  // Turn AUTO PLAY ON for Red
  mgr.setAutoPlay(id1, true);
  const on1 = s1.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  const on2 = s2.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  assert.equal(on1.state.players.red?.autoPlay, true);
  assert.equal(on2.state.players.red?.autoPlay, true);

  // Manual roll while AUTO PLAY is ON must be rejected with AUTO_PLAY_ACTIVE
  mgr.handleGameAction(id1, {
    type: 'roll',
    actionId: 'manual-blocked',
    expectedVersion: on1.state.version,
  });
  assert.ok(s1.messages.some((m) => m.type === 'error' && m.code === 'AUTO_PLAY_ACTIVE'));

  // Disconnect & reconnect preserves autoPlay === true
  const s1Re = new MockSocket();
  mgr.handleSocketDisconnect(s1.asWS(), id1);
  mgr.reconnectRoom(s1Re.asWS(), { roomId: id1.roomId, clientToken: id1.clientToken });
  const reJoined = s1Re.messages.find((m) => m.type === 'room_joined') as Extract<
    WSServerMessage,
    { type: 'room_joined' }
  >;
  assert.equal(reJoined.room.gameState?.players.red?.autoPlay, true);

  // Turn AUTO PLAY OFF -> broadcasts immediately to both clients and restores manual control
  mgr.setAutoPlay(id1, false);
  const off1 = s1Re.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  const off2 = s2.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
  assert.equal(off1.state.players.red?.autoPlay, false);
  assert.equal(off2.state.players.red?.autoPlay, false);

  if (off1.state.currentTurn === 'red' && off1.state.phase === 'AWAITING_ROLL') {
    mgr.handleGameAction(id1, {
      type: 'roll',
      actionId: 'manual-allowed',
      expectedVersion: off1.state.version,
    });
    const afterManual = s1Re.lastMessage() as Extract<WSServerMessage, { type: 'game_state_sync' }>;
    assert.ok(afterManual.state.version > off1.state.version);
  }
});

console.log(`\nResults: ${passed} passed, ${failed} failed\n`);
process.exit(failed > 0 ? 1 : 0);
