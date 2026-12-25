import { useState, useEffect, lazy, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuizSession, useAudio } from '../store';
import { MEDIA } from '../appData';
import { Btn, Icon } from '../components/ui';
import QuestionStage from '../components/QuestionStage';
import Confetti from '../components/Confetti';
import { saveSession, updateQuiz } from '../quizApi';
import { saveActiveSession, clearActiveSession } from '../lib/sessionRecovery';
import { WhatsAppShareButton } from '../components/WhatsAppShareButton';

const CertificateModal = lazy(() =>
  import('../components/ClassroomRewardTools').then(m => ({ default: m.CertificateModal }))
);
import { TeamPenaltyPopover, TeamPenalty } from '../components/TeamPenaltyPopover';
import { GameSetupTimerSection } from '../components/QuestionTimerControls';
import { partitionQuestionsForGame, drawJokerForTeam, swapQuestionInList } from '../lib/jokerEngine';
import DualSideGameDock from '../components/DualSideGameDock';
import GameResetButton from '../components/GameResetButton';
import { Arena3DTug } from '../components/Arena3DTug';
import { TeamCategorySelector } from '../components/GameTeamSetup';
import { generatePresetNames, getStandardNamingOptions, isIndividualCategory } from '../lib/teamPresets';
import GameProgressBar from '../components/GameProgressBar';
import { GameplayHeaderPortal } from '../components/GameplayHeaderPortal';

type NamingCategory = 'boys_groups' | 'girls_groups' | 'boys_ind' | 'girls_ind';

interface Team {
  name: string;
  color: string;
  icon: string;
  side: 'right' | 'left';
}

export default function Tug() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const { playSfx, startMusic, stopMusic } = useAudio();

  // Setup State
  const [namingCategory, setNamingCategory] = useState<NamingCategory>('boys_groups');
  const [team1Name, setTeam1Name] = useState<string>('النسور');
  const [team2Name, setTeam2Name] = useState<string>('الصقور');
  const [targetPulls, setTargetPulls] = useState<number>(4); // Pulls needed to win
  const [gameStarted, setGameStarted] = useState<boolean>(false);

  // Active Game State
  // Position ranges from -targetPulls (Team 2 left wins) to +targetPulls (Team 1 right wins). 0 is center.
  const [ropePosition, setRopePosition] = useState<number>(0);
  const [currentTurn, setCurrentTurn] = useState<'right' | 'left'>('right');
  const [penalties, setPenalties] = useState<{ right: TeamPenalty; left: TeamPenalty }>({ right: null, left: null });
  const [streaks, setStreaks] = useState<{ right: number; left: number }>({ right: 0, left: 0 });
  const [usedJokers, setUsedJokers] = useState<{ right: boolean; left: boolean }>({ right: false, left: false });
  const [isJokerQuestion, setIsJokerQuestion] = useState<boolean>(false);
  const [jokerVault, setJokerVault] = useState<any[]>([]);
  const [usedVaultIndices, setUsedVaultIndices] = useState<number[]>([]);
  const [activeQuestion, setActiveQuestion] = useState<any>(null);
  const [gameQuestions, setGameQuestions] = useState<any[]>(() => activeQuiz?.questions || []);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState<number>(0);
  const [showQuestion, setShowQuestion] = useState<boolean>(false);
  const [winner, setWinner] = useState<Team | null>(null);
  const [isTieResult, setIsTieResult] = useState<boolean>(false);
  const [tieBreakerMode, setTieBreakerMode] = useState<boolean>(false);
  const [tieBreakerQuestion, setTieBreakerQuestion] = useState<any>(null);
  const [tieBreakerRevealed, setTieBreakerRevealed] = useState<boolean>(false);
  const [confettiBurst, setConfettiBurst] = useState<number>(0);
  const [showCert, setShowCert] = useState<boolean>(false);
  const [lastActionText, setLastActionText] = useState<string>('');

  const questions = gameQuestions.length > 0 ? gameQuestions : (activeQuiz?.questions || []);

  const triggerJoker = () => {
    if (usedJokers[currentTurn]) return;
    setUsedJokers(prev => ({ ...prev, [currentTurn]: true }));
    const drawn = drawJokerForTeam(jokerVault, usedVaultIndices, questions.slice(0, currentQuestionIdx + 1));
    if (drawn) {
      setUsedVaultIndices(prev => [...prev, drawn.vaultIndex]);
      setActiveQuestion(drawn.question);
    } else {
      const swapped = swapQuestionInList(questions, currentQuestionIdx, activeQuiz?.questions);
      setGameQuestions(swapped.updatedList);
      setActiveQuestion(swapped.nextQuestion);
    }
    setIsJokerQuestion(true);
    setShowQuestion(true);
  };

  const triggerRegularQuestion = () => {
    setActiveQuestion(questions[currentQuestionIdx % questions.length]);
    setIsJokerQuestion(false);
    setShowQuestion(true);
  };

  useEffect(() => {
    if (!activeQuiz) nav('/', { replace: true });
  }, [activeQuiz, nav]);

  // Restore if arriving from Resume button
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumed && resumed.gameType === 'tug' && resumed.customData) {
      const d = resumed.customData;
      if (d.team1Name) setTeam1Name(d.team1Name);
      if (d.team2Name) setTeam2Name(d.team2Name);
      if (typeof d.ropePosition === 'number') setRopePosition(d.ropePosition);
      if (d.currentTurn) setCurrentTurn(d.currentTurn);
      if (typeof d.targetPulls === 'number') setTargetPulls(d.targetPulls);
      if (typeof resumed.currentQuestionIndex === 'number') setCurrentQuestionIdx(resumed.currentQuestionIndex);
      setGameStarted(true);
      startMusic();
    }
  }, [loc.state, startMusic]);

  useEffect(() => {
    return () => {
      stopMusic();
    };
  }, [stopMusic]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (showCert) {
        e.preventDefault();
        setShowCert(false);
      } else if (tieBreakerMode) {
        e.preventDefault();
        setTieBreakerMode(false);
        setTieBreakerRevealed(false);
      } else if (showQuestion) {
        e.preventDefault();
        setShowQuestion(false);
        setActiveQuestion(null);
        setIsJokerQuestion(false);
      } else if (winner || isTieResult) {
        e.preventDefault();
        setWinner(null);
        setIsTieResult(false);
      } else if (gameStarted) {
        e.preventDefault();
        setGameStarted(false);
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [showCert, tieBreakerMode, showQuestion, winner, isTieResult, gameStarted]);

  const handleShuffleNames = () => {
    const [n1, n2] = generatePresetNames(namingCategory, 2, {
      shuffle: true,
      avoidSameAs: [team1Name, team2Name],
    });
    setTeam1Name(n1);
    setTeam2Name(n2);
  };

  useEffect(() => {
    const [n1, n2] = generatePresetNames(namingCategory, 2);
    setTeam1Name(n1);
    setTeam2Name(n2);
  }, [namingCategory]);

  if (!activeQuiz) return null;

  const isIndividual = isIndividualCategory(namingCategory);

  const teamRight: Team = {
    name: team1Name.trim() || 'الفريق الأيمن',
    color: '#1589FF',
    icon: isIndividual ? 'User' : 'Shield',
    side: 'right',
  };

  const teamLeft: Team = {
    name: team2Name.trim() || 'الفريق الأيسر',
    color: '#FF5E6D',
    icon: isIndividual ? 'User' : 'Flame',
    side: 'left',
  };

  const activeTeam = currentTurn === 'right' ? teamRight : teamLeft;

  const startGame = () => {
    const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], 2);
    setGameQuestions(partitioned.regularQuestions);
    setJokerVault(partitioned.jokerVault);
    setUsedVaultIndices([]);
    setPenalties({ right: null, left: null });
    setStreaks({ right: 0, left: 0 });
    setUsedJokers({ right: false, left: false });
    setIsJokerQuestion(false);
    setActiveQuestion(null);
    setRopePosition(0);
    setCurrentTurn('right');
    setCurrentQuestionIdx(0);
    setWinner(null);
    setIsTieResult(false);
    setTieBreakerMode(false);
    setTieBreakerQuestion(null);
    setTieBreakerRevealed(false);
    setLastActionText('');
    setGameStarted(true);
    startMusic();
  };

  const resetGame = () => {
    setGameStarted(false);
    setWinner(null);
    setIsTieResult(false);
    setTieBreakerMode(false);
    setTieBreakerQuestion(null);
    setTieBreakerRevealed(false);
    setShowQuestion(false);
    stopMusic();
  };

  const triggerVictory = (winningTeam: Team, finalPos: number) => {
    clearActiveSession();
    setShowQuestion(false);
    setTieBreakerMode(false);
    setTieBreakerRevealed(false);
    setIsTieResult(false);
    setWinner(winningTeam);
    playSfx(MEDIA.applause);
    setConfettiBurst(b => b + 1);
    saveSession({
      quizName: activeQuiz.name,
      mode: 'tug',
      players: [
        { name: teamRight.name, score: Math.max(0, (targetPulls + finalPos) * 10) },
        { name: teamLeft.name, score: Math.max(0, (targetPulls - finalPos) * 10) },
      ],
    }).catch(() => {});
  };

  const triggerTie = (finalPos: number) => {
    clearActiveSession();
    setShowQuestion(false);
    setTieBreakerMode(false);
    setTieBreakerRevealed(false);
    setWinner(null);
    setIsTieResult(true);
    playSfx(MEDIA.applause);
    setConfettiBurst(b => b + 1);
    saveSession({
      quizName: activeQuiz.name,
      mode: 'tug',
      players: [
        { name: teamRight.name, score: Math.max(0, (targetPulls + finalPos) * 10) },
        { name: teamLeft.name, score: Math.max(0, (targetPulls - finalPos) * 10) },
      ],
    }).catch(() => {});
  };

  const openTieBreaker = () => {
    const unusedFromVault = jokerVault.filter((_, i) => !usedVaultIndices.includes(i));
    const pool = unusedFromVault.length > 0 ? unusedFromVault : (activeQuiz.questions || questions);
    if (!pool.length) return;
    const picked = pool[Math.floor(Math.random() * pool.length)];
    if (unusedFromVault.length > 0) {
      const vaultIdx = jokerVault.indexOf(picked);
      if (vaultIdx >= 0) setUsedVaultIndices(prev => [...prev, vaultIdx]);
    }
    setTieBreakerQuestion(picked);
    setTieBreakerRevealed(false);
    setTieBreakerMode(true);
  };

  const adjustRopeManually = (side: 'right' | 'left', delta: number) => {
    const step = delta > 0 ? 1 : -1;
    const nextPos = Math.max(-targetPulls, Math.min(targetPulls, ropePosition + (side === 'right' ? step : -step)));
    setRopePosition(nextPos);
    if (nextPos >= targetPulls) {
      triggerVictory(teamRight, nextPos);
    } else if (nextPos <= -targetPulls) {
      triggerVictory(teamLeft, nextPos);
    }
  };

  const finishTugEarly = () => {
    if (ropePosition === 0) {
      triggerTie(0);
      return;
    }
    const finalWinner = ropePosition > 0 ? teamRight : teamLeft;
    triggerVictory(finalWinner, ropePosition);
  };

  const handleSetPenalty = (side: 'right' | 'left', pen: TeamPenalty) => {
    if (pen === 'freeze' && side === currentTurn) {
      const otherSide = currentTurn === 'right' ? 'left' : 'right';
      const frozenName = currentTurn === 'right' ? teamRight.name : teamLeft.name;
      const otherName = otherSide === 'right' ? teamRight.name : teamLeft.name;
      const wasQuestionOpen = showQuestion;
      setPenalties(prev => ({ ...prev, [side]: null }));
      setShowQuestion(false);
      setIsJokerQuestion(false);
      if (wasQuestionOpen && questions.length > 0) {
        setCurrentQuestionIdx(idx => (idx + 1) % questions.length);
      }
      setCurrentTurn(otherSide);
      setLastActionText(`❄️ تم إلغاء دور ${frozenName} فوراً! ينتقل الدور إلى ${otherName} بسؤال جديد.`);
      return;
    }
    setPenalties(prev => ({ ...prev, [side]: pen }));
  };

  const handleExpelTeam = (side: 'right' | 'left') => {
    const expelledName = side === 'right' ? teamRight.name : teamLeft.name;
    const winnerTeam = side === 'right' ? teamLeft : teamRight;
    setShowQuestion(false);
    setActiveQuestion(null);
    setIsJokerQuestion(false);
    setLastActionText(`🚫 تم طرد وإزالة فريق «${expelledName}» بسبب المشاغبة — فوز فوري لفريق «${winnerTeam.name}»!`);
    triggerVictory(winnerTeam, side === 'right' ? -targetPulls : targetPulls);
  };

  const handleAnswer = (res: 'correct' | 'wrong' | 'skip', isJoker?: boolean) => {
    setShowQuestion(false);
    setActiveQuestion(null);

    const activeIsJoker = Boolean(isJoker || isJokerQuestion);
    setIsJokerQuestion(false);

    if (res === 'skip') {
      const nextTurn = currentTurn === 'right' ? 'left' : 'right';
      const nextQ = activeIsJoker ? currentQuestionIdx : (currentQuestionIdx + 1) % (questions.length || 1);
      setCurrentQuestionIdx(nextQ);
      setCurrentTurn(nextTurn);
      setLastActionText(`⏭️ تم تخطي دور ${currentTurn === 'right' ? teamRight.name : teamLeft.name} بدون عقوبة! ينتقل الدور إلى ${nextTurn === 'right' ? teamRight.name : teamLeft.name} بسؤال جديد.`);
      return;
    }

    const isHalf = penalties[currentTurn] === 'half_points';
    const pullAmount = activeIsJoker ? (isHalf ? 1.5 : 3) : (isHalf ? 0.5 : 1);
    const recoilAmount = activeIsJoker ? 2 : 0;

    let newPos = ropePosition;
    if (res === 'correct') {
      setStreaks(prev => ({ ...prev, [currentTurn]: Math.min(4, prev[currentTurn] + 1) }));
      if (currentTurn === 'right') {
        newPos = Math.min(targetPulls, ropePosition + pullAmount);
        setLastActionText(
          activeIsJoker
            ? `🎯 سحب جوكر جبار! ${teamRight.name} سحب الحبل ${pullAmount} خطوات باتجاهه! 🚀`
            : `🎯 إجابة صحيحة! ${teamRight.name} سحب الحبل ${isHalf ? 'نصف خطوة (عقوبة 📉)' : 'خطوة'} باتجاهه!`
        );
      } else {
        newPos = Math.max(-targetPulls, ropePosition - pullAmount);
        setLastActionText(
          activeIsJoker
            ? `🎯 سحب جوكر جبار! ${teamLeft.name} سحب الحبل ${pullAmount} خطوات باتجاهه! 🚀`
            : `🎯 إجابة صحيحة! ${teamLeft.name} سحب الحبل ${isHalf ? 'نصف خطوة (عقوبة 📉)' : 'خطوة'} باتجاهه!`
        );
      }
    } else {
      setStreaks(prev => ({ ...prev, [currentTurn]: 0 }));
      if (activeIsJoker) {
        if (currentTurn === 'right') {
          newPos = Math.max(-targetPulls, ropePosition - recoilAmount);
          setLastActionText(`💥 خطأ بسؤال الجوكر! ارتد الحبل خطوتين لصالح ${teamLeft.name}!`);
        } else {
          newPos = Math.min(targetPulls, ropePosition + recoilAmount);
          setLastActionText(`💥 خطأ بسؤال الجوكر! ارتد الحبل خطوتين لصالح ${teamRight.name}!`);
        }
      } else {
        setLastActionText(`❌ إجابة غير صحيحة! بقي الحبل في مكانه.`);
      }
    }

    if (isHalf) {
      setPenalties(prev => ({ ...prev, [currentTurn]: null }));
    }

    setRopePosition(newPos);

    // Check Victory
    if (newPos >= targetPulls) {
      triggerVictory(teamRight, newPos);
      return;
    } else if (newPos <= -targetPulls) {
      triggerVictory(teamLeft, newPos);
      return;
    }

    // Switch Turn & advance question (keep sequence intact on joker turn)
    const nextTurn = currentTurn === 'right' ? 'left' : 'right';
    const nextQ = activeIsJoker ? currentQuestionIdx : currentQuestionIdx + 1;
    if (!activeIsJoker && nextQ >= questions.length) {
      if (newPos === 0) {
        triggerTie(0);
      } else {
        const finalWinner = newPos > 0 ? teamRight : teamLeft;
        triggerVictory(finalWinner, newPos);
      }
      return;
    }

    // If next team is frozen, clear freeze and skip
    if (penalties[nextTurn] === 'freeze') {
      setPenalties(prev => ({ ...prev, [nextTurn]: null }));
      setLastActionText(`❄️ تم تخطي دور ${nextTurn === 'right' ? teamRight.name : teamLeft.name} بسبب عقوبة التجميد! يستمر الدور لـ ${currentTurn === 'right' ? teamRight.name : teamLeft.name}`);
      setCurrentQuestionIdx(nextQ);
      // stays currentTurn
      return;
    }

    setCurrentQuestionIdx(nextQ);
    setCurrentTurn(nextTurn);

    saveActiveSession({
      gameType: 'tug',
      gameTitle: 'شدّ الحبل',
      route: '/tug',
      quiz: activeQuiz,
      currentQuestionIndex: nextQ,
      totalQuestions: questions.length,
      players: [
        { name: teamRight.name, score: Math.max(0, targetPulls + newPos) * 10, color: teamRight.color },
        { name: teamLeft.name, score: Math.max(0, targetPulls - newPos) * 10, color: teamLeft.color },
      ],
      customData: {
        team1Name,
        team2Name,
        ropePosition: newPos,
        currentTurn: nextTurn,
        targetPulls,
      },
    });
  };

  // 1. SETUP VIEW
  if (!gameStarted) {
    return (
      <div className="min-h-full p-4 md:p-6 flex flex-col items-center justify-center">
        <div className="w-full max-w-4xl flex items-center justify-between gap-4 mb-4 flex-wrap">
          <div className="flex items-center gap-3.5">
            <div className="inline-flex items-center justify-center w-13 h-13 rounded-2xl bg-gradient-to-tr from-amber-500 to-red-500 text-white font-bold shadow-lg shadow-red-500/20 shrink-0">
              <Icon name="Activity" size={28} />
            </div>
            <div className="text-right">
              <h1 className="font-display text-2xl md:text-4xl text-[rgb(var(--c-text))] leading-tight">
                شدّ الحبل
              </h1>
              <p className="text-xs md:text-sm text-[rgb(var(--c-muted))] font-medium">
                {activeQuiz.name} · <span className="tabular-nums font-bold">{activeQuiz.questions?.length || 0}</span> سؤال تنافسي
              </p>
            </div>
          </div>
          <Btn variant="outline" size="md" onClick={() => nav('/games', { replace: true })}>
            <Icon name="ArrowRight" size={16} /> رجوع للألعاب
          </Btn>
        </div>

        <div className="w-full max-w-4xl surface rounded-3xl border-2 border-[rgb(var(--c-border))] p-5 md:p-6 shadow-md space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* Column 1: Teams & Target Pulls */}
            <div className="space-y-4">
              <TeamCategorySelector
                value={namingCategory}
                options={getStandardNamingOptions('groups')}
                onChange={id => setNamingCategory(id as NamingCategory)}
                onShuffleNames={handleShuffleNames}
                previewNames={[team1Name, team2Name]}
                accent="blue"
              />

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-bold text-[rgb(var(--c-muted))]">
                    عدد السحبات لحسم الفوز:
                  </label>
                  <span className="font-display text-xl font-black text-amber-500 tabular-nums">
                    {targetPulls} سحبات 🏆
                  </span>
                </div>
                <div className="flex items-center gap-3 surface2 p-2.5 rounded-2xl border border-[rgb(var(--c-border))]">
                  <button
                    type="button"
                    onClick={() => setTargetPulls(v => Math.max(2, v - 1))}
                    className="w-10 h-10 rounded-xl bg-[rgb(var(--c-surface))] flex items-center justify-center font-bold hover:bg-amber-500 hover:text-slate-950 cursor-pointer transition-colors"
                  >
                    <Icon name="Minus" size={18} />
                  </button>
                  <input
                    type="range"
                    min={2}
                    max={6}
                    value={targetPulls}
                    onChange={e => setTargetPulls(Number(e.target.value))}
                    className="flex-1 accent-amber-500 cursor-pointer h-2.5"
                  />
                  <button
                    type="button"
                    onClick={() => setTargetPulls(v => Math.min(6, v + 1))}
                    className="w-10 h-10 rounded-xl bg-[rgb(var(--c-surface))] flex items-center justify-center font-bold hover:bg-amber-500 hover:text-slate-950 cursor-pointer transition-colors"
                  >
                    <Icon name="Plus" size={18} />
                  </button>
                </div>
              </div>
            </div>

            {/* Column 2: Timer & Matchup Preview */}
            <div className="space-y-4">
              <GameSetupTimerSection />

              <div className="p-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] flex items-center justify-between gap-3">
                <div className="flex-1 text-center p-2.5 rounded-xl bg-blue-500/10 border border-blue-500/30">
                  <div className="text-[11px] font-bold text-blue-400">الجهة اليمنى</div>
                  <div className="font-display font-black text-base text-[rgb(var(--c-text))] truncate">{team1Name}</div>
                </div>
                <span className="font-display font-black text-sm text-[rgb(var(--c-muted))] shrink-0">ضد</span>
                <div className="flex-1 text-center p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30">
                  <div className="text-[11px] font-bold text-rose-400">الجهة اليسرى</div>
                  <div className="font-display font-black text-base text-[rgb(var(--c-text))] truncate">{team2Name}</div>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-[rgb(var(--c-border))] flex items-center gap-3">
            <Btn size="lg" onClick={startGame} className="flex-1 justify-center text-lg font-display font-bold gap-2 py-3.5 bg-gradient-to-r from-red-500 via-amber-500 to-blue-600 text-white border-b-[3px] border-red-900">
              <Icon name="Play" size={22} /> بدء شدّ الحبل 🤼
            </Btn>
          </div>
        </div>
      </div>
    );
  }

  // 2. ACTIVE QUESTION VIEW
  if (showQuestion && (activeQuestion || questions[currentQuestionIdx])) {
    const currentQ = activeQuestion || questions[currentQuestionIdx];
    return (
      <QuestionStage
        key={`tug-stage-${currentQuestionIdx}-${currentTurn}-${isJokerQuestion ? 'jk' : 'reg'}-${currentQ?.id || currentQ?.question || ''}`}
        question={currentQ}
        badge={`سؤال: ${activeTeam.name} 🎯 (${activeTeam.side === 'right' ? 'الجهة اليمنى' : 'الجهة اليسرى'})`}
        finishLabel="تأكيد والعودة للحبل"
        timer={45}
        teams={[
          {
            id: 'right',
            name: teamRight.name,
            score: Math.max(0, ropePosition),
            color: teamRight.color,
            penalty: penalties.right,
            usedJoker: usedJokers.right,
            streak: streaks.right,
          },
          {
            id: 'left',
            name: teamLeft.name,
            score: Math.max(0, -ropePosition),
            color: teamLeft.color,
            penalty: penalties.left,
            usedJoker: usedJokers.left,
            streak: streaks.left,
          },
        ]}
        isJoker={isJokerQuestion}
        onSetPenalty={(side, pen) => {
          const s = String(side) === '0' || side === 'right' ? 'right' : 'left';
          handleSetPenalty(s, pen);
        }}
        onAdjustScore={(side, delta) => {
          const s = String(side) === '0' || side === 'right' || side === teamRight.name ? 'right' : 'left';
          adjustRopeManually(s, delta);
        }}
        onAdjustStreak={(side, delta) => {
          const s = String(side) === '0' || side === 'right' || side === teamRight.name ? 'right' : 'left';
          setStreaks(prev => ({
            ...prev,
            [s]: delta < -50 ? 0 : Math.min(4, Math.max(0, prev[s] + delta)),
          }));
        }}
        onExpelTeam={(side) => {
          const s = String(side) === '0' || side === 'right' || side === teamRight.name ? 'right' : 'left';
          handleExpelTeam(s);
        }}
        activeTeamIndex={currentTurn === 'right' ? 0 : 1}
        onSwapQuestion={() => {
          if (isJokerQuestion) {
            const drawn = drawJokerForTeam(jokerVault, usedVaultIndices, questions.slice(0, currentQuestionIdx + 1));
            if (drawn) {
              setUsedVaultIndices(prev => [...prev, drawn.vaultIndex]);
              setActiveQuestion(drawn.question);
              return;
            }
          }
          const swapped = swapQuestionInList(questions, currentQuestionIdx, activeQuiz.questions);
          setGameQuestions(swapped.updatedList);
          setCurrentQuestionIdx(swapped.newIndex);
          setActiveQuestion(swapped.nextQuestion);
        }}
        onDeleteQuestion={() => {
          const curr = activeQuestion || questions[currentQuestionIdx];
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
            setShowQuestion(false);
            setActiveQuestion(null);
            finishTugEarly();
            return;
          }
          const safeIdx = currentQuestionIdx % pool.length;
          setCurrentQuestionIdx(safeIdx);
          setActiveQuestion(pool[safeIdx]);
        }}
        onEndQuiz={() => {
          setShowQuestion(false);
          finishTugEarly();
        }}
        onFinish={(res, isJk) => handleAnswer(res, isJk)}
      />
    );
  }

  // 2.5 SHARED SINGLE TIE-BREAKER QUESTION (Equal opportunity for both teams)
  if (tieBreakerMode && tieBreakerQuestion) {
    const choices: string[] = Array.isArray(tieBreakerQuestion.choices) ? tieBreakerQuestion.choices : [];
    const ansText = String(tieBreakerQuestion.answer || '');
    const tieHeaderBanner = (
      <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400 text-amber-300 font-display font-black text-[11px] sm:text-xs">
        <Icon name="Zap" size={12} />
        <span>سؤال كسر التعادل الواحد للفريقين</span>
      </div>
    );
    return (
      <div className="h-full flex flex-col items-center justify-center p-2.5 sm:p-4 max-w-4xl mx-auto w-full gap-2 overflow-y-auto">
        <GameplayHeaderPortal fallback={tieHeaderBanner}>{tieHeaderBanner}</GameplayHeaderPortal>

        <div className="w-full surface rounded-3xl border-2 border-amber-400/60 p-4 sm:p-5 shadow-xl text-center space-y-3 my-auto">
          <h2 dir="auto" className="font-display font-black text-xl md:text-2xl text-[rgb(var(--c-text))] leading-snug">
            {tieBreakerQuestion.question}
          </h2>

          {choices.length >= 2 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-right">
              {choices.map((c, idx) => (
                <div
                  key={idx}
                  className="p-2.5 sm:p-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] font-display font-bold text-sm sm:text-base text-[rgb(var(--c-text))]"
                >
                  {['أ', 'ب', 'ج', 'د'][idx] || idx + 1}) {c}
                </div>
              ))}
            </div>
          )}

          {!tieBreakerRevealed ? (
            <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
              <Btn variant="accent" size="md" onClick={() => setTieBreakerRevealed(true)}>
                <Icon name="Eye" size={18} /> إظهار الإجابة
              </Btn>
              <Btn variant="outline" size="sm" onClick={openTieBreaker}>
                <Icon name="RefreshCw" size={15} /> سؤال آخر
              </Btn>
              <Btn variant="ghost" size="sm" onClick={() => setTieBreakerMode(false)}>
                إبقاء التعادل
              </Btn>
            </div>
          ) : (
            <div className="space-y-2.5">
              {ansText && (
                <div className="p-2.5 sm:p-3 rounded-2xl bg-emerald-500/15 border-2 border-emerald-500/40 font-display font-black text-base sm:text-lg text-emerald-400">
                  الإجابة الصحيحة: {ansText}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => triggerVictory(teamRight, 1)}
                  className="py-2.5 sm:py-3 px-4 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-display font-black text-base sm:text-lg cursor-pointer shadow-lg border-b-4 border-blue-900"
                >
                  حسم الفوز لـ {teamRight.name}
                </button>
                <button
                  type="button"
                  onClick={() => triggerVictory(teamLeft, -1)}
                  className="py-2.5 sm:py-3 px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white font-display font-black text-base sm:text-lg cursor-pointer shadow-lg border-b-4 border-rose-900"
                >
                  حسم الفوز لـ {teamLeft.name}
                </button>
              </div>
              <div className="flex items-center justify-center gap-2.5">
                <Btn variant="outline" size="sm" onClick={openTieBreaker}>
                  <Icon name="RefreshCw" size={15} /> سؤال كسر تعادل آخر
                </Btn>
                <Btn variant="ghost" size="sm" onClick={() => setTieBreakerMode(false)}>
                  إبقاء التعادل
                </Btn>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 3. VICTORY OR TRUE TIE VIEW
  if (winner || isTieResult) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center p-4 md:p-8 overflow-y-auto max-w-4xl mx-auto w-full">
        <Confetti trigger={confettiBurst} />

        <div
          className="w-28 h-28 rounded-full flex items-center justify-center mb-4 text-white shadow-2xl animate-pop border-4 border-amber-300"
          style={{ background: winner ? winner.color : 'linear-gradient(135deg, #1589FF, #FF5E6D)' }}
        >
          <Icon name={winner ? 'Trophy' : 'Swords'} size={winner ? 64 : 56} />
        </div>

        <div className="inline-block px-4 py-1 rounded-full bg-amber-500/20 text-amber-400 font-bold text-sm mb-2 border border-amber-400/40">
          {winner ? 'حسم شدّ الحبل بنجاح' : 'نهاية متكافئة بدون انحياز'}
        </div>

        <h1 className="font-display text-4xl md:text-6xl font-black mb-3 text-[rgb(var(--c-text))]">
          {winner ? `مبروك الفوز لـ ${winner.name}!` : 'تعادل بطولي بين الفريقين!'}
        </h1>

        <p className="text-[rgb(var(--c-muted))] text-base mb-6 max-w-md">
          {winner
            ? `استطاع ${winner.name} سحب الحبل والتفوّق في الجولة!`
            : `تساوى ${teamRight.name} و${teamLeft.name} عند منتصف الحبل تماماً — يمكن إبقاء التعادل أو لعب سؤال كسر تعادل واحد للاثنين.`}
        </p>

        {/* Share, Tie-Breaker & Certificate Buttons */}
        <div className="mb-6 flex items-center gap-3 justify-center flex-wrap">
          {isTieResult && (
            <button
              type="button"
              onClick={openTieBreaker}
              className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 font-display text-sm font-black shadow-lg cursor-pointer active:scale-95 transition-all"
            >
              <Icon name="Zap" size={18} />
              <span>سؤال كسر التعادل</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCert(true)}
            className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-amber-600 text-slate-950 font-display text-sm font-black shadow-lg shadow-amber-500/30 cursor-pointer active:scale-95 transition-all"
          >
            <Icon name="Award" size={18} />
            <span>{winner ? 'شهادة تقدير الفريق الفائز' : 'شهادة تقدير الفريقين'}</span>
          </button>
          <WhatsAppShareButton
            quizTitle={activeQuiz.name || 'شد الحبل التنافسي'}
            questions={questions}
          />
        </div>

        <div className="flex gap-3 flex-wrap justify-center">
          <Btn variant="ghost" size="lg" onClick={startGame}>
            <Icon name="RotateCcw" size={20} /> جولة جديدة
          </Btn>
          <Btn variant="outline" size="lg" onClick={resetGame}>
            <Icon name="Settings" size={20} /> تغيير الفرق
          </Btn>
          <Btn size="lg" onClick={() => nav('/games', { replace: true })}>
            <Icon name="Grid3x3" size={20} /> الألعاب
          </Btn>
        </div>

        {showCert && (
          <Suspense fallback={null}>
            <CertificateModal
              isOpen={true}
              onClose={() => setShowCert(false)}
              winnerName={winner ? winner.name : `${teamRight.name} و ${teamLeft.name}`}
              quizTitle={activeQuiz.name || 'شد الحبل التنافسي'}
              isTeam={true}
            />
          </Suspense>
        )}
      </div>
    );
  }

  // 4. MAIN TUG OF WAR BATTLE ARENA

  return (
    <div className="h-full flex flex-col p-1.5 sm:p-2.5 overflow-hidden gap-1.5">
      <GameplayHeaderPortal>
        <div className="w-full min-w-0 flex flex-col items-center gap-0.5">
          {/* Row 1: Progress, Right Team, Remaining Pulls, Left Team, Finish, Reset */}
          <div className="header-scroll w-full flex items-center justify-center flex-nowrap gap-1.5 overflow-x-auto">
            <GameProgressBar
              compact
              answered={currentQuestionIdx}
              total={questions.length}
            />

            {/* Right Team Compact Pill */}
            <TeamPenaltyPopover
              teamName={teamRight.name}
              penalty={penalties.right}
              onSetPenalty={(pen) => handleSetPenalty('right', pen)}
              currentScore={Math.max(0, ropePosition)}
              currentStreak={streaks.right}
              onAdjustScore={(delta) => adjustRopeManually('right', delta)}
              onAdjustStreak={(delta) => {
                setStreaks(prev => ({
                  ...prev,
                  right: delta < -50 ? 0 : Math.min(4, Math.max(0, prev.right + delta)),
                }));
              }}
              onExpel={() => handleExpelTeam('right')}
            >
              <div
                className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-display cursor-pointer select-none border ${
                  currentTurn === 'right'
                    ? 'active-turn-team bg-blue-500/20 border-blue-400 font-black'
                    : 'surface2 border-[rgb(var(--c-border))] font-bold opacity-85'
                }`}
                style={currentTurn === 'right' ? { ['--turn-color' as any]: teamRight.color } : undefined}
              >
                <Icon name={teamRight.icon} size={11} className="text-blue-400 shrink-0" />
                <span className={`truncate max-w-[85px] text-blue-400 ${currentTurn === 'right' ? 'active-turn-name' : ''}`}>
                  {teamRight.name}
                </span>
                <span className="tabular-nums font-black text-[rgb(var(--c-text))]">
                  {Math.max(0, ropePosition)}/{targetPulls}
                </span>
                {streaks.right >= 1 && <span className="text-[9px] text-amber-300">🔥{Math.min(4, streaks.right)}</span>}
              </div>
            </TeamPenaltyPopover>

            <span className="text-[10px] font-display font-bold text-[rgb(var(--c-muted))] tabular-nums whitespace-nowrap shrink-0 hidden md:inline">
              متبقي {targetPulls - Math.abs(ropePosition)}
            </span>

            {/* Left Team Compact Pill */}
            <TeamPenaltyPopover
              teamName={teamLeft.name}
              penalty={penalties.left}
              onSetPenalty={(pen) => handleSetPenalty('left', pen)}
              currentScore={Math.max(0, -ropePosition)}
              currentStreak={streaks.left}
              onAdjustScore={(delta) => adjustRopeManually('left', delta)}
              onAdjustStreak={(delta) => {
                setStreaks(prev => ({
                  ...prev,
                  left: delta < -50 ? 0 : Math.min(4, Math.max(0, prev.left + delta)),
                }));
              }}
              onExpel={() => handleExpelTeam('left')}
            >
              <div
                className={`shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-display cursor-pointer select-none border ${
                  currentTurn === 'left'
                    ? 'active-turn-team bg-red-500/20 border-red-400 font-black'
                    : 'surface2 border-[rgb(var(--c-border))] font-bold opacity-85'
                }`}
                style={currentTurn === 'left' ? { ['--turn-color' as any]: teamLeft.color } : undefined}
              >
                <Icon name={teamLeft.icon} size={11} className="text-red-400 shrink-0" />
                <span className={`truncate max-w-[85px] text-red-400 ${currentTurn === 'left' ? 'active-turn-name' : ''}`}>
                  {teamLeft.name}
                </span>
                <span className="tabular-nums font-black text-[rgb(var(--c-text))]">
                  {Math.max(0, -ropePosition)}/{targetPulls}
                </span>
                {streaks.left >= 1 && <span className="text-[9px] text-amber-300">🔥{Math.min(4, streaks.left)}</span>}
              </div>
            </TeamPenaltyPopover>

            <button
              type="button"
              onClick={finishTugEarly}
              className="px-2 py-0.5 min-h-[26px] rounded-lg surface2 border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 text-[10px] font-display font-black inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Icon name="Trophy" size={11} />
              <span>إنهاء</span>
            </button>

            <GameResetButton compact onReset={resetGame} />
          </div>

          {/* Row 2: Live Feedback Action Toast */}
          {lastActionText && (
            <div className="w-full text-center font-display text-[11px] font-bold text-amber-400 truncate">
              {lastActionText}
            </div>
          )}
        </div>
      </GameplayHeaderPortal>

      {/* Main Tug Arena Container */}
      <div className="flex-1 min-h-0 surface rounded-3xl border border-[rgb(var(--c-border))] p-2 sm:p-2.5 shadow-xl flex flex-col justify-between gap-2 overflow-hidden">
        {/* THE 2D CARTOON TUG OF WAR ARENA (Ultra-lightweight crisp SVG, zero WebGL) */}
        <div className="flex-1 min-h-[130px] w-full relative">
          <Arena3DTug
            ropePosition={ropePosition}
            targetPulls={targetPulls}
            currentTurn={currentTurn}
            teamRightName={teamRight.name}
            teamLeftName={teamLeft.name}
          />
        </div>

        {/* Dual-Side Smartboard Docks + Bottom Question Trigger Button */}
        <DualSideGameDock
          activeTeamName={activeTeam.name}
          activeTeamColor={activeTeam.color}
          onStartQuestion={triggerRegularQuestion}
          startLabel="سحب الحبل 🎯"
          onJoker={!usedJokers[currentTurn] ? triggerJoker : undefined}
          jokerAvailable={!usedJokers[currentTurn]}
          jokerUsed={Boolean(usedJokers[currentTurn])}
          jokerBadgeText="سحب 3 خطوات (+3) · وعند الخطأ ارتداد خطوتين (-2)"
        />
        <div className="pt-1.5 border-t border-[rgb(var(--c-border))] flex items-center justify-center flex-wrap gap-2.5 shrink-0">
          <button
            type="button"
            onClick={triggerRegularQuestion}
            className="flex items-center gap-2 px-6 py-2 sm:py-2.5 rounded-2xl text-white font-display text-base sm:text-lg font-black shadow-xl active:scale-95 transition-transform cursor-pointer border border-white/25"
            style={{
              background: `linear-gradient(135deg, ${activeTeam.color}, #F59E0B)`,
            }}
          >
            <Icon name="HelpCircle" size={20} />
            <span>ابدأ سؤال السحب: {activeTeam.name} 🎯</span>
          </button>

          {!usedJokers[currentTurn] && (
            <button
              type="button"
              onClick={triggerJoker}
              className="flex items-center gap-2 px-4 py-2 sm:py-2.5 rounded-2xl bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:brightness-110 text-amber-950 font-display font-black text-xs sm:text-sm shadow-xl active:scale-95 transition-transform cursor-pointer border border-amber-300"
              title="سؤال الجوكر: سحب الحبل 3 خطوات كاملة للصواب، أو ارتداد خطوتين للخلف للخطأ!"
            >
              <span className="text-base">🃏</span>
              <span>سؤال الجوكر القوي (+3 / -2)</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
