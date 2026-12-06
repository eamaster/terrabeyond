import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  ObservationProduct,
  ScientificDataset,
  ScientificQuestion,
} from '@terrabeyond/domain';

export interface ResearchNoteRecord {
  id: string;
  bodyId: string;
  title: string;
  body: string;
  updatedAtUtc: string;
}

export interface CachedDatasetQueryRecord {
  cacheKey: string;
  storedAtUtc: string;
  expiresAtUtc: string;
  datasets: ScientificDataset[];
}

export interface CachedObservationQueryRecord {
  cacheKey: string;
  storedAtUtc: string;
  expiresAtUtc: string;
  observations: ObservationProduct[];
}

export interface SavedObservationRecord {
  id: string;
  savedAtUtc: string;
  product: ObservationProduct;
}

interface TerraBeyondDbSchema extends DBSchema {
  notes: {
    key: string;
    value: ResearchNoteRecord;
  };
  customQuestions: {
    key: string;
    value: ScientificQuestion;
  };
  cachedDatasets: {
    key: string;
    value: CachedDatasetQueryRecord;
  };
  cachedObservations: {
    key: string;
    value: CachedObservationQueryRecord;
  };
  savedObservations: {
    key: string;
    value: SavedObservationRecord;
  };
}

const MAX_CACHED_KEYS = 25;
const MAX_SAVED_OBSERVATIONS = 30;
let dbPromise: Promise<IDBPDatabase<TerraBeyondDbSchema>> | null = null;

async function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<TerraBeyondDbSchema>('terrabeyond-db', 2, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('notes')) {
          db.createObjectStore('notes', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('customQuestions')) {
          db.createObjectStore('customQuestions', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('cachedDatasets')) {
          db.createObjectStore('cachedDatasets', { keyPath: 'cacheKey' });
        }
        if (!db.objectStoreNames.contains('cachedObservations')) {
          db.createObjectStore('cachedObservations', { keyPath: 'cacheKey' });
        }
        if (!db.objectStoreNames.contains('savedObservations')) {
          db.createObjectStore('savedObservations', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export async function listResearchNotes(): Promise<ResearchNoteRecord[]> {
  try {
    const db = await getDb();
    const rows = await db.getAll('notes');
    return rows.sort((a, b) => b.updatedAtUtc.localeCompare(a.updatedAtUtc));
  } catch {
    return [];
  }
}

export async function saveResearchNote(note: ResearchNoteRecord): Promise<void> {
  const db = await getDb();
  await db.put('notes', note);
}

export async function deleteResearchNote(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('notes', id);
}

export async function cacheDatasetQueryResult(
  cacheKey: string,
  datasets: ScientificDataset[],
  ttlSeconds = 21600,
): Promise<void> {
  try {
    const db = await getDb();
    const all = await db.getAll('cachedDatasets');
    if (all.length >= MAX_CACHED_KEYS) {
      all.sort((a, b) => a.storedAtUtc.localeCompare(b.storedAtUtc));
      for (const old of all.slice(0, all.length - MAX_CACHED_KEYS + 1)) {
        await db.delete('cachedDatasets', old.cacheKey);
      }
    }
    const now = Date.now();
    await db.put('cachedDatasets', {
      cacheKey,
      storedAtUtc: new Date(now).toISOString(),
      expiresAtUtc: new Date(now + ttlSeconds * 1000).toISOString(),
      datasets: datasets.slice(0, 20),
    });
  } catch {
    // IndexedDB quota errors are non-fatal
  }
}

export async function getCachedDatasetQueryResult(
  cacheKey: string,
): Promise<CachedDatasetQueryRecord | null> {
  try {
    const db = await getDb();
    const row = await db.get('cachedDatasets', cacheKey);
    return row ?? null;
  } catch {
    return null;
  }
}

export async function cacheObservationQueryResult(
  cacheKey: string,
  observations: ObservationProduct[],
  ttlSeconds = 3600,
): Promise<void> {
  try {
    const db = await getDb();
    const all = await db.getAll('cachedObservations');
    if (all.length >= MAX_CACHED_KEYS) {
      all.sort((a, b) => a.storedAtUtc.localeCompare(b.storedAtUtc));
      for (const old of all.slice(0, all.length - MAX_CACHED_KEYS + 1)) {
        await db.delete('cachedObservations', old.cacheKey);
      }
    }
    const now = Date.now();
    await db.put('cachedObservations', {
      cacheKey,
      storedAtUtc: new Date(now).toISOString(),
      expiresAtUtc: new Date(now + ttlSeconds * 1000).toISOString(),
      observations: observations.slice(0, 12),
    });
  } catch {
    // Non-fatal
  }
}

export async function getCachedObservationQueryResult(
  cacheKey: string,
): Promise<CachedObservationQueryRecord | null> {
  try {
    const db = await getDb();
    const row = await db.get('cachedObservations', cacheKey);
    return row ?? null;
  } catch {
    return null;
  }
}

export async function saveObservationOffline(product: ObservationProduct): Promise<void> {
  const db = await getDb();
  const existing = await db.getAll('savedObservations');
  if (existing.length >= MAX_SAVED_OBSERVATIONS) {
    existing.sort((a, b) => a.savedAtUtc.localeCompare(b.savedAtUtc));
    for (const old of existing.slice(0, existing.length - MAX_SAVED_OBSERVATIONS + 1)) {
      await db.delete('savedObservations', old.id);
    }
  }
  await db.put('savedObservations', {
    id: product.id,
    savedAtUtc: new Date().toISOString(),
    product,
  });
}

export async function listSavedObservations(): Promise<SavedObservationRecord[]> {
  try {
    const db = await getDb();
    const rows = await db.getAll('savedObservations');
    return rows.sort((a, b) => b.savedAtUtc.localeCompare(a.savedAtUtc));
  } catch {
    return [];
  }
}

export async function deleteSavedObservation(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('savedObservations', id);
}

export async function clearOfflineCaches(): Promise<void> {
  try {
    const db = await getDb();
    await Promise.all([db.clear('cachedDatasets'), db.clear('cachedObservations')]);
  } catch {
    // Non-fatal
  }
  if ('caches' in window) {
    const names = await window.caches.keys();
    await Promise.all(
      names.filter((n) => n.startsWith('terrabeyond-')).map((n) => window.caches.delete(n)),
    );
  }
}

export async function estimateStorageUsage(): Promise<{
  usageMb: number | null;
  quotaMb: number | null;
}> {
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return { usageMb: null, quotaMb: null };
  }
  try {
    const est = await navigator.storage.estimate();
    return {
      usageMb: est.usage !== undefined ? est.usage / (1024 * 1024) : null,
      quotaMb: est.quota !== undefined ? est.quota / (1024 * 1024) : null,
    };
  } catch {
    return { usageMb: null, quotaMb: null };
  }
}
