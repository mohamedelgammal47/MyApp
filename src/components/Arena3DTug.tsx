import React, { useEffect, useRef, useState } from 'react';

interface Arena3DTugProps {
  ropePosition: number;
  targetPulls: number;
  currentTurn: 'right' | 'left';
  teamRightName: string;
  teamLeftName: string;
}

type CartoonBackdrop = 'meadow' | 'beach' | 'school';

interface CartoonPullerProps {
  side: 'right' | 'left';
  index: number; // 0 = front, 1 = middle, 2 = anchor captain
  mood: 'winning' | 'losing' | 'neutral';
  isActiveTurn: boolean;
  isHeaving: boolean;
}

/**
 * Hand-crafted 2D Athletic Cartoon Character pulling the rope with bold outlines,
 * expressive eyes, headband, sneakers, and dynamic leaning animation anchored cleanly to rope grip.
 */
const CartoonPullerCharacter: React.FC<CartoonPullerProps> = ({
  side,
  index,
  mood,
  isActiveTurn,
  isHeaving,
}) => {
  const isRight = side === 'right';
  const dir = isRight ? -1 : 1; // direction facing center
  const jerseyColor = isRight ? '#2563eb' : '#ef4444';
  const jerseyLight = isRight ? '#60a5fa' : '#fca5a5';
  const jerseyDark = isRight ? '#1d4ed8' : '#b91c1c';
  const shortsColor = isRight ? '#1e3a8a' : '#7f1d1d';
  const bandColor = isRight ? '#38bdf8' : '#fbbf24';

  const skinTones = ['#fed7aa', '#fdba74', '#fde68a'];
  const hairColors = ['#1e293b', '#451a03', '#0f172a'];
  const skin = skinTones[index % skinTones.length];
  const hair = hairColors[index % hairColors.length];

  const scale = index === 2 ? 1.07 : index === 1 ? 1.0 : 0.95;

  // Dynamic lean angle: winning/heaving side leans harder away from center
  const baseLean = isRight ? 14 : -14;
  const moodExtra = mood === 'winning' ? (isRight ? 4 : -4) : 0;
  const heaveExtra = isHeaving ? (isRight ? 7 : -7) : isActiveTurn ? (isRight ? 3 : -3) : 0;
  const leanAngle = baseLean + moodExtra + heaveExtra;

  // Compensate hand X/Y slightly for pivot rotation around (0, 88) so hands clamp right on the rope (y=29)
  const handY = 29;
  const frontHandX = dir * (isRight ? 5 : 6);
  const backHandX = dir * (isRight ? 18 : 19);

  return (
    <g
      transform={`scale(${scale}) rotate(${leanAngle}, 0, 88)`}
      style={{
        transition: 'transform 0.45s cubic-bezier(0.34, 1.56, 0.64, 1)',
      }}
    >
      {/* Ground Contact Shadow */}
      <ellipse cx={0} cy={94} rx={29} ry={7} fill="rgba(15, 23, 42, 0.24)" />

      {/* Dust puff & effort kinetic lines when heaving or active */}
      {(isHeaving || isActiveTurn) && (
        <g transform={`translate(${isRight ? -25 : 25}, 88)`}>
          <circle cx={0} cy={0} r={8} fill="#fef3c7" stroke="#d97706" strokeWidth={2} opacity={0.9} />
          <circle cx={isRight ? -9 : 9} cy={-4} r={5.5} fill="#fffbeb" stroke="#d97706" strokeWidth={1.8} opacity={0.85} />
          {isHeaving && (
            <g stroke="#ffffff" strokeWidth={2.5} strokeLinecap="round" opacity={0.85}>
              <line x1={isRight ? -6 : 6} y1={-46} x2={isRight ? -18 : 18} y2={-46} />
              <line x1={isRight ? -4 : 4} y1={-36} x2={isRight ? -14 : 14} y2={-36} />
            </g>
          )}
        </g>
      )}

      {/* Back Leg (braced forward toward center) */}
      <g>
        <path d={`M ${dir * 6} 54 L ${dir * 24} 84`} stroke="#0f172a" strokeWidth={17} strokeLinecap="round" />
        <path d={`M ${dir * 6} 54 L ${dir * 24} 84`} stroke={skin} strokeWidth={11} strokeLinecap="round" />
        <g transform={`translate(${dir * 25}, 86)`}>
          <rect
            x={-13}
            y={-7}
            width={26}
            height={13}
            rx={6.5}
            fill={jerseyColor}
            stroke="#0f172a"
            strokeWidth={3}
          />
          <rect x={-13} y={2} width={26} height={4} rx={2} fill="#ffffff" stroke="#0f172a" strokeWidth={2} />
        </g>
      </g>

      {/* Front Leg (planted backward) */}
      <g>
        <path d={`M ${-dir * 8} 54 L ${-dir * 20} 86`} stroke="#0f172a" strokeWidth={17} strokeLinecap="round" />
        <path d={`M ${-dir * 8} 54 L ${-dir * 20} 86`} stroke={skin} strokeWidth={11} strokeLinecap="round" />
        <path d={`M ${-dir * 16} 76 L ${-dir * 20} 84`} stroke="#ffffff" strokeWidth={11} strokeLinecap="round" />
        <g transform={`translate(${-dir * 21}, 88)`}>
          <rect
            x={-13}
            y={-7}
            width={26}
            height={13}
            rx={6.5}
            fill={jerseyColor}
            stroke="#0f172a"
            strokeWidth={3}
          />
          <rect x={-13} y={2} width={26} height={4} rx={2} fill="#ffffff" stroke="#0f172a" strokeWidth={2} />
        </g>
      </g>

      {/* Cartoon Shorts */}
      <path
        d="M -18 42 Q 0 38 18 42 L 22 60 Q 0 64 -22 60 Z"
        fill={shortsColor}
        stroke="#0f172a"
        strokeWidth={3.2}
        strokeLinejoin="round"
      />

      {/* Cartoon Jersey Torso */}
      <rect
        x={-20}
        y={2}
        width={40}
        height={44}
        rx={16}
        fill={jerseyColor}
        stroke="#0f172a"
        strokeWidth={3.5}
      />
      <path d="M -17 15 H 17" stroke={jerseyLight} strokeWidth={6} strokeLinecap="round" />
      <circle cx={0} cy={26} r={9} fill="#ffffff" stroke={jerseyDark} strokeWidth={2} />
      <text x={0} y={30} textAnchor="middle" fontSize="11" fontWeight="900" fill="#0f172a">
        {index + 1}
      </text>

      {/* Back Arm gripping rope */}
      <path
        d={`M ${dir * 8} 14 Q ${dir * 26} 22 ${backHandX} ${handY}`}
        fill="none"
        stroke="#0f172a"
        strokeWidth={15}
        strokeLinecap="round"
      />
      <path
        d={`M ${dir * 8} 14 Q ${dir * 26} 22 ${backHandX} ${handY}`}
        fill="none"
        stroke={skin}
        strokeWidth={9.5}
        strokeLinecap="round"
      />
      <circle cx={backHandX} cy={handY} r={7.5} fill={skin} stroke="#0f172a" strokeWidth={3} />

      {/* Cartoon Head */}
      <g transform="translate(0, -24)">
        <path
          d={`M ${-dir * 18} -8 Q ${-dir * 34} -14 ${-dir * 38} -2`}
          fill="none"
          stroke="#0f172a"
          strokeWidth={8}
          strokeLinecap="round"
        />
        <path
          d={`M ${-dir * 18} -8 Q ${-dir * 34} -14 ${-dir * 38} -2`}
          fill="none"
          stroke={bandColor}
          strokeWidth={4.5}
          strokeLinecap="round"
        />

        <circle cx={0} cy={0} r={22} fill={skin} stroke="#0f172a" strokeWidth={3.5} />
        <path
          d="M -18 -12 Q -10 -28 2 -23 Q 14 -29 20 -12 Z"
          fill={hair}
          stroke="#0f172a"
          strokeWidth={3.2}
          strokeLinejoin="round"
        />
        <path
          d="M -21 -8 Q 0 -13 21 -8 L 21 -1 Q 0 -6 -21 -1 Z"
          fill={bandColor}
          stroke="#0f172a"
          strokeWidth={2.8}
          strokeLinejoin="round"
        />

        <ellipse cx={dir * 12} cy={5} rx={4.2} ry={2.6} fill="#fb7185" opacity={0.65} />
        <ellipse cx={-dir * 6} cy={5} rx={3.8} ry={2.4} fill="#fb7185" opacity={0.55} />

        {mood === 'winning' ? (
          <g stroke="#0f172a" strokeWidth={3} fill="none" strokeLinecap="round">
            <path d={`M ${dir * 4} -2 Q ${dir * 8} -7 ${dir * 12} -2`} />
            <path d={`M ${-dir * 8} -2 Q ${-dir * 4} -7 0 -2`} />
          </g>
        ) : (
          <g>
            <circle cx={dir * 8} cy={-2} r={4.2} fill="#ffffff" stroke="#0f172a" strokeWidth={2.4} />
            <circle cx={dir * 9.2} cy={-2} r={2.2} fill="#0f172a" />
            <circle cx={dir * 10} cy={-3.2} r={0.9} fill="#ffffff" />

            <circle cx={-dir * 3} cy={-2} r={4.2} fill="#ffffff" stroke="#0f172a" strokeWidth={2.4} />
            <circle cx={-dir * 1.8} cy={-2} r={2.2} fill="#0f172a" />
            <circle cx={-dir * 1} cy={-3.2} r={0.9} fill="#ffffff" />

            <path d={`M ${dir * 13} -7 L ${dir * 4} -5`} stroke="#0f172a" strokeWidth={2.8} strokeLinecap="round" />
            <path d={`M ${-dir * 8} -7 L 1 -5`} stroke="#0f172a" strokeWidth={2.8} strokeLinecap="round" />
          </g>
        )}

        {mood === 'winning' ? (
          <path
            d={`M ${-dir * 5} 7 Q ${dir * 4} 17 ${dir * 12} 7 Z`}
            fill="#ef4444"
            stroke="#0f172a"
            strokeWidth={2.5}
            strokeLinejoin="round"
          />
        ) : mood === 'losing' ? (
          <rect x={-6} y={7} width={15} height={7} rx={3.5} fill="#ffffff" stroke="#0f172a" strokeWidth={2.4} />
        ) : (
          <path
            d={`M ${-dir * 4} 9 Q ${dir * 4} 14 ${dir * 10} 8`}
            fill="none"
            stroke="#0f172a"
            strokeWidth={2.8}
            strokeLinecap="round"
          />
        )}

        {mood === 'losing' && (
          <path
            d={`M ${-dir * 16} -14 Q ${-dir * 21} -6 ${-dir * 16} -3 Q ${-dir * 11} -6 ${-dir * 16} -14 Z`}
            fill="#38bdf8"
            stroke="#0f172a"
            strokeWidth={2}
          />
        )}
      </g>

      {/* Front Arm gripping rope firmly */}
      <path
        d={`M ${-dir * 10} 16 Q ${-dir * 2} 29 ${frontHandX} ${handY}`}
        fill="none"
        stroke="#0f172a"
        strokeWidth={15.5}
        strokeLinecap="round"
      />
      <path
        d={`M ${-dir * 10} 16 Q ${-dir * 2} 29 ${frontHandX} ${handY}`}
        fill="none"
        stroke={skin}
        strokeWidth={10}
        strokeLinecap="round"
      />
      <circle cx={frontHandX} cy={handY} r={8} fill={skin} stroke="#0f172a" strokeWidth={3} />
    </g>
  );
};

export const Arena3DTug: React.FC<Arena3DTugProps> = React.memo(({
  ropePosition,
  targetPulls,
  currentTurn,
  teamRightName,
  teamLeftName,
}) => {
  const [backdrop, setBackdrop] = useState<CartoonBackdrop>('meadow');
  const [isHeaving, setIsHeaving] = useState(false);
  const prevPosRef = useRef(ropePosition);

  useEffect(() => {
    if (prevPosRef.current !== ropePosition) {
      prevPosRef.current = ropePosition;
      setIsHeaving(true);
      const timer = setTimeout(() => setIsHeaving(false), 750);
      return () => clearTimeout(timer);
    }
  }, [ropePosition]);

  const safeTarget = Math.max(1, targetPulls);
  const clampedPos = Math.max(-safeTarget, Math.min(safeTarget, ropePosition));
  const maxShiftPx = 185;
  const shiftPx = (clampedPos / safeTarget) * maxShiftPx;

  const rightMood: 'winning' | 'losing' | 'neutral' =
    clampedPos > 0 ? 'winning' : clampedPos < 0 ? 'losing' : 'neutral';
  const leftMood: 'winning' | 'losing' | 'neutral' =
    clampedPos < 0 ? 'winning' : clampedPos > 0 ? 'losing' : 'neutral';

  const steps: number[] = [];
  for (let s = -safeTarget; s <= safeTarget; s++) {
    steps.push(s);
  }

  const cycleBackdrop = () => {
    setBackdrop(prev => (prev === 'meadow' ? 'beach' : prev === 'beach' ? 'school' : 'meadow'));
  };

  const backdropLabel =
    backdrop === 'meadow' ? 'الحديقة' : backdrop === 'beach' ? 'الشاطئ' : 'ساحة المدرسة';

  // Rope path stays taut when pulled (clampedPos !== 0) or has subtle realistic center slack when tied
  const ropeSag = clampedPos === 0 ? 5 : 0;
  const ropePathD = `M 120 0 Q 600 ${ropeSag} 1080 0`;

  return (
    <div className="w-full h-full min-h-[250px] relative rounded-3xl overflow-hidden border-4 border-slate-900 shadow-xl select-none flex flex-col justify-between bg-sky-200">
      <svg
        viewBox="0 0 1200 430"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full block"
      >
        <defs>
          <linearGradient id="cartoonSkyMeadow" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="65%" stopColor="#bae6fd" />
            <stop offset="100%" stopColor="#e0f2fe" />
          </linearGradient>
          <linearGradient id="cartoonSkyBeach" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0ea5e9" />
            <stop offset="60%" stopColor="#7dd3fc" />
            <stop offset="100%" stopColor="#fef3c7" />
          </linearGradient>
          <linearGradient id="cartoonSkySchool" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#60a5fa" />
            <stop offset="65%" stopColor="#dbeafe" />
            <stop offset="100%" stopColor="#fef9c3" />
          </linearGradient>

          <pattern id="cartoonRopePattern" x="0" y="0" width="24" height="18" patternUnits="userSpaceOnUse">
            <rect x="0" y="0" width="24" height="18" fill="#d97706" />
            <path d="M -4 18 L 12 0 M 8 18 L 24 0" stroke="#78350f" strokeWidth="4.5" />
            <path d="M 2 18 L 18 0" stroke="#fde68a" strokeWidth="3" />
          </pattern>

          <linearGradient id="cartoonPitGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={backdrop === 'beach' ? '#0284c7' : '#92400e'} />
            <stop offset="100%" stopColor={backdrop === 'beach' ? '#0369a1' : '#451a03'} />
          </linearGradient>
        </defs>

        {/* 1. SKY BACKGROUND */}
        <rect
          x="0"
          y="0"
          width="1200"
          height="430"
          fill={
            backdrop === 'meadow'
              ? 'url(#cartoonSkyMeadow)'
              : backdrop === 'beach'
                ? 'url(#cartoonSkyBeach)'
                : 'url(#cartoonSkySchool)'
          }
        />

        {/* Sun */}
        <g transform="translate(600, 66)">
          <circle cx="0" cy="0" r="46" fill="#fde047" opacity="0.35" />
          <circle cx="0" cy="0" r="34" fill="#facc15" stroke="#0f172a" strokeWidth="3.5" />
          <circle cx="-10" cy="-4" r="3.5" fill="#0f172a" />
          <circle cx="10" cy="-4" r="3.5" fill="#0f172a" />
          <path d="M -9 6 Q 0 15 9 6" fill="none" stroke="#0f172a" strokeWidth="3" strokeLinecap="round" />
        </g>

        {/* Clouds */}
        <g fill="#ffffff" stroke="#0f172a" strokeWidth="3" strokeLinejoin="round">
          <g transform="translate(190, 72)">
            <path d="M -45 14 H 45 A 18 18 0 0 0 45 -20 A 24 24 0 0 0 4 -34 A 26 26 0 0 0 -42 -16 A 16 16 0 0 0 -45 14 Z" />
          </g>
          <g transform="translate(1010, 64) scale(0.9)">
            <path d="M -45 14 H 45 A 18 18 0 0 0 45 -20 A 24 24 0 0 0 4 -34 A 26 26 0 0 0 -42 -16 A 16 16 0 0 0 -45 14 Z" />
          </g>
          <g transform="translate(410, 48) scale(0.65)">
            <path d="M -45 14 H 45 A 18 18 0 0 0 45 -20 A 24 24 0 0 0 4 -34 A 26 26 0 0 0 -42 -16 A 16 16 0 0 0 -45 14 Z" />
          </g>
          <g transform="translate(795, 52) scale(0.7)">
            <path d="M -45 14 H 45 A 18 18 0 0 0 45 -20 A 24 24 0 0 0 4 -34 A 26 26 0 0 0 -42 -16 A 16 16 0 0 0 -45 14 Z" />
          </g>
        </g>

        {/* Bunting Flags */}
        <g>
          <path d="M 40 18 Q 300 62 600 22 Q 900 62 1160 18" fill="none" stroke="#0f172a" strokeWidth="3" />
          {[110, 190, 270, 350, 430, 510, 690, 770, 850, 930, 1010, 1090].map((bx, i) => {
            const colors = ['#ef4444', '#facc15', '#3b82f6', '#22c55e', '#a855f7', '#f97316'];
            const by = 28 + Math.sin((bx / 1200) * Math.PI * 2) * 10;
            return (
              <polygon
                key={bx}
                points={`${bx - 14},${by} ${bx + 14},${by} ${bx},${by + 26}`}
                fill={colors[i % colors.length]}
                stroke="#0f172a"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
            );
          })}
        </g>

        {/* 2. SCENERY */}
        {backdrop === 'meadow' && (
          <g stroke="#0f172a" strokeWidth="3.5">
            <path d="M -40 310 Q 240 205 560 310 Z" fill="#86efac" />
            <path d="M 640 310 Q 950 200 1240 310 Z" fill="#86efac" />
            <path d="M 260 310 Q 600 225 940 310 Z" fill="#4ade80" />
          </g>
        )}
        {backdrop === 'beach' && (
          <g stroke="#0f172a" strokeWidth="3.5">
            <rect x="0" y="245" width="1200" height="65" fill="#38bdf8" />
            <path d="M 0 265 Q 150 252 300 265 T 600 265 T 900 265 T 1200 265" fill="none" stroke="#e0f2fe" strokeWidth="4" />
          </g>
        )}
        {backdrop === 'school' && (
          <g stroke="#0f172a" strokeWidth="3.5">
            <path d="M -20 310 Q 300 230 600 310 Q 900 230 1220 310 Z" fill="#a7f3d0" />
            <g transform="translate(115, 245)">
              <rect x="-8" y="18" width="16" height="45" fill="#92400e" />
              <circle cx="0" cy="0" r="28" fill="#22c55e" />
            </g>
            <g transform="translate(1085, 245)">
              <rect x="-8" y="18" width="16" height="45" fill="#92400e" />
              <circle cx="0" cy="0" r="28" fill="#22c55e" />
            </g>
          </g>
        )}

        {/* 3. GROUND TURF, WIN ZONES & CENTRAL PIT */}
        <rect
          x="0"
          y="296"
          width="1200"
          height="134"
          fill={backdrop === 'beach' ? '#fde68a' : '#22c55e'}
          stroke="#0f172a"
          strokeWidth="4"
        />
        <rect x="0" y="296" width="1200" height="18" fill={backdrop === 'beach' ? '#fef08a' : '#4ade80'} />

        {/* Highlighted Victory Turf Threshold Zones (Right Blue / Left Red) */}
        <rect x={600 + maxShiftPx - 4} y="296" width="120" height="18" fill="#2563eb" opacity="0.35" />
        <rect x={600 - maxShiftPx - 116} y="296" width="120" height="18" fill="#ef4444" opacity="0.35" />

        {/* Central Pit at X=600 */}
        <g transform="translate(600, 314)">
          <ellipse cx="0" cy="8" rx="82" ry="22" fill="url(#cartoonPitGrad)" stroke="#0f172a" strokeWidth="4" />
          <ellipse cx="0" cy="10" rx="58" ry="12" fill={backdrop === 'beach' ? '#38bdf8' : '#78350f'} />
          <circle cx="-26" cy="8" r="5" fill={backdrop === 'beach' ? '#bae6fd' : '#b45309'} stroke="#0f172a" strokeWidth="2" />
          <circle cx="22" cy="11" r="6.5" fill={backdrop === 'beach' ? '#bae6fd' : '#b45309'} stroke="#0f172a" strokeWidth="2" />
          <circle cx="4" cy="4" r="3.5" fill={backdrop === 'beach' ? '#bae6fd' : '#b45309'} stroke="#0f172a" strokeWidth="1.8" />
        </g>

        {/* Center Chalk Threshold Line */}
        <line
          x1="600"
          y1="142"
          x2="600"
          y2="346"
          stroke="#ffffff"
          strokeWidth="5"
          strokeDasharray="10 7"
          opacity="0.7"
        />
        <line
          x1="600"
          y1="142"
          x2="600"
          y2="346"
          stroke="#0f172a"
          strokeWidth="2.5"
          strokeDasharray="10 7"
          opacity="0.55"
        />

        {/* Victory Goal Posts (Right Blue & Left Red) */}
        <g transform={`translate(${600 + maxShiftPx}, 296)`}>
          <line x1="0" y1="-68" x2="0" y2="20" stroke="#0f172a" strokeWidth="7.5" strokeLinecap="round" />
          <line x1="0" y1="-68" x2="0" y2="20" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M 0 -68 L 52 -51 L 0 -34 Z" fill="#2563eb" stroke="#0f172a" strokeWidth="3.2" strokeLinejoin="round" />
          <text x="23" y="-46" textAnchor="middle" fontSize="13" fontWeight="900" fill="#ffffff">نصر</text>
        </g>

        <g transform={`translate(${600 - maxShiftPx}, 296)`}>
          <line x1="0" y1="-68" x2="0" y2="20" stroke="#0f172a" strokeWidth="7.5" strokeLinecap="round" />
          <line x1="0" y1="-68" x2="0" y2="20" stroke="#ffffff" strokeWidth="3.2" strokeLinecap="round" />
          <path d="M 0 -68 L -52 -51 L 0 -34 Z" fill="#ef4444" stroke="#0f172a" strokeWidth="3.2" strokeLinejoin="round" />
          <text x="-23" y="-46" textAnchor="middle" fontSize="13" fontWeight="900" fill="#ffffff">نصر</text>
        </g>

        {/* 4. MOVING TAUT BRAIDED ROPE + CHARACTERS GROUP */}
        <g
          transform={`translate(${shiftPx}, 0)`}
          style={{
            transition: 'transform 0.6s cubic-bezier(0.34, 1.56, 0.64, 1)',
          }}
        >
          {/* Braided Fibrous Rope (Y = 236) */}
          <g transform="translate(0, 236)">
            {/* Shadow under rope */}
            <path d="M 124 6 Q 600 10 1076 6" fill="none" stroke="rgba(15, 23, 42, 0.3)" strokeWidth="14" strokeLinecap="round" />
            {/* Dark outer contour */}
            <path d={ropePathD} fill="none" stroke="#0f172a" strokeWidth="21" strokeLinecap="round" />
            {/* Fibrous braided fill */}
            <path d={ropePathD} fill="none" stroke="url(#cartoonRopePattern)" strokeWidth="14" strokeLinecap="round" />
            {/* Top specular highlight along taut rope */}
            <path d={`M 135 -4 Q 600 ${ropeSag - 4} 1065 -4`} fill="none" stroke="#fef3c7" strokeOpacity="0.45" strokeWidth="2.5" strokeLinecap="round" />

            {/* Left Loose Knot & Tassel */}
            <g transform="translate(120, 0)">
              <path d="M 0 0 L -26 -12 L -22 0 L -28 12 Z" fill="#d97706" stroke="#0f172a" strokeWidth="3.5" strokeLinejoin="round" />
              <circle cx="4" cy="0" r="12" fill="#fbbf24" stroke="#0f172a" strokeWidth="3.5" />
            </g>

            {/* Right Loose Knot & Tassel */}
            <g transform="translate(1080, 0)">
              <path d="M 0 0 L 26 -12 L 22 0 L 28 12 Z" fill="#d97706" stroke="#0f172a" strokeWidth="3.5" strokeLinejoin="round" />
              <circle cx="-4" cy="0" r="12" fill="#fbbf24" stroke="#0f172a" strokeWidth="3.5" />
            </g>
          </g>

          {/* RIGHT TEAM SQUAD (Blue) */}
          {[0, 1, 2].map(idx => (
            <g key={`right-char-${idx}`} transform={`translate(${745 + idx * 105}, 207)`}>
              <CartoonPullerCharacter
                side="right"
                index={idx}
                mood={rightMood}
                isActiveTurn={currentTurn === 'right'}
                isHeaving={isHeaving}
              />
            </g>
          ))}

          {/* LEFT TEAM SQUAD (Red) */}
          {[0, 1, 2].map(idx => (
            <g key={`left-char-${idx}`} transform={`translate(${455 - idx * 105}, 207)`}>
              <CartoonPullerCharacter
                side="left"
                index={idx}
                mood={leftMood}
                isActiveTurn={currentTurn === 'left'}
                isHeaving={isHeaving}
              />
            </g>
          ))}

          {/* CENTER KNOT, RIBBON FLAG & DIRECTIONAL PULL CHEVRONS */}
          <g transform="translate(600, 236)">
            {/* Directional Tension Chevrons showing unmistakable pull direction */}
            {clampedPos !== 0 && (
              <g transform={`translate(${clampedPos > 0 ? 44 : -44}, 0)`}>
                <path
                  d={clampedPos > 0 ? 'M -8 -14 L 8 0 L -8 14' : 'M 8 -14 L -8 0 L 8 14'}
                  fill="none"
                  stroke="#0f172a"
                  strokeWidth="8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={clampedPos > 0 ? 'M -8 -14 L 8 0 L -8 14' : 'M 8 -14 L -8 0 L 8 14'}
                  fill="none"
                  stroke={clampedPos > 0 ? '#60a5fa' : '#f87171'}
                  strokeWidth="4.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </g>
            )}

            {/* Waving Center Ribbon Banner */}
            <path
              d="M -16 6 L 16 6 L 24 60 L 0 46 L -24 60 Z"
              fill={clampedPos > 0 ? '#2563eb' : clampedPos < 0 ? '#ef4444' : '#e11d48'}
              stroke="#0f172a"
              strokeWidth="3.8"
              strokeLinejoin="round"
            />
            <path d="M -8 10 L 8 10 L 12 46 L 0 38 L -12 46 Z" fill="#facc15" />

            {/* Rope Center Knot */}
            <circle cx="0" cy="0" r="18.5" fill="#facc15" stroke="#0f172a" strokeWidth="4" />
            <circle cx="0" cy="0" r="8" fill={clampedPos > 0 ? '#2563eb' : '#ef4444'} stroke="#0f172a" strokeWidth="2.5" />

            {/* Heaving Callout (Clean typography, no emoji) */}
            {isHeaving && (
              <g transform="translate(0, -56)">
                <rect x="-54" y="-22" width="108" height="34" rx="17" fill="#fef08a" stroke="#0f172a" strokeWidth="3.2" />
                <polygon points="-8,12 8,12 0,23" fill="#fef08a" stroke="#0f172a" strokeWidth="3" />
                <text x="0" y="0" textAnchor="middle" fontSize="15" fontWeight="900" fill="#0f172a">
                  سحبة قوية!
                </text>
              </g>
            )}
          </g>
        </g>

        {/* 5. FOREGROUND STEP TRACK BAR (Y = 382) */}
        <g transform="translate(600, 382)">
          <rect x={-maxShiftPx - 45} y="-22" width={(maxShiftPx + 45) * 2} height="44" rx="22" fill="#0f172a" opacity="0.92" />
          <line x1={-maxShiftPx} y1="0" x2={maxShiftPx} y2="0" stroke="#475569" strokeWidth="6" strokeLinecap="round" />
          <line
            x1={0}
            y1="0"
            x2={shiftPx}
            y2="0"
            stroke={clampedPos >= 0 ? '#38bdf8' : '#f87171'}
            strokeWidth="8.5"
            strokeLinecap="round"
          />

          {steps.map(step => {
            const sx = (step / safeTarget) * maxShiftPx;
            const isCenter = step === 0;
            const isReachedRight = clampedPos > 0 && step > 0 && step <= clampedPos;
            const isReachedLeft = clampedPos < 0 && step < 0 && step >= clampedPos;
            const isGoal = Math.abs(step) === safeTarget;

            const dotFill = isCenter
              ? '#facc15'
              : isReachedRight
                ? '#3b82f6'
                : isReachedLeft
                  ? '#ef4444'
                  : isGoal
                    ? step > 0
                      ? '#1e40af'
                      : '#991b1b'
                    : '#334155';

            return (
              <g key={step} transform={`translate(${sx}, 0)`}>
                <circle
                  cx="0"
                  cy="0"
                  r={isGoal || isCenter ? 14 : 10}
                  fill={dotFill}
                  stroke="#ffffff"
                  strokeWidth={isGoal || isCenter ? 3 : 2}
                />
                {isGoal ? (
                  /* Crisp vector victory star inside goal dot (replaces raw emoji) */
                  <polygon
                    points="0,-6.5 1.9,-2.1 6.6,-1.8 3,1.3 4.2,6 0,3.5 -4.2,6 -3,1.3 -6.6,-1.8 -1.9,-2.1"
                    fill="#fde047"
                  />
                ) : (
                  <text
                    x="0"
                    y="4"
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight="900"
                    fill={isCenter ? '#0f172a' : '#ffffff'}
                  >
                    {isCenter ? '0' : Math.abs(step)}
                  </text>
                )}
              </g>
            );
          })}
        </g>
      </svg>

      {/* Top Back-Row-Readable Team Banners & Backdrop Switcher */}
      <div className="absolute top-2.5 inset-x-3 flex items-center justify-between gap-2 pointer-events-none">
        {/* Right Team Banner */}
        <div
          className={`px-3.5 py-1.5 rounded-2xl border-2 shadow-md flex items-center gap-2.5 transition-transform ${
            currentTurn === 'right'
              ? 'on-dark active-turn-team bg-blue-600 text-white scale-105'
              : 'border-slate-900 bg-white/95 text-slate-900'
          }`}
          style={currentTurn === 'right' ? ({ '--turn-color': '#3B82F6' } as React.CSSProperties) : undefined}
        >
          <span className="w-3.5 h-3.5 rounded-full bg-blue-400 border-2 border-white shrink-0 shadow-sm" />
          <span
            className={`font-display font-black text-sm sm:text-base truncate max-w-[155px] ${
              currentTurn === 'right' ? 'active-turn-name' : ''
            }`}
            style={currentTurn === 'right' ? ({ '--turn-color': '#60A5FA' } as React.CSSProperties) : undefined}
          >
            {teamRightName}
          </span>
          <span className="px-2.5 py-0.5 rounded-lg bg-slate-900/25 font-mono font-black text-sm sm:text-base tabular-nums">
            {Math.max(0, ropePosition)}/{targetPulls}
          </span>
        </div>

        {/* Scene Switcher Button (Clean vector icon, no emoji) */}
        <button
          type="button"
          onClick={cycleBackdrop}
          className="pointer-events-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-300 hover:bg-amber-400 text-slate-950 border-2 border-slate-900 font-display font-black text-xs shadow-md active:scale-95 transition-transform cursor-pointer"
          title="تغيير الخلفية"
        >
          <svg viewBox="0 0 20 20" className="w-4 h-4 fill-none stroke-current" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="6.5" cy="6.5" r="2.5" />
            <path d="M2 16l4.5-5 3.5 3.5 3-4L18 16H2z" />
          </svg>
          <span>{backdropLabel}</span>
        </button>

        {/* Left Team Banner */}
        <div
          className={`px-3.5 py-1.5 rounded-2xl border-2 shadow-md flex items-center gap-2.5 transition-transform ${
            currentTurn === 'left'
              ? 'on-dark active-turn-team bg-red-600 text-white scale-105'
              : 'border-slate-900 bg-white/95 text-slate-900'
          }`}
          style={currentTurn === 'left' ? ({ '--turn-color': '#EF4444' } as React.CSSProperties) : undefined}
        >
          <span className="px-2.5 py-0.5 rounded-lg bg-slate-900/25 font-mono font-black text-sm sm:text-base tabular-nums">
            {Math.max(0, -ropePosition)}/{targetPulls}
          </span>
          <span
            className={`font-display font-black text-sm sm:text-base truncate max-w-[155px] ${
              currentTurn === 'left' ? 'active-turn-name' : ''
            }`}
            style={currentTurn === 'left' ? ({ '--turn-color': '#F87171' } as React.CSSProperties) : undefined}
          >
            {teamLeftName}
          </span>
          <span className="w-3.5 h-3.5 rounded-full bg-rose-400 border-2 border-white shrink-0 shadow-sm" />
        </div>
      </div>
    </div>
  );
});
