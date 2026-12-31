import React, { useCallback } from 'react';
import { WifiOff } from 'lucide-react';
import { COLOR_THEMES } from '../engine/BoardGeometry.ts';
import type { AccumulatedRoll, PlayerState } from '../engine/types.ts';
import { getDiceSkin } from '../skins/diceRegistry.ts';
import { soundEngine } from '../utils/soundEngine.ts';
import { PlayerAvatar } from './Avatars.tsx';
import { Dice3D } from './Dice3D.tsx';

interface PlayerCardProps {
  player: PlayerState;
  side: 'left' | 'right';
  isCurrentTurn: boolean;
  isLocalPlayer: boolean;
  /** Remaining seconds for the active player's turn (rendered as a subtle ring on the avatar). */
  remainingSec: number;
  turnDurationSec: number;
  /** Independent 3D die props — rendered ONLY when it is this player's turn (or actively rolling). */
  diceValue: number;
  isRolling: boolean;
  canRoll: boolean;
  /** Independent usable ('available') roll records for the active turn (never combined into a sum). */
  turnRolls?: AccumulatedRoll[];
  selectedRollId?: string | null;
  /** Roll IDs valid for the current selection context (e.g. matching a selected token). */
  validRollIds?: ReadonlySet<string>;
  /** True when a token is currently selected and waiting for the player to pick one of its legal dice results. */
  hasSelectedToken?: boolean;
  canSelectRoll?: boolean;
  onSelectRoll?: (rollId: string) => void;
  onRollDice: () => void;
  /** Opens customization modal ONLY for the local real human player (never bots or others). */
  onOpenCustomization?: () => void;
  recentEmoji?: string | null;
}

/**
 * Clean minimal borderless player row — ZERO rectangular cards, ZERO purple boxes.
 * Fixed height slot (h-[58px] sm:h-[66px]) keeps the 3D die crisp with ZERO layout jump.
 */
export const PlayerCard: React.FC<PlayerCardProps> = ({
  player,
  side,
  isCurrentTurn,
  isLocalPlayer,
  remainingSec,
  turnDurationSec,
  diceValue,
  isRolling,
  canRoll,
  turnRolls = [],
  selectedRollId = null,
  validRollIds,
  hasSelectedToken = false,
  canSelectRoll = false,
  onSelectRoll,
  onRollDice,
  onOpenCustomization,
  recentEmoji,
}) => {
  const theme = COLOR_THEMES[player.color];
  const isRight = side === 'right';
  const showDie = isCurrentTurn || isRolling;
  const canCustomize = isLocalPlayer && !player.isBot && Boolean(onOpenCustomization);
  // Bots are strictly locked to default 'classic' die skin!
  const effectiveDiceSkinId = player.isBot ? 'classic' : getDiceSkin(player.diceSkinId).id;

  const clampedSec = Math.max(0, remainingSec);
  const isWarning = isCurrentTurn && clampedSec <= 5;
  const ringRatio =
    isCurrentTurn && turnDurationSec > 0
      ? Math.max(0, Math.min(1, clampedSec / turnDurationSec))
      : 0;
  const ringRadius = 24;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - ringRatio);

  const handlePickup = useCallback(() => {
    soundEngine.playDicePickup();
    soundEngine.playDiceRoll(effectiveDiceSkinId);
  }, [effectiveDiceSkinId]);

  const handleImpact = useCallback(() => {
    soundEngine.playDiceImpact(effectiveDiceSkinId);
  }, [effectiveDiceSkinId]);

  const handleBounce = useCallback(() => {
    soundEngine.playDiceBounce(effectiveDiceSkinId);
  }, [effectiveDiceSkinId]);

  const handleSettle = useCallback((val: number) => {
    soundEngine.playDiceLand(val);
  }, []);

  const avatarContent = (
    <div className="relative shrink-0 w-[52px] h-[52px] flex items-center justify-center">
      {/* Subtle active-turn circular countdown ring hugging portrait edge */}
      {isCurrentTurn && (
        <svg
          viewBox="0 0 54 54"
          className="pointer-events-none absolute inset-0 w-full h-full -rotate-90"
          aria-hidden="true"
        >
          <circle
            cx="27"
            cy="27"
            r={ringRadius}
            fill="none"
            stroke="rgba(255,255,255,0.16)"
            strokeWidth="2.8"
          />
          <circle
            cx="27"
            cy="27"
            r={ringRadius}
            fill="none"
            stroke={isWarning ? '#fb7185' : theme.light}
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeDasharray={ringCircumference}
            strokeDashoffset={ringOffset}
            className="transition-[stroke-dashoffset] duration-150 ease-linear"
          />
        </svg>
      )}

      {/* Circular Portrait */}
      <div
        className={[
          'w-[42px] h-[42px] sm:w-[46px] sm:h-[46px] rounded-full overflow-hidden border-2 bg-purple-950 transition-all duration-200',
          isCurrentTurn ? 'brightness-110 scale-[1.03]' : 'brightness-90 opacity-92',
        ].join(' ')}
        style={{
          borderColor: isCurrentTurn ? theme.light : theme.primary,
          boxShadow: isCurrentTurn
            ? `0 0 14px ${isWarning ? 'rgba(244,63,94,0.65)' : theme.glow}`
            : '0 2px 8px rgba(0,0,0,0.45)',
        }}
      >
        <PlayerAvatar avatarId={player.avatarId} name={player.name} />
      </div>

      {/* Small Live Connection Dot */}
      <span
        title={player.connected ? 'Connected' : 'Reconnecting'}
        aria-label={player.connected ? 'Connected' : 'Disconnected'}
        className={[
          'absolute bottom-0.5 right-0.5 w-3 h-3 rounded-full border-2 border-[#16092b] flex items-center justify-center',
          player.connected ? 'bg-emerald-400' : 'bg-rose-500',
        ].join(' ')}
      >
        {!player.connected && <WifiOff className="w-1.5 h-1.5 text-white" />}
      </span>
    </div>
  );

  // Dice selection options and Dice History NEVER render inside PlayerCard.
  void turnRolls;
  void selectedRollId;
  void validRollIds;
  void hasSelectedToken;
  void canSelectRoll;
  void onSelectRoll;

  return (
    <div
      className={[
        'relative flex items-center justify-between gap-1 w-full h-[58px] sm:h-[66px] px-0.5 select-none',
        isRight ? 'flex-row-reverse' : 'flex-row',
      ].join(' ')}
    >
      {/* Floating Emoji Reaction */}
      {recentEmoji && (
        <div
          className={`pointer-events-none absolute -top-7 ${
            isRight ? 'right-4' : 'left-4'
          } text-2xl animate-emoji-float z-40`}
        >
          {recentEmoji}
        </div>
      )}

      {/* Portrait + Name (NO card wrapper, NO box, NO roll history on left!) */}
      <div
        className={[
          'flex items-center gap-1 sm:gap-2 min-w-0 flex-1',
          isRight ? 'flex-row-reverse' : 'flex-row',
        ].join(' ')}
      >
        {canCustomize ? (
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onOpenCustomization?.();
            }}
            title="Customize dice & tokens"
            aria-label={`Customize ${player.name}'s dice and tokens`}
            className="p-0 border-0 bg-transparent rounded-full shrink-0 cursor-pointer transition-transform active:scale-95 hover:scale-105 focus-visible:outline-2 focus-visible:outline-amber-300"
          >
            {avatarContent}
          </button>
        ) : (
          avatarContent
        )}

        <div
          className={[
            'flex flex-col min-w-0 max-w-full',
            isRight ? 'items-end' : 'items-start',
          ].join(' ')}
        >
          <span
            className={[
              'font-display font-bold text-xs sm:text-sm truncate max-w-full drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)] transition-colors leading-tight',
              isCurrentTurn ? 'text-white' : 'text-white/75',
            ].join(' ')}
          >
            {player.name}
          </span>
          {!player.isBot && player.autoPlay && (
            <span
              className="mt-0.5 inline-flex items-center gap-1 px-1.5 py-[1px] rounded-full bg-amber-400/95 border border-yellow-100 text-[#1d0c00] font-display font-black text-[9px] tracking-wider leading-none shadow-[0_0_8px_rgba(251,191,36,0.55)]"
              aria-label="AUTO PLAY is active"
            >
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-700" aria-hidden="true" />
              AUTO ON
            </span>
          )}
        </div>
      </div>

      {/* Reserved Fixed-Width Slot for Independent 3D Die */}
      <div className="relative flex items-center shrink-0 min-w-[62px] sm:min-w-[68px] justify-center">
        {showDie && (
          <Dice3D
            value={diceValue}
            rolling={isRolling}
            canRoll={canRoll}
            color={player.color}
            skinId={effectiveDiceSkinId}
            size={62}
            onClick={onRollDice}
            title={canRoll ? 'Roll dice' : undefined}
            onPickup={handlePickup}
            onImpact={handleImpact}
            onBounce={handleBounce}
            onSettle={handleSettle}
          />
        )}
      </div>
    </div>
  );
};
