# Audio Assets — Provenance & License

All sound effects in `public/assets/audio/` are **genuine recorded Foley audio files** from Kenney (www.kenney.nl), licensed under **Creative Commons Zero (CC0 1.0 Public Domain)** (`http://creativecommons.org/publicdomain/zero/1.0/`).

Processed with `ffmpeg` to mono 44.1 kHz, high-passed at 40 Hz, loudness-normalized (`loudnorm=I=-16:TP=-1.5:LRA=11`), and encoded as 96 kbps MP3 for cross-browser compatibility (iOS Safari, Android Chrome, Desktop).

Retrieved from the public mirror `github.com/receptron/mulmocast-media/tree/main/soundeffects/kenney`.

| File | Original Source | Pack | License |
|---|---|---|---|
| `dice-grab-1.mp3` | `kenney/casino-audio/dice-grab-1.ogg` | Casino Audio 1.1 | CC0 1.0 |
| `dice-grab-2.mp3` | `kenney/casino-audio/dice-grab-2.ogg` | Casino Audio 1.1 | CC0 1.0 |
| `dice-shake-1.mp3` | `kenney/casino-audio/dice-shake-1.ogg` | Casino Audio 1.1 | CC0 1.0 |
| `die-throw-1.mp3` | `kenney/casino-audio/die-throw-1.ogg` | Casino Audio 1.1 | CC0 1.0 |
| `die-throw-2.mp3` | `kenney/casino-audio/die-throw-2.ogg` | Casino Audio 1.1 | CC0 1.0 |
| `die-throw-3.mp3` | `kenney/casino-audio/die-throw-3.ogg` | Casino Audio 1.1 | CC0 1.0 |
| `die-throw-4.mp3` | `kenney/casino-audio/die-throw-4.ogg` | Casino Audio 1.1 | CC0 1.0 |
| `dice-throw-1.mp3` | `kenney/casino-audio/dice-throw-1.ogg` | Casino Audio 1.1 | CC0 1.0 |
| `chip-lay-1.mp3` | `kenney/casino-audio/chip-lay-1.ogg` | Casino Audio 1.1 | CC0 1.0 |
| `chip-lay-2.mp3` | `kenney/casino-audio/chip-lay-2.ogg` | Casino Audio 1.1 | CC0 1.0 |
| `chips-collide-1.mp3` | `kenney/casino-audio/chips-collide-1.ogg` | Casino Audio 1.1 | CC0 1.0 |
| `wood-tap-1.mp3` | `kenney/impact-sounds/impactWood_light_000.ogg` | Impact Sounds 1.0 | CC0 1.0 |
| `wood-tap-2.mp3` | `kenney/impact-sounds/impactWood_light_002.ogg` | Impact Sounds 1.0 | CC0 1.0 |
| `wood-heavy.mp3` | `kenney/impact-sounds/impactWood_heavy_001.ogg` | Impact Sounds 1.0 | CC0 1.0 |
| `bell-six.mp3` | `kenney/impact-sounds/impactBell_heavy_000.ogg` | Impact Sounds 1.0 | CC0 1.0 |
| `bell-goal.mp3` | `kenney/impact-sounds/impactBell_heavy_003.ogg` | Impact Sounds 1.0 | CC0 1.0 |
| `bell-win.mp3` | `kenney/impact-sounds/impactBell_heavy_004.ogg` | Impact Sounds 1.0 | CC0 1.0 |
| `soft-loss.mp3` | `kenney/impact-sounds/impactSoft_heavy_001.ogg` | Impact Sounds 1.0 | CC0 1.0 |

## Custom Skin Audio (Extracted from User-Provided Reference Video)

The three **Caravan** die roll clips were cleanly extracted via `ffmpeg` from the user-uploaded screen recording (`public/assets/aistudio/Screen_Recording_20261230_205409_9cbfedc1.mp4`) prior to the notification chime at `00:09` (normalized to mono 44.1 kHz, 96 kbps MP3):

| File | Video Segment | Duration |
|---|---|---|
| `caravan-roll-1.mp3` | `00:01.15 – 00:02.00` | `0.85s` |
| `caravan-roll-2.mp3` | `00:02.46 – 00:03.31` | `0.85s` |
| `caravan-roll-3.mp3` | `00:03.94 – 00:04.79` | `0.85s` |

