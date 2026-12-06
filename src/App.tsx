import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Cloud,
  Download,
  FileSpreadsheet,
  FolderKanban,
  Gauge,
  Layers,
  Lock,
  LogOut,
  Menu,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import {
  AppScreen,
  ComponentItem,
  ExcelColumnMapping,
  Project,
  ProjectTemplate,
  ReviewCode,
  SyncIndicatorState,
  TestStatus,
} from './types';
import {
  createDefaultSetup,
  createSampleProject,
  generateId,
  STATUS_LABEL_MAP,
} from './defaults';
import {
  deleteProject,
  deleteTemplate,
  getActiveProjectId,
  getPendingCloudSync,
  loadFileHandle,
  loadOriginalWorkbook,
  loadProjects,
  loadTemplates,
  saveFileHandle,
  saveOriginalWorkbook,
  saveProject,
  saveTemplate,
  setActiveProjectId,
  setPendingCloudSync,
  StoredFileHandleRecord,
  syncWithApiSync,
} from './storage';
import { evaluateProject } from './engine/dependencies';
import { migrateProjectStatuses } from './engine/migration';
import { evaluateProjectSchedule } from './engine/schedule';
import {
  buildDailyReportWorkbookBuffer,
  buildUpdatedWorkbookBuffer,
  computeExternalDiff,
  ExternalDiffSummary,
  generateSampleWorkbookBuffer,
  mergeImportIntoProject,
  readWorkbookFromBuffer,
} from './engine/excel';
import {
  createBackupCopy,
  downloadWorkbookBuffer,
  ensureHandlePermission,
  isFileSystemAccessSupported,
  readFileFromHandle,
  shareOrDownloadWorkbook,
  writeBufferToHandle,
} from './engine/fileSync';
import { SyncIndicator } from './components/SyncIndicator';
import { TodayView } from './components/TodayView';
import { ScheduleView } from './components/ScheduleView';
import { ProjectsView } from './components/ProjectsView';
import { ProjectSetupView } from './components/ProjectSetupView';
import { ImportView } from './components/ImportView';
import { SystemsView } from './components/SystemsView';
import { SystemTreeView } from './components/SystemTreeView';
import { AttentionTab, AttentionView } from './components/AttentionView';
import { ExportView } from './components/ExportView';
import { GlobalSearchModal } from './components/GlobalSearchModal';
import { ModalPortal } from './components/ModalPortal';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [projects, setProjects] = useState<Project[]>([]);
  const [templates, setTemplates] = useState<ProjectTemplate[]>([]);
  const [activeProjectId, setActiveProjId] = useState<string | null>(null);
  const [screen, setScreen] = useState<AppScreen>('control');
  const [showMobileMenu, setShowMobileMenu] = useState(false);

  // Navigation context for Tree, Schedule, Attention, and Global Search
  const [selectedSystemId, setSelectedSystemId] = useState<string | null>(null);
  const [highlightedSystemId, setHighlightedSystemId] = useState<string | null>(null);
  const [highlightedComponentId, setHighlightedComponentId] = useState<string | null>(null);
  const [highlightedTestId, setHighlightedTestId] = useState<string | null>(null);
  const [returnContext, setReturnContext] = useState<{ screen: AppScreen; label: string } | null>(null);
  const [undoBulkSnapshot, setUndoBulkSnapshot] = useState<Project | null>(null);
  const [attentionInitialTab, setAttentionInitialTab] = useState<AttentionTab>('failed');
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);

  // /api/sync state
  const [pendingCloudSync, setPendingCloudSyncState] = useState(false);
  const [cloudSyncing, setCloudSyncing] = useState(false);
  const [cloudStatusMsg, setCloudStatusMsg] = useState<string | null>(null);

  // Direct Excel File Sync state
  const [linkedHandleRecord, setLinkedHandleRecord] = useState<StoredFileHandleRecord | null>(null);
  const [syncState, setSyncState] = useState<SyncIndicatorState>('unlinked');
  const [lockBannerMessage, setLockBannerMessage] = useState<string | null>(null);
  const [externalDiffModal, setExternalDiffModal] = useState<{
    diff: ExternalDiffSummary;
    buffer: ArrayBuffer;
    fileName: string;
  } | null>(null);

  const autoSaveTimerRef = useRef<number | null>(null);
  const activeProjectRef = useRef<Project | null>(null);
  const handleRecordRef = useRef<StoredFileHandleRecord | null>(null);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? null,
    [projects, activeProjectId]
  );

  activeProjectRef.current = activeProject;
  handleRecordRef.current = linkedHandleRecord;

  const evaluation = useMemo(
    () => (activeProject ? evaluateProject(activeProject) : null),
    [activeProject]
  );

  const scheduleEval = useMemo(
    () => (activeProject && evaluation ? evaluateProjectSchedule(activeProject, evaluation) : null),
    [activeProject, evaluation]
  );

  // --- Global Keyboard Shortcuts (⌘K / Ctrl+K / / to open Global Search) ---
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeProjectRef.current) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setGlobalSearchOpen((prev) => !prev);
        return;
      }
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement | null;
        const tag = target?.tagName?.toUpperCase();
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target?.isContentEditable
        ) {
          return;
        }
        e.preventDefault();
        setGlobalSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // --- Initial Boot Load from src/storage.ts (No Auto-Demo Creation) ---
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        let loadedProjects = await loadProjects();
        const loadedTemplates = await loadTemplates();
        const savedActiveId = await getActiveProjectId();
        const pendingSync = await getPendingCloudSync();
        if (mounted) setPendingCloudSyncState(pendingSync);

        // Migrate legacy statuses idempotently & ensure plannedStart/plannedFinish mapping keys
        loadedProjects = loadedProjects.map((p) =>
          migrateProjectStatuses({
            ...p,
            setup: {
              ...p.setup,
              mapping: {
                ...p.setup.mapping,
                plannedStart: p.setup.mapping.plannedStart || 'Planned Start',
                plannedFinish: p.setup.mapping.plannedFinish || 'Planned Finish',
              },
            },
          })
        );

        if (!mounted) return;
        setProjects(loadedProjects);
        setTemplates(loadedTemplates);

        const resolvedActiveId =
          savedActiveId && loadedProjects.some((p) => p.id === savedActiveId)
            ? savedActiveId
            : loadedProjects[0]?.id ?? null;

        setActiveProjId(resolvedActiveId);
        setScreen(resolvedActiveId ? 'control' : 'projects');
      } finally {
        if (mounted) setBooting(false);
      }
    })();

    return () => {
      mounted = false;
    };
  }, []);

  // --- Reconnect Stored FileHandle & Detect External Excel Changes ---
  const checkExternalChangesForProject = useCallback(
    async (proj: Project, record: StoredFileHandleRecord, askPermission = false) => {
      const granted = await ensureHandlePermission(
        record.fileHandle,
        'readwrite',
        askPermission
      );
      if (!granted) {
        setSyncState('permission_needed');
        return;
      }

      try {
        const { file, buffer } = await readFileFromHandle(record.fileHandle);
        const knownLastMod = proj.fileSync?.lastModified ?? 0;

        if (knownLastMod > 0 && file.lastModified > knownLastMod + 1000) {
          const diff = computeExternalDiff(proj, buffer, file.lastModified);
          setSyncState('external_changed');
          setExternalDiffModal({
            diff,
            buffer,
            fileName: file.name,
          });
        } else {
          setSyncState(proj.pendingChangesCount > 0 ? 'pending' : 'saved');
        }
      } catch {
        setSyncState('permission_needed');
      }
    },
    []
  );

  useEffect(() => {
    if (!activeProjectId) {
      setLinkedHandleRecord(null);
      setSyncState('unlinked');
      return;
    }

    let cancelled = false;
    (async () => {
      const record = await loadFileHandle(activeProjectId);
      if (cancelled) return;

      if (!record) {
        setLinkedHandleRecord(null);
        if (!isFileSystemAccessSupported()) {
          setSyncState('manual_fallback');
        } else {
          setSyncState(activeProjectRef.current?.fileSync?.fileName ? 'manual_fallback' : 'unlinked');
        }
        return;
      }

      setLinkedHandleRecord(record);
      const proj = activeProjectRef.current;
      if (proj) {
        await checkExternalChangesForProject(proj, record, false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeProjectId, checkExternalChangesForProject]);

  // --- Direct Write to Linked Excel File (with First-Write Backup + Lock Recovery) ---
  const flushDirectWriteToDisk = useCallback(async () => {
    const proj = activeProjectRef.current;
    const record = handleRecordRef.current;
    if (!proj || !record) return;

    setSyncState('saving');
    setLockBannerMessage(null);

    try {
      const storedWb = await loadOriginalWorkbook(proj.id);
      const originalBuffer = storedWb?.buffer ?? null;

      let backupFileName = proj.fileSync?.backupFileName;
      let backupCreatedAt = proj.fileSync?.backupCreatedAt;

      if (!backupCreatedAt && originalBuffer) {
        const backupRes = await createBackupCopy(
          originalBuffer,
          record.fileName,
          record.directoryHandle
        );
        if (backupRes.ok) {
          backupFileName = backupRes.backupFileName;
          backupCreatedAt = new Date().toISOString();
        }
      }

      const updatedBuffer = buildUpdatedWorkbookBuffer(originalBuffer, proj, {
        includeSummarySheet: false,
      });

      const writeRes = await writeBufferToHandle(record.fileHandle, updatedBuffer);
      if (!writeRes.ok) {
        if (writeRes.permissionDenied) {
          setSyncState('permission_needed');
        } else {
          setSyncState('locked');
          setLockBannerMessage(
            writeRes.errorMessage ||
              'الملف مفتوح حالياً في Excel — سكّر الملف في Excel ثم اضغط إعادة المحاولة.'
          );
        }
        return;
      }

      await saveOriginalWorkbook({
        projectId: proj.id,
        fileName: record.fileName,
        sheetName: proj.fileSync?.sheetName || 'Electrical_QAQC',
        buffer: updatedBuffer,
        updatedAt: new Date().toISOString(),
      });

      const cleanedProject: Project = {
        ...proj,
        pendingChangesCount: 0,
        fileSync: proj.fileSync
          ? {
              ...proj.fileSync,
              lastModified: writeRes.lastModified ?? Date.now(),
              lastSyncedAt: new Date().toISOString(),
              backupCreatedAt,
              backupFileName,
            }
          : undefined,
        systems: proj.systems.map((s) => ({
          ...s,
          components: s.components.map((c) => ({ ...c, dirty: false })),
        })),
      };

      await saveProject(cleanedProject);
      setProjects((prev) => prev.map((p) => (p.id === cleanedProject.id ? cleanedProject : p)));
      setSyncState('saved');
      setLockBannerMessage(null);
    } catch {
      setSyncState('locked');
      setLockBannerMessage('سكّر الملف في Excel ثم أعد المحاولة لإتمام الحفظ التلقائي.');
    }
  }, []);

  const scheduleAutoSaveToDisk = useCallback(() => {
    if (!handleRecordRef.current) {
      setSyncState('manual_fallback');
      return;
    }
    setSyncState('pending');
    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
    }
    autoSaveTimerRef.current = window.setTimeout(() => {
      void flushDirectWriteToDisk();
    }, 2000);
  }, [flushDirectWriteToDisk]);

  // --- Central Project Updater ---
  const handleUpdateProject = useCallback(
    (updater: (prev: Project) => Project, triggerExcelSync = true) => {
      setProjects((prevList) => {
        const current = prevList.find((p) => p.id === activeProjectId);
        if (!current) return prevList;
        const nextRaw = updater(current);
        const next: Project = {
          ...nextRaw,
          updatedAt: new Date().toISOString(),
          pendingChangesCount: triggerExcelSync
            ? (nextRaw.pendingChangesCount ?? current.pendingChangesCount) + 1
            : nextRaw.pendingChangesCount,
        };
        activeProjectRef.current = next;
        void saveProject(next);
        setPendingCloudSyncState(true);
        void setPendingCloudSync(true);
        if (triggerExcelSync) {
          scheduleAutoSaveToDisk();
        }
        return prevList.map((p) => (p.id === next.id ? next : p));
      });
    },
    [activeProjectId, scheduleAutoSaveToDisk]
  );

  // --- Project CRUD & Templates ---
  const handleSelectProject = async (projectId: string) => {
    setActiveProjId(projectId);
    await setActiveProjectId(projectId);
    setSelectedSystemId(null);
    setScreen('control');
  };

  const handleCreateProject = async (opts: {
    name: string;
    code: string;
    description: string;
    templateId?: string;
    loadDemo?: boolean;
  }) => {
    let created: Project;
    if (opts.loadDemo) {
      const sample = createSampleProject();
      created = {
        ...sample,
        id: generateId('proj'),
        name: opts.name || sample.name,
        code: opts.code || sample.code,
        description: opts.description || sample.description,
      };
      const sampleBuf = generateSampleWorkbookBuffer();
      await saveOriginalWorkbook({
        projectId: created.id,
        fileName: 'sample-electrical-qaqc.xlsx',
        sheetName: 'Electrical_QAQC',
        buffer: sampleBuf,
        updatedAt: new Date().toISOString(),
      });
    } else {
      const tpl = opts.templateId ? templates.find((t) => t.id === opts.templateId) : undefined;
      const now = new Date().toISOString();
      created = {
        id: generateId('proj'),
        name: opts.name,
        code: opts.code,
        description: opts.description,
        createdAt: now,
        updatedAt: now,
        setup: tpl ? structuredClone(tpl.setup) : createDefaultSetup(),
        systems: [],
        dependencies: [],
        pendingChangesCount: 0,
      };
    }

    await saveProject(created);
    await setActiveProjectId(created.id);
    setProjects((prev) => [created, ...prev]);
    setActiveProjId(created.id);
    setSelectedSystemId(null);
    setScreen(opts.loadDemo ? 'control' : 'setup');
  };

  const handleDeleteProject = async (projectId: string) => {
    await deleteProject(projectId);
    setProjects((prev) => {
      const next = prev.filter((p) => p.id !== projectId);
      if (activeProjectId === projectId) {
        const nextActive = next[0]?.id ?? null;
        setActiveProjId(nextActive);
        void setActiveProjectId(nextActive);
        if (!nextActive) setScreen('projects');
      }
      return next;
    });
  };

  const handleSaveAsTemplate = async (name: string, description: string) => {
    if (!activeProject) return;
    const now = new Date().toISOString();
    const tpl: ProjectTemplate = {
      id: generateId('ptpl'),
      name,
      description,
      createdAt: now,
      updatedAt: now,
      setup: structuredClone(activeProject.setup),
    };
    await saveTemplate(tpl);
    setTemplates((prev) => [tpl, ...prev]);
  };

  const handleDeleteTemplate = async (templateId: string) => {
    await deleteTemplate(templateId);
    setTemplates((prev) => prev.filter((t) => t.id !== templateId));
  };

  const handleApplyTemplate = (tpl: ProjectTemplate) => {
    handleUpdateProject(
      (prev) => ({
        ...prev,
        setup: structuredClone(tpl.setup),
      }),
      false
    );
  };

  // --- Excel Import & Direct File Linking ---
  const handleConfirmImport = async (payload: {
    workbook: XLSX.WorkBook;
    buffer: ArrayBuffer;
    sheetName: string;
    mapping: ExcelColumnMapping;
    fileName: string;
    lastModified: number;
    mode: 'fs_api' | 'manual_upload';
    fileHandle?: FileSystemFileHandle;
    directoryHandle?: FileSystemDirectoryHandle;
  }) => {
    if (!activeProject) return;

    const { project: merged } = mergeImportIntoProject(
      activeProject,
      payload.workbook,
      payload.sheetName,
      payload.mapping,
      {
        fileName: payload.fileName,
        lastModified: payload.lastModified,
        mode: payload.mode,
      }
    );

    await saveOriginalWorkbook({
      projectId: merged.id,
      fileName: payload.fileName,
      sheetName: payload.sheetName,
      buffer: payload.buffer,
      updatedAt: new Date().toISOString(),
    });

    if (payload.fileHandle) {
      const handleRec: StoredFileHandleRecord = {
        projectId: merged.id,
        fileHandle: payload.fileHandle,
        directoryHandle: payload.directoryHandle,
        fileName: payload.fileName,
        linkedAt: new Date().toISOString(),
      };
      await saveFileHandle(handleRec);
      setLinkedHandleRecord(handleRec);
      setSyncState('saved');
    } else {
      setSyncState('manual_fallback');
    }

    await saveProject(merged);
    setProjects((prev) => prev.map((p) => (p.id === merged.id ? merged : p)));
    setSelectedSystemId(null);
    setScreen('control');
  };

  const handleMergeExternalChanges = async () => {
    if (!activeProject || !externalDiffModal) return;
    const { workbook, sheetNames } = readWorkbookFromBuffer(externalDiffModal.buffer);
    const sheetName =
      activeProject.fileSync?.sheetName && sheetNames.includes(activeProject.fileSync.sheetName)
        ? activeProject.fileSync.sheetName
        : sheetNames[0];

    const { project: merged } = mergeImportIntoProject(
      activeProject,
      workbook,
      sheetName,
      activeProject.setup.mapping,
      {
        fileName: externalDiffModal.fileName,
        lastModified: externalDiffModal.diff.lastModified,
        mode: 'fs_api',
      }
    );

    await saveOriginalWorkbook({
      projectId: merged.id,
      fileName: externalDiffModal.fileName,
      sheetName,
      buffer: externalDiffModal.buffer,
      updatedAt: new Date().toISOString(),
    });
    await saveProject(merged);
    setProjects((prev) => prev.map((p) => (p.id === merged.id ? merged : p)));
    setExternalDiffModal(null);
    setSyncState('saved');
  };

  // --- Test, Schedule, WIR, & Bulk Qty Mutations ---
  const handleUpdateTest = (
    systemId: string,
    componentId: string,
    testId: string,
    patch: {
      status: TestStatus;
      wirNumber: string;
      reviewCode: ReviewCode;
      testDate: string;
      note: string;
      reading?: string;
      readingUnit?: string;
    }
  ) => {
    handleUpdateProject((prev) => ({
      ...prev,
      systems: prev.systems.map((sys) =>
        sys.id !== systemId
          ? sys
          : {
              ...sys,
              components: sys.components.map((comp) =>
                comp.id !== componentId
                  ? comp
                  : {
                      ...comp,
                      dirty: true,
                      tests: comp.tests.map((t) => {
                        if (t.id !== testId) return t;
                        const statusChanged = t.status !== patch.status;
                        const summary = statusChanged
                          ? `تغيير الحالة: ${STATUS_LABEL_MAP[t.status]} ← ${STATUS_LABEL_MAP[patch.status]}`
                          : 'تحديث بيانات الاختبار (WIR / ملاحظات)';
                        const now = new Date().toISOString();
                        return {
                          ...t,
                          ...patch,
                          updatedAt: now,
                          history: [
                            {
                              id: generateId('hist'),
                              timestamp: now,
                              previousStatus: t.status,
                              newStatus: patch.status,
                              wirNumber: patch.wirNumber,
                              reviewCode: patch.reviewCode,
                              testDate: patch.testDate,
                              note: patch.note,
                              summary,
                            },
                            ...t.history,
                          ],
                        };
                      }),
                    }
              ),
            }
      ),
    }));
  };

  const handleUpdateScheduleDates = (
    kind: 'system' | 'component',
    systemId: string,
    componentId: string | undefined,
    plannedStart: string,
    plannedFinish: string
  ) => {
    handleUpdateProject((prev) => ({
      ...prev,
      systems: prev.systems.map((sys) => {
        if (sys.id !== systemId) return sys;
        if (kind === 'system') {
          return {
            ...sys,
            plannedStart,
            plannedFinish,
          };
        }
        return {
          ...sys,
          components: sys.components.map((comp) =>
            comp.id !== componentId
              ? comp
              : {
                  ...comp,
                  plannedStart,
                  plannedFinish,
                  dirty: true,
                }
          ),
        };
      }),
    }));
  };

  const handleClearScheduleDates = (systemId?: string) => {
    handleUpdateProject((prev) => ({
      ...prev,
      systems: prev.systems.map((sys) => {
        if (systemId && sys.id !== systemId) return sys;
        return {
          ...sys,
          plannedStart: '',
          plannedFinish: '',
          components: sys.components.map((comp) => ({
            ...comp,
            plannedStart: '',
            plannedFinish: '',
            dirty: true,
          })),
        };
      }),
    }));
  };

  const handleBulkUpdateScheduleDates = (
    updates: {
      kind: 'system' | 'component';
      systemId: string;
      componentId?: string;
      plannedStart: string;
      plannedFinish: string;
    }[]
  ) => {
    if (updates.length === 0) return;
    const sysMap = new Map(
      updates.filter((u) => u.kind === 'system').map((u) => [u.systemId, u])
    );
    const compMap = new Map(
      updates
        .filter((u) => u.kind === 'component' && u.componentId)
        .map((u) => [u.componentId!, u])
    );

    handleUpdateProject((prev) => ({
      ...prev,
      systems: prev.systems.map((sys) => {
        const sUpd = sysMap.get(sys.id);
        return {
          ...sys,
          ...(sUpd
            ? { plannedStart: sUpd.plannedStart, plannedFinish: sUpd.plannedFinish }
            : {}),
          components: sys.components.map((comp) => {
            const cUpd = compMap.get(comp.id);
            if (!cUpd) return comp;
            return {
              ...comp,
              plannedStart: cUpd.plannedStart,
              plannedFinish: cUpd.plannedFinish,
              dirty: true,
            };
          }),
        };
      }),
    }));
  };

  const handleBulkUpdateTests = (
    updates: {
      systemId: string;
      componentId: string;
      testId: string;
      status: TestStatus;
      testDate?: string;
      note?: string;
    }[]
  ) => {
    if (updates.length === 0 || !activeProject) return;
    setUndoBulkSnapshot(structuredClone(activeProject));
    const byTestId = new Map(updates.map((u) => [u.testId, u]));
    const now = new Date().toISOString();

    handleUpdateProject((prev) => ({
      ...prev,
      systems: prev.systems.map((sys) => ({
        ...sys,
        components: sys.components.map((comp) => {
          const hasAny = comp.tests.some((t) => byTestId.has(t.id));
          if (!hasAny) return comp;
          return {
            ...comp,
            dirty: true,
            tests: comp.tests.map((t) => {
              const upd = byTestId.get(t.id);
              if (!upd) return t;
              const prevStatus = t.status;
              return {
                ...t,
                status: upd.status,
                testDate: upd.testDate ?? t.testDate,
                note: upd.note !== undefined ? upd.note : t.note,
                updatedAt: now,
                history: [
                  {
                    id: generateId('hist'),
                    timestamp: now,
                    previousStatus: prevStatus,
                    newStatus: upd.status,
                    testDate: upd.testDate ?? t.testDate,
                    note: upd.note ?? t.note,
                    summary: `تحديث جماعي: ${STATUS_LABEL_MAP[prevStatus]} ← ${STATUS_LABEL_MAP[upd.status]}`,
                  },
                  ...t.history,
                ],
              };
            }),
          };
        }),
      })),
    }));
  };

  const handleUndoBulk = () => {
    if (!undoBulkSnapshot) return;
    const restored = undoBulkSnapshot;
    setUndoBulkSnapshot(null);
    handleUpdateProject(() => restored);
  };

  const handleRunCloudSync = async () => {
    setCloudSyncing(true);
    setCloudStatusMsg(null);
    try {
      const res = await syncWithApiSync(projects);
      if (!res) return;
      setProjects(res.projects);
      setPendingCloudSyncState(false);
      if (!activeProjectId && res.projects[0]) {
        setActiveProjId(res.projects[0].id);
        await setActiveProjectId(res.projects[0].id);
      }
      setCloudStatusMsg(`تمت المزامنة (${res.syncedAt.slice(11, 19)})`);
    } catch (err) {
      setCloudStatusMsg(err instanceof Error ? err.message : 'تعذرت المزامنة');
    } finally {
      setCloudSyncing(false);
    }
  };

  const handleUpdateBulkQty = (
    systemId: string,
    componentId: string,
    qty: { planned: number; installed: number; tested: number }
  ) => {
    handleUpdateProject((prev) => ({
      ...prev,
      systems: prev.systems.map((sys) =>
        sys.id !== systemId
          ? sys
          : {
              ...sys,
              components: sys.components.map((comp) =>
                comp.id !== componentId
                  ? comp
                  : {
                      ...comp,
                      dirty: true,
                      qty: {
                        unit: comp.qty?.unit || prev.setup.bulkConfig.defaultUnit || 'م',
                        ...qty,
                      },
                    }
              ),
            }
      ),
    }));
  };

  const handleAddComponent = (systemId: string, comp: ComponentItem) => {
    handleUpdateProject((prev) => ({
      ...prev,
      systems: prev.systems.map((sys) =>
        sys.id !== systemId ? sys : { ...sys, components: [...sys.components, comp] }
      ),
    }));
  };

  // --- Export & Download Helpers ---
  const handleDownloadUpdatedExcel = async (
    includeSummarySheet: boolean,
    includeWirLogSheet = true
  ) => {
    if (!activeProject) return;
    const stored = await loadOriginalWorkbook(activeProject.id);
    const buffer = buildUpdatedWorkbookBuffer(stored?.buffer ?? null, activeProject, {
      includeSummarySheet,
      includeWirLogSheet,
    });
    const baseName = activeProject.fileSync?.fileName || `${activeProject.code}_QAQC.xlsx`;
    await shareOrDownloadWorkbook(buffer, baseName);
  };

  const handleCreateBackupNow = async () => {
    if (!activeProject) return;
    const stored = await loadOriginalWorkbook(activeProject.id);
    const buffer =
      stored?.buffer ??
      buildUpdatedWorkbookBuffer(null, activeProject, { includeSummarySheet: false });
    const fileName = activeProject.fileSync?.fileName || `${activeProject.code}.xlsx`;
    const res = await createBackupCopy(buffer, fileName, linkedHandleRecord?.directoryHandle);
    if (res.ok) {
      handleUpdateProject(
        (prev) => ({
          ...prev,
          fileSync: prev.fileSync
            ? {
                ...prev.fileSync,
                backupFileName: res.backupFileName,
                backupCreatedAt: new Date().toISOString(),
              }
            : undefined,
        }),
        false
      );
    }
  };

  const handleDownloadDailyReport = async () => {
    if (!activeProject || !evaluation) return;
    const today = new Date().toISOString().slice(0, 10);
    const buffer = buildDailyReportWorkbookBuffer(activeProject, evaluation, today);
    await shareOrDownloadWorkbook(buffer, `${activeProject.code}_Daily_${today}.xlsx`);
  };

  const handleDownloadSampleExcel = () => {
    const buf = generateSampleWorkbookBuffer();
    downloadWorkbookBuffer(buf, 'sample-electrical-qaqc.xlsx');
  };

  const handleSyncIndicatorClick = async () => {
    if (syncState === 'permission_needed' && activeProject && linkedHandleRecord) {
      await checkExternalChangesForProject(activeProject, linkedHandleRecord, true);
      return;
    }
    if (syncState === 'locked' || syncState === 'pending') {
      await flushDirectWriteToDisk();
      return;
    }
    if (syncState === 'unlinked') {
      setScreen('import');
      return;
    }
    setScreen('export');
  };

  const SCREEN_LABELS: Partial<Record<AppScreen, string>> = {
    control: 'اليوم',
    schedule: 'الجدول الزمني',
    attention: 'المتابعة والأولويات',
    systems: 'الأنظمة',
  };

  const handleJumpToTarget = (
    systemId: string,
    componentId?: string,
    testId?: string
  ) => {
    if (screen !== 'tree') {
      const label = SCREEN_LABELS[screen];
      setReturnContext(label ? { screen, label } : null);
    }
    setSelectedSystemId(systemId);
    setHighlightedSystemId(systemId);
    setHighlightedComponentId(componentId ?? null);
    setHighlightedTestId(testId ?? null);
    setScreen('tree');
  };

  const handleJumpToSchedule = (systemId: string, componentId?: string) => {
    setHighlightedSystemId(systemId);
    setHighlightedComponentId(componentId ?? null);
    setScreen('schedule');
  };

  const selectedSystem = useMemo(() => {
    if (!activeProject) return null;
    return (
      activeProject.systems.find((s) => s.id === selectedSystemId) ??
      activeProject.systems[0] ??
      null
    );
  }, [activeProject, selectedSystemId]);

  const navItems: {
    key: AppScreen;
    label: string;
    mobileLabel: string;
    icon: React.ReactNode;
    badge?: number;
    badgeTone?: 'red' | 'blue';
    disabled?: boolean;
  }[] = [
    {
      key: 'control',
      label: 'اليوم',
      mobileLabel: 'اليوم',
      icon: <Gauge className="w-5 h-5" />,
      badge: evaluation ? evaluation.totals.attentionCount : 0,
      badgeTone: 'red',
      disabled: !activeProject,
    },
    {
      key: 'systems',
      label: 'الأنظمة',
      mobileLabel: 'الأنظمة',
      icon: <Layers className="w-5 h-5" />,
      disabled: !activeProject,
    },
    {
      key: 'schedule',
      label: 'الجدول الزمني',
      mobileLabel: 'الجدول',
      icon: <Calendar className="w-5 h-5" />,
      badge: scheduleEval?.overdueCount || 0,
      badgeTone: 'red',
      disabled: !activeProject,
    },
    {
      key: 'import',
      label: 'الملف',
      mobileLabel: 'الملف',
      icon: <FileSpreadsheet className="w-5 h-5" />,
      badge: activeProject?.pendingChangesCount || 0,
      badgeTone: 'blue',
      disabled: !activeProject,
    },
    {
      key: 'setup',
      label: 'الإعدادات',
      mobileLabel: 'الإعدادات',
      icon: <SlidersHorizontal className="w-5 h-5" />,
    },
  ];

  const mobilePrimaryTabs = navItems;
  const mobileDrawerItems: typeof navItems = [];

  if (booting) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#F5F5F7]">
        <div className="text-sm font-semibold text-[#6E6E73]">جاري تحميل مدار المشاريع...</div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#F5F5F7] text-[#1D1D1F] flex flex-col lg:flex-row">
      {/* Desktop Right-Side RTL Frosted macOS Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[276px] lg:shrink-0 lg:sticky lg:top-0 lg:h-dvh bg-[#FAFAFC]/90 backdrop-blur-2xl border-l border-black/[0.06] px-4 py-5 justify-between overflow-y-auto">
        <div className="space-y-5">
          <div className="px-2.5 pt-1">
            <button
              type="button"
              onClick={() => setScreen(activeProject ? 'control' : 'projects')}
              className="text-[20px] font-semibold tracking-[-0.02em] text-[#1D1D1F] whitespace-nowrap hover:opacity-80 transition-opacity"
            >
              مدار المشاريع
            </button>
          </div>

          {projects.length > 0 && (
            <div className="space-y-2">
              <div className="space-y-1">
                <label className="block px-2.5 text-[11px] font-medium text-[#86868B]">
                  المشروع النشط
                </label>
                <select
                  value={activeProjectId ?? ''}
                  onChange={(e) => handleSelectProject(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),inset_0_0_0_1px_rgba(0,0,0,0.07)] text-xs font-semibold text-[#1D1D1F] truncate cursor-pointer"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>

              {activeProject && (
                <button
                  type="button"
                  onClick={() => setGlobalSearchOpen(true)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-black/[0.04] hover:bg-black/[0.065] text-xs text-[#6E6E73] flex items-center justify-between gap-2 transition-colors"
                >
                  <span className="flex items-center gap-2 truncate">
                    <Search className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
                    <span className="truncate font-medium text-[#1D1D1F]">بحث عن معلومة أو جهاز...</span>
                  </span>
                  <kbd className="font-mono text-[10px] text-[#86868B] shrink-0">⌘K</kbd>
                </button>
              )}
            </div>
          )}

          <nav className="space-y-1">
            {navItems.map((item) => {
              const active =
                screen === item.key ||
                (screen === 'tree' && item.key === 'systems') ||
                (screen === 'export' && item.key === 'import') ||
                (screen === 'projects' && item.key === 'setup');
              return (
                <button
                  key={item.key}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => {
                    if (item.key === 'systems') setSelectedSystemId(null);
                    if (item.key === 'setup' && !activeProject) {
                      setScreen('projects');
                      return;
                    }
                    setScreen(item.key);
                  }}
                  className={`w-full flex items-center justify-between gap-3 min-h-[42px] px-3 rounded-xl text-[13.5px] transition-all disabled:opacity-35 ${
                    active
                      ? 'bg-white text-[#1D1D1F] font-semibold shadow-[0_1px_3px_rgba(0,0,0,0.06),inset_0_0_0_1px_rgba(0,0,0,0.045)]'
                      : 'text-[#6E6E73] font-medium hover:text-[#1D1D1F] hover:bg-black/[0.035]'
                  }`}
                >
                  <span className="flex items-center gap-2.5 whitespace-nowrap">
                    <span className={active ? 'text-[#0066CC]' : 'text-[#86868B]'}>
                      {item.icon}
                    </span>
                    <span>{item.label}</span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span
                      className={`text-[11px] font-semibold tabular-nums ${
                        item.badgeTone === 'red' ? 'text-[#D70015]' : 'text-[#0066CC]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="pt-4 border-t border-black/[0.06] mt-4 space-y-2">
          {activeProject && (
            <SyncIndicator
              state={syncState}
              fileName={activeProject.fileSync?.fileName}
              pendingCount={activeProject.pendingChangesCount}
              onAction={handleSyncIndicatorClick}
            />
          )}
          <button
            type="button"
            disabled={cloudSyncing}
            onClick={() => void handleRunCloudSync()}
            className={`w-full flex items-center justify-between gap-2 min-h-[42px] px-3 rounded-xl text-[13px] font-medium transition-colors ${
              pendingCloudSync
                ? 'bg-[#B45309]/[0.1] text-[#92400E] hover:bg-[#B45309]/[0.16]'
                : 'text-[#1D1D1F] hover:bg-black/[0.04]'
            }`}
          >
            <span className="flex items-center gap-2.5 truncate">
              <Cloud className="w-4 h-4 text-[#0066CC] shrink-0" />
              <span className="truncate">
                {cloudSyncing
                  ? 'جاري المزامنة...'
                  : pendingCloudSync
                  ? 'تعديلات لم تُرفع بعد'
                  : 'مزامنة الآن'}
              </span>
            </span>
            {pendingCloudSync && (
              <span className="w-2 h-2 rounded-full bg-[#B45309] shrink-0" />
            )}
          </button>
          {cloudStatusMsg && (
            <div className="px-3 text-[11px] text-[#6E6E73] truncate">{cloudStatusMsg}</div>
          )}
          <a
            href="/logout"
            className="w-full flex items-center gap-2.5 min-h-[42px] px-3 rounded-xl text-[13px] font-medium text-[#6E6E73] hover:text-[#D70015] hover:bg-[#D70015]/[0.06] transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>تسجيل خروج</span>
          </a>
        </div>
      </aside>

      {/* Mobile Compact Translucent Glass Top Bar (52px) with Instant Search Bar */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] bg-white/82 backdrop-blur-2xl border-b border-black/[0.06] px-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setScreen(activeProject ? 'control' : 'projects')}
          className="text-[15px] font-semibold tracking-[-0.015em] text-[#1D1D1F] whitespace-nowrap shrink-0 px-1"
        >
          مدار المشاريع
        </button>

        {activeProject && (
          <button
            type="button"
            onClick={() => setGlobalSearchOpen(true)}
            className="flex-1 min-w-0 h-[36px] px-3 rounded-xl bg-black/[0.05] flex items-center gap-2 text-xs text-[#6E6E73] active:bg-black/[0.09] transition-colors"
            aria-label="بحث شامل عن جهاز أو WIR"
          >
            <Search className="w-3.5 h-3.5 text-[#0066CC] shrink-0" />
            <span className="truncate">ابحث عن جهاز، لوحة، WIR...</span>
          </button>
        )}

        {activeProject && (
          <div className="flex items-center gap-1 shrink-0">
            <SyncIndicator
              compact
              state={syncState}
              fileName={activeProject.fileSync?.fileName}
              pendingCount={activeProject.pendingChangesCount}
              onAction={handleSyncIndicatorClick}
            />
          </div>
        )}
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-w-0 px-4 sm:px-7 lg:px-11 py-6 sm:py-9 pb-24 lg:pb-14">
        <div key={screen} className="max-w-[1140px] mx-auto space-y-6 ada-view-enter">
          {lockBannerMessage && (
            <div className="p-4 rounded-2xl bg-[#C81E1E]/[0.08] border border-[#C81E1E]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-[#C81E1E]">
                <Lock className="w-4 h-4 shrink-0" />
                <span>{lockBannerMessage}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void flushDirectWriteToDisk()}
                  className="min-h-[44px] px-4 rounded-xl bg-[#C81E1E] text-white text-xs font-semibold hover:bg-[#A61717]"
                >
                  إعادة المحاولة الآن
                </button>
                <button
                  type="button"
                  onClick={() => setLockBannerMessage(null)}
                  className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#C81E1E] hover:bg-[#C81E1E]/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {screen === 'control' && activeProject && evaluation && scheduleEval && (
            <TodayView
              project={activeProject}
              evaluation={evaluation}
              schedule={scheduleEval}
              onOpenSystem={(sysId) => {
                setSelectedSystemId(sysId);
                setHighlightedComponentId(null);
                setHighlightedTestId(null);
                setReturnContext({ screen: 'control', label: 'اليوم' });
                setScreen('tree');
              }}
              onJumpToComponent={handleJumpToTarget}
              onQuickUpdateStatus={(sysId, compId, testId, newStatus) => {
                const sys = activeProject.systems.find((s) => s.id === sysId);
                const comp = sys?.components.find((c) => c.id === compId);
                const test = comp?.tests.find((t) => t.id === testId);
                if (!test) return;
                handleUpdateTest(sysId, compId, testId, {
                  status: newStatus,
                  wirNumber: test.wirNumber,
                  reviewCode: test.reviewCode,
                  testDate: new Date().toISOString().slice(0, 10),
                  note: test.note,
                });
              }}
              onGoToSchedule={() => setScreen('schedule')}
              onGoToImport={() => setScreen('import')}
              onGoToExport={() => setScreen('export')}
              onDownloadDailyReport={() => void handleDownloadDailyReport()}
              onOpenGlobalSearch={() => setGlobalSearchOpen(true)}
            />
          )}

          {screen === 'schedule' && activeProject && scheduleEval && (
            <ScheduleView
              project={activeProject}
              schedule={scheduleEval}
              highlightedSystemId={highlightedSystemId}
              highlightedComponentId={highlightedComponentId}
              onUpdateScheduleDates={handleUpdateScheduleDates}
              onBulkUpdateScheduleDates={handleBulkUpdateScheduleDates}
              onClearScheduleDates={handleClearScheduleDates}
              onJumpToComponent={handleJumpToTarget}
            />
          )}

          {(screen === 'setup' || screen === 'projects') && (
            <div className="space-y-5">
              <div className="inline-flex p-1 rounded-2xl bg-black/[0.05]">
                {activeProject && (
                  <button
                    type="button"
                    onClick={() => setScreen('setup')}
                    className={`min-h-[40px] px-4 rounded-xl text-xs font-bold transition-all ${
                      screen === 'setup' ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                    }`}
                  >
                    إعداد المشروع
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setScreen('projects')}
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-bold transition-all ${
                    screen === 'projects' ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                  }`}
                >
                  المشاريع
                </button>
              </div>

              {screen === 'projects' && (
                <ProjectsView
                  projects={projects}
                  activeProjectId={activeProjectId}
                  templates={templates}
                  onSelectProject={handleSelectProject}
                  onCreateProject={handleCreateProject}
                  onDeleteProject={handleDeleteProject}
                  onDeleteTemplate={handleDeleteTemplate}
                  onDownloadSampleExcel={handleDownloadSampleExcel}
                />
              )}

              {screen === 'setup' && activeProject && (
                <ProjectSetupView
                  project={activeProject}
                  templates={templates}
                  onUpdateProject={(updater) => handleUpdateProject(updater, false)}
                  onSaveAsTemplate={handleSaveAsTemplate}
                  onApplyTemplate={handleApplyTemplate}
                  onGoToImport={() => setScreen('import')}
                />
              )}
            </div>
          )}

          {(screen === 'import' || screen === 'export') && activeProject && (
            <div className="space-y-5">
              <div className="inline-flex p-1 rounded-2xl bg-black/[0.05]">
                <button
                  type="button"
                  onClick={() => setScreen('import')}
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-bold transition-all ${
                    screen === 'import' ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                  }`}
                >
                  استيراد وربط الإكسل
                </button>
                <button
                  type="button"
                  onClick={() => setScreen('export')}
                  className={`min-h-[40px] px-4 rounded-xl text-xs font-bold transition-all ${
                    screen === 'export' ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                  }`}
                >
                  التصدير والمزامنة
                </button>
              </div>

              {screen === 'import' && (
                <ImportView
                  project={activeProject}
                  onConfirmImport={handleConfirmImport}
                  onDownloadSampleExcel={handleDownloadSampleExcel}
                />
              )}

              {screen === 'export' && evaluation && (
                <ExportView
                  project={activeProject}
                  evaluation={evaluation}
                  syncState={syncState}
                  hasLinkedHandle={Boolean(linkedHandleRecord)}
                  onSaveDirectlyNow={flushDirectWriteToDisk}
                  onCheckExternalChanges={async () => {
                    if (activeProject && linkedHandleRecord) {
                      await checkExternalChangesForProject(activeProject, linkedHandleRecord, true);
                    }
                  }}
                  onDownloadUpdatedExcel={handleDownloadUpdatedExcel}
                  onCreateBackupNow={handleCreateBackupNow}
                  onGoToImport={() => setScreen('import')}
                />
              )}
            </div>
          )}

          {screen === 'systems' && activeProject && evaluation && (
            <SystemsView
              project={activeProject}
              evaluation={evaluation}
              onOpenSystem={(sysId) => {
                setSelectedSystemId(sysId);
                setHighlightedComponentId(null);
                setScreen('tree');
              }}
              onGoToAttention={(tab) => {
                if (tab) setAttentionInitialTab(tab);
                setScreen('attention');
              }}
              onGoToImport={() => setScreen('import')}
            />
          )}

          {screen === 'tree' && activeProject && evaluation && selectedSystem && (
            <SystemTreeView
              project={activeProject}
              system={selectedSystem}
              evaluation={evaluation}
              highlightedComponentId={highlightedComponentId}
              highlightedTestId={highlightedTestId}
              returnLabel={returnContext?.label ?? null}
              onReturnBack={() => {
                if (returnContext) {
                  setScreen(returnContext.screen);
                  setReturnContext(null);
                }
              }}
              onBackToSystems={() => {
                setReturnContext(null);
                setScreen('systems');
              }}
              onJumpToTarget={handleJumpToTarget}
              onUpdateTest={handleUpdateTest}
              onBulkUpdateTests={handleBulkUpdateTests}
              canUndoBulk={Boolean(undoBulkSnapshot)}
              onUndoBulk={handleUndoBulk}
              onUpdateBulkQty={handleUpdateBulkQty}
              onAddComponent={handleAddComponent}
            />
          )}

          {screen === 'attention' && activeProject && evaluation && (
            <AttentionView
              evaluation={evaluation}
              initialTab={attentionInitialTab}
              onJumpToComponent={handleJumpToTarget}
              onQuickUpdateStatus={(sysId, compId, testId, newStatus) => {
                const sys = activeProject.systems.find((s) => s.id === sysId);
                const comp = sys?.components.find((c) => c.id === compId);
                const test = comp?.tests.find((t) => t.id === testId);
                if (!test) return;
                handleUpdateTest(sysId, compId, testId, {
                  status: newStatus,
                  wirNumber: test.wirNumber,
                  reviewCode: test.reviewCode,
                  testDate: test.testDate || new Date().toISOString().slice(0, 10),
                  note: test.note,
                });
              }}
            />
          )}
        </div>
      </main>

      {/* Mobile Fixed Translucent Bottom Navigation Bar (58px height) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/82 backdrop-blur-2xl border-t border-black/[0.06] pb-safe">
        <div className="grid grid-cols-5 items-center h-[58px] px-1">
          {mobilePrimaryTabs.map((item) => {
            const active =
              screen === item.key ||
              (screen === 'tree' && item.key === 'systems') ||
              (screen === 'export' && item.key === 'import') ||
              (screen === 'projects' && item.key === 'setup');
            return (
              <button
                key={item.key}
                type="button"
                disabled={item.disabled}
                onClick={() => {
                  if (item.key === 'systems') setSelectedSystemId(null);
                  setShowMobileMenu(false);
                  setScreen(item.key);
                }}
                className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors disabled:opacity-30 ${
                  active ? 'text-[#0055D4]' : 'text-[#6E6E73]'
                }`}
              >
                <div className="relative">
                  {item.icon}
                  {item.badge && item.badge > 0 ? (
                    <span
                      className={`absolute -top-1 -left-2 text-[10px] font-bold tabular-nums ${
                        item.badgeTone === 'red' ? 'text-[#C81E1E]' : 'text-[#0055D4]'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </div>
                <span className="text-[10px] font-semibold mt-0.5 whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}

          {/* 5th Tab: More / Tools Drawer */}
          <button
            type="button"
            onClick={() => setShowMobileMenu((v) => !v)}
            className={`relative flex flex-col items-center justify-center min-h-[48px] rounded-xl transition-colors ${
              showMobileMenu || ['attention', 'import', 'setup', 'export', 'projects'].includes(screen)
                ? 'text-[#0055D4]'
                : 'text-[#6E6E73]'
            }`}
          >
            <div className="relative">
              <Menu className="w-5 h-5" />
              {evaluation && evaluation.totals.attentionCount > 0 ? (
                <span className="absolute -top-1 -left-2 text-[10px] font-bold text-[#C81E1E] tabular-nums">
                  {evaluation.totals.attentionCount}
                </span>
              ) : null}
            </div>
            <span className="text-[10px] font-semibold mt-0.5 whitespace-nowrap">المزيد</span>
          </button>
        </div>
      </nav>

      {/* Mobile Secondary Navigation Bottom Sheet */}
      {showMobileMenu && (
        <div
          className="lg:hidden fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end"
          onClick={() => setShowMobileMenu(false)}
        >
          <div
            className="bg-white w-full rounded-t-3xl border-t border-black/[0.08] p-5 pb-8 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 rounded-full bg-black/[0.15] mx-auto mb-1" />
            <div className="flex items-center justify-between px-1">
              <span className="text-sm font-bold text-[#1D1D1F]">أدوات المشروع</span>
              <button
                type="button"
                onClick={() => setShowMobileMenu(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#6E6E73]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="divide-y divide-black/[0.06] rounded-2xl border border-black/[0.07] overflow-hidden">
              {mobileDrawerItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => {
                    setScreen(item.key);
                    setShowMobileMenu(false);
                  }}
                  className={`w-full flex items-center justify-between min-h-[52px] px-4 text-sm font-medium transition-colors disabled:opacity-35 ${
                    screen === item.key ? 'bg-[#0055D4]/[0.07] text-[#0055D4] font-semibold' : 'bg-white text-[#1D1D1F]'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span className="text-xs font-bold text-[#C81E1E] tabular-nums">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>

            <a
              href="/logout"
              className="w-full flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-2xl border border-[#C81E1E]/20 bg-[#C81E1E]/[0.05] text-sm font-semibold text-[#C81E1E] active:bg-[#C81E1E]/[0.12]"
            >
              <LogOut className="w-4 h-4" />
              <span>تسجيل خروج</span>
            </a>
          </div>
        </div>
      )}

      {/* Global Instant Search Spotlight & Asset Status Card */}
      {activeProject && evaluation && scheduleEval && (
        <GlobalSearchModal
          open={globalSearchOpen}
          project={activeProject}
          evaluation={evaluation}
          schedule={scheduleEval}
          onClose={() => setGlobalSearchOpen(false)}
          onJumpToTree={handleJumpToTarget}
          onJumpToSchedule={handleJumpToSchedule}
          onQuickUpdateTestStatus={(sysId, compId, testId, newStatus) => {
            const sys = activeProject.systems.find((s) => s.id === sysId);
            const comp = sys?.components.find((c) => c.id === compId);
            const test = comp?.tests.find((t) => t.id === testId);
            if (!test) return;
            handleUpdateTest(sysId, compId, testId, {
              status: newStatus,
              wirNumber: test.wirNumber,
              reviewCode: test.reviewCode,
              testDate: test.testDate || new Date().toISOString().slice(0, 10),
              note: test.note,
            });
          }}
        />
      )}

      {/* External Excel File Change Diff & Merge Modal (via Portal) */}
      <ModalPortal
        open={Boolean(externalDiffModal)}
        onClose={() => {
          setExternalDiffModal(null);
          setSyncState('saved');
        }}
      >
        {externalDiffModal && (
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-6 space-y-4">
            <div className="flex items-center gap-2 text-[#0055D4]">
              <RefreshCw className="w-5 h-5" />
              <h2 className="text-base font-bold text-[#1D1D1F]">
                تم تعديل ملف الإكسل خارج التطبيق
              </h2>
            </div>

            <p className="text-xs text-[#6E6E73] leading-relaxed">
              اكتشفنا تعديلاً جديداً على الملف{' '}
              <span className="font-mono font-semibold text-[#1D1D1F]">
                {externalDiffModal.fileName}
              </span>{' '}
              على جهازك. هل ترغب بدمج الفروقات الآن بدون تكرار؟
            </p>

            <div className="grid grid-cols-3 gap-2.5 p-3.5 rounded-xl bg-[#F5F5F7] text-xs">
              <div>
                <div className="text-[#6E6E73]">صفوف جديدة</div>
                <div className="font-bold text-[#15803D] tabular-nums mt-0.5">
                  +{externalDiffModal.diff.addedCodes.length}
                </div>
              </div>
              <div>
                <div className="text-[#6E6E73]">عناصر معدّلة</div>
                <div className="font-bold text-[#0055D4] tabular-nums mt-0.5">
                  {externalDiffModal.diff.modifiedCodes.length}
                </div>
              </div>
              <div>
                <div className="text-[#6E6E73]">إجمالي الصفوف</div>
                <div className="font-bold text-[#1D1D1F] tabular-nums mt-0.5">
                  {externalDiffModal.diff.totalExternalRows}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setExternalDiffModal(null);
                  setSyncState('saved');
                }}
                className="min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F]"
              >
                تجاهل حالياً
              </button>
              <button
                type="button"
                onClick={() => void handleMergeExternalChanges()}
                className="min-h-[44px] px-5 rounded-xl bg-[#0055D4] text-white text-xs font-semibold hover:bg-[#0044AD]"
              >
                دمج التعديلات بالكود
              </button>
            </div>
          </div>
        )}
      </ModalPortal>

    </div>
  );
}
