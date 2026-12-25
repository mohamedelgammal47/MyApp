import React from 'react';

interface BrandRobotIconProps {
  /** 'compact' = crisp face for small UI bars; 'badge' = full badge including "مستر محمد الجمال" */
  variant?: 'compact' | 'badge';
  className?: string;
}

export const BrandRobotIcon: React.FC<BrandRobotIconProps> = ({
  variant = 'compact',
  className = 'w-9 h-9',
}) => {
  if (variant === 'badge') {
    return (
      <svg
        viewBox="0 0 120 120"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-label="أيقونة مساعد مستر محمد الجمال"
      >
        <defs>
          <linearGradient id="robotBodyGrad" x1="60" y1="20" x2="60" y2="85" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3B4049" />
            <stop offset="100%" stopColor="#22252B" />
          </linearGradient>
          <radialGradient id="robotAntennaGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#7DD3FC" />
            <stop offset="55%" stopColor="#0174E9" />
            <stop offset="100%" stopColor="#0174E9" stopOpacity="0" />
          </radialGradient>
        </defs>
        <rect width="120" height="120" rx="28" fill="#181818" />
        <rect x="4" y="4" width="112" height="112" rx="24" fill="#1F1F1F" stroke="#0174E9" strokeOpacity="0.45" strokeWidth="1.5" />

        {/* Antenna glow & bulb */}
        <circle cx="60" cy="14" r="10" fill="url(#robotAntennaGlow)" opacity="0.7" />
        <line x1="60" y1="28" x2="60" y2="17" stroke="#64748B" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="60" cy="14" r="4.8" fill="#0174E9" stroke="#7DD3FC" strokeWidth="1.2" />

        {/* Shoulders silhouette */}
        <path d="M40 86C40 78.5 48.5 74 60 74C71.5 74 80 78.5 80 86" fill="#2A2E35" />

        {/* Ear pods */}
        <rect x="24" y="44" width="7" height="18" rx="3.5" fill="#0174E9" />
        <rect x="89" y="44" width="7" height="18" rx="3.5" fill="#0174E9" />

        {/* Helmet */}
        <rect x="30" y="28" width="60" height="47" rx="21" fill="url(#robotBodyGrad)" stroke="#525864" strokeWidth="1.5" />
        <path d="M43 30C47 36 47 41 47 41" stroke="#181818" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M77 30C73 36 73 41 73 41" stroke="#181818" strokeOpacity="0.55" strokeWidth="1.5" strokeLinecap="round" />

        {/* Visor */}
        <rect x="37" y="36" width="46" height="31" rx="11" fill="#0E131B" stroke="#0174E9" strokeOpacity="0.55" strokeWidth="1.4" />
        <path d="M41 38.5H77C79 38.5 80.5 40 80.5 42V45C71 42 52 43 40 46V42C40 40 40.5 38.5 41 38.5Z" fill="#FFFFFF" fillOpacity="0.06" />

        {/* Smiling Eyes */}
        <path d="M44 51.5C44 47.6 50.5 47.6 53 51.5" stroke="#38BDF8" strokeWidth="3.6" strokeLinecap="round" />
        <path d="M67 51.5C67 47.6 73.5 47.6 76 51.5" stroke="#38BDF8" strokeWidth="3.6" strokeLinecap="round" />
        {/* Warm smile */}
        <path d="M53.5 58C56.5 62 63.5 62 66.5 58" stroke="#0174E9" strokeWidth="3.2" strokeLinecap="round" />

        {/* Nameplate */}
        <rect x="14" y="83" width="92" height="24" rx="12" fill="#14161A" stroke="#0174E9" strokeWidth="1.6" />
        <text
          x="60"
          y="99.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="11.5"
          fontWeight="800"
          fontFamily="Cairo, Tajawal, sans-serif"
        >
          مستر محمد الجمال
        </text>
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="16" fill="#181818" />
      <rect x="2" y="2" width="60" height="60" rx="14" fill="#1F1F1F" stroke="#0174E9" strokeOpacity="0.55" strokeWidth="1.6" />
      {/* Antenna */}
      <line x1="32" y1="19" x2="32" y2="11.5" stroke="#0174E9" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="9.5" r="4.5" fill="#0174E9" />
      <circle cx="31" cy="8.5" r="1.6" fill="#7DD3FC" />
      {/* Ear pods */}
      <rect x="8.5" y="29" width="5.5" height="13" rx="2.75" fill="#0174E9" />
      <rect x="50" y="29" width="5.5" height="13" rx="2.75" fill="#0174E9" />
      {/* Helmet */}
      <rect x="13" y="18.5" width="38" height="33" rx="14" fill="#2A2E35" stroke="#4D5461" strokeWidth="1.5" />
      {/* Visor */}
      <rect x="18" y="24.5" width="28" height="21" rx="8" fill="#0E131B" stroke="#0174E9" strokeOpacity="0.55" strokeWidth="1.3" />
      {/* Friendly curved eyes */}
      <path d="M22.5 35C22.5 32.1 25.6 32.1 27.6 35" stroke="#38BDF8" strokeWidth="3.2" strokeLinecap="round" />
      <path d="M36.4 35C36.4 32.1 39.5 32.1 41.5 35" stroke="#38BDF8" strokeWidth="3.2" strokeLinecap="round" />
      {/* Smile */}
      <path d="M27.5 40C29.5 42.5 34.5 42.5 36.5 40" stroke="#0174E9" strokeWidth="2.9" strokeLinecap="round" />
    </svg>
  );
};
