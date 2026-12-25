import React, { useMemo } from 'react';
import { TrackTimeOfDay } from '../lib/raceAudio';

export interface Formula2DTeam {
  id: string;
  name: string;
  color: string;
  score: number;
  distance: number;
  nitroCount: number;
  topSpeedKmh: number;
  streak: number;
}

interface Arena2DFormulaProps {
  teams: Formula2DTeam[];
  activeTeamIdx: number;
  targetDistance: number;
  timeOfDay: TrackTimeOfDay;
  boostingTeamIdx: number | null;
  boostTier?: 'normal' | 'super' | 'overdrive';
  stage: 'arena' | 'nitro_challenge';
}

/**
 * Hand-crafted crisp 2D Top-Down Formula 1 Car SVG facing LEFT (RTL racing direction: Start on Right -> Finish on Left)
 */
const FormulaCar2D: React.FC<{
  color: string;
  carNumber: number;
  isTurn: boolean;
  isBoosting: boolean;
  boostTier?: 'normal' | 'super' | 'overdrive';
  isNight: boolean;
}> = React.memo(({ color, carNumber, isTurn, isBoosting, boostTier, isNight }) => {
  const flamePrimary =
    boostTier === 'overdrive' ? '#38bdf8' : boostTier === 'super' ? '#facc15' : '#f97316';
  const flameCore =
    boostTier === 'overdrive' ? '#e0f2fe' : '#fef9c3';

  return (
    <svg
      viewBox="0 0 132 54"
      className="w-[82px] sm:w-[104px] md:w-[118px] h-auto overflow-visible shrink-0 select-none"
      aria-hidden="true"
    >
      {/* Headlight cone in night mode (pointing left toward finish line) */}
      {isNight && (
        <polygon
          points="14,19 -48,4 -48,50 14,35"
          fill="rgba(254, 249, 195, 0.22)"
        />
      )}

      {/* Ground contact shadow */}
      <ellipse cx="64" cy="31" rx="48" ry="18" fill="rgba(2, 6, 23, 0.42)" />

      {/* Nitro exhaust flame jets (trailing to the right behind the rear wing) */}
      {(isBoosting || isTurn) && (
        <g>
          <path
            d={
              isBoosting
                ? 'M 106 20 Q 134 27 106 34 Q 146 27 106 20 Z'
                : 'M 106 23 Q 119 27 106 31 Z'
            }
            fill={flamePrimary}
            opacity={isBoosting ? 0.95 : 0.7}
          />
          {isBoosting && (
            <>
              <path
                d="M 106 23 Q 130 27 106 31 Z"
                fill={flameCore}
                opacity={0.95}
              />
              <line x1="118" y1="16" x2="144" y2="16" stroke={flamePrimary} strokeWidth="2.5" strokeLinecap="round" opacity="0.8" />
              <line x1="122" y1="38" x2="148" y2="38" stroke={flamePrimary} strokeWidth="2.5" strokeLinecap="round" opacity="0.8" />
            </>
          )}
        </g>
      )}

      {/* Rear wing (right side) */}
      <rect x="94" y="6" width="12" height="42" rx="3" fill="#0f172a" stroke="#e2e8f0" strokeWidth="1.4" />
      <rect x="96" y="9" width="7" height="36" rx="2" fill={color} />

      {/* Rear slick tires */}
      <rect x="76" y="2" width="20" height="11" rx="4" fill="#0f172a" stroke="#475569" strokeWidth="1.4" />
      <rect x="76" y="41" width="20" height="11" rx="4" fill="#0f172a" stroke="#475569" strokeWidth="1.4" />
      <line x1="81" y1="5" x2="91" y2="5" stroke="#facc15" strokeWidth="1.5" strokeLinecap="round" />
      <line x1="81" y1="49" x2="91" y2="49" stroke="#facc15" strokeWidth="1.5" strokeLinecap="round" />

      {/* Front slick tires */}
      <rect x="25" y="4" width="18" height="10" rx="3.5" fill="#0f172a" stroke="#475569" strokeWidth="1.4" />
      <rect x="25" y="40" width="18" height="10" rx="3.5" fill="#0f172a" stroke="#475569" strokeWidth="1.4" />
      <line x1="30" y1="7" x2="38" y2="7" stroke="#facc15" strokeWidth="1.4" strokeLinecap="round" />
      <line x1="30" y1="47" x2="38" y2="47" stroke="#facc15" strokeWidth="1.4" strokeLinecap="round" />

      {/* Suspension struts */}
      <line x1="34" y1="14" x2="39" y2="23" stroke="#94a3b8" strokeWidth="2.2" />
      <line x1="34" y1="40" x2="39" y2="31" stroke="#94a3b8" strokeWidth="2.2" />
      <line x1="85" y1="13" x2="82" y2="21" stroke="#94a3b8" strokeWidth="2.2" />
      <line x1="85" y1="41" x2="82" y2="33" stroke="#94a3b8" strokeWidth="2.2" />

      {/* Front wing (left nose tip) */}
      <path
        d="M 8 10 L 19 8 L 22 27 L 19 46 L 8 44 Q 5 27 8 10 Z"
        fill="#0f172a"
        stroke="#e2e8f0"
        strokeWidth="1.3"
      />
      <rect x="10" y="11" width="5" height="32" rx="2" fill={color} />

      {/* Main aerodynamic fuselage + sidepods */}
      <path
        d="M 14 27 Q 18 20 34 19 L 52 13 L 86 14 Q 95 16 96 27 Q 95 38 86 40 L 52 41 L 34 35 Q 18 34 14 27 Z"
        fill={color}
        stroke="#0f172a"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />

      {/* Glossy center highlight stripe */}
      <path
        d="M 21 27 Q 32 23 56 22 L 88 22 L 88 26 L 56 26 Q 32 26 21 27 Z"
        fill="rgba(255,255,255,0.28)"
      />

      {/* Sidepod dark air intakes */}
      <rect x="52" y="15" width="16" height="4.5" rx="2" fill="#0f172a" opacity="0.6" />
      <rect x="52" y="34.5" width="16" height="4.5" rx="2" fill="#0f172a" opacity="0.6" />

      {/* Cockpit opening & Halo bar */}
      <ellipse cx="64" cy="27" rx="14" ry="7.5" fill="#0f172a" stroke="#cbd5e1" strokeWidth="1.4" />
      {/* Driver helmet */}
      <circle cx="62" cy="27" r="5.6" fill="#ffffff" stroke="#0f172a" strokeWidth="1.4" />
      <path d="M 57 25.5 Q 59.5 23 62 25.5 L 62 28.5 Q 59.5 31 57 28.5 Z" fill="#0284c7" />
      {/* Halo Y-strut */}
      <path d="M 51 27 L 57 27 M 57 27 Q 65 21 74 23 M 57 27 Q 65 33 74 31" fill="none" stroke="#e2e8f0" strokeWidth="1.8" strokeLinecap="round" />

      {/* Car number badge on nose */}
      <circle cx="38" cy="27" r="6.5" fill="#ffffff" stroke="#0f172a" strokeWidth="1.2" />
      <text
        x="38"
        y="30.2"
        textAnchor="middle"
        fontSize="9"
        fontWeight="900"
        fill="#0f172a"
        fontFamily="system-ui, sans-serif"
      >
        {carNumber}
      </text>
    </svg>
  );
});

export const Arena2DFormula: React.FC<Arena2DFormulaProps> = React.memo(
  ({ teams, activeTeamIdx, targetDistance, timeOfDay, boostingTeamIdx, boostTier, stage }) => {
    const isNight = timeOfDay === 'night';
    const safeTarget = Math.max(1, targetDistance);

    const rankMap = useMemo(() => {
      const sorted = teams
        .map((t, i) => ({ i, dist: t.distance, score: t.score }))
        .sort((a, b) => (b.dist !== a.dist ? b.dist - a.dist : b.score - a.score));
      const map: Record<number, number> = {};
      sorted.forEach((item, rIdx) => {
        map[item.i] = rIdx + 1;
      });
      return map;
    }, [teams]);

    const distanceMarkers = useMemo(() => {
      const q1 = Math.round(safeTarget * 0.25);
      const q2 = Math.round(safeTarget * 0.5);
      const q3 = Math.round(safeTarget * 0.75);
      return [
        { pct: 0, label: 'البداية' },
        { pct: 25, label: `${q1}م` },
        { pct: 50, label: `${q2}م` },
        { pct: 75, label: `${q3}م` },
        { pct: 100, label: 'النهاية 🏁' },
      ];
    }, [safeTarget]);

    return (
      <div
        className={`relative w-full h-full flex flex-col justify-between overflow-hidden rounded-3xl border-2 shadow-xl select-none transition-colors duration-300 ${
          isNight
            ? 'bg-slate-950 border-slate-700'
            : 'bg-emerald-800 border-emerald-950/50'
        }`}
      >
        {/* Top Stadium Rim & FIA Red/White Kerb Strip */}
        <div
          className={`relative shrink-0 px-3 sm:px-5 pt-2 pb-1.5 flex items-center justify-between gap-2 text-xs font-display font-black ${
            isNight
              ? 'bg-gradient-to-b from-slate-900 to-slate-950 text-sky-200'
              : 'bg-gradient-to-b from-emerald-700 to-emerald-800 text-emerald-50'
          }`}
        >
          <div className="flex items-center gap-2">
            <span>🏁 حلبة الجائزة الكبرى 2D</span>
            <span className="opacity-70">·</span>
            <span className="tabular-nums text-amber-300">المسافة: {safeTarget} متر</span>
          </div>
          <div className="flex items-center gap-2 text-[11px] sm:text-xs opacity-90">
            <span>{stage === 'nitro_challenge' ? '🔥 تفعيل النيترو!' : isNight ? '🌃 سباق ليلي بالكشافات' : '☀️ سباق نهاري'}</span>
          </div>
        </div>

        {/* Top FIA Red/White Racing Curbs */}
        <div
          className="h-2.5 w-full shrink-0"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, #dc2626 0 28px, #f8fafc 28px 56px)',
          }}
        />

        {/* MAIN 2D ASPHALT RACING CIRCUIT (RTL: Start on Right -> Finish Line on Left) */}
        <div
          className="relative flex-1 min-h-[210px] w-full flex flex-col justify-evenly overflow-hidden px-2 sm:px-4 py-1.5"
          style={{
            backgroundColor: isNight ? '#111827' : '#1e293b',
            backgroundImage: isNight
              ? 'radial-gradient(ellipse at 50% 0%, rgba(56, 189, 248, 0.14), transparent 65%)'
              : 'radial-gradient(ellipse at 50% 50%, rgba(255, 255, 255, 0.04), transparent 70%)',
          }}
        >
          {/* Distance Vertical Gate Lines (Right = 0% Start -> Left = 100% Finish) */}
          <div className="absolute inset-y-0 left-10 right-10 sm:left-14 sm:right-14 pointer-events-none">
            {distanceMarkers.map(m => (
              <div
                key={m.pct}
                className="absolute inset-y-0 flex flex-col items-center"
                style={{ right: `${m.pct}%` }}
              >
                {m.pct === 100 ? (
                  /* Checkered Finish Line Strip on Asphalt */
                  <div
                    className="h-full w-4 sm:w-5 opacity-95 border-x border-white/40"
                    style={{
                      backgroundImage:
                        'repeating-conic-gradient(#0f172a 0% 25%, #ffffff 0% 50%)',
                      backgroundSize: '12px 12px',
                    }}
                  />
                ) : m.pct === 0 ? (
                  <div className="h-full w-1 bg-emerald-400/80" />
                ) : (
                  <div className="h-full border-r-2 border-dashed border-slate-500/40" />
                )}
              </div>
            ))}
          </div>

          {/* Racing Lanes (One crisp horizontal lane per team) */}
          <div className="relative z-10 flex-1 flex flex-col justify-evenly gap-1.5 sm:gap-2">
            {teams.map((team, idx) => {
              const progressPct = Math.min(100, Math.max(0, (team.distance / safeTarget) * 100));
              const isTurn = idx === activeTeamIdx;
              const isBoosting = boostingTeamIdx === idx;
              const rank = rankMap[idx] || idx + 1;
              const rankMedal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `#${rank}`;

              return (
                <div
                  key={team.id}
                  className={`relative flex-1 min-h-[44px] max-h-[96px] rounded-xl flex items-center transition-colors duration-200 ${
                    isTurn
                      ? 'bg-white/[0.08] ring-2 ring-amber-400/80 shadow-lg'
                      : 'bg-white/[0.025] border border-dashed border-slate-600/45'
                  }`}
                >
                  {/* Colored Racing Progress Trail from Start (Right) to Car */}
                  <div
                    className="absolute inset-y-1.5 right-2 rounded-lg pointer-events-none transition-[width] duration-700 ease-out"
                    style={{
                      width: `calc(${progressPct}% * 0.82)`,
                      background: `linear-gradient(270deg, ${team.color}18 0%, ${team.color}55 100%)`,
                    }}
                  />

                  {/* Right-Side Lane Info Plate (Team Name, Rank, Meters) */}
                  <div className="relative z-20 pr-2 sm:pr-3 pl-1 flex items-center gap-1.5 sm:gap-2 shrink-0 pointer-events-none">
                    <span
                      className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center text-xs sm:text-sm font-black text-white shadow-sm shrink-0"
                      style={{ backgroundColor: team.color }}
                    >
                      {rankMedal}
                    </span>
                    <div className="bg-slate-950/85 border border-slate-700/80 rounded-lg px-2 py-0.5 sm:px-2.5 sm:py-1 leading-tight">
                      <div className="font-display font-black text-[11px] sm:text-sm text-white truncate max-w-[95px] sm:max-w-[140px]">
                        {team.name}
                      </div>
                      <div className="text-[10px] sm:text-[11px] font-bold text-amber-300 tabular-nums">
                        {team.distance}م · {team.score} ن
                      </div>
                    </div>
                  </div>

                  {/* Car Track Corridor (Moves smoothly from Right=0% Start to Left=100% Finish without clipping) */}
                  <div className="relative flex-1 h-full mx-2 sm:mx-4 overflow-visible">
                    <div
                      className="absolute top-1/2 flex items-center gap-1.5 will-change-transform"
                      style={{
                        right: `${progressPct}%`,
                        transform: `translate(${progressPct}%, -50%)`,
                        transition: 'right 1.05s cubic-bezier(0.22, 1, 0.36, 1), transform 1.05s cubic-bezier(0.22, 1, 0.36, 1)',
                      }}
                    >
                      <FormulaCar2D
                        color={team.color}
                        carNumber={idx + 1}
                        isTurn={isTurn}
                        isBoosting={isBoosting}
                        boostTier={boostTier}
                        isNight={isNight}
                      />
                      {isTurn && (
                        <span
                          className="hidden sm:inline-flex items-center px-2 py-0.5 rounded-lg text-[11px] font-display font-black text-white shadow-md whitespace-nowrap"
                          style={{ backgroundColor: team.color }}
                        >
                          دورهم 🏎️
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Bottom FIA Red/White Racing Curbs */}
        <div
          className="h-2.5 w-full shrink-0"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, #f8fafc 0 28px, #dc2626 28px 56px)',
          }}
        />

        {/* Bottom Distance Ruler Strip */}
        <div
          className={`relative shrink-0 h-7 px-10 sm:px-14 flex items-center justify-between text-[11px] sm:text-xs font-display font-black tabular-nums ${
            isNight
              ? 'bg-slate-900 text-slate-300'
              : 'bg-emerald-900 text-emerald-100'
          }`}
        >
          {distanceMarkers.map(m => (
            <span
              key={m.pct}
              className={m.pct === 100 ? 'text-amber-300' : m.pct === 0 ? 'text-emerald-300' : 'opacity-85'}
            >
              {m.label}
            </span>
          ))}
        </div>
      </div>
    );
  }
);
