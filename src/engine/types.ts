export type PlayerColor = 'red' | 'yellow' | 'green' | 'blue';

export type GameMode = 'classic' | 'teams';

export type BoardVariant = 'classic' | 'arrow';

export type ExtraRollReason = 'SIX' | 'CAPTURE' | 'HOME' | 'ARROW';

export type PlayerCount = 2 | 4;

export type BotDifficulty = 'easy' | 'normal' | 'hard' | 'expert';

export type PlayStyle = 'bots' | 'friends';

export type TeamId = 1 | 2;

export type ArrowDirection = 'up' | 'down' | 'left' | 'right';

export type GridCoord = {
  col: number;
  row: number;
};

export type Point2D = {
  x: number;
  y: number;
};

export type TrackCell = {
  index: number;
  col: number;
  row: number;
  prevIndex: number;
  nextIndex: number;
  arrowDir: ArrowDirection;
  startColor: PlayerColor | null;
  homeEntryColor: PlayerColor | null;
  isSafe: boolean;
  isStar: boolean;
  zone: 'outer';
};

export type TokenZone = 'yard' | 'outer' | 'home_col' | 'goal';

export interface TokenState {
  id: number; // 0..3 per player
  color: PlayerColor;
  /**
   * -1: inside home yard
   * 0..50: on outer track (distance traveled from own start index)
   * 51..55: inside own 5-cell colored home column
   * 56: finished inside center goal triangle
   */
  steps: number;
  finished: boolean;
}

export interface PlayerStats {
  rolls: number;
  sixes: number;
  tripleSixesLost: number;
  captures: number;
  capturedByOthers: number;
  tokensFinished: number;
}

export interface PlayerState {
  id: string;
  name: string;
  avatarId: string;
  color: PlayerColor;
  team: TeamId;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  /** Persistent smart AUTO PLAY flag (stays ON across turns until manually disabled). */
  autoPlay?: boolean;
  diceSkinId?: string;
  tokenSkinId?: string;
  tokens: TokenState[];
  stats: PlayerStats;
}

export type TurnPhase =
  | 'AWAITING_ROLL'
  | 'AWAITING_MOVE' // Player must choose a legal token to move by the single locked diceValue
  | 'THREE_SIXES_LOST' // Transient lock after cancelling 3rd consecutive 6 (prior moves kept)
  | 'GAME_OVER';

export interface ArrowMoveMeta {
  id: string;
  kind: 'main' | 'home_entry';
  fromTrackIndex: number;
  toSteps: number;
  fromPoint: Point2D;
  toPoint: Point2D;
  waypoints: Point2D[];
}

export interface MoveOption {
  tokenId: number;
  color: PlayerColor;
  fromSteps: number;
  preArrowSteps: number;
  toSteps: number;
  isExitFromYard: boolean;
  willCapture: boolean;
  capturedTargets: Array<{ color: PlayerColor; tokenId: number }>;
  willFinish: boolean;
  landsOnSafe: boolean;
  landsInHomeColumn: boolean;
  arrowTriggered: ArrowMoveMeta | null;
  pathCoords: Point2D[]; // canonical cell centers from start to destination (inclusive of intermediate steps & arrow curve)
}

export interface DiceRollRecord {
  color: PlayerColor;
  value: number;
  consecutiveSixes: number;
  triggeredTripleSixLoss: boolean;
  timestamp: number;
}

export type DiceResultStatus = 'available' | 'consumed' | 'cancelled';

export interface AccumulatedRoll {
  id: string;
  value: number;
  owner: PlayerColor;
  status: DiceResultStatus;
  used: boolean;
  turnNumber: number;
  rollIndex: number;
  sequenceIndex: number;
  timestamp: number;
}

export interface TurnRollRecord {
  rollIndex: number;
  rollId?: string;
  value: number;
  moved: boolean;
  tokenId?: number;
  fromSteps?: number;
  toSteps?: number;
  captured?: Array<{ color: PlayerColor; tokenId: number }>;
  timestamp: number;
}

export interface TurnSnapshotPlayer {
  tokens: TokenState[];
  captures: number;
  capturedByOthers: number;
  tokensFinished: number;
}

export interface TurnStartSnapshot {
  turnNumber: number;
  actor: PlayerColor;
  players: Record<PlayerColor, TurnSnapshotPlayer | null>;
}

export interface RolledBackToken {
  color: PlayerColor;
  tokenId: number;
  fromSteps: number;
  toSteps: number;
}

export interface LastActionEvent {
  type:
    | 'ROLL'
    | 'CHOOSE_MOVE'
    | 'CHOOSE_ROLL_AGAIN'
    | 'MOVE'
    | 'CAPTURE'
    | 'TRIPLE_SIX_LOST'
    | 'TURN_TIMEOUT'
    | 'AUTO_PLAY_CHANGED'
    | 'GAME_START'
    | 'WIN'
    | 'TURN_PASS';
  actor: PlayerColor;
  autoPlay?: boolean;
  diceValue?: number;
  accumulatedTotal?: number;
  currentTurnRolls?: number[];
  rollId?: string;
  tokenId?: number;
  fromSteps?: number;
  preArrowSteps?: number;
  toSteps?: number;
  pathCoords?: Point2D[];
  arrowTriggered?: ArrowMoveMeta | null;
  extraRollReasons?: ExtraRollReason[];
  captured?: Array<{ color: PlayerColor; tokenId: number }>;
  rolledBackTokens?: RolledBackToken[];
  finishedToken?: boolean;
  reason?: string;
  timestamp: number;
}

export const DEFAULT_TURN_DURATION_MS = 20000;
export const MIN_TURN_DURATION_SEC = 10;
export const MAX_TURN_DURATION_SEC = 60;

export interface GameState {
  version: number; // Monotonically increasing sequence number
  mode: GameMode;
  ruleSet: BoardVariant;
  playerCount: PlayerCount;
  botDifficulty: BotDifficulty;
  players: Record<PlayerColor, PlayerState | null>;
  turnOrder: PlayerColor[];
  currentTurnIndex: number;
  currentTurn: PlayerColor;
  phase: TurnPhase;
  diceValue: number | null;
  lastRollValue: number | null;
  accumulatedTotal: number;
  consecutiveSixes: number;
  rollSequenceIndex: number;
  pendingExtraRoll: boolean;
  availableRolls: AccumulatedRoll[];
  currentTurnRolls: number[];
  currentTurnRollRecords: TurnRollRecord[];
  turnStartSnapshot: TurnStartSnapshot;
  turnDurationMs: number;
  turnStartedAt: number;
  turnEndsAt: number;
  turnNumber: number;
  rollHistory: DiceRollRecord[];
  winnerColor: PlayerColor | null;
  winnerTeam: TeamId | null;
  lastEvent: LastActionEvent | null;
  processedActionIds: string[];
  startedAt: number;
  endedAt: number | null;
}

export interface GameConfig {
  mode: GameMode;
  ruleSet?: BoardVariant;
  playerCount: PlayerCount;
  botDifficulty: BotDifficulty;
  turnDurationMs?: number;
  seatAssignments: Array<{
    id: string;
    name: string;
    avatarId: string;
    color: PlayerColor;
    isBot: boolean;
    isHost: boolean;
    connected: boolean;
    diceSkinId?: string;
    tokenSkinId?: string;
  }>;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
  state: GameState;
  events: LastActionEvent[];
  moveOption?: MoveOption;
  duplicate?: boolean;
}

export interface RoomSeatInfo {
  seatIndex: number;
  color: PlayerColor;
  team: TeamId;
  playerId: string | null;
  name: string | null;
  avatarId: string | null;
  isHost: boolean;
  isBot: boolean;
  connected: boolean;
  diceSkinId?: string;
  tokenSkinId?: string;
}

export interface RoomSnapshot {
  roomId: string;
  inviteCode: string;
  mode: GameMode;
  ruleSet: BoardVariant;
  playerCount: PlayerCount;
  turnDurationSec: number;
  status: 'lobby' | 'playing' | 'finished';
  hostPlayerId: string;
  seats: RoomSeatInfo[];
  gameState: GameState | null;
  version: number;
  updatedAt: number;
}

export type WSClientMessage =
  | { type: 'ping' }
  | {
      type: 'create_room';
      playerName: string;
      avatarId: string;
      mode: GameMode;
      ruleSet?: BoardVariant;
      playerCount: PlayerCount;
      turnDurationSec?: number;
      diceSkinId?: string;
      tokenSkinId?: string;
      clientToken?: string;
    }
  | {
      type: 'join_room';
      inviteCode: string;
      playerName: string;
      avatarId: string;
      diceSkinId?: string;
      tokenSkinId?: string;
      clientToken?: string;
    }
  | {
      type: 'update_player_skins';
      diceSkinId: string;
      tokenSkinId: string;
    }
  | {
      type: 'reconnect_room';
      roomId: string;
      clientToken: string;
    }
  | {
      type: 'update_room_settings';
      mode: GameMode;
      ruleSet?: BoardVariant;
      playerCount: PlayerCount;
      turnDurationSec?: number;
    }
  | {
      type: 'start_room_game';
      allowPartialWithBots?: boolean;
      botDifficulty?: BotDifficulty;
    }
  | { type: 'leave_room' }
  | { type: 'cancel_room' }
  | {
      type: 'game_roll_dice';
      actionId: string;
      expectedVersion: number;
    }
  | {
      type: 'game_choose_move';
      actionId: string;
      expectedVersion: number;
    }
  | {
      type: 'game_choose_roll_again';
      actionId: string;
      expectedVersion: number;
    }
  | {
      type: 'game_move_token';
      actionId: string;
      expectedVersion: number;
      tokenId: number;
      rollId?: string;
    }
  | {
      type: 'game_ack_triple_six';
      actionId: string;
      expectedVersion: number;
    }
  | {
      type: 'game_rematch';
      actionId: string;
    }
  | {
      type: 'set_auto_play';
      enabled: boolean;
    }
  | {
      type: 'chat_emoji';
      emoji: string;
    };

export type WSServerMessage =
  | { type: 'pong'; serverTime: number }
  | { type: 'error'; code: string; message: string }
  | {
      type: 'room_joined';
      room: RoomSnapshot;
      yourPlayerId: string;
      yourColor: PlayerColor;
      clientToken: string;
      serverTime?: number;
    }
  | { type: 'room_updated'; room: RoomSnapshot }
  | { type: 'room_cancelled'; roomId: string; reason: string }
  | {
      type: 'game_state_sync';
      room: RoomSnapshot;
      state: GameState;
      events: LastActionEvent[];
      serverTime?: number;
    }
  | {
      type: 'chat_emoji_broadcast';
      fromColor: PlayerColor;
      fromName: string;
      emoji: string;
      timestamp: number;
    };
