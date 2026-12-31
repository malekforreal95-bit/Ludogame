import type {
  BoardVariant,
  BotDifficulty,
  GameConfig,
  GameMode,
  GameState,
  LastActionEvent,
  PlayerColor,
  TeamId,
} from '../engine/types.ts';

/**
 * Transport-agnostic synchronization contract for LUDO ENGINE.
 * Decouples pure game logic (src/engine/) and UI from any specific realtime backend
 * (Firebase Realtime Database, in-memory test doubles, or external server authority).
 */

export type LudoSyncErrorCode =
  | 'UNAUTHENTICATED'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'ALREADY_STARTED'
  | 'NOT_HOST'
  | 'NOT_IN_ROOM'
  | 'SEAT_TAKEN'
  | 'INVALID_STATE'
  | 'VERSION_CONFLICT'
  | 'OUT_OF_TURN'
  | 'INVALID_ACTION'
  | 'DISCONNECTED'
  | 'TRANSACTION_ABORTED'
  | 'EXTERNAL_AUTHORITY_REQUIRED'
  | 'UNKNOWN';

export interface SyncActionResult<T = GameState> {
  ok: boolean;
  code?: LudoSyncErrorCode;
  error?: string;
  duplicate?: boolean;
  data?: T;
  events?: LastActionEvent[];
  version?: number;
}

export interface SyncSeat {
  seatIndex: number;
  color: PlayerColor;
  team: TeamId;
  playerId: string | null;
  name: string | null;
  avatarId: string | null;
  isHost: boolean;
  isBot: boolean;
  ready: boolean;
  connected: boolean;
  autoPlay?: boolean;
  diceSkinId?: string;
  tokenSkinId?: string;
}

export type SyncRoomStatus = 'lobby' | 'playing' | 'finished';

export interface SyncRoomSnapshot {
  roomId: string;
  inviteCode?: string;
  mode: GameMode;
  ruleSet: BoardVariant;
  playerCount: 2 | 4;
  turnDurationSec: number;
  status: SyncRoomStatus;
  hostPlayerId: string;
  seats: SyncSeat[];
  gameState: GameState | null;
  version: number;
  updatedAt: number;
}

export interface SyncEmojiEvent {
  fromColor: PlayerColor;
  fromPlayerId: string;
  fromName: string;
  emoji: string;
  timestamp: number;
}

export interface SyncPlayerJoinInput {
  name: string;
  avatarId: string;
  preferredColor?: PlayerColor;
  diceSkinId?: string;
  tokenSkinId?: string;
}

export interface SyncStartMatchOptions {
  allowPartialWithBots?: boolean;
  botDifficulty?: BotDifficulty;
  requireAllHumansReady?: boolean;
  turnDurationMs?: number;
  customGameConfig?: Partial<Pick<GameConfig, 'mode' | 'ruleSet' | 'playerCount' | 'botDifficulty' | 'turnDurationMs'>>;
}

export interface SyncSubscriptionHandlers {
  onRoom?: (room: SyncRoomSnapshot | null) => void;
  onGameState?: (state: GameState | null, version: number) => void;
  onEmoji?: (event: SyncEmojiEvent) => void;
  onError?: (error: Error) => void;
}

export interface SyncUnsubscribe {
  (): void;
}

/**
 * Unified backend-independent interface that any host website or UI layer consumes.
 * Neither the engine nor the UI needs to know how rooms or moves are transported.
 */
export interface LudoSyncAdapter {
  readonly kind: string;

  /** Returns the authenticated user's stable ID (e.g. Firebase auth.currentUser.uid), or null. */
  getCurrentUserId(): string | null;

  /** Subscribes to live room, seats, Ready status, gameState, and optional emoji reactions. */
  subscribeRoom(roomId: string, handlers: SyncSubscriptionHandlers): SyncUnsubscribe;

  /** Reads the latest room snapshot once (useful on initial load or reconnect). */
  getRoom(roomId: string): Promise<SyncRoomSnapshot | null>;

  /** Atomically claims an available seat (or restores the caller's existing seat). */
  joinSeat(roomId: string, player: SyncPlayerJoinInput): Promise<SyncActionResult<SyncRoomSnapshot>>;

  /** Releases caller's seat in lobby or marks caller disconnected during an active match. */
  leaveRoom(roomId: string): Promise<SyncActionResult<SyncRoomSnapshot | null>>;

  /** Restores caller's existing seat, color, and active game state after disconnect. */
  reconnectRoom(roomId: string): Promise<SyncActionResult<SyncRoomSnapshot>>;

  /** Updates caller's Ready flag while in the lobby. */
  setReady(roomId: string, ready: boolean): Promise<SyncActionResult<SyncRoomSnapshot>>;

  /** Updates caller's connection presence flag without destroying match state. */
  setConnected(roomId: string, connected: boolean): Promise<SyncActionResult<SyncRoomSnapshot>>;

  /** Host starts the match; optionally fills empty seats with bots and enforces Ready checks. */
  startMatch(roomId: string, options?: SyncStartMatchOptions): Promise<SyncActionResult<SyncRoomSnapshot>>;

  /** Executes an authoritative dice roll guarded by expectedVersion and idempotent actionId. */
  rollDice(
    roomId: string,
    params: { actionId: string; expectedVersion: number; forcedValue?: number }
  ): Promise<SyncActionResult<GameState>>;

  /** Executes an authoritative token move guarded by expectedVersion and idempotent actionId. */
  moveToken(
    roomId: string,
    params: { tokenId: number; rollId?: string; actionId: string; expectedVersion: number }
  ): Promise<SyncActionResult<GameState>>;

  /** Acknowledges transient THREE_SIXES_LOST state and advances to next player atomically. */
  ackTripleSixLoss(
    roomId: string,
    params: { actionId: string; expectedVersion: number }
  ): Promise<SyncActionResult<GameState>>;

  /** Applies turn timeout transition (enables persistent AUTO PLAY without forfeiting turn). */
  timeoutTurn(
    roomId: string,
    params: { actionId: string; expectedVersion: number }
  ): Promise<SyncActionResult<GameState>>;

  /** Toggles persistent AUTO PLAY for the authenticated caller's own seat. */
  setAutoPlay(roomId: string, enabled: boolean): Promise<SyncActionResult<GameState>>;

  /** Updates visual dice/token skins for the authenticated caller's own seat. */
  updatePlayerSkins(
    roomId: string,
    skins: { diceSkinId: string; tokenSkinId: string }
  ): Promise<SyncActionResult<GameState>>;

  /** Host starts a rematch keeping the same room seats and configuration. */
  rematch(
    roomId: string,
    options?: SyncStartMatchOptions & { actionId?: string }
  ): Promise<SyncActionResult<SyncRoomSnapshot>>;

  /** Broadcasts a lightweight emoji reaction if the host schema configures an emoji path. */
  sendEmoji(roomId: string, emoji: string): Promise<SyncActionResult<void>>;
}
