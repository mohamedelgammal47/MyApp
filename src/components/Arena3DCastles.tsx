import React, { useEffect, useMemo, useRef, useState } from 'react';

export interface Castle3DTeam {
  id: string;
  name: string;
  color: string;
  hp: number;
  shield: boolean;
  defeated: boolean;
  streak: number;
}

export interface CastleBattleFXEvent {
  id: number;
  type: 'cannon' | 'joker_cannon' | 'lightning' | 'shield' | 'repair' | 'self_hit';
  fromIdx: number;
  toIdx?: number;
}

interface Arena3DCastlesProps {
  teams: Castle3DTeam[];
  currentIdx: number;
  fxEvent: CastleBattleFXEvent | null;
  paused?: boolean;
}

interface Point2D {
  x: number;
  y: number;
}

function getCastlePositions(count: number): { positions: Point2D[]; scale: number } {
  if (count <= 1) {
    return { positions: [{ x: 500, y: 170 }], scale: 1.08 };
  }
  if (count === 2) {
    return {
      positions: [
        { x: 245, y: 178 },
        { x: 755, y: 178 },
      ],
      scale: 1.06,
    };
  }
  if (count === 3) {
    return {
      positions: [
        { x: 205, y: 198 },
        { x: 500, y: 118 },
        { x: 795, y: 198 },
      ],
      scale: 0.96,
    };
  }
  if (count === 4) {
    return {
      positions: [
        { x: 215, y: 116 },
        { x: 785, y: 116 },
        { x: 265, y: 230 },
        { x: 735, y: 230 },
      ],
      scale: 0.9,
    };
  }

  const rx = 385;
  const ry = 88;
  const cx = 500;
  const cy = 166;
  const positions: Point2D[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
    positions.push({
      x: Math.round(cx + Math.cos(angle) * rx),
      y: Math.round(cy + Math.sin(angle) * ry),
    });
  }
  const scale = count > 9 ? 0.68 : count > 6 ? 0.78 : 0.86;
  return { positions, scale };
}

function buildLightningPoints(target: Point2D): string {
  const x = target.x;
  const yTop = 10;
  const yEnd = target.y - 16;
  const mid1Y = yTop + (yEnd - yTop) * 0.34;
  const mid2Y = yTop + (yEnd - yTop) * 0.66;
  return `${x + 14},${yTop} ${x - 16},${mid1Y} ${x + 12},${mid1Y + 12} ${x - 14},${mid2Y} ${x + 8},${mid2Y + 8} ${x},${yEnd}`;
}

export const Arena3DCastles: React.FC<Arena3DCastlesProps> = ({
  teams,
  currentIdx,
  fxEvent,
  paused = false,
}) => {
  const [activeFx, setActiveFx] = useState<CastleBattleFXEvent | null>(null);
  const lastFxIdRef = useRef<number>(0);

  useEffect(() => {
    if (!fxEvent || fxEvent.id === lastFxIdRef.current) return;
    lastFxIdRef.current = fxEvent.id;
    setActiveFx(fxEvent);

    const timer = window.setTimeout(() => {
      setActiveFx(prev => (prev?.id === fxEvent.id ? null : prev));
    }, 900);

    return () => window.clearTimeout(timer);
  }, [fxEvent]);

  const { positions, scale } = useMemo(() => getCastlePositions(teams.length), [teams.length]);

  const isShaking =
    activeFx?.type === 'cannon' ||
    activeFx?.type === 'joker_cannon' ||
    activeFx?.type === 'lightning' ||
    activeFx?.type === 'self_hit';

  const projectileData = useMemo(() => {
    if (!activeFx || (activeFx.type !== 'cannon' && activeFx.type !== 'joker_cannon')) {
      return null;
    }
    const from = positions[activeFx.fromIdx];
    const to = activeFx.toIdx !== undefined ? positions[activeFx.toIdx] : undefined;
    if (!from || !to) return null;

    const startX = from.x;
    const startY = from.y - 36 * scale;
    const endX = to.x;
    const endY = to.y - 26 * scale;
    const midX = (startX + endX) / 2;
    const arcLift = Math.max(80, Math.abs(endX - startX) * 0.25);
    const ctrlY = Math.min(startY, endY) - arcLift;

    return {
      pathD: `M ${startX} ${startY} Q ${midX} ${ctrlY} ${endX} ${endY}`,
      endX,
      endY,
      isSuper: activeFx.type === 'joker_cannon',
    };
  }, [activeFx, positions, scale]);

  return (
    <div
      className="relative w-full h-full rounded-2xl overflow-hidden border border-slate-700/70 bg-[#070d1d] shadow-inner select-none"
      style={{
        animation: isShaking && !paused ? 'castleArenaShake 0.42s ease-out' : undefined,
      }}
    >
      <style>{`
        @keyframes castleArenaShake {
          0%, 100% { transform: translate3d(0, 0, 0); }
          20% { transform: translate3d(-4px, 3px, 0); }
          45% { transform: translate3d(4px, -3px, 0); }
          70% { transform: translate3d(-2px, 2px, 0); }
        }
        @keyframes castleShockwave {
          0% { transform: scale(0.35); opacity: 0.95; }
          100% { transform: scale(1.75); opacity: 0; }
        }
        @keyframes castleTurnPulse {
          0%, 100% { transform: scale(1); opacity: 0.72; }
          50% { transform: scale(1.07); opacity: 1; }
        }
        @keyframes castleFlagWave {
          0%, 100% { transform: skewY(0deg); }
          50% { transform: skewY(-7deg); }
        }
        @keyframes castleSmokeRise {
          0% { transform: translateY(0px) scale(0.85); opacity: 0.7; }
          100% { transform: translateY(-20px) scale(1.35); opacity: 0; }
        }
      `}</style>

      <svg
        viewBox="0 0 1000 320"
        preserveAspectRatio="xMidYMid meet"
        className="w-full h-full block"
        aria-label="ساحة حرب القلاع ثنائية الأبعاد"
      >
        <defs>
          <radialGradient id="arenaSeaGlow" cx="50%" cy="54%" r="60%">
            <stop offset="0%" stopColor="#172554" stopOpacity="0.94" />
            <stop offset="65%" stopColor="#0b132b" stopOpacity="0.97" />
            <stop offset="100%" stopColor="#040711" stopOpacity="1" />
          </radialGradient>
          <linearGradient id="stoneWallGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#e2e8f0" />
            <stop offset="55%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#475569" />
          </linearGradient>
          <linearGradient id="stoneTowerCylGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#64748b" />
            <stop offset="35%" stopColor="#e2e8f0" />
            <stop offset="75%" stopColor="#94a3b8" />
            <stop offset="100%" stopColor="#334155" />
          </linearGradient>
          <linearGradient id="damagedWallGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#94a3b8" />
            <stop offset="60%" stopColor="#475569" />
            <stop offset="100%" stopColor="#1e293b" />
          </linearGradient>
          <linearGradient id="islandGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#22c55e" stopOpacity="0.85" />
            <stop offset="40%" stopColor="#15803d" />
            <stop offset="100%" stopColor="#14532d" />
          </linearGradient>
          <pattern id="stoneAshlar" x="0" y="0" width="16" height="10" patternUnits="userSpaceOnUse">
            <rect width="16" height="10" fill="none" />
            <path d="M0 5 H16 M8 0 V5 M0 10 H16 M16 5 V10 M0 5 V10" stroke="#1e293b" strokeOpacity="0.28" strokeWidth="0.9" />
          </pattern>
        </defs>

        {/* Night Battlefield Sea Background */}
        <rect width="1000" height="320" fill="url(#arenaSeaGlow)" />

        {/* Tactical Water Rings */}
        <ellipse
          cx="500"
          cy="168"
          rx="412"
          ry="110"
          fill="none"
          stroke="#38bdf8"
          strokeOpacity="0.16"
          strokeWidth="2"
          strokeDasharray="10 8"
        />
        <ellipse
          cx="500"
          cy="168"
          rx="235"
          ry="60"
          fill="none"
          stroke="#6366f1"
          strokeOpacity="0.2"
          strokeWidth="1.5"
        />
        <line x1="500" y1="22" x2="500" y2="305" stroke="#334155" strokeOpacity="0.32" strokeDasharray="4 6" />
        <line x1="70" y1="168" x2="930" y2="168" stroke="#334155" strokeOpacity="0.32" strokeDasharray="4 6" />

        {/* Castles Layer */}
        {teams.map((team, idx) => {
          const pos = positions[idx] || { x: 500, y: 170 };
          const isCurrent = idx === currentIdx && !team.defeated;
          // 4 distinct structural health tiers
          const isLightDamage = !team.defeated && team.hp <= 65 && team.hp >= 35;
          const isCritical = !team.defeated && team.hp < 35;
          const hasCracks = isLightDamage || isCritical;

          const hpBarColor = team.defeated
            ? '#64748b'
            : team.hp > 60
            ? '#22c55e'
            : team.hp >= 35
            ? '#f59e0b'
            : '#ef4444';
          const shortName = team.name.length > 13 ? `${team.name.slice(0, 12)}…` : team.name;

          const isTargetHit =
            activeFx &&
            (((activeFx.type === 'cannon' || activeFx.type === 'joker_cannon') && activeFx.toIdx === idx) ||
              (activeFx.type === 'lightning' && activeFx.fromIdx !== idx && !team.defeated) ||
              (activeFx.type === 'self_hit' && activeFx.fromIdx === idx));

          const isShieldFx = activeFx?.type === 'shield' && activeFx.fromIdx === idx;
          const isRepairFx = activeFx?.type === 'repair' && activeFx.fromIdx === idx;

          return (
            <g
              key={team.id}
              transform={`translate(${pos.x}, ${pos.y}) scale(${scale})`}
              style={{
                opacity: team.defeated ? 0.52 : 1,
              }}
            >
              {/* Moat Ripple & Active Turn Spotlight Ring */}
              <ellipse
                cx="0"
                cy="18"
                rx="66"
                ry="22"
                fill="none"
                stroke={isCurrent ? '#fbbf24' : team.color}
                strokeWidth={isCurrent ? 3.5 : 1.5}
                strokeOpacity={isCurrent ? 0.95 : 0.28}
                style={
                  isCurrent && !paused
                    ? {
                        transformOrigin: '0px 18px',
                        animation: 'castleTurnPulse 1.5s ease-in-out infinite',
                      }
                    : undefined
                }
              />

              {/* Island Cliff & Grass Pedestal */}
              <ellipse cx="0" cy="18" rx="58" ry="18" fill="#020617" opacity="0.65" />
              <path
                d="M -54 10 Q 0 26 54 10 L 45 22 Q 0 34 -45 22 Z"
                fill="#78350f"
                stroke="#451a03"
                strokeWidth="1.6"
              />
              <ellipse cx="0" cy="10" rx="54" ry="14" fill="url(#islandGrad)" stroke="#4ade80" strokeOpacity="0.3" />

              {/* Castle Structure */}
              {team.defeated ? (
                /* Tier 4: Collapsed Ruins & Smoldering Crater */
                <g transform="translate(0, 2)">
                  <ellipse cx="0" cy="8" rx="38" ry="7" fill="#0f172a" opacity="0.65" />
                  <polygon
                    points="-38,10 -31,-10 -18,-3 -8,-18 6,-7 22,-15 38,10"
                    fill="#334155"
                    stroke="#0f172a"
                    strokeWidth="2"
                  />
                  {/* Broken Gatehouse Arch Remnant */}
                  <path d="M -8 10 L -8 0 A 8 8 0 0 1 6 -2 L 4 10 Z" fill="#0f172a" />
                  {/* Scattered Fallen Stone Blocks */}
                  <rect x="-28" y="3" width="13" height="7" rx="1.5" fill="#475569" stroke="#1e293b" strokeWidth="1" transform="rotate(-14 -21 6)" />
                  <rect x="12" y="2" width="15" height="8" rx="1.5" fill="#475569" stroke="#1e293b" strokeWidth="1" transform="rotate(16 19 6)" />
                  <rect x="-4" y="5" width="11" height="6" rx="1" fill="#64748b" stroke="#1e293b" strokeWidth="1" transform="rotate(-6 1 8)" />
                  {/* Ember Glow & Vector Smoke Plume */}
                  <ellipse cx="0" cy="4" rx="12" ry="4" fill="#ea580c" opacity="0.4" />
                  {!paused && (
                    <g style={{ animation: 'castleSmokeRise 2.2s ease-out infinite' }}>
                      <circle cx="-5" cy="-12" r="5" fill="#64748b" opacity="0.55" />
                      <circle cx="4" cy="-20" r="7" fill="#94a3b8" opacity="0.4" />
                    </g>
                  )}
                  {/* Clean Vector Fracture Emblem */}
                  <g transform="translate(0, -25)">
                    <circle cx="0" cy="0" r="10" fill="#7f1d1d" stroke="#f87171" strokeWidth="1.6" />
                    <path d="M -4 -4 L 4 4 M 4 -4 L -4 4" stroke="#fecaca" strokeWidth="2.4" strokeLinecap="round" />
                  </g>
                </g>
              ) : (
                <g transform={isCritical ? 'rotate(-3)' : isLightDamage ? 'rotate(-1.2)' : undefined}>
                  {/* Central Fortress Curtain Wall */}
                  <rect
                    x="-30"
                    y="-34"
                    width="60"
                    height="44"
                    rx="2"
                    fill={isCritical ? 'url(#damagedWallGrad)' : 'url(#stoneWallGrad)'}
                    stroke="#1e293b"
                    strokeWidth="1.8"
                  />
                  <rect x="-30" y="-34" width="60" height="44" rx="2" fill="url(#stoneAshlar)" />

                  {/* Upper Parapet Ledge */}
                  <rect x="-31" y="-37" width="62" height="5" rx="1" fill="#cbd5e1" stroke="#334155" strokeWidth="1.1" />

                  {/* Crenellated Battlements (Merlons) */}
                  <rect x="-29" y="-44" width="9.5" height="8" rx="1" fill="#e2e8f0" stroke="#334155" strokeWidth="1.1" />
                  <rect x="-14" y="-44" width="9.5" height="8" rx="1" fill="#e2e8f0" stroke="#334155" strokeWidth="1.1" />
                  <rect x="4.5" y="-44" width="9.5" height="8" rx="1" fill="#e2e8f0" stroke="#334155" strokeWidth="1.1" />
                  {!isCritical && (
                    <rect x="19.5" y="-44" width="9.5" height="8" rx="1" fill="#e2e8f0" stroke="#334155" strokeWidth="1.1" />
                  )}

                  {/* Central High Keep Tower & Spire */}
                  <rect x="-13" y="-60" width="26" height="25" rx="2" fill="url(#stoneTowerCylGrad)" stroke="#1e293b" strokeWidth="1.5" />
                  <rect x="-13" y="-60" width="26" height="25" fill="url(#stoneAshlar)" />
                  <rect x="-6" y="-53" width="3" height="7" rx="1.5" fill="#0f172a" />
                  <rect x="3" y="-53" width="3" height="7" rx="1.5" fill="#0f172a" />
                  <polygon points="-17,-60 0,-84 17,-60" fill={team.color} stroke="#0f172a" strokeWidth="1.6" />
                  <polygon points="0,-84 17,-60 0,-60" fill="#000000" fillOpacity="0.2" />

                  {/* Spire Pole & Animated Pennant */}
                  <line x1="0" y1="-84" x2="0" y2="-101" stroke="#f8fafc" strokeWidth="2.2" strokeLinecap="round" />
                  <path
                    d="M 1 -100 L 24 -94 L 1 -88 Z"
                    fill={team.color}
                    stroke="#ffffff"
                    strokeWidth="0.9"
                    style={
                      !paused
                        ? {
                            transformOrigin: '1px -94px',
                            animation: 'castleFlagWave 1.8s ease-in-out infinite',
                          }
                        : undefined
                    }
                  />

                  {/* Cylindrical Left Corner Bastion Tower */}
                  <rect x="-44" y="-40" width="18" height="50" rx="3" fill="url(#stoneTowerCylGrad)" stroke="#1e293b" strokeWidth="1.6" />
                  <rect x="-44" y="-40" width="18" height="50" fill="url(#stoneAshlar)" />
                  <rect x="-46" y="-43" width="22" height="5" rx="1" fill="#e2e8f0" stroke="#334155" strokeWidth="1" />
                  <rect x="-36.5" y="-26" width="3" height="8" rx="1.5" fill="#0f172a" />
                  <polygon points="-47,-43 -35,-63 -23,-43" fill={team.color} stroke="#0f172a" strokeWidth="1.5" />

                  {/* Cylindrical Right Corner Bastion Tower (Tilts when Critical) */}
                  <g transform={isCritical ? 'rotate(6 35 10)' : undefined}>
                    <rect x="26" y="-40" width="18" height="50" rx="3" fill="url(#stoneTowerCylGrad)" stroke="#1e293b" strokeWidth="1.6" />
                    <rect x="26" y="-40" width="18" height="50" fill="url(#stoneAshlar)" />
                    <rect x="24" y="-43" width="22" height="5" rx="1" fill="#e2e8f0" stroke="#334155" strokeWidth="1" />
                    <rect x="33.5" y="-26" width="3" height="8" rx="1.5" fill="#0f172a" />
                    <polygon points="23,-43 35,-63 47,-43" fill={team.color} stroke="#0f172a" strokeWidth="1.5" />
                  </g>

                  {/* Stone Arch Gatehouse with Timber Portcullis Door */}
                  <path d="M -11 10 L -11 -8 A 11 11 0 0 1 11 -8 L 11 10 Z" fill="#1e293b" stroke="#cbd5e1" strokeWidth="1.5" />
                  <path d="M -8.5 10 L -8.5 -7 A 8.5 8.5 0 0 1 8.5 -7 L 8.5 10 Z" fill="#451a03" />
                  <line x1="0" y1="-15" x2="0" y2="10" stroke="#78350f" strokeWidth="1.2" />
                  <line x1="-8" y1="-2" x2="8" y2="-2" stroke="#1e293b" strokeWidth="1.4" />
                  <line x1="-8" y1="4" x2="8" y2="4" stroke="#1e293b" strokeWidth="1.4" />

                  {/* Royal Shield Emblem Crest on Wall */}
                  <circle cx="0" cy="-25" r="5.5" fill={team.color} stroke="#ffffff" strokeWidth="1.4" />

                  {/* Tier 2 & 3 Structural Fractures */}
                  {hasCracks && (
                    <g>
                      <path
                        d="M -21 -31 L -13 -19 L -18 -9 L -11 -1 M 15 -29 L 21 -16 L 14 -6"
                        fill="none"
                        stroke="#0f172a"
                        strokeWidth="2.3"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      <ellipse cx="-16" cy="-18" rx="7" ry="5" fill="#0f172a" opacity="0.28" />
                    </g>
                  )}

                  {/* Tier 3 Critical Breach, Embers & Smoke Wisps */}
                  {isCritical && (
                    <g>
                      {/* Jagged Wall Breach revealing embers */}
                      <polygon points="8,-26 22,-22 25,-10 13,-8 7,-16" fill="#0f172a" stroke="#1e293b" strokeWidth="1.2" />
                      <polygon points="11,-22 19,-19 20,-12 13,-12" fill="#ea580c" opacity="0.85" />
                      <circle cx="16" cy="-16" r="2.2" fill="#fde047" />
                      {!paused && (
                        <g style={{ animation: 'castleSmokeRise 1.7s ease-out infinite' }}>
                          <circle cx="16" cy="-32" r="4.5" fill="#94a3b8" opacity="0.55" />
                          <circle cx="19" cy="-42" r="6" fill="#cbd5e1" opacity="0.35" />
                        </g>
                      )}
                    </g>
                  )}
                </g>
              )}

              {/* Active Turn Overhead Pointer */}
              {isCurrent && (
                <g transform="translate(0, -109)">
                  <polygon points="-9,-11 9,-11 0,1" fill="#fbbf24" stroke="#78350f" strokeWidth="1.6" />
                </g>
              )}

              {/* Energy Shield Dome + Vector Crest (No raw emoji) */}
              {team.shield && !team.defeated && (
                <g>
                  <path
                    d="M -56 10 A 56 66 0 0 1 56 10 Z"
                    fill="#22d3ee"
                    fillOpacity="0.16"
                    stroke="#38bdf8"
                    strokeWidth="2.6"
                    strokeDasharray="6 4"
                  />
                  <g transform="translate(40, -56)">
                    <path
                      d="M 0 -9 L 8 -6 V 1 C 8 6 0 10 0 10 C 0 10 -8 6 -8 1 V -6 Z"
                      fill="#0284c7"
                      stroke="#bae6fd"
                      strokeWidth="1.4"
                    />
                  </g>
                </g>
              )}

              {/* Streak Fire Badge (Vector flame, no raw emoji) */}
              {team.streak >= 2 && !team.defeated && (
                <g transform="translate(-40, -58)">
                  <rect x="-16" y="-11" width="32" height="18" rx="9" fill="#7c2d12" stroke="#fb923c" strokeWidth="1.3" />
                  <path d="M -6 3 C -9 0 -8 -4 -5 -6 C -5 -3 -3 -3 -3 -7 C 0 -4 0 1 -3 3 Z" fill="#fb923c" />
                  <text x="5" y="1.5" textAnchor="middle" fontSize="11" fontWeight="bold" fill="#fef3c7">
                    x{team.streak}
                  </text>
                </g>
              )}

              {/* FX Overlay Bursts (Shield / Repair / Hit) */}
              {isShieldFx && (
                <circle
                  cx="0"
                  cy="-22"
                  r="48"
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth="5"
                  style={{ transformOrigin: '0px -22px', animation: 'castleShockwave 0.7s ease-out forwards' }}
                />
              )}
              {isRepairFx && (
                <g>
                  <circle
                    cx="0"
                    cy="-22"
                    r="44"
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="5"
                    style={{ transformOrigin: '0px -22px', animation: 'castleShockwave 0.75s ease-out forwards' }}
                  />
                  <text x="0" y="-72" textAnchor="middle" fontSize="16" fontWeight="bold" fill="#6ee7b7">
                    +HP
                  </text>
                </g>
              )}
              {isTargetHit && (
                <circle
                  cx="0"
                  cy="-20"
                  r="44"
                  fill={activeFx?.type === 'self_hit' ? '#ef4444' : '#f97316'}
                  fillOpacity="0.28"
                  stroke={activeFx?.type === 'lightning' ? '#38bdf8' : '#fb7185'}
                  strokeWidth="4.5"
                  style={{ transformOrigin: '0px -20px', animation: 'castleShockwave 0.72s ease-out forwards' }}
                />
              )}

              {/* High-Contrast Back-Row-Readable Nameplate & HP HUD Pill */}
              <g transform="translate(0, 38)">
                <rect
                  x="-64"
                  y="-12"
                  width="128"
                  height="34"
                  rx="10"
                  fill="#0b1120"
                  fillOpacity="0.95"
                  stroke={isCurrent ? '#fbbf24' : team.color}
                  strokeWidth={isCurrent ? 2.4 : 1.5}
                />
                <text
                  x="0"
                  y="3"
                  textAnchor="middle"
                  fontSize="13"
                  fontWeight="800"
                  fill="#f8fafc"
                  style={{ fontFamily: 'Cairo, system-ui, sans-serif' }}
                >
                  {shortName}
                </text>
                {/* Thicker HP Bar */}
                <rect x="-54" y="9" width="74" height="7" rx="3.5" fill="#1e293b" />
                <rect
                  x="-54"
                  y="9"
                  width={Math.max(0, Math.min(100, team.hp)) * 0.74}
                  height="7"
                  rx="3.5"
                  fill={hpBarColor}
                />
                <text
                  x="39"
                  y="16.5"
                  textAnchor="middle"
                  fontSize="11.5"
                  fontWeight="800"
                  fill={team.defeated ? '#94a3b8' : '#ffffff'}
                  style={{ fontFamily: 'monospace' }}
                >
                  {team.defeated ? '0%' : `${team.hp}%`}
                </text>
              </g>
            </g>
          );
        })}

        {/* Cannon / Joker Cannon Arc & Projectile */}
        {projectileData && activeFx && (
          <g key={activeFx.id}>
            <path
              d={projectileData.pathD}
              fill="none"
              stroke={projectileData.isSuper ? '#c084fc' : '#fb923c'}
              strokeWidth={projectileData.isSuper ? 3.5 : 2.5}
              strokeDasharray="7 6"
              strokeOpacity="0.7"
            />
            <g>
              <circle
                r={projectileData.isSuper ? 14 : 9}
                fill={projectileData.isSuper ? '#a855f7' : '#f97316'}
                opacity="0.35"
              />
              <circle
                r={projectileData.isSuper ? 9 : 6}
                fill={projectileData.isSuper ? '#fde047' : '#fb923c'}
                stroke="#ffffff"
                strokeWidth="1.5"
              />
              <animateMotion
                dur="0.46s"
                repeatCount="1"
                fill="freeze"
                path={projectileData.pathD}
              />
            </g>
          </g>
        )}

        {/* Lightning Strike Bolts */}
        {activeFx?.type === 'lightning' && (
          <g key={`bolt-${activeFx.id}`}>
            {teams.map((t, idx) => {
              if (idx === activeFx.fromIdx || t.defeated) return null;
              const target = positions[idx];
              if (!target) return null;
              return (
                <polyline
                  key={t.id}
                  points={buildLightningPoints(target)}
                  fill="none"
                  stroke="#38bdf8"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}
          </g>
        )}
      </svg>

      {/* Top HUD Tag */}
      <div className="pointer-events-none absolute top-2.5 right-3 flex items-center gap-1.5 rounded-full bg-slate-950/92 border border-slate-700/80 px-3 py-1 text-[11px] font-display font-bold text-slate-200">
        <span className="w-2 h-2 rounded-full bg-amber-400" />
        <span>ساحة حصار القلاع</span>
      </div>
    </div>
  );
};
