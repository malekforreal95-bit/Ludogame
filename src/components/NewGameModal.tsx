import React, { useState } from 'react';
import {
  Bot,
  Check,
  Compass,
  Crown,
  Handshake,
  LogIn,
  Navigation,
  Play,
  Swords,
  Users,
  X,
} from 'lucide-react';
import type { BoardVariant, BotDifficulty, GameMode, PlayStyle, PlayerCount } from '../engine/types.ts';
import { soundEngine } from '../utils/soundEngine.ts';

interface NewGameModalProps {
  canClose: boolean;
  initialInviteCode?: string;
  onClose: () => void;
  onStartBots: (config: {
    playerName: string;
    playerCount: PlayerCount;
    mode: GameMode;
    ruleSet: BoardVariant;
    botDifficulty: BotDifficulty;
  }) => void;
  onCreateRoom: (config: {
    playerName: string;
    playerCount: PlayerCount;
    mode: GameMode;
    ruleSet: BoardVariant;
  }) => void;
  onJoinRoom: (config: { playerName: string; inviteCode: string }) => void;
  errorMessage?: string | null;
}

const BOT_DIFFICULTIES: Array<{ id: BotDifficulty; label: string; bars: number; barColor: string }> = [
  { id: 'easy', label: 'Easy', bars: 1, barColor: '#4ade80' },
  { id: 'normal', label: 'Normal', bars: 2, barColor: '#facc15' },
  { id: 'hard', label: 'Hard', bars: 3, barColor: '#fb923c' },
  { id: 'expert', label: 'Expert', bars: 4, barColor: '#f87171' },
];

export const NewGameModal: React.FC<NewGameModalProps> = ({
  canClose,
  initialInviteCode = '',
  onClose,
  onStartBots,
  onCreateRoom,
  onJoinRoom,
  errorMessage,
}) => {
  const [playStyle, setPlayStyle] = useState<PlayStyle>(initialInviteCode ? 'friends' : 'bots');
  const [playerCount, setPlayerCount] = useState<PlayerCount>(4);
  const [mode, setMode] = useState<GameMode>('teams');
  const [ruleSet, setRuleSet] = useState<BoardVariant>('classic');
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('normal');
  const [playerName, setPlayerName] = useState<string>('Malek');
  const [inviteCode, setInviteCode] = useState<string>(initialInviteCode.toUpperCase());
  const [showJoinInput, setShowJoinInput] = useState<boolean>(Boolean(initialInviteCode));

  const effectiveMode: GameMode = playerCount === 2 ? 'classic' : mode;

  const handleSubmit = () => {
    soundEngine.playClick();
    const name = playerName.trim() || 'Malek';
    if (playStyle === 'bots') {
      onStartBots({ playerName: name, playerCount, mode: effectiveMode, ruleSet, botDifficulty });
    } else if (showJoinInput && inviteCode.trim().length >= 4) {
      onJoinRoom({ playerName: name, inviteCode: inviteCode.trim().toUpperCase() });
    } else {
      onCreateRoom({ playerName: name, playerCount, mode: effectiveMode, ruleSet });
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[3px]">
      <div className="relative w-full max-w-[380px] max-h-[92dvh] overflow-y-auto royal-modal rounded-[26px] px-5 pt-9 pb-5 animate-modal-pop">
        {/* Decorative Crown & Dice Crest */}
        <div className="pointer-events-none absolute -top-7 left-1/2 -translate-x-1/2 flex items-center justify-center gap-1">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-b from-amber-300 via-amber-500 to-amber-700 border-2 border-amber-100 shadow-[0_6px_18px_rgba(245,185,66,0.5)] flex items-center justify-center">
            <Crown className="w-7 h-7 text-purple-950 fill-purple-950/25" />
          </div>
        </div>

        {/* Optional Close Button */}
        {canClose && (
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              onClose();
            }}
            aria-label="Close modal"
            className="absolute -top-3 -right-3 w-9 h-9 rounded-full bg-gradient-to-b from-rose-500 to-red-700 border-2 border-amber-200 text-white shadow-lg flex items-center justify-center cursor-pointer hover:brightness-110 active:scale-95 transition"
          >
            <X className="w-5 h-5 stroke-[2.8]" />
          </button>
        )}

        <h1 className="font-display font-extrabold text-2xl text-center text-white tracking-wide mb-4">
          New Game
        </h1>

        {/* Play Style Tabs: With Friends / With Bots */}
        <div className="grid grid-cols-2 gap-2.5 mb-4">
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              setPlayStyle('friends');
            }}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl font-display font-bold text-sm whitespace-nowrap cursor-pointer ${
              playStyle === 'friends' ? 'btn-royal-gold' : 'btn-royal-option'
            }`}
          >
            <Users className="w-4 h-4 shrink-0" />
            With Friends
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              setPlayStyle('bots');
            }}
            className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl font-display font-bold text-sm whitespace-nowrap cursor-pointer ${
              playStyle === 'bots' ? 'btn-royal-gold' : 'btn-royal-option'
            }`}
          >
            <Bot className="w-4 h-4 shrink-0" />
            With Bots
          </button>
        </div>

        {/* Player Name Input */}
        <div className="mb-3.5">
          <input
            type="text"
            maxLength={18}
            value={playerName}
            onChange={(e) => setPlayerName(e.target.value)}
            placeholder="Your Name"
            aria-label="Your Name"
            className="w-full rounded-xl bg-[#160a2d] border border-purple-400/35 px-3.5 py-2 text-sm font-medium text-white placeholder-purple-300/45 focus:outline-none focus:border-amber-400 transition"
          />
        </div>

        {/* Board Rules & Players Section (hidden when joining an existing room by code) */}
        {!(playStyle === 'friends' && showJoinInput) && (
          <>
            <div className="flex items-center gap-2 mb-2">
              <div className="h-px flex-1 bg-gradient-to-r from-transparent to-amber-300/40" />
              <span className="font-display font-semibold text-xs text-amber-200 tracking-wide">
                Board Rules
              </span>
              <div className="h-px flex-1 bg-gradient-to-l from-transparent to-amber-300/40" />
            </div>

            <div className="grid grid-cols-2 gap-2.5 mb-3">
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setRuleSet('classic');
                }}
                className={`relative flex items-center justify-center gap-2 py-2 px-2.5 rounded-xl font-display font-bold cursor-pointer ${
                  ruleSet === 'classic' ? 'btn-royal-option-active' : 'btn-royal-option'
                }`}
              >
                {ruleSet === 'classic' && (
                  <span className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-amber-400 text-purple-950 flex items-center justify-center shadow">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                )}
                <Compass className={`w-4 h-4 shrink-0 ${ruleSet === 'classic' ? 'text-amber-300' : 'text-purple-200'}`} />
                <span className="flex flex-col leading-tight text-left">
                  <span className="text-xs">Classic</span>
                  <span className="text-[10px] font-medium opacity-75">Standard</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setRuleSet('arrow');
                }}
                className={`relative flex items-center justify-center gap-2 py-2 px-2.5 rounded-xl font-display font-bold cursor-pointer ${
                  ruleSet === 'arrow' ? 'btn-royal-option-active' : 'btn-royal-option'
                }`}
              >
                {ruleSet === 'arrow' && (
                  <span className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-amber-400 text-purple-950 flex items-center justify-center shadow">
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </span>
                )}
                <Navigation className={`w-4 h-4 shrink-0 ${ruleSet === 'arrow' ? 'text-amber-300' : 'text-purple-200'}`} />
                <span className="flex flex-col leading-tight text-left">
                  <span className="text-xs">Arrow</span>
                  <span className="text-[10px] font-medium opacity-75">Shortcuts</span>
                </span>
              </button>
            </div>

            <div className="flex items-center gap-2 mb-2">
              <div className="h-px flex-1 bg-gradient-to-r from-transparent to-amber-300/40" />
              <span className="font-display font-semibold text-xs text-amber-200 tracking-wide">
                Players
              </span>
              <div className="h-px flex-1 bg-gradient-to-l from-transparent to-amber-300/40" />
            </div>

            <div className="grid grid-cols-2 gap-2.5 mb-3">
              {([2, 4] as PlayerCount[]).map((count) => {
                const active = playerCount === count;
                return (
                  <button
                    key={count}
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setPlayerCount(count);
                    }}
                    className={`relative flex items-center justify-center gap-2 py-2 px-3 rounded-xl font-display font-bold text-sm cursor-pointer ${
                      active ? 'btn-royal-option-active' : 'btn-royal-option'
                    }`}
                  >
                    {active && (
                      <span className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-amber-400 text-purple-950 flex items-center justify-center shadow">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>
                    )}
                    <Users className={`w-4 h-4 ${active ? 'text-amber-300' : 'text-purple-200'}`} />
                    {count} Players
                  </button>
                );
              })}
            </div>

            {/* Match Format Selector (only for 4 Players: Free for All or 2 vs 2 Teams) */}
            {playerCount === 4 && (
              <>
                <div className="flex items-center gap-2 mb-2">
                  <div className="h-px flex-1 bg-gradient-to-r from-transparent to-amber-300/40" />
                  <span className="font-display font-semibold text-xs text-amber-200 tracking-wide">
                    Match Format
                  </span>
                  <div className="h-px flex-1 bg-gradient-to-l from-transparent to-amber-300/40" />
                </div>

                <div className="grid grid-cols-2 gap-2.5 mb-3">
                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setMode('classic');
                    }}
                    className={`relative flex items-center justify-center gap-2 py-2 px-2.5 rounded-xl font-display font-bold cursor-pointer ${
                      mode === 'classic' ? 'btn-royal-option-active' : 'btn-royal-option'
                    }`}
                  >
                    {mode === 'classic' && (
                      <span className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-amber-400 text-purple-950 flex items-center justify-center shadow">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>
                    )}
                    <Swords className={`w-4 h-4 shrink-0 ${mode === 'classic' ? 'text-amber-300' : 'text-purple-200'}`} />
                    <span className="flex flex-col leading-tight text-left">
                      <span className="text-xs">Solo</span>
                      <span className="text-[10px] font-medium opacity-75">All vs All</span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setMode('teams');
                    }}
                    className={`relative flex items-center justify-center gap-2 py-2 px-2.5 rounded-xl font-display font-bold cursor-pointer ${
                      mode === 'teams' ? 'btn-royal-option-active' : 'btn-royal-option'
                    }`}
                  >
                    {mode === 'teams' && (
                      <span className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-amber-400 text-purple-950 flex items-center justify-center shadow">
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </span>
                    )}
                    <Handshake className={`w-4 h-4 shrink-0 ${mode === 'teams' ? 'text-amber-300' : 'text-purple-200'}`} />
                    <span className="flex flex-col leading-tight text-left">
                      <span className="text-xs">2 vs 2</span>
                      <span className="text-[10px] font-medium opacity-75">Teams</span>
                    </span>
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {/* Bot Difficulty Section */}
        {playStyle === 'bots' && (
          <>
            <div className="flex items-center gap-2 mb-2">
              <div className="h-px flex-1 bg-gradient-to-r from-transparent to-amber-300/40" />
              <span className="font-display font-semibold text-xs text-amber-200 tracking-wide">
                Bot Difficulty
              </span>
              <div className="h-px flex-1 bg-gradient-to-l from-transparent to-amber-300/40" />
            </div>

            <div className="grid grid-cols-4 gap-1.5 mb-4">
              {BOT_DIFFICULTIES.map((diff) => {
                const active = botDifficulty === diff.id;
                return (
                  <button
                    key={diff.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setBotDifficulty(diff.id);
                    }}
                    className={`relative flex flex-col items-center justify-center py-2 px-1 rounded-xl font-display font-bold text-[11px] cursor-pointer ${
                      active ? 'btn-royal-option-active' : 'btn-royal-option'
                    }`}
                  >
                    {active && (
                      <span className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-amber-400 text-purple-950 flex items-center justify-center shadow">
                        <Check className="w-2.5 h-2.5 stroke-[3.2]" />
                      </span>
                    )}
                    <div className="flex items-end gap-0.5 h-4 mb-1">
                      {[1, 2, 3, 4].map((bar) => (
                        <span
                          key={bar}
                          className="w-1 rounded-sm"
                          style={{
                            height: `${bar * 3.5 + 2}px`,
                            backgroundColor:
                              bar <= diff.bars ? diff.barColor : 'rgba(255,255,255,0.16)',
                          }}
                        />
                      ))}
                    </div>
                    {diff.label}
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* Join Friends by Code Toggle */}
        {playStyle === 'friends' && (
          <div className="mb-4">
            {showJoinInput ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-amber-200 font-medium px-0.5">
                  <span>Enter Room Invite Code</span>
                  <button
                    type="button"
                    onClick={() => setShowJoinInput(false)}
                    className="text-purple-200 underline hover:text-white cursor-pointer"
                  >
                    Create instead
                  </button>
                </div>
                <input
                  type="text"
                  maxLength={8}
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  placeholder="e.g. 7K9M2D"
                  className="w-full rounded-xl bg-[#160a2d] border border-amber-400/60 px-3.5 py-2.5 text-center font-display font-extrabold tracking-[0.22em] text-lg text-amber-200 placeholder-purple-300/35 uppercase focus:outline-none focus:border-amber-300"
                />
              </div>
            ) : (
              <button
                type="button"
                onClick={() => {
                  soundEngine.playClick();
                  setShowJoinInput(true);
                }}
                className="w-full flex items-center justify-center gap-1.5 text-xs font-semibold text-purple-200 hover:text-amber-200 transition cursor-pointer py-1"
              >
                <LogIn className="w-3.5 h-3.5" />
                Have a room code? Join a friend
              </button>
            )}
          </div>
        )}

        {/* Error Display */}
        {errorMessage && (
          <div className="mb-3 rounded-xl bg-rose-950/90 border border-rose-400/50 px-3 py-2 text-xs text-rose-100 text-center font-medium">
            {errorMessage}
          </div>
        )}

        {/* Primary CTA */}
        <button
          type="button"
          onClick={handleSubmit}
          disabled={playStyle === 'friends' && showJoinInput && inviteCode.trim().length < 4}
          className="w-full btn-royal-green rounded-full py-3 px-6 font-display font-extrabold text-base text-white flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <Play className="w-5 h-5 fill-white" />
          {playStyle === 'bots'
            ? 'Start Game'
            : showJoinInput
              ? 'Join Room'
              : 'Create Room'}
        </button>

        {/* Quiet color rule note */}
        <p className="mt-2.5 text-center text-[11px] text-purple-200/70">
          Colors assigned automatically · You always play from bottom-left
        </p>
      </div>
    </div>
  );
};
