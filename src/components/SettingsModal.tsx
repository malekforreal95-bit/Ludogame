import React from 'react';
import { Clock, RotateCcw, Volume2, VolumeX, X } from 'lucide-react';
import { soundEngine } from '../utils/soundEngine.ts';

interface SettingsModalProps {
  muted: boolean;
  diceVolume: number;
  tokenVolume: number;
  turnDurationSec: number;
  canEditTurnDuration: boolean;
  onToggleMute: () => void;
  onChangeDiceVolume: (vol: number) => void;
  onChangeTokenVolume: (vol: number) => void;
  onChangeTurnDuration: (sec: number) => void;
  onOpenNewGame: () => void;
  onClose: () => void;
}

const DURATION_OPTIONS = [15, 20, 30, 45, 60];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  muted,
  diceVolume,
  tokenVolume,
  turnDurationSec,
  canEditTurnDuration,
  onToggleMute,
  onChangeDiceVolume,
  onChangeTokenVolume,
  onChangeTurnDuration,
  onOpenNewGame,
  onClose,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-[3px]">
      <div className="relative w-full max-w-[350px] royal-modal rounded-[24px] px-5 py-5 animate-modal-pop">
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onClose();
          }}
          aria-label="Close settings"
          className="absolute -top-3 -right-3 w-9 h-9 rounded-full bg-gradient-to-b from-rose-500 to-red-700 border-2 border-amber-200 text-white shadow-lg flex items-center justify-center cursor-pointer hover:brightness-110 active:scale-95 transition"
        >
          <X className="w-5 h-5 stroke-[2.8]" />
        </button>

        <h2 className="font-display font-extrabold text-xl text-center text-white tracking-wide mb-4">
          Settings
        </h2>

        {/* Audio Controls */}
        <div className="space-y-3.5 mb-5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-sm font-display font-bold text-amber-100">
              {muted ? <VolumeX className="w-4 h-4 text-rose-300" /> : <Volume2 className="w-4 h-4 text-amber-300" />}
              Sound
            </span>
            <button
              type="button"
              onClick={onToggleMute}
              className={`px-3 py-1 rounded-full text-xs font-display font-bold cursor-pointer transition ${
                muted ? 'btn-royal-option text-rose-200' : 'btn-royal-gold'
              }`}
            >
              {muted ? 'Muted' : 'On'}
            </button>
          </div>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs text-purple-100/90 font-medium">
              <span>Dice Volume</span>
              <span className="tabular-nums text-amber-200">{Math.round(diceVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(diceVolume * 100)}
              onChange={(e) => onChangeDiceVolume(Number(e.target.value) / 100)}
              disabled={muted}
              className="w-full accent-amber-400 cursor-pointer disabled:opacity-40"
            />
          </label>

          <label className="block space-y-1.5">
            <div className="flex items-center justify-between text-xs text-purple-100/90 font-medium">
              <span>Token Volume</span>
              <span className="tabular-nums text-amber-200">{Math.round(tokenVolume * 100)}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(tokenVolume * 100)}
              onChange={(e) => onChangeTokenVolume(Number(e.target.value) / 100)}
              disabled={muted}
              className="w-full accent-amber-400 cursor-pointer disabled:opacity-40"
            />
          </label>
        </div>

        {/* Turn Timer Duration */}
        <div className="mb-5">
          <div className="flex items-center gap-2 text-xs font-display font-semibold text-amber-200 mb-2">
            <Clock className="w-3.5 h-3.5" />
            <span>Turn Timer</span>
          </div>
          <div className="grid grid-cols-5 gap-1.5">
            {DURATION_OPTIONS.map((sec) => {
              const active = turnDurationSec === sec;
              return (
                <button
                  key={sec}
                  type="button"
                  disabled={!canEditTurnDuration}
                  onClick={() => {
                    soundEngine.playClick();
                    onChangeTurnDuration(sec);
                  }}
                  className={`py-2 rounded-xl text-xs font-display font-bold tabular-nums cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition ${
                    active ? 'btn-royal-option-active' : 'btn-royal-option'
                  }`}
                >
                  {sec}s
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            onClose();
            onOpenNewGame();
          }}
          className="w-full btn-royal-purple rounded-full py-2.5 px-4 font-display font-bold text-sm text-white flex items-center justify-center gap-2 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          New Game
        </button>
      </div>
    </div>
  );
};
