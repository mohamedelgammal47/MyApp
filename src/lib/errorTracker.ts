export type ErrorSource = 'manual' | 'runtime' | 'promise' | 'react' | 'api' | 'console';

export interface CapturedError {
  id: string;
  source: ErrorSource;
  message: string;
  stack?: string;
  route: string;
  details?: string;
  timestamp: string;
  count: number;
}

const STORAGE_KEY = 'qm_error_log_v1';
const MAX_ERRORS = 25;

let initialized = false;
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach(fn => {
    try {
      fn();
    } catch {
      // Ignore subscriber errors
    }
  });
}

function sanitizeText(raw: unknown, maxLen = 500): string {
  const s = String(raw ?? '')
    .replace(/data:[^;\s]+;base64,[A-Za-z0-9+/=]+/gi, '[data-url]')
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [redacted]')
    .replace(/AIza[0-9A-Za-z\-_]{20,}/g, '[redacted-key]')
    .trim();
  return s.length > maxLen ? `${s.slice(0, maxLen)}…` : s;
}

function trimStack(rawStack?: unknown): string | undefined {
  if (!rawStack) return undefined;
  const lines = String(rawStack)
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .slice(0, 6);
  if (!lines.length) return undefined;
  return sanitizeText(lines.join('\n'), 700);
}

function shouldIgnoreMessage(msg: string): boolean {
  if (!msg) return true;
  return /ResizeObserver loop|HMR|vite\/client|WebSocket|ChunkLoadError|Script error\.?$/i.test(msg);
}

function readStorage(): CapturedError[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStorage(items: CapturedError[]) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, MAX_ERRORS)));
  } catch {
    // Ignore storage quota errors
  }
}

export function getCapturedErrors(): CapturedError[] {
  return readStorage();
}

export function clearCapturedErrors() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  notifyListeners();
}

export function subscribeCapturedErrors(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function recordManualBugReport(description: string, area?: string) {
  const cleanDesc = sanitizeText(description, 800);
  if (!cleanDesc) return;
  recordCapturedError({
    source: 'manual',
    message: cleanDesc,
    details: area ? `القسم المبلغ عنه: ${sanitizeText(area, 120)}` : undefined,
  });
}

export function recordCapturedError(input: {
  source: ErrorSource;
  message: unknown;
  stack?: unknown;
  details?: unknown;
}) {
  if (typeof window === 'undefined') return;
  const cleanMsg = sanitizeText(input.message, input.source === 'manual' ? 800 : 450);
  if (input.source !== 'manual' && shouldIgnoreMessage(cleanMsg)) return;

  const route = `${window.location.pathname || '/'}${window.location.search || ''}`;
  const cleanStack = trimStack(input.stack);
  const cleanDetails = input.details ? sanitizeText(input.details, 280) : undefined;
  const now = new Date().toISOString();

  const existing = readStorage();
  const top = existing[0];

  // Collapse consecutive identical errors into a counter to keep the log clean
  if (top && top.message === cleanMsg && top.source === input.source && top.route === route) {
    const updated: CapturedError = {
      ...top,
      timestamp: now,
      count: (top.count || 1) + 1,
      stack: cleanStack || top.stack,
      details: cleanDetails || top.details,
    };
    writeStorage([updated, ...existing.slice(1)]);
    notifyListeners();
    return;
  }

  const entry: CapturedError = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    source: input.source,
    message: cleanMsg,
    stack: cleanStack,
    route,
    details: cleanDetails,
    timestamp: now,
    count: 1,
  };

  writeStorage([entry, ...existing].slice(0, MAX_ERRORS));
  notifyListeners();
}

export function initErrorTracker() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('error', event => {
    const err = event.error;
    recordCapturedError({
      source: 'runtime',
      message: err?.message || event.message || 'Unknown runtime error',
      stack: err?.stack,
      details: event.filename ? `${event.filename}:${event.lineno}:${event.colno}` : undefined,
    });
  });

  window.addEventListener('unhandledrejection', event => {
    const reason = event.reason;
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : JSON.stringify(reason || 'Unhandled promise rejection');
    recordCapturedError({
      source: 'promise',
      message: msg,
      stack: reason instanceof Error ? reason.stack : undefined,
    });
  });

  const origConsoleError = console.error;
  console.error = (...args: any[]) => {
    try {
      const firstErr = args.find(a => a instanceof Error);
      const text = args
        .map(a => (a instanceof Error ? a.message : typeof a === 'string' ? a : ''))
        .filter(Boolean)
        .join(' | ');
      if (text) {
        recordCapturedError({
          source: 'console',
          message: text,
          stack: firstErr?.stack,
        });
      }
    } catch {
      // Never break console.error
    }
    origConsoleError.apply(console, args);
  };
}

export function formatBugReportForRepair(userDescription?: string, userArea?: string): string {
  const errors = readStorage();
  const route = typeof window !== 'undefined' ? window.location.pathname : '/';
  const viewport = typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown';
  const generatedAt = new Date().toLocaleString('ar-EG');
  const cleanNote = sanitizeText(userDescription || '', 800);
  const cleanArea = sanitizeText(userArea || '', 120);

  if (errors.length === 0 && !cleanNote) {
    return [
      'تقرير فحص الأخطاء — لا توجد أخطاء مسجلة حالياً',
      `الصفحة الحالية: ${route}`,
      `حجم الشاشة: ${viewport}`,
      `الوقت: ${generatedAt}`,
    ].join('\n');
  }

  const lines: string[] = [
    `بلاغ خطأ / تقرير تشخيص التطبيق (${errors.length} سجل تقني):`,
    `الصفحة الحالية: ${route} | الشاشة: ${viewport} | التوقيت: ${generatedAt}`,
    '----------------------------------------',
  ];

  if (cleanNote) {
    lines.push('وصف المشكلة من المستخدم:');
    if (cleanArea) lines.push(`المكان / الميزة: ${cleanArea}`);
    lines.push(cleanNote);
    lines.push('----------------------------------------');
  }

  errors.forEach((e, idx) => {
    const sourceLabel = e.source === 'manual' ? 'بلاغ يدوي' : e.source;
    lines.push(
      `#${idx + 1} [${sourceLabel}]${e.count > 1 ? ` (تكرر ${e.count} مرات)` : ''} | المسار: ${e.route} | ${e.timestamp}`
    );
    lines.push(`الرسالة: ${e.message}`);
    if (e.details) lines.push(`التفاصيل: ${e.details}`);
    if (e.stack) lines.push(`التتبع:\n${e.stack}`);
    lines.push('----------------------------------------');
  });

  return lines.join('\n');
}
