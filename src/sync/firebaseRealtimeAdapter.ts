import {
  DEFAULT_TURN_DURATION_MS,
  JOIN_COLOR_ORDER,
  TEAM_BY_COLOR,
  createInitialGameState,
  performAcknowledgeTripleSixLoss,
  performMoveToken,
  performRollDice,
  performTurnTimeout,
  setPlayerAutoPlay,
  setPlayerConnection,
  updatePlayerSkins,
} from '../engine/index.ts';
import type {
  GameConfig,
  GameState,
  LastActionEvent,
  PlayerColor,
} from '../engine/types.ts';
import type {
  FirebaseRealtimeAdapterConfig,
} from './firebaseTypes.ts';
import type {
  LudoSyncAdapter,
  LudoSyncErrorCode,
  SyncActionResult,
  SyncEmojiEvent,
  SyncPlayerJoinInput,
  SyncRoomSnapshot,
  SyncSeat,
  SyncStartMatchOptions,
  SyncSubscriptionHandlers,
  SyncUnsubscribe,
} from './types.ts';

const TWO_PLAYER_COLORS: readonly PlayerColor[] = ['red', 'yellow'];

function getAllowedColors(playerCount: 2 | 4): readonly PlayerColor[] {
  return playerCount === 2 ? TWO_PLAYER_COLORS : JOIN_COLOR_ORDER;
}

function buildGameConfigFromRoom(
  room: SyncRoomSnapshot,
  options?: SyncStartMatchOptions
): { ok: true; config: GameConfig; seats: SyncSeat[] } | { ok: false; code: LudoSyncErrorCode; error: string } {
  const mode = options?.customGameConfig?.mode ?? room.mode;
  const ruleSet = options?.customGameConfig?.ruleSet ?? room.ruleSet;
  const playerCount = options?.customGameConfig?.playerCount ?? room.playerCount;
  const botDifficulty = options?.customGameConfig?.botDifficulty ?? options?.botDifficulty ?? 'normal';
  const turnDurationMs =
    options?.customGameConfig?.turnDurationMs ??
    options?.turnDurationMs ??
    Math.max(10_000, Math.min(60_000, room.turnDurationSec * 1000 || DEFAULT_TURN_DURATION_MS));

  const humanSeats = room.seats.filter((s) => Boolean(s.playerId) && !s.isBot);
  if (humanSeats.length === 0) {
    return { ok: false, code: 'INVALID_STATE', error: 'At least one human player is required to start' };
  }

  if (options?.requireAllHumansReady) {
    const unready = humanSeats.find((s) => !s.ready);
    if (unready) {
      return { ok: false, code: 'INVALID_STATE', error: 'All human players must be ready before starting' };
    }
  }

  const allowedColors = getAllowedColors(playerCount);
  const allowBots = options?.allowPartialWithBots !== false;
  const seatsByColor = new Map<PlayerColor, SyncSeat>();
  for (const s of room.seats) {
    seatsByColor.set(s.color, s);
  }

  const nextSeats: SyncSeat[] = [];
  const seatAssignments: GameConfig['seatAssignments'] = [];

  for (let i = 0; i < allowedColors.length; i++) {
    const color = allowedColors[i];
    const existing = seatsByColor.get(color);
    if (existing && existing.playerId && !existing.isBot) {
      const seat: SyncSeat = {
        ...existing,
        seatIndex: i,
        team: TEAM_BY_COLOR[color],
      };
      nextSeats.push(seat);
      seatAssignments.push({
        id: seat.playerId!,
        name: seat.name ?? color,
        avatarId: seat.avatarId ?? 'malek',
        color,
        isBot: false,
        isHost: seat.isHost,
        connected: seat.connected,
        diceSkinId: seat.diceSkinId,
        tokenSkinId: seat.tokenSkinId,
      });
    } else if (allowBots) {
      const botId = `bot-${color}`;
      const botName = `${color.charAt(0).toUpperCase()}${color.slice(1)} Bot`;
      const seat: SyncSeat = {
        seatIndex: i,
        color,
        team: TEAM_BY_COLOR[color],
        playerId: botId,
        name: botName,
        avatarId: 'bot',
        isHost: false,
        isBot: true,
        ready: true,
        connected: true,
        diceSkinId: 'classic',
      };
      nextSeats.push(seat);
      seatAssignments.push({
        id: botId,
        name: botName,
        avatarId: 'bot',
        color,
        isBot: true,
        isHost: false,
        connected: true,
        diceSkinId: 'classic',
      });
    } else {
      return { ok: false, code: 'INVALID_STATE', error: `Seat ${color} is empty and bots are disabled` };
    }
  }

  return {
    ok: true,
    seats: nextSeats,
    config: {
      mode,
      ruleSet,
      playerCount,
      botDifficulty,
      turnDurationMs,
      seatAssignments,
    },
  };
}

/**
 * Pure JSON clone helper ensuring Firebase RTDB never receives `undefined` object
 * values (which RTDB rejects on write/transaction).
 */
export function stripUndefinedForRTDB<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/**
 * Creates a standalone, pluggable Firebase Realtime Database adapter that uses
 * the host website's ALREADY-INITIALIZED `db`, `auth`, and `firebase/database`
 * SDK functions — with ZERO hardcoded paths or field names, ZERO new WebSocket
 * servers, and ZERO modifications to Auth or Security Rules.
 */
export function createFirebaseRealtimeAdapter<
  TRawRoom = unknown,
  TRawGameState = unknown,
  TRawEmoji = unknown,
>(config: FirebaseRealtimeAdapterConfig<TRawRoom, TRawGameState, TRawEmoji>): LudoSyncAdapter {
  const {
    db,
    auth,
    rtdb,
    schema,
    authorityMode = 'transaction',
    externalDispatcher,
    now = () => Date.now(),
  } = config;

  function requireUid(): string | null {
    const uid = auth.currentUser?.uid;
    return typeof uid === 'string' && uid.trim().length > 0 ? uid : null;
  }

  function findSeatByPlayerId(room: SyncRoomSnapshot, playerId: string): SyncSeat | undefined {
    return room.seats.find((s) => s.playerId === playerId && !s.isBot);
  }

  async function registerPresenceDisconnect(roomId: string, uid: string): Promise<void> {
    if (!rtdb.onDisconnect || !schema.getPlayerConnectedPath) return;
    try {
      const path = schema.getPlayerConnectedPath(roomId, uid);
      const presenceRef = rtdb.ref(db, path);
      await rtdb.onDisconnect(presenceRef).set(false);
    } catch {
      // Host database rules or mock may omit onDisconnect; never break gameplay
    }
  }

  async function mutateGameStateTransactional(
    roomId: string,
    mutate: (
      state: GameState,
      callerColor: PlayerColor
    ) => {
      ok: boolean;
      code?: LudoSyncErrorCode;
      error?: string;
      duplicate?: boolean;
      nextState?: GameState;
      events?: LastActionEvent[];
    }
  ): Promise<SyncActionResult<GameState>> {
    const uid = requireUid();
    if (!uid) {
      return { ok: false, code: 'UNAUTHENTICATED', error: 'Authenticated Firebase user is required' };
    }

    const roomSnap = await rtdb.get(rtdb.ref(db, schema.getRoomPath(roomId)));
    const room = roomSnap.exists() ? schema.decodeRoom(roomSnap.val() as TRawRoom, roomId) : null;
    if (!room) {
      return { ok: false, code: 'ROOM_NOT_FOUND', error: 'Room does not exist' };
    }

    const callerSeat = findSeatByPlayerId(room, uid);
    if (!callerSeat) {
      return { ok: false, code: 'NOT_IN_ROOM', error: 'Caller does not hold a seat in this room' };
    }

    let failure: { code: LudoSyncErrorCode; error: string } | null = null;
    let outcomeEvents: LastActionEvent[] | undefined;
    let outcomeDuplicate = false;
    let resultingState: GameState | null = null;

    const stateRef = rtdb.ref(db, schema.getGameStatePath(roomId));
    const tx = await rtdb.runTransaction<TRawGameState>(stateRef, (currentRaw) => {
      failure = null;
      outcomeEvents = undefined;
      outcomeDuplicate = false;
      resultingState = null;

      const currentState = schema.decodeGameState(currentRaw);
      if (!currentState) {
        failure = { code: 'INVALID_STATE', error: 'Game state has not been initialized yet' };
        return undefined; // abort transaction
      }

      const res = mutate(currentState, callerSeat.color);
      if (!res.ok) {
        failure = {
          code: res.code ?? 'INVALID_ACTION',
          error: res.error ?? 'Action rejected by game engine',
        };
        return undefined; // abort transaction — zero conflicting write
      }

      outcomeDuplicate = Boolean(res.duplicate);
      outcomeEvents = res.events;

      if (res.duplicate || !res.nextState) {
        resultingState = currentState;
        return currentRaw ?? undefined;
      }

      resultingState = res.nextState;
      return stripUndefinedForRTDB(schema.encodeGameState(res.nextState, currentRaw));
    });

    if (failure) {
      const f = failure as { code: LudoSyncErrorCode; error: string };
      return { ok: false, code: f.code, error: f.error };
    }

    if (!tx.committed && !outcomeDuplicate) {
      return {
        ok: false,
        code: 'TRANSACTION_ABORTED',
        error: 'Transaction did not commit due to a concurrent update',
      };
    }

    const decodedFinal =
      resultingState ??
      (tx.snapshot.exists() ? schema.decodeGameState(tx.snapshot.val() as TRawGameState) : null);

    if (decodedFinal && decodedFinal.phase === 'GAME_OVER') {
      // Best-effort sync of room status to 'finished' via atomic room transaction
      try {
        const roomRef = rtdb.ref(db, schema.getRoomPath(roomId));
        await rtdb.runTransaction<TRawRoom>(roomRef, (currentRaw) => {
          const decodedRoom = schema.decodeRoom(currentRaw, roomId);
          if (!decodedRoom || decodedRoom.status === 'finished') return undefined;
          return stripUndefinedForRTDB(
            schema.encodeRoom(
              {
                ...decodedRoom,
                status: 'finished',
                version: decodedRoom.version + 1,
                updatedAt: now(),
              },
              currentRaw
            )
          );
        });
      } catch {
        // Non-fatal: authoritative GameState already holds GAME_OVER
      }
    }

    return {
      ok: true,
      duplicate: outcomeDuplicate,
      data: decodedFinal ?? undefined,
      events: outcomeEvents,
      version: decodedFinal?.version,
    };
  }

  async function mutateRoomTransactional(
    roomId: string,
    mutate: (
      room: SyncRoomSnapshot,
      uid: string
    ) => {
      ok: boolean;
      code?: LudoSyncErrorCode;
      error?: string;
      nextRoom?: SyncRoomSnapshot;
    }
  ): Promise<SyncActionResult<SyncRoomSnapshot>> {
    const uid = requireUid();
    if (!uid) {
      return { ok: false, code: 'UNAUTHENTICATED', error: 'Authenticated Firebase user is required' };
    }

    let failure: { code: LudoSyncErrorCode; error: string } | null = null;
    let nextSnapshot: SyncRoomSnapshot | null = null;

    const roomRef = rtdb.ref(db, schema.getRoomPath(roomId));
    const tx = await rtdb.runTransaction<TRawRoom>(roomRef, (currentRaw) => {
      failure = null;
      nextSnapshot = null;

      const currentRoom = schema.decodeRoom(currentRaw, roomId);
      if (!currentRoom) {
        failure = { code: 'ROOM_NOT_FOUND', error: 'Room does not exist' };
        return undefined;
      }

      const res = mutate(currentRoom, uid);
      if (!res.ok || !res.nextRoom) {
        failure = {
          code: res.code ?? 'INVALID_ACTION',
          error: res.error ?? 'Room update rejected',
        };
        return undefined;
      }

      nextSnapshot = res.nextRoom;
      return stripUndefinedForRTDB(schema.encodeRoom(res.nextRoom, currentRaw));
    });

    if (failure) {
      const f = failure as { code: LudoSyncErrorCode; error: string };
      return { ok: false, code: f.code, error: f.error };
    }

    if (!tx.committed) {
      return { ok: false, code: 'TRANSACTION_ABORTED', error: 'Room transaction did not commit' };
    }

    return {
      ok: true,
      data:
        nextSnapshot ??
        (tx.snapshot.exists() ? schema.decodeRoom(tx.snapshot.val() as TRawRoom, roomId) ?? undefined : undefined),
    };
  }

  return {
    kind: 'firebase-rtdb',

    getCurrentUserId(): string | null {
      return requireUid();
    },

    subscribeRoom(roomId: string, handlers: SyncSubscriptionHandlers): SyncUnsubscribe {
      const unsubs: Array<() => void> = [];

      if (handlers.onRoom) {
        const roomRef = rtdb.ref(db, schema.getRoomPath(roomId));
        unsubs.push(
          rtdb.onValue(
            roomRef,
            (snap) => {
              const room = snap.exists() ? schema.decodeRoom(snap.val() as TRawRoom, roomId) : null;
              handlers.onRoom?.(room);
            },
            (err) => handlers.onError?.(err)
          )
        );
      }

      if (handlers.onGameState) {
        const stateRef = rtdb.ref(db, schema.getGameStatePath(roomId));
        unsubs.push(
          rtdb.onValue(
            stateRef,
            (snap) => {
              const state = snap.exists() ? schema.decodeGameState(snap.val() as TRawGameState) : null;
              handlers.onGameState?.(state, state?.version ?? 0);
            },
            (err) => handlers.onError?.(err)
          )
        );
      }

      if (handlers.onEmoji && schema.getEmojiPath && schema.decodeEmoji) {
        const emojiRef = rtdb.ref(db, schema.getEmojiPath(roomId));
        unsubs.push(
          rtdb.onValue(
            emojiRef,
            (snap) => {
              if (!snap.exists()) return;
              const evt = schema.decodeEmoji?.(snap.val() as TRawEmoji);
              if (evt) handlers.onEmoji?.(evt);
            },
            (err) => handlers.onError?.(err)
          )
        );
      }

      return () => {
        for (const u of unsubs) {
          try {
            u();
          } catch {
            // ignore unsubscribe errors on teardown
          }
        }
      };
    },

    async getRoom(roomId: string): Promise<SyncRoomSnapshot | null> {
      const [roomSnap, stateSnap] = await Promise.all([
        rtdb.get(rtdb.ref(db, schema.getRoomPath(roomId))),
        rtdb.get(rtdb.ref(db, schema.getGameStatePath(roomId))),
      ]);
      const room = roomSnap.exists() ? schema.decodeRoom(roomSnap.val() as TRawRoom, roomId) : null;
      if (!room) return null;
      const gameState = stateSnap.exists()
        ? schema.decodeGameState(stateSnap.val() as TRawGameState)
        : room.gameState;
      return { ...room, gameState };
    },

    async joinSeat(
      roomId: string,
      player: SyncPlayerJoinInput
    ): Promise<SyncActionResult<SyncRoomSnapshot>> {
      const res = await mutateRoomTransactional(roomId, (room, uid) => {
        // Already seated? Restore & update profile cleanly without duplicating seats
        const existingIdx = room.seats.findIndex((s) => s.playerId === uid && !s.isBot);
        if (existingIdx >= 0) {
          const seats = room.seats.map((s, idx) =>
            idx === existingIdx
              ? {
                  ...s,
                  name: player.name.trim() || s.name,
                  avatarId: player.avatarId || s.avatarId,
                  diceSkinId: player.diceSkinId ?? s.diceSkinId,
                  tokenSkinId: player.tokenSkinId ?? s.tokenSkinId,
                  connected: true,
                }
              : s
          );
          return {
            ok: true,
            nextRoom: { ...room, seats, version: room.version + 1, updatedAt: now() },
          };
        }

        if (room.status !== 'lobby') {
          return { ok: false, code: 'ALREADY_STARTED', error: 'Cannot join a new seat after match started' };
        }

        const allowedColors = getAllowedColors(room.playerCount);
        const seatsByColor = new Map<PlayerColor, SyncSeat>();
        for (const s of room.seats) seatsByColor.set(s.color, s);

        let targetColor: PlayerColor | null = null;
        if (player.preferredColor && allowedColors.includes(player.preferredColor)) {
          const seat = seatsByColor.get(player.preferredColor);
          if (!seat || !seat.playerId || seat.isBot) {
            targetColor = player.preferredColor;
          } else {
            return { ok: false, code: 'SEAT_TAKEN', error: 'Preferred seat is already occupied' };
          }
        } else {
          for (const c of allowedColors) {
            const seat = seatsByColor.get(c);
            if (!seat || !seat.playerId || seat.isBot) {
              targetColor = c;
              break;
            }
          }
        }

        if (!targetColor) {
          return { ok: false, code: 'ROOM_FULL', error: 'All seats in this lobby are full' };
        }

        const targetIndex = allowedColors.indexOf(targetColor);
        const isHost = !room.hostPlayerId || room.hostPlayerId === uid;
        const newSeat: SyncSeat = {
          seatIndex: targetIndex,
          color: targetColor,
          team: TEAM_BY_COLOR[targetColor],
          playerId: uid,
          name: player.name.trim() || targetColor,
          avatarId: player.avatarId || 'malek',
          isHost,
          isBot: false,
          ready: false,
          connected: true,
          diceSkinId: player.diceSkinId,
          tokenSkinId: player.tokenSkinId,
        };

        const updatedSeats = [...room.seats.filter((s) => s.color !== targetColor), newSeat].sort(
          (a, b) => a.seatIndex - b.seatIndex
        );

        return {
          ok: true,
          nextRoom: {
            ...room,
            hostPlayerId: isHost ? uid : room.hostPlayerId,
            seats: updatedSeats,
            version: room.version + 1,
            updatedAt: now(),
          },
        };
      });

      if (res.ok) {
        const uid = requireUid();
        if (uid) await registerPresenceDisconnect(roomId, uid);
      }
      return res;
    },

    async leaveRoom(roomId: string): Promise<SyncActionResult<SyncRoomSnapshot | null>> {
      const uid = requireUid();
      if (!uid) {
        return { ok: false, code: 'UNAUTHENTICATED', error: 'Authenticated Firebase user is required' };
      }

      const res = await mutateRoomTransactional(roomId, (room, callerUid) => {
        const seat = findSeatByPlayerId(room, callerUid);
        if (!seat) {
          return { ok: false, code: 'NOT_IN_ROOM', error: 'Caller is not in this room' };
        }

        if (room.status === 'playing') {
          // Preserve seat & color during active match — mark disconnected cleanly
          const seats = room.seats.map((s) =>
            s.playerId === callerUid ? { ...s, connected: false } : s
          );
          return {
            ok: true,
            nextRoom: { ...room, seats, version: room.version + 1, updatedAt: now() },
          };
        }

        // In lobby/finished: release seat cleanly so another player can claim it
        const seats = room.seats.map((s) =>
          s.playerId === callerUid
            ? {
                ...s,
                playerId: null,
                name: null,
                avatarId: null,
                isHost: false,
                isBot: false,
                ready: false,
                connected: false,
              }
            : s
        );

        let nextHost = room.hostPlayerId;
        if (nextHost === callerUid) {
          const fallbackHost = seats.find((s) => s.playerId && !s.isBot);
          nextHost = fallbackHost?.playerId ?? '';
          if (fallbackHost) {
            fallbackHost.isHost = true;
          }
        }

        return {
          ok: true,
          nextRoom: {
            ...room,
            hostPlayerId: nextHost,
            seats,
            version: room.version + 1,
            updatedAt: now(),
          },
        };
      });

      if (res.ok && res.data?.status === 'playing') {
        await mutateGameStateTransactional(roomId, (state, callerColor) => ({
          ok: true,
          nextState: setPlayerConnection(state, callerColor, false),
        }));
      }

      return res;
    },

    async reconnectRoom(roomId: string): Promise<SyncActionResult<SyncRoomSnapshot>> {
      const uid = requireUid();
      if (!uid) {
        return { ok: false, code: 'UNAUTHENTICATED', error: 'Authenticated Firebase user is required' };
      }

      const roomRes = await mutateRoomTransactional(roomId, (room, callerUid) => {
        const seat = findSeatByPlayerId(room, callerUid);
        if (!seat) {
          return { ok: false, code: 'NOT_IN_ROOM', error: 'No existing seat found for this user' };
        }
        const seats = room.seats.map((s) =>
          s.playerId === callerUid ? { ...s, connected: true } : s
        );
        return {
          ok: true,
          nextRoom: { ...room, seats, version: room.version + 1, updatedAt: now() },
        };
      });

      if (!roomRes.ok) return roomRes;

      await registerPresenceDisconnect(roomId, uid);

      let latestState: GameState | null = null;
      if (roomRes.data?.status === 'playing') {
        const stateRes = await mutateGameStateTransactional(roomId, (state, callerColor) => ({
          ok: true,
          nextState: setPlayerConnection(state, callerColor, true),
        }));
        if (stateRes.ok && stateRes.data) latestState = stateRes.data;
      }

      return {
        ok: true,
        data: roomRes.data
          ? { ...roomRes.data, gameState: latestState ?? roomRes.data.gameState }
          : undefined,
      };
    },

    async setReady(roomId: string, ready: boolean): Promise<SyncActionResult<SyncRoomSnapshot>> {
      return mutateRoomTransactional(roomId, (room, uid) => {
        if (room.status !== 'lobby') {
          return { ok: false, code: 'ALREADY_STARTED', error: 'Ready state can only change in lobby' };
        }
        const seat = findSeatByPlayerId(room, uid);
        if (!seat) {
          return { ok: false, code: 'NOT_IN_ROOM', error: 'Caller is not seated in this room' };
        }
        const seats = room.seats.map((s) => (s.playerId === uid ? { ...s, ready: Boolean(ready) } : s));
        return {
          ok: true,
          nextRoom: { ...room, seats, version: room.version + 1, updatedAt: now() },
        };
      });
    },

    async setConnected(roomId: string, connected: boolean): Promise<SyncActionResult<SyncRoomSnapshot>> {
      const roomRes = await mutateRoomTransactional(roomId, (room, uid) => {
        const seat = findSeatByPlayerId(room, uid);
        if (!seat) {
          return { ok: false, code: 'NOT_IN_ROOM', error: 'Caller is not seated in this room' };
        }
        const seats = room.seats.map((s) =>
          s.playerId === uid ? { ...s, connected: Boolean(connected) } : s
        );
        return {
          ok: true,
          nextRoom: { ...room, seats, version: room.version + 1, updatedAt: now() },
        };
      });

      if (roomRes.ok && roomRes.data?.status === 'playing') {
        await mutateGameStateTransactional(roomId, (state, callerColor) => ({
          ok: true,
          nextState: setPlayerConnection(state, callerColor, Boolean(connected)),
        }));
      }

      return roomRes;
    },

    async startMatch(
      roomId: string,
      options?: SyncStartMatchOptions
    ): Promise<SyncActionResult<SyncRoomSnapshot>> {
      const uid = requireUid();
      if (!uid) {
        return { ok: false, code: 'UNAUTHENTICATED', error: 'Authenticated Firebase user is required' };
      }

      let builtState: GameState | null = null;
      const roomRes = await mutateRoomTransactional(roomId, (room, callerUid) => {
        if (room.hostPlayerId !== callerUid) {
          return { ok: false, code: 'NOT_HOST', error: 'Only the room host can start the match' };
        }
        if (room.status === 'playing') {
          return { ok: false, code: 'ALREADY_STARTED', error: 'Match is already in progress' };
        }
        const built = buildGameConfigFromRoom(room, options);
        if (!built.ok) {
          return { ok: false, code: built.code, error: built.error };
        }
        builtState = createInitialGameState(built.config);
        return {
          ok: true,
          nextRoom: {
            ...room,
            mode: built.config.mode,
            ruleSet: built.config.ruleSet ?? 'classic',
            playerCount: built.config.playerCount,
            turnDurationSec: Math.round((built.config.turnDurationMs ?? DEFAULT_TURN_DURATION_MS) / 1000),
            status: 'playing',
            seats: built.seats,
            version: room.version + 1,
            updatedAt: now(),
          },
        };
      });

      if (!roomRes.ok || !builtState) return roomRes;

      const stateRef = rtdb.ref(db, schema.getGameStatePath(roomId));
      await rtdb.set(stateRef, stripUndefinedForRTDB(schema.encodeGameState(builtState, null)));

      return {
        ok: true,
        data: roomRes.data ? { ...roomRes.data, gameState: builtState } : undefined,
      };
    },

    async rollDice(roomId, params): Promise<SyncActionResult<GameState>> {
      if (authorityMode === 'external') {
        if (!externalDispatcher?.rollDice) {
          return { ok: false, code: 'EXTERNAL_AUTHORITY_REQUIRED', error: 'No external rollDice dispatcher configured' };
        }
        await externalDispatcher.rollDice(roomId, params);
        return { ok: true };
      }

      return mutateGameStateTransactional(roomId, (state, callerColor) => {
        if (state.currentTurn !== callerColor) {
          return { ok: false, code: 'OUT_OF_TURN', error: 'It is not your turn to roll' };
        }
        const res = performRollDice(state, callerColor, {
          actionId: params.actionId,
          expectedVersion: params.expectedVersion,
          forcedValue: params.forcedValue,
        });
        if (!res.ok) {
          const isVersion = res.error?.toLowerCase().includes('version');
          return { ok: false, code: isVersion ? 'VERSION_CONFLICT' : 'INVALID_ACTION', error: res.error };
        }
        return { ok: true, duplicate: res.duplicate, nextState: res.state, events: res.events };
      });
    },

    async moveToken(roomId, params): Promise<SyncActionResult<GameState>> {
      if (authorityMode === 'external') {
        if (!externalDispatcher?.moveToken) {
          return { ok: false, code: 'EXTERNAL_AUTHORITY_REQUIRED', error: 'No external moveToken dispatcher configured' };
        }
        await externalDispatcher.moveToken(roomId, params);
        return { ok: true };
      }

      return mutateGameStateTransactional(roomId, (state, callerColor) => {
        if (state.currentTurn !== callerColor) {
          return { ok: false, code: 'OUT_OF_TURN', error: 'It is not your turn to move' };
        }
        const res = performMoveToken(state, callerColor, params.tokenId, {
          rollId: params.rollId,
          actionId: params.actionId,
          expectedVersion: params.expectedVersion,
        });
        if (!res.ok) {
          const isVersion = res.error?.toLowerCase().includes('version');
          return { ok: false, code: isVersion ? 'VERSION_CONFLICT' : 'INVALID_ACTION', error: res.error };
        }
        return { ok: true, duplicate: res.duplicate, nextState: res.state, events: res.events };
      });
    },

    async ackTripleSixLoss(roomId, params): Promise<SyncActionResult<GameState>> {
      if (authorityMode === 'external') {
        if (!externalDispatcher?.ackTripleSixLoss) {
          return { ok: false, code: 'EXTERNAL_AUTHORITY_REQUIRED', error: 'No external ackTripleSixLoss dispatcher configured' };
        }
        await externalDispatcher.ackTripleSixLoss(roomId, params);
        return { ok: true };
      }

      return mutateGameStateTransactional(roomId, (state, callerColor) => {
        if (state.currentTurn !== callerColor) {
          return { ok: false, code: 'OUT_OF_TURN', error: 'Only the active player can acknowledge triple six loss' };
        }
        const res = performAcknowledgeTripleSixLoss(state, {
          actionId: params.actionId,
          expectedVersion: params.expectedVersion,
        });
        if (!res.ok) {
          const isVersion = res.error?.toLowerCase().includes('version');
          return { ok: false, code: isVersion ? 'VERSION_CONFLICT' : 'INVALID_ACTION', error: res.error };
        }
        return { ok: true, duplicate: res.duplicate, nextState: res.state, events: res.events };
      });
    },

    async timeoutTurn(roomId, params): Promise<SyncActionResult<GameState>> {
      if (authorityMode === 'external') {
        if (!externalDispatcher?.timeoutTurn) {
          return { ok: false, code: 'EXTERNAL_AUTHORITY_REQUIRED', error: 'No external timeoutTurn dispatcher configured' };
        }
        await externalDispatcher.timeoutTurn(roomId, params);
        return { ok: true };
      }

      return mutateGameStateTransactional(roomId, (state) => {
        if (state.version !== params.expectedVersion) {
          return { ok: false, code: 'VERSION_CONFLICT', error: 'Stale game state version' };
        }
        const res = performTurnTimeout(state, {
          actionId: params.actionId,
          now: now(),
        });
        if (!res.ok) {
          return { ok: false, code: 'INVALID_ACTION', error: res.error };
        }
        return { ok: true, duplicate: res.duplicate, nextState: res.state, events: res.events };
      });
    },

    async setAutoPlay(roomId: string, enabled: boolean): Promise<SyncActionResult<GameState>> {
      if (authorityMode === 'external') {
        if (!externalDispatcher?.setAutoPlay) {
          return { ok: false, code: 'EXTERNAL_AUTHORITY_REQUIRED', error: 'No external setAutoPlay dispatcher configured' };
        }
        await externalDispatcher.setAutoPlay(roomId, enabled);
        return { ok: true };
      }

      return mutateGameStateTransactional(roomId, (state, callerColor) => {
        const res = setPlayerAutoPlay(state, callerColor, Boolean(enabled));
        if (!res.ok) {
          return { ok: false, code: 'INVALID_ACTION', error: res.error };
        }
        return { ok: true, nextState: res.state, events: res.events };
      });
    },

    async updatePlayerSkins(
      roomId: string,
      skins: { diceSkinId: string; tokenSkinId: string }
    ): Promise<SyncActionResult<GameState>> {
      return mutateGameStateTransactional(roomId, (state, callerColor) => ({
        ok: true,
        nextState: updatePlayerSkins(state, callerColor, skins.diceSkinId, skins.tokenSkinId),
      }));
    },

    async rematch(roomId, options): Promise<SyncActionResult<SyncRoomSnapshot>> {
      const uid = requireUid();
      if (!uid) {
        return { ok: false, code: 'UNAUTHENTICATED', error: 'Authenticated Firebase user is required' };
      }

      let builtState: GameState | null = null;
      const roomRes = await mutateRoomTransactional(roomId, (room, callerUid) => {
        if (room.hostPlayerId !== callerUid) {
          return { ok: false, code: 'NOT_HOST', error: 'Only the room host can start a rematch' };
        }
        const built = buildGameConfigFromRoom(
          { ...room, status: 'lobby' },
          { ...options, requireAllHumansReady: false }
        );
        if (!built.ok) {
          return { ok: false, code: built.code, error: built.error };
        }
        builtState = createInitialGameState(built.config);
        return {
          ok: true,
          nextRoom: {
            ...room,
            status: 'playing',
            seats: built.seats,
            version: room.version + 1,
            updatedAt: now(),
          },
        };
      });

      if (!roomRes.ok || !builtState) return roomRes;
      await rtdb.set(
        rtdb.ref(db, schema.getGameStatePath(roomId)),
        stripUndefinedForRTDB(schema.encodeGameState(builtState, null))
      );

      return {
        ok: true,
        data: roomRes.data ? { ...roomRes.data, gameState: builtState } : undefined,
      };
    },

    async sendEmoji(roomId: string, emoji: string): Promise<SyncActionResult<void>> {
      if (!schema.getEmojiPath || !schema.encodeEmoji) {
        return { ok: false, code: 'INVALID_STATE', error: 'Emoji path is not configured in schema mapper' };
      }
      const uid = requireUid();
      if (!uid) {
        return { ok: false, code: 'UNAUTHENTICATED', error: 'Authenticated Firebase user is required' };
      }
      const roomSnap = await rtdb.get(rtdb.ref(db, schema.getRoomPath(roomId)));
      const room = roomSnap.exists() ? schema.decodeRoom(roomSnap.val() as TRawRoom, roomId) : null;
      const seat = room ? findSeatByPlayerId(room, uid) : undefined;
      if (!seat) {
        return { ok: false, code: 'NOT_IN_ROOM', error: 'Caller is not seated in this room' };
      }
      const event: SyncEmojiEvent = {
        fromColor: seat.color,
        fromPlayerId: uid,
        fromName: seat.name ?? seat.color,
        emoji: String(emoji).slice(0, 8),
        timestamp: now(),
      };
      await rtdb.set(rtdb.ref(db, schema.getEmojiPath(roomId)), stripUndefinedForRTDB(schema.encodeEmoji(event)));
      return { ok: true };
    },
  };
}
