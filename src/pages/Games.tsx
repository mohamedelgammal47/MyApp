import { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuizSession, useSettings } from '../store';
import { Icon } from '../components/ui';
import { interleaveQuestionTypes, shuffleQuestionChoices } from '../quizApi';
import { prefetchRoute } from '../lib/prefetch';
import { StartQuestionSelector } from '../components/StartQuestionSelector';

const RandomGameWheelModal = lazy(() => import('../components/RandomGameWheelModal'));

type GameCategory = 'all' | 'class' | 'teams' | 'luck';

const GAME_CATEGORIES: { id: GameCategory; label: string; icon: string }[] = [
  { id: 'all', label: 'الكل (12)', icon: 'LayoutGrid' },
  { id: 'class', label: 'عرض للفصل', icon: 'TvMinimalPlay' },
  { id: 'teams', label: 'منافسات الفرق', icon: 'Swords' },
  { id: 'luck', label: 'قرعة ومكافآت', icon: 'Sparkles' },
];

const GAMES = [
  {
    to: '/quiz',
    title: 'العرض المباشر للحصة',
    category: 'class' as GameCategory,
    icon: 'TvMinimalPlay',
    bgSolid: '#1D6FE8',
    rimSolid: '#1248A3',
    iconBoxBg: 'rgba(10, 25, 65, 0.24)',
  },
  {
    to: '/formula3d',
    title: 'سباق الفورمولا',
    category: 'teams' as GameCategory,
    icon: 'Rocket',
    bgSolid: '#D92D46',
    rimSolid: '#991B2E',
    iconBoxBg: 'rgba(69, 10, 20, 0.26)',
  },
  {
    to: '/castles',
    title: 'حرب القلاع',
    category: 'teams' as GameCategory,
    icon: 'Castle',
    bgSolid: '#4338CA',
    rimSolid: '#2B238A',
    iconBoxBg: 'rgba(24, 20, 72, 0.28)',
  },
  {
    to: '/tug',
    title: 'شدّ الحبل',
    category: 'teams' as GameCategory,
    icon: 'Swords',
    bgSolid: '#E11D48',
    rimSolid: '#9F1239',
    iconBoxBg: 'rgba(76, 5, 25, 0.26)',
  },
  {
    to: '/vault',
    title: 'بنك الكنوز',
    category: 'luck' as GameCategory,
    icon: 'Gem',
    bgSolid: '#D97706',
    rimSolid: '#92400E',
    iconBoxBg: 'rgba(69, 26, 3, 0.25)',
  },
  {
    to: '/daily-champion',
    title: 'بطل التحدي اليومي',
    category: 'class' as GameCategory,
    icon: 'Medal',
    bgSolid: '#0D9488',
    rimSolid: '#115E59',
    iconBoxBg: 'rgba(4, 47, 46, 0.26)',
  },
  {
    to: '/wheel',
    title: 'العجلة الدوّارة',
    category: 'luck' as GameCategory,
    icon: 'Disc3',
    bgSolid: '#059669',
    rimSolid: '#065F46',
    iconBoxBg: 'rgba(6, 78, 59, 0.26)',
  },
  {
    to: '/confidence',
    title: 'تحدي الثقة العلمية',
    category: 'luck' as GameCategory,
    icon: 'Gauge',
    bgSolid: '#6D28D9',
    rimSolid: '#4C1D95',
    iconBoxBg: 'rgba(46, 16, 101, 0.28)',
  },
  {
    to: '/circle-connect',
    title: 'الدوائر المتصلة',
    category: 'teams' as GameCategory,
    icon: 'Grid3x3',
    bgSolid: '#0284C7',
    rimSolid: '#0369A1',
    iconBoxBg: 'rgba(7, 45, 76, 0.28)',
  },
  {
    to: '/student-circles',
    title: 'دوائر التقييم الفردي',
    category: 'class' as GameCategory,
    icon: 'CircleDot',
    bgSolid: '#EA580C',
    rimSolid: '#9A3412',
    iconBoxBg: 'rgba(67, 20, 7, 0.28)',
  },
  {
    to: '/queen-yara',
    title: 'مملكة الملكة يارا',
    category: 'teams' as GameCategory,
    icon: 'Crown',
    bgSolid: '#7E22CE',
    rimSolid: '#581C87',
    iconBoxBg: 'rgba(59, 7, 100, 0.28)',
  },
  {
    to: '/champions-arena',
    title: 'ساحة الأبطال · الكونتيسا تسنيم',
    category: 'teams' as GameCategory,
    icon: 'Trophy',
    bgSolid: '#BE185D',
    rimSolid: '#831843',
    iconBoxBg: 'rgba(80, 7, 36, 0.28)',
  },
];

const TIMER_OPTIONS = [
  { value: 0, label: 'بدون مؤقت' },
  { value: 15, label: '15ث' },
  { value: 30, label: '30ث' },
  { value: 45, label: '45ث' },
  { value: 60, label: '60ث' },
  { value: 90, label: '90ث' },
  { value: 120, label: '120ث' },
];

export default function Games() {
  const nav = useNavigate();
  const { activeQuiz, setActiveQuiz, resetSessionStats } = useQuizSession();
  const { settings, update } = useSettings();
  const [shuffledNotice, setShuffledNotice] = useState(false);
  const [showWheelModal, setShowWheelModal] = useState(false);
  const [activeCategory, setActiveCategory] = useState<GameCategory>('all');
  const [startQuestionNum, setStartQuestionNum] = useState<number>(1);

  const currentTimer = typeof settings?.quizTimer === 'number' ? settings.quizTimer : 45;

  useEffect(() => {
    if (!activeQuiz) nav('/', { replace: true });
  }, [activeQuiz, nav]);

  const filteredGames = useMemo(() => {
    if (activeCategory === 'all') return GAMES;
    return GAMES.filter(g => g.category === activeCategory);
  }, [activeCategory]);

  if (!activeQuiz) return null;

  const totalQuestionsCount = activeQuiz.questions?.length || 0;

  const handleShuffle = () => {
    if (!activeQuiz.questions?.length) return;
    const randomizedChoices = activeQuiz.questions.map(q => shuffleQuestionChoices(q));
    const interleaved = interleaveQuestionTypes(randomizedChoices);
    setActiveQuiz({
      ...activeQuiz,
      questions: interleaved,
    });
    setShuffledNotice(true);
    setTimeout(() => setShuffledNotice(false), 2500);
  };

  return (
    <div className="min-h-full p-3 sm:p-5 lg:p-6 flex flex-col max-w-[1500px] mx-auto w-full pb-16 bg-[rgb(var(--color-bg))]">
      {/* Compact Unified Solid Header & Controls Bar */}
      <div className="surface rounded-3xl border-2 border-[rgb(var(--c-border))] p-4 md:p-5 mb-6 shadow-md">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
            <span
              className="w-12 h-12 rounded-2xl flex items-center justify-center text-white shrink-0 border-b-4 border-black/25 shadow-sm"
              style={{ background: 'rgb(var(--color-primary))' }}
            >
              <Icon name="Gamepad2" size={26} strokeWidth={2.4} duotone />
            </span>
            <h1 className="font-display text-2xl sm:text-3xl md:text-4xl font-black truncate text-[rgb(var(--c-text))]">
              {activeQuiz.name}{' '}
              <span className="text-lg sm:text-xl text-[rgb(var(--color-primary))] tabular-nums">
                ({activeQuiz.questions?.length || 0})
              </span>
            </h1>
          </div>

          {/* Quick Actions */}
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setShowWheelModal(true)}
              className="btn flex items-center gap-1.5 px-4 py-2.5 rounded-2xl text-sm sm:text-base font-display font-black bg-amber-400 hover:bg-amber-300 text-slate-950 border-b-4 border-amber-600 active:scale-95 active:translate-y-0.5 transition-transform duration-100 cursor-pointer whitespace-nowrap shadow-sm touch-manipulation"
            >
              <Icon name="Disc3" size={19} strokeWidth={2.5} duotone />
              <span>قرعة الألعاب</span>
            </button>

            <button
              type="button"
              onClick={handleShuffle}
              className={`flex items-center gap-1.5 px-4 py-2.5 rounded-2xl text-sm sm:text-base font-display font-bold transition-[transform,colors] duration-100 cursor-pointer active:scale-95 border-2 whitespace-nowrap touch-manipulation ${
                shuffledNotice
                  ? 'bg-emerald-600 text-white border-emerald-400'
                  : 'surface2 border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))]'
              }`}
            >
              <Icon name="Shuffle" size={18} strokeWidth={2.4} className={shuffledNotice ? 'animate-spin' : ''} />
              <span>{shuffledNotice ? 'تم الخلط' : 'خلط الأسئلة'}</span>
            </button>

            <button
              type="button"
              onPointerDown={() => prefetchRoute('/review')}
              onClick={() => nav('/review', { state: { from: '/games' } })}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl text-sm sm:text-base font-display font-bold surface2 border-2 border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))] transition-colors duration-100 cursor-pointer whitespace-nowrap touch-manipulation"
            >
              <Icon name="Edit3" size={17} strokeWidth={2.4} />
              <span>مراجعة الأسئلة</span>
            </button>
          </div>
        </div>

        {/* Inline Timer Strip & Start Question Selector */}
        <div className="mt-3.5 pt-3 border-t border-[rgb(var(--c-border))] space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <Icon name="Timer" size={19} strokeWidth={2.4} duotone className="text-amber-500 shrink-0" />
              <span className="font-display font-black text-sm sm:text-base text-[rgb(var(--c-text))]">
                مؤقت السؤال:
              </span>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              {TIMER_OPTIONS.map(opt => {
                const isSelected = currentTimer === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => update({ quizTimer: opt.value, explicitZeroTimer: opt.value === 0 })}
                    className={`px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-display font-black transition-colors duration-100 cursor-pointer border-2 whitespace-nowrap tabular-nums touch-manipulation ${
                      isSelected
                        ? 'bg-amber-400 text-slate-950 border-amber-500 shadow-xs'
                        : 'surface2 border-[rgb(var(--c-border))] hover:border-amber-400 text-[rgb(var(--c-text))]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <StartQuestionSelector
            startQuestionNum={startQuestionNum}
            setStartQuestionNum={setStartQuestionNum}
            totalQuestions={totalQuestionsCount}
          />
        </div>
      </div>

      {/* Category Filter Tabs */}
      <div className="flex items-center justify-center sm:justify-between gap-3 flex-wrap mb-7">
        <div className="flex items-center gap-1.5 p-1.5 surface rounded-2xl border-2 border-[rgb(var(--c-border))] overflow-x-auto max-w-full">
          {GAME_CATEGORIES.map(cat => {
            const active = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setActiveCategory(cat.id)}
                className={`px-4 py-2 rounded-xl font-display text-sm sm:text-base font-black flex items-center gap-2 transition-colors duration-100 cursor-pointer whitespace-nowrap shrink-0 touch-manipulation ${
                  active
                    ? 'bg-[rgb(var(--color-primary))] text-white shadow-sm'
                    : 'text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] hover:bg-[rgb(var(--c-surface2))]'
                }`}
              >
                <Icon name={cat.icon} size={18} strokeWidth={2.4} duotone={active} />
                <span>{cat.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Enlarged Crisp Tactile Spheres Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-x-5 gap-y-8 sm:gap-x-6 sm:gap-y-9 xl:gap-x-6 xl:gap-y-10 w-full flex-1 items-center justify-items-center py-3">
        {filteredGames.map(g => (
          <button
            key={g.to}
            type="button"
            onPointerDown={() => prefetchRoute(g.to)}
            onClick={() => {
              resetSessionStats();
              const allQ = activeQuiz?.questions || [];
              const startIdx = Math.max(0, (startQuestionNum || 1) - 1);
              const sliced = allQ.slice(startIdx);
              if (sliced.length > 0) {
                setActiveQuiz({
                  ...activeQuiz,
                  questions: sliced,
                });
              }
              nav(g.to, { state: { from: '/games' } });
            }}
            className="group relative w-[min(88vw,350px)] h-[min(88vw,350px)] sm:w-[285px] sm:h-[285px] md:w-[340px] md:h-[340px] lg:w-[305px] lg:h-[305px] xl:w-[288px] xl:h-[288px] 2xl:w-[342px] 2xl:h-[342px] rounded-full p-5 sm:p-5 md:p-6 text-white text-center transition-transform duration-100 hover:scale-[1.03] active:scale-95 active:translate-y-1 cursor-pointer flex flex-col items-center justify-between no-select touch-manipulation"
            style={{
              backgroundColor: g.bgSolid,
              border: '4px solid rgba(255, 255, 255, 0.24)',
              boxShadow: `0 10px 0 0 ${g.rimSolid}, 0 18px 30px rgba(0, 0, 0, 0.3)`,
            }}
          >
            <div className="absolute inset-2.5 rounded-full border border-white/20 pointer-events-none" />

            <div className="relative z-10 flex items-center justify-center shrink-0 pt-2">
              <div
                className="w-18 h-18 sm:w-16 sm:h-16 md:w-20 md:h-20 lg:w-18 lg:h-18 xl:w-17 xl:h-17 2xl:w-22 2xl:h-22 rounded-2xl flex items-center justify-center border-2 border-white/35 group-hover:scale-105 transition-transform duration-200"
                style={{ backgroundColor: g.iconBoxBg }}
              >
                <Icon name={g.icon} size={42} strokeWidth={2.3} duotone className="text-white sm:w-9 sm:h-9 md:w-11 md:h-11 xl:w-10 xl:h-10 2xl:w-12 2xl:h-12" />
              </div>
            </div>

            <div className="relative z-10 flex items-center justify-center px-3 my-auto">
              <h2 className="font-chunky text-[clamp(1.45rem,2.3vw,2.15rem)] leading-[1.18] [text-wrap:balance] text-white flex items-center justify-center gap-2 flex-wrap">
                <span className="drop-shadow-[0_3px_0_rgba(0,0,0,0.28)]">{g.title}</span>
              </h2>
            </div>

            <div className="relative z-10 px-5 py-2 sm:py-2.5 rounded-2xl bg-white text-slate-950 font-display text-sm md:text-base font-black flex items-center justify-center gap-1.5 border-b-4 border-slate-300 group-hover:bg-amber-300 group-hover:border-amber-500 transition-colors shrink-0 shadow-md mb-1">
              <span>ابدأ الآن</span>
              <Icon name="ArrowLeft" size={16} strokeWidth={2.6} className="transition-transform group-hover:-translate-x-1" />
            </div>
          </button>
        ))}
      </div>

      {/* Random Game Wheel Modal (mounted lazily only when opened) */}
      {showWheelModal && (
        <Suspense fallback={null}>
          <RandomGameWheelModal
            isOpen={showWheelModal}
            onClose={() => setShowWheelModal(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
