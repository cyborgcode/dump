/** The app icon, drawn in the GNOME app icon style (rounded base with depth). */
export function AppIcon({ size = 128, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 128 128" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="dump-face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#62a0ea" />
          <stop offset="1" stopColor="#3584e4" />
        </linearGradient>
      </defs>
      <rect x="12" y="20" width="104" height="96" rx="18" fill="#1a5fb4" />
      <rect x="12" y="14" width="104" height="94" rx="18" fill="url(#dump-face)" />
      <rect x="34" y="27" width="60" height="70" rx="7" fill="#1a5fb4" opacity=".35" />
      <rect x="34" y="24" width="60" height="70" rx="7" fill="#ffffff" />
      <rect x="44" y="38" width="30" height="5" rx="2.5" fill="#3584e4" />
      <rect x="44" y="50" width="40" height="4" rx="2" fill="#c0bfbc" />
      <rect x="44" y="60" width="40" height="4" rx="2" fill="#c0bfbc" />
      <rect x="44" y="70" width="26" height="4" rx="2" fill="#c0bfbc" />
      <circle cx="90" cy="88" r="17" fill="#ffffff" />
      <circle cx="90" cy="88" r="12" fill="#e01b24" />
    </svg>
  );
}
