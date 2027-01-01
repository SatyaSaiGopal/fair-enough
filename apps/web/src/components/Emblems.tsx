export function ScalesEmblem({ className = 'w-12 h-12' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 80 64"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="feGoldScale" x1="0" y1="0" x2="0" y2="64" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff3cb" />
          <stop offset="48%" stopColor="#e6c565" />
          <stop offset="100%" stopColor="#9f7b20" />
        </linearGradient>
      </defs>
      <circle cx="40" cy="8" r="3.5" fill="url(#feGoldScale)" />
      <path
        d="M40 11v43M26 54h28M22 57h36M14 19h52"
        stroke="url(#feGoldScale)"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M17 19L9 38h16l-8-19zm46 0l-8 19h16l-8-19z"
        stroke="url(#feGoldScale)"
        strokeWidth="2"
        strokeLinejoin="round"
        fill="rgba(230,197,101,0.16)"
      />
      <path
        d="M8 38a9 5.5 0 0 0 18 0M54 38a9 5.5 0 0 0 18 0"
        fill="url(#feGoldScale)"
      />
    </svg>
  );
}

export function LaurelWreath({
  side,
  className = 'w-7 h-12',
}: {
  side: 'left' | 'right';
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 36 68"
      fill="none"
      className={`${className} ${side === 'right' ? '-scale-x-100' : ''}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="feLaurel" x1="0" y1="0" x2="36" y2="68" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#fff1c4" />
          <stop offset="55%" stopColor="#d4af37" />
          <stop offset="100%" stopColor="#8c6b1a" />
        </linearGradient>
      </defs>
      <path
        d="M28 62C12 52 8 34 16 14"
        stroke="url(#feLaurel)"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      {[
        'M16 13c-3-4-2-7 1-9 3 3 3 6-1 9z',
        'M12 21c-5-2-7-5-5-8 4 1 6 4 5 8z',
        'M10 30c-6-1-8-4-6-8 4 1 7 4 6 8z',
        'M11 40c-6 0-8-3-7-7 4 0 7 3 7 7z',
        'M15 49c-5 2-8 0-8-4 4-1 7 1 8 4z',
        'M21 57c-4 3-8 2-9-2 4-2 7-1 9 2z',
        'M19 18c4-3 7-3 9 0-2 3-5 4-9 0z',
        'M16 27c4-3 8-2 9 1-2 3-6 3-9-1z',
        'M16 37c4-2 8-1 9 2-3 3-6 2-9-2z',
        'M19 46c4-1 8 1 8 4-3 2-6 1-8-4z',
      ].map((d, idx) => (
        <path key={idx} d={d} fill="url(#feLaurel)" opacity="0.92" />
      ))}
    </svg>
  );
}
