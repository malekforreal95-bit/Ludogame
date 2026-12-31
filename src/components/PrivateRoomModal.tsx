import React, { useState } from 'react';
import {
  Bot,
  Check,
  Copy,
  Crown,
  Handshake,
  Play,
  Share2,
  Swords,
  Users,
  X,
} from 'lucide-react';
import { COLOR_THEMES } from '../engine/BoardGeometry.ts';
import type { BotDifficulty, RoomSeatInfo, RoomSnapshot } from '../engine/types.ts';
import { soundEngine } from '../utils/soundEngine.ts';
import { PlayerAvatar } from './Avatars.tsx';

interface PrivateRoomModalProps {
  room: RoomSnapshot;
  yourPlayerId: string;
  onStartGame: (allowPartialWithBots: boolean, botDifficulty: BotDifficulty) => void;
  onCancelOrLeave: () => void;
  errorMessage?: string | null;
}

const SeatCard: React.FC<{ seat: RoomSeatInfo; isYou: boolean }> = ({ seat, isYou }) => {
  const theme = COLOR_THEMES[seat.color];
  const occupied = Boolean(seat.playerId);

  return (
    <div className="flex flex-col items-center gap-1.5 min-w-0">
      <div className="relative">
        {seat.isHost && (
          <Crown className="absolute -top-3.5 left-1/2 -translate-x-1/2 w-5 h-5 text-amber-300 fill-amber-400 drop-shadow" />
        )}
        <div
          className={[
            'w-14 h-14 sm:w-16 sm:h-16 rounded-full overflow-hidden border-[3px] flex items-center justify-center shadow-md',
            occupied ? 'bg-purple-950' : 'bg-[#1a0b33] border-dashed opacity-70',
          ].join(' ')}
          style={{ borderColor: theme.light }}
        >
          {occupied && seat.avatarId ? (
            <PlayerAvatar avatarId={seat.avatarId} name={seat.name ?? ''} />
          ) : (
            <Users className="w-6 h-6 text-purple-300/45" />
          )}
        </div>
        {occupied && (
          <span
            className={`absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full border-2 border-[#180a31] ${
              seat.connected ? 'bg-emerald-400' : 'bg-rose-500'
            }`}
          />
        )}
      </div>

      <span className="font-display font-bold text-xs text-white truncate max-w-[78px]">
        {occupied ? (isYou ? `${seat.name} (You)` : seat.name) : 'Open'}
      </span>

      <span
        className="px-2.5 py-0.5 rounded-full text-[10px] font-display font-bold text-white shadow"
        style={{ backgroundColor: theme.primary }}
      >
        {theme.label}
      </span>
    </div>
  );
};

export const PrivateRoomModal: React.FC<PrivateRoomModalProps> = ({
  room,
  yourPlayerId,
  onStartGame,
  onCancelOrLeave,
  errorMessage,
}) => {
  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('normal');

  const isHost = room.hostPlayerId === yourPlayerId;
  const openCount = room.seats.filter((s) => s.playerId === null).length;
  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(room.inviteCode)}`
      : room.inviteCode;

  const copyCode = async () => {
    soundEngine.playClick();
    try {
      await navigator.clipboard.writeText(room.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored cleanly
    }
  };

  const shareInvite = async () => {
    soundEngine.playClick();
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'LUDO ENGINE Private Room',
          text: `Join my Ludo room with code ${room.inviteCode}`,
          url: inviteUrl,
        });
      } else {
        await navigator.clipboard.writeText(inviteUrl);
      }
      setShared(true);
      setTimeout(() => setShared(false), 1800);
    } catch {
      // User cancelled share sheet
    }
  };

  const team1Seats = room.seats.filter((s) => s.team === 1);
  const team2Seats = room.seats.filter((s) => s.team === 2);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[3px]">
      <div className="relative w-full max-w-[400px] royal-modal rounded-[26px] px-5 pt-8 pb-5 animate-modal-pop">
        {/* Crown Crest */}
        <div className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 w-11 h-11 rounded-2xl bg-gradient-to-b from-amber-300 via-amber-500 to-amber-700 border-2 border-amber-100 shadow-lg flex items-center justify-center">
          <Crown className="w-6 h-6 text-purple-950 fill-purple-950/20" />
        </div>

        {/* Cancel / Leave Button */}
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onCancelOrLeave();
          }}
          aria-label={isHost ? 'Cancel room' : 'Leave room'}
          className="absolute -top-3 -right-3 w-9 h-9 rounded-full bg-gradient-to-b from-rose-500 to-red-700 border-2 border-amber-200 text-white shadow-lg flex items-center justify-center cursor-pointer hover:brightness-110 transition"
        >
          <X className="w-5 h-5 stroke-[2.8]" />
        </button>

        <h2 className="font-display font-extrabold text-2xl text-center text-white tracking-wide mb-2">
          Private Room
        </h2>

        {/* Mode Summary Strip */}
        <div className="flex items-center justify-center gap-2 text-xs text-amber-200 font-display font-semibold mb-4">
          <span className="text-white">
            {room.ruleSet === 'arrow' ? 'Arrow Mode' : 'Classic Mode'}
          </span>
          <span className="text-white/35">·</span>
          <span className="inline-flex items-center gap-1">
            <Users className="w-3.5 h-3.5" />
            {room.playerCount}P
          </span>
          <span className="text-white/35">·</span>
          <span className="inline-flex items-center gap-1">
            {room.mode === 'teams' ? (
              <>
                <Handshake className="w-3.5 h-3.5" />
                2 vs 2
              </>
            ) : (
              <>
                <Swords className="w-3.5 h-3.5" />
                Solo
              </>
            )}
          </span>
        </div>

        {/* Seats Layout */}
        {room.mode === 'teams' ? (
          <div className="grid grid-cols-2 gap-3 mb-4">
            <div className="rounded-2xl border border-blue-400/55 bg-blue-950/25 p-3 pt-4 relative">
              <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-blue-600 text-white font-display font-bold text-[10px] whitespace-nowrap">
                Team 1
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {team1Seats.map((s) => (
                  <SeatCard key={s.color} seat={s} isYou={s.playerId === yourPlayerId} />
                ))}
              </div>
            </div>

            <div className="rounded-2xl border border-rose-400/55 bg-rose-950/25 p-3 pt-4 relative">
              <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-3 py-0.5 rounded-full bg-rose-600 text-white font-display font-bold text-[10px] whitespace-nowrap">
                Team 2
              </span>
              <div className="grid grid-cols-2 gap-1.5">
                {team2Seats.map((s) => (
                  <SeatCard key={s.color} seat={s} isYou={s.playerId === yourPlayerId} />
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div
            className={`grid gap-3 mb-4 rounded-2xl border border-purple-400/35 bg-purple-950/35 p-4 ${
              room.playerCount === 2 ? 'grid-cols-2' : 'grid-cols-4'
            }`}
          >
            {room.seats.map((s) => (
              <SeatCard key={s.color} seat={s} isYou={s.playerId === yourPlayerId} />
            ))}
          </div>
        )}

        {/* Room Code & Share Invite Row */}
        <div className="grid grid-cols-[1.2fr_1fr] gap-2.5 mb-3.5">
          <div className="flex items-center justify-between rounded-xl bg-[#120726] border border-purple-400/35 px-3 py-2">
            <div>
              <div className="text-[10px] text-purple-200/75 font-medium">Room Code</div>
              <div className="font-display font-extrabold text-base tracking-[0.14em] text-amber-300 tabular-nums">
                {room.inviteCode}
              </div>
            </div>
            <button
              type="button"
              onClick={copyCode}
              aria-label="Copy room code"
              className="p-2 rounded-lg bg-purple-800/60 hover:bg-purple-700 text-white cursor-pointer transition"
            >
              {copied ? <Check className="w-4 h-4 text-emerald-300" /> : <Copy className="w-4 h-4" />}
            </button>
          </div>

          <button
            type="button"
            onClick={shareInvite}
            className="btn-royal-purple rounded-xl font-display font-bold text-sm text-white flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {shared ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
            {shared ? 'Copied!' : 'Invite'}
          </button>
        </div>

        {/* If Host has open seats, allow quick bot fill difficulty selection */}
        {isHost && openCount > 0 && (
          <div className="flex items-center justify-between rounded-xl bg-purple-950/55 border border-amber-400/25 px-3 py-2 mb-3 text-xs">
            <span className="text-purple-100/85 flex items-center gap-1.5">
              <Bot className="w-3.5 h-3.5 text-amber-300" />
              Fill {openCount} open seat{openCount > 1 ? 's' : ''} with:
            </span>
            <select
              value={botDifficulty}
              onChange={(e) => setBotDifficulty(e.target.value as BotDifficulty)}
              className="bg-[#1b0c34] border border-amber-400/40 text-amber-200 rounded-lg px-2 py-1 text-xs font-semibold focus:outline-none"
            >
              <option value="easy">Easy Bot</option>
              <option value="normal">Normal Bot</option>
              <option value="hard">Hard Bot</option>
              <option value="expert">Expert Bot</option>
            </select>
          </div>
        )}

        {errorMessage && (
          <div className="mb-3 rounded-xl bg-rose-950/90 border border-rose-400/50 px-3 py-2 text-xs text-rose-100 text-center">
            {errorMessage}
          </div>
        )}

        {/* Start Action */}
        {isHost ? (
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onStartGame(openCount > 0, botDifficulty);
            }}
            className="w-full btn-royal-green rounded-full py-3 px-6 font-display font-extrabold text-base text-white flex items-center justify-center gap-2 cursor-pointer"
          >
            <Play className="w-5 h-5 fill-white" />
            {openCount > 0 ? 'Start with Bots' : 'Start Game'}
          </button>
        ) : (
          <div className="w-full rounded-full py-3 px-4 bg-purple-950/80 border border-amber-400/30 text-center font-display font-semibold text-sm text-amber-200">
            Waiting for Host to start the match...
          </div>
        )}
      </div>
    </div>
  );
};
