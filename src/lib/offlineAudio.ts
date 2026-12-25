// IndexedDB Audio Cache & Offline Audio Storage Manager for QuizMaster
// Enables downloading, caching, and serving ALL audio files locally with 0 network usage
// Optimized for zero-overhead startup: never reads full multi-megabyte blobs on page reload

import { MEDIA, PRAISE_AUDIO_CORRECT } from '../appData';

const DB_NAME = 'QuizMasterAudioDB';
const DB_VERSION = 1;
const STORE_NAME = 'audio_blobs';
const SIZE_MAP_STORAGE_KEY = 'qm-audio-size-map-v1';

let dbInstancePromise: Promise<IDBDatabase> | null = null;

function openAudioDB(): Promise<IDBDatabase> {
  if (dbInstancePromise) return dbInstancePromise;
  dbInstancePromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbInstancePromise = null;
      return reject(new Error('IndexedDB not supported'));
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e: any) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onclose = () => {
        dbInstancePromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbInstancePromise = null;
      reject(req.error);
    };
  });
  return dbInstancePromise;
}

function loadSizeMap(): Record<string, number> {
  try {
    const raw = localStorage.getItem(SIZE_MAP_STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {}
  return {};
}

function saveSizeMap(map: Record<string, number>) {
  try {
    localStorage.setItem(SIZE_MAP_STORAGE_KEY, JSON.stringify(map));
  } catch (e) {}
}

export interface AppAudioItem {
  id: string;
  name: string;
  url: string;
  category: 'music' | 'sfx' | 'praise';
  badge?: string;
  desc?: string;
}

export interface CachedAudioMeta {
  id: string;
  name: string;
  url: string;
  size: number;
  mimeType: string;
  timestamp: number;
}

// =========================================================================
// Complete Master Registry of All Application Audios (39 Audio Files)
// =========================================================================
export const APP_AUDIO_FILES: AppAudioItem[] = [
  // 1. Background Music Tracks (14 Tracks)
  ...MEDIA.music.map((m) => ({
    id: m.id,
    name: m.name,
    url: m.url,
    category: 'music' as const,
    badge: m.badge,
    desc: m.desc,
  })),

  // 2. Core Sound Effects (5 Tracks)
  {
    id: 'sfx-correct',
    name: '✅ نغمة الإجابة الصحيحة (Correct)',
    url: MEDIA.correct,
    category: 'sfx',
    badge: 'مؤثر صوتي',
    desc: 'صوت التمييز للإجابة الصحيحة للمتسابقين',
  },
  {
    id: 'sfx-wrong',
    name: '❌ نغمة الإجابة الخاطئة (Wrong)',
    url: MEDIA.wrong,
    category: 'sfx',
    badge: 'مؤثر صوتي',
    desc: 'صوت الخطأ في التحدي والمواجهة',
  },
  {
    id: 'sfx-applause',
    name: '👏 تصفيق وتشجيع الجمهور والطلاب (Applause)',
    url: MEDIA.applause,
    category: 'sfx',
    badge: 'مؤثر صوتي',
    desc: 'صوت تصفيق حماسي عند الفوز وإنهاء التحدي',
  },
  {
    id: 'sfx-timeup',
    name: '⏰ جرس انتهاء الوقت (Time’s Up)',
    url: MEDIA.timeup,
    category: 'sfx',
    badge: 'مؤثر صوتي',
    desc: 'إنذار نفاذ المؤقت في مرحلة السؤال',
  },
  {
    id: 'sfx-spin',
    name: '🎡 دوران عجلة الحظ والنقر (Wheel Spin)',
    url: MEDIA.spin,
    category: 'sfx',
    badge: 'مؤثر صوتي',
    desc: 'صوت دوران العجلة العشوائية والنقر',
  },

  // 3. Praise Commentary Audio Clips (20 Clips)
  ...PRAISE_AUDIO_CORRECT.map((url, idx) => ({
    id: `praise-audio-${idx + 1}`,
    name: `🎙️ تعليق تشجيعي بصوت المعلق (${idx + 1})`,
    url,
    category: 'praise' as const,
    badge: 'تعليق صوتي',
    desc: 'صوت بشري حقيقي لتشجيع الطلاب عند الإجابات الصحيحة',
  })),
];

// Mapping from URL and shorthand aliases to exact storage ID
const urlToIdMap = new Map<string, string>();

APP_AUDIO_FILES.forEach((item) => {
  urlToIdMap.set(item.id, item.id);
  urlToIdMap.set(item.url, item.id);
});

// Shorthand SFX Aliases used in quiz stages
urlToIdMap.set('correct', 'sfx-correct');
urlToIdMap.set('wrong', 'sfx-wrong');
urlToIdMap.set('applause', 'sfx-applause');
urlToIdMap.set('victory', 'sfx-applause');
urlToIdMap.set('timeup', 'sfx-timeup');
urlToIdMap.set('spin', 'sfx-spin');

export function resolveAudioId(idOrUrl: string): string {
  return urlToIdMap.get(idOrUrl) || idOrUrl;
}

// In-memory Blob URL cache to instantly reuse ObjectURLs synchronously without re-allocating
const memoryBlobUrlMap = new Map<string, string>();

/**
 * Lightweight startup warm-up:
 * Only preloads the 5 tiny SFX blobs from IndexedDB so sound effects have 0ms synchronous latency.
 * Never loads multi-megabyte music blobs on startup — those are loaded lazily on demand.
 */
export async function preloadAllCachedAudioUrls(): Promise<void> {
  try {
    const db = await openAudioDB();
    const sfxIds = ['sfx-correct', 'sfx-wrong', 'sfx-applause', 'sfx-timeup', 'sfx-spin'];
    await Promise.all(
      sfxIds.map(
        (id) =>
          new Promise<void>((resolve) => {
            if (memoryBlobUrlMap.has(id)) return resolve();
            const tx = db.transaction(STORE_NAME, 'readonly');
            const store = tx.objectStore(STORE_NAME);
            const req = store.get(id);
            req.onsuccess = () => {
              if (req.result && req.result.blob && !memoryBlobUrlMap.has(id)) {
                memoryBlobUrlMap.set(id, URL.createObjectURL(req.result.blob));
              }
              resolve();
            };
            req.onerror = () => resolve();
          })
      )
    );
  } catch (e) {
    // Ignore error
  }
}

/**
 * Synchronous check for in-memory audio URL.
 * Returns local Blob URL immediately if preloaded or downloaded.
 * Works seamlessly with IDs, online URLs, and shorthand aliases.
 */
export function getLocalAudioUrlSync(idOrUrl: string): string | null {
  if (!idOrUrl) return null;
  if (memoryBlobUrlMap.has(idOrUrl)) {
    return memoryBlobUrlMap.get(idOrUrl)!;
  }
  const mappedId = urlToIdMap.get(idOrUrl);
  if (mappedId && memoryBlobUrlMap.has(mappedId)) {
    return memoryBlobUrlMap.get(mappedId)!;
  }
  return null;
}

/**
 * Check if a track/sound is cached in IndexedDB using lightweight key check
 */
export async function isAudioCached(idOrUrl: string): Promise<boolean> {
  const targetId = urlToIdMap.get(idOrUrl) || idOrUrl;
  if (memoryBlobUrlMap.has(targetId)) return true;

  try {
    const db = await openAudioDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getKey(targetId);
      req.onsuccess = () => resolve(req.result === targetId);
      req.onerror = () => resolve(false);
    });
  } catch (e) {
    return false;
  }
}

/**
 * Get all cached track IDs (ultra-fast key-only read, 0 blob bytes read)
 */
export async function getAllCachedAudioIds(): Promise<string[]> {
  try {
    const db = await openAudioDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAllKeys();
      req.onsuccess = () => resolve((req.result as string[]) || []);
      req.onerror = () => resolve([]);
    });
  } catch (e) {
    return [];
  }
}

/**
 * Get total cached audio storage size in bytes using lightweight metadata map
 */
export async function getCachedAudioTotalSize(knownIds?: string[]): Promise<number> {
  try {
    const ids = knownIds || (await getAllCachedAudioIds());
    if (ids.length === 0) return 0;

    const sizeMap = loadSizeMap();
    let total = 0;
    let missingAny = false;

    for (const id of ids) {
      if (typeof sizeMap[id] === 'number' && sizeMap[id] > 0) {
        total += sizeMap[id];
      } else {
        missingAny = true;
      }
    }

    // Only query IndexedDB for missing size entries once, then cache in localStorage
    if (missingAny) {
      const db = await openAudioDB();
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.openCursor();
        total = 0;
        req.onsuccess = (e: any) => {
          const cursor = e.target.result;
          if (cursor) {
            const val = cursor.value;
            const sz = val?.size || val?.blob?.size || 0;
            if (val?.id && sz > 0) {
              sizeMap[val.id] = sz;
              total += sz;
            }
            cursor.continue();
          } else {
            saveSizeMap(sizeMap);
            resolve();
          }
        };
        req.onerror = () => resolve();
      });
    }

    return total;
  } catch (e) {
    return 0;
  }
}

/**
 * Get a local playable ObjectURL for a track/sound if cached in IndexedDB.
 * Returns null if not cached (never makes a network request).
 */
export async function getLocalAudioUrl(idOrUrl: string): Promise<string | null> {
  const syncUrl = getLocalAudioUrlSync(idOrUrl);
  if (syncUrl) return syncUrl;

  const targetId = urlToIdMap.get(idOrUrl) || idOrUrl;

  try {
    const db = await openAudioDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(targetId);
      req.onsuccess = () => {
        if (req.result && req.result.blob) {
          const blobUrl = URL.createObjectURL(req.result.blob);
          memoryBlobUrlMap.set(targetId, blobUrl);
          resolve(blobUrl);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  } catch (e) {
    return null;
  }
}

/**
 * Download an audio item and store it into IndexedDB.
 * Uses proxy if needed to avoid CORS or fetch failures.
 */
export async function cacheAudioTrack(track: { id: string; name: string; url: string }): Promise<boolean> {
  try {
    let blob: Blob | null = null;

    // 1. Try direct fetch first
    try {
      const res = await fetch(track.url, { mode: 'cors' });
      if (res.ok) {
        blob = await res.blob();
      }
    } catch (directErr) {
      // Direct fetch failed (e.g. CORS), fallback to proxy
    }

    // 2. If direct fetch didn't yield a valid blob, try server proxy
    if (!blob || blob.size < 1000) {
      const proxyUrl = `/api/audio-proxy?url=${encodeURIComponent(track.url)}`;
      const proxyRes = await fetch(proxyUrl);
      if (proxyRes.ok) {
        blob = await proxyRes.blob();
      }
    }

    if (!blob || blob.size < 1000) {
      throw new Error(`Failed to download audio for ${track.name}`);
    }

    // Save to IndexedDB
    const db = await openAudioDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put({
        id: track.id,
        name: track.name,
        url: track.url,
        blob: blob,
        size: blob.size,
        mimeType: blob.type || 'audio/mpeg',
        timestamp: Date.now(),
      });
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });

    // Save size in metadata map so startup never needs to scan blobs
    const sizeMap = loadSizeMap();
    sizeMap[track.id] = blob.size;
    saveSizeMap(sizeMap);

    // Update memory cache
    if (memoryBlobUrlMap.has(track.id)) {
      try {
        URL.revokeObjectURL(memoryBlobUrlMap.get(track.id)!);
      } catch (e) {}
    }
    memoryBlobUrlMap.set(track.id, URL.createObjectURL(blob));

    return true;
  } catch (err) {
    console.error(`Error caching audio track ${track.id}:`, err);
    return false;
  }
}

/**
 * Download ALL application audio items in sequence with progress callbacks.
 */
export async function cacheAllAppAudio(
  onProgress?: (progress: { current: number; total: number; item: AppAudioItem; success: number }) => void
): Promise<{ success: number; total: number }> {
  let successCount = 0;
  const total = APP_AUDIO_FILES.length;
  const existingIds = new Set(await getAllCachedAudioIds());

  for (let i = 0; i < total; i++) {
    const item = APP_AUDIO_FILES[i];
    if (existingIds.has(item.id)) {
      successCount++;
      if (onProgress) {
        onProgress({ current: i + 1, total, item, success: successCount });
      }
      continue;
    }

    if (onProgress) {
      onProgress({ current: i + 1, total, item, success: successCount });
    }

    const ok = await cacheAudioTrack(item);
    if (ok) {
      existingIds.add(item.id);
      successCount++;
    }
  }

  return { success: successCount, total };
}

/**
 * Delete a specific track from the local cache
 */
export async function removeCachedAudio(id: string): Promise<boolean> {
  try {
    if (memoryBlobUrlMap.has(id)) {
      try {
        URL.revokeObjectURL(memoryBlobUrlMap.get(id)!);
      } catch (e) {}
      memoryBlobUrlMap.delete(id);
    }
    const sizeMap = loadSizeMap();
    delete sizeMap[id];
    saveSizeMap(sizeMap);

    const db = await openAudioDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(id);
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  } catch (e) {
    return false;
  }
}

/**
 * Clear all cached audio files
 */
export async function clearAllCachedAudio(): Promise<boolean> {
  try {
    memoryBlobUrlMap.forEach((url) => {
      try {
        URL.revokeObjectURL(url);
      } catch (e) {}
    });
    memoryBlobUrlMap.clear();
    saveSizeMap({});

    const db = await openAudioDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.clear();
      req.onsuccess = () => resolve(true);
      req.onerror = () => resolve(false);
    });
  } catch (e) {
    return false;
  }
}

/**
 * Format bytes to readable string (MB/KB)
 */
export function formatAudioBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 ميجابايت';
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} كيلوبايت`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} ميجابايت`;
}
