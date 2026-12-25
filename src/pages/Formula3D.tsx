import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuizSession, useAudio, useSettings } from '../store';
import { Btn, Icon } from '../components/ui';
import QuestionStage, { QuestionStageTeam } from '../components/QuestionStage';
import Leaderboard, { ScoreStrip } from '../components/Scoreboard';
import { saveSession, updateQuiz } from '../quizApi';
import { saveActiveSession, clearActiveSession } from '../lib/sessionRecovery';
import { prepareBalancedQuestions, calculateQuestionBalanceInfo } from '../lib/attentionQuestionEngine';
import { TeamPenalty } from '../components/TeamPenaltyPopover';
import { GameSetupTimerSection } from '../components/QuestionTimerControls';
import { partitionQuestionsForGame, drawJokerForTeam, swapQuestionInList } from '../lib/jokerEngine';
import Confetti from '../components/Confetti';
import DualSideGameDock from '../components/DualSideGameDock';
import GameResetButton from '../components/GameResetButton';
import { TeamCategorySelector } from '../components/GameTeamSetup';
import { cleanTeamName, FORMULA_COLORS_NAMES, generatePresetNames } from '../lib/teamPresets';
import GameProgressBar from '../components/GameProgressBar';
import { playRaceAudio, TrackTimeOfDay } from '../lib/raceAudio';
import { Arena2DFormula } from '../components/Arena2DFormula';
import { GameplayHeaderPortal } from '../components/GameplayHeaderPortal';

const RACE_COLORS = [
  '#EF4444', // Scuderia Red
  '#06B6D4', // Petronas Cyan
  '#F59E0B', // Papaya Gold
  '#10B981', // Aston Emerald
  '#8B5CF6', // Alpine Violet
  '#EC4899', // Racing Pink
  '#3B82F6', // Williams Blue
  '#84CC16', // Sauber Lime
];

type NamingCategory = 'boys' | 'girls' | 'boys_ind' | 'girls_ind' | 'colors';
type NitroRewardMode = 'auto_streak' | 'team_cylinder_pick';
type NitroTier = 'normal' | 'super' | 'overdrive';

interface FormulaTeam {
  id: string;
  name: string;
  color: string;
  score: number;
  distance: number; // 0 to targetDistance (e.g. 200m)
  nitroCount: number;
  topSpeedKmh: number;
  streak: number;
  penalty?: TeamPenalty;
}

export { cleanTeamName };

export default function Formula3D() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const { playSfx, playPraise, startMusic, stopMusic } = useAudio();
  const { settings } = useSettings();

  // Game stages:
  // 'setup' -> 'arena' (2D track view + launch question) -> 'question' -> 'nitro_challenge' -> 'results'
  const [stage, setStage] = useState<'setup' | 'arena' | 'question' | 'nitro_challenge' | 'results'>('setup');
  const [namingCategory, setNamingCategory] = useState<NamingCategory>('boys');
  const [teamCount, setTeamCount] = useState<number>(4);
  const [targetDistance, setTargetDistance] = useState<number>(200);
  const [timeOfDay, setTimeOfDay] = useState<TrackTimeOfDay>('day');
  const [nitroRewardMode, setNitroRewardMode] = useState<NitroRewardMode>('auto_streak');

  const [teams, setTeams] = useState<FormulaTeam[]>([]);
  const [turn, setTurn] = useState<number>(0);
  const [qIndex, setQIndex] = useState<number>(0);
  const [answeredCount, setAnsweredCount] = useState<number>(0);
  const [burst, setBurst] = useState<number>(0);

  // Question & Joker Pool
  const [gameQuestions, setGameQuestions] = useState<any[]>(() => activeQuiz?.questions || []);
  const [jokerPool, setJokerPool] = useState<any[]>([]);
  const [usedJokerIds, setUsedJokerIds] = useState<number[]>([]);
  const [teamJokersUsed, setTeamJokersUsed] = useState<Record<number, number>>({});
  const [activeJokerQuestion, setActiveJokerQuestion] = useState<any | null>(null);
  const [isCurrentQuestionJoker, setIsCurrentQuestionJoker] = useState<boolean>(false);

  // Fair Nitro Reward state (Zero teacher reflex/aiming responsibility)
  const [shuffledCylinders, setShuffledCylinders] = useState<NitroTier[]>(['normal', 'super', 'overdrive']);
  const [selectedCylinderIdx, setSelectedCylinderIdx] = useState<number | null>(null);
  const [isNitroLocked, setIsNitroLocked] = useState<boolean>(false);
  const [boostingTeamIdx, setBoostingTeamIdx] = useState<number | null>(null);
  const [boostingTier, setBoostingTier] = useState<NitroTier>('normal');
  const [lastBoostBanner, setLastBoostBanner] = useState<{
    teamName: string;
    teamColor: string;
    tier: NitroTier;
    gearNumber: number;
    points: number;
    meters: number;
    reasonLabel: string;
  } | null>(null);

  const pendingTimersRef = useRef<number[]>([]);

  const clearPendingTimers = useCallback(() => {
    pendingTimersRef.current.forEach(id => window.clearTimeout(id));
    pendingTimersRef.current = [];
  }, []);

  const scheduleTimer = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      pendingTimersRef.current = pendingTimersRef.current.filter(t => t !== id);
      fn();
    }, ms);
    pendingTimersRef.current.push(id);
  }, []);

  useEffect(() => {
    if (!activeQuiz) nav('/', { replace: true });
  }, [activeQuiz, nav]);

  useEffect(() => () => {
    stopMusic();
    clearPendingTimers();
  }, [stopMusic, clearPendingTimers]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (stage === 'question' || stage === 'nitro_challenge') {
        e.preventDefault();
        setActiveJokerQuestion(null);
        setIsCurrentQuestionJoker(false);
        setStage('arena');
      } else if (stage === 'results') {
        e.preventDefault();
        setStage('arena');
      } else if (stage === 'arena') {
        e.preventDefault();
        clearPendingTimers();
        setBoostingTeamIdx(null);
        setStage('setup');
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [stage, clearPendingTimers]);

  const handleShuffleNames = () => {
    setTeams(prev => {
      const list = generatePresetNames(namingCategory, teamCount, {
        stripPrefix: namingCategory === 'boys' || namingCategory === 'girls',
        boyLabel: 'سائق',
        girlLabel: 'بطلة',
        colorNames: FORMULA_COLORS_NAMES,
        shuffle: true,
        avoidSameAs: prev.map(t => t.name),
      });
      return list.map((name, i) => ({
        id: `f1-team-${i}`,
        name: cleanTeamName(name),
        color: RACE_COLORS[i % RACE_COLORS.length],
        score: 0,
        distance: 0,
        nitroCount: 0,
        topSpeedKmh: 220,
        streak: 0,
      }));
    });
  };

  // Populate initial teams
  useEffect(() => {
    const list = generatePresetNames(namingCategory, teamCount, {
      stripPrefix: namingCategory === 'boys' || namingCategory === 'girls',
      boyLabel: 'سائق',
      girlLabel: 'بطلة',
      colorNames: FORMULA_COLORS_NAMES,
    });

    setTeams(
      list.map((name, i) => ({
        id: `f1-team-${i}`,
        name: cleanTeamName(name),
        color: RACE_COLORS[i % RACE_COLORS.length],
        score: 0,
        distance: 0,
        nitroCount: 0,
        topSpeedKmh: 220,
        streak: 0,
      }))
    );
  }, [namingCategory, teamCount]);

  // Resume session support
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumed && (resumed.gameType === 'formula3d' || resumed.gameType === 'auction') && resumed.customData) {
      const d = resumed.customData;
      if (d.teams) {
        setTeams(
          d.teams.map((t: any, i: number) => ({
            ...t,
            name: cleanTeamName(t.name),
            distance: typeof t.distance === 'number' ? t.distance : 0,
            nitroCount: typeof t.nitroCount === 'number' ? t.nitroCount : 0,
            topSpeedKmh: typeof t.topSpeedKmh === 'number' ? t.topSpeedKmh : 220,
            color: t.color || RACE_COLORS[i % RACE_COLORS.length],
          }))
        );
      }
      if (d.gameQuestions) setGameQuestions(d.gameQuestions);
      if (typeof d.turn === 'number') setTurn(d.turn);
      if (typeof d.qIndex === 'number') setQIndex(d.qIndex);
      if (typeof d.answeredCount === 'number') setAnsweredCount(d.answeredCount);
      if (typeof d.targetDistance === 'number') setTargetDistance(d.targetDistance);
      setStage('arena');
      startMusic();
    }
  }, [loc.state, startMusic]);

  const safeGameQuestions = Array.isArray(gameQuestions) ? gameQuestions : [];
  const questions = safeGameQuestions.length > 0 ? safeGameQuestions : activeQuiz?.questions || [];
  const currentQuestion = activeJokerQuestion || questions[qIndex % Math.max(1, questions.length)];
  const activeTeamIdx = turn % Math.max(1, teams.length);
  const activeTeam = teams[activeTeamIdx] || teams[0];

  const balanceInfo = calculateQuestionBalanceInfo(questions.length, teams.length);
  const totalPlayable = balanceInfo.totalPlayable || questions.length;
  const rounds = balanceInfo.rounds || Math.ceil(totalPlayable / Math.max(1, teams.length));
  const currentRound = teams.length > 0 ? Math.min(rounds, Math.floor(answeredCount / teams.length) + 1) : 1;

  // Start the 2D Grand Prix
  const handleStartRace = () => {
    clearPendingTimers();
    const partitioned = partitionQuestionsForGame(activeQuiz?.questions || [], teams.length);
    const balanced = prepareBalancedQuestions(partitioned.regularQuestions || [], teams.length);
    setGameQuestions(balanced);
    setJokerPool(partitioned.jokerVault || []);
    setUsedJokerIds([]);
    setTeamJokersUsed({});
    setActiveJokerQuestion(null);
    setIsCurrentQuestionJoker(false);

    setTeams(prev =>
      prev.map(t => ({
        ...t,
        score: 0,
        distance: 0,
        nitroCount: 0,
        topSpeedKmh: 220,
        streak: 0,
        penalty: null,
      }))
    );
    setTurn(0);
    setQIndex(0);
    setAnsweredCount(0);
    setBoostingTeamIdx(null);
    setLastBoostBanner(null);
    playRaceAudio('rev', settings.sfxVolume ?? 0.8);
    startMusic();
    setStage('arena');
  };

  // Trigger regular question for active team
  const triggerRegularQuestion = useCallback(() => {
    setActiveJokerQuestion(null);
    setIsCurrentQuestionJoker(false);
    setLastBoostBanner(null);
    setBoostingTeamIdx(null);
    playSfx('whoosh-slide');
    setStage('question');
  }, [playSfx]);

  // Trigger Joker question for active team
  const triggerJokerQuestion = useCallback(() => {
    if ((teamJokersUsed[activeTeamIdx] || 0) >= 1) return;
    const drawn = drawJokerForTeam(jokerPool, usedJokerIds, questions.slice(0, qIndex + 1));
    if (!drawn) return;
    setUsedJokerIds(prev => [...prev, drawn.vaultIndex]);
    setTeamJokersUsed(prev => ({ ...prev, [activeTeamIdx]: (prev[activeTeamIdx] || 0) + 1 }));
    setActiveJokerQuestion(drawn.question);
    setIsCurrentQuestionJoker(true);
    setLastBoostBanner(null);
    setBoostingTeamIdx(null);
    playSfx('boxOpen');
    setStage('question');
  }, [activeTeamIdx, jokerPool, usedJokerIds, teamJokersUsed, playSfx, questions, qIndex]);

  // Toggle between bright Daytime Grand Prix and Floodlit Night Grand Prix
  const toggleTimeOfDay = useCallback(() => {
    setTimeOfDay(prev => (prev === 'day' ? 'night' : 'day'));
  }, []);

  // Swap question in-place without repeating already-answered questions
  const handleSwapQuestion = useCallback(() => {
    if (isCurrentQuestionJoker) {
      const drawn = drawJokerForTeam(jokerPool, usedJokerIds, questions.slice(0, qIndex + 1));
      if (drawn) {
        setUsedJokerIds(prev => [...prev, drawn.vaultIndex]);
        setActiveJokerQuestion(drawn.question);
      }
      return;
    }
    const { updatedList, newIndex } = swapQuestionInList(questions, qIndex, activeQuiz?.questions || []);
    setGameQuestions(updatedList);
    setQIndex(newIndex);
  }, [isCurrentQuestionJoker, jokerPool, usedJokerIds, questions, qIndex, activeQuiz?.questions]);

  const handleDeleteCurrentQuestion = useCallback(() => {
    if (!activeQuiz) return;
    const curr = isCurrentQuestionJoker ? activeJokerQuestion : questions[qIndex];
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
    if (isCurrentQuestionJoker) {
      setJokerPool(prev => prev.filter((q: any) => q !== curr && (!curr.id || q.id !== curr.id)));
      setIsCurrentQuestionJoker(false);
      setActiveJokerQuestion(null);
    }
    const pool = nextList.length > 0 ? nextList : updatedMaster;
    if (pool.length === 0) {
      setStage('arena');
      return;
    }
    setQIndex(qIndex % pool.length);
  }, [activeQuiz, isCurrentQuestionJoker, activeJokerQuestion, questions, qIndex, gameQuestions, setActiveQuiz]);

  // Execute the 2D Nitro Boost with a determined tier
  const applyNitroBoostReward = (tier: NitroTier, reasonLabel: string, gearNumber: number) => {
    let basePoints = 150;
    let baseMeters = 30;
    let speedKmh = 305;

    if (tier === 'overdrive') {
      basePoints = 250;
      baseMeters = 50;
      speedKmh = 385;
      playRaceAudio('nitro_max', settings.sfxVolume ?? 0.8);
      playPraise();
      playSfx('applause');
    } else if (tier === 'super') {
      basePoints = 200;
      baseMeters = 40;
      speedKmh = 345;
      playRaceAudio('nitro_super', settings.sfxVolume ?? 0.8);
      playPraise();
    } else {
      basePoints = 150;
      baseMeters = 30;
      speedKmh = 305;
      playRaceAudio('nitro_normal', settings.sfxVolume ?? 0.8);
      playPraise();
    }

    const isHalf = activeTeam?.penalty === 'half_points';
    const nextStreak = Math.min(4, (activeTeam?.streak || 0) + 1);
    const jokerMult = isCurrentQuestionJoker ? 2 : 1;
    const rawPoints = basePoints * jokerMult;
    const rawMeters = baseMeters * jokerMult;
    const earnedPoints = isHalf ? Math.round(rawPoints / 2) : rawPoints;
    const earnedMeters = isHalf ? Math.round(rawMeters / 2) : rawMeters;

    const updatedTeams = teams.map((t, idx) => {
      if (idx !== activeTeamIdx) return t;
      return {
        ...t,
        score: t.score + earnedPoints,
        distance: Math.min(targetDistance, t.distance + earnedMeters),
        nitroCount: t.nitroCount + (tier === 'overdrive' ? 2 : 1),
        topSpeedKmh: Math.max(t.topSpeedKmh, speedKmh),
        streak: nextStreak,
        penalty: isHalf ? null : t.penalty,
      };
    });

    setTeams(updatedTeams);
    setBoostingTeamIdx(activeTeamIdx);
    setBoostingTier(tier);
    setLastBoostBanner({
      teamName: activeTeam?.name || '',
      teamColor: activeTeam?.color || '#F59E0B',
      tier,
      gearNumber,
      points: earnedPoints,
      meters: earnedMeters,
      reasonLabel,
    });

    // Return to 2D Arena view immediately so students watch the 2D Formula car sprint along the circuit!
    setStage('arena');

    const reachedFinish = updatedTeams[activeTeamIdx]?.distance >= targetDistance;
    scheduleTimer(() => {
      setBoostingTeamIdx(null);
      if (reachedFinish) {
        finishRace(updatedTeams);
      } else {
        advanceTurnAndPersist(updatedTeams, false);
      }
    }, 1550);
  };

  // Handle Student Cylinder Choice (1, 2, or 3) in 'team_cylinder_pick' mode
  const handlePickNitroCylinder = (cylinderIdx: number) => {
    if (isNitroLocked) return;
    setIsNitroLocked(true);
    setSelectedCylinderIdx(cylinderIdx);
    const chosenTier = shuffledCylinders[cylinderIdx] || 'super';
    const gearNumber = chosenTier === 'overdrive' ? 3 : chosenTier === 'super' ? 2 : 1;
    const label = `اختيار الفريق للأسطوانة رقم (${cylinderIdx + 1})`;
    scheduleTimer(() => {
      applyNitroBoostReward(chosenTier, label, gearNumber);
    }, 550);
  };

  // Handle question result from QuestionStage
  const handleQuestionFinish = (res: 'correct' | 'wrong' | 'skip') => {
    if (res === 'correct') {
      playSfx('correct');
      const nextStreak = Math.min(4, (activeTeam?.streak || 0) + 1);

      if (nitroRewardMode === 'auto_streak') {
        const autoTier: NitroTier =
          nextStreak >= 3 ? 'overdrive' : nextStreak === 2 ? 'super' : 'normal';
        const gearNum = Math.min(3, nextStreak);
        const streakReason =
          nextStreak >= 3
            ? `الناقل الثالث التلقائي (سلسلة ${nextStreak} إجابات صحيحة متتالية 🔥)`
            : nextStreak === 2
            ? `الناقل الثاني التلقائي (إجابتان صحيحتان على التوالي ⚡)`
            : `الناقل الأول التلقائي (انطلاقة نيترو قياسية 🏎️)`;
        applyNitroBoostReward(autoTier, streakReason, gearNum);
      } else {
        const pool: NitroTier[] = ['normal', 'super', 'overdrive'];
        for (let i = pool.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [pool[i], pool[j]] = [pool[j], pool[i]];
        }
        setShuffledCylinders(pool);
        setSelectedCylinderIdx(null);
        setIsNitroLocked(false);
        setStage('nitro_challenge');
      }
    } else if (res === 'wrong') {
      playSfx('wrong');
      playRaceAudio('sputter', settings.sfxVolume ?? 0.8);
      const updatedWrongTeams = teams.map((t, idx) =>
        idx === activeTeamIdx
          ? {
              ...t,
              streak: 0,
              score: isCurrentQuestionJoker ? t.score - 50 : t.score,
            }
          : t
      );
      advanceTurnAndPersist(updatedWrongTeams, false);
    } else {
      advanceTurnAndPersist(teams, true);
    }
  };

  const advanceTurnAndPersist = (latestTeams: FormulaTeam[], wasSkippedTurn = false) => {
    let updatedList = questions;
    let nextQ = qIndex;
    let nextAnswered = answeredCount;

    if (wasSkippedTurn) {
      if (!isCurrentQuestionJoker) {
        const swapped = swapQuestionInList(questions, qIndex, activeQuiz?.questions || []);
        updatedList = swapped.updatedList;
        nextQ = swapped.newIndex;
        setGameQuestions(updatedList);
      }
    } else {
      nextAnswered = isCurrentQuestionJoker ? answeredCount : answeredCount + 1;
      nextQ = isCurrentQuestionJoker ? qIndex : qIndex + 1;
    }

    let candidateTurn = turn + 1;
    let updatedTeams = [...latestTeams];
    let guard = 0;
    while (updatedTeams.length > 0 && guard < updatedTeams.length) {
      const candidateIdx = candidateTurn % updatedTeams.length;
      if (updatedTeams[candidateIdx]?.penalty === 'freeze') {
        updatedTeams[candidateIdx] = { ...updatedTeams[candidateIdx], penalty: null };
        candidateTurn++;
        guard++;
      } else {
        break;
      }
    }
    setTeams(updatedTeams);

    setAnsweredCount(nextAnswered);
    setQIndex(nextQ);
    setTurn(candidateTurn);
    setActiveJokerQuestion(null);
    setIsCurrentQuestionJoker(false);

    if (!wasSkippedTurn && nextAnswered >= totalPlayable && totalPlayable > 0) {
      finishRace(updatedTeams);
      return;
    }

    saveActiveSession({
      gameType: 'formula3d',
      gameTitle: 'سباق الفورمولا والنيترو 2D',
      route: '/formula3d',
      quiz: activeQuiz,
      currentQuestionIndex: nextQ,
      totalQuestions: updatedList.length,
      players: updatedTeams.map(t => ({ name: t.name, score: t.score, color: t.color })),
      customData: {
        teams: updatedTeams,
        gameQuestions: updatedList,
        turn: candidateTurn,
        qIndex: nextQ,
        answeredCount: nextAnswered,
        targetDistance,
      },
    });
    setStage('arena');
  };

  const finishRace = (finalTeamsList = teams) => {
    clearPendingTimers();
    clearActiveSession();
    setBoostingTeamIdx(null);
    const playersForSave = finalTeamsList.map(t => ({
      name: t.name,
      score: t.score,
      color: t.color,
    }));
    saveSession({ quizName: activeQuiz.name, mode: 'formula3d', players: playersForSave }).catch(() => {});
    playSfx('applause');
    setBurst(b => b + 1);
    setStage('results');
  };

  const handleSetPenalty = (idxOrName: number | string, pen: TeamPenalty) => {
    const idx =
      typeof idxOrName === 'number'
        ? idxOrName
        : teams.findIndex(t => t.id === String(idxOrName) || t.name === String(idxOrName));
    if (idx >= 0) {
      if (pen === 'freeze' && idx === activeTeamIdx) {
        const cleaned = teams.map((t, i) => (i === idx ? { ...t, penalty: null } : t));
        setStage('arena');
        advanceTurnAndPersist(cleaned, true);
        return;
      }
      setTeams(prev => {
        const next = [...prev];
        next[idx] = { ...next[idx], penalty: pen };
        return next;
      });
    }
  };

  const handleExpelTeam = (idxOrName: number | string) => {
    const idx =
      typeof idxOrName === 'number'
        ? idxOrName
        : teams.findIndex(t => t.id === String(idxOrName) || t.name === String(idxOrName));
    if (idx < 0 || teams.length <= 1) return;
    const next = teams.filter((_, i) => i !== idx);
    setTeams(next);
    if (next.length <= 1) {
      finishRace(next);
      return;
    }
    if (idx === activeTeamIdx) {
      setStage('arena');
      setTurn(prev => prev % next.length);
    } else if (idx < activeTeamIdx) {
      setTurn(prev => Math.max(0, prev - 1) % next.length);
    }
  };

  const handleAdjustScore = (idxOrName: number | string, delta: number) => {
    const idx =
      typeof idxOrName === 'number'
        ? idxOrName
        : teams.findIndex(t => t.id === String(idxOrName) || t.name === String(idxOrName));
    if (idx >= 0) {
      setTeams(prev => {
        const next = [...prev];
        next[idx] = { ...next[idx], score: next[idx].score + delta };
        return next;
      });
    }
  };

  const handleAdjustStreak = (idxOrName: number | string, delta: number) => {
    const idx =
      typeof idxOrName === 'number'
        ? idxOrName
        : teams.findIndex(t => t.id === String(idxOrName) || t.name === String(idxOrName));
    if (idx >= 0) {
      setTeams(prev => {
        const next = [...prev];
        const nextStreak = delta < -50 ? 0 : Math.min(4, Math.max(0, (next[idx].streak || 0) + delta));
        const distStep = delta > 0 ? 30 * delta : 0;
        next[idx] = {
          ...next[idx],
          streak: nextStreak,
          distance: Math.min(targetDistance, next[idx].distance + distStep),
        };
        return next;
      });
    }
  };

  const stageTeams: QuestionStageTeam[] = useMemo(
    () =>
      teams.map(t => ({
        id: t.id,
        name: t.name,
        score: t.score,
        color: t.color,
        penalty: t.penalty,
        streak: t.streak || 0,
      })),
    [teams]
  );

  const canUseJoker =
    Array.isArray(jokerPool) &&
    jokerPool.length > usedJokerIds.length &&
    (teamJokersUsed[activeTeamIdx] || 0) < 1;

  if (!activeQuiz) return null;

  // -------------------------------------------------------------
  // VIEW 1: SETUP STAGE
  // -------------------------------------------------------------
  if (stage === 'setup') {
    return (
      <div className="min-h-full p-4 md:p-6 flex flex-col items-center justify-center max-w-5xl mx-auto">
        <div className="w-full flex items-center justify-between gap-4 mb-4 flex-wrap">
          <div className="flex items-center gap-3.5">
            <div
              className="w-13 h-13 rounded-2xl flex items-center justify-center text-white tile-shadow border border-red-400/50 shadow-red-500/20 shrink-0"
              style={{ background: 'linear-gradient(135deg, #EF4444, #F59E0B)' }}
            >
              <Icon name="Zap" size={28} />
            </div>
            <div className="text-right">
              <h1 className="font-display text-2xl md:text-4xl font-black text-[rgb(var(--c-text))] leading-tight">
                سباق الفورمولا والنيترو 🏎️🔥
              </h1>
              <p className="text-xs md:text-sm text-[rgb(var(--c-muted))] font-medium">
                {activeQuiz.name} · حلبة سباق 2D خفيفة وسريعة مع سيارات فورمولا وشحن النيترو
              </p>
            </div>
          </div>
          <Btn variant="outline" size="md" onClick={() => nav('/games', { replace: true })}>
            <Icon name="ArrowRight" size={16} /> رجوع للألعاب
          </Btn>
        </div>

        <div className="w-full surface rounded-3xl border-2 border-[rgb(var(--c-border))] p-5 md:p-6 shadow-md space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* Column 1: Team Presets, Car Count & Track Length */}
            <div className="space-y-4">
              <TeamCategorySelector
                label="تصنيف فرق المتسابقين:"
                value={namingCategory}
                options={[
                  { id: 'boys', label: 'مجموعات أولاد 👦', icon: 'Shield' },
                  { id: 'girls', label: 'مجموعات بنات 👧', icon: 'Sparkles' },
                  { id: 'colors', label: 'فرق الفورمولا 🏎️', icon: 'Palette' },
                  { id: 'boys_ind', label: 'تحدي فردي ⚡', icon: 'User' },
                ]}
                onChange={id => setNamingCategory(id as NamingCategory)}
                onShuffleNames={handleShuffleNames}
                previewNames={teams.map(t => t.name)}
                accent="red"
                columnsClass="grid grid-cols-2 gap-2"
                compact
              />

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-sm font-bold text-[rgb(var(--c-muted))]">عدد سيارات السباق (2 – 6):</label>
                  <span className="font-display font-black text-xl text-red-400 tabular-nums">{teamCount} سيارات</span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {[2, 3, 4, 5, 6].map(num => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setTeamCount(num)}
                      className={`py-2 rounded-xl text-xs sm:text-sm font-black transition-all cursor-pointer border-2 tabular-nums ${
                        teamCount === num
                          ? 'bg-red-500 text-white border-red-300 shadow-sm'
                          : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                      }`}
                    >
                      {num}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-[rgb(var(--c-muted))] mb-1.5 text-right">
                  مسافة الحلبة حتى خط النهاية:
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { dist: 150, label: 'سريع (150م)' },
                    { dist: 200, label: 'قياسي (200م)' },
                    { dist: 300, label: 'ماراثون (300م)' },
                  ].map(opt => (
                    <button
                      key={opt.dist}
                      type="button"
                      onClick={() => setTargetDistance(opt.dist)}
                      className={`py-2.5 px-2 rounded-2xl border-2 text-center transition-all cursor-pointer font-display tabular-nums ${
                        targetDistance === opt.dist
                          ? 'border-amber-400 bg-amber-500/15 text-amber-300 font-black'
                          : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                      }`}
                    >
                      <div className="text-xs sm:text-sm font-bold whitespace-nowrap">{opt.label}</div>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Column 2: Nitro Mode & Timer */}
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-[rgb(var(--c-muted))] mb-1.5 text-right">
                  آلية احتساب النيترو ودفع السيارة:
                </label>
                <div className="grid grid-cols-1 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setNitroRewardMode('auto_streak')}
                    className={`p-3 rounded-2xl border-2 text-right transition-all cursor-pointer ${
                      nitroRewardMode === 'auto_streak'
                        ? 'border-emerald-400 bg-emerald-500/15 text-[rgb(var(--c-text))] shadow-sm'
                        : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                    }`}
                  >
                    <div className="font-display font-black text-sm text-emerald-400 mb-0.5">
                      ⚡ ناقل السرعات التلقائي العادل (موصى به)
                    </div>
                    <div className="text-xs leading-relaxed opacity-90">
                      تنطلق السيارة تلقائياً فور الإجابة الصحيحة، وتزداد القوة مع سلسلة التوالي (+30م / +40م / +50م).
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setNitroRewardMode('team_cylinder_pick')}
                    className={`p-3 rounded-2xl border-2 text-right transition-all cursor-pointer ${
                      nitroRewardMode === 'team_cylinder_pick'
                        ? 'border-amber-400 bg-amber-500/15 text-[rgb(var(--c-text))] shadow-sm'
                        : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                    }`}
                  >
                    <div className="font-display font-black text-sm text-amber-400 mb-0.5">
                      🎁 اختيار الفريق لأسطوانة الحظ (1 أو 2 أو 3)
                    </div>
                    <div className="text-xs leading-relaxed opacity-90">
                      بعد الإجابة الصحيحة يختار الفريق رقم الأسطوانة لكشف قوة النيترو المخبأة بداخلها.
                    </div>
                  </button>
                </div>
              </div>

              <GameSetupTimerSection />
            </div>
          </div>

          <div className="pt-2 border-t border-[rgb(var(--c-border))] flex items-center gap-3">
            <Btn
              size="lg"
              className="flex-1 justify-center text-lg font-display font-black gap-2 py-3.5 bg-gradient-to-r from-red-600 via-orange-500 to-amber-500 text-white border-b-[3px] border-red-900"
              onClick={handleStartRace}
            >
              <Icon name="Zap" size={22} />
              <span>تشغيل المحركات والانطلاق إلى الحلبة 🏎️</span>
            </Btn>
          </div>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW 2: RESULTS / PODIUM STAGE
  // -------------------------------------------------------------
  if (stage === 'results') {
    const formattedPlayers = teams.map(t => ({
      id: t.id,
      name: t.name,
      score: t.score,
      color: t.color,
      penalty: t.penalty,
    }));

    const fastestCar = [...teams].sort((a, b) => b.topSpeedKmh - a.topSpeedKmh)[0];

    return (
      <div className="min-h-full flex flex-col justify-between">
        <Confetti trigger={burst} />
        <Leaderboard
          players={formattedPlayers}
          burst={burst}
          title="🏁 منصة تتويج سباق الفورمولا والنيترو"
          onReplay={handleStartRace}
          onExit={() => nav('/games', { replace: true })}
        />
        {fastestCar && (
          <div className="max-w-md mx-auto mb-6 p-3 rounded-2xl surface border border-amber-400/40 text-center text-xs font-bold text-amber-300 flex items-center justify-center gap-2">
            <span>🏎️ أسرع سيارة على الحلبة:</span>
            <span className="font-display font-black text-[rgb(var(--c-text))]">{fastestCar.name}</span>
            <span className="tabular-nums">({fastestCar.topSpeedKmh} كم/س)</span>
          </div>
        )}
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW 3: ACTIVE QUESTION STAGE
  // -------------------------------------------------------------
  if (stage === 'question' && currentQuestion) {
    return (
      <div className="relative flex-1 flex flex-col w-full h-full overflow-hidden bg-[rgb(var(--c-bg))]">
        <QuestionStage
          key={`f1-q-${qIndex}-${turn}-${isCurrentQuestionJoker ? 'joker' : 'reg'}`}
          question={currentQuestion}
          badge={
            isCurrentQuestionJoker
              ? `🃏 جوكر الفورمولا المضاعف (2x) · سيارة: ${activeTeam?.name}`
              : `🏎️ سؤال شحن النيترو · سيارة: ${activeTeam?.name} (${activeTeam?.distance}/${targetDistance} م)`
          }
          finishLabel="تأكيد النتيجة"
          timer={typeof settings?.quizTimer === 'number' && settings.quizTimer > 0 ? settings.quizTimer : 30}
          teams={stageTeams}
          activeTeamIndex={activeTeamIdx}
          onSetPenalty={handleSetPenalty}
          onAdjustScore={handleAdjustScore}
          onAdjustStreak={handleAdjustStreak}
          onExpelTeam={handleExpelTeam}
          onSwapQuestion={handleSwapQuestion}
          onDeleteQuestion={handleDeleteCurrentQuestion}
          onEndQuiz={() => finishRace(teams)}
          onFinish={handleQuestionFinish}
        />
      </div>
    );
  }

  // -------------------------------------------------------------
  // VIEW 4: ULTRA-LIGHTWEIGHT 2D FORMULA RACING ARENA ('arena' | 'nitro_challenge')
  // -------------------------------------------------------------
  return (
    <div className="h-full w-full flex flex-col p-1.5 sm:p-2.5 gap-1.5 sm:gap-2 overflow-hidden bg-[rgb(var(--color-bg))]">
      <GameplayHeaderPortal>
        <div className="w-full min-w-0 flex flex-col items-center gap-0.5">
          {/* Row 1: ScoreStrip + Progress + Controls */}
          <div className="header-scroll w-full flex items-center justify-center flex-nowrap gap-1.5 overflow-x-auto">
            <ScoreStrip
              compact
              players={teams}
              onSetPenalty={handleSetPenalty}
              onAdjustScore={handleAdjustScore}
              onAdjustStreak={handleAdjustStreak}
              onExpel={handleExpelTeam}
              activePlayerIndex={activeTeamIdx}
            />
            <GameProgressBar
              compact
              answered={answeredCount}
              total={totalPlayable}
              round={currentRound}
              totalRounds={rounds}
            />
            <button
              type="button"
              onClick={() =>
                setNitroRewardMode(m => (m === 'auto_streak' ? 'team_cylinder_pick' : 'auto_streak'))
              }
              className="px-2 py-0.5 min-h-[26px] rounded-lg surface2 hover:border-emerald-400 text-emerald-400 border border-[rgb(var(--c-border))] cursor-pointer whitespace-nowrap font-display font-bold text-[10px] shrink-0"
              title="تغيير آلية احتساب النيترو (تلقائي حسب السلسلة / اختيار أسطوانة 1-2-3)"
            >
              {nitroRewardMode === 'auto_streak' ? '⚡ تلقائي' : '🎁 أسطوانة'}
            </button>
            <button
              type="button"
              onClick={toggleTimeOfDay}
              className="px-2 py-0.5 min-h-[26px] rounded-lg surface2 hover:border-amber-400 text-amber-400 border border-[rgb(var(--c-border))] cursor-pointer whitespace-nowrap font-display font-bold text-[10px] shrink-0"
              title="تبديل إضاءة الحلبة (نهار / ليل)"
            >
              {timeOfDay === 'day' ? '☀️ نهار' : '🌃 ليل'}
            </button>
            <button
              type="button"
              onClick={() => finishRace(teams)}
              className="px-2 py-0.5 min-h-[26px] rounded-lg surface2 hover:bg-red-500/20 text-amber-300 hover:text-red-400 border border-amber-500/50 cursor-pointer whitespace-nowrap font-display font-black text-[10px] inline-flex items-center gap-1 shrink-0"
            >
              <Icon name="Trophy" size={11} />
              <span>إنهاء</span>
            </button>
            <GameResetButton compact onReset={() => setStage('setup')} />
          </div>

          {/* Row 2: Boost Result Toast */}
          {lastBoostBanner && stage === 'arena' && (
            <div className="on-dark px-2.5 py-0.5 rounded-lg border border-amber-400/80 text-center bg-slate-900 max-w-full truncate text-[10px] sm:text-[11px] font-display font-bold text-amber-300">
              <span className="text-white font-black ml-1.5">
                {lastBoostBanner.tier === 'overdrive'
                  ? '🔥 نيترو خارق!'
                  : lastBoostBanner.tier === 'super'
                  ? '⚡ تيربو مزدوج!'
                  : '🏎️ نيترو قياسي!'}
              </span>
              <span className="tabular-nums">
                {lastBoostBanner.teamName} · +{lastBoostBanner.points} ن · +{lastBoostBanner.meters} م
              </span>
            </div>
          )}
        </div>
      </GameplayHeaderPortal>

      {/* Right & Left Smartboard Edge Controls */}
      {stage === 'arena' ? (
        <DualSideGameDock
          activeTeamName={activeTeam?.name}
          activeTeamColor={activeTeam?.color}
          onStartQuestion={triggerRegularQuestion}
          startLabel="سؤال 🏎️"
          showJoker={canUseJoker}
          onJoker={triggerJokerQuestion}
          jokerLabel="جوكر 2x"
          extraActions={[
            {
              label: timeOfDay === 'day' ? 'ليل 🌃' : 'نهار ☀️',
              icon: timeOfDay === 'day' ? 'Moon' : 'Sun',
              onClick: toggleTimeOfDay,
            },
          ]}
        />
      ) : (
        <DualSideGameDock
          activeTeamName={activeTeam?.name}
          activeTeamColor={activeTeam?.color}
          onStartQuestion={() => handlePickNitroCylinder(0)}
          startLabel="أسطوانة 1 🔥"
          extraActions={[
            {
              label: 'أسطوانة 2 ⚡',
              icon: 'Zap',
              onClick: () => handlePickNitroCylinder(1),
            },
            {
              label: 'أسطوانة 3 🚀',
              icon: 'Award',
              onClick: () => handlePickNitroCylinder(2),
            },
          ]}
        />
      )}

      {/* Center Full-Bleed Crisp 2D Formula Circuit (Zero WebGL, Zero Idle GPU Usage) */}
      <div className="flex-1 min-h-[135px] max-w-6xl mx-auto w-full">
        <Arena2DFormula
          teams={teams}
          activeTeamIdx={activeTeamIdx}
          targetDistance={targetDistance}
          timeOfDay={timeOfDay}
          boostingTeamIdx={boostingTeamIdx}
          boostTier={boostingTier}
          stage={stage === 'nitro_challenge' ? 'nitro_challenge' : 'arena'}
        />
      </div>

      {/* Bottom Action Dock */}
      <div className="shrink-0 max-w-5xl mx-auto w-full">
        {stage === 'nitro_challenge' ? (
          <div className="on-dark border-2 border-amber-400 rounded-2xl sm:rounded-3xl p-2.5 sm:p-3.5 shadow-xl text-center space-y-2 bg-slate-900">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-display font-black text-sm sm:text-base text-white">
                🎁 إجابة صحيحة لفريق{' '}
                <span
                  className="active-turn-name"
                  style={{ '--turn-color': activeTeam?.color || '#F59E0B' } as React.CSSProperties}
                >
                  «{activeTeam?.name}»
                </span>
                ! اختر أسطوانة النيترو (1 أو 2 أو 3):
              </span>
              <span className="text-xs font-display font-bold text-amber-300">
                150 أو 200 أو 250 نقطة
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {[0, 1, 2].map(cIdx => {
                const isChosen = selectedCylinderIdx === cIdx;
                const revealedTier = shuffledCylinders[cIdx];
                const showReveal = selectedCylinderIdx !== null;
                return (
                  <button
                    key={cIdx}
                    type="button"
                    disabled={isNitroLocked}
                    onClick={() => handlePickNitroCylinder(cIdx)}
                    className={`p-2 sm:p-3 rounded-2xl border-2 transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                      isChosen
                        ? 'border-amber-300 bg-amber-500/25 shadow-lg'
                        : 'border-slate-600 bg-slate-800 hover:border-cyan-400'
                    }`}
                  >
                    <div className="font-display font-black text-sm sm:text-base text-white">
                      🛢️ الأسطوانة ({cIdx + 1})
                    </div>
                    {showReveal ? (
                      <div
                        className={`text-xs sm:text-sm font-display font-black ${
                          revealedTier === 'overdrive'
                            ? 'text-amber-300'
                            : revealedTier === 'super'
                            ? 'text-cyan-300'
                            : 'text-slate-300'
                        }`}
                      >
                        {revealedTier === 'overdrive'
                          ? '🔥 نيترو خارق (+250ن / +50م)'
                          : revealedTier === 'super'
                          ? '⚡ سوبر تيربو (+200ن / +40م)'
                          : '🏎️ نيترو قياسي (+150ن / +30م)'}
                      </div>
                    ) : (
                      <div className="text-[11px] font-bold text-slate-300">
                        اضغط للاختيار
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <div
            className="surface active-turn-team border rounded-2xl sm:rounded-3xl p-2.5 sm:p-3.5 shadow-md flex flex-col sm:flex-row items-center justify-between gap-2.5"
            style={{ '--turn-color': activeTeam?.color || '#EF4444' } as React.CSSProperties}
          >
            <div className="flex items-center gap-2.5 min-w-0 w-full sm:w-auto justify-center sm:justify-start">
              <div
                className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center text-white font-black shrink-0 shadow-sm"
                style={{ backgroundColor: activeTeam?.color }}
              >
                <Icon name="Zap" size={20} />
              </div>
              <div className="min-w-0 text-right">
                <div className="text-[11px] text-[rgb(var(--c-muted))] font-bold">الدور الحالي على خط الانطلاق:</div>
                <div className="font-display font-black text-sm sm:text-base text-[rgb(var(--c-text))] truncate tabular-nums">
                  <span
                    className="active-turn-name"
                    style={{ '--turn-color': activeTeam?.color || '#EF4444' } as React.CSSProperties}
                  >
                    {activeTeam?.name}
                  </span>{' '}
                  · {activeTeam?.distance} م من {targetDistance} م
                </div>
              </div>
            </div>

            <div className="flex items-center justify-center sm:justify-end gap-2 flex-wrap w-full sm:w-auto">
              {canUseJoker && (
                <button
                  type="button"
                  onClick={triggerJokerQuestion}
                  className="px-3.5 sm:px-4 py-2 sm:py-2.5 rounded-2xl bg-gradient-to-r from-amber-400 to-yellow-500 text-slate-950 font-display font-black text-xs sm:text-sm shadow-sm active:scale-95 transition-transform cursor-pointer whitespace-nowrap"
                >
                  🃏 جوكر النيترو المضاعف (2x)
                </button>
              )}

              <button
                type="button"
                onClick={triggerRegularQuestion}
                className="px-5 sm:px-6 py-2 sm:py-2.5 rounded-2xl text-white font-display font-black text-xs sm:text-base shadow-md active:scale-95 transition-transform cursor-pointer whitespace-nowrap border border-white/25"
                style={{ backgroundColor: activeTeam?.color || '#EF4444' }}
              >
                🏎️ ابدأ سؤال السيارة ({activeTeam?.name})
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
