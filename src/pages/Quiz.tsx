import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useSettings, useQuizSession, useAudio } from '../store';
import { MEDIA } from '../appData';
import { saveActiveSession, clearActiveSession } from '../lib/sessionRecovery';
import { updateQuiz } from '../quizApi';
import QuestionStage from '../components/QuestionStage';
import GameVictoryScreen from '../components/GameVictoryScreen';
import { Icon } from '../components/ui';

export default function Quiz() {
  const nav = useNavigate();
  const loc = useLocation();
  const { settings } = useSettings();
  const { activeQuiz, setActiveQuiz, resetSessionStats } = useQuizSession();
  const { startMusic, stopMusic, playSfx } = useAudio();
  const [idx, setIdx] = useState(0);
  const [burst, setBurst] = useState(0);
  const [done, setDone] = useState(false);
  const [deletedNotice, setDeletedNotice] = useState(false);
  const started = useRef(false);

  const questions = activeQuiz?.questions || [];

  // Restore question index if resumed
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumed && resumed.gameType === 'quiz' && typeof resumed.currentQuestionIndex === 'number') {
      setIdx(resumed.currentQuestionIndex);
    } else {
      resetSessionStats();
    }
  }, [loc.state, resetSessionStats]);

  useEffect(() => {
    if (!activeQuiz) {
      nav('/', { replace: true });
      return;
    }
    if (!started.current) {
      started.current = true;
      startMusic();
      setBurst(b => b + 1);
    }
    return () => {
      stopMusic();
    };
  }, [activeQuiz, nav, startMusic, stopMusic]);

  // Persist exact active question on load and on every index/quiz change
  useEffect(() => {
    if (!activeQuiz || done || questions.length === 0 || idx >= questions.length) return;
    saveActiveSession({
      gameType: 'quiz',
      gameTitle: 'البدء العادي',
      route: '/quiz',
      quiz: activeQuiz,
      currentQuestionIndex: idx,
      totalQuestions: questions.length,
      scoresSummary: `تم إنجاز ${idx} من ${questions.length} سؤال`,
    });
  }, [activeQuiz, done, idx, questions.length]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (done) {
        e.preventDefault();
        setDone(false);
      } else if (idx > 0) {
        e.preventDefault();
        setIdx(prev => Math.max(0, prev - 1));
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [done, idx]);

  if (!activeQuiz) return null;

  const endQuizNow = () => {
    clearActiveSession();
    setDone(true);
    setBurst(b => b + 1);
    playSfx(MEDIA.applause);
  };

  const goPrev = () => {
    if (idx <= 0) return;
    const prevIdx = idx - 1;
    setIdx(prevIdx);
    saveActiveSession({
      gameType: 'quiz',
      gameTitle: 'البدء العادي',
      route: '/quiz',
      quiz: activeQuiz,
      currentQuestionIndex: prevIdx,
      totalQuestions: questions.length,
      scoresSummary: `تم إنجاز ${prevIdx} من ${questions.length} سؤال`,
    });
  };

  const handleSwapQuestion = () => {
    if (questions.length <= 1) return;
    const nextList = [...questions];
    const [currentItem] = nextList.splice(idx, 1);
    nextList.push(currentItem);
    const updatedQuiz = { ...activeQuiz, questions: nextList };
    setActiveQuiz(updatedQuiz);
  };

  const goNext = () => {
    const nextIdx = idx + 1;
    if (nextIdx >= questions.length) {
      endQuizNow();
      return;
    }

    // Auto-save progress
    saveActiveSession({
      gameType: 'quiz',
      gameTitle: 'البدء العادي',
      route: '/quiz',
      quiz: activeQuiz,
      currentQuestionIndex: nextIdx,
      totalQuestions: questions.length,
      scoresSummary: `تم إنجاز ${nextIdx} من ${questions.length} سؤال`,
    });

    setIdx(nextIdx);
  };

  const handleDeleteQuestion = async () => {
    const currentQ = questions[idx];
    if (!currentQ) return;
    const currentId = currentQ.id;

    // Remove permanently from activeQuiz questions
    const updatedMaster = questions.filter(
      (q: any) => q !== currentQ && (!currentId || q.id !== currentId)
    );

    // Update in global store
    const updatedQuiz = { ...activeQuiz, questions: updatedMaster };
    setActiveQuiz(updatedQuiz);

    // Update in database permanently so it never reappears
    if (activeQuiz?.id) {
      try {
        await updateQuiz(activeQuiz.id, { questions: updatedMaster });
      } catch (err) {
        console.error('Failed to update quiz in DB', err);
      }
    }

    // Audio feedback
    playSfx(MEDIA.wrong);
    setDeletedNotice(true);
    setTimeout(() => setDeletedNotice(false), 3200);

    // Check if there are any remaining questions
    if (updatedMaster.length === 0) {
      clearActiveSession();
      setDone(true);
      return;
    }

    // Shift to next available question at or before index
    const nextIdx = Math.min(idx, updatedMaster.length - 1);
    setIdx(nextIdx);

    // Auto-save updated session progress
    saveActiveSession({
      gameType: 'quiz',
      gameTitle: 'البدء العادي',
      route: '/quiz',
      quiz: updatedQuiz,
      currentQuestionIndex: nextIdx,
      totalQuestions: updatedMaster.length,
      scoresSummary: `تم إنجاز ${nextIdx} من ${updatedMaster.length} سؤال`,
    });
  };

  if (done) {
    return (
      <GameVictoryScreen
        title="أحسنتم يا أبطال! 🌟"
        subtitle={`اكتمل الاختبار بنجاح · تم عرض ${Math.min(idx + 1, questions.length)} من ${questions.length} سؤال`}
        burst={burst}
        winnerName="الطالب المتميز"
        isTeam={false}
        onReplay={() => {
          resetSessionStats();
          setIdx(0);
          setDone(false);
          setBurst(b => b + 1);
        }}
        onExit={() => nav('/games', { replace: true })}
      />
    );
  }

  const currentQuestion = questions[idx];
  if (!currentQuestion) {
    return null;
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {deletedNotice && (
        <div className="shrink-0 bg-rose-600 text-white font-display text-xs sm:text-sm font-black px-4 py-1.5 flex items-center justify-center gap-2 border-b border-rose-400">
          <Icon name="Trash2" size={15} />
          <span>تم حذف السؤال نهائياً من الاختبار وحفظ التعديل بنجاح</span>
        </div>
      )}
      <div className="flex-1 min-h-0">
        <QuestionStage
          key={`quiz-q-${idx}-${currentQuestion.id || idx}`}
          question={currentQuestion}
          badge={`سؤال ${idx + 1} من ${questions.length}`}
          progress={(idx + 1) / (questions.length || 1)}
          disableTimer={settings?.quizTimer === 0}
          autoAdvance={Boolean(settings?.autoAdvance)}
          autoAdvanceDelay={1100}
          finishLabel="السؤال التالي"
          onPrevQuestion={idx > 0 ? goPrev : undefined}
          onSwapQuestion={questions.length > 1 ? handleSwapQuestion : undefined}
          onDeleteQuestion={handleDeleteQuestion}
          onEndQuiz={endQuizNow}
          onFinish={goNext}
        />
      </div>
    </div>
  );
}
