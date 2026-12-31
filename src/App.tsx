import React, { useEffect, useState } from 'react';
import {
  Bot,
  ChevronLeft,
  Handshake,
  Settings,
  Smile,
  Swords,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { getColorAtScreenCorner } from './engine/index.ts';
import type { ScreenCorner } from './engine/MirrorTransform.ts';
import { CustomizationModal } from './components/CustomizationModal.tsx';
import { LudoBoard } from './components/LudoBoard.tsx';
import { MiniDie } from './components/MiniDie.tsx';
import { NewGameModal } from './components/NewGameModal.tsx';
import { PlayerCard } from './components/PlayerCard.tsx';
import { PrivateRoomModal } from './components/PrivateRoomModal.tsx';
import { SettingsModal } from './components/SettingsModal.tsx';
import { WinModal } from './components/WinModal.tsx';
import { useLudoGame } from './hooks/useLudoGame.ts';
import { getDiceSkin } from './skins/diceRegistry.ts';
import { soundEngine } from './utils/soundEngine.ts';

const QUICK_EMOJIS = ['😀', '😂', '🔥', '👏', '😱', '😎', '👑', '🎲'];

export default function App() {
  const ludo = useLudoGame();
  const [muted, setMuted] = useState(() => soundEngine.isMuted());
  const [diceVolume, setDiceVolume] = useState(() => soundEngine.getDiceVolume());
  const [tokenVolume, setTokenVolume] = useState(() => soundEngine.getTokenVolume());
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showCustomization, setShowCustomization] = useState(false);
  const [showWinModal, setShowWinModal] = useState(false);

  useEffect(() => {
    return soundEngine.subscribe(() => {
      setMuted(soundEngine.isMuted());
      setDiceVolume(soundEngine.getDiceVolume());
      setTokenVolume(soundEngine.getTokenVolume());
    });
  }, []);

  useEffect(() => {
    if (ludo.screen === 'playing' && ludo.gameState.phase === 'GAME_OVER') {
      const id = window.setTimeout(() => setShowWinModal(true), 880);
      return () => window.clearTimeout(id);
    }
    setShowWinModal(false);
  }, [ludo.gameState.phase, ludo.screen]);

  const toggleMute = () => {
    soundEngine.toggleMute();
  };

  // Resolve exact player color sitting at each screen corner from viewerColor's Mirror Perspective.
  // Guarantee: 'bottom-left' ALWAYS maps to ludo.viewerColor!
  const renderCornerPlayer = (corner: ScreenCorner, side: 'left' | 'right') => {
    const color = getColorAtScreenCorner(corner, ludo.viewerColor);
    const player = ludo.gameState.players[color];
    if (!player) {
      return <div className="h-[58px] sm:h-[66px]" aria-hidden="true" />;
    }

    const isCurrentTurn =
      ludo.gameState.phase !== 'GAME_OVER' && ludo.gameState.currentTurn === color;
    const isLocalPlayer = color === ludo.viewerColor;

    // Player rolls during AWAITING_ROLL (1st/2nd 6 accumulate cleanly; disabled while AUTO PLAY is ON)
    const canRoll =
      ludo.screen === 'playing' &&
      isCurrentTurn &&
      isLocalPlayer &&
      !ludo.autoPlayEnabled &&
      ludo.gameState.phase === 'AWAITING_ROLL' &&
      !ludo.isAnimatingMove &&
      ludo.rollingColor === null;

    return (
      <PlayerCard
        player={player}
        side={side}
        isCurrentTurn={isCurrentTurn}
        isLocalPlayer={isLocalPlayer}
        remainingSec={isCurrentTurn ? ludo.remainingSec : 0}
        turnDurationSec={Math.round(ludo.gameState.turnDurationMs / 1000) || ludo.turnDurationSec}
        diceValue={ludo.displayedDice[color] ?? 1}
        isRolling={ludo.rollingColor === color}
        canRoll={canRoll}
        turnRolls={isCurrentTurn ? ludo.usableRolls : []}
        selectedRollId={isCurrentTurn ? ludo.selectedRollId : null}
        validRollIds={isCurrentTurn && isLocalPlayer ? ludo.validRollIds : undefined}
        hasSelectedToken={Boolean(isCurrentTurn && isLocalPlayer && ludo.selectedTokenKey)}
        canSelectRoll={false}
        onSelectRoll={ludo.selectRollId}
        onRollDice={ludo.handleRollDice}
        onOpenCustomization={
          isLocalPlayer && !player.isBot && ludo.screen === 'playing'
            ? () => setShowCustomization(true)
            : undefined
        }
        recentEmoji={ludo.recentEmojis[color]?.emoji ?? null}
      />
    );
  };

  // Independent compact DICE HISTORY strip for ANY of the 4 players at their exact Mirror Perspective corner.
  // Top players sit BELOW their avatar (between avatar and board); bottom players sit ABOVE their avatar (between board and avatar).
  const renderPlayerDiceHistory = (corner: ScreenCorner, side: 'left' | 'right') => {
    const color = getColorAtScreenCorner(corner, ludo.viewerColor);
    const player = ludo.gameState.players[color];
    const isRight = side === 'right';
    const isActivePhase = ludo.screen === 'playing' && ludo.gameState.phase !== 'GAME_OVER';
    const playerRolls =
      player && isActivePhase
        ? ludo.gameState.availableRolls.filter(
            (r) => r.owner === color && r.status === 'available' && !r.used
          )
        : [];
    const diceSkinId =
      !player || player.isBot ? 'classic' : getDiceSkin(player.diceSkinId).id;

    return (
      <div
        className={[
          'h-[32px] sm:h-[36px] min-w-0 flex items-center flex-nowrap -space-x-[2px] pointer-events-none',
          isRight ? 'justify-end' : 'justify-start',
        ].join(' ')}
        role="list"
        data-corner={corner}
        data-player-color={player ? color : undefined}
        aria-label={`${color} unused dice history`}
      >
        {playerRolls.map((roll) => (
          <div key={roll.id} role="listitem" className="shrink-0 leading-none">
            <MiniDie value={roll.value} skinId={diceSkinId} size={32} />
          </div>
        ))}
      </div>
    );
  };

  const modeTitle =
    ludo.gameState.playerCount === 2
      ? '2 Players'
      : ludo.gameState.mode === 'teams'
        ? '2 vs 2'
        : '4 Players';

  const canEditTurnDuration =
    !ludo.isMultiplayer ||
    (Boolean(ludo.room) && ludo.room?.status === 'lobby' && ludo.isHost);

  return (
    <div
      className="royal-backdrop fixed inset-0 w-full h-[100dvh] max-h-[100dvh] flex flex-col items-center justify-between overflow-hidden overscroll-none px-0.5 sm:px-3"
      style={{
        paddingTop: 'max(0.15rem, env(safe-area-inset-top))',
        paddingBottom: 'max(0.15rem, env(safe-area-inset-bottom))',
      }}
    >
      {/* Compact Royal Top Bar */}
      <header className="w-full max-w-[760px] flex items-center justify-between gap-2 shrink-0 z-30">
        <button
          type="button"
          onClick={() => {
            soundEngine.playClick();
            ludo.setScreen('new_game');
          }}
          aria-label="Open New Game"
          className="w-9 h-9 rounded-xl bg-[#1f0f3d]/85 border border-amber-400/35 text-amber-200 hover:border-amber-300 hover:text-white flex items-center justify-center cursor-pointer transition active:scale-95"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>

        {/* Clean Center Match Mode Chip */}
        <div className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1a0b33]/90 border border-amber-400/40 text-amber-100 font-display font-bold text-xs shadow">
          {ludo.gameState.mode === 'teams' ? (
            <Handshake className="w-3.5 h-3.5 text-amber-300" />
          ) : (
            <Swords className="w-3.5 h-3.5 text-amber-300" />
          )}
          <span className="whitespace-nowrap">
            {ludo.gameState.ruleSet === 'arrow' ? 'Arrow' : 'Classic'} · {modeTitle}
          </span>
          {ludo.isMultiplayer && ludo.room && (
            <>
              <span className="text-white/30">·</span>
              <span className="text-amber-300 tabular-nums tracking-wider text-xs">
                {ludo.room.inviteCode}
              </span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleMute}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="w-9 h-9 rounded-xl bg-[#1f0f3d]/85 border border-amber-400/35 text-amber-200 hover:border-amber-300 hover:text-white flex items-center justify-center cursor-pointer transition active:scale-95"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              setShowSettings(true);
            }}
            aria-label="Open Settings"
            className="w-9 h-9 rounded-xl bg-[#1f0f3d]/85 border border-amber-400/35 text-amber-200 hover:border-amber-300 hover:text-white flex items-center justify-center cursor-pointer transition active:scale-95"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Arena: Fixed Top Players -> Top Dice History -> Enlarged Square Board -> Bottom Dice History -> Fixed Bottom Players */}
      <main className="w-full max-w-[760px] flex-1 min-h-0 flex flex-col items-center justify-center gap-0.5 sm:gap-1 py-0.5 overflow-hidden touch-none">
        {/* Top Pair (z-30 sits cleanly above board's unclipped top token bleed) */}
        <div className="w-full grid grid-cols-2 gap-1.5 sm:gap-4 items-center shrink-0 z-30 px-1">
          {renderCornerPlayer('top-left', 'left')}
          {renderCornerPlayer('top-right', 'right')}
        </div>

        {/* Dedicated Reserved Top Dice History Row (strictly BELOW top avatars, between avatars and board) */}
        <div className="w-full grid grid-cols-2 gap-1.5 sm:gap-4 items-center shrink-0 z-20 px-1 h-[32px] sm:h-[36px]">
          {renderPlayerDiceHistory('top-left', 'left')}
          {renderPlayerDiceHistory('top-right', 'right')}
        </div>

        {/* Center Square Board maximizing exact remaining viewport space without distortion or overflow */}
        <div
          className={[
            'relative flex-1 min-h-0 w-full flex items-center justify-center [container-type:size]',
            ludo.selectedTokenKey ? 'z-40' : 'z-10',
          ].join(' ')}
        >
          <div className="w-[min(100cqw,100cqh)] h-[min(100cqw,100cqh)] flex items-center justify-center">
            <LudoBoard
              gameState={ludo.gameState}
              viewerColor={ludo.viewerColor}
              legalTokenKeys={ludo.legalTokenKeys}
              selectedTokenKey={ludo.selectedTokenKey}
              tokenDiceBadges={ludo.tokenDiceBadges}
              onTokenBadgeClick={ludo.handleTokenBadgeClick}
              onClearSelection={ludo.clearSelection}
              animatedToken={ludo.animatedToken}
              captureBursts={ludo.captureBursts}
              winningTokenBursts={ludo.winningTokenBursts}
              onTokenClick={ludo.handleTokenClick}
              interactive={
                ludo.screen === 'playing' &&
                !ludo.autoPlayEnabled &&
                !ludo.isAnimatingMove &&
                ludo.rollingColor === null
              }
              bannerText={ludo.banner}
            />
          </div>
        </div>

        {/* Dedicated Reserved Bottom Dice History Row (strictly ABOVE bottom avatars, between board and avatars) */}
        <div className="w-full grid grid-cols-2 gap-1.5 sm:gap-4 items-center shrink-0 z-20 px-1 h-[32px] sm:h-[36px]">
          {renderPlayerDiceHistory('bottom-left', 'left')}
          {renderPlayerDiceHistory('bottom-right', 'right')}
        </div>

        {/* Bottom Pair (BL = ALWAYS local viewer's color!, own 3D die opposite portrait on active turn) */}
        <div className="w-full grid grid-cols-2 gap-1.5 sm:gap-4 items-center shrink-0 z-30 px-1">
          {renderCornerPlayer('bottom-left', 'left')}
          {renderCornerPlayer('bottom-right', 'right')}
        </div>
      </main>

      {/* Subtle Compact Bottom Reaction Controls */}
      <footer className="w-full max-w-[760px] flex items-center justify-between shrink-0 relative z-30 px-1">
        <div className="relative flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              soundEngine.playClick();
              setShowEmojiPicker((v) => !v);
            }}
            aria-label="Send emoji reaction"
            className="w-8 h-8 rounded-xl bg-[#1f0f3d]/85 border border-purple-400/35 text-purple-100 hover:border-amber-300 flex items-center justify-center cursor-pointer transition"
          >
            <Smile className="w-4 h-4" />
          </button>

          {showEmojiPicker && (
            <div className="absolute bottom-10 left-0 flex items-center gap-1 bg-[#1e0e3d] border border-amber-400/50 rounded-2xl px-2 py-1.5 shadow-xl animate-modal-pop">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => {
                    ludo.sendEmoji(em);
                    setShowEmojiPicker(false);
                  }}
                  className="text-lg hover:scale-125 transition cursor-pointer px-0.5"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          {ludo.screen === 'playing' &&
            ludo.gameState.phase !== 'GAME_OVER' &&
            !ludo.gameState.players[ludo.viewerColor]?.isBot && (
              <button
                type="button"
                onClick={() => ludo.toggleAutoPlay()}
                aria-pressed={ludo.autoPlayEnabled}
                aria-label={ludo.autoPlayEnabled ? 'Disable AUTO PLAY' : 'Enable AUTO PLAY'}
                className={[
                  'h-8 px-2.5 rounded-xl flex items-center gap-1.5 font-display font-extrabold text-[11px] tracking-wide cursor-pointer transition active:scale-95 border',
                  ludo.autoPlayEnabled
                    ? 'bg-amber-400 text-[#1d0c00] border-yellow-100 shadow-[0_0_12px_rgba(251,191,36,0.65)]'
                    : 'bg-[#1f0f3d]/85 text-purple-100 border-purple-400/35 hover:border-amber-300',
                ].join(' ')}
              >
                <Bot className="w-3.5 h-3.5" />
                <span>{ludo.autoPlayEnabled ? 'AUTO ON' : 'AUTO'}</span>
              </button>
            )}
        </div>

        <div className="text-[11px] font-medium text-purple-200/65 tabular-nums">
          {ludo.screen === 'playing' ? `Turn ${ludo.gameState.turnNumber}` : 'LUDO ENGINE'}
        </div>
      </footer>

      {/* Floating Settings Overlay */}
      {showSettings && (
        <SettingsModal
          muted={muted}
          diceVolume={diceVolume}
          tokenVolume={tokenVolume}
          turnDurationSec={ludo.turnDurationSec}
          canEditTurnDuration={canEditTurnDuration}
          onToggleMute={toggleMute}
          onChangeDiceVolume={(v) => soundEngine.setDiceVolume(v)}
          onChangeTokenVolume={(v) => soundEngine.setTokenVolume(v)}
          onChangeTurnDuration={ludo.updateTurnDurationSec}
          onOpenNewGame={() => ludo.setScreen('new_game')}
          onClose={() => setShowSettings(false)}
        />
      )}

      {/* Compact Real-Player Dice & Token Customization Overlay */}
      {showCustomization && !ludo.gameState.players[ludo.viewerColor]?.isBot && (
        <CustomizationModal
          playerName={ludo.gameState.players[ludo.viewerColor]?.name ?? 'Player'}
          playerColor={ludo.viewerColor}
          initial={ludo.customization}
          onApply={ludo.updateCustomization}
          onClose={() => setShowCustomization(false)}
        />
      )}

      {/* Floating Overlays directly over the live board */}
      {ludo.screen === 'new_game' && (
        <NewGameModal
          canClose={ludo.gameState.turnNumber > 1 || (ludo.isMultiplayer && Boolean(ludo.room))}
          initialInviteCode={ludo.initialInviteCode}
          errorMessage={ludo.errorMessage}
          onClose={() => ludo.setScreen(ludo.room && ludo.room.status === 'lobby' ? 'lobby' : 'playing')}
          onStartBots={ludo.startBotGame}
          onCreateRoom={ludo.createRoom}
          onJoinRoom={ludo.joinRoom}
        />
      )}

      {ludo.screen === 'lobby' && ludo.room && (
        <PrivateRoomModal
          room={ludo.room}
          yourPlayerId={ludo.localPlayerId}
          errorMessage={ludo.errorMessage}
          onStartGame={ludo.startMultiplayerGame}
          onCancelOrLeave={ludo.cancelOrLeaveRoom}
        />
      )}

      {showWinModal && (
        <WinModal
          gameState={ludo.gameState}
          isHost={ludo.isHost}
          onRematch={ludo.rematch}
          onNewGame={() => ludo.setScreen('new_game')}
        />
      )}
    </div>
  );
}
