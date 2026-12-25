import { useState, lazy, Suspense } from 'react';
import { useNavigate } from 'react-router-dom';
import { Btn, Icon } from './ui';
import Confetti from './Confetti';
import QuestionStage from './QuestionStage';
import { WhatsAppShareButton, formatCertificateForWhatsApp, shareToWhatsApp } from './WhatsAppShareButton';
import { FormattedText } from '../lib/formatScientific';

const CertificateModal = lazy(() =>
  import('./ClassroomRewardTools').then(m => ({ default: m.CertificateModal }))
);
import { useQuizSession, useAudio } from '../store';
import { shuffleQuestionChoices } from '../quizApi';
import DeferredNoticesBadge from './DeferredNoticesBadge';

const MEDALS = ['🥇', '🥈', '🥉'];
const FALLBACK_COLORS = ['#1589FF', '#FF5E6D', '#2EC484', '#A86CFF', '#FFA84C', '#63B3FF', '#F679D2', '#8AC95B'];

export interface PlayerScore {
  name: string;
  score: number;
  color?: string;
  avatar?: string;
  icon?: string;
}

export interface GameVictoryScreenProps {
  title?: string;
  subtitle?: string;
  burst?: number;
  players?: PlayerScore[];
  winnerName?: string;
  winnerScore?: number;
  isTeam?: boolean;
  onReplay?: () => void;
  onExit?: () => void;
}

export default function GameVictoryScreen({
  title = 'أحسنتم يا أبطال! 🌟',
  subtitle,
  burst = 1,
  players = [],
  winnerName,
  winnerScore,
  isTeam = true,
  onReplay,
  onExit,
}: GameVictoryScreenProps) {
  const nav = useNavigate();
  const { activeQuiz, sessionStats, resetSessionStats } = useQuizSession();
  const { playSfx } = useAudio();
  const [selectedWinner, setSelectedWinner] = useState<{ name: string; score?: number; isTeam?: boolean } | null>(null);
  const [reviewingMissed, setReviewingMissed] = useState(false);
  const [missedIdx, setMissedIdx] = useState(0);
  const [showMissedList, setShowMissedList] = useState(false);
  const [shuffledMissed, setShuffledMissed] = useState<any[]>([]);
  const [reviewNonce, setReviewNonce] = useState(0);

  const sortedPlayers = [...players].sort((a, b) => b.score - a.score);
  const maxScore = Math.max(1, ...sortedPlayers.map(p => p.score));

  const effectiveWinnerName = winnerName || sortedPlayers[0]?.name || 'البطل المتميز';
  const effectiveWinnerScore = winnerScore !== undefined ? winnerScore : sortedPlayers[0]?.score;

  const missedQuestions = sessionStats?.missedQuestions || [];
  const startMissedReplay = (index = 0) => {
    const copies = missedQuestions.map((mq: any) => shuffleQuestionChoices(mq));
    setShuffledMissed(copies);
    setReviewNonce(n => n + 1);
    setMissedIdx(index);
    setReviewingMissed(true);
  };
  const totalAnswered = (sessionStats?.correctCount || 0) + (sessionStats?.wrongCount || 0);
  const masteryPercent = totalAnswered > 0
    ? Math.round(((sessionStats?.correctCount || 0) / totalAnswered) * 100)
    : 100;

  const defaultSubtitle = subtitle || (
    activeQuiz?.questions?.length 
      ? `اكتمل التحدي بنجاح · ${activeQuiz.questions.length} سؤالاً`
      : 'تهانينا لجميع المشاركين على الأداء الرائع والتنافس الشريف!'
  );

  // Interactive Optional Replay of Missed Questions
  if (reviewingMissed && missedQuestions.length > 0) {
    const activeList = shuffledMissed.length === missedQuestions.length ? shuffledMissed : missedQuestions;
    const currentMissedQ = activeList[missedIdx] || activeList[0];
    return (
      <div className="h-full flex flex-col overflow-hidden">
        <div className="shrink-0 px-4 py-2 surface border-b border-amber-500/40 bg-amber-500/10 flex items-center justify-between gap-3 flex-wrap z-20">
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-1 rounded-xl bg-amber-500 text-slate-950 font-display font-black text-xs flex items-center gap-1.5 shadow-xs">
              <Icon name="RefreshCw" size={14} />
              <span>إعادة عرض الأسئلة التي أخطأ فيها الطلاب ({missedIdx + 1} من {missedQuestions.length})</span>
            </span>
          </div>
          <div className="flex items-center gap-2">
            {missedQuestions.length > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={missedIdx === 0}
                  onClick={() => setMissedIdx(i => Math.max(0, i - 1))}
                  className="px-2.5 py-1 rounded-xl surface2 border border-[rgb(var(--c-border))] text-xs font-display font-bold disabled:opacity-40 cursor-pointer"
                >
                  السابق
                </button>
                <button
                  type="button"
                  disabled={missedIdx >= missedQuestions.length - 1}
                  onClick={() => setMissedIdx(i => Math.min(missedQuestions.length - 1, i + 1))}
                  className="px-2.5 py-1 rounded-xl surface2 border border-[rgb(var(--c-border))] text-xs font-display font-bold disabled:opacity-40 cursor-pointer"
                >
                  التالي
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setReviewingMissed(false)}
              className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-display font-black text-xs flex items-center gap-1.5 shadow-md cursor-pointer active:scale-95 transition-all"
            >
              <Icon name="CheckCircle" size={14} />
              <span>إنهاء العرض والعودة للنتيجة</span>
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0">
          <QuestionStage
            key={`missed-replay-${reviewNonce}-${missedIdx}-${currentMissedQ.id || missedIdx}`}
            question={currentMissedQ}
            badge={`تثبيت المفهوم · سؤال ${missedIdx + 1} من ${missedQuestions.length}`}
            progress={(missedIdx + 1) / missedQuestions.length}
            disableTimer={true}
            autoAdvance={false}
            skipSessionTracking={true}
            finishLabel={missedIdx + 1 < missedQuestions.length ? 'السؤال الصعب التالي' : 'إنهاء المراجعة'}
            onEndQuiz={() => setReviewingMissed(false)}
            onFinish={() => {
              if (missedIdx + 1 < missedQuestions.length) {
                setMissedIdx(missedIdx + 1);
              } else {
                playSfx('correct');
                setReviewingMissed(false);
              }
            }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col items-center justify-start p-4 md:p-8 overflow-y-auto max-w-4xl mx-auto w-full">
      <Confetti trigger={burst} />

      {/* Hero Badge */}
      <div
        className="w-20 h-20 sm:w-24 sm:h-24 rounded-3xl flex items-center justify-center mb-3 text-white border-b-4 border-black/25 shadow-lg animate-pop shrink-0"
        style={{ background: 'rgb(var(--color-primary))' }}
      >
        <Icon name="Trophy" size={44} strokeWidth={2.4} duotone className="text-amber-300" />
      </div>

      <h1 className="font-display text-2xl sm:text-4xl md:text-5xl font-bold mb-2 text-center text-[rgb(var(--c-text))]">
        {title}
      </h1>

      <p className="text-[rgb(var(--c-muted))] text-sm sm:text-base md:text-lg mb-5 text-center max-w-xl">
        {defaultSubtitle}
      </p>

      {/* Primary Top Action Bar: Teacher can End Quiz immediately or Replay Missed Questions optionally */}
      <div className="w-full max-w-2xl mb-5 p-4 sm:p-5 rounded-3xl surface border border-[rgb(var(--c-border))] shadow-lg">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center font-display font-black text-base shrink-0 border ${
                masteryPercent >= 80
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-400'
                  : masteryPercent >= 50
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-400'
                  : 'bg-rose-500/15 border-rose-500/40 text-rose-400'
              }`}
            >
              {masteryPercent}%
            </div>
            <div>
              <div className="font-display font-black text-sm sm:text-base text-[rgb(var(--c-text))] flex items-center gap-2 flex-wrap">
                <span>مؤشر إتقان الفصل للدرس</span>
                {missedQuestions.length > 0 ? (
                  <span className="text-[11px] px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 font-bold">
                    {missedQuestions.length} أسئلة تحتاج تثبيتاً (اختياري)
                  </span>
                ) : totalAnswered > 0 ? (
                  <span className="text-[11px] px-2 py-0.5 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-bold">
                    إتقان كامل بدون أخطاء 🌟
                  </span>
                ) : null}
              </div>
              <div className="text-xs text-[rgb(var(--c-muted))] mt-0.5">
                {totalAnswered > 0
                  ? `إجابات صحيحة: ${sessionStats.correctCount} · إجابات خاطئة: ${sessionStats.wrongCount}`
                  : 'يمكنك إنهاء الاختبار الآن أو مراجعة الأسئلة والتكريم'}
              </div>
            </div>
          </div>

          {/* Optional Replay Missed Questions Button OR Immediate Finish */}
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {missedQuestions.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => startMissedReplay(0)}
                  className="flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-xs sm:text-sm font-black shadow-md cursor-pointer active:scale-95 transition-all"
                  title="إعادة عرض الأسئلة التي أخطأ فيها الطلاب فقط لشرحها وتثبيتها (اختياري)"
                >
                  <Icon name="RefreshCw" size={16} />
                  <span>إعادة عرض الأسئلة الصعبة ({missedQuestions.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowMissedList(v => !v)}
                  className="flex items-center gap-1 px-3 py-2.5 rounded-2xl surface2 border border-[rgb(var(--c-border))] hover:border-amber-400/50 text-[rgb(var(--c-text))] font-display text-xs font-bold cursor-pointer transition-all"
                  title="استعراض سريع لقائمة الأسئلة التي أخطأ فيها الطلاب مع إجاباتها"
                >
                  <Icon name={showMissedList ? 'ChevronUp' : 'Eye'} size={15} />
                  <span>{showMissedList ? 'إخفاء القائمة' : 'معاينة سريعة'}</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Expandable Quick List of Missed Questions */}
        {showMissedList && missedQuestions.length > 0 && (
          <div className="mt-4 pt-3 border-t border-[rgb(var(--c-border))] space-y-2.5 max-h-72 overflow-y-auto">
            {missedQuestions.map((mq: any, idx: number) => (
              <div
                key={mq.id || idx}
                className="p-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] flex flex-col gap-1.5 text-right"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="font-display font-bold text-xs sm:text-sm text-[rgb(var(--c-text))]">
                    <span className="text-amber-400 ml-1.5">{idx + 1}.</span>
                    <FormattedText text={mq.question || ''} />
                  </div>
                  <button
                    type="button"
                    onClick={() => startMissedReplay(idx)}
                    className="shrink-0 px-2.5 py-1 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 font-display text-[11px] font-bold cursor-pointer"
                  >
                    عرض على السبورة
                  </button>
                </div>
                <div className="text-xs text-emerald-400 font-display font-bold">
                  الإجابة الصحيحة: <FormattedText text={String(mq.answer || '—')} />
                </div>
                {mq.explanation && (
                  <div className="text-[11px] text-[rgb(var(--c-muted))]">
                    التفسير: <FormattedText text={mq.explanation} />
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Unified Recognition & Sharing Hub */}
      <div className="w-full max-w-2xl mb-6 p-4 sm:p-5 rounded-3xl surface border border-[rgb(var(--c-border))] shadow-lg flex flex-col sm:flex-row items-center justify-between gap-4">
        <div className="text-right w-full sm:w-auto">
          <div className="flex items-center gap-2">
            <span className="text-xl">📜</span>
            <div className="font-display font-black text-sm sm:text-base text-[rgb(var(--c-text))]">
              تكريم الأبطال ومشاركة التقرير
            </div>
          </div>
          <div className="text-xs text-[rgb(var(--c-muted))] mt-0.5">
            الفائز بالصدارة: <span className="text-amber-400 font-bold font-display">{effectiveWinnerName}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end flex-wrap">
          {/* Certificate Generation */}
          <button
            type="button"
            onClick={() => setSelectedWinner({ name: effectiveWinnerName, score: effectiveWinnerScore, isTeam })}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-amber-950 font-display text-xs sm:text-sm font-black shadow-md cursor-pointer active:scale-95 transition-all"
          >
            <Icon name="Award" size={16} />
            <span>شهادة تقدير 📜</span>
          </button>

          {/* Direct WhatsApp Certificate Text */}
          <button
            type="button"
            onClick={() => {
              const text = formatCertificateForWhatsApp({
                name: effectiveWinnerName,
                customTitle: activeQuiz?.name || 'مسابقة الحصة التفاعلية',
                score: effectiveWinnerScore,
                isTeam,
              });
              shareToWhatsApp(text);
            }}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-display text-xs sm:text-sm font-bold shadow-md cursor-pointer active:scale-95 transition-all"
            title="إرسال نص الشهادة المعتمدة فوراً إلى واتساب"
          >
            <Icon name="Share2" size={15} />
            <span>واتساب الشهادة 📲</span>
          </button>

          {/* WhatsApp Quiz Question Bank Export */}
          {activeQuiz?.questions?.length ? (
            <WhatsAppShareButton
              quizTitle={activeQuiz.name || 'مسابقة الحصة'}
              questions={activeQuiz.questions}
              label="مشاركة الأسئلة"
            />
          ) : null}
        </div>
      </div>

      {/* Leaderboard Ranking List (if players are present) */}
      {sortedPlayers.length > 0 && (
        <div className="w-full max-w-2xl flex flex-col gap-2.5 mb-6">
          <div className="text-xs font-bold text-[rgb(var(--c-muted))] uppercase tracking-wider px-1 flex items-center justify-between">
            <span>ترتيب المشاركين</span>
            <span>النقاط</span>
          </div>

          {sortedPlayers.map((p, i) => {
            const color = p.color || FALLBACK_COLORS[i % FALLBACK_COLORS.length];
            return (
              <div
                key={p.name + i}
                className="rounded-2xl p-3 md:p-4 flex items-center gap-3 surface border transition-all animate-rise"
                style={{
                  borderColor: i === 0 ? 'rgba(245, 158, 11, 0.5)' : 'rgb(var(--c-border))',
                  animationDelay: `${i * 0.05}s`,
                }}
              >
                <span className="w-8 text-center text-xl md:text-2xl font-display shrink-0">
                  {i < 3 ? MEDALS[i] : i + 1}
                </span>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div dir="auto" className="font-display text-base md:text-xl font-bold truncate text-[rgb(var(--c-text))]">
                      {p.name}
                    </div>
                    {i > 0 && (
                      <button
                        type="button"
                        onClick={() => setSelectedWinner({ name: p.name, score: p.score, isTeam })}
                        className="text-[11px] text-[rgb(var(--c-muted))] hover:text-amber-400 flex items-center gap-1 px-2 py-0.5 rounded-lg surface2 border border-[rgb(var(--c-border))] cursor-pointer transition-colors shrink-0"
                        title="إصدار شهادة تقدير مخصصة لهذا المتسابق"
                      >
                        <Icon name="Award" size={13} />
                        <span>شهادة</span>
                      </button>
                    )}
                  </div>

                  <div className="h-2 mt-1.5 rounded-full overflow-hidden surface2">
                    <div
                      className="h-full rounded-full transition-all duration-700"
                      style={{ width: `${Math.max(0, Math.round((p.score / Math.max(1, maxScore)) * 100))}%`, background: color }}
                    />
                  </div>
                </div>

                <span className="font-display text-xl md:text-2xl tabular-nums shrink-0 font-black" dir="ltr" style={{ color }}>
                  {p.score}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Navigation & Control Buttons */}
      <div className="flex gap-3 flex-wrap justify-center mt-2">
        <Btn
          size="lg"
          onClick={() => {
            if (onExit) onExit();
            else nav('/games', { replace: true });
          }}
        >
          <Icon name="CheckCircle" size={19} /> إنهاء الاختبار
        </Btn>

        {onReplay && (
          <Btn
            variant="ghost"
            size="lg"
            onClick={() => {
              resetSessionStats();
              onReplay();
            }}
          >
            <Icon name="RotateCcw" size={19} /> إعادة الاختبار كاملاً
          </Btn>
        )}

        <Btn variant="outline" size="lg" onClick={() => nav('/', { replace: true })}>
          <Icon name="Home" size={19} /> الرئيسية
        </Btn>
      </div>

      {/* Silent post-quiz deferred technical notices badge */}
      <DeferredNoticesBadge />

      {/* Certificate Modal */}
      {selectedWinner && (
        <Suspense fallback={null}>
          <CertificateModal
            isOpen={true}
            onClose={() => setSelectedWinner(null)}
            winnerName={selectedWinner.name}
            score={selectedWinner.score}
            isTeam={selectedWinner.isTeam !== undefined ? selectedWinner.isTeam : isTeam}
            quizTitle={activeQuiz?.name || 'مسابقة الحصة التفاعلية'}
          />
        </Suspense>
      )}
    </div>
  );
}
