import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { ScientificDataset, ScientificQuestion } from '@terrabeyond/domain';

export interface ResearchNoteRecord {
  id: string;
  bodyId: string;
  title: string;
  body: string;
  updatedAtUtc: string;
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
    value: {
      cacheKey: string;
      storedAtUtc: string;
      datasets: ScientificDataset[];
    };
  };
}

let dbPromise: Promise<IDBPDatabase<TerraBeyondDbSchema>> | null = null;

async function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<TerraBeyondDbSchema>('terrabeyond-db', 1, {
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
): Promise<void> {
  try {
    const db = await getDb();
    await db.put('cachedDatasets', {
      cacheKey,
      storedAtUtc: new Date().toISOString(),
      datasets: datasets.slice(0, 20),
    });
  } catch {
    // IndexedDB quota errors are non-fatal
  }
}

export async function getCachedDatasetQueryResult(
  cacheKey: string,
): Promise<{ storedAtUtc: string; datasets: ScientificDataset[] } | null> {
  try {
    const db = await getDb();
    const row = await db.get('cachedDatasets', cacheKey);
    return row ?? null;
  } catch {
    return null;
  }
}

export async function clearOfflineCaches(): Promise<void> {
  try {
    const db = await getDb();
    await db.clear('cachedDatasets');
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
