/**
 * Real CC0 Foley Audio Manager for LUDO ENGINE.
 * Uses exclusively real recorded MP3 audio files from Kenney Casino Audio & Impact Sounds (CC0 1.0)
 * served locally from /assets/audio/*.mp3 — ZERO synthesized Oscillator tones.
 * Supports independent dice & token volume sliders, mute toggle, preloading, and anti-overlap throttling.
 */

import { resolveAssetUrl } from '../config/assetPaths.ts';

const STORAGE_KEY = 'ludo_engine_audio_prefs_v1';

interface AudioPrefs {
  muted: boolean;
  diceVolume: number;
  tokenVolume: number;
}

const DEFAULT_PREFS: AudioPrefs = {
  muted: false,
  diceVolume: 0.85,
  tokenVolume: 0.78,
};

const AUDIO_FILES = {
  diceGrab1: '/assets/audio/dice-grab-1.mp3',
  diceGrab2: '/assets/audio/dice-grab-2.mp3',
  diceShake: '/assets/audio/dice-shake-1.mp3',
  dieThrow1: '/assets/audio/die-throw-1.mp3',
  dieThrow2: '/assets/audio/die-throw-2.mp3',
  dieThrow3: '/assets/audio/die-throw-3.mp3',
  dieThrow4: '/assets/audio/die-throw-4.mp3',
  diceThrow: '/assets/audio/dice-throw-1.mp3',
  woodTap1: '/assets/audio/wood-tap-1.mp3',
  woodTap2: '/assets/audio/wood-tap-2.mp3',
  woodHeavy: '/assets/audio/wood-heavy.mp3',
  chipLay1: '/assets/audio/chip-lay-1.mp3',
  chipLay2: '/assets/audio/chip-lay-2.mp3',
  chipsCollide: '/assets/audio/chips-collide-1.mp3',
  bellSix: '/assets/audio/bell-six.mp3',
  bellGoal: '/assets/audio/bell-goal.mp3',
  bellWin: '/assets/audio/bell-win.mp3',
  softLoss: '/assets/audio/soft-loss.mp3',
  caravanRoll1: '/assets/audio/caravan-roll-1.mp3',
  caravanRoll2: '/assets/audio/caravan-roll-2.mp3',
  caravanRoll3: '/assets/audio/caravan-roll-3.mp3',
} as const;

type SoundId = keyof typeof AUDIO_FILES;

const DICE_THROWS: SoundId[] = ['dieThrow1', 'dieThrow2', 'dieThrow3', 'dieThrow4', 'diceThrow'];
const CARAVAN_ROLLS: SoundId[] = ['caravanRoll1', 'caravanRoll2', 'caravanRoll3'];
const DICE_GRABS: SoundId[] = ['diceGrab1', 'diceGrab2'];
const TOKEN_TAPS: SoundId[] = ['woodTap1', 'woodTap2'];
const CHIP_SETTLES: SoundId[] = ['chipLay1', 'chipLay2'];

function loadPrefs(): AudioPrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<AudioPrefs>;
    return {
      muted: Boolean(parsed.muted),
      diceVolume: clamp01(typeof parsed.diceVolume === 'number' ? parsed.diceVolume : DEFAULT_PREFS.diceVolume),
      tokenVolume: clamp01(typeof parsed.tokenVolume === 'number' ? parsed.tokenVolume : DEFAULT_PREFS.tokenVolume),
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: AudioPrefs): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private buffers = new Map<SoundId, AudioBuffer>();
  private loadingPromise: Promise<void> | null = null;
  private htmlPool = new Map<SoundId, HTMLAudioElement>();
  private activeVoices = 0;
  private readonly maxConcurrentVoices = 8;
  private lastPlayedAt = new Map<string, number>();
  private prefs: AudioPrefs = loadPrefs();
  private listeners = new Set<() => void>();

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    savePrefs(this.prefs);
    for (const l of this.listeners) l();
  }

  public isMuted(): boolean {
    return this.prefs.muted;
  }

  public getDiceVolume(): number {
    return this.prefs.diceVolume;
  }

  public getTokenVolume(): number {
    return this.prefs.tokenVolume;
  }

  public setMuted(muted: boolean): void {
    this.prefs = { ...this.prefs, muted };
    this.emit();
  }

  public toggleMute(): boolean {
    this.prefs = { ...this.prefs, muted: !this.prefs.muted };
    this.emit();
    return this.prefs.muted;
  }

  public setDiceVolume(vol: number): void {
    this.prefs = { ...this.prefs, diceVolume: clamp01(vol) };
    this.emit();
  }

  public setTokenVolume(vol: number): void {
    this.prefs = { ...this.prefs, tokenVolume: clamp01(vol) };
    this.emit();
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      try {
        this.ctx = new AC();
      } catch {
        return null;
      }
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public preload(): void {
    if (this.loadingPromise || typeof window === 'undefined') return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const entries = Object.entries(AUDIO_FILES) as Array<[SoundId, string]>;
    this.loadingPromise = Promise.all(
      entries.map(async ([id, url]) => {
        try {
          const resp = await fetch(resolveAssetUrl(url));
          if (!resp.ok) return;
          const arr = await resp.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arr);
          this.buffers.set(id, decoded);
        } catch {
          // Will gracefully fall back to HTMLAudioElement if decode fails
        }
      })
    ).then(() => {});
  }

  private canTrigger(throttleKey: string, cooldownMs: number): boolean {
    const now = performance.now();
    const prev = this.lastPlayedAt.get(throttleKey) ?? -Infinity;
    if (now - prev < cooldownMs) return false;
    this.lastPlayedAt.set(throttleKey, now);
    return true;
  }

  private playBuffer(
    id: SoundId,
    volume: number,
    options?: { rate?: number; throttleKey?: string; cooldownMs?: number }
  ): void {
    if (this.prefs.muted || volume <= 0.005 || typeof window === 'undefined') return;
    if (options?.throttleKey && !this.canTrigger(options.throttleKey, options.cooldownMs ?? 50)) {
      return;
    }
    if (this.activeVoices >= this.maxConcurrentVoices) return;

    this.preload();
    const ctx = this.ensureContext();
    const buf = this.buffers.get(id);

    if (ctx && buf) {
      try {
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = options?.rate ?? 1;
        const gain = ctx.createGain();
        gain.gain.value = clamp01(volume);
        src.connect(gain);
        gain.connect(ctx.destination);
        this.activeVoices += 1;
        src.onended = () => {
          this.activeVoices = Math.max(0, this.activeVoices - 1);
        };
        src.start(0);
        return;
      } catch {
        this.activeVoices = Math.max(0, this.activeVoices - 1);
      }
    }

    // Lightweight HTMLAudio fallback while buffers finish decoding
    try {
      let el = this.htmlPool.get(id);
      if (!el) {
        el = new Audio(resolveAssetUrl(AUDIO_FILES[id]));
        el.preload = 'auto';
        this.htmlPool.set(id, el);
      }
      el.volume = clamp01(volume);
      el.playbackRate = options?.rate ?? 1;
      el.currentTime = 0;
      el.play().catch(() => {});
    } catch {
      // Ignore autoplay errors before first gesture
    }
  }

  /** Dice picked up / launched into throw arc */
  public playDicePickup(): void {
    const id = pickRandom(DICE_GRABS);
    this.playBuffer(id, this.prefs.diceVolume * 0.72, {
      rate: 0.96 + Math.random() * 0.1,
      throttleKey: 'dice-pickup',
      cooldownMs: 140,
    });
  }

  /** Real recorded casino die throw & table clatter (or extracted video audio for Caravan skin) */
  public playDiceRoll(skinId?: string): void {
    if (skinId === 'caravan') {
      const id = pickRandom(CARAVAN_ROLLS);
      this.playBuffer(id, this.prefs.diceVolume * 0.95, {
        rate: 0.98 + Math.random() * 0.05,
        throttleKey: 'dice-throw',
        cooldownMs: 220,
      });
      return;
    }
    const id = pickRandom(DICE_THROWS);
    this.playBuffer(id, this.prefs.diceVolume * 0.92, {
      rate: 0.94 + Math.random() * 0.12,
      throttleKey: 'dice-throw',
      cooldownMs: 180,
    });
  }

  /** Crisp primary surface impact synced to first landing bounce */
  public playDiceImpact(skinId?: string): void {
    // Caravan clip already contains its complete authentic multi-bounce rattle
    if (skinId === 'caravan') return;
    const id = pickRandom(DICE_THROWS);
    this.playBuffer(id, this.prefs.diceVolume * 0.78, {
      rate: 1.04 + Math.random() * 0.08,
      throttleKey: 'dice-impact',
      cooldownMs: 110,
    });
  }

  /** Secondary light bounce tap on board surface */
  public playDiceBounce(skinId?: string): void {
    if (skinId === 'caravan') return;
    const id = pickRandom(TOKEN_TAPS);
    this.playBuffer(id, this.prefs.diceVolume * 0.42, {
      rate: 1.15 + Math.random() * 0.14,
      throttleKey: 'dice-bounce',
      cooldownMs: 80,
    });
  }

  /** Subtle final settle clack + soft bell highlight on rolling 6 */
  public playDiceLand(value: number): void {
    const id = pickRandom(CHIP_SETTLES);
    this.playBuffer(id, this.prefs.diceVolume * 0.55, {
      rate: 0.98 + Math.random() * 0.08,
      throttleKey: 'dice-settle',
      cooldownMs: 120,
    });
    if (value === 6) {
      this.playBuffer('bellSix', this.prefs.diceVolume * 0.48, {
        rate: 1.18,
        throttleKey: 'dice-six',
        cooldownMs: 250,
      });
    }
  }

  /** Realistic wooden pawn hop/tap synced per square */
  public playTokenHop(stepIndex = 0): void {
    const id = stepIndex % 2 === 0 ? 'woodTap1' : 'woodTap2';
    const rate = 0.95 + (stepIndex % 5) * 0.03 + Math.random() * 0.03;
    this.playBuffer(id, this.prefs.tokenVolume * 0.68, {
      rate,
      throttleKey: 'token-hop',
      cooldownMs: 55,
    });
  }

  /** Subtle rapid glide tap when a pawn rides an Arrow Mode shortcut */
  public playArrowSlide(): void {
    this.playBuffer('chipLay2', this.prefs.tokenVolume * 0.62, {
      rate: 1.28,
      throttleKey: 'arrow-slide',
      cooldownMs: 140,
    });
  }

  /** Crisp single knock on capturing an opponent pawn (no explosion, no double-trigger) */
  public playCapture(): void {
    this.playBuffer('woodHeavy', this.prefs.tokenVolume * 0.88, {
      rate: 1.06,
      throttleKey: 'capture-hit',
      cooldownMs: 280,
    });
  }

  /** Resonant bell when a pawn finishes into the center goal */
  public playGoalFinish(): void {
    this.playBuffer('bellGoal', this.prefs.tokenVolume * 0.85, {
      throttleKey: 'goal-finish',
      cooldownMs: 200,
    });
  }

  /** Heavy dull thud for Triple Six (6-6-6) turn loss & rollback */
  public playTripleSixLost(): void {
    this.playBuffer('softLoss', this.prefs.diceVolume * 0.92, {
      rate: 0.82,
      throttleKey: 'triple-six',
      cooldownMs: 400,
    });
  }

  /** Victory bell chime */
  public playVictory(): void {
    this.playBuffer('bellWin', this.prefs.tokenVolume * 0.9, {
      throttleKey: 'victory',
      cooldownMs: 500,
    });
  }

  /** Subtle tactile chip click for UI actions */
  public playClick(): void {
    this.playBuffer('chipLay1', Math.max(this.prefs.diceVolume, this.prefs.tokenVolume) * 0.42, {
      rate: 1.18,
      throttleKey: 'ui-click',
      cooldownMs: 65,
    });
  }
}

export const soundEngine = new SoundEngine();
