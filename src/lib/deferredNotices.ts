export type DeferredNoticeKind = 'sync_fail' | 'image_fail' | 'dedupe_removed';

export interface DeferredNoticesState {
  syncFail: number;
  imageFail: number;
  dedupeRemoved: number;
}

export interface DeferredNoticesSummary extends DeferredNoticesState {
  total: number;
}

const STORAGE_KEY = 'qm_deferred_notices_v1';
const listeners = new Set<() => void>();

let memState: DeferredNoticesState | null = null;

function readState(): DeferredNoticesState {
  if (memState) return memState;
  try {
    let raw: string | null = null;
    if (typeof localStorage !== 'undefined') {
      raw = localStorage.getItem(STORAGE_KEY);
    }
    if (!raw && typeof sessionStorage !== 'undefined') {
      raw = sessionStorage.getItem(STORAGE_KEY);
      if (raw && typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem(STORAGE_KEY, raw);
        } catch {}
      }
    }
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        memState = {
          syncFail: Math.max(0, Number(parsed.syncFail) || 0),
          imageFail: Math.max(0, Number(parsed.imageFail) || 0),
          dedupeRemoved: Math.max(0, Number(parsed.dedupeRemoved) || 0),
        };
        return memState;
      }
    }
  } catch {}
  memState = { syncFail: 0, imageFail: 0, dedupeRemoved: 0 };
  return memState;
}

function writeState(next: DeferredNoticesState) {
  memState = next;
  const serialized = JSON.stringify(next);
  try {
    if (typeof localStorage !== 'undefined') {
      if (next.syncFail === 0 && next.imageFail === 0 && next.dedupeRemoved === 0) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, serialized);
      }
    }
  } catch {}
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (next.syncFail === 0 && next.imageFail === 0 && next.dedupeRemoved === 0) {
        sessionStorage.removeItem(STORAGE_KEY);
      } else {
        sessionStorage.setItem(STORAGE_KEY, serialized);
      }
    }
  } catch {}
  listeners.forEach(fn => {
    try {
      fn();
    } catch {}
  });
}

/**
 * Records a non-interrupting technical event silently to be surfaced ONLY after gameplay,
 * or inside Bank / Settings management screens.
 * Never displays toasts, alerts, or banners during active gameplay.
 */
export function recordDeferredNotice(kind: DeferredNoticeKind, count = 1): void {
  const safeCount = Math.max(1, Math.floor(Number(count) || 1));
  const curr = readState();
  if (kind === 'sync_fail') {
    writeState({ ...curr, syncFail: curr.syncFail + safeCount });
  } else if (kind === 'image_fail') {
    writeState({ ...curr, imageFail: curr.imageFail + safeCount });
  } else if (kind === 'dedupe_removed') {
    writeState({ ...curr, dedupeRemoved: curr.dedupeRemoved + safeCount });
  }
}

export function getDeferredNoticesSummary(): DeferredNoticesSummary {
  const s = readState();
  return {
    ...s,
    total: s.syncFail + s.imageFail + s.dedupeRemoved,
  };
}

export function clearDeferredSyncNotices(): void {
  const curr = readState();
  if (curr.syncFail === 0) return;
  writeState({ ...curr, syncFail: 0 });
}

export function clearDeferredNotices(): void {
  writeState({ syncFail: 0, imageFail: 0, dedupeRemoved: 0 });
}

export function subscribeDeferredNotices(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
