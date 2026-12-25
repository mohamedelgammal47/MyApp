import { useState, useEffect, memo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useSettings, useQuizSession, useAudio } from '../store';
import { IconBtn, Icon } from './ui';
import { usePWAInstall } from '../lib/usePWAInstall';
import { prefetchRoute, prefetchSettings } from '../lib/prefetch';
import { BrandRobotIcon } from './BrandRobotIcon';
import { useGameplayHeaderActive } from './GameplayHeaderPortal';

export const GAME_PLAY_ROUTES = [
  '/quiz',
  '/wheel',
  '/confidence',
  '/castles',
  '/vault',
  '/tug',
  '/daily-champion',
  '/formula3d',
  '/circle-connect',
  '/student-circles',
  '/queen-yara',
  '/champions-arena',
  '/monthly-view',
];

const MINI_GAME_ROUTES = GAME_PLAY_ROUTES.filter(r => r !== '/monthly-view');

function safeSessionGet(key: string): string | null {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function rememberRouteOrigin(key: 'qm_games_from' | 'qm_review_from', originPath: string) {
  try {
    if (originPath && !MINI_GAME_ROUTES.includes(originPath)) {
      sessionStorage.setItem(key, originPath);
    }
  } catch {}
}

const Header = memo(function Header() {
  const nav = useNavigate();
  const loc = useLocation();
  const { touchLocked, setTouchLocked, settingsOpen, openSettings } = useSettings();
  const { activeQuiz } = useQuizSession();
  const { musicPlaying, toggleMusic, sfxMuted, toggleSfx } = useAudio();
  const [fs, setFs] = useState(false);
  const { isInstallable, isInstalled, install: installPWA } = usePWAInstall();

  useEffect(() => {
    const h = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => {
      document.removeEventListener('fullscreenchange', h);
    };
  }, []);

  const handleInstallApp = async () => {
    await installPWA();
  };

  const toggleFs = () => {
    try {
      if (document.fullscreenElement) document.exitFullscreen();
      else document.documentElement.requestFullscreen();
    } catch {}
  };

  const isHome = loc.pathname === '/';
  const isGameplay = GAME_PLAY_ROUTES.includes(loc.pathname);
  const [compactHeader, setCompactHeader] = useState(false);
  const [hasGameplayQuestion, setHasGameplayQuestion] = useState(false);
  const hasPortalOwner = useGameplayHeaderActive();
  const hasMergedHeader = hasPortalOwner || hasGameplayQuestion;

  // Persist origin when arriving at /games or /review so Back never loops back into an exited game
  useEffect(() => {
    const stateFrom = (loc.state as any)?.from as string | undefined;
    if (loc.pathname === '/games' && stateFrom && !MINI_GAME_ROUTES.includes(stateFrom) && stateFrom !== '/games' && stateFrom !== '/play') {
      rememberRouteOrigin('qm_games_from', stateFrom);
    }
    if (loc.pathname === '/review' && stateFrom && stateFrom !== '/review') {
      rememberRouteOrigin('qm_review_from', stateFrom);
    }
  }, [loc.pathname, loc.state]);

  useEffect(() => {
    setCompactHeader(false);
    setHasGameplayQuestion(false);
  }, [loc.pathname]);

  useEffect(() => {
    const onCompact = (e: Event) => {
      const detail = (e as CustomEvent<{ compact?: boolean }>)?.detail;
      setCompactHeader(Boolean(detail?.compact));
    };
    const onGameplayQuestion = (e: Event) => {
      const detail = (e as CustomEvent<{ active?: boolean }>)?.detail;
      setHasGameplayQuestion(Boolean(detail?.active));
    };
    window.addEventListener('qm:header-compact', onCompact);
    window.addEventListener('qm:gameplay-question-active', onGameplayQuestion);
    return () => {
      window.removeEventListener('qm:header-compact', onCompact);
      window.removeEventListener('qm:gameplay-question-active', onGameplayQuestion);
    };
  }, []);

  const goHome = () => {
    nav('/', { replace: loc.pathname !== '/' });
  };

  const handleBack = () => {
    // 1. Give the active game / page first chance to step back ONE internal stage
    // (e.g., Question -> Board -> Setup, or Spotlight -> Paper, or Preview -> Generator)
    const stepBackEvent = new CustomEvent('qm:step-back', { cancelable: true });
    const notHandled = window.dispatchEvent(stepBackEvent);
    if (!notHandled) {
      return;
    }

    const path = loc.pathname;

    // 2. Clean hierarchical back (never calls blind nav(-1) into an exited game -> zero infinite loops)
    if (MINI_GAME_ROUTES.includes(path)) {
      nav('/games', { replace: true });
      return;
    }

    if (path === '/games' || path === '/play') {
      const stateFrom = (loc.state as any)?.from as string | undefined;
      const storedFrom = safeSessionGet('qm_games_from');
      const target =
        (stateFrom && !MINI_GAME_ROUTES.includes(stateFrom) && stateFrom !== '/games' && stateFrom !== '/play' && stateFrom) ||
        (storedFrom && !MINI_GAME_ROUTES.includes(storedFrom) && storedFrom !== '/games' && storedFrom !== '/play' && storedFrom) ||
        '/saved';
      nav(target, { replace: true });
      return;
    }

    if (path === '/review') {
      const stateFrom = (loc.state as any)?.from as string | undefined;
      const storedFrom = safeSessionGet('qm_review_from');
      const target =
        (stateFrom && stateFrom !== '/review' && stateFrom) ||
        (storedFrom && storedFrom !== '/review' && storedFrom) ||
        '/saved';
      nav(target, { replace: true });
      return;
    }

    if (path === '/monthly-view') {
      nav('/monthly', { replace: true });
      return;
    }

    if (path === '/bank') {
      const stateFrom = (loc.state as any)?.from as string | undefined;
      nav(stateFrom && stateFrom !== '/bank' ? stateFrom : '/saved', { replace: true });
      return;
    }

    if (['/generate', '/saved', '/monthly'].includes(path)) {
      nav('/', { replace: true });
      return;
    }

    nav('/', { replace: true });
  };

  // Gameplay Header: Reserved slim bar (never fixed/floating over questions)
  if (isGameplay) {
    const isMonthlyView = loc.pathname === '/monthly-view';
    const isMergedGameplayHeader = !isMonthlyView && hasMergedHeader;
    return (
      <header className={`shrink-0 ${touchLocked ? 'z-[50]' : 'z-30'} border-b border-[rgb(var(--c-border))]/60 surface pt-[env(safe-area-inset-top)] print:hidden`}>
        <div
          className={`w-full px-1.5 sm:px-2.5 ${
            isMergedGameplayHeader
              ? 'min-h-[48px] h-auto py-1'
              : compactHeader || isMonthlyView
              ? 'min-h-[46px] h-auto py-0.5'
              : 'min-h-[48px] h-auto py-0.5'
          } flex items-center justify-between gap-1.5 sm:gap-2 select-none`}
        >
          {/* RIGHT EDGE: Step Back + Direct Main Menu Home (smaller 14px icons, 44px touch height) */}
          <div className={`flex items-center gap-1 sm:gap-1.5 shrink-0 transition-opacity ${touchLocked ? 'pointer-events-none opacity-40' : ''}`}>
            <button
              type="button"
              onClick={handleBack}
              className={`font-display font-bold flex items-center justify-center gap-1 cursor-pointer transition-transform active:scale-95 shrink-0 touch-manipulation ${
                isMonthlyView ? 'px-2 py-1 text-[11px] rounded-lg min-h-[40px]' : 'px-2.5 py-1 text-[11px] sm:text-xs rounded-xl min-h-[44px] min-w-[44px]'
              } surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-[rgb(var(--c-text))] whitespace-nowrap`}
              title="رجوع خطوة للخلف"
            >
              <Icon name="ArrowRight" size={14} />
              <span className={isMonthlyView ? 'hidden md:inline' : ''}>رجوع</span>
            </button>

            <button
              type="button"
              onClick={goHome}
              className={`font-display font-bold flex items-center justify-center gap-1 cursor-pointer transition-transform active:scale-95 shrink-0 touch-manipulation ${
                isMonthlyView ? 'px-2 py-1 text-[11px] rounded-lg min-h-[40px]' : 'px-2.5 py-1 text-[11px] sm:text-xs rounded-xl min-h-[44px] min-w-[44px]'
              } surface2 border border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))] whitespace-nowrap`}
              title="القائمة الرئيسية"
              aria-label="القائمة الرئيسية"
            >
              <Icon name="Home" size={14} className="text-[rgb(var(--color-primary))]" />
              <span className={isMonthlyView ? 'hidden xl:inline' : 'hidden sm:inline'}>الرئيسية</span>
            </button>
          </div>

          {/* CENTER: Unified Monthly Toolbar Slot OR Multi-Row Merged Gameplay Slot OR Active Quiz Title */}
          {isMonthlyView ? (
            <div
              id="monthly-header-slot"
              ref={(el) => {
                if (el) window.dispatchEvent(new Event('qm:monthly-slot-ready'));
              }}
              className={`flex items-center justify-center flex-1 min-w-0 px-0.5 sm:px-1 overflow-x-auto header-scroll transition-opacity ${touchLocked ? 'pointer-events-none opacity-50' : ''}`}
            />
          ) : (
            <div className={`flex flex-col items-center justify-center flex-1 min-w-0 px-0.5 sm:px-1.5 transition-opacity ${touchLocked ? 'pointer-events-none opacity-50' : ''}`}>
              <div
                id="gameplay-question-slot"
                ref={(el) => {
                  if (el) window.dispatchEvent(new Event('qm:gameplay-slot-ready'));
                }}
                className={
                  isMergedGameplayHeader
                    ? 'w-full min-w-0 flex flex-col items-center justify-center gap-1'
                    : 'hidden'
                }
              />
              {!isMergedGameplayHeader && (
                <span
                  data-testid="header-quiz-name"
                  className={`font-display ${compactHeader ? 'text-[11px] sm:text-xs' : 'text-xs sm:text-sm'} font-black text-[rgb(var(--c-text))] truncate text-center max-w-full`}
                >
                  {activeQuiz?.name || 'تنافس تفاعلي'}
                </span>
              )}
            </div>
          )}

          {/* LEFT EDGE: Music, SFX Mute, Separated Lock, Fullscreen & Settings (14px icons, 44x44 touch targets) */}
          <div className="flex items-center gap-1 shrink-0">
            <div className={`flex items-center gap-1 ${touchLocked ? 'pointer-events-none opacity-40' : ''}`}>
              <IconBtn
                name="Music"
                iconSize={14}
                active={musicPlaying}
                title={musicPlaying ? 'إيقاف الموسيقى الخلفية' : 'تشغيل الموسيقى الخلفية'}
                onClick={toggleMusic}
                className="!w-11 !h-11"
              />
              <IconBtn
                name={sfxMuted ? 'BellOff' : 'Bell'}
                iconSize={14}
                active={!sfxMuted}
                title={sfxMuted ? 'تفعيل المؤثرات الصوتية' : 'كتم المؤثرات الصوتية'}
                onClick={toggleSfx}
                className="!w-11 !h-11"
              />
            </div>

            <span className="w-px h-5 bg-[rgb(var(--c-border))]/70 mx-0.5 shrink-0" aria-hidden="true" />

            <IconBtn
              name="Lock"
              iconSize={14}
              active={false}
              title={touchLocked ? 'إلغاء قفل اللمس' : 'قفل اللمس أثناء الشرح'}
              onClick={() => setTouchLocked(v => !v)}
              className={
                touchLocked
                  ? 'on-dark !w-11 !h-11 !bg-red-600 !text-white !border-red-400 ring-2 ring-red-400/60 shadow-lg shadow-red-600/35 z-[60]'
                  : '!w-11 !h-11'
              }
            />

            <div className={`flex items-center gap-1 ${touchLocked ? 'pointer-events-none opacity-40' : ''}`}>
              <IconBtn
                name={fs ? 'Minimize' : 'Maximize'}
                iconSize={14}
                title="ملء الشاشة"
                onClick={toggleFs}
                className="hidden sm:flex !w-11 !h-11"
              />
              <span
                onPointerDown={prefetchSettings}
                className="inline-flex"
              >
                <IconBtn
                  name="Settings"
                  iconSize={14}
                  title="الإعدادات"
                  active={settingsOpen}
                  onClick={openSettings}
                  className="!w-11 !h-11"
                />
              </span>
            </div>
          </div>
        </div>
      </header>
    );
  }

  // Standard Header: Pinned Back & Home <button> outside any horizontal scroll container
  return (
    <header className={`shrink-0 ${touchLocked ? 'z-[50]' : 'z-30'} border-b border-[rgb(var(--c-border))] surface pt-[env(safe-area-inset-top)] relative`}>
      <div className="w-full px-2 sm:px-3 md:px-6 h-14 flex items-center justify-between gap-2 select-none">
        {/* RIGHT SIDE: Step-by-Step Back Button + Real <button> Home Identity */}
        <div className={`flex items-center gap-1.5 sm:gap-2 min-w-0 shrink-0 transition-opacity ${touchLocked ? 'pointer-events-none opacity-40' : ''}`}>
          {!isHome && (
            <button
              type="button"
              onClick={handleBack}
              className="font-display text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-transform active:scale-95 shrink-0 px-3 py-2 min-h-[40px] rounded-xl surface2 border border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))] whitespace-nowrap touch-manipulation"
              title="رجوع خطوة للخلف"
            >
              <Icon name="ArrowRight" size={16} />
              <span>رجوع</span>
            </button>
          )}

          <button
            type="button"
            onPointerDown={() => prefetchRoute('/saved')}
            onClick={goHome}
            className="flex items-center gap-2 sm:gap-2.5 px-1.5 py-1 min-h-[40px] rounded-xl hover:bg-black/5 dark:hover:bg-white/5 whitespace-nowrap cursor-pointer group transition-transform active:scale-95 touch-manipulation text-right"
            title="القائمة الرئيسية"
            aria-label="القائمة الرئيسية"
          >
            <BrandRobotIcon
              variant="compact"
              className="w-9 h-9 shrink-0 rounded-xl shadow-sm group-hover:scale-105 transition-transform"
            />
            <span className="font-display text-xs sm:text-sm md:text-base font-black text-[rgb(var(--c-text))] truncate">
              {'مساعد '}
              <span className="text-[#0174E9] inline-block ms-1">مستر محمد الجمال</span>
            </span>
          </button>
        </div>

        {/* LEFT SIDE: Direct Smartboard Controls */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <div className={`flex items-center gap-1 sm:gap-1.5 ${touchLocked ? 'pointer-events-none opacity-40' : ''}`}>
            <IconBtn
              name="Music"
              active={musicPlaying}
              title={musicPlaying ? 'إيقاف الموسيقى الخلفية' : 'تشغيل الموسيقى الخلفية'}
              onClick={toggleMusic}
            />
            <IconBtn
              name={sfxMuted ? 'BellOff' : 'Bell'}
              active={!sfxMuted}
              title={sfxMuted ? 'تفعيل المؤثرات الصوتية' : 'كتم المؤثرات الصوتية'}
              onClick={toggleSfx}
            />
          </div>

          <span className="w-px h-5 bg-[rgb(var(--c-border))]/70 mx-0.5 shrink-0" aria-hidden="true" />

          <IconBtn
            name="Lock"
            active={false}
            title={touchLocked ? 'إلغاء قفل اللمس' : 'قفل اللمس أثناء الشرح'}
            onClick={() => setTouchLocked(v => !v)}
            className={
              touchLocked
                ? 'on-dark !bg-red-600 !text-white !border-red-400 ring-2 ring-red-400/60 shadow-lg shadow-red-600/35 z-[60]'
                : ''
            }
          />

          <div className={`flex items-center gap-1 sm:gap-1.5 ${touchLocked ? 'pointer-events-none opacity-40' : ''}`}>
            <IconBtn name={fs ? 'Minimize' : 'Maximize'} title="ملء الشاشة" onClick={toggleFs} className="hidden sm:flex" />

            {!isInstalled && isInstallable && (
              <IconBtn
                name="Download"
                title="تثبيت التطبيق على الجهاز"
                onClick={handleInstallApp}
              />
            )}

            <span
              onPointerDown={prefetchSettings}
              className="inline-flex"
            >
              <IconBtn
                name="Settings"
                title="الإعدادات"
                active={settingsOpen}
                onClick={openSettings}
              />
            </span>
          </div>
        </div>
      </div>
    </header>
  );
});

export default Header;
