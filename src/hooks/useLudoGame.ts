import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveWebSocketUrl } from '../config/assetPaths.ts';
import {
  DEFAULT_TURN_DURATION_MS,
  STEPS_GOAL,
  chooseBestMoveFromPool,
  clampTurnDurationMs,
  createInitialGameState,
  performAcknowledgeTripleSixLoss,
  performMoveToken,
  performRollDice,
  performTurnTimeout,
  resolveTokenLocation,
  setPlayerAutoPlay,
  updatePlayerSkins,
  updateTurnDuration,
} from '../engine/index.ts';
import {
  computeSelectionView,
  resolveRollTapDecision,
  resolveTokenTapDecision,
} from '../utils/diceSelection.ts';
import {
  DEFAULT_TOKEN_SKIN_ID,
  getDiceSkin,
  getTokenSkin,
  loadPlayerCustomization,
  savePlayerCustomization,
  type PlayerCustomization,
} from '../skins/index.ts';
import type {
  ArrowMoveMeta,
  BoardVariant,
  BotDifficulty,
  GameMode,
  GameState,
  LastActionEvent,
  PlayerColor,
  PlayerCount,
  RoomSnapshot,
  WSClientMessage,
  WSServerMessage,
} from '../engine/types.ts';
import type {
  AnimatedTokenOverride,
  CaptureBurstEffect,
  WinningTokenBurstEffect,
} from '../components/LudoBoard.tsx';
import { DICE_ROLL_ANIM_MS } from '../components/Dice3D.tsx';
import { soundEngine } from '../utils/soundEngine.ts';

const RECONNECT_KEY = 'ludo_engine_session_v1';
const TURN_DURATION_STORAGE_KEY = 'ludo_engine_turn_duration_sec_v1';

function loadTurnDurationSec(): number {
  const fallback = Math.round(DEFAULT_TURN_DURATION_MS / 1000);
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(TURN_DURATION_STORAGE_KEY);
    if (!raw) return fallback;
    return Math.round(clampTurnDurationMs(Number(raw) * 1000) / 1000);
  } catch {
    return fallback;
  }
}

interface StoredSession {
  roomId: string;
  clientToken: string;
  inviteCode: string;
}

function makeActionId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function buildDemoBoardState(): GameState {
  return createInitialGameState({
    mode: 'teams',
    ruleSet: 'classic',
    playerCount: 4,
    botDifficulty: 'normal',
    seatAssignments: [
      { id: 'demo-r', name: 'Malek', avatarId: 'malek', color: 'red', isBot: false, isHost: true, connected: true },
      { id: 'demo-y', name: 'Lina', avatarId: 'lina', color: 'yellow', isBot: true, isHost: false, connected: true },
      { id: 'demo-g', name: 'Khaled', avatarId: 'khaled', color: 'green', isBot: true, isHost: false, connected: true },
      { id: 'demo-b', name: 'Nour', avatarId: 'nour', color: 'blue', isBot: true, isHost: false, connected: true },
    ],
  });
}

function buildBotSeats(
  playerName: string,
  playerCount: PlayerCount,
  skins: PlayerCustomization
) {
  const base = [
    {
      id: 'local-red',
      name: playerName,
      avatarId: 'malek',
      color: 'red' as PlayerColor,
      isBot: false,
      isHost: true,
      connected: true,
      diceSkinId: getDiceSkin(skins.diceSkinId).id,
      tokenSkinId: getTokenSkin(skins.tokenSkinId).id,
    },
    {
      id: 'bot-yellow',
      name: 'Lina',
      avatarId: 'lina',
      color: 'yellow' as PlayerColor,
      isBot: true,
      isHost: false,
      connected: true,
      diceSkinId: 'classic',
      tokenSkinId: DEFAULT_TOKEN_SKIN_ID,
    },
  ];
  if (playerCount === 4) {
    base.push(
      {
        id: 'bot-green',
        name: 'Khaled',
        avatarId: 'khaled',
        color: 'green' as PlayerColor,
        isBot: true,
        isHost: false,
        connected: true,
        diceSkinId: 'classic',
        tokenSkinId: DEFAULT_TOKEN_SKIN_ID,
      },
      {
        id: 'bot-blue',
        name: 'Nour',
        avatarId: 'nour',
        color: 'blue' as PlayerColor,
        isBot: true,
        isHost: false,
        connected: true,
        diceSkinId: 'classic',
        tokenSkinId: DEFAULT_TOKEN_SKIN_ID,
      }
    );
  }
  return base;
}

export type AppScreenMode = 'new_game' | 'lobby' | 'playing';

export interface BannerState {
  title: string;
  subtitle?: string;
  tone: 'gold' | 'danger';
}

export function useLudoGame() {
  const [screen, setScreen] = useState<AppScreenMode>('new_game');
  const [isMultiplayer, setIsMultiplayer] = useState(false);
  const [gameState, setGameState] = useState<GameState>(() => buildDemoBoardState());
  const [viewerColor, setViewerColor] = useState<PlayerColor>('red');
  const [localPlayerId, setLocalPlayerId] = useState<string>('local-red');
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  // Animation & FX state
  const [rollingColor, setRollingColor] = useState<PlayerColor | null>(null);
  const [displayedDice, setDisplayedDice] = useState<Record<PlayerColor, number>>({
    red: 6,
    yellow: 1,
    green: 1,
    blue: 1,
  });
  const [animatedToken, setAnimatedToken] = useState<AnimatedTokenOverride | null>(null);
  const [isAnimatingMove, setIsAnimatingMove] = useState(false);
  const [selectedMoveLock, setSelectedMoveLock] = useState(false);
  const [explicitlySelectedRollId, setExplicitlySelectedRollId] = useState<string | null>(null);
  const [selectedTokenKey, setSelectedTokenKey] = useState<string | null>(null);
  const [captureBursts, setCaptureBursts] = useState<CaptureBurstEffect[]>([]);
  const [winningTokenBursts, setWinningTokenBursts] = useState<WinningTokenBurstEffect[]>([]);
  const [banner, setBanner] = useState<BannerState | null>(null);
  const [recentEmojis, setRecentEmojis] = useState<Partial<Record<PlayerColor, { emoji: string; id: number }>>>({});
  const [initialInviteCode, setInitialInviteCode] = useState<string>('');
  const [turnDurationSec, setTurnDurationSecState] = useState<number>(() => loadTurnDurationSec());
  const [remainingSec, setRemainingSec] = useState<number>(() => loadTurnDurationSec());
  const [customization, setCustomization] = useState<PlayerCustomization>(() =>
    loadPlayerCustomization('local-player')
  );

  const wsRef = useRef<WebSocket | null>(null);
  const gameStateRef = useRef<GameState>(gameState);
  const isAnimatingRef = useRef(false);
  const moveLockRef = useRef(false);
  const rollLockRef = useRef(false);
  const timersRef = useRef<number[]>([]);
  const botTimerRef = useRef<number | null>(null);
  const autoMoveTimerRef = useRef<number | null>(null);
  const tripleSixTimerRef = useRef<number | null>(null);
  const serverClockOffsetRef = useRef<number>(0);
  const timeoutFiredForVersionRef = useRef<number>(-1);
  const celebratedFinishKeysRef = useRef<Set<string>>(new Set());
  const playedCaptureKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    isAnimatingRef.current = isAnimatingMove;
  }, [isAnimatingMove]);

  const scheduleTimeout = useCallback((fn: () => void, ms: number): number => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((t) => t !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  const clearAutoMoveTimer = useCallback(() => {
    if (autoMoveTimerRef.current !== null) {
      window.clearTimeout(autoMoveTimerRef.current);
      autoMoveTimerRef.current = null;
    }
  }, []);

  const clearAllTimers = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
    if (botTimerRef.current !== null) {
      window.clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    clearAutoMoveTimer();
    if (tripleSixTimerRef.current !== null) {
      window.clearTimeout(tripleSixTimerRef.current);
      tripleSixTimerRef.current = null;
    }
  }, [clearAutoMoveTimer]);

  const showBanner = useCallback(
    (next: BannerState, durationMs = 1650) => {
      setBanner(next);
      scheduleTimeout(() => {
        setBanner((curr) => (curr === next ? null : curr));
      }, durationMs);
    },
    [scheduleTimeout]
  );

  const playWinningTokenBurst = useCallback(
    (color: PlayerColor, tokenId: number) => {
      const finishKey = `${color}:${tokenId}`;
      if (celebratedFinishKeysRef.current.has(finishKey)) return;
      celebratedFinishKeysRef.current.add(finishKey);
      const loc = resolveTokenLocation(color, tokenId, STEPS_GOAL);
      const id = `win-tok-${Date.now()}-${Math.random()}`;
      setWinningTokenBursts((prev) => [...prev, { id, canonicalPoint: loc.center, color }]);
      scheduleTimeout(() => {
        setWinningTokenBursts((prev) => prev.filter((b) => b.id !== id));
      }, 1150);
    },
    [scheduleTimeout]
  );

  const animateTokenPath = useCallback(
    (
      color: PlayerColor,
      tokenId: number,
      pathCoords: Array<{ x: number; y: number }>,
      onComplete: () => void,
      arrowTriggered: ArrowMoveMeta | null = null
    ) => {
      if (pathCoords.length === 0 && !arrowTriggered) {
        moveLockRef.current = false;
        setSelectedMoveLock(false);
        onComplete();
        return;
      }
      setIsAnimatingMove(true);
      const key = `${color}:${tokenId}`;
      const stepDuration = pathCoords.length > 5 ? 92 : 120;

      // Stage 1: Step-by-step arrival at arrow tail (or final cell in Classic)
      pathCoords.forEach((pt, idx) => {
        scheduleTimeout(() => {
          soundEngine.playTokenHop(idx);
          setAnimatedToken({
            key,
            canonicalPoint: pt,
            hopHeight: 1,
            scaleBoost: 1.12,
            phase: 'hop',
            opacity: 1,
          });
          scheduleTimeout(() => {
            setAnimatedToken({
              key,
              canonicalPoint: pt,
              hopHeight: 0,
              scaleBoost: 1,
              phase: 'hop',
              opacity: 1,
            });
          }, Math.round(stepDuration * 0.54));
        }, idx * stepDuration);
      });

      const stage1EndMs = pathCoords.length * stepDuration;

      if (arrowTriggered) {
        // Stage 2: Smooth disappearance at arrow tail (`fromPoint`) — no sliding through intermediate pixels
        const fadeOutStartMs = stage1EndMs + 25;
        const fadeOutSteps = [
          { t: 0, opacity: 1, scaleBoost: 1.0, hopHeight: 0 },
          { t: 45, opacity: 0.72, scaleBoost: 0.93, hopHeight: 0.04 },
          { t: 90, opacity: 0.4, scaleBoost: 0.85, hopHeight: 0.08 },
          { t: 135, opacity: 0.14, scaleBoost: 0.77, hopHeight: 0.1 },
          { t: 180, opacity: 0, scaleBoost: 0.72, hopHeight: 0.1 },
        ];
        fadeOutSteps.forEach((frame, fIdx) => {
          scheduleTimeout(() => {
            if (fIdx === 0) soundEngine.playArrowSlide();
            setAnimatedToken({
              key,
              canonicalPoint: arrowTriggered.fromPoint,
              hopHeight: frame.hopHeight,
              scaleBoost: frame.scaleBoost,
              phase: 'arrow_fade_out',
              opacity: frame.opacity,
            });
          }, fadeOutStartMs + frame.t);
        });

        // Stage 3: Smooth appearance & gentle settle at arrow destination (`toPoint`)
        const fadeInStartMs = fadeOutStartMs + 215;
        const fadeInSteps = [
          { t: 0, opacity: 0.08, scaleBoost: 0.76, hopHeight: 0.28 },
          { t: 60, opacity: 0.52, scaleBoost: 1.04, hopHeight: 0.2 },
          { t: 130, opacity: 0.92, scaleBoost: 1.12, hopHeight: 0.08 },
          { t: 205, opacity: 1.0, scaleBoost: 1.0, hopHeight: 0 },
        ];
        fadeInSteps.forEach((frame) => {
          scheduleTimeout(() => {
            setAnimatedToken({
              key,
              canonicalPoint: arrowTriggered.toPoint,
              hopHeight: frame.hopHeight,
              scaleBoost: frame.scaleBoost,
              phase: 'arrow_fade_in',
              opacity: frame.opacity,
            });
          }, fadeInStartMs + frame.t);
        });

        const totalEndMs = fadeInStartMs + 265;
        scheduleTimeout(() => {
          setAnimatedToken(null);
          setIsAnimatingMove(false);
          moveLockRef.current = false;
          setSelectedMoveLock(false);
          onComplete();
        }, totalEndMs);
      } else {
        scheduleTimeout(() => {
          setAnimatedToken(null);
          setIsAnimatingMove(false);
          moveLockRef.current = false;
          setSelectedMoveLock(false);
          onComplete();
        }, stage1EndMs + 65);
      }
    },
    [scheduleTimeout]
  );

  const triggerRollFX = useCallback(
    (color: PlayerColor, authoritativeValue: number, onSettled: () => void) => {
      const owner = gameStateRef.current.players[color];
      const skinId = owner && !owner.isBot ? owner.diceSkinId ?? 'classic' : 'classic';
      const animMs = getDiceSkin(skinId).throwProfileBias?.durationMs ?? DICE_ROLL_ANIM_MS;
      setDisplayedDice((prev) => ({ ...prev, [color]: authoritativeValue }));
      setRollingColor(color);
      scheduleTimeout(() => {
        setRollingColor(null);
        onSettled();
      }, animMs);
    },
    [scheduleTimeout]
  );

  const applyServerEventsFX = useCallback(
    (events: LastActionEvent[], nextState: GameState) => {
      if (events.some((e) => e.type === 'GAME_START')) {
        celebratedFinishKeysRef.current.clear();
        playedCaptureKeysRef.current.clear();
        setWinningTokenBursts([]);
        moveLockRef.current = false;
        rollLockRef.current = false;
        clearAutoMoveTimer();
        setSelectedMoveLock(false);
        setExplicitlySelectedRollId(null);
        setSelectedTokenKey(null);
      }

      const playCaptureOnce = (ev: LastActionEvent) => {
        const dedupKey = `${ev.actor}:${ev.tokenId ?? 'x'}:${nextState.version}`;
        if (playedCaptureKeysRef.current.has(dedupKey)) return;
        playedCaptureKeysRef.current.add(dedupKey);
        soundEngine.playCapture();
      };

      const moveEv = events.find((e) => e.type === 'MOVE' && e.tokenId !== undefined && e.pathCoords);
      const captureEv = events.find((e) => e.type === 'CAPTURE' && e.captured && e.captured.length > 0);
      const winEv = events.find((e) => e.type === 'WIN');

      for (const ev of events) {
        if (ev.type === 'ROLL' && ev.diceValue !== undefined) {
          triggerRollFX(ev.actor, ev.diceValue, () => {});
        } else if (ev.type === 'TRIPLE_SIX_LOST') {
          soundEngine.playTripleSixLost();
          showBanner(
            {
              title: 'THREE SIXES!',
              subtitle: '3RD SIX CANCELLED',
              tone: 'danger',
            },
            1700
          );
        } else if (ev.type === 'MOVE' && ev.tokenId !== undefined && ev.pathCoords) {
          animateTokenPath(
            ev.actor,
            ev.tokenId,
            ev.pathCoords,
            () => {
              if (captureEv && captureEv.tokenId !== undefined) {
                playCaptureOnce(captureEv);
              }
              if (ev.finishedToken && ev.tokenId !== undefined) {
                soundEngine.playGoalFinish();
                playWinningTokenBurst(ev.actor, ev.tokenId);
              }
              if (winEv) {
                soundEngine.playVictory();
              }
            },
            ev.arrowTriggered ?? null
          );
        } else if (ev.type === 'CAPTURE' && ev.captured && ev.captured.length > 0 && !moveEv) {
          playCaptureOnce(ev);
        } else if (ev.type === 'WIN' && !moveEv) {
          soundEngine.playVictory();
        }
      }
    },
    [animateTokenPath, clearAutoMoveTimer, playWinningTokenBurst, showBanner, triggerRollFX]
  );

  // WebSocket Connection Helper
  const ensureSocket = useCallback(
    (onOpen?: (ws: WebSocket) => void) => {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        onOpen?.(wsRef.current);
        return;
      }
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore
        }
      }

      const ws = new WebSocket(resolveWebSocketUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
        setErrorMessage(null);
        onOpen?.(ws);
      };

      ws.onclose = () => {
        setWsConnected(false);
      };

      ws.onerror = () => {
        setWsConnected(false);
        setErrorMessage('Connection lost. Retrying...');
      };

      ws.onmessage = (evt) => {
        let msg: WSServerMessage;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }

        if (msg.type === 'error') {
          setErrorMessage(msg.message);
          moveLockRef.current = false;
          rollLockRef.current = false;
          setSelectedMoveLock(false);
          return;
        }

        if (msg.type === 'room_joined') {
          setErrorMessage(null);
          setIsMultiplayer(true);
          setRoom(msg.room);
          setLocalPlayerId(msg.yourPlayerId);
          setViewerColor(msg.yourColor);
          if (typeof msg.serverTime === 'number') {
            serverClockOffsetRef.current = msg.serverTime - Date.now();
          }
          if (typeof msg.room.turnDurationSec === 'number') {
            setTurnDurationSecState(msg.room.turnDurationSec);
          }
          try {
            const stored: StoredSession = {
              roomId: msg.room.roomId,
              clientToken: msg.clientToken,
              inviteCode: msg.room.inviteCode,
            };
            sessionStorage.setItem(RECONNECT_KEY, JSON.stringify(stored));
          } catch {
            // ignore storage errors
          }

          if (msg.room.gameState) {
            setGameState(msg.room.gameState);
            setScreen('playing');
          } else {
            setScreen('lobby');
          }
          return;
        }

        if (msg.type === 'room_updated') {
          setRoom(msg.room);
          if (typeof msg.room.turnDurationSec === 'number') {
            setTurnDurationSecState(msg.room.turnDurationSec);
          }
          if (msg.room.gameState) {
            setGameState(msg.room.gameState);
          }
          return;
        }

        if (msg.type === 'room_cancelled') {
          setRoom(null);
          setIsMultiplayer(false);
          setErrorMessage(msg.reason);
          setScreen('new_game');
          try {
            sessionStorage.removeItem(RECONNECT_KEY);
          } catch {
            // ignore
          }
          return;
        }

        if (msg.type === 'game_state_sync') {
          setRoom(msg.room);
          if (typeof msg.serverTime === 'number') {
            serverClockOffsetRef.current = msg.serverTime - Date.now();
          }
          // Ignore stale server snapshots whose version is lower than current state
          setGameState((prev) => {
            if (prev.version > msg.state.version && msg.events.length === 0) return prev;
            return msg.state;
          });
          setScreen('playing');
          if (msg.events.length > 0) {
            applyServerEventsFX(msg.events, msg.state);
          }
          return;
        }

        if (msg.type === 'chat_emoji_broadcast') {
          const emojiId = Date.now() + Math.random();
          setRecentEmojis((prev) => ({
            ...prev,
            [msg.fromColor]: { emoji: msg.emoji, id: emojiId },
          }));
          scheduleTimeout(() => {
            setRecentEmojis((prev) =>
              prev[msg.fromColor]?.id === emojiId ? { ...prev, [msg.fromColor]: undefined } : prev
            );
          }, 1650);
        }
      };
    },
    [applyServerEventsFX, scheduleTimeout]
  );

  const sendWS = useCallback((msg: WSClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  // Auto-read ?room=CODE invite URL or attempt reconnect on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    if (code) {
      setInitialInviteCode(code.toUpperCase());
      return;
    }

    try {
      const raw = sessionStorage.getItem(RECONNECT_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as StoredSession;
        if (parsed.roomId && parsed.clientToken) {
          ensureSocket((ws) => {
            ws.send(
              JSON.stringify({
                type: 'reconnect_room',
                roomId: parsed.roomId,
                clientToken: parsed.clientToken,
              })
            );
          });
        }
      }
    } catch {
      // ignore
    }

    return () => {
      clearAllTimers();
      wsRef.current?.close();
    };
  }, [clearAllTimers, ensureSocket]);

  // --- LOCAL BOT GAME ACTIONS ---
  const startBotGame = useCallback(
    (config: {
      playerName: string;
      playerCount: PlayerCount;
      mode: GameMode;
      ruleSet: BoardVariant;
      botDifficulty: BotDifficulty;
    }) => {
      clearAllTimers();
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      try {
        sessionStorage.removeItem(RECONNECT_KEY);
      } catch {
        // ignore
      }
      celebratedFinishKeysRef.current.clear();
      setWinningTokenBursts([]);
      setCaptureBursts([]);
      setIsMultiplayer(false);
      setRoom(null);
      setErrorMessage(null);
      setBanner(null);
      setAnimatedToken(null);
      setIsAnimatingMove(false);
      moveLockRef.current = false;
      rollLockRef.current = false;
      clearAutoMoveTimer();
      setSelectedMoveLock(false);
      setExplicitlySelectedRollId(null);
      setSelectedTokenKey(null);
      setRollingColor(null);
      setLocalPlayerId('local-red');
      setViewerColor('red'); // Local human player is always Red at bottom-left
      serverClockOffsetRef.current = 0;

      const nextState = createInitialGameState({
        mode: config.mode,
        ruleSet: config.ruleSet,
        playerCount: config.playerCount,
        botDifficulty: config.botDifficulty,
        turnDurationMs: turnDurationSec * 1000,
        seatAssignments: buildBotSeats(config.playerName, config.playerCount, customization),
      });

      setDisplayedDice({ red: 1, yellow: 1, green: 1, blue: 1 });
      setRemainingSec(turnDurationSec);
      setGameState(nextState);
      setScreen('playing');
    },
    [clearAllTimers, customization, turnDurationSec]
  );

  const runLocalRoll = useCallback(
    (actor: PlayerColor) => {
      const current = gameStateRef.current;
      if (isAnimatingRef.current || rollingColor !== null) return;
      const res = performRollDice(current, actor, { actionId: makeActionId('roll') });
      if (!res.ok) {
        rollLockRef.current = false;
        return;
      }

      const rolled = res.events.find((e) => e.type === 'ROLL')?.diceValue ?? 1;
      triggerRollFX(actor, rolled, () => {
        rollLockRef.current = false;
        setGameState(res.state);
        if (res.state.phase === 'THREE_SIXES_LOST') {
          soundEngine.playTripleSixLost();
          showBanner(
            {
              title: 'THREE SIXES!',
              subtitle: '3RD SIX CANCELLED',
              tone: 'danger',
            },
            1700
          );
          tripleSixTimerRef.current = window.setTimeout(() => {
            const after = performAcknowledgeTripleSixLoss(gameStateRef.current, {
              actionId: makeActionId('ack666'),
            });
            if (after.ok) setGameState(after.state);
          }, 1680);
        }
      });
    },
    [rollingColor, showBanner, triggerRollFX]
  );

  const runLocalMoveToken = useCallback(
    (actor: PlayerColor, tokenId: number, rollId?: string) => {
      if (isAnimatingRef.current || rollingColor !== null) {
        moveLockRef.current = false;
        setSelectedMoveLock(false);
        return;
      }
      const res = performMoveToken(gameStateRef.current, actor, tokenId, {
        rollId,
        actionId: makeActionId('mv'),
      });
      if (!res.ok || !res.moveOption) {
        moveLockRef.current = false;
        setSelectedMoveLock(false);
        return;
      }

      const moveOpt = res.moveOption;
      animateTokenPath(
        actor,
        tokenId,
        moveOpt.pathCoords,
        () => {
          if (moveOpt.willCapture) {
            const dedupKey = `${actor}:${tokenId}:${res.state.version}`;
            if (!playedCaptureKeysRef.current.has(dedupKey)) {
              playedCaptureKeysRef.current.add(dedupKey);
              soundEngine.playCapture();
            }
          }
          if (moveOpt.willFinish) {
            soundEngine.playGoalFinish();
            playWinningTokenBurst(actor, tokenId);
          }
          setGameState(res.state);
          if (res.state.phase === 'GAME_OVER') {
            soundEngine.playVictory();
          }
        },
        moveOpt.arrowTriggered ?? null
      );
    },
    [animateTokenPath, playWinningTokenBurst, rollingColor]
  );

  // Automatic Local AI Scheduler (runs for bots AND real human players with persistent AUTO PLAY enabled)
  useEffect(() => {
    if (isMultiplayer || screen !== 'playing') return;
    if (isAnimatingMove || rollingColor !== null) return;
    if (gameState.phase === 'GAME_OVER' || gameState.phase === 'THREE_SIXES_LOST') return;

    const activePlayer = gameState.players[gameState.currentTurn];
    if (!activePlayer || (!activePlayer.isBot && !activePlayer.autoPlay)) return;

    const delay = gameState.phase === 'AWAITING_ROLL' ? 720 : 620;

    botTimerRef.current = window.setTimeout(() => {
      const s = gameStateRef.current;
      const p = s.players[s.currentTurn];
      if (!p || (!p.isBot && !p.autoPlay)) return;

      if (s.phase === 'AWAITING_ROLL') {
        runLocalRoll(s.currentTurn);
      } else if (s.phase === 'AWAITING_MOVE') {
        const best = chooseBestMoveFromPool(s, s.botDifficulty);
        if (best) runLocalMoveToken(s.currentTurn, best.option.tokenId, best.rollId);
      }
    }, delay);

    return () => {
      if (botTimerRef.current !== null) {
        window.clearTimeout(botTimerRef.current);
        botTimerRef.current = null;
      }
    };
  }, [
    gameState,
    isAnimatingMove,
    isMultiplayer,
    rollingColor,
    runLocalMoveToken,
    runLocalRoll,
    screen,
  ]);

  // Live Turn Countdown Timer (server-clock-synced in multiplayer; authoritative timeout in local Bot mode)
  useEffect(() => {
    if (screen !== 'playing' || gameState.phase === 'GAME_OVER' || gameState.phase === 'THREE_SIXES_LOST') {
      return;
    }

    const updateTick = () => {
      const approxServerNow = Date.now() + (isMultiplayer ? serverClockOffsetRef.current : 0);
      const msLeft = Math.max(0, gameStateRef.current.turnEndsAt - approxServerNow);
      setRemainingSec(msLeft / 1000);

      if (
        !isMultiplayer &&
        msLeft <= 0 &&
        !isAnimatingRef.current &&
        rollingColor === null &&
        timeoutFiredForVersionRef.current !== gameStateRef.current.version
      ) {
        const activeP = gameStateRef.current.players[gameStateRef.current.currentTurn];
        if (!activeP || activeP.isBot || activeP.autoPlay) return;
        timeoutFiredForVersionRef.current = gameStateRef.current.version;
        const res = performTurnTimeout(gameStateRef.current, {
          actionId: makeActionId('timeout'),
        });
        if (res.ok) {
          setGameState(res.state);
        }
      }
    };

    updateTick();
    const id = window.setInterval(updateTick, 150);
    return () => window.clearInterval(id);
  }, [gameState.phase, gameState.turnEndsAt, gameState.version, isMultiplayer, rollingColor, screen]);

  // Clear stale selection/glow/lock immediately whenever turn, phase, or roll version shifts out of AWAITING_MOVE
  useEffect(() => {
    rollLockRef.current = false;
    if (gameState.phase !== 'AWAITING_MOVE' || gameState.currentTurn !== viewerColor) {
      clearAutoMoveTimer();
      setExplicitlySelectedRollId(null);
      setSelectedTokenKey(null);
    }
  }, [clearAutoMoveTimer, gameState.currentTurn, gameState.phase, gameState.turnNumber, gameState.version, viewerColor]);

  const autoPlayEnabled = Boolean(gameState.players[viewerColor]?.autoPlay);

  useEffect(() => {
    if (autoPlayEnabled) {
      clearAutoMoveTimer();
      setExplicitlySelectedRollId(null);
      setSelectedTokenKey(null);
    }
  }, [autoPlayEnabled, clearAutoMoveTimer]);

  const selectionView = useMemo(
    () =>
      computeSelectionView({
        state: gameState,
        viewerColor,
        explicitlySelectedRollId,
        selectedTokenKey,
        locked: selectedMoveLock || isAnimatingMove,
        isRolling: rollingColor !== null,
        autoPlayEnabled,
      }),
    [
      autoPlayEnabled,
      explicitlySelectedRollId,
      gameState,
      isAnimatingMove,
      rollingColor,
      selectedMoveLock,
      selectedTokenKey,
      viewerColor,
    ]
  );

  // Sync the 3D die face readout when only 1 independent roll remains or a roll is armed
  useEffect(() => {
    if (rollingColor !== null) return;
    if (selectionView.singleOrArmedRollValue !== null) {
      const val = selectionView.singleOrArmedRollValue;
      const c = gameState.currentTurn;
      setDisplayedDice((prev) => (prev[c] === val ? prev : { ...prev, [c]: val }));
    }
  }, [gameState.currentTurn, rollingColor, selectionView.singleOrArmedRollValue]);

  const executeAuthorizedMove = useCallback(
    (color: PlayerColor, tokenId: number, rollId: string) => {
      if (moveLockRef.current || isAnimatingRef.current || rollingColor !== null) return;
      // Synchronous lock blocks rapid double-tap AND simultaneous auto-move timer race!
      moveLockRef.current = true;
      clearAutoMoveTimer();
      setSelectedMoveLock(true);
      setSelectedTokenKey(null);
      setExplicitlySelectedRollId(null);
      soundEngine.playClick();

      if (isMultiplayer) {
        sendWS({
          type: 'game_move_token',
          actionId: makeActionId('mv'),
          expectedVersion: gameStateRef.current.version,
          tokenId,
          rollId,
        });
      } else {
        runLocalMoveToken(color, tokenId, rollId);
      }
    },
    [clearAutoMoveTimer, isMultiplayer, rollingColor, runLocalMoveToken, sendWS]
  );

  const clearSelection = useCallback(() => {
    setSelectedTokenKey(null);
    setExplicitlySelectedRollId(null);
  }, []);

  // 3-second auto-move: ONLY when strictly 1 movable track token exists with 1 unique legal value,
  // and AUTO PLAY is OFF. Cancelled immediately on tap, selection change, roll change, or turn change.
  const autoMoveCandidate = selectionView.autoMoveCandidate;
  const activeTurnPlayerIsHuman = Boolean(
    gameState.players[gameState.currentTurn] &&
      !gameState.players[gameState.currentTurn]?.isBot &&
      !gameState.players[gameState.currentTurn]?.autoPlay
  );
  useEffect(() => {
    clearAutoMoveTimer();
    if (screen !== 'playing') return;
    if (autoPlayEnabled) return;
    if (!activeTurnPlayerIsHuman || gameState.currentTurn !== viewerColor) return;
    if (gameState.phase !== 'AWAITING_MOVE') return;
    if (isAnimatingMove || rollingColor !== null || selectedMoveLock) return;
    if (!autoMoveCandidate) return;

    const scheduledVersion = gameState.version;
    const scheduledTurn = gameState.currentTurn;
    const { color, tokenId, rollId } = autoMoveCandidate;

    autoMoveTimerRef.current = window.setTimeout(() => {
      autoMoveTimerRef.current = null;
      const latest = gameStateRef.current;
      if (
        latest.version !== scheduledVersion ||
        latest.currentTurn !== scheduledTurn ||
        latest.phase !== 'AWAITING_MOVE' ||
        latest.players[color]?.autoPlay ||
        moveLockRef.current ||
        isAnimatingRef.current
      ) {
        return;
      }
      executeAuthorizedMove(color, tokenId, rollId);
    }, 3000);

    return () => {
      clearAutoMoveTimer();
    };
  }, [
    activeTurnPlayerIsHuman,
    autoMoveCandidate,
    autoPlayEnabled,
    clearAutoMoveTimer,
    executeAuthorizedMove,
    gameState.currentTurn,
    gameState.phase,
    gameState.version,
    isAnimatingMove,
    rollingColor,
    screen,
    selectedMoveLock,
    viewerColor,
  ]);

  const toggleAutoPlay = useCallback(
    (explicitNext?: boolean) => {
      if (screen !== 'playing') return;
      const latest = gameStateRef.current;
      const player = latest.players[viewerColor];
      if (!player || player.isBot || latest.phase === 'GAME_OVER') return;

      const enabled =
        typeof explicitNext === 'boolean' ? explicitNext : !Boolean(player.autoPlay);
      soundEngine.playClick();

      // Immediately cancel any pending AI or 3-second auto-move timers when toggling state
      clearAutoMoveTimer();
      if (botTimerRef.current !== null) {
        window.clearTimeout(botTimerRef.current);
        botTimerRef.current = null;
      }
      if (enabled) {
        setExplicitlySelectedRollId(null);
        setSelectedTokenKey(null);
      }

      if (isMultiplayer) {
        sendWS({ type: 'set_auto_play', enabled });
      } else {
        setGameState((prev) => {
          const res = setPlayerAutoPlay(prev, viewerColor, enabled, {
            actionId: makeActionId('auto'),
          });
          return res.ok ? res.state : prev;
        });
      }
    },
    [clearAutoMoveTimer, isMultiplayer, screen, sendWS, viewerColor]
  );

  const selectRollId = useCallback(
    (rollId: string) => {
      if (
        autoPlayEnabled ||
        moveLockRef.current ||
        isAnimatingRef.current ||
        rollingColor !== null ||
        selectedMoveLock
      ) {
        return;
      }
      clearAutoMoveTimer();
      const decision = resolveRollTapDecision({
        state: gameStateRef.current,
        viewerColor,
        rollId,
        explicitlySelectedRollId,
        selectedTokenKey,
      });

      if (decision.kind === 'move') {
        executeAuthorizedMove(viewerColor, decision.tokenId, decision.rollId);
      }
    },
    [autoPlayEnabled, clearAutoMoveTimer, executeAuthorizedMove, explicitlySelectedRollId, rollingColor, selectedMoveLock, selectedTokenKey, viewerColor]
  );

  // --- UNIFIED PUBLIC HANDLERS ---
  const handleRollDice = useCallback(() => {
    if (
      autoPlayEnabled ||
      rollLockRef.current ||
      moveLockRef.current ||
      isAnimatingRef.current ||
      rollingColor !== null ||
      selectedMoveLock
    ) {
      return;
    }
    if (gameState.currentTurn !== viewerColor || gameState.phase !== 'AWAITING_ROLL') return;
    clearAutoMoveTimer();
    rollLockRef.current = true;
    soundEngine.preload();
    if (isMultiplayer) {
      sendWS({
        type: 'game_roll_dice',
        actionId: makeActionId('roll'),
        expectedVersion: gameState.version,
      });
    } else {
      runLocalRoll(viewerColor);
    }
  }, [autoPlayEnabled, clearAutoMoveTimer, gameState.currentTurn, gameState.phase, gameState.version, isMultiplayer, rollingColor, runLocalRoll, selectedMoveLock, sendWS, viewerColor]);

  const handleTokenClick = useCallback(
    (color: PlayerColor, tokenId: number) => {
      if (
        autoPlayEnabled ||
        moveLockRef.current ||
        isAnimatingRef.current ||
        rollingColor !== null ||
        selectedMoveLock
      ) {
        return;
      }
      clearAutoMoveTimer();
      const decision = resolveTokenTapDecision({
        state: gameStateRef.current,
        viewerColor,
        color,
        tokenId,
        explicitlySelectedRollId,
        selectedTokenKey,
      });

      if (decision.kind === 'ignore') return;
      if (decision.kind === 'move') {
        executeAuthorizedMove(color, decision.tokenId, decision.rollId);
        return;
      }
      soundEngine.playClick();
      if (decision.kind === 'deselect') {
        setSelectedTokenKey(null);
      } else {
        setSelectedTokenKey(decision.tokenKey);
      }
    },
    [autoPlayEnabled, clearAutoMoveTimer, executeAuthorizedMove, explicitlySelectedRollId, rollingColor, selectedMoveLock, selectedTokenKey, viewerColor]
  );

  const handleTokenBadgeClick = useCallback(
    (color: PlayerColor, tokenId: number, rollId: string) => {
      if (
        autoPlayEnabled ||
        moveLockRef.current ||
        isAnimatingRef.current ||
        rollingColor !== null ||
        selectedMoveLock
      ) {
        return;
      }
      const latest = gameStateRef.current;
      if (color !== viewerColor || latest.currentTurn !== viewerColor) return;
      if (latest.phase !== 'AWAITING_MOVE') return;
      if (latest.players[viewerColor]?.autoPlay) return;
      const roll = latest.availableRolls.find(
        (r) => r.id === rollId && r.status === 'available' && !r.used
      );
      if (!roll) return;
      clearAutoMoveTimer();
      executeAuthorizedMove(color, tokenId, roll.id);
    },
    [autoPlayEnabled, clearAutoMoveTimer, executeAuthorizedMove, rollingColor, selectedMoveLock, viewerColor]
  );

  const createRoom = useCallback(
    (config: { playerName: string; playerCount: PlayerCount; mode: GameMode; ruleSet: BoardVariant }) => {
      setErrorMessage(null);
      celebratedFinishKeysRef.current.clear();
      setWinningTokenBursts([]);
      ensureSocket((ws) => {
        ws.send(
          JSON.stringify({
            type: 'create_room',
            playerName: config.playerName,
            avatarId: 'malek',
            mode: config.mode,
            ruleSet: config.ruleSet,
            playerCount: config.playerCount,
            turnDurationSec,
            diceSkinId: customization.diceSkinId,
            tokenSkinId: customization.tokenSkinId,
          })
        );
      });
    },
    [customization.diceSkinId, customization.tokenSkinId, ensureSocket, turnDurationSec]
  );

  const updateCustomization = useCallback(
    (next: PlayerCustomization) => {
      const saved = savePlayerCustomization(next, 'local-player');
      setCustomization(saved);
      if (isMultiplayer) {
        sendWS({
          type: 'update_player_skins',
          diceSkinId: saved.diceSkinId,
          tokenSkinId: saved.tokenSkinId,
        });
      } else {
        setGameState((prev) =>
          updatePlayerSkins(prev, viewerColor, saved.diceSkinId, saved.tokenSkinId)
        );
      }
    },
    [isMultiplayer, sendWS, viewerColor]
  );

  const updateTurnDurationSec = useCallback(
    (sec: number) => {
      const clampedSec = Math.round(clampTurnDurationMs(sec * 1000) / 1000);
      setTurnDurationSecState(clampedSec);
      try {
        window.localStorage.setItem(TURN_DURATION_STORAGE_KEY, String(clampedSec));
      } catch {
        // ignore storage errors
      }
      if (isMultiplayer) {
        if (room && room.status === 'lobby' && room.hostPlayerId === localPlayerId) {
          sendWS({
            type: 'update_room_settings',
            mode: room.mode,
            ruleSet: room.ruleSet,
            playerCount: room.playerCount,
            turnDurationSec: clampedSec,
          });
        }
      } else {
        setGameState((prev) => updateTurnDuration(prev, clampedSec * 1000));
        setRemainingSec(clampedSec);
      }
    },
    [isMultiplayer, localPlayerId, room, sendWS]
  );

  const joinRoom = useCallback(
    (config: { playerName: string; inviteCode: string }) => {
      setErrorMessage(null);
      const avatarPool = ['lina', 'khaled', 'nour'];
      const pickedAvatar = avatarPool[Math.floor(Math.random() * avatarPool.length)];
      ensureSocket((ws) => {
        ws.send(
          JSON.stringify({
            type: 'join_room',
            inviteCode: config.inviteCode,
            playerName: config.playerName,
            avatarId: pickedAvatar,
            diceSkinId: customization.diceSkinId,
            tokenSkinId: customization.tokenSkinId,
          })
        );
      });
    },
    [customization.diceSkinId, customization.tokenSkinId, ensureSocket]
  );

  const startMultiplayerGame = useCallback(
    (allowPartialWithBots: boolean, botDifficulty: BotDifficulty) => {
      setErrorMessage(null);
      sendWS({ type: 'start_room_game', allowPartialWithBots, botDifficulty });
    },
    [sendWS]
  );

  const cancelOrLeaveRoom = useCallback(() => {
    if (isMultiplayer && room) {
      if (room.hostPlayerId === localPlayerId && room.status === 'lobby') {
        sendWS({ type: 'cancel_room' });
      } else {
        sendWS({ type: 'leave_room' });
      }
    }
    try {
      sessionStorage.removeItem(RECONNECT_KEY);
    } catch {
      // ignore
    }
    setRoom(null);
    setIsMultiplayer(false);
    setErrorMessage(null);
    setScreen('new_game');
  }, [isMultiplayer, localPlayerId, room, sendWS]);

  const rematch = useCallback(() => {
    celebratedFinishKeysRef.current.clear();
    setWinningTokenBursts([]);
    if (isMultiplayer) {
      sendWS({ type: 'game_rematch', actionId: makeActionId('rematch') });
    } else {
      const localName = gameState.players.red?.name ?? 'Malek';
      startBotGame({
        playerName: localName,
        playerCount: gameState.playerCount,
        mode: gameState.mode,
        ruleSet: gameState.ruleSet,
        botDifficulty: gameState.botDifficulty,
      });
    }
  }, [gameState.botDifficulty, gameState.mode, gameState.playerCount, gameState.players.red?.name, gameState.ruleSet, isMultiplayer, sendWS, startBotGame]);

  const sendEmoji = useCallback(
    (emoji: string) => {
      if (isMultiplayer) {
        sendWS({ type: 'chat_emoji', emoji });
      } else {
        const emojiId = Date.now() + Math.random();
        setRecentEmojis((prev) => ({
          ...prev,
          [viewerColor]: { emoji, id: emojiId },
        }));
        scheduleTimeout(() => {
          setRecentEmojis((prev) =>
            prev[viewerColor]?.id === emojiId ? { ...prev, [viewerColor]: undefined } : prev
          );
        }, 1650);
      }
    },
    [isMultiplayer, scheduleTimeout, sendWS, viewerColor]
  );

  const isHost = useMemo(() => {
    if (!isMultiplayer) return true;
    return room?.hostPlayerId === localPlayerId;
  }, [isMultiplayer, localPlayerId, room]);

  return {
    screen,
    setScreen,
    isMultiplayer,
    wsConnected,
    gameState,
    viewerColor,
    localPlayerId,
    room,
    errorMessage,
    setErrorMessage,
    initialInviteCode,
    rollingColor,
    displayedDice,
    animatedToken,
    isAnimatingMove,
    captureBursts,
    winningTokenBursts,
    banner,
    recentEmojis,
    legalTokenKeys: selectionView.legalTokenKeys,
    tokenDiceBadges: selectionView.tokenDiceBadges,
    selectedTokenKey: selectionView.selectedTokenKey,
    usableRolls: selectionView.usableRolls,
    validRollIds: selectionView.validRollIdsForSelectedToken,
    selectedRollId: selectionView.selectedRollId,
    autoPlayEnabled,
    toggleAutoPlay,
    selectRollId,
    isHost,
    turnDurationSec,
    remainingSec,
    updateTurnDurationSec,
    customization,
    updateCustomization,
    startBotGame,
    createRoom,
    joinRoom,
    startMultiplayerGame,
    cancelOrLeaveRoom,
    handleRollDice,
    handleTokenClick,
    handleTokenBadgeClick,
    clearSelection,
    rematch,
    sendEmoji,
  };
}
