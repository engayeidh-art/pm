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

// --- Cloudflare Personal Sync API (Offline-First + Timestamp Merge) ---

export interface CloudSyncConfig {
  workerUrl: string;
  syncKey: string;
  lastSyncedAt?: string;
}

export async function getCloudSyncConfig(): Promise<CloudSyncConfig | null> {
  const item = await idbGet<{ key: string; value: CloudSyncConfig }>(
    STORES.META,
    'cloudSyncConfig'
  );
  return item?.value ?? null;
}

export async function setCloudSyncConfig(config: CloudSyncConfig | null): Promise<void> {
  if (!config) {
    await idbDelete(STORES.META, 'cloudSyncConfig');
    return;
  }
  await idbPut(STORES.META, { key: 'cloudSyncConfig', value: config }, 'cloudSyncConfig');
}

export async function syncProjectsWithCloud(
  localProjects: Project[]
): Promise<{ projects: Project[]; syncedAt: string } | null> {
  const cfg = await getCloudSyncConfig();
  if (!cfg || !cfg.workerUrl.trim()) return null;

  const baseUrl = cfg.workerUrl.trim().replace(/\/+$/, '');
  const endpoint = `${baseUrl}/sync`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (cfg.syncKey.trim()) {
    headers['X-Madar-Key'] = cfg.syncKey.trim();
  }

  // 1. Pull remote first so we never overwrite newer remote edits
  const getRes = await fetch(endpoint, { method: 'GET', headers });
  if (!getRes.ok) {
    throw new Error(`Cloud pull failed (${getRes.status})`);
  }
  const remotePayload = (await getRes.json()) as { projects?: Project[] };
  const remoteProjects = Array.isArray(remotePayload.projects) ? remotePayload.projects : [];

  // 2. Timestamp-safe merge (newer updatedAt wins per project)
  const mergedMap = new Map<string, Project>();
  for (const r of remoteProjects) mergedMap.set(r.id, r);
  for (const l of localProjects) {
    const r = mergedMap.get(l.id);
    if (!r || String(l.updatedAt) >= String(r.updatedAt)) {
      mergedMap.set(l.id, l);
    }
  }
  const mergedList = Array.from(mergedMap.values());

  // 3. Push merged state back to Cloudflare Worker
  const putRes = await fetch(endpoint, {
    method: 'PUT',
    headers,
    body: JSON.stringify({ projects: mergedList }),
  });
  if (!putRes.ok) {
    throw new Error(`Cloud push failed (${putRes.status})`);
  }
  const putPayload = (await putRes.json()) as { projects?: Project[]; syncedAt?: string };
  const finalProjects = Array.isArray(putPayload.projects) ? putPayload.projects : mergedList;
  const syncedAt = putPayload.syncedAt ?? new Date().toISOString();

  for (const p of finalProjects) {
    await idbPut(STORES.PROJECTS, p as unknown as Record<string, unknown>, p.id);
  }
  await setCloudSyncConfig({ ...cfg, lastSyncedAt: syncedAt });

  return { projects: finalProjects, syncedAt };
}
