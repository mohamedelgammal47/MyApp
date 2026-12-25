import { useState, useEffect, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuizSession, useAudio } from '../store';
import { MEDIA } from '../appData';
import { Btn, Icon } from '../components/ui';
import QuestionStage from '../components/QuestionStage';
import Leaderboard, { ScoreStrip, TeamPenalty } from '../components/Scoreboard';
import { updateQuiz, saveSession, shuffleQuestionChoices } from '../quizApi';
import { saveActiveSession, clearActiveSession } from '../lib/sessionRecovery';
import { GameSetupTimerSection } from '../components/QuestionTimerControls';
import { TeamCategorySelector, TeamCountSelector } from '../components/GameTeamSetup';
import { partitionQuestionsForGame, drawJokerForTeam, swapQuestionInList } from '../lib/jokerEngine';
import { prepareBalancedQuestions } from '../lib/attentionQuestionEngine';
import { cleanTeamName, generatePresetNames, getStandardNamingOptions, isIndividualCategory } from '../lib/teamPresets';
import DualSideGameDock from '../components/DualSideGameDock';
import GameResetButton from '../components/GameResetButton';
import GameProgressBar from '../components/GameProgressBar';
import { StartQuestionSelector } from '../components/StartQuestionSelector';
import { GameplayHeaderPortal } from '../components/GameplayHeaderPortal';

type NamingCategory = 'boys_groups' | 'girls_groups' | 'boys_ind' | 'girls_ind';
type BoardSize = 3 | 4 | 5;
type DurationMode = 'all_questions' | 'three' | 'single';

const TEAM_PALETTE = [
  { bg: '#1D6FE8', rim: '#1248A3' },
  { bg: '#D9264B', rim: '#991532' },
  { bg: '#059669', rim: '#046C4E' },
  { bg: '#D97706', rim: '#92400E' },
];

interface CircleCell {
  id: number;
  ownerIdx: number | null;
}

function getAllLinesOfThree(size: BoardSize): number[][] {
  const lines: number[][] = [];
  const dirs = [
    [0, 1],  // horizontal
    [1, 0],  // vertical
    [1, 1],  // diagonal down-right
    [1, -1], // diagonal down-left
  ];

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      for (const [dr, dc] of dirs) {
        const r2 = r + dr * 2;
        const c2 = c + dc * 2;
        if (r2 >= 0 && r2 < size && c2 >= 0 && c2 < size) {
          const i1 = r * size + c;
          const i2 = (r + dr) * size + (c + dc);
          const i3 = r2 * size + c2;
          lines.push([i1, i2, i3]);
        }
      }
    }
  }
  return lines;
}

export default function CircleConnect() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const { playSfx, startMusic, stopMusic } = useAudio();

  // Setup state
  const [stage, setStage] = useState<'setup' | 'board' | 'question' | 'results'>('setup');
  const [namingCategory, setNamingCategory] = useState<NamingCategory>('boys_groups');
  const [teamCount, setTeamCount] = useState<number>(2);
  const [boardSize, setBoardSize] = useState<BoardSize>(4);
  const [durationMode, setDurationMode] = useState<DurationMode>('all_questions');
  const [startQuestionNum, setStartQuestionNum] = useState<number>(1);
  const [teams, setTeams] = useState<string[]>(() => generatePresetNames('boys_groups', 2));

  // Gameplay state
  const [cells, setCells] = useState<CircleCell[]>([]);
  const [scores, setScores] = useState<number[]>([]);
  const [streaks, setStreaks] = useState<number[]>([]);
  const [penalties, setPenalties] = useState<Record<number, TeamPenalty>>({});
  const [usedJokers, setUsedJokers] = useState<Record<number, boolean>>({});
  const [turn, setTurn] = useState<number>(0);
  const [round, setRound] = useState<number>(1);
  const [selectedCellId, setSelectedCellId] = useState<number | null>(null);
  const [qIndex, setQIndex] = useState<number>(0);
  const [burst, setBurst] = useState<number>(0);
  const [claimedLineKeys, setClaimedLineKeys] = useState<string[]>([]);
  const [highlightedCells, setHighlightedCells] = useState<number[]>([]);
  const [lineNotice, setLineNotice] = useState<string | null>(null);

  // Question & Joker Pool
  const [gameQuestions, setGameQuestions] = useState<any[]>(() => activeQuiz?.questions || []);
  const [jokerVault, setJokerVault] = useState<any[]>([]);
  const [usedVaultIndices, setUsedVaultIndices] = useState<number[]>([]);
  const [activeQuestion, setActiveQuestion] = useState<any>(null);
  const [isJokerQuestion, setIsJokerQuestion] = useState<boolean>(false);

  const linesOfThree = useMemo(() => getAllLinesOfThree(boardSize), [boardSize]);

  useEffect(() => {
    if (!activeQuiz) nav('/', { replace: true });
  }, [activeQuiz, nav]);

  useEffect(() => () => stopMusic(), [stopMusic]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (stage === 'question') {
        e.preventDefault();
        setActiveQuestion(null);
        setSelectedCellId(null);
        setIsJokerQuestion(false);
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
  }, [stage]);

  const handleShuffleNames = () => {
    setTeams(prev =>
      generatePresetNames(namingCategory, teamCount, {
        shuffle: true,
        avoidSameAs: prev,
      })
    );
  };

  useEffect(() => {
    setTeams(generatePresetNames(namingCategory, teamCount));
  }, [namingCategory, teamCount]);

  // Restore session if arriving from ResumeSessionModal
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumed && resumed.gameType === 'circle-connect' && resumed.customData && activeQuiz) {
      const d = resumed.customData;
      if (Array.isArray(d.teams) && d.teams.length >= 2) setTeams(d.teams);
      if (d.boardSize === 3 || d.boardSize === 4 || d.boardSize === 5) setBoardSize(d.boardSize);
      if (d.durationMode === 'all_questions' || d.durationMode === 'three' || d.durationMode === 'single') {
        setDurationMode(d.durationMode);
      }
      if (typeof d.round === 'number' && d.round >= 1) setRound(d.round);
      if (Array.isArray(d.cells)) setCells(d.cells);
      if (Array.isArray(d.scores)) setScores(d.scores);
      if (Array.isArray(d.streaks)) setStreaks(d.streaks);
      if (Array.isArray(d.claimedLineKeys)) setClaimedLineKeys(d.claimedLineKeys);
      if (typeof d.turn === 'number') setTurn(d.turn);
      if (typeof resumed.currentQuestionIndex === 'number') setQIndex(resumed.currentQuestionIndex);
      const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], (d.teams || teams).length);
      setGameQuestions(prepareBalancedQuestions(partitioned.regularQuestions, (d.teams || teams).length));
      setJokerVault(partitioned.jokerVault);
      setStage('board');
      startMusic();
    }
  }, [loc.state, activeQuiz, startMusic]);

  if (!activeQuiz) return null;

  const questions = gameQuestions.length > 0 ? gameQuestions : (activeQuiz.questions || []);

  const players = teams.map((name, i) => ({
    id: `cc-${i}`,
    name,
    score: scores[i] || 0,
    color: TEAM_PALETTE[i % TEAM_PALETTE.length].bg,
    penalty: penalties[i] || null,
    streak: streaks[i] || 0,
  }));

  const buildInitialCells = (size: BoardSize): CircleCell[] =>
    Array.from({ length: size * size }, (_, id) => ({ id, ownerIdx: null }));

  const handleStart = () => {
    const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], teams.length);
    const balanced = prepareBalancedQuestions(partitioned.regularQuestions, teams.length);
    const initialCells = buildInitialCells(boardSize);
    const initialScores = Array(teams.length).fill(0);
    const initialStreaks = Array(teams.length).fill(0);
    const totalQ = balanced.length || (activeQuiz.questions || []).length || 1;
    const initialIdx = Math.max(0, Math.min(totalQ - 1, (startQuestionNum || 1) - 1));

    setGameQuestions(balanced);
    setJokerVault(partitioned.jokerVault);
    setUsedVaultIndices([]);
    setCells(initialCells);
    setScores(initialScores);
    setStreaks(initialStreaks);
    setPenalties({});
    setUsedJokers({});
    setClaimedLineKeys([]);
    setHighlightedCells([]);
    setLineNotice(null);
    setTurn(0);
    setRound(1);
    setQIndex(initialIdx);
    setSelectedCellId(null);
    setActiveQuestion(null);
    setIsJokerQuestion(false);
    setStage('board');
    playSfx('click');
    startMusic();
  };

  const finish = (finalScores?: number[], finalTeams?: string[]) => {
    clearActiveSession();
    const scoreArr = finalScores || scores;
    const teamArr = finalTeams || teams;
    const summaryPlayers = teamArr.map((name, i) => ({
      name,
      score: scoreArr[i] || 0,
      color: TEAM_PALETTE[i % TEAM_PALETTE.length].bg,
    }));
    saveSession({
      quizName: activeQuiz.name,
      mode: 'circle-connect',
      players: summaryPlayers,
    }).catch(() => {});
    playSfx(MEDIA.applause);
    setBurst(b => b + 1);
    setStage('results');
  };

  const openCircleQuestion = (cellId: number, useJoker = false) => {
    if (questions.length === 0) return;
    const cell = cells[cellId];
    if (!cell || cell.ownerIdx !== null) return;

    setSelectedCellId(cellId);
    if (useJoker && !usedJokers[turn]) {
      setUsedJokers(prev => ({ ...prev, [turn]: true }));
      const drawn = drawJokerForTeam(jokerVault, usedVaultIndices, questions.slice(0, qIndex + 1));
      if (drawn) {
        setUsedVaultIndices(prev => [...prev, drawn.vaultIndex]);
        setActiveQuestion(drawn.question);
      } else {
        setActiveQuestion(shuffleQuestionChoices(questions[qIndex % questions.length]));
      }
      setIsJokerQuestion(true);
    } else {
      setActiveQuestion(questions[qIndex % questions.length]);
      setIsJokerQuestion(false);
    }
    setLineNotice(null);
    setHighlightedCells([]);
    playSfx('click');
    setStage('question');
  };

  const triggerRandomOpenCircle = (useJoker = false) => {
    const openIds = cells.filter(c => c.ownerIdx === null).map(c => c.id);
    if (openIds.length === 0) return;
    const pick = openIds[Math.floor(Math.random() * openIds.length)];
    openCircleQuestion(pick, useJoker);
  };

  const advanceToNextTurn = (
    nextCells: CircleCell[],
    nextScores: number[],
    nextStreaks: number[],
    nextClaimedKeys: string[],
    nextQIdx: number,
    preserveNotice?: string | null
  ) => {
    const outOfQuestions = nextQIdx >= questions.length;
    const allClaimed = nextCells.every(c => c.ownerIdx !== null);

    if (outOfQuestions) {
      finish(nextScores);
      return;
    }

    let resolvedCells = nextCells;
    let resolvedClaimedKeys = nextClaimedKeys;
    let resolvedRound = round;
    let resolvedNotice = preserveNotice ?? null;

    if (allClaimed) {
      const canStartNextRound =
        durationMode === 'all_questions' ||
        (durationMode === 'three' && round < 3);

      if (!canStartNextRound) {
        finish(nextScores);
        return;
      }

      resolvedRound = round + 1;
      resolvedCells = buildInitialCells(boardSize);
      resolvedClaimedKeys = [];
      setRound(resolvedRound);
      setCells(resolvedCells);
      setClaimedLineKeys([]);
      setHighlightedCells([]);
      resolvedNotice = `اكتملت لوحة الجولة ${round}! انطلقت الجولة ${resolvedRound} بلوحة جديدة — جميع النقاط محفوظة`;
      if (!preserveNotice) {
        playSfx(MEDIA.applause);
      }
    }

    if (resolvedNotice) {
      setLineNotice(resolvedNotice);
    }

    let nextTurn = (turn + 1) % teams.length;
    if (penalties[nextTurn] === 'freeze') {
      setPenalties(prev => ({ ...prev, [nextTurn]: null }));
      nextTurn = (nextTurn + 1) % teams.length;
    }

    setTurn(nextTurn);
    setQIndex(nextQIdx);
    setSelectedCellId(null);
    setActiveQuestion(null);
    setStage('board');

    saveActiveSession({
      gameType: 'circle-connect',
      gameTitle: 'الدوائر المتصلة',
      route: '/circle-connect',
      quiz: activeQuiz,
      currentQuestionIndex: nextQIdx,
      totalQuestions: questions.length,
      players: teams.map((name, i) => ({
        name,
        score: nextScores[i] || 0,
        color: TEAM_PALETTE[i % TEAM_PALETTE.length].bg,
      })),
      customData: {
        teams,
        boardSize,
        durationMode,
        round: resolvedRound,
        cells: resolvedCells,
        scores: nextScores,
        streaks: nextStreaks,
        claimedLineKeys: resolvedClaimedKeys,
        turn: nextTurn,
      },
    });
  };

  const onAnswer = (res: 'correct' | 'wrong' | 'skip', isJk?: boolean) => {
    const activeIsJoker = Boolean(isJk || isJokerQuestion);
    setIsJokerQuestion(false);

    const isHalf = penalties[turn] === 'half_points';
    const nextQIdx = activeIsJoker ? qIndex : qIndex + 1;

    if (res === 'skip') {
      advanceToNextTurn(cells, scores, streaks, claimedLineKeys, nextQIdx);
      return;
    }

    const isWin = res === 'correct';
    let updatedCells = cells;
    const updatedScores = [...scores];
    const updatedStreaks = [...streaks];
    let updatedClaimedKeys = claimedLineKeys;
    let earnedNotice: string | null = null;

    if (isWin && selectedCellId !== null) {
      updatedCells = cells.map(c => (c.id === selectedCellId ? { ...c, ownerIdx: turn } : c));
      setCells(updatedCells);

      const nextStreak = Math.min(4, (updatedStreaks[turn] || 0) + 1);
      updatedStreaks[turn] = nextStreak;
      const streakBonus = (nextStreak - 1) * 5;
      let delta = 10 + streakBonus + (activeIsJoker ? 50 : 0);
      if (isHalf) delta = Math.round(delta / 2);

      // Check for newly completed lines of 3 consecutive circles owned by current team
      const newlyCompleted: number[][] = [];
      const newKeys: string[] = [];
      for (const line of linesOfThree) {
        const key = `${turn}:${line.join('-')}`;
        if (!claimedLineKeys.includes(key) && line.every(idx => updatedCells[idx]?.ownerIdx === turn)) {
          newlyCompleted.push(line);
          newKeys.push(key);
        }
      }

      if (newlyCompleted.length > 0) {
        const lineBonus = newlyCompleted.length * 30;
        delta += lineBonus;
        updatedClaimedKeys = [...claimedLineKeys, ...newKeys];
        setClaimedLineKeys(updatedClaimedKeys);
        const flatHighlight = Array.from(new Set(newlyCompleted.flat()));
        setHighlightedCells(flatHighlight);
        earnedNotice = `خط متصل! +${lineBonus} نقطة إضافية لـ ${cleanTeamName(teams[turn])}`;
        setLineNotice(earnedNotice);
        playSfx(MEDIA.applause);
      }

      updatedScores[turn] = (updatedScores[turn] || 0) + delta;
    } else {
      updatedStreaks[turn] = 0;
      if (activeIsJoker) {
        updatedScores[turn] = (updatedScores[turn] || 0) - 50;
      }
    }

    if (isHalf) {
      setPenalties(prev => ({ ...prev, [turn]: null }));
    }

    setScores(updatedScores);
    setStreaks(updatedStreaks);
    advanceToNextTurn(updatedCells, updatedScores, updatedStreaks, updatedClaimedKeys, nextQIdx, earnedNotice);
  };

  const handleSetPenalty = (target: number | string, pen: TeamPenalty) => {
    const idx = typeof target === 'number' ? target : teams.findIndex((t, i) => String(i) === String(target) || t === target);
    if (idx < 0) return;
    setPenalties(prev => ({ ...prev, [idx]: pen }));
  };

  const handleAdjustScore = (target: number | string, delta: number) => {
    const idx = typeof target === 'number' ? target : teams.findIndex((t, i) => String(i) === String(target) || t === target);
    if (idx < 0) return;
    setScores(prev => prev.map((s, i) => (i === idx ? s + delta : s)));
  };

  const handleAdjustStreak = (target: number | string, delta: number) => {
    const idx = typeof target === 'number' ? target : teams.findIndex((t, i) => String(i) === String(target) || t === target);
    if (idx < 0) return;
    setStreaks(prev => prev.map((s, i) => (i === idx ? Math.max(0, Math.min(4, s + delta)) : s)));
  };

  const handleExpelTeam = (target: number | string) => {
    const idx = typeof target === 'number' ? target : teams.findIndex((t, i) => String(i) === String(target) || `cc-${i}` === String(target) || t === target);
    if (idx < 0 || idx >= teams.length) return;

    const expelledName = cleanTeamName(teams[idx]);
    const nextTeams = teams.filter((_, k) => k !== idx);
    const nextScores = scores.filter((_, k) => k !== idx);
    const nextStreaks = streaks.filter((_, k) => k !== idx);
    const nextCells = cells.map(c => {
      if (c.ownerIdx === idx) return { ...c, ownerIdx: null };
      if (c.ownerIdx !== null && c.ownerIdx > idx) return { ...c, ownerIdx: c.ownerIdx - 1 };
      return c;
    });
    const nextClaimedKeys = claimedLineKeys
      .map(key => {
        const [ownerStr, coords] = key.split(':');
        const ownerNum = Number(ownerStr);
        if (ownerNum === idx) return null;
        if (ownerNum > idx) return `${ownerNum - 1}:${coords}`;
        return key;
      })
      .filter((k): k is string => k !== null);

    const nextPenalties: Record<number, TeamPenalty> = {};
    Object.entries(penalties).forEach(([k, v]) => {
      const num = Number(k);
      if (num < idx) nextPenalties[num] = v;
      else if (num > idx) nextPenalties[num - 1] = v;
    });
    const nextJokers: Record<number, boolean> = {};
    Object.entries(usedJokers).forEach(([k, v]) => {
      const num = Number(k);
      if (num < idx) nextJokers[num] = v;
      else if (num > idx) nextJokers[num - 1] = v;
    });

    setTeams(nextTeams);
    setScores(nextScores);
    setStreaks(nextStreaks);
    setCells(nextCells);
    setClaimedLineKeys(nextClaimedKeys);
    setHighlightedCells([]);
    setPenalties(nextPenalties);
    setUsedJokers(nextJokers);
    setIsJokerQuestion(false);
    setActiveQuestion(null);
    setSelectedCellId(null);
    setLineNotice(`🚫 تم استبعاد فريق (${expelledName}) وإخلاء دوائره من اللوحة.`);

    if (nextTeams.length <= 1) {
      setTurn(0);
      finish(nextScores, nextTeams);
      return;
    }

    if (turn === idx) {
      setTurn(idx % nextTeams.length);
      setStage('board');
    } else if (turn > idx) {
      setTurn(turn - 1);
    }
  };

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

  const handleDeleteCurrentQuestion = async () => {
    const curr = activeQuestion || questions[qIndex % (questions.length || 1)];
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
    if (nextList.length === 0) {
      finish();
      return;
    }
    setActiveQuestion(nextList[qIndex % nextList.length]);
  };

  // 1. SETUP VIEW
  if (stage === 'setup') {
    return (
      <div className="min-h-full p-4 md:p-6 flex flex-col items-center justify-center">
        <div className="w-full max-w-4xl flex items-center justify-between gap-4 mb-4 flex-wrap">
          <div className="flex items-center gap-3.5">
            <div
              className="w-13 h-13 rounded-full flex items-center justify-center text-white border-4 border-white/25 shrink-0"
              style={{
                backgroundColor: '#0284C7',
                boxShadow: '0 5px 0 0 #0369A1, 0 10px 18px rgba(0,0,0,0.22)',
              }}
            >
              <Icon name="Grid3x3" size={26} />
            </div>
            <div className="text-right">
              <h1 className="font-display text-2xl md:text-4xl text-[rgb(var(--c-text))] leading-tight">
                الدوائر المتصلة
              </h1>
              <p className="text-xs md:text-sm text-[rgb(var(--c-muted))] font-medium">
                اختر دائرة وأجب لتحجزها بلون فريقك · كوّن خطاً من 3 دوائر متصلة لتكسب +30 نقطة
              </p>
            </div>
          </div>
          <Btn variant="outline" size="md" onClick={() => nav('/games', { replace: true })}>
            <Icon name="ArrowRight" size={16} /> رجوع للألعاب
          </Btn>
        </div>

        <div className="w-full max-w-4xl surface rounded-3xl border-2 border-[rgb(var(--c-border))] p-5 md:p-6 shadow-md space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* Column 1: Teams & Count */}
            <div className="space-y-4">
              <TeamCategorySelector
                value={namingCategory}
                options={getStandardNamingOptions('groups')}
                onChange={id => setNamingCategory(id as NamingCategory)}
                onShuffleNames={handleShuffleNames}
                previewNames={teams}
                accent="blue"
              />

              <TeamCountSelector
                count={teamCount}
                onChange={setTeamCount}
                isIndividual={isIndividualCategory(namingCategory)}
                accent="blue"
                min={2}
                maxGroup={4}
                maxIndividual={4}
                presets={[2, 3, 4]}
                label={`عدد ${isIndividualCategory(namingCategory) ? 'الطلاب المتنافسين' : 'المجموعات المتنافسة'} (2 – 4):`}
              />
            </div>

            {/* Column 2: Board Size, Duration & Timer */}
            <div className="space-y-4">
              <div>
                <label className="block text-sm font-bold text-[rgb(var(--c-muted))] mb-2 text-right">
                  حجم لوحة الدوائر:
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { size: 3 as BoardSize, label: '3×3 (9)' },
                    { size: 4 as BoardSize, label: '4×4 (16)' },
                    { size: 5 as BoardSize, label: '5×5 (25)' },
                  ].map(opt => {
                    const active = boardSize === opt.size;
                    return (
                      <button
                        key={opt.size}
                        type="button"
                        onClick={() => setBoardSize(opt.size)}
                        className={`p-2.5 rounded-2xl border-2 font-display font-bold text-xs sm:text-sm cursor-pointer transition-all whitespace-nowrap tabular-nums ${
                          active
                            ? 'border-sky-500 bg-sky-500/15 text-[rgb(var(--c-text))] shadow-sm'
                            : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:border-sky-400/60'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-sm font-bold text-[rgb(var(--c-muted))] mb-2 text-right">
                  مدة الاختبار في اللعبة:
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'all_questions' as DurationMode, label: `كل الأسئلة (${questions.length})` },
                    { id: 'three' as DurationMode, label: '3 جولات' },
                    { id: 'single' as DurationMode, label: 'جولة واحدة' },
                  ].map(opt => {
                    const active = durationMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setDurationMode(opt.id)}
                        className={`p-2.5 rounded-2xl border-2 font-display font-bold text-xs sm:text-sm cursor-pointer transition-all whitespace-nowrap ${
                          active
                            ? 'border-sky-500 bg-sky-500/15 text-[rgb(var(--c-text))] shadow-sm'
                            : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:border-sky-400/60'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <StartQuestionSelector
                startQuestionNum={startQuestionNum}
                setStartQuestionNum={setStartQuestionNum}
                totalQuestions={questions.length}
              />

              <GameSetupTimerSection />
            </div>
          </div>

          <div className="pt-2 border-t border-[rgb(var(--c-border))] flex items-center gap-3">
            <Btn
              size="lg"
              disabled={questions.length === 0}
              onClick={handleStart}
              className="flex-1 justify-center text-lg font-display font-bold gap-2 py-3.5"
            >
              <Icon name="Play" size={22} /> بدء تحدي الدوائر
            </Btn>
          </div>
        </div>
      </div>
    );
  }

  // 2. RESULTS VIEW
  if (stage === 'results') {
    return (
      <Leaderboard
        players={players}
        burst={burst}
        title="نتائج تحدي الدوائر المتصلة"
        onReplay={handleStart}
        onExit={() => nav('/games', { replace: true })}
      />
    );
  }

  // 3. QUESTION VIEW
  if (stage === 'question' && activeQuestion) {
    return (
      <QuestionStage
        key={`cc-q-${qIndex}-${turn}-${selectedCellId}-${isJokerQuestion ? 'jk' : 'reg'}-${activeQuestion?.id || activeQuestion?.question || ''}`}
        question={activeQuestion}
        badge={`${cleanTeamName(teams[turn])} · دائرة رقم ${(selectedCellId ?? 0) + 1}${isJokerQuestion ? ' · 🃏 جوكر (+50 / -50)' : ''}`}
        finishLabel="تأكيد والعودة للوحة"
        timer={45}
        teams={players}
        isJoker={isJokerQuestion}
        activeTeamIndex={turn}
        onSetPenalty={handleSetPenalty}
        onAdjustScore={handleAdjustScore}
        onAdjustStreak={handleAdjustStreak}
        onExpelTeam={handleExpelTeam}
        onSwapQuestion={swapQuestion}
        onDeleteQuestion={handleDeleteCurrentQuestion}
        onEndQuiz={() => finish()}
        onFinish={(res, isJk) => onAnswer(res, isJk)}
      />
    );
  }

  // 4. MAIN CIRCLE BOARD VIEW
  const capturedCount = cells.filter(c => c.ownerIdx !== null).length;
  const totalCircles = cells.length;
  const activeTeamColor = TEAM_PALETTE[turn % TEAM_PALETTE.length];
  const activeTeamName = cleanTeamName(teams[turn]);

  // Identify all circles currently belonging to any completed 3-in-a-row line
  const completedLineCellIds = new Set<number>();
  for (const key of claimedLineKeys) {
    const [, coords] = key.split(':');
    if (coords) coords.split('-').forEach(id => completedLineCellIds.add(Number(id)));
  }

  return (
    <div className="h-full flex flex-col items-center justify-between p-2 sm:p-3 overflow-hidden select-none">
      <GameplayHeaderPortal>
        <div className="w-full min-w-0 flex flex-col items-center gap-0.5">
          {/* Row 1: ScoreStrip + Captured + Progress + End + Reset */}
          <div className="header-scroll w-full flex items-center justify-center flex-nowrap gap-1.5 overflow-x-auto">
            <ScoreStrip
              compact
              players={players}
              onSetPenalty={handleSetPenalty}
              onAdjustScore={handleAdjustScore}
              onAdjustStreak={handleAdjustStreak}
              onExpel={handleExpelTeam}
              activePlayerIndex={turn}
            />
            <span className="text-[10px] font-display font-bold text-sky-400 tabular-nums whitespace-nowrap shrink-0">
              محجوز {capturedCount}/{totalCircles}
            </span>
            <GameProgressBar
              compact
              answered={qIndex}
              total={questions.length}
              round={round}
              totalRounds={durationMode === 'single' ? 1 : durationMode === 'three' ? 3 : undefined}
            />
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

          {/* Row 2: Turn Indicator OR Line Notice */}
          <div className="w-full flex items-center justify-center gap-2 text-[11px] font-display truncate">
            {lineNotice ? (
              <span className="px-2.5 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/60 text-amber-300 font-black truncate">
                {lineNotice}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[rgb(var(--c-muted))] truncate">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/75"
                  style={{ backgroundColor: activeTeamColor.bg }}
                />
                <span>دور:</span>
                <span
                  dir="auto"
                  className="active-turn-name font-black"
                  style={{ color: activeTeamColor.bg, ['--turn-color' as any]: activeTeamColor.bg }}
                >
                  {activeTeamName}
                </span>
                <span className="hidden sm:inline">— اختر دائرة متاحة</span>
              </span>
            )}
          </div>
        </div>
      </GameplayHeaderPortal>

      {/* Center Tactile Circle Grid with SVG Connecting Lines */}
      <div className="flex-1 min-h-0 w-full flex items-center justify-center py-1">
        {(() => {
          const gapPct = boardSize === 3 ? 3.8 : boardSize === 4 ? 3.0 : 2.0;
          const cellSpan = (100 - (boardSize - 1) * gapPct) / boardSize;
          const getCenter = (cellId: number) => {
            const col = cellId % boardSize;
            const row = Math.floor(cellId / boardSize);
            // RTL grid places column 0 on the visual right
            const visCol = boardSize - 1 - col;
            return {
              x: visCol * (cellSpan + gapPct) + cellSpan / 2,
              y: row * (cellSpan + gapPct) + cellSpan / 2,
            };
          };

          // Build adjacent same-team connections (horizontal, vertical, and both diagonals)
          const adjacentPairs: { x1: number; y1: number; x2: number; y2: number; ownerIdx: number; key: string }[] = [];
          const dirs = [
            [0, 1],
            [1, 0],
            [1, 1],
            [1, -1],
          ];
          for (let r = 0; r < boardSize; r++) {
            for (let c = 0; c < boardSize; c++) {
              const idA = r * boardSize + c;
              const ownerA = cells[idA]?.ownerIdx;
              if (ownerA === null || ownerA === undefined) continue;
              for (const [dr, dc] of dirs) {
                const nr = r + dr;
                const nc = c + dc;
                if (nr >= 0 && nr < boardSize && nc >= 0 && nc < boardSize) {
                  const idB = nr * boardSize + nc;
                  if (cells[idB]?.ownerIdx === ownerA) {
                    const p1 = getCenter(idA);
                    const p2 = getCenter(idB);
                    adjacentPairs.push({
                      x1: p1.x,
                      y1: p1.y,
                      x2: p2.x,
                      y2: p2.y,
                      ownerIdx: ownerA,
                      key: `adj-${idA}-${idB}`,
                    });
                  }
                }
              }
            }
          }

          // Build completed 3-in-a-row golden highlight lines
          const winningSegments: { x1: number; y1: number; x2: number; y2: number; ownerIdx: number; key: string }[] = [];
          for (const key of claimedLineKeys) {
            const [ownerStr, coordsStr] = key.split(':');
            if (!coordsStr) continue;
            const ids = coordsStr.split('-').map(Number);
            if (ids.length >= 2) {
              const p1 = getCenter(ids[0]);
              const p2 = getCenter(ids[ids.length - 1]);
              winningSegments.push({
                x1: p1.x,
                y1: p1.y,
                x2: p2.x,
                y2: p2.y,
                ownerIdx: Number(ownerStr),
                key: `win-${key}`,
              });
            }
          }

          const outerW = boardSize === 3 ? 4.2 : boardSize === 4 ? 3.5 : 2.8;
          const mainW = boardSize === 3 ? 2.8 : boardSize === 4 ? 2.3 : 1.9;
          const coreW = boardSize === 3 ? 0.85 : boardSize === 4 ? 0.7 : 0.55;

          return (
            <div
              className={`relative aspect-square ${
                boardSize === 3
                  ? 'w-[min(56vh,84vw)] max-w-[440px]'
                  : boardSize === 4
                    ? 'w-[min(60vh,86vw)] max-w-[510px]'
                    : 'w-[min(62vh,88vw)] max-w-[540px]'
              }`}
            >
              {/* Connecting lines layer between adjacent same-team circles & completed 3-in-a-row chains */}
              {(adjacentPairs.length > 0 || winningSegments.length > 0) && (
                <svg
                  viewBox="0 0 100 100"
                  className="absolute inset-0 w-full h-full pointer-events-none z-0 overflow-visible"
                  aria-hidden="true"
                >
                  {adjacentPairs.map(seg => {
                    const pal = TEAM_PALETTE[seg.ownerIdx % TEAM_PALETTE.length];
                    return (
                      <g key={seg.key}>
                        <line
                          x1={seg.x1}
                          y1={seg.y1}
                          x2={seg.x2}
                          y2={seg.y2}
                          stroke={pal.rim}
                          strokeWidth={outerW}
                          strokeLinecap="round"
                          strokeOpacity={0.85}
                        />
                        <line
                          x1={seg.x1}
                          y1={seg.y1}
                          x2={seg.x2}
                          y2={seg.y2}
                          stroke={pal.bg}
                          strokeWidth={mainW}
                          strokeLinecap="round"
                        />
                        <line
                          x1={seg.x1}
                          y1={seg.y1}
                          x2={seg.x2}
                          y2={seg.y2}
                          stroke="rgba(255,255,255,0.72)"
                          strokeWidth={coreW}
                          strokeLinecap="round"
                        />
                      </g>
                    );
                  })}

                  {winningSegments.map(seg => {
                    const pal = TEAM_PALETTE[seg.ownerIdx % TEAM_PALETTE.length];
                    return (
                      <g key={seg.key}>
                        <line
                          x1={seg.x1}
                          y1={seg.y1}
                          x2={seg.x2}
                          y2={seg.y2}
                          stroke="#FBBF24"
                          strokeWidth={outerW + 1.6}
                          strokeLinecap="round"
                          strokeOpacity={0.65}
                        />
                        <line
                          x1={seg.x1}
                          y1={seg.y1}
                          x2={seg.x2}
                          y2={seg.y2}
                          stroke={pal.bg}
                          strokeWidth={mainW + 0.5}
                          strokeLinecap="round"
                        />
                        <line
                          x1={seg.x1}
                          y1={seg.y1}
                          x2={seg.x2}
                          y2={seg.y2}
                          stroke="#FEF3C7"
                          strokeWidth={coreW + 0.35}
                          strokeLinecap="round"
                        />
                      </g>
                    );
                  })}
                </svg>
              )}

              <div
                className={`relative z-10 w-full h-full grid items-center justify-items-center ${
                  boardSize === 3
                    ? 'grid-cols-3 gap-3 sm:gap-5'
                    : boardSize === 4
                      ? 'grid-cols-4 gap-2.5 sm:gap-4'
                      : 'grid-cols-5 gap-2 sm:gap-3'
                }`}
              >
                {cells.map(cell => {
                  const isClaimed = cell.ownerIdx !== null;
                  const ownerPalette = isClaimed ? TEAM_PALETTE[cell.ownerIdx! % TEAM_PALETTE.length] : null;
                  const ownerName = isClaimed ? cleanTeamName(teams[cell.ownerIdx!]) : '';
                  const isLineCircle = completedLineCellIds.has(cell.id);
                  const isFreshHighlight = highlightedCells.includes(cell.id);

                  return (
                    <button
                      key={cell.id}
                      type="button"
                      disabled={isClaimed}
                      onClick={() => openCircleQuestion(cell.id, false)}
                      className={`group relative w-full h-full aspect-square rounded-full flex flex-col items-center justify-center p-1.5 text-center transition-transform duration-150 select-none ${
                        isClaimed
                          ? 'cursor-default text-white'
                          : 'cursor-pointer hover:scale-[1.06] active:scale-95 active:translate-y-0.5 surface2 text-[rgb(var(--c-text))]'
                      } ${isFreshHighlight ? 'ring-4 ring-amber-300 animate-pop' : isLineCircle ? 'ring-2 ring-amber-400/80' : ''}`}
                      style={
                        isClaimed && ownerPalette
                          ? {
                              backgroundColor: ownerPalette.bg,
                              border: '4px solid rgba(255, 255, 255, 0.35)',
                              boxShadow: `0 7px 0 0 ${ownerPalette.rim}, 0 12px 20px rgba(0, 0, 0, 0.28)`,
                            }
                          : {
                              border: '3px solid rgb(var(--c-border))',
                              boxShadow: '0 6px 0 0 rgba(15, 23, 42, 0.32), 0 10px 18px rgba(0, 0, 0, 0.16)',
                            }
                      }
                      title={isClaimed ? `محجوزة لـ ${ownerName}` : `اختر الدائرة رقم ${cell.id + 1}`}
                    >
                      <div
                        className={`absolute inset-1.5 rounded-full border pointer-events-none ${
                          isClaimed ? 'border-white/25' : 'border-[rgb(var(--c-border))]/50'
                        }`}
                      />

                      {isClaimed ? (
                        <div className="relative z-10 flex flex-col items-center justify-center gap-0.5 px-1 min-w-0 max-w-full">
                          <Icon
                            name={isLineCircle ? 'Crown' : 'Check'}
                            size={boardSize === 3 ? 22 : boardSize === 4 ? 18 : 15}
                            strokeWidth={2.6}
                            className={isLineCircle ? 'text-amber-300 shrink-0' : 'text-white shrink-0'}
                          />
                          <span
                            dir="auto"
                            className={`font-display font-black leading-tight truncate max-w-full drop-shadow-[0_2px_0_rgba(0,0,0,0.28)] ${
                              boardSize === 3
                                ? 'text-xs sm:text-base'
                                : boardSize === 4
                                  ? 'text-[10px] sm:text-xs'
                                  : 'text-[9px] sm:text-[11px]'
                            }`}
                          >
                            {ownerName}
                          </span>
                        </div>
                      ) : (
                        <span
                          className={`relative z-10 font-chunky tabular-nums leading-none ${
                            boardSize === 3
                              ? 'text-3xl sm:text-5xl'
                              : boardSize === 4
                                ? 'text-2xl sm:text-4xl'
                                : 'text-lg sm:text-2xl'
                          }`}
                        >
                          {cell.id + 1}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>

      {/* Bottom Rule Hint */}
      <div className="shrink-0 text-center text-xs font-display font-bold text-[rgb(var(--c-muted))]">
        صحيح = حجز الدائرة (+10) · خط من 3 دوائر متصلة = بونص (+30)
      </div>

      {/* Dual-Side Smartboard Controls (No finish button inside sidebars) */}
      <DualSideGameDock
        activeTeamName={activeTeamName}
        activeTeamColor={activeTeamColor.bg}
        onStartQuestion={() => triggerRandomOpenCircle(false)}
        startLabel="دائرة عشوائية"
        startIcon="Compass"
        startDisabled={capturedCount >= totalCircles}
        onJoker={!usedJokers[turn] ? () => triggerRandomOpenCircle(true) : undefined}
        jokerAvailable={!usedJokers[turn] && capturedCount < totalCircles}
        jokerUsed={Boolean(usedJokers[turn])}
        jokerBadgeText="بطاقة الجوكر (+50 للصواب / -50 للخطأ)"
      />
    </div>
  );
}
