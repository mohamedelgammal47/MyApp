import React, { createContext, useContext, useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { MEDIA, FONT_SCALES, FONT_FAMILIES, PRAISE_AUDIO_CORRECT } from './appData';
import { getCachedActiveQuiz, setCachedActiveQuiz } from './lib/sessionRecovery';
import { deduplicateQuestionList, resetDeletedQuestionsTracker } from './lib/jokerEngine';
import { synthMusicPlayer } from './lib/synthMusic';
import { synthesizeBeep, unlockAudioContext } from './lib/sfxSynth';
import { ensureFontLoaded } from './lib/fontLoader';
import {
  APP_AUDIO_FILES,
  AppAudioItem,
  cacheAudioTrack,
  getLocalAudioUrl,
  getLocalAudioUrlSync,
  preloadAllCachedAudioUrls,
  getAllCachedAudioIds,
  getCachedAudioTotalSize,
} from './lib/offlineAudio';

export interface SettingsContextType {
  settings: any;
  update: (patch: any) => void;
  updateSettings: (patch: any) => void;
  touchLocked: boolean;
  setTouchLocked: React.Dispatch<React.SetStateAction<boolean>>;
  settingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;
}

export interface QuizSessionContextType {
  activeQuiz: any;
  setActiveQuiz: (quiz: any) => void;
  sessionStats: {
    correctCount: number;
    wrongCount: number;
    missedQuestions: any[];
  };
  recordQuestionResult: (question: any, isCorrect: boolean) => void;
  resetSessionStats: () => void;
}

export interface AudioContextType {
  playSfx: (url: string) => void;
  playPraise: (specificIndexOrUrl?: number | string) => void;
  stopPraise: () => void;
  praisePlaying: boolean;
  activePraiseIdx: number | null;
  playCasterPraise: () => void;
  startMusic: (id?: string) => void;
  stopMusic: (force?: boolean) => void;
  toggleMusic: () => void;
  setMusicDucked: (ducked: boolean) => void;
  sfxMuted: boolean;
  toggleSfx: () => void;
  shuffleMusic: () => void;
  musicPlaying: boolean;
  cachedTrackIds: string[];
  refreshCachedAudio: () => Promise<void>;
  cachedAudioTotalSize: number;
  downloadingAllAudio: boolean;
  audioDownloadProgress: { current: number; total: number; name: string } | null;
  audioDownloadStatusMsg: string | null;
  downloadAllOfflineAudio: () => Promise<void>;
  isAllAudioCached: boolean;
  cachedAudioCount: number;
  totalAudioCount: number;
}

const SettingsCtx = createContext<SettingsContextType | null>(null);
const QuizSessionCtx = createContext<QuizSessionContextType | null>(null);
const AudioCtx = createContext<AudioContextType | null>(null);

export const useSettings = () => {
  const ctx = useContext(SettingsCtx);
  if (!ctx) throw new Error('useSettings must be used inside AppProvider');
  return ctx;
};

export const useQuizSession = () => {
  const ctx = useContext(QuizSessionCtx);
  if (!ctx) throw new Error('useQuizSession must be used inside AppProvider');
  return ctx;
};

export const useAudio = () => {
  const ctx = useContext(AudioCtx);
  if (!ctx) throw new Error('useAudio must be used inside AppProvider');
  return ctx;
};

const DEFAULTS = {
  theme: 'crimson-clover',
  fontScale: 'md',
  questionZoom: 1, // quick A+/A- multiplier for question stage (0.8 - 1.45)
  fontFamily: 'modern',
  boardBoost: 1,
  reduceMotion: false,
  questionRevealEffect: false, // off by default for instant question display; tap question to skip when enabled
  revealSpeed: 'medium', // fastest default when teacher enables progressive reveal ('medium' | 'calm' | 'serene')
  revealSfx: false, // silent by default when questions/choices appear
  readingHighlight: true, // luminous spotlight glow on words as they appear
  largeButtons: true,
  highContrast: false,
  autoAdvance: false, // false = manual next question button for teacher discussion, true = auto advance after 3s
  quizTimer: 45, // seconds per question in quiz and games (45s default, 0 = off)
  explicitZeroTimer: false,
  musicId: 'day-of-chaos',
  musicEnabled: true, // زر الموسيقى (تشغيل / إيقاف الموسيقى)
  musicVolume: 0.35,
  musicShuffle: true, // الانتقال العشوائي للموسيقى التالية بعد انتهاء المقطع
  sfxVolume: 0.8,
  sfxMuted: false, // كتم سريع للمؤثرات الصوتية من الهيدر
  applauseEnabled: false, // متوقف افتراضيًا لتجنّب تداخل المؤثرات (يمكن تفعيله من الإعدادات)
  voiceEnabled: true,
  praiseVoiceClips: false, // متوقف افتراضيًا لتجنّب تداخل نغمة صح والتشجيع الكلامي
  calmAudioDefaultsV1: true,
};

function loadSettings() {
  try {
    const raw = localStorage.getItem('qm-settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.quizTimer === 0 && !parsed.explicitZeroTimer) {
        parsed.quizTimer = 45;
      }
      const validThemes = ['crimson-clover', 'papyrus', 'nova', 'charcoal-blue'];
      if (!parsed.theme || !validThemes.includes(parsed.theme)) {
        parsed.theme = 'crimson-clover';
        try {
          localStorage.setItem('qm-settings', JSON.stringify({ ...DEFAULTS, ...parsed }));
        } catch {}
      }
      // One-time migration to calm, non-overlapping default audio profile
      if (!parsed.calmAudioDefaultsV1) {
        parsed.revealSfx = false;
        parsed.applauseEnabled = false;
        parsed.praiseVoiceClips = false;
        parsed.calmAudioDefaultsV1 = true;
        try {
          localStorage.setItem('qm-settings', JSON.stringify({ ...DEFAULTS, ...parsed }));
        } catch {}
      }
      if (typeof parsed.applauseEnabled !== 'boolean') {
        parsed.applauseEnabled = false;
      }
      if (typeof parsed.praiseVoiceClips !== 'boolean') {
        parsed.praiseVoiceClips = false;
      }
      if (typeof parsed.revealSfx !== 'boolean') {
        parsed.revealSfx = false;
      }
      if (typeof parsed.musicEnabled !== 'boolean') {
        parsed.musicEnabled = true;
      }
      if (!parsed.fontScale || !FONT_SCALES.some(f => f.id === parsed.fontScale)) {
        parsed.fontScale = 'md';
      }
      if (!parsed.fontScaleV2Migrated) {
        parsed.fontScaleV2Migrated = true;
        try {
          localStorage.setItem('qm-settings', JSON.stringify({ ...DEFAULTS, ...parsed }));
        } catch {}
      }
      return { ...DEFAULTS, ...parsed };
    }
  } catch (e) {}
  return { ...DEFAULTS };
}

function mapUrlToSynthType(url: string): string {
  if (url.includes('correct') || url === MEDIA.correct || url === 'correct') return 'correct';
  if (url.includes('wrong') || url === MEDIA.wrong || url === 'wrong') return 'wrong';
  if (url.includes('timeup') || url === MEDIA.timeup || url === 'timeup') return 'timeup';
  if (url.includes('applause') || url === MEDIA.applause || url === 'applause' || url === 'victory') return 'applause';
  if (url.includes('spin') || url === MEDIA.spin || url === 'spin') return 'spin';
  if (url.includes('box')) return 'boxOpen';
  if (url === 'bonus' || url === 'sparkle' || url === 'fanfare-short') return 'hype-up';
  if (url.includes('swap')) return 'swap';
  if (url.includes('freeze')) return 'freeze';
  if (url.includes('penalty')) return 'penalty';
  if (url.includes('unfreeze')) return 'unfreeze';
  return 'click';
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [settings, setSettings] = useState(loadSettings);
  const [activeQuiz, setActiveQuizState] = useState<any>(() => {
    const cached = getCachedActiveQuiz();
    if (cached && Array.isArray(cached.questions)) {
      return { ...cached, questions: deduplicateQuestionList(cached.questions) };
    }
    return cached;
  });
  const [sessionStats, setSessionStats] = useState<{
    correctCount: number;
    wrongCount: number;
    missedQuestions: any[];
  }>({
    correctCount: 0,
    wrongCount: 0,
    missedQuestions: [],
  });

  const resetSessionStats = useCallback(() => {
    setSessionStats({
      correctCount: 0,
      wrongCount: 0,
      missedQuestions: [],
    });
  }, []);

  const recordQuestionResult = useCallback((question: any, isCorrect: boolean) => {
    if (!question) return;
    setSessionStats((prev) => {
      const qKey = question.id || question.question;
      if (isCorrect) {
        return {
          ...prev,
          correctCount: prev.correctCount + 1,
        };
      }
      const alreadyInMissed = prev.missedQuestions.some(
        (item: any) => (item.id || item.question) === qKey
      );
      return {
        correctCount: prev.correctCount,
        wrongCount: prev.wrongCount + 1,
        missedQuestions: alreadyInMissed
          ? prev.missedQuestions
          : [...prev.missedQuestions, question],
      };
    });
  }, []);

  const activeQuizIdRef = useRef<string | undefined>(activeQuiz?.id);

  const setActiveQuiz = useCallback((quiz: any) => {
    const sanitized =
      quiz && Array.isArray(quiz.questions)
        ? { ...quiz, questions: deduplicateQuestionList(quiz.questions) }
        : quiz;
    const prevId = activeQuizIdRef.current;
    const nextId = sanitized?.id;
    activeQuizIdRef.current = nextId;
    if (!sanitized || prevId !== nextId) {
      resetDeletedQuestionsTracker(nextId);
      setSessionStats({
        correctCount: 0,
        wrongCount: 0,
        missedQuestions: [],
      });
    }
    setActiveQuizState(sanitized);
    setCachedActiveQuiz(sanitized);
  }, []);

  const [musicPlaying, setMusicPlaying] = useState(false);
  const [touchLocked, setTouchLocked] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const musicRef = useRef<HTMLAudioElement | null>(null);
  const musicWanted = useRef(false);
  const musicDuckedRef = useRef(false);
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  const currentTrackIdRef = useRef(settings.musicId);

  const getEffectiveMusicVolume = useCallback(() => {
    const base = settingsRef.current.musicVolume ?? 0.35;
    return musicDuckedRef.current ? base * 0.2 : base;
  }, []);

  const setMusicDucked = useCallback((ducked: boolean) => {
    if (musicDuckedRef.current === ducked) return;
    musicDuckedRef.current = ducked;
    const vol = getEffectiveMusicVolume();
    synthMusicPlayer.setVolume(vol);
    if (musicRef.current) {
      musicRef.current.volume = vol;
    }
  }, [getEffectiveMusicVolume]);

  const persistSettingsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (persistSettingsTimerRef.current) clearTimeout(persistSettingsTimerRef.current);
    persistSettingsTimerRef.current = setTimeout(() => {
      try {
        localStorage.setItem('qm-settings', JSON.stringify(settings));
      } catch (e) {}
    }, 120);
    const root = document.documentElement;
    root.setAttribute('data-theme', settings.theme);
    document.body.setAttribute('data-theme', settings.theme);
    root.setAttribute('dir', 'rtl');
    root.setAttribute('lang', 'ar');

    const isDarkTheme = settings.theme === 'nova' || settings.theme === 'charcoal-blue';
    root.classList.toggle('dark', isDarkTheme);
    document.body.classList.toggle('dark', isDarkTheme);

    const selectedFont = FONT_FAMILIES.find((f) => f.id === settings.fontFamily) || FONT_FAMILIES[0];
    if (selectedFont.id === 'ruqaa' || selectedFont.id === 'naskh' || selectedFont.id === 'diwani') {
      ensureFontLoaded(selectedFont.id);
    }
    root.setAttribute('data-font', selectedFont.id);
    root.style.setProperty('--font-body', selectedFont.fontFamily);
    root.style.setProperty('--font-sans', selectedFont.fontFamily);
    root.style.setProperty('--font-display', selectedFont.displayFont);

    // Unified crisp Smartboard UI proportions (no 2x global rem blowup on 4K boards)
    const base = FONT_SCALES.find((f) => f.id === settings.fontScale)?.value ?? 1;
    const fontOpticalMultiplier = selectedFont.id === 'ruqaa' ? 1.06 : selectedFont.id === 'naskh' ? 1.03 : 1;
    const uiScale = Math.min(1.08, Math.max(0.92, 1 + (base - 1) * 0.25)) * fontOpticalMultiplier;
    const qZoom = typeof settings.questionZoom === 'number' ? Math.min(1.45, Math.max(0.75, settings.questionZoom)) : 1;
    const questionScale = Math.min(1.6, Math.max(0.45, base * qZoom));

    root.style.setProperty('--font-scale', String(Number(uiScale.toFixed(3))));
    root.style.setProperty('--question-font-scale', String(Number(questionScale.toFixed(3))));
    document.body.classList.toggle('reduce-motion', settings.reduceMotion);
    document.body.classList.toggle('big-buttons', settings.largeButtons);
    document.body.classList.toggle('high-contrast', settings.highContrast);
  }, [settings]);

  useEffect(() => {
    let startX = 0,
      startY = 0,
      moved = false,
      lastMoveTs = 0;
    const onStart = (e: any) => {
      const t = e.touches ? e.touches[0] : e;
      startX = t.clientX;
      startY = t.clientY;
      moved = false;
    };
    const onMove = (e: any) => {
      const t = e.touches ? e.touches[0] : e;
      if (Math.abs(t.clientX - startX) > 38 || Math.abs(t.clientY - startY) > 38) {
        moved = true;
        lastMoveTs = Date.now();
      }
    };
    const onFocusIn = (e: any) => {
      const el = e.target;
      if (!el || !/^(INPUT|TEXTAREA)$/.test(el.tagName)) return;
      if (moved && Date.now() - lastMoveTs < 140) {
        try {
          el.blur();
        } catch (err) {}
      }
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('focusin', onFocusIn);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('focusin', onFocusIn);
    };
  }, []);

  const update = useCallback((patch: any) => {
    const validThemes = ['crimson-clover', 'papyrus', 'nova', 'charcoal-blue'];
    const normalizedPatch =
      patch && 'theme' in patch && !validThemes.includes(patch.theme)
        ? { ...patch, theme: 'crimson-clover' }
        : patch;
    setSettings((s: any) => ({ ...s, ...normalizedPatch }));
  }, []);
  const openSettings = useCallback(() => setSettingsOpen(true), []);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);

  const currentPraiseAudioRef = useRef<HTMLAudioElement | null>(null);
  const praisePlayingRef = useRef<boolean>(false);
  const [praisePlaying, setPraisePlaying] = useState<boolean>(false);
  const [activePraiseIdx, setActivePraiseIdx] = useState<number | null>(null);
  const praiseQueueRef = useRef<number[]>([]);

  const [cachedTrackIds, setCachedTrackIds] = useState<string[]>([]);
  const cachedIdsRef = useRef<string[]>([]);
  useEffect(() => {
    cachedIdsRef.current = cachedTrackIds;
  }, [cachedTrackIds]);
  const [cachedAudioTotalSize, setCachedAudioTotalSize] = useState<number>(0);

  const sfxMuted = Boolean(settings.sfxMuted) || (settings.sfxVolume ?? 0.8) <= 0.001;

  const toggleSfx = useCallback(() => {
    setSettings((s: any) => {
      const nextMuted = !Boolean(s.sfxMuted);
      const next = {
        ...s,
        sfxMuted: nextMuted,
        sfxVolume: !nextMuted && (s.sfxVolume ?? 0) <= 0.001 ? 0.8 : s.sfxVolume,
      };
      settingsRef.current = next;
      return next;
    });
  }, []);

  const resumeMusicIfWantedRef = useRef<() => void>(() => {});
  const lastSfxRef = useRef<{ key: string; ts: number }>({ key: '', ts: 0 });
  const activeSfxAudioRef = useRef<HTMLAudioElement | null>(null);

  // Strict Offline-First playSfx:
  // Plays local cached IndexedDB Blob if downloaded, otherwise plays 0-byte Web Audio synthesizer
  // NEVER streams external MP3 files over the network during gameplay
  const playSfx = useCallback(
    (url: string) => {
      if (!url) return;
      const curSettings = settingsRef.current;
      if (curSettings.sfxMuted) return;
      unlockAudioContext();
      const vol = curSettings.sfxVolume ?? 0.8;
      if (vol <= 0.001) return;

      const isApplause = url === MEDIA.applause || url === 'applause' || url === 'victory';
      if (isApplause && !(curSettings.applauseEnabled ?? false)) {
        return;
      }

      // Single signature guard: suppress identical celebratory/result SFX firing back-to-back within 180ms
      const synthKey = mapUrlToSynthType(url);
      const isMomentSfx =
        synthKey === 'correct' ||
        synthKey === 'wrong' ||
        synthKey === 'applause' ||
        synthKey === 'timeup';
      const now = Date.now();
      if (isMomentSfx && lastSfxRef.current.key === synthKey && now - lastSfxRef.current.ts < 180) {
        return;
      }
      if (isMomentSfx) {
        lastSfxRef.current = { key: synthKey, ts: now };
        if (activeSfxAudioRef.current) {
          try {
            activeSfxAudioRef.current.pause();
            activeSfxAudioRef.current.src = '';
          } catch {}
          activeSfxAudioRef.current = null;
        }
      }

      if (
        url === 'swap' ||
        url === 'freeze' ||
        url === 'penalty' ||
        url === 'unfreeze' ||
        url === 'click' ||
        url === 'hype-up' ||
        url === 'frenzy' ||
        url === 'whoosh-slide' ||
        url === 'gong-dramatic' ||
        url === 'tick' ||
        url === 'urgent-tick' ||
        url === 'reveal-complete' ||
        url.startsWith('reveal-choice')
      ) {
        synthesizeBeep(url, vol);
        return;
      }
      if (url === 'box-open-sound' || url === 'boxOpen' || url.includes('boxOpen')) {
        synthesizeBeep('boxOpen', vol);
        return;
      }
      if (url === 'bonus' || url === 'sparkle' || url === 'fanfare-short') {
        synthesizeBeep('hype-up', vol);
        return;
      }

      const localBlob = getLocalAudioUrlSync(url);
      if (!localBlob) {
        synthesizeBeep(synthKey, vol);
        return;
      }

      try {
        const a = new Audio(localBlob);
        a.volume = vol;
        if (isMomentSfx) {
          activeSfxAudioRef.current = a;
        }
        a.onended = () => {
          if (activeSfxAudioRef.current === a) {
            activeSfxAudioRef.current = null;
          }
          a.src = '';
          resumeMusicIfWantedRef.current();
        };
        a.play().catch(() => {
          if (activeSfxAudioRef.current === a) {
            activeSfxAudioRef.current = null;
          }
          synthesizeBeep(synthKey, vol);
        });
      } catch (e) {
        synthesizeBeep(synthKey, vol);
      }
    },
    []
  );

  const stopPraise = useCallback(() => {
    if (currentPraiseAudioRef.current) {
      try {
        currentPraiseAudioRef.current.pause();
        currentPraiseAudioRef.current.currentTime = 0;
        currentPraiseAudioRef.current.src = '';
      } catch (e) {}
      currentPraiseAudioRef.current = null;
    }
    praisePlayingRef.current = false;
    setPraisePlaying(false);
    setActivePraiseIdx(null);
  }, []);

  const getNextPraiseIdx = useCallback((): number => {
    const total = PRAISE_AUDIO_CORRECT.length;
    if (total === 0) return 0;

    const cachedPraiseIndices: number[] = [];
    for (let i = 0; i < total; i++) {
      if (cachedIdsRef.current.includes(`praise-audio-${i + 1}`)) {
        cachedPraiseIndices.push(i);
      }
    }
    const pool = cachedPraiseIndices.length > 0 ? cachedPraiseIndices : Array.from({ length: total }, (_, i) => i);

    praiseQueueRef.current = praiseQueueRef.current.filter((idx) => pool.includes(idx));
    if (praiseQueueRef.current.length === 0) {
      const shuffled = [...pool];
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      praiseQueueRef.current = shuffled;
    }
    return praiseQueueRef.current.shift() ?? pool[0];
  }, []);

  const playPraise = useCallback(
    async (specificIndexOrUrl?: number | string) => {
      const curSettings = settingsRef.current;
      const isExplicitPreview = specificIndexOrUrl !== undefined;
      if (!isExplicitPreview && (!curSettings.voiceEnabled || !(curSettings.praiseVoiceClips ?? false))) return;
      if (PRAISE_AUDIO_CORRECT.length === 0) return;

      try {
        stopPraise();

        let rawUrl: string;
        let chosenIdx = -1;

        if (typeof specificIndexOrUrl === 'number') {
          chosenIdx = Math.max(0, Math.min(PRAISE_AUDIO_CORRECT.length - 1, specificIndexOrUrl));
          rawUrl = PRAISE_AUDIO_CORRECT[chosenIdx];
        } else if (typeof specificIndexOrUrl === 'string' && specificIndexOrUrl) {
          rawUrl = specificIndexOrUrl;
          chosenIdx = PRAISE_AUDIO_CORRECT.indexOf(specificIndexOrUrl);
        } else {
          chosenIdx = getNextPraiseIdx();
          rawUrl = PRAISE_AUDIO_CORRECT[chosenIdx];
        }

        const clipId = chosenIdx >= 0 ? `praise-audio-${chosenIdx + 1}` : rawUrl;
        const localBlob = getLocalAudioUrlSync(clipId) || (await getLocalAudioUrl(clipId));
        const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine !== false;

        if (!localBlob && !isExplicitPreview && !isOnline) {
          return;
        }

        const effectiveSrc = localBlob || rawUrl;
        const a = new Audio(effectiveSrc);
        currentPraiseAudioRef.current = a;
        praisePlayingRef.current = true;
        a.volume = curSettings.sfxVolume ?? 0.8;

        setPraisePlaying(true);
        setActivePraiseIdx(chosenIdx >= 0 ? chosenIdx : null);

        a.onended = () => {
          if (currentPraiseAudioRef.current === a) {
            praisePlayingRef.current = false;
            setPraisePlaying(false);
            setActivePraiseIdx(null);
            currentPraiseAudioRef.current = null;
          }
          a.src = '';
          // On Android smartboards, playing a praise clip can steal OS audio focus and pause BGM
          setTimeout(() => resumeMusicIfWantedRef.current(), 120);
        };
        a.onerror = () => {
          if (currentPraiseAudioRef.current === a) {
            praisePlayingRef.current = false;
            setPraisePlaying(false);
            setActivePraiseIdx(null);
            currentPraiseAudioRef.current = null;
          }
          setTimeout(() => resumeMusicIfWantedRef.current(), 120);
        };

        a.play().catch(() => {
          praisePlayingRef.current = false;
          setPraisePlaying(false);
          setActivePraiseIdx(null);
          setTimeout(() => resumeMusicIfWantedRef.current(), 120);
        });
      } catch (e) {
        praisePlayingRef.current = false;
        setPraisePlaying(false);
        setActivePraiseIdx(null);
      }
    },
    [stopPraise, getNextPraiseIdx]
  );

  const playCasterPraise = useCallback(() => {
    const curSettings = settingsRef.current;
    if (!curSettings.voiceEnabled || !(curSettings.praiseVoiceClips ?? false)) return;
    playPraise();
  }, [playPraise]);

  const refreshCachedAudio = useCallback(async () => {
    try {
      const ids = await getAllCachedAudioIds();
      setCachedTrackIds(ids);
      cachedIdsRef.current = ids;
      const total = await getCachedAudioTotalSize(ids);
      setCachedAudioTotalSize(total);
      if (ids.length > 0) {
        await preloadAllCachedAudioUrls();
      }
    } catch (e) {}
  }, []);

  useEffect(() => {
    const run = () => {
      refreshCachedAudio();
    };
    if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
      const id = (window as any).requestIdleCallback(run, { timeout: 1200 });
      return () => (window as any).cancelIdleCallback?.(id);
    }
    const t = setTimeout(run, 350);
    return () => clearTimeout(t);
  }, [refreshCachedAudio]);

  const [downloadingAllAudio, setDownloadingAllAudio] = useState(false);
  const [audioDownloadProgress, setAudioDownloadProgress] = useState<{
    current: number;
    total: number;
    name: string;
  } | null>(null);
  const [audioDownloadStatusMsg, setAudioDownloadStatusMsg] = useState<string | null>(null);

  const totalAudioCount = APP_AUDIO_FILES.length;
  const cachedAudioCount = useMemo(
    () => APP_AUDIO_FILES.filter((a) => cachedTrackIds.includes(a.id)).length,
    [cachedTrackIds, totalAudioCount]
  );
  const isAllAudioCached = cachedAudioCount === totalAudioCount && totalAudioCount > 0;

  const playRequestCounter = useRef(0);
  const handleMusicEndedRef = useRef<() => void>(() => {});
  const pauseWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ensureMusicEl = useCallback(() => {
    if (!musicRef.current) {
      const a = new Audio();
      a.preload = 'metadata';
      a.loop = false;
      a.onended = () => {
        handleMusicEndedRef.current();
      };
      a.onstalled = () => {
        if (!musicWanted.current || settingsRef.current.musicEnabled === false) return;
        setTimeout(() => resumeMusicIfWantedRef.current(), 800);
      };
      a.onpause = () => {
        // Smartboard Android WebView / OS audio focus sometimes silently pauses BGM when SFX/Praise plays
        if (pauseWatchdogRef.current) clearTimeout(pauseWatchdogRef.current);
        pauseWatchdogRef.current = setTimeout(() => {
          if (
            musicWanted.current &&
            settingsRef.current.musicEnabled !== false &&
            musicRef.current === a &&
            a.paused &&
            !a.ended &&
            !synthMusicPlayer.getIsPlaying()
          ) {
            a.play().catch(() => {});
          }
        }, 650);
      };
      a.onerror = () => {
        if (!musicWanted.current) return;
        setTimeout(() => {
          if (musicWanted.current) {
            handleMusicEndedRef.current();
          }
        }, 900);
      };
      musicRef.current = a;
    }
    return musicRef.current;
  }, []);

  const resolveReadyTrackSync = useCallback((requestedId: string): { track: any; url: string | null } => {
    const requested = MEDIA.music.find((m) => m.id === requestedId) || MEDIA.music[0];
    const cachedSync = getLocalAudioUrlSync(requested.id);
    if (cachedSync) return { track: requested, url: cachedSync };
    if (requested.url.startsWith('/audio/')) return { track: requested, url: requested.url };
    return { track: requested, url: null };
  }, []);

  const startMusic = useCallback(
    async (id?: string) => {
      if (!id && settingsRef.current.musicEnabled === false) {
        return;
      }
      if (id && settingsRef.current.musicEnabled === false) {
        setSettings((s: any) => ({ ...s, musicEnabled: true }));
        settingsRef.current = { ...settingsRef.current, musicEnabled: true };
      }

      const requestedId = id || settingsRef.current.musicId;
      currentTrackIdRef.current = requestedId;
      musicWanted.current = true;
      const currentRequestId = ++playRequestCounter.current;

      synthMusicPlayer.stop();
      const a = ensureMusicEl();

      // 1. Resolve synchronously first (bundled /audio/*.mp3 or preloaded blob) so a.play() preserves user gesture on Smartboards!
      let { track: targetTrack, url: effectiveUrl } = resolveReadyTrackSync(requestedId);

      // 2. Only check IndexedDB asynchronously if track is an external URL not already in memory
      if (!effectiveUrl) {
        effectiveUrl = await getLocalAudioUrl(targetTrack.id);
      }

      if (!effectiveUrl) {
        const readyPool = MEDIA.music.filter(
          (m) => m.url.startsWith('/audio/') || cachedIdsRef.current.includes(m.id)
        );
        if (readyPool.length > 0) {
          targetTrack = readyPool[Math.floor(Math.random() * readyPool.length)];
          currentTrackIdRef.current = targetTrack.id;
          effectiveUrl =
            getLocalAudioUrlSync(targetTrack.id) ||
            (targetTrack.url.startsWith('/audio/') ? targetTrack.url : await getLocalAudioUrl(targetTrack.id));
        }
      }

      if (currentRequestId !== playRequestCounter.current || !musicWanted.current) {
        return;
      }

      if (!effectiveUrl) {
        try {
          a.pause();
        } catch (e) {}
        unlockAudioContext();
        synthMusicPlayer.setVolume(getEffectiveMusicVolume());
        synthMusicPlayer.play(targetTrack.id);
        setMusicPlaying(true);
        return;
      }

      const resolvedHref =
        effectiveUrl.startsWith('/') && typeof window !== 'undefined'
          ? `${window.location.origin}${effectiveUrl}`
          : effectiveUrl;
      if (a.src !== resolvedHref && a.src !== effectiveUrl) {
        a.src = effectiveUrl;
      }
      a.volume = getEffectiveMusicVolume();
      a.loop = (settingsRef.current as any).musicShuffle === false;
      a.onended = () => {
        handleMusicEndedRef.current();
      };
      a.onerror = () => {
        if (!musicWanted.current) return;
        unlockAudioContext();
        synthMusicPlayer.setVolume(getEffectiveMusicVolume());
        synthMusicPlayer.play(targetTrack.id);
        setMusicPlaying(true);
      };

      try {
        unlockAudioContext();
        await a.play();
        if (currentRequestId === playRequestCounter.current && musicWanted.current) {
          synthMusicPlayer.stop();
          setMusicPlaying(true);
        } else {
          a.pause();
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        if (currentRequestId === playRequestCounter.current && musicWanted.current) {
          if (err?.name === 'NotAllowedError') {
            // Browser blocked autoplay before first gesture — unlock listener will immediately resume on next tap
            setMusicPlaying(false);
            return;
          }
          unlockAudioContext();
          synthMusicPlayer.setVolume(getEffectiveMusicVolume());
          synthMusicPlayer.play(targetTrack.id);
          setMusicPlaying(true);
        }
      }
    },
    [ensureMusicEl, resolveReadyTrackSync, getEffectiveMusicVolume]
  );

  const resumeMusicIfWanted = useCallback(() => {
    if (!musicWanted.current || settingsRef.current.musicEnabled === false) return;
    if (synthMusicPlayer.getIsPlaying()) return;
    const a = musicRef.current;
    if (a && a.src) {
      if (a.paused && !a.ended) {
        a.play().then(() => {
          if (musicWanted.current) setMusicPlaying(true);
        }).catch(() => {});
      }
    } else {
      startMusic(currentTrackIdRef.current || settingsRef.current.musicId);
    }
  }, [startMusic]);

  useEffect(() => {
    resumeMusicIfWantedRef.current = resumeMusicIfWanted;
  }, [resumeMusicIfWanted]);

  // Global first-gesture audio unlocker & smartboard visibility recovery
  useEffect(() => {
    const handleUnlock = () => {
      // Only wake AudioContext on global gestures when background music is actively requested;
      // SFX/music buttons already unlock AudioContext on demand without stalling normal UI navigation taps.
      if (musicWanted.current && settingsRef.current.musicEnabled !== false) {
        unlockAudioContext();
        const a = musicRef.current;
        const htmlPlaying = Boolean(a && !a.paused && a.currentTime >= 0 && a.src);
        if (!htmlPlaying && !synthMusicPlayer.getIsPlaying()) {
          startMusic(currentTrackIdRef.current || settingsRef.current.musicId);
        }
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setTimeout(() => resumeMusicIfWanted(), 200);
      }
    };
    window.addEventListener('pointerdown', handleUnlock, { passive: true, capture: true });
    window.addEventListener('touchstart', handleUnlock, { passive: true, capture: true });
    window.addEventListener('keydown', handleUnlock, { passive: true, capture: true });
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.removeEventListener('pointerdown', handleUnlock, { capture: true } as any);
      window.removeEventListener('touchstart', handleUnlock, { capture: true } as any);
      window.removeEventListener('keydown', handleUnlock, { capture: true } as any);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [startMusic, resumeMusicIfWanted]);

  const playNextRandomMusic = useCallback(() => {
    if (!musicWanted.current) return;
    const currentId = currentTrackIdRef.current || settingsRef.current.musicId;
    // Always pick from locally bundled /audio/*.mp3 or already cached tracks so shuffle NEVER stalls on school Wi-Fi
    const readyTracks = MEDIA.music.filter(
      (m) => m.url.startsWith('/audio/') || cachedIdsRef.current.includes(m.id)
    );
    const sourcePool = readyTracks.length > 0 ? readyTracks : MEDIA.music;
    const candidates = sourcePool.filter((m) => m.id !== currentId);
    const pool = candidates.length > 0 ? candidates : sourcePool;
    const nextTrack = pool[Math.floor(Math.random() * pool.length)];

    if (nextTrack) {
      currentTrackIdRef.current = nextTrack.id;
      setSettings((s: any) => ({ ...s, musicId: nextTrack.id }));
      startMusic(nextTrack.id);
    }
  }, [startMusic]);

  const handleMusicEnded = useCallback(() => {
    if (!musicWanted.current) return;
    const isShuffle = (settingsRef.current as any).musicShuffle !== false;
    if (isShuffle) {
      playNextRandomMusic();
    } else {
      const a = musicRef.current;
      if (a && a.src) {
        a.currentTime = 0;
        a.play().catch(() => {
          startMusic(currentTrackIdRef.current);
        });
      } else {
        startMusic(currentTrackIdRef.current);
      }
    }
  }, [playNextRandomMusic, startMusic]);

  useEffect(() => {
    handleMusicEndedRef.current = handleMusicEnded;
  }, [handleMusicEnded]);

  // Default force = true so exiting any game cleanly clears musicWanted and stops ghost restarts
  const stopMusic = useCallback((force = true) => {
    playRequestCounter.current++;
    if (pauseWatchdogRef.current) {
      clearTimeout(pauseWatchdogRef.current);
      pauseWatchdogRef.current = null;
    }
    synthMusicPlayer.stop();
    const a = musicRef.current;
    if (a) {
      a.pause();
    }
    if (force) {
      musicWanted.current = false;
      setMusicPlaying(false);
    }
  }, []);

  const toggleMusic = useCallback(() => {
    if (musicWanted.current || musicPlaying) {
      setSettings((s: any) => ({ ...s, musicEnabled: false }));
      settingsRef.current = { ...settingsRef.current, musicEnabled: false };
      stopMusic(true);
    } else {
      setSettings((s: any) => ({ ...s, musicEnabled: true }));
      settingsRef.current = { ...settingsRef.current, musicEnabled: true };
      startMusic(settingsRef.current.musicId);
    }
  }, [musicPlaying, startMusic, stopMusic]);

  useEffect(() => {
    const vol = getEffectiveMusicVolume();
    synthMusicPlayer.setVolume(vol);
    const a = musicRef.current;
    if (a) {
      a.volume = vol;
      a.loop = settings.musicShuffle === false;
    }
    if (musicWanted.current && settings.musicId !== currentTrackIdRef.current) {
      startMusic(settings.musicId);
    }
  }, [settings.musicVolume, settings.musicId, settings.musicShuffle, startMusic, getEffectiveMusicVolume]);

  const downloadAllOfflineAudio = useCallback(async () => {
    if (downloadingAllAudio) return;
    setDownloadingAllAudio(true);
    setAudioDownloadStatusMsg(null);

    const currentIds = new Set(await getAllCachedAudioIds());
    let successCount = 0;
    const total = APP_AUDIO_FILES.length;

    for (let i = 0; i < total; i++) {
      const item: AppAudioItem = APP_AUDIO_FILES[i];
      if (currentIds.has(item.id)) {
        successCount++;
        continue;
      }

      setAudioDownloadProgress({
        current: i + 1,
        total,
        name: item.name.split('(')[0].trim(),
      });

      const ok = await cacheAudioTrack(item);
      if (ok) {
        currentIds.add(item.id);
        successCount++;
        const updatedList = Array.from(currentIds);
        setCachedTrackIds(updatedList);
        cachedIdsRef.current = updatedList;
      }
    }

    await refreshCachedAudio();
    setDownloadingAllAudio(false);
    setAudioDownloadProgress(null);
    setAudioDownloadStatusMsg(
      `تم حفظ كامل صوتيات التطبيق (${successCount}/${total}) محلياً! يعمل التطبيق الآن بدون استهلاك أي بيانات.`
    );

    if (musicWanted.current && synthMusicPlayer.getIsPlaying()) {
      startMusic(currentTrackIdRef.current);
    }

    setTimeout(() => {
      setAudioDownloadStatusMsg(null);
    }, 5000);
  }, [downloadingAllAudio, refreshCachedAudio, startMusic]);

  const settingsValue = useMemo<SettingsContextType>(
    () => ({
      settings,
      update,
      updateSettings: update,
      touchLocked,
      setTouchLocked,
      settingsOpen,
      openSettings,
      closeSettings,
    }),
    [settings, update, touchLocked, settingsOpen, openSettings, closeSettings]
  );

  const quizSessionValue = useMemo<QuizSessionContextType>(
    () => ({
      activeQuiz,
      setActiveQuiz,
      sessionStats,
      recordQuestionResult,
      resetSessionStats,
    }),
    [activeQuiz, setActiveQuiz, sessionStats, recordQuestionResult, resetSessionStats]
  );

  const audioValue = useMemo<AudioContextType>(
    () => ({
      playSfx,
      playPraise,
      stopPraise,
      praisePlaying,
      activePraiseIdx,
      playCasterPraise,
      startMusic,
      stopMusic,
      toggleMusic,
      setMusicDucked,
      sfxMuted,
      toggleSfx,
      shuffleMusic: playNextRandomMusic,
      musicPlaying,
      cachedTrackIds,
      refreshCachedAudio,
      cachedAudioTotalSize,
      downloadingAllAudio,
      audioDownloadProgress,
      audioDownloadStatusMsg,
      downloadAllOfflineAudio,
      isAllAudioCached,
      cachedAudioCount,
      totalAudioCount,
    }),
    [
      playSfx,
      playPraise,
      stopPraise,
      praisePlaying,
      activePraiseIdx,
      playCasterPraise,
      startMusic,
      stopMusic,
      toggleMusic,
      setMusicDucked,
      sfxMuted,
      toggleSfx,
      playNextRandomMusic,
      musicPlaying,
      cachedTrackIds,
      refreshCachedAudio,
      cachedAudioTotalSize,
      downloadingAllAudio,
      audioDownloadProgress,
      audioDownloadStatusMsg,
      downloadAllOfflineAudio,
      isAllAudioCached,
      cachedAudioCount,
      totalAudioCount,
    ]
  );

  return (
    <SettingsCtx.Provider value={settingsValue}>
      <QuizSessionCtx.Provider value={quizSessionValue}>
        <AudioCtx.Provider value={audioValue}>{children}</AudioCtx.Provider>
      </QuizSessionCtx.Provider>
    </SettingsCtx.Provider>
  );
}
