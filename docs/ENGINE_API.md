# LUDO ENGINE — API & Protocol Reference

All core game logic is exported from the single zero-dependency entry point:

```ts
import { ... } from './src/engine/index.ts';
```

The engine is **100% pure TypeScript/ESM** — it has zero imports from React, DOM, Three.js, Express, WebSocket, or any hosting platform SDK. Every action returns a new immutable `GameState` plus structured `LastActionEvent[]` events.

---

## 1. Core Lifecycle & Action API (`GameStateManager.ts`)

### `createInitialGameState(config: GameConfig): GameState`
Creates a fresh match state with validated seats, teams, rule set (`'classic' | 'arrow'`), player count (`2 | 4`), bot difficulty (`'easy' | 'normal' | 'hard' | 'expert'`), and clamped turn duration (`10s..60s`).

### `performRollDice(state, actor, options?): ActionResult`
- Validates turn ownership, phase (`AWAITING_ROLL`), duplicate `actionId`, and optional `expectedVersion`.
- Appends an **independent** roll record (`AccumulatedRoll`) to `state.availableRolls` with unique `id`, `owner`, `status: 'available'`, and `used: false`.
- Rolls are **never automatically summed**.
- Rolling three consecutive sixes cancels unspent rolls in that turn while preserving prior captures/progress and transitions to `THREE_SIXES_LOST`.
- `options.forcedValue` (`1..6`) is supported for deterministic testing.

### `performMoveToken(state, actor, tokenId, options?): ActionResult`
- Validates `actor`, `tokenId`, `rollId` ownership, legality, duplicate `actionId`, and optional `expectedVersion`.
- Marks only the spent `rollId` as `consumed` (`used: true`), keeping any remaining available rolls intact.
- Evaluates:
  - Yard exit (requires `6`, lands on step `0`)
  - Exact goal arrival (step `56`, awards bonus roll `HOME`)
  - Arrow Mode shortcuts (shared main arrows & color-specific home-entry arrows, awarding bonus roll `ARROW`)
  - Dynamic Stack Protection & Capture (see Section 3)
  - Win condition (`classic` or `2v2 teams`)

### `performAcknowledgeTripleSixLoss(state, options?): ActionResult`
Finalizes the transient `THREE_SIXES_LOST` state and passes control cleanly to the next player.

### `performTurnTimeout(state, options?): ActionResult`
Enables persistent `autoPlay` for the timed-out human player without forfeiting the turn.

### `setPlayerAutoPlay(state, color, enabled): ActionResult`
Persists smart `AUTO PLAY` ON/OFF across turns until explicitly toggled OFF.

### `setPlayerConnection(state, color, connected): GameState`
Updates player connectivity flag (used during WebSocket disconnect/reconnect).

### `updatePlayerSkins(state, color, diceSkinId, tokenSkinId): GameState`
Updates visual skin IDs for human players only (bots remain locked to default skins).

---

## 2. Query, Geometry & AI Helpers

| Function | Source | Purpose |
| :--- | :--- | :--- |
| `getLegalMovesForPlayer(state, color, diceValue)` | `TokenMovementEngine.ts` | Returns all legal `MoveOption[]` for one roll value |
| `getUnusedRollsForPlayer(state, color)` | `TokenMovementEngine.ts` | Returns independent unconsumed `AccumulatedRoll[]` owned by `color` |
| `isTokenProtectedByStack(players, token)` | `CaptureEngine.ts` | Returns `true` when 2+ same-color tokens occupy the same non-goal outer square |
| `findCapturableTokens(players, moverColor, trackIndex)` | `CaptureEngine.ts` | Enforces safe squares, team immunity, and stack protection |
| `chooseBestMoveFromPool(state, difficulty?)` | `BotAI.ts` | Evaluates optimal `(rollId, MoveOption)` across the current turn's independent roll pool |
| `isTrackIndexSafe(trackIndex)` | `SafeZoneManager.ts` | Checks the 8 safe squares (4 starts + 4 stars) |
| `getRuleConfig(ruleSet)` | `RulesConfig.ts` | Returns immutable config for `'classic'` or `'arrow'` |
| `transformPointToView(pt, viewerColor)` | `MirrorTransform.ts` | Rotates canonical board coordinates so viewer always sits at bottom-left |
| `getColorAtScreenCorner(corner, viewerColor)` | `MirrorTransform.ts` | Maps `'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'` to exact `PlayerColor` |
| `resolveTokenLocation(color, tokenId, steps)` | `BoardCoordinates.ts` | Maps canonical step (`-1..56`) to board point & zone |
| `getStackPlacement(index, count)` | `BoardCoordinates.ts` | Computes neat non-clipping offsets for 1..8 overlapping tokens |
| `checkWinCondition(state)` | `WinConditionManager.ts` | Evaluates Classic (4 finished) or 2v2 Teams (8 finished) victory |

---

## 3. Rules & State Guarantees

1. **Single Source of Truth:** All clients and bots consume the same `GameState`. JSON serialization (`JSON.parse(JSON.stringify(state))`) preserves full match state for storage, cloud saves, or reconnects.
2. **Independent Multi-Roll Pool:** Every roll creates a separate record inside `state.availableRolls` with `owner`, `status`, and `used`.
3. **Dynamic Stack Protection:** 2, 3, or 4 same-color tokens on the same square are protected from enemy capture. Mixed-color tokens never protect each other. Moving a token out of a 2-token stack immediately removes protection from the remaining lone token.
4. **Idempotency & Version Guards:** Duplicate `actionId` calls return `{ ok: true, duplicate: true }` without mutating state; stale `expectedVersion` calls are rejected cleanly.

---

## 4. Multiplayer WebSocket Protocol (`/ws`)

Implemented in `server.ts` and `server/roomManager.ts` (standard `express` + `ws`).

### Client → Server (`WSClientMessage`)
- `ping`
- `create_room` (`playerName`, `avatarId`, `mode`, `ruleSet?`, `playerCount`, `turnDurationSec?`, `diceSkinId?`, `tokenSkinId?`, `clientToken?`)
- `join_room` (`inviteCode`, `playerName`, `avatarId`, `diceSkinId?`, `tokenSkinId?`, `clientToken?`)
- `reconnect_room` (`roomId`, `clientToken`)
- `update_room_settings`, `start_room_game`, `leave_room`, `cancel_room`
- `game_roll_dice` (`actionId`, `expectedVersion`)
- `game_move_token` (`actionId`, `expectedVersion`, `tokenId`, `rollId?`)
- `game_ack_triple_six` (`actionId`, `expectedVersion`)
- `game_rematch` (`actionId`)
- `update_player_skins` (`diceSkinId`, `tokenSkinId`)
- `set_auto_play` (`enabled`)
- `chat_emoji` (`emoji`)

### Server → Client (`WSServerMessage`)
- `pong` (`serverTime`)
- `room_joined` (`room`, `yourPlayerId`, `yourColor`, `clientToken`, `serverTime?`)
- `room_updated` (`room`)
- `room_cancelled` (`roomId`, `reason`)
- `game_state_sync` (`room`, `state`, `events`, `serverTime?`)
- `chat_emoji_broadcast` (`fromColor`, `fromName`, `emoji`, `timestamp`)
- `error` (`code`, `message`)

---

## 5. Audio & Skin Registries

- **Token Skins (`src/skins/tokenRegistry.ts`):** 5 extracted transparent PNG designs (`agaric`, `alarm`, `goldbar`, `scarekro`, `xmastrain`, 20 files total in `public/assets/tokens/`). Dynamic registration via `registerTokenSkin()`.
- **Dice Skins (`src/skins/diceRegistry.ts`):** 3D procedural skins (`classic`, `caravan`, `royal-gold`) rendered via a single shared offscreen WebGL context with automatic 2D canvas fallback.
- **Audio (`src/utils/soundEngine.ts`):** Real recorded CC0 Foley MP3 files served from `public/assets/audio/` with independent dice/token volumes and mute state.
- **Endpoint Portability (`src/config/assetPaths.ts`):** Supports `VITE_ASSET_BASE_URL`, `VITE_WS_URL`, and runtime `configureEngineEndpoints({ assetBaseUrl, wsUrl })`.
