// High-capacity IndexedDB persistence layer for local tables & large bank reports.
// Eliminates the ~5MB browser localStorage QuotaExceededError wall while keeping
// synchronous in-memory reads fast in db.ts.

const DB_NAME = 'QuizMasterTableDB';
const DB_VERSION = 1;
const TABLES_STORE = 'tables';
const KV_STORE = 'kv';

let dbPromise: Promise<IDBDatabase> | null = null;

function openTableDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      dbPromise = null;
      return reject(new Error('IndexedDB unavailable'));
    }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event: any) => {
        const database: IDBDatabase = event.target.result;
        if (!database.objectStoreNames.contains(TABLES_STORE)) {
          database.createObjectStore(TABLES_STORE);
        }
        if (!database.objectStoreNames.contains(KV_STORE)) {
          database.createObjectStore(KV_STORE);
        }
      };
      req.onsuccess = () => {
        const database = req.result;
        database.onclose = () => {
          dbPromise = null;
        };
        database.onversionchange = () => {
          try {
            database.close();
          } catch {}
          dbPromise = null;
        };
        resolve(database);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error || new Error('Failed to open IndexedDB'));
      };
    } catch (err) {
      dbPromise = null;
      reject(err);
    }
  });
  return dbPromise;
}

export async function readTableFromIdb(table: string): Promise<any[] | null> {
  try {
    const database = await openTableDB();
    return await new Promise((resolve) => {
      const tx = database.transaction(TABLES_STORE, 'readonly');
      const store = tx.objectStore(TABLES_STORE);
      const req = store.get(table);
      req.onsuccess = () => {
        resolve(Array.isArray(req.result) ? req.result : null);
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function writeTableToIdb(table: string, rows: any[]): Promise<boolean> {
  try {
    const database = await openTableDB();
    return await new Promise((resolve) => {
      const tx = database.transaction(TABLES_STORE, 'readwrite');
      const store = tx.objectStore(TABLES_STORE);
      store.put(Array.isArray(rows) ? rows : [], table);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch {
    return false;
  }
}

export async function readKvFromIdb<T = any>(key: string): Promise<T | null> {
  try {
    const database = await openTableDB();
    return await new Promise((resolve) => {
      const tx = database.transaction(KV_STORE, 'readonly');
      const store = tx.objectStore(KV_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        resolve(req.result === undefined ? null : (req.result as T));
      };
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function writeKvToIdb(key: string, value: any): Promise<boolean> {
  try {
    const database = await openTableDB();
    return await new Promise((resolve) => {
      const tx = database.transaction(KV_STORE, 'readwrite');
      const store = tx.objectStore(KV_STORE);
      if (value === null || value === undefined) {
        store.delete(key);
      } else {
        store.put(value, key);
      }
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    });
  } catch {
    return false;
  }
}
