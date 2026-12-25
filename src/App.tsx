import { Component, lazy, Suspense, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AppProvider, useSettings } from './store';
import AuthGate from './components/AuthGate';
import Header, { GAME_PLAY_ROUTES } from './components/Header';
import TouchLock from './components/TouchLock';
import ResumeSessionModal from './components/ResumeSessionModal';
import WindowUnloadGuard from './components/WindowUnloadGuard';
import { Spinner } from './components/ui';
import { routeLoaders, loadSettingsModal } from './lib/prefetch';
import { recordCapturedError } from './lib/errorTracker';

const SettingsModal = lazy(loadSettingsModal);

// Eagerly bundle the 4 tiny core navigation pages (Home, Saved, Games, Monthly) for 0ms instant switching.
// Specialized game stages, AI generator, and editors remain strictly lazy-loaded on demand to protect data usage.
import Home from './pages/Home';
import Saved from './pages/Saved';
import Games from './pages/Games';
import Monthly from './pages/Monthly';

const Generate = lazy(routeLoaders['/generate']);
const Review = lazy(routeLoaders['/review']);
const Quiz = lazy(routeLoaders['/quiz']);
const MonthlyView = lazy(routeLoaders['/monthly-view']);
const Bank = lazy(routeLoaders['/bank']);

// Specialized game stages split & loaded strictly on demand
const Wheel = lazy(routeLoaders['/wheel']);
const Confidence = lazy(routeLoaders['/confidence']);
const Tug = lazy(routeLoaders['/tug']);
const Castles = lazy(routeLoaders['/castles']);
const Vault = lazy(routeLoaders['/vault']);
const DailyChampion = lazy(routeLoaders['/daily-champion']);
const Formula3D = lazy(routeLoaders['/formula3d']);
const CircleConnect = lazy(routeLoaders['/circle-connect']);
const StudentCircles = lazy(routeLoaders['/student-circles']);
const QueenYara = lazy(routeLoaders['/queen-yara']);
const ChampionsArena = lazy(routeLoaders['/champions-arena']);

const CHUNK_RELOAD_KEY = 'qm_chunk_reload_ts';

class ChunkRecoveryBoundary extends Component<
  { children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    recordCapturedError({
      source: 'react',
      message: error?.message || 'React boundary error',
      stack: error?.stack || info?.componentStack,
    });
    const msg = String(error?.message || '');
    const isStaleChunkOrHookMismatch =
      /useState|useEffect|useContext|useRef|Invalid hook call|dynamically imported module|Importing a module script failed|Loading chunk/i.test(
        msg
      );
    if (isStaleChunkOrHookMismatch && typeof window !== 'undefined') {
      try {
        const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || '0');
        if (Date.now() - last > 10000) {
          sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
          window.location.reload();
        }
      } catch {
        // Ignore storage restrictions
      }
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen h-full w-full flex flex-col items-center justify-center p-6 text-center gap-4 bg-[#faf8f5] text-[#041547]"
        >
          <p className="font-display font-bold text-lg">
            تم تحديث ملفات التطبيق أو تعذّر تحميل الواجهة، يرجى تحديث الصفحة للمتابعة.
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="px-6 py-2.5 rounded-2xl bg-[#0174E9] text-white font-display font-bold cursor-pointer shadow-md"
          >
            تحديث الآن
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

function SettingsModalGate() {
  const { settingsOpen } = useSettings();
  if (!settingsOpen) return null;
  return (
    <Suspense fallback={null}>
      <SettingsModal />
    </Suspense>
  );
}

function RouteLoader() {
  return (
    <div className="h-full w-full flex items-center justify-center p-6">
      <Spinner size="md" label="جارٍ الفتح..." />
    </div>
  );
}

function NonGameplayFooter() {
  const { pathname } = useLocation();
  if (GAME_PLAY_ROUTES.includes(pathname)) return null;
  return (
    <footer className="shrink-0 py-1 px-3 text-center text-[11px] font-display font-bold text-[rgb(var(--c-muted))] border-t border-[rgb(var(--c-border))]/40 surface print:hidden">
      {'تم تصميم التطبيق بواسطة '}
      <span className="text-[#0174E9] font-black inline-block ms-1">مستر محمد الجمال</span>
    </footer>
  );
}

export default function App() {
  return (
    <ChunkRecoveryBoundary>
      <BrowserRouter>
        <AppProvider>
          <AuthGate>
            <div className="h-screen h-[100dvh] w-screen flex flex-col overflow-hidden select-none" dir="rtl">
              <Header />
              <main className="flex-1 min-h-0 overflow-y-auto relative overscroll-y-contain">
                <ChunkRecoveryBoundary>
                  <Suspense fallback={<RouteLoader />}>
                    <Routes>
                      <Route path="/" element={<Home />} />
                      <Route path="/generate" element={<Generate />} />
                      <Route path="/review" element={<Review />} />
                      <Route path="/saved" element={<Saved />} />
                      <Route path="/play" element={<Navigate to="/games" replace />} />
                      <Route path="/quiz" element={<Quiz />} />
                      <Route path="/games" element={<Games />} />
                      <Route path="/daily-champion" element={<DailyChampion />} />
                      <Route path="/formula3d" element={<Formula3D />} />
                      <Route path="/wheel" element={<Wheel />} />
                      <Route path="/confidence" element={<Confidence />} />
                      <Route path="/tug" element={<Tug />} />
                      <Route path="/castles" element={<Castles />} />
                      <Route path="/vault" element={<Vault />} />
                      <Route path="/circle-connect" element={<CircleConnect />} />
                      <Route path="/student-circles" element={<StudentCircles />} />
                      <Route path="/queen-yara" element={<QueenYara />} />
                      <Route path="/champions-arena" element={<ChampionsArena />} />
                      <Route path="/monthly" element={<Monthly />} />
                      <Route path="/monthly-view" element={<MonthlyView />} />
                      <Route path="/bank" element={<Bank />} />
                      <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                  </Suspense>
                </ChunkRecoveryBoundary>
              </main>
              <NonGameplayFooter />
              <TouchLock />
              <SettingsModalGate />
              <ResumeSessionModal />
              <WindowUnloadGuard />
            </div>
          </AuthGate>
        </AppProvider>
      </BrowserRouter>
    </ChunkRecoveryBoundary>
  );
}
