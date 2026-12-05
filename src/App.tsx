import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  ClipboardCheck,
  Download,
  FileSpreadsheet,
  FolderKanban,
  Gauge,
  Layers,
  Lock,
  Menu,
  RefreshCw,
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
  loadFileHandle,
  loadOriginalWorkbook,
  loadProjects,
  loadTemplates,
  saveFileHandle,
  saveOriginalWorkbook,
  saveProject,
  saveTemplate,
  setActiveProjectId,
  StoredFileHandleRecord,
} from './storage';
import { evaluateProject } from './engine/dependencies';
import { evaluateProjectSchedule, extractWirRegister } from './engine/schedule';
import {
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
  writeBufferToHandle,
} from './engine/fileSync';
import { SyncIndicator } from './components/SyncIndicator';
import { ControlRoomView } from './components/ControlRoomView';
import { ScheduleView } from './components/ScheduleView';
import { WirRegisterView } from './components/WirRegisterView';
import { ProjectsView } from './components/ProjectsView';
import { ProjectSetupView } from './components/ProjectSetupView';
import { ImportView } from './components/ImportView';
import { SystemsView } from './components/SystemsView';
import { SystemTreeView } from './components/SystemTreeView';
import { AttentionTab, AttentionView } from './components/AttentionView';
import { ExportView } from './components/ExportView';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [projects, setProjects] = useState<Project[]>([]);
  const [templates, setTemplates] = useState<ProjectTemplate[]>([]);
  const [activeProjectId, setActiveProjId] = useState<string | null>(null);
  const [screen, setScreen] = useState<AppScreen>('control');
  const [showMobileMenu, setShowMobileMenu] = useState(false);

  // Navigation context for Tree, Attention, and WIR Batch Modal
  const [selectedSystemId, setSelectedSystemId] = useState<string | null>(null);
  const [highlightedComponentId, setHighlightedComponentId] = useState<string | null>(null);
  const [attentionInitialTab, setAttentionInitialTab] = useState<AttentionTab>('failed');
  const [openWirBatchOnEnter, setOpenWirBatchOnEnter] = useState(false);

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

  const wirRegister = useMemo(
    () => (activeProject && evaluation ? extractWirRegister(activeProject, evaluation) : null),
    [activeProject, evaluation]
  );

  // --- Initial Boot Load from src/storage.ts ---
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        let loadedProjects = await loadProjects();
        const loadedTemplates = await loadTemplates();
        let savedActiveId = await getActiveProjectId();

        if (loadedProjects.length === 0) {
          const sample = createSampleProject();
          const sampleBuf = generateSampleWorkbookBuffer();
          await saveProject(sample);
          await saveOriginalWorkbook({
            projectId: sample.id,
            fileName: 'sample-electrical-qaqc.xlsx',
            sheetName: 'Electrical_QAQC',
            buffer: sampleBuf,
            updatedAt: new Date().toISOString(),
          });
          await setActiveProjectId(sample.id);
          loadedProjects = [sample];
          savedActiveId = sample.id;
        } else {
          // Ensure older saved projects have plannedStart/plannedFinish mapping keys gracefully
          loadedProjects = loadedProjects.map((p) => ({
            ...p,
            setup: {
              ...p.setup,
              mapping: {
                ...p.setup.mapping,
                plannedStart: p.setup.mapping.plannedStart || 'Planned Start',
                plannedFinish: p.setup.mapping.plannedFinish || 'Planned Finish',
              },
            },
          }));
        }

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
    const tpl: ProjectTemplate = {
      id: generateId('ptpl'),
      name,
      description,
      createdAt: new Date().toISOString(),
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
                        return {
                          ...t,
                          ...patch,
                          history: [
                            {
                              id: generateId('hist'),
                              timestamp: new Date().toISOString(),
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

  const handleBatchIssueWir = (
    targets: { systemId: string; componentId: string; testId: string }[],
    wirNumber: string,
    testDate: string,
    note: string
  ) => {
    const targetKeySet = new Set(targets.map((t) => `${t.systemId}:${t.componentId}:${t.testId}`));
    const now = new Date().toISOString();

    handleUpdateProject((prev) => ({
      ...prev,
      systems: prev.systems.map((sys) => ({
        ...sys,
        components: sys.components.map((comp) => {
          const hasAny = comp.tests.some((t) =>
            targetKeySet.has(`${sys.id}:${comp.id}:${t.id}`)
          );
          if (!hasAny) return comp;
          return {
            ...comp,
            dirty: true,
            tests: comp.tests.map((t) => {
              if (!targetKeySet.has(`${sys.id}:${comp.id}:${t.id}`)) return t;
              return {
                ...t,
                status: 'invited',
                wirNumber,
                testDate: testDate || t.testDate,
                note: note || t.note,
                history: [
                  {
                    id: generateId('hist'),
                    timestamp: now,
                    previousStatus: t.status,
                    newStatus: 'invited',
                    wirNumber,
                    testDate,
                    note,
                    summary: `إصدار دعوة فحص ${wirNumber} (تمت الدعوة)`,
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

  const handleUpdateWirReply = (
    systemId: string,
    componentId: string,
    testId: string,
    reviewCode: ReviewCode,
    status: TestStatus
  ) => {
    const sys = activeProject?.systems.find((s) => s.id === systemId);
    const comp = sys?.components.find((c) => c.id === componentId);
    const test = comp?.tests.find((t) => t.id === testId);
    if (!test) return;

    handleUpdateTest(systemId, componentId, testId, {
      status,
      wirNumber: test.wirNumber,
      reviewCode,
      testDate: test.testDate || new Date().toISOString().slice(0, 10),
      note: test.note,
    });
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
  const handleDownloadUpdatedExcel = async (includeSummarySheet: boolean) => {
    if (!activeProject) return;
    const stored = await loadOriginalWorkbook(activeProject.id);
    const buffer = buildUpdatedWorkbookBuffer(stored?.buffer ?? null, activeProject, {
      includeSummarySheet,
    });
    const baseName = activeProject.fileSync?.fileName || `${activeProject.code}_QAQC.xlsx`;
    downloadWorkbookBuffer(buffer, baseName);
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

  const handleJumpToTarget = (systemId: string, componentId?: string) => {
    setSelectedSystemId(systemId);
    setHighlightedComponentId(componentId ?? null);
    setScreen('tree');
    if (componentId) {
      window.setTimeout(() => setHighlightedComponentId(null), 3500);
    }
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
      label: 'غرفة التحكم',
      mobileLabel: 'التحكم',
      icon: <Gauge className="w-5 h-5" />,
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
      key: 'wir',
      label: 'سجل WIR',
      mobileLabel: 'WIR',
      icon: <ClipboardCheck className="w-5 h-5" />,
      badge: wirRegister?.totals.totalPackages || 0,
      badgeTone: 'blue',
      disabled: !activeProject,
    },
    {
      key: 'systems',
      label: 'الأنظمة والشجرة',
      mobileLabel: 'الأنظمة',
      icon: <Layers className="w-5 h-5" />,
      disabled: !activeProject,
    },
    {
      key: 'attention',
      label: 'تحتاج انتباه',
      mobileLabel: 'انتباه',
      icon: <AlertTriangle className="w-5 h-5" />,
      badge: evaluation ? evaluation.totals.attentionCount : 0,
      badgeTone: 'red',
      disabled: !activeProject,
    },
    {
      key: 'import',
      label: 'استيراد وربط الإكسل',
      mobileLabel: 'الإكسل',
      icon: <FileSpreadsheet className="w-5 h-5" />,
      disabled: !activeProject,
    },
    {
      key: 'setup',
      label: 'إعداد المشروع',
      mobileLabel: 'الإعداد',
      icon: <SlidersHorizontal className="w-5 h-5" />,
      disabled: !activeProject,
    },
    {
      key: 'export',
      label: 'التصدير والمزامنة',
      mobileLabel: 'التصدير',
      icon: <Download className="w-5 h-5" />,
      disabled: !activeProject,
    },
    {
      key: 'projects',
      label: 'المشاريع',
      mobileLabel: 'المشاريع',
      icon: <FolderKanban className="w-5 h-5" />,
    },
  ];

  // Primary 4 mobile bottom tabs + 5th "المزيد" drawer for secondary screens
  const mobilePrimaryTabs = [navItems[0], navItems[1], navItems[2], navItems[3]];
  const mobileDrawerItems = [navItems[4], navItems[5], navItems[6], navItems[7], navItems[8]];

  if (booting) {
    return (
      <div className="min-h-dvh flex items-center justify-center bg-[#F5F5F7]">
        <div className="text-sm font-semibold text-[#6E6E73]">جاري تحميل مدار المشاريع...</div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#F5F5F7] text-[#1D1D1F] flex flex-col lg:flex-row">
      {/* Desktop Right-Side RTL Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[272px] lg:shrink-0 lg:sticky lg:top-0 lg:h-dvh bg-white border-l border-black/[0.07] p-5 justify-between overflow-y-auto">
        <div className="space-y-5">
          <div className="px-2 pt-1">
            <button
              type="button"
              onClick={() => setScreen(activeProject ? 'control' : 'projects')}
              className="text-xl font-bold tracking-tight text-[#1D1D1F] whitespace-nowrap"
            >
              مدار المشاريع
            </button>
          </div>

          {projects.length > 0 && (
            <div className="space-y-1.5">
              <label className="block px-2 text-[11px] font-semibold text-[#86868B]">
                المشروع النشط
              </label>
              <select
                value={activeProjectId ?? ''}
                onChange={(e) => handleSelectProject(e.target.value)}
                className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.07] text-xs font-semibold text-[#1D1D1F] truncate"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <nav className="space-y-0.5">
            {navItems.map((item) => {
              const active =
                screen === item.key || (screen === 'tree' && item.key === 'systems');
              return (
                <button
                  key={item.key}
                  type="button"
                  disabled={item.disabled}
                  onClick={() => {
                    if (item.key === 'systems') setSelectedSystemId(null);
                    setScreen(item.key);
                  }}
                  className={`w-full flex items-center justify-between gap-3 min-h-[44px] px-3.5 rounded-xl text-sm font-medium transition-colors disabled:opacity-35 ${
                    active
                      ? 'bg-[#0055D4]/[0.09] text-[#0055D4] font-semibold'
                      : 'text-[#6E6E73] hover:text-[#1D1D1F] hover:bg-black/[0.03]'
                  }`}
                >
                  <span className="flex items-center gap-3 whitespace-nowrap">
                    {item.icon}
                    <span>{item.label}</span>
                  </span>
                  {item.badge && item.badge > 0 ? (
                    <span
                      className={`text-xs font-bold tabular-nums ${
                        item.badgeTone === 'red' ? 'text-[#C81E1E]' : 'text-[#0055D4]'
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

        {activeProject && (
          <div className="pt-4 border-t border-black/[0.06] mt-4">
            <SyncIndicator
              state={syncState}
              fileName={activeProject.fileSync?.fileName}
              pendingCount={activeProject.pendingChangesCount}
              onAction={handleSyncIndicatorClick}
            />
          </div>
        )}
      </aside>

      {/* Mobile Compact Sticky Top Bar (52px) */}
      <header className="lg:hidden sticky top-0 z-30 h-[52px] bg-white/90 backdrop-blur-md border-b border-black/[0.07] px-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setScreen(activeProject ? 'control' : 'projects')}
          className="text-base font-bold tracking-tight text-[#1D1D1F] whitespace-nowrap shrink-0 px-1"
        >
          مدار المشاريع
        </button>

        {activeProject && (
          <div className="flex items-center gap-1 min-w-0">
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
      <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-10 py-5 sm:py-8 pb-24 lg:pb-12">
        <div className="max-w-6xl mx-auto space-y-5">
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

          {screen === 'control' && activeProject && evaluation && scheduleEval && wirRegister && (
            <ControlRoomView
              project={activeProject}
              evaluation={evaluation}
              schedule={scheduleEval}
              wirRegister={wirRegister}
              onOpenSystem={(sysId) => {
                setSelectedSystemId(sysId);
                setHighlightedComponentId(null);
                setScreen('tree');
              }}
              onJumpToComponent={handleJumpToTarget}
              onGoToSchedule={() => setScreen('schedule')}
              onGoToWir={(openBatch) => {
                setOpenWirBatchOnEnter(Boolean(openBatch));
                setScreen('wir');
              }}
              onGoToAttention={(tab) => {
                if (tab) setAttentionInitialTab(tab);
                setScreen('attention');
              }}
              onGoToImport={() => setScreen('import')}
            />
          )}

          {screen === 'schedule' && activeProject && scheduleEval && (
            <ScheduleView
              project={activeProject}
              schedule={scheduleEval}
              onUpdateScheduleDates={handleUpdateScheduleDates}
              onJumpToComponent={handleJumpToTarget}
            />
          )}

          {screen === 'wir' && activeProject && evaluation && wirRegister && (
            <WirRegisterView
              wirRegister={wirRegister}
              evaluation={evaluation}
              autoOpenBatchModal={openWirBatchOnEnter}
              onConsumeAutoOpen={() => setOpenWirBatchOnEnter(false)}
              onJumpToComponent={handleJumpToTarget}
              onBatchIssueWir={handleBatchIssueWir}
              onUpdateWirReply={handleUpdateWirReply}
            />
          )}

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

          {screen === 'import' && activeProject && (
            <ImportView
              project={activeProject}
              onConfirmImport={handleConfirmImport}
              onDownloadSampleExcel={handleDownloadSampleExcel}
            />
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
              onBackToSystems={() => setScreen('systems')}
              onJumpToTarget={handleJumpToTarget}
              onUpdateTest={handleUpdateTest}
              onUpdateBulkQty={handleUpdateBulkQty}
              onAddComponent={handleAddComponent}
            />
          )}

          {screen === 'attention' && activeProject && evaluation && (
            <AttentionView
              evaluation={evaluation}
              initialTab={attentionInitialTab}
              onJumpToComponent={handleJumpToTarget}
              onQuickInviteTest={(sysId, compId, testId, note) =>
                handleUpdateTest(sysId, compId, testId, {
                  status: 'invited',
                  wirNumber: '',
                  reviewCode: '',
                  testDate: new Date().toISOString().slice(0, 10),
                  note,
                })
              }
              onQuickUpdateStatus={(sysId, compId, testId, newStatus) => {
                const sys = activeProject.systems.find((s) => s.id === sysId);
                const comp = sys?.components.find((c) => c.id === compId);
                const test = comp?.tests.find((t) => t.id === testId);
                if (!test) return;
                handleUpdateTest(sysId, compId, testId, {
                  status: newStatus,
                  wirNumber: test.wirNumber,
                  reviewCode: test.reviewCode,
                  testDate: test.testDate,
                  note: test.note,
                });
              }}
            />
          )}

          {screen === 'export' && activeProject && evaluation && (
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
      </main>

      {/* Mobile Fixed Bottom Navigation Bar (58px height) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white/92 backdrop-blur-md border-t border-black/[0.08] pb-safe">
        <div className="grid grid-cols-5 items-center h-[58px] px-1">
          {mobilePrimaryTabs.map((item) => {
            const active =
              screen === item.key || (screen === 'tree' && item.key === 'systems');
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
          </div>
        </div>
      )}

      {/* External Excel File Change Diff & Merge Modal */}
      {externalDiffModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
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

            {(externalDiffModal.diff.addedCodes.length > 0 ||
              externalDiffModal.diff.modifiedCodes.length > 0) && (
              <div className="text-xs text-[#6E6E73] max-h-28 overflow-y-auto space-y-1">
                {externalDiffModal.diff.addedCodes.length > 0 && (
                  <div>
                    <span className="font-semibold text-[#1D1D1F]">جديد: </span>
                    <span className="font-mono">
                      {externalDiffModal.diff.addedCodes.slice(0, 8).join(', ')}
                    </span>
                  </div>
                )}
                {externalDiffModal.diff.modifiedCodes.length > 0 && (
                  <div>
                    <span className="font-semibold text-[#1D1D1F]">معدّل: </span>
                    <span className="font-mono">
                      {externalDiffModal.diff.modifiedCodes.slice(0, 8).join(', ')}
                    </span>
                  </div>
                )}
              </div>
            )}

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
        </div>
      )}
    </div>
  );
}
