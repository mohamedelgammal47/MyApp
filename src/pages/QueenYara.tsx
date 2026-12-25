import { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuizSession, useSettings, useAudio } from '../store';
import { MEDIA, resolveCorrectIndex, interactionMode } from '../appData';
import { Btn, Icon } from '../components/ui';
import QuestionStage from '../components/QuestionStage';
import Confetti from '../components/Confetti';
import { saveSession, updateQuiz } from '../quizApi';
import { saveActiveSession, clearActiveSession } from '../lib/sessionRecovery';
import { GameSetupTimerSection } from '../components/QuestionTimerControls';
import { TeamCategorySelector, TeamCountSelector } from '../components/GameTeamSetup';
import { deduplicateQuestionList, markQuestionDeleted, swapQuestionInList } from '../lib/jokerEngine';
import { prepareBalancedQuestions } from '../lib/attentionQuestionEngine';
import { generatePresetNames, getStandardNamingOptions, isIndividualCategory } from '../lib/teamPresets';
import GameResetButton from '../components/GameResetButton';
import { WhatsAppShareButton, formatCertificateForWhatsApp, shareToWhatsApp } from '../components/WhatsAppShareButton';

const CertificateModal = lazy(() =>
  import('../components/ClassroomRewardTools').then(m => ({ default: m.CertificateModal }))
);
import { FormattedText } from '../lib/formatScientific';
import GameProgressBar from '../components/GameProgressBar';
import { TeamPenaltyPopover } from '../components/TeamPenaltyPopover';
import { GameplayHeaderPortal } from '../components/GameplayHeaderPortal';

type NamingCategory = 'boys_groups' | 'girls_groups' | 'boys_ind' | 'girls_ind';
type RankLevel = 0 | 1 | 2 | 3;

interface KingdomTeam {
  id: string;
  name: string;
  color: string;
  correctCount: number;
  level: RankLevel;
  usedAbilities: Record<RankLevel, boolean>;
  frozenTurns: number;
}

interface RankDefinition {
  level: RankLevel;
  titleBoys: string;
  titleGirls: string;
  icon: string;
  accent: string;
  bgTint: string;
  borderTint: string;
  abilityName: string;
  abilityDesc: string;
  abilityIcon: string;
}

const RANK_DEFINITIONS: RankDefinition[] = [
  {
    level: 0,
    titleBoys: 'خادم',
    titleGirls: 'خادمة',
    icon: 'Shield',
    accent: '#94A3B8',
    bgTint: 'rgba(148, 163, 184, 0.12)',
    borderTint: 'rgba(148, 163, 184, 0.45)',
    abilityName: 'مهلة البداية',
    abilityDesc: 'إضافة +15 ثانية لمؤقت السؤال (أو كشف تلميح المساعدة)',
    abilityIcon: 'Clock',
  },
  {
    level: 1,
    titleBoys: 'فارس',
    titleGirls: 'وصيفة',
    icon: 'Swords',
    accent: '#38BDF8',
    bgTint: 'rgba(56, 189, 248, 0.14)',
    borderTint: 'rgba(56, 189, 248, 0.5)',
    abilityName: 'حذف خيارين',
    abilityDesc: 'حذف إجابتين خاطئتين في الاختيار من متعدد (أو تلميح +10ث)',
    abilityIcon: 'Sparkles',
  },
  {
    level: 2,
    titleBoys: 'أمير',
    titleGirls: 'أميرة',
    icon: 'Gem',
    accent: '#A78BFA',
    bgTint: 'rgba(167, 139, 250, 0.16)',
    borderTint: 'rgba(167, 139, 250, 0.55)',
    abilityName: 'تجميد منافس',
    abilityDesc: 'اختيار فريق منافس لتخطي دوره القادم مرة واحدة',
    abilityIcon: 'Snowflake',
  },
  {
    level: 3,
    titleBoys: 'ملك',
    titleGirls: 'ملكة',
    icon: 'Crown',
    accent: '#FBBF24',
    bgTint: 'rgba(251, 191, 36, 0.18)',
    borderTint: 'rgba(251, 191, 36, 0.65)',
    abilityName: 'التاج المضاعف',
    abilityDesc: 'احتساب السؤال التالي كإجابتين صحيحتين (+2 تقدم) عند الصواب',
    abilityIcon: 'Award',
  },
];

const TEAM_COLORS = [
  '#2563EB', '#E11D48', '#059669', '#D97706',
  '#7C3AED', '#0891B2', '#DC2626', '#CA8A04',
  '#4F46E5', '#0D9488', '#65A30D', '#DB2777',
  '#0284C7', '#EA580C', '#9333EA', '#16A34A',
  '#4338CA', '#BE123C', '#0F766E', '#B45309',
];

function computeRankLevel(correctCount: number, stepsPerLevel: number): RankLevel {
  if (correctCount >= stepsPerLevel * 3) return 3;
  if (correctCount >= stepsPerLevel * 2) return 2;
  if (correctCount >= stepsPerLevel) return 1;
  return 0;
}

function getRankTitle(level: RankLevel, isGirls: boolean): string {
  const def = RANK_DEFINITIONS[level] || RANK_DEFINITIONS[0];
  return isGirls ? def.titleGirls : def.titleBoys;
}

function extractAnswerHintClue(q: any): string {
  if (!q) return '';
  if (q.hint && String(q.hint).trim()) return String(q.hint).trim();
  const ans = String(q.answer || '').trim();
  if (!ans) return '';
  const words = ans.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return `تبدأ الإجابة بحرف: (${ans.charAt(0)})`;
  return `بداية الإجابة: "${words.slice(0, Math.min(2, words.length)).join(' ')} ..."`;
}

export default function QueenYara() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz, sessionStats, resetSessionStats } = useQuizSession();
  const { settings } = useSettings();
  const { playSfx, startMusic, stopMusic } = useAudio();

  // Setup state
  const [stage, setStage] = useState<'setup' | 'board' | 'question' | 'results'>('setup');
  const [namingCategory, setNamingCategory] = useState<NamingCategory>('girls_groups');
  const [teamCount, setTeamCount] = useState<number>(4);
  const [stepsPerLevel, setStepsPerLevel] = useState<number>(3);
  const [teamNames, setTeamNames] = useState<string[]>(() => generatePresetNames('girls_groups', 4));

  // Gameplay state
  const [teams, setTeams] = useState<KingdomTeam[]>([]);
  const [turn, setTurn] = useState<number>(0);
  const [qIndex, setQIndex] = useState<number>(0);
  const [gameQuestions, setGameQuestions] = useState<any[]>(() => activeQuiz?.questions || []);
  const [activeQuestion, setActiveQuestion] = useState<any>(null);
  const [burst, setBurst] = useState<number>(0);

  // Interactive feedback & ability states
  const [boardNotice, setBoardNotice] = useState<{ text: string; tone: 'promo' | 'freeze' | 'info' } | null>(null);
  const [showFreezePicker, setShowFreezePicker] = useState<boolean>(false);
  const [doubleStepArmed, setDoubleStepArmed] = useState<boolean>(false);
  const [eliminatedChoices, setEliminatedChoices] = useState<number[]>([]);
  const [timerBoost, setTimerBoost] = useState<{ nonce: number; seconds: number }>({ nonce: 0, seconds: 0 });
  const [abilityClue, setAbilityClue] = useState<string | null>(null);
  const [questionAbilityNote, setQuestionAbilityNote] = useState<string | null>(null);

  // Results / Certificates / Missed Questions review
  const [selectedCertTeam, setSelectedCertTeam] = useState<{ name: string; subtitle?: string } | null>(null);
  const [reviewingMissed, setReviewingMissed] = useState<boolean>(false);
  const [missedIdx, setMissedIdx] = useState<number>(0);

  const isGirlsMode = namingCategory === 'girls_groups' || namingCategory === 'girls_ind';
  const isIndividual = isIndividualCategory(namingCategory);
  const questions = gameQuestions.length > 0 ? gameQuestions : (activeQuiz?.questions || []);

  useEffect(() => {
    if (!activeQuiz) nav('/', { replace: true });
  }, [activeQuiz, nav]);

  useEffect(() => () => stopMusic(), [stopMusic]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (selectedCertTeam) {
        e.preventDefault();
        setSelectedCertTeam(null);
      } else if (reviewingMissed) {
        e.preventDefault();
        setReviewingMissed(false);
      } else if (showFreezePicker) {
        e.preventDefault();
        setShowFreezePicker(false);
      } else if (stage === 'question') {
        e.preventDefault();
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
  }, [stage, selectedCertTeam, reviewingMissed, showFreezePicker]);

  useEffect(() => {
    setTeamNames(generatePresetNames(namingCategory, teamCount));
  }, [namingCategory, teamCount]);

  // Restore session if arriving from ResumeSessionModal
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumed && resumed.gameType === 'queen-yara' && resumed.customData && activeQuiz) {
      const d = resumed.customData;
      if (d.namingCategory) setNamingCategory(d.namingCategory);
      if (typeof d.stepsPerLevel === 'number') setStepsPerLevel(d.stepsPerLevel);
      if (Array.isArray(d.teams) && d.teams.length >= 2) {
        setTeams(d.teams);
        setTeamCount(d.teams.length);
      }
      if (typeof d.turn === 'number') setTurn(d.turn);
      if (typeof resumed.currentQuestionIndex === 'number') setQIndex(resumed.currentQuestionIndex);
      if (Array.isArray(d.gameQuestions) && d.gameQuestions.length > 0) {
        setGameQuestions(d.gameQuestions);
      } else {
        const cleaned = deduplicateQuestionList(activeQuiz.questions || []);
        setGameQuestions(prepareBalancedQuestions(cleaned, (d.teams || []).length || 4));
      }
      setStage('board');
      startMusic();
    }
  }, [loc.state, activeQuiz, startMusic]);

  const handleShuffleNames = () => {
    setTeamNames(prev =>
      generatePresetNames(namingCategory, teamCount, {
        shuffle: true,
        avoidSameAs: prev,
      })
    );
  };

  const persistSessionSnapshot = (nextTeams: KingdomTeam[], nextTurn: number, nextQIdx: number, qList: any[]) => {
    if (!activeQuiz) return;
    saveActiveSession({
      gameType: 'queen-yara',
      gameTitle: 'مملكة الملكة يارا',
      route: '/queen-yara',
      quiz: activeQuiz,
      currentQuestionIndex: nextQIdx,
      totalQuestions: qList.length,
      players: nextTeams.map(t => ({
        name: `${t.name} (${getRankTitle(t.level, isGirlsMode)})`,
        score: t.correctCount,
        color: t.color,
      })),
      scoresSummary: nextTeams.map(t => `${t.name}: ${getRankTitle(t.level, isGirlsMode)} (${t.correctCount})`).join(' · '),
      customData: {
        namingCategory,
        stepsPerLevel,
        teams: nextTeams,
        turn: nextTurn,
        gameQuestions: qList,
      },
    });
  };

  const handleStart = () => {
    if (!activeQuiz) return;
    const cleaned = deduplicateQuestionList(activeQuiz.questions || []);
    const balanced = prepareBalancedQuestions(cleaned, teamNames.length);
    const initialTeams: KingdomTeam[] = teamNames.map((name, i) => ({
      id: `qy-${i}`,
      name,
      color: TEAM_COLORS[i % TEAM_COLORS.length],
      correctCount: 0,
      level: 0,
      usedAbilities: { 0: false, 1: false, 2: false, 3: false },
      frozenTurns: 0,
    }));

    setGameQuestions(balanced);
    setTeams(initialTeams);
    setTurn(0);
    setQIndex(0);
    setActiveQuestion(null);
    setBoardNotice(null);
    setShowFreezePicker(false);
    setDoubleStepArmed(false);
    setEliminatedChoices([]);
    setAbilityClue(null);
    setQuestionAbilityNote(null);
    resetSessionStats();
    setStage('board');
    playSfx('click');
    startMusic();
    persistSessionSnapshot(initialTeams, 0, 0, balanced);
  };

  const finishGame = (finalTeams?: KingdomTeam[]) => {
    clearActiveSession();
    const list = finalTeams || teams;
    const sorted = [...list].sort((a, b) => {
      if (b.level !== a.level) return b.level - a.level;
      return b.correctCount - a.correctCount;
    });
    if (activeQuiz) {
      saveSession({
        quizName: activeQuiz.name,
        mode: 'queen-yara',
        players: sorted.map(t => ({
          name: `${t.name} (${getRankTitle(t.level, isGirlsMode)})`,
          score: t.correctCount,
          color: t.color,
        })),
      }).catch(() => {});
    }
    setBurst(b => b + 1);
    playSfx(MEDIA.applause);
    setStage('results');
  };

  const openCurrentQuestion = () => {
    if (qIndex >= questions.length) {
      finishGame();
      return;
    }
    setActiveQuestion(questions[qIndex]);
    setEliminatedChoices([]);
    setAbilityClue(null);
    setQuestionAbilityNote(null);
    setShowFreezePicker(false);
    playSfx('click');
    setStage('question');
  };

  const advanceTurnHandlingFreeze = (updatedTeams: KingdomTeam[], fromTurn: number): { nextTurn: number; updated: KingdomTeam[]; freezeBanner: string | null } => {
    const count = updatedTeams.length;
    if (count === 0) return { nextTurn: 0, updated: updatedTeams, freezeBanner: null };

    const working = updatedTeams.map(t => ({ ...t }));
    const skippedNames: string[] = [];

    for (let step = 1; step <= count; step++) {
      const candidateIdx = (fromTurn + step) % count;
      if (working[candidateIdx].frozenTurns > 0) {
        working[candidateIdx].frozenTurns = Math.max(0, working[candidateIdx].frozenTurns - 1);
        skippedNames.push(working[candidateIdx].name);
      } else {
        const freezeBanner =
          skippedNames.length > 0
            ? `❄️ تم تخطي دور (${skippedNames.join('، ')}) بسبب التجميد الملكي!`
            : null;
        return { nextTurn: candidateIdx, updated: working, freezeBanner };
      }
    }

    const fallbackIdx = (fromTurn + 1) % count;
    return { nextTurn: fallbackIdx, updated: working, freezeBanner: null };
  };

  const handleQuestionFinish = (result: 'correct' | 'wrong' | 'skip') => {
    const currentTeam = teams[turn];
    if (!currentTeam) return;

    const wasDoubleArmed = doubleStepArmed && currentTeam.level === 3;
    setDoubleStepArmed(false);
    setEliminatedChoices([]);
    setAbilityClue(null);
    setQuestionAbilityNote(null);

    let activeList = questions;
    let nextQIdx = qIndex + 1;
    let nextTeams = teams.map(t => ({ ...t, usedAbilities: { ...t.usedAbilities } }));

    if (result === 'skip') {
      const swapped = swapQuestionInList(questions, qIndex, activeQuiz?.questions);
      activeList = swapped.updatedList;
      nextQIdx = swapped.newIndex;
      setGameQuestions(activeList);
    }

    let promoMessage: string | null = null;

    if (result === 'correct') {
      const increment = wasDoubleArmed ? 2 : 1;
      const target = nextTeams[turn];
      const prevLevel = target.level;
      const nextCorrect = target.correctCount + increment;
      const nextLevel = computeRankLevel(nextCorrect, stepsPerLevel);

      target.correctCount = nextCorrect;
      target.level = nextLevel;
      if (wasDoubleArmed) {
        target.usedAbilities[3] = true;
      }

      if (nextLevel > prevLevel) {
        const newRankTitle = getRankTitle(nextLevel, isGirlsMode);
        const newAbility = RANK_DEFINITIONS[nextLevel].abilityName;
        promoMessage = `ترقّت ${target.name} إلى مستوى (${newRankTitle}) وفتحت ميزة: ${newAbility}!`;
        setBurst(b => b + 1);
        playSfx(MEDIA.applause);
      }
    } else if (result === 'wrong' && wasDoubleArmed) {
      // Wrong answer: does NOT advance, consumes armed crown strike if used
      nextTeams[turn].usedAbilities[3] = true;
    }

    // Check if all questions are finished
    if (result !== 'skip' && nextQIdx >= activeList.length) {
      setTeams(nextTeams);
      setQIndex(nextQIdx);
      finishGame(nextTeams);
      return;
    }

    const { nextTurn, updated, freezeBanner } = advanceTurnHandlingFreeze(nextTeams, turn);

    setTeams(updated);
    setTurn(nextTurn);
    setQIndex(nextQIdx);

    if (promoMessage) {
      setBoardNotice({ text: promoMessage, tone: 'promo' });
    } else if (freezeBanner) {
      setBoardNotice({ text: freezeBanner, tone: 'freeze' });
    } else {
      setBoardNotice(null);
    }

    setStage('board');
    persistSessionSnapshot(updated, nextTurn, nextQIdx, activeList);
  };

  // Teacher utility: Swap current question without touching team level abilities
  const handleTeacherSwapQuestion = () => {
    const res = swapQuestionInList(questions, qIndex, activeQuiz?.questions);
    setGameQuestions(res.updatedList);
    setQIndex(res.newIndex);
    setActiveQuestion(res.nextQuestion);
    setEliminatedChoices([]);
    setAbilityClue(null);
    setQuestionAbilityNote(null);
  };

  // Teacher utility: Delete out-of-curriculum question permanently without affecting team abilities
  const handleTeacherDeleteQuestion = () => {
    const currentQ = activeQuestion || questions[qIndex];
    if (currentQ) {
      markQuestionDeleted(currentQ);
    }
    if (activeQuiz && currentQ) {
      const updatedMaster = (activeQuiz.questions || []).filter((item: any) => item !== currentQ && item.question !== currentQ.question);
      const updatedQuiz = { ...activeQuiz, questions: updatedMaster };
      setActiveQuiz(updatedQuiz);
      if (activeQuiz.id) {
        updateQuiz(activeQuiz.id, { questions: updatedMaster }).catch(() => {});
      }
    }
    const remaining = questions.filter((_: any, idx: number) => idx !== qIndex);
    if (remaining.length === 0) {
      setGameQuestions([]);
      finishGame();
      return;
    }
    const safeIdx = Math.min(qIndex, remaining.length - 1);
    setGameQuestions(remaining);
    setQIndex(safeIdx);
    setActiveQuestion(remaining[safeIdx]);
    setEliminatedChoices([]);
    setAbilityClue(null);
    setQuestionAbilityNote(null);
  };

  // Interactive Level Ability Handlers (Strictly separate from Swap / Delete!)
  const activeTeam = teams[turn];
  const canUseCurrentAbility = Boolean(activeTeam && !activeTeam.usedAbilities[activeTeam.level]);

  const markTeamAbilityUsed = (teamIdx: number, level: RankLevel) => {
    setTeams(prev =>
      prev.map((t, idx) =>
        idx === teamIdx ? { ...t, usedAbilities: { ...t.usedAbilities, [level]: true } } : t
      )
    );
  };

  const handleActivateLevel0StartBoost = () => {
    if (!activeTeam || activeTeam.level !== 0 || activeTeam.usedAbilities[0]) return;
    markTeamAbilityUsed(turn, 0);
    playSfx('click');

    const hasTimer =
      typeof settings?.quizTimer === 'number' && (settings.quizTimer > 0 || settings.explicitZeroTimer)
        ? settings.quizTimer > 0
        : true;

    if (hasTimer) {
      setTimerBoost(prev => ({ nonce: prev.nonce + 1, seconds: 15 }));
      setQuestionAbilityNote('تم تفعيل مهلة البداية: +15 ثانية إضافية للفريق!');
    } else {
      const clue = extractAnswerHintClue(activeQuestion);
      setAbilityClue(clue || 'المؤقت مفتوح — للفريق فرصة تشاور جماعي إضافية قبل الحسم!');
      setQuestionAbilityNote('تم تفعيل دعم البداية للفريق!');
    }
  };

  const handleActivateLevel1EliminateTwo = () => {
    if (!activeTeam || activeTeam.level !== 1 || activeTeam.usedAbilities[1] || !activeQuestion) return;
    markTeamAbilityUsed(turn, 1);
    playSfx('click');

    const mode = interactionMode(activeQuestion);
    const choices: string[] = Array.isArray(activeQuestion.choices) ? activeQuestion.choices : [];

    if (mode === 'choice' && choices.length >= 3) {
      const correctIdx = resolveCorrectIndex(activeQuestion);
      const wrongIndices = choices
        .map((_, idx) => idx)
        .filter(idx => idx !== correctIdx);
      const shuffledWrong = [...wrongIndices].sort(() => Math.random() - 0.5);
      const toEliminate = shuffledWrong.slice(0, Math.min(2, Math.max(1, choices.length - 2)));
      setEliminatedChoices(toEliminate);
      setQuestionAbilityNote('ميزة الفارس / الوصيفة: تم حذف خيارين خاطئين!');
    } else {
      const clue = extractAnswerHintClue(activeQuestion);
      setAbilityClue(clue || 'تم منح الفريق +10 ثوانٍ إضافية للتفكير!');
      setTimerBoost(prev => ({ nonce: prev.nonce + 1, seconds: 10 }));
      setQuestionAbilityNote('ميزة الفارس / الوصيفة: تلميح مساعد + 10 ثوانٍ!');
    }
  };

  const handleApplyFreezeTarget = (targetIdx: number) => {
    if (!activeTeam || activeTeam.level !== 2 || activeTeam.usedAbilities[2]) return;
    if (targetIdx === turn || !teams[targetIdx]) return;

    const targetName = teams[targetIdx].name;
    setTeams(prev =>
      prev.map((t, idx) => {
        if (idx === turn) {
          return { ...t, usedAbilities: { ...t.usedAbilities, 2: true } };
        }
        if (idx === targetIdx) {
          return { ...t, frozenTurns: t.frozenTurns + 1 };
        }
        return t;
      })
    );
    setShowFreezePicker(false);
    playSfx('click');
    const msg = `❄️ أمر ملكي من (${activeTeam.name}): تجميد دور (${targetName}) القادم!`;
    if (stage === 'question') {
      setQuestionAbilityNote(msg);
    } else {
      setBoardNotice({ text: msg, tone: 'freeze' });
    }
  };

  const handleExpelTeam = (target: number | string) => {
    const idx =
      typeof target === 'number'
        ? target
        : teams.findIndex((t, i) => String(i) === String(target) || t.id === String(target) || t.name === String(target));
    if (idx < 0 || idx >= teams.length) return;

    const expelledName = teams[idx].name;
    const nextTeams = teams.filter((_, k) => k !== idx);
    setTeams(nextTeams);
    setShowFreezePicker(false);
    setDoubleStepArmed(false);
    setEliminatedChoices([]);
    setAbilityClue(null);
    setQuestionAbilityNote(null);
    setBoardNotice({ text: `🚫 تم استبعاد (${expelledName}) من المملكة بقرار المعلم.`, tone: 'freeze' });

    if (nextTeams.length <= 1) {
      setTurn(0);
      finishGame(nextTeams);
      return;
    }

    if (turn === idx) {
      setTurn(idx % nextTeams.length);
      setStage('board');
    } else if (turn > idx) {
      setTurn(turn - 1);
    }
  };

  const handleActivateLevel3DoubleCrown = () => {
    if (!activeTeam || activeTeam.level !== 3 || activeTeam.usedAbilities[3] || doubleStepArmed) return;
    setDoubleStepArmed(true);
    playSfx('click');
    const msg = `👑 التاج المضاعف نشط لـ (${activeTeam.name}): الإجابة الصحيحة تحسب بسؤالين (+2)!`;
    if (stage === 'question') {
      setQuestionAbilityNote(msg);
    } else {
      setBoardNotice({ text: msg, tone: 'promo' });
    }
  };

  const sortedRanking = useMemo(() => {
    return [...teams].sort((a, b) => {
      if (b.level !== a.level) return b.level - a.level;
      return b.correctCount - a.correctCount;
    });
  }, [teams]);

  if (!activeQuiz) return null;

  // ===================== 1. SETUP STAGE =====================
  if (stage === 'setup') {
    const remainingQuestionsTotal = deduplicateQuestionList(activeQuiz.questions || []).length;
    return (
      <div className="min-h-full p-4 sm:p-6 flex flex-col items-center justify-center">
        <div className="w-full max-w-5xl flex items-center justify-between gap-3 flex-wrap mb-4">
          <div className="flex items-center gap-3.5">
            <div className="w-13 h-13 rounded-2xl bg-purple-700 text-amber-300 border-b-4 border-purple-950 flex items-center justify-center shrink-0 shadow-md">
              <Icon name="Crown" size={28} strokeWidth={2.4} duotone />
            </div>
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-black text-[rgb(var(--c-text))] leading-tight">
                مملكة الملكة يارا
              </h1>
              <p className="text-xs sm:text-sm text-[rgb(var(--c-muted))] mt-0.5">
                تدرّج الفرق عبر 4 مستويات ملكية حتى نهاية الأسئلة (<span className="tabular-nums font-bold">{remainingQuestionsTotal}</span> سؤالاً)
              </p>
            </div>
          </div>
          <Btn variant="outline" size="md" onClick={() => nav('/games', { replace: true })}>
            <Icon name="ArrowRight" size={16} />
            <span>رجوع للألعاب</span>
          </Btn>
        </div>

        <div className="w-full max-w-5xl surface rounded-3xl border-2 border-[rgb(var(--c-border))] p-5 sm:p-6 shadow-md space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            {/* Column 1: Teams, Count & Steps Per Level */}
            <div className="space-y-4">
              <TeamCategorySelector
                label="نوع المجموعات والمسميات الملكية:"
                value={namingCategory}
                options={getStandardNamingOptions('groups')}
                onChange={v => setNamingCategory(v as NamingCategory)}
                accent="primary"
                onShuffleNames={handleShuffleNames}
                previewNames={teamNames}
              />

              <TeamCountSelector
                count={teamCount}
                onChange={setTeamCount}
                isIndividual={isIndividual}
                accent="primary"
                maxGroup={16}
                maxIndividual={24}
                presets={[2, 3, 4, 5, 6, 8, 10, 12]}
              />

              <div className="surface2 rounded-2xl p-3.5 border border-[rgb(var(--c-border))] space-y-2">
                <div className="font-display font-bold text-sm text-[rgb(var(--c-text))] text-right">
                  عدد الأسئلة للترقية إلى المستوى التالي:
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setStepsPerLevel(3)}
                    className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-display font-black border-2 transition-all cursor-pointer whitespace-nowrap ${
                      stepsPerLevel === 3
                        ? 'bg-[rgb(var(--color-primary))] text-white border-[rgb(var(--color-primary))] shadow-sm'
                        : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                    }`}
                  >
                    3 أسئلة (قياسي · 9 للعرش)
                  </button>
                  <button
                    type="button"
                    onClick={() => setStepsPerLevel(2)}
                    className={`px-3 py-2 rounded-xl text-xs sm:text-sm font-display font-black border-2 transition-all cursor-pointer whitespace-nowrap ${
                      stepsPerLevel === 2
                        ? 'bg-[rgb(var(--color-primary))] text-white border-[rgb(var(--color-primary))] shadow-sm'
                        : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))]'
                    }`}
                  >
                    سؤالان (سريع · 6 للعرش)
                  </button>
                </div>
              </div>
            </div>

            {/* Column 2: 4-Level Ladder & Timer */}
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2.5">
                {RANK_DEFINITIONS.map(rank => (
                  <div
                    key={rank.level}
                    className="rounded-2xl p-3 border text-right flex flex-col gap-1"
                    style={{ backgroundColor: rank.bgTint, borderColor: rank.borderTint }}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-display font-black text-sm text-[rgb(var(--c-text))]">
                        {isGirlsMode ? rank.titleGirls : rank.titleBoys}
                      </span>
                      <Icon name={rank.icon} size={17} style={{ color: rank.accent }} />
                    </div>
                    <div className="text-[11px] font-display font-bold" style={{ color: rank.accent }}>
                      ميزة: {rank.abilityName}
                    </div>
                    <div className="text-[11px] text-[rgb(var(--c-muted))] leading-snug">
                      {rank.abilityDesc}
                    </div>
                  </div>
                ))}
              </div>

              <GameSetupTimerSection />
            </div>
          </div>

          <div className="pt-2 border-t border-[rgb(var(--c-border))]">
            <Btn size="lg" onClick={handleStart} className="w-full justify-center text-lg py-3.5">
              <Icon name="Play" size={22} />
              <span>بدء منافسة مملكة الملكة يارا</span>
            </Btn>
          </div>
        </div>
      </div>
    );
  }

  // ===================== 2. RESULTS / VICTORY STAGE =====================
  if (stage === 'results') {
    const missedQuestions = sessionStats?.missedQuestions || [];
    const champion = sortedRanking[0];
    const championRank = champion ? getRankTitle(champion.level, isGirlsMode) : '';

    if (reviewingMissed && missedQuestions.length > 0) {
      const currentMissedQ = missedQuestions[missedIdx] || missedQuestions[0];
      return (
        <div className="h-full flex flex-col overflow-hidden">
          <div className="shrink-0 px-4 py-2 surface border-b border-[rgb(var(--c-border))] flex items-center justify-between gap-3 flex-wrap">
            <span className="font-display font-black text-xs sm:text-sm text-amber-400">
              مراجعة الأسئلة الصعبة ({missedIdx + 1} من {missedQuestions.length})
            </span>
            <button
              type="button"
              onClick={() => setReviewingMissed(false)}
              className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-display font-black text-xs cursor-pointer"
            >
              العودة للنتائج
            </button>
          </div>
          <div className="flex-1 min-h-0">
            <QuestionStage
              key={`qy-missed-${missedIdx}`}
              question={currentMissedQ}
              badge={`تثبيت المفهوم · ${missedIdx + 1} / ${missedQuestions.length}`}
              disableTimer
              skipSessionTracking
              finishLabel={missedIdx + 1 < missedQuestions.length ? 'السؤال التالي' : 'إنهاء المراجعة'}
              onEndQuiz={() => setReviewingMissed(false)}
              onFinish={() => {
                if (missedIdx + 1 < missedQuestions.length) setMissedIdx(i => i + 1);
                else setReviewingMissed(false);
              }}
            />
          </div>
        </div>
      );
    }

    return (
      <div className="h-full overflow-y-auto p-4 sm:p-8 flex flex-col items-center max-w-4xl mx-auto w-full">
        <Confetti trigger={burst} />

        <div className="w-20 h-20 rounded-3xl bg-purple-700 text-amber-300 border-b-4 border-purple-950 flex items-center justify-center mb-3 shadow-lg shrink-0 animate-pop">
          <Icon name="Crown" size={44} strokeWidth={2.4} duotone />
        </div>

        <h1 className="font-display text-2xl sm:text-4xl font-black text-center text-[rgb(var(--c-text))]">
          ختام مملكة الملكة يارا
        </h1>
        <p className="text-sm sm:text-base text-[rgb(var(--c-muted))] mt-1 mb-5 text-center">
          اكتملت جميع الأسئلة ({questions.length} سؤالاً) · الترتيب النهائي حسب المستوى وعدد الإجابات الصحيحة
        </p>

        {/* Champion Highlight & Sharing */}
        {champion && (
          <div className="w-full max-w-2xl mb-5 p-4 sm:p-5 rounded-3xl surface border border-amber-500/45 shadow-lg flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="text-right w-full sm:w-auto">
              <div className="text-xs font-display font-bold text-amber-400">صاحب الصدارة على العرش</div>
              <div className="font-display text-xl sm:text-2xl font-black text-[rgb(var(--c-text))] mt-0.5">
                {champion.name} · <span className="text-amber-400">{championRank}</span>
              </div>
              <div className="text-xs text-[rgb(var(--c-muted))] mt-0.5">
                أجاب {champion.correctCount} {champion.correctCount === 1 ? 'سؤالاً صحيحاً' : 'أسئلة صحيحة'}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap justify-end w-full sm:w-auto">
              <button
                type="button"
                onClick={() =>
                  setSelectedCertTeam({
                    name: champion.name,
                    subtitle: `رتبة ${championRank} (${champion.correctCount} إجابات صحيحة)`,
                  })
                }
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display text-xs sm:text-sm font-black shadow-md cursor-pointer active:scale-95 transition-all"
              >
                <Icon name="Award" size={16} />
                <span>شهادة تقدير</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const text = formatCertificateForWhatsApp({
                    name: `${champion.name} (${championRank})`,
                    customTitle: activeQuiz.name || 'مملكة الملكة يارا',
                    score: champion.correctCount,
                    isTeam: !isIndividual,
                  });
                  shareToWhatsApp(text);
                }}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-display text-xs sm:text-sm font-bold shadow-md cursor-pointer active:scale-95 transition-all"
              >
                <Icon name="Share2" size={15} />
                <span>واتساب</span>
              </button>

              {activeQuiz.questions?.length ? (
                <WhatsAppShareButton
                  quizTitle={activeQuiz.name || 'مملكة الملكة يارا'}
                  questions={activeQuiz.questions}
                  label="مشاركة الأسئلة"
                />
              ) : null}
            </div>
          </div>
        )}

        {/* Final Ranking by Rank + Correct Questions */}
        <div className="w-full max-w-2xl space-y-2.5 mb-6">
          <div className="flex items-center justify-between text-xs font-display font-bold text-[rgb(var(--c-muted))] px-2">
            <span>الفريق والمستوى النهائي</span>
            <span>الأسئلة الصحيحة</span>
          </div>

          {sortedRanking.map((team, idx) => {
            const rankDef = RANK_DEFINITIONS[team.level];
            const rankTitle = getRankTitle(team.level, isGirlsMode);
            return (
              <div
                key={team.id}
                className="rounded-2xl p-3.5 sm:p-4 surface border flex items-center justify-between gap-3"
                style={{
                  borderColor: idx === 0 ? 'rgba(251, 191, 36, 0.55)' : 'rgb(var(--c-border))',
                }}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-8 text-center font-display font-black text-lg text-[rgb(var(--c-text))] shrink-0">
                    {idx + 1}
                  </span>
                  <div
                    className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: rankDef.bgTint, border: `1px solid ${rankDef.borderTint}` }}
                  >
                    <Icon name={rankDef.icon} size={20} style={{ color: rankDef.accent }} />
                  </div>
                  <div className="min-w-0">
                    <div dir="auto" className="font-display font-black text-base sm:text-lg text-[rgb(var(--c-text))] truncate">
                      {team.name}
                    </div>
                    <div className="text-xs font-display font-bold" style={{ color: rankDef.accent }}>
                      المستوى: {rankTitle}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  {idx > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedCertTeam({
                          name: team.name,
                          subtitle: `رتبة ${rankTitle} (${team.correctCount} إجابات صحيحة)`,
                        })
                      }
                      className="text-[11px] text-[rgb(var(--c-muted))] hover:text-amber-400 px-2 py-1 rounded-lg surface2 border border-[rgb(var(--c-border))] cursor-pointer"
                    >
                      شهادة
                    </button>
                  )}
                  <span className="font-display font-black text-lg sm:text-xl tabular-nums text-[rgb(var(--c-text))]">
                    {team.correctCount} سؤال
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Bottom Actions */}
        <div className="flex items-center justify-center gap-3 flex-wrap pb-8">
          {missedQuestions.length > 0 && (
            <Btn
              variant="outline"
              size="lg"
              onClick={() => {
                setMissedIdx(0);
                setReviewingMissed(true);
              }}
            >
              <Icon name="RefreshCw" size={18} />
              <span>مراجعة الأسئلة الصعبة ({missedQuestions.length})</span>
            </Btn>
          )}
          <Btn size="lg" onClick={() => nav('/games', { replace: true })}>
            <Icon name="CheckCircle" size={18} />
            <span>العودة للألعاب</span>
          </Btn>
          <Btn variant="ghost" size="lg" onClick={handleStart}>
            <Icon name="RotateCcw" size={18} />
            <span>إعادة المسابقة</span>
          </Btn>
        </div>

        {selectedCertTeam && (
          <Suspense fallback={null}>
            <CertificateModal
              isOpen={true}
              onClose={() => setSelectedCertTeam(null)}
              winnerName={selectedCertTeam.name}
              isTeam={!isIndividual}
              quizTitle={`${activeQuiz.name || 'مملكة الملكة يارا'} — ${selectedCertTeam.subtitle || ''}`}
            />
          </Suspense>
        )}
      </div>
    );
  }

  // ===================== 3. QUESTION STAGE =====================
  if (stage === 'question' && activeQuestion && activeTeam) {
    const rankTitle = getRankTitle(activeTeam.level, isGirlsMode);
    const levelCorrect =
      activeTeam.level === 3
        ? activeTeam.correctCount
        : activeTeam.correctCount - activeTeam.level * stepsPerLevel;

    const abilityHeaderExtra = (
      <>
        {activeTeam.level === 0 && canUseCurrentAbility && (
          <button
            type="button"
            onClick={handleActivateLevel0StartBoost}
            className="px-2 py-0.5 min-h-[26px] rounded-lg bg-slate-700 hover:bg-slate-600 text-white font-display font-black text-[10px] inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-all whitespace-nowrap shrink-0"
          >
            <Icon name="Clock" size={11} />
            <span>+15ث</span>
          </button>
        )}

        {activeTeam.level === 1 && canUseCurrentAbility && (
          <button
            type="button"
            onClick={handleActivateLevel1EliminateTwo}
            className="px-2 py-0.5 min-h-[26px] rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-display font-black text-[10px] inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-all whitespace-nowrap shrink-0"
          >
            <Icon name="Sparkles" size={11} />
            <span>50/50</span>
          </button>
        )}

        {activeTeam.level === 2 && canUseCurrentAbility && (
          <button
            type="button"
            onClick={() => setShowFreezePicker(v => !v)}
            className="px-2 py-0.5 min-h-[26px] rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-display font-black text-[10px] inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-all whitespace-nowrap shrink-0"
          >
            <Icon name="Snowflake" size={11} />
            <span>تجميد</span>
          </button>
        )}

        {activeTeam.level === 3 && canUseCurrentAbility && !doubleStepArmed && (
          <button
            type="button"
            onClick={handleActivateLevel3DoubleCrown}
            className="px-2 py-0.5 min-h-[26px] rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-black text-[10px] inline-flex items-center gap-1 cursor-pointer active:scale-95 transition-all whitespace-nowrap shrink-0"
          >
            <Icon name="Crown" size={11} />
            <span>×2</span>
          </button>
        )}

        {doubleStepArmed && activeTeam.level === 3 && (
          <span className="px-1.5 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400 text-amber-300 font-display font-black text-[10px] whitespace-nowrap shrink-0">
            ×2 نشط
          </span>
        )}
      </>
    );

    return (
      <div className="h-full flex flex-col overflow-hidden bg-[rgb(var(--color-bg))]">
        {/* Ability feedback strip or clue (only when active) */}
        {(questionAbilityNote || abilityClue) && (
          <div className="shrink-0 px-3 py-1 bg-sky-500/15 border-b border-sky-500/30 text-center text-[11px] sm:text-xs font-display font-bold text-sky-300">
            {questionAbilityNote}
            {abilityClue && (
              <span className="mr-2 text-amber-300">
                · <FormattedText text={abilityClue} />
              </span>
            )}
          </div>
        )}

        {/* Freeze Rival Picker inside Question stage */}
        {showFreezePicker && activeTeam.level === 2 && canUseCurrentAbility && (
          <div className="shrink-0 px-3 py-1.5 surface2 border-b border-violet-500/40 flex items-center justify-center gap-1.5 flex-wrap">
            <span className="text-[11px] font-display font-black text-violet-300">
              اختر المنافس لتجميده:
            </span>
            {teams.map((t, idx) => {
              if (idx === turn) return null;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleApplyFreezeTarget(idx)}
                  className="px-2.5 py-1 rounded-lg surface border border-violet-400/50 hover:bg-violet-600 hover:text-white text-[11px] font-display font-bold cursor-pointer transition-all"
                >
                  ❄️ {t.name} ({getRankTitle(t.level, isGirlsMode)})
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setShowFreezePicker(false)}
              className="px-2 py-1 rounded-lg text-[11px] text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0">
          <QuestionStage
            key={`qy-q-${qIndex}-${activeQuestion.id || activeQuestion.question}`}
            question={activeQuestion}
            badge={`${activeTeam.name} · ${rankTitle} (${activeTeam.level === 3 ? activeTeam.correctCount : `${levelCorrect}/${stepsPerLevel}`})`}
            progress={(qIndex + 1) / Math.max(1, questions.length)}
            teams={teams.map(t => ({
              id: t.id,
              name: t.name,
              score: t.correctCount,
              color: t.color,
            }))}
            activeTeamIndex={turn}
            onExpelTeam={handleExpelTeam}
            onFinish={res => handleQuestionFinish(res)}
            onSwapQuestion={handleTeacherSwapQuestion}
            onDeleteQuestion={handleTeacherDeleteQuestion}
            onEndQuiz={() => finishGame()}
            eliminatedChoiceIndices={eliminatedChoices}
            timerBoost={timerBoost}
            headerExtra={abilityHeaderExtra}
            finishLabel={qIndex + 1 >= questions.length ? 'عرض النتيجة النهائية' : 'العودة للوحة المملكة'}
          />
        </div>
      </div>
    );
  }

  // ===================== 4. MAIN BOARD STAGE =====================
  const remainingCount = Math.max(0, questions.length - qIndex);

  return (
    <div className="h-full flex flex-col overflow-hidden bg-[rgb(var(--color-bg))]">
      <Confetti trigger={burst} />

      <GameplayHeaderPortal>
        <div className="w-full min-w-0 flex flex-col items-center gap-0.5">
          <div className="header-scroll w-full flex items-center justify-center flex-nowrap gap-1.5 overflow-x-auto">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-purple-700/90 text-amber-300 font-display font-black text-[11px] shrink-0 whitespace-nowrap">
              <Icon name="Crown" size={11} />
              <span className="hidden sm:inline">مملكة الملكة يارا</span>
            </span>

            <GameProgressBar
              compact
              answered={qIndex}
              total={questions.length}
              round={Math.floor(qIndex / Math.max(1, teams.length)) + 1}
              totalRounds={Math.max(1, Math.ceil(questions.length / Math.max(1, teams.length)))}
            />

            <span className="hidden lg:inline text-[10px] font-display text-[rgb(var(--c-muted))] tabular-nums shrink-0 whitespace-nowrap">
              متبقي {remainingCount}
            </span>

            {activeTeam && (
              <>
                <TeamPenaltyPopover
                  teamName={activeTeam.name}
                  penalty={activeTeam.frozenTurns > 0 ? 'freeze' : null}
                  onSetPenalty={pen => {
                    if (pen === 'freeze') {
                      setTeams(prev => prev.map((t, i) => (i === turn ? { ...t, frozenTurns: t.frozenTurns + 1 } : t)));
                    } else if (pen === null) {
                      setTeams(prev => prev.map((t, i) => (i === turn ? { ...t, frozenTurns: 0 } : t)));
                    }
                  }}
                  onExpel={() => handleExpelTeam(turn)}
                >
                  <div
                    className="active-turn-team px-2 py-0.5 rounded-lg surface2 inline-flex items-center gap-1 text-[11px] font-display font-bold cursor-pointer shrink-0 whitespace-nowrap"
                    style={{ ['--turn-color' as any]: activeTeam.color }}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: activeTeam.color }}
                    />
                    <span
                      className="active-turn-name font-black truncate max-w-[90px]"
                      dir="auto"
                      style={{ color: activeTeam.color, ['--turn-color' as any]: activeTeam.color }}
                    >
                      {activeTeam.name}
                    </span>
                    <span className="text-[10px] font-black" style={{ color: RANK_DEFINITIONS[activeTeam.level].accent }}>
                      ({getRankTitle(activeTeam.level, isGirlsMode)})
                    </span>
                  </div>
                </TeamPenaltyPopover>

                <button
                  type="button"
                  onClick={openCurrentQuestion}
                  className="px-2.5 py-0.5 min-h-[26px] rounded-lg bg-[rgb(var(--color-primary))] hover:brightness-110 text-white font-display font-black text-[11px] inline-flex items-center gap-1 shadow-xs cursor-pointer active:scale-95 transition-all whitespace-nowrap shrink-0"
                >
                  <Icon name="Play" size={11} />
                  <span>ابدأ السؤال</span>
                </button>

                <button
                  type="button"
                  onClick={() => finishGame()}
                  className="px-2 py-0.5 min-h-[26px] rounded-lg surface2 border border-amber-500/50 hover:border-amber-400 text-amber-300 font-display font-bold text-[10px] inline-flex items-center gap-1 cursor-pointer transition-all whitespace-nowrap shrink-0"
                >
                  <Icon name="Trophy" size={11} />
                  <span>إنهاء</span>
                </button>

                <GameResetButton
                  compact
                  onReset={() => {
                    clearActiveSession();
                    stopMusic();
                    setStage('setup');
                  }}
                />
              </>
            )}
          </div>
        </div>
      </GameplayHeaderPortal>

      {/* Main Board Area */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 sm:p-4 max-w-7xl mx-auto w-full flex flex-col gap-3">
        {/* Clean 4-Level Ladder Guide Strip */}
        <div className="grid grid-cols-4 gap-1.5 sm:gap-2.5 shrink-0">
          {RANK_DEFINITIONS.map(r => {
            const isActiveTeamLevel = activeTeam?.level === r.level;
            return (
              <div
                key={r.level}
                className={`rounded-xl px-2.5 py-1.5 border flex items-center justify-between gap-1.5 transition-all ${
                  isActiveTeamLevel ? 'ring-2 ring-amber-400/70' : ''
                }`}
                style={{
                  backgroundColor: r.bgTint,
                  borderColor: r.borderTint,
                }}
              >
                <div className="min-w-0">
                  <div className="font-display font-black text-xs text-[rgb(var(--c-text))] truncate">
                    {isGirlsMode ? r.titleGirls : r.titleBoys}
                  </div>
                  <div className="text-[10px] font-display text-[rgb(var(--c-muted))] truncate">
                    {r.level === 0
                      ? 'البداية'
                      : `${r.level * stepsPerLevel}+ أسئلة`}
                    {' · '}
                    {r.abilityName}
                  </div>
                </div>
                <Icon name={r.icon} size={16} style={{ color: r.accent }} className="shrink-0" />
              </div>
            );
          })}
        </div>

        {/* Promotion / Freeze Notification Banner */}
        {boardNotice && (
          <div
            className={`rounded-2xl px-4 py-3 border text-center font-display font-black text-sm sm:text-base animate-pop ${
              boardNotice.tone === 'promo'
                ? 'bg-amber-500/15 border-amber-400/60 text-amber-300'
                : boardNotice.tone === 'freeze'
                ? 'bg-violet-500/15 border-violet-400/60 text-violet-300'
                : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-text))]'
            }`}
          >
            {boardNotice.text}
          </div>
        )}

        {/* Active Team Board-Stage Ability Trigger (for Amir/Amira Freeze or King/Queen Double Crown) */}
        {activeTeam && ((activeTeam.level === 2 && canUseCurrentAbility) || (activeTeam.level === 3 && canUseCurrentAbility)) && (
          <div className="rounded-2xl p-3.5 surface border border-[rgb(var(--c-border))] flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-2.5">
              <Icon
                name={RANK_DEFINITIONS[activeTeam.level].abilityIcon}
                size={20}
                style={{ color: RANK_DEFINITIONS[activeTeam.level].accent }}
              />
              <div className="text-xs sm:text-sm font-display">
                <span className="font-black text-[rgb(var(--c-text))]">
                  ميزة {activeTeam.name} ({getRankTitle(activeTeam.level, isGirlsMode)}):{' '}
                </span>
                <span className="text-[rgb(var(--c-muted))]">
                  {RANK_DEFINITIONS[activeTeam.level].abilityDesc}
                </span>
              </div>
            </div>

            {activeTeam.level === 2 && canUseCurrentAbility && (
              <button
                type="button"
                onClick={() => setShowFreezePicker(v => !v)}
                className="px-4 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-display font-black text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
              >
                <Icon name="Snowflake" size={16} />
                <span>{showFreezePicker ? 'إغلاق الاختيار' : 'استخدام تجميد منافس'}</span>
              </button>
            )}

            {activeTeam.level === 3 && canUseCurrentAbility && (
              <button
                type="button"
                onClick={handleActivateLevel3DoubleCrown}
                disabled={doubleStepArmed}
                className={`px-4 py-2 rounded-xl font-display font-black text-xs sm:text-sm flex items-center gap-1.5 transition-all ${
                  doubleStepArmed
                    ? 'bg-amber-500/20 border border-amber-400 text-amber-300 cursor-default'
                    : 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer active:scale-95'
                }`}
              >
                <Icon name="Crown" size={16} />
                <span>{doubleStepArmed ? 'التاج المضاعف جاهز للسؤال القادم (+2)' : 'تفعيل التاج المضاعف (×2)'}</span>
              </button>
            )}
          </div>
        )}

        {/* Freeze Rival Selection Panel on Board */}
        {showFreezePicker && activeTeam && activeTeam.level === 2 && canUseCurrentAbility && (
          <div className="rounded-2xl p-4 surface2 border border-violet-500/50 flex items-center justify-between gap-3 flex-wrap animate-pop">
            <span className="font-display font-black text-sm text-violet-300">
              اختر الفريق المنافس لتجميد دوره القادم:
            </span>
            <div className="flex items-center gap-2 flex-wrap">
              {teams.map((t, idx) => {
                if (idx === turn) return null;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleApplyFreezeTarget(idx)}
                    className="px-3.5 py-2 rounded-xl surface border border-violet-400/50 hover:bg-violet-600 hover:text-white font-display font-bold text-xs sm:text-sm cursor-pointer transition-all"
                  >
                    ❄️ {t.name}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Teams Grid — Clean, Crisp, High-Readability Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 my-auto py-1">
          {teams.map((team, idx) => {
            const isTurn = idx === turn;
            const rankDef = RANK_DEFINITIONS[team.level];
            const rankTitle = getRankTitle(team.level, isGirlsMode);
            const isMaxRank = team.level === 3;
            const levelProgress = isMaxRank
              ? stepsPerLevel
              : team.correctCount - team.level * stepsPerLevel;
            const abilityReady = !team.usedAbilities[team.level];

            return (
              <div
                key={team.id}
                className={`rounded-3xl p-4 sm:p-5 surface transition-all flex flex-col justify-between gap-3.5 ${
                  isTurn ? 'active-turn-team scale-[1.01]' : 'border-2 shadow-sm'
                }`}
                style={
                  isTurn
                    ? { ['--turn-color' as any]: team.color }
                    : { borderColor: rankDef.borderTint }
                }
              >
                {/* Card Top: Rank Emblem + Team Name */}
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className="w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 shadow-xs"
                      style={{
                        backgroundColor: rankDef.bgTint,
                        border: `2px solid ${rankDef.borderTint}`,
                      }}
                    >
                      <Icon name={rankDef.icon} size={25} strokeWidth={2.3} style={{ color: rankDef.accent }} />
                    </div>
                    <div className="min-w-0">
                      <div
                        dir="auto"
                        className={`font-display font-black text-base sm:text-lg truncate ${
                          isTurn ? 'active-turn-name' : 'text-[rgb(var(--c-text))]'
                        }`}
                        style={isTurn ? { color: team.color, ['--turn-color' as any]: team.color } : undefined}
                      >
                        {team.name}
                      </div>
                      <div className="text-xs font-display font-black" style={{ color: rankDef.accent }}>
                        {rankTitle}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {isTurn ? (
                      <span className="text-[11px] font-display font-black text-amber-400">
                        الدور الآن
                      </span>
                    ) : team.frozenTurns > 0 ? (
                      <span className="text-[11px] font-display font-black text-violet-300 flex items-center gap-1">
                        <Icon name="Snowflake" size={13} />
                        <span>مجمّد</span>
                      </span>
                    ) : null}
                    <TeamPenaltyPopover
                      teamName={team.name}
                      penalty={team.frozenTurns > 0 ? 'freeze' : null}
                      onSetPenalty={pen => {
                        if (pen === 'freeze') {
                          setTeams(prev => prev.map((t, i) => (i === idx ? { ...t, frozenTurns: t.frozenTurns + 1 } : t)));
                        } else if (pen === null) {
                          setTeams(prev => prev.map((t, i) => (i === idx ? { ...t, frozenTurns: 0 } : t)));
                        }
                      }}
                      onExpel={() => handleExpelTeam(idx)}
                    >
                      <button
                        type="button"
                        className="w-7 h-7 rounded-xl surface2 border border-[rgb(var(--c-border))] hover:border-rose-400/70 text-[rgb(var(--c-muted))] hover:text-rose-400 flex items-center justify-center cursor-pointer transition-colors"
                        title="عقوبات وإزالة الفريق"
                      >
                        <Icon name="Gavel" size={13} />
                      </button>
                    </TeamPenaltyPopover>
                  </div>
                </div>

                {/* Level Step Progress Bars (No points, strictly question count!) */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-display">
                    <span className="text-[rgb(var(--c-muted))]">
                      {isMaxRank
                        ? 'وصل إلى العرش'
                        : `التقدم نحو ${getRankTitle((team.level + 1) as RankLevel, isGirlsMode)}`}
                    </span>
                    <span className="font-black text-[rgb(var(--c-text))] tabular-nums">
                      {isMaxRank ? `${team.correctCount} سؤالاً` : `${levelProgress} / ${stepsPerLevel}`}
                    </span>
                  </div>

                  <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${stepsPerLevel}, minmax(0, 1fr))` }}>
                    {Array.from({ length: stepsPerLevel }, (_, stepIdx) => {
                      const filled = isMaxRank || stepIdx < levelProgress;
                      return (
                        <div
                          key={stepIdx}
                          className="h-3 rounded-lg transition-all duration-300"
                          style={{
                            backgroundColor: filled ? rankDef.accent : 'rgba(148, 163, 184, 0.2)',
                          }}
                        />
                      );
                    })}
                  </div>
                </div>

                {/* Footer: Total Correct Questions & Ability Availability */}
                <div className="pt-2.5 border-t border-[rgb(var(--c-border))]/70 flex items-center justify-between gap-2 text-xs font-display">
                  <span className="text-[rgb(var(--c-muted))] tabular-nums">
                    الصحيح: <strong className="text-[rgb(var(--c-text))]">{team.correctCount}</strong>
                  </span>
                  <span
                    className={`font-bold truncate ${
                      abilityReady ? 'text-emerald-400' : 'text-[rgb(var(--c-muted))] opacity-70'
                    }`}
                  >
                    {abilityReady ? `ميزة متاحة: ${rankDef.abilityName}` : `استُخدمت: ${rankDef.abilityName}`}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
