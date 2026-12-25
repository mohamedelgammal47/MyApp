export interface ActiveGameSession {
  id: string;
  gameType: 'quiz' | 'monthly' | 'wheel' | 'speed' | 'crown' | 'ladder' | 'steal' | 'confidence' | 'tug' | 'castles' | 'vault' | 'hotseat' | 'auction' | 'formula3d' | 'daily-champion' | 'circle-connect' | 'student-circles' | 'queen-yara' | 'champions-arena';
  gameTitle: string;
  route: string;
  quiz: any;
  currentQuestionIndex: number;
  totalQuestions: number;
  players?: Array<{
    name: string;
    score: number;
    color?: string;
    lives?: number;
  }>;
  scoresSummary?: string;
  savedAt: number;
  customData?: any;
}

const STORAGE_KEY = 'qm_active_game_session';
const ACTIVE_QUIZ_KEY = 'qm_cached_active_quiz';

let lastCachedQuizSig = '';
let cachedSessionMem: ActiveGameSession | null | undefined = undefined;
let cachedQuizMem: any | null | undefined = undefined;
let pendingQuizWriteTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSessionWriteTimer: ReturnType<typeof setTimeout> | null = null;
let pendingSessionPayload: ActiveGameSession | null = null;

function flushSessionWrites() {
  if (pendingSessionWriteTimer) {
    clearTimeout(pendingSessionWriteTimer);
    pendingSessionWriteTimer = null;
  }
  if (pendingSessionPayload) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(pendingSessionPayload));
    } catch (e) {}
    pendingSessionPayload = null;
  }
  if (pendingQuizWriteTimer) {
    clearTimeout(pendingQuizWriteTimer);
    pendingQuizWriteTimer = null;
    try {
      if (cachedQuizMem) {
        localStorage.setItem(ACTIVE_QUIZ_KEY, JSON.stringify(cachedQuizMem));
      } else {
        localStorage.removeItem(ACTIVE_QUIZ_KEY);
      }
    } catch (e) {}
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushSessionWrites);
  window.addEventListener('beforeunload', flushSessionWrites);
}

export function saveActiveSession(session: Omit<ActiveGameSession, 'savedAt' | 'id'> & { id?: string }) {
  try {
    const fullSession: ActiveGameSession = {
      ...session,
      id: session.id || `${session.gameType}_${Date.now()}`,
      savedAt: Date.now(),
    };
    cachedSessionMem = fullSession;
    pendingSessionPayload = fullSession;
    if (pendingSessionWriteTimer) clearTimeout(pendingSessionWriteTimer);
    pendingSessionWriteTimer = setTimeout(() => {
      pendingSessionWriteTimer = null;
      if (pendingSessionPayload) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(pendingSessionPayload));
        } catch (e) {}
        pendingSessionPayload = null;
      }
    }, 60);

    if (session.quiz) {
      const sig = `${session.quiz.id || session.quiz.name || ''}:${session.quiz.questions?.length || 0}:${session.quiz.updatedAt || ''}`;
      if (sig !== lastCachedQuizSig) {
        lastCachedQuizSig = sig;
        setCachedActiveQuiz(session.quiz);
      }
    }
  } catch (e) {
    console.error('Failed to auto-save game session:', e);
  }
}

export function getActiveSession(): ActiveGameSession | null {
  try {
    if (cachedSessionMem === undefined) {
      const raw = localStorage.getItem(STORAGE_KEY);
      cachedSessionMem = raw ? (JSON.parse(raw) as ActiveGameSession) : null;
    }
    if (!cachedSessionMem) return null;

    // Sessions older than 24 hours are considered expired
    const maxAge = 24 * 60 * 60 * 1000;
    if (Date.now() - cachedSessionMem.savedAt > maxAge) {
      clearActiveSession();
      return null;
    }

    return cachedSessionMem;
  } catch (e) {
    cachedSessionMem = null;
    return null;
  }
}

export function clearActiveSession() {
  cachedSessionMem = null;
  pendingSessionPayload = null;
  if (pendingSessionWriteTimer) {
    clearTimeout(pendingSessionWriteTimer);
    pendingSessionWriteTimer = null;
  }
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (e) {}
}

export function getCachedActiveQuiz(): any | null {
  try {
    if (cachedQuizMem === undefined) {
      const raw = localStorage.getItem(ACTIVE_QUIZ_KEY);
      cachedQuizMem = raw ? JSON.parse(raw) : null;
    }
    return cachedQuizMem;
  } catch (e) {
    cachedQuizMem = null;
    return null;
  }
}

export function setCachedActiveQuiz(quiz: any) {
  cachedQuizMem = quiz || null;
  if (pendingQuizWriteTimer) clearTimeout(pendingQuizWriteTimer);
  // Defer JSON.stringify + localStorage write off the synchronous click/navigation frame
  pendingQuizWriteTimer = setTimeout(() => {
    pendingQuizWriteTimer = null;
    try {
      if (cachedQuizMem) {
        localStorage.setItem(ACTIVE_QUIZ_KEY, JSON.stringify(cachedQuizMem));
      } else {
        localStorage.removeItem(ACTIVE_QUIZ_KEY);
      }
    } catch (e) {}
  }, 40);
}
