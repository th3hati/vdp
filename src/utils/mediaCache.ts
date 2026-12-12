import { registerTrustedMediaBlobUrl } from './urlSafety';

const DB_NAME = 'vdp-profile-media-cache';
const DB_VERSION = 1;
const STORE_NAME = 'media';
const MAX_CACHE_ENTRIES = 20;

interface CachedMediaRecord {
  key: string;
  slotPrefix: string;
  blob: Blob;
  updatedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openMediaCacheDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

export function dataUrlToBlob(dataUrl: string): Blob | null {
  try {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return null;
    const header = dataUrl.slice(0, commaIdx);
    const mimeMatch = header.match(/^data:([^;]+);base64$/i);
    const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
    const base64 = dataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    const binary = atob(base64);
    const len = binary.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new Blob([bytes], { type: mime });
  } catch {
    return null;
  }
}

export function createTrustedBlobUrl(blob: Blob): string | null {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return null;
  }
  try {
    return registerTrustedMediaBlobUrl(URL.createObjectURL(blob));
  } catch {
    return null;
  }
}

export async function readCachedMediaBlobUrl(cacheKey: string): Promise<string | null> {
  const db = await openMediaCacheDb();
  if (!db) return null;

  return new Promise<string | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(cacheKey);
      req.onsuccess = () => {
        const rec = req.result as CachedMediaRecord | undefined;
        if (rec && rec.blob instanceof Blob) {
          resolve(createTrustedBlobUrl(rec.blob));
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function writeCachedMediaBlob(
  cacheKey: string,
  slotPrefix: string,
  blob: Blob
): Promise<void> {
  const db = await openMediaCacheDb();
  if (!db) return;

  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const now = Date.now();
      const record: CachedMediaRecord = {
        key: cacheKey,
        slotPrefix,
        blob,
        updatedAt: now,
      };
      store.put(record);

      // Prune older versions of the same uid+slot and keep cache size bounded
      const getAllReq = store.getAll();
      getAllReq.onsuccess = () => {
        const all = (getAllReq.result as CachedMediaRecord[]) || [];
        const toDelete: string[] = [];
        const survivors: CachedMediaRecord[] = [];
        for (const item of all) {
          if (item.key !== cacheKey && item.slotPrefix === slotPrefix) {
            toDelete.push(item.key);
          } else {
            survivors.push(item);
          }
        }
        if (survivors.length > MAX_CACHE_ENTRIES) {
          survivors.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
          for (const extra of survivors.slice(MAX_CACHE_ENTRIES)) {
            if (extra.key !== cacheKey) {
              toDelete.push(extra.key);
            }
          }
        }
        for (const key of toDelete) {
          store.delete(key);
        }
      };

      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}
