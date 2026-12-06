import { Project, ProjectTemplate } from './types';

/**
 * Isolated Persistence Layer: IndexedDB (offline-first) + server sync to the Cloudflare Worker (KV).
 * Server sync (see worker/index.js): every local write is queued and pushed to /api/sync/<store>/<id>;
 * on boot (loadProjects) pending writes are flushed, then the server is pulled.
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
  await syncOnBoot();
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
  queueSync('projects', updated.id, 'put');
}

export async function deleteProject(projectId: string): Promise<void> {
  await recordDeletedProjectId(projectId);
  await Promise.all([
    idbDelete(STORES.PROJECTS, projectId),
    idbDelete(STORES.FILE_HANDLES, projectId),
    idbDelete(STORES.WORKBOOKS, projectId),
  ]);
  queueSync('projects', projectId, 'del');
  queueSync('workbooks', projectId, 'del');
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
  queueSync('templates', updated.id, 'put');
}

export async function deleteTemplate(templateId: string): Promise<void> {
  await idbDelete(STORES.TEMPLATES, templateId);
  queueSync('templates', templateId, 'del');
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
  queueSync('workbooks', record.projectId, 'put');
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

/**
 * Manual "sync now": adapter onto the deployed per-object /api/sync/<store>/<id> layer
 * (auth worker + KV). Flushes queued writes, then pulls; projects changed on both sides
 * are merged test-by-test before being written locally and re-queued for push.
 */
export async function syncWithApiSync(
  _localProjects: Project[]
): Promise<{ projects: Project[]; syncedAt: string } | null> {
  bootSynced = null;
  await pullFromServer();
  if (lastSyncError) throw new Error(`تعذرت المزامنة (${lastSyncError})`);
  await setPendingCloudSync(Object.keys(readPending()).length > 0);
  const projects = await idbGetAll<Project>(STORES.PROJECTS);
  return { projects, syncedAt: new Date().toISOString() };
}

// ---------------------------------------------------------------------------
// Server sync (Cloudflare Worker + KV). Offline-first: IndexedDB stays the source the UI reads.
// ---------------------------------------------------------------------------

type SyncStore = 'projects' | 'templates' | 'workbooks';
type SyncOp = 'put' | 'del';

const SYNC_API = '/api/sync';
const PENDING_KEY = 'madar_sync_pending_v1';
const SYNC_HEADERS = { 'X-Requested-With': 'madar' };
const STORE_NAME: Record<SyncStore, string> = {
  projects: STORES.PROJECTS,
  templates: STORES.TEMPLATES,
  workbooks: STORES.WORKBOOKS,
};

function readPending(): Record<string, SyncOp> {
  try {
    return JSON.parse(localStorage.getItem(PENDING_KEY) || '{}') as Record<string, SyncOp>;
  } catch {
    return {};
  }
}
function writePending(p: Record<string, SyncOp>): void {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify(p));
  } catch {
    // ignore quota / private mode
  }
}

let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushing: Promise<void> | null = null;
let lastSyncError: string | null = null;

export function getLastSyncError(): string | null {
  return lastSyncError;
}

function queueSync(store: SyncStore, id: string, op: SyncOp): void {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return;
  const pending = readPending();
  pending[`${store}:${id}`] = op;
  writePending(pending);
  if (flushTimer) clearTimeout(flushTimer);
  flushTimer = setTimeout(() => void flushPending(), 1500);
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    bin += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(bin);
}
function fromBase64(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

async function remoteFetch(path: string, init: RequestInit = {}, timeoutMs = 15000): Promise<Response | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${SYNC_API}${path}`, {
      ...init,
      credentials: 'same-origin',
      headers: { ...SYNC_HEADERS, ...(init.headers || {}) },
      signal: ctrl.signal,
    });
    if (res.status === 401) {
      lastSyncError = 'unauthorized';
      return null;
    }
    return res;
  } catch (err) {
    lastSyncError = err instanceof Error ? err.message : 'network';
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Builds the JSON body + updatedAt for one local record, or null if it no longer exists locally. */
async function buildPayload(store: SyncStore, id: string): Promise<{ body: string; updatedAt: string } | null> {
  if (store === 'workbooks') {
    const rec = await idbGet<StoredWorkbookRecord>(STORES.WORKBOOKS, id);
    if (!rec) return null;
    const { backupBuffer: _b, backupFileName: _n, buffer, ...rest } = rec;
    return { body: JSON.stringify({ ...rest, b64: toBase64(buffer) }), updatedAt: rec.updatedAt || new Date().toISOString() };
  }
  const rec = await idbGet<Record<string, unknown>>(STORE_NAME[store], id);
  if (!rec) return null;
  const updatedAt = (rec.updatedAt as string) || (rec.createdAt as string) || new Date().toISOString();
  return { body: JSON.stringify(rec), updatedAt };
}

export function flushPending(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    const pending = readPending();
    for (const [key, op] of Object.entries(pending)) {
      const sep = key.indexOf(':');
      const store = key.slice(0, sep) as SyncStore;
      const id = key.slice(sep + 1);
      let res: Response | null = null;
      if (op === 'del') {
        res = await remoteFetch(`/${store}/${encodeURIComponent(id)}`, { method: 'DELETE' });
      } else {
        const payload = await buildPayload(store, id);
        if (!payload) {
          res = await remoteFetch(`/${store}/${encodeURIComponent(id)}`, { method: 'DELETE' });
        } else {
          res = await remoteFetch(`/${store}/${encodeURIComponent(id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'X-Updated-At': payload.updatedAt },
            body: payload.body,
          });
        }
      }
      if (!res) break; // offline / unauthorized: keep the queue, retry later
      if (res.ok) {
        lastSyncError = null;
        const cur = readPending();
        if (cur[key] === op) {
          delete cur[key];
          writePending(cur);
        }
      } else {
        lastSyncError = `HTTP ${res.status}`;
      }
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
}

interface RemoteIndexItem {
  store: SyncStore;
  id: string;
  updatedAt: string;
  deleted: boolean;
}

let bootSynced: Promise<void> | null = null;
function syncOnBoot(): Promise<void> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return Promise.resolve();
  if (!bootSynced) {
    bootSynced = pullFromServer().catch(() => {
      // never block the app on sync problems
    });
  }
  return bootSynced;
}

async function pullFromServer(): Promise<void> {
  await flushPending();
  const res = await remoteFetch('/index', {}, 8000);
  if (!res || !res.ok) return;
  const { items } = (await res.json()) as { items: RemoteIndexItem[] };
  const pending = readPending();
  const remote = new Map(items.map((i) => [`${i.store}:${i.id}`, i]));

  for (const store of ['projects', 'templates', 'workbooks'] as SyncStore[]) {
    const locals = await idbGetAll<Record<string, unknown>>(STORE_NAME[store]);
    const localMap = new Map<string, Record<string, unknown>>();
    for (const l of locals) localMap.set(String(store === 'workbooks' ? l.projectId : l.id), l);

    // Server -> local
    for (const item of items.filter((i) => i.store === store)) {
      const key = `${store}:${item.id}`;
      if (pending[key]) continue; // local change not yet pushed wins for now
      const local = localMap.get(item.id);
      const localStamp = local ? String(local.updatedAt || local.createdAt || '') : '';
      if (item.deleted) {
        if (local && localStamp <= item.updatedAt) {
          await idbDelete(STORE_NAME[store], item.id);
          if (store === 'projects') await idbDelete(STORES.FILE_HANDLES, item.id);
        }
        continue;
      }
      if (local && localStamp >= item.updatedAt) continue;
      const r = await remoteFetch(`/${store}/${encodeURIComponent(item.id)}`);
      if (!r || !r.ok) continue;
      const data = (await r.json()) as Record<string, unknown>;
      if (store === 'templates' && !data.updatedAt) {
        data.updatedAt = data.createdAt || new Date().toISOString();
      }
      if (store === 'projects' && local) {
        const [mergedProj] = mergeProjectsTestByTest([local as unknown as Project], [data as unknown as Project]);
        if (mergedProj) {
          const out = { ...mergedProj, updatedAt: item.updatedAt } as unknown as Record<string, unknown>;
          await idbPut(STORES.PROJECTS, out, item.id);
          continue;
        }
      }
      if (store === 'workbooks') {
        const { b64, ...rest } = data as { b64: string } & Record<string, unknown>;
        const prev = local as unknown as StoredWorkbookRecord | undefined;
        const rec: StoredWorkbookRecord = {
          ...(rest as unknown as StoredWorkbookRecord),
          buffer: fromBase64(b64),
          backupBuffer: prev?.backupBuffer,
          backupFileName: prev?.backupFileName,
        };
        await idbPut(STORES.WORKBOOKS, rec as unknown as Record<string, unknown>, item.id);
      } else {
        await idbPut(STORE_NAME[store], data, item.id);
      }
    }

    // Local -> server (first-time migration of data that only exists on this device)
    for (const [id] of localMap) {
      const key = `${store}:${id}`;
      if (!remote.has(key) && !pending[key]) pending[key] = 'put';
    }
  }
  writePending(pending);
  if (Object.keys(pending).length) await flushPending();
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => void flushPending());
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && Object.keys(readPending()).length) void flushPending();
  });
}
