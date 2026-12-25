import { useState, useEffect, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuizSession, useAudio } from '../store';
import { MEDIA } from '../appData';
import { saveSession, updateQuiz } from '../quizApi';
import { saveActiveSession, clearActiveSession } from '../lib/sessionRecovery';
import { prepareBalancedQuestions, calculateQuestionBalanceInfo } from '../lib/attentionQuestionEngine';
import { Btn, Icon } from '../components/ui';
import Leaderboard, { ScoreStrip } from '../components/Scoreboard';
import QuestionStage from '../components/QuestionStage';
import { TeamPenaltyPopover, TeamPenalty } from '../components/TeamPenaltyPopover';
import { GameSetupTimerSection } from '../components/QuestionTimerControls';
import { partitionQuestionsForGame, drawJokerForTeam, swapQuestionInList } from '../lib/jokerEngine';
import DualSideGameDock from '../components/DualSideGameDock';
import GameResetButton from '../components/GameResetButton';
import { TeamCategorySelector, TeamCountSelector } from '../components/GameTeamSetup';
import { generatePresetNames, getStandardNamingOptions, isIndividualCategory } from '../lib/teamPresets';
import GameProgressBar from '../components/GameProgressBar';
import { GameplayHeaderPortal } from '../components/GameplayHeaderPortal';

const SEG_COLORS = ['#1589FF', '#FF5E6D', '#2EC484', '#A86CFF', '#FFA84C', '#63B3FF', '#F679D2', '#8AC95B', '#38BDF8', '#FB7185', '#34D399', '#C084FC'];

type NamingCategory = 'girls_groups' | 'boys_groups' | 'girls_ind' | 'boys_ind';

export default function Wheel() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const { playSfx, startMusic, stopMusic } = useAudio();
  const [stage, setStage] = useState<'setup' | 'wheel' | 'question' | 'results'>('setup');
  
  // Setup state
  const [namingCategory, setNamingCategory] = useState<NamingCategory>('boys_groups');
  const [itemCount, setItemCount] = useState(4);
  const [editableLabels, setEditableLabels] = useState<string[]>([]);
  
  const [scoring, setScoring] = useState(true);
  const [labels, setLabels] = useState<string[]>([]);
  const [scores, setScores] = useState<number[]>([]);
  const [streaks, setStreaks] = useState<number[]>([]);
  const [streakNotice, setStreakNotice] = useState<{ text: string; type: 'gain' | 'break' } | null>(null);
  const [spinning, setSpinning] = useState(false);
  const [fair, setFair] = useState(true);
  const [taken, setTaken] = useState<number[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [penalties, setPenalties] = useState<Record<number, TeamPenalty>>({});
  const [usedJokers, setUsedJokers] = useState<Record<number, boolean>>({});
  const [isJokerQuestion, setIsJokerQuestion] = useState(false);
  const [jokerVault, setJokerVault] = useState<any[]>([]);
  const [usedVaultIndices, setUsedVaultIndices] = useState<number[]>([]);
  const [activeQuestion, setActiveQuestion] = useState<any>(null);
  const [freezeMessage, setFreezeMessage] = useState<string | null>(null);
  const [qIndex, setQIndex] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [burst, setBurst] = useState(0);
  const [autoOpenQuestion, setAutoOpenQuestion] = useState<boolean>(() => {
    try {
      return localStorage.getItem('qm_wheel_auto_open') !== 'false';
    } catch {
      return true;
    }
  });
  const [autoLaunching, setAutoLaunching] = useState(false);
  const autoOpenTimerRef = useRef<any>(null);
  const rafRef = useRef<any>(null);
  const wheelRef = useRef<HTMLDivElement | null>(null);
  const rotationRef = useRef(0);

  const toggleAutoOpenQuestion = () => {
    setAutoOpenQuestion(prev => {
      const next = !prev;
      if (!next && autoOpenTimerRef.current) {
        clearTimeout(autoOpenTimerRef.current);
        autoOpenTimerRef.current = null;
        setAutoLaunching(false);
      }
      try {
        localStorage.setItem('qm_wheel_auto_open', String(next));
      } catch {}
      return next;
    });
  };

  // Auto-restore session if arriving from Resume button
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumed && resumed.gameType === 'wheel' && resumed.customData) {
      const d = resumed.customData;
      const cleanedLabels = (d.labels || []).map((l: string) => String(l).replace(/^مجموعة\s+/i, ''));
      setLabels(cleanedLabels);
      setScores(d.scores || []);
      setStreaks(d.streaks || Array(cleanedLabels.length).fill(0));
      setTaken(d.taken || []);
      setQIndex(resumed.currentQuestionIndex || 0);
      setAnsweredCount(d.answeredCount || 0);
      setScoring(d.scoring !== false);
      setFair(d.fair !== false);
      setStage('wheel');
      startMusic();
    }
  }, [loc.state, startMusic]);

  const applyRotation = (deg: number) => {
    rotationRef.current = deg;
    if (wheelRef.current) wheelRef.current.style.transform = `rotate(${deg}deg)`;
  };

  useEffect(() => {
    if (!activeQuiz) nav('/', { replace: true });
  }, [activeQuiz, nav]);

  useEffect(() => () => {
    cancelAnimationFrame(rafRef.current);
    clearTimeout(autoOpenTimerRef.current);
    stopMusic();
  }, [stopMusic]);

  useEffect(() => {
    if (wheelRef.current) wheelRef.current.style.transform = `rotate(${rotationRef.current}deg)`;
  }, [stage]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (stage === 'question') {
        e.preventDefault();
        setActiveQuestion(null);
        setIsJokerQuestion(false);
        setStage('wheel');
      } else if (stage === 'results') {
        e.preventDefault();
        setStage('wheel');
      } else if (stage === 'wheel') {
        e.preventDefault();
        setStage('setup');
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [stage]);

  const handleShuffleNames = () => {
    setEditableLabels(prev => generatePresetNames(namingCategory, itemCount, {
      shuffle: true,
      avoidSameAs: prev,
    }));
  };

  // Recompute preview labels when setup options change
  useEffect(() => {
    setEditableLabels(generatePresetNames(namingCategory, itemCount));
  }, [namingCategory, itemCount]);

  const [gameQuestions, setGameQuestions] = useState<any[]>(() => activeQuiz?.questions || []);

  if (!activeQuiz) return null;

  const handleStart = () => {
    let finalLabels = editableLabels.filter(Boolean);
    if (finalLabels.length < 2) {
      finalLabels = ['مجموعة 1', 'مجموعة 2'];
    }

    const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], finalLabels.length);
    const balanced = prepareBalancedQuestions(partitioned.regularQuestions, finalLabels.length);
    setGameQuestions(balanced);
    setJokerVault(partitioned.jokerVault);
    setUsedVaultIndices([]);
    setActiveQuestion(null);

    setLabels(finalLabels);
    setScores(Array(finalLabels.length).fill(0));
    setStreaks(Array(finalLabels.length).fill(0));
    setPenalties({});
    setUsedJokers({});
    setIsJokerQuestion(false);
    setFreezeMessage(null);
    setStreakNotice(null);
    setTaken([]);
    setSelected(null);
    setQIndex(0);
    setAnsweredCount(0);
    setScoring(true);
    setFair(true);
    setStage('wheel');
    startMusic();
  };

  const triggerRegularQuestion = () => {
    if (autoOpenTimerRef.current) {
      clearTimeout(autoOpenTimerRef.current);
      autoOpenTimerRef.current = null;
    }
    setAutoLaunching(false);
    setActiveQuestion(questions[qIndex % (questions.length || 1)]);
    setIsJokerQuestion(false);
    setStage('question');
  };

  const triggerJokerQuestion = (idx: number) => {
    if (autoOpenTimerRef.current) {
      clearTimeout(autoOpenTimerRef.current);
      autoOpenTimerRef.current = null;
    }
    setAutoLaunching(false);
    if (usedJokers[idx]) return;
    setUsedJokers(prev => ({ ...prev, [idx]: true }));
    const drawn = drawJokerForTeam(jokerVault, usedVaultIndices, questions.slice(0, qIndex + 1));
    if (drawn) {
      setUsedVaultIndices(prev => [...prev, drawn.vaultIndex]);
      setActiveQuestion(drawn.question);
    } else {
      setActiveQuestion(questions[qIndex]);
    }
    setIsJokerQuestion(true);
    setStage('question');
  };

  const totalQuestions = activeQuiz.questions?.length || 0;
  const n = labels.length;
  const balanceInfo = calculateQuestionBalanceInfo(totalQuestions, n);
  const roundsPerParticipant = balanceInfo.rounds;
  const totalPlayable = balanceInfo.totalPlayable;
  const currentRoundNumber = n > 0 ? Math.min(roundsPerParticipant, Math.floor(answeredCount / n) + 1) : 1;

  const seg = n ? 360 / n : 0;
  const players = labels.map((l, i) => ({
    name: l,
    score: scores[i] || 0,
    color: SEG_COLORS[i % SEG_COLORS.length],
    streak: streaks[i] || 0,
  }));

  const spin = () => {
    if (spinning || !n) return;
    if (autoOpenTimerRef.current) {
      clearTimeout(autoOpenTimerRef.current);
      autoOpenTimerRef.current = null;
    }
    setAutoLaunching(false);
    setSelected(null);
    setStreakNotice(null);
    setSpinning(true);
    playSfx(MEDIA.spin);

    let round = taken;
    if (fair && round.length >= n) round = [];
    const pool = fair ? labels.map((_, i) => i).filter(i => !round.includes(i)) : labels.map((_, i) => i);
    const index = pool[Math.floor(Math.random() * pool.length)];
    if (fair) setTaken([...round, index]);

    const center = index * seg + seg / 2;
    const desiredMod = ((360 - center) % 360 + 360) % 360;
    const currentMod = ((rotationRef.current % 360) + 360) % 360;
    let delta = desiredMod - currentMod;
    if (delta < 0) delta += 360;
    const startRot = rotationRef.current;
    const endRot = startRot + 360 * 6 + delta;
    const duration = 5000;
    const startTime = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 4);
      applyRotation(startRot + (endRot - startRot) * eased);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        applyRotation(endRot);
        setSpinning(false);

        if (penalties[index] === 'freeze') {
          setPenalties(prev => ({ ...prev, [index]: null }));
          setFreezeMessage(`❄️ تم تجميد دور ${labels[index]} بسبب عقوبة التجميد! يرجى تدوير العجلة مرة أخرى.`);
          setSelected(null);
        } else {
          setFreezeMessage(null);
          setSelected(index);
          if (autoOpenQuestion) {
            setAutoLaunching(true);
            autoOpenTimerRef.current = setTimeout(() => {
              autoOpenTimerRef.current = null;
              setAutoLaunching(false);
              setActiveQuestion(questions[qIndex % (questions.length || 1)]);
              setIsJokerQuestion(false);
              setStage('question');
            }, 1100);
          }
        }
      }
    };
    rafRef.current = requestAnimationFrame(tick);
  };

  const questions = gameQuestions.length > 0 ? gameQuestions : (activeQuiz.questions || []);

  const swapQuestion = () => {
    if (isJokerQuestion) {
      const drawn = drawJokerForTeam(jokerVault, usedVaultIndices, questions.slice(0, qIndex + 1));
      if (drawn) {
        setUsedVaultIndices(prev => [...prev, drawn.vaultIndex]);
        setActiveQuestion(drawn.question);
        return;
      }
    }
    const swapped = swapQuestionInList(questions, qIndex, activeQuiz.questions);
    setGameQuestions(swapped.updatedList);
    setQIndex(swapped.newIndex);
    setActiveQuestion(swapped.nextQuestion);
  };

  const handleDeleteCurrentQuestion = () => {
    const curr = activeQuestion || questions[qIndex];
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
    if (isJokerQuestion) {
      setJokerVault(prev => prev.filter((q: any) => q !== curr && (!curr.id || q.id !== curr.id)));
      setIsJokerQuestion(false);
    }
    const pool = nextList.length > 0 ? nextList : updatedMaster;
    if (pool.length === 0) {
      setActiveQuestion(null);
      finish();
      return;
    }
    const safeIdx = qIndex % pool.length;
    setQIndex(safeIdx);
    setActiveQuestion(pool[safeIdx]);
  };

  const onAnswer = (result: 'correct' | 'wrong' | 'skip', isJk?: boolean) => {
    const currQ = activeQuestion || questions[qIndex];
    const activeIsJoker = Boolean(isJk || isJokerQuestion);
    setIsJokerQuestion(false);
    setActiveQuestion(null);

    const updatedScores = [...scores];
    const updatedStreaks = [...streaks];

    if (scoring && selected != null && result !== 'skip') {
      const isHalf = penalties[selected] === 'half_points';
      const prevStreak = streaks[selected] || 0;
      const nextStreak = result === 'correct' ? Math.min(4, prevStreak + 1) : 0;
      const streakBonus = result === 'correct' ? (nextStreak - 1) * 5 : 0;
      let delta = 0;

      if (activeIsJoker) {
        // Joker swing: +50 (+ streak bonus) on correct, -50 on wrong
        if (result === 'correct') {
          const raw = 50 + streakBonus;
          delta = isHalf ? Math.round(raw / 2) : raw;
        } else if (result === 'wrong') {
          delta = -50;
        }
      } else {
        if (result === 'correct') {
          const raw = 10 + streakBonus;
          delta = isHalf ? Math.round(raw / 2) : raw;
        } else if (currQ?.isAttentionCheck) {
          // Penalty for inattention on repeated question!
          delta = -10;
        }
      }

      updatedScores[selected] = (updatedScores[selected] || 0) + delta;
      updatedStreaks[selected] = nextStreak;

      setScores(updatedScores);
      setStreaks(updatedStreaks);

      if (result === 'correct') {
        if (streakBonus > 0) {
          const effectiveBonus = isHalf ? Math.round(streakBonus / 2) : streakBonus;
          setStreakNotice({
            text: `🔥 سلسلة توالي (${nextStreak}) لـ ${labels[selected]}! كسب +${delta} نقطة (منها +${effectiveBonus} مكافأة توالي تصاعدية)`,
            type: 'gain',
          });
        } else {
          setStreakNotice({
            text: `✅ إجابة صحيحة لـ ${labels[selected]} (+${delta} نقطة) · الإجابة الصحيحة القادمة تمنح +5 نقاط توالي إضافية!`,
            type: 'gain',
          });
        }
      } else if (result === 'wrong' && prevStreak >= 1) {
        setStreakNotice({
          text: `💥 إجابة خاطئة! توقف البناء التصاعدي لـ ${labels[selected]} وعاد لنقطة البداية.`,
          type: 'break',
        });
      } else {
        setStreakNotice(null);
      }

      if (isHalf && result === 'correct') {
        setPenalties(prev => ({ ...prev, [selected]: null }));
      }
    }
    const nextCount = answeredCount + 1;
    setAnsweredCount(nextCount);
    setSelected(null);

    // Auto-save session progress
    if (nextCount < totalPlayable) {
      const scoreSummary = labels.map((l, i) => `${l}: ${updatedScores[i] || 0}`).join(' · ');
      saveActiveSession({
        gameType: 'wheel',
        gameTitle: 'العجلة الدوّارة 🎡',
        route: '/wheel',
        quiz: activeQuiz,
        currentQuestionIndex: activeIsJoker ? qIndex : (qIndex + 1) % (questions.length || 1),
        totalQuestions: totalPlayable,
        scoresSummary: scoreSummary,
        customData: {
          labels,
          scores: updatedScores,
          streaks: updatedStreaks,
          taken,
          answeredCount: nextCount,
          scoring,
          fair,
        },
      });
    }

    // Auto-finish after all playable questions are done or question pool is exhausted
    const nextQ = activeIsJoker ? qIndex : qIndex + 1;
    if ((nextCount >= totalPlayable && totalPlayable > 0) || (!activeIsJoker && nextQ >= questions.length)) {
      finish(updatedScores);
    } else {
      if (!activeIsJoker) {
        setQIndex(nextQ);
      }
      setStage('wheel');
    }
  };

  const finish = (finalScores?: number[], finalLabels?: string[]) => {
    clearActiveSession();
    const scoreArr = finalScores || scores;
    const labelArr = finalLabels || labels;
    const finalPlayers = labelArr.map((l, i) => ({
      name: l,
      score: scoreArr[i] || 0,
      color: SEG_COLORS[i % SEG_COLORS.length],
    }));
    saveSession({ quizName: activeQuiz.name, mode: 'wheel', players: finalPlayers }).catch(() => {});
    playSfx(MEDIA.applause);
    setBurst(b => b + 1);
    setStage('results');
  };

  const replay = () => {
    const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], n);
    const balanced = prepareBalancedQuestions(partitioned.regularQuestions, n);
    setGameQuestions(balanced);
    setJokerVault(partitioned.jokerVault);
    setUsedVaultIndices([]);
    setUsedJokers({});
    setPenalties({});
    setIsJokerQuestion(false);
    setFreezeMessage(null);
    setStreakNotice(null);
    setActiveQuestion(null);
    setScores(Array(n).fill(0));
    setStreaks(Array(n).fill(0));
    setSelected(null);
    setQIndex(0);
    setAnsweredCount(0);
    setTaken([]);
    setStage('wheel');
  };

  if (stage === 'results') {
    return <Leaderboard players={players} burst={burst} title="نتائج العجلة الدوّارة" onReplay={replay} onExit={() => nav('/games', { replace: true })} />;
  }

  const roundDone = fair && taken.length >= n && n > 0;
  const isTaken = (i: number) => fair && !roundDone && taken.includes(i);

  if (stage === 'setup') {
    return (
      <div className="min-h-full p-4 md:p-6 flex flex-col items-center justify-center">
        <div className="w-full max-w-4xl flex items-center justify-between gap-4 mb-4 flex-wrap">
          <div className="flex items-center gap-3.5">
            <div className="w-13 h-13 rounded-2xl flex items-center justify-center text-white tile-shadow shrink-0" style={{ background: 'linear-gradient(135deg, #1589FF, #63B3FF)' }}>
              <Icon name="RotateCw" size={28} />
            </div>
            <div className="text-right">
              <h1 className="font-display text-2xl md:text-4xl text-[rgb(var(--c-text))] leading-tight">العجلة الدوّارة</h1>
              <p className="text-xs md:text-sm text-[rgb(var(--c-muted))] font-medium">
                {activeQuiz.name} · <span className="tabular-nums font-bold">{activeQuiz.questions?.length || 0}</span> سؤال متاح
              </p>
            </div>
          </div>
          <Btn variant="outline" size="md" onClick={() => nav('/games', { replace: true })}>
            <Icon name="ArrowRight" size={16} /> رجوع للألعاب
          </Btn>
        </div>

        <div className="w-full max-w-4xl surface rounded-3xl border-2 border-[rgb(var(--c-border))] p-5 md:p-6 shadow-md space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* Column 1: Team Categories & Count */}
            <div className="space-y-4">
              <TeamCategorySelector
                value={namingCategory}
                options={getStandardNamingOptions('groups')}
                onChange={id => {
                  setNamingCategory(id as NamingCategory);
                  setItemCount(prev => Math.min(prev, isIndividualCategory(id) ? 35 : 20));
                }}
                onShuffleNames={handleShuffleNames}
                previewNames={editableLabels}
                accent="primary"
              />

              <TeamCountSelector
                count={itemCount}
                onChange={setItemCount}
                isIndividual={isIndividualCategory(namingCategory)}
                accent="primary"
              />
            </div>

            {/* Column 2: Auto-Open & Timer */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 p-3.5 rounded-2xl surface2 border border-[rgb(var(--c-border))]">
                <div className="flex items-center gap-2.5 text-right">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
                    <Icon name="Zap" size={18} />
                  </div>
                  <div>
                    <div className="font-display font-bold text-sm text-[rgb(var(--c-text))]">
                      فتح السؤال تلقائياً فور توقف العجلة
                    </div>
                    <div className="text-xs text-[rgb(var(--c-muted))]">
                      ينتقل للسؤال مباشرة بعد اختيار المتسابق
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={toggleAutoOpenQuestion}
                  className={`px-3.5 py-1.5 rounded-xl font-display font-black text-xs cursor-pointer transition-all border shrink-0 whitespace-nowrap ${
                    autoOpenQuestion
                      ? 'bg-emerald-500 text-slate-950 border-emerald-400 shadow-sm'
                      : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                  }`}
                >
                  {autoOpenQuestion ? 'مفعّل ⚡' : 'يدوي'}
                </button>
              </div>

              <GameSetupTimerSection />
            </div>
          </div>

          <div className="pt-2 border-t border-[rgb(var(--c-border))] flex items-center gap-3">
            <Btn size="lg" className="flex-1 justify-center text-lg font-display font-bold gap-2 py-3.5" onClick={handleStart}>
              <Icon name="Play" size={22} /> بدء العجلة الدوّارة
            </Btn>
          </div>
        </div>
      </div>
    );
  }

  const handleSetPenalty = (idx: number | string, pen: TeamPenalty) => {
    const targetIdx = typeof idx === 'number' ? idx : labels.findIndex((l, i) => String(i) === String(idx) || l === idx);
    const resolvedIdx = targetIdx >= 0 ? targetIdx : Number(idx);
    if (pen === 'freeze' && selected === resolvedIdx) {
      setPenalties(prev => ({ ...prev, [resolvedIdx]: null }));
      if (stage === 'question' && !isJokerQuestion) {
        setQIndex(i => (i + 1) % (questions.length || 1));
      }
      setIsJokerQuestion(false);
      setActiveQuestion(null);
      setSelected(null);
      setStage('wheel');
      setFreezeMessage(`❄️ تم إلغاء دور ${labels[resolvedIdx]} فوراً! أدر العجلة لاختيار المتسابق التالي.`);
      return;
    }
    setPenalties(prev => ({ ...prev, [resolvedIdx]: pen }));
  };

  const handleAdjustScore = (idx: number | string, delta: number) => {
    const resolvedIdx = typeof idx === 'number' ? idx : labels.findIndex((l, i) => String(i) === String(idx) || l === idx);
    const i = resolvedIdx >= 0 ? resolvedIdx : Number(idx);
    setScores(prev => {
      const next = [...prev];
      next[i] = (next[i] || 0) + delta;
      return next;
    });
  };

  const handleAdjustStreak = (idx: number | string, delta: number) => {
    const resolvedIdx = typeof idx === 'number' ? idx : labels.findIndex((l, i) => String(i) === String(idx) || l === idx);
    const i = resolvedIdx >= 0 ? resolvedIdx : Number(idx);
    setStreaks(prev => {
      const next = [...prev];
      next[i] = Math.min(4, Math.max(0, (next[i] || 0) + delta));
      return next;
    });
  };

  const handleExpelPlayer = (idx: number | string) => {
    const resolvedIdx = typeof idx === 'number' ? idx : labels.findIndex((l, i) => String(i) === String(idx) || l === idx);
    const i = resolvedIdx >= 0 ? resolvedIdx : Number(idx);
    if (i < 0 || i >= labels.length) return;
    if (autoOpenTimerRef.current) {
      clearTimeout(autoOpenTimerRef.current);
      autoOpenTimerRef.current = null;
    }
    setAutoLaunching(false);
    const expelledName = labels[i];
    const nextLabels = labels.filter((_, k) => k !== i);
    const nextScores = scores.filter((_, k) => k !== i);
    const nextStreaks = streaks.filter((_, k) => k !== i);
    const nextTaken = taken.filter(k => k !== i).map(k => (k > i ? k - 1 : k));

    const nextPenalties: Record<number, TeamPenalty> = {};
    Object.entries(penalties).forEach(([k, v]) => {
      const num = Number(k);
      if (num < i) nextPenalties[num] = v;
      else if (num > i) nextPenalties[num - 1] = v;
    });
    const nextJokers: Record<number, boolean> = {};
    Object.entries(usedJokers).forEach(([k, v]) => {
      const num = Number(k);
      if (num < i) nextJokers[num] = v;
      else if (num > i) nextJokers[num - 1] = v;
    });

    setLabels(nextLabels);
    setScores(nextScores);
    setStreaks(nextStreaks);
    setTaken(nextTaken);
    setPenalties(nextPenalties);
    setUsedJokers(nextJokers);
    setIsJokerQuestion(false);
    setActiveQuestion(null);
    setFreezeMessage(`🚫 تم استبعاد ${expelledName} من المسابقة بقرار المعلم.`);

    if (nextLabels.length <= 1) {
      setSelected(null);
      finish(nextScores, nextLabels);
      return;
    }

    if (selected === i) {
      setSelected(null);
      setStage('wheel');
    } else if (selected != null && selected > i) {
      setSelected(selected - 1);
    }
  };

  if (stage === 'question') {
    const currentWheelQ = activeQuestion || questions[qIndex];
    return (
      <QuestionStage
        key={`wheel-stage-${qIndex}-${selected}-${isJokerQuestion ? 'jk' : 'reg'}-${currentWheelQ?.id || currentWheelQ?.question || ''}`}
        question={currentWheelQ}
        badge={
          selected != null
            ? isJokerQuestion
              ? `🃏 سؤال الجوكر المحجوز · ${labels[selected]} (+50 / -50)`
              : `دور: ${labels[selected]}`
            : ''
        }
        finishLabel="عودة للعجلة"
        timer={60}
        teams={labels.map((l, i) => ({
          name: l,
          score: scoring ? scores[i] || 0 : undefined,
          color: SEG_COLORS[i % SEG_COLORS.length],
          penalty: penalties[i] || null,
          usedJoker: Boolean(usedJokers[i]),
          streak: streaks[i] || 0,
        }))}
        isJoker={isJokerQuestion}
        onSetPenalty={handleSetPenalty}
        onAdjustScore={scoring ? handleAdjustScore : undefined}
        onAdjustStreak={scoring ? handleAdjustStreak : undefined}
        onExpelTeam={handleExpelPlayer}
        activeTeamIndex={selected != null ? selected : undefined}
        onSwapQuestion={swapQuestion}
        onDeleteQuestion={handleDeleteCurrentQuestion}
        onEndQuiz={() => finish()}
        onFinish={(res, isJk) => onAnswer(res, isJk)}
      />
    );
  }

  return (
    <div className="h-full flex flex-col items-center justify-between p-2 md:p-4 relative overflow-hidden select-none">
      <GameplayHeaderPortal>
        <div className="header-scroll w-full flex items-center justify-center flex-nowrap gap-1.5 overflow-x-auto">
          {scoring && (
            <ScoreStrip
              compact
              players={players.map((p, i) => ({ ...p, penalty: penalties[i] || null }))}
              onSetPenalty={handleSetPenalty}
              onAdjustScore={handleAdjustScore}
              onAdjustStreak={handleAdjustStreak}
              onExpel={handleExpelPlayer}
              activePlayerIndex={selected != null ? selected : undefined}
            />
          )}

          <GameProgressBar
            compact
            answered={answeredCount}
            total={totalPlayable}
            round={currentRoundNumber}
            totalRounds={roundsPerParticipant}
          />

          <button
            type="button"
            onClick={toggleAutoOpenQuestion}
            className={`px-2 py-0.5 min-h-[26px] rounded-lg border text-[10px] font-display font-bold inline-flex items-center gap-1 cursor-pointer transition-all whitespace-nowrap shrink-0 ${
              autoOpenQuestion
                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300'
                : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
            }`}
            title="عند التفعيل، يفتح السؤال تلقائياً بمجرد توقف العجلة دون الحاجة للضغط على زر السؤال"
          >
            <Icon name="Zap" size={11} className={autoOpenQuestion ? 'text-emerald-400' : ''} />
            <span>{autoOpenQuestion ? 'تلقائي' : 'يدوي'}</span>
          </button>

          <button
            type="button"
            onClick={() => finish()}
            className="px-2 py-0.5 min-h-[26px] rounded-lg surface2 border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 text-[10px] font-display font-black inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            title="إنهاء الاختبار وعرض النتيجة الآن"
          >
            <Icon name="Trophy" size={11} />
            <span>إنهاء</span>
          </button>

          <GameResetButton compact onReset={() => setStage('setup')} label="إعادة ضبط" />
        </div>
      </GameplayHeaderPortal>

      <div className="flex-1 min-h-0 w-full flex flex-col items-center justify-center gap-2.5 py-1 relative">
        {/* Wheel Container centered in the screen with balanced 1:1 Aspect Ratio */}
        <div className="relative shrink-0 flex items-center justify-center aspect-square w-[min(45vh,76vw)] h-[min(45vh,76vw)] sm:w-[min(48vh,76vw)] sm:h-[min(48vh,76vw)]">
          {/* Top Mechanical Clapper Pointer */}
          <div
            className={`absolute -top-4 left-1/2 -translate-x-1/2 z-30 filter drop-shadow-[0_4px_8px_rgba(0,0,0,0.5)] transition-transform ${
              spinning ? 'animate-pulse' : ''
            }`}
          >
            <svg width="38" height="42" viewBox="0 0 38 42" fill="none">
              <path
                d="M19 40L4 12C2.5 8 5.2 3 9.5 3H28.5C32.8 3 35.5 8 34 12L19 40Z"
                fill="#F59E0B"
                stroke="#FFFFFF"
                strokeWidth="2.5"
                strokeLinejoin="round"
              />
              <path d="M19 33L10 11H28L19 33Z" fill="#FDE047" opacity="0.65" />
              <circle cx="19" cy="11" r="4" fill="#1E293B" stroke="#FEF08A" strokeWidth="1.5" />
            </svg>
          </div>

          {/* Golden Outer Bezel Rim */}
          <div className="w-full h-full rounded-full p-2.5 bg-gradient-to-b from-amber-200 via-amber-500 to-amber-700 tile-shadow relative flex items-center justify-center shadow-[0_12px_32px_rgba(0,0,0,0.45),inset_0_2px_6px_rgba(255,255,255,0.65)]">
            {/* Inner Rotating SVG Wheel */}
            <div
              ref={wheelRef}
              className="w-full h-full rounded-full overflow-hidden relative shadow-inner"
              style={{
                willChange: 'transform',
                transform: `rotate(${rotationRef.current}deg)`,
              }}
            >
              <svg
                viewBox="0 0 500 500"
                className="w-full h-full block"
                style={{ shapeRendering: 'geometricPrecision' }}
              >
                <defs>
                  <radialGradient id="wheelGlossOverlay" cx="50%" cy="42%" r="55%">
                    <stop offset="0%" stopColor="#ffffff" stopOpacity="0.18" />
                    <stop offset="55%" stopColor="#ffffff" stopOpacity="0" />
                    <stop offset="88%" stopColor="#000000" stopOpacity="0.14" />
                    <stop offset="100%" stopColor="#000000" stopOpacity="0.28" />
                  </radialGradient>
                </defs>

                {/* Slices */}
                {labels.map((_, i) => {
                  const a1 = i * seg;
                  const a2 = (i + 1) * seg;
                  const r = 248;
                  const rad1 = ((a1 - 90) * Math.PI) / 180;
                  const rad2 = ((a2 - 90) * Math.PI) / 180;
                  const x1 = 250 + r * Math.cos(rad1);
                  const y1 = 250 + r * Math.sin(rad1);
                  const x2 = 250 + r * Math.cos(rad2);
                  const y2 = 250 + r * Math.sin(rad2);
                  const largeArc = seg > 180 ? 1 : 0;
                  const pathData = `M 250 250 L ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2} Z`;
                  const isCurTaken = isTaken(i);
                  const color = SEG_COLORS[i % SEG_COLORS.length];

                  return (
                    <path
                      key={`slice-${i}`}
                      d={pathData}
                      fill={color}
                      fillOpacity={isCurTaken ? 0.35 : 1}
                      stroke="rgba(255,255,255,0.38)"
                      strokeWidth="2.2"
                    />
                  );
                })}

                {/* Studio Gloss & Edge Depth Overlay */}
                <circle cx="250" cy="250" r="248" fill="url(#wheelGlossOverlay)" pointerEvents="none" />
                <circle cx="250" cy="250" r="76" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="3" />

                {/* Outer Rim Studs / Pins */}
                {labels.map((_, i) => {
                  const pinAngle = (i * seg * Math.PI) / 180;
                  const pinR = 241;
                  const px = 250 + pinR * Math.sin(pinAngle);
                  const py = 250 - pinR * Math.cos(pinAngle);
                  return (
                    <circle
                      key={`pin-${i}`}
                      cx={px}
                      cy={py}
                      r="4.6"
                      fill="#FFFBEB"
                      stroke="#92400E"
                      strokeWidth="1.6"
                    />
                  );
                })}

                {/* Text Labels positioned near outer edge */}
                {labels.map((l, i) => {
                  const midAngle = i * seg + seg / 2;
                  const isCurTaken = isTaken(i);
                  const isRadial = n > 8;
                  const fontSize = n > 20 ? 16 : n > 14 ? 19 : n > 8 ? 23 : 28;
                  const textR = n > 12 ? 165 : 160;

                  return (
                    <g
                      key={`label-${i}`}
                      transform={`rotate(${midAngle} 250 250)`}
                      opacity={isCurTaken ? 0.5 : 1}
                    >
                      <text
                        x="250"
                        y={250 - textR}
                        textAnchor="middle"
                        dominantBaseline="central"
                        fill="#FFFFFF"
                        stroke="rgba(0,0,0,0.58)"
                        strokeWidth="3.5"
                        paintOrder="stroke"
                        className="font-display font-black select-none"
                        style={{
                          fontSize: `${fontSize}px`,
                          letterSpacing: '0.02em',
                        }}
                        transform={isRadial ? `rotate(-90 250 ${250 - textR})` : undefined}
                      >
                        {isCurTaken ? '✓ ' : ''}{l}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Center "أدر" Spin Button */}
            <button
              onClick={spin}
              disabled={spinning}
              className="absolute z-20 rounded-full text-white font-display font-black flex items-center justify-center border-4 border-white shadow-2xl active:scale-95 disabled:opacity-75 cursor-pointer transition-transform"
              style={{
                width: '26%',
                height: '26%',
                background: 'linear-gradient(135deg, rgb(var(--color-primary)), rgb(var(--color-secondary)))',
                fontSize: 'clamp(1rem, 2.8vw, 1.6rem)',
                boxShadow: '0 4px 20px rgba(0,0,0,0.5), inset 0 2px 4px rgba(255,255,255,0.4)',
              }}
            >
              {spinning ? (
                <Icon name="RotateCw" size={24} className="animate-spin" />
              ) : (
                'أدِر'
              )}
            </button>
          </div>
        </div>

        {/* Selected Result or Instructions (Clean Student Display in Center) */}
        <div className="shrink-0 mt-3 text-center min-h-[76px] flex flex-col items-center justify-center">
          {freezeMessage && !spinning && (
            <div className="mb-2 p-2.5 rounded-xl bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 text-xs sm:text-sm font-display font-bold animate-pop">
              {freezeMessage}
            </div>
          )}

          {streakNotice && !spinning && selected == null && (
            <div
              className={`mb-2 px-3.5 py-2 rounded-2xl border text-xs sm:text-sm font-display font-bold animate-pop ${
                streakNotice.type === 'gain'
                  ? 'bg-amber-500/15 border-amber-400/50 text-amber-300 shadow-lg'
                  : 'bg-rose-500/15 border-rose-400/40 text-rose-300'
              }`}
            >
              {streakNotice.text}
            </div>
          )}

          {selected != null && !spinning ? (
            <div className="animate-spinresult flex flex-col items-center gap-2">
              <div className="flex items-center gap-2.5 flex-wrap justify-center">
                <span className="text-xs md:text-sm font-display text-[rgb(var(--c-muted))]">الدور الآن على:</span>
                <TeamPenaltyPopover
                  teamName={labels[selected]}
                  penalty={penalties[selected]}
                  currentScore={scoring ? scores[selected] || 0 : undefined}
                  currentStreak={scoring ? streaks[selected] || 0 : undefined}
                  onSetPenalty={(pen) => handleSetPenalty(selected, pen)}
                  onAdjustScore={scoring ? (delta) => handleAdjustScore(selected, delta) : undefined}
                  onAdjustStreak={scoring ? (delta) => handleAdjustStreak(selected, delta) : undefined}
                  onExpel={() => handleExpelPlayer(selected)}
                >
                  <h2
                    dir="auto"
                    className="active-turn-team active-turn-name font-display text-xl md:text-3xl font-extrabold text-white px-5 py-1.5 rounded-2xl shadow-lg cursor-pointer hover:opacity-95 transition-opacity"
                    style={{
                      backgroundColor: SEG_COLORS[selected % SEG_COLORS.length],
                      ['--turn-color' as any]: SEG_COLORS[selected % SEG_COLORS.length],
                    }}
                  >
                    {labels[selected]}
                  </h2>
                </TeamPenaltyPopover>
              </div>

              {/* Center Action Buttons right below the wheel so teacher never needs to reach for a side button */}
              <div className="flex items-center justify-center gap-2.5 flex-wrap mt-0.5">
                <button
                  type="button"
                  onClick={triggerRegularQuestion}
                  className="px-6 py-2 rounded-2xl text-white font-display font-black text-sm md:text-base shadow-xl flex items-center gap-2 cursor-pointer active:scale-95 transition-all border border-white/25"
                  style={{
                    background: `linear-gradient(135deg, ${SEG_COLORS[selected % SEG_COLORS.length]}, #2563EB)`,
                  }}
                >
                  <Icon name="HelpCircle" size={18} />
                  <span>{autoLaunching ? 'جاري فتح السؤال تلقائياً...' : 'ابدأ السؤال الآن ▶'}</span>
                </button>

                {!usedJokers[selected] && (
                  <button
                    type="button"
                    onClick={() => triggerJokerQuestion(selected)}
                    className="px-4 py-2 rounded-2xl bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:brightness-110 text-slate-950 font-display font-black text-xs md:text-sm shadow-lg flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all border border-amber-200"
                    title="تفعيل بطاقة الجوكر (+50 للصواب / -50 للخطأ)"
                  >
                    <span>🃏</span>
                    <span>تفعيل الجوكر (+50 / -50)</span>
                  </button>
                )}

                {autoLaunching && (
                  <button
                    type="button"
                    onClick={() => {
                      if (autoOpenTimerRef.current) {
                        clearTimeout(autoOpenTimerRef.current);
                        autoOpenTimerRef.current = null;
                      }
                      setAutoLaunching(false);
                    }}
                    className="px-3 py-2 rounded-2xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] font-display font-bold text-xs cursor-pointer transition-all"
                  >
                    إيقاف مؤقت ⏸
                  </button>
                )}
              </div>

              {scoring && (streaks[selected] || 0) >= 1 && (
                <div className="px-3 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 text-xs font-display font-black flex items-center gap-1.5 shadow-sm">
                  <span>🔥 سلسلة توالي ({Math.min(4, streaks[selected] || 0)})</span>
                  <span className="opacity-50">•</span>
                  <span>الإجابة الصحيحة تمنح +{10 + Math.min(4, streaks[selected] || 0) * 5} نقطة (+{Math.min(4, streaks[selected] || 0) * 5} توالي)</span>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center">
              <p className="text-sm md:text-base text-[rgb(var(--c-text))] font-display font-bold">
                {spinning
                  ? 'العجلة تدور لاختيار المتسابق...'
                  : autoOpenQuestion
                  ? 'اضغط "أدِر" (من المنتصف أو الجانب الأيمن أو الأيسر) وسيفتح السؤال تلقائياً ⚡'
                  : 'اضغط "أدِر" من المنتصف أو الجانب الأيمن أو الأيسر لاختيار الدور'}
              </p>
              {fair && n > 0 && (
                <p className="text-xs font-display text-[rgb(var(--c-muted))] mt-1 bg-[rgb(var(--c-surface2))] px-3 py-1 rounded-full border border-[rgb(var(--c-border))]">
                  {roundDone ? '✨ اكتملت الجولة — تبدأ جولة جديدة عند الدوران' : `🎯 أخذ دوره: ${taken.length} من ${n}`}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Dual-Side Smartboard Controls (Spin, Start Question, Joker on BOTH Right & Left Edges) */}
      <DualSideGameDock
        onSpin={spin}
        spinLabel="أدِر"
        spinning={spinning}
        teamName={selected != null && !spinning ? labels[selected] : undefined}
        teamColor={selected != null && !spinning ? SEG_COLORS[selected % SEG_COLORS.length] : undefined}
        onStartQuestion={selected != null && !spinning ? triggerRegularQuestion : undefined}
        startLabel="السؤال"
        showJoker={selected != null && !spinning && !usedJokers[selected]}
        onJoker={selected != null && !spinning ? () => triggerJokerQuestion(selected) : undefined}
      />
    </div>
  );
}
