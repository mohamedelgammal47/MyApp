import { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuizSession, useAudio } from '../store';
import { MEDIA } from '../appData';
import { Btn, Icon } from '../components/ui';
import QuestionStage from '../components/QuestionStage';
import Confetti from '../components/Confetti';
import { updateQuiz, saveSession, shuffleQuestionChoices } from '../quizApi';
import { saveActiveSession, clearActiveSession } from '../lib/sessionRecovery';
import { GameSetupTimerSection } from '../components/QuestionTimerControls';
import { partitionQuestionsForGame, swapQuestionInList } from '../lib/jokerEngine';
import { prepareBalancedQuestions } from '../lib/attentionQuestionEngine';
import GameResetButton from '../components/GameResetButton';
import { GameplayHeaderPortal } from '../components/GameplayHeaderPortal';

const CertificateModal = lazy(() =>
  import('../components/ClassroomRewardTools').then(m => ({ default: m.CertificateModal }))
);
import DeferredNoticesBadge from '../components/DeferredNoticesBadge';

type CircleStatus = 'unasked' | 'green' | 'royal' | 'yellow' | 'red';

interface StudentCircle {
  id: number;
  status: CircleStatus;
  level: number;
  correctCount: number;
  wrongCount: number;
}

const STUDENT_COUNT_PRESETS = [15, 20, 25, 30, 35, 40];

function buildCircles(count: number): StudentCircle[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: idx + 1,
    status: 'unasked',
    level: 0,
    correctCount: 0,
    wrongCount: 0,
  }));
}

const TEN_COLOR_PALETTE = [
  { bg: '#E2E8F0', rim: '#94A3B8', text: 'text-slate-700', label: 'لم يُسأل' }, // 0: Unasked (White/Slate)
  { bg: '#EF4444', rim: '#B91C1C', text: 'text-white', label: 'المستوى 1 (أحمر)' },
  { bg: '#F97316', rim: '#C2410C', text: 'text-white', label: 'المستوى 2 (برتقالي)' },
  { bg: '#F59E0B', rim: '#B45309', text: 'text-slate-950', label: 'المستوى 3 (أصفر غامق)' },
  { bg: '#EAB308', rim: '#A16207', text: 'text-slate-950', label: 'المستوى 4 (أصفر)' },
  { bg: '#84CC16', rim: '#4D7C0F', text: 'text-slate-950', label: 'المستوى 5 (أخضر فاتح)' },
  { bg: '#22C55E', rim: '#15803D', text: 'text-white', label: 'المستوى 6 (أخضر)' },
  { bg: '#14B8A6', rim: '#0F766E', text: 'text-white', label: 'المستوى 7 (تركواز)' },
  { bg: '#3B82F6', rim: '#1D4ED8', text: 'text-white', label: 'المستوى 8 (أزرق)' },
  { bg: '#8B5CF6', rim: '#6D28D9', text: 'text-white', label: 'المستوى 9 (بنفسجي)' },
  { bg: '#EC4899', rim: '#BE185D', text: 'text-white', label: 'المستوى 10 (فوشيا ماسي)' },
];

function applyCircleResult(cell: StudentCircle, result: 'correct' | 'wrong'): StudentCircle {
  if (result === 'correct') {
    const nextLevel = Math.min(10, (cell.level || 0) + 1);
    return {
      ...cell,
      status: nextLevel >= 10 ? 'royal' : nextLevel >= 6 ? 'green' : nextLevel >= 4 ? 'yellow' : 'red',
      level: nextLevel,
      correctCount: cell.correctCount + 1,
    };
  }

  // Wrong answer -> step back one level (minimum 0)
  const nextLevel = Math.max(0, (cell.level || 0) - 1);
  return {
    ...cell,
    status: nextLevel >= 10 ? 'royal' : nextLevel >= 6 ? 'green' : nextLevel >= 4 ? 'yellow' : nextLevel > 0 ? 'red' : 'unasked',
    level: nextLevel,
    wrongCount: cell.wrongCount + 1,
  };
}

function getCircleStyle(level: number, status: string = '') {
  const tierIdx = Math.max(0, Math.min(10, level));
  const p = TEN_COLOR_PALETTE[tierIdx] || TEN_COLOR_PALETTE[0];
  return {
    bg: p.bg,
    rim: p.rim,
    border: tierIdx === 0 ? '3px solid #CBD5E1' : '3px solid rgba(255, 255, 255, 0.45)',
    innerBorder: tierIdx === 0 ? 'border-slate-300/60' : 'border-white/30',
    textClass: p.text,
    icon: tierIdx >= 10 ? 'Crown' : tierIdx >= 6 ? 'Check' : tierIdx >= 4 ? 'Award' : tierIdx > 0 ? 'Sparkles' : '',
    iconClass: tierIdx >= 10 ? 'text-amber-300' : 'text-white/90',
    label: p.label,
  };
}

export default function StudentCircles() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const { playSfx, startMusic, stopMusic } = useAudio();

  const [stage, setStage] = useState<'setup' | 'board' | 'question' | 'results'>('setup');
  const [studentCount, setStudentCount] = useState<number>(30);
  const [startQuestionNum, setStartQuestionNum] = useState<number>(1);
  const [circles, setCircles] = useState<StudentCircle[]>(() => buildCircles(30));

  const [activeStudentId, setActiveStudentId] = useState<number | null>(null);
  const [qIndex, setQIndex] = useState<number>(0);
  const [qNonce, setQNonce] = useState<number>(0);
  const [gameQuestions, setGameQuestions] = useState<any[]>(() => activeQuiz?.questions || []);
  const [activeQuestion, setActiveQuestion] = useState<any>(null);

  // Pending transfer state (returns to board after marking first student wrong)
  const [pendingTransferQuestion, setPendingTransferQuestion] = useState<any>(null);
  const [transferFromStudentId, setTransferFromStudentId] = useState<number | null>(null);
  const [lastUpdatedId, setLastUpdatedId] = useState<number | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [burst, setBurst] = useState<number>(0);
  const [certTarget, setCertTarget] = useState<{ name: string; score?: number } | null>(null);

  useEffect(() => {
    if (!activeQuiz) nav('/', { replace: true });
  }, [activeQuiz, nav]);

  useEffect(() => () => stopMusic(), [stopMusic]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (certTarget) {
        e.preventDefault();
        setCertTarget(null);
      } else if (stage === 'question') {
        e.preventDefault();
        setActiveStudentId(null);
        setActiveQuestion(null);
        setStage('board');
      } else if (stage === 'results') {
        e.preventDefault();
        setStage('board');
      } else if (stage === 'board') {
        e.preventDefault();
        setStage('setup');
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [stage, certTarget]);

  // Resume session support
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumed && resumed.gameType === 'student-circles' && resumed.customData && activeQuiz) {
      const d = resumed.customData;
      if (typeof d.studentCount === 'number' && d.studentCount >= 5) {
        setStudentCount(d.studentCount);
      }
      if (Array.isArray(d.circles) && d.circles.length > 0) {
        setCircles(d.circles);
      }
      if (typeof resumed.currentQuestionIndex === 'number') {
        setQIndex(resumed.currentQuestionIndex);
      }
      const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], 4);
      const balanced = prepareBalancedQuestions(partitioned.regularQuestions, 4);
      setGameQuestions(balanced);
      setPendingTransferQuestion(null);
      setTransferFromStudentId(null);
      if (d.activeStage === 'question' && typeof d.activeStudentId === 'number' && d.activeQuestion) {
        setActiveStudentId(d.activeStudentId);
        setActiveQuestion(d.activeQuestion);
        setStage('question');
      } else {
        setStage('board');
      }
      startMusic();
    }
  }, [loc.state, activeQuiz, startMusic]);

  const stats = useMemo(() => {
    const royal = circles.filter(c => c.status === 'royal');
    const green = circles.filter(c => c.status === 'green');
    const yellow = circles.filter(c => c.status === 'yellow');
    const red = circles.filter(c => c.status === 'red');
    const unasked = circles.filter(c => c.status === 'unasked');
    return {
      royal,
      green,
      yellow,
      red,
      unasked,
      assessedCount: circles.length - unasked.length,
    };
  }, [circles]);

  if (!activeQuiz) return null;

  const questions = gameQuestions.length > 0 ? gameQuestions : (activeQuiz.questions || []);

  const persistProgress = (
    nextCircles: StudentCircle[],
    nextQIdx: number,
    opts?: { activeStage?: 'board' | 'question'; activeStudentId?: number | null; activeQuestion?: any }
  ) => {
    saveActiveSession({
      gameType: 'student-circles',
      gameTitle: 'دوائر التقييم الفردي',
      route: '/student-circles',
      quiz: activeQuiz,
      currentQuestionIndex: nextQIdx,
      totalQuestions: questions.length,
      players: nextCircles.slice(0, 12).map(c => ({
        name: `طالب ${c.id}`,
        score: c.correctCount * 10 + (c.level >= 2 ? (c.level - 1) * 10 : 0),
        color: getCircleStyle(c.level).bg,
      })),
      customData: {
        studentCount: nextCircles.length,
        circles: nextCircles,
        activeStage: opts?.activeStage || 'board',
        activeStudentId: opts?.activeStudentId ?? null,
        activeQuestion: opts?.activeQuestion ?? null,
      },
    });
  };

  const handleStart = () => {
    const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], 4);
    const balanced = prepareBalancedQuestions(partitioned.regularQuestions, 4);
    const fresh = buildCircles(studentCount);
    const totalQ = balanced.length || (activeQuiz.questions || []).length || 1;
    const initialIdx = Math.max(0, Math.min(totalQ - 1, (startQuestionNum || 1) - 1));

    setGameQuestions(balanced);
    setCircles(fresh);
    setActiveStudentId(null);
    setQIndex(initialIdx);
    setQNonce(0);
    setActiveQuestion(null);
    setPendingTransferQuestion(null);
    setTransferFromStudentId(null);
    setLastUpdatedId(null);
    setStatusNotice(null);
    setStage('board');
    playSfx('click');
    startMusic();
    saveActiveSession({
      gameType: 'student-circles',
      gameTitle: 'دوائر التقييم الفردي',
      route: '/student-circles',
      quiz: activeQuiz,
      currentQuestionIndex: initialIdx,
      totalQuestions: balanced.length || (activeQuiz.questions || []).length || 1,
      customData: {
        studentCount: fresh.length,
        circles: fresh,
        activeStage: 'board',
        activeStudentId: null,
        activeQuestion: null,
      },
    });
  };

  const getNextBankQuestion = (idx: number) => {
    if (questions.length === 0) return null;
    if (idx < questions.length) return questions[idx];
    return shuffleQuestionChoices(questions[idx % questions.length]);
  };

  const handleSelectStudent = (studentId: number) => {
    if (questions.length === 0) return;

    const pickedQuestion = pendingTransferQuestion || getNextBankQuestion(qIndex);
    if (!pickedQuestion) return;

    setActiveStudentId(studentId);
    setActiveQuestion(pickedQuestion);
    setQNonce(n => n + 1);
    setStatusNotice(null);
    playSfx('click');
    setStage('question');
    persistProgress(circles, qIndex, {
      activeStage: 'question',
      activeStudentId: studentId,
      activeQuestion: pickedQuestion,
    });
  };

  const handleRandomPick = () => {
    const pool = stats.unasked.length > 0 ? stats.unasked : circles;
    if (pool.length === 0) return;
    const chosen = pool[Math.floor(Math.random() * pool.length)];
    handleSelectStudent(chosen.id);
  };

  const handleCancelTransfer = () => {
    setPendingTransferQuestion(null);
    setTransferFromStudentId(null);
    setQIndex(i => i + 1);
    setStatusNotice('تم إلغاء نقل السؤال — اضغط على أي رقم لسحب سؤال جديد');
    playSfx('click');
  };

  const handleFinishSession = () => {
    clearActiveSession();
    const summaryPlayers = circles
      .filter(c => c.status !== 'unasked')
      .map(c => ({
        name: `طالب ${c.id}`,
        score: c.correctCount * 10 + (c.level >= 2 ? (c.level - 1) * 10 : 0),
        color: getCircleStyle(c.level).bg,
      }));
    if (summaryPlayers.length > 0) {
      saveSession({
        quizName: activeQuiz.name,
        mode: 'student-circles',
        players: summaryPlayers,
      }).catch(() => {});
    }
    setBurst(b => b + 1);
    setStage('results');
  };

  // Called when QuestionStage completes (correct / wrong / skip)
  const onAnswer = (res: 'correct' | 'wrong' | 'skip') => {
    if (activeStudentId === null) {
      setStage('board');
      return;
    }

    if (res === 'skip') {
      // Skip does not punish the student or change their circle; leaves board ready
      const wasTransfer = Boolean(pendingTransferQuestion);
      setActiveStudentId(null);
      setActiveQuestion(null);
      if (!wasTransfer) {
        setQIndex(i => i + 1);
      }
      setStage('board');
      return;
    }

    const updatedCircles = circles.map(c =>
      c.id === activeStudentId ? applyCircleResult(c, res) : c
    );
    const updatedCell = updatedCircles.find(c => c.id === activeStudentId);
    const nextQIdx = qIndex + 1;

    setCircles(updatedCircles);
    setLastUpdatedId(activeStudentId);
    setPendingTransferQuestion(null);
    setTransferFromStudentId(null);
    setActiveQuestion(null);
    setQIndex(nextQIdx);

    if (updatedCell) {
      if (res === 'correct') {
        if (updatedCell.status === 'royal') {
          setStatusNotice(`ترقية متميّزة للطالب رقم ${updatedCell.id} (★${updatedCell.level})`);
          playSfx(MEDIA.applause);
        } else {
          setStatusNotice(`إجابة صحيحة — تحوّلت دائرة الطالب رقم ${updatedCell.id} للأخضر`);
        }
      } else {
        setStatusNotice(
          updatedCell.status === 'yellow'
            ? `تراجع الطالب رقم ${updatedCell.id} للأصفر بعد الخطأ`
            : `سُجّل خطأ للطالب رقم ${updatedCell.id}`
        );
      }
    }

    setActiveStudentId(null);
    setStage('board');
    persistProgress(updatedCircles, nextQIdx);
  };

  // Transfer current question back to the numbered board & mark current student wrong
  const handleTransferQuestion = (currentQ: any) => {
    if (activeStudentId === null) return;
    const targetQ = currentQ || activeQuestion;

    const updatedCircles = circles.map(c =>
      c.id === activeStudentId ? applyCircleResult(c, 'wrong') : c
    );
    const updatedCell = updatedCircles.find(c => c.id === activeStudentId);

    setCircles(updatedCircles);
    setLastUpdatedId(activeStudentId);
    setPendingTransferQuestion(targetQ);
    setTransferFromStudentId(activeStudentId);
    setActiveStudentId(null);
    setActiveQuestion(null);
    setStatusNotice(
      updatedCell?.status === 'yellow'
        ? `تراجع رقم ${updatedCell.id} للأصفر — اختر الآن رقم الطالب البديل للإجابة على نفس السؤال`
        : `سُجّل خطأ لرقم ${activeStudentId} — اختر الآن رقم الطالب البديل للإجابة على نفس السؤال`
    );
    setStage('board');
    persistProgress(updatedCircles, qIndex);
  };

  // Swap question IN PLACE: stays on the exact same student without changing turn or marking wrong
  const handleSwapQuestion = () => {
    if (questions.length === 0) return;
    const swapped = swapQuestionInList(questions, qIndex % questions.length, activeQuiz.questions);
    const nextQ = swapped.nextQuestion || getNextBankQuestion(qIndex + 1);
    setGameQuestions(swapped.updatedList);
    setQIndex(swapped.newIndex);
    setActiveQuestion(nextQ);
    setQNonce(n => n + 1);
    if (pendingTransferQuestion) {
      setPendingTransferQuestion(nextQ);
    }
  };

  // Delete question IN PLACE: stays on the exact same student without changing turn or marking wrong
  const handleDeleteCurrentQuestion = () => {
    const curr = activeQuestion || getNextBankQuestion(qIndex);
    if (!curr) return;

    const updatedMaster = (activeQuiz.questions || []).filter(
      (q: any) => q !== curr && (!curr.id || q.id !== curr.id)
    );
    setActiveQuiz({ ...activeQuiz, questions: updatedMaster });
    if (activeQuiz.id) {
      updateQuiz(activeQuiz.id, { questions: updatedMaster }).catch(() => {});
    }

    const nextList = gameQuestions.filter((q: any) => q !== curr && (!curr.id || q.id !== curr.id));
    setGameQuestions(nextList);

    if (nextList.length === 0 && updatedMaster.length === 0) {
      setPendingTransferQuestion(null);
      setTransferFromStudentId(null);
      setActiveStudentId(null);
      setActiveQuestion(null);
      handleFinishSession();
      return;
    }

    const pool = nextList.length > 0 ? nextList : updatedMaster;
    const safeIdx = qIndex % pool.length;
    const replacementQ = pool[safeIdx];
    setQIndex(safeIdx);
    setActiveQuestion(replacementQ);
    setQNonce(n => n + 1);
    if (pendingTransferQuestion) {
      setPendingTransferQuestion(replacementQ);
    }
  };

  // 1. SETUP VIEW
  if (stage === 'setup') {
    return (
      <div className="min-h-full p-4 py-6 pb-28 md:p-8 flex flex-col items-center justify-start">
        <div className="w-full max-w-xl text-center mb-5">
          <div
            className="w-16 h-16 rounded-full mx-auto mb-3 flex items-center justify-center text-white border-4 border-white/25"
            style={{
              backgroundColor: '#EA580C',
              boxShadow: '0 7px 0 0 #9A3412, 0 14px 24px rgba(0,0,0,0.28)',
            }}
          >
            <Icon name="CircleDot" size={30} />
          </div>
          <h1 className="font-display text-3xl md:text-5xl text-[rgb(var(--c-text))]">
            دوائر التقييم الفردي
          </h1>
          <p className="text-sm text-[rgb(var(--c-muted))] font-display mt-1.5">
            أعطِ كل طالب رقمه شفهياً، واضغط على دائرته لقياس مستواه الفردي
          </p>
        </div>

        <div className="w-full max-w-xl surface rounded-3xl border border-[rgb(var(--c-border))] p-5 md:p-7 shadow-xl space-y-5">
          {/* Number of Students / Circles */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-bold text-[rgb(var(--c-muted))]">
                عدد الطلاب (الدوائر المرقمة):
              </label>
              <span className="font-chunky text-2xl text-[rgb(var(--color-primary))] tabular-nums">
                {studentCount}
              </span>
            </div>

            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 mb-3">
              {STUDENT_COUNT_PRESETS.map(num => {
                const active = studentCount === num;
                return (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setStudentCount(num)}
                    className={`py-2.5 rounded-2xl border-2 font-display font-black text-sm tabular-nums cursor-pointer transition-all ${
                      active
                        ? 'border-orange-500 bg-orange-500/15 text-[rgb(var(--c-text))] shadow-sm'
                        : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:border-orange-400/60'
                    }`}
                  >
                    {num}
                  </button>
                );
              })}
            </div>

            {/* Fine adjustment (- / +) */}
            <div className="flex items-center justify-between gap-3 p-2.5 rounded-2xl surface2 border border-[rgb(var(--c-border))]">
              <button
                type="button"
                onClick={() => setStudentCount(c => Math.max(5, c - 1))}
                className="w-10 h-10 rounded-xl surface border border-[rgb(var(--c-border))] hover:border-orange-400 flex items-center justify-center text-[rgb(var(--c-text))] cursor-pointer active:scale-95"
                title="إنقاص طالب"
              >
                <Icon name="Minus" size={18} />
              </button>
              <span className="text-xs sm:text-sm font-display font-bold text-[rgb(var(--c-muted))]">
                تعديل دقيق للعدد (من 5 إلى 60 طالباً)
              </span>
              <button
                type="button"
                onClick={() => setStudentCount(c => Math.min(60, c + 1))}
                className="w-10 h-10 rounded-xl surface border border-[rgb(var(--c-border))] hover:border-orange-400 flex items-center justify-center text-[rgb(var(--c-text))] cursor-pointer active:scale-95"
                title="زيادة طالب"
              >
                <Icon name="Plus" size={18} />
              </button>
            </div>
          </div>

          {/* Circle Color Rules Legend */}
          <div className="p-3.5 rounded-2xl surface2 border border-[rgb(var(--c-border))] space-y-2">
            <div className="text-xs font-display font-black text-[rgb(var(--c-text))]">
              دليل مستويات الدائرة:
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-display text-[rgb(var(--c-muted))]">
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 rounded-full bg-white border border-slate-300 shrink-0" />
                <span>أبيض: لم يُسأل بعد</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 rounded-full bg-green-600 shrink-0" />
                <span>أخضر: صحيح (م1)</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 rounded-full bg-violet-700 border-2 border-amber-400 shrink-0" />
                <span>ملكي: إجابة ثانية+</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 rounded-full bg-yellow-400 shrink-0" />
                <span>أصفر: تراجع بالثانية</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-4 h-4 rounded-full bg-red-600 shrink-0" />
                <span>أحمر: أخطأ (قابل للتعويض)</span>
              </div>
            </div>
          </div>

          {/* Starting Question Number Selector */}
          <div className="surface2 p-3.5 rounded-2xl border border-[rgb(var(--c-border))] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-[rgb(var(--c-muted))] flex items-center gap-1.5">
                <Icon name="Hash" size={15} className="text-orange-400" />
                <span>البدء من السؤال رقم (لاستمکال اختبار سابق):</span>
              </div>
              <input
                type="number"
                min={1}
                max={Math.max(1, questions.length)}
                value={startQuestionNum}
                onChange={e => setStartQuestionNum(Math.max(1, parseInt(e.target.value) || 1))}
                className="w-20 px-3 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] font-display font-black text-sm text-center outline-none focus:border-orange-400 tabular-nums"
              />
            </div>
            <div className="text-[11px] text-[rgb(var(--c-muted))] leading-relaxed">
              إجمالي الأسئلة المتاحة في الاختبار: <span className="font-bold text-[rgb(var(--c-text))] tabular-nums">{questions.length}</span> سؤال. يمكنك اختيار الرقم الذي توقفت عنده سابقاً.
            </div>
          </div>

          <GameSetupTimerSection />

          <div className="flex items-center gap-3">
            <Btn variant="outline" size="lg" onClick={() => nav('/games', { replace: true })} className="cursor-pointer">
              رجوع
            </Btn>
            <Btn
              size="lg"
              disabled={questions.length === 0}
              onClick={handleStart}
              className="flex-1 justify-center shadow-lg text-lg font-display font-bold gap-2 py-4 cursor-pointer"
            >
              <Icon name="Play" size={22} /> فتح لوحة الدوائر ({studentCount})
            </Btn>
          </div>
        </div>
      </div>
    );
  }

  // 2. QUESTION VIEW
  if (stage === 'question' && activeQuestion && activeStudentId !== null) {
    const activeCell = circles.find(c => c.id === activeStudentId);
    const statusLabel = activeCell ? getCircleStyle(activeCell.level).label : '';
    const transferTag = pendingTransferQuestion ? ' · سؤال منقول' : '';

    return (
      <QuestionStage
        key={`sc-q-${activeStudentId}-${qNonce}-${qIndex}-${activeQuestion?.id || activeQuestion?.question || ''}`}
        question={activeQuestion}
        badge={`طالب رقم ${activeStudentId} (${statusLabel})${transferTag}`}
        finishLabel="اعتماد والعودة للدوائر"
        timer={45}
        autoAdvance={false}
        deferCorrectReveal={true}
        onTransferQuestion={handleTransferQuestion}
        onSwapQuestion={handleSwapQuestion}
        onDeleteQuestion={handleDeleteCurrentQuestion}
        onEndQuiz={handleFinishSession}
        onFinish={res => onAnswer(res)}
      />
    );
  }

  // 3. INDIVIDUAL MASTERY REPORT VIEW
  if (stage === 'results') {
    const groups = [
      {
        key: 'royal',
        title: 'المتميزون (المستوى الأعلى)',
        items: [...stats.royal].sort((a, b) => b.level - a.level),
        color: '#6D28D9',
        border: 'border-amber-400/60',
        text: 'text-violet-300',
      },
      {
        key: 'green',
        title: 'المتقنون (إجابة صحيحة)',
        items: stats.green,
        color: '#16A34A',
        border: 'border-emerald-500/40',
        text: 'text-emerald-300',
      },
      {
        key: 'yellow',
        title: 'مستوى متذبذب (تراجع بعد النجاح)',
        items: stats.yellow,
        color: '#FACC15',
        border: 'border-yellow-500/40',
        text: 'text-yellow-300',
      },
      {
        key: 'red',
        title: 'يحتاجون دعماً ومتابعة',
        items: stats.red,
        color: '#DC2626',
        border: 'border-rose-500/40',
        text: 'text-rose-300',
      },
      {
        key: 'unasked',
        title: 'لم يُسألوا بعد',
        items: stats.unasked,
        color: '#FFFFFF',
        border: 'border-[rgb(var(--c-border))]',
        text: 'text-[rgb(var(--c-muted))]',
      },
    ];

    return (
      <div className="min-h-full p-4 md:p-8 max-w-4xl mx-auto flex flex-col gap-5 pb-20">
        <Confetti trigger={burst} />

        <div className="text-center space-y-2">
          <div className="w-16 h-16 rounded-full mx-auto flex items-center justify-center bg-amber-500 text-slate-950 border-b-4 border-amber-700 shadow-lg">
            <Icon name="Trophy" size={30} />
          </div>
          <h1 className="font-display text-3xl md:text-4xl font-black text-[rgb(var(--c-text))]">
            تقرير مستوى الطلاب الفردي
          </h1>
          <div className="text-sm font-display text-[rgb(var(--c-muted))] flex items-center justify-center gap-3 flex-wrap tabular-nums">
            <span>الطلاب: {circles.length}</span>
            <span aria-hidden="true">·</span>
            <span>تم تقييمهم: {stats.assessedCount}</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-400 font-bold">متميز: {stats.royal.length}</span>
            <span aria-hidden="true">·</span>
            <span className="text-emerald-400 font-bold">متقن: {stats.green.length}</span>
            <span aria-hidden="true">·</span>
            <span className="text-rose-400 font-bold">دعم: {stats.red.length + stats.yellow.length}</span>
          </div>
        </div>

        <div className="space-y-3">
          {groups.map(g => {
            if (g.items.length === 0) return null;
            return (
              <div
                key={g.key}
                className={`surface rounded-3xl border ${g.border} p-4 shadow-md space-y-3`}
              >
                <div className="flex items-center justify-between">
                  <h2 className="font-display font-black text-base sm:text-lg text-[rgb(var(--c-text))]">
                    {g.title}
                  </h2>
                  <span className={`font-display font-black text-sm tabular-nums ${g.text}`}>
                    {g.items.length} طالب
                  </span>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  {g.items.map(c => {
                    const st = getCircleStyle(c.level);
                    const studentScore = c.correctCount * 10 + (c.level >= 2 ? (c.level - 1) * 10 : 0);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setCertTarget({ name: `طالب رقم ${c.id}`, score: studentScore })}
                        className={`px-3 py-2 rounded-2xl flex flex-col items-center justify-center font-display tabular-nums shadow-sm cursor-pointer hover:scale-105 active:scale-95 transition-transform ${st.textClass}`}
                        style={{
                          backgroundColor: st.bg,
                          border: st.border,
                          boxShadow: `0 3px 0 0 ${st.rim}`,
                        }}
                        title={`طالب رقم ${c.id} · صحيح: ${c.correctCount} · خطأ: ${c.wrongCount} — اضغط لإصدار شهادة`}
                      >
                        <div className="flex items-center gap-1 font-chunky text-sm">
                          <span>طالب {c.id}</span>
                        </div>
                        <div className="flex items-center gap-1.5 text-[11px] font-black tabular-nums mt-0.5">
                          <span className="text-emerald-200">✓{c.correctCount}</span>
                          <span className="text-rose-200">✕{c.wrongCount}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-center gap-3 flex-wrap pt-2">
          <Btn
            variant="accent"
            size="lg"
            onClick={() => {
              const topRoyal = [...stats.royal].sort((a, b) => b.level - a.level || b.correctCount - a.correctCount)[0];
              const topGreen = [...stats.green].sort((a, b) => b.correctCount - a.correctCount)[0];
              const topStudent = topRoyal || topGreen;
              if (topStudent) {
                setCertTarget({
                  name: `طالب رقم ${topStudent.id}`,
                  score: topStudent.correctCount * 10 + (topStudent.level >= 2 ? (topStudent.level - 1) * 10 : 0),
                });
              } else {
                setCertTarget({ name: 'طلاب الفصل المتميزون', score: stats.assessedCount * 10 });
              }
            }}
            className="cursor-pointer gap-2 shadow-lg"
          >
            <Icon name="Award" size={18} />
            <span>شهادة تقدير للمتميزين 📜</span>
          </Btn>
          <Btn
            variant="outline"
            size="lg"
            onClick={() => setStage('board')}
            className="cursor-pointer gap-2"
          >
            <Icon name="ArrowRight" size={18} />
            <span>العودة لنفس اللوحة ومتابعة التقييم</span>
          </Btn>
          <Btn
            size="lg"
            onClick={handleStart}
            className="cursor-pointer gap-2"
          >
            <Icon name="RotateCcw" size={18} />
            <span>تقييم جديد</span>
          </Btn>
          <Btn
            variant="outline"
            size="lg"
            onClick={() => nav('/games', { replace: true })}
            className="cursor-pointer"
          >
            خروج للألعاب
          </Btn>
        </div>

        <DeferredNoticesBadge />

        {certTarget && (
          <Suspense fallback={null}>
            <CertificateModal
              isOpen={true}
              onClose={() => setCertTarget(null)}
              winnerName={certTarget.name}
              score={certTarget.score}
              isTeam={false}
              quizTitle={`${activeQuiz.name} · دوائر التقييم الفردي`}
            />
          </Suspense>
        )}
      </div>
    );
  }

  // 4. MAIN NUMBERED CIRCLES BOARD
  const gridColsClass =
    studentCount <= 15
      ? 'grid-cols-3 sm:grid-cols-5 max-w-[640px] gap-3 sm:gap-5'
      : studentCount <= 24
        ? 'grid-cols-4 sm:grid-cols-6 max-w-[760px] gap-2.5 sm:gap-4'
        : studentCount <= 30
          ? 'grid-cols-5 sm:grid-cols-6 max-w-[780px] gap-2 sm:gap-3.5'
          : studentCount <= 42
            ? 'grid-cols-5 sm:grid-cols-7 max-w-[880px] gap-2 sm:gap-3'
            : 'grid-cols-6 sm:grid-cols-8 max-w-[980px] gap-1.5 sm:gap-2.5';

  const circleMaxSize =
    studentCount <= 20
      ? 'max-w-[98px]'
      : studentCount <= 30
        ? 'max-w-[88px]'
        : studentCount <= 42
          ? 'max-w-[78px]'
          : 'max-w-[68px]';

  return (
    <div className="h-full flex flex-col items-center justify-between p-2 sm:p-3 overflow-y-auto lg:overflow-hidden select-none">
      <GameplayHeaderPortal>
        <div className="w-full min-w-0 flex flex-col items-center gap-0.5">
          {/* Row 1: Counts + Random Pick + Finish + Reset */}
          <div className="header-scroll w-full flex items-center justify-center flex-nowrap gap-1.5 overflow-x-auto text-[10px] sm:text-[11px] font-display tabular-nums">
            <span className="font-black text-[rgb(var(--c-text))] whitespace-nowrap shrink-0">
              {stats.assessedCount}/{circles.length}
            </span>
            <span className="text-emerald-400 font-bold whitespace-nowrap shrink-0">🟢 {stats.green.length}</span>
            <span className="text-violet-400 font-bold whitespace-nowrap shrink-0">🟣 {stats.royal.length}</span>
            <span className="text-amber-400 font-bold whitespace-nowrap shrink-0">🟡 {stats.yellow.length}</span>
            <span className="text-rose-400 font-bold whitespace-nowrap shrink-0">🔴 {stats.red.length}</span>

            <button
              type="button"
              onClick={handleRandomPick}
              className="px-2 py-0.5 min-h-[26px] rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-display font-black inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              title="لمسة واحدة لاختيار طالب لم يُسأل بعد (أو عشوائي بعد سؤال الجميع)"
            >
              <Icon name="Shuffle" size={11} />
              <span>
                {stats.unasked.length > 0 ? `لم يُسأل (${stats.unasked.length})` : 'عشوائي'}
              </span>
            </button>

            <button
              type="button"
              onClick={handleFinishSession}
              className="px-2 py-0.5 min-h-[26px] rounded-lg surface2 border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 text-[10px] font-display font-black inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              title="إنهاء وعرض تقرير مستويات الطلاب"
            >
              <Icon name="Trophy" size={11} />
              <span>إنهاء</span>
            </button>

            <GameResetButton compact onReset={() => setStage('setup')} label="إعادة ضبط" />
          </div>

          {/* Row 2: Transfer Mode Banner OR Status Notice */}
          {(pendingTransferQuestion || statusNotice) && (
            <div className="w-full flex items-center justify-center gap-2 text-[10px] sm:text-[11px] font-display">
              {pendingTransferQuestion ? (
                <div className="inline-flex items-center gap-2 px-2.5 py-0.5 rounded-lg bg-sky-500/20 border border-sky-400 text-sky-200 font-black">
                  <Icon name="Forward" size={12} className="text-sky-300 shrink-0" />
                  <span className="truncate">
                    سؤال منقول من #{transferFromStudentId} — اختر الطالب البديل
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelTransfer}
                    className="px-2 py-0.2 rounded bg-slate-900/80 text-white text-[10px] cursor-pointer whitespace-nowrap"
                  >
                    إلغاء
                  </button>
                </div>
              ) : (
                <span className="text-amber-300 font-bold truncate">{statusNotice}</span>
              )}
            </div>
          )}
        </div>
      </GameplayHeaderPortal>

      {/* Main Centered Circles Board */}
      <div className="flex-1 min-h-0 w-full flex items-center justify-center py-1">
        <div className={`w-full grid items-center justify-items-center ${gridColsClass}`}>
          {circles.map(cell => {
            const st = getCircleStyle(cell.level);
            const isRecent = lastUpdatedId === cell.id;

            return (
              <button
                key={cell.id}
                type="button"
                onClick={() => handleSelectStudent(cell.id)}
                className={`group relative w-full ${circleMaxSize} aspect-square rounded-full flex flex-col items-center justify-center p-1 transition-transform duration-150 hover:scale-[1.07] active:scale-95 active:translate-y-0.5 cursor-pointer select-none ${st.textClass} ${
                  isRecent ? 'ring-4 ring-sky-400/80 animate-pop' : ''
                }`}
                style={{
                  backgroundColor: st.bg,
                  border: st.border,
                  boxShadow: `0 6px 0 0 ${st.rim}, 0 10px 18px rgba(0, 0, 0, 0.22)`,
                }}
                title={`طالب رقم ${cell.id} · ${st.label} (صحيح: ${cell.correctCount} | خطأ: ${cell.wrongCount})`}
              >
                <div className={`absolute inset-1 rounded-full border pointer-events-none ${st.innerBorder}`} />

                <span
                  className={`relative z-10 font-chunky tabular-nums leading-none ${
                    studentCount <= 24
                      ? 'text-xl sm:text-2xl'
                      : studentCount <= 35
                        ? 'text-base sm:text-lg'
                        : 'text-sm sm:text-base'
                  }`}
                >
                  {cell.id}
                </span>

                {cell.status !== 'unasked' && (
                  <div className="relative z-10 flex items-center justify-center gap-1 mt-0.5 text-[10px] sm:text-xs font-display font-black tabular-nums">
                    <span className="text-emerald-200" title="عدد الإجابات الصحيحة">✓{cell.correctCount}</span>
                    {cell.wrongCount > 0 && (
                      <span className="text-rose-200" title="عدد الإجابات الخاطئة">✕{cell.wrongCount}</span>
                    )}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Compact Color Key */}
      <div className="shrink-0 flex items-center justify-center gap-4 flex-wrap text-[11px] sm:text-xs font-display text-[rgb(var(--c-muted))] pt-1">
        <span>أبيض: لم يُسأل</span>
        <span aria-hidden="true">·</span>
        <span className="text-emerald-400 font-bold">أخضر ✓: متقن</span>
        <span aria-hidden="true">·</span>
        <span className="text-violet-400 font-bold">ملكي 👑: متميّز</span>
        <span aria-hidden="true">·</span>
        <span className="text-yellow-400 font-bold">أصفر !: تراجع</span>
        <span aria-hidden="true">·</span>
        <span className="text-rose-400 font-bold">أحمر ✕: أخطأ</span>
      </div>
    </div>
  );
}
