import { useState, useEffect, lazy, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuizSession, useAudio } from '../store';
import { MEDIA } from '../appData';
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
import { Arena3DVault } from '../components/Arena3DVault';
import { TeamCategorySelector, TeamCountSelector } from '../components/GameTeamSetup';
import { generatePresetNames, getStandardNamingOptions, isIndividualCategory } from '../lib/teamPresets';
import GameProgressBar from '../components/GameProgressBar';
import { GameplayHeaderPortal } from '../components/GameplayHeaderPortal';

type NamingCategory = 'boys_groups' | 'girls_groups' | 'boys_ind' | 'girls_ind';

interface VaultPlayer {
  id: string;
  name: string;
  color: string;
  score: number;
  gemsCount: number;
  multiplier: number;
  streak?: number;
  penalty?: TeamPenalty;
}

interface SafeBox {
  id: number;
  questionIdx: number;
  opened: boolean;
  prize?: {
    type: 'diamond' | 'gold' | 'double' | 'bonus' | 'key';
    title: string;
    points: number;
    icon: string;
    desc: string;
  };
}

const VAULT_COLORS = [
  '#3B82F6', '#10B981', '#EC4899', '#F59E0B', 
  '#8B5CF6', '#06B6D4', '#EF4444', '#F97316',
  '#6366F1', '#14B8A6', '#84CC16', '#EAB308',
  '#D946EF', '#0284C7', '#16A34A', '#EA580C',
  '#4F46E5', '#059669', '#CA8A04', '#DB2777'
];

const POSSIBLE_PRIZES = [
  { type: 'diamond' as const, title: 'ألماسة ملكية نادرة', points: 300, icon: 'Gem', desc: 'كنز فاخر يمنح 300+ نقطة ذهبية!' },
  { type: 'gold' as const, title: 'كيس ذهب خالص', points: 150, icon: 'Coins', desc: 'عملات ذهبية تمنح 150+ نقطة!' },
  { type: 'double' as const, title: 'مضاعف الثروة (×2)', points: 100, icon: 'Sparkles', desc: 'يضيف 100 نقطة ثم يضاعف رصيد الفريق بالكامل (×2)!' },
  { type: 'bonus' as const, title: 'صندوق المكافأة السري', points: 200, icon: 'Gift', desc: 'مفاجأة غير متوقعة تمنح 200+ نقطة!' },
  { type: 'key' as const, title: 'مفتاح الخزائن الذهبي', points: 250, icon: 'Key', desc: '250+ نقطة ذهبية ثمينة!' },
];

export default function Vault() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const { playSfx, startMusic, stopMusic } = useAudio();

  // Setup state
  const [namingCategory, setNamingCategory] = useState<NamingCategory>('boys_groups');
  const [playerCount, setPlayerCount] = useState<number>(4);
  const [customNames, setCustomNames] = useState<string[]>([]);
  const [gameStarted, setGameStarted] = useState<boolean>(false);

  // Active game state
  const [players, setPlayers] = useState<VaultPlayer[]>([]);
  const [safes, setSafes] = useState<SafeBox[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [selectedSafe, setSelectedSafe] = useState<SafeBox | null>(null);
  const [showQuestion, setShowQuestion] = useState<boolean>(false);
  const [revealedPrize, setRevealedPrize] = useState<{ prize: any; player: VaultPlayer } | null>(null);
  const [winner, setWinner] = useState<VaultPlayer | null>(null);
  const [confettiBurst, setConfettiBurst] = useState<number>(0);
  const [showCert, setShowCert] = useState<boolean>(false);
  const [usedJokers, setUsedJokers] = useState<Record<string, boolean>>({});
  const [isJokerQuestion, setIsJokerQuestion] = useState<boolean>(false);
  const [jokerVault, setJokerVault] = useState<any[]>([]);
  const [usedVaultIndices, setUsedVaultIndices] = useState<number[]>([]);
  const [activeQuestion, setActiveQuestion] = useState<any>(null);
  const [gameQuestions, setGameQuestions] = useState<any[]>(() => activeQuiz?.questions || []);

  const questions = gameQuestions.length > 0 ? gameQuestions : (activeQuiz?.questions || []);

  useEffect(() => {
    if (!activeQuiz) nav('/', { replace: true });
  }, [activeQuiz, nav]);

  // Restore if arriving from Resume button
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumed && resumed.gameType === 'vault' && resumed.customData) {
      const d = resumed.customData;
      if (d.players) setPlayers(d.players);
      if (d.safes) setSafes(d.safes);
      if (d.gameQuestions) setGameQuestions(d.gameQuestions);
      if (typeof d.currentIdx === 'number') setCurrentIdx(d.currentIdx);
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
      } else if (revealedPrize) {
        e.preventDefault();
        setRevealedPrize(null);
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
  }, [showCert, revealedPrize, showQuestion, winner, gameStarted]);

  const handleShuffleNames = () => {
    setCustomNames(prev => generatePresetNames(namingCategory, playerCount, {
      shuffle: true,
      avoidSameAs: prev,
    }));
  };

  useEffect(() => {
    setCustomNames(generatePresetNames(namingCategory, playerCount));
  }, [namingCategory, playerCount]);

  if (!activeQuiz) return null;

  const startGame = () => {
    const partitioned = partitionQuestionsForGame(activeQuiz.questions || [], customNames.length);
    const balanced = prepareBalancedQuestions(partitioned.regularQuestions, customNames.length);
    setGameQuestions(balanced);
    setJokerVault(partitioned.jokerVault);
    setUsedVaultIndices([]);

    const initialPlayers: VaultPlayer[] = customNames.map((name, idx) => ({
      id: `vault-p-${idx}`,
      name: name.trim() || `فريق ${idx + 1}`,
      color: VAULT_COLORS[idx % VAULT_COLORS.length],
      score: 0,
      gemsCount: 0,
      multiplier: 1,
      streak: 0,
    }));

    // Create safes equal to balanced questions length
    const initialSafes: SafeBox[] = balanced.map((_, idx) => ({
      id: idx + 1,
      questionIdx: idx,
      opened: false,
    }));

    setPlayers(initialPlayers);
    setSafes(initialSafes);
    setUsedJokers({});
    setIsJokerQuestion(false);
    setActiveQuestion(null);
    setCurrentIdx(0);
    setSelectedSafe(null);
    setRevealedPrize(null);
    setWinner(null);
    setGameStarted(true);
    startMusic();
  };

  const resetGame = () => {
    setGameStarted(false);
    setWinner(null);
    setShowQuestion(false);
    setRevealedPrize(null);
    stopMusic();
  };

  const activePlayer = players[currentIdx] || players[0];

  const handleSetPenalty = (playerId: string, penalty: TeamPenalty) => {
    const isCurrentActive = activePlayer && (activePlayer.id === playerId || activePlayer.name === playerId);
    if (penalty === 'freeze' && isCurrentActive) {
      const updated = players.map(p => (p.id === playerId || p.name === playerId ? { ...p, penalty: null } : p));
      setPlayers(updated);
      setShowQuestion(false);
      setIsJokerQuestion(false);
      if (selectedSafe) {
        const swapped = swapQuestionInList(questions, selectedSafe.questionIdx, activeQuiz.questions);
        setGameQuestions(swapped.updatedList);
      }
      advanceToNextTurn(updated, safes);
      return;
    }
    setPlayers(prev => prev.map(p => (p.id === playerId || p.name === playerId ? { ...p, penalty } : p)));
  };

  const handleExpelPlayer = (playerId: string) => {
    const idx = players.findIndex((p, i) => p.id === playerId || p.name === playerId || String(i) === playerId);
    if (idx < 0 || players.length <= 1) return;
    const updated = players.filter((_, i) => i !== idx);
    setShowQuestion(false);
    setIsJokerQuestion(false);
    setPlayers(updated);
    if (updated.length <= 1) {
      clearActiveSession();
      setWinner(updated[0]);
      playSfx(MEDIA.applause);
      setConfettiBurst(b => b + 1);
      saveSession({
        quizName: activeQuiz.name,
        mode: 'vault',
        players: updated.map(p => ({ name: p.name, score: p.score })),
      }).catch(() => {});
      return;
    }
    let nextIdx = currentIdx;
    if (idx < currentIdx) nextIdx = currentIdx - 1;
    if (nextIdx >= updated.length) nextIdx = 0;
    setCurrentIdx(nextIdx);
  };

  const handleOpenSafeClick = (safe: SafeBox) => {
    if (safe.opened) return;
    setSelectedSafe(safe);
    if (isJokerQuestion) {
      const drawn = drawJokerForTeam(jokerVault, usedVaultIndices, questions);
      if (drawn) {
        setUsedVaultIndices(prev => [...prev, drawn.vaultIndex]);
        setActiveQuestion(drawn.question);
      } else {
        setActiveQuestion(questions[safe.questionIdx]);
      }
    } else {
      setActiveQuestion(questions[safe.questionIdx]);
    }
    setShowQuestion(true);
  };

  const handleQuestionFinish = (res: 'correct' | 'wrong' | 'skip', isJk?: boolean) => {
    setShowQuestion(false);
    if (!selectedSafe) return;

    const activeIsJoker = Boolean(isJk || isJokerQuestion);
    setIsJokerQuestion(false);

    if (res === 'skip') {
      const swapped = swapQuestionInList(questions, selectedSafe.questionIdx, activeQuiz.questions);
      setGameQuestions(swapped.updatedList);
      advanceToNextTurn(players, safes);
      return;
    }

    const isHalf = activePlayer.penalty === 'half_points';

    if (res === 'correct') {
      // Pick a random exciting prize
      const prize = POSSIBLE_PRIZES[Math.floor(Math.random() * POSSIBLE_PRIZES.length)];

      const nextStreak = Math.min(4, (activePlayer.streak || 0) + 1);
      const streakBonus = (nextStreak - 1) * 5;
      const bonusJoker = activeIsJoker ? 50 : 0;
      const rawPoints = prize.points + bonusJoker + streakBonus;
      const earnedPoints = isHalf ? Math.round(rawPoints / 2) : rawPoints;
      let newMultiplier = activePlayer.multiplier;

      if (prize.type === 'double') {
        newMultiplier = isHalf ? activePlayer.multiplier : activePlayer.multiplier * 2;
      }

      const updatedPlayers = players.map((p, idx) => {
        if (idx === currentIdx) {
          const multiplierEffect = (prize.type === 'double' && !isHalf) ? 2 : 1;
          const sumScore = p.score + earnedPoints;
          const newScore = multiplierEffect > 1 && sumScore > 0 ? sumScore * multiplierEffect : sumScore;
          return {
            ...p,
            score: newScore,
            gemsCount: p.gemsCount + 1,
            multiplier: newMultiplier,
            streak: nextStreak,
            penalty: isHalf ? null : p.penalty,
          };
        }
        return p;
      });

      const streakLabel = streakBonus > 0 ? ` · 🔥+${isHalf ? Math.round(streakBonus / 2) : streakBonus} توالي` : '';
      const updatedSafes = safes.map(s => {
        if (s.id === selectedSafe.id) {
          const prizeTitle = `${activeIsJoker ? `🃏 ${prize.title} (+50 جوكر)` : prize.title}${streakLabel}`;
          return {
            ...s,
            opened: true,
            prize: isHalf
              ? { ...prize, points: earnedPoints, title: `${prizeTitle} (نصف نقاط 📉)` }
              : { ...prize, points: earnedPoints, title: prizeTitle },
          };
        }
        return s;
      });

      setPlayers(updatedPlayers);
      setSafes(updatedSafes);
      setRevealedPrize({
        prize: {
          ...prize,
          points: earnedPoints,
          desc:
            streakBonus > 0
              ? `${prize.desc} (شاملة +${isHalf ? Math.round(streakBonus / 2) : streakBonus} نقطة مكافأة توالي 🔥×${nextStreak})`
              : prize.desc,
        },
        player: updatedPlayers[currentIdx] || activePlayer,
      });
    } else {
      // Mark opened without prize & reset streak to 0
      const currQ = questions[selectedSafe.questionIdx];
      const penaltyAmount = activeIsJoker ? 50 : (currQ?.isAttentionCheck ? 15 : 0);
      const updatedPlayers = players.map((p, idx) =>
        idx === currentIdx
          ? {
              ...p,
              streak: 0,
              score: penaltyAmount > 0 ? p.score - penaltyAmount : p.score,
            }
          : p
      );
      setPlayers(updatedPlayers);

      const updatedSafes = safes.map(s => {
        if (s.id === selectedSafe.id) {
          return { ...s, opened: true };
        }
        return s;
      });
      setSafes(updatedSafes);
      advanceToNextTurn(updatedPlayers, updatedSafes);
    }
  };

  const closePrizeModal = () => {
    setRevealedPrize(null);
    advanceToNextTurn(players, safes);
  };

  const finishVaultGameEarly = () => {
    clearActiveSession();
    const sorted = [...players].sort((a, b) => b.score - a.score);
    setWinner(sorted[0]);
    playSfx(MEDIA.applause);
    setConfettiBurst(b => b + 1);
    saveSession({
      quizName: activeQuiz.name,
      mode: 'vault',
      players: players.map(p => ({ name: p.name, score: p.score })),
    }).catch(() => {});
  };

  const advanceToNextTurn = (currentPlayers: VaultPlayer[], currentSafes: SafeBox[]) => {
    // Check if all safes opened
    const remainingSafes = currentSafes.filter(s => !s.opened);
    if (remainingSafes.length === 0) {
      const sorted = [...currentPlayers].sort((a, b) => b.score - a.score);
      setWinner(sorted[0]);
      playSfx(MEDIA.applause);
      setConfettiBurst(b => b + 1);
      clearActiveSession();
      saveSession({
        quizName: activeQuiz.name,
        mode: 'vault',
        players: currentPlayers.map(p => ({ name: p.name, score: p.score })),
      }).catch(() => {});
      return;
    }

    let nextIdx = (currentIdx + 1) % currentPlayers.length;
    let updatedPlayers = currentPlayers;

    // If next player is frozen, clear freeze and skip
    if (currentPlayers[nextIdx]?.penalty === 'freeze') {
      updatedPlayers = currentPlayers.map((p, i) => (i === nextIdx ? { ...p, penalty: null } : p));
      setPlayers(updatedPlayers);
      nextIdx = (nextIdx + 1) % updatedPlayers.length;
    }

    setCurrentIdx(nextIdx);
    setSelectedSafe(null);

    saveActiveSession({
      gameType: 'vault',
      gameTitle: 'بنك الكنوز والمجوهرات',
      route: '/vault',
      quiz: activeQuiz,
      currentQuestionIndex: currentSafes.filter(s => s.opened).length,
      totalQuestions: questions.length,
      players: updatedPlayers.map(p => ({ name: p.name, score: p.score, color: p.color })),
      customData: {
        players: updatedPlayers,
        safes: currentSafes,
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
            <div className="inline-flex items-center justify-center w-13 h-13 rounded-2xl bg-gradient-to-tr from-amber-400 via-amber-500 to-yellow-600 text-slate-950 font-bold shadow-lg shadow-amber-500/20 shrink-0">
              <Icon name="Lock" size={28} />
            </div>
            <div className="text-right">
              <h1 className="font-display text-2xl md:text-4xl text-[rgb(var(--c-text))] leading-tight">
                بنك الكنوز
              </h1>
              <p className="text-xs md:text-sm text-[rgb(var(--c-muted))] font-medium">
                {activeQuiz.name} · <span className="tabular-nums font-bold">{activeQuiz.questions?.length || 0}</span> سؤال في الخزائن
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
                  setPlayerCount(prev => Math.min(prev, isIndividualCategory(id) ? 35 : 20));
                }}
                onShuffleNames={handleShuffleNames}
                previewNames={customNames}
                accent="amber"
              />

              <TeamCountSelector
                count={playerCount}
                onChange={setPlayerCount}
                isIndividual={isIndividualCategory(namingCategory)}
                accent="amber"
              />
            </div>

            {/* Column 2: Timer & Vault Guide */}
            <div className="space-y-4">
              <GameSetupTimerSection />

              <div className="p-4 rounded-2xl surface2 border border-[rgb(var(--c-border))] space-y-2 text-right">
                <div className="flex items-center gap-2 font-display text-sm font-black text-[rgb(var(--c-text))]">
                  <Icon name="Gem" size={16} className="text-amber-400" />
                  <span>كيف تعمل خزائن الكنوز؟</span>
                </div>
                <ul className="text-xs text-[rgb(var(--c-muted))] space-y-1.5 leading-relaxed">
                  <li>• يختار كل فريق خزينة مغلقة للإجابة عن سؤالها وكشف الجائزة المخفية بداخلها.</li>
                  <li>• تحتوي الخزائن على ألماس وذهب ومضاعفات نقاط ترفع حماس التنافس.</li>
                  <li>• الفريق الأعلى رصيداً عند فتح جميع الخزائن يتوّج بكنز القاعة.</li>
                </ul>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-[rgb(var(--c-border))] flex items-center gap-3">
            <Btn size="lg" onClick={startGame} className="flex-1 justify-center text-lg font-display font-bold gap-2 py-3.5 bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-600 text-slate-950 border-b-[3px] border-amber-800">
              <Icon name="Lock" size={22} /> فتح بنك الكنوز 💎
            </Btn>
          </div>
        </div>
      </div>
    );
  }

  // 2. ACTIVE QUESTION VIEW
  if (showQuestion && selectedSafe && (activeQuestion || questions[selectedSafe.questionIdx])) {
    const currentQ = activeQuestion || questions[selectedSafe.questionIdx];
    return (
      <QuestionStage
        key={`vault-stage-${selectedSafe.id}-${selectedSafe.questionIdx}-${currentIdx}-${isJokerQuestion ? 'jk' : 'reg'}-${currentQ?.id || currentQ?.question || ''}`}
        question={currentQ}
        badge={`خزينة رقم ${selectedSafe.id} 🔒 • للمتسابق: ${activePlayer.name}`}
        finishLabel="تأكيد والعودة للخزائن"
        timer={45}
        teams={players.map(p => ({
          id: p.id,
          name: p.name,
          score: p.score,
          color: p.color,
          penalty: p.penalty,
          usedJoker: Boolean(usedJokers[p.id]),
          streak: p.streak || 0,
        }))}
        isJoker={isJokerQuestion}
        onSetPenalty={(pId, pen) => handleSetPenalty(String(pId), pen)}
        onAdjustScore={(pId, delta) => {
          setPlayers(prev => prev.map((p, i) => {
            if (p.id === pId || p.name === pId || i === pId) {
              return { ...p, score: p.score + delta };
            }
            return p;
          }));
        }}
        onAdjustStreak={(pId, delta) => {
          setPlayers(prev => prev.map((p, i) => {
            if (p.id === pId || p.name === pId || i === pId) {
              return { ...p, streak: Math.min(4, Math.max(0, (p.streak || 0) + delta)) };
            }
            return p;
          }));
        }}
        onExpelTeam={(pId) => handleExpelPlayer(String(pId))}
        activeTeamIndex={currentIdx}
        onSwapQuestion={() => {
          if (!selectedSafe) return;
          if (isJokerQuestion) {
            const drawn = drawJokerForTeam(jokerVault, usedVaultIndices, questions);
            if (drawn) {
              setUsedVaultIndices(prev => [...prev, drawn.vaultIndex]);
              setActiveQuestion(drawn.question);
              return;
            }
          }
          const swapped = swapQuestionInList(questions, selectedSafe.questionIdx, activeQuiz.questions);
          setGameQuestions(swapped.updatedList);
          setActiveQuestion(swapped.nextQuestion);
        }}
        onDeleteQuestion={() => {
          if (!selectedSafe) return;
          const curr = activeQuestion || questions[selectedSafe.questionIdx];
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
            finishVaultGameEarly();
            return;
          }
          const safeIdx = selectedSafe.questionIdx % pool.length;
          setActiveQuestion(pool[safeIdx]);
        }}
        onEndQuiz={() => {
          setShowQuestion(false);
          finishVaultGameEarly();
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
          <Icon name="Crown" size={64} />
        </div>

        <div className="inline-block px-4 py-1 rounded-full bg-amber-500/20 text-amber-400 font-bold text-sm mb-2 border border-amber-400/40">
          ✨ ملك الخزائن وأكبر جامع للجواهر!
        </div>

        <h1 className="font-display text-4xl md:text-6xl font-black mb-3 text-[rgb(var(--c-text))]">
          مبروك الفوز لـ {winner.name}! 💎👑
        </h1>

        <p className="text-[rgb(var(--c-muted))] text-base mb-6 max-w-md">
          استطاع جمع رصيد استثنائي بلغ {winner.score} نقطة ذهبية و{winner.gemsCount} مجوهرات ملكية!
        </p>

        <div className="w-full max-w-md surface rounded-2xl border border-[rgb(var(--c-border))] p-3 mb-6">
          <div className="text-xs font-bold text-[rgb(var(--c-muted))] mb-2 text-right">الترتيب النهائي للثروة:</div>
          <div className="space-y-1.5">
            {[...players]
              .sort((a, b) => b.score - a.score)
              .map((p, idx) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between p-2 rounded-xl text-xs font-bold ${
                    idx === 0 ? 'bg-amber-500/20 text-amber-300' : 'surface2 text-[rgb(var(--c-text))]'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className="w-5 h-5 rounded-md flex items-center justify-center text-[10px]" style={{ background: p.color, color: '#fff' }}>
                      {idx + 1}
                    </span>
                    <span>{p.name}</span>
                  </div>
                  <span>{p.score} نقطة 💰</span>
                </div>
              ))}
          </div>
        </div>

        <div className="mb-6 flex items-center gap-3 justify-center flex-wrap">
          <button
            type="button"
            onClick={() => setShowCert(true)}
            className="flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-400 via-amber-500 to-amber-600 text-slate-950 font-display text-sm font-black shadow-lg shadow-amber-500/30 cursor-pointer active:scale-95 transition-all"
          >
            <Icon name="Award" size={18} />
            <span>شهادة تقدير بطل الخزائن 📜</span>
          </button>
          <WhatsAppShareButton
            quizTitle={activeQuiz.name || 'بنك الكنوز والمجوهرات'}
            questions={questions}
          />
        </div>

        <div className="flex gap-3 flex-wrap justify-center">
          <Btn variant="ghost" size="lg" onClick={startGame}>
            <Icon name="RotateCcw" size={20} /> جولة جديدة
          </Btn>
          <Btn variant="outline" size="lg" onClick={resetGame}>
            <Icon name="Settings" size={20} /> إعداد الخزينة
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
              score={winner.score}
              quizTitle={activeQuiz.name || 'بنك الكنوز والمجوهرات'}
              isTeam={namingCategory.includes('groups')}
            />
          </Suspense>
        )}
      </div>
    );
  }

  // 4. MAIN VAULT STAGE
  return (
    <div className="h-full flex flex-col p-1.5 sm:p-2.5 overflow-hidden">
      <GameplayHeaderPortal>
        <div className="w-full min-w-0 flex flex-col items-center gap-0.5">
          {/* Row 1: Progress, Active Player Turn, Finish, Reset */}
          <div className="header-scroll w-full flex items-center justify-center flex-nowrap gap-1.5 overflow-x-auto">
            <GameProgressBar
              compact
              answered={safes.filter(s => s.opened).length}
              total={safes.length}
              unitLabel="الخزينة"
            />
            <TeamPenaltyPopover
              teamName={activePlayer.name}
              penalty={activePlayer.penalty}
              currentScore={activePlayer.score}
              currentStreak={activePlayer.streak || 0}
              onSetPenalty={(pen) => handleSetPenalty(activePlayer.id, pen)}
              onAdjustScore={(delta) =>
                setPlayers(prev => prev.map(p => (p.id === activePlayer.id ? { ...p, score: p.score + delta } : p)))
              }
              onAdjustStreak={(delta) =>
                setPlayers(prev => prev.map(p => (p.id === activePlayer.id ? { ...p, streak: Math.min(4, Math.max(0, (p.streak || 0) + delta)) } : p)))
              }
              onExpel={() => handleExpelPlayer(activePlayer.id)}
            >
              <span
                dir="auto"
                className="active-turn-team active-turn-name inline-flex items-center gap-1 px-2 py-0.5 rounded-lg surface font-display text-[11px] font-black cursor-pointer shrink-0 whitespace-nowrap"
                style={{ color: activePlayer.color, ['--turn-color' as any]: activePlayer.color }}
              >
                <Icon name="Gem" size={11} />
                <span>{activePlayer.name}</span>
                <span className="text-amber-400 tabular-nums">{activePlayer.score}</span>
              </span>
            </TeamPenaltyPopover>

            <button
              type="button"
              onClick={finishVaultGameEarly}
              className="px-2 py-0.5 min-h-[26px] rounded-lg surface2 border border-amber-500/50 bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 text-[10px] font-display font-black inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Icon name="Trophy" size={11} />
              <span>إنهاء</span>
            </button>

            <GameResetButton compact onReset={resetGame} />
          </div>

          {/* Row 2: Compact Players Score & Joker Strip */}
          <div className="header-scroll w-full flex items-center justify-center flex-nowrap gap-1 overflow-x-auto">
            {players.map((p, idx) => {
              const isTurn = idx === currentIdx;
              return (
                <div
                  key={p.id}
                  className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg text-[10px] font-display border transition-all ${
                    isTurn
                      ? 'active-turn-team bg-amber-500/15 border-amber-400'
                      : 'surface2 border-[rgb(var(--c-border))] opacity-90'
                  }`}
                  style={isTurn ? { ['--turn-color' as any]: p.color } : undefined}
                >
                  <TeamPenaltyPopover
                    teamName={p.name}
                    penalty={p.penalty}
                    currentScore={p.score}
                    currentStreak={p.streak || 0}
                    onSetPenalty={(pen) => handleSetPenalty(p.id, pen)}
                    onAdjustScore={(delta) =>
                      setPlayers(prev => prev.map(item => (item.id === p.id ? { ...item, score: item.score + delta } : item)))
                    }
                    onAdjustStreak={(delta) =>
                      setPlayers(prev => prev.map(item => (item.id === p.id ? { ...item, streak: Math.min(4, Math.max(0, (item.streak || 0) + delta)) } : item)))
                    }
                    onExpel={() => handleExpelPlayer(p.id)}
                  >
                    <span
                      className={`font-black truncate max-w-[70px] cursor-pointer hover:underline ${
                        isTurn ? 'active-turn-name' : ''
                      }`}
                      style={{ color: p.color, ...(isTurn ? { ['--turn-color' as any]: p.color } : {}) }}
                    >
                      {p.name}
                    </span>
                  </TeamPenaltyPopover>
                  <span className="font-black text-amber-400 tabular-nums">{p.score}</span>
                  {(p.streak || 0) >= 1 && (
                    <span className="text-amber-300 font-black text-[9px]">🔥{Math.min(4, p.streak || 0)}</span>
                  )}
                  <button
                    type="button"
                    disabled={Boolean(usedJokers[p.id]) || !isTurn}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!isTurn || usedJokers[p.id]) return;
                      setUsedJokers(prev => ({ ...prev, [p.id]: true }));
                      setIsJokerQuestion(true);
                      playSfx('sparkle');
                    }}
                    className={`px-1 py-0.2 rounded text-[9px] font-bold border ${
                      usedJokers[p.id]
                        ? 'opacity-30 border-transparent text-[rgb(var(--c-muted))] line-through cursor-not-allowed'
                        : !isTurn
                        ? 'opacity-40 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] cursor-not-allowed'
                        : isJokerQuestion && isTurn
                        ? 'bg-amber-500 text-slate-950 border-amber-300 font-black cursor-pointer'
                        : 'surface border-[rgb(var(--c-border))] text-amber-400 hover:border-amber-400 cursor-pointer'
                    }`}
                    title={
                      usedJokers[p.id]
                        ? 'تم استخدام الجوكر'
                        : !isTurn
                        ? 'يُفعّل الجوكر عند دور هذا الفريق فقط'
                        : 'تفعيل سؤال الجوكر للخزينة التالية (+50/-50)'
                    }
                  >
                    🃏
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </GameplayHeaderPortal>

      {/* 2D Royal Bank Vault Chamber + Armored Safes Matrix */}
      <div className="flex-1 min-h-0 surface rounded-3xl border border-[rgb(var(--c-border))] p-2 md:p-3 shadow-xl overflow-y-auto flex flex-col">
        <Arena3DVault
          safes={safes}
          activeTeamColor={activePlayer.color}
          isJokerActive={isJokerQuestion}
          lastOpenedSafeId={selectedSafe?.id ?? null}
          paused={showQuestion || Boolean(revealedPrize)}
          onSelectSafe={(safeId) => {
            const target = safes.find(s => s.id === safeId && !s.opened);
            if (target) handleOpenSafeClick(target);
          }}
        />

        <div className="grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5 sm:gap-3 max-w-5xl mx-auto w-full my-auto">
          {safes.map(safe => (
            <button
              key={safe.id}
              type="button"
              disabled={safe.opened}
              onClick={() => handleOpenSafeClick(safe)}
              className={`aspect-square rounded-2xl p-3 flex flex-col items-center justify-between border-2 transition-all cursor-pointer relative overflow-hidden group ${
                safe.opened
                  ? 'border-emerald-500/50 bg-gradient-to-b from-emerald-950/60 to-slate-950 opacity-80 cursor-default shadow-inner'
                  : 'border-amber-500/60 bg-gradient-to-b from-slate-800 via-slate-900 to-slate-950 hover:scale-105 hover:border-amber-300 shadow-[0_8px_20px_rgba(0,0,0,0.6),inset_0_2px_4px_rgba(255,255,255,0.15)] active:scale-95'
              }`}
            >
              {/* Metallic Vault Hinges on Left Edge */}
              <div className="absolute left-1 top-1/4 w-1.5 h-3 rounded-r bg-slate-500/60" />
              <div className="absolute left-1 bottom-1/4 w-1.5 h-3 rounded-r bg-slate-500/60" />

              <div className="flex items-center justify-between w-full text-xs sm:text-sm font-black text-[rgb(var(--c-muted))] z-10">
                <span className="px-2 py-0.5 rounded-md bg-black/50 text-amber-300 font-mono">#{safe.id}</span>
                {safe.opened ? (
                  <Icon name="CheckCircle" size={18} className="text-emerald-400" />
                ) : (
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-400 shadow-[0_0_8px_#f59e0b] animate-pulse" />
                )}
              </div>

              {/* Stylized Vault Combination Wheel or Opened Gem */}
              <div className="my-auto flex items-center justify-center z-10">
                {safe.opened ? (
                  <div className="animate-pop drop-shadow-[0_0_12px_rgba(16,185,129,0.7)]">
                    <Icon name={safe.prize ? 'Gem' : 'Unlock'} size={36} className="text-emerald-400" />
                  </div>
                ) : (
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-full border-4 border-amber-400/80 bg-gradient-to-br from-slate-700 to-slate-950 shadow-[0_4px_12px_rgba(0,0,0,0.8),inset_0_2px_4px_rgba(251,191,36,0.4)] flex items-center justify-center group-hover:rotate-90 transition-transform duration-500">
                    <div className="w-4 h-4 rounded-full bg-gradient-to-tr from-amber-500 to-yellow-300 shadow-md" />
                  </div>
                )}
              </div>

              <div className="text-xs sm:text-sm font-display font-black truncate w-full text-center z-10">
                {safe.opened ? (
                  <span className="text-emerald-400">+{safe.prize?.points || 0} نقطة</span>
                ) : (
                  <span className="text-amber-300 group-hover:text-amber-200">خزينة {safe.id}</span>
                )}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Dual-Side Smartboard Docks for Vault Arena */}
      <DualSideGameDock
        activeTeamName={activePlayer.name}
        activeTeamColor={activePlayer.color}
        onStartQuestion={() => {
          if (revealedPrize) {
            closePrizeModal();
            return;
          }
          const nextSafe = safes.find(s => !s.opened);
          if (nextSafe) handleOpenSafeClick(nextSafe);
        }}
        startLabel={revealedPrize ? 'متابعة الخزائن 🚀' : 'فتح الخزينة التالية 🔐'}
        onJoker={
          !usedJokers[activePlayer.id] && !isJokerQuestion && !revealedPrize
            ? () => {
                setUsedJokers(prev => ({ ...prev, [activePlayer.id]: true }));
                setIsJokerQuestion(true);
                playSfx('sparkle');
              }
            : undefined
        }
        jokerAvailable={!usedJokers[activePlayer.id] && !isJokerQuestion}
        jokerUsed={Boolean(usedJokers[activePlayer.id])}
        jokerBadgeText="خزينة الجوكر الملكية (+50 نقطة إضافية) · وعند الخطأ خصم -50 نقطة"
      />

      {/* Prize Reveal Modal */}
      {revealedPrize && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 animate-pop">
          <div className="w-full max-w-md surface rounded-3xl border-2 border-amber-400 p-6 shadow-2xl text-center">
            <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-amber-400 to-yellow-500 text-slate-950 flex items-center justify-center mx-auto mb-4 shadow-xl border-4 border-white animate-bounce-subtle">
              <Icon name="Gem" size={44} />
            </div>

            <div className="inline-block px-3 py-1 rounded-full bg-amber-500/20 text-amber-400 font-bold text-xs mb-2">
              🎉 فُتحت الخزينة بنجاح!
            </div>

            <h3 className="font-display text-2xl sm:text-3xl font-black mb-1 text-[rgb(var(--c-text))]">
              {revealedPrize.prize.title}!
            </h3>

            <p className="text-xs sm:text-sm text-[rgb(var(--c-muted))] mb-4">
              {revealedPrize.prize.desc}
            </p>

            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-400/40 mb-6">
              <div className="font-display font-black text-3xl text-amber-400">
                +{revealedPrize.prize.points} نقطة 💰
              </div>
              <div className="text-xs text-[rgb(var(--c-muted))] mt-1">
                تمت إضافتها إلى رصيد: {revealedPrize.player.name}
              </div>
            </div>

            <Btn size="lg" onClick={closePrizeModal} className="w-full bg-amber-500 hover:bg-amber-600 text-slate-950 font-black">
              <Icon name="Check" size={20} /> متابعة الخزائن التالية 🚀
            </Btn>
          </div>
        </div>
      )}
    </div>
  );
}
