import React, { useEffect, useRef, useState } from 'react';

interface SafeItem {
  id: number;
  opened: boolean;
  prize?: {
    id?: string;
    type?: string;
    title: string;
    points: number;
  } | null;
}

interface Arena3DVaultProps {
  safes: SafeItem[];
  activeTeamColor: string;
  isJokerActive: boolean;
  lastOpenedSafeId: number | null;
  onSelectSafe: (safeId: number) => void;
  paused?: boolean;
}

export const Arena3DVault: React.FC<Arena3DVaultProps> = ({
  safes,
  activeTeamColor,
  isJokerActive,
  lastOpenedSafeId,
  onSelectSafe,
  paused = false,
}) => {
  const openedCount = safes.reduce((acc, s) => acc + (s.opened ? 1 : 0), 0);
  const progressRatio = safes.length > 0 ? Math.min(1, openedCount / safes.length) : 0;

  const [burstActive, setBurstActive] = useState(false);
  const lastCelebratedIdRef = useRef<number | null>(null);

  useEffect(() => {
    if (lastOpenedSafeId == null || lastOpenedSafeId === lastCelebratedIdRef.current) return;
    lastCelebratedIdRef.current = lastOpenedSafeId;
    setBurstActive(true);
    const timer = window.setTimeout(() => setBurstActive(false), 750);
    return () => window.clearTimeout(timer);
  }, [lastOpenedSafeId]);

  const handleDoorClick = () => {
    const nextUnopened = safes.find(s => !s.opened);
    if (nextUnopened) {
      onSelectSafe(nextUnopened.id);
    }
  };

  const accentColor = isJokerActive ? '#f59e0b' : activeTeamColor || '#22d3ee';
  const doorSlideX = Math.round(progressRatio * 52);
  const doorScaleX = Number((1 - progressRatio * 0.32).toFixed(3));

  return (
    <div className="relative w-full h-20 sm:h-24 rounded-2xl overflow-hidden border border-amber-500/35 bg-[#070b18] shadow-xl mb-1.5 shrink-0 select-none">
      <style>{`
        @keyframes vaultDialSpin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
        @keyframes vaultGemFloat {
          0%, 100% { transform: translateY(0px); }
          50% { transform: translateY(-4px); }
        }
        @keyframes vaultOpenBurst {
          0% { transform: scale(0.5); opacity: 0.95; }
          100% { transform: scale(1.65); opacity: 0; }
        }
      `}</style>

      {/* Chamber SVG */}
      <svg
        viewBox="0 0 900 200"
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full block"
        aria-label="خزينة بنك الكنوز ثنائية الأبعاد"
      >
        <defs>
          <radialGradient id="vaultSpotlight" cx="50%" cy="54%" r="55%">
            <stop offset="0%" stopColor={accentColor} stopOpacity="0.28" />
            <stop offset="55%" stopColor="#0f172a" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#040711" stopOpacity="1" />
          </radialGradient>
          <linearGradient id="goldIngotTop" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fef08a" />
            <stop offset="50%" stopColor="#f59e0b" />
            <stop offset="100%" stopColor="#b45309" />
          </linearGradient>
          <linearGradient id="steelRing" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#64748b" />
            <stop offset="50%" stopColor="#334155" />
            <stop offset="100%" stopColor="#1e293b" />
          </linearGradient>
          <linearGradient id="diamondGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#a7f3d0" />
            <stop offset="50%" stopColor="#10b981" />
            <stop offset="100%" stopColor="#047857" />
          </linearGradient>
        </defs>

        <rect width="900" height="200" fill="url(#vaultSpotlight)" />

        {/* Vault Chamber Floor & Perspective Lines */}
        <path d="M 0 164 L 900 164 L 900 200 L 0 200 Z" fill="#0b1120" />
        <line x1="0" y1="164" x2="900" y2="164" stroke="#334155" strokeWidth="2" />
        <line x1="110" y1="16" x2="210" y2="164" stroke="#1e293b" strokeWidth="1.5" />
        <line x1="790" y1="16" x2="690" y2="164" stroke="#1e293b" strokeWidth="1.5" />

        {/* Left Gold Ingot Stack */}
        <g transform="translate(150, 128)">
          <rect x="-46" y="16" width="44" height="18" rx="4" fill="url(#goldIngotTop)" stroke="#78350f" strokeWidth="1.4" />
          <rect x="2" y="16" width="44" height="18" rx="4" fill="url(#goldIngotTop)" stroke="#78350f" strokeWidth="1.4" />
          <rect x="-22" y="-3" width="44" height="18" rx="4" fill="url(#goldIngotTop)" stroke="#78350f" strokeWidth="1.4" />
          <polygon
            points="-58,8 -46,-10 -34,8 -46,24"
            fill="#38bdf8"
            stroke="#e0f2fe"
            strokeWidth="1"
            style={!paused ? { animation: 'vaultGemFloat 2.4s ease-in-out infinite' } : undefined}
          />
        </g>

        {/* Right Gold Ingot Stack */}
        <g transform="translate(750, 128)">
          <rect x="-46" y="16" width="44" height="18" rx="4" fill="url(#goldIngotTop)" stroke="#78350f" strokeWidth="1.4" />
          <rect x="2" y="16" width="44" height="18" rx="4" fill="url(#goldIngotTop)" stroke="#78350f" strokeWidth="1.4" />
          <rect x="-22" y="-3" width="44" height="18" rx="4" fill="url(#goldIngotTop)" stroke="#78350f" strokeWidth="1.4" />
          <polygon
            points="46,6 58,-12 70,6 58,22"
            fill="#f43f5e"
            stroke="#ffe4e6"
            strokeWidth="1"
            style={!paused ? { animation: 'vaultGemFloat 2.8s ease-in-out infinite' } : undefined}
          />
        </g>

        {/* Center Armored Vault Frame */}
        <g transform="translate(450, 102)">
          {/* Outer Steel Housing */}
          <circle cx="0" cy="0" r="76" fill="url(#steelRing)" stroke={accentColor} strokeWidth="3.5" />
          <circle cx="0" cy="0" r="64" fill="#030712" stroke="#475569" strokeWidth="2.5" />

          {/* Housing Rivets */}
          {Array.from({ length: 8 }).map((_, i) => {
            const angle = (i / 8) * Math.PI * 2;
            const rx = Math.round(Math.cos(angle) * 70);
            const ry = Math.round(Math.sin(angle) * 70);
            return <circle key={i} cx={rx} cy={ry} r="2.8" fill="#cbd5e1" />;
          })}

          {/* Inner Treasure Glow & Royal Diamond */}
          <circle cx="0" cy="0" r="56" fill={accentColor} fillOpacity={0.14 + progressRatio * 0.25} />
          <g style={!paused ? { animation: 'vaultGemFloat 2.2s ease-in-out infinite' } : undefined}>
            <polygon
              points="0,-32 24,-10 15,24 -15,24 -24,-10"
              fill="url(#diamondGrad)"
              stroke="#d1fae5"
              strokeWidth="1.8"
            />
            <polyline points="-24,-10 24,-10" stroke="#ecfdf5" strokeWidth="1.2" opacity="0.85" />
            <polyline points="-10,-10 0,24 10,-10" fill="none" stroke="#a7f3d0" strokeWidth="1.1" opacity="0.8" />
          </g>

          {/* Swinging Vault Door */}
          <g
            onClick={handleDoorClick}
            className="cursor-pointer"
            style={{
              transform: `translateX(${doorSlideX}px) scaleX(${doorScaleX})`,
              transition: 'transform 500ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          >
            <circle cx="0" cy="0" r="61" fill="url(#steelRing)" stroke="#94a3b8" strokeWidth="2.5" />
            <circle
              cx="0"
              cy="0"
              r="50"
              fill="#1e293b"
              stroke={isJokerActive ? '#fbbf24' : '#64748b'}
              strokeWidth="2"
            />
            {/* Metallic Locking Bolts on Door Edge */}
            {[-26, 0, 26].map(by => (
              <rect
                key={by}
                x="-63"
                y={by - 3}
                width="9"
                height="6"
                rx="2"
                fill="#cbd5e1"
                stroke="#334155"
                strokeWidth="1"
              />
            ))}
            {/* Dial Calibration Ticks */}
            {Array.from({ length: 12 }).map((_, i) => {
              const a = (i / 12) * Math.PI * 2;
              return (
                <line
                  key={`tick-${i}`}
                  x1={Math.round(Math.cos(a) * 34)}
                  y1={Math.round(Math.sin(a) * 34)}
                  x2={Math.round(Math.cos(a) * 41)}
                  y2={Math.round(Math.sin(a) * 41)}
                  stroke={i % 3 === 0 ? '#fbbf24' : '#64748b'}
                  strokeWidth={i % 3 === 0 ? 2 : 1.2}
                  strokeLinecap="round"
                />
              );
            })}

            {/* Rotating Golden Combination Wheel */}
            <g
              style={{
                transformOrigin: '0px 0px',
                animation: `vaultDialSpin ${isJokerActive ? '2.8s' : '9s'} linear infinite`,
                animationPlayState: paused ? 'paused' : 'running',
              }}
            >
              <circle cx="0" cy="0" r="24" fill="none" stroke="#fbbf24" strokeWidth="4.5" />
              <line x1="-22" y1="0" x2="22" y2="0" stroke="#fbbf24" strokeWidth="4" strokeLinecap="round" />
              <line x1="0" y1="-22" x2="0" y2="22" stroke="#fbbf24" strokeWidth="4" strokeLinecap="round" />
              <circle cx="0" cy="0" r="8" fill="#f59e0b" stroke="#fef3c7" strokeWidth="1.5" />
            </g>
          </g>

          {/* Celebration Shockwave When Safe Opens */}
          {burstActive && (
            <circle
              cx="0"
              cy="0"
              r="68"
              fill="none"
              stroke="#34d399"
              strokeWidth="5"
              style={{ transformOrigin: '0px 0px', animation: 'vaultOpenBurst 0.72s ease-out forwards' }}
            />
          )}
        </g>
      </svg>

      {/* Top HUD Overlay */}
      <div className="pointer-events-none absolute top-1.5 left-2.5 right-2.5 flex items-center justify-between gap-2">
        <div
          className="flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-slate-950/92 border text-[11px] font-display font-bold text-amber-300"
          style={{ borderColor: accentColor }}
        >
          <span
            className="w-2 h-2 rounded-full"
            style={{ backgroundColor: accentColor }}
          />
          <span>الخزينة الملكية التفاعلية</span>
        </div>

        <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-950/92 border border-slate-700 text-[11px] font-display font-black text-emerald-300 tabular-nums">
          <svg viewBox="0 0 16 16" className="w-3 h-3 fill-emerald-400">
            <polygon points="8,1 14,6 8,15 2,6" />
          </svg>
          <span>الخزائن المفتوحة: {openedCount} / {safes.length}</span>
        </div>
      </div>
    </div>
  );
};
