import assert from 'node:assert/strict';
import fs from 'node:fs';
import { STEPS_GOAL, type GameState, type PlayerColor } from '../src/engine/index.ts';
import {
  createFirebaseRealtimeAdapter,
  stripUndefinedForRTDB,
  type FirebaseAuthLike,
  type FirebaseDataSnapshotLike,
  type FirebaseDatabaseLike,
  type FirebaseDatabaseRefLike,
  type FirebaseRealtimePrimitives,
  type LudoLobbySchemaMapper,
  type SyncRoomSnapshot,
} from '../src/sync/index.ts';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  FAIL  ${name}`);
    console.error(err);
  }
}

/**
 * Pure in-memory contract mock implementing Firebase RTDB modular primitives
 * strictly for isolated adapter unit testing (NOT real Firebase!).
 */
function createMockRTDB() {
  const store = new Map<string, unknown>();
  const listeners = new Map<string, Set<(snap: FirebaseDataSnapshotLike) => void>>();
  const disconnectHandlers: Array<{ path: string; value: unknown }> = [];

  const clone = <T,>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

  function makeSnap<T = unknown>(val: T | undefined): FirebaseDataSnapshotLike<T> {
    const exists = val !== undefined && val !== null;
    return {
      exists: () => exists,
      val: () => (exists ? clone(val as T) : null),
    };
  }

  function notify(changedPath: string) {
    for (const [subPath, cbs] of listeners.entries()) {
      if (
        changedPath === subPath ||
        changedPath.startsWith(`${subPath}/`) ||
        subPath.startsWith(`${changedPath}/`)
      ) {
        const snap = makeSnap(readPath(subPath));
        for (const cb of cbs) cb(snap);
      }
    }
  }

  function readPath(path: string): unknown {
    return store.get(path);
  }

  function writePath(path: string, value: unknown) {
    if (value === undefined || value === null) {
      store.delete(path);
    } else {
      assertNoUndefined(value, path);
      store.set(path, clone(value));
    }
    notify(path);
  }

  function assertNoUndefined(obj: unknown, ctx: string) {
    if (obj === undefined) {
      throw new Error(`RTDB mock rejected undefined at ${ctx}`);
    }
    if (obj && typeof obj === 'object') {
      if (Array.isArray(obj)) {
        obj.forEach((item, i) => assertNoUndefined(item, `${ctx}[${i}]`));
      } else {
        for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
          assertNoUndefined(v, `${ctx}.${k}`);
        }
      }
    }
  }

  const db: FirebaseDatabaseLike = { __mock: true };
  const rtdb: FirebaseRealtimePrimitives = {
    ref(_db, path = '') {
      return { path } as FirebaseDatabaseRefLike;
    },
    async get(r) {
      const p = (r as { path: string }).path;
      return makeSnap(readPath(p));
    },
    async set(r, value) {
      const p = (r as { path: string }).path;
      writePath(p, value);
    },
    async update(r, values) {
      const base = (r as { path: string }).path;
      for (const [k, v] of Object.entries(values)) {
        writePath(base ? `${base}/${k}` : k, v);
      }
    },
    onValue(r, cb) {
      const p = (r as { path: string }).path;
      let set = listeners.get(p);
      if (!set) {
        set = new Set();
        listeners.set(p, set);
      }
      set.add(cb);
      cb(makeSnap(readPath(p)));
      return () => {
        set?.delete(cb);
      };
    },
    async runTransaction<T = unknown>(
      r: FirebaseDatabaseRefLike,
      updater: (current: T | null) => T | undefined
    ) {
      const p = (r as { path: string }).path;
      const current = readPath(p);
      const next = updater(current === undefined ? null : (clone(current) as T));
      if (next === undefined) {
        return { committed: false, snapshot: makeSnap(current as T | undefined) };
      }
      writePath(p, next);
      return { committed: true, snapshot: makeSnap(next) };
    },
    onDisconnect(r) {
      const p = (r as { path: string }).path;
      return {
        async set(value: unknown) {
          disconnectHandlers.push({ path: p, value });
        },
        async update() {},
        async cancel() {},
      };
    },
  };

  return {
    db,
    rtdb,
    store,
    disconnectHandlers,
    seed: (path: string, val: unknown) => writePath(path, val),
    simulateDisconnect: (path: string) => {
      const entry = [...disconnectHandlers].reverse().find((d) => d.path === path);
      if (entry) writePath(path, entry.value);
    },
  };
}

/**
 * Intentionally unusual custom host schema (arbitrary paths & renamed fields)
 * proving the adapter makes ZERO assumptions about the external website's DB layout.
 */
interface CustomHostRoom {
  metaPotCoins: number;
  chatChannelId: string;
  titleMode: 'classic' | 'teams';
  boardRules: 'classic' | 'arrow';
  maxSeats: 2 | 4;
  turnSecs: number;
  stage: 'lobby' | 'playing' | 'finished';
  ownerUid: string;
  members: Array<{
    idx: number;
    hue: PlayerColor;
    squad: 1 | 2;
    uid: string | null;
    label: string | null;
    pic: string | null;
    owner: boolean;
    ai: boolean;
    isReady: boolean;
    online: boolean;
    diceStyle?: string;
    tokenStyle?: string;
  }>;
  rev: number;
  modifiedMs: number;
}

const customSchema: LudoLobbySchemaMapper<CustomHostRoom, { payload: GameState }, { txt: string; by: PlayerColor; uid: string; name: string; at: number }> = {
  getRoomPath: (id) => `customSite/activeTables/${id}`,
  getGameStatePath: (id) => `customSite/matchStates/${id}`,
  getPlayerConnectedPath: (id, uid) => `customSite/presence/${id}/${uid}`,
  getEmojiPath: (id) => `customSite/reactions/${id}`,
  decodeRoom(raw, roomId) {
    if (!raw) return null;
    return {
      roomId,
      mode: raw.titleMode,
      ruleSet: raw.boardRules,
      playerCount: raw.maxSeats,
      turnDurationSec: raw.turnSecs,
      status: raw.stage,
      hostPlayerId: raw.ownerUid,
      seats: (raw.members ?? []).map((m) => ({
        seatIndex: m.idx,
        color: m.hue,
        team: m.squad,
        playerId: m.uid,
        name: m.label,
        avatarId: m.pic,
        isHost: m.owner,
        isBot: m.ai,
        ready: m.isReady,
        connected: m.online,
        diceSkinId: m.diceStyle,
        tokenSkinId: m.tokenStyle,
      })),
      gameState: null,
      version: raw.rev,
      updatedAt: raw.modifiedMs,
    };
  },
  encodeRoom(next, prev) {
    return {
      metaPotCoins: prev?.metaPotCoins ?? 500,
      chatChannelId: prev?.chatChannelId ?? 'ch-default',
      titleMode: next.mode,
      boardRules: next.ruleSet,
      maxSeats: next.playerCount,
      turnSecs: next.turnDurationSec,
      stage: next.status,
      ownerUid: next.hostPlayerId,
      members: next.seats.map((s) => ({
        idx: s.seatIndex,
        hue: s.color,
        squad: s.team,
        uid: s.playerId,
        label: s.name,
        pic: s.avatarId,
        owner: s.isHost,
        ai: s.isBot,
        isReady: s.ready,
        online: s.connected,
        ...(s.diceSkinId ? { diceStyle: s.diceSkinId } : {}),
        ...(s.tokenSkinId ? { tokenStyle: s.tokenSkinId } : {}),
      })),
      rev: next.version,
      modifiedMs: next.updatedAt,
    };
  },
  decodeGameState: (raw) => (raw ? raw.payload : null),
  encodeGameState: (next) => ({ payload: next }),
  decodeEmoji: (raw) =>
    raw
      ? { fromColor: raw.by, fromPlayerId: raw.uid, fromName: raw.name, emoji: raw.txt, timestamp: raw.at }
      : null,
  encodeEmoji: (evt) => ({
    txt: evt.emoji,
    by: evt.fromColor,
    uid: evt.fromPlayerId,
    name: evt.fromName,
    at: evt.timestamp,
  }),
};

function makeSeedRoom(overrides: Partial<CustomHostRoom> = {}): CustomHostRoom {
  return {
    metaPotCoins: 2500,
    chatChannelId: 'vip-room-9',
    titleMode: 'classic',
    boardRules: 'classic',
    maxSeats: 4,
    turnSecs: 20,
    stage: 'lobby',
    ownerUid: 'uid-host',
    members: [],
    rev: 1,
    modifiedMs: 1000,
    ...overrides,
  };
}

console.log('=== FIREBASE RTDB ADAPTER CONTRACT TEST SUITE (IN-MEMORY MOCK) ===');

await test('1. Adapter layer contains ZERO hardcoded RTDB paths, field assumptions, or Firebase SDK import', () => {
  const files = ['src/sync/types.ts', 'src/sync/firebaseTypes.ts', 'src/sync/firebaseRealtimeAdapter.ts'];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    assert.equal(src.includes("from 'firebase"), false, `${f} must not hard-import firebase package`);
    assert.equal(src.includes('firebaseio.com'), false);
    assert.equal(src.includes('rooms/'), false, `${f} must not assume rooms/ path`);
    assert.equal(src.includes('lobbies/'), false, `${f} must not assume lobbies/ path`);
  }
});

await test('2. Two players join custom host lobby, sync Ready flags, preserve extra fields, and start match', async () => {
  const mock = createMockRTDB();
  mock.seed('customSite/activeTables/tbl-1', makeSeedRoom());

  const hostAuth: FirebaseAuthLike = { currentUser: { uid: 'uid-host' } };
  const guestAuth: FirebaseAuthLike = { currentUser: { uid: 'uid-guest' } };

  const hostAdapter = createFirebaseRealtimeAdapter({ db: mock.db, auth: hostAuth, rtdb: mock.rtdb, schema: customSchema });
  const guestAdapter = createFirebaseRealtimeAdapter({ db: mock.db, auth: guestAuth, rtdb: mock.rtdb, schema: customSchema });

  const guestSeenRooms: Array<SyncRoomSnapshot | null> = [];
  const unsubGuest = guestAdapter.subscribeRoom('tbl-1', {
    onRoom: (r) => guestSeenRooms.push(r),
  });

  const j1 = await hostAdapter.joinSeat('tbl-1', { name: 'Host', avatarId: 'malek' });
  assert.ok(j1.ok);
  assert.equal(j1.data?.seats[0].color, 'red');

  const j2 = await guestAdapter.joinSeat('tbl-1', { name: 'Guest', avatarId: 'lina' });
  assert.ok(j2.ok);
  assert.equal(j2.data?.seats[1].color, 'yellow');

  // Cannot start with requireAllHumansReady before Ready flags are true
  const premature = await hostAdapter.startMatch('tbl-1', { requireAllHumansReady: true, allowPartialWithBots: true });
  assert.equal(premature.ok, false);
  assert.equal(premature.code, 'INVALID_STATE');

  // Non-host cannot start
  await hostAdapter.setReady('tbl-1', true);
  await guestAdapter.setReady('tbl-1', true);
  const nonHostStart = await guestAdapter.startMatch('tbl-1', { requireAllHumansReady: true });
  assert.equal(nonHostStart.ok, false);
  assert.equal(nonHostStart.code, 'NOT_HOST');

  // Host starts cleanly and preserves host-specific extra fields (metaPotCoins, chatChannelId)
  const started = await hostAdapter.startMatch('tbl-1', { requireAllHumansReady: true, allowPartialWithBots: true });
  assert.ok(started.ok);
  assert.equal(started.data?.status, 'playing');

  const rawSaved = mock.store.get('customSite/activeTables/tbl-1') as CustomHostRoom;
  assert.equal(rawSaved.metaPotCoins, 2500);
  assert.equal(rawSaved.chatChannelId, 'vip-room-9');
  assert.ok(guestSeenRooms.some((r) => r?.status === 'playing'), 'Guest receives live match start sync');

  unsubGuest();
});

await test('3. Real-time roll/move sync, duplicate actionId guard, stale version conflict, and turn authority', async () => {
  const mock = createMockRTDB();
  mock.seed('customSite/activeTables/tbl-2', makeSeedRoom({ maxSeats: 2 }));

  const hostAdapter = createFirebaseRealtimeAdapter({ db: mock.db, auth: { currentUser: { uid: 'uid-host' } }, rtdb: mock.rtdb, schema: customSchema });
  const guestAdapter = createFirebaseRealtimeAdapter({ db: mock.db, auth: { currentUser: { uid: 'uid-guest' } }, rtdb: mock.rtdb, schema: customSchema });

  await hostAdapter.joinSeat('tbl-2', { name: 'Red', avatarId: 'malek' });
  await guestAdapter.joinSeat('tbl-2', { name: 'Yellow', avatarId: 'lina' });
  await hostAdapter.startMatch('tbl-2');

  let guestLatest: GameState | null = null;
  const getGuest = (): GameState => {
    assert.ok(guestLatest !== null, 'Guest should hold live synced GameState');
    return guestLatest;
  };
  const unsub = guestAdapter.subscribeRoom('tbl-2', {
    onGameState: (s) => {
      guestLatest = s;
    },
  });
  getGuest();

  // Guest cannot roll during Red's turn
  const outOfTurn = await guestAdapter.rollDice('tbl-2', { actionId: 'bad-roll', expectedVersion: getGuest().version });
  assert.equal(outOfTurn.ok, false);
  assert.equal(outOfTurn.code, 'OUT_OF_TURN');

  // Host rolls 6 -> 4 independently
  const r6 = await hostAdapter.rollDice('tbl-2', { actionId: 'roll-1', expectedVersion: getGuest().version, forcedValue: 6 });
  assert.ok(r6.ok);
  assert.equal(getGuest().availableRolls.filter((r) => r.status === 'available').length, 1);

  // Duplicate actionId is idempotent and does NOT double-roll
  const dup = await hostAdapter.rollDice('tbl-2', { actionId: 'roll-1', expectedVersion: r6.version! - 1, forcedValue: 6 });
  assert.ok(dup.ok);
  assert.equal(dup.duplicate, true);
  assert.equal(getGuest().availableRolls.filter((r) => r.status === 'available').length, 1);

  // Stale expectedVersion conflict rejected cleanly
  const stale = await hostAdapter.rollDice('tbl-2', { actionId: 'roll-stale', expectedVersion: 0, forcedValue: 4 });
  assert.equal(stale.ok, false);
  assert.equal(stale.code, 'VERSION_CONFLICT');

  // Roll 4 -> guest immediately sees [6, 4]
  const r4 = await hostAdapter.rollDice('tbl-2', { actionId: 'roll-2', expectedVersion: getGuest().version, forcedValue: 4 });
  assert.ok(r4.ok);
  assert.deepEqual(
    getGuest().availableRolls.filter((r) => r.owner === 'red' && r.status === 'available').map((r) => r.value),
    [6, 4]
  );

  // Host exits yard using 6 -> guest immediately sees token at step 0 and only [4] left
  const roll6Id = getGuest().availableRolls.find((r) => r.value === 6)!.id;
  const mv = await hostAdapter.moveToken('tbl-2', {
    tokenId: 0,
    rollId: roll6Id,
    actionId: 'move-1',
    expectedVersion: getGuest().version,
  });
  assert.ok(mv.ok);
  assert.equal(getGuest().players.red?.tokens[0].steps, 0);
  assert.deepEqual(
    getGuest().availableRolls.filter((r) => r.owner === 'red' && r.status === 'available').map((r) => r.value),
    [4]
  );

  unsub();
});

await test('4. AUTO PLAY sync, disconnect/onDisconnect & reconnect restore state, and GAME_OVER sync', async () => {
  const mock = createMockRTDB();
  mock.seed('customSite/activeTables/tbl-3', makeSeedRoom({ maxSeats: 2 }));

  const hostAdapter = createFirebaseRealtimeAdapter({ db: mock.db, auth: { currentUser: { uid: 'uid-host' } }, rtdb: mock.rtdb, schema: customSchema });
  const guestAdapter = createFirebaseRealtimeAdapter({ db: mock.db, auth: { currentUser: { uid: 'uid-guest' } }, rtdb: mock.rtdb, schema: customSchema });

  await hostAdapter.joinSeat('tbl-3', { name: 'Red', avatarId: 'malek' });
  await guestAdapter.joinSeat('tbl-3', { name: 'Yellow', avatarId: 'lina' });
  await hostAdapter.startMatch('tbl-3');

  // Toggle AUTO PLAY on and verify synced
  const autoOn = await guestAdapter.setAutoPlay('tbl-3', true);
  assert.ok(autoOn.ok);
  assert.equal(autoOn.data?.players.yellow?.autoPlay, true);

  // Simulate presence disconnect on guest and verify onDisconnect registered on custom path
  mock.simulateDisconnect('customSite/presence/tbl-3/uid-guest');
  assert.equal(mock.store.get('customSite/presence/tbl-3/uid-guest'), false);

  // Leave during match preserves seat & marks disconnected
  const left = await guestAdapter.leaveRoom('tbl-3');
  assert.ok(left.ok);
  assert.equal(left.data?.seats.find((s) => s.color === 'yellow')?.connected, false);

  // Reconnect restores exact seat, color, and AUTO PLAY flag
  const restored = await guestAdapter.reconnectRoom('tbl-3');
  assert.ok(restored.ok);
  assert.equal(restored.data?.seats.find((s) => s.color === 'yellow')?.connected, true);
  assert.equal(restored.data?.gameState?.players.yellow?.autoPlay, true);

  // Reach GAME_OVER via exact final move and confirm room status updates to 'finished'
  const rawMatch = mock.store.get('customSite/matchStates/tbl-3') as { payload: GameState };
  for (let i = 0; i < 3; i++) {
    rawMatch.payload.players.red!.tokens[i].steps = STEPS_GOAL;
    rawMatch.payload.players.red!.tokens[i].finished = true;
  }
  rawMatch.payload.players.red!.tokens[3].steps = STEPS_GOAL - 2;
  rawMatch.payload.players.red!.tokens[3].finished = false;
  mock.seed('customSite/matchStates/tbl-3', rawMatch);

  const rolled = await hostAdapter.rollDice('tbl-3', { actionId: 'win-roll', expectedVersion: rawMatch.payload.version, forcedValue: 2 });
  assert.ok(rolled.ok);
  const winMove = await hostAdapter.moveToken('tbl-3', {
    tokenId: 3,
    rollId: rolled.data!.availableRolls[0].id,
    actionId: 'win-move',
    expectedVersion: rolled.version!,
  });
  assert.ok(winMove.ok);
  assert.equal(winMove.data?.phase, 'GAME_OVER');
  assert.equal(winMove.data?.winnerColor, 'red');
  const finalRoom = await hostAdapter.getRoom('tbl-3');
  assert.equal(finalRoom?.status, 'finished');
});

await test('5. Unauthenticated rejection, external authority mode, and undefined stripping for RTDB', async () => {
  const mock = createMockRTDB();
  mock.seed('customSite/activeTables/tbl-4', makeSeedRoom());

  const unauthAdapter = createFirebaseRealtimeAdapter({
    db: mock.db,
    auth: { currentUser: null },
    rtdb: mock.rtdb,
    schema: customSchema,
  });
  const unauthJoin = await unauthAdapter.joinSeat('tbl-4', { name: 'Anon', avatarId: 'malek' });
  assert.equal(unauthJoin.ok, false);
  assert.equal(unauthJoin.code, 'UNAUTHENTICATED');

  const dispatched: string[] = [];
  const externalAdapter = createFirebaseRealtimeAdapter({
    db: mock.db,
    auth: { currentUser: { uid: 'uid-host' } },
    rtdb: mock.rtdb,
    schema: customSchema,
    authorityMode: 'external',
    externalDispatcher: {
      async rollDice(roomId) {
        dispatched.push(`roll:${roomId}`);
      },
      async moveToken(roomId) {
        dispatched.push(`move:${roomId}`);
      },
    },
  });
  assert.ok((await externalAdapter.rollDice('tbl-4', { actionId: 'a1', expectedVersion: 1 })).ok);
  assert.ok((await externalAdapter.moveToken('tbl-4', { tokenId: 0, actionId: 'a2', expectedVersion: 2 })).ok);
  assert.deepEqual(dispatched, ['roll:tbl-4', 'move:tbl-4']);

  const cleaned = stripUndefinedForRTDB({ a: 1, b: undefined, nested: { c: 2, d: undefined } });
  assert.deepEqual(cleaned, { a: 1, nested: { c: 2 } });
});

console.log(`\nResults: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
