// Real-time Cloud Sync Database Engine (Firebase Firestore + High-Capacity IndexedDB + Fast Memory Cache)
import {
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  getDocsFromServer,
  deleteDoc,
  writeBatch,
  getDocFromServer,
  query,
  limit,
} from 'firebase/firestore';
import { firestore } from './firebase';
import { recordDeferredNotice, clearDeferredSyncNotices } from './deferredNotices';
import { readTableFromIdb, writeTableToIdb } from './localTableIdb';

const DB_PREFIX = 'qm_table_';
const DELETED_PREFIX = 'qm_deleted_';
const LS_MIRROR_CHAR_LIMIT = 1_500_000;
const dbListeners = new Set<(table: string) => void>();

export interface CloudSyncResult {
  table: string;
  synced: number;
  failed: number;
  pending: number;
  offline: boolean;
  error?: string;
}

export interface ConfirmedWriteResult {
  rows: any[];
  localSaved: boolean;
  cloudSynced: boolean;
  cloudFailed: number;
  pending: number;
  errorMessage?: string;
}

// Test Firestore connection on boot
async function testFirestoreConnection() {
  try {
    await getDocFromServer(doc(firestore, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn('Firestore offline notice. Using persistent cache.');
    }
  }
}
if (typeof window !== 'undefined') {
  testFirestoreConnection();
}

export function emitChange(table: string) {
  dbListeners.forEach(fn => {
    try {
      fn(table);
    } catch {}
  });
}

export function onTableChange(callback: (table: string) => void) {
  dbListeners.add(callback);
  return () => {
    dbListeners.delete(callback);
  };
}

// Hot in-memory caches for instant 0ms UI navigation reads
const memoryTableCache = new Map<string, any[]>();
const memoryDeletedCache = new Map<string, Set<string>>();
const pendingLocalMirrorWrites = new Map<string, any[]>();
let tableWriteTimer: ReturnType<typeof setTimeout> | null = null;

// IndexedDB hydration tracking
const hydratedFromIdbTables = new Set<string>();
const idbHydrationPromises = new Map<string, Promise<any[]>>();
const inFlightIdbWrites = new Map<string, Promise<boolean>>();

let localStorageQuotaExceeded = false;
const storageQuotaListeners = new Set<(exceeded: boolean) => void>();

export function hasLocalStorageQuotaWarning(): boolean {
  return localStorageQuotaExceeded;
}

export function onStorageQuotaWarning(cb: (exceeded: boolean) => void): () => void {
  storageQuotaListeners.add(cb);
  return () => {
    storageQuotaListeners.delete(cb);
  };
}

function setQuotaWarningState(exceeded: boolean) {
  if (localStorageQuotaExceeded !== exceeded) {
    localStorageQuotaExceeded = exceeded;
    storageQuotaListeners.forEach(fn => fn(exceeded));
  }
}

function isQuotaError(e: any): boolean {
  const name = String(e?.name || '');
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    e?.code === 22 ||
    e?.code === 1014
  );
}

function stripHeavyMediaForLsMirror(row: any): any {
  if (!row || typeof row !== 'object') return row;
  if (typeof row.imageUrl === 'string' && row.imageUrl.startsWith('data:') && row.imageUrl.length > 8192) {
    const { imageUrl: _img, ...rest } = row;
    return rest;
  }
  return row;
}

function tryMirrorTableToLocalStorage(table: string, clean: any[]): boolean {
  if (typeof localStorage === 'undefined') return true;
  try {
    const mirrorRows = table === 'question_bank' ? clean.map(stripHeavyMediaForLsMirror) : clean;
    const json = JSON.stringify(mirrorRows);

    // Keep question_bank out of ~5MB localStorage when it grows large so quizzes & settings never starve;
    // full durable local persistence lives in IndexedDB.
    if (table === 'question_bank' && json.length > LS_MIRROR_CHAR_LIMIT) {
      try {
        localStorage.removeItem(DB_PREFIX + table);
      } catch {}
      return true;
    }

    localStorage.setItem(DB_PREFIX + table, json);
    return true;
  } catch (e: any) {
    if (isQuotaError(e)) {
      if (table === 'question_bank') {
        try {
          localStorage.removeItem(DB_PREFIX + 'question_bank');
        } catch {}
        return false;
      }
      // If saving quizzes hit quota because question_bank mirror was using space, evict question_bank LS mirror and retry
      try {
        localStorage.removeItem(DB_PREFIX + 'question_bank');
        localStorage.setItem(DB_PREFIX + table, JSON.stringify(clean));
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

async function persistTableToIdbAndMirror(table: string, clean: any[]): Promise<boolean> {
  const prevWrite = inFlightIdbWrites.get(table) || Promise.resolve(true);
  const runWrite = prevWrite.then(async () => {
    const idbOk = await writeTableToIdb(table, clean);
    const lsOk = tryMirrorTableToLocalStorage(table, clean);
    if (idbOk) {
      setQuotaWarningState(false);
      return true;
    }
    if (!lsOk) {
      setQuotaWarningState(true);
      return false;
    }
    setQuotaWarningState(false);
    return true;
  });
  inFlightIdbWrites.set(table, runWrite);
  return runWrite;
}

function flushPendingMirrorWritesSync(targetTable?: string) {
  if (!targetTable && tableWriteTimer) {
    clearTimeout(tableWriteTimer);
    tableWriteTimer = null;
  }
  if (pendingLocalMirrorWrites.size === 0) return;

  const entries = targetTable
    ? pendingLocalMirrorWrites.has(targetTable)
      ? ([[targetTable, pendingLocalMirrorWrites.get(targetTable)!]] as [string, any[]][])
      : []
    : Array.from(pendingLocalMirrorWrites.entries());

  for (const [tbl, rows] of entries) {
    pendingLocalMirrorWrites.delete(tbl);
    void persistTableToIdbAndMirror(tbl, rows);
  }
}

export async function flushLocalStorageNow(table?: string): Promise<void> {
  flushPendingMirrorWritesSync(table);
  if (table) {
    const pending = inFlightIdbWrites.get(table);
    if (pending) await pending;
    return;
  }
  await Promise.all(Array.from(inFlightIdbWrites.values()));
}

function scheduleTablePersist(table: string, clean: any[]) {
  pendingLocalMirrorWrites.set(table, clean);
  if (tableWriteTimer) clearTimeout(tableWriteTimer);
  tableWriteTimer = setTimeout(() => flushPendingMirrorWritesSync(), 60);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => flushPendingMirrorWritesSync());
  window.addEventListener('beforeunload', () => flushPendingMirrorWritesSync());
}

// Local storage caching helpers (memory-first O(1) reads)
export function getDeletedIds(table: string): Set<string> {
  const cached = memoryDeletedCache.get(table);
  if (cached) return new Set(cached);
  try {
    const raw = localStorage.getItem(DELETED_PREFIX + table);
    if (raw) {
      const parsed = new Set<string>(JSON.parse(raw));
      memoryDeletedCache.set(table, parsed);
      return new Set(parsed);
    }
  } catch {}
  const empty = new Set<string>();
  memoryDeletedCache.set(table, empty);
  return new Set();
}

export function recordDeletedId(table: string, id: string | number) {
  try {
    const set = getDeletedIds(table);
    set.add(String(id));
    const arr = Array.from(set).slice(-5000);
    memoryDeletedCache.set(table, new Set(arr));
    localStorage.setItem(DELETED_PREFIX + table, JSON.stringify(arr));
  } catch {}
}

export function unmarkDeletedId(table: string, id: string | number) {
  try {
    const set = getDeletedIds(table);
    if (set.has(String(id))) {
      set.delete(String(id));
      memoryDeletedCache.set(table, new Set(set));
      localStorage.setItem(DELETED_PREFIX + table, JSON.stringify(Array.from(set)));
    }
  } catch {}
}

function readLocalStorageRawTable(table: string, deleted: Set<string>): any[] {
  try {
    const raw = localStorage.getItem(DB_PREFIX + table);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter(item => item && item.id && !deleted.has(String(item.id)));
      }
    }
  } catch (e) {
    console.error(`Error reading local table ${table}`, e);
  }
  return [];
}

function recordCompletenessScore(item: any): number {
  if (!item || typeof item !== 'object') return 0;
  let score = 0;
  for (const [k, v] of Object.entries(item)) {
    if (v === undefined || v === null || v === '') continue;
    if (k === 'questions' && Array.isArray(v)) {
      score += v.length * 10;
    } else if (Array.isArray(v)) {
      score += v.length + 1;
    } else {
      score += 1;
    }
  }
  return score;
}

function getRecordTimestamp(item: any): string {
  if (!item || typeof item !== 'object') return '';
  return String(item.updatedAt || item.createdAt || '');
}

function mergeTwoRecords(primary: any, secondary: any, preferPrimaryIfCloudMissingFromSecondary = false): any {
  const tsPrimary = getRecordTimestamp(primary);
  const tsSecondary = getRecordTimestamp(secondary);

  let winner = primary;
  let loser = secondary;

  if (tsSecondary && (!tsPrimary || tsSecondary > tsPrimary)) {
    winner = secondary;
    loser = primary;
  } else if (tsPrimary === tsSecondary) {
    const scorePrimary = recordCompletenessScore(primary);
    const scoreSecondary = recordCompletenessScore(secondary);
    if (scoreSecondary > scorePrimary) {
      winner = secondary;
      loser = primary;
    }
  }

  // Keep optional imageUrl from loser if winner dropped oversized base64 during LS mirror or cloud sanitize
  const merged: any = { ...winner };
  if (!merged.imageUrl && typeof loser.imageUrl === 'string' && loser.imageUrl) {
    merged.imageUrl = loser.imageUrl;
  }
  // Preserve cloudSyncedAt when primary is cloud and timestamp didn't advance past it
  if (primary?.cloudSyncedAt && (!tsSecondary || tsPrimary >= tsSecondary)) {
    merged.cloudSyncedAt = primary.cloudSyncedAt;
  } else if (preferPrimaryIfCloudMissingFromSecondary && winner === primary && primary?.cloudSyncedAt) {
    merged.cloudSyncedAt = primary.cloudSyncedAt;
  }
  return merged;
}

/**
 * Non-destructive record merge across two sources (e.g. cloud + local, or IDB + localStorage).
 * - Deleted tombstones are always excluded.
 * - Conflicts resolve by newest `updatedAt`, then field completeness.
 * - Local records absent from a partial/cached cloud snapshot are NEVER silently deleted.
 */
export function mergeTableRecords(
  primaryItems: any[],
  secondaryItems: any[],
  deletedSet: Set<string>,
  options: { markMissingSyncedLocalDirty?: boolean } = {}
): any[] {
  const map = new Map<string, any>();

  for (const item of primaryItems) {
    if (!item || !item.id) continue;
    const strId = String(item.id);
    if (deletedSet.has(strId)) continue;
    const prev = map.get(strId);
    map.set(strId, prev ? mergeTwoRecords(item, prev, true) : item);
  }

  for (const item of secondaryItems) {
    if (!item || !item.id) continue;
    const strId = String(item.id);
    if (deletedSet.has(strId)) continue;
    const existing = map.get(strId);
    if (existing) {
      map.set(strId, mergeTwoRecords(existing, item, true));
    } else if (options.markMissingSyncedLocalDirty && item.cloudSyncedAt) {
      // Confirmed absent from full server pull (and not tombstoned): keep safely and re-queue for cloud upload
      const { cloudSyncedAt: _cleared, ...dirtyCopy } = item;
      map.set(strId, dirtyCopy);
    } else {
      map.set(strId, item);
    }
  }

  return Array.from(map.values());
}

export function isTableIdbHydrated(table: string): boolean {
  return hydratedFromIdbTables.has(table);
}

/**
 * Hydrates `memoryTableCache[table]` from IndexedDB and merges non-destructively
 * with any data in `localStorage` or already in memory.
 */
export async function ensureTableHydratedFromIdb(table: string): Promise<any[]> {
  if (hydratedFromIdbTables.has(table)) {
    return getLocalTableData(table);
  }
  const existingPromise = idbHydrationPromises.get(table);
  if (existingPromise) return existingPromise;

  const p = (async () => {
    try {
      const deleted = getDeletedIds(table);
      const lsRows = readLocalStorageRawTable(table, deleted);
      const currentMem = memoryTableCache.get(table) || lsRows;
      const idbRows = await readTableFromIdb(table);

      if (idbRows && Array.isArray(idbRows)) {
        const cleanIdb = idbRows.filter(item => item && item.id && !deleted.has(String(item.id)));
        const merged = mergeTableRecords(cleanIdb, currentMem, deleted);
        const changed =
          merged.length !== currentMem.length ||
          cleanIdb.length !== merged.length;

        memoryTableCache.set(table, merged);
        hydratedFromIdbTables.add(table);

        // Migrate missing/newer records from LS/RAM into IDB cleanly
        if (merged.length !== cleanIdb.length || changed) {
          void persistTableToIdbAndMirror(table, merged);
        }
        if (merged.length !== currentMem.length || merged.length > 0) {
          emitChange(table);
        }
        return merged;
      }

      // First boot migration: seed IDB from existing localStorage if IDB is empty
      hydratedFromIdbTables.add(table);
      const clean = currentMem.filter(item => item && item.id && !deleted.has(String(item.id)));
      memoryTableCache.set(table, clean);
      if (clean.length > 0) {
        await writeTableToIdb(table, clean);
      }
      return clean;
    } catch {
      hydratedFromIdbTables.add(table);
      return getLocalTableData(table);
    } finally {
      idbHydrationPromises.delete(table);
    }
  })();

  idbHydrationPromises.set(table, p);
  return p;
}

if (typeof window !== 'undefined') {
  void ensureTableHydratedFromIdb('quizzes');
  void ensureTableHydratedFromIdb('question_bank');
}

export function getLocalTableData(table: string): any[] {
  const deleted = memoryDeletedCache.get(table) || getDeletedIds(table);
  const cached = memoryTableCache.get(table);
  if (cached) {
    if (deleted.size === 0) return cached;
    return cached.filter(item => item && item.id && !deleted.has(String(item.id)));
  }
  const clean = readLocalStorageRawTable(table, deleted);
  memoryTableCache.set(table, clean);
  if (typeof window !== 'undefined' && !hydratedFromIdbTables.has(table)) {
    void ensureTableHydratedFromIdb(table);
  }
  return clean;
}

export function setLocalTableData(table: string, data: any[]) {
  const deleted = memoryDeletedCache.get(table) || getDeletedIds(table);
  const clean = Array.isArray(data) ? data.filter(item => item && item.id && !deleted.has(String(item.id))) : [];
  memoryTableCache.set(table, clean);
  scheduleTablePersist(table, clean);
}

async function setLocalTableDataDurable(table: string, data: any[]): Promise<boolean> {
  const deleted = memoryDeletedCache.get(table) || getDeletedIds(table);
  const clean = Array.isArray(data) ? data.filter(item => item && item.id && !deleted.has(String(item.id))) : [];
  memoryTableCache.set(table, clean);
  pendingLocalMirrorWrites.delete(table);
  return persistTableToIdbAndMirror(table, clean);
}

let _idCounter = 0;
function generateId(table: string) {
  return `${table}_${Date.now()}_${_idCounter++}_${Math.random().toString(36).substring(2, 7)}`;
}

function sanitizeForFirestore(val: any): any {
  if (val === null || val === undefined) return null;
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : null;
  }
  if (typeof val === 'string') {
    // Allow reasonable base64 diagrams up to ~200KB; omit oversized media cleanly as null
    if (val.startsWith('data:') && val.length > 204800) {
      recordDeferredNotice('image_fail', 1);
      return null;
    }
    return val;
  }
  if (Array.isArray(val)) {
    return val.map(sanitizeForFirestore);
  }
  if (typeof val === 'object') {
    const res: any = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined && typeof v !== 'function') {
        res[k] = sanitizeForFirestore(v);
      }
    }
    return res;
  }
  return val;
}

const lastTombstoneSyncAt = new Map<string, number>();
const TOMBSTONE_SYNC_TTL_MS = 60_000;

export async function syncCloudTombstones(table: string = 'quizzes', force = false): Promise<Set<string>> {
  const set = getDeletedIds(table);
  const now = Date.now();
  if (!force && now - (lastTombstoneSyncAt.get(table) || 0) < TOMBSTONE_SYNC_TTL_MS) {
    return set;
  }
  try {
    const colRef = query(collection(firestore, 'deleted_records'), limit(2000));
    const qSnap = await getDocsFromServer(colRef).catch(() => getDocs(colRef));
    lastTombstoneSyncAt.set(table, now);
    let changed = false;
    qSnap.forEach(d => {
      const data = d.data();
      if (data && data.table === table && data.recordId) {
        const id = String(data.recordId);
        if (!set.has(id)) {
          set.add(id);
          changed = true;
        }
      }
    });

    if (changed) {
      const arr = Array.from(set).slice(-5000);
      memoryDeletedCache.set(table, new Set(arr));
      try {
        localStorage.setItem(DELETED_PREFIX + table, JSON.stringify(arr));
      } catch {}

      const local = getLocalTableData(table);
      const clean = local.filter(item => item && item.id && !set.has(String(item.id)));
      if (clean.length !== local.length) {
        await setLocalTableDataDurable(table, clean);
        emitChange(table);
      }
    }
  } catch {
    // silent offline fallback
  }
  return set;
}

async function markLocalRecordsSynced(table: string, ids: string[], syncedAt: string): Promise<void> {
  if (ids.length === 0) return;
  const idSet = new Set(ids.map(String));
  const current = getLocalTableData(table);
  let changed = false;
  const next = current.map(item => {
    if (item && idSet.has(String(item.id))) {
      changed = true;
      return { ...item, cloudSyncedAt: syncedAt };
    }
    return item;
  });
  if (changed) {
    await setLocalTableDataDurable(table, next);
    emitChange(table);
  }
}

function estimateJsonSize(obj: any): number {
  try {
    return JSON.stringify(obj).length;
  } catch {
    return 4096;
  }
}

/**
 * Splits records into safe Firestore writeBatches (max 200 docs and max ~2.5MB serialized per batch).
 * Commits each batch, immediately marks synced records in IndexedDB/RAM and calls emitChange(table),
 * and falls back to smaller sub-chunks / individual writes if a batch fails.
 */
async function syncRecordsToCloud(
  table: string,
  records: any[],
  merge = true
): Promise<CloudSyncResult> {
  if (records.length === 0) {
    return { table, synced: 0, failed: 0, pending: getPendingCloudSyncCount(table), offline: false };
  }
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      table,
      synced: 0,
      failed: records.length,
      pending: getPendingCloudSyncCount(table),
      offline: true,
    };
  }

  const MAX_DOCS_PER_BATCH = 200;
  const MAX_BYTES_PER_BATCH = 2_500_000;

  const chunks: { row: any; sanitized: any; syncedAt: string }[][] = [];
  let currentChunk: { row: any; sanitized: any; syncedAt: string }[] = [];
  let currentBytes = 0;

  const batchTimestamp = new Date().toISOString();
  for (const row of records) {
    if (!row || !row.id) continue;
    const sanitized = sanitizeForFirestore({ ...row, cloudSyncedAt: batchTimestamp });
    const size = estimateJsonSize(sanitized);
    if (
      currentChunk.length > 0 &&
      (currentChunk.length >= MAX_DOCS_PER_BATCH || currentBytes + size > MAX_BYTES_PER_BATCH)
    ) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentBytes = 0;
    }
    currentChunk.push({ row, sanitized, syncedAt: batchTimestamp });
    currentBytes += size;
  }
  if (currentChunk.length > 0) chunks.push(currentChunk);

  let synced = 0;
  let failed = 0;
  let lastError: string | undefined;

  for (const chunk of chunks) {
    try {
      const batch = writeBatch(firestore);
      for (const entry of chunk) {
        const docRef = doc(firestore, table, String(entry.row.id));
        if (merge) {
          batch.set(docRef, entry.sanitized, { merge: true });
        } else {
          batch.set(docRef, entry.sanitized);
        }
      }
      await batch.commit();
      const ids = chunk.map(c => String(c.row.id));
      await markLocalRecordsSynced(table, ids, batchTimestamp);
      synced += ids.length;
    } catch (batchErr: any) {
      lastError = batchErr?.message || String(batchErr);
      // Fallback: try individual setDoc calls so one bad record never blocks others
      const okIds: string[] = [];
      for (const entry of chunk) {
        try {
          const docRef = doc(firestore, table, String(entry.row.id));
          await setDoc(docRef, entry.sanitized, merge ? { merge: true } : undefined);
          okIds.push(String(entry.row.id));
          synced++;
        } catch (docErr: any) {
          failed++;
          lastError = docErr?.message || lastError;
        }
      }
      if (okIds.length > 0) {
        await markLocalRecordsSynced(table, okIds, batchTimestamp);
      }
    }
  }

  if (failed > 0) {
    recordDeferredNotice('sync_fail', failed);
  } else if (getPendingCloudSyncCount(table) === 0) {
    clearDeferredSyncNotices();
  }

  const pending = getPendingCloudSyncCount(table);
  return {
    table,
    synced,
    failed,
    pending,
    offline: typeof navigator !== 'undefined' && !navigator.onLine,
    error: lastError,
  };
}

const inFlightTableSync = new Map<string, Promise<CloudSyncResult>>();

async function syncTableLocalToCloud(table: string): Promise<CloudSyncResult> {
  const existing = inFlightTableSync.get(table);
  if (existing) return existing;

  const task = (async (): Promise<CloudSyncResult> => {
    await ensureTableHydratedFromIdb(table);

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      return {
        table,
        synced: 0,
        failed: 0,
        pending: getPendingCloudSyncCount(table),
        offline: true,
      };
    }

    const initialDeleted = getDeletedIds(table);
    const initialDirty = getLocalTableData(table).filter(q => {
      if (!q || !q.id || initialDeleted.has(String(q.id))) return false;
      if (!q.cloudSyncedAt) return true;
      if (q.updatedAt && q.updatedAt > q.cloudSyncedAt) return true;
      return false;
    });
    if (initialDirty.length === 0) {
      return { table, synced: 0, failed: 0, pending: 0, offline: false };
    }

    await syncCloudTombstones(table);

    const deleted = getDeletedIds(table);
    const dirtyRecords = getLocalTableData(table).filter(q => {
      if (!q || !q.id || deleted.has(String(q.id))) return false;
      if (!q.cloudSyncedAt) return true;
      if (q.updatedAt && q.updatedAt > q.cloudSyncedAt) return true;
      return false;
    });

    return syncRecordsToCloud(table, dirtyRecords, true);
  })();

  inFlightTableSync.set(table, task);
  try {
    return await task;
  } finally {
    inFlightTableSync.delete(table);
  }
}

export function getPendingCloudSyncCount(table: string): number {
  const deleted = getDeletedIds(table);
  const local = getLocalTableData(table);
  let pending = 0;
  for (const q of local) {
    if (!q || !q.id || deleted.has(String(q.id))) continue;
    if (!q.cloudSyncedAt || (q.updatedAt && q.updatedAt > q.cloudSyncedAt)) {
      pending++;
    }
  }
  return pending;
}

export async function syncTableNow(table: string): Promise<CloudSyncResult> {
  await ensureTableHydratedFromIdb(table);
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return {
      table,
      synced: 0,
      failed: 0,
      pending: getPendingCloudSyncCount(table),
      offline: true,
    };
  }
  return syncTableLocalToCloud(table);
}

let syncingLocalToCloud = false;
export async function syncLocalToCloud(): Promise<void> {
  if (syncingLocalToCloud) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return;
  }

  syncingLocalToCloud = true;
  try {
    await syncTableLocalToCloud('quizzes');
    await syncTableLocalToCloud('question_bank');
  } catch (e) {
    recordDeferredNotice('sync_fail', 1);
    console.warn('Notice during syncLocalToCloud:', e);
  } finally {
    syncingLocalToCloud = false;
  }
}

const lastCloudPullAt = new Map<string, number>();
const inFlightCloudPull = new Map<string, Promise<any[]>>();

/**
 * Hydrates local IndexedDB/cache directly from Firestore server (`getDocsFromServer`, falling back to `getDocs`).
 * Merges non-destructively (newest updatedAt / most-complete wins) and never deletes non-tombstoned records.
 */
export async function syncCloudToLocal(
  table: string = 'quizzes',
  options: { force?: boolean } = {}
): Promise<any[]> {
  await ensureTableHydratedFromIdb(table);

  const now = Date.now();
  if (!options.force && now - (lastCloudPullAt.get(table) || 0) < 12_000) {
    return getLocalTableData(table);
  }

  const running = inFlightCloudPull.get(table);
  if (running) return running;

  const task = (async () => {
    try {
      await syncCloudTombstones(table, Boolean(options.force));
      const deleted = getDeletedIds(table);

      const colRef = collection(firestore, table);
      let fromServerOk = true;
      const snapshot = await getDocsFromServer(colRef).catch(async () => {
        fromServerOk = false;
        return getDocs(colRef);
      });

      lastCloudPullAt.set(table, Date.now());

      const cloudItems: any[] = [];
      const zombieDeletes: string[] = [];

      snapshot.forEach(d => {
        const docId = String(d.id);
        if (deleted.has(docId)) {
          zombieDeletes.push(docId);
        } else {
          cloudItems.push({ id: d.id, ...d.data() });
        }
      });

      if (zombieDeletes.length > 0) {
        Promise.allSettled(zombieDeletes.map(zid => deleteDoc(doc(firestore, table, zid)))).catch(() => {});
      }

      const local = getLocalTableData(table).filter(i => i && i.id && !deleted.has(String(i.id)));
      const merged = mergeTableRecords(cloudItems, local, deleted, {
        // If a confirmed server fetch doesn't contain a local item that wasn't tombstoned,
        // keep it locally and clear its stale cloudSyncedAt so it will be re-uploaded rather than dropped!
        markMissingSyncedLocalDirty: fromServerOk && !snapshot.metadata.fromCache,
      });

      await setLocalTableDataDurable(table, merged);
      emitChange(table);

      // Push any remaining dirty local items in background so both browsers stay converged
      if (getPendingCloudSyncCount(table) > 0 && (typeof navigator === 'undefined' || navigator.onLine)) {
        void syncTableLocalToCloud(table);
      }

      return merged;
    } catch (e) {
      console.warn(`Notice during cloud-to-local sync for ${table}:`, e);
      return getLocalTableData(table);
    } finally {
      inFlightCloudPull.delete(table);
    }
  })();

  inFlightCloudPull.set(table, task);
  return task;
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    syncLocalToCloud().catch(() => {});
  });
  setTimeout(() => {
    syncLocalToCloud().catch(() => {});
  }, 1500);
}

export const db = {
  async insert(table: string, record: any, options?: { awaitCloud?: boolean }) {
    await ensureTableHydratedFromIdb(table);
    const id = record.id || generateId(table);
    unmarkDeletedId(table, id);
    const nowIso = new Date().toISOString();
    const row = {
      id,
      ...record,
      createdAt: record.createdAt || nowIso,
      updatedAt: record.updatedAt || nowIso,
      cloudSyncedAt: undefined,
    };

    const localItems = getLocalTableData(table);
    const filtered = localItems.filter(i => String(i.id) !== String(id));
    filtered.unshift(row);
    const localSaved = await setLocalTableDataDurable(table, filtered);
    if (!localSaved) {
      throw new Error('تعذّر الحفظ على مساحة التخزين المحلية للمتصفح');
    }
    emitChange(table);

    const cloudTask = syncRecordsToCloud(table, [row], true);
    if (options?.awaitCloud) {
      await cloudTask;
    } else {
      void cloudTask;
    }

    return row;
  },

  async insertMany(table: string, records: any[], options?: { awaitCloud?: boolean }) {
    const res = await this.insertManyConfirmed(table, records, options);
    return res.rows;
  },

  async insertManyConfirmed(
    table: string,
    records: any[],
    options?: { awaitCloud?: boolean }
  ): Promise<ConfirmedWriteResult> {
    await ensureTableHydratedFromIdb(table);
    if (!Array.isArray(records) || records.length === 0) {
      return {
        rows: [],
        localSaved: true,
        cloudSynced: true,
        cloudFailed: 0,
        pending: getPendingCloudSyncCount(table),
      };
    }

    const nowIso = new Date().toISOString();
    const rows = records.map(r => {
      const id = r.id || generateId(table);
      unmarkDeletedId(table, id);
      return {
        id,
        ...r,
        createdAt: r.createdAt || nowIso,
        updatedAt: r.updatedAt || nowIso,
        cloudSyncedAt: undefined,
      };
    });

    const newIdSet = new Set(rows.map(r => String(r.id)));
    const localItems = getLocalTableData(table).filter(i => i && i.id && !newIdSet.has(String(i.id)));
    const newLocal = [...rows, ...localItems];

    const localSaved = await setLocalTableDataDurable(table, newLocal);
    if (!localSaved) {
      return {
        rows: [],
        localSaved: false,
        cloudSynced: false,
        cloudFailed: rows.length,
        pending: getPendingCloudSyncCount(table),
        errorMessage: 'تعذّر الحفظ المحلي في IndexedDB أو localStorage',
      };
    }
    emitChange(table);

    const cloudTask = syncRecordsToCloud(table, rows, true);
    if (options?.awaitCloud) {
      const syncRes = await cloudTask;
      return {
        rows,
        localSaved: true,
        cloudSynced: syncRes.failed === 0 && !syncRes.offline && syncRes.synced === rows.length,
        cloudFailed: syncRes.failed,
        pending: syncRes.pending,
        errorMessage: syncRes.offline
          ? 'غير متصل بالإنترنت — محفوظ محلياً بانتظار السحابة'
          : syncRes.error,
      };
    }

    void cloudTask;
    return {
      rows,
      localSaved: true,
      cloudSynced: false,
      cloudFailed: 0,
      pending: getPendingCloudSyncCount(table),
    };
  },

  async select(table: string, filters: any = {}, options: { order?: string; limit?: number } = {}) {
    await ensureTableHydratedFromIdb(table);
    let combinedItems: any[] = [];
    const deleted = getDeletedIds(table);
    const local = getLocalTableData(table).filter(i => i && i.id && !deleted.has(String(i.id)));

    try {
      const colRef = collection(firestore, table);
      let fromServerOk = true;
      const snapshot = await getDocsFromServer(colRef).catch(async () => {
        fromServerOk = false;
        return getDocs(colRef);
      });
      const cloudItems: any[] = [];
      const zombieDeletes: string[] = [];

      snapshot.forEach(d => {
        const docId = String(d.id);
        if (deleted.has(docId)) {
          zombieDeletes.push(docId);
        } else {
          cloudItems.push({ id: d.id, ...d.data() });
        }
      });

      if (zombieDeletes.length > 0) {
        Promise.allSettled(zombieDeletes.map(zid => deleteDoc(doc(firestore, table, zid)))).catch(() => {});
      }

      combinedItems = mergeTableRecords(cloudItems, local, deleted, {
        markMissingSyncedLocalDirty: fromServerOk && !snapshot.metadata.fromCache,
      });
      await setLocalTableDataDurable(table, combinedItems);
    } catch {
      combinedItems = local;
    }

    let items = combinedItems.filter(item => {
      for (const [key, value] of Object.entries(filters)) {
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
    });

    if (options.order) {
      const desc = options.order.startsWith('-');
      const field = desc ? options.order.substring(1) : options.order;
      items.sort((a, b) => {
        const valA = a[field] || '';
        const valB = b[field] || '';
        if (valA === valB) return 0;
        if (desc) return valA > valB ? -1 : 1;
        return valA > valB ? 1 : -1;
      });
    }

    if (options.limit && options.limit > 0) {
      items = items.slice(0, options.limit);
    }

    return items;
  },

  async get(table: string, id: string) {
    await ensureTableHydratedFromIdb(table);
    try {
      const docRef = doc(firestore, table, String(id));
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        return { id: snap.id, ...snap.data() };
      }
    } catch {}
    const local = getLocalTableData(table);
    return local.find(i => i.id === id) || null;
  },

  async update(table: string, id: string, patch: any, options?: { awaitCloud?: boolean }) {
    const res = await this.updateConfirmed(table, id, patch, options);
    return res.row;
  },

  async updateConfirmed(
    table: string,
    id: string,
    patch: any,
    options?: { awaitCloud?: boolean }
  ): Promise<{ row: any; localSaved: boolean; cloudSynced: boolean; pending: number }> {
    await ensureTableHydratedFromIdb(table);
    const local = [...getLocalTableData(table)];
    const index = local.findIndex(i => String(i.id) === String(id));
    const nowIso = new Date().toISOString();
    const updated =
      index !== -1
        ? { ...local[index], ...patch, updatedAt: nowIso, cloudSyncedAt: undefined }
        : { id, ...patch, createdAt: nowIso, updatedAt: nowIso, cloudSyncedAt: undefined };
    if (index !== -1) {
      local[index] = updated;
    } else {
      local.unshift(updated);
    }
    const localSaved = await setLocalTableDataDurable(table, local);
    emitChange(table);

    const cloudTask = syncRecordsToCloud(table, [updated], true);
    if (options?.awaitCloud) {
      const syncRes = await cloudTask;
      return {
        row: updated,
        localSaved,
        cloudSynced: syncRes.failed === 0 && !syncRes.offline && syncRes.synced > 0,
        pending: syncRes.pending,
      };
    }

    void cloudTask;
    return {
      row: updated,
      localSaved,
      cloudSynced: false,
      pending: getPendingCloudSyncCount(table),
    };
  },

  async updateMany(table: string, updates: { id: string; patch: Record<string, any> }[]) {
    await ensureTableHydratedFromIdb(table);
    if (!Array.isArray(updates) || updates.length === 0) return [];
    const nowIso = new Date().toISOString();
    const patchMap = new Map<string, Record<string, any>>();
    for (const u of updates) {
      if (u?.id) patchMap.set(String(u.id), u.patch);
    }
    const local = getLocalTableData(table);
    const updatedRows: any[] = [];
    const nextLocal = local.map(item => {
      const patch = patchMap.get(String(item.id));
      if (!patch) return item;
      const merged = { ...item, ...patch, updatedAt: nowIso, cloudSyncedAt: undefined };
      updatedRows.push(merged);
      return merged;
    });
    await setLocalTableDataDurable(table, nextLocal);
    emitChange(table);

    void syncRecordsToCloud(table, updatedRows, true);

    return updatedRows;
  },

  async delete(table: string, id: string | number) {
    await ensureTableHydratedFromIdb(table);
    const strId = String(id);
    recordDeletedId(table, strId);

    const local = getLocalTableData(table).filter(i => String(i.id) !== strId);
    await setLocalTableDataDurable(table, local);
    emitChange(table);

    (async () => {
      try {
        const batch = writeBatch(firestore);
        const docRef = doc(firestore, table, strId);
        batch.delete(docRef);
        const tombstoneRef = doc(firestore, 'deleted_records', `${table}_${strId}`);
        batch.set(tombstoneRef, {
          table,
          recordId: strId,
          deletedAt: new Date().toISOString(),
        });
        await batch.commit();
      } catch (e) {
        recordDeferredNotice('sync_fail', 1);
        console.warn(`Cloud delete notice for ${table}/${strId}:`, e);
      }
    })();

    return { ok: true };
  },

  async deleteMany(table: string, ids: (string | number)[]) {
    await ensureTableHydratedFromIdb(table);
    if (!ids || ids.length === 0) return { ok: true, count: 0 };
    const strIds = ids.map(id => String(id));
    const idSet = new Set(strIds);

    strIds.forEach(id => recordDeletedId(table, id));
    const local = getLocalTableData(table).filter(i => !idSet.has(String(i.id)));
    await setLocalTableDataDurable(table, local);
    emitChange(table);

    (async () => {
      try {
        const chunkSize = 200;
        for (let i = 0; i < strIds.length; i += chunkSize) {
          const chunk = strIds.slice(i, i + chunkSize);
          const batch = writeBatch(firestore);
          for (const strId of chunk) {
            const docRef = doc(firestore, table, strId);
            batch.delete(docRef);
            const tombstoneRef = doc(firestore, 'deleted_records', `${table}_${strId}`);
            batch.set(tombstoneRef, {
              table,
              recordId: strId,
              deletedAt: new Date().toISOString(),
            });
          }
          await batch.commit();
        }
      } catch (e) {
        recordDeferredNotice('sync_fail', 1);
        console.warn(`Cloud batch delete notice for ${table}:`, e);
      }
    })();

    return { ok: true, count: strIds.length };
  },

  async clear(table: string, filterFn?: (item: any) => boolean) {
    await ensureTableHydratedFromIdb(table);
    let cloudDocs: any[] = [];
    try {
      const colRef = collection(firestore, table);
      const snapshot = await getDocsFromServer(colRef).catch(() => getDocs(colRef));
      snapshot.forEach(d => {
        cloudDocs.push({ id: d.id, ...d.data() });
      });
    } catch (e) {
      console.warn(`Notice fetching cloud docs during clear ${table}:`, e);
    }

    const local = getLocalTableData(table);
    const map = new Map<string, any>();
    cloudDocs.forEach(d => map.set(String(d.id), d));
    local.forEach(d => {
      if (!map.has(String(d.id))) {
        map.set(String(d.id), d);
      }
    });
    const all = Array.from(map.values());

    const toDelete = filterFn ? all.filter(filterFn) : all;
    const remaining = filterFn ? all.filter(d => !filterFn(d)) : [];

    toDelete.forEach(i => recordDeletedId(table, String(i.id)));
    await setLocalTableDataDurable(table, remaining);
    emitChange(table);

    if (toDelete.length > 0) {
      for (let i = 0; i < toDelete.length; i += 200) {
        const chunk = toDelete.slice(i, i + 200);
        try {
          const batch = writeBatch(firestore);
          for (const item of chunk) {
            const strId = String(item.id);
            batch.delete(doc(firestore, table, strId));
            batch.set(doc(firestore, 'deleted_records', `${table}_${strId}`), {
              table,
              recordId: strId,
              deletedAt: new Date().toISOString(),
            });
          }
          await batch.commit();
        } catch (batchErr) {
          console.warn(`Batch commit failed for ${table} clear, falling back to individual deletes:`, batchErr);
          await Promise.allSettled(
            chunk.map(async item => {
              const strId = String(item.id);
              try {
                await deleteDoc(doc(firestore, table, strId));
              } catch {}
              try {
                await setDoc(doc(firestore, 'deleted_records', `${table}_${strId}`), {
                  table,
                  recordId: strId,
                  deletedAt: new Date().toISOString(),
                });
              } catch {}
            })
          );
        }
      }
    }

    return { ok: true, deletedCount: toDelete.length };
  },
};
