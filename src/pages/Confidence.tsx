import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuizSession, useAudio } from '../store';
import { MEDIA } from '../appData';
import { Btn, Icon } from '../components/ui';
import QuestionStage from '../components/QuestionStage';
import Leaderboard, { ScoreStrip } from '../components/Scoreboard';
import { saveSession, updateQuiz } from '../quizApi';
import { saveActiveSession, clearActiveSession } from '../lib/sessionRecovery';
import { prepareBalancedQuestions, calculateQuestionBalanceInfo } from '../lib/attentionQuestionEngine';
import { TeamPenaltyPopover, TeamPenalty } from '../components/TeamPenaltyPopover';
import { GameSetupTimerSection } from '../components/QuestionTimerControls';
import { partitionQuestionsForGame, drawJokerForTeam, swapQuestionInList } from '../lib/jokerEngine';
import DualSideGameDock from '../components/DualSideGameDock';
import GameResetButton from '../components/GameResetButton';
import { TeamCategorySelector, TeamCountSelector } from '../components/GameTeamSetup';
import { generatePresetNames, getStandardNamingOptions, isIndividualCategory } from '../lib/teamPresets';
import GameProgressBar from '../components/GameProgressBar';
import { GameplayHeaderPortal } from '../components/GameplayHeaderPortal';

const COLORS = [
  '#1589FF', '#FF5E6D', '#2EC484', '#FFA84C', 
  '#A86CFF', '#F679D2', '#06B6D4', '#84CC16',
  '#F59E0B', '#EF4444', '#14B8A6', '#6366F1',
  '#D946EF', '#0284C7', '#16A34A', '#EA580C',
  '#4F46E5', '#059669', '#CA8A04', '#DB2777'
];
const WAGERS = [
  { val: 10, label: 'ثقة منخفضة (+10 / -5)' },
  { val: 20, label: 'ثقة متوسطة (+20 / -10)' },
  { val: 30, label: 'ثقة عالية (+30 / -20)' },
  { val: 50, label: 'ثقة مطلقة (+50 / -40)' },
];

export default function Confidence() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const { playSfx, startMusic, stopMusic } = useAudio();
  const [stage, setStage] = useState<'setup' | 'bet' | 'play' | 'results'>('setup');
  const [teamType, setTeamType] = useState<'boys' | 'girls' | 'colors' | 'boys_ind' | 'girls_ind'>('boys');
  const [teamCount, setTeamCount] = useState(4);
  const [teams, setTeams] = useState<string[]>(() => generatePresetNames('boys', 4));
  const [turn, setTurn] = useState(0);
  const [scores, setScores] = useState<number[]>([100, 100, 100, 100]);
  const [streaks, setStreaks] = useState<number[]>([0, 0, 0, 0]);
  const [penalties, setPenalties] = useState<Record<number, TeamPenalty>>({});
  const [wager, setWager] = useState(20);
  const [qIndex, setQIndex] = useState(0);
  const [answeredCount, setAnsweredCount] = useState(0);
  const [burst, setBurst] = useState(0);
  const [usedJokers, setUsedJokers] = useState<Record<string, boolean>>({});
  const [isJokerQuestion, setIsJokerQuestion] = useState(false);
  const [jokerVault, setJokerVault] = useState<any[]>([]);
  const [usedVaultIndices, setUsedVaultIndices] = useState<number[]>([]);
  const [activeQuestion, setActiveQuestion] = useState<any>(null);

  useEffect(() => {
    if (!activeQuiz) nav('/', { replace: true });
  }, [activeQuiz, nav]);

  useEffect(() => () => stopMusic(), [stopMusic]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (stage === 'play') {
        e.preventDefault();
        setActiveQuestion(null);
        setIsJokerQuestion(false);
        setStage('bet');
      } else if (stage === 'results') {
        e.preventDefault();
        setStage('bet');
      } else if (stage === 'bet') {
        e.preventDefault();
        setStage('setup');
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [stage]);

  const handleShuffleNames = () => {
    setTeams(prev => generatePresetNames(teamType, teamCount, {
      shuffle: true,
      avoidSameAs: prev,
    }));
  };

  useEffect(() => {
    const list = generatePresetNames(teamType, teamCount);
    setTeams(list);
    setScores(Array(list.length).fill(100));
    setStreaks(Array(list.length).fill(0));
  }, [teamType, teamCount]);

  const [gameQuestions, setGameQuestions] = useState<any[]>(() => activeQuiz?.questions || []);

  // Restore session if arriving from ResumeSessionModal
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumed && resumed.gameType === 'confidence' && activeQuiz) {
      if (Array.isArray(resumed.players) && resumed.players.length > 0) {
        setTeams(resumed.players.map((p: any) => p.name));
        setScores(resumed.players.map((p: any) => p.score ?? 100));
        setStreaks(Array(resumed.players.length).fill(0));
      }
      if (typeof resumed.currentQuestionIndex === 'number') {
        setQIndex(resumed.currentQuestionIndex);
        setAnsweredCount(resumed.currentQuestionIndex);
      }
      if (typeof resumed.customData?.turn === 'number') {
        setTurn(resumed.customData.turn);
      }
      setStage('bet');
      startMusic();
    }
  }, [loc.state, activeQuiz, startMusic]);

  if (!activeQuiz) return null;
  const questions = gameQuestions.length > 0 ? gameQuestions : (activeQuiz.questions || []);
  const players = teams.map((name, i) => ({
    id: `conf-${i}`,
    name,
    score: scores[i] || 0,
    color: COLORS[i % COLORS.length],
    penalty: penalties[i] || null,
    usedJoker: Boolean(usedJokers[`conf-${i}`] || usedJokers[String(i)] || usedJokers[name]),
    streak: streaks[i] || 0,
  }));
  const currentTeam = teams[turn] || teams[0];

  const useJoker = (targetIdx?: number) => {
    const tIdx = typeof targetIdx === 'number' ? targetIdx : turn;
    const teamKey = `conf-${tIdx}`;
    if (usedJokers[teamKey] || usedJokers[String(tIdx)] || usedJokers[teams[tIdx]]) return;

    setUsedJokers(prev => ({
      ...prev,
      [teamKey]: true,
      [String(tIdx)]: true,
      [teams[tIdx]]: true,
    }));

    const drawn = drawJokerForTeam(jokerVault, usedVaultIndices, questions.slice(0, qIndex + 1));
    if (drawn) {
      setUsedVaultIndices(prev => [...prev, drawn.vaultIndex]);
      setActiveQuestion(drawn.question);
    } else {
      setActiveQuestion(questions[qIndex]);
    }
    setWager(50);
    setIsJokerQuestion(true);
    playSfx('sparkle');
  };

  const handleSetPenalty = (idxOrName: number | string, pen: TeamPenalty) => {
    const idx = typeof idxOrName === 'number' ? idxOrName : teams.findIndex((t, i) => String(i) === String(idxOrName) || t === idxOrName);
    if (idx >= 0) {
      if (pen === 'freeze' && idx === turn) {
        setPenalties(prev => ({ ...prev, [idx]: null }));
        if (stage === 'play' && !isJokerQuestion && questions.length > 0) {
          setQIndex(i => (i + 1) % questions.length);
        }
        setIsJokerQuestion(false);
        setActiveQuestion(null);
        setTurn((turn + 1) % (teams.length || 1));
        setStage('bet');
        return;
      }
      setPenalties(prev => ({ ...prev, [idx]: pen }));
    }
  };

  const handleAdjustScore = (idxOrName: number | string, delta: number) => {
    const resolvedIdx = typeof idxOrName === 'number' ? idxOrName : teams.findIndex((t, i) => String(i) === String(idxOrName) || t === String(idxOrName));
    const idx = resolvedIdx >= 0 ? resolvedIdx : Number(idxOrName);
    if (idx >= 0) {
      setScores(prev => {
        const next = [...prev];
        next[idx] = (next[idx] || 0) + delta;
        return next;
      });
    }
  };

  const handleAdjustStreak = (idxOrName: number | string, delta: number) => {
    const resolvedIdx = typeof idxOrName === 'number' ? idxOrName : teams.findIndex((t, i) => String(i) === String(idxOrName) || t === String(idxOrName));
    const idx = resolvedIdx >= 0 ? resolvedIdx : Number(idxOrName);
    if (idx >= 0) {
      setStreaks(prev => {
        const next = [...prev];
        next[idx] = Math.min(4, Math.max(0, (next[idx] || 0) + delta));
        return next;
      });
    }
  };

  const handleExpelTeam = (idxOrName: number | string) => {
    const resolvedIdx = typeof idxOrName === 'number' ? idxOrName : teams.findIndex((t, i) => String(i) === String(idxOrName) || `conf-${i}` === String(idxOrName) || t === String(idxOrName));
    const idx = resolvedIdx >= 0 ? resolvedIdx : Number(idxOrName);
    if (idx < 0 || idx >= teams.length) return;

    const nextTeams = teams.filter((_, k) => k !== idx);
    const nextScores = scores.filter((_, k) => k !== idx);
    const nextStreaks = streaks.filter((_, k) => k !== idx);
    const nextPenalties: Record<number, TeamPenalty> = {};
    Object.entries(penalties).forEach(([k, v]) => {
      const num = Number(k);
      if (num < idx) nextPenalties[num] = v;
      else if (num > idx) nextPenalties[num - 1] = v;
    });
    const nextJokers: Record<string, boolean> = {};
    nextTeams.forEach((name, newIdx) => {
      const oldIdx = newIdx >= idx ? newIdx + 1 : newIdx;
      if (usedJokers[`conf-${oldIdx}`] || usedJokers[String(oldIdx)] || usedJokers[name]) {
        nextJokers[`conf-${newIdx}`] = true;
        nextJokers[String(newIdx)] = true;
        nextJokers[name] = true;
      }
    });

    setTeams(nextTeams);
    setScores(nextScores);
    setStreaks(nextStreaks);
    setPenalties(nextPenalties);
    setUsedJokers(nextJokers);
    setIsJokerQuestion(false);
    setActiveQuestion(null);

    if (nextTeams.length <= 1) {
      setTurn(0);
      finish(nextScores, nextTeams);
      return;
    }

    if (turn === idx) {
      setTurn(idx % nextTeams.length);
      setStage('bet');
    } else if (turn > idx) {
      setTurn(turn - 1);
    }
  };

  const totalQuestions = activeQuiz.questions?.length || 0;
  const numTeams = teams.length;
  const balanceInfo = calculateQuestionBalanceInfo(totalQuestions, numTeams);
  const rounds = balanceInfo.rounds;
  const totalPlayable = balanceInfo.totalPlayable;
  const currentRound = numTeams > 0 ? Math.min(rounds, Math.floor(answeredCount / numTeams) + 1) : 1;

  const handleStart = () => {
    const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], teams.length);
    const balanced = prepareBalancedQuestions(partitioned.regularQuestions, teams.length);
    setGameQuestions(balanced);
    setJokerVault(partitioned.jokerVault);
    setUsedVaultIndices([]);
    setUsedJokers({});
    setPenalties({});
    setIsJokerQuestion(false);
    setActiveQuestion(null);
    setTurn(0);
    setQIndex(0);
    setAnsweredCount(0);
    setScores(Array(teams.length).fill(100));
    setStreaks(Array(teams.length).fill(0));
    setStage('bet');
    startMusic();
  };

  const onAnswer = (res: 'correct' | 'wrong' | 'skip', isJk?: boolean) => {
    const activeIsJoker = Boolean(isJk || isJokerQuestion);
    setIsJokerQuestion(false);

    const isHalf = penalties[turn] === 'half_points';
    const currQ = questions[qIndex];

    const updatedScores = [...scores];
    const updatedStreaks = [...streaks];

    if (res !== 'skip') {
      const isWin = res === 'correct';
      const nextStreak = isWin ? Math.min(4, (updatedStreaks[turn] || 0) + 1) : 0;
      const streakBonus = isWin ? (nextStreak - 1) * 5 : 0;
      let delta = 0;
      if (isWin) {
        delta = wager + (activeIsJoker ? 50 : 0) + streakBonus;
      } else {
        delta = activeIsJoker ? -50 : -(wager === 50 ? 40 : wager === 30 ? 20 : wager === 20 ? 10 : 5);
      }

      // Strict deduction for inattention on repeated attention check question
      if (!isWin && currQ?.isAttentionCheck && !activeIsJoker) {
        delta = -Math.max(30, wager);
      }

      if (isWin && isHalf) {
        delta = Math.round(delta / 2);
      }
      updatedStreaks[turn] = nextStreak;
      updatedScores[turn] = (updatedScores[turn] || 0) + delta;
      setStreaks(updatedStreaks);
      setScores(updatedScores);
      if (isHalf) {
        setPenalties(prev => ({ ...prev, [turn]: null }));
      }
    }
    const nextCount = answeredCount + 1;
    setAnsweredCount(nextCount);
    const nextQ = activeIsJoker ? qIndex : qIndex + 1;

    if ((nextCount >= totalPlayable && totalPlayable > 0) || (!activeIsJoker && nextQ >= questions.length)) {
      finish(updatedScores);
    } else {
      let nextTurn = (turn + 1) % teams.length;
      if (penalties[nextTurn] === 'freeze') {
        setPenalties(prev => ({ ...prev, [nextTurn]: null }));
        nextTurn = (nextTurn + 1) % teams.length;
      }
      setTurn(nextTurn);
      setQIndex(nextQ);
      setActiveQuestion(null);
      setStage('bet');

      saveActiveSession({
        gameType: 'confidence',
        gameTitle: 'رهان الثقة',
        route: '/confidence',
        quiz: activeQuiz,
        currentQuestionIndex: nextQ,
        totalQuestions: questions.length,
        players: teams.map((name, i) => ({ name, score: updatedScores[i] || 0, color: COLORS[i % COLORS.length] })),
        customData: { turn: nextTurn },
      });
    }
  };

  const finish = (finalScores?: number[], finalTeams?: string[]) => {
    clearActiveSession();
    const scoreArr = finalScores || scores;
    const teamArr = finalTeams || teams;
    const finalPlayers = teamArr.map((name, i) => ({
      name,
      score: scoreArr[i] || 0,
      color: COLORS[i % COLORS.length],
    }));
    saveSession({ quizName: activeQuiz.name, mode: 'confidence', players: finalPlayers }).catch(() => {});
    playSfx(MEDIA.applause);
    setBurst(b => b + 1);
    setStage('results');
  };

  if (stage === 'setup') {
    return (
      <div className="min-h-full p-4 md:p-6 flex flex-col items-center justify-center">
        <div className="w-full max-w-4xl flex items-center justify-between gap-4 mb-4 flex-wrap">
          <div className="flex items-center gap-3.5">
            <div className="w-13 h-13 rounded-2xl flex items-center justify-center text-white tile-shadow shrink-0" style={{ background: 'linear-gradient(135deg, #1589FF, #63B3FF)' }}>
              <Icon name="Shield" size={28} />
            </div>
            <div className="text-right">
              <h1 className="font-display text-2xl md:text-4xl text-[rgb(var(--c-text))] leading-tight">تحدي الثقة</h1>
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
                value={teamType}
                options={getStandardNamingOptions('short')}
                onChange={id => {
                  setTeamType(id as any);
                  setTeamCount(prev => Math.min(prev, isIndividualCategory(id) ? 35 : 20));
                }}
                onShuffleNames={handleShuffleNames}
                previewNames={teams}
                accent="primary"
              />

              <TeamCountSelector
                count={teamCount}
                onChange={setTeamCount}
                isIndividual={isIndividualCategory(teamType)}
                accent="primary"
              />
            </div>

            {/* Column 2: Timer & Wager Guide */}
            <div className="space-y-4">
              <GameSetupTimerSection />

              <div className="p-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] space-y-2 text-right">
                <div className="flex items-center gap-2 font-display text-sm font-black text-[rgb(var(--c-text))]">
                  <Icon name="Flame" size={16} className="text-amber-400" />
                  <span>مستويات الرهان التكتيكي</span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-xs text-[rgb(var(--c-muted))] tabular-nums">
                  {WAGERS.map(w => (
                    <div key={w.val} className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] font-medium">
                      {w.label}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-[rgb(var(--c-border))] flex items-center gap-3">
            <Btn size="lg" className="flex-1 justify-center text-lg font-display font-bold gap-2 py-3.5" onClick={handleStart}>
              <Icon name="Play" size={22} /> بدء تحدي الثقة
            </Btn>
          </div>
        </div>
      </div>
    );
  }

  if (stage === 'results') {
    return (
      <Leaderboard
        players={players}
        burst={burst}
        title="نتائج تحدي الثقة"
        onReplay={() => {
          const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], teams.length);
          const balanced = prepareBalancedQuestions(partitioned.regularQuestions, teams.length);
          setGameQuestions(balanced);
          setJokerVault(partitioned.jokerVault);
          setUsedVaultIndices([]);
          setUsedJokers({});
          setPenalties({});
          setIsJokerQuestion(false);
          setActiveQuestion(null);
          setScores(Array(teams.length).fill(100));
          setStreaks(Array(teams.length).fill(0));
          setTurn(0);
          setQIndex(0);
          setAnsweredCount(0);
          setStage('bet');
        }}
        onExit={() => nav('/games', { replace: true })}
      />
    );
  }

  if (stage === 'bet') {
    const currentStreak = Math.min(4, streaks[turn] || 0);
    return (
      <div className="h-full flex flex-col items-center justify-center p-4 sm:p-6 text-center overflow-y-auto">
        <GameplayHeaderPortal>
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
            <GameProgressBar
              compact
              answered={answeredCount}
              total={totalPlayable}
              round={currentRound}
              totalRounds={rounds}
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
          </div>
        </GameplayHeaderPortal>
        <h2 className="font-display text-lg text-[rgb(var(--c-muted))] mb-1.5">الدور الآن على</h2>
        <TeamPenaltyPopover
          teamName={currentTeam}
          penalty={penalties[turn]}
          currentScore={scores[turn] || 0}
          currentStreak={currentStreak}
          onSetPenalty={(pen) => setPenalties(prev => ({ ...prev, [turn]: pen }))}
          onAdjustScore={(delta) => handleAdjustScore(turn, delta)}
          onAdjustStreak={(delta) => handleAdjustStreak(turn, delta)}
          onExpel={() => handleExpelTeam(turn)}
        >
          <div
            className="active-turn-team inline-flex items-center justify-center px-7 py-2 rounded-3xl surface mb-3 cursor-pointer hover:opacity-95 transition-opacity"
            style={{ ['--turn-color' as any]: COLORS[turn % COLORS.length] }}
          >
            <h1
              dir="auto"
              className="active-turn-name font-display text-3xl md:text-5xl font-black"
              style={{ color: COLORS[turn % COLORS.length], ['--turn-color' as any]: COLORS[turn % COLORS.length] }}
            >
              {currentTeam}
            </h1>
          </div>
        </TeamPenaltyPopover>
        {currentStreak >= 1 && (
          <div className="mb-3 px-3.5 py-1 rounded-full bg-amber-500/20 border border-amber-400/50 text-amber-300 text-xs sm:text-sm font-display font-black">
            🔥 سلسلة توالي ({currentStreak}) · الإجابة الصحيحة تمنح +{currentStreak * 5} نقطة توالي إضافية فوق رهانك!
          </div>
        )}
        <p className="text-[rgb(var(--c-muted))] text-lg mb-6">حدد مستوى ثقتك قبل رؤية السؤال</p>

        <div className="grid sm:grid-cols-2 gap-3 w-full max-w-lg mb-4">
          {WAGERS.map(w => (
            <button
              key={w.val}
              onClick={() => setWager(w.val)}
              className={`p-4 rounded-2xl font-display text-lg border-2 transition-all cursor-pointer ${
                wager === w.val ? 'border-[rgb(var(--color-primary))] surface2' : 'border-[rgb(var(--c-border))]'
              }`}
            >
              {w.label}
            </button>
          ))}
        </div>

        {/* Joker Activation before revealing question */}
        <div className="mb-6">
          <button
            type="button"
            disabled={Boolean(usedJokers[`conf-${turn}`] || usedJokers[String(turn)] || usedJokers[currentTeam])}
            onClick={() => useJoker(turn)}
            className={`px-4 py-2.5 rounded-2xl font-display text-sm font-bold border-2 transition-all cursor-pointer inline-flex items-center gap-2 ${
              usedJokers[`conf-${turn}`] || usedJokers[String(turn)] || usedJokers[currentTeam]
                ? 'opacity-30 border-[rgb(var(--c-border))] surface text-[rgb(var(--c-muted))] cursor-not-allowed line-through'
                : isJokerQuestion
                ? 'bg-gradient-to-r from-amber-500 to-purple-600 text-white border-amber-300 shadow-lg scale-105 font-black animate-pulse'
                : 'border-amber-400/60 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20'
            }`}
          >
            <span>🃏</span>
            <span>
              {usedJokers[`conf-${turn}`] || usedJokers[String(turn)] || usedJokers[currentTeam]
                ? 'تم استخدام الجوكر'
                : isJokerQuestion
                ? '✨ سؤال الجوكر مفعل (+50 / -50)!'
                : 'تفعيل خيار سؤال الجوكر التكتيكي (+50 / -50)'}
            </span>
          </button>
        </div>

        <DualSideGameDock
          activeTeamName={currentTeam}
          activeTeamColor={COLORS[turn % COLORS.length]}
          onStartQuestion={() => {
            if (!isJokerQuestion) {
              setActiveQuestion(questions[qIndex % questions.length]);
            }
            setStage('play');
          }}
          startLabel="كشف السؤال 👁️"
          onJoker={!(usedJokers[`conf-${turn}`] || usedJokers[String(turn)] || usedJokers[currentTeam]) ? () => {
            useJoker(turn);
            setStage('play');
          } : undefined}
          jokerAvailable={!(usedJokers[`conf-${turn}`] || usedJokers[String(turn)] || usedJokers[currentTeam])}
          jokerUsed={Boolean(usedJokers[`conf-${turn}`] || usedJokers[String(turn)] || usedJokers[currentTeam])}
          jokerBadgeText="رهان الجوكر الأقصى (+50 نقطة) · وعند الخطأ خصم -50 نقطة"
        />

        <div className="flex items-center justify-center gap-3 flex-wrap">
          <Btn size="xl" onClick={() => {
            if (!isJokerQuestion) {
              setActiveQuestion(questions[qIndex % questions.length]);
            }
            setStage('play');
          }}>
            <Icon name="Eye" size={22} /> كشف السؤال
          </Btn>
          <GameResetButton onReset={() => setStage('setup')} />
        </div>
      </div>
    );
  }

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

  return (
    <QuestionStage
      key={`confidence-stage-${qIndex}-${turn}-${isJokerQuestion ? 'jk' : 'reg'}-${(activeQuestion || questions[qIndex])?.id || (activeQuestion || questions[qIndex])?.question || ''}`}
      question={activeQuestion || questions[qIndex]}
      badge={`${currentTeam} · ${isJokerQuestion ? '🃏 سؤال الجوكر (+50 / -50)' : `رهان ${wager} نقطة`} · س${Math.min(answeredCount + 1, totalPlayable)}/${totalPlayable} (ج${currentRound}/${rounds})`}
      finishLabel="السؤال التالي"
      timer={60}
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
