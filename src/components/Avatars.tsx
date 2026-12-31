import React from 'react';

interface AvatarProps {
  avatarId: string;
  name?: string;
  className?: string;
}

/**
 * Custom crisp SVG portraits matching the reference visual identity
 * (Malek, Lina, Khaled, Nour, and Bot) — zero external image URLs.
 */
export const PlayerAvatar: React.FC<AvatarProps> = ({ avatarId, name = 'Player', className = 'w-full h-full' }) => {
  if (avatarId === 'bot') {
    return (
      <svg viewBox="0 0 80 80" className={className} aria-label={name}>
        <defs>
          <radialGradient id="botBg" cx="50%" cy="35%" r="70%">
            <stop offset="0%" stopColor="#3b2678" />
            <stop offset="100%" stopColor="#12092b" />
          </radialGradient>
          <linearGradient id="botHead" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#f8fbff" />
            <stop offset="65%" stopColor="#c7d8fa" />
            <stop offset="100%" stopColor="#8ba9eb" />
          </linearGradient>
        </defs>
        <rect width="80" height="80" fill="url(#botBg)" />
        {/* Antenna */}
        <line x1="40" y1="12" x2="40" y2="21" stroke="#c7d8fa" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="40" cy="10" r="4.5" fill="#60a5fa" />
        <circle cx="38.5" cy="8.5" r="1.5" fill="#eff6ff" />
        {/* Ears */}
        <rect x="13" y="34" width="8" height="16" rx="4" fill="#93b4f5" />
        <rect x="59" y="34" width="8" height="16" rx="4" fill="#93b4f5" />
        {/* Shoulders */}
        <path d="M18 76c2-11 11-16 22-16s20 5 22 16" fill="#9cb9f5" />
        {/* Head */}
        <rect x="18" y="21" width="44" height="36" rx="14" fill="url(#botHead)" />
        {/* Visor */}
        <rect x="24" y="29" width="32" height="20" rx="8" fill="#10183a" />
        {/* Glowing Eyes */}
        <ellipse cx="33" cy="39" rx="4.2" ry="4.8" fill="#38bdf8" />
        <ellipse cx="47" cy="39" rx="4.2" ry="4.8" fill="#38bdf8" />
        <circle cx="31.5" cy="37" r="1.5" fill="#ffffff" />
        <circle cx="45.5" cy="37" r="1.5" fill="#ffffff" />
        {/* Smile */}
        <path d="M35 45.5q5 3.5 10 0" stroke="#7dd3fc" strokeWidth="2" strokeLinecap="round" fill="none" />
      </svg>
    );
  }

  if (avatarId === 'lina') {
    return (
      <svg viewBox="0 0 80 80" className={className} aria-label={name}>
        <defs>
          <radialGradient id="linaBg" cx="50%" cy="35%" r="75%">
            <stop offset="0%" stopColor="#6b2e5e" />
            <stop offset="100%" stopColor="#261028" />
          </radialGradient>
        </defs>
        <rect width="80" height="80" fill="url(#linaBg)" />
        <path d="M17 78c4-14 13-20 23-20s19 6 23 20" fill="#1f1629" />
        {/* Long dark wavy hair */}
        <path d="M18 40c0-15 10-25 22-25s22 10 22 25c0 16-4 28-8 31H26c-4-3-8-15-8-31z" fill="#2c1916" />
        {/* Neck */}
        <rect x="34" y="50" width="12" height="12" rx="4" fill="#dfae8f" />
        {/* Face */}
        <ellipse cx="40" cy="40" rx="14" ry="16" fill="#ecc0a2" />
        {/* Hair fringe */}
        <path d="M25 36c2-11 9-16 18-16 8 0 13 6 14 14-5-6-10-8-18-8-6 0-11 3-14 10z" fill="#3a201b" />
        {/* Brows & eyes */}
        <path d="M31 35q3-2 6 0M43 35q3-2 6 0" stroke="#2c1916" strokeWidth="1.6" fill="none" strokeLinecap="round" />
        <circle cx="34" cy="39" r="2.2" fill="#21120f" />
        <circle cx="46" cy="39" r="2.2" fill="#21120f" />
        <circle cx="34.8" cy="38.2" r="0.7" fill="#fff" />
        <circle cx="46.8" cy="38.2" r="0.7" fill="#fff" />
        {/* Warm smile */}
        <path d="M35.5 47q4.5 3.5 9 0" stroke="#b95858" strokeWidth="2" fill="none" strokeLinecap="round" />
      </svg>
    );
  }

  if (avatarId === 'khaled') {
    return (
      <svg viewBox="0 0 80 80" className={className} aria-label={name}>
        <defs>
          <radialGradient id="khaledBg" cx="50%" cy="35%" r="75%">
            <stop offset="0%" stopColor="#1e5645" />
            <stop offset="100%" stopColor="#0b241d" />
          </radialGradient>
        </defs>
        <rect width="80" height="80" fill="url(#khaledBg)" />
        <path d="M14 78c4-14 14-20 26-20s22 6 26 20" fill="#1b262c" />
        <rect x="33" y="49" width="14" height="12" rx="4" fill="#c99572" />
        <ellipse cx="40" cy="39" rx="14.5" ry="16" fill="#d9a784" />
        {/* Hair */}
        <path d="M25 36c0-13 6-19 15-19s15 6 15 19c-3-6-7-9-15-9s-12 3-15 9z" fill="#1c1411" />
        {/* Beard */}
        <path d="M26 42c1 10 7 15 14 15s13-5 14-15c-3 4-7 6-14 6s-11-2-14-6z" fill="#1e1512" />
        {/* Mustache */}
        <path d="M33 45q7-2.5 14 0" stroke="#1e1512" strokeWidth="2.8" strokeLinecap="round" />
        {/* Eyes */}
        <circle cx="34" cy="37" r="2.1" fill="#1a120f" />
        <circle cx="46" cy="37" r="2.1" fill="#1a120f" />
        <path d="M30 33q4-2 7 0M43 33q3-2 7 0" stroke="#1c1411" strokeWidth="1.8" fill="none" strokeLinecap="round" />
        <path d="M36 47.5q4 2.5 8 0" stroke="#e9c8b4" strokeWidth="1.4" fill="none" strokeLinecap="round" />
      </svg>
    );
  }

  if (avatarId === 'nour') {
    return (
      <svg viewBox="0 0 80 80" className={className} aria-label={name}>
        <defs>
          <radialGradient id="nourBg" cx="50%" cy="35%" r="75%">
            <stop offset="0%" stopColor="#1e4480" />
            <stop offset="100%" stopColor="#0b1a36" />
          </radialGradient>
        </defs>
        <rect width="80" height="80" fill="url(#nourBg)" />
        <path d="M16 78c4-14 13-20 24-20s20 6 24 20" fill="#2b3a67" />
        <path d="M19 39c0-15 9-25 21-25s21 10 21 25c0 15-3 26-7 30H26c-4-4-7-15-7-30z" fill="#3b261c" />
        <rect x="34" y="50" width="12" height="12" rx="4" fill="#d9a684" />
        <ellipse cx="40" cy="40" rx="13.8" ry="15.6" fill="#e6b796" />
        <path d="M26 35c2-11 9-15 15-15 7 0 12 5 13 13-5-5-11-7-17-6-5 1-8 4-11 8z" fill="#4b3123" />
        <circle cx="34" cy="39" r="2.2" fill="#24150e" />
        <circle cx="46" cy="39" r="2.2" fill="#24150e" />
        <circle cx="34.8" cy="38.2" r="0.7" fill="#fff" />
        <circle cx="46.8" cy="38.2" r="0.7" fill="#fff" />
        <path d="M35.5 47q4.5 3.2 9 0" stroke="#c05c5c" strokeWidth="1.9" fill="none" strokeLinecap="round" />
      </svg>
    );
  }

  // Default: Malek (cool sunglasses matching reference!)
  return (
    <svg viewBox="0 0 80 80" className={className} aria-label={name}>
      <defs>
        <radialGradient id="malekBg" cx="50%" cy="35%" r="75%">
          <stop offset="0%" stopColor="#61253a" />
          <stop offset="100%" stopColor="#240b18" />
        </radialGradient>
      </defs>
      <rect width="80" height="80" fill="url(#malekBg)" />
      {/* Jacket */}
      <path d="M13 78c4-14 14-20 27-20s23 6 27 20" fill="#181824" />
      <path d="M33 58l7 10 7-10" fill="#e2e8f0" />
      <rect x="33" y="49" width="14" height="12" rx="4" fill="#cc9975" />
      {/* Face */}
      <ellipse cx="40" cy="39" rx="14.5" ry="16" fill="#dca985" />
      {/* Styled Hair */}
      <path d="M24 35c0-13 6-20 17-20 10 0 15 7 15 20-3-7-8-10-16-10s-12 3-16 10z" fill="#1b1412" />
      {/* Groomed Beard */}
      <path d="M26 42c1 10 7 15 14 15s13-5 14-15c-3 4-7 6-14 6s-11-2-14-6z" fill="#1e1512" />
      {/* Aviator Sunglasses */}
      <path d="M26.5 34h12v5.5a5.5 5.5 0 0 1-5.5 5.5h-1a5.5 5.5 0 0 1-5.5-5.5V34z" fill="#111827" stroke="#eab308" strokeWidth="1.2" />
      <path d="M41.5 34h12v5.5a5.5 5.5 0 0 1-5.5 5.5h-1a5.5 5.5 0 0 1-5.5-5.5V34z" fill="#111827" stroke="#eab308" strokeWidth="1.2" />
      <line x1="38.5" y1="35.5" x2="41.5" y2="35.5" stroke="#eab308" strokeWidth="1.3" />
      {/* Specular glint on sunglasses */}
      <line x1="29" y1="37" x2="33" y2="41" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="44" y1="37" x2="48" y2="41" stroke="rgba(255,255,255,0.45)" strokeWidth="1.5" strokeLinecap="round" />
      {/* Confident grin */}
      <path d="M35.5 47.5q4.5 2.4 9 0" stroke="#f0d2be" strokeWidth="1.5" fill="none" strokeLinecap="round" />
    </svg>
  );
};
