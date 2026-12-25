import { useState, useEffect, useCallback, useRef } from 'react';
import { collection, onSnapshot, query, limit } from 'firebase/firestore';
import { firestore } from './firebase';
import {
  db,
  onTableChange,
  setLocalTableData,
  getLocalTableData,
  getDeletedIds,
  ensureTableHydratedFromIdb,
  isTableIdbHydrated,
  mergeTableRecords,
  syncCloudToLocal,
} from './db';

function sortAndFilter<T>(rawItems: any[], options: { filters?: any; order?: string; limit?: number } = {}): T[] {
  const hasFilters = Boolean(options.filters && Object.values(options.filters).some(v => v !== undefined));
  let items = hasFilters
    ? rawItems.filter(item => {
        for (const [key, value] of Object.entries(options.filters)) {
          if (value === undefined) continue;
          if (typeof value === 'object' && value !== null && 'in' in value) {
            const inArr = (value as { in: any[] }).in;
            if (Array.isArray(inArr) && inArr.length > 0 && !inArr.includes(item[key])) {
              return false;
            }
          } else if (item[key] !== value) {
            return false;
          }
        }
        return true;
      })
    : rawItems;

  if (options.order) {
    const desc = options.order.startsWith('-');
    const field = desc ? options.order.substring(1) : options.order;
    items = [...items].sort((a, b) => {
      const valA = a[field] || '';
      const valB = b[field] || '';
      if (valA === valB) return 0;
      if (desc) return valA > valB ? -1 : 1;
      return valA > valB ? 1 : -1;
    });
  }

  if (options.limit && options.limit > 0 && items.length > options.limit) {
    items = items.slice(0, options.limit);
  }

  return items as T[];
}

// Shared warm subscription registry per table:
// Keeps Firestore onSnapshot alive for a 90s grace window across route switches so navigating
// Home <-> Saved <-> Games <-> Monthly <-> Bank renders instantly in <1ms without tearing down & re-fetching.
interface SharedTableSubscription {
  items: any[];
  hydrated: boolean;
  serverHydrated: boolean;
  maxDocs: number;
  listeners: Set<(items: any[], hydrated: boolean) => void>;
  unsubLocal: () => void;
  unsubCloud: (() => void) | null;
  teardownTimer: ReturnType<typeof setTimeout> | null;
}

const sharedTableSubs = new Map<string, SharedTableSubscription>();
const IDLE_TEARDOWN_MS = 90_000;

function recordsDiffer(merged: any[], local: any[]): boolean {
  if (merged.length !== local.length) return true;
  for (let i = 0; i < merged.length; i++) {
    const m = merged[i];
    const l = local[i];
    if (
      !l ||
      String(m.id) !== String(l.id) ||
      (m.updatedAt || m.createdAt || '') !== (l.updatedAt || l.createdAt || '') ||
      (m.cloudSyncedAt || '') !== (l.cloudSyncedAt || '') ||
      (m.questions?.length || 0) !== (l.questions?.length || 0)
    ) {
      return true;
    }
  }
  return false;
}

function attachCloudListener(entry: SharedTableSubscription, table: string, desiredLimit: number) {
  if (entry.unsubCloud) {
    entry.unsubCloud();
    entry.unsubCloud = null;
  }
  entry.maxDocs = desiredLimit;
  const notifyAll = () => {
    entry.listeners.forEach(fn => fn(entry.items, entry.hydrated));
  };

  try {
    const colRef =
      desiredLimit > 0 && desiredLimit < 10000
        ? query(collection(firestore, table), limit(desiredLimit))
        : collection(firestore, table);
    entry.unsubCloud = onSnapshot(
      colRef,
      snapshot => {
        const deleted = getDeletedIds(table);
        const cloudItems: any[] = [];
        snapshot.forEach(d => {
          if (!deleted.has(String(d.id))) {
            cloudItems.push({ id: d.id, ...d.data() });
          }
        });

        const local = getLocalTableData(table).filter(item => item && item.id && !deleted.has(String(item.id)));
        const merged = mergeTableRecords(cloudItems, local, deleted);

        if (recordsDiffer(merged, local)) {
          setLocalTableData(table, merged);
        }

        entry.items = merged;
        if (!snapshot.metadata.fromCache) {
          entry.serverHydrated = true;
          entry.hydrated = true;
        } else if (merged.length > 0 || (typeof navigator !== 'undefined' && !navigator.onLine)) {
          entry.hydrated = true;
        }
        // Note: if snapshot.metadata.fromCache && merged.length === 0 && online,
        // keep entry.hydrated as-is while syncCloudToLocal / server snapshot finishes!
        notifyAll();
      },
      error => {
        console.warn(`Realtime snapshot notice for ${table}:`, error);
        if (entry.items.length > 0 || isTableIdbHydrated(table)) {
          entry.hydrated = true;
        }
        notifyAll();
      }
    );
  } catch (e) {
    console.warn(`Realtime listener init notice for ${table}:`, e);
    entry.hydrated = true;
  }
}

function acquireSharedTable(table: string, requestedLimit?: number): SharedTableSubscription {
  const desiredLimit = requestedLimit && requestedLimit > 0 ? requestedLimit : 200;
  const existing = sharedTableSubs.get(table);

  if (existing) {
    if (existing.teardownTimer) {
      clearTimeout(existing.teardownTimer);
      existing.teardownTimer = null;
    }
    if (desiredLimit > existing.maxDocs) {
      attachCloudListener(existing, table, desiredLimit);
    }
    if (!existing.serverHydrated && (typeof navigator === 'undefined' || navigator.onLine)) {
      void syncCloudToLocal(table).finally(() => {
        existing.serverHydrated = true;
        existing.hydrated = true;
        existing.items = getLocalTableData(table);
        existing.listeners.forEach(fn => fn(existing.items, existing.hydrated));
      });
    }
    return existing;
  }

  const initialLocal = getLocalTableData(table);
  const entry: SharedTableSubscription = {
    items: initialLocal,
    hydrated: initialLocal.length > 0,
    serverHydrated: false,
    maxDocs: desiredLimit,
    listeners: new Set(),
    unsubLocal: () => {},
    unsubCloud: null,
    teardownTimer: null,
  };

  const notifyAll = () => {
    entry.listeners.forEach(fn => fn(entry.items, entry.hydrated));
  };

  entry.unsubLocal = onTableChange(changedTable => {
    if (changedTable === table) {
      entry.items = getLocalTableData(table);
      if (entry.items.length > 0 || entry.serverHydrated) {
        entry.hydrated = true;
      }
      notifyAll();
    }
  });

  attachCloudListener(entry, table, desiredLimit);
  sharedTableSubs.set(table, entry);

  // Hydrate from high-capacity IndexedDB first, then pull fresh server state for cross-browser parity
  void ensureTableHydratedFromIdb(table).then(idbItems => {
    if (idbItems.length > 0) {
      entry.items = idbItems;
      entry.hydrated = true;
      notifyAll();
    }
    return syncCloudToLocal(table).finally(() => {
      entry.serverHydrated = true;
      entry.hydrated = true;
      entry.items = getLocalTableData(table);
      notifyAll();
    });
  });

  return entry;
}

function releaseSharedTable(table: string, listener: (items: any[], hydrated: boolean) => void) {
  const sub = sharedTableSubs.get(table);
  if (!sub) return;
  sub.listeners.delete(listener);
  if (sub.listeners.size === 0 && !sub.teardownTimer) {
    sub.teardownTimer = setTimeout(() => {
      const current = sharedTableSubs.get(table);
      if (current && current.listeners.size === 0) {
        current.unsubLocal();
        if (current.unsubCloud) current.unsubCloud();
        sharedTableSubs.delete(table);
      }
    }, IDLE_TEARDOWN_MS);
  }
}

export function useLive<T = any>(table: string, options: { filters?: any; order?: string; limit?: number } = {}) {
  const initialSnapshot = useRef<{ items: T[]; hydrated: boolean } | null>(null);
  if (!initialSnapshot.current) {
    const existing = sharedTableSubs.get(table);
    const raw = existing ? existing.items : getLocalTableData(table);
    initialSnapshot.current = {
      items: sortAndFilter<T>(raw, options),
      hydrated: existing ? existing.hydrated : raw.length > 0,
    };
  }

  const [data, setData] = useState<T[]>(initialSnapshot.current.items);
  const [loading, setLoading] = useState<boolean>(!initialSnapshot.current.hydrated);
  const [syncing, setSyncing] = useState<boolean>(false);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const refresh = useCallback(async () => {
    setSyncing(true);
    try {
      const items = await db.select(table, optionsRef.current.filters || {}, {
        order: optionsRef.current.order,
        limit: optionsRef.current.limit,
      });
      setData(items as T[]);
    } catch (e) {
      console.error(`Error querying ${table} in useLive:`, e);
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, [table]);

  useEffect(() => {
    const sub = acquireSharedTable(table, optionsRef.current.limit);
    const listener = (items: any[], hydrated: boolean) => {
      setData(sortAndFilter<T>(items, optionsRef.current));
      if (hydrated) setLoading(false);
    };
    sub.listeners.add(listener);

    if (sub.hydrated || sub.items.length > 0) {
      setData(sortAndFilter<T>(sub.items, optionsRef.current));
      if (sub.hydrated) setLoading(false);
    }

    return () => {
      releaseSharedTable(table, listener);
    };
  }, [table]);

  return { data, loading, syncing, refresh };
}
