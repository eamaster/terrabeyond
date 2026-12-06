import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type {
  DesignAlternative,
  MissionScenario,
  ObservationProduct,
  ScientificDataset,
  ScientificQuestion,
  SimulationState,
  SpacecraftConfiguration,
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

export interface MissionDraftRecord {
  id: string;
  updatedAtUtc: string;
  scenario: MissionScenario;
}

export interface SpacecraftConfigRecord {
  id: string;
  updatedAtUtc: string;
  config: SpacecraftConfiguration;
}

export interface SimulationRunRecord {
  id: string;
  savedAtUtc: string;
  scenarioId: string;
  state: SimulationState;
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
  missionDrafts: {
    key: string;
    value: MissionDraftRecord;
  };
  spacecraftConfigs: {
    key: string;
    value: SpacecraftConfigRecord;
  };
  simulationRuns: {
    key: string;
    value: SimulationRunRecord;
  };
  designAlternatives: {
    key: string;
    value: DesignAlternative;
  };
}

const MAX_CACHED_KEYS = 25;
const MAX_SAVED_OBSERVATIONS = 30;
const MAX_MISSION_DRAFTS = 25;
const MAX_SIMULATION_RUNS = 10;
const MAX_DESIGN_ALTERNATIVES = 20;
let dbPromise: Promise<IDBPDatabase<TerraBeyondDbSchema>> | null = null;
let lastPersistenceWarning: string | null = null;

export function getLastPersistenceWarning(): string | null {
  return lastPersistenceWarning;
}

async function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<TerraBeyondDbSchema>('terrabeyond-db', 3, {
      blocking(_currentVersion, _blockedVersion, event) {
        const db = event.target as unknown as IDBDatabase | null;
        db?.close?.();
        dbPromise = null;
      },
      blocked() {
        lastPersistenceWarning =
          'IndexedDB upgrade blocked by another open TerraBeyond tab; close other tabs or export your data.';
      },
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
        if (!db.objectStoreNames.contains('missionDrafts')) {
          db.createObjectStore('missionDrafts', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('spacecraftConfigs')) {
          db.createObjectStore('spacecraftConfigs', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('simulationRuns')) {
          db.createObjectStore('simulationRuns', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('designAlternatives')) {
          db.createObjectStore('designAlternatives', { keyPath: 'id' });
        }
      },
    }).catch((err) => {
      dbPromise = null;
      lastPersistenceWarning =
        err instanceof Error ? `IndexedDB open failed: ${err.message}` : 'IndexedDB open failed.';
      throw err;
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

const memoryDrafts = new Map<string, MissionDraftRecord>();
const memoryConfigs = new Map<string, SpacecraftConfigRecord>();
const memorySimRuns = new Map<string, SimulationRunRecord>();
const memoryAlternatives = new Map<string, DesignAlternative>();

export async function listMissionDrafts(): Promise<MissionDraftRecord[]> {
  try {
    const db = await getDb();
    const rows = await db.getAll('missionDrafts');
    return rows.sort((a, b) => b.updatedAtUtc.localeCompare(a.updatedAtUtc));
  } catch {
    return Array.from(memoryDrafts.values()).sort((a, b) =>
      b.updatedAtUtc.localeCompare(a.updatedAtUtc),
    );
  }
}

export async function saveMissionDraft(scenario: MissionScenario): Promise<MissionDraftRecord> {
  const record: MissionDraftRecord = {
    id: scenario.id,
    updatedAtUtc: new Date().toISOString(),
    scenario,
  };
  memoryDrafts.set(record.id, record);
  try {
    const db = await getDb();
    const all = (await db.getAll('missionDrafts')).filter((item) => item.id !== record.id);
    if (all.length >= MAX_MISSION_DRAFTS) {
      all.sort((a, b) => a.updatedAtUtc.localeCompare(b.updatedAtUtc));
      for (const old of all.slice(0, all.length - MAX_MISSION_DRAFTS + 1)) {
        await db.delete('missionDrafts', old.id);
      }
    }
    await db.put('missionDrafts', record);
    lastPersistenceWarning = null;
  } catch (err) {
    lastPersistenceWarning = `Mission draft stored in session fallback only (${err instanceof Error ? err.message : 'IndexedDB quota/unavailable'}). Export JSON backup if needed.`;
  }
  return record;
}

export async function deleteMissionDraft(id: string): Promise<void> {
  memoryDrafts.delete(id);
  try {
    const db = await getDb();
    await db.delete('missionDrafts', id);
  } catch {
    // Non-fatal
  }
}

export async function listSpacecraftConfigs(): Promise<SpacecraftConfigRecord[]> {
  try {
    const db = await getDb();
    const rows = await db.getAll('spacecraftConfigs');
    return rows.sort((a, b) => b.updatedAtUtc.localeCompare(a.updatedAtUtc));
  } catch {
    return Array.from(memoryConfigs.values());
  }
}

export async function saveSpacecraftConfig(
  config: SpacecraftConfiguration,
): Promise<SpacecraftConfigRecord> {
  const record: SpacecraftConfigRecord = {
    id: config.id,
    updatedAtUtc: new Date().toISOString(),
    config,
  };
  memoryConfigs.set(record.id, record);
  try {
    const db = await getDb();
    await db.put('spacecraftConfigs', record);
  } catch {
    // Non-fatal
  }
  return record;
}

export async function listSimulationRuns(): Promise<SimulationRunRecord[]> {
  try {
    const db = await getDb();
    const rows = await db.getAll('simulationRuns');
    return rows.sort((a, b) => b.savedAtUtc.localeCompare(a.savedAtUtc));
  } catch {
    return Array.from(memorySimRuns.values());
  }
}

export async function saveSimulationRun(state: SimulationState): Promise<SimulationRunRecord> {
  const record: SimulationRunRecord = {
    id: state.runId || `${state.scenarioId}-r${state.scenarioRevision}`,
    savedAtUtc: state.completedAtUtc ?? new Date().toISOString(),
    scenarioId: state.scenarioId,
    state,
  };
  memorySimRuns.set(record.id, record);
  try {
    const db = await getDb();
    const all = (await db.getAll('simulationRuns')).filter((item) => item.id !== record.id);
    if (all.length >= MAX_SIMULATION_RUNS) {
      all.sort((a, b) => a.savedAtUtc.localeCompare(b.savedAtUtc));
      for (const old of all.slice(0, all.length - MAX_SIMULATION_RUNS + 1)) {
        await db.delete('simulationRuns', old.id);
      }
    }
    await db.put('simulationRuns', record);
    lastPersistenceWarning = null;
  } catch (err) {
    lastPersistenceWarning = `Simulation run cached in memory only (${err instanceof Error ? err.message : 'IndexedDB unavailable'}).`;
  }
  return record;
}

export async function listDesignAlternatives(): Promise<DesignAlternative[]> {
  try {
    const db = await getDb();
    const rows = await db.getAll('designAlternatives');
    return rows.sort((a, b) => b.savedAtUtc.localeCompare(a.savedAtUtc));
  } catch {
    return Array.from(memoryAlternatives.values());
  }
}

export async function saveDesignAlternative(alt: DesignAlternative): Promise<void> {
  memoryAlternatives.set(alt.id, alt);
  try {
    const db = await getDb();
    const all = (await db.getAll('designAlternatives')).filter((item) => item.id !== alt.id);
    if (all.length >= MAX_DESIGN_ALTERNATIVES) {
      all.sort((a, b) => a.savedAtUtc.localeCompare(b.savedAtUtc));
      for (const old of all.slice(0, all.length - MAX_DESIGN_ALTERNATIVES + 1)) {
        await db.delete('designAlternatives', old.id);
      }
    }
    await db.put('designAlternatives', alt);
    lastPersistenceWarning = null;
  } catch (err) {
    lastPersistenceWarning = `Design alternative cached in memory only (${err instanceof Error ? err.message : 'IndexedDB unavailable'}).`;
  }
}

export async function deleteDesignAlternative(id: string): Promise<void> {
  memoryAlternatives.delete(id);
  try {
    const db = await getDb();
    await db.delete('designAlternatives', id);
  } catch {
    // Non-fatal
  }
}
