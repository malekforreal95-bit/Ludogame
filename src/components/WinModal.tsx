import React from 'react';
import { Crown, RotateCcw, Settings2, Trophy } from 'lucide-react';
import { COLOR_THEMES } from '../engine/BoardGeometry.ts';
import type { GameState } from '../engine/types.ts';
import { PlayerAvatar } from './Avatars.tsx';

interface WinModalProps {
  gameState: GameState;
  isHost: boolean;
  onRematch: () => void;
  onNewGame: () => void;
}

export const WinModal: React.FC<WinModalProps> = ({
  gameState,
  isHost,
  onRematch,
  onNewGame,
}) => {
  const isTeams = gameState.mode === 'teams';
  const winnerPlayer = gameState.winnerColor ? gameState.players[gameState.winnerColor] : null;
  const winnerPlayers = isTeams
    ? gameState.turnOrder
        .map((c) => gameState.players[c])
        .filter((p): p is NonNullable<typeof p> => p !== null && p.team === gameState.winnerTeam)
    : winnerPlayer
      ? [winnerPlayer]
      : [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
      <div className="relative w-full max-w-[380px] royal-modal rounded-[26px] px-5 pt-10 pb-5 animate-modal-pop text-center">
        <div className="pointer-events-none absolute -top-8 left-1/2 -translate-x-1/2 w-16 h-16 rounded-full bg-gradient-to-b from-amber-200 via-amber-400 to-amber-600 border-2 border-white shadow-[0_0_28px_rgba(245,185,66,0.75)] flex items-center justify-center">
          <Trophy className="w-8 h-8 text-purple-950" />
        </div>

        <h2 className="font-display font-extrabold text-2xl text-amber-300 tracking-wide">
          {isTeams ? `Team ${gameState.winnerTeam} Wins!` : `${winnerPlayer?.name ?? 'Player'} Wins!`}
        </h2>

        {/* Winner Portrait(s) */}
        <div className="flex items-center justify-center gap-4 my-4">
          {winnerPlayers.map((p) => (
            <div key={p.color} className="flex flex-col items-center gap-1">
              <div className="relative">
                <Crown className="absolute -top-3.5 left-1/2 -translate-x-1/2 w-5 h-5 text-amber-300 fill-amber-400" />
                <div
                  className="w-16 h-16 rounded-full overflow-hidden border-[3px] shadow-lg"
                  style={{ borderColor: COLOR_THEMES[p.color].light }}
                >
                  <PlayerAvatar avatarId={p.avatarId} name={p.name} />
                </div>
              </div>
              <span className="font-display font-bold text-sm text-white">{p.name}</span>
              <span
                className="text-[11px] font-semibold"
                style={{ color: COLOR_THEMES[p.color].light }}
              >
                {COLOR_THEMES[p.color].label}
              </span>
            </div>
          ))}
        </div>

        {/* Compact Match Stats Table */}
        <div className="rounded-2xl bg-[#140729]/90 border border-purple-400/25 p-3 mb-4 text-xs">
          <div className="grid grid-cols-[1.4fr_1fr_1fr_1fr] gap-2 text-purple-200/70 font-semibold pb-1.5 border-b border-white/10">
            <span className="text-left">Player</span>
            <span>6s</span>
            <span>Hits</span>
            <span>Home</span>
          </div>
          <div className="divide-y divide-white/5">
            {gameState.turnOrder.map((c) => {
              const p = gameState.players[c];
              if (!p) return null;
              return (
                <div key={c} className="grid grid-cols-[1.4fr_1fr_1fr_1fr] gap-2 py-1.5 items-center">
                  <span className="text-left font-semibold truncate" style={{ color: COLOR_THEMES[c].light }}>
                    {p.name}
                  </span>
                  <span className="tabular-nums text-white">{p.stats.sixes}</span>
                  <span className="tabular-nums text-white">{p.stats.captures}</span>
                  <span className="tabular-nums text-amber-300 font-bold">{p.stats.tokensFinished}/4</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onNewGame}
            className="btn-royal-option rounded-full py-2.5 px-4 font-display font-bold text-sm text-white flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Settings2 className="w-4 h-4" />
            New Game
          </button>
          <button
            type="button"
            disabled={!isHost}
            onClick={onRematch}
            className="btn-royal-green rounded-full py-2.5 px-4 font-display font-extrabold text-sm text-white flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="w-4 h-4" />
            Play Again
          </button>
        </div>
      </div>
    </div>
  );
};
