import { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, Btn } from './ui';
import Confetti from './Confetti';
import { useAudio } from '../store';
import { MEDIA } from '../appData';

export interface GameOption {
  id: string;
  to: string;
  title: string;
  icon: string;
  color: string;
  desc: string;
}

export const ALL_GAMES_FOR_WHEEL: GameOption[] = [
  { id: 'formula3d', to: '/formula3d', title: 'سباق الفورمولا والنيترو 2D', icon: 'Rocket', color: '#EF4444', desc: 'حلبة سباق ثنائية الأبعاد خفيفة وسريعة مع سيارات فورمولا وتحدي شحن النيترو' },
  { id: 'castles', to: '/castles', title: 'حرب القلاع والحصون 2D', icon: 'Castle', color: '#3B82F6', desc: 'معركة استراتيجية ثنائية الأبعاد خفيفة وسريعة بين القلاع والقذائف والدروع' },
  { id: 'tug', to: '/tug', title: 'شدّ الحبل التنافسي 2D', icon: 'Swords', color: '#EC4899', desc: 'مواجهة كرتونية خفيفة وحماسية لسحب الحبل بين فريقين' },
  { id: 'vault', to: '/vault', title: 'بنك الكنوز والمجوهرات 2D', icon: 'Gem', color: '#F59E0B', desc: 'فتح خزائن سرية وجمع الألماس ومضاعفة الرصيد في واجهة 2D سريعة' },
  { id: 'daily-champion', to: '/daily-champion', title: 'بطل التحدي اليومي', icon: 'Medal', color: '#0284C7', desc: '5 أسئلة بـ 20 ثانية دون أي خطأ لنيل الدرع الأزرق الملكي' },
  { id: 'wheel', to: '/wheel', title: 'العجلة الدوّارة', icon: 'Disc3', color: '#10B981', desc: 'اختيار الطالب أو المجموعة بالحظ مع تنافس شريف' },
  { id: 'confidence', to: '/confidence', title: 'تحدي الثقة', icon: 'Gauge', color: '#8B5CF6', desc: 'حدد ثقتك قبل كشف السؤال واربح بقدرها' },
  { id: 'circle-connect', to: '/circle-connect', title: 'الدوائر المتصلة', icon: 'Grid3x3', color: '#0284C7', desc: 'استولِ على الدوائر واصنع خطاً من 3 دوائر متصلة بلون فريقك' },
  { id: 'student-circles', to: '/student-circles', title: 'دوائر التقييم الفردي', icon: 'CircleDot', color: '#EA580C', desc: 'لوحة دوائر مرقمة لقياس مستوى كل طالب بمفرده مع الترقية والنقل' },
  { id: 'queen-yara', to: '/queen-yara', title: 'مملكة الملكة يارا', icon: 'Crown', color: '#7E22CE', desc: 'تدرّج عبر 4 مستويات ملكية بعدد الأسئلة الصحيحة وميزات تفاعلية لكل مستوى' },
  { id: 'champions-arena', to: '/champions-arena', title: 'ساحة الأبطال · الكونتيسا تسنيم', icon: 'Trophy', color: '#BE185D', desc: 'مبارزة بين فريقين يختار كل قائد بطلاً لخوض 5 أسئلة منفصلة على سبورة منقسمة' },
];

const WHEEL_PALETTE = [
  '#0284C7', '#1589FF', '#FF5E6D', '#EC4899', '#3B82F6', 
  '#F59E0B', '#8B5CF6', '#2EC484', '#A86CFF', '#E4572E', '#7C4DFF'
];

interface RandomGameWheelModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export default function RandomGameWheelModal({ isOpen, onClose }: RandomGameWheelModalProps) {
  const nav = useNavigate();
  const { playSfx } = useAudio();

  // Selected games included in wheel (all games by default as requested)
  const [selectedGameIds, setSelectedGameIds] = useState<string[]>(
    ALL_GAMES_FOR_WHEEL.map(g => g.id)
  );

  const [showCustomize, setShowCustomize] = useState(false);
  const [isSpinning, setIsSpinning] = useState(false);
  const [rotation, setRotation] = useState(0);
  const [chosenGame, setChosenGame] = useState<GameOption | null>(null);
  const [confettiBurst, setConfettiBurst] = useState(0);

  const wheelRef = useRef<HTMLDivElement | null>(null);
  const audioIntervalRef = useRef<any>(null);
  const spinTimeoutRef = useRef<any>(null);

  // Active pool of games
  const activeGames = useMemo(() => {
    const list = ALL_GAMES_FOR_WHEEL.filter(g => selectedGameIds.includes(g.id));
    return list.length >= 2 ? list : ALL_GAMES_FOR_WHEEL;
  }, [selectedGameIds]);

  const toggleGame = (id: string) => {
    if (selectedGameIds.includes(id)) {
      if (selectedGameIds.length <= 2) return; // keep at least 2
      setSelectedGameIds(prev => prev.filter(x => x !== id));
    } else {
      setSelectedGameIds(prev => [...prev, id]);
    }
  };

  const selectAll = () => setSelectedGameIds(ALL_GAMES_FOR_WHEEL.map(g => g.id));

  // Spin wheel logic
  const handleSpin = () => {
    if (isSpinning || activeGames.length === 0) return;

    setIsSpinning(true);
    setChosenGame(null);
    playSfx(MEDIA.spin);

    // Pick random target index
    const count = activeGames.length;
    const targetIdx = Math.floor(Math.random() * count);
    const segAngle = 360 / count;

    // Angle that puts targetIdx at top (pointer is at top 270 deg or 0 deg)
    // Pointer is at TOP (0 degrees). A segment covers [idx * segAngle, (idx + 1) * segAngle].
    // Center of segment is idx * segAngle + segAngle / 2.
    // To bring center of target segment to the top (0 deg / 360 deg), we rotate by:
    // (360 - (targetIdx * segAngle + segAngle / 2)) + extra full spins (5 to 8 turns)
    const extraSpins = 5 + Math.floor(Math.random() * 3);
    const targetCenterAngle = targetIdx * segAngle + segAngle / 2;
    // Normalized current rotation modulo 360
    const currentRot = rotation;
    const baseTarget = 360 - targetCenterAngle;
    const nextRotation = currentRot + (extraSpins * 360) + (baseTarget - (currentRot % 360) + 360) % 360;

    setRotation(nextRotation);

    // Play periodic ticking during deceleration
    let tickCount = 0;
    audioIntervalRef.current = setInterval(() => {
      tickCount++;
      if (tickCount % 3 === 0) {
        playSfx(MEDIA.correct);
      }
      if (tickCount > 25) {
        clearInterval(audioIntervalRef.current);
      }
    }, 150);

    // Spin animation duration: 4200ms
    if (spinTimeoutRef.current) clearTimeout(spinTimeoutRef.current);
    spinTimeoutRef.current = setTimeout(() => {
      clearInterval(audioIntervalRef.current);
      const winner = activeGames[targetIdx];
      setChosenGame(winner);
      setIsSpinning(false);
      setConfettiBurst(b => b + 1);
      playSfx(MEDIA.applause);
    }, 4200);
  };

  useEffect(() => {
    if (!isOpen) {
      if (audioIntervalRef.current) clearInterval(audioIntervalRef.current);
      if (spinTimeoutRef.current) clearTimeout(spinTimeoutRef.current);
      setIsSpinning(false);
    }
    return () => {
      if (audioIntervalRef.current) clearInterval(audioIntervalRef.current);
      if (spinTimeoutRef.current) clearTimeout(spinTimeoutRef.current);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const count = activeGames.length;
  const segAngle = 360 / count;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/88 overflow-y-auto animate-fade">
      <Confetti trigger={confettiBurst} />

      <div className="relative w-full max-w-2xl surface rounded-3xl border-2 border-amber-500/40 p-4 sm:p-6 shadow-2xl flex flex-col items-center max-h-[95vh] overflow-y-auto">
        {/* Close Button */}
        <button
          onClick={onClose}
          disabled={isSpinning}
          className="absolute top-4 left-4 p-2 rounded-2xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] transition-all cursor-pointer z-10 disabled:opacity-50"
        >
          <Icon name="X" size={20} />
        </button>

        {/* Header */}
        <div className="text-center mb-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-500/20 text-amber-300 border border-amber-500/30 text-xs font-black font-display mb-1.5">
            <span>🎡 قرعة فض الخلاف بين الطلاب</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-black text-[rgb(var(--c-text))]">
            عجلة اختيار اللعبة عشوائياً 🎯
          </h2>
          <p className="text-xs sm:text-sm text-[rgb(var(--c-muted))] max-w-md mx-auto">
            لو اختلف الطلاب على اللعبة، دع عجلة الحظ تختار اللعبة القادمة بعدل وحماس!
          </p>
        </div>

        {/* Winning Game Announcement Card */}
        {chosenGame && !isSpinning && (
          <div className="w-full mb-4 p-4 rounded-3xl bg-gradient-to-r from-amber-500/20 via-amber-500/30 to-amber-600/20 border-2 border-amber-400 text-center animate-pop shadow-xl">
            <div className="text-xs text-amber-300 font-bold mb-1">✨ وقع اختيار القرعة الدوّارة على:</div>
            <div className="flex items-center justify-center gap-3 mb-2 flex-wrap">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center text-white shadow-lg"
                style={{ background: chosenGame.color }}
              >
                <Icon name={chosenGame.icon} size={26} />
              </div>
              <h3 className="font-display text-2xl sm:text-3xl font-black text-amber-300">
                {chosenGame.title}
              </h3>
            </div>
            <p className="text-xs sm:text-sm text-[rgb(var(--c-text))] mb-3 max-w-lg mx-auto opacity-90">
              {chosenGame.desc}
            </p>
            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              <Btn
                size="lg"
                onClick={() => {
                  onClose();
                  nav(chosenGame.to);
                }}
                className="bg-gradient-to-r from-amber-500 to-amber-600 text-slate-950 font-black shadow-lg shadow-amber-500/30"
              >
                <Icon name="Play" size={18} />
                <span>بدء {chosenGame.title} الآن 🚀</span>
              </Btn>
              <Btn
                variant="outline"
                size="lg"
                onClick={handleSpin}
                className="border-amber-400 text-amber-300"
              >
                <Icon name="RotateCcw" size={18} />
                <span>تدوير مرة أخرى 🔄</span>
              </Btn>
            </div>
          </div>
        )}

        {/* Wheel Stage */}
        <div className="relative w-64 h-64 sm:w-80 sm:h-80 my-2 flex items-center justify-center select-none">
          {/* Top Indicator Needle */}
          <div className="absolute -top-3 z-30 flex flex-col items-center filter drop-shadow-md">
            <div className="w-0 h-0 border-l-[14px] border-l-transparent border-r-[14px] border-r-transparent border-t-[24px] border-t-amber-400 animate-pulse" />
          </div>

          {/* Outer Ring Shadow */}
          <div className="absolute inset-0 rounded-full border-8 border-amber-500/40 shadow-[0_0_35px_rgba(245,158,11,0.25)] pointer-events-none z-20" />

          {/* Rotating Wheel Body */}
          <div
            ref={wheelRef}
            className="w-full h-full rounded-full overflow-hidden relative shadow-2xl transition-transform"
            style={{
              transform: `rotate(${rotation}deg)`,
              transitionDuration: isSpinning ? '4.2s' : '0s',
              transitionTimingFunction: 'cubic-bezier(0.12, 0.8, 0.2, 1)',
            }}
          >
            <svg viewBox="-100 -100 200 200" className="w-full h-full transform -rotate-90">
              {activeGames.map((game, i) => {
                const startAngle = (i * segAngle * Math.PI) / 180;
                const endAngle = (((i + 1) * segAngle) * Math.PI) / 180;
                const midAngle = ((i + 0.5) * segAngle * Math.PI) / 180;

                const x1 = Math.cos(startAngle) * 100;
                const y1 = Math.sin(startAngle) * 100;
                const x2 = Math.cos(endAngle) * 100;
                const y2 = Math.sin(endAngle) * 100;

                const largeArc = segAngle > 180 ? 1 : 0;
                const pathData = `M 0 0 L ${x1} ${y1} A 100 100 0 ${largeArc} 1 ${x2} ${y2} Z`;

                // Text position along radius
                const textRadius = 65;
                const tx = Math.cos(midAngle) * textRadius;
                const ty = Math.sin(midAngle) * textRadius;
                const textRot = (midAngle * 180) / Math.PI + (midAngle > Math.PI / 2 && midAngle < (3 * Math.PI) / 2 ? 180 : 0);

                const color = WHEEL_PALETTE[i % WHEEL_PALETTE.length];

                return (
                  <g key={game.id}>
                    <path
                      d={pathData}
                      fill={color}
                      stroke="rgba(255,255,255,0.3)"
                      strokeWidth="1"
                    />
                    <text
                      x={tx}
                      y={ty}
                      fill="#ffffff"
                      fontSize={count > 8 ? "6" : "7.5"}
                      fontWeight="bold"
                      fontFamily="system-ui, sans-serif"
                      textAnchor="middle"
                      dominantBaseline="central"
                      transform={`rotate(${textRot}, ${tx}, ${ty})`}
                      className="no-select pointer-events-none"
                    >
                      {game.title.slice(0, 14)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Central Spin Button Pin */}
          <button
            onClick={handleSpin}
            disabled={isSpinning}
            className={`absolute z-20 w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-tr from-amber-500 via-yellow-400 to-amber-600 text-slate-950 font-black font-display text-xs sm:text-sm flex flex-col items-center justify-center shadow-2xl border-4 border-slate-900 transition-transform cursor-pointer ${
              isSpinning ? 'opacity-80 scale-95 animate-spin-slow' : 'hover:scale-105 active:scale-95'
            }`}
            title="تدوير العجلة"
          >
            <Icon name="Disc3" size={20} className={isSpinning ? 'animate-spin' : ''} />
            <span>{isSpinning ? 'تدور...' : 'دوّر 🎡'}</span>
          </button>
        </div>

        {/* Spin Action Button Below Wheel */}
        <div className="mt-4 flex items-center gap-2 justify-center w-full">
          <Btn
            size="xl"
            onClick={handleSpin}
            disabled={isSpinning}
            className="w-full max-w-xs bg-gradient-to-r from-amber-500 via-amber-400 to-amber-600 text-slate-950 font-black shadow-xl cursor-pointer active:scale-95"
          >
            <Icon name="RotateCw" size={20} className={isSpinning ? 'animate-spin' : ''} />
            <span>{isSpinning ? 'العجلة تدور الآن...' : 'تدوير عجلة الألعاب 🎡'}</span>
          </Btn>
        </div>

        {/* Customization Toggle */}
        <div className="w-full mt-4 pt-3 border-t border-[rgb(var(--c-border))]">
          <div className="flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => setShowCustomize(v => !v)}
              className="text-xs font-bold text-[rgb(var(--c-muted))] hover:text-amber-400 flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Icon name={showCustomize ? 'ChevronUp' : 'ChevronDown'} size={15} />
              <span>تخصيص الألعاب الموجودة على العجلة ({activeGames.length} من {ALL_GAMES_FOR_WHEEL.length})</span>
            </button>

            {showCustomize && (
              <button
                type="button"
                onClick={selectAll}
                className="text-[11px] font-bold text-amber-400 hover:underline cursor-pointer"
              >
                تحديد كل الألعاب
              </button>
            )}
          </div>

          {showCustomize && (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 p-3 surface2 rounded-2xl border border-[rgb(var(--c-border))] max-h-40 overflow-y-auto">
              {ALL_GAMES_FOR_WHEEL.map(g => {
                const isChecked = selectedGameIds.includes(g.id);
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => toggleGame(g.id)}
                    className={`flex items-center justify-between p-2 rounded-xl text-right text-xs transition-all border cursor-pointer ${
                      isChecked
                        ? 'border-amber-400 bg-amber-500/10 font-bold text-[rgb(var(--c-text))]'
                        : 'border-[rgb(var(--c-border))] opacity-50 text-[rgb(var(--c-muted))]'
                    }`}
                  >
                    <span className="truncate">{g.title}</span>
                    <Icon
                      name={isChecked ? 'CheckSquare' : 'Square'}
                      size={14}
                      className={isChecked ? 'text-amber-400' : 'text-[rgb(var(--c-muted))]'}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
