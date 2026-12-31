import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';
import type { PlayerColor } from '../engine/types.ts';
import { DICE_SKINS } from '../skins/diceRegistry.ts';
import { TOKEN_SKINS, getTokenAssetPath } from '../skins/tokenRegistry.ts';
import type { PlayerCustomization } from '../skins/types.ts';
import { sharedDiceEngine } from '../three/sharedDiceEngine.ts';
import { soundEngine } from '../utils/soundEngine.ts';

interface CustomizationModalProps {
  playerName: string;
  playerColor: PlayerColor;
  initial: PlayerCustomization;
  onApply: (next: PlayerCustomization) => void;
  onClose: () => void;
}

/**
 * Compact dark-gold customization modal accessible ONLY to real local players
 * by tapping their own circular avatar portrait.
 * Displays ONLY the 5 authoritative extracted Token Skins using their exact color PNGs.
 * Dice skin preview & rendering remain untouched.
 */
export const CustomizationModal: React.FC<CustomizationModalProps> = ({
  playerName,
  playerColor,
  initial,
  onApply,
  onClose,
}) => {
  const [diceSkinId, setDiceSkinId] = useState(initial.diceSkinId);
  const [tokenSkinId, setTokenSkinId] = useState(initial.tokenSkinId);
  const [dicePreviews, setDicePreviews] = useState<Record<string, string | null>>({});

  // Render crisp 3D dice previews once inside the modal
  useEffect(() => {
    const nextDice: Record<string, string | null> = {};
    for (const skin of DICE_SKINS) {
      nextDice[skin.id] = sharedDiceEngine.getPreviewDataUrl(skin.id, skin.id === 'caravan' ? 3 : 6);
    }
    setDicePreviews(nextDice);
  }, []);

  const handleSave = () => {
    soundEngine.playClick();
    onApply({ diceSkinId, tokenSkinId });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/55 p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Customize Dice and Tokens"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[356px] max-h-[86dvh] flex flex-col rounded-2xl bg-[#180b2d]/95 border border-amber-400/70 shadow-[0_18px_48px_rgba(0,0,0,0.78),0_0_24px_rgba(245,185,66,0.18)] p-4 animate-modal-pop"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-amber-400/20 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display font-bold text-base text-amber-200 truncate">
              {playerName}
            </h2>
            <p className="text-[11px] text-purple-200/70">Dice &amp; Token Style</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/15 border border-amber-300/30 text-amber-100 flex items-center justify-center cursor-pointer transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="overflow-y-auto pr-0.5 mt-3 space-y-3.5 min-h-0 flex-1">
          {/* Dice Skins (unchanged) */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300/85 mb-2">
              3D Dice
            </div>
            <div className="grid grid-cols-3 gap-2">
              {DICE_SKINS.map((skin) => {
                const active = diceSkinId === skin.id;
                const previewUrl = dicePreviews[skin.id];
                return (
                  <button
                    key={skin.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setDiceSkinId(skin.id);
                    }}
                    className={[
                      'relative flex flex-col items-center gap-1 p-2 rounded-xl border transition cursor-pointer',
                      active
                        ? 'bg-[#361b4f] border-amber-300 shadow-[0_0_12px_rgba(250,204,21,0.35)]'
                        : 'bg-white/5 border-white/10 hover:border-amber-300/45',
                    ].join(' ')}
                  >
                    {active && (
                      <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-amber-400 text-[#1c1000] flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}
                    <div className="w-12 h-12 flex items-center justify-center">
                      {previewUrl ? (
                        <img
                          src={previewUrl}
                          alt={skin.name}
                          className="w-12 h-12 object-contain pointer-events-none"
                        />
                      ) : (
                        <div
                          className="w-10 h-10 rounded-lg border border-white/30"
                          style={{ background: skin.bgPreview }}
                        />
                      )}
                    </div>
                    <span className="font-display font-semibold text-[11px] text-white leading-tight truncate w-full text-center">
                      {skin.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Token Skins (EXACT 5 authoritative designs in player's color) */}
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300/85 mb-2">
              Tokens
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {TOKEN_SKINS.map((skin) => {
                const active = tokenSkinId === skin.id;
                const assetUrl = getTokenAssetPath(skin.id, playerColor);
                return (
                  <button
                    key={skin.id}
                    type="button"
                    onClick={() => {
                      soundEngine.playClick();
                      setTokenSkinId(skin.id);
                    }}
                    className={[
                      'relative w-[calc(33.333%-6px)] flex flex-col items-center gap-0.5 py-2 px-1 rounded-xl border transition cursor-pointer',
                      active
                        ? 'bg-[#361b4f] border-amber-300 shadow-[0_0_12px_rgba(250,204,21,0.35)]'
                        : 'bg-white/5 border-white/10 hover:border-amber-300/45',
                    ].join(' ')}
                  >
                    {active && (
                      <span className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full bg-amber-400 text-[#1c1000] flex items-center justify-center">
                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                      </span>
                    )}
                    <div className="w-14 h-14 flex items-center justify-center">
                      <img
                        src={assetUrl}
                        alt={skin.name}
                        draggable={false}
                        className="w-14 h-14 object-contain pointer-events-none drop-shadow-[0_2px_4px_rgba(0,0,0,0.45)]"
                      />
                    </div>
                    <span className="font-display font-semibold text-[10.5px] text-white leading-tight truncate w-full text-center">
                      {skin.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer CTAs */}
        <div className="mt-3.5 flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2 rounded-xl bg-white/8 hover:bg-white/15 border border-white/15 text-xs font-display font-semibold text-purple-100 cursor-pointer transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="flex-1 py-2 rounded-xl btn-royal-gold text-xs font-display font-extrabold cursor-pointer"
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
};
