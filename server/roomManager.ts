import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import {
  DEFAULT_TURN_DURATION_MS,
  JOIN_COLOR_ORDER,
  MAX_TURN_DURATION_SEC,
  MIN_TURN_DURATION_SEC,
  TEAM_BY_COLOR,
  chooseBestMoveFromPool,
  createInitialGameState,
  performAcknowledgeTripleSixLoss,
  performChooseMove,
  performChooseRollAgain,
  performMoveToken,
  performRollDice,
  performTurnTimeout,
  sanitizeBoardVariant,
  setPlayerAutoPlay,
  setPlayerConnection,
  updatePlayerSkins,
} from '../src/engine/index.ts';
import { getDiceSkin } from '../src/skins/diceRegistry.ts';
import { getTokenSkin } from '../src/skins/tokenRegistry.ts';
import { DEFAULT_TOKEN_SKIN_ID } from '../src/skins/types.ts';
import type {
  BoardVariant,
  BotDifficulty,
  GameMode,
  GameState,
  LastActionEvent,
  PlayerColor,
  PlayerCount,
  RoomSeatInfo,
  RoomSnapshot,
  WSServerMessage,
} from '../src/engine/types.ts';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ALLOWED_AVATARS = new Set(['malek', 'lina', 'khaled', 'nour', 'bot', 'crown', 'star', 'gem']);
const ALLOWED_EMOJIS = new Set(['😀', '😂', '🔥', '👏', '😱', '😎', '👑', '🎲', '💔', '🎉']);
const BOT_NAMES: Record<PlayerColor, string> = {
  red: 'Bot Red',
  yellow: 'Bot Lina',
  green: 'Bot Khaled',
  blue: 'Bot Nour',
};
const BOT_AVATARS: Record<PlayerColor, string> = {
  red: 'bot',
  yellow: 'bot',
  green: 'bot',
  blue: 'bot',
};

interface InternalSeat {
  seatIndex: number;
  color: PlayerColor;
  playerId: string | null;
  clientToken: string | null;
  name: string | null;
  avatarId: string | null;
  isHost: boolean;
  isBot: boolean;
  connected: boolean;
  diceSkinId: string;
  tokenSkinId: string;
  ws: WebSocket | null;
}

interface InternalRoom {
  roomId: string;
  inviteCode: string;
  mode: GameMode;
  ruleSet: BoardVariant;
  playerCount: PlayerCount;
  turnDurationSec: number;
  botDifficulty: BotDifficulty;
  status: 'lobby' | 'playing' | 'finished';
  hostPlayerId: string;
  seats: InternalSeat[];
  gameState: GameState | null;
  version: number;
  updatedAt: number;
  botTimer: NodeJS.Timeout | null;
  tripleSixTimer: NodeJS.Timeout | null;
  turnTimer: NodeJS.Timeout | null;
}

export interface SocketIdentity {
  roomId: string;
  playerId: string;
  color: PlayerColor;
  clientToken: string;
}

function sanitizeName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 18);
  return cleaned.length > 0 ? cleaned : fallback;
}

function sanitizeAvatar(raw: unknown): string {
  if (typeof raw === 'string' && ALLOWED_AVATARS.has(raw)) return raw;
  return 'malek';
}

function sanitizeInviteCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

function sanitizeMode(raw: unknown, playerCount: PlayerCount): GameMode {
  if (playerCount === 2) return 'classic';
  return raw === 'teams' ? 'teams' : 'classic';
}

function sanitizePlayerCount(raw: unknown): PlayerCount {
  return raw === 2 ? 2 : 4;
}

function sanitizeBotDifficulty(raw: unknown): BotDifficulty {
  if (raw === 'easy' || raw === 'normal' || raw === 'hard' || raw === 'expert') return raw;
  return 'normal';
}

function sanitizeTurnDurationSec(raw: unknown): number {
  const fallback = Math.round(DEFAULT_TURN_DURATION_MS / 1000);
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.max(MIN_TURN_DURATION_SEC, Math.min(MAX_TURN_DURATION_SEC, Math.round(raw)));
}

function sanitizeDiceSkinId(raw: unknown): string {
  return getDiceSkin(typeof raw === 'string' ? raw : undefined).id;
}

function sanitizeTokenSkinId(raw: unknown): string {
  return getTokenSkin(typeof raw === 'string' ? raw : undefined).id;
}

function activeColorsForCount(count: PlayerCount): PlayerColor[] {
  return count === 2 ? ['red', 'yellow'] : [...JOIN_COLOR_ORDER];
}

function generateSecureToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

function safeSend(ws: WebSocket | null, payload: WSServerMessage): void {
  if (!ws || ws.readyState !== 1) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    // Ignore transient closed-socket errors
  }
}

export class RoomManager {
  private roomsById = new Map<string, InternalRoom>();
  private roomIdByCode = new Map<string, string>();
  private cleanupInterval: NodeJS.Timeout;

  constructor() {
    this.cleanupInterval = setInterval(() => this.pruneExpiredRooms(), 10 * 60 * 1000);
    if (typeof this.cleanupInterval.unref === 'function') {
      this.cleanupInterval.unref();
    }
  }

  private generateInviteCode(): string {
    for (let attempt = 0; attempt < 30; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += CODE_CHARS[crypto.randomInt(0, CODE_CHARS.length)];
      }
      if (!this.roomIdByCode.has(code)) return code;
    }
    return crypto.randomBytes(4).toString('hex').toUpperCase().slice(0, 8);
  }

  private buildSeats(playerCount: PlayerCount, existing: InternalSeat[] = []): InternalSeat[] {
    const colors = activeColorsForCount(playerCount);
    return colors.map((color, seatIndex) => {
      const prev = existing.find((s) => s.color === color);
      if (prev) {
        return { ...prev, seatIndex };
      }
      return {
        seatIndex,
        color,
        playerId: null,
        clientToken: null,
        name: null,
        avatarId: null,
        isHost: false,
        isBot: false,
        connected: false,
        diceSkinId: 'classic',
        tokenSkinId: DEFAULT_TOKEN_SKIN_ID,
        ws: null,
      };
    });
  }

  private toSnapshot(room: InternalRoom): RoomSnapshot {
    const seats: RoomSeatInfo[] = room.seats.map((s) => ({
      seatIndex: s.seatIndex,
      color: s.color,
      team: TEAM_BY_COLOR[s.color],
      playerId: s.playerId,
      name: s.name,
      avatarId: s.avatarId,
      isHost: s.isHost,
      isBot: s.isBot,
      connected: s.connected,
      diceSkinId: s.isBot ? 'classic' : s.diceSkinId,
      tokenSkinId: s.isBot ? DEFAULT_TOKEN_SKIN_ID : s.tokenSkinId,
    }));

    return {
      roomId: room.roomId,
      inviteCode: room.inviteCode,
      mode: room.mode,
      ruleSet: room.ruleSet,
      playerCount: room.playerCount,
      turnDurationSec: room.turnDurationSec,
      status: room.status,
      hostPlayerId: room.hostPlayerId,
      seats,
      gameState: room.gameState,
      version: room.version,
      updatedAt: room.updatedAt,
    };
  }

  private broadcast(room: InternalRoom, message: WSServerMessage): void {
    for (const seat of room.seats) {
      if (seat.ws && seat.connected) {
        safeSend(seat.ws, message);
      }
    }
  }

  private broadcastGameSync(room: InternalRoom, events: LastActionEvent[]): void {
    if (!room.gameState) return;
    const snapshot = this.toSnapshot(room);
    this.broadcast(room, {
      type: 'game_state_sync',
      room: snapshot,
      state: room.gameState,
      events,
      serverTime: Date.now(),
    });
  }

  public getRoomSummaryByCode(rawCode: string): RoomSnapshot | null {
    const code = sanitizeInviteCode(rawCode);
    const id = this.roomIdByCode.get(code);
    if (!id) return null;
    const room = this.roomsById.get(id);
    if (!room) return null;
    const snap = this.toSnapshot(room);
    // Strip gameState from unauthenticated public preview
    return { ...snap, gameState: null };
  }

  public createRoom(
    ws: WebSocket,
    params: {
      playerName: unknown;
      avatarId: unknown;
      mode: unknown;
      ruleSet?: unknown;
      playerCount: unknown;
      turnDurationSec?: unknown;
      diceSkinId?: unknown;
      tokenSkinId?: unknown;
      clientToken?: unknown;
    }
  ): SocketIdentity {
    const playerCount = sanitizePlayerCount(params.playerCount);
    const mode = sanitizeMode(params.mode, playerCount);
    const ruleSet = sanitizeBoardVariant(params.ruleSet);
    const turnDurationSec = sanitizeTurnDurationSec(params.turnDurationSec);
    const roomId = crypto.randomUUID();
    const inviteCode = this.generateInviteCode();
    const playerId = crypto.randomUUID();
    const clientToken = generateSecureToken();

    const seats = this.buildSeats(playerCount);
    // Atomic first-player assignment: ALWAYS Red (Host, Team 1)
    seats[0].playerId = playerId;
    seats[0].clientToken = clientToken;
    seats[0].name = sanitizeName(params.playerName, 'Malek');
    seats[0].avatarId = sanitizeAvatar(params.avatarId);
    seats[0].isHost = true;
    seats[0].isBot = false;
    seats[0].connected = true;
    seats[0].diceSkinId = sanitizeDiceSkinId(params.diceSkinId);
    seats[0].tokenSkinId = sanitizeTokenSkinId(params.tokenSkinId);
    seats[0].ws = ws;

    const room: InternalRoom = {
      roomId,
      inviteCode,
      mode,
      ruleSet,
      playerCount,
      turnDurationSec,
      botDifficulty: 'normal',
      status: 'lobby',
      hostPlayerId: playerId,
      seats,
      gameState: null,
      version: 1,
      updatedAt: Date.now(),
      botTimer: null,
      tripleSixTimer: null,
      turnTimer: null,
    };

    this.roomsById.set(roomId, room);
    this.roomIdByCode.set(inviteCode, roomId);

    safeSend(ws, {
      type: 'room_joined',
      room: this.toSnapshot(room),
      yourPlayerId: playerId,
      yourColor: 'red',
      clientToken,
      serverTime: Date.now(),
    });

    return { roomId, playerId, color: 'red', clientToken };
  }

  /**
   * Atomic color reservation on join:
   * Because Node.js executes synchronous seat search without any await,
   * two simultaneous join requests can NEVER claim the same color.
   */
  public joinRoom(
    ws: WebSocket,
    params: {
      inviteCode: unknown;
      playerName: unknown;
      avatarId: unknown;
      diceSkinId?: unknown;
      tokenSkinId?: unknown;
      clientToken?: unknown;
    }
  ): SocketIdentity | null {
    const code = sanitizeInviteCode(params.inviteCode);
    const roomId = this.roomIdByCode.get(code);
    if (!roomId) {
      safeSend(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Room code not found.' });
      return null;
    }

    const room = this.roomsById.get(roomId);
    if (!room) {
      safeSend(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Room no longer exists.' });
      return null;
    }

    // Check if returning player matches existing clientToken
    if (typeof params.clientToken === 'string' && params.clientToken.length >= 16) {
      const existing = room.seats.find((s) => s.clientToken === params.clientToken);
      if (existing && existing.playerId) {
        return this.performSeatReconnect(ws, room, existing);
      }
    }

    if (room.status !== 'lobby') {
      safeSend(ws, {
        type: 'error',
        code: 'GAME_ALREADY_STARTED',
        message: 'This match has already started.',
      });
      return null;
    }

    // Atomic first-open seat reservation following JOIN_COLOR_ORDER
    const openSeat = room.seats.find((s) => s.playerId === null);
    if (!openSeat) {
      safeSend(ws, { type: 'error', code: 'ROOM_FULL', message: 'This room is full.' });
      return null;
    }

    const playerId = crypto.randomUUID();
    const clientToken = generateSecureToken();
    const defaultNames: Record<PlayerColor, string> = {
      red: 'Malek',
      yellow: 'Lina',
      green: 'Khaled',
      blue: 'Nour',
    };

    openSeat.playerId = playerId;
    openSeat.clientToken = clientToken;
    openSeat.name = sanitizeName(params.playerName, defaultNames[openSeat.color]);
    openSeat.avatarId = sanitizeAvatar(params.avatarId);
    openSeat.isHost = false;
    openSeat.isBot = false;
    openSeat.connected = true;
    openSeat.diceSkinId = sanitizeDiceSkinId(params.diceSkinId);
    openSeat.tokenSkinId = sanitizeTokenSkinId(params.tokenSkinId);
    openSeat.ws = ws;

    room.version += 1;
    room.updatedAt = Date.now();

    const snapshot = this.toSnapshot(room);
    safeSend(ws, {
      type: 'room_joined',
      room: snapshot,
      yourPlayerId: playerId,
      yourColor: openSeat.color,
      clientToken,
    });

    // Broadcast updated seat list to all players in the room
    for (const seat of room.seats) {
      if (seat.playerId !== playerId && seat.ws && seat.connected) {
        safeSend(seat.ws, { type: 'room_updated', room: snapshot });
      }
    }

    return { roomId: room.roomId, playerId, color: openSeat.color, clientToken };
  }

  public reconnectRoom(
    ws: WebSocket,
    params: { roomId: unknown; clientToken: unknown }
  ): SocketIdentity | null {
    if (typeof params.roomId !== 'string' || typeof params.clientToken !== 'string') {
      safeSend(ws, { type: 'error', code: 'INVALID_RECONNECT', message: 'Invalid reconnect token.' });
      return null;
    }
    const room = this.roomsById.get(params.roomId);
    if (!room) {
      safeSend(ws, { type: 'error', code: 'ROOM_NOT_FOUND', message: 'Room expired or closed.' });
      return null;
    }
    const seat = room.seats.find((s) => s.clientToken === params.clientToken);
    if (!seat || !seat.playerId) {
      safeSend(ws, { type: 'error', code: 'INVALID_TOKEN', message: 'Seat token no longer valid.' });
      return null;
    }
    return this.performSeatReconnect(ws, room, seat);
  }

  private performSeatReconnect(
    ws: WebSocket,
    room: InternalRoom,
    seat: InternalSeat
  ): SocketIdentity {
    // Close old socket if stale
    if (seat.ws && seat.ws !== ws) {
      try {
        seat.ws.close(1000, 'Replaced by reconnected session');
      } catch {
        // Ignore
      }
    }
    seat.ws = ws;
    seat.connected = true;
    room.version += 1;
    room.updatedAt = Date.now();

    if (room.gameState) {
      room.gameState = setPlayerConnection(room.gameState, seat.color, true);
    }

    const snapshot = this.toSnapshot(room);
    safeSend(ws, {
      type: 'room_joined',
      room: snapshot,
      yourPlayerId: seat.playerId!,
      yourColor: seat.color,
      clientToken: seat.clientToken!,
      serverTime: Date.now(),
    });

    if (room.gameState) {
      this.broadcastGameSync(room, []);
    } else {
      this.broadcast(room, { type: 'room_updated', room: snapshot });
    }

    return {
      roomId: room.roomId,
      playerId: seat.playerId!,
      color: seat.color,
      clientToken: seat.clientToken!,
    };
  }

  public updateRoomSettings(
    identity: SocketIdentity,
    modeRaw: unknown,
    playerCountRaw: unknown,
    turnDurationSecRaw?: unknown,
    ruleSetRaw?: unknown
  ): void {
    const room = this.roomsById.get(identity.roomId);
    if (!room || room.status !== 'lobby') return;
    if (room.hostPlayerId !== identity.playerId) {
      const seat = room.seats.find((s) => s.playerId === identity.playerId);
      safeSend(seat?.ws ?? null, {
        type: 'error',
        code: 'HOST_ONLY',
        message: 'Only the host can change room settings.',
      });
      return;
    }

    const playerCount = sanitizePlayerCount(playerCountRaw);
    const mode = sanitizeMode(modeRaw, playerCount);

    // Ensure switching from 4 -> 2 does not kick a seated player unexpectedly
    if (playerCount === 2) {
      const greenOrBlueOccupied = room.seats.some(
        (s) => (s.color === 'green' || s.color === 'blue') && s.playerId !== null
      );
      if (greenOrBlueOccupied) {
        const host = room.seats.find((s) => s.playerId === identity.playerId);
        safeSend(host?.ws ?? null, {
          type: 'error',
          code: 'SEATS_OCCUPIED',
          message: 'Green or Blue seats are occupied.',
        });
        return;
      }
    }

    room.playerCount = playerCount;
    room.mode = mode;
    if (ruleSetRaw !== undefined) {
      room.ruleSet = sanitizeBoardVariant(ruleSetRaw);
    }
    if (turnDurationSecRaw !== undefined) {
      room.turnDurationSec = sanitizeTurnDurationSec(turnDurationSecRaw);
    }
    room.seats = this.buildSeats(playerCount, room.seats);
    room.version += 1;
    room.updatedAt = Date.now();
    this.broadcast(room, { type: 'room_updated', room: this.toSnapshot(room) });
  }

  public startRoomGame(
    identity: SocketIdentity,
    allowPartialWithBots = false,
    botDifficultyRaw?: unknown
  ): void {
    const room = this.roomsById.get(identity.roomId);
    if (!room || room.status !== 'lobby') return;
    const hostSeat = room.seats.find((s) => s.playerId === identity.playerId);
    if (room.hostPlayerId !== identity.playerId) {
      safeSend(hostSeat?.ws ?? null, {
        type: 'error',
        code: 'HOST_ONLY',
        message: 'Only the host can start the match.',
      });
      return;
    }

    const botDifficulty = sanitizeBotDifficulty(botDifficultyRaw);
    const openSeats = room.seats.filter((s) => s.playerId === null);
    if (openSeats.length > 0 && !allowPartialWithBots) {
      safeSend(hostSeat?.ws ?? null, {
        type: 'error',
        code: 'SEATS_INCOMPLETE',
        message: 'Waiting for all players to join, or start with bots in open seats.',
      });
      return;
    }

    // Fill empty seats with bots if host explicitly opted in
    for (const seat of openSeats) {
      seat.playerId = `bot-${seat.color}-${crypto.randomUUID().slice(0, 6)}`;
      seat.name = BOT_NAMES[seat.color];
      seat.avatarId = BOT_AVATARS[seat.color];
      seat.isBot = true;
      seat.isHost = false;
      seat.connected = true;
      seat.diceSkinId = 'classic';
      seat.tokenSkinId = DEFAULT_TOKEN_SKIN_ID;
      seat.ws = null;
      seat.clientToken = null;
    }

    room.botDifficulty = botDifficulty;
    room.gameState = createInitialGameState({
      mode: room.mode,
      ruleSet: room.ruleSet,
      playerCount: room.playerCount,
      botDifficulty,
      turnDurationMs: room.turnDurationSec * 1000,
      seatAssignments: room.seats.map((s) => ({
        id: s.playerId!,
        name: s.name!,
        avatarId: s.avatarId!,
        color: s.color,
        isBot: s.isBot,
        isHost: s.isHost,
        connected: s.connected,
        diceSkinId: s.isBot ? 'classic' : s.diceSkinId,
        tokenSkinId: s.isBot ? DEFAULT_TOKEN_SKIN_ID : s.tokenSkinId,
      })),
    });
    room.status = 'playing';
    room.version += 1;
    room.updatedAt = Date.now();

    const events = room.gameState.lastEvent ? [room.gameState.lastEvent] : [];
    this.broadcastGameSync(room, events);
    this.scheduleTurnTimeout(room);
    this.maybeScheduleBotTurn(room);
  }

  public rematchRoom(identity: SocketIdentity): void {
    const room = this.roomsById.get(identity.roomId);
    if (!room || room.status !== 'finished') return;
    if (room.hostPlayerId !== identity.playerId) return;

    room.gameState = createInitialGameState({
      mode: room.mode,
      ruleSet: room.ruleSet,
      playerCount: room.playerCount,
      botDifficulty: room.botDifficulty,
      turnDurationMs: room.turnDurationSec * 1000,
      seatAssignments: room.seats.map((s) => ({
        id: s.playerId!,
        name: s.name!,
        avatarId: s.avatarId!,
        color: s.color,
        isBot: s.isBot,
        isHost: s.isHost,
        connected: s.connected,
        diceSkinId: s.isBot ? 'classic' : s.diceSkinId,
        tokenSkinId: s.isBot ? DEFAULT_TOKEN_SKIN_ID : s.tokenSkinId,
      })),
    });
    room.status = 'playing';
    room.version += 1;
    room.updatedAt = Date.now();
    this.broadcastGameSync(room, room.gameState.lastEvent ? [room.gameState.lastEvent] : []);
    this.scheduleTurnTimeout(room);
    this.maybeScheduleBotTurn(room);
  }

  public handleGameAction(
    identity: SocketIdentity,
    action:
      | { type: 'roll'; actionId: string; expectedVersion: number }
      | { type: 'choose_move'; actionId: string; expectedVersion: number }
      | { type: 'choose_roll_again'; actionId: string; expectedVersion: number }
      | { type: 'move'; actionId: string; expectedVersion: number; tokenId: number; rollId?: string }
      | { type: 'ack_triple_six'; actionId: string; expectedVersion: number }
  ): void {
    const room = this.roomsById.get(identity.roomId);
    if (!room || !room.gameState || room.status !== 'playing') return;
    const seat = room.seats.find((s) => s.playerId === identity.playerId);

    const state = room.gameState;
    if (
      state.players[identity.color]?.autoPlay &&
      (action.type === 'roll' ||
        action.type === 'move' ||
        action.type === 'choose_move' ||
        action.type === 'choose_roll_again')
    ) {
      safeSend(seat?.ws ?? null, {
        type: 'error',
        code: 'AUTO_PLAY_ACTIVE',
        message: 'Disable AUTO PLAY before making a manual move.',
      });
      safeSend(seat?.ws ?? null, {
        type: 'game_state_sync',
        room: this.toSnapshot(room),
        state: room.gameState,
        events: [],
      });
      return;
    }

    let res;
    if (action.type === 'roll') {
      // Strictly server-authoritative die roll: client NEVER specifies dice value!
      res = performRollDice(state, identity.color, {
        actionId: action.actionId,
        expectedVersion: action.expectedVersion,
      });
    } else if (action.type === 'choose_move') {
      res = performChooseMove(state, identity.color, {
        actionId: action.actionId,
        expectedVersion: action.expectedVersion,
      });
    } else if (action.type === 'choose_roll_again') {
      res = performChooseRollAgain(state, identity.color, {
        actionId: action.actionId,
        expectedVersion: action.expectedVersion,
      });
    } else if (action.type === 'move') {
      if (!Number.isInteger(action.tokenId) || action.tokenId < 0 || action.tokenId > 3) {
        safeSend(seat?.ws ?? null, { type: 'error', code: 'INVALID_TOKEN', message: 'Invalid token ID.' });
        return;
      }
      const rollId = typeof action.rollId === 'string' && action.rollId.length > 0 ? action.rollId : undefined;
      res = performMoveToken(state, identity.color, action.tokenId, {
        rollId,
        actionId: action.actionId,
        expectedVersion: action.expectedVersion,
      });
    } else {
      res = performAcknowledgeTripleSixLoss(state, {
        actionId: action.actionId,
        expectedVersion: action.expectedVersion,
      });
    }

    if (!res.ok) {
      safeSend(seat?.ws ?? null, {
        type: 'error',
        code: 'ACTION_REJECTED',
        message: res.error ?? 'Illegal action.',
      });
      // Re-sync authoritative state back to caller
      safeSend(seat?.ws ?? null, {
        type: 'game_state_sync',
        room: this.toSnapshot(room),
        state: room.gameState,
        events: [],
      });
      return;
    }

    if (res.duplicate) return;

    room.gameState = res.state;
    room.version += 1;
    room.updatedAt = Date.now();
    if (res.state.phase === 'GAME_OVER') {
      room.status = 'finished';
      this.clearTimers(room);
    }

    this.broadcastGameSync(room, res.events);

    if (res.state.phase === 'THREE_SIXES_LOST') {
      this.scheduleTripleSixAdvance(room);
    } else if (res.state.phase !== 'GAME_OVER') {
      this.scheduleTurnTimeout(room);
      this.maybeScheduleBotTurn(room);
    }
  }

  public updateSkins(identity: SocketIdentity, diceSkinRaw: unknown, tokenSkinRaw: unknown): void {
    const room = this.roomsById.get(identity.roomId);
    if (!room) return;
    const seat = room.seats.find((s) => s.playerId === identity.playerId);
    if (!seat || seat.isBot) return;

    const nextDice = sanitizeDiceSkinId(diceSkinRaw);
    const nextToken = sanitizeTokenSkinId(tokenSkinRaw);
    seat.diceSkinId = nextDice;
    seat.tokenSkinId = nextToken;
    room.version += 1;
    room.updatedAt = Date.now();

    if (room.gameState) {
      room.gameState = updatePlayerSkins(room.gameState, seat.color, nextDice, nextToken);
      this.broadcastGameSync(room, []);
    } else {
      this.broadcast(room, { type: 'room_updated', room: this.toSnapshot(room) });
    }
  }

  /**
   * Toggles persistent smart AUTO PLAY for a real human player in multiplayer.
   * Broadcasts updated state to all connected clients and cancels any pending automated action when turned OFF.
   */
  public setAutoPlay(identity: SocketIdentity, enabledRaw: unknown): void {
    const room = this.roomsById.get(identity.roomId);
    if (!room || !room.gameState || room.status !== 'playing') return;
    const seat = room.seats.find((s) => s.playerId === identity.playerId);
    if (!seat || seat.isBot) return;

    const enabled = Boolean(enabledRaw);
    const res = setPlayerAutoPlay(room.gameState, seat.color, enabled, {
      actionId: `auto-${seat.color}-${Date.now()}-${enabled ? 'on' : 'off'}`,
    });
    if (!res.ok) return;

    // Immediately cancel any pending AI timer if turning OFF so manual control returns cleanly!
    if (!enabled && room.gameState.currentTurn === seat.color && room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }

    room.gameState = res.state;
    room.version += 1;
    room.updatedAt = Date.now();
    this.broadcastGameSync(room, res.events);

    if (enabled) {
      this.scheduleTurnTimeout(room);
      this.maybeScheduleBotTurn(room);
    } else {
      this.scheduleTurnTimeout(room);
    }
  }

  public sendEmoji(identity: SocketIdentity, rawEmoji: unknown): void {
    const room = this.roomsById.get(identity.roomId);
    if (!room) return;
    if (typeof rawEmoji !== 'string' || !ALLOWED_EMOJIS.has(rawEmoji)) return;
    const seat = room.seats.find((s) => s.playerId === identity.playerId);
    if (!seat) return;
    this.broadcast(room, {
      type: 'chat_emoji_broadcast',
      fromColor: seat.color,
      fromName: seat.name ?? seat.color,
      emoji: rawEmoji,
      timestamp: Date.now(),
    });
  }

  public cancelRoom(identity: SocketIdentity): void {
    const room = this.roomsById.get(identity.roomId);
    if (!room || room.status !== 'lobby') return;
    if (room.hostPlayerId !== identity.playerId) return;
    this.destroyRoom(room, 'Host cancelled the room.');
  }

  public leaveRoom(identity: SocketIdentity): void {
    const room = this.roomsById.get(identity.roomId);
    if (!room) return;
    const seat = room.seats.find((s) => s.playerId === identity.playerId);
    if (!seat) return;

    if (room.status === 'lobby') {
      if (room.hostPlayerId === identity.playerId) {
        this.destroyRoom(room, 'Host left the lobby.');
        return;
      }
      // Free seat cleanly so another player can claim this color atomically
      seat.playerId = null;
      seat.clientToken = null;
      seat.name = null;
      seat.avatarId = null;
      seat.isHost = false;
      seat.isBot = false;
      seat.connected = false;
      seat.diceSkinId = 'classic';
      seat.tokenSkinId = DEFAULT_TOKEN_SKIN_ID;
      seat.ws = null;
      room.version += 1;
      room.updatedAt = Date.now();
      this.broadcast(room, { type: 'room_updated', room: this.toSnapshot(room) });
    } else {
      // Mid-match disconnect: preserve seat, color, tokens, and state for reconnect!
      seat.connected = false;
      seat.ws = null;
      room.version += 1;
      room.updatedAt = Date.now();
      if (room.gameState) {
        room.gameState = setPlayerConnection(room.gameState, seat.color, false);
        this.broadcastGameSync(room, []);
      }
    }
  }

  public handleSocketDisconnect(ws: WebSocket, identity: SocketIdentity | null): void {
    if (!identity) return;
    const room = this.roomsById.get(identity.roomId);
    if (!room) return;
    const seat = room.seats.find((s) => s.playerId === identity.playerId);
    if (!seat || seat.ws !== ws) return;

    seat.connected = false;
    seat.ws = null;
    room.version += 1;
    room.updatedAt = Date.now();

    if (room.status === 'playing' && room.gameState) {
      room.gameState = setPlayerConnection(room.gameState, seat.color, false);
      this.broadcastGameSync(room, []);
    } else if (room.status === 'lobby') {
      this.broadcast(room, { type: 'room_updated', room: this.toSnapshot(room) });
    }
  }

  private scheduleTurnTimeout(room: InternalRoom): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    const state = room.gameState;
    if (!state || room.status !== 'playing' || state.phase === 'GAME_OVER' || state.phase === 'THREE_SIXES_LOST') {
      return;
    }
    const activePlayer = state.players[state.currentTurn];
    // Bots and AUTO PLAY players are driven directly by maybeScheduleBotTurn (never forfeit their turn).
    if (!activePlayer || activePlayer.isBot || activePlayer.autoPlay) {
      return;
    }
    const remainingMs = Math.max(0, state.turnEndsAt - Date.now());
    const expectedVersion = state.version;
    room.turnTimer = setTimeout(() => {
      const current = room.gameState;
      if (!current || room.status !== 'playing' || current.phase === 'GAME_OVER') return;
      if (current.version !== expectedVersion) return;
      const res = performTurnTimeout(current, {
        actionId: `timeout-${current.version}-${current.turnNumber}`,
      });
      if (!res.ok) return;
      room.gameState = res.state;
      room.version += 1;
      room.updatedAt = Date.now();
      this.broadcastGameSync(room, res.events);
      this.scheduleTurnTimeout(room);
      this.maybeScheduleBotTurn(room);
    }, remainingMs + 150);
  }

  private scheduleTripleSixAdvance(room: InternalRoom): void {
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
    if (room.tripleSixTimer) clearTimeout(room.tripleSixTimer);
    room.tripleSixTimer = setTimeout(() => {
      if (!room.gameState || room.gameState.phase !== 'THREE_SIXES_LOST') return;
      const res = performAcknowledgeTripleSixLoss(room.gameState, {
        actionId: `auto-666-${room.gameState.version}`,
      });
      if (res.ok) {
        room.gameState = res.state;
        room.version += 1;
        room.updatedAt = Date.now();
        this.broadcastGameSync(room, res.events);
        this.scheduleTurnTimeout(room);
        this.maybeScheduleBotTurn(room);
      }
    }, 1700);
  }

  private maybeScheduleBotTurn(room: InternalRoom): void {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    const state = room.gameState;
    if (!state || state.phase === 'GAME_OVER' || state.phase === 'THREE_SIXES_LOST') return;
    const currentPlayer = state.players[state.currentTurn];
    if (!currentPlayer || (!currentPlayer.isBot && !currentPlayer.autoPlay)) return;

    const delayMs = state.phase === 'AWAITING_ROLL' ? 950 : 800;

    room.botTimer = setTimeout(() => {
      const s = room.gameState;
      if (!s || s.phase === 'GAME_OVER') return;
      const actor = s.currentTurn;
      const p = s.players[actor];
      if (!p || (!p.isBot && !p.autoPlay)) return;

      if (s.phase === 'AWAITING_ROLL') {
        const res = performRollDice(s, actor, { actionId: `bot-roll-${s.version}` });
        if (res.ok) {
          room.gameState = res.state;
          room.version += 1;
          room.updatedAt = Date.now();
          this.broadcastGameSync(room, res.events);
          if (res.state.phase === 'THREE_SIXES_LOST') {
            this.scheduleTripleSixAdvance(room);
          } else {
            this.scheduleTurnTimeout(room);
            this.maybeScheduleBotTurn(room);
          }
        }
      } else if (s.phase === 'AWAITING_MOVE') {
        const best = chooseBestMoveFromPool(s, room.botDifficulty);
        if (best) {
          const res = performMoveToken(s, actor, best.option.tokenId, {
            rollId: best.rollId,
            actionId: `bot-mv-${s.version}`,
          });
          if (res.ok) {
            room.gameState = res.state;
            room.version += 1;
            room.updatedAt = Date.now();
            if (res.state.phase === 'GAME_OVER') {
              room.status = 'finished';
              this.clearTimers(room);
            }
            this.broadcastGameSync(room, res.events);
            if (res.state.phase !== 'GAME_OVER') {
              this.scheduleTurnTimeout(room);
              this.maybeScheduleBotTurn(room);
            }
          }
        }
      }
    }, delayMs);
  }

  private clearTimers(room: InternalRoom): void {
    if (room.botTimer) {
      clearTimeout(room.botTimer);
      room.botTimer = null;
    }
    if (room.tripleSixTimer) {
      clearTimeout(room.tripleSixTimer);
      room.tripleSixTimer = null;
    }
    if (room.turnTimer) {
      clearTimeout(room.turnTimer);
      room.turnTimer = null;
    }
  }

  private destroyRoom(room: InternalRoom, reason: string): void {
    this.clearTimers(room);
    this.broadcast(room, { type: 'room_cancelled', roomId: room.roomId, reason });
    this.roomIdByCode.delete(room.inviteCode);
    this.roomsById.delete(room.roomId);
  }

  private pruneExpiredRooms(): void {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    for (const [roomId, room] of this.roomsById.entries()) {
      const anyConnected = room.seats.some((s) => !s.isBot && s.connected);
      if (!anyConnected && room.updatedAt < cutoff) {
        this.clearTimers(room);
        this.roomIdByCode.delete(room.inviteCode);
        this.roomsById.delete(roomId);
      }
    }
  }
}
