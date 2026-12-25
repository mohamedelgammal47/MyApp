import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { getActiveSession, clearActiveSession, ActiveGameSession } from '../lib/sessionRecovery';
import { useQuizSession } from '../store';
import { Icon } from './ui';

export default function ResumeSessionModal() {
  const nav = useNavigate();
  const loc = useLocation();
  const { setActiveQuiz } = useQuizSession();
  const [session, setSession] = useState<ActiveGameSession | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    // Only check active session on home/games routes — zero work during gameplay or library navigation
    if (loc.pathname !== '/' && loc.pathname !== '/play' && loc.pathname !== '/games') {
      setSession(null);
      return;
    }
    const active = getActiveSession();
    if (
      active &&
      active.quiz &&
      (active.gameType === 'monthly' || active.currentQuestionIndex < Math.max(1, active.totalQuestions))
    ) {
      setSession(active);
      setDismissed(false);
    } else {
      setSession(null);
    }
  }, [loc.pathname]);

  if (!session || dismissed) return null;

  const handleResume = () => {
    // 1. Restore active quiz
    setActiveQuiz(session.quiz);
    // 2. Navigate to game route with state
    nav(session.route, {
      state: {
        resumedSession: session,
      },
    });
    setDismissed(true);
  };

  const handleDiscard = () => {
    clearActiveSession();
    setSession(null);
    setDismissed(true);
  };

  // Human readable time ago
  const minsAgo = Math.max(1, Math.round((Date.now() - session.savedAt) / 60000));
  const timeText = minsAgo < 60 ? `منذ ${minsAgo} دقيقة` : `منذ ${Math.round(minsAgo / 60)} ساعة`;

  return (
    <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 animate-fade" dir="rtl">
      <div className="surface rounded-3xl border-2 border-[rgb(var(--color-primary))] p-6 sm:p-8 max-w-lg w-full shadow-2xl space-y-6 relative overflow-hidden">
        {/* Glow accent */}
        <div className="absolute -top-12 -right-12 w-36 h-36 bg-[rgb(var(--color-primary))]/20 rounded-full blur-2xl pointer-events-none" />

        {/* Top Header */}
        <div className="flex items-start justify-between gap-4 relative">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center font-bold text-2xl animate-bounce">
              ⚡
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-bold mb-1">
                <span>جلسة محفوظة مستمرة</span>
                <span>•</span>
                <span>{timeText}</span>
              </div>
              <h3 className="font-display text-xl sm:text-2xl font-black text-[rgb(var(--c-text))]">
                هل تريد استئناف المسابقة؟
              </h3>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            className="w-8 h-8 rounded-xl surface2 flex items-center justify-center cursor-pointer hover:bg-white/10 text-[rgb(var(--c-muted))]"
            title="إغلاق التنبيه"
          >
            <Icon name="X" size={18} />
          </button>
        </div>

        {/* Session Snapshot Card */}
        <div className="surface2 rounded-2xl p-4 border border-[rgb(var(--c-border))] space-y-3">
          <div className="flex justify-between items-center text-sm font-display">
            <span className="text-[rgb(var(--c-muted))]">الاختبار:</span>
            <span className="font-black text-[rgb(var(--color-primary))]">{session.quiz?.name || session.gameTitle}</span>
          </div>

          <div className="flex justify-between items-center text-sm font-display">
            <span className="text-[rgb(var(--c-muted))]">نوع اللعبة:</span>
            <span className="font-bold bg-white/5 px-2.5 py-0.5 rounded-lg border border-[rgb(var(--c-border))]">
              {session.gameTitle}
            </span>
          </div>

          <div className="flex justify-between items-center text-sm font-display">
            <span className="text-[rgb(var(--c-muted))]">نقطة التوقف:</span>
            <span className="font-bold text-amber-300">
              {session.gameType === 'monthly'
                ? session.customData?.spotlightIdx !== null && typeof session.customData?.spotlightIdx === 'number'
                  ? `الاختبار الشهري · سؤال ${session.customData.spotlightIdx + 1} من ${session.totalQuestions}`
                  : 'الاختبار الشهري · موضع العرض محفوظ'
                : session.gameType === 'student-circles' && typeof session.customData?.activeStudentId === 'number'
                ? `السؤال ${session.currentQuestionIndex + 1} من ${session.totalQuestions} · طالب ${session.customData.activeStudentId}`
                : `السؤال رقم ${session.currentQuestionIndex + 1} من ${session.totalQuestions}`}
            </span>
          </div>

          {session.scoresSummary && (
            <div className="flex justify-between items-center text-sm font-display pt-2 border-t border-[rgb(var(--c-border))]">
              <span className="text-[rgb(var(--c-muted))]">حالة النقاط:</span>
              <span className="font-black text-emerald-400">{session.scoresSummary}</span>
            </div>
          )}
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            type="button"
            onClick={handleResume}
            className="flex-1 py-3.5 px-5 rounded-2xl bg-gradient-to-r from-[rgb(var(--color-primary))] to-[rgb(var(--color-secondary))] text-white font-display text-base font-black shadow-lg shadow-[rgb(var(--color-primary))]/30 hover:brightness-110 active:scale-98 transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <Icon name="Play" size={18} />
            <span>استئناف من حيث توقفت ⚡</span>
          </button>

          <button
            type="button"
            onClick={handleDiscard}
            className="py-3 px-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] hover:bg-rose-500/10 hover:border-rose-500/30 text-[rgb(var(--c-muted))] hover:text-rose-300 font-display text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Icon name="Trash2" size={15} />
            <span>بدء من جديد وتجاهل</span>
          </button>
        </div>
      </div>
    </div>
  );
}
