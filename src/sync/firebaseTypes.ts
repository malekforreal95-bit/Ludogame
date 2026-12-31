import type { GameState } from '../engine/types.ts';
import type { SyncEmojiEvent, SyncRoomSnapshot, SyncSeat } from './types.ts';

/**
 * Minimal zero-dependency structural types for Firebase Realtime Database (RTDB)
 * and Firebase Auth instances injected by the host website.
 *
 * This project intentionally does NOT install `firebase`, does NOT initialize a
 * Firebase app, and does NOT assume any database paths or field names.
 *
 * When integrating into your website, pass your already-initialized `db`, `auth`,
 * the matching SDK functions from `firebase/database`, and a `schema` mapper that
 * translates between your real Lobby structure and LUDO ENGINE's normalized types.
 */

export interface FirebaseAuthUserLike {
  uid: string;
  displayName?: string | null;
  photoURL?: string | null;
}

export interface FirebaseAuthLike {
  currentUser: FirebaseAuthUserLike | null;
}

/** Opaque reference object representing a Firebase RTDB Database instance. */
export type FirebaseDatabaseLike = object;

/** Opaque reference object representing a Firebase RTDB DatabaseReference. */
export type FirebaseDatabaseRefLike = object;

export interface FirebaseDataSnapshotLike<T = unknown> {
  exists(): boolean;
  val(): T | null;
}

export interface FirebaseTransactionResultLike<T = unknown> {
  committed: boolean;
  snapshot: FirebaseDataSnapshotLike<T>;
}

export interface FirebaseOnDisconnectLike {
  set(value: unknown): Promise<void>;
  update(values: Record<string, unknown>): Promise<void>;
  cancel(): Promise<void>;
}

/**
 * Modular SDK functions supplied directly from the host website's own
 * `firebase/database` import (compatible with Firebase JS SDK v9, v10, v11+).
 */
export interface FirebaseRealtimePrimitives {
  ref(db: FirebaseDatabaseLike, path?: string): FirebaseDatabaseRefLike;
  get(ref: FirebaseDatabaseRefLike): Promise<FirebaseDataSnapshotLike>;
  set(ref: FirebaseDatabaseRefLike, value: unknown): Promise<void>;
  update(ref: FirebaseDatabaseRefLike, values: Record<string, unknown>): Promise<void>;
  onValue(
    ref: FirebaseDatabaseRefLike,
    callback: (snapshot: FirebaseDataSnapshotLike) => void,
    cancelCallback?: (error: Error) => void
  ): () => void;
  runTransaction<T = unknown>(
    ref: FirebaseDatabaseRefLike,
    transactionUpdate: (currentData: T | null) => T | undefined
  ): Promise<FirebaseTransactionResultLike<T>>;
  onDisconnect?(ref: FirebaseDatabaseRefLike): FirebaseOnDisconnectLike;
  serverTimestamp?(): unknown;
}

/**
 * Host-supplied schema adapter mapping YOUR real Firebase RTDB paths and field
 * names to LUDO ENGINE's internal snapshot contract.
 *
 * ZERO paths or field names are hardcoded inside the adapter.
 */
export interface LudoLobbySchemaMapper<
  TRawRoom = unknown,
  TRawGameState = unknown,
  TRawEmoji = unknown,
> {
  /** Exact RTDB path for a Lobby / Room node (required). */
  getRoomPath(roomId: string): string;

  /**
   * Exact RTDB path where the serialized Ludo GameState lives (required).
   * May be a nested child of the room path OR a separate match node.
   */
  getGameStatePath(roomId: string): string;

  /** Optional RTDB path for a single player's presence / connection flag. */
  getPlayerConnectedPath?(roomId: string, playerId: string): string;

  /** Optional RTDB path for the latest emoji reaction event. */
  getEmojiPath?(roomId: string): string;

  /** Converts your raw RTDB room payload into a normalized SyncRoomSnapshot. */
  decodeRoom(rawRoom: TRawRoom | null, roomId: string): SyncRoomSnapshot | null;

  /**
   * Writes an updated normalized SyncRoomSnapshot back into your raw RTDB room shape.
   * Receives `previousRaw` so any extra host-specific fields (coins, chat, metadata,
   * tournament IDs, etc.) remain strictly preserved untouched!
   */
  encodeRoom(
    nextRoom: SyncRoomSnapshot,
    previousRaw: TRawRoom | null
  ): TRawRoom;

  /** Converts your raw RTDB game-state payload into a pure Ludo GameState. */
  decodeGameState(rawState: TRawGameState | null): GameState | null;

  /**
   * Encodes a pure Ludo GameState for storage in RTDB.
   * Receives `previousRaw` so any host-specific metadata stays preserved.
   */
  encodeGameState(
    nextState: GameState,
    previousRaw: TRawGameState | null
  ): TRawGameState;

  /** Optional encoder/decoder for emoji reactions if `getEmojiPath` is configured. */
  decodeEmoji?(rawEmoji: TRawEmoji | null): SyncEmojiEvent | null;
  encodeEmoji?(event: SyncEmojiEvent): TRawEmoji;

  /**
   * Optional seat patch helper when host updates a single seat field without
   * rewriting the room document (defaults to transactional encodeRoom).
   */
  encodeSeat?(seat: SyncSeat): unknown;
}

/**
 * Optional external authority hook if the host website executes moves via
 * Cloud Functions / backend API instead of client-side RTDB transactions.
 */
export interface ExternalActionDispatcher {
  rollDice?(roomId: string, params: { actionId: string; expectedVersion: number; forcedValue?: number }): Promise<unknown>;
  moveToken?(roomId: string, params: { tokenId: number; rollId?: string; actionId: string; expectedVersion: number }): Promise<unknown>;
  ackTripleSixLoss?(roomId: string, params: { actionId: string; expectedVersion: number }): Promise<unknown>;
  timeoutTurn?(roomId: string, params: { actionId: string; expectedVersion: number }): Promise<unknown>;
  setAutoPlay?(roomId: string, enabled: boolean): Promise<unknown>;
}

export interface FirebaseRealtimeAdapterConfig<
  TRawRoom = unknown,
  TRawGameState = unknown,
  TRawEmoji = unknown,
> {
  /** Pre-initialized Firebase Realtime Database instance from your website. */
  db: FirebaseDatabaseLike;
  /** Pre-initialized Firebase Auth instance from your website. */
  auth: FirebaseAuthLike;
  /** Modular `firebase/database` functions injected from your website bundle. */
  rtdb: FirebaseRealtimePrimitives;
  /** Host-defined path & field mapper (zero hardcoded paths or field names). */
  schema: LudoLobbySchemaMapper<TRawRoom, TRawGameState, TRawEmoji>;
  /**
   * Authority mode for gameplay mutations:
   *  - `'transaction'` (default): executes pure `src/engine` validation inside atomic RTDB `runTransaction`.
   *  - `'external'`: delegates move/roll mutations to your backend/Cloud Functions via `externalDispatcher`.
   */
  authorityMode?: 'transaction' | 'external';
  externalDispatcher?: ExternalActionDispatcher;
  /** Optional clock provider (defaults to `() => Date.now()`). */
  now?: () => number;
}
