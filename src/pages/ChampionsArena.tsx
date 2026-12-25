import { useState, useEffect, useMemo, useRef, useCallback, lazy, Suspense } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { GameplayHeaderPortal } from '../components/GameplayHeaderPortal';
import { useQuizSession, useAudio } from '../store';
import {
  MEDIA,
  interactionMode,
  resolveCorrectIndex,
  resolveCorrectSet,
  extractWrongBracketTerm,
} from '../appData';
import { Btn, Icon } from '../components/ui';
import Confetti from '../components/Confetti';
import { FormattedText } from '../lib/formatScientific';
import {
  saveSession,
  saveQuiz,
  isArenaSelfGradable,
  prepareArenaQuestion,
  convertToArenaInteractiveQuestions,
  hasChoiceLengthBias,
} from '../quizApi';
import { db } from '../lib/db';
import { TeamPenaltyPopover } from '../components/TeamPenaltyPopover';
import { WhatsAppShareButton, formatCertificateForWhatsApp, shareToWhatsApp } from '../components/WhatsAppShareButton';

const CertificateModal = lazy(() =>
  import('../components/ClassroomRewardTools').then(m => ({ default: m.CertificateModal }))
);
import { TeamCategorySelector } from '../components/GameTeamSetup';
import { generatePresetNames, getStandardNamingOptions } from '../lib/teamPresets';
import { saveActiveSession, clearActiveSession } from '../lib/sessionRecovery';
import { deduplicateQuestionList } from '../lib/jokerEngine';
import { ImageLightbox } from '../components/ImageLightbox';
import { recordDeferredNotice } from '../lib/deferredNotices';

type NamingCategory = 'boys_groups' | 'girls_groups';
type Stage = 'setup' | 'draft' | 'arena' | 'golden' | 'round_result' | 'results';
type TieBreakMode = 'speed' | 'golden';

interface QuestionUsageEntry {
  count: number;
  lastRound: number;
  lastSeq: number;
  lastSide?: 1 | 2;
  seenByHeroes?: string[];
}

interface HeroMember {
  id: string;
  name: string;
  playedRounds: number;
  wins: number;
  totalCorrect: number;
  totalAnswered: number;
}

interface RoundRecord {
  round: number;
  winnerSide: 1 | 2;
  hero1Id: string;
  hero1Name: string;
  hero2Id: string;
  hero2Name: string;
  score1: number;
  score2: number;
  time1Ms: number;
  time2Ms: number;
  reason: 'score' | 'speed' | 'golden';
}

interface SideResult {
  score: number;
  elapsedMs: number;
  answers: Array<'correct' | 'wrong'>;
}

const CHOICE_LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ', 'و'];
const TEAM1_COLOR = '#2563EB';
const TEAM2_COLOR = '#E11D48';
const ARENA_SETUP_STORAGE_KEY = 'qm_champions_arena_setup_v1';

interface SavedArenaSetup {
  namingCategory: NamingCategory;
  team1Name: string;
  team2Name: string;
  captain1Name: string;
  captain2Name: string;
  team1PlayerNames: string[];
  team2PlayerNames: string[];
  questionsPerRound: number;
  tieBreakMode: TieBreakMode;
  roundTimeLimitEnabled: boolean;
}

const DEFAULT_ARENA_SETUP: SavedArenaSetup = {
  namingCategory: 'girls_groups',
  team1Name: '',
  team2Name: '',
  captain1Name: '',
  captain2Name: '',
  team1PlayerNames: ['', '', '', ''],
  team2PlayerNames: ['', '', '', ''],
  questionsPerRound: 5,
  tieBreakMode: 'golden',
  roundTimeLimitEnabled: false,
};

function sanitizeSavedPlayerNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [...DEFAULT_ARENA_SETUP.team1PlayerNames];
  const list = raw.slice(0, 60).map(item => (typeof item === 'string' ? item : ''));
  return list.length > 0 ? list : [''];
}

function loadSavedArenaSetup(): SavedArenaSetup {
  try {
    const raw = window.localStorage.getItem(ARENA_SETUP_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ARENA_SETUP, team1PlayerNames: [...DEFAULT_ARENA_SETUP.team1PlayerNames], team2PlayerNames: [...DEFAULT_ARENA_SETUP.team2PlayerNames] };
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { ...DEFAULT_ARENA_SETUP, team1PlayerNames: [...DEFAULT_ARENA_SETUP.team1PlayerNames], team2PlayerNames: [...DEFAULT_ARENA_SETUP.team2PlayerNames] };
    }
    return {
      namingCategory: parsed.namingCategory === 'boys_groups' || parsed.namingCategory === 'girls_groups'
        ? parsed.namingCategory
        : DEFAULT_ARENA_SETUP.namingCategory,
      team1Name: typeof parsed.team1Name === 'string' ? parsed.team1Name : '',
      team2Name: typeof parsed.team2Name === 'string' ? parsed.team2Name : '',
      captain1Name: typeof parsed.captain1Name === 'string' ? parsed.captain1Name : '',
      captain2Name: typeof parsed.captain2Name === 'string' ? parsed.captain2Name : '',
      team1PlayerNames: sanitizeSavedPlayerNames(parsed.team1PlayerNames),
      team2PlayerNames: sanitizeSavedPlayerNames(parsed.team2PlayerNames),
      questionsPerRound: [3, 5, 7].includes(Number(parsed.questionsPerRound)) ? Number(parsed.questionsPerRound) : 5,
      tieBreakMode: parsed.tieBreakMode === 'speed' || parsed.tieBreakMode === 'golden'
        ? parsed.tieBreakMode
        : DEFAULT_ARENA_SETUP.tieBreakMode,
      roundTimeLimitEnabled: typeof parsed.roundTimeLimitEnabled === 'boolean' ? parsed.roundTimeLimitEnabled : false,
    };
  } catch {
    return { ...DEFAULT_ARENA_SETUP, team1PlayerNames: [...DEFAULT_ARENA_SETUP.team1PlayerNames], team2PlayerNames: [...DEFAULT_ARENA_SETUP.team2PlayerNames] };
  }
}

function saveArenaSetup(setup: SavedArenaSetup): void {
  try {
    window.localStorage.setItem(ARENA_SETUP_STORAGE_KEY, JSON.stringify(setup));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

const ARENA_ROTATION_STORAGE_KEY = 'qm_champions_arena_rotation_v1';

function buildArenaRotationKey(quizName: string, questions: any[]): string {
  const sample = (Array.isArray(questions) ? questions : [])
    .slice(0, 5)
    .map(q => String(q?.question || '').trim().slice(0, 24))
    .join('|');
  return `${String(quizName || '').trim()}::${questions.length}::${sample}`;
}

function loadSavedArenaRotation(
  rotationKey: string
): { usage: Record<string, QuestionUsageEntry>; seq: number } | null {
  try {
    const raw = window.localStorage.getItem(ARENA_ROTATION_STORAGE_KEY);
    if (!raw) return null;
    const store = JSON.parse(raw);
    const entry = store?.[rotationKey];
    if (!entry || typeof entry !== 'object' || !entry.usage || typeof entry.usage !== 'object') {
      return null;
    }
    return {
      usage: entry.usage as Record<string, QuestionUsageEntry>,
      seq: typeof entry.seq === 'number' ? entry.seq : 0,
    };
  } catch {
    return null;
  }
}

function saveArenaRotation(
  rotationKey: string,
  usage: Record<string, QuestionUsageEntry>,
  seq: number
): void {
  try {
    const raw = window.localStorage.getItem(ARENA_ROTATION_STORAGE_KEY);
    const store = raw ? JSON.parse(raw) : {};
    const safeStore = store && typeof store === 'object' ? store : {};
    // Keep only the most recent 15 quizzes to keep localStorage lightweight
    const keys = Object.keys(safeStore);
    if (keys.length >= 15 && !safeStore[rotationKey]) {
      delete safeStore[keys[0]];
    }
    safeStore[rotationKey] = { usage, seq, updatedAt: Date.now() };
    window.localStorage.setItem(ARENA_ROTATION_STORAGE_KEY, JSON.stringify(safeStore));
  } catch {
    // Ignore storage quota or private mode errors
  }
}

function clearSavedArenaRotation(rotationKey: string): void {
  try {
    const raw = window.localStorage.getItem(ARENA_ROTATION_STORAGE_KEY);
    if (!raw) return;
    const store = JSON.parse(raw);
    if (store && typeof store === 'object' && store[rotationKey]) {
      delete store[rotationKey];
      window.localStorage.setItem(ARENA_ROTATION_STORAGE_KEY, JSON.stringify(store));
    }
  } catch {
    // Ignore storage errors
  }
}

function shuffleList<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Deterministic Arabic-normalized signature for strict cross-round deduplication */
function getArenaQuestionKey(q: any): string {
  const text = String(q?.question || '')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\w\u0621-\u064A\s]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text) return text;
  return String(q?.id || JSON.stringify(q?.pairs || q?.choices || '')).trim();
}

function getArenaPatternKey(q: any): 'truefalse' | 'mcq' | 'multi' | 'match' {
  const m = interactionMode(q);
  if (m === 'match') return 'match';
  if (m === 'multi') return 'multi';
  if (q?.type === 'truefalse') return 'truefalse';
  return 'mcq';
}

/**
 * Strict full-pool & per-player anti-repeat ordering:
 * 1) Questions NEVER seen by this hero (`heroSeenCount === 0`) always come before repeats for that hero
 * 2) Globally unseen questions (`count === 0`) ALWAYS come first (shuffled freshly within unseen tier)
 * 3) Once the pool cycles (`count >= 1`), prefer questions from the OPPOSITE side (`lastSide !== targetSide`)
 *    and sort in strict LRU order (`count ASC`, `lastRound ASC`, `lastSeq ASC`) so all questions rotate evenly
 */
function buildAntiRepeatOrder(
  pool: any[],
  usageMap: Record<string, QuestionUsageEntry>,
  excludeKeys: Set<string>,
  targetSide?: 1 | 2,
  heroTag?: string
): any[] {
  const eligible = pool.filter(q => !excludeKeys.has(getArenaQuestionKey(q)));
  if (eligible.length <= 1) return eligible;

  // Give unseen items random jitter so Round 1 is fresh, while seen items follow strict deterministic LRU order
  const jitter = new Map<any, number>();
  for (const q of eligible) {
    jitter.set(q, Math.random());
  }

  return [...eligible].sort((a, b) => {
    const ua = usageMap[getArenaQuestionKey(a)];
    const ub = usageMap[getArenaQuestionKey(b)];

    const countA = ua?.count ?? 0;
    const countB = ub?.count ?? 0;

    // Prioritize globally unseen questions (count === 0) above everything else first
    const unseenA = countA === 0 ? 0 : 1;
    const unseenB = countB === 0 ? 0 : 1;
    if (unseenA !== unseenB) return unseenA - unseenB;

    // If both are unseen (count === 0), randomize freshly
    if (countA === 0 && countB === 0) {
      return (jitter.get(a) ?? 0) - (jitter.get(b) ?? 0);
    }

    // For previously used questions: prioritize questions this specific hero has NOT seen yet
    if (heroTag) {
      const heroSeenA = Array.isArray(ua?.seenByHeroes) && ua!.seenByHeroes.includes(heroTag) ? 1 : 0;
      const heroSeenB = Array.isArray(ub?.seenByHeroes) && ub!.seenByHeroes.includes(heroTag) ? 1 : 0;
      if (heroSeenA !== heroSeenB) return heroSeenA - heroSeenB;
    }

    // Prefer lowest global usage count
    if (countA !== countB) return countA - countB;

    // Prefer oldest round first so questions rotate through the full pool before returning
    const roundA = ua?.lastRound ?? 0;
    const roundB = ub?.lastRound ?? 0;
    if (roundA !== roundB) return roundA - roundB;

    // Avoid handing the exact same side the same questions two rounds in a row
    if (targetSide) {
      const sameSideA = ua?.lastSide === targetSide ? 1 : 0;
      const sameSideB = ub?.lastSide === targetSide ? 1 : 0;
      if (sameSideA !== sameSideB) return sameSideA - sameSideB;
    }

    // Strict FIFO / LRU sequence order
    const seqA = ua?.lastSeq ?? 0;
    const seqB = ub?.lastSeq ?? 0;
    if (seqA !== seqB) return seqA - seqB;

    return (jitter.get(a) ?? 0) - (jitter.get(b) ?? 0);
  });
}

function recordArenaQuestionUsage(
  nextUsage: Record<string, QuestionUsageEntry>,
  q: any,
  currentRound: number,
  seq: number,
  side?: 1 | 2,
  heroTag?: string
): string {
  const key = getArenaQuestionKey(q);
  const prev = nextUsage[key];
  const prevHeroes = Array.isArray(prev?.seenByHeroes) ? prev.seenByHeroes : [];
  const nextHeroes =
    heroTag && !prevHeroes.includes(heroTag) ? [...prevHeroes, heroTag] : prevHeroes;
  nextUsage[key] = {
    count: (prev?.count ?? 0) + 1,
    lastRound: currentRound,
    lastSeq: seq,
    ...(side ? { lastSide: side } : prev?.lastSide ? { lastSide: prev.lastSide } : {}),
    seenByHeroes: nextHeroes,
  };
  return key;
}

function drawRoundQuestionsAntiRepeat(
  pool: any[],
  usageMap: Record<string, QuestionUsageEntry>,
  startSeq: number,
  currentRound: number,
  count: number,
  hero1Tag?: string,
  hero2Tag?: string
): {
  q1List: any[];
  q2List: any[];
  nextUsage: Record<string, QuestionUsageEntry>;
  nextSeq: number;
} {
  if (pool.length === 0) {
    return { q1List: [], q2List: [], nextUsage: usageMap, nextSeq: startSeq };
  }

  const nextUsage: Record<string, QuestionUsageEntry> = { ...usageMap };
  let seq = startSeq;
  const roundUsedKeys = new Set<string>();
  const q1List: any[] = [];
  const q2List: any[] = [];

  // Group pool by exact pattern so BOTH players always play the exact same question pattern in parallel
  const byPattern = new Map<'truefalse' | 'mcq' | 'multi' | 'match', any[]>();
  for (const q of pool) {
    const pk = getArenaPatternKey(q);
    const list = byPattern.get(pk) || [];
    list.push(q);
    byPattern.set(pk, list);
  }
  const patternEntries = [...byPattern.entries()].sort((a, b) => {
    const canFillBothA = a[1].length >= count * 2 ? 0 : 1;
    const canFillBothB = b[1].length >= count * 2 ? 0 : 1;
    if (canFillBothA !== canFillBothB) return canFillBothA - canFillBothB;
    const unseenA = a[1].filter(q => !(nextUsage[getArenaQuestionKey(q)]?.count > 0)).length;
    const unseenB = b[1].filter(q => !(nextUsage[getArenaQuestionKey(q)]?.count > 0)).length;
    if (unseenA !== unseenB) return unseenB - unseenA;
    return b[1].length - a[1].length;
  });
  const chosenPattern = patternEntries[0]?.[0];
  const patternPool = (chosenPattern && byPattern.get(chosenPattern)) || pool;
  const roundPool = patternPool.length >= count ? patternPool : pool;

  // Draw Side 1: all distinct, prioritizing unseen / unseen-by-hero1 / opposite-side / oldest within the chosen pattern
  const side1Keys = new Set<string>();
  const side1Candidates = buildAntiRepeatOrder(roundPool, nextUsage, roundUsedKeys, 1, hero1Tag);
  for (const q of side1Candidates) {
    if (q1List.length >= count) break;
    const key = recordArenaQuestionUsage(nextUsage, q, currentRound, ++seq, 1, hero1Tag);
    roundUsedKeys.add(key);
    side1Keys.add(key);
    q1List.push(prepareArenaQuestion(q));
  }
  // Edge fallback only when chosen pattern pool < count
  if (q1List.length < count) {
    const fallbackCandidates = buildAntiRepeatOrder(pool, nextUsage, roundUsedKeys, 1, hero1Tag);
    for (const q of fallbackCandidates) {
      if (q1List.length >= count) break;
      const key = recordArenaQuestionUsage(nextUsage, q, currentRound, ++seq, 1, hero1Tag);
      roundUsedKeys.add(key);
      side1Keys.add(key);
      q1List.push(prepareArenaQuestion(q));
    }
    const fallback = shuffleList(roundPool);
    let idx = 0;
    while (q1List.length < count && fallback.length > 0) {
      const q = fallback[idx % fallback.length];
      recordArenaQuestionUsage(nextUsage, q, currentRound, ++seq, 1, hero1Tag);
      q1List.push(prepareArenaQuestion(q));
      idx++;
    }
  }

  // Draw Side 2: slot-by-slot matching the EXACT same pattern as Side 1, strictly excluding Side 1 keys first
  const side2Keys = new Set<string>();
  for (let slot = 0; slot < count; slot++) {
    const targetPattern = q1List[slot] ? getArenaPatternKey(q1List[slot]) : chosenPattern;
    const samePatternPool = (targetPattern && byPattern.get(targetPattern)) || roundPool;

    let candidate = buildAntiRepeatOrder(samePatternPool, nextUsage, roundUsedKeys, 2, hero2Tag)[0];
    if (!candidate) {
      candidate = buildAntiRepeatOrder(samePatternPool, nextUsage, side2Keys, 2, hero2Tag)[0];
    }
    if (!candidate) {
      candidate = buildAntiRepeatOrder(roundPool, nextUsage, roundUsedKeys, 2, hero2Tag)[0];
    }
    if (!candidate) {
      candidate = buildAntiRepeatOrder(pool, nextUsage, side2Keys, 2, hero2Tag)[0] || samePatternPool[0] || pool[0];
    }
    if (candidate) {
      const key = recordArenaQuestionUsage(nextUsage, candidate, currentRound, ++seq, 2, hero2Tag);
      roundUsedKeys.add(key);
      side2Keys.add(key);
      q2List.push(prepareArenaQuestion(candidate));
    }
  }

  return { q1List, q2List, nextUsage, nextSeq: seq };
}

function drawSingleQuestionAntiRepeat(
  pool: any[],
  usageMap: Record<string, QuestionUsageEntry>,
  startSeq: number,
  currentRound: number,
  excludeKeys: Set<string>,
  targetSide?: 1 | 2,
  heroTag?: string
): {
  question: any | null;
  nextUsage: Record<string, QuestionUsageEntry>;
  nextSeq: number;
} {
  if (pool.length === 0) {
    return { question: null, nextUsage: usageMap, nextSeq: startSeq };
  }
  const nextUsage: Record<string, QuestionUsageEntry> = { ...usageMap };
  let candidates = buildAntiRepeatOrder(pool, nextUsage, excludeKeys, targetSide, heroTag);
  if (candidates.length === 0) {
    candidates = buildAntiRepeatOrder(pool, nextUsage, new Set(), targetSide, heroTag);
  }
  const chosen = candidates[0] || pool[0];
  if (!chosen) return { question: null, nextUsage: usageMap, nextSeq: startSeq };

  const nextSeq = startSeq + 1;
  recordArenaQuestionUsage(nextUsage, chosen, currentRound, nextSeq, targetSide, heroTag);
  return { question: prepareArenaQuestion(chosen), nextUsage, nextSeq };
}

function buildRosterFromNames(names: string[], isGirls: boolean): HeroMember[] {
  const safeList = names.length > 0 ? names : [''];
  const prefix = isGirls ? 'لاعبة' : 'لاعب';
  return safeList.map((rawName, idx) => ({
    id: `h_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    name: rawName.trim() || `${prefix} ${idx + 1}`,
    playedRounds: 0,
    wins: 0,
    totalCorrect: 0,
    totalAnswered: 0,
  }));
}

function resizePlayerSlots(prev: string[], nextCount: number): string[] {
  const clamped = Math.max(1, Math.min(60, Math.floor(nextCount) || 1));
  if (clamped === prev.length) return prev;
  if (clamped < prev.length) return prev.slice(0, clamped);
  return [...prev, ...Array.from({ length: clamped - prev.length }, () => '')];
}

function formatSeconds(ms: number): string {
  return (Math.max(0, ms) / 1000).toFixed(1);
}

/* ============ Independent Split-Screen Duel Side Panel ============ */
function ArenaFighterPanel({
  side,
  heroName,
  accentColor,
  questions,
  totalQuestions,
  onComplete,
  onSwapCurrentQuestion,
  playSfx,
  timeLimitSeconds,
}: {
  side: 1 | 2;
  heroName: string;
  accentColor: string;
  questions: any[];
  totalQuestions: number;
  onComplete: (res: SideResult) => void;
  onSwapCurrentQuestion?: (qIdx: number) => void;
  playSfx: (name: string) => void;
  timeLimitSeconds?: number;
}) {
  const [qIdx, setQIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [answers, setAnswers] = useState<Array<'correct' | 'wrong'>>([]);
  const [pickedChoice, setPickedChoice] = useState<number | null>(null);
  const [multiSelected, setMultiSelected] = useState<Set<number>>(() => new Set());
  const [lockedFlash, setLockedFlash] = useState<'correct' | 'wrong' | null>(null);
  const [finishedResult, setFinishedResult] = useState<SideResult | null>(null);
  const [elapsedTenths, setElapsedTenths] = useState(0);
  const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);

  // Interactive tap-to-match state for matching questions
  const [selectedRightIdx, setSelectedRightIdx] = useState<number | null>(null);
  const [matchedPairIndices, setMatchedPairIndices] = useState<Set<number>>(() => new Set());
  const [wrongMatchFlash, setWrongMatchFlash] = useState<{ right: number; left: number } | null>(null);
  const [matchMistakes, setMatchMistakes] = useState(0);

  const panelRef = useRef<HTMLDivElement | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(Date.now());
  const advanceTimerRef = useRef<any>(null);
  const wrongMatchTimerRef = useRef<any>(null);
  const completedRef = useRef(false);

  const qIdxRef = useRef(qIdx);
  qIdxRef.current = qIdx;
  const scoreRef = useRef(score);
  scoreRef.current = score;
  const answersRef = useRef(answers);
  answersRef.current = answers;
  const lockedFlashRef = useRef(lockedFlash);
  lockedFlashRef.current = lockedFlash;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;
  const playSfxRef = useRef(playSfx);
  playSfxRef.current = playSfx;

  // Initialize start time once on mount and clean up pending timeouts ONLY on unmount
  useEffect(() => {
    startTimeRef.current = Date.now();
    return () => {
      clearTimeout(advanceTimerRef.current);
      clearTimeout(wrongMatchTimerRef.current);
    };
  }, []);

  // Live lightweight 0.5s timer for smooth visual clock and optional round time limit
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!completedRef.current) {
        const elapsed = Math.max(0, Date.now() - startTimeRef.current);
        setElapsedTenths(Math.floor(elapsed / 500));
        if (timeLimitSeconds && timeLimitSeconds > 0) {
          const limitMs = timeLimitSeconds * 1000;
          if (elapsed >= limitMs) {
            completedRef.current = true;
            clearTimeout(advanceTimerRef.current);
            const res: SideResult = {
              score: scoreRef.current,
              elapsedMs: limitMs,
              answers: answersRef.current,
            };
            setFinishedResult(res);
            lockedFlashRef.current = null;
            setLockedFlash(null);
            playSfxRef.current(MEDIA.timeup);
            onCompleteRef.current(res);
          }
        }
      }
    }, 500);
    return () => {
      window.clearInterval(id);
    };
  }, [timeLimitSeconds]);

  const remainingSecs = timeLimitSeconds ? Math.max(0, timeLimitSeconds - Math.floor((elapsedTenths * 500) / 1000)) : null;

  const currentQ = questions[qIdx] || null;
  const mode = currentQ ? interactionMode(currentQ) : 'choice';
  const currentQKey = currentQ ? (currentQ.id || currentQ.question || qIdx) : qIdx;

  // Reset local interaction state cleanly if teacher swaps the current question
  useEffect(() => {
    clearTimeout(wrongMatchTimerRef.current);
    setPickedChoice(null);
    setMultiSelected(new Set());
    setSelectedRightIdx(null);
    setMatchedPairIndices(new Set());
    setWrongMatchFlash(null);
    setMatchMistakes(0);
    lockedFlashRef.current = null;
    setLockedFlash(null);
  }, [currentQKey]);

  // Shuffled left-column indices for interactive matching questions
  const matchingPairs: Array<{ left: string; right: string }> = useMemo(() => {
    if (!currentQ || !Array.isArray(currentQ.pairs)) return [];
    return currentQ.pairs.filter((p: any) => p && p.left && p.right).slice(0, 4);
  }, [currentQ]);

  const shuffledLeftOrder = useMemo(() => {
    const indices = matchingPairs.map((_, idx) => idx);
    return shuffleList(indices);
  }, [matchingPairs]);

  const advanceToNextQuestion = useCallback(() => {
    clearTimeout(advanceTimerRef.current);
    if (completedRef.current) return;

    const nextIdx = qIdxRef.current + 1;
    if (nextIdx >= totalQuestions) {
      completedRef.current = true;
      const finalElapsed = Math.max(0, Date.now() - startTimeRef.current);
      const res: SideResult = {
        score: scoreRef.current,
        elapsedMs: finalElapsed,
        answers: answersRef.current,
      };
      setFinishedResult(res);
      lockedFlashRef.current = null;
      setLockedFlash(null);
      onCompleteRef.current(res);
    } else {
      qIdxRef.current = nextIdx;
      setQIdx(nextIdx);
      setPickedChoice(null);
      setMultiSelected(new Set());
      setSelectedRightIdx(null);
      setMatchedPairIndices(new Set());
      setWrongMatchFlash(null);
      setMatchMistakes(0);
      lockedFlashRef.current = null;
      setLockedFlash(null);
    }
  }, [totalQuestions]);

  const commitAnswer = useCallback(
    (isCorrect: boolean) => {
      if (completedRef.current || lockedFlashRef.current !== null) return;
      lockedFlashRef.current = isCorrect ? 'correct' : 'wrong';
      setLockedFlash(isCorrect ? 'correct' : 'wrong');
      playSfxRef.current(isCorrect ? MEDIA.correct : MEDIA.wrong);

      const nextScore = isCorrect ? scoreRef.current + 1 : scoreRef.current;
      const nextAnswers: Array<'correct' | 'wrong'> = [...answersRef.current, isCorrect ? 'correct' : 'wrong'];
      scoreRef.current = nextScore;
      answersRef.current = nextAnswers;
      setScore(nextScore);
      setAnswers(nextAnswers);

      // Show green/red feedback & correct answer briefly, then advance automatically without freezing
      clearTimeout(advanceTimerRef.current);
      advanceTimerRef.current = setTimeout(() => {
        advanceToNextQuestion();
      }, isCorrect ? 400 : 950);
    },
    [advanceToNextQuestion]
  );

  // Side-isolated multi-touch guard so a student's hand brushing into the opponent's half never triggers it
  const handlePanelPointerDownCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    const rect = panelRef.current?.getBoundingClientRect();
    if (rect && (e.clientX < rect.left || e.clientX > rect.right)) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) {
      e.stopPropagation();
      e.preventDefault();
      return;
    }
    activePointerIdRef.current = e.pointerId;
  };

  const handlePanelPointerRelease = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerIdRef.current === e.pointerId) {
      activePointerIdRef.current = null;
    }
  };

  const handlePanelClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.detail > 0) {
      const rect = panelRef.current?.getBoundingClientRect();
      if (rect && (e.clientX < rect.left || e.clientX > rect.right)) {
        e.stopPropagation();
        e.preventDefault();
      }
    }
  };

  const isReplaceBracket = currentQ?.type === 'replace_bracket';
  const wrongTerm = isReplaceBracket ? extractWrongBracketTerm(currentQ?.question || '') : '';
  const correctChoiceIdx = useMemo(() => (currentQ ? resolveCorrectIndex(currentQ) : -1), [currentQ]);
  const isTF =
    currentQ?.type === 'truefalse' ||
    (Array.isArray(currentQ?.choices) &&
      currentQ.choices.length === 2 &&
      currentQ.choices.every((c: string) =>
        /^(صواب|صح|صحيحة|نعم|true|خطأ|خاطئة|غير\s*صحيحة|غلط|لا|false)$/i.test(String(c).trim())
      ));

  const handleChoiceTap = (idx: number) => {
    if (lockedFlashRef.current !== null || finishedResult || !currentQ) return;
    setPickedChoice(idx);
    commitAnswer(idx === correctChoiceIdx);
  };

  const handleMultiSubmit = () => {
    if (lockedFlashRef.current !== null || finishedResult || !currentQ || multiSelected.size === 0) return;
    const correctSet = new Set(resolveCorrectSet(currentQ));
    const exactMatch =
      multiSelected.size === correctSet.size && [...multiSelected].every(i => correctSet.has(i));
    commitAnswer(exactMatch);
  };

  const handleMatchRightTap = (pairIdx: number) => {
    if (lockedFlashRef.current !== null || finishedResult || matchedPairIndices.has(pairIdx)) return;
    playSfxRef.current('click');
    setSelectedRightIdx(pairIdx);
  };

  const handleMatchLeftTap = (pairIdx: number) => {
    if (lockedFlashRef.current !== null || finishedResult || matchedPairIndices.has(pairIdx) || selectedRightIdx === null) return;
    if (selectedRightIdx === pairIdx) {
      const nextMatched = new Set(matchedPairIndices);
      nextMatched.add(pairIdx);
      setMatchedPairIndices(nextMatched);
      setSelectedRightIdx(null);
      setWrongMatchFlash(null);
      if (nextMatched.size >= matchingPairs.length) {
        commitAnswer(matchMistakes <= 1);
      } else {
        playSfx('click');
      }
    } else {
      const nextMistakes = matchMistakes + 1;
      setMatchMistakes(nextMistakes);
      setWrongMatchFlash({ right: selectedRightIdx, left: pairIdx });
      playSfx(MEDIA.wrong);
      if (nextMistakes >= 2) {
        commitAnswer(false);
      } else {
        clearTimeout(wrongMatchTimerRef.current);
        wrongMatchTimerRef.current = setTimeout(() => {
          setWrongMatchFlash(null);
          setSelectedRightIdx(null);
        }, 380);
      }
    }
  };

  const questionText = String(currentQ?.question || '');
  const isLongQuestion = questionText.length > 85;
  const choicesList: string[] = Array.isArray(currentQ?.choices) ? currentQ.choices : [];
  const hasLongChoice = choicesList.some(c => String(c || '').length > 42);

  return (
    <div
      ref={panelRef}
      data-arena-side={side}
      onPointerDownCapture={handlePanelPointerDownCapture}
      onPointerUp={handlePanelPointerRelease}
      onPointerCancel={handlePanelPointerRelease}
      onPointerLeave={handlePanelPointerRelease}
      onClickCapture={handlePanelClickCapture}
      className="flex flex-col rounded-xl sm:rounded-2xl surface border-2 overflow-hidden overflow-x-hidden shadow-md min-h-0 h-full transition-colors isolate touch-manipulation"
      style={{ borderColor: `${accentColor}99` }}
    >
      {/* Ultra-Compact Single-Line Side Panel Header (Never wraps onto 2 rows) */}
      <div
        className="shrink-0 px-1.5 py-1 sm:px-2.5 sm:py-1.5 border-b border-[rgb(var(--c-border))] flex items-center justify-between gap-1.5 flex-nowrap"
        style={{ background: `${accentColor}1c` }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <span
            className="w-5 h-5 sm:w-6 sm:h-6 rounded-md sm:rounded-lg flex items-center justify-center text-white font-display font-black text-[11px] sm:text-xs shrink-0 shadow-xs"
            style={{ backgroundColor: accentColor }}
          >
            {side}
          </span>
          <span className="font-display font-black text-xs sm:text-sm text-[rgb(var(--c-text))] truncate">
            {heroName}
          </span>
          {!finishedResult && currentQ && (
            <span className="shrink-0 px-1.5 py-0.5 rounded-md surface2 border border-[rgb(var(--c-border))] text-[10px] sm:text-[11px] font-display font-bold text-[rgb(var(--c-muted))] tabular-nums">
              {qIdx + 1}/{totalQuestions}
            </span>
          )}
        </div>

        {/* Progress Dots + Live Score + Clock + Inline Swap */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {remainingSecs !== null && (
            <div className={`px-2 py-0.5 rounded-md text-[10px] sm:text-xs font-display font-black tabular-nums border ${
              remainingSecs <= 30 ? 'bg-rose-500/20 border-rose-500/50 text-rose-400 animate-pulse' : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
            }`}>
              ⏳ {Math.floor(remainingSecs / 60)}:{String(remainingSecs % 60).padStart(2, '0')}
            </div>
          )}
          <div className="hidden xs:flex sm:flex items-center gap-0.5">
            {Array.from({ length: totalQuestions }, (_, idx) => {
              const ansState = answers[idx];
              const isCurrent = !finishedResult && idx === qIdx;
              return (
                <span
                  key={idx}
                  className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full border transition-all ${
                    ansState === 'correct'
                      ? 'bg-emerald-500 border-emerald-300'
                      : ansState === 'wrong'
                      ? 'bg-rose-500 border-rose-300'
                      : isCurrent
                      ? 'bg-amber-400 border-amber-200 scale-115'
                      : 'surface2 border-[rgb(var(--c-border))]'
                  }`}
                />
              );
            })}
          </div>
          <span className="font-display font-black text-xs sm:text-sm tabular-nums text-[rgb(var(--c-text))]">
            {score}/{totalQuestions}
          </span>
          <span className="text-[10px] sm:text-[11px] font-display font-bold tabular-nums text-[rgb(var(--c-muted))]">
            {((finishedResult ? finishedResult.elapsedMs : elapsedTenths * 500) / 1000).toFixed(0)}ث
          </span>
          {!finishedResult && currentQ && onSwapCurrentQuestion && lockedFlash === null && (
            <button
              type="button"
              onClick={() => onSwapCurrentQuestion(qIdx)}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-[10px] font-bold text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] cursor-pointer active:scale-95 transition-all"
              title="تبديل سؤال هذا الفريق بسؤال آخر"
            >
              <Icon name="RefreshCw" size={11} />
              <span className="hidden md:inline">تبديل</span>
            </button>
          )}
        </div>
      </div>

      {/* Side Panel Body — Optimized so Question + All Options fit above the fold without scrolling */}
      <div className="flex-1 min-h-0 p-1.5 sm:p-2.5 md:p-3 flex flex-col overflow-y-auto overscroll-contain gap-1.5 sm:gap-2">
        {finishedResult ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center gap-2.5 py-4 animate-pop">
            <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border-2 border-emerald-500/40 flex items-center justify-center text-emerald-400 shadow-md">
              <Icon name="CheckCircle" size={30} />
            </div>
            <div>
              <h3 className="font-display font-black text-lg sm:text-xl text-[rgb(var(--c-text))]">
                أنهيت الأسئلة يا {heroName}!
              </h3>
              <p className="text-xs sm:text-sm text-[rgb(var(--c-muted))] mt-0.5">
                أضفت <span className="font-black tf-true-label tabular-nums">+{finishedResult.score}</span> {finishedResult.score === 1 ? 'نقطة' : 'نقاط'} لرصيد فريقك! في انتظار انتهاء المنافس...
              </p>
            </div>
            <div className="flex items-center gap-4 mt-0.5 px-4 py-2 rounded-2xl surface2 border border-[rgb(var(--c-border))]">
              <div className="text-center">
                <div className="text-[11px] font-bold text-[rgb(var(--c-muted))]">النتيجة</div>
                <div className="font-display font-black text-xl sm:text-2xl tabular-nums tf-true-label">
                  {finishedResult.score} / {totalQuestions}
                </div>
              </div>
              <div className="w-px h-7 bg-[rgb(var(--c-border))]" />
              <div className="text-center">
                <div className="text-[11px] font-bold text-[rgb(var(--c-muted))]">الزمن</div>
                <div className="font-display font-black text-xl sm:text-2xl tabular-nums text-[rgb(var(--c-text))]">
                  {formatSeconds(finishedResult.elapsedMs)}ث
                </div>
              </div>
            </div>
          </div>
        ) : currentQ ? (
          <>
            <div className="shrink-0 space-y-1 sm:space-y-1.5 text-center pt-0.5">
              {currentQ.imageUrl && (
                <img
                  src={currentQ.imageUrl}
                  alt="صورة السؤال"
                  onError={() => recordDeferredNotice('image_fail', 1)}
                  onClick={e => {
                    e.stopPropagation();
                    setZoomImageUrl(currentQ.imageUrl);
                  }}
                  title="اضغط لتكبير الصورة"
                  className="max-h-16 sm:max-h-20 md:max-h-24 mx-auto rounded-lg bg-white p-1 object-contain border border-[rgb(var(--c-border))] cursor-zoom-in"
                />
              )}

              <h3
                dir="auto"
                className={`font-display font-black text-[rgb(var(--c-text))] leading-snug px-0.5 sm:px-1 ${
                  isLongQuestion
                    ? 'text-xs sm:text-sm md:text-base lg:text-lg'
                    : 'text-sm sm:text-base md:text-lg lg:text-xl'
                }`}
              >
                <FormattedText text={questionText} isQuestionTitle />
              </h3>

              {/* Compact Before/After badge for replace_bracket */}
              {isReplaceBracket && (
                <div className="max-w-md mx-auto flex items-center justify-center gap-1.5 text-[11px] sm:text-xs">
                  <div className="flex-1 px-2 py-1 rounded-lg bg-rose-500/12 border border-rose-500/40 tf-false-label font-display font-black truncate">
                    ✗ {wrongTerm || 'الكلمة الخطأ'}
                  </div>
                  <Icon name="ArrowLeft" size={13} className="text-[rgb(var(--c-muted))] shrink-0" />
                  <div className="flex-1 px-2 py-1 rounded-lg surface2 border border-dashed border-emerald-500/45 tf-true-label font-display font-black truncate">
                    {lockedFlash ? `✓ ${currentQ.answer}` : '؟ التصويب'}
                  </div>
                </div>
              )}
            </div>

            {/* Side-Specific Controls — Smart 2-Column Layout so all options stay visible */}
            <div className="flex-1 flex flex-col justify-center w-full min-h-0">
              {mode === 'choice' && choicesList.length >= 2 ? (
                <div
                  className={`grid ${
                    isTF
                      ? 'grid-cols-2 gap-2 sm:gap-3'
                      : hasLongChoice
                      ? 'grid-cols-1 lg:grid-cols-2 gap-1.5'
                      : 'grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-2'
                  }`}
                >
                  {choicesList.map((c: string, cIdx: number) => {
                    const isPicked = pickedChoice === cIdx;
                    const isCorrectOpt = cIdx === correctChoiceIdx;
                    const showResult = lockedFlash !== null;
                    const isTrueBtn = isTF && /صواب|صح|صحيحة|نعم|true/i.test(String(c).trim());

                    let btnClass =
                      'surface2 border-2 border-[rgb(var(--c-border))] border-b-4 text-[rgb(var(--c-text))] hover:border-amber-400';
                    if (showResult && isCorrectOpt) {
                      btnClass =
                        'bg-emerald-500/20 border-2 border-emerald-500 border-b-4 tf-true-label';
                    } else if (showResult && isPicked && !isCorrectOpt) {
                      btnClass =
                        'bg-rose-500/20 border-2 border-rose-500 border-b-4 tf-false-label';
                    } else if (!showResult && isTF) {
                      btnClass = isTrueBtn
                        ? 'bg-emerald-500/10 border-2 border-emerald-500/50 border-b-4 hover:bg-emerald-500/20 tf-true-label'
                        : 'bg-rose-500/10 border-2 border-rose-500/50 border-b-4 hover:bg-rose-500/20 tf-false-label';
                    }

                    return (
                      <button
                        key={cIdx}
                        type="button"
                        disabled={showResult}
                        onClick={() => handleChoiceTap(cIdx)}
                        className={`rounded-xl p-1.5 sm:p-2.5 ${
                          isTF
                            ? 'min-h-[3.25rem] sm:min-h-[4rem]'
                            : hasLongChoice
                            ? 'min-h-[2.4rem] sm:min-h-[2.85rem]'
                            : 'min-h-[2.6rem] sm:min-h-[3.15rem]'
                        } flex items-center gap-1.5 sm:gap-2 text-right cursor-pointer transition-colors duration-100 disabled:cursor-default ${btnClass}`}
                      >
                        {!isTF && (
                          <span
                            className="w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center font-display font-black text-xs text-white shrink-0 border-b-2 border-black/25"
                            style={{ backgroundColor: showResult && isCorrectOpt ? '#10B981' : accentColor }}
                          >
                            {CHOICE_LETTERS[cIdx] || cIdx + 1}
                          </span>
                        )}
                        {isTF && (
                          <span
                            className={`w-6 h-6 sm:w-7 sm:h-7 rounded-lg flex items-center justify-center text-white shrink-0 ${
                              isTrueBtn ? 'bg-emerald-600' : 'bg-rose-600'
                            }`}
                          >
                            <Icon name={isTrueBtn ? 'Check' : 'X'} size={14} strokeWidth={2.7} />
                          </span>
                        )}
                        <span
                          dir="auto"
                          className={`flex-1 font-display font-bold leading-snug ${
                            isTF ? 'text-sm sm:text-lg text-center' : 'text-xs sm:text-sm md:text-base'
                          }`}
                        >
                          <FormattedText text={c} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : mode === 'multi' && choicesList.length >= 2 ? (
                <div className="space-y-1.5">
                  <div className={`grid ${hasLongChoice ? 'grid-cols-1 lg:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2'} gap-1.5`}>
                    {choicesList.map((c: string, cIdx: number) => {
                      const active = multiSelected.has(cIdx);
                      const isCorrectOpt = lockedFlash !== null && resolveCorrectSet(currentQ).includes(cIdx);
                      const isWrongPicked = lockedFlash !== null && active && !isCorrectOpt;
                      return (
                        <button
                          key={cIdx}
                          type="button"
                          disabled={lockedFlash !== null}
                          onClick={() =>
                            setMultiSelected(prev => {
                              const next = new Set(prev);
                              if (next.has(cIdx)) next.delete(cIdx);
                              else next.add(cIdx);
                              return next;
                            })
                          }
                          className={`rounded-xl p-1.5 sm:p-2 border-2 text-right font-display font-bold text-xs sm:text-sm cursor-pointer transition-all flex items-center gap-1.5 ${
                            isCorrectOpt
                              ? 'border-emerald-500 bg-emerald-500/20 tf-true-label'
                              : isWrongPicked
                              ? 'border-rose-500 bg-rose-500/20 tf-false-label'
                              : active
                              ? 'border-amber-400 bg-amber-500/15 text-[rgb(var(--c-text))]'
                              : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-text))]'
                          }`}
                        >
                          <Icon name={isCorrectOpt ? 'CheckCircle2' : active ? 'CheckSquare' : 'Square'} size={15} className="shrink-0" />
                          <span dir="auto" className="flex-1 leading-snug"><FormattedText text={c} /></span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex justify-center pt-0.5">
                    <Btn
                      variant="accent"
                      size="sm"
                      disabled={multiSelected.size === 0 || lockedFlash !== null}
                      onClick={handleMultiSubmit}
                    >
                      تأكيد الاختيارات
                    </Btn>
                  </div>
                </div>
              ) : mode === 'match' && matchingPairs.length >= 2 ? (
                /* Interactive Tap-to-Match Board (100% independent play without waiting for teacher) */
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] sm:text-xs font-display font-bold text-[rgb(var(--c-muted))] px-0.5">
                    <span>اختر من (أ) ثم ما يناسبه من (ب)</span>
                    <span className={matchMistakes > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                      {matchedPairIndices.size}/{matchingPairs.length}
                      {matchMistakes > 0 ? ` · أخطاء ${matchMistakes}/2` : ''}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                    {/* Right Column (Column A) */}
                    <div className="space-y-1">
                      {matchingPairs.map((pair, pIdx) => {
                        const isMatched = matchedPairIndices.has(pIdx);
                        const isSelected = selectedRightIdx === pIdx;
                        const isWrong = wrongMatchFlash?.right === pIdx;
                        return (
                          <button
                            key={`r-${pIdx}`}
                            type="button"
                            disabled={isMatched || lockedFlash !== null}
                            onClick={() => handleMatchRightTap(pIdx)}
                            className={`w-full rounded-lg sm:rounded-xl p-1.5 sm:p-2 border-2 text-right font-display font-bold text-[11px] sm:text-xs md:text-sm leading-snug transition-all cursor-pointer active:scale-95 ${
                              isMatched
                                ? 'bg-emerald-500/20 border-emerald-500 tf-true-label opacity-75 cursor-default'
                                : isWrong
                                ? 'bg-rose-500/25 border-rose-500 tf-false-label'
                                : isSelected
                                ? 'border-amber-400 bg-amber-500/20 text-[rgb(var(--c-text))] shadow-sm scale-[1.01]'
                                : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] hover:border-amber-400'
                            }`}
                          >
                            <span dir="auto"><FormattedText text={pair.right} /></span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Left Column (Column B - Shuffled) */}
                    <div className="space-y-1">
                      {shuffledLeftOrder.map(pairIdx => {
                        const pair = matchingPairs[pairIdx];
                        if (!pair) return null;
                        const isMatched = matchedPairIndices.has(pairIdx);
                        const isWrong = wrongMatchFlash?.left === pairIdx;
                        return (
                          <button
                            key={`l-${pairIdx}`}
                            type="button"
                            disabled={isMatched || lockedFlash !== null || selectedRightIdx === null}
                            onClick={() => handleMatchLeftTap(pairIdx)}
                            className={`w-full rounded-lg sm:rounded-xl p-1.5 sm:p-2 border-2 text-right font-display font-bold text-[11px] sm:text-xs md:text-sm leading-snug transition-all ${
                              isMatched
                                ? 'bg-emerald-500/20 border-emerald-500 tf-true-label opacity-75 cursor-default'
                                : isWrong
                                ? 'bg-rose-500/25 border-rose-500 tf-false-label'
                                : selectedRightIdx !== null
                                ? 'surface2 border-sky-400/70 text-[rgb(var(--c-text))] hover:bg-sky-500/15 cursor-pointer active:scale-95'
                                : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))] opacity-80 cursor-not-allowed'
                            }`}
                          >
                            <span dir="auto"><FormattedText text={pair.left} /></span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="text-center text-xs font-display font-bold text-[rgb(var(--c-muted))] py-4">
                  جارٍ تحميل السؤال التفاعلي...
                </div>
              )}
            </div>
          </>
        ) : null}
      </div>

      <ImageLightbox
        src={zoomImageUrl}
        alt="صورة السؤال"
        onClose={() => setZoomImageUrl(null)}
      />
    </div>
  );
}

/* ============ Main Game Page: ساحة الأبطال · الكونتيسا تسنيم ============ */
const GOLDEN_TIMER_SECONDS = 30;

export default function ChampionsArena() {
  const nav = useNavigate();
  const loc = useLocation();
  const { activeQuiz, setActiveQuiz } = useQuizSession();
  const { playSfx, startMusic, stopMusic } = useAudio();

  // Setup state (automatically restored from & saved to localStorage; flexible per-team player counts)
  const [initialSavedSetup] = useState<SavedArenaSetup>(loadSavedArenaSetup);
  const [stage, setStage] = useState<Stage>('setup');
  const [namingCategory, setNamingCategory] = useState<NamingCategory>(initialSavedSetup.namingCategory);
  const [team1Name, setTeam1Name] = useState<string>(initialSavedSetup.team1Name);
  const [team2Name, setTeam2Name] = useState<string>(initialSavedSetup.team2Name);
  const [captain1Name, setCaptain1Name] = useState<string>(initialSavedSetup.captain1Name);
  const [captain2Name, setCaptain2Name] = useState<string>(initialSavedSetup.captain2Name);
  const [team1PlayerNames, setTeam1PlayerNames] = useState<string[]>(initialSavedSetup.team1PlayerNames);
  const [team2PlayerNames, setTeam2PlayerNames] = useState<string[]>(initialSavedSetup.team2PlayerNames);
  const [bulkPasteTeam, setBulkPasteTeam] = useState<1 | 2 | null>(null);
  const [bulkPasteText, setBulkPasteText] = useState<string>('');
  const [addingDraftSide, setAddingDraftSide] = useState<1 | 2 | null>(null);
  const [newDraftHeroName, setNewDraftHeroName] = useState<string>('');
  const [questionsPerRound, setQuestionsPerRound] = useState<number>(initialSavedSetup.questionsPerRound);
  const [tieBreakMode, setTieBreakMode] = useState<TieBreakMode>(initialSavedSetup.tieBreakMode);
  const [roundTimeLimitEnabled, setRoundTimeLimitEnabled] = useState<boolean>(initialSavedSetup.roundTimeLimitEnabled);

  // Dedicated Arena Import / Paste & Strict 4-Type Interactive Filter/Converter State
  const [arenaQuizName, setArenaQuizName] = useState<string>(() => activeQuiz?.name || 'اختبار ساحة الأبطال');
  const [arenaSourceQuestions, setArenaSourceQuestions] = useState<any[] | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [importTab, setImportTab] = useState<'quizzes' | 'paste'>('quizzes');
  const [savedQuizzes, setSavedQuizzes] = useState<any[]>([]);
  const [loadingQuizzes, setLoadingQuizzes] = useState(false);
  const [pastedRawText, setPastedRawText] = useState('');
  const [pastedQuizTitle, setPastedQuizTitle] = useState('');
  const [saveConvertedToLibrary, setSaveConvertedToLibrary] = useState(true);
  const [converting, setConverting] = useState(false);
  const [backgroundConverting, setBackgroundConverting] = useState(false);
  const [convertingTitle, setConvertingTitle] = useState('');
  const [convertProgress, setConvertProgress] = useState<{ done: number; total: number } | null>(null);
  const [partialConverted, setPartialConverted] = useState<any[]>([]);
  const [convertError, setConvertError] = useState<string | null>(null);
  const [convertNotice, setConvertNotice] = useState<string | null>(null);
  const convertAbortRef = useRef<AbortController | null>(null);
  const backgroundConvertingRef = useRef(false);
  const stageRef = useRef<Stage>(stage);
  stageRef.current = stage;

  // Match state
  const [team1Roster, setTeam1Roster] = useState<HeroMember[]>([]);
  const [team2Roster, setTeam2Roster] = useState<HeroMember[]>([]);
  const [team1Points, setTeam1Points] = useState<number>(0);
  const [team2Points, setTeam2Points] = useState<number>(0);
  const [roundNumber, setRoundNumber] = useState<number>(1);
  const [roundHistory, setRoundHistory] = useState<RoundRecord[]>([]);
  const [expelledSide, setExpelledSide] = useState<1 | 2 | null>(null);

  // Draft state
  const [draftTurn, setDraftTurn] = useState<1 | 2>(1);
  const [selectedHero1Id, setSelectedHero1Id] = useState<string | null>(null);
  const [selectedHero2Id, setSelectedHero2Id] = useState<string | null>(null);

  // Arena active round state + strict cross-round anti-repetition tracker
  const [questionUsage, setQuestionUsage] = useState<Record<string, QuestionUsageEntry>>({});
  const [drawSeq, setDrawSeq] = useState<number>(0);
  const [side1Questions, setSide1Questions] = useState<any[]>([]);
  const [side2Questions, setSide2Questions] = useState<any[]>([]);
  const [side1Result, setSide1Result] = useState<SideResult | null>(null);
  const [side2Result, setSide2Result] = useState<SideResult | null>(null);
  const [goldenQuestion, setGoldenQuestion] = useState<any>(null);
  const [goldenAnswerRevealed, setGoldenAnswerRevealed] = useState<boolean>(false);
  const [goldenTimeLeft, setGoldenTimeLeft] = useState<number>(GOLDEN_TIMER_SECONDS);
  const [goldenTimerRunning, setGoldenTimerRunning] = useState<boolean>(false);
  const [lastRoundSummary, setLastRoundSummary] = useState<RoundRecord | null>(null);

  // Victory / Certificates
  const [confettiBurst, setConfettiBurst] = useState<number>(0);
  const [certTarget, setCertTarget] = useState<{ name: string; score?: number; isTeam?: boolean } | null>(null);

  const isGirls = namingCategory === 'girls_groups';

  useEffect(() => {
    if (!activeQuiz && !arenaSourceQuestions) nav('/', { replace: true });
  }, [activeQuiz, arenaSourceQuestions, nav]);

  useEffect(() => () => {
    stopMusic();
    convertAbortRef.current?.abort();
  }, [stopMusic]);

  // Switch global gameplay header to ultra-slim mode while duel questions are on screen
  useEffect(() => {
    const compact = stage === 'arena';
    window.dispatchEvent(new CustomEvent('qm:header-compact', { detail: { compact } }));
    return () => {
      window.dispatchEvent(new CustomEvent('qm:header-compact', { detail: { compact: false } }));
    };
  }, [stage]);

  useEffect(() => {
    const onStepBack = (e: Event) => {
      if (certTarget) {
        e.preventDefault();
        setCertTarget(null);
      } else if (showImportModal) {
        e.preventDefault();
        if (!(converting && !backgroundConverting)) {
          setShowImportModal(false);
        }
      } else if (stage === 'golden' || stage === 'arena' || stage === 'round_result' || stage === 'results') {
        e.preventDefault();
        setStage('draft');
      } else if (stage === 'draft') {
        e.preventDefault();
        setStage('setup');
      }
    };
    window.addEventListener('qm:step-back', onStepBack);
    return () => window.removeEventListener('qm:step-back', onStepBack);
  }, [stage, showImportModal, certTarget]);

  const resumedRef = useRef(false);
  useEffect(() => {
    const resumed = (loc.state as any)?.resumedSession;
    if (resumedRef.current) return;
    if (resumed && resumed.gameType === 'champions-arena' && resumed.customData) {
      resumedRef.current = true;
      const d = resumed.customData;
      if (d.namingCategory === 'boys_groups' || d.namingCategory === 'girls_groups') {
        setNamingCategory(d.namingCategory);
      }
      if (typeof d.team1Name === 'string') setTeam1Name(d.team1Name);
      if (typeof d.team2Name === 'string') setTeam2Name(d.team2Name);
      if (typeof d.captain1Name === 'string') setCaptain1Name(d.captain1Name);
      if (typeof d.captain2Name === 'string') setCaptain2Name(d.captain2Name);
      if (Array.isArray(d.team1Roster)) setTeam1Roster(d.team1Roster);
      if (Array.isArray(d.team2Roster)) setTeam2Roster(d.team2Roster);
      if (typeof d.team1Points === 'number') setTeam1Points(d.team1Points);
      if (typeof d.team2Points === 'number') setTeam2Points(d.team2Points);
      if (typeof d.roundNumber === 'number') setRoundNumber(d.roundNumber);
      if (Array.isArray(d.roundHistory)) setRoundHistory(d.roundHistory);
      if (typeof d.questionsPerRound === 'number') setQuestionsPerRound(d.questionsPerRound);
      if (d.tieBreakMode === 'speed' || d.tieBreakMode === 'golden') setTieBreakMode(d.tieBreakMode);
      if (typeof d.roundTimeLimitEnabled === 'boolean') setRoundTimeLimitEnabled(d.roundTimeLimitEnabled);
      if (typeof d.arenaQuizName === 'string') setArenaQuizName(d.arenaQuizName);
      if (d.questionUsage && typeof d.questionUsage === 'object') setQuestionUsage(d.questionUsage);
      if (typeof d.drawSeq === 'number') setDrawSeq(d.drawSeq);
      setStage('draft');
      startMusic();
    }
  }, [loc.state, startMusic]);

  useEffect(() => {
    if (activeQuiz?.name && !arenaSourceQuestions) {
      setArenaQuizName(activeQuiz.name);
    }
  }, [activeQuiz, arenaSourceQuestions]);

  // Automatically persist group, captain, and student names + preferences so teachers don't re-enter them each time
  useEffect(() => {
    saveArenaSetup({
      namingCategory,
      team1Name,
      team2Name,
      captain1Name,
      captain2Name,
      team1PlayerNames,
      team2PlayerNames,
      questionsPerRound,
      tieBreakMode,
      roundTimeLimitEnabled,
    });
  }, [
    namingCategory,
    team1Name,
    team2Name,
    captain1Name,
    captain2Name,
    team1PlayerNames,
    team2PlayerNames,
    questionsPerRound,
    tieBreakMode,
    roundTimeLimitEnabled,
  ]);

  const hasSavedNames = useMemo(() => {
    return Boolean(
      team1Name.trim() ||
        team2Name.trim() ||
        captain1Name.trim() ||
        captain2Name.trim() ||
        team1PlayerNames.some(n => n.trim()) ||
        team2PlayerNames.some(n => n.trim())
    );
  }, [team1Name, team2Name, captain1Name, captain2Name, team1PlayerNames, team2PlayerNames]);

  const handleClearSavedNames = () => {
    setTeam1Name('');
    setTeam2Name('');
    setCaptain1Name('');
    setCaptain2Name('');
    setTeam1PlayerNames(['', '', '', '']);
    setTeam2PlayerNames(['', '', '', '']);
    playSfx('click');
  };

  // Raw pool from either dedicated Arena import/conversion or current activeQuiz
  const rawPool = useMemo(() => {
    return arenaSourceQuestions !== null ? arenaSourceQuestions : (activeQuiz?.questions || []);
  }, [arenaSourceQuestions, activeQuiz]);

  // Deduplicated full raw pool so every unique question in the quiz is counted accurately
  const uniqueRawPool = useMemo(() => {
    const valid = rawPool.filter((q: any) => q && String(q.question || '').trim());
    const deduped = deduplicateQuestionList(valid);
    const seenKeys = new Set<string>();
    const unique: any[] = [];
    for (const q of deduped) {
      const key = getArenaQuestionKey(q);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      unique.push(q);
    }
    return unique;
  }, [rawPool]);

  // STRICT 4-type deduplicated self-gradable interactive pool (truefalse, mcq, multi, matching ONLY)
  const interactiveQuestions = useMemo(() => {
    return uniqueRawPool.filter(isArenaSelfGradable).map(prepareArenaQuestion);
  }, [uniqueRawPool]);

  const remainingFreshCount = useMemo(() => {
    return interactiveQuestions.filter(q => !(questionUsage[getArenaQuestionKey(q)]?.count > 0)).length;
  }, [interactiveQuestions, questionUsage]);

  const nonInteractiveCount = Math.max(0, uniqueRawPool.length - interactiveQuestions.length);

  const biasedMcqCount = useMemo(() => {
    return interactiveQuestions.filter(hasChoiceLengthBias).length;
  }, [interactiveQuestions]);

  // Breakdown counts of the 4 allowed interactive types
  const typeCounts = useMemo(() => {
    const counts = { truefalse: 0, mcq: 0, multi: 0, matching: 0 };
    for (const q of interactiveQuestions) {
      const m = interactionMode(q);
      if (m === 'match') counts.matching++;
      else if (m === 'multi') counts.multi++;
      else if (q.type === 'truefalse') counts.truefalse++;
      else counts.mcq++;
    }
    return counts;
  }, [interactiveQuestions]);

  const loadSavedQuizzesList = useCallback(async () => {
    setLoadingQuizzes(true);
    try {
      const list = await db.select('quizzes', {}, { order: '-createdAt' });
      setSavedQuizzes(Array.isArray(list) ? list : []);
    } catch {
      setSavedQuizzes([]);
    } finally {
      setLoadingQuizzes(false);
    }
  }, []);

  const openImportModal = (tab: 'quizzes' | 'paste' = 'quizzes') => {
    setImportTab(tab);
    setConvertError(null);
    setShowImportModal(true);
    loadSavedQuizzesList();
  };

  const mergeArenaPoolPreservingExisting = useCallback((prevPool: any[] | null, incoming: any[]) => {
    const cleanIncoming = incoming.filter(isArenaSelfGradable);
    if (!prevPool || prevPool.length === 0) {
      return cleanIncoming.map(prepareArenaQuestion);
    }
    const existingByKey = new Map<string, any>();
    for (const q of prevPool) {
      existingByKey.set(getArenaQuestionKey(q), q);
    }
    const merged: any[] = [];
    const seen = new Set<string>();
    for (const q of cleanIncoming) {
      const key = getArenaQuestionKey(q);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(existingByKey.get(key) || prepareArenaQuestion(q));
    }
    return merged;
  }, []);

  const applyArenaQuiz = (name: string, list: any[], noticeText: string) => {
    const cleanList = list.filter(isArenaSelfGradable).map(prepareArenaQuestion);
    setArenaQuizName(name);
    setArenaSourceQuestions(cleanList);
    setQuestionUsage({});
    setDrawSeq(0);
    setConvertNotice(noticeText);
    setShowImportModal(false);
    playSfx('click');
  };

  const handleFilterExistingQuiz = (quiz: any) => {
    const ready = (quiz.questions || []).filter(isArenaSelfGradable).map(prepareArenaQuestion);
    if (ready.length === 0) {
      setConvertError('لا يحتوي هذا الاختبار على أسئلة تفاعلية جاهزة — اضغط "تحويل الكل بالذكاء الاصطناعي" لتحويلها فوراً.');
      return;
    }
    applyArenaQuiz(
      quiz.name || 'اختبار مفلتر',
      ready,
      `✅ تم استيراد وفلترة ${ready.length} سؤال تفاعلي من "${quiz.name}" (صواب وخطأ، اختر، وصّل، متعدد).`
    );
  };

  const handleConvertQuizForArena = async (quizName: string, sourceQs: any[]): Promise<any[] | null> => {
    convertAbortRef.current?.abort();
    const controller = new AbortController();
    convertAbortRef.current = controller;
    backgroundConvertingRef.current = false;
    setBackgroundConverting(false);
    setConvertingTitle(quizName);
    setConverting(true);
    setConvertError(null);
    setConvertProgress(null);
    setPartialConverted([]);

    try {
      const converted = await convertToArenaInteractiveQuestions({
        sourceQuestions: sourceQs,
        signal: controller.signal,
        onProgress: (done, total, partialList) => {
          if (controller.signal.aborted) return;
          setConvertProgress({ done, total });
          if (partialList && partialList.length > 0) {
            setPartialConverted(partialList);
            if (backgroundConvertingRef.current) {
              setArenaSourceQuestions(prev => mergeArenaPoolPreservingExisting(prev, partialList));
            }
          }
        },
      });

      const wasAborted = controller.signal.aborted;
      const wasBackground = backgroundConvertingRef.current;

      if (!converted.length) {
        if (!wasAborted) {
          setConvertError('تعذّر تحويل أسئلة هذا الاختبار، جرّب اختباراً آخر أو الصق نص الأسئلة.');
        }
        return null;
      }

      if (saveConvertedToLibrary && !wasAborted) {
        saveQuiz({
          name: `${quizName} (تفاعلي للساحة)`,
          questions: converted,
          category: 'arena_interactive',
        }).catch(() => null);
      }

      if (wasAborted) {
        return null;
      }

      if (wasBackground) {
        setArenaSourceQuestions(prev => mergeArenaPoolPreservingExisting(prev, converted));
        setConvertNotice(`✅ اكتمل تحويل جميع الأسئلة في الخلفية (${converted.length} سؤالاً) وأصبحت متاحة الآن!`);
        return null;
      }

      applyArenaQuiz(
        quizName,
        converted,
        `✅ تم تحويل كامل الاختبار (${converted.length} سؤالاً) إلى أنماط الساحة التفاعلية مع الحفاظ على نص كل سؤال كما هو دون تغيير أو تكرار!`
      );
      return converted;
    } catch (e: any) {
      if (!controller.signal.aborted) {
        setConvertError(e?.message || 'حدث خطأ أثناء التحويل، حاول مرة أخرى.');
      }
      return null;
    } finally {
      if (convertAbortRef.current === controller) {
        convertAbortRef.current = null;
        setConverting(false);
        setBackgroundConverting(false);
        backgroundConvertingRef.current = false;
        setConvertProgress(null);
        setPartialConverted([]);
      }
    }
  };

  const handleConvertPastedText = async () => {
    const clean = pastedRawText.trim();
    if (clean.length < 10) {
      setConvertError('يرجى لصق نص الأسئلة أو المحتوى أولاً.');
      return;
    }
    const title = pastedQuizTitle.trim() || 'أسئلة ساحة الأبطال';
    convertAbortRef.current?.abort();
    const controller = new AbortController();
    convertAbortRef.current = controller;
    backgroundConvertingRef.current = false;
    setBackgroundConverting(false);
    setConvertingTitle(title);
    setConverting(true);
    setConvertError(null);
    setConvertProgress(null);
    setPartialConverted([]);

    try {
      const converted = await convertToArenaInteractiveQuestions({
        rawText: clean,
        signal: controller.signal,
        onProgress: (done, total, partialList) => {
          if (controller.signal.aborted) return;
          setConvertProgress({ done, total });
          if (partialList && partialList.length > 0) {
            setPartialConverted(partialList);
            if (backgroundConvertingRef.current) {
              setArenaSourceQuestions(prev => mergeArenaPoolPreservingExisting(prev, partialList));
            }
          }
        },
      });

      const wasAborted = controller.signal.aborted;
      const wasBackground = backgroundConvertingRef.current;

      if (!converted.length) {
        if (!wasAborted) {
          setConvertError('لم نتمكن من توليد أسئلة تفاعلية من النص الملصق، يرجى التأكد من وضوح النص.');
        }
        return;
      }

      if (saveConvertedToLibrary && !wasAborted) {
        saveQuiz({
          name: title,
          questions: converted,
          category: 'arena_interactive',
        }).catch(() => null);
      }

      if (wasAborted) {
        return;
      }

      if (wasBackground) {
        setArenaSourceQuestions(prev => mergeArenaPoolPreservingExisting(prev, converted));
        setConvertNotice(`✨ اكتمل تحويل جميع الأسئلة في الخلفية (${converted.length} سؤالاً) وأصبحت متاحة الآن!`);
        setPastedRawText('');
        return;
      }

      applyArenaQuiz(
        title,
        converted,
        `✨ تم تحويل كامل النص إلى ${converted.length} سؤال تفاعلي مع الحفاظ على الأسئلة دون تكرار وجاهز للبدء!`
      );
      setPastedRawText('');
    } catch (e: any) {
      if (!controller.signal.aborted) {
        setConvertError(e?.message || 'حدث خطأ أثناء تحويل الأسئلة، حاول مرة أخرى.');
      }
    } finally {
      if (convertAbortRef.current === controller) {
        convertAbortRef.current = null;
        setConverting(false);
        setBackgroundConverting(false);
        backgroundConvertingRef.current = false;
        setConvertProgress(null);
        setPartialConverted([]);
      }
    }
  };

  if (!activeQuiz && !arenaSourceQuestions) return null;

  const handleShuffleTeams = () => {
    const [n1, n2] = generatePresetNames(namingCategory, 2, {
      shuffle: true,
      avoidSameAs: [team1Name, team2Name],
    });
    setTeam1Name(n1);
    setTeam2Name(n2);
  };

  const persistArenaSession = (overrides?: {
    t1Roster?: HeroMember[];
    t2Roster?: HeroMember[];
    t1Points?: number;
    t2Points?: number;
    nextRound?: number;
    history?: RoundRecord[];
    nextUsage?: Record<string, QuestionUsageEntry>;
    nextSeq?: number;
    overrideQuestions?: any[];
  }) => {
    const cleanT1 = team1Name.trim() || 'الفريق الأول';
    const cleanT2 = team2Name.trim() || 'الفريق الثاني';
    const t1Pts = overrides?.t1Points ?? team1Points;
    const t2Pts = overrides?.t2Points ?? team2Points;
    const rNum = overrides?.nextRound ?? roundNumber;
    const usageSnapshot = overrides?.nextUsage ?? questionUsage;
    const seqSnapshot = overrides?.nextSeq ?? drawSeq;
    const activeQs = overrides?.overrideQuestions ?? interactiveQuestions;
    const seenUniqueCount = Object.values(usageSnapshot).filter(u => u && u.count > 0).length;
    const quizForSession = overrides?.overrideQuestions
      ? {
          id: activeQuiz?.id || 'arena_local',
          name: arenaQuizName,
          questions: overrides.overrideQuestions,
        }
      : activeQuiz || {
          id: 'arena_local',
          name: arenaQuizName,
          questions: activeQs,
        };
    saveActiveSession({
      gameType: 'champions-arena',
      gameTitle: 'ساحة الأبطال · الكونتيسا تسنيم',
      route: '/champions-arena',
      quiz: quizForSession,
      currentQuestionIndex: Math.min(seenUniqueCount, activeQs.length),
      totalQuestions: Math.max(1, activeQs.length),
      players: [
        { name: cleanT1, score: t1Pts, color: TEAM1_COLOR },
        { name: cleanT2, score: t2Pts, color: TEAM2_COLOR },
      ],
      customData: {
        namingCategory,
        team1Name: cleanT1,
        team2Name: cleanT2,
        captain1Name,
        captain2Name,
        team1Roster: overrides?.t1Roster ?? team1Roster,
        team2Roster: overrides?.t2Roster ?? team2Roster,
        team1Points: t1Pts,
        team2Points: t2Pts,
        roundNumber: rNum,
        roundHistory: overrides?.history ?? roundHistory,
        questionsPerRound,
        tieBreakMode,
        roundTimeLimitEnabled,
        arenaQuizName,
        questionUsage: usageSnapshot,
        drawSeq: seqSnapshot,
      },
    });
  };

  const getHeroTag = (side: 1 | 2, heroId: string | null): string | undefined => {
    const roster = side === 1 ? team1Roster : team2Roster;
    const hero = roster.find(h => h.id === heroId);
    if (!hero) return heroId || undefined;
    return `${side}:${hero.name.trim().toLowerCase() || hero.id}`;
  };

  const handleSwapSideQuestion = (side: 1 | 2, qIdx: number) => {
    if (interactiveQuestions.length === 0) return;
    const excludeKeys = new Set<string>();
    for (const q of side1Questions) excludeKeys.add(getArenaQuestionKey(q));
    for (const q of side2Questions) excludeKeys.add(getArenaQuestionKey(q));

    const currentItem = side === 1 ? side1Questions[qIdx] : side2Questions[qIdx];
    const targetPattern = currentItem ? getArenaPatternKey(currentItem) : null;
    const samePatternPool = targetPattern
      ? interactiveQuestions.filter(q => getArenaPatternKey(q) === targetPattern)
      : interactiveQuestions;
    const swapPool = samePatternPool.some(q => !excludeKeys.has(getArenaQuestionKey(q)))
      ? samePatternPool
      : interactiveQuestions;

    const heroTag = getHeroTag(side, side === 1 ? selectedHero1Id : selectedHero2Id);
    const { question: replacement, nextUsage, nextSeq } = drawSingleQuestionAntiRepeat(
      swapPool,
      questionUsage,
      drawSeq,
      roundNumber,
      excludeKeys,
      side,
      heroTag
    );
    if (!replacement) return;
    setQuestionUsage(nextUsage);
    setDrawSeq(nextSeq);
    saveArenaRotation(buildArenaRotationKey(arenaQuizName, interactiveQuestions), nextUsage, nextSeq);
    if (side === 1) {
      setSide1Questions(prev => prev.map((item, idx) => (idx === qIdx ? replacement : item)));
    } else {
      setSide2Questions(prev => prev.map((item, idx) => (idx === qIdx ? replacement : item)));
    }
    playSfx('click');
  };

  const enterDraftWithQuestions = (readyQuestions: any[], overrideQuizName?: string) => {
    const r1 = buildRosterFromNames(team1PlayerNames, isGirls);
    const r2 = buildRosterFromNames(team2PlayerNames, isGirls);

    const rotKey = buildArenaRotationKey(overrideQuizName || arenaQuizName, readyQuestions);
    const savedRot = loadSavedArenaRotation(rotKey);
    const restoredUsage = savedRot?.usage || {};
    const restoredSeq = savedRot?.seq || 0;

    setTeam1Roster(r1);
    setTeam2Roster(r2);
    setTeam1Points(0);
    setTeam2Points(0);
    setExpelledSide(null);
    setRoundNumber(1);
    setRoundHistory([]);
    setQuestionUsage(restoredUsage);
    setDrawSeq(restoredSeq);
    setSelectedHero1Id(null);
    setSelectedHero2Id(null);
    setDraftTurn(1);
    setGoldenAnswerRevealed(false);
    setLastRoundSummary(null);
    setStage('draft');
    persistArenaSession({
      t1Roster: r1,
      t2Roster: r2,
      t1Points: 0,
      t2Points: 0,
      nextRound: 1,
      history: [],
      nextUsage: restoredUsage,
      nextSeq: restoredSeq,
      overrideQuestions: readyQuestions,
    });
    startMusic();
  };

  const handleStopAndStartWithConverted = (title?: string) => {
    const chosenTitle = (title || convertingTitle || arenaQuizName || 'أسئلة ساحة الأبطال').trim() || 'أسئلة ساحة الأبطال';
    const candidate = partialConverted.length > 0 ? partialConverted : interactiveQuestions;
    const cleanList = candidate.filter(isArenaSelfGradable).map(prepareArenaQuestion);

    const activeCtrl = convertAbortRef.current;
    convertAbortRef.current = null;
    activeCtrl?.abort();

    backgroundConvertingRef.current = false;
    setBackgroundConverting(false);
    setConverting(false);
    setConvertProgress(null);
    setPartialConverted([]);

    if (cleanList.length > 0) {
      setArenaQuizName(chosenTitle);
      setArenaSourceQuestions(cleanList);
      setShowImportModal(false);
      setConvertNotice(`⏹️ تم إيقاف التحويل عند ${cleanList.length} سؤالاً وتجهيزها للعب فوراً.`);
      playSfx('click');
      enterDraftWithQuestions(cleanList, chosenTitle);
    } else {
      setConvertNotice('⏹️ تم إيقاف التحويل.');
    }
  };

  const handleContinueInBackground = (title?: string) => {
    const chosenTitle = (title || convertingTitle || arenaQuizName || 'أسئلة ساحة الأبطال').trim() || 'أسئلة ساحة الأبطال';
    const candidate = partialConverted.length > 0 ? partialConverted : interactiveQuestions;
    const cleanList = candidate.filter(isArenaSelfGradable).map(prepareArenaQuestion);
    if (cleanList.length === 0) return;

    backgroundConvertingRef.current = true;
    setBackgroundConverting(true);
    setArenaQuizName(chosenTitle);
    setArenaSourceQuestions(cleanList);
    setShowImportModal(false);
    setConvertNotice(`⚡ تم البدء بـ ${cleanList.length} سؤالاً الآن بينما يستمر تحويل باقي الأسئلة في الخلفية تلقائياً.`);
    playSfx('click');
    if (stageRef.current === 'setup') {
      enterDraftWithQuestions(cleanList, chosenTitle);
    }
  };

  const handleStopBackgroundConversion = () => {
    const activeCtrl = convertAbortRef.current;
    convertAbortRef.current = null;
    activeCtrl?.abort();

    backgroundConvertingRef.current = false;
    setBackgroundConverting(false);
    setConverting(false);
    setConvertProgress(null);
    setPartialConverted([]);
    setConvertNotice(`⏹️ تم إيقاف استكمال التحويل في الخلفية. المتاح حالياً ${interactiveQuestions.length} سؤالاً جاهزاً.`);
    playSfx('click');
  };

  const startCompetition = async () => {
    if (uniqueRawPool.length === 0) {
      openImportModal('paste');
      return;
    }
    // Automatically convert non-interactive questions AND rebalance any MCQs whose correct answer is much longer than distractors
    if (nonInteractiveCount > 0 || biasedMcqCount > 0) {
      const fullConverted = await handleConvertQuizForArena(arenaQuizName, uniqueRawPool);
      if (!fullConverted || fullConverted.length === 0) return;
      enterDraftWithQuestions(fullConverted);
      return;
    }
    if (interactiveQuestions.length === 0) {
      openImportModal('paste');
      return;
    }
    enterDraftWithQuestions(interactiveQuestions);
  };

  const handleExpelTeam = (side: 1 | 2) => {
    clearActiveSession();
    setExpelledSide(side);
    const cleanT1 = team1Name.trim() || 'الفريق الأول';
    const cleanT2 = team2Name.trim() || 'الفريق الثاني';
    const winnerPlayers =
      side === 1
        ? [{ name: cleanT2, score: Math.max(1, team2Points), color: TEAM2_COLOR }]
        : [{ name: cleanT1, score: Math.max(1, team1Points), color: TEAM1_COLOR }];
    saveSession({
      quizName: arenaQuizName,
      mode: 'champions-arena',
      players: winnerPlayers,
    }).catch(() => {});
    setConfettiBurst(b => b + 1);
    setStage('results');
  };

  const handlePickHero = (side: 1 | 2, heroId: string) => {
    playSfx('click');
    if (side === 1) {
      setSelectedHero1Id(heroId);
      if (!selectedHero2Id) setDraftTurn(2);
    } else {
      setSelectedHero2Id(heroId);
      if (!selectedHero1Id) setDraftTurn(1);
    }
  };

  const handleRandomDraftPick = (side: 1 | 2) => {
    const roster = side === 1 ? team1Roster : team2Roster;
    if (roster.length === 0) return;
    const minPlayed = Math.min(...roster.map(h => h.playedRounds));
    const freshPool = roster.filter(h => h.playedRounds === minPlayed);
    const chosen = freshPool[Math.floor(Math.random() * freshPool.length)] || roster[0];
    handlePickHero(side, chosen.id);
  };

  const launchRoundDuel = () => {
    if (!selectedHero1Id || !selectedHero2Id) return;
    const hero1Tag = getHeroTag(1, selectedHero1Id);
    const hero2Tag = getHeroTag(2, selectedHero2Id);
    const { q1List, q2List, nextUsage, nextSeq } = drawRoundQuestionsAntiRepeat(
      interactiveQuestions,
      questionUsage,
      drawSeq,
      roundNumber,
      questionsPerRound,
      hero1Tag,
      hero2Tag
    );
    setQuestionUsage(nextUsage);
    setDrawSeq(nextSeq);
    saveArenaRotation(buildArenaRotationKey(arenaQuizName, interactiveQuestions), nextUsage, nextSeq);
    setSide1Questions(q1List);
    setSide2Questions(q2List);
    setSide1Result(null);
    setSide2Result(null);
    setGoldenQuestion(null);
    setStage('arena');
    persistArenaSession({ nextUsage, nextSeq });
  };

  const awardRoundPoint = (
    winnerSide: 1 | 2,
    reason: 'score' | 'speed' | 'golden',
    r1: SideResult,
    r2: SideResult
  ) => {
    const h1 = team1Roster.find(h => h.id === selectedHero1Id);
    const h2 = team2Roster.find(h => h.id === selectedHero2Id);

    // Cumulative question-based scoring: every correct answer adds +1 point to both the player AND their team
    // (If resolved by Golden sudden-death question, the golden question winner also gets +1 point for solving it)
    const earned1 = r1.score + (reason === 'golden' && winnerSide === 1 ? 1 : 0);
    const earned2 = r2.score + (reason === 'golden' && winnerSide === 2 ? 1 : 0);
    const answeredCount = questionsPerRound + (reason === 'golden' ? 1 : 0);

    const nextT1Roster = team1Roster.map(h =>
      h.id === selectedHero1Id
        ? {
            ...h,
            playedRounds: h.playedRounds + 1,
            wins: winnerSide === 1 ? h.wins + 1 : h.wins,
            totalCorrect: h.totalCorrect + earned1,
            totalAnswered: h.totalAnswered + answeredCount,
          }
        : h
    );
    const nextT2Roster = team2Roster.map(h =>
      h.id === selectedHero2Id
        ? {
            ...h,
            playedRounds: h.playedRounds + 1,
            wins: winnerSide === 2 ? h.wins + 1 : h.wins,
            totalCorrect: h.totalCorrect + earned2,
            totalAnswered: h.totalAnswered + answeredCount,
          }
        : h
    );
    const nextT1Points = team1Points + earned1;
    const nextT2Points = team2Points + earned2;

    setTeam1Roster(nextT1Roster);
    setTeam2Roster(nextT2Roster);
    setTeam1Points(nextT1Points);
    setTeam2Points(nextT2Points);

    const record: RoundRecord = {
      round: roundNumber,
      winnerSide,
      hero1Id: selectedHero1Id || '',
      hero1Name: h1?.name || 'بطل 1',
      hero2Id: selectedHero2Id || '',
      hero2Name: h2?.name || 'بطل 2',
      score1: earned1,
      score2: earned2,
      time1Ms: r1.elapsedMs,
      time2Ms: r2.elapsedMs,
      reason,
    };

    const nextHistory = [...roundHistory, record];
    setRoundHistory(nextHistory);
    setLastRoundSummary(record);
    persistArenaSession({
      t1Roster: nextT1Roster,
      t2Roster: nextT2Roster,
      t1Points: nextT1Points,
      t2Points: nextT2Points,
      nextRound: roundNumber + 1,
      history: nextHistory,
    });
    playSfx(MEDIA.applause);
    setConfettiBurst(b => b + 1);
    setStage('round_result');
  };

  // Resolve round automatically once BOTH heroes finish
  useEffect(() => {
    if (stage !== 'arena' || !side1Result || !side2Result) return;
    if (side1Result.score > side2Result.score) {
      awardRoundPoint(1, 'score', side1Result, side2Result);
    } else if (side2Result.score > side1Result.score) {
      awardRoundPoint(2, 'score', side1Result, side2Result);
    } else if (tieBreakMode === 'speed' && side1Result.elapsedMs !== side2Result.elapsedMs) {
      const winnerSide: 1 | 2 = side1Result.elapsedMs < side2Result.elapsedMs ? 1 : 2;
      awardRoundPoint(winnerSide, 'speed', side1Result, side2Result);
    } else {
      // Tie in score (and either Golden mode OR exact tie in speed): open ONE shared Golden tie-breaker question with zero bias
      const excludeKeys = new Set<string>();
      for (const q of side1Questions) excludeKeys.add(getArenaQuestionKey(q));
      for (const q of side2Questions) excludeKeys.add(getArenaQuestionKey(q));
      const { question: drawnGolden, nextUsage, nextSeq } = drawSingleQuestionAntiRepeat(
        interactiveQuestions,
        questionUsage,
        drawSeq,
        roundNumber,
        excludeKeys
      );
      setQuestionUsage(nextUsage);
      setDrawSeq(nextSeq);
      saveArenaRotation(buildArenaRotationKey(arenaQuizName, interactiveQuestions), nextUsage, nextSeq);
      setGoldenQuestion(drawnGolden || interactiveQuestions[0] || rawPool[0]);
      setGoldenAnswerRevealed(false);
      setGoldenTimeLeft(GOLDEN_TIMER_SECONDS);
      setGoldenTimerRunning(true);
      setStage('golden');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, side1Result, side2Result]);

  // 30-second countdown timer for the Golden Tie-Breaker ("السؤال الحاسم")
  useEffect(() => {
    if (stage !== 'golden' || !goldenTimerRunning || goldenAnswerRevealed) return;
    if (goldenTimeLeft <= 0) {
      setGoldenTimerRunning(false);
      return;
    }
    const id = window.setTimeout(() => {
      const next = goldenTimeLeft - 1;
      setGoldenTimeLeft(next);
      if (next === 0) {
        setGoldenTimerRunning(false);
        playSfx(MEDIA.timeup);
      } else if (next <= 5) {
        playSfx('urgent-tick');
      } else if (next <= 10) {
        playSfx('tick');
      }
    }, 1000);
    return () => window.clearTimeout(id);
  }, [stage, goldenTimerRunning, goldenAnswerRevealed, goldenTimeLeft, playSfx]);

  const drawAnotherGoldenQuestion = () => {
    const excludeKeys = new Set<string>();
    for (const q of side1Questions) excludeKeys.add(getArenaQuestionKey(q));
    for (const q of side2Questions) excludeKeys.add(getArenaQuestionKey(q));
    if (goldenQuestion) excludeKeys.add(getArenaQuestionKey(goldenQuestion));
    const { question: drawnGolden, nextUsage, nextSeq } = drawSingleQuestionAntiRepeat(
      interactiveQuestions,
      questionUsage,
      drawSeq,
      roundNumber,
      excludeKeys
    );
    setQuestionUsage(nextUsage);
    setDrawSeq(nextSeq);
    saveArenaRotation(buildArenaRotationKey(arenaQuizName, interactiveQuestions), nextUsage, nextSeq);
    setGoldenQuestion(drawnGolden || interactiveQuestions[0] || rawPool[0]);
    setGoldenAnswerRevealed(false);
    setGoldenTimeLeft(GOLDEN_TIMER_SECONDS);
    setGoldenTimerRunning(true);
    playSfx('click');
  };

  const startNextRoundDraft = () => {
    setRoundNumber(r => r + 1);
    setSelectedHero1Id(null);
    setSelectedHero2Id(null);
    setDraftTurn(1);
    setStage('draft');
  };

  const finishCompetition = () => {
    clearActiveSession();
    const cleanT1 = team1Name.trim() || 'الفريق الأول';
    const cleanT2 = team2Name.trim() || 'الفريق الثاني';
    saveSession({
      quizName: arenaQuizName,
      mode: 'champions-arena',
      players: [
        { name: cleanT1, score: team1Points, color: TEAM1_COLOR },
        { name: cleanT2, score: team2Points, color: TEAM2_COLOR },
      ],
    }).catch(() => {});
    playSfx(MEDIA.applause);
    setConfettiBurst(b => b + 1);
    setStage('results');
  };

  const team1RoundsWon = roundHistory.filter(r => r.winnerSide === 1).length;
  const team2RoundsWon = roundHistory.filter(r => r.winnerSide === 2).length;

  const team1TotalMs = roundHistory.reduce((s, r) => s + (r.time1Ms || 0), 0);
  const team2TotalMs = roundHistory.reduce((s, r) => s + (r.time2Ms || 0), 0);

  // Compute overall winning team with ZERO tie bias (true tie returns null)
  const isOverallTie = !expelledSide && team1Points === team2Points && team1RoundsWon === team2RoundsWon && team1TotalMs === team2TotalMs;
  const overallWinnerSide: 1 | 2 | null = (() => {
    if (expelledSide === 1) return 2;
    if (expelledSide === 2) return 1;
    if (team1Points > team2Points) return 1;
    if (team2Points > team1Points) return 2;
    if (team1RoundsWon > team2RoundsWon) return 1;
    if (team2RoundsWon > team1RoundsWon) return 2;
    if (team1TotalMs < team2TotalMs) return 1;
    if (team2TotalMs < team1TotalMs) return 2;
    return null;
  })();

  const cleanTeam1Name = team1Name.trim() || 'الفريق الأول';
  const cleanTeam2Name = team2Name.trim() || 'الفريق الثاني';
  const cleanCaptain1Name = captain1Name.trim() || (isGirls ? 'قائدة الفريق الأول' : 'قائد الفريق الأول');
  const cleanCaptain2Name = captain2Name.trim() || (isGirls ? 'قائدة الفريق الثاني' : 'قائد الفريق الثاني');
  const winningTeamName =
    overallWinnerSide === 1
      ? cleanTeam1Name
      : overallWinnerSide === 2
      ? cleanTeam2Name
      : `${cleanTeam1Name} و ${cleanTeam2Name}`;
  const winningTeamPoints = overallWinnerSide === 2 ? team2Points : team1Points;

  const applyBulkPaste = (side: 1 | 2) => {
    const parsed = bulkPasteText
      .split(/[\n،,;]+/)
      .map(s => s.trim())
      .filter(Boolean)
      .slice(0, 60);
    if (parsed.length > 0) {
      if (side === 1) setTeam1PlayerNames(parsed);
      else setTeam2PlayerNames(parsed);
    }
    setBulkPasteText('');
    setBulkPasteTeam(null);
  };

  const handleAddDraftHero = (side: 1 | 2) => {
    const trimmed = newDraftHeroName.trim();
    const currentRoster = side === 1 ? team1Roster : team2Roster;
    const prefix = isGirls ? 'لاعبة' : 'لاعب';
    const newHero: HeroMember = {
      id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name: trimmed || `${prefix} ${currentRoster.length + 1}`,
      playedRounds: 0,
      wins: 0,
      totalCorrect: 0,
      totalAnswered: 0,
    };
    if (side === 1) {
      const next = [...team1Roster, newHero];
      setTeam1Roster(next);
      if (trimmed) {
        setTeam1PlayerNames(prev => (prev.length < 60 ? [...prev, trimmed] : prev));
      }
      persistArenaSession({ t1Roster: next });
    } else {
      const next = [...team2Roster, newHero];
      setTeam2Roster(next);
      if (trimmed) {
        setTeam2PlayerNames(prev => (prev.length < 60 ? [...prev, trimmed] : prev));
      }
      persistArenaSession({ t2Roster: next });
    }
    setNewDraftHeroName('');
    setAddingDraftSide(null);
    playSfx('click');
  };

  // ============ 1. SETUP STAGE ============
  if (stage === 'setup') {
    return (
      <div className="min-h-full p-4 md:p-6 flex flex-col items-center justify-center">
        <div className="w-full max-w-5xl flex items-center justify-between gap-4 mb-4 flex-wrap">
          <div className="flex items-center gap-3.5">
            <div className="inline-flex items-center justify-center w-13 h-13 rounded-2xl bg-gradient-to-tr from-rose-600 to-amber-500 text-white shadow-lg shrink-0">
              <Icon name="Trophy" size={28} />
            </div>
            <div className="text-right">
              <h1 className="font-display text-2xl md:text-4xl font-black text-[rgb(var(--c-text))] leading-tight">
                ساحة الأبطال · الكونتيسا تسنيم
              </h1>
              <p className="text-xs md:text-sm text-[rgb(var(--c-muted))] font-medium">
                {arenaQuizName} · <span className="tabular-nums font-bold text-emerald-400">{interactiveQuestions.length}</span> سؤال تفاعلي جاهز
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => openImportModal('quizzes')}
              className="px-4 py-2 rounded-2xl bg-gradient-to-r from-indigo-600 to-sky-600 hover:brightness-110 text-white font-display font-black text-xs sm:text-sm flex items-center gap-2 shadow-md cursor-pointer active:scale-95 transition-all"
            >
              <Icon name="FileText" size={16} />
              <span>لصق أسئلة / استيراد وفلترة وتحويل</span>
            </button>
            <Btn variant="outline" size="md" onClick={() => nav('/games', { replace: true })}>
              <Icon name="ArrowRight" size={16} /> رجوع للألعاب
            </Btn>
          </div>
        </div>

        <div className="w-full max-w-5xl surface rounded-3xl border-2 border-[rgb(var(--c-border))] p-5 md:p-6 shadow-md space-y-5">
          {/* Interactive 4-Type Readiness & One-Click Convert Strip */}
          <div className="p-3.5 rounded-2xl surface2 border border-[rgb(var(--c-border))] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="space-y-1.5 text-right">
              <div className="font-display font-black text-xs sm:text-sm text-[rgb(var(--c-text))] flex items-center gap-2 flex-wrap">
                <span className="text-emerald-400">⚡ الأنماط التفاعلية الحصرية للساحة (حل فردي مباشر):</span>
                <span className="px-2 py-0.5 rounded-lg surface border border-[rgb(var(--c-border))] text-[11px] tabular-nums">
                  صواب وخطأ: {typeCounts.truefalse}
                </span>
                <span className="px-2 py-0.5 rounded-lg surface border border-[rgb(var(--c-border))] text-[11px] tabular-nums">
                  اختر: {typeCounts.mcq}
                </span>
                <span className="px-2 py-0.5 rounded-lg surface border border-[rgb(var(--c-border))] text-[11px] tabular-nums">
                  وصّل: {typeCounts.matching}
                </span>
                <span className="px-2 py-0.5 rounded-lg surface border border-[rgb(var(--c-border))] text-[11px] tabular-nums">
                  متعدد: {typeCounts.multi}
                </span>
              </div>
              {convertNotice && (
                <div className="text-xs font-display font-bold text-emerald-400">{convertNotice}</div>
              )}
              {convertError && !showImportModal && (
                <div className="text-xs font-display font-bold text-rose-400">{convertError}</div>
              )}
              {nonInteractiveCount > 0 ? (
                <div className="text-xs font-display font-bold text-amber-400">
                  يوجد {nonInteractiveCount} سؤالاً (مقالي / أكمل / علل / مصطلح...) من أصل {uniqueRawPool.length} — سيتم تحويلها جميعاً إلى خيارات متوازنة الطول مع الحفاظ على نص كل سؤال كما هو.
                </div>
              ) : biasedMcqCount > 0 ? (
                <div className="text-xs font-display font-bold text-amber-400">
                  تم رصد {biasedMcqCount} سؤال اختيار من متعدد إجابته الصحيحة أطول من المشتتات — سيتم موازنة أطوال الخيارات تلقائياً لمنع كشف الإجابة.
                </div>
              ) : null}
            </div>

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
              {(nonInteractiveCount > 0 || biasedMcqCount > 0) && (
                <button
                  type="button"
                  disabled={converting}
                  onClick={() => handleConvertQuizForArena(arenaQuizName, uniqueRawPool)}
                  className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-display font-black text-xs flex items-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-60 transition-all shadow-sm"
                >
                  <Icon name={converting ? 'Loader2' : 'Sparkles'} size={14} className={converting ? 'animate-spin' : ''} />
                  <span>
                    {converting
                      ? convertProgress
                        ? `جارٍ التجهيز (${convertProgress.done}/${convertProgress.total})...`
                        : 'جارٍ تجهيز الأسئلة...'
                      : nonInteractiveCount > 0
                      ? `تحويل كل الاختبار الآن (${uniqueRawPool.length} سؤال)`
                      : `موازنة أطوال الخيارات (${biasedMcqCount})`}
                  </span>
                </button>
              )}
              <button
                type="button"
                disabled={converting}
                onClick={() => openImportModal('paste')}
                className="px-3.5 py-2 rounded-xl surface border border-sky-400/60 hover:bg-sky-500/15 text-sky-400 font-display font-black text-xs flex items-center gap-1.5 cursor-pointer active:scale-95 disabled:opacity-50 transition-all"
              >
                <Icon name="ClipboardPaste" size={14} />
                <span>لصق / استيراد</span>
              </button>
            </div>
          </div>

          {/* Quick Mode & Rules Row */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
            <TeamCategorySelector
              value={namingCategory}
              options={getStandardNamingOptions('groups')}
              onChange={id => setNamingCategory(id as NamingCategory)}
              onShuffleNames={handleShuffleTeams}
              previewNames={[cleanTeam1Name, cleanTeam2Name]}
              shuffleLabel="تبديل اسمي الفريقين"
              accent="amber"
            />

            <div className="space-y-3">
              {/* Questions per round + Tie-break */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="surface2 p-3 rounded-2xl border border-[rgb(var(--c-border))]">
                  <div className="text-xs font-bold text-[rgb(var(--c-muted))] mb-2">أسئلة كل جولة:</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {[3, 5, 7].map(n => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setQuestionsPerRound(n)}
                        className={`py-1.5 rounded-xl font-display font-black text-sm cursor-pointer border transition-all tabular-nums ${
                          questionsPerRound === n
                            ? 'bg-amber-400 text-slate-950 border-amber-500 shadow-xs'
                            : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-text))]'
                        }`}
                      >
                        {n} أسئلة
                      </button>
                    ))}
                  </div>
                </div>

                <div className="surface2 p-3 rounded-2xl border border-[rgb(var(--c-border))]">
                  <div className="text-xs font-bold text-[rgb(var(--c-muted))] mb-2">حسم التعادل:</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setTieBreakMode('golden')}
                      className={`py-1.5 px-2 rounded-xl font-display font-bold text-xs cursor-pointer border transition-all whitespace-nowrap ${
                        tieBreakMode === 'golden'
                          ? 'bg-amber-400 text-slate-950 border-amber-500 shadow-xs'
                          : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-text))]'
                      }`}
                    >
                      سؤال حاسم
                    </button>
                    <button
                      type="button"
                      onClick={() => setTieBreakMode('speed')}
                      className={`py-1.5 px-2 rounded-xl font-display font-bold text-xs cursor-pointer border transition-all whitespace-nowrap ${
                        tieBreakMode === 'speed'
                          ? 'bg-amber-400 text-slate-950 border-amber-500 shadow-xs'
                          : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-text))]'
                      }`}
                    >
                      الأسرع وقتاً
                    </button>
                  </div>
                </div>
              </div>

              {/* Optional Round Timer Setting */}
              <div className="surface2 p-3.5 rounded-2xl border border-[rgb(var(--c-border))] space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[rgb(var(--c-muted))] flex items-center gap-1.5">
                    <Icon name="Timer" size={15} className="text-amber-400" />
                    <span>مؤقت دور اللاعب (اختياري للأسئلة):</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !roundTimeLimitEnabled;
                      setRoundTimeLimitEnabled(next);
                      saveArenaSetup({
                        namingCategory,
                        team1Name,
                        team2Name,
                        captain1Name,
                        captain2Name,
                        team1PlayerNames,
                        team2PlayerNames,
                        questionsPerRound,
                        tieBreakMode,
                        roundTimeLimitEnabled: next,
                      });
                    }}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-display font-black cursor-pointer border transition-all ${
                      roundTimeLimitEnabled
                        ? 'bg-amber-400 text-slate-950 border-amber-500 shadow-xs'
                        : 'surface border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                    }`}
                  >
                    {roundTimeLimitEnabled ? 'مفعل (وقت محدد لدور اللاعب)' : 'معطل (بلا مؤقت)'}
                  </button>
                </div>
                <div className="text-[11px] text-[rgb(var(--c-muted))] leading-relaxed">
                  {roundTimeLimitEnabled
                    ? `محدد بـ (${questionsPerRound === 3 ? '3 دقائق' : questionsPerRound === 5 ? '5 دقائق' : '8 دقائق'}) لكل (${questionsPerRound} أسئلة). ينتهي الدور تلقائياً بانتهاء الوقت.`
                    : 'بدون مؤقت محدد للجولة (يتم قياس الزمن بدقة لتحديد الفريق الفائز بالأسرع وقتاً في المسابقة).'}
                </div>
              </div>

              {/* Flexible Total Players & Cumulative Scoring Rule Hint */}
              <div className="surface2 p-3 rounded-2xl border border-[rgb(var(--c-border))] flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-bold text-[rgb(var(--c-muted))] flex items-center gap-1.5">
                  <Icon name="Sparkles" size={14} className="text-amber-400 shrink-0" />
                  <span>كل إجابة صحيحة = +1 نقطة تُضاف للاعب وللمجموع التراكمي لفريقه!</span>
                </div>
                <div className="flex items-center gap-2 text-xs font-display font-black tabular-nums">
                  <span className="px-2 py-0.5 rounded-lg bg-blue-500/15 border border-blue-500/35 text-blue-400">
                    الفريق 1: {team1PlayerNames.length}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-400">
                    الفريق 2: {team2PlayerNames.length}
                  </span>
                </div>
              </div>
              {/* Auto-Save Status & Quick Clear Names Bar */}
              <div className="surface2 px-3 py-2 rounded-2xl border border-[rgb(var(--c-border))] flex items-center justify-between gap-2 flex-wrap">
                <div className="text-xs font-bold text-emerald-400 flex items-center gap-1.5">
                  <Icon name="CheckCircle2" size={14} className="shrink-0" />
                  <span>يتم حفظ أسماء المجموعات والقادة والطلاب تلقائياً للمرات القادمة</span>
                </div>
                {hasSavedNames && (
                  <button
                    type="button"
                    onClick={handleClearSavedNames}
                    className="px-2.5 py-1 rounded-xl surface border border-[rgb(var(--c-border))] hover:border-rose-400 text-[11px] font-display font-bold text-[rgb(var(--c-muted))] hover:text-rose-400 flex items-center gap-1 cursor-pointer transition-colors"
                    title="مسح الأسماء المحفوظة والبدء بأسماء جديدة"
                  >
                    <Icon name="Trash2" size={12} />
                    <span>مسح الأسماء</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 2-Column Teams, Captains & Flexible Player Lists (Auto-saved locally) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
            {/* Team 1 */}
            <div className="p-4 rounded-2xl surface2 border-2 border-blue-500/40 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-display font-black text-sm text-blue-400 flex items-center gap-1.5">
                  <Icon name="Shield" size={16} /> الفريق الأول (اليمين)
                </span>
                {/* Flexible Player Count Control */}
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[rgb(var(--c-muted))]">عدد اللاعبين:</span>
                  <button
                    type="button"
                    onClick={() => setTeam1PlayerNames(prev => resizePlayerSlots(prev, prev.length - 1))}
                    disabled={team1PlayerNames.length <= 1}
                    className="w-7 h-7 rounded-lg surface border border-[rgb(var(--c-border))] hover:border-blue-400 font-display font-black text-sm flex items-center justify-center cursor-pointer disabled:opacity-40"
                    title="إنقاص لاعب"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={team1PlayerNames.length}
                    onChange={e => {
                      const val = parseInt(e.target.value, 10);
                      if (!Number.isNaN(val)) setTeam1PlayerNames(prev => resizePlayerSlots(prev, val));
                    }}
                    className="w-14 px-1.5 py-1 rounded-lg surface border border-blue-400/50 text-center font-display font-black text-sm text-[rgb(var(--c-text))] tabular-nums outline-none focus:border-blue-400"
                    aria-label="عدد لاعبي الفريق الأول"
                  />
                  <button
                    type="button"
                    onClick={() => setTeam1PlayerNames(prev => resizePlayerSlots(prev, prev.length + 1))}
                    disabled={team1PlayerNames.length >= 60}
                    className="w-7 h-7 rounded-lg surface border border-[rgb(var(--c-border))] hover:border-blue-400 font-display font-black text-sm flex items-center justify-center cursor-pointer disabled:opacity-40"
                    title="إضافة لاعب"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[rgb(var(--c-muted))] mb-1">اسم الفريق:</label>
                  <input
                    type="text"
                    value={team1Name}
                    onChange={e => setTeam1Name(e.target.value)}
                    placeholder="اكتب اسم الفريق الأول"
                    className="w-full px-3 py-2 rounded-xl surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] font-display font-bold text-sm focus:border-blue-400 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[rgb(var(--c-muted))] mb-1">
                    {isGirls ? 'القائدة:' : 'القائد:'}
                  </label>
                  <input
                    type="text"
                    value={captain1Name}
                    onChange={e => setCaptain1Name(e.target.value)}
                    placeholder={isGirls ? 'اكتب اسم القائدة' : 'اكتب اسم القائد'}
                    className="w-full px-3 py-2 rounded-xl surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] font-display font-bold text-sm focus:border-blue-400 outline-none"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-[rgb(var(--c-muted))]">
                    أسماء اللاعبين ({team1PlayerNames.length}):
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setBulkPasteTeam(bulkPasteTeam === 1 ? null : 1);
                        setBulkPasteText('');
                      }}
                      className="px-2 py-0.5 rounded-lg surface border border-[rgb(var(--c-border))] hover:border-blue-400 text-[11px] font-display font-bold text-[rgb(var(--c-muted))] hover:text-blue-400 cursor-pointer"
                    >
                      لصق قائمة
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeam1PlayerNames(prev => [...prev, ''])}
                      className="px-2 py-0.5 rounded-lg bg-blue-500/15 border border-blue-500/40 hover:bg-blue-500/25 text-[11px] font-display font-black text-blue-400 cursor-pointer"
                    >
                      + إضافة لاعب
                    </button>
                  </div>
                </div>

                {bulkPasteTeam === 1 && (
                  <div className="p-2.5 rounded-xl surface border border-blue-400/50 space-y-2">
                    <textarea
                      rows={2}
                      value={bulkPasteText}
                      onChange={e => setBulkPasteText(e.target.value)}
                      placeholder="الصق الأسماء هنا (كل اسم في سطر أو مفصولة بفاصلة)..."
                      className="w-full px-2.5 py-1.5 rounded-lg surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-xs outline-none focus:border-blue-400 resize-none"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setBulkPasteTeam(null)}
                        className="px-2.5 py-1 rounded-lg surface2 text-[11px] font-bold text-[rgb(var(--c-muted))] cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="button"
                        onClick={() => applyBulkPaste(1)}
                        className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-display font-black cursor-pointer"
                      >
                        تطبيق الأسماء
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                  {team1PlayerNames.map((nameVal, idx) => (
                    <div key={idx} className="flex items-center gap-1">
                      <input
                        type="text"
                        value={nameVal}
                        onChange={e => {
                          const val = e.target.value;
                          setTeam1PlayerNames(prev => prev.map((item, i) => (i === idx ? val : item)));
                        }}
                        placeholder={isGirls ? `اسم اللاعبة ${idx + 1}` : `اسم اللاعب ${idx + 1}`}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-xs sm:text-sm font-display font-bold focus:border-blue-400 outline-none"
                      />
                      {team1PlayerNames.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setTeam1PlayerNames(prev => prev.filter((_, i) => i !== idx))}
                          className="w-7 h-7 rounded-lg surface border border-[rgb(var(--c-border))] hover:border-rose-400 text-[rgb(var(--c-muted))] hover:text-rose-400 flex items-center justify-center shrink-0 cursor-pointer"
                          title="حذف اللاعب"
                        >
                          <Icon name="X" size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Team 2 */}
            <div className="p-4 rounded-2xl surface2 border-2 border-rose-500/40 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-display font-black text-sm text-rose-400 flex items-center gap-1.5">
                  <Icon name="Flame" size={16} /> الفريق الثاني (اليسار)
                </span>
                {/* Flexible Player Count Control */}
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-[rgb(var(--c-muted))]">عدد اللاعبين:</span>
                  <button
                    type="button"
                    onClick={() => setTeam2PlayerNames(prev => resizePlayerSlots(prev, prev.length - 1))}
                    disabled={team2PlayerNames.length <= 1}
                    className="w-7 h-7 rounded-lg surface border border-[rgb(var(--c-border))] hover:border-rose-400 font-display font-black text-sm flex items-center justify-center cursor-pointer disabled:opacity-40"
                    title="إنقاص لاعب"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={team2PlayerNames.length}
                    onChange={e => {
                      const val = parseInt(e.target.value, 10);
                      if (!Number.isNaN(val)) setTeam2PlayerNames(prev => resizePlayerSlots(prev, val));
                    }}
                    className="w-14 px-1.5 py-1 rounded-lg surface border border-rose-400/50 text-center font-display font-black text-sm text-[rgb(var(--c-text))] tabular-nums outline-none focus:border-rose-400"
                    aria-label="عدد لاعبي الفريق الثاني"
                  />
                  <button
                    type="button"
                    onClick={() => setTeam2PlayerNames(prev => resizePlayerSlots(prev, prev.length + 1))}
                    disabled={team2PlayerNames.length >= 60}
                    className="w-7 h-7 rounded-lg surface border border-[rgb(var(--c-border))] hover:border-rose-400 font-display font-black text-sm flex items-center justify-center cursor-pointer disabled:opacity-40"
                    title="إضافة لاعب"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-[rgb(var(--c-muted))] mb-1">اسم الفريق:</label>
                  <input
                    type="text"
                    value={team2Name}
                    onChange={e => setTeam2Name(e.target.value)}
                    placeholder="اكتب اسم الفريق الثاني"
                    className="w-full px-3 py-2 rounded-xl surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] font-display font-bold text-sm focus:border-rose-400 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-[rgb(var(--c-muted))] mb-1">
                    {isGirls ? 'القائدة:' : 'القائد:'}
                  </label>
                  <input
                    type="text"
                    value={captain2Name}
                    onChange={e => setCaptain2Name(e.target.value)}
                    placeholder={isGirls ? 'اكتب اسم القائدة' : 'اكتب اسم القائد'}
                    className="w-full px-3 py-2 rounded-xl surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] font-display font-bold text-sm focus:border-rose-400 outline-none"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-[rgb(var(--c-muted))]">
                    أسماء اللاعبين ({team2PlayerNames.length}):
                  </label>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setBulkPasteTeam(bulkPasteTeam === 2 ? null : 2);
                        setBulkPasteText('');
                      }}
                      className="px-2 py-0.5 rounded-lg surface border border-[rgb(var(--c-border))] hover:border-rose-400 text-[11px] font-display font-bold text-[rgb(var(--c-muted))] hover:text-rose-400 cursor-pointer"
                    >
                      لصق قائمة
                    </button>
                    <button
                      type="button"
                      onClick={() => setTeam2PlayerNames(prev => [...prev, ''])}
                      className="px-2 py-0.5 rounded-lg bg-rose-500/15 border border-rose-500/40 hover:bg-rose-500/25 text-[11px] font-display font-black text-rose-400 cursor-pointer"
                    >
                      + إضافة لاعب
                    </button>
                  </div>
                </div>

                {bulkPasteTeam === 2 && (
                  <div className="p-2.5 rounded-xl surface border border-rose-400/50 space-y-2">
                    <textarea
                      rows={2}
                      value={bulkPasteText}
                      onChange={e => setBulkPasteText(e.target.value)}
                      placeholder="الصق الأسماء هنا (كل اسم في سطر أو مفصولة بفاصلة)..."
                      className="w-full px-2.5 py-1.5 rounded-lg surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-xs outline-none focus:border-rose-400 resize-none"
                    />
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setBulkPasteTeam(null)}
                        className="px-2.5 py-1 rounded-lg surface2 text-[11px] font-bold text-[rgb(var(--c-muted))] cursor-pointer"
                      >
                        إلغاء
                      </button>
                      <button
                        type="button"
                        onClick={() => applyBulkPaste(2)}
                        className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-display font-black cursor-pointer"
                      >
                        تطبيق الأسماء
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                  {team2PlayerNames.map((nameVal, idx) => (
                    <div key={idx} className="flex items-center gap-1">
                      <input
                        type="text"
                        value={nameVal}
                        onChange={e => {
                          const val = e.target.value;
                          setTeam2PlayerNames(prev => prev.map((item, i) => (i === idx ? val : item)));
                        }}
                        placeholder={isGirls ? `اسم اللاعبة ${idx + 1}` : `اسم اللاعب ${idx + 1}`}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-xs sm:text-sm font-display font-bold focus:border-rose-400 outline-none"
                      />
                      {team2PlayerNames.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setTeam2PlayerNames(prev => prev.filter((_, i) => i !== idx))}
                          className="w-7 h-7 rounded-lg surface border border-[rgb(var(--c-border))] hover:border-rose-400 text-[rgb(var(--c-muted))] hover:text-rose-400 flex items-center justify-center shrink-0 cursor-pointer"
                          title="حذف اللاعب"
                        >
                          <Icon name="X" size={12} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {converting && !backgroundConverting && (
            <div className="p-3.5 rounded-2xl bg-amber-500/15 border-2 border-amber-500/40 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-display font-black text-amber-300">
                <div className="flex items-center gap-2">
                  <Icon name="Loader2" size={16} className="animate-spin text-amber-400" />
                  <span>جارٍ تحويل الأسئلة إلى أنماط الساحة دون تغيير صيغتها...</span>
                </div>
                <span className="tabular-nums">
                  {convertProgress ? `${convertProgress.done} / ${convertProgress.total}` : 'جاري البدء...'}
                </span>
              </div>
              {convertProgress && convertProgress.total > 0 && (
                <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                  <div
                    className="bg-amber-400 h-full transition-all duration-300"
                    style={{ width: `${Math.min(100, Math.round((convertProgress.done / convertProgress.total) * 100))}%` }}
                  />
                </div>
              )}
              <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                {partialConverted.length > 0 ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleStopAndStartWithConverted(convertingTitle || arenaQuizName || 'أسئلة ساحة الأبطال')}
                      className="flex-1 min-w-[190px] py-2 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all shadow"
                    >
                      <Icon name="Play" size={14} />
                      <span>توقف وابدأ بالمحوّل ({partialConverted.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleContinueInBackground(convertingTitle || arenaQuizName || 'أسئلة ساحة الأبطال')}
                      className="flex-1 min-w-[190px] py-2 px-3 rounded-xl surface2 border border-amber-400/60 hover:border-amber-400 text-[rgb(var(--c-text))] font-display font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                    >
                      <Icon name="Minimize2" size={14} />
                      <span>استكمال في الخلفية والبدء الآن ({partialConverted.length})</span>
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleStopAndStartWithConverted(convertingTitle || arenaQuizName || 'أسئلة ساحة الأبطال')}
                    className="py-1.5 px-3 rounded-xl surface2 border border-rose-400/50 hover:border-rose-400 text-rose-300 font-display font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                  >
                    <Icon name="Square" size={13} />
                    <span>إيقاف التحويل</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {converting && backgroundConverting && (
            <div className="p-3 rounded-2xl bg-sky-500/15 border border-sky-500/40 flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-display font-bold text-sky-300">
                <Icon name="Loader2" size={15} className="animate-spin text-sky-400 shrink-0" />
                <span>
                  يستكمل التحويل في الخلفية ({convertProgress ? `${convertProgress.done}/${convertProgress.total}` : '...'}) · المتاح حالياً: {interactiveQuestions.length} سؤال
                </span>
              </div>
              <button
                type="button"
                onClick={handleStopBackgroundConversion}
                className="px-3 py-1.5 rounded-xl bg-rose-500/20 border border-rose-400/50 hover:bg-rose-500/30 text-rose-200 font-display font-black text-xs cursor-pointer active:scale-95 transition-all"
              >
                إيقاف باقي التحويل
              </button>
            </div>
          )}

          <div className="pt-2 border-t border-[rgb(var(--c-border))] flex items-center gap-3 flex-wrap">
            <Btn
              size="lg"
              onClick={startCompetition}
              disabled={converting}
              className="flex-1 justify-center text-base sm:text-lg font-display font-black gap-2 py-3.5 bg-gradient-to-r from-rose-600 via-amber-500 to-blue-600 text-white border-b-4 border-black/30 shadow-lg"
            >
              <Icon name={converting ? 'Loader2' : 'Play'} size={22} className={converting ? 'animate-spin' : ''} />
              <span>
                {converting
                  ? convertProgress
                    ? `جارٍ تجهيز كامل الاختبار دون تغيير الأسئلة (${convertProgress.done} / ${convertProgress.total})...`
                    : 'جارٍ تجهيز كامل الاختبار لساحة الأبطال...'
                  : nonInteractiveCount > 0
                  ? `تحويل كل الاختبار (${uniqueRawPool.length} سؤال) ودخول الساحة`
                  : biasedMcqCount > 0
                  ? `موازنة أطوال الخيارات (${biasedMcqCount}) ودخول الساحة`
                  : interactiveQuestions.length > 0
                  ? `دخول ساحة الأبطال (${interactiveQuestions.length} سؤال جاهز)`
                  : 'استيراد أو تحويل الأسئلة للبدء'}
              </span>
            </Btn>
            {(nonInteractiveCount > 0 || biasedMcqCount > 0) && interactiveQuestions.length > 0 && !converting && (
              <button
                type="button"
                onClick={() => enterDraftWithQuestions(interactiveQuestions)}
                className="px-3.5 py-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] font-display font-bold text-xs cursor-pointer transition-all whitespace-nowrap"
                title="بدء اللعب مباشرة بالأسئلة التفاعلية الجاهزة فقط دون انتظار التحويل"
              >
                الجاهز فقط ({interactiveQuestions.length})
              </button>
            )}
          </div>
        </div>

        {/* Dedicated Import / Paste & Strict 4-Type AI Converter Modal */}
        {showImportModal && (
          <div
            className="fixed inset-0 z-50 bg-black/82 flex items-center justify-center p-2 sm:p-4"
            onClick={() => !(converting && !backgroundConverting) && setShowImportModal(false)}
          >
            <div
              className="w-full max-w-3xl max-h-[90svh] surface rounded-3xl border-2 border-[rgb(var(--c-border))] shadow-2xl flex flex-col overflow-hidden animate-pop"
              onClick={e => e.stopPropagation()}
            >
              <div className="shrink-0 p-4 border-b border-[rgb(var(--c-border))] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Icon name="Sparkles" size={20} className="text-amber-400" />
                  <h2 className="font-display font-black text-base sm:text-xl text-[rgb(var(--c-text))]">
                    استيراد ولصق وتحويل أسئلة ساحة الأبطال
                  </h2>
                </div>
                <button
                  type="button"
                  disabled={converting && !backgroundConverting}
                  onClick={() => setShowImportModal(false)}
                  className="w-8 h-8 rounded-xl surface2 border border-[rgb(var(--c-border))] flex items-center justify-center text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] disabled:opacity-40 cursor-pointer"
                >
                  <Icon name="X" size={16} />
                </button>
              </div>

              <div className="shrink-0 px-4 pt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setImportTab('quizzes');
                    setConvertError(null);
                  }}
                  className={`flex-1 py-2.5 rounded-2xl font-display font-black text-xs sm:text-sm border-2 transition-all cursor-pointer ${
                    importTab === 'quizzes'
                      ? 'bg-[rgb(var(--color-primary))] text-white border-[rgb(var(--color-primary))] shadow-sm'
                      : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                  }`}
                >
                  📚 استيراد من الاختبارات المحفوظة
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportTab('paste');
                    setConvertError(null);
                  }}
                  className={`flex-1 py-2.5 rounded-2xl font-display font-black text-xs sm:text-sm border-2 transition-all cursor-pointer ${
                    importTab === 'paste'
                      ? 'bg-[rgb(var(--color-primary))] text-white border-[rgb(var(--color-primary))] shadow-sm'
                      : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                  }`}
                >
                  📋 لصق أسئلة جديدة وتحويلها
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
                <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-display font-bold text-emerald-300 text-right">
                  تقتصر ساحة الأبطال حصرياً على 4 أنماط يحلها كل لاعب بمفرده فوراً: صواب وخطأ · اختر الإجابة الصحيحة · وصّل · اختر أكثر من إجابة.
                </div>

                {convertError && (
                  <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/40 text-xs sm:text-sm font-display font-bold text-rose-300 text-right">
                    {convertError}
                  </div>
                )}

                {converting && (
                  <div className="p-4 rounded-2xl bg-amber-500/15 border-2 border-amber-500/40 space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-display font-black text-amber-300">
                      <div className="flex items-center gap-2">
                        <Icon name="Loader2" size={16} className="animate-spin text-amber-400" />
                        <span>
                          {backgroundConverting
                            ? 'يستكمل التحويل في الخلفية...'
                            : 'جارٍ تحويل الأسئلة بالذكاء الاصطناعي للساحة...'}
                        </span>
                      </div>
                      <span className="tabular-nums">
                        {convertProgress ? `${convertProgress.done} / ${convertProgress.total}` : 'جاري البدء...'}
                      </span>
                    </div>
                    {convertProgress && convertProgress.total > 0 && (
                      <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                        <div
                          className="bg-amber-400 h-full transition-all duration-300"
                          style={{ width: `${Math.min(100, Math.round((convertProgress.done / convertProgress.total) * 100))}%` }}
                        />
                      </div>
                    )}
                    <div className="flex items-center gap-2 pt-1 flex-wrap">
                      {!backgroundConverting && partialConverted.length > 0 && (
                        <>
                          <button
                            type="button"
                            onClick={() => handleStopAndStartWithConverted(convertingTitle || arenaQuizName || 'أسئلة ساحة الأبطال')}
                            className="flex-1 min-w-[180px] py-2 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all shadow"
                          >
                            <Icon name="Play" size={14} />
                            <span>توقف وابدأ بالمحوّل ({partialConverted.length})</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleContinueInBackground(convertingTitle || arenaQuizName || 'أسئلة ساحة الأبطال')}
                            className="flex-1 min-w-[180px] py-2 px-3 rounded-xl surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-[rgb(var(--c-text))] font-display font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                          >
                            <Icon name="Minimize2" size={14} />
                            <span>استكمال في الخلفية ({partialConverted.length})</span>
                          </button>
                        </>
                      )}
                      {!backgroundConverting && partialConverted.length === 0 && (
                        <button
                          type="button"
                          onClick={() => handleStopAndStartWithConverted(convertingTitle || arenaQuizName || 'أسئلة ساحة الأبطال')}
                          className="py-1.5 px-3 rounded-xl surface2 border border-rose-400/50 hover:border-rose-400 text-rose-300 font-display font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                        >
                          <Icon name="Square" size={13} />
                          <span>إيقاف التحويل</span>
                        </button>
                      )}
                      {backgroundConverting && (
                        <button
                          type="button"
                          onClick={handleStopBackgroundConversion}
                          className="py-1.5 px-3 rounded-xl bg-rose-500/20 border border-rose-400/50 hover:bg-rose-500/30 text-rose-200 font-display font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 transition-all"
                        >
                          <Icon name="Square" size={13} />
                          <span>إيقاف باقي التحويل</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {importTab === 'quizzes' ? (
                  loadingQuizzes ? (
                    <div className="py-10 text-center text-sm font-display text-[rgb(var(--c-muted))] flex items-center justify-center gap-2">
                      <Icon name="Loader2" size={18} className="animate-spin" />
                      <span>جارٍ تحميل الاختبارات المحفوظة...</span>
                    </div>
                  ) : savedQuizzes.length === 0 ? (
                    <div className="py-10 text-center space-y-2">
                      <div className="text-sm font-display font-bold text-[rgb(var(--c-muted))]">
                        لا توجد اختبارات محفوظة حالياً
                      </div>
                      <Btn size="sm" onClick={() => setImportTab('paste')}>
                        الصق أسئلتك مباشرة هنا
                      </Btn>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {savedQuizzes.map((qz: any) => {
                        const total = Array.isArray(qz.questions) ? qz.questions.length : 0;
                        const readyCount = Array.isArray(qz.questions)
                          ? qz.questions.filter(isArenaSelfGradable).length
                          : 0;
                        return (
                          <div
                            key={qz.id || qz.name}
                            className="p-3.5 rounded-2xl surface2 border border-[rgb(var(--c-border))] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3"
                          >
                            <div className="text-right min-w-0">
                              <div className="font-display font-black text-sm sm:text-base text-[rgb(var(--c-text))] truncate">
                                {qz.name || 'اختبار بدون عنوان'}
                              </div>
                              <div className="text-xs font-display text-[rgb(var(--c-muted))] tabular-nums">
                                الإجمالي: {total} سؤال · جاهز بالأنماط الأربعة: <span className="text-emerald-400 font-black">{readyCount}</span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                              <button
                                type="button"
                                disabled={converting || total === 0}
                                onClick={() => handleConvertQuizForArena(qz.name || 'اختبار محوّل', qz.questions || [])}
                                className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 font-display font-black text-xs flex items-center gap-1 cursor-pointer active:scale-95 transition-all"
                              >
                                <Icon name={converting ? 'Loader2' : 'Sparkles'} size={13} className={converting ? 'animate-spin' : ''} />
                                <span>
                                  {converting
                                    ? convertProgress
                                      ? `جارٍ التحويل (${convertProgress.done}/${convertProgress.total})...`
                                      : 'جارٍ التحويل...'
                                    : `تحويل كل الاختبار (${total}) ✨`}
                                </span>
                              </button>
                              {readyCount > 0 && readyCount < total && (
                                <button
                                  type="button"
                                  disabled={converting}
                                  onClick={() => handleFilterExistingQuiz(qz)}
                                  className="px-2.5 py-1.5 rounded-xl surface border border-[rgb(var(--c-border))] hover:border-emerald-400 disabled:opacity-40 text-[rgb(var(--c-muted))] hover:text-emerald-400 font-display font-bold text-[11px] cursor-pointer active:scale-95 transition-all"
                                >
                                  الجاهز فقط ({readyCount})
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )
                ) : (
                  <div className="space-y-3 text-right">
                    <div>
                      <label className="block text-xs font-bold text-[rgb(var(--c-muted))] mb-1">
                        عنوان مجموعة الأسئلة (اختياري):
                      </label>
                      <input
                        type="text"
                        value={pastedQuizTitle}
                        onChange={e => setPastedQuizTitle(e.target.value)}
                        placeholder="مثال: مراجعة الوحدة الثانية · ساحة الأبطال"
                        className="w-full px-3.5 py-2.5 rounded-xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] font-display font-bold text-base sm:text-sm outline-none focus:border-sky-400"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-[rgb(var(--c-muted))] mb-1">
                        الصق الأسئلة أو فقرة الدرس هنا ليتم تحويلها تلقائياً إلى (صواب وخطأ، اختر، وصّل، اختر أكثر من إجابة):
                      </label>
                      <textarea
                        rows={6}
                        value={pastedRawText}
                        onChange={e => setPastedRawText(e.target.value)}
                        placeholder="الصق أي أسئلة مقالية أو اختبارات أو ملخص درس هنا..."
                        className="w-full px-3.5 py-2.5 rounded-xl surface2 border border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] text-base sm:text-sm outline-none focus:border-sky-400 resize-y"
                      />
                    </div>
                    <label className="flex items-center gap-2 text-xs font-display font-bold text-[rgb(var(--c-muted))] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveConvertedToLibrary}
                        onChange={e => setSaveConvertedToLibrary(e.target.checked)}
                        className="w-4 h-4 accent-amber-400"
                      />
                      <span>حفظ النسخة التفاعلية في مكتبة الاختبارات أيضاً</span>
                    </label>
                    <Btn
                      size="lg"
                      variant="accent"
                      disabled={converting || pastedRawText.trim().length < 10}
                      onClick={handleConvertPastedText}
                      className="w-full justify-center"
                    >
                      <Icon name={converting ? 'Loader2' : 'Sparkles'} size={18} className={converting ? 'animate-spin' : ''} />
                      <span>
                        {converting
                          ? 'جارٍ التحويل الذكي إلى الأنماط التفاعلية الأربعة...'
                          : 'تحويل تلقائي وتحميلها في ساحة الأبطال ✨'}
                      </span>
                    </Btn>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============ 2. CAPTAIN DRAFT STAGE (اختيار البطل والمكافئ له) ============
  if (stage === 'draft') {
    const pickedH1 = team1Roster.find(h => h.id === selectedHero1Id);
    const pickedH2 = team2Roster.find(h => h.id === selectedHero2Id);
    const bothReady = Boolean(pickedH1 && pickedH2);

    return (
      <div className="min-h-full p-3 sm:p-5 flex flex-col max-w-6xl mx-auto w-full gap-4 isolate">
        {converting && backgroundConverting && (
          <div className="px-4 py-2.5 rounded-2xl bg-sky-500/15 border border-sky-500/40 flex items-center justify-between gap-3 flex-wrap shadow-sm">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-display font-bold text-sky-300">
              <Icon name="Loader2" size={16} className="animate-spin text-sky-400 shrink-0" />
              <span>
                يستكمل تحويل باقي الأسئلة في الخلفية ({convertProgress ? `${convertProgress.done}/${convertProgress.total}` : '...'}) · جاهز حالياً: <span className="tabular-nums font-black text-emerald-400">{interactiveQuestions.length}</span> سؤال
              </span>
            </div>
            <button
              type="button"
              onClick={handleStopBackgroundConversion}
              className="px-3 py-1.5 rounded-xl bg-rose-500/20 border border-rose-400/50 hover:bg-rose-500/30 text-rose-200 font-display font-black text-xs flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
            >
              <Icon name="Square" size={12} />
              <span>إيقاف باقي التحويل</span>
            </button>
          </div>
        )}
        {/* Top Scoreboard Bar (Tap team card for manual score or expulsion penalty) */}
        <div className="surface rounded-3xl border-2 border-[rgb(var(--c-border))] p-3.5 sm:p-4 flex items-center justify-between gap-3 flex-wrap shadow-sm">
          <TeamPenaltyPopover
            teamName={cleanTeam1Name}
            currentScore={team1Points}
            onSetPenalty={() => {}}
            onAdjustScore={delta => {
              setTeam1Points(p => {
                const next = Math.max(0, p + delta);
                persistArenaSession({ t1Points: next });
                return next;
              });
            }}
            onExpel={() => handleExpelTeam(1)}
          >
            <div
              className={`px-4 py-2 rounded-2xl flex items-center gap-3 cursor-pointer border-2 transition-colors duration-100 ${
                draftTurn === 1 && !bothReady
                  ? 'border-blue-500 bg-blue-500/15'
                  : 'surface2 border-[rgb(var(--c-border))]'
              }`}
              title="اضغط لعقوبة إزالة الفريق أو تعديل النقاط"
            >
              <div className="text-right">
                <div className="font-display font-black text-base sm:text-lg text-[rgb(var(--c-text))]">
                  {cleanTeam1Name}
                </div>
                <div className="text-[11px] font-bold text-[rgb(var(--c-muted))] tabular-nums">
                  {captain1Name.trim() ? `${captain1Name.trim()} · ` : ''}
                  {roundHistory.length > 0 ? `${team1RoundsWon} فوز` : 'إجمالي النقاط'}
                </div>
              </div>
              <div className="text-center">
                <div className="font-display font-black text-2xl sm:text-3xl tabular-nums text-blue-400 leading-none">
                  {team1Points}
                </div>
                <div className="text-[10px] font-bold text-[rgb(var(--c-muted))]">نقطة</div>
              </div>
            </div>
          </TeamPenaltyPopover>

          <div className="text-center mx-auto">
            <div className="font-display font-black text-lg sm:text-2xl text-[rgb(var(--c-text))]">
              الجولة {roundNumber} · نداء الأبطال
            </div>
            <div className="text-xs font-bold text-[rgb(var(--c-muted))]">
              {!pickedH1
                ? `دور ${cleanCaptain1Name} لاختيار بطل من فريقه`
                : !pickedH2
                ? `دور ${cleanCaptain2Name} لاختيار المكافئ له`
                : 'اكتمل الثنائي — جاهزون للمواجهة!'}
            </div>
            <div className="flex items-center justify-center gap-3 mt-1 text-[11px] font-display font-black flex-wrap">
              <span className="inline-flex items-center gap-1 tf-true-label">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                لم يشارك بعد
              </span>
              <span className="inline-flex items-center gap-1 tf-false-label">
                <span className="w-2.5 h-2.5 rounded-full bg-red-500 inline-block" />
                شارك سابقاً
              </span>
              {interactiveQuestions.length > 0 && (
                <span className="inline-flex items-center gap-1.5 text-[rgb(var(--c-muted))] tabular-nums">
                  <span>
                    ·{' '}
                    {remainingFreshCount > 0
                      ? `متبقي ${remainingFreshCount}/${interactiveQuestions.length} سؤال جديد`
                      : `تم تدوير كافة الأسئلة (${interactiveQuestions.length}) وتبدأ دورة جديدة`}
                  </span>
                  {remainingFreshCount < interactiveQuestions.length && (
                    <button
                      type="button"
                      onClick={() => {
                        clearSavedArenaRotation(buildArenaRotationKey(arenaQuizName, interactiveQuestions));
                        setQuestionUsage({});
                        setDrawSeq(0);
                        persistArenaSession({ nextUsage: {}, nextSeq: 0 });
                        playSfx('click');
                      }}
                      className="px-1.5 py-0.5 rounded-md surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-[10px] font-display font-bold text-[rgb(var(--c-muted))] hover:text-amber-400 cursor-pointer transition-colors"
                      title="إعادة تصفير سجل تدوير الأسئلة لهذا الاختبار"
                    >
                      تصفير الدورة
                    </button>
                  )}
                </span>
              )}
            </div>
          </div>

          <TeamPenaltyPopover
            teamName={cleanTeam2Name}
            currentScore={team2Points}
            onSetPenalty={() => {}}
            onAdjustScore={delta => {
              setTeam2Points(p => {
                const next = Math.max(0, p + delta);
                persistArenaSession({ t2Points: next });
                return next;
              });
            }}
            onExpel={() => handleExpelTeam(2)}
          >
            <div
              className={`px-4 py-2 rounded-2xl flex items-center gap-3 cursor-pointer border-2 transition-colors duration-100 ${
                draftTurn === 2 && !bothReady
                  ? 'border-rose-500 bg-rose-500/15'
                  : 'surface2 border-[rgb(var(--c-border))]'
              }`}
              title="اضغط لعقوبة إزالة الفريق أو تعديل النقاط"
            >
              <div className="text-center">
                <div className="font-display font-black text-2xl sm:text-3xl tabular-nums text-rose-400 leading-none">
                  {team2Points}
                </div>
                <div className="text-[10px] font-bold text-[rgb(var(--c-muted))]">نقطة</div>
              </div>
              <div className="text-left">
                <div className="font-display font-black text-base sm:text-lg text-[rgb(var(--c-text))]">
                  {cleanTeam2Name}
                </div>
                <div className="text-[11px] font-bold text-[rgb(var(--c-muted))] tabular-nums">
                  {captain2Name.trim() ? `${captain2Name.trim()} · ` : ''}
                  {roundHistory.length > 0 ? `${team2RoundsWon} فوز` : 'إجمالي النقاط'}
                </div>
              </div>
            </div>
          </TeamPenaltyPopover>
        </div>

        {/* Dual Captain Selection Rosters (Right = Team 1 | Left = Team 2) — Paint-isolated & transform-free to prevent Smartboard horizontal stripe glitches */}
        <div className="grid grid-cols-2 gap-2 sm:gap-4 flex-1 items-start isolate">
          {/* Team 1 Heroes */}
          <div
            className={`surface rounded-3xl border-2 p-4 space-y-3 transition-colors duration-100 isolate ${
              draftTurn === 1 && !bothReady ? 'border-blue-500' : 'border-[rgb(var(--c-border))]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="font-display font-black text-base text-blue-400 flex items-center gap-2">
                <Icon name="Crown" size={18} />
                <span>أبطال {cleanTeam1Name} ({team1Roster.length})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAddingDraftSide(addingDraftSide === 1 ? null : 1);
                    setNewDraftHeroName('');
                  }}
                  className="px-2.5 py-1.5 rounded-xl surface2 border border-[rgb(var(--c-border))] hover:border-blue-400 text-xs font-display font-bold flex items-center gap-1 cursor-pointer transition-colors duration-100"
                  title="إضافة لاعب جديد للفريق الأول"
                >
                  <Icon name="UserPlus" size={13} />
                  <span className="hidden sm:inline">إضافة</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRandomDraftPick(1)}
                  className="px-3 py-1.5 rounded-xl surface2 border border-[rgb(var(--c-border))] hover:border-blue-400 text-xs font-display font-bold flex items-center gap-1 cursor-pointer transition-colors duration-100"
                >
                  <Icon name="Shuffle" size={13} />
                  <span>اختيار عشوائي</span>
                </button>
              </div>
            </div>

            {addingDraftSide === 1 && (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newDraftHeroName}
                  onChange={e => setNewDraftHeroName(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleAddDraftHero(1)}
                  placeholder="اكتب اسم اللاعب الجديد..."
                  autoFocus
                  className="flex-1 px-3 py-1.5 rounded-xl surface2 border border-blue-400/60 text-xs sm:text-sm font-display font-bold text-[rgb(var(--c-text))] outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleAddDraftHero(1)}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 text-white text-xs font-display font-black cursor-pointer"
                >
                  إضافة
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {team1Roster.map(hero => {
                const isSelected = hero.id === selectedHero1Id;
                const hasPlayed = hero.playedRounds > 0;
                return (
                  <button
                    key={hero.id}
                    type="button"
                    onClick={() => handlePickHero(1, hero.id)}
                    className={`relative p-3 rounded-2xl text-center transition-colors duration-100 cursor-pointer flex flex-col items-center gap-1 overflow-hidden ${
                      isSelected
                        ? hasPlayed
                          ? 'bg-red-500/20 border-[3px] border-blue-600'
                          : 'bg-emerald-500/20 border-[3px] border-blue-600'
                        : hasPlayed
                        ? 'bg-red-500/10 border-2 border-red-500/55 hover:border-red-400'
                        : 'bg-emerald-500/10 border-2 border-emerald-500/55 hover:border-emerald-400'
                    }`}
                  >
                    {isSelected && (
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-blue-600 text-white text-[9px] font-display font-black leading-none">
                        مُختار
                      </span>
                    )}
                    <Icon
                      name={isSelected ? 'UserCheck' : 'User'}
                      size={20}
                      className={hasPlayed ? 'tf-false-label' : 'tf-true-label'}
                    />
                    <span
                      className={`font-display font-black text-sm truncate w-full ${
                        hasPlayed ? 'tf-false-label' : 'tf-true-label'
                      }`}
                    >
                      {hero.name}
                    </span>
                    <span
                      className={`text-[10px] font-display font-bold tabular-nums ${
                        hasPlayed ? 'tf-false-label opacity-90' : 'tf-true-label opacity-90'
                      }`}
                    >
                      {hasPlayed
                        ? `${hero.totalCorrect} ${hero.totalCorrect === 1 ? 'نقطة' : 'نقاط'} · ${hero.playedRounds} ج`
                        : 'لم يشارك بعد'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Team 2 Heroes */}
          <div
            className={`surface rounded-3xl border-2 p-4 space-y-3 transition-colors duration-100 isolate ${
              draftTurn === 2 && !bothReady ? 'border-rose-500' : 'border-[rgb(var(--c-border))]'
            }`}
          >
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="font-display font-black text-base text-rose-400 flex items-center gap-2">
                <Icon name="Crown" size={18} />
                <span>أبطال {cleanTeam2Name} ({team2Roster.length})</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAddingDraftSide(addingDraftSide === 2 ? null : 2);
                    setNewDraftHeroName('');
                  }}
                  className="px-2.5 py-1.5 rounded-xl surface2 border border-[rgb(var(--c-border))] hover:border-rose-400 text-xs font-display font-bold flex items-center gap-1 cursor-pointer transition-colors duration-100"
                  title="إضافة لاعب جديد للفريق الثاني"
                >
                  <Icon name="UserPlus" size={13} />
                  <span className="hidden sm:inline">إضافة</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleRandomDraftPick(2)}
                  className="px-3 py-1.5 rounded-xl surface2 border border-[rgb(var(--c-border))] hover:border-rose-400 text-xs font-display font-bold flex items-center gap-1 cursor-pointer transition-colors duration-100"
                >
                  <Icon name="Shuffle" size={13} />
                  <span>اختيار عشوائي</span>
                </button>
              </div>
            </div>

            {addingDraftSide === 2 && (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newDraftHeroName}
                  onChange={e => setNewDraftHeroName(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleAddDraftHero(2)}
                  placeholder="اكتب اسم اللاعب الجديد..."
                  autoFocus
                  className="flex-1 px-3 py-1.5 rounded-xl surface2 border border-rose-400/60 text-xs sm:text-sm font-display font-bold text-[rgb(var(--c-text))] outline-none"
                />
                <button
                  type="button"
                  onClick={() => handleAddDraftHero(2)}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-display font-black cursor-pointer"
                >
                  إضافة
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {team2Roster.map(hero => {
                const isSelected = hero.id === selectedHero2Id;
                const hasPlayed = hero.playedRounds > 0;
                return (
                  <button
                    key={hero.id}
                    type="button"
                    onClick={() => handlePickHero(2, hero.id)}
                    className={`relative p-3 rounded-2xl text-center transition-colors duration-100 cursor-pointer flex flex-col items-center gap-1 overflow-hidden ${
                      isSelected
                        ? hasPlayed
                          ? 'bg-red-500/20 border-[3px] border-rose-600'
                          : 'bg-emerald-500/20 border-[3px] border-rose-600'
                        : hasPlayed
                        ? 'bg-red-500/10 border-2 border-red-500/55 hover:border-red-400'
                        : 'bg-emerald-500/10 border-2 border-emerald-500/55 hover:border-emerald-400'
                    }`}
                  >
                    {isSelected && (
                      <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9px] font-display font-black leading-none">
                        مُختار
                      </span>
                    )}
                    <Icon
                      name={isSelected ? 'UserCheck' : 'User'}
                      size={20}
                      className={hasPlayed ? 'tf-false-label' : 'tf-true-label'}
                    />
                    <span
                      className={`font-display font-black text-sm truncate w-full ${
                        hasPlayed ? 'tf-false-label' : 'tf-true-label'
                      }`}
                    >
                      {hero.name}
                    </span>
                    <span
                      className={`text-[10px] font-display font-bold tabular-nums ${
                        hasPlayed ? 'tf-false-label opacity-90' : 'tf-true-label opacity-90'
                      }`}
                    >
                      {hasPlayed
                        ? `${hero.totalCorrect} ${hero.totalCorrect === 1 ? 'نقطة' : 'نقاط'} · ${hero.playedRounds} ج`
                        : 'لم يشارك بعد'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Bottom Face-off Action Bar */}
        <div className="surface rounded-3xl border-2 border-[rgb(var(--c-border))] p-4 flex flex-col sm:flex-row items-center justify-between gap-3 shadow-sm">
          <div className="flex items-center gap-3 flex-wrap justify-center">
            <span
              className={`font-display font-black text-base ${
                pickedH1 ? (pickedH1.playedRounds > 0 ? 'tf-false-label' : 'tf-true-label') : 'text-blue-400'
              }`}
            >
              {pickedH1 ? pickedH1.name : '؟ بطل الفريق الأول'}
            </span>
            <span className="px-2.5 py-0.5 rounded-lg surface2 border border-[rgb(var(--c-border))] font-display font-black text-xs text-amber-400">
              ضد
            </span>
            <span
              className={`font-display font-black text-base ${
                pickedH2 ? (pickedH2.playedRounds > 0 ? 'tf-false-label' : 'tf-true-label') : 'text-rose-400'
              }`}
            >
              {pickedH2 ? pickedH2.name : '؟ المكافئ من الفريق الثاني'}
            </span>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap justify-center">
            {roundHistory.length > 0 && (
              <Btn variant="outline" size="md" onClick={finishCompetition}>
                <Icon name="Flag" size={16} />
                <span>إنهاء وإعلان التتويج</span>
              </Btn>
            )}
            <Btn
              variant="accent"
              size="lg"
              disabled={!bothReady}
              onClick={launchRoundDuel}
              className="px-7"
            >
              <Icon name="Swords" size={20} />
              <span>ابدأ المواجهة ({questionsPerRound} أسئلة)</span>
            </Btn>
          </div>
        </div>
      </div>
    );
  }

  // ============ 3. SPLIT-SCREEN DUEL ARENA ============
  if (stage === 'arena') {
    const hero1Name = team1Roster.find(h => h.id === selectedHero1Id)?.name || 'بطل 1';
    const hero2Name = team2Roster.find(h => h.id === selectedHero2Id)?.name || 'بطل 2';

    return (
      <div className="h-full flex flex-col p-1 sm:p-1.5 gap-1 overflow-hidden max-w-[1680px] mx-auto w-full">
        <GameplayHeaderPortal>
          <div className="header-scroll w-full flex items-center justify-center flex-nowrap gap-2 overflow-x-auto">
            <TeamPenaltyPopover
              teamName={cleanTeam1Name}
              currentScore={team1Points}
              onSetPenalty={() => {}}
              onAdjustScore={delta => {
                setTeam1Points(p => {
                  const next = Math.max(0, p + delta);
                  persistArenaSession({ t1Points: next });
                  return next;
                });
              }}
              onExpel={() => handleExpelTeam(1)}
            >
              <div className="flex items-center gap-1 font-display font-black text-[11px] sm:text-xs min-w-0 cursor-pointer hover:opacity-85 shrink-0">
                <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />
                <span className="text-[rgb(var(--c-text))] truncate max-w-[90px]">{cleanTeam1Name}</span>
                <span className="text-blue-400 text-xs sm:text-sm tabular-nums">{team1Points}</span>
              </div>
            </TeamPenaltyPopover>

            <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-display font-black text-[rgb(var(--c-muted))] shrink-0">
              <span>الجولة {roundNumber}</span>
              <button
                type="button"
                onClick={() => setStage('draft')}
                className="px-2 py-0.5 min-h-[24px] rounded-md surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-[10px] font-bold text-[rgb(var(--c-text))] cursor-pointer whitespace-nowrap"
                title="العودة لاختيار الأبطال"
              >
                تغيير الثنائي
              </button>
            </div>

            <TeamPenaltyPopover
              teamName={cleanTeam2Name}
              currentScore={team2Points}
              onSetPenalty={() => {}}
              onAdjustScore={delta => {
                setTeam2Points(p => {
                  const next = Math.max(0, p + delta);
                  persistArenaSession({ t2Points: next });
                  return next;
                });
              }}
              onExpel={() => handleExpelTeam(2)}
            >
              <div className="flex items-center gap-1 font-display font-black text-[11px] sm:text-xs min-w-0 cursor-pointer hover:opacity-85 shrink-0">
                <span className="text-rose-400 text-xs sm:text-sm tabular-nums">{team2Points}</span>
                <span className="text-[rgb(var(--c-text))] truncate max-w-[90px]">{cleanTeam2Name}</span>
                <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
              </div>
            </TeamPenaltyPopover>
          </div>
        </GameplayHeaderPortal>

        {/* ALWAYS Side-by-Side Split Dual Board: Side 1 (Right Half) | Side 2 (Left Half) */}
        <div className="flex-1 min-h-0 grid grid-cols-2 gap-1.5 sm:gap-2 relative">
          {/* Center Split Divider Emblem */}
          <div className="hidden sm:flex pointer-events-none absolute inset-y-0 left-1/2 -translate-x-1/2 z-10 flex-col items-center justify-center">
            <div className="w-7 h-7 rounded-full surface border-2 border-amber-400/70 shadow-md flex items-center justify-center text-amber-400">
              <Icon name="Swords" size={13} />
            </div>
          </div>

          <ArenaFighterPanel
            key={`side1-r${roundNumber}-${selectedHero1Id}`}
            side={1}
            heroName={hero1Name}
            accentColor={TEAM1_COLOR}
            questions={side1Questions}
            totalQuestions={questionsPerRound}
            onComplete={res => setSide1Result(res)}
            onSwapCurrentQuestion={idx => handleSwapSideQuestion(1, idx)}
            playSfx={playSfx}
            timeLimitSeconds={roundTimeLimitEnabled ? (questionsPerRound === 3 ? 180 : questionsPerRound === 5 ? 300 : 480) : undefined}
          />
          <ArenaFighterPanel
            key={`side2-r${roundNumber}-${selectedHero2Id}`}
            side={2}
            heroName={hero2Name}
            accentColor={TEAM2_COLOR}
            questions={side2Questions}
            totalQuestions={questionsPerRound}
            onComplete={res => setSide2Result(res)}
            onSwapCurrentQuestion={idx => handleSwapSideQuestion(2, idx)}
            playSfx={playSfx}
            timeLimitSeconds={roundTimeLimitEnabled ? (questionsPerRound === 3 ? 180 : questionsPerRound === 5 ? 300 : 480) : undefined}
          />
        </div>
      </div>
    );
  }

  // ============ 4. GOLDEN TIE-BREAKER STAGE (Answer Hidden Until Teacher Reveals) ============
  if (stage === 'golden' && goldenQuestion && side1Result && side2Result) {
    const hero1Name = team1Roster.find(h => h.id === selectedHero1Id)?.name || 'بطل 1';
    const hero2Name = team2Roster.find(h => h.id === selectedHero2Id)?.name || 'بطل 2';
    const goldenChoices: string[] = Array.isArray(goldenQuestion.choices) ? goldenQuestion.choices : [];
    const goldenPairs: Array<{ left: string; right: string }> = Array.isArray(goldenQuestion.pairs)
      ? goldenQuestion.pairs.filter((p: any) => p && p.left && p.right)
      : [];
    const goldenCorrectIdx = resolveCorrectIndex(goldenQuestion);
    const goldenCorrectSet = new Set(resolveCorrectSet(goldenQuestion));
    const goldenAnswerText =
      goldenPairs.length > 0
        ? goldenPairs.map(p => `${p.right} ← ${p.left}`).join(' · ')
        : String(goldenQuestion.answer || (goldenCorrectIdx >= 0 ? goldenChoices[goldenCorrectIdx] : '—'));

    const goldenHeaderContent = (
      <div className="flex items-center justify-center gap-1.5 min-w-0 flex-wrap text-center">
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400 text-amber-300 font-display font-black text-[10px] sm:text-[11px] shrink-0">
          <Icon name="Zap" size={11} />
          <span>سؤال الحسم الذهبي (+1) · تعادل ({side1Result.score} - {side2Result.score})</span>
        </span>
        <span className="font-display font-black text-[11px] sm:text-xs text-[rgb(var(--c-text))] truncate">
          {hero1Name} ⚔️ {hero2Name}
        </span>
      </div>
    );

    return (
      <div className="h-full p-2 sm:p-3 flex flex-col items-center justify-center max-w-4xl mx-auto w-full gap-2 overflow-y-auto">
        <GameplayHeaderPortal fallback={<div className="text-center space-y-1 shrink-0">{goldenHeaderContent}</div>}>
          {goldenHeaderContent}
        </GameplayHeaderPortal>

        <div className="w-full surface rounded-2xl sm:rounded-3xl border-2 border-amber-400/60 p-3.5 sm:p-5 shadow-xl space-y-2.5 text-center my-auto">
          {/* 30-Second Golden Question Countdown Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div
                className={`inline-flex items-center gap-2 px-3 py-1 rounded-2xl border-2 font-display font-black text-sm sm:text-lg tabular-nums transition-colors ${
                  goldenTimeLeft === 0
                    ? 'bg-red-600 text-white border-red-400 animate-pulse'
                    : goldenTimeLeft <= 5
                    ? 'bg-red-600/20 text-red-400 border-red-500 animate-pulse'
                    : goldenTimeLeft <= 10
                    ? 'bg-amber-500/20 text-amber-400 border-amber-400'
                    : 'surface2 text-emerald-400 border-emerald-500/50'
                }`}
              >
                <Icon name="Timer" size={18} />
                <span>
                  {goldenTimeLeft === 0
                    ? 'انتهى الوقت!'
                    : `${goldenTimeLeft} ثانية`}
                </span>
              </div>

              <div className="flex items-center gap-2">
                {!goldenAnswerRevealed && goldenTimeLeft > 0 && (
                  <button
                    type="button"
                    onClick={() => setGoldenTimerRunning(r => !r)}
                    className={`px-3 py-1 rounded-xl font-display font-bold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer border transition-colors ${
                      goldenTimerRunning
                        ? 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-text))] hover:border-amber-400'
                        : 'bg-emerald-600 border-emerald-400 text-white hover:bg-emerald-500'
                    }`}
                  >
                    <Icon name={goldenTimerRunning ? 'Pause' : 'Play'} size={14} />
                    <span>{goldenTimerRunning ? 'إيقاف مؤقت' : 'استئناف'}</span>
                  </button>
                )}
                {!goldenAnswerRevealed && (
                  <button
                    type="button"
                    onClick={() => {
                      playSfx('click');
                      setGoldenTimeLeft(GOLDEN_TIMER_SECONDS);
                      setGoldenTimerRunning(true);
                    }}
                    className="px-3 py-1 rounded-xl surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] font-display font-bold text-xs sm:text-sm flex items-center gap-1 cursor-pointer transition-colors"
                    title="إعادة ضبط المؤقت إلى 30 ثانية"
                  >
                    <Icon name="RotateCcw" size={14} />
                    <span>إعادة 30ث</span>
                  </button>
                )}
              </div>
            </div>

            <div className="w-full h-2 rounded-full bg-black/25 overflow-hidden border border-[rgb(var(--c-border))]">
              <div
                className={`h-full rounded-full transition-[width,background-color] duration-700 ease-linear ${
                  goldenTimeLeft <= 5
                    ? 'bg-red-500'
                    : goldenTimeLeft <= 10
                    ? 'bg-amber-400'
                    : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.max(0, Math.min(100, (goldenTimeLeft / GOLDEN_TIMER_SECONDS) * 100))}%` }}
              />
            </div>
          </div>

          <h3 dir="auto" className="font-display font-black text-lg sm:text-xl text-[rgb(var(--c-text))] leading-snug">
            <FormattedText text={goldenQuestion.question || ''} isQuestionTitle />
          </h3>

          {/* Show choices without revealing the correct option until teacher clicks reveal */}
          {goldenChoices.length >= 2 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-right">
              {goldenChoices.map((ch, idx) => {
                const isRight =
                  goldenAnswerRevealed &&
                  (idx === goldenCorrectIdx || goldenCorrectSet.has(idx));
                return (
                  <div
                    key={idx}
                    className={`px-3 py-1.5 sm:px-3.5 sm:py-2 rounded-xl border-2 font-display font-bold text-xs sm:text-sm flex items-center gap-2 transition-all ${
                      isRight
                        ? 'bg-emerald-500/20 border-emerald-500 tf-true-label shadow-md scale-[1.01]'
                        : 'surface2 border-[rgb(var(--c-border))] text-[rgb(var(--c-text))]'
                    }`}
                  >
                    <span className="w-6 h-6 rounded-lg surface border border-[rgb(var(--c-border))] flex items-center justify-center font-black text-xs shrink-0">
                      {CHOICE_LETTERS[idx] || idx + 1}
                    </span>
                    <span dir="auto" className="flex-1"><FormattedText text={ch} /></span>
                    {isRight && <Icon name="CheckCircle" size={16} className="text-emerald-400 shrink-0" />}
                  </div>
                );
              })}
            </div>
          )}

          {/* Answer Concealment Control */}
          {!goldenAnswerRevealed ? (
            <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
              <button
                type="button"
                onClick={() => {
                  playSfx('click');
                  setGoldenTimerRunning(false);
                  setGoldenAnswerRevealed(true);
                }}
                className="px-6 py-2.5 sm:py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-yellow-400 hover:brightness-110 text-slate-950 font-display font-black text-sm sm:text-base shadow-lg flex items-center gap-2 cursor-pointer active:scale-95 transition-all border-b-4 border-amber-700"
              >
                <Icon name="Eye" size={18} />
                <span>إظهار الإجابة الصحيحة</span>
              </button>
              <button
                type="button"
                onClick={drawAnotherGoldenQuestion}
                className="px-4 py-2.5 rounded-2xl surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-[rgb(var(--c-text))] font-display font-bold text-xs sm:text-sm flex items-center gap-1.5 cursor-pointer active:scale-95 transition-all"
              >
                <Icon name="RefreshCw" size={15} />
                <span>سؤال حاسم آخر</span>
              </button>
            </div>
          ) : (
            <div className="space-y-2.5 animate-pop">
              <div className="p-2.5 sm:p-3 rounded-2xl bg-emerald-500/15 border-2 border-emerald-500/50 text-sm sm:text-base font-display font-black tf-true-label">
                الإجابة الصحيحة: <FormattedText text={goldenAnswerText} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-0.5">
                <button
                  type="button"
                  onClick={() => awardRoundPoint(1, 'golden', side1Result, side2Result)}
                  className="py-2.5 sm:py-3 px-4 rounded-2xl bg-blue-600 hover:bg-blue-500 border-b-4 border-blue-900 text-white font-display font-black text-sm sm:text-base cursor-pointer transition-colors duration-100 shadow-lg flex items-center justify-center gap-2"
                >
                  <Icon name="Trophy" size={18} />
                  <span>+1 إضافية وحسم لـ {hero1Name} ({cleanTeam1Name})</span>
                </button>
                <button
                  type="button"
                  onClick={() => awardRoundPoint(2, 'golden', side1Result, side2Result)}
                  className="py-2.5 sm:py-3 px-4 rounded-2xl bg-rose-600 hover:bg-rose-500 border-b-4 border-rose-900 text-white font-display font-black text-sm sm:text-base cursor-pointer transition-colors duration-100 shadow-lg flex items-center justify-center gap-2"
                >
                  <Icon name="Trophy" size={18} />
                  <span>+1 إضافية وحسم لـ {hero2Name} ({cleanTeam2Name})</span>
                </button>
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={drawAnotherGoldenQuestion}
                  className="px-4 py-1.5 rounded-xl surface2 border border-[rgb(var(--c-border))] hover:border-amber-400 text-[rgb(var(--c-muted))] hover:text-[rgb(var(--c-text))] font-display font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Icon name="RefreshCw" size={14} />
                  <span>لم يُصب أحد — اسحب سؤالاً حاسماً آخر</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ============ 5. ROUND RESULT STAGE ============
  if (stage === 'round_result' && lastRoundSummary) {
    const winColor = lastRoundSummary.winnerSide === 1 ? TEAM1_COLOR : TEAM2_COLOR;
    const winHero = lastRoundSummary.winnerSide === 1 ? lastRoundSummary.hero1Name : lastRoundSummary.hero2Name;
    const winTeam = lastRoundSummary.winnerSide === 1 ? cleanTeam1Name : cleanTeam2Name;
    const roundMax = questionsPerRound + (lastRoundSummary.reason === 'golden' ? 1 : 0);

    return (
      <div className="min-h-full p-3 sm:p-4 flex flex-col items-center justify-center max-w-4xl mx-auto w-full gap-3">
        <Confetti trigger={confettiBurst} />

        <div className="w-full surface rounded-3xl border-2 border-amber-400/60 p-4 sm:p-5 shadow-xl text-center space-y-3.5 animate-pop">
          <div
            className="w-14 h-14 rounded-2xl mx-auto flex items-center justify-center text-white shadow-lg border-b-4 border-black/25"
            style={{ backgroundColor: winColor }}
          >
            <Icon name="Award" size={30} className="text-amber-300" />
          </div>

          <div>
            <div className="text-xs sm:text-sm font-display font-bold text-amber-400 mb-0.5 tabular-nums">
              نتائج الجولة {lastRoundSummary.round} · {cleanTeam1Name} (+{lastRoundSummary.score1}) · {cleanTeam2Name} (+{lastRoundSummary.score2})
            </div>
            <h2 className="font-display font-black text-xl sm:text-3xl text-[rgb(var(--c-text))]">
              تفوّق البطل {winHero} لفريق {winTeam}!
            </h2>
            <p className="text-xs sm:text-sm text-[rgb(var(--c-muted))] mt-1 font-medium">
              {lastRoundSummary.reason === 'speed'
                ? 'احتفظ كل لاعب بنقاط إجاباته الصحيحة وحُسم لقب الجولة بالأسرع وقتاً!'
                : lastRoundSummary.reason === 'golden'
                ? 'احتفظ كل لاعب بنقاط إجاباته الصحيحة وأضاف سؤال الحسم +1 نقطة إضافية!'
                : 'تمت إضافة جميع نقاط الأسئلة الصحيحة التي حلّها كل لاعب إلى رصيد فريقه!'}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-center">
            <div
              className={`p-3 rounded-2xl border-2 space-y-1 ${
                lastRoundSummary.winnerSide === 1
                  ? 'bg-blue-500/15 border-blue-500'
                  : 'surface2 border-[rgb(var(--c-border))]'
              }`}
            >
              <div className="font-display font-black text-base text-blue-400">{lastRoundSummary.hero1Name}</div>
              <div className="text-xs text-[rgb(var(--c-muted))]">{cleanTeam1Name}</div>
              <div className="inline-flex items-center gap-1 px-3 py-0.5 rounded-xl bg-blue-500/20 border border-blue-500/40 font-display font-black text-sm text-blue-400 tabular-nums">
                +{lastRoundSummary.score1} {lastRoundSummary.score1 === 1 ? 'نقطة' : 'نقاط'} للفريق
              </div>
              <div className="text-xs font-bold text-[rgb(var(--c-muted))] tabular-nums">
                إجابات صحيحة: {lastRoundSummary.score1}/{roundMax} · الزمن: {formatSeconds(lastRoundSummary.time1Ms)} ث
              </div>
            </div>

            <div
              className={`p-3 rounded-2xl border-2 space-y-1 ${
                lastRoundSummary.winnerSide === 2
                  ? 'bg-rose-500/15 border-rose-500'
                  : 'surface2 border-[rgb(var(--c-border))]'
              }`}
            >
              <div className="font-display font-black text-base text-rose-400">{lastRoundSummary.hero2Name}</div>
              <div className="text-xs text-[rgb(var(--c-muted))]">{cleanTeam2Name}</div>
              <div className="inline-flex items-center gap-1 px-3 py-0.5 rounded-xl bg-rose-500/20 border border-rose-500/40 font-display font-black text-sm text-rose-400 tabular-nums">
                +{lastRoundSummary.score2} {lastRoundSummary.score2 === 1 ? 'نقطة' : 'نقاط'} للفريق
              </div>
              <div className="text-xs font-bold text-[rgb(var(--c-muted))] tabular-nums">
                إجابات صحيحة: {lastRoundSummary.score2}/{roundMax} · الزمن: {formatSeconds(lastRoundSummary.time2Ms)} ث
              </div>
            </div>
          </div>

          {/* Cumulative Team Standings */}
          <div className="surface2 rounded-2xl p-2.5 border border-[rgb(var(--c-border))] flex items-center justify-around">
            <div>
              <div className="text-xs font-bold text-[rgb(var(--c-muted))]">{cleanTeam1Name}</div>
              <div className="font-display font-black text-2xl text-blue-400 tabular-nums">{team1Points}</div>
              <div className="text-[11px] font-bold text-[rgb(var(--c-muted))] tabular-nums">
                فاز {team1RoundsWon} {team1RoundsWon === 1 ? 'جولة' : 'جولات'}
              </div>
            </div>
            <div className="text-center">
              <div className="font-display font-black text-sm text-[rgb(var(--c-text))]">إجمالي النقاط</div>
              <div className="text-[11px] font-bold text-[rgb(var(--c-muted))] tabular-nums">{roundHistory.length} جولات</div>
            </div>
            <div>
              <div className="text-xs font-bold text-[rgb(var(--c-muted))]">{cleanTeam2Name}</div>
              <div className="font-display font-black text-2xl text-rose-400 tabular-nums">{team2Points}</div>
              <div className="text-[11px] font-bold text-[rgb(var(--c-muted))] tabular-nums">
                فاز {team2RoundsWon} {team2RoundsWon === 1 ? 'جولة' : 'جولات'}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-center gap-3 flex-wrap pt-1">
            <Btn variant="accent" size="md" onClick={startNextRoundDraft}>
              <Icon name="Swords" size={18} />
              <span>جولة جديدة (اختيار بطلين جديدين)</span>
            </Btn>
            <Btn variant="primary" size="md" onClick={finishCompetition}>
              <Icon name="Trophy" size={18} />
              <span>إنهاء المسابقة وتتويج الفائز</span>
            </Btn>
          </div>
        </div>
      </div>
    );
  }

  // ============ 6. VICTORY & FULL TEAM / PLAYER POINTS BREAKDOWN STAGE ============
  const sortedTeam1Roster = [...team1Roster].sort((a, b) => {
    if (b.totalCorrect !== a.totalCorrect) return b.totalCorrect - a.totalCorrect;
    if (b.playedRounds !== a.playedRounds) return b.playedRounds - a.playedRounds;
    return b.wins - a.wins;
  });
  const sortedTeam2Roster = [...team2Roster].sort((a, b) => {
    if (b.totalCorrect !== a.totalCorrect) return b.totalCorrect - a.totalCorrect;
    if (b.playedRounds !== a.playedRounds) return b.playedRounds - a.playedRounds;
    return b.wins - a.wins;
  });
  const team1PlayersSum = team1Roster.reduce((acc, h) => acc + h.totalCorrect, 0);
  const team2PlayersSum = team2Roster.reduce((acc, h) => acc + h.totalCorrect, 0);
  const team1ManualAdj = team1Points - team1PlayersSum;
  const team2ManualAdj = team2Points - team2PlayersSum;

  const renderTeamBreakdownCard = (
    teamLabel: string,
    roster: HeroMember[],
    teamTotal: number,
    playersSum: number,
    manualAdj: number,
    roundsWon: number,
    isWinnerCard: boolean,
    accent: 'blue' | 'rose'
  ) => {
    const isBlue = accent === 'blue';
    const maxPlayerPts = Math.max(1, ...roster.map(h => h.totalCorrect));
    return (
      <div
        className={`surface rounded-3xl border-2 p-5 space-y-3 ${
          isWinnerCard
            ? isBlue
              ? 'border-blue-500 shadow-md'
              : 'border-rose-500 shadow-md'
            : 'border-[rgb(var(--c-border))]'
        }`}
      >
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[rgb(var(--c-border))]">
          <div className="flex items-center gap-2 min-w-0">
            <Icon
              name={isWinnerCard ? 'Crown' : 'Users'}
              size={20}
              className={isWinnerCard ? 'text-amber-400 shrink-0' : isBlue ? 'text-blue-400 shrink-0' : 'text-rose-400 shrink-0'}
            />
            <div className="text-right min-w-0">
              <h3 className={`font-display font-black text-base sm:text-lg truncate ${isBlue ? 'text-blue-400' : 'text-rose-400'}`}>
                نقاط لاعبي {teamLabel}
              </h3>
              <div className="text-[11px] font-bold text-[rgb(var(--c-muted))] tabular-nums">
                فاز {roundsWon} {roundsWon === 1 ? 'جولة' : 'جولات'} · {roster.filter(h => h.playedRounds > 0).length} مشارك
              </div>
            </div>
          </div>
          <div className={`px-3 py-1.5 rounded-2xl text-center shrink-0 border ${
            isBlue ? 'bg-blue-500/15 border-blue-500/40' : 'bg-rose-500/15 border-rose-500/40'
          }`}>
            <div className={`font-display font-black text-xl sm:text-2xl tabular-nums leading-none ${isBlue ? 'text-blue-400' : 'text-rose-400'}`}>
              {teamTotal}
            </div>
            <div className="text-[10px] font-bold text-[rgb(var(--c-muted))]">المجموع</div>
          </div>
        </div>

        <div className="space-y-2 max-h-[360px] overflow-y-auto pr-0.5">
          {roster.map((h, idx) => {
            const sharePct = playersSum > 0 ? Math.round((h.totalCorrect / playersSum) * 100) : 0;
            const barPct = h.totalCorrect > 0 ? Math.max(8, Math.round((h.totalCorrect / maxPlayerPts) * 100)) : 0;
            const isTopHero = idx === 0 && h.totalCorrect > 0;
            return (
              <div
                key={h.id}
                className={`p-3 rounded-2xl border space-y-1.5 ${
                  isTopHero
                    ? 'bg-amber-500/10 border-amber-400/50'
                    : h.playedRounds > 0
                    ? 'surface2 border-[rgb(var(--c-border))]'
                    : 'surface2 border-[rgb(var(--c-border))] opacity-65'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-6 h-6 rounded-lg flex items-center justify-center font-display font-black text-xs shrink-0 ${
                        isTopHero
                          ? 'bg-amber-400 text-slate-950'
                          : 'surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <div className="min-w-0 text-right">
                      <div className="font-display font-black text-sm text-[rgb(var(--c-text))] truncate flex items-center gap-1">
                        <span className="truncate">{h.name}</span>
                        {isTopHero && <Icon name="Star" size={13} className="text-amber-400 shrink-0" />}
                      </div>
                      <div className="text-[11px] font-bold text-[rgb(var(--c-muted))] tabular-nums">
                        {h.playedRounds > 0
                          ? `شارك ${h.playedRounds} ${h.playedRounds === 1 ? 'جولة' : 'جولات'} · ${h.totalCorrect}/${h.totalAnswered} صحيح${sharePct > 0 ? ` (${sharePct}%)` : ''}`
                          : 'لم يشارك في الجولات'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <span
                      className={`px-2.5 py-1 rounded-xl font-display font-black text-sm tabular-nums ${
                        h.totalCorrect > 0
                          ? isBlue
                            ? 'bg-blue-500/20 text-blue-400 border border-blue-500/40'
                            : 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                          : 'surface border border-[rgb(var(--c-border))] text-[rgb(var(--c-muted))]'
                      }`}
                    >
                      +{h.totalCorrect}
                    </span>
                    {h.playedRounds > 0 && (
                      <button
                        type="button"
                        onClick={() => setCertTarget({ name: h.name, score: h.totalCorrect, isTeam: false })}
                        className="px-2 py-1 rounded-xl surface border border-[rgb(var(--c-border))] hover:border-amber-400 text-[11px] font-display font-bold text-amber-400 flex items-center gap-1 cursor-pointer shrink-0"
                        title={`إصدار شهادة تقدير لـ ${h.name}`}
                      >
                        <Icon name="Award" size={12} />
                        <span>شهادة</span>
                      </button>
                    )}
                  </div>
                </div>

                {h.playedRounds > 0 && (
                  <div className="w-full h-1.5 rounded-full bg-[rgb(var(--c-border))]/60 overflow-hidden">
                    <div
                      className={`h-full rounded-full ${isBlue ? 'bg-blue-500' : 'bg-rose-500'}`}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {manualAdj !== 0 && (
          <div className="pt-2 border-t border-[rgb(var(--c-border))] flex items-center justify-between text-xs font-display font-bold text-[rgb(var(--c-muted))] tabular-nums">
            <span>تعديلات المعلم الإضافية:</span>
            <span className={manualAdj > 0 ? 'tf-true-label' : 'tf-false-label'}>
              {manualAdj > 0 ? `+${manualAdj}` : manualAdj} نقطة
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="min-h-full p-4 md:p-8 flex flex-col items-center justify-start max-w-5xl mx-auto w-full gap-5 pb-14">
      <Confetti trigger={confettiBurst} />

      <div className="w-full surface rounded-3xl border-2 border-amber-400/60 p-6 sm:p-8 shadow-xl text-center space-y-5 animate-pop">
        <div className="w-24 h-24 rounded-3xl mx-auto bg-gradient-to-tr from-amber-500 to-rose-600 flex items-center justify-center text-white shadow-xl border-b-4 border-black/25">
          <Icon name="Crown" size={48} className="text-amber-200" />
        </div>

        <div>
          <div className="text-sm font-display font-bold text-amber-400 mb-1">
            التتويج النهائي · ساحة الأبطال · الكونتيسا تسنيم
          </div>
          <h1 className="font-display font-black text-3xl sm:text-5xl text-[rgb(var(--c-text))]">
            {isOverallTie ? 'تعادل بطولي رائع بين الفريقين!' : `الفريق الفائز: ${winningTeamName}`}
          </h1>
          <p className="text-sm sm:text-base text-[rgb(var(--c-muted))] mt-2">
            {expelledSide ? (
              <>
                تُوّج فريق <span className="font-black text-amber-400">{winningTeamName}</span> بعد استبعاد الفريق المنافس ({expelledSide === 1 ? cleanTeam1Name : cleanTeam2Name}) بقرار المعلم!
              </>
            ) : isOverallTie ? (
              <>
                تساوى الفريقان في المجموع التراكمي بـ{' '}
                <span className="font-black text-amber-400 tabular-nums">{team1Points}</span> نقطة لكل فريق عبر {roundHistory.length} جولات!
              </>
            ) : (
              <>
                جمع أبطال {winningTeamName} أعلى رصيد تراكمي بإجمالي{' '}
                <span className="font-black text-amber-400 tabular-nums">{winningTeamPoints}</span>{' '}
                {winningTeamPoints === 1 ? 'نقطة' : 'نقاط'} من إجاباتهم الصحيحة عبر {roundHistory.length} جولات!
              </>
            )}
          </p>
        </div>

        {/* Final Cumulative Score Comparison */}
        <div className="grid grid-cols-2 gap-3 max-w-xl mx-auto">
          <div className={`p-4 rounded-2xl border-2 ${overallWinnerSide === 1 && !isOverallTie ? 'bg-blue-500/15 border-blue-500' : 'surface2 border-[rgb(var(--c-border))]'}`}>
            <div className="font-display font-black text-base text-blue-400">
              {cleanTeam1Name}{expelledSide === 1 ? ' (مُستبعَد 🚫)' : ''}
            </div>
            <div className="font-display font-black text-4xl tabular-nums text-[rgb(var(--c-text))] mt-1">{team1Points}</div>
            <div className="text-xs font-bold text-[rgb(var(--c-muted))] mt-0.5 tabular-nums">
              نقطة مجمّعة · {team1RoundsWon} {team1RoundsWon === 1 ? 'جولة' : 'جولات'} فوز
            </div>
          </div>
          <div className={`p-4 rounded-2xl border-2 ${overallWinnerSide === 2 && !isOverallTie ? 'bg-rose-500/15 border-rose-500' : 'surface2 border-[rgb(var(--c-border))]'}`}>
            <div className="font-display font-black text-base text-rose-400">
              {cleanTeam2Name}{expelledSide === 2 ? ' (مُستبعَد 🚫)' : ''}
            </div>
            <div className="font-display font-black text-4xl tabular-nums text-[rgb(var(--c-text))] mt-1">{team2Points}</div>
            <div className="text-xs font-bold text-[rgb(var(--c-muted))] mt-0.5 tabular-nums">
              نقطة مجمّعة · {team2RoundsWon} {team2RoundsWon === 1 ? 'جولة' : 'جولات'} فوز
            </div>
          </div>
        </div>

        {/* Official Appreciation Certificate & WhatsApp Bar */}
        <div className="flex items-center justify-center gap-2.5 flex-wrap pt-2">
          <Btn
            variant="accent"
            size="lg"
            onClick={() =>
              setCertTarget({
                name: winningTeamName,
                score: winningTeamPoints,
                isTeam: true,
              })
            }
            className="shadow-lg"
          >
            <Icon name="Award" size={20} />
            <span>{isOverallTie ? 'شهادة تقدير للفريقين' : 'شهادة تقدير للفريق الفائز'}</span>
          </Btn>

          <button
            type="button"
            onClick={() => {
              const text = formatCertificateForWhatsApp({
                name: winningTeamName,
                customTitle: `${arenaQuizName} · ساحة الأبطال (الكونتيسا تسنيم)`,
                score: winningTeamPoints,
                isTeam: true,
              });
              shareToWhatsApp(text);
            }}
            className="px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 border-b-3 border-emerald-800 text-white font-display font-black text-sm sm:text-base flex items-center gap-2 cursor-pointer shadow-md transition-colors duration-100"
          >
            <Icon name="Share2" size={18} />
            <span>إرسال الشهادة واتساب</span>
          </button>

          {interactiveQuestions.length ? (
            <WhatsAppShareButton
              quizTitle={arenaQuizName || 'ساحة الأبطال · الكونتيسا تسنيم'}
              questions={interactiveQuestions}
              label="مشاركة الأسئلة"
            />
          ) : null}
        </div>
      </div>

      {/* Full Per-Player Points Contribution Breakdown for BOTH Teams */}
      <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-4">
        {renderTeamBreakdownCard(
          cleanTeam1Name,
          sortedTeam1Roster,
          team1Points,
          team1PlayersSum,
          team1ManualAdj,
          team1RoundsWon,
          overallWinnerSide === 1 && !isOverallTie,
          'blue'
        )}
        {renderTeamBreakdownCard(
          cleanTeam2Name,
          sortedTeam2Roster,
          team2Points,
          team2PlayersSum,
          team2ManualAdj,
          team2RoundsWon,
          overallWinnerSide === 2 && !isOverallTie,
          'rose'
        )}
      </div>

      {/* Detailed Round History */}
      <div className="w-full surface rounded-3xl border border-[rgb(var(--c-border))] p-5 space-y-3">
        <h3 className="font-display font-black text-lg text-[rgb(var(--c-text))] flex items-center gap-2">
          <Icon name="Swords" size={18} className="text-amber-400" />
          <span>سجل الجولات ({roundHistory.length})</span>
        </h3>
        {roundHistory.length === 0 ? (
          <p className="text-xs text-[rgb(var(--c-muted))]">لا توجد جولات مسجلة.</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto">
            {roundHistory.map(r => (
              <div
                key={r.round}
                className="p-3 rounded-2xl surface2 border border-[rgb(var(--c-border))] flex items-center justify-between gap-2 text-xs sm:text-sm"
              >
                <span className="font-display font-black text-[rgb(var(--c-muted))] shrink-0">
                  ج {r.round}
                </span>
                <span className="font-display font-bold truncate flex-1 text-center text-[rgb(var(--c-text))] tabular-nums">
                  <span className="text-blue-400">{r.hero1Name} (+{r.score1})</span>
                  {' ⚔️ '}
                  <span className="text-rose-400">{r.hero2Name} (+{r.score2})</span>
                </span>
                <span
                  className={`font-display font-black text-[11px] shrink-0 px-2 py-0.5 rounded-lg ${
                    r.winnerSide === 1 ? 'bg-blue-500/15 text-blue-400' : 'bg-rose-500/15 text-rose-400'
                  }`}
                >
                  {r.winnerSide === 1 ? r.hero1Name : r.hero2Name}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Navigation Buttons */}
      <div className="flex items-center justify-center gap-3 flex-wrap">
        <Btn variant="primary" size="lg" onClick={() => setStage('setup')}>
          <Icon name="RotateCcw" size={18} />
          <span>مباراة جديدة</span>
        </Btn>
        <Btn variant="outline" size="lg" onClick={() => nav('/games', { replace: true })}>
          <Icon name="ArrowRight" size={18} />
          <span>العودة لقائمة الألعاب</span>
        </Btn>
      </div>

      {certTarget && (
        <Suspense fallback={null}>
          <CertificateModal
            isOpen={true}
            onClose={() => setCertTarget(null)}
            winnerName={certTarget.name}
            score={certTarget.score}
            isTeam={certTarget.isTeam}
            quizTitle={`${arenaQuizName} · ساحة الأبطال · الكونتيسا تسنيم`}
          />
        </Suspense>
      )}
    </div>
  );
}
