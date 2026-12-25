import { useState, useEffect, lazy, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuizSession, useSettings, useAudio } from '../store';
import { MEDIA } from '../appData';
import { Icon } from '../components/ui';
import QuestionStage from '../components/QuestionStage';
import Confetti from '../components/Confetti';
import { saveSession, updateQuiz, shuffleQuestionChoices } from '../quizApi';
import { saveActiveSession, clearActiveSession } from '../lib/sessionRecovery';

const DailyChampionCertificate = lazy(() =>
  import('../components/DailyChampionCertificate').then(m => ({ default: m.DailyChampionCertificate }))
);
import { GameSetupTimerSection } from '../components/QuestionTimerControls';
import { partitionQuestionsForGame, drawJokerForTeam } from '../lib/jokerEngine';
import DualSideGameDock from '../components/DualSideGameDock';
import GameResetButton from '../components/GameResetButton';
import { GameplayHeaderPortal } from '../components/GameplayHeaderPortal';

const QUESTION_TIMER_SECONDS = 20;

export default function DailyChampion() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const { settings } = useSettings();
  const { playSfx, startMusic, stopMusic } = useAudio();
  const isDarkTheme = settings?.theme === 'nova' || settings?.theme === 'charcoal-blue';

  // State
  const [stage, setStage] = useState<'setup' | 'play' | 'gameover' | 'victory'>('setup');
  const [challengerName, setChallengerName] = useState('طالب التحدي');
  const [teacherName, setTeacherName] = useState('مستر محمد الجمال');
  const [questionCount, setQuestionCount] = useState<number>(5);
  const [selectedQuestions, setSelectedQuestions] = useState<any[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [correctAnswers, setCorrectAnswers] = useState<number[]>([]);
  const [failedReason, setFailedReason] = useState<'wrong' | 'timeout' | null>(null);
  const [burst, setBurst] = useState(0);
  const [showCertificate, setShowCertificate] = useState(false);
  const [swapUsed, setSwapUsed] = useState(false);
  const [swapNonce, setSwapNonce] = useState(0);
  const [usedJoker, setUsedJoker] = useState(false);
  const [isJokerQuestion, setIsJokerQuestion] = useState(false);
  const [jokerVault, setJokerVault] = useState<any[]>([]);
  const [usedVaultIndices, setUsedVaultIndices] = useState<number[]>([]);
  const [isReadyForQuestion, setIsReadyForQuestion] = useState(false);

  useEffect(() => {
    if (!activeQuiz) nav('/', { replace: true });
  }, [activeQuiz, nav]);

  // Restore session if arriving from ResumeSessionModal
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumed && (resumed.gameType === 'daily-champion' || resumed.route === '/daily-champion') && activeQuiz) {
      const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], 1);
      const savedList = Array.isArray(resumed.customData?.selectedQuestions) && resumed.customData.selectedQuestions.length > 0
        ? resumed.customData.selectedQuestions
        : partitioned.regularQuestions.slice(0, Math.min(questionCount, partitioned.regularQuestions.length));
      if (savedList.length > 0) {
        setSelectedQuestions(savedList);
        setJokerVault(partitioned.jokerVault);
        const targetIdx = Math.min(resumed.currentQuestionIndex || 0, savedList.length - 1);
        setCurrentIdx(targetIdx);
        setCorrectAnswers(Array.from({ length: targetIdx }, (_, i) => i));
        if (resumed.players?.[0]?.name) setChallengerName(resumed.players[0].name);
        setStage('play');
        startMusic();
      }
    }
  }, [loc.state, activeQuiz, startMusic]);

  useEffect(() => () => stopMusic(), [stopMusic]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (showCertificate) {
        e.preventDefault();
        setShowCertificate(false);
      } else if (stage === 'play' && isReadyForQuestion) {
        e.preventDefault();
        setIsReadyForQuestion(false);
      } else if (stage === 'play' || stage === 'gameover' || stage === 'victory') {
        e.preventDefault();
        setIsReadyForQuestion(false);
        setStage('setup');
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [stage, isReadyForQuestion, showCertificate]);

  const allQuestions = activeQuiz?.questions || [];

  const startQuestionRegular = () => {
    setIsJokerQuestion(false);
    setIsReadyForQuestion(true);
    playSfx('click');
  };

  const startQuestionJoker = () => {
    if (usedJoker) return;
    setUsedJoker(true);
    const drawn = drawJokerForTeam(jokerVault, usedVaultIndices, selectedQuestions);
    if (drawn) {
      setUsedVaultIndices(prev => [...prev, drawn.vaultIndex]);
      setSelectedQuestions(prev => {
        const copy = [...prev];
        copy[currentIdx] = drawn.question;
        return copy;
      });
    }
    setIsJokerQuestion(true);
    setIsReadyForQuestion(true);
    playSfx('bonus');
  };

  /**
   * Start a new challenge run
   */
  const handleStartChallenge = (nameToUse?: string) => {
    const partitioned = partitionQuestionsForGame(allQuestions, 1);
    const regular = partitioned.regularQuestions;
    const shuffled = [...regular]
      .sort(() => Math.random() - 0.5)
      .slice(0, Math.min(questionCount, regular.length))
      .map(q => shuffleQuestionChoices(q));
    
    if (!shuffled.length) return;

    if (nameToUse) setChallengerName(nameToUse);
    setSelectedQuestions(shuffled);
    setJokerVault(partitioned.jokerVault);
    setUsedVaultIndices([]);
    setCurrentIdx(0);
    setCorrectAnswers([]);
    setFailedReason(null);
    setShowCertificate(false);
    setSwapUsed(false);
    setUsedJoker(false);
    setIsJokerQuestion(false);
    setIsReadyForQuestion(false);
    setSwapNonce(n => n + 1);
    setStage('play');
    playSfx('click');
    startMusic();
  };

  /**
   * Handle Question Swap without affecting quiz run or consuming student lifeline
   */
  const handleTeacherSwapQuestion = () => {
    // Pick an unused question from quiz bank if available
    const currentIds = new Set(selectedQuestions.map(q => q.id || q.question));
    const pool = (activeQuiz?.questions || allQuestions);
    const unusedQuestions = pool.filter(q => !currentIds.has(q.id || q.question));

    let replacement;
    if (unusedQuestions.length > 0) {
      const picked = unusedQuestions[Math.floor(Math.random() * unusedQuestions.length)];
      replacement = shuffleQuestionChoices(picked);
    } else {
      const currentQ = selectedQuestions[currentIdx];
      const others = pool.filter(q => (q.id || q.question) !== (currentQ.id || currentQ.question));
      if (others.length > 0) {
        replacement = shuffleQuestionChoices(others[Math.floor(Math.random() * others.length)]);
      } else {
        replacement = shuffleQuestionChoices({
          ...currentQ,
          id: `${currentQ.id || 'q'}-swap-${Date.now()}`
        });
      }
    }

    const updated = [...selectedQuestions];
    updated[currentIdx] = replacement;
    setSelectedQuestions(updated);
    setSwapUsed(true);
    setSwapNonce(n => n + 1);
    playSfx('swap');
  };

  /**
   * Permanently delete question from quiz and replace it smoothly
   */
  const handleDeleteCurrentQuestion = async () => {
    const currentQ = selectedQuestions[currentIdx];
    if (!currentQ) return;
    const currentId = currentQ.id;

    // 1. Remove permanently from activeQuiz
    const updatedMaster = (activeQuiz?.questions || []).filter(
      (q: any) => q !== currentQ && (!currentId || q.id !== currentId)
    );
    const updatedQuiz = { ...activeQuiz, questions: updatedMaster };
    setActiveQuiz(updatedQuiz);

    if (activeQuiz?.id) {
      updateQuiz(activeQuiz.id, { questions: updatedMaster }).catch(e => console.warn(e));
    }

    // 2. Pick clean replacement
    const currentIds = new Set(selectedQuestions.map(q => q.id || q.question));
    currentIds.add(currentId || currentQ.question);
    const availablePool = updatedMaster.filter(q => !currentIds.has(q.id || q.question));

    let replacement = null;
    if (availablePool.length > 0) {
      const picked = availablePool[Math.floor(Math.random() * availablePool.length)];
      replacement = shuffleQuestionChoices(picked);
    } else {
      const others = updatedMaster.filter(q => (q.id || q.question) !== (currentQ.id || currentQ.question));
      if (others.length > 0) {
        replacement = shuffleQuestionChoices(others[Math.floor(Math.random() * others.length)]);
      }
    }

    if (replacement) {
      const updated = [...selectedQuestions];
      updated[currentIdx] = replacement;
      setSelectedQuestions(updated);
    } else {
      const updated = selectedQuestions.filter((_, idx) => idx !== currentIdx);
      if (updated.length === 0) {
        setStage('setup');
        return;
      }
      setSelectedQuestions(updated);
      setCurrentIdx(i => Math.min(i, updated.length - 1));
    }

    setSwapNonce(n => n + 1);
    playSfx('wrong');
  };

  /**
   * Handle Question Result
   */
  const handleQuestionFinish = (res: 'correct' | 'wrong' | 'skip') => {
    if (res === 'skip') {
      handleTeacherSwapQuestion();
      return;
    }
    if (res === 'correct') {
      const nextCorrect = [...correctAnswers, currentIdx];
      setCorrectAnswers(nextCorrect);
      setBurst(b => b + 1);

      // Check if finished 5/5
      if (nextCorrect.length >= questionCount || currentIdx + 1 >= selectedQuestions.length) {
        // VICTORY 5/5!
        setStage('victory');
        setShowCertificate(true);
        playSfx(MEDIA.applause);
        clearActiveSession();
        saveSession({
          quizName: activeQuiz?.name || 'تحدي بطل اليوم',
          mode: 'daily-champion',
          players: [{ name: challengerName, score: 100, color: '#0284C7' }],
        }).catch(() => {});
      } else {
        // Next Question
        const nextQ = currentIdx + 1;
        setCurrentIdx(nextQ);
        setIsReadyForQuestion(false);
        setIsJokerQuestion(false);

        saveActiveSession({
          gameType: 'daily-champion',
          gameTitle: 'بطل التحدي اليومي',
          route: '/daily-champion',
          quiz: activeQuiz,
          currentQuestionIndex: nextQ,
          totalQuestions: selectedQuestions.length,
          players: [{ name: challengerName, score: nextCorrect.length * 20 }],
          customData: { selectedQuestions },
        });
      }
    } else {
      // Failed on a question -> GAME OVER immediately!
      clearActiveSession();
      setFailedReason(res === 'wrong' ? 'wrong' : 'timeout');
      setStage('gameover');
    }
  };

  if (!activeQuiz) return null;

  if (stage === 'play' && isReadyForQuestion && selectedQuestions[currentIdx]) {
    return (
      <div className="h-full w-full flex flex-col relative overflow-hidden select-none">
        {/* Crisp Red Outer Border Frame (static to avoid full-viewport pulse repaints) */}
        <div className="absolute inset-0 pointer-events-none border-4 border-red-500/35 z-10" />

        <QuestionStage
          key={`${selectedQuestions[currentIdx]?.id || currentIdx}-swap-${swapNonce}`}
          question={selectedQuestions[currentIdx]}
          timer={QUESTION_TIMER_SECONDS}
          finishLabel={currentIdx + 1 >= selectedQuestions.length ? 'تتويج بطل التحدي 👑' : 'السؤال التالي ⚡'}
          badge={
            isJokerQuestion
              ? `🃏 سؤال الجوكر المحجوز · سؤال ${currentIdx + 1}/${selectedQuestions.length} (${!swapUsed ? '🔄 استبدال متاح' : 'الاستبدال مستهلك'})`
              : `🔥 سؤال التحدي ${currentIdx + 1} من ${selectedQuestions.length} · (${!swapUsed ? '🔄 استبدال متاح' : 'الاستبدال مستهلك'})`
          }
          teams={[{
            id: 'challenger',
            name: challengerName,
            score: correctAnswers.length * 20 + ((correctAnswers.length * Math.max(0, correctAnswers.length - 1)) / 2) * 5,
            color: '#0ea5e9',
            usedJoker,
            streak: Math.min(4, correctAnswers.length),
          }]}
          isJoker={isJokerQuestion}
          onAdjustScore={(_, delta) => {
            if (delta > 0 && !correctAnswers.includes(currentIdx)) {
              setCorrectAnswers(prev => [...prev, currentIdx]);
            }
          }}
          onAdjustStreak={(_, delta) => {
            if (delta < -50) {
              setCorrectAnswers([]);
            } else if (delta > 0) {
              setCorrectAnswers(prev =>
                prev.includes(currentIdx) ? prev : [...prev, currentIdx]
              );
            }
          }}
          onFinish={handleQuestionFinish}
          onSwapQuestion={handleTeacherSwapQuestion}
          onDeleteQuestion={handleDeleteCurrentQuestion}
          onEndQuiz={() => setStage('setup')}
        />
      </div>
    );
  }

  return (
    <div className="min-h-full p-2 sm:p-4 md:p-6 flex flex-col items-center justify-center relative overflow-hidden select-none">
      
      {/* 1. SETUP STAGE */}
      {stage === 'setup' && (
        <div className="w-full max-w-xl surface border border-sky-500/40 rounded-3xl p-6 sm:p-8 shadow-2xl animate-pop text-center space-y-6">
          
          {/* Header Banner */}
          <div className="flex flex-col items-center justify-center">
            <div className="w-20 h-20 rounded-3xl bg-gradient-to-tr from-sky-600 via-blue-500 to-indigo-600 text-white flex items-center justify-center shadow-xl shadow-sky-500/30 ring-4 ring-sky-400/30 animate-floaty mb-3">
              <Icon name="Medal" size={42} className="text-white" />
            </div>
            <h1 className={`font-display text-2xl sm:text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r ${
              isDarkTheme ? 'from-sky-300 via-blue-200 to-indigo-200' : 'from-[#041547] via-[#0a2e82] to-[#1d4ed8]'
            }`}>
              بطل التحدي اليومي
            </h1>
          </div>

          {/* Challenger Name Configuration */}
          <div className="space-y-4 text-right">
            <div>
              <label className="block text-xs sm:text-sm font-bold text-sky-300 mb-1.5">
                اسم الطالب المتسابق (بطل التحدي):
              </label>
              <div className="relative">
                <input
                  type="text"
                  value={challengerName}
                  onChange={e => setChallengerName(e.target.value)}
                  placeholder="أدخل اسم الطالب..."
                  className="w-full surface2 border border-sky-500/40 focus:border-sky-400 rounded-2xl px-4 py-3 text-[rgb(var(--c-text))] font-display font-bold text-base outline-none ring-2 ring-sky-500/20"
                />
                <span className="absolute left-3 top-3.5 text-sky-400">
                  <Icon name="User" size={20} />
                </span>
              </div>
            </div>

            {/* Teacher Name */}
            <div>
              <label className="block text-xs sm:text-sm font-bold text-sky-300 mb-1.5">
                المعلم المشرف:
              </label>
              <input
                type="text"
                value={teacherName}
                onChange={e => setTeacherName(e.target.value)}
                placeholder="اسم المعلم..."
                className="w-full surface2 border border-sky-500/30 focus:border-sky-400 rounded-xl px-3 py-2.5 text-[rgb(var(--c-text))] text-sm font-display font-medium outline-none"
              />
            </div>

            {/* Question Count Selection */}
            <div>
              <label className="block text-xs sm:text-sm font-bold text-sky-300 mb-1.5">
                عدد أسئلة التحدي المطلوب:
              </label>
              <div className="grid grid-cols-5 gap-2">
                {[3, 5, 7, 10, 15].map(num => (
                  <button
                    key={num}
                    type="button"
                    onClick={() => setQuestionCount(num)}
                    className={`py-2 rounded-xl font-display font-black text-xs sm:text-sm transition-all cursor-pointer border ${
                      questionCount === num
                        ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white border-sky-300 shadow-md scale-105'
                        : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] hover:border-sky-400'
                    }`}
                  >
                    {num} أسئلة
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Rules Highlights with Lifeline */}
          <div className="grid grid-cols-3 gap-2 text-center py-1">
            <div className="p-2.5 rounded-2xl surface2 border border-sky-500/30">
              <div className="text-sky-300 text-sm sm:text-base font-black">{questionCount} أسئلة</div>
              <div className="text-[10px] sm:text-[11px] text-[rgb(var(--c-muted))]">متتالية وحاسمة</div>
            </div>
            <div className="p-2.5 rounded-2xl surface2 border border-red-500/30">
              <div className="text-red-400 text-sm sm:text-base font-black">20 ثانية</div>
              <div className="text-[10px] sm:text-[11px] text-[rgb(var(--c-muted))]">ممنوع الخطأ</div>
            </div>
            <div className="p-2.5 rounded-2xl surface2 border border-amber-500/30">
              <div className="text-amber-300 text-sm sm:text-base font-black">1 استبدال 🔄</div>
              <div className="text-[10px] sm:text-[11px] text-[rgb(var(--c-muted))]">وسيلة مساعدة وحيدة</div>
            </div>
          </div>

          {allQuestions.length < questionCount && (
            <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-display font-bold">
              ⚠️ تنبيه: الاختبار الحالي يحتوي على {allQuestions.length} أسئلة فقط بينما تم طلب {questionCount} سؤالاً.
            </div>
          )}

          {/* Question Timer Configuration */}
          <GameSetupTimerSection className="my-2" />

          {/* Action Buttons */}
          <div className="flex items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => nav('/games', { replace: true })}
              className="flex-1 py-3 px-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))] font-display font-bold text-sm transition-all cursor-pointer"
            >
              رجوع للألعاب
            </button>

            <button
              type="button"
              disabled={allQuestions.length === 0}
              onClick={() => handleStartChallenge()}
              className={`flex-[2] py-3 px-4 rounded-2xl font-display font-black text-base shadow-xl transition-all flex items-center justify-center gap-2 ring-2 ${
                allQuestions.length === 0
                  ? 'surface2 text-[rgb(var(--c-muted))] ring-[rgb(var(--c-border))] cursor-not-allowed opacity-60'
                  : 'bg-gradient-to-r from-red-600 via-sky-600 to-blue-600 hover:from-red-500 hover:to-blue-500 text-white shadow-sky-600/30 active:scale-95 cursor-pointer ring-sky-400/40'
              }`}
            >
              <Icon name="Zap" size={20} className="text-amber-300 animate-bounce" />
              <span>انطلاق بطل التحدي ({questionCount} أسئلة) 🔥</span>
            </button>
          </div>
          {allQuestions.length === 0 && (
            <p className="text-amber-400 text-xs font-display">
              ⚠️ هذا الاختبار لا يحتوي على أسئلة بعد، يرجى إضافة أسئلة أو اختيار اختبار آخر.
            </p>
          )}

        </div>
      )}

      {/* 2. PRE-QUESTION LAUNCH STAGE */}
      {stage === 'play' && selectedQuestions[currentIdx] && !isReadyForQuestion && (
        <div className="w-full h-full flex flex-col relative p-2 sm:p-3">
          <GameplayHeaderPortal>
            <div className="header-scroll w-full flex items-center justify-center flex-nowrap gap-1.5 overflow-x-auto">
              {/* Challenger Name & Icon */}
              <div
                className="active-turn-team px-2 py-0.5 rounded-lg surface inline-flex items-center gap-1 shrink-0"
                style={{ ['--turn-color' as any]: '#0ea5e9' }}
              >
                <Icon name="User" size={11} className="text-sky-400 shrink-0" />
                <span
                  className="active-turn-name font-display text-[11px] font-black text-sky-400 truncate max-w-[100px]"
                  style={{ ['--turn-color' as any]: '#0ea5e9' }}
                >
                  {challengerName}
                </span>
              </div>

              {/* Step Indicators */}
              <div className="flex items-center gap-1 shrink-0">
                {Array.from({ length: selectedQuestions.length || questionCount }).map((_, stepIdx) => {
                  const isPassed = correctAnswers.includes(stepIdx);
                  const isCurrent = currentIdx === stepIdx;
                  return (
                    <div
                      key={stepIdx}
                      className={`min-w-[20px] h-5 px-1 rounded-md text-[10px] font-display font-black inline-flex items-center justify-center ${
                        isPassed
                          ? 'bg-emerald-500 text-slate-950'
                          : isCurrent
                          ? 'bg-red-600 text-white animate-pulse ring-1 ring-red-300'
                          : 'surface2 text-[rgb(var(--c-muted))] border border-[rgb(var(--c-border))]'
                      }`}
                    >
                      {isPassed ? <Icon name="Check" size={10} /> : <span>{stepIdx + 1}</span>}
                    </div>
                  );
                })}
              </div>

              {/* Lifeline Status Pill */}
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[10px] font-bold border shrink-0 whitespace-nowrap ${
                  !swapUsed
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                    : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] opacity-70'
                }`}
                title={!swapUsed ? 'وسيلة مساعدة: استبدال السؤال متاح لمرة واحدة' : 'تم استهلاك الاستبدال'}
              >
                <Icon name="RefreshCw" size={10} />
                <span>{!swapUsed ? 'استبدال' : 'مستهلك'}</span>
              </span>

              {/* Joker Status Pill */}
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[10px] font-bold border shrink-0 whitespace-nowrap ${
                  !usedJoker
                    ? 'bg-amber-500/20 border-amber-500/60 text-amber-300'
                    : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] opacity-70'
                }`}
              >
                <span>🃏</span>
                <span className="hidden sm:inline">{!usedJoker ? 'جوكر' : 'مستهلك'}</span>
              </span>

              {/* 20s Warning */}
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-red-500/20 border border-red-500/50 text-red-300 text-[10px] font-bold shrink-0 whitespace-nowrap">
                <Icon name="Flame" size={11} className="text-red-400" />
                <span>20ث</span>
              </span>

              <GameResetButton compact onReset={() => setStage('setup')} />
            </div>
          </GameplayHeaderPortal>

          <DualSideGameDock
            activeTeamName={challengerName}
            activeTeamColor="#0ea5e9"
            onStartQuestion={startQuestionRegular}
            startLabel="بدء السؤال العادي ⚡"
            onJoker={!usedJoker ? startQuestionJoker : undefined}
            jokerAvailable={!usedJoker}
            jokerUsed={usedJoker}
            jokerBadgeText="سؤال الجوكر لبطل التحدي اليومي"
          />
          <div className="flex-1 min-h-0 relative flex flex-col items-center justify-center p-5 text-center space-y-5 surface border border-sky-500/40 rounded-3xl shadow-2xl animate-pop">
            <div className="w-16 h-16 rounded-2xl bg-gradient-to-tr from-sky-500 to-indigo-600 flex items-center justify-center text-3xl shadow-lg ring-4 ring-sky-400/30 animate-bounce">
              🎯
            </div>
            <div className="space-y-2">
              <h3 className="text-xl sm:text-2xl font-display font-black text-[rgb(var(--c-text))]">
                السؤال {currentIdx + 1} من {selectedQuestions.length} جاهز!
              </h3>
              <p className="text-[rgb(var(--c-muted))] text-sm sm:text-base max-w-md mx-auto">
                يا بطل <span className="text-sky-400 font-bold">{challengerName}</span>، يمكنك بدء السؤال أو تفعيل الجوكر من جانبي السبورة:
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center gap-4 w-full max-w-md justify-center">
              <button
                type="button"
                onClick={startQuestionRegular}
                className="btn w-full sm:w-auto flex-1 flex items-center justify-center gap-2 py-4 px-6 rounded-2xl bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 text-white font-display font-bold text-base shadow-xl hover:scale-105 active:scale-95 transition-all cursor-pointer"
              >
                <Icon name="Play" size={20} />
                <span>بدء السؤال العادي ⚡</span>
              </button>

              {!usedJoker && (
                <button
                  type="button"
                  onClick={startQuestionJoker}
                  className="btn w-full sm:w-auto flex-1 flex items-center justify-center gap-2 py-4 px-6 rounded-2xl bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:from-amber-400 hover:to-yellow-300 text-amber-950 font-display font-black text-base shadow-xl hover:scale-105 active:scale-95 transition-all cursor-pointer border border-amber-300 animate-pulse"
                  title="سؤال الجوكر: مهارات تفكير عليا من الخزينة المحجوزة لمضاعفة النقاط!"
                >
                  <span className="text-xl">🃏</span>
                  <span>سؤال الجوكر</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* 3. GAME OVER STAGE (Exact user phrase required) */}
      {stage === 'gameover' && (
        <div className="w-full max-w-2xl surface border-2 border-red-500/60 rounded-3xl p-4 sm:p-6 shadow-2xl shadow-red-950/60 animate-pop text-center space-y-3.5">
          
          {/* Game Over Crest */}
          <div className="flex flex-col items-center justify-center">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-red-700 via-rose-600 to-red-500 text-white flex items-center justify-center shadow-xl shadow-red-600/40 ring-4 ring-red-400/30 animate-pulse mb-2">
              <Icon name="AlertCircle" size={32} className="text-white" />
            </div>
            
            <div className="text-[11px] uppercase tracking-widest text-red-400 font-bold mb-0.5">
              CHALLENGE ATTEMPT ENDED
            </div>

            {/* The exact requested phrase prominently displayed */}
            <h2 className={`font-display text-xl sm:text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r leading-tight ${
              isDarkTheme ? 'from-red-200 via-rose-300 to-amber-200' : 'from-rose-700 via-red-700 to-amber-700'
            }`}>
              حظاً أوفر الحصة القادمة ، أنت هتقدر بس لما تذاكر
            </h2>
          </div>

          {/* Performance Summary Card */}
          <div className="rounded-2xl p-3 surface2 border border-[rgb(var(--c-border))]/60 text-right space-y-2">
            <div className="flex items-center justify-between border-b border-[rgb(var(--c-border))]/40 pb-1.5">
              <span className="text-xs text-[rgb(var(--c-muted))] font-bold">اسم المتسابق:</span>
              <span className="font-display text-sm font-bold text-sky-300">{challengerName}</span>
            </div>
            
            <div className="flex items-center justify-between border-b border-[rgb(var(--c-border))]/40 pb-1.5">
              <span className="text-xs text-[rgb(var(--c-muted))] font-bold">الأسئلة الصحيحة المجابة:</span>
              <span className="font-display text-sm font-bold text-amber-400">
                {correctAnswers.length} من أصل 5 أسئلة ({Math.round((correctAnswers.length / 5) * 100)}%)
              </span>
            </div>

            <div className="flex items-center justify-between border-b border-[rgb(var(--c-border))]/40 pb-1.5">
              <span className="text-xs text-[rgb(var(--c-muted))] font-bold">وسيلة المساعدة (الاستبدال):</span>
              <span className={`font-display text-xs font-bold ${swapUsed ? 'text-amber-400' : 'text-emerald-400'}`}>
                {swapUsed ? 'تم استخدامها 🔄' : 'لم تُستخدم ⭐'}
              </span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs text-[rgb(var(--c-muted))] font-bold">سبب التوقف:</span>
              <span className="text-xs font-bold text-red-400">
                {failedReason === 'timeout' ? '⏰ نفاد وقت الـ 20 ثانية' : '❌ إجابة غير صحيحة في السؤال ' + (currentIdx + 1)}
              </span>
            </div>
          </div>

          {/* Teacher Instant Rescue / Cancel Elimination Button */}
          <div className="p-2.5 rounded-2xl bg-emerald-500/15 border border-emerald-500/45 flex flex-col sm:flex-row items-center justify-between gap-2.5">
            <div className="text-right">
              <div className="font-display font-black text-xs sm:text-sm text-emerald-300">
                🛡️ تحكم المعلم: هل أجاب الطالب إجابة صحيحة وأخطأ النظام؟
              </div>
              <div className="text-[11px] text-[rgb(var(--c-text))] opacity-90">
                احتساب السؤال {currentIdx + 1} صحيحاً واستكمال سلسلة التحدي فوراً دون خسارة التقدم
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                const updatedCorrect = correctAnswers.includes(currentIdx)
                  ? correctAnswers
                  : [...correctAnswers, currentIdx];
                setCorrectAnswers(updatedCorrect);
                setFailedReason(null);
                if (currentIdx + 1 >= selectedQuestions.length) {
                  setStage('victory');
                  setShowCertificate(true);
                  playSfx(MEDIA.applause);
                  setBurst(b => b + 1);
                  clearActiveSession();
                  saveSession({
                    quizName: activeQuiz?.name || 'تحدي بطل اليوم',
                    mode: 'daily-champion',
                    players: [{ name: challengerName, score: 100, color: '#0284C7' }],
                  }).catch(() => {});
                } else {
                  setCurrentIdx(idx => idx + 1);
                  setIsReadyForQuestion(false);
                  setStage('play');
                }
              }}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-black text-xs sm:text-sm shadow-lg shadow-emerald-500/25 cursor-pointer transition-all active:scale-95 shrink-0"
            >
              ⚡ إلغاء الإقصاء ومتابعة التحدي (+1 توالي 🔥)
            </button>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-3 flex-wrap">
            <button
              type="button"
              onClick={() => nav('/games', { replace: true })}
              className="flex-1 py-3 px-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))] font-display font-bold text-xs sm:text-sm transition-all cursor-pointer"
            >
              العودة لقائمة الألعاب 🎮
            </button>

            <button
              type="button"
              onClick={() => handleStartChallenge()}
              className="flex-1 py-3 px-4 rounded-2xl bg-amber-600 hover:bg-amber-500 text-white font-display font-bold text-xs sm:text-sm shadow-lg shadow-amber-600/30 transition-all cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Icon name="RotateCcw" size={16} />
              <span>إعادة المحاولة لنفس البطل 🔁</span>
            </button>

            <button
              type="button"
              onClick={() => setStage('setup')}
              className="w-full sm:w-auto flex-[1.5] py-3 px-4 rounded-2xl bg-gradient-to-r from-sky-600 to-blue-600 hover:from-sky-500 hover:to-blue-500 text-white font-display font-black text-sm shadow-xl shadow-sky-600/30 transition-all cursor-pointer flex items-center justify-center gap-1.5"
            >
              <Icon name="UserCheck" size={17} />
              <span>تحدي بطل آخر 🔄</span>
            </button>
          </div>

        </div>
      )}

      {/* 4. VICTORY STAGE & CERTIFICATE */}
      {stage === 'victory' && (
        <div className="w-full max-w-2xl surface border-2 border-sky-400/60 rounded-3xl p-4 sm:p-6 shadow-2xl shadow-sky-950/60 animate-pop text-center space-y-4">
          <Confetti trigger={burst} />
          
          <div className="flex flex-col items-center justify-center">
            <div className="w-16 h-16 rounded-3xl bg-gradient-to-tr from-sky-400 via-blue-500 to-indigo-600 text-white flex items-center justify-center shadow-2xl shadow-sky-500/50 ring-4 ring-sky-300 animate-bounce mb-2">
              <Icon name="Crown" size={36} className="text-amber-300" />
            </div>
            
            <h1 className={`font-display text-2xl sm:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r ${
              isDarkTheme ? 'from-sky-400 via-blue-500 to-indigo-500' : 'from-[#041547] via-blue-800 to-indigo-900'
            }`}>
              تتويج بطل التحدي اليومي! 👑
            </h1>
            
            <p className="text-[rgb(var(--c-text))] font-bold text-sm sm:text-base mt-1">
              ألف مبروك للبطل <span className="text-amber-400 underline font-black">{challengerName}</span> إحراز العلامة الكاملة 5 / 5 بنجاح باهر!
            </p>
          </div>

          {/* Certificate Action */}
          <div className="p-3 rounded-2xl surface2 border border-sky-500/35 flex items-center justify-between gap-3 flex-wrap">
            <div className="text-right">
              <div className="font-display text-sm font-bold text-[rgb(var(--c-text))]">الشهادة الملكية الزرقاء جاهزة!</div>
              <div className="text-xs text-[rgb(var(--c-muted))]">يمكنك الآن إرسال الشهادة كصورة مباشرة للواتساب أو طباعتها</div>
            </div>

            <button
              type="button"
              onClick={() => setShowCertificate(true)}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-display font-black text-sm shadow-lg shadow-sky-500/30 cursor-pointer active:scale-95 transition-all flex items-center gap-2"
            >
              <Icon name="Award" size={18} />
              <span>عرض الشهادة ومشاركتها 📲</span>
            </button>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => nav('/games', { replace: true })}
              className="flex-1 py-3 px-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] hover:border-[rgb(var(--color-primary))] text-[rgb(var(--c-text))] font-display font-bold text-xs sm:text-sm transition-all cursor-pointer"
            >
              العودة للألعاب
            </button>

            <button
              type="button"
              onClick={() => setStage('setup')}
              className="flex-1 py-3 px-4 rounded-2xl bg-amber-600 hover:bg-amber-500 text-white font-display font-bold text-xs sm:text-sm shadow-lg shadow-amber-600/30 transition-all cursor-pointer"
            >
              تحدي بطل جديد 🔄
            </button>
          </div>

        </div>
      )}

      {/* Royal Blue Daily Champion Certificate Modal */}
      {showCertificate && (
        <Suspense fallback={null}>
          <DailyChampionCertificate
            isOpen={true}
            onClose={() => setShowCertificate(false)}
            winnerName={challengerName}
            quizTitle={activeQuiz.name}
            teacherNameDefault={teacherName}
            onRestart={() => {
              setShowCertificate(false);
              setStage('setup');
            }}
          />
        </Suspense>
      )}

    </div>
  );
}
