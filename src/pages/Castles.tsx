import { useState, useEffect, lazy, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuizSession, useAudio } from '../store';
import { Btn, Icon } from '../components/ui';
import QuestionStage from '../components/QuestionStage';
import Confetti from '../components/Confetti';
import { saveSession, updateQuiz } from '../quizApi';
import { saveActiveSession, clearActiveSession } from '../lib/sessionRecovery';
import { prepareBalancedQuestions } from '../lib/attentionQuestionEngine';
import { WhatsAppShareButton } from '../components/WhatsAppShareButton';

const CertificateModal = lazy(() =>
  import('../components/ClassroomRewardTools').then(m => ({ default: m.CertificateModal }))
);
import { TeamPenaltyPopover, TeamPenalty } from '../components/TeamPenaltyPopover';
import { GameSetupTimerSection } from '../components/QuestionTimerControls';
import { partitionQuestionsForGame, drawJokerForTeam, swapQuestionInList } from '../lib/jokerEngine';
import DualSideGameDock from '../components/DualSideGameDock';
import GameResetButton from '../components/GameResetButton';
import { Arena3DCastles, CastleBattleFXEvent } from '../components/Arena3DCastles';
import { TeamCategorySelector, TeamCountSelector } from '../components/GameTeamSetup';
import { generatePresetNames, getStandardNamingOptions, isIndividualCategory } from '../lib/teamPresets';
import GameProgressBar from '../components/GameProgressBar';
import { GameplayHeaderPortal } from '../components/GameplayHeaderPortal';

type NamingCategory = 'boys_groups' | 'girls_groups' | 'boys_ind' | 'girls_ind';

interface CastleTeam {
  id: string;
  name: string;
  color: string;
  icon: string;
  hp: number;
  maxHp: number;
  shield: boolean;
  defeated: boolean;
  penalty?: TeamPenalty;
  streak: number;
  usedShieldLastTurn: boolean;
  usedJoker?: boolean;
}

const CASTLE_COLORS = [
  '#3B82F6', '#EF4444', '#10B981', '#F59E0B', 
  '#8B5CF6', '#EC4899', '#06B6D4', '#F97316',
  '#6366F1', '#14B8A6', '#84CC16', '#EAB308',
  '#D946EF', '#0284C7', '#16A34A', '#EA580C',
  '#4F46E5', '#059669', '#CA8A04', '#DB2777'
];
const CASTLE_ICONS = [
  'Shield', 'Flame', 'Crown', 'Sparkles', 
  'Zap', 'Star', 'Target', 'Trophy',
  'Castle', 'Compass', 'Flag', 'Heart',
  'Feather', 'Sun', 'Moon', 'Anchor',
  'Key', 'Gem', 'Medal', 'Award'
];

export default function Castles() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const { playSfx, startMusic, stopMusic } = useAudio();

  // Setup state
  const [namingCategory, setNamingCategory] = useState<NamingCategory>('boys_groups');
  const [teamCount, setTeamCount] = useState<number>(3);
  const [customNames, setCustomNames] = useState<string[]>([]);
  const [gameStarted, setGameStarted] = useState<boolean>(false);

  // Active game state
  const [teams, setTeams] = useState<CastleTeam[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState<number>(0);
  const [showQuestion, setShowQuestion] = useState<boolean>(false);
  const [isJokerQuestion, setIsJokerQuestion] = useState<boolean>(false);
  const [jokerVault, setJokerVault] = useState<any[]>([]);
  const [usedVaultIndices, setUsedVaultIndices] = useState<number[]>([]);
  const [activeQuestion, setActiveQuestion] = useState<any>(null);
  const [showActionModal, setShowActionModal] = useState<boolean>(false);
  const [actionMessage, setActionMessage] = useState<string>('');
  const [winner, setWinner] = useState<CastleTeam | null>(null);
  const [confettiBurst, setConfettiBurst] = useState<number>(0);
  const [showCert, setShowCert] = useState<boolean>(false);
  const [gameQuestions, setGameQuestions] = useState<any[]>(() => activeQuiz?.questions || []);
  const [fxEvent, setFxEvent] = useState<CastleBattleFXEvent | null>(null);

  const questions = gameQuestions.length > 0 ? gameQuestions : (activeQuiz?.questions || []);

  useEffect(() => {
    if (!activeQuiz) nav('/', { replace: true });
  }, [activeQuiz, nav]);

  // Restore if arriving from Resume button
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumed && resumed.gameType === 'castles' && resumed.customData) {
      const d = resumed.customData;
      if (d.teams) setTeams(d.teams);
      if (d.gameQuestions) setGameQuestions(d.gameQuestions);
      if (typeof d.currentIdx === 'number') setCurrentIdx(d.currentIdx);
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
      } else if (showActionModal) {
        e.preventDefault();
        setShowActionModal(false);
      } else if (showQuestion) {
        e.preventDefault();
        setShowQuestion(false);
        setActiveQuestion(null);
        setIsJokerQuestion(false);
      } else if (winner) {
        e.preventDefault();
        setWinner(null);
      } else if (gameStarted) {
        e.preventDefault();
        setGameStarted(false);
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [showCert, showActionModal, showQuestion, winner, gameStarted]);

  const handleShuffleNames = () => {
    setCustomNames(prev => generatePresetNames(namingCategory, teamCount, {
      shuffle: true,
      avoidSameAs: prev,
    }));
  };

  useEffect(() => {
    setCustomNames(generatePresetNames(namingCategory, teamCount));
  }, [namingCategory, teamCount]);

  if (!activeQuiz) return null;

  const startGame = () => {
    const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], customNames.length);
    const balanced = prepareBalancedQuestions(partitioned.regularQuestions, customNames.length);
    setGameQuestions(balanced);
    setJokerVault(partitioned.jokerVault);
    setUsedVaultIndices([]);

    const initialTeams: CastleTeam[] = customNames.map((name, idx) => ({
      id: `castle-${idx}`,
      name: name.trim() || `قلعة ${idx + 1}`,
      color: CASTLE_COLORS[idx % CASTLE_COLORS.length],
      icon: CASTLE_ICONS[idx % CASTLE_ICONS.length],
      hp: 100,
      maxHp: 100,
      shield: false,
      defeated: false,
      streak: 0,
      usedShieldLastTurn: false,
    }));

    setTeams(initialTeams);
    setIsJokerQuestion(false);
    setActiveQuestion(null);
    setShowActionModal(false);
    setFxEvent(null);
    setCurrentIdx(0);
    setCurrentQuestionIdx(0);
    setWinner(null);
    setActionMessage('⚔️ بدأت حرب القلاع! أجب على الأسئلة لتوجيه ضرباتك وتطوير هجماتك المتتالية.');
    setGameStarted(true);
    startMusic();
  };

  const resetGame = () => {
    setGameStarted(false);
    setWinner(null);
    setShowQuestion(false);
    setShowActionModal(false);
    stopMusic();
  };

  const activeCastle = teams[currentIdx] || teams[0];
  const aliveTeams = teams.filter(t => !t.defeated);
  const aliveCount = aliveTeams.length;
  const isFinalTwo = aliveCount === 2;
  const isThreeTeamsPhase = aliveCount === 3;
  const cannotUseShieldThisTurn = isFinalTwo || !!activeCastle?.usedShieldLastTurn;

  const handleSetPenalty = (teamId: string, penalty: TeamPenalty) => {
    const isCurrentActive = activeCastle && (activeCastle.id === teamId || activeCastle.name === teamId);
    if (penalty === 'freeze' && isCurrentActive) {
      const updated = teams.map(t => (t.id === teamId || t.name === teamId ? { ...t, penalty: null } : t));
      setTeams(updated);
      setShowQuestion(false);
      setShowActionModal(false);
      setIsJokerQuestion(false);
      setActionMessage(`❄️ تم إلغاء دور قلعة ${activeCastle.name} فوراً والانتقال للقلعة التالية بسؤال جديد!`);
      advanceTurn(updated);
      return;
    }
    setTeams(prev => prev.map(t => (t.id === teamId || t.name === teamId ? { ...t, penalty } : t)));
  };

  const handleExpelTeam = (teamId: string) => {
    const target = teams.find(t => t.id === teamId || t.name === teamId);
    if (!target) return;
    const updated = teams.filter(t => t.id !== target.id);
    if (updated.length === 0) return;
    setShowQuestion(false);
    setShowActionModal(false);
    setIsJokerQuestion(false);
    setTeams(updated);
    const remainingAlive = updated.filter(t => !t.defeated);
    if (remainingAlive.length <= 1) {
      const champion = remainingAlive[0] || updated[0];
      clearActiveSession();
      setWinner(champion);
      setConfettiBurst(b => b + 1);
      playSfx('victory');
      saveSession({
        quizName: activeQuiz.name,
        mode: 'castles',
        players: updated.map(t => ({ name: t.name, score: t.hp })),
      }).catch(() => {});
      return;
    }
    const expelledIdx = teams.findIndex(t => t.id === target.id);
    let nextIdx = currentIdx;
    if (expelledIdx < currentIdx) nextIdx = currentIdx - 1;
    if (nextIdx >= updated.length) nextIdx = 0;
    let guard = 0;
    while (updated[nextIdx]?.defeated && guard < updated.length) {
      nextIdx = (nextIdx + 1) % updated.length;
      guard++;
    }
    setCurrentIdx(nextIdx);
    setActionMessage(`🚫 تم طرد وإزالة فريق «${target.name}» من المعركة بسبب المشاغبة!`);
  };

  const triggerJoker = () => {
    if (activeCastle.usedJoker) return;
    setTeams(prev => prev.map((t, idx) => idx === currentIdx ? { ...t, usedJoker: true } : t));
    const drawn = drawJokerForTeam(jokerVault, usedVaultIndices, questions.slice(0, currentQuestionIdx + 1));
    if (drawn) {
      setUsedVaultIndices(prev => [...prev, drawn.vaultIndex]);
      setActiveQuestion(drawn.question);
    } else {
      const swapped = swapQuestionInList(questions, currentQuestionIdx, activeQuiz.questions);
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

  const handleQuestionFinish = (res: 'correct' | 'wrong' | 'skip', isJoker?: boolean) => {
    setShowQuestion(false);
    setActiveQuestion(null);
    const activeIsJoker = Boolean(isJoker || isJokerQuestion);

    if (res === 'skip') {
      setIsJokerQuestion(false);
      setActionMessage(`⏭️ تم تخطي دور قلعة ${activeCastle.name} بدون عقوبة والانتقال للقلعة التالية بسؤال جديد.`);
      advanceTurn(teams, activeIsJoker);
      return;
    }

    if (res === 'correct') {
      setShowActionModal(true);
    } else {
      setIsJokerQuestion(false);
      const currQ = questions[currentQuestionIdx % questions.length];
      const isAttn = currQ?.isAttentionCheck;
      // Self-damage penalty on wrong answer: 50 HP if Joker question, 15 HP if attention check, 5 normally
      const selfDmg = activeIsJoker ? 50 : (isAttn ? 15 : 5);
      const updated = teams.map((t, idx) => {
        if (idx === currentIdx) {
          const newHp = Math.max(0, t.hp - selfDmg);
          return {
            ...t,
            hp: newHp,
            streak: 0,
            usedShieldLastTurn: false,
            defeated: newHp <= 0,
          };
        }
        return t;
      });

      const activeAfter = updated[currentIdx];
      if (activeAfter?.defeated) {
        setActionMessage(`💥 ${activeIsJoker ? 'ارتداد قذيفة الجوكر (-50 HP)!' : isAttn ? '⚠️ إجابة خاطئة في سؤال الانتباه المكرر!' : 'إجابة خاطئة!'} سقطت قلعة ${activeCastle.name}!`);
      } else {
        setActionMessage(`${activeIsJoker ? '💥 ارتداد قذيفة الجوكر (-50 HP)' : isAttn ? '⚠️ خطأ في سؤال التركيز والانتباه المكرر' : '❌ إجابة خاطئة'} لـ ${activeCastle.name}! خصم ${selfDmg}- نقاط ضرر ذاتي وانكسار عداد الهجمات.`);
      }

      setFxEvent({
        id: Date.now(),
        type: 'self_hit',
        fromIdx: currentIdx,
      });
      checkVictoryOrAdvance(updated, activeIsJoker);
    }
  };

  const calculateAttackDamage = (isHalf: boolean, streak: number) => {
    let baseDmg = 30;
    if (isFinalTwo) {
      if (streak === 1) baseDmg = 35;
      else if (streak === 2) baseDmg = 50;
      else baseDmg = 65;
    } else {
      if (streak === 1) baseDmg = 30;
      else if (streak === 2) baseDmg = 42;
      else baseDmg = 55;
    }
    const computed = isHalf ? Math.round(baseDmg / 2) : baseDmg;
    return isJokerQuestion ? computed + 50 : computed;
  };

  const executeAttack = (targetTeamId: string) => {
    const nextStreak = Math.min(4, (activeCastle.streak || 0) + 1);
    const isHalf = activeCastle.penalty === 'half_points';
    const damage = calculateAttackDamage(isHalf, nextStreak);
    const isSuperBreak = nextStreak >= 3 || isJokerQuestion;

    const updated = teams.map(t => {
      if (t.id === activeCastle.id) {
        // Gain +5 loot health on attacking to reward aggressive play
        return {
          ...t,
          streak: nextStreak,
          hp: Math.min(100, t.hp + 5),
          usedShieldLastTurn: false,
          penalty: isHalf ? null : t.penalty,
        };
      }
      if (t.id === targetTeamId) {
        // In final two showdown, super streak (>=3), or Joker strike, shields are crushed!
        if (t.shield && !isFinalTwo && !isSuperBreak) {
          return { ...t, shield: false };
        }
        const newHp = Math.max(0, t.hp - damage);
        return { ...t, hp: newHp, shield: false, defeated: newHp <= 0 };
      }
      return t;
    });

    const targetTeam = teams.find(t => t.id === targetTeamId);
    if (targetTeam?.shield && !isFinalTwo && !isSuperBreak) {
      setActionMessage(`🛡️ تصدى درع ${targetTeam.name} للهجوم وامتص الضرر وتصدع! (حصلت قلعة ${activeCastle.name} على +5 غنيمة بناء)`);
    } else if (isJokerQuestion) {
      setActionMessage(`🃏 قصف جوكر ساحق ومدمّر! حطمت قلعة ${activeCastle.name} دفاعات ${targetTeam?.name} بضرر كاسح قدره ${damage}- نقطة! 🔥`);
    } else if (targetTeam?.shield && isSuperBreak) {
      setActionMessage(`💥 قذيفة الحصار الخارقة حطمت درع ${targetTeam.name} وألحقت ${damage}- ضرر! (+5 غنيمة لـ ${activeCastle.name})`);
    } else {
      const comboLabel = nextStreak > 1 ? ` 🔥 [Combo x${nextStreak}]` : '';
      setActionMessage(`💣 قذيفة مدمرة${comboLabel} ${isHalf ? '(نصف قوة 📉)' : ''} أصابت ${targetTeam?.name} بضرر ${damage}- نقطة! (+5 غنيمة بناء)`);
    }

    const targetIdx = teams.findIndex(t => t.id === targetTeamId);
    setFxEvent({
      id: Date.now(),
      type: isJokerQuestion ? 'joker_cannon' : 'cannon',
      fromIdx: currentIdx,
      toIdx: targetIdx >= 0 ? targetIdx : 0,
    });
    playSfx('fanfare');

    const wasJoker = isJokerQuestion;
    setIsJokerQuestion(false);
    setShowActionModal(false);
    checkVictoryOrAdvance(updated, wasJoker);
  };

  const executeShield = () => {
    if (cannotUseShieldThisTurn) return;

    const nextStreak = Math.min(4, (activeCastle.streak || 0) + 1);
    const isHalf = activeCastle.penalty === 'half_points';
    const heal = isHalf ? 10 : 20;

    const updated = teams.map((t, idx) => {
      if (idx === currentIdx) {
        const newHp = Math.min(100, t.hp + heal);
        return {
          ...t,
          hp: newHp,
          shield: true,
          usedShieldLastTurn: true,
          streak: nextStreak,
          penalty: null,
        };
      }
      return t;
    });

    setFxEvent({
      id: Date.now(),
      type: 'shield',
      fromIdx: currentIdx,
    });
    playSfx('sparkle');
    setActionMessage(`🛡️ تم ترميم قلعة ${activeCastle.name} (+${heal} طاقة) وتفعيل الدرع الحامي! (سلسلة إجابات x${nextStreak})`);
    const wasJoker = isJokerQuestion;
    setIsJokerQuestion(false);
    setShowActionModal(false);
    checkVictoryOrAdvance(updated, wasJoker);
  };

  const executeRepairOnly = () => {
    // Pure repair in final showdown without shield bubble
    const nextStreak = Math.min(4, (activeCastle.streak || 0) + 1);
    const isHalf = activeCastle.penalty === 'half_points';
    const heal = isHalf ? 10 : 25;

    const updated = teams.map((t, idx) => {
      if (idx === currentIdx) {
        const newHp = Math.min(100, t.hp + heal);
        return {
          ...t,
          hp: newHp,
          usedShieldLastTurn: false,
          streak: nextStreak,
          penalty: null,
        };
      }
      return t;
    });

    setFxEvent({
      id: Date.now(),
      type: 'repair',
      fromIdx: currentIdx,
    });
    playSfx('sparkle');
    setActionMessage(`🔧 تم ترميم قلعة ${activeCastle.name} واستعادة (+${heal} طاقة) بدون درع!`);
    const wasJoker = isJokerQuestion;
    setIsJokerQuestion(false);
    setShowActionModal(false);
    checkVictoryOrAdvance(updated, wasJoker);
  };

  const executeAreaAttack = () => {
    const nextStreak = Math.min(4, (activeCastle.streak || 0) + 1);
    const isHalf = activeCastle.penalty === 'half_points';
    let baseAreaDmg = nextStreak >= 2 ? 25 : 18;
    const damage = isHalf ? Math.round(baseAreaDmg / 2) : baseAreaDmg;

    const updated = teams.map((t, idx) => {
      if (idx === currentIdx) {
        return {
          ...t,
          streak: nextStreak,
          usedShieldLastTurn: false,
          penalty: isHalf ? null : t.penalty,
        };
      }
      if (idx !== currentIdx && !t.defeated) {
        if (t.shield && !isFinalTwo) {
          return { ...t, shield: false };
        }
        const newHp = Math.max(0, t.hp - damage);
        return { ...t, hp: newHp, shield: false, defeated: newHp <= 0 };
      }
      return t;
    });

    setFxEvent({
      id: Date.now(),
      type: 'lightning',
      fromIdx: currentIdx,
    });
    playSfx('fanfare');
    setActionMessage(`⚡ هجوم صاعق [Combo x${nextStreak}] من ${activeCastle.name} أصاب جميع القلاع المنافسة بـ ${damage}- ضرر!`);
    const wasJoker = isJokerQuestion;
    setIsJokerQuestion(false);
    setShowActionModal(false);
    checkVictoryOrAdvance(updated, wasJoker);
  };

  const checkVictoryOrAdvance = (updatedTeams: CastleTeam[], wasJoker = false) => {
    setTeams(updatedTeams);

    // Check remaining alive castles
    const alive = updatedTeams.filter(t => !t.defeated);

    if (alive.length === 1) {
      const champion = alive[0];
      setWinner(champion);
      setConfettiBurst(b => b + 1);
      playSfx('victory');
      clearActiveSession();
      saveSession({
        quizName: activeQuiz.name,
        mode: 'castles',
        players: updatedTeams.map(t => ({ name: t.name, score: t.hp })),
      }).catch(() => {});
      return;
    }

    if (alive.length === 0) {
      // Fallback: If both fell in same tick, pick highest hp before loss
      const champion = [...updatedTeams].sort((a, b) => b.hp - a.hp)[0];
      setWinner(champion);
      setConfettiBurst(b => b + 1);
      playSfx('victory');
      clearActiveSession();
      saveSession({
        quizName: activeQuiz.name,
        mode: 'castles',
        players: updatedTeams.map(t => ({ name: t.name, score: t.hp })),
      }).catch(() => {});
      return;
    }

    advanceTurn(updatedTeams, wasJoker);
  };

  const finishGameEarly = () => {
    clearActiveSession();
    const sorted = [...teams].sort((a, b) => b.hp - a.hp);
    const champion = sorted[0] || teams[0];
    setWinner(champion);
    setConfettiBurst(b => b + 1);
    playSfx('victory');
    saveSession({
      quizName: activeQuiz.name,
      mode: 'castles',
      players: teams.map(t => ({ name: t.name, score: t.hp })),
    }).catch(() => {});
  };

  const advanceTurn = (currentTeamsList: CastleTeam[], wasJoker = false) => {
    let nextIdx = (currentIdx + 1) % currentTeamsList.length;
    // Skip defeated castles
    let loopGuard = 0;
    while (currentTeamsList[nextIdx]?.defeated && loopGuard < currentTeamsList.length) {
      nextIdx = (nextIdx + 1) % currentTeamsList.length;
      loopGuard++;
    }

    const nextQ = wasJoker ? currentQuestionIdx : currentQuestionIdx + 1;
    if (!wasJoker && nextQ >= questions.length) {
      const sorted = [...currentTeamsList].sort((a, b) => b.hp - a.hp);
      const champion = sorted[0] || currentTeamsList[0];
      setWinner(champion);
      setConfettiBurst(b => b + 1);
      playSfx('victory');
      clearActiveSession();
      saveSession({
        quizName: activeQuiz.name,
        mode: 'castles',
        players: currentTeamsList.map(t => ({ name: t.name, score: t.hp })),
      }).catch(() => {});
      return;
    }

    // Check if next team is frozen
    if (currentTeamsList[nextIdx]?.penalty === 'freeze' && !currentTeamsList[nextIdx]?.defeated) {
      const frozenTeam = currentTeamsList[nextIdx];
      // Clear freeze penalty
      const unFrozenList = currentTeamsList.map((t, idx) => (idx === nextIdx ? { ...t, penalty: null } : t));
      setTeams(unFrozenList);

      // Find next player after frozen
      let afterIdx = (nextIdx + 1) % unFrozenList.length;
      let loop2 = 0;
      while (unFrozenList[afterIdx]?.defeated && loop2 < unFrozenList.length) {
        afterIdx = (afterIdx + 1) % unFrozenList.length;
        loop2++;
      }

      setActionMessage(`❄️ تم تخطي دور ${frozenTeam.name} بسبب عقوبة التجميد! ينتقل الدور لـ ${unFrozenList[afterIdx].name}`);
      setCurrentIdx(afterIdx);
      setCurrentQuestionIdx(nextQ);
      return;
    }

    setCurrentIdx(nextIdx);
    setCurrentQuestionIdx(nextQ);

    saveActiveSession({
      gameType: 'castles',
      gameTitle: 'حرب القلاع',
      route: '/castles',
      quiz: activeQuiz,
      currentQuestionIndex: nextQ,
      totalQuestions: questions.length,
      players: currentTeamsList.map(t => ({ name: t.name, score: t.hp, color: t.color })),
      customData: {
        teams: currentTeamsList,
        currentIdx: nextIdx,
        gameQuestions,
      },
    });
  };

  // 1. SETUP VIEW
  if (!gameStarted) {
    return (
      <div className="min-h-full p-4 md:p-6 flex flex-col items-center justify-center">
        <div className="w-full max-w-4xl flex items-center justify-between gap-4 mb-4 flex-wrap">
          <div className="flex items-center gap-3.5">
            <div className="inline-flex items-center justify-center w-13 h-13 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-700 text-white font-bold shadow-lg shadow-blue-500/20 shrink-0">
              <Icon name="Castle" size={28} />
            </div>
            <div className="text-right">
              <h1 className="font-display text-2xl md:text-4xl text-[rgb(var(--c-text))] leading-tight">
                حرب القلاع
              </h1>
              <p className="text-xs md:text-sm text-[rgb(var(--c-muted))] font-medium">
                {activeQuiz.name} · <span className="tabular-nums font-bold">{activeQuiz.questions?.length || 0}</span> سؤال جاهز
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
                  setTeamCount(prev => Math.min(prev, isIndividualCategory(id) ? 35 : 20));
                }}
                onShuffleNames={handleShuffleNames}
                previewNames={customNames}
                accent="blue"
              />

              <TeamCountSelector
                count={teamCount}
                onChange={setTeamCount}
                isIndividual={isIndividualCategory(namingCategory)}
                accent="blue"
              />
            </div>

            {/* Column 2: Timer & Quick Rules */}
            <div className="space-y-4">
              <GameSetupTimerSection />

              <div className="p-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] space-y-2 text-right">
                <div className="flex items-center gap-2 font-display text-sm font-black text-[rgb(var(--c-text))]">
                  <Icon name="Shield" size={16} className="text-blue-400" />
                  <span>قواعد المعركة السريعة</span>
                </div>
                <ul className="text-xs text-[rgb(var(--c-muted))] space-y-1.5 leading-relaxed">
                  <li>• تبدأ كل قلعة بدرع دفاعي <strong>100%</strong>، والإجابة الصحيحة تتيح الهجوم أو الترميم أو الدرع.</li>
                  <li>• الإجابات المتتالية ترفع قوة الضربة وتُفعّل سلسلة التوالي الحماسية.</li>
                  <li>• آخر قلعة صامدة أو الأعلى حصانة عند نهاية الأسئلة تحسم اللقب.</li>
                </ul>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-[rgb(var(--c-border))] flex items-center gap-3">
            <Btn size="lg" onClick={startGame} className="flex-1 justify-center text-lg font-display font-bold gap-2 py-3.5 bg-gradient-to-r from-blue-600 via-indigo-600 to-amber-600 text-white border-b-[3px] border-indigo-900">
              <Icon name="Play" size={22} /> بدء حرب القلاع 🏰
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
        key={`castle-stage-${currentQuestionIdx}-${currentIdx}-${isJokerQuestion ? 'jk' : 'reg'}-${currentQ?.id || currentQ?.question || ''}`}
        question={currentQ}
        badge={`قلعة: ${activeCastle.name} 🏰 (طاقة الدفاع: ${activeCastle.hp}%)`}
        finishLabel="تأكيد والعودة للقلعة"
        timer={45}
        teams={teams.map(t => ({
          id: t.id,
          name: t.name,
          score: t.hp,
          color: t.color,
          penalty: t.penalty,
          usedJoker: t.usedJoker,
          streak: t.streak || 0,
          eliminated: Boolean(t.defeated),
        }))}
        isJoker={isJokerQuestion}
        onSetPenalty={(teamId, pen) => handleSetPenalty(String(teamId), pen)}
        onAdjustScore={(teamId, delta) => {
          setTeams(prev => prev.map((t, i) => {
            if (t.id === teamId || t.name === teamId || i === teamId) {
              const newHp = Math.max(0, Math.min(100, t.hp + delta));
              return { ...t, hp: newHp, defeated: newHp <= 0 };
            }
            return t;
          }));
        }}
        onAdjustStreak={(teamId, delta) => {
          setTeams(prev => prev.map((t, i) => {
            if (t.id === teamId || t.name === teamId || i === teamId) {
              return { ...t, streak: Math.min(4, Math.max(0, (t.streak || 0) + delta)) };
            }
            return t;
          }));
        }}
        onReviveTeam={(teamId) => {
          setTeams(prev => prev.map((t, i) => {
            if (t.id === teamId || t.name === teamId || i === teamId) {
              return { ...t, defeated: false, hp: Math.max(25, t.hp) };
            }
            return t;
          }));
        }}
        onExpelTeam={(teamId) => handleExpelTeam(String(teamId))}
        activeTeamIndex={currentIdx}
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
            finishGameEarly();
            return;
          }
          const safeIdx = currentQuestionIdx % pool.length;
          setCurrentQuestionIdx(safeIdx);
          setActiveQuestion(pool[safeIdx]);
        }}
        onEndQuiz={() => {
          setShowQuestion(false);
          finishGameEarly();
        }}
        onFinish={(res, isJk) => handleQuestionFinish(res, isJk)}
      />
    );
  }

  // 3. VICTORY VIEW
  if (winner) {
    return (
      <div className="h-full flex flex-col items-center justify-center text-center p-4 md:p-8 overflow-y-auto max-w-4xl mx-auto w-full">
        <Confetti trigger={confettiBurst} />

        <div
          className="w-28 h-28 rounded-full flex items-center justify-center mb-4 text-white shadow-2xl animate-pop border-4 border-amber-300"
          style={{ background: winner.color }}
        >
          <Icon name="Castle" size={60} />
        </div>

        <div className="inline-block px-4 py-1 rounded-full bg-amber-500/20 text-amber-400 font-bold text-sm mb-2 border border-amber-400/40">
          ✨ القلعة الصامدة المظفرة!
        </div>

        <h1 className="font-display text-4xl md:text-6xl font-black mb-3 text-[rgb(var(--c-text))]">
          صمدت وانتصرت {winner.name}! 🏰👑
        </h1>

        <p className="text-[rgb(var(--c-muted))] text-base mb-6 max-w-md">
          استطاعت قلعة {winner.name} الحفاظ على حصانتها وهزيمة جميع القلاع المنافسة بجدارة!
        </p>

        <div className="mb-6 flex items-center gap-3 justify-center flex-wrap">
          <button
            type="button"
            onClick={() => setShowCert(true)}
            className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-amber-600 text-slate-950 font-display text-sm font-black shadow-lg shadow-amber-500/30 cursor-pointer active:scale-95 transition-all"
          >
            <Icon name="Award" size={18} />
            <span>شهادة تقدير القلعة الفائزة 📜</span>
          </button>
          <WhatsAppShareButton
            quizTitle={activeQuiz.name || 'حرب القلاع والحصون'}
            questions={questions}
          />
        </div>

        <div className="flex gap-3 flex-wrap justify-center">
          <Btn variant="ghost" size="lg" onClick={startGame}>
            <Icon name="RotateCcw" size={20} /> معركة جديدة
          </Btn>
          <Btn variant="outline" size="lg" onClick={resetGame}>
            <Icon name="Settings" size={20} /> إعداد القلاع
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
              winnerName={winner.name}
              score={winner.hp}
              quizTitle={activeQuiz.name || 'حرب القلاع'}
              isTeam={true}
            />
          </Suspense>
        )}
      </div>
    );
  }

  // 4. MAIN BATTLEGROUND ARENA
  const aliveOpponents = teams.filter((t, idx) => idx !== currentIdx && !t.defeated);

  return (
    <div className="h-full flex flex-col p-1.5 sm:p-2.5 overflow-hidden">
      <GameplayHeaderPortal>
        <div className="w-full min-w-0 flex flex-col items-center gap-0.5">
          <div className="header-scroll w-full flex items-center justify-center flex-nowrap gap-1.5 overflow-x-auto">
            <GameProgressBar
              compact
              answered={currentQuestionIdx}
              total={questions.length}
              round={Math.floor(currentQuestionIdx / Math.max(1, teams.length)) + 1}
              totalRounds={Math.max(1, Math.ceil(questions.length / Math.max(1, teams.length)))}
            />
            <TeamPenaltyPopover
              teamName={activeCastle.name}
              penalty={activeCastle.penalty}
              currentScore={activeCastle.hp}
              currentStreak={activeCastle.streak || 0}
              isEliminated={activeCastle.defeated}
              onSetPenalty={(pen) => handleSetPenalty(activeCastle.id, pen)}
              onAdjustScore={(delta) =>
                setTeams(prev =>
                  prev.map(item =>
                    item.id === activeCastle.id
                      ? { ...item, hp: Math.max(0, Math.min(100, item.hp + delta)), defeated: Math.max(0, Math.min(100, item.hp + delta)) <= 0 }
                      : item
                  )
                )
              }
              onAdjustStreak={(delta) =>
                setTeams(prev =>
                  prev.map(item =>
                    item.id === activeCastle.id
                      ? { ...item, streak: Math.min(4, Math.max(0, (item.streak || 0) + delta)) }
                      : item
                  )
                )
              }
              onRevive={() =>
                setTeams(prev =>
                  prev.map(item =>
                    item.id === activeCastle.id ? { ...item, defeated: false, hp: Math.max(25, item.hp) } : item
                  )
                )
              }
              onExpel={() => handleExpelTeam(activeCastle.id)}
            >
              <span
                dir="auto"
                className="active-turn-team active-turn-name inline-flex items-center gap-1 px-2 py-0.5 rounded-lg surface font-display text-[11px] font-black cursor-pointer shrink-0 whitespace-nowrap"
                style={{ color: activeCastle.color, ['--turn-color' as any]: activeCastle.color }}
              >
                <Icon name="Castle" size={11} />
                <span>{activeCastle.name}</span>
                <span className="tabular-nums opacity-90">{activeCastle.hp}%</span>
              </span>
            </TeamPenaltyPopover>

            {activeCastle.shield && (
              <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-400 text-[10px] font-bold border border-blue-400/30 shrink-0 whitespace-nowrap">
                🛡️ درع
              </span>
            )}
            {activeCastle.streak > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 text-[10px] font-black border border-amber-400/30 inline-flex items-center gap-0.5 shrink-0 whitespace-nowrap">
                <Icon name="Flame" size={10} /> x{Math.min(4, activeCastle.streak)}
              </span>
            )}
            {isFinalTwo ? (
              <span className="hidden lg:inline-flex px-1.5 py-0.5 rounded bg-red-500/15 text-red-400 font-bold text-[10px] border border-red-500/30 shrink-0 whitespace-nowrap">
                🔥 النزال الحاسم
              </span>
            ) : isThreeTeamsPhase ? (
              <span className="hidden lg:inline-flex px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 font-bold text-[10px] border border-amber-500/30 shrink-0 whitespace-nowrap">
                🏰 3 قلاع
              </span>
            ) : null}

            <button
              type="button"
              onClick={finishGameEarly}
              className="px-2 py-0.5 min-h-[26px] rounded-lg surface2 border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 text-[10px] font-display font-black inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Icon name="Trophy" size={11} />
              <span>إنهاء</span>
            </button>

            <GameResetButton compact onReset={resetGame} />
          </div>

          {actionMessage && (
            <div className="w-full px-2 py-0.5 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[11px] font-display font-bold text-center truncate">
              {actionMessage}
            </div>
          )}
        </div>
      </GameplayHeaderPortal>

      {/* Castles 2D Battleground + HUD Cards */}
      <div className="flex-1 min-h-0 surface rounded-3xl border border-[rgb(var(--c-border))] p-2 sm:p-2.5 shadow-xl flex flex-col justify-between overflow-y-auto gap-1.5">
        {/* Live 2D Siege Arena */}
        <div className="w-full flex-1 min-h-[115px] max-h-56">
          <Arena3DCastles
            teams={teams}
            currentIdx={currentIdx}
            fxEvent={fxEvent}
            paused={showQuestion || showActionModal}
          />
        </div>

        {/* Compact Tactical HUD Cards for Each Castle */}
        <div
          className={`grid gap-2 items-stretch shrink-0 ${
            teams.length <= 3
              ? 'grid-cols-1 sm:grid-cols-3'
              : teams.length <= 4
              ? 'grid-cols-2 sm:grid-cols-4'
              : teams.length <= 6
              ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6'
              : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-7'
          }`}
        >
          {teams.map((t, idx) => {
            const isCurrent = idx === currentIdx;
            return (
              <div
                key={t.id}
                className={`flex flex-col justify-between rounded-2xl p-2 sm:p-2.5 transition-all relative overflow-hidden ${
                  t.defeated
                    ? 'opacity-40 grayscale border-2 border-red-500/40 surface2'
                    : isCurrent
                    ? 'active-turn-team bg-amber-500/10'
                    : 'border-2 border-[rgb(var(--c-border))] surface2'
                }`}
                style={isCurrent && !t.defeated ? { ['--turn-color' as any]: t.color } : undefined}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div
                      className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-white shadow-md shrink-0"
                      style={{ background: t.color }}
                    >
                      <Icon name={t.defeated ? 'Flame' : 'Castle'} size={18} />
                    </div>
                    <div className="min-w-0 text-right">
                      <TeamPenaltyPopover
                        teamName={t.name}
                        penalty={t.penalty}
                        currentScore={t.hp}
                        currentStreak={t.streak || 0}
                        isEliminated={t.defeated}
                        onSetPenalty={(pen) => handleSetPenalty(t.id, pen)}
                        onAdjustScore={(delta) =>
                          setTeams(prev =>
                            prev.map(item =>
                              item.id === t.id
                                ? { ...item, hp: Math.max(0, Math.min(100, item.hp + delta)), defeated: Math.max(0, Math.min(100, item.hp + delta)) <= 0 }
                                : item
                            )
                          )
                        }
                        onAdjustStreak={(delta) =>
                          setTeams(prev =>
                            prev.map(item =>
                              item.id === t.id
                                ? { ...item, streak: Math.min(4, Math.max(0, (item.streak || 0) + delta)) }
                                : item
                            )
                          )
                        }
                        onRevive={() =>
                          setTeams(prev =>
                            prev.map(item =>
                              item.id === t.id ? { ...item, defeated: false, hp: Math.max(25, item.hp) } : item
                            )
                          )
                        }
                        onExpel={() => handleExpelTeam(t.id)}
                      >
                        <h3
                          className={`font-display font-black text-sm sm:text-base truncate cursor-pointer hover:underline ${
                            isCurrent && !t.defeated ? 'active-turn-name' : 'text-[rgb(var(--c-text))]'
                          }`}
                          style={isCurrent && !t.defeated ? { color: t.color, ['--turn-color' as any]: t.color } : undefined}
                        >
                          {t.name}
                        </h3>
                      </TeamPenaltyPopover>
                      <div className="text-[11px] font-bold text-[rgb(var(--c-muted))]">
                        {t.defeated ? 'قلعة محطمة' : isCurrent ? 'دورهم للهجوم' : 'في الانتظار'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    {t.shield && !t.defeated && (
                      <div className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold flex items-center gap-1 shadow-sm">
                        <Icon name="Shield" size={11} /> درع
                      </div>
                    )}
                    {t.streak > 0 && !t.defeated && (
                      <div className="px-2 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-red-600 text-white text-[10px] font-black flex items-center gap-1 shadow-sm animate-pulse">
                        <Icon name="Flame" size={10} /> x{Math.min(4, t.streak)}
                      </div>
                    )}
                  </div>
                </div>

                {/* Health Bar */}
                <div className="mt-1.5 space-y-1">
                  <div className="flex justify-between items-center text-xs sm:text-sm font-black">
                    <span className="text-[rgb(var(--c-muted))]">الطاقة:</span>
                    <span
                      className="tabular-nums"
                      style={{
                        color: t.hp > 50 ? '#10B981' : t.hp > 25 ? '#F59E0B' : '#EF4444',
                      }}
                    >
                      {t.hp}%
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-black/30 overflow-hidden border border-[rgb(var(--c-border))]">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{
                        width: `${t.hp}%`,
                        background: t.hp > 50 ? '#10B981' : t.hp > 25 ? '#F59E0B' : '#EF4444',
                      }}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom Turn Trigger & Active Castle Status Banner */}
        <div className="pt-2 border-t border-[rgb(var(--c-border))] flex flex-col items-center justify-center gap-2 shrink-0">
          {/* Active Castle Intelligence Banner */}
          <div
            className="active-turn-team w-full max-w-xl surface2 rounded-2xl px-3 py-1.5 flex items-center justify-between flex-wrap gap-2 text-xs shadow-md"
            style={{ ['--turn-color' as any]: activeCastle.color }}
          >
            <div className="flex items-center gap-2">
              <div className="w-3.5 h-3.5 rounded-full shrink-0" style={{ backgroundColor: activeCastle.color }} />
              <span
                className="active-turn-name font-display font-black text-sm"
                style={{ color: activeCastle.color, ['--turn-color' as any]: activeCastle.color }}
              >
                دور قلعة: {activeCastle.name}
              </span>
            </div>
            <div className="flex items-center gap-3 font-bold">
              <span className="text-[rgb(var(--c-muted))]">
                الصحة: <strong className={activeCastle.hp > 50 ? 'text-emerald-400' : 'text-amber-400'}>{activeCastle.hp}%</strong>
              </span>
              <span className={activeCastle.shield ? 'text-sky-400 flex items-center gap-1' : 'text-zinc-400'}>
                {activeCastle.shield ? '🛡️ درع فعال' : '⚠️ بدون درع'}
              </span>
              {cannotUseShieldThisTurn && (
                <span className="text-amber-400 text-[11px] bg-amber-500/15 px-2 py-0.5 rounded-full border border-amber-500/30">
                  🔒 استراحة الدرع
                </span>
              )}
              {activeCastle.streak > 0 && (
                <span className="text-red-400 text-[11px] bg-red-500/15 px-2 py-0.5 rounded-full border border-red-500/30">
                  🔥 Combo x{Math.min(4, activeCastle.streak)}
                </span>
              )}
            </div>
          </div>

          <DualSideGameDock
            activeTeamName={activeCastle.name}
            activeTeamColor={activeCastle.color}
            onStartQuestion={triggerRegularQuestion}
            startLabel="سؤال المعركة ⚔️"
            onJoker={!activeCastle.usedJoker ? triggerJoker : undefined}
            jokerAvailable={!activeCastle.usedJoker}
            jokerUsed={Boolean(activeCastle.usedJoker)}
            jokerBadgeText="قصف الجوكر الكاسح (+50 ضرر) · وعند الخطأ ارتداد مدفعي (-50)"
          />

          <div className="flex items-center gap-2.5 flex-wrap justify-center">
            <button
              type="button"
              onClick={triggerRegularQuestion}
              className="flex items-center gap-2.5 px-6 py-2 sm:py-2.5 rounded-2xl text-white font-display text-base sm:text-lg font-black shadow-xl hover:scale-105 active:scale-95 transition-all cursor-pointer"
              style={{
                background: `linear-gradient(135deg, ${activeCastle.color}, #3B82F6)`,
              }}
            >
              <Icon name="Crosshair" size={20} />
              <span>سؤال معركة: {activeCastle.name} 🎯</span>
            </button>

            {!activeCastle.usedJoker && (
              <button
                type="button"
                onClick={triggerJoker}
                className="flex items-center gap-2 px-4 py-2 sm:py-2.5 rounded-2xl bg-gradient-to-r from-amber-500 via-yellow-400 to-amber-500 hover:from-amber-400 hover:to-yellow-300 text-amber-950 font-display font-black text-xs sm:text-sm shadow-xl hover:scale-105 active:scale-95 transition-all cursor-pointer border border-amber-300 animate-pulse"
                title="سؤال الجوكر: قصف كاسح (+50 ضرر إضافي وكسر الدروع)، أو ارتداد مدفعي (-50 ضرر للقلعة) عند الخطأ!"
              >
                <span className="text-lg">🃏</span>
                <span>قصف الجوكر (+50 / -50)</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tactical Battle Action Modal (After Answering Correctly) */}
      {showActionModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/85 animate-pop overflow-y-auto">
          <div className="w-full max-w-xl surface rounded-3xl border-2 border-amber-400 p-3.5 sm:p-5 shadow-2xl text-center my-auto space-y-2.5">
            <div className="w-11 h-11 rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center mx-auto border border-amber-400/40 shadow-lg shadow-amber-500/20">
              <Icon name="Zap" size={24} />
            </div>

            <div className="flex items-center justify-center gap-2 flex-wrap">
              <h3 className="font-display text-lg sm:text-xl font-black text-[rgb(var(--c-text))]">
                🎯 إجابة صحيحة لـ {activeCastle.name}!
              </h3>
              {isJokerQuestion && (
                <span className="px-3 py-1 rounded-full bg-gradient-to-r from-amber-400 to-yellow-300 text-amber-950 font-black text-xs shadow-lg border border-amber-300 animate-pulse flex items-center gap-1">
                  <span>🃏</span> قصف الجوكر الكاسح (+50 ضرر إضافي)!
                </span>
              )}
              {Math.min(4, (activeCastle.streak || 0) + 1) > 1 && (
                <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-500 to-red-600 text-white font-black text-xs shadow-md animate-pulse">
                  🔥 Combo x{Math.min(4, (activeCastle.streak || 0) + 1)}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-[rgb(var(--c-muted))]">
              اختر قرار المعركة الاستراتيجي لقلعتك (صحتك الحالية: <strong className="text-emerald-400 font-bold">{activeCastle.hp}%</strong>):
            </p>

            <div className="space-y-2 text-right">
              {/* Option 1: Fire Cannon at Opponent with Dynamic Intelligence Cards */}
              {(() => {
                const nextStreak = Math.min(4, (activeCastle.streak || 0) + 1);
                const isHalf = activeCastle.penalty === 'half_points';
                const damage = calculateAttackDamage(isHalf, nextStreak);
                const isSuperBreak = nextStreak >= 3;

                return (
                  <div className="p-3 sm:p-4 rounded-2xl bg-rose-500/10 border border-rose-500/40 text-right space-y-2.5">
                    <div className="flex items-center justify-between flex-wrap gap-1">
                      <span className="font-display font-black text-xs sm:text-sm text-rose-300 flex items-center gap-1.5">
                        <Icon name="Flame" size={18} /> 💣 قذيفة مدفعية ({damage}- ضرر {nextStreak > 1 ? `🔥 مضاعفة x${nextStreak}` : ''})
                      </span>
                      <span className="text-[11px] font-bold text-amber-300 bg-amber-500/20 px-2 py-0.5 rounded-md border border-amber-500/35">
                        +5 غنيمة بناء لقلعتك
                      </span>
                    </div>
                    <div className="text-[11px] text-[rgb(var(--c-muted))]">
                      اضغط مباشرة على القلعة المستهدفة لمعاينة أثر الضربة وتنفيذ القصف:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {aliveOpponents.map(opp => {
                        const isTargetShielded = opp.shield && !isFinalTwo;
                        const projectedHp = Math.max(0, opp.hp - (isTargetShielded && !isSuperBreak ? 0 : damage));

                        return (
                          <button
                            key={opp.id}
                            type="button"
                            onClick={() => executeAttack(opp.id)}
                            className="p-2.5 sm:p-3 rounded-xl surface2 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/45 hover:border-rose-500 transition-all text-right cursor-pointer active:scale-95 shadow-sm flex flex-col justify-between gap-1.5 group"
                          >
                            <div className="flex items-center justify-between w-full">
                              <div className="flex items-center gap-2 truncate">
                                <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: opp.color }} />
                                <span className="font-display font-black text-xs sm:text-sm text-[rgb(var(--c-text))] truncate">
                                  ضرب {opp.name} 💥
                                </span>
                              </div>
                              <span className={`text-xs font-display font-black shrink-0 ${opp.hp > 50 ? 'text-emerald-400' : opp.hp > 25 ? 'text-amber-400' : 'text-red-400'}`}>
                                {opp.hp}% صحة
                              </span>
                            </div>

                            {/* Exact Impact Details (No Guessing Needed!) */}
                            <div className="w-full pt-1.5 border-t border-rose-500/25 flex items-center justify-between text-[11px]">
                              {isTargetShielded ? (
                                isSuperBreak ? (
                                  <span className="text-amber-300 font-bold flex items-center gap-1">
                                    💥 يكسر الدرع ويهبط لـ {projectedHp}%!
                                  </span>
                                ) : (
                                  <span className="text-sky-300 font-bold flex items-center gap-1">
                                    🛡️ لديه درع: الضربة ستكسر درعه فقط
                                  </span>
                                )
                              ) : (
                                <span className="text-rose-300 font-bold flex items-center gap-1">
                                  💥 بدون درع: سينقص من {opp.hp}% ⬅️ {projectedHp}%
                                </span>
                              )}
                              <span className="text-[10px] bg-rose-600 text-white px-2 py-0.5 rounded font-bold group-hover:bg-rose-500 transition-colors">
                                قصف 🎯
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Option 2: Repair / Shield Logic */}
              {isFinalTwo ? (
                /* In 2-team showdown: No shields allowed, pure repair */
                <button
                  type="button"
                  onClick={executeRepairOnly}
                  className="w-full p-3.5 rounded-2xl bg-emerald-600/15 hover:bg-emerald-600 hover:text-white border border-emerald-500/40 text-emerald-300 transition-all text-right flex items-center justify-between cursor-pointer active:scale-95"
                >
                  <div>
                    <div className="font-display font-black text-sm flex items-center gap-1.5">
                      <Icon name="Hammer" size={18} /> 🔧 ترميم طوارئ للقلعة (+25 طاقة)
                    </div>
                    <div className="text-[11px] text-[rgb(var(--c-muted))] mt-1">
                      صحتك الحالية: {activeCastle.hp}% ⬅️ ستصبح {Math.min(100, activeCastle.hp + 25)}% (تم إلغاء الدروع في مرحلة الحسم لفريقين 🔥)
                    </div>
                  </div>
                  <span className="font-display font-black text-sm text-emerald-400">ترميم 🔧</span>
                </button>
              ) : cannotUseShieldThisTurn ? (
                /* Shield is blocked if used last turn */
                <div className="w-full p-3.5 rounded-2xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] text-right flex items-center justify-between opacity-85 cursor-not-allowed">
                  <div>
                    <div className="font-display font-bold text-sm flex items-center gap-1.5 text-[rgb(var(--c-text))]">
                      <Icon name="ShieldOff" size={18} /> 🛡️ الدرع غير متاح هذا الدور (استراحة)
                    </div>
                    <div className="text-[11px] text-[rgb(var(--c-muted))] mt-1">
                      قاعدة منع الدرع المتتالي لمنع الهروب بالدفاع (تم تفعيل الدرع في الجولة السابقة، يجب الهجوم هذا الدور)
                    </div>
                  </div>
                  <span className="text-xs text-rose-400 font-bold px-2 py-1 rounded-lg bg-rose-500/15 border border-rose-500/35">محظور 🚫</span>
                </div>
              ) : (
                /* Standard Shield */
                <button
                  type="button"
                  onClick={executeShield}
                  className="w-full p-3.5 rounded-2xl bg-blue-600/15 hover:bg-blue-600 hover:text-white border border-blue-500/40 text-blue-300 transition-all text-right flex items-center justify-between cursor-pointer active:scale-95 group"
                >
                  <div>
                    <div className="font-display font-black text-sm flex items-center gap-1.5">
                      <Icon name="Shield" size={18} /> 🛡️ تقوية الدرع وترميم الحصن
                    </div>
                    <div className="text-[11px] text-[rgb(var(--c-muted))] mt-1">
                      صحتك الحالية: {activeCastle.hp}% ⬅️ ستصبح {Math.min(100, activeCastle.hp + 20)}% • درعك: {activeCastle.shield ? 'نشط بالفعل' : 'سيتم تفعيله ليمتص أول قذيفة قادمة'}
                    </div>
                  </div>
                  <span className="font-display font-black text-sm text-blue-400 group-hover:text-white">تفعيل 🛡️</span>
                </button>
              )}

              {/* Option 3: Lightning Blitz on All (when > 2 teams) */}
              {!isFinalTwo && (
                <button
                  type="button"
                  onClick={executeAreaAttack}
                  className="w-full p-3.5 rounded-2xl bg-amber-600/15 hover:bg-amber-600 hover:text-slate-950 border border-amber-500/40 text-amber-300 transition-all text-right flex items-center justify-between cursor-pointer active:scale-95 group"
                >
                  <div>
                    <div className="font-display font-black text-sm flex items-center gap-1.5">
                      <Icon name="Sparkles" size={18} /> ⚡ هجوم صاعق على جميع القلاع
                    </div>
                    <div className="text-[11px] text-[rgb(var(--c-muted))] mt-1">
                      إلحاق ضرر جماعي بجميع قلاع المنافسين ({aliveOpponents.length} قلاع). القلاع المحمية ستفقد درعها، والقلاع المكشوفة ستخسر نقاط طاقة!
                    </div>
                  </div>
                  <span className="font-display font-black text-sm text-amber-400 group-hover:text-slate-950">تنفيذ ⚡</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
