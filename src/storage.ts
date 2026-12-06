import { Project, ProjectTemplate } from './types';

/**
 * Isolated Persistence Layer (IndexedDB today; swappable to Cloudflare Worker + R2 tomorrow).
 * UI screens must never interact with IndexedDB or localStorage directly — always go through this module.
 */

const DB_NAME = 'madar_projects_db';
const DB_VERSION = 1;

const STORES = {
  PROJECTS: 'projects',
  TEMPLATES: 'templates',
  FILE_HANDLES: 'file_handles',
  WORKBOOKS: 'workbooks',
  META: 'meta',
} as const;

export interface StoredFileHandleRecord {
  projectId: string;
  fileHandle: FileSystemFileHandle;
  directoryHandle?: FileSystemDirectoryHandle;
  fileName: string;
  linkedAt: string;
}

export interface StoredWorkbookRecord {
  projectId: string;
  fileName: string;
  sheetName: string;
  buffer: ArrayBuffer;
  updatedAt: string;
  backupBuffer?: ArrayBuffer;
  backupFileName?: string;
}

// Memory fallback if IndexedDB is blocked in a restricted environment
const memoryFallback: Record<string, Map<string, unknown>> = {
  [STORES.PROJECTS]: new Map(),
  [STORES.TEMPLATES]: new Map(),
  [STORES.FILE_HANDLES]: new Map(),
  [STORES.WORKBOOKS]: new Map(),
  [STORES.META]: new Map(),
};

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORES.PROJECTS)) {
          db.createObjectStore(STORES.PROJECTS, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.TEMPLATES)) {
          db.createObjectStore(STORES.TEMPLATES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.FILE_HANDLES)) {
          db.createObjectStore(STORES.FILE_HANDLES, { keyPath: 'projectId' });
        }
        if (!db.objectStoreNames.contains(STORES.WORKBOOKS)) {
          db.createObjectStore(STORES.WORKBOOKS, { keyPath: 'projectId' });
        }
        if (!db.objectStoreNames.contains(STORES.META)) {
          db.createObjectStore(STORES.META, { keyPath: 'key' });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

async function idbGetAll<T>(storeName: string): Promise<T[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memoryFallback[storeName].values()) as T[];
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).getAll();
    req.onsuccess = () => resolve((req.result as T[]) ?? []);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(storeName: string, key: string): Promise<T | undefined> {
  const db = await openDb();
  if (!db) {
    return memoryFallback[storeName].get(key) as T | undefined;
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T extends Record<string, unknown>>(storeName: string, value: T, fallbackKey: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryFallback[storeName].set(fallbackKey, value);
    return;
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName: string, key: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryFallback[storeName].delete(key);
    return;
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Projects API ---

export async function loadProjects(): Promise<Project[]> {
  const projects = await idbGetAll<Project>(STORES.PROJECTS);
  return projects.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

export async function loadProject(projectId: string): Promise<Project | undefined> {
  return idbGet<Project>(STORES.PROJECTS, projectId);
}

export async function saveProject(project: Project): Promise<void> {
  const updated: Project = {
    ...project,
    updatedAt: new Date().toISOString(),
  };
  await idbPut(STORES.PROJECTS, updated as unknown as Record<string, unknown>, updated.id);
}

export async function deleteProject(projectId: string): Promise<void> {
  await recordDeletedProjectId(projectId);
  await Promise.all([
    idbDelete(STORES.PROJECTS, projectId),
    idbDelete(STORES.FILE_HANDLES, projectId),
    idbDelete(STORES.WORKBOOKS, projectId),
  ]);
}

// --- Project Templates API ---

export async function loadTemplates(): Promise<ProjectTemplate[]> {
  const templates = await idbGetAll<ProjectTemplate>(STORES.TEMPLATES);
  return templates
    .map((t) => ({
      ...t,
      updatedAt: t.updatedAt || t.createdAt || new Date().toISOString(),
    }))
    .sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
}

export async function saveTemplate(template: ProjectTemplate): Promise<void> {
  const now = new Date().toISOString();
  const updated: ProjectTemplate = {
    ...template,
    createdAt: template.createdAt || now,
    updatedAt: now,
  };
  await idbPut(STORES.TEMPLATES, updated as unknown as Record<string, unknown>, updated.id);
}

export async function deleteTemplate(templateId: string): Promise<void> {
  await idbDelete(STORES.TEMPLATES, templateId);
}

// --- Linked Excel File Handles API ---

export async function saveFileHandle(record: StoredFileHandleRecord): Promise<void> {
  await idbPut(STORES.FILE_HANDLES, record as unknown as Record<string, unknown>, record.projectId);
}

export async function loadFileHandle(projectId: string): Promise<StoredFileHandleRecord | undefined> {
  return idbGet<StoredFileHandleRecord>(STORES.FILE_HANDLES, projectId);
}

export async function removeFileHandle(projectId: string): Promise<void> {
  await idbDelete(STORES.FILE_HANDLES, projectId);
}

// --- Original Excel Workbook Bytes API (Preserves untouched sheets/cells) ---

export async function saveOriginalWorkbook(record: StoredWorkbookRecord): Promise<void> {
  await idbPut(STORES.WORKBOOKS, record as unknown as Record<string, unknown>, record.projectId);
}

export async function loadOriginalWorkbook(projectId: string): Promise<StoredWorkbookRecord | undefined> {
  return idbGet<StoredWorkbookRecord>(STORES.WORKBOOKS, projectId);
}

// --- App Metadata API ---

export async function getActiveProjectId(): Promise<string | null> {
  const item = await idbGet<{ key: string; value: string }>(STORES.META, 'activeProjectId');
  return item?.value ?? null;
}

export async function setActiveProjectId(projectId: string | null): Promise<void> {
  if (!projectId) {
    await idbDelete(STORES.META, 'activeProjectId');
    return;
  }
  await idbPut(STORES.META, { key: 'activeProjectId', value: projectId }, 'activeProjectId');
}

// --- /api/sync Test-by-Test Merge & Offline-First Sync ---

export async function getDeletedProjectIds(): Promise<string[]> {
  const item = await idbGet<{ key: string; value: string[] }>(STORES.META, 'deletedProjectIds');
  return Array.isArray(item?.value) ? item.value : [];
}

export async function recordDeletedProjectId(projectId: string): Promise<void> {
  const existing = await getDeletedProjectIds();
  if (existing.includes(projectId)) return;
  await idbPut(
    STORES.META,
    { key: 'deletedProjectIds', value: [...existing, projectId] },
    'deletedProjectIds'
  );
}

export async function getPendingCloudSync(): Promise<boolean> {
  const item = await idbGet<{ key: string; value: boolean }>(STORES.META, 'pendingCloudSync');
  return Boolean(item?.value);
}

export async function setPendingCloudSync(pending: boolean): Promise<void> {
  await idbPut(STORES.META, { key: 'pendingCloudSync', value: pending }, 'pendingCloudSync');
}

function getTestTimestamp(test: { updatedAt?: string; history?: { timestamp: string }[] }, fallback: string): string {
  return test.updatedAt || test.history?.[0]?.timestamp || fallback || '';
}

function mergeTwoTests<T extends { id: string; updatedAt?: string; history?: { id: string; timestamp: string }[] }>(
  localTest: T,
  remoteTest: T,
  localProjUpdated: string,
  remoteProjUpdated: string
): T {
  const localTs = getTestTimestamp(localTest, localProjUpdated);
  const remoteTs = getTestTimestamp(remoteTest, remoteProjUpdated);
  const winner = localTs >= remoteTs ? localTest : remoteTest;

  // Merge history entries by id so neither device's history is lost
  const histMap = new Map<string, { id: string; timestamp: string }>();
  for (const h of remoteTest.history ?? []) histMap.set(h.id, h);
  for (const h of localTest.history ?? []) histMap.set(h.id, h);
  const mergedHistory = Array.from(histMap.values()).sort((a, b) =>
    b.timestamp.localeCompare(a.timestamp)
  );

  return {
    ...winner,
    history: mergedHistory,
  };
}

/**
 * Merges local and remote projects test-by-test using per-test `updatedAt` timestamps,
 * unioning new systems/components/tests from both devices while respecting deleted IDs.
 */
export function mergeProjectsTestByTest(
  localProjects: Project[],
  remoteProjects: Project[],
  deletedProjectIds: string[] = []
): Project[] {
  const deletedProjSet = new Set(deletedProjectIds);
  const localMap = new Map(localProjects.map((p) => [p.id, p]));
  const remoteMap = new Map(remoteProjects.map((p) => [p.id, p]));
  const allProjectIds = new Set([...localMap.keys(), ...remoteMap.keys()]);

  const merged: Project[] = [];

  for (const pid of allProjectIds) {
    if (deletedProjSet.has(pid)) continue;
    const local = localMap.get(pid);
    const remote = remoteMap.get(pid);

    if (!local && remote) {
      merged.push(remote);
      continue;
    }
    if (local && !remote) {
      merged.push(local);
      continue;
    }
    if (!local || !remote) continue;

    const deletedItemIds = new Set<string>([
      ...(local.deletedIds ?? []),
      ...(remote.deletedIds ?? []),
    ]);

    const baseProject =
      String(local.updatedAt) >= String(remote.updatedAt) ? local : remote;

    const sysMap = new Map<string, Project['systems'][number]>();
    for (const sys of remote.systems) {
      if (!deletedItemIds.has(sys.id)) sysMap.set(sys.id, sys);
    }

    for (const lSys of local.systems) {
      if (deletedItemIds.has(lSys.id)) continue;
      const rSys = sysMap.get(lSys.id);
      if (!rSys) {
        sysMap.set(lSys.id, lSys);
        continue;
      }

      const compMap = new Map<string, Project['systems'][number]['components'][number]>();
      for (const rc of rSys.components) {
        if (!deletedItemIds.has(rc.id)) compMap.set(rc.id, rc);
      }

      for (const lc of lSys.components) {
        if (deletedItemIds.has(lc.id)) continue;
        const rc = compMap.get(lc.id);
        if (!rc) {
          compMap.set(lc.id, lc);
          continue;
        }

        const testMap = new Map(rc.tests.map((t) => [t.id, t]));
        for (const lt of lc.tests) {
          if (deletedItemIds.has(lt.id)) {
            testMap.delete(lt.id);
            continue;
          }
          const rt = testMap.get(lt.id);
          if (!rt) {
            testMap.set(lt.id, lt);
          } else {
            testMap.set(
              lt.id,
              mergeTwoTests(lt, rt, local.updatedAt, remote.updatedAt)
            );
          }
        }

        const mergedCompBase =
          String(local.updatedAt) >= String(remote.updatedAt) ? lc : rc;
        compMap.set(lc.id, {
          ...mergedCompBase,
          tests: Array.from(testMap.values()).filter((t) => !deletedItemIds.has(t.id)),
        });
      }

      const mergedSysBase =
        String(local.updatedAt) >= String(remote.updatedAt) ? lSys : rSys;
      sysMap.set(lSys.id, {
        ...mergedSysBase,
        components: Array.from(compMap.values()),
      });
    }

    merged.push({
      ...baseProject,
      updatedAt:
        String(local.updatedAt) >= String(remote.updatedAt)
          ? local.updatedAt
          : remote.updatedAt,
      deletedIds: Array.from(deletedItemIds),
      systems: Array.from(sysMap.values()),
    });
  }

  return merged;
}

export async function syncWithApiSync(
  localProjects: Project[]
): Promise<{ projects: Project[]; syncedAt: string } | null> {
  const deletedIds = await getDeletedProjectIds();

  // Pull from existing /api/sync behind the deployed password gate
  const getRes = await fetch('/api/sync', {
    method: 'GET',
    credentials: 'include',
  });
  if (!getRes.ok) {
    throw new Error(`تعذرت المزامنة (${getRes.status})`);
  }
  const remotePayload = (await getRes.json()) as {
    projects?: Project[];
    deletedProjectIds?: string[];
  };
  const remoteProjects = Array.isArray(remotePayload.projects) ? remotePayload.projects : [];
  const combinedDeleted = Array.from(
    new Set([...deletedIds, ...(remotePayload.deletedProjectIds ?? [])])
  );

  const mergedProjects = mergeProjectsTestByTest(localProjects, remoteProjects, combinedDeleted);

  const putRes = await fetch('/api/sync', {
    method: 'PUT',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projects: mergedProjects,
      deletedProjectIds: combinedDeleted,
    }),
  });
  if (!putRes.ok) {
    throw new Error(`تعذر رفع التعديلات (${putRes.status})`);
  }

  const syncedAt = new Date().toISOString();
  for (const p of mergedProjects) {
    await idbPut(STORES.PROJECTS, p as unknown as Record<string, unknown>, p.id);
  }
  await setPendingCloudSync(false);

  return { projects: mergedProjects, syncedAt };
}
