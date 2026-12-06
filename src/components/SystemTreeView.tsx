import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  Cable,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  CircuitBoard,
  Copy,
  Cpu,
  Download,
  History,
  LayoutGrid,
  ListTree,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  X,
  Zap,
} from 'lucide-react';
import {
  ComponentItem,
  ComponentTest,
  Project,
  ReviewCode,
  SystemItem,
  TestStatus,
} from '../types';
import {
  DEFAULT_STATUSES,
  generateId,
  getStageColor,
  STATUS_LABEL_MAP,
} from '../defaults';
import { ProjectEvaluation, TestEvaluation } from '../engine/dependencies';
import {
  buildSystemHierarchy,
  CircuitHierarchyGroup,
  PanelHierarchyGroup,
} from '../engine/hierarchy';
import { ProgressRing } from './Icons';
import {
  getSegmentStyle,
  resolveVisualStageMode,
  SegmentedStageBar,
} from './SegmentedStageBar';

export type BatchUpdateOptions = {
  testNameFilter: string;
  status?: TestStatus;
  wirNumber?: string;
  reviewCode?: ReviewCode;
  applyReviewCode?: boolean;
  testDate?: string;
  reading?: string;
  readingUnit?: string;
  note?: string;
};

interface SystemTreeViewProps {
  project: Project;
  system: SystemItem;
  evaluation: ProjectEvaluation;
  highlightedComponentId?: string | null;
  onBackToSystems: () => void;
  onBackToSchedule: () => void;
  onJumpToTarget: (systemId: string, componentId?: string) => void;
  onUpdateTest: (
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
  ) => void;
  onBatchUpdateTests: (
    systemId: string,
    componentIds: string[],
    opts: BatchUpdateOptions
  ) => void;
  onExportFilteredExcel: (
    systemCode: string,
    systemName: string,
    components: ComponentItem[]
  ) => void;
  onUpdateBulkQty: (
    systemId: string,
    componentId: string,
    qty: { planned: number; installed: number; tested: number }
  ) => void;
  onAddComponent: (systemId: string, comp: ComponentItem) => void;
}

type ViewMode = 'matrix' | 'tree';

type StatusFilterKey =
  | 'all'
  | 'remaining'
  | 'not_started'
  | 'ready'
  | 'in_progress'
  | 'passed'
  | 'failed'
  | 'na'
  | 'blocked';

const MATRIX_PAGE_STEP = 80;
const READING_UNITS = ['MΩ', 'GΩ', 'Ω', 'Nm', 'A', 'V', 'mA', 'ms'];

function getInitialViewMode(): ViewMode {
  try {
    const saved = window.localStorage.getItem('madar_system_view_mode');
    if (saved === 'matrix' || saved === 'tree') return saved;
  } catch {
    // ignore storage restriction
  }
  return typeof window !== 'undefined' && window.innerWidth >= 900 ? 'matrix' : 'tree';
}

function isTestRemaining(t: ComponentTest): boolean {
  return t.required && t.status !== 'passed' && t.status !== 'na';
}

function isTestFailedOrCodeC(t: ComponentTest): boolean {
  return (
    t.status === 'failed' ||
    t.status === 'retest' ||
    t.reviewCode === 'C' ||
    t.reviewCode === 'D'
  );
}

function isTestInProgress(t: ComponentTest): boolean {
  return t.status === 'in_progress' || t.status === 'invited' || t.status === 'done';
}

export function SystemTreeView({
  project,
  system,
  evaluation,
  highlightedComponentId,
  onBackToSystems,
  onBackToSchedule,
  onJumpToTarget,
  onUpdateTest,
  onBatchUpdateTests,
  onExportFilteredExcel,
  onUpdateBulkQty,
  onAddComponent,
}: SystemTreeViewProps) {
  // Dual-mode state: Matrix (Spreadsheet killer) | Tree (4-Level Collapsible)
  const [viewMode, setViewMode] = useState<ViewMode>(getInitialViewMode);
  const [quickTapMode, setQuickTapMode] = useState(false);

  // Power Filter Bar state (identical power to Excel AutoFilter + faster!)
  const [searchQuery, setSearchQuery] = useState('');
  const [wirFilter, setWirFilter] = useState<string>('all');
  const [reviewFilter, setReviewFilter] = useState<string>('all');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [panelFilter, setPanelFilter] = useState<string>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('all');
  const [testNameFilter, setTestNameFilter] = useState<string>('all');

  // Pagination for smooth 60fps rendering on 757–2,000+ rows
  const [matrixLimit, setMatrixLimit] = useState(MATRIX_PAGE_STEP);

  // Multi-select checkboxes + Shift-click range select
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const lastSelectedIdxRef = useRef<number | null>(null);
  const [copiedFeedback, setCopiedFeedback] = useState(false);

  // Batch Action Bar controls
  const [batchTargetTest, setBatchTargetTest] = useState<string>('__ALL__');
  const [batchWir, setBatchWir] = useState('');
  const [batchReview, setBatchReview] = useState<ReviewCode>('');
  const [batchApplyReview, setBatchApplyReview] = useState(false);
  const [batchDate, setBatchDate] = useState('');
  const [batchReading, setBatchReading] = useState('');
  const [batchReadingUnit, setBatchReadingUnit] = useState('MΩ');
  const [showBatchDetails, setShowBatchDetails] = useState(false);

  // Collapsible IDs for Tree mode (Panel & Circuit levels)
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());

  // Single Test Inspector Modal state
  const [editingContext, setEditingContext] = useState<{
    component: ComponentItem;
    test: ComponentTest;
    evalInfo?: TestEvaluation;
  } | null>(null);
  const [editStatus, setEditStatus] = useState<TestStatus>('not_started');
  const [editWir, setEditWir] = useState('');
  const [editReview, setEditReview] = useState<ReviewCode>('');
  const [editDate, setEditDate] = useState('');
  const [editReading, setEditReading] = useState('');
  const [editReadingUnit, setEditReadingUnit] = useState('MΩ');
  const [editNote, setEditNote] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  // Add component modal state
  const [showAddComp, setShowAddComp] = useState(false);
  const [newCompTypeId, setNewCompTypeId] = useState(project.setup.types[0]?.id ?? 'cable');
  const [newCompCode, setNewCompCode] = useState('');
  const [newCompName, setNewCompName] = useState('');
  const [newCompParentId, setNewCompParentId] = useState('');
  const [newCompLoopId, setNewCompLoopId] = useState('');
  const [newCompLocation, setNewCompLocation] = useState('');
  const [newCompPlannedQty, setNewCompPlannedQty] = useState(100);

  const sysEval = evaluation.systems[system.id];

  const handleSetViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    try {
      window.localStorage.setItem('madar_system_view_mode', mode);
    } catch {
      // ignore
    }
  };

  // Keep batchTargetTest synced when user clicks a specific Test-Name filter pill
  useEffect(() => {
    if (testNameFilter !== 'all') {
      setBatchTargetTest(testNameFilter);
    } else {
      setBatchTargetTest('__ALL__');
    }
  }, [testNameFilter]);

  // Reset filters & selection ONLY when switching to a different system
  const lastSystemIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastSystemIdRef.current === system.id) return;
    lastSystemIdRef.current = system.id;
    setSelectedIds(new Set());
    setMatrixLimit(MATRIX_PAGE_STEP);
    setWirFilter('all');
    setReviewFilter('all');
    setTypeFilter('all');
    setPanelFilter('all');
    setLocationFilter('all');
    setStatusFilter('all');
    setTestNameFilter('all');
    setSearchQuery('');
  }, [system.id]);

  // Dynamic 4-level hierarchy (used by Tree mode & Panel filter resolution)
  const hierarchy = useMemo(
    () => buildSystemHierarchy(project, system),
    [project, system]
  );

  // Reset collapsed state ONLY when switching to a different system (never when editing a test!)
  const lastCollapsedInitSysIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (lastCollapsedInitSysIdRef.current === system.id) return;
    lastCollapsedInitSysIdRef.current = system.id;

    if (system.components.length > 60) {
      const initialCollapsed = new Set<string>();
      for (const p of hierarchy.panels) {
        for (const c of p.circuits) {
          initialCollapsed.add(c.id);
        }
      }
      setCollapsedIds(initialCollapsed);
    } else {
      setCollapsedIds(new Set());
    }
  }, [system.id, hierarchy.panels, system.components.length]);

  // Auto-expand & scroll to highlighted component from Global Search / Schedule
  useEffect(() => {
    if (!highlightedComponentId) return;
    setStatusFilter('all');
    setTestNameFilter('all');
    setWirFilter('all');
    setReviewFilter('all');
    setTypeFilter('all');
    setPanelFilter('all');
    setLocationFilter('all');
    setSearchQuery('');

    const idsToOpen: string[] = [];
    for (const p of hierarchy.panels) {
      if (p.panelComponent?.id === highlightedComponentId) {
        idsToOpen.push(p.id);
      }
      for (const c of p.circuits) {
        const inCircuit =
          c.loopComponent?.id === highlightedComponentId ||
          c.cables.some((x) => x.id === highlightedComponentId) ||
          c.devices.some((x) => x.id === highlightedComponentId);
        if (inCircuit) {
          idsToOpen.push(p.id, c.id);
        }
      }
    }

    if (idsToOpen.length > 0) {
      setCollapsedIds((prev) => {
        const next = new Set(prev);
        for (const id of idsToOpen) next.delete(id);
        return next;
      });
    }

    // Ensure highlighted row is within matrixLimit if in matrix mode
    const idx = system.components.findIndex((c) => c.id === highlightedComponentId);
    if (idx >= matrixLimit) {
      setMatrixLimit(idx + 20);
    }

    window.setTimeout(() => {
      const el = document.getElementById(`comp_${highlightedComponentId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 90);
  }, [highlightedComponentId, hierarchy.panels, system.components, matrixLimit]);

  // --- Dynamic Facet Options (Computed directly from real project data, zero hardcoding!) ---
  const compById = useMemo(
    () => new Map(system.components.map((c) => [c.id, c])),
    [system.components]
  );

  const getPanelLabelForComponent = (comp: ComponentItem): string => {
    if (comp.typeId === 'panel') return comp.code;
    if (comp.parentCode && comp.parentCode.trim()) return comp.parentCode.trim();
    if (comp.parentId) {
      const parent = compById.get(comp.parentId);
      if (parent) {
        if (parent.typeId === 'panel') return parent.code;
        if (parent.parentCode) return parent.parentCode;
        return parent.code;
      }
    }
    return '';
  };

  const facetOptions = useMemo(() => {
    const wirCounts = new Map<string, number>();
    const reviewCounts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, none: 0 };
    const typeCounts = new Map<string, number>();
    const panelCounts = new Map<string, number>();
    const locationCounts = new Map<string, number>();
    const testNameCounts = new Map<string, number>();
    const testNameOrder = new Map<string, number>();

    let withWir = 0;
    let withoutWir = 0;

    for (const comp of system.components) {
      typeCounts.set(comp.typeId, (typeCounts.get(comp.typeId) ?? 0) + 1);

      const pnl = getPanelLabelForComponent(comp);
      if (pnl) panelCounts.set(pnl, (panelCounts.get(pnl) ?? 0) + 1);

      const loc = comp.location?.trim();
      if (loc) locationCounts.set(loc, (locationCounts.get(loc) ?? 0) + 1);

      const compWirs = new Set<string>();
      const compReviews = new Set<string>();
      const compTestNames = new Set<string>();

      for (const t of comp.tests) {
        if (t.wirNumber?.trim()) compWirs.add(t.wirNumber.trim());
        if (t.reviewCode) compReviews.add(t.reviewCode);
        if (!compTestNames.has(t.name)) {
          compTestNames.add(t.name);
          testNameCounts.set(t.name, (testNameCounts.get(t.name) ?? 0) + 1);
          const existingOrd = testNameOrder.get(t.name);
          if (existingOrd === undefined || t.order < existingOrd) {
            testNameOrder.set(t.name, t.order);
          }
        }
      }

      if (compWirs.size > 0) {
        withWir += 1;
        for (const w of compWirs) {
          wirCounts.set(w, (wirCounts.get(w) ?? 0) + 1);
        }
      } else {
        withoutWir += 1;
      }

      if (compReviews.size === 0) {
        reviewCounts.none += 1;
      } else {
        for (const rc of compReviews) {
          reviewCounts[rc] = (reviewCounts[rc] ?? 0) + 1;
        }
      }
    }

    const typeDefMap = new Map(project.setup.types.map((t) => [t.id, t.name]));

    const wirs = Array.from(wirCounts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const panels = Array.from(panelCounts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const locations = Array.from(locationCounts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
    const types = Array.from(typeCounts.entries()).map(([id, count]) => ({
      id,
      name: typeDefMap.get(id) ?? id,
      count,
    }));
    const testNames = Array.from(testNameCounts.entries()).sort(
      (a, b) => (testNameOrder.get(a[0]) ?? 99) - (testNameOrder.get(b[0]) ?? 99)
    );

    return {
      wirs,
      withWir,
      withoutWir,
      reviewCounts,
      types,
      panels,
      locations,
      testNames,
    };
  }, [system.components, project.setup.types, compById]);

  // --- Step 1 Filtering: Apply Dropdowns + Search + Test-Name (used to compute accurate live status chip counts!) ---
  const baseFilteredComponents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    return system.components.filter((comp) => {
      if (typeFilter !== 'all' && comp.typeId !== typeFilter) return false;

      if (panelFilter !== 'all') {
        if (getPanelLabelForComponent(comp) !== panelFilter) return false;
      }

      if (locationFilter !== 'all') {
        if ((comp.location?.trim() || '') !== locationFilter) return false;
      }

      if (wirFilter !== 'all') {
        const compWirs = comp.tests.map((t) => t.wirNumber?.trim()).filter(Boolean);
        if (wirFilter === '__HAS_WIR__' && compWirs.length === 0) return false;
        if (wirFilter === '__NO_WIR__' && compWirs.length > 0) return false;
        if (
          wirFilter !== '__HAS_WIR__' &&
          wirFilter !== '__NO_WIR__' &&
          !compWirs.includes(wirFilter)
        ) {
          return false;
        }
      }

      if (reviewFilter !== 'all') {
        const compReviews = comp.tests.map((t) => t.reviewCode).filter(Boolean);
        if (reviewFilter === '__NONE__' && compReviews.length > 0) return false;
        if (reviewFilter !== '__NONE__' && !compReviews.includes(reviewFilter as ReviewCode)) {
          return false;
        }
      }

      if (testNameFilter !== 'all') {
        if (!comp.tests.some((t) => t.name === testNameFilter)) return false;
      }

      if (q) {
        const inComp =
          comp.code.toLowerCase().includes(q) ||
          comp.name.toLowerCase().includes(q) ||
          comp.location.toLowerCase().includes(q) ||
          (comp.parentCode?.toLowerCase().includes(q) ?? false) ||
          (comp.loopId?.toLowerCase().includes(q) ?? false) ||
          comp.tests.some(
            (t) =>
              t.name.toLowerCase().includes(q) ||
              t.wirNumber.toLowerCase().includes(q) ||
              t.note.toLowerCase().includes(q) ||
              (t.reading?.toLowerCase().includes(q) ?? false)
          );
        if (!inComp) return false;
      }

      return true;
    });
  }, [
    system.components,
    searchQuery,
    wirFilter,
    reviewFilter,
    typeFilter,
    panelFilter,
    locationFilter,
    testNameFilter,
    compById,
  ]);

  // Helper: relevant tests on a component (scoped to testNameFilter if active)
  const getScopedTests = (comp: ComponentItem): ComponentTest[] =>
    testNameFilter === 'all'
      ? comp.tests
      : comp.tests.filter((t) => t.name === testNameFilter);

  const matchesStatusKey = (comp: ComponentItem, key: StatusFilterKey): boolean => {
    if (key === 'all') return true;
    const tests = getScopedTests(comp);
    if (tests.length === 0) return false;
    const cEval = evaluation.components[comp.id];

    switch (key) {
      case 'remaining':
        return tests.some(isTestRemaining);
      case 'not_started':
        return tests.some((t) => t.status === 'not_started');
      case 'ready':
        return tests.some((t) => evaluation.tests[t.id]?.isReadyToInvite || t.status === 'ready');
      case 'in_progress':
        return tests.some(isTestInProgress);
      case 'passed':
        return tests.some((t) => t.status === 'passed');
      case 'failed':
        return tests.some(isTestFailedOrCodeC);
      case 'na':
        return tests.some((t) => t.status === 'na');
      case 'blocked':
        return Boolean(
          cEval?.isBlocked || tests.some((t) => evaluation.tests[t.id]?.isBlocked)
        );
      default:
        return true;
    }
  };

  // Live Status Chip Counts
  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilterKey, number> = {
      all: baseFilteredComponents.length,
      remaining: 0,
      not_started: 0,
      ready: 0,
      in_progress: 0,
      passed: 0,
      failed: 0,
      na: 0,
      blocked: 0,
    };
    for (const comp of baseFilteredComponents) {
      if (matchesStatusKey(comp, 'remaining')) counts.remaining += 1;
      if (matchesStatusKey(comp, 'not_started')) counts.not_started += 1;
      if (matchesStatusKey(comp, 'ready')) counts.ready += 1;
      if (matchesStatusKey(comp, 'in_progress')) counts.in_progress += 1;
      if (matchesStatusKey(comp, 'passed')) counts.passed += 1;
      if (matchesStatusKey(comp, 'failed')) counts.failed += 1;
      if (matchesStatusKey(comp, 'na')) counts.na += 1;
      if (matchesStatusKey(comp, 'blocked')) counts.blocked += 1;
    }
    return counts;
  }, [baseFilteredComponents, testNameFilter, evaluation]);

  // Final filtered components list (drives BOTH Matrix & Tree!)
  const filteredComponents = useMemo(
    () => baseFilteredComponents.filter((c) => matchesStatusKey(c, statusFilter)),
    [baseFilteredComponents, statusFilter, testNameFilter, evaluation]
  );

  const filteredIdSet = useMemo(
    () => new Set(filteredComponents.map((c) => c.id)),
    [filteredComponents]
  );

  const hasActiveFilter =
    searchQuery.trim() !== '' ||
    wirFilter !== 'all' ||
    reviewFilter !== 'all' ||
    typeFilter !== 'all' ||
    panelFilter !== 'all' ||
    locationFilter !== 'all' ||
    statusFilter !== 'all' ||
    testNameFilter !== 'all';

  const clearAllFilters = () => {
    setSearchQuery('');
    setWirFilter('all');
    setReviewFilter('all');
    setTypeFilter('all');
    setPanelFilter('all');
    setLocationFilter('all');
    setStatusFilter('all');
    setTestNameFilter('all');
    setMatrixLimit(MATRIX_PAGE_STEP);
  };

  // Columns for Matrix Mode (fit neatly without horizontal scroll)
  const matrixTestColumns = useMemo(() => {
    if (testNameFilter !== 'all') return [testNameFilter];
    return facetOptions.testNames.map(([name]) => name);
  }, [facetOptions.testNames, testNameFilter]);

  const visibleMatrixRows = useMemo(
    () => filteredComponents.slice(0, matrixLimit),
    [filteredComponents, matrixLimit]
  );

  // Filtered 4-level hierarchy for Tree mode
  const filteredPanels = useMemo<PanelHierarchyGroup[]>(() => {
    const result: PanelHierarchyGroup[] = [];
    for (const panel of hierarchy.panels) {
      const panelCompMatches =
        panel.panelComponent ? filteredIdSet.has(panel.panelComponent.id) : false;

      const nextCircuits: CircuitHierarchyGroup[] = [];
      for (const ckt of panel.circuits) {
        const loopMatches = ckt.loopComponent ? filteredIdSet.has(ckt.loopComponent.id) : false;
        const cables = ckt.cables.filter((c) => filteredIdSet.has(c.id));
        const devices = ckt.devices.filter((d) => filteredIdSet.has(d.id));
        if (loopMatches || cables.length > 0 || devices.length > 0) {
          nextCircuits.push({
            ...ckt,
            loopComponent: loopMatches ? ckt.loopComponent : null,
            cables,
            devices,
          });
        }
      }

      if (panelCompMatches || nextCircuits.length > 0) {
        result.push({
          ...panel,
          panelComponent: panelCompMatches ? panel.panelComponent : null,
          circuits: nextCircuits,
        });
      }
    }
    return result;
  }, [hierarchy.panels, filteredIdSet]);

  const filteredBulk = useMemo(
    () => hierarchy.bulkItems.filter((b) => filteredIdSet.has(b.id)),
    [hierarchy.bulkItems, filteredIdSet]
  );

  // Collapse helpers for Tree mode
  const allCollapsed =
    hierarchy.allCollapsibleIds.length > 0 &&
    hierarchy.allCollapsibleIds.every((id) => collapsedIds.has(id));

  const toggleCollapseId = (id: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleCollapseAll = () => {
    if (allCollapsed) setCollapsedIds(new Set());
    else setCollapsedIds(new Set(hierarchy.allCollapsibleIds));
  };

  // --- Checkbox Selection Helpers (with Excel-style Shift+Click Range!) ---
  const toggleSelectRow = (compId: string, rowIdx: number, shiftKey: boolean) => {
    // Capture the anchor BEFORE queuing the state update (the updater runs later, after the ref is overwritten).
    const anchorIdx = lastSelectedIdxRef.current;
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && anchorIdx !== null) {
        const start = Math.min(anchorIdx, rowIdx);
        const end = Math.max(anchorIdx, rowIdx);
        for (let i = start; i <= end; i++) {
          const item = visibleMatrixRows[i];
          if (item) next.add(item.id);
        }
      } else {
        if (next.has(compId)) next.delete(compId);
        else next.add(compId);
      }
      return next;
    });
    lastSelectedIdxRef.current = rowIdx;
  };

  const toggleSelectSimple = (compId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(compId)) next.delete(compId);
      else next.add(compId);
      return next;
    });
  };

  const allVisibleSelected =
    visibleMatrixRows.length > 0 && visibleMatrixRows.every((c) => selectedIds.has(c.id));

  const toggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) {
        for (const c of visibleMatrixRows) next.delete(c.id);
      } else {
        for (const c of visibleMatrixRows) next.add(c.id);
      }
      return next;
    });
  };

  const selectAllFiltered = () => {
    setSelectedIds(new Set(filteredComponents.map((c) => c.id)));
  };

  const clearSelection = () => {
    setSelectedIds(new Set());
    lastSelectedIdxRef.current = null;
  };

  // --- Quick 1-Tap Cell Action & Modal Editor ---
  const openTestEditor = (comp: ComponentItem, test: ComponentTest) => {
    setEditingContext({
      component: comp,
      test,
      evalInfo: evaluation.tests[test.id],
    });
    setEditStatus(test.status);
    setEditWir(test.wirNumber);
    setEditReview(test.reviewCode);
    setEditDate(test.testDate);
    setEditReading(test.reading ?? '');
    setEditReadingUnit(test.readingUnit ?? 'MΩ');
    setEditNote(test.note);
    setShowHistory(false);
  };

  const handleCellClick = (comp: ComponentItem, test: ComponentTest) => {
    if (!quickTapMode) {
      openTestEditor(comp, test);
      return;
    }
    // Quick 1-Tap Checklist Mode: 1 tap -> Passed ✓; tap again cycles in_progress -> failed -> not_started
    const nextStatus: TestStatus =
      test.status === 'passed'
        ? 'not_started'
        : 'passed';
    onUpdateTest(system.id, comp.id, test.id, {
      status: nextStatus,
      wirNumber: test.wirNumber,
      reviewCode: test.reviewCode,
      testDate: test.testDate || new Date().toISOString().slice(0, 10),
      reading: test.reading,
      readingUnit: test.readingUnit,
      note: test.note,
    });
  };

  const handleSaveTestEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingContext) return;
    onUpdateTest(system.id, editingContext.component.id, editingContext.test.id, {
      status: editStatus,
      wirNumber: editWir.trim(),
      reviewCode: editReview,
      testDate: editDate,
      reading: editReading.trim() || undefined,
      readingUnit: editReading.trim() ? editReadingUnit : undefined,
      note: editNote.trim(),
    });
    setEditingContext(null);
  };

  // --- Batch Action Execution ---
  const applyBatchStatus = (status?: TestStatus) => {
    if (selectedIds.size === 0) return;
    onBatchUpdateTests(system.id, Array.from(selectedIds), {
      testNameFilter: batchTargetTest,
      status,
      wirNumber: batchWir.trim() || undefined,
      reviewCode: batchApplyReview ? batchReview : undefined,
      applyReviewCode: batchApplyReview,
      testDate: batchDate || (status === 'passed' ? new Date().toISOString().slice(0, 10) : undefined),
      reading: batchReading.trim() || undefined,
      readingUnit: batchReading.trim() ? batchReadingUnit : undefined,
    });
    clearSelection();
    setBatchWir('');
    setBatchReading('');
    setBatchApplyReview(false);
    setShowBatchDetails(false);
  };

  const handleCopySelected = async () => {
    const list =
      selectedIds.size > 0
        ? system.components.filter((c) => selectedIds.has(c.id))
        : filteredComponents;
    if (list.length === 0) return;

    const lines = list.map((c) => {
      const pnl = getPanelLabelForComponent(c);
      const testsTxt = getScopedTests(c)
        .map((t) => `${t.name}: ${STATUS_LABEL_MAP[t.status]}${t.wirNumber ? ` (${t.wirNumber})` : ''}`)
        .join(' | ');
      return `${c.code}${pnl ? ` [${pnl}]` : ''}${c.location ? ` · ${c.location}` : ''} — ${testsTxt}`;
    });
    const text = `${system.code} (${list.length})\n` + lines.join('\n');

    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedFeedback(true);
    window.setTimeout(() => setCopiedFeedback(false), 1800);
  };

  const handleCreateComponent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompCode.trim()) return;
    const typeDef = project.setup.types.find((t) => t.id === newCompTypeId);
    const templates = project.setup.testTemplates[newCompTypeId] ?? [];
    const parentComp = system.components.find((c) => c.id === newCompParentId);

    const newComp: ComponentItem = {
      id: generateId('comp'),
      systemId: system.id,
      typeId: newCompTypeId,
      code: newCompCode.trim(),
      name: newCompName.trim() || newCompCode.trim(),
      parentId: typeDef?.hasParent ? newCompParentId || null : null,
      parentCode: typeDef?.hasParent ? parentComp?.code : undefined,
      loopId: newCompLoopId.trim() || undefined,
      location: newCompLocation.trim(),
      dirty: true,
      qty: typeDef?.isBulk
        ? {
            unit: typeDef.defaultUnit || project.setup.bulkConfig.defaultUnit || 'م',
            planned: Math.max(1, Number(newCompPlannedQty) || 100),
            installed: 0,
            tested: 0,
          }
        : undefined,
      tests: templates
        .sort((a, b) => a.order - b.order)
        .map((tpl) => ({
          id: generateId('tst'),
          templateId: tpl.id,
          name: tpl.name,
          order: tpl.order,
          required: tpl.required,
          status: 'not_started',
          wirNumber: '',
          reviewCode: '',
          testDate: '',
          color: tpl.color,
          note: '',
          history: [],
        })),
    };

    onAddComponent(system.id, newComp);
    setNewCompCode('');
    setNewCompName('');
    setNewCompLoopId('');
    setNewCompLocation('');
    setShowAddComp(false);
  };

  // --- Shared Tree Row Renderer ---
  const renderSingleTreeItem = (comp: ComponentItem, iconNode: React.ReactNode) => {
    const cEval = evaluation.components[comp.id];
    const isHighlighted = highlightedComponentId === comp.id;
    const isSelected = selectedIds.has(comp.id);
    const templates = project.setup.testTemplates[comp.typeId] ?? [];
    const compWirs = Array.from(new Set(comp.tests.map((t) => t.wirNumber).filter(Boolean)));
    const hasQty = Boolean(comp.qty && comp.qty.planned > 0);
    const displayedTests = getScopedTests(comp);

    return (
      <div
        key={comp.id}
        id={`comp_${comp.id}`}
        className={`rounded-2xl bg-white border transition-all p-3 sm:p-3.5 space-y-2.5 ${
          isHighlighted
            ? 'border-[#0066CC] ring-2 ring-[#0066CC]/25 bg-[#0066CC]/[0.02]'
            : isSelected
              ? 'border-[#0066CC]/60 bg-[#0066CC]/[0.02]'
              : 'border-black/[0.07] hover:border-black/[0.14]'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-start gap-2.5 min-w-0 flex-1">
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => toggleSelectSimple(comp.id)}
              aria-label={`تحديد ${comp.code}`}
              className="mt-1 w-4 h-4 rounded accent-[#0066CC] cursor-pointer shrink-0"
            />
            <span className="mt-0.5 shrink-0 text-[#6E6E73]">{iconNode}</span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs sm:text-[13px] font-bold font-mono text-[#1D1D1F]">
                  {comp.code}
                </span>
                {comp.location && (
                  <span className="text-[11px] text-[#86868B] truncate">{comp.location}</span>
                )}
                {compWirs.length > 0 && (
                  <span className="text-[10.5px] font-mono font-semibold text-[#0066CC]">
                    {compWirs[0]}
                    {compWirs.length > 1 ? ` +${compWirs.length - 1}` : ''}
                  </span>
                )}
                {cEval?.isBlocked && (
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#B45309]">
                    <Lock className="w-3 h-3" />
                    <span>محجوب</span>
                  </span>
                )}
              </div>
              {comp.name && comp.name !== comp.code && (
                <div className="text-[11.5px] text-[#6E6E73] truncate mt-0.5">{comp.name}</div>
              )}
            </div>
          </div>

          <div className="text-left shrink-0 tabular-nums">
            <span className="text-xs font-bold text-[#1D1D1F]">{cEval?.testPercent ?? 0}%</span>
          </div>
        </div>

        {displayedTests.length > 0 && (
          <SegmentedStageBar
            tests={displayedTests}
            templates={templates}
            testEvaluations={evaluation.tests}
            onSelectTest={(test) => handleCellClick(comp, test)}
          />
        )}

        {hasQty && comp.qty && (
          <div className="pt-1 border-t border-black/[0.05] grid grid-cols-3 gap-2">
            {(
              [
                { key: 'planned', label: `المخطط (${comp.qty.unit})`, val: comp.qty.planned },
                { key: 'installed', label: 'المنفذ', val: comp.qty.installed },
                { key: 'tested', label: 'المختبر', val: comp.qty.tested },
              ] as const
            ).map((qField) => (
              <label key={qField.key} className="block space-y-1">
                <span className="block text-[10px] font-medium text-[#86868B]">{qField.label}</span>
                <input
                  type="number"
                  min={0}
                  value={qField.val}
                  onChange={(e) => {
                    const num = Math.max(0, Number(e.target.value) || 0);
                    onUpdateBulkQty(system.id, comp.id, {
                      planned: qField.key === 'planned' ? num : comp.qty!.planned,
                      installed: qField.key === 'installed' ? num : comp.qty!.installed,
                      tested: qField.key === 'tested' ? num : comp.qty!.tested,
                    });
                  }}
                  className="w-full min-h-[38px] px-2.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-xs font-mono font-semibold text-[#1D1D1F]"
                />
              </label>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Top Action Bar (Back to Schedule, All Systems, Matrix/Tree Switcher, + Add Item) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBackToSchedule}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-full bg-[#0066CC]/10 text-[#0066CC] text-xs font-semibold hover:bg-[#0066CC]/15 transition-colors"
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>رجوع إلى الجدول الزمني</span>
          </button>

          <button
            type="button"
            onClick={onBackToSystems}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-full bg-white border border-black/[0.08] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.03] transition-colors"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>كل الأنظمة</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {/* Matrix vs Tree View Mode Switcher */}
          <div className="inline-flex items-center p-1 rounded-full bg-black/[0.05] border border-black/[0.05]">
            <button
              type="button"
              onClick={() => handleSetViewMode('matrix')}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full text-xs font-semibold transition-all ${
                viewMode === 'matrix'
                  ? 'bg-white text-[#1D1D1F] shadow-xs'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>مصفوفة</span>
            </button>
            <button
              type="button"
              onClick={() => handleSetViewMode('tree')}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full text-xs font-semibold transition-all ${
                viewMode === 'tree'
                  ? 'bg-white text-[#1D1D1F] shadow-xs'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              <ListTree className="w-3.5 h-3.5" />
              <span>شجرة</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowAddComp(true)}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-full bg-[#0066CC] text-white text-xs font-semibold hover:bg-[#0055B3] shadow-[0_2px_8px_rgba(0,102,204,0.22)] transition-colors"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة عنصر</span>
          </button>
        </div>
      </div>

      {/* Crisp System Summary Header Card */}
      <section className="bg-white rounded-3xl border border-black/[0.06] shadow-[0_2px_10px_rgba(0,0,0,0.025)] p-5 sm:p-6">
        <div className="flex items-center justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6E73] tabular-nums">
              <span className="font-mono font-bold text-[#0066CC]">{system.code}</span>
              <span>·</span>
              <span>{system.components.length} عنصر</span>
              <span>·</span>
              <span>
                {sysEval.passedRequiredTests} من {sysEval.totalRequiredTests} اختبار
              </span>
              {sysEval.attentionCount > 0 && (
                <>
                  <span>·</span>
                  <span className="font-semibold text-[#D70015]">
                    {sysEval.attentionCount} يحتاج معالجة
                  </span>
                </>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1D1D1F] truncate">
              {system.name}
            </h1>
          </div>

          <div className="shrink-0 flex items-center gap-3">
            <ProgressRing percent={sysEval.overallPercent} size={58} strokeWidth={5} />
          </div>
        </div>

        {/* System Blockers Banner if blocked */}
        {sysEval.isBlocked && (
          <div className="mt-4 p-3 rounded-2xl bg-[#B45309]/[0.07] border border-[#B45309]/20 space-y-1">
            {sysEval.blockers.map((b, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between gap-2 text-xs text-[#92400E]"
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <Lock className="w-3.5 h-3.5 shrink-0" />
                  <span>{b.reason}</span>
                </span>
                {b.sourceSystemId && (
                  <button
                    type="button"
                    onClick={() => onJumpToTarget(b.sourceSystemId!, b.sourceComponentId)}
                    className="font-bold text-[#0066CC] hover:underline shrink-0"
                  >
                    افتح السبب ←
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* POWER FILTER BAR — Beats Excel AutoFilter in 2 Clicks */}
      <section className="space-y-2.5">
        {/* Row 1: Search + 5 Dynamic Dropdowns + Reset */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[#86868B] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setMatrixLimit(MATRIX_PAGE_STEP);
              }}
              placeholder="بحث بالكود أو الاسم"
              className="w-full min-h-[42px] pr-10 pl-3.5 rounded-full bg-white border border-black/[0.09] text-xs text-[#1D1D1F] focus:outline-none focus:border-[#0066CC]"
            />
          </div>

          {/* WIR Dropdown */}
          <select
            value={wirFilter}
            onChange={(e) => {
              setWirFilter(e.target.value);
              setMatrixLimit(MATRIX_PAGE_STEP);
            }}
            aria-label="فلتر WIR"
            className={`min-h-[42px] px-3.5 rounded-full border text-xs font-semibold cursor-pointer ${
              wirFilter !== 'all'
                ? 'bg-[#0066CC]/10 border-[#0066CC]/30 text-[#0066CC]'
                : 'bg-white border-black/[0.09] text-[#1D1D1F]'
            }`}
          >
            <option value="all">WIR: الكل</option>
            <option value="__HAS_WIR__">له رقم WIR ({facetOptions.withWir})</option>
            <option value="__NO_WIR__">بدون WIR ({facetOptions.withoutWir})</option>
            {facetOptions.wirs.map(([w, cnt]) => (
              <option key={w} value={w}>
                {w} ({cnt})
              </option>
            ))}
          </select>

          {/* Review Code Dropdown */}
          <select
            value={reviewFilter}
            onChange={(e) => {
              setReviewFilter(e.target.value);
              setMatrixLimit(MATRIX_PAGE_STEP);
            }}
            aria-label="فلتر كود المراجعة"
            className={`min-h-[42px] px-3.5 rounded-full border text-xs font-semibold cursor-pointer ${
              reviewFilter !== 'all'
                ? 'bg-[#0066CC]/10 border-[#0066CC]/30 text-[#0066CC]'
                : 'bg-white border-black/[0.09] text-[#1D1D1F]'
            }`}
          >
            <option value="all">كود المراجعة: الكل</option>
            <option value="A">Code A ({facetOptions.reviewCounts.A})</option>
            <option value="B">Code B ({facetOptions.reviewCounts.B})</option>
            <option value="C">Code C ({facetOptions.reviewCounts.C})</option>
            <option value="D">Code D ({facetOptions.reviewCounts.D})</option>
            <option value="__NONE__">بدون كود ({facetOptions.reviewCounts.none})</option>
          </select>

          {/* Component Type Dropdown */}
          {facetOptions.types.length > 1 && (
            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setMatrixLimit(MATRIX_PAGE_STEP);
              }}
              aria-label="فلتر النوع"
              className={`min-h-[42px] px-3.5 rounded-full border text-xs font-semibold cursor-pointer ${
                typeFilter !== 'all'
                  ? 'bg-[#0066CC]/10 border-[#0066CC]/30 text-[#0066CC]'
                  : 'bg-white border-black/[0.09] text-[#1D1D1F]'
              }`}
            >
              <option value="all">النوع: الكل</option>
              {facetOptions.types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.count})
                </option>
              ))}
            </select>
          )}

          {/* Panel Dropdown */}
          {facetOptions.panels.length > 0 && (
            <select
              value={panelFilter}
              onChange={(e) => {
                setPanelFilter(e.target.value);
                setMatrixLimit(MATRIX_PAGE_STEP);
              }}
              aria-label="فلتر اللوحة"
              className={`min-h-[42px] px-3.5 rounded-full border text-xs font-semibold cursor-pointer max-w-[200px] ${
                panelFilter !== 'all'
                  ? 'bg-[#0066CC]/10 border-[#0066CC]/30 text-[#0066CC]'
                  : 'bg-white border-black/[0.09] text-[#1D1D1F]'
              }`}
            >
              <option value="all">اللوحة: الكل ({facetOptions.panels.length})</option>
              {facetOptions.panels.map(([p, cnt]) => (
                <option key={p} value={p}>
                  {p} ({cnt})
                </option>
              ))}
            </select>
          )}

          {/* Location Dropdown */}
          {facetOptions.locations.length > 0 && (
            <select
              value={locationFilter}
              onChange={(e) => {
                setLocationFilter(e.target.value);
                setMatrixLimit(MATRIX_PAGE_STEP);
              }}
              aria-label="فلتر الموقع"
              className={`min-h-[42px] px-3.5 rounded-full border text-xs font-semibold cursor-pointer max-w-[190px] ${
                locationFilter !== 'all'
                  ? 'bg-[#0066CC]/10 border-[#0066CC]/30 text-[#0066CC]'
                  : 'bg-white border-black/[0.09] text-[#1D1D1F]'
              }`}
            >
              <option value="all">الموقع: الكل ({facetOptions.locations.length})</option>
              {facetOptions.locations.map(([loc, cnt]) => (
                <option key={loc} value={loc}>
                  {loc} ({cnt})
                </option>
              ))}
            </select>
          )}

          {/* Clear Active Filters */}
          {hasActiveFilter && (
            <button
              type="button"
              onClick={clearAllFilters}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-full bg-white border border-[#D70015]/25 text-xs font-bold text-[#D70015] hover:bg-[#D70015]/[0.05] transition-colors tabular-nums"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>مسح ({filteredComponents.length})</span>
            </button>
          )}
        </div>

        {/* Row 2: Live-Counted Status Chips + Dynamic Test-Name Chips */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'all', label: 'الكل' },
              { key: 'remaining', label: 'المتبقي' },
              { key: 'not_started', label: 'لم يبدأ' },
              { key: 'ready', label: 'جاهز' },
              { key: 'in_progress', label: 'قيد التنفيذ' },
              { key: 'passed', label: 'ناجح' },
              { key: 'failed', label: 'راسب' },
              { key: 'na', label: 'N/A' },
              { key: 'blocked', label: 'محجوب' },
            ] as { key: StatusFilterKey; label: string }[]
          ).map((chip) => {
            const active = statusFilter === chip.key;
            const cnt = statusCounts[chip.key];
            return (
              <button
                key={chip.key}
                type="button"
                onClick={() => {
                  setStatusFilter(chip.key);
                  setMatrixLimit(MATRIX_PAGE_STEP);
                }}
                className={`min-h-[34px] px-3 rounded-full text-[11.5px] font-semibold border transition-all tabular-nums ${
                  active
                    ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                    : chip.key === 'failed' && cnt > 0
                      ? 'bg-[#D70015]/[0.07] text-[#D70015] border-[#D70015]/20 hover:bg-[#D70015]/12'
                      : 'bg-white text-[#1D1D1F] border-black/[0.08] hover:border-black/[0.2]'
                }`}
              >
                {chip.label} ({cnt})
              </button>
            );
          })}

          {facetOptions.testNames.length > 0 && (
            <>
              <span className="text-black/20 px-1 select-none">|</span>
              {facetOptions.testNames.map(([tName, cnt]) => {
                const active = testNameFilter === tName;
                return (
                  <button
                    key={tName}
                    type="button"
                    onClick={() => {
                      setTestNameFilter(active ? 'all' : tName);
                      setMatrixLimit(MATRIX_PAGE_STEP);
                    }}
                    className={`min-h-[34px] px-3 rounded-full text-[11.5px] font-semibold border transition-all tabular-nums ${
                      active
                        ? 'bg-[#0066CC] text-white border-[#0066CC]'
                        : 'bg-white text-[#1D1D1F] border-black/[0.08] hover:border-[#0066CC]/40'
                    }`}
                  >
                    {tName} ({cnt})
                  </button>
                );
              })}
            </>
          )}
        </div>

        {/* Row 3: Productivity Toolbar (Quick 1-Tap Mode, Collapse All in Tree, Copy & Export Filtered Excel) */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setQuickTapMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl text-xs font-semibold border transition-all ${
                quickTapMode
                  ? 'bg-[#15803D] text-white border-[#15803D] shadow-xs'
                  : 'bg-white text-[#1D1D1F] border-black/[0.08] hover:bg-black/[0.03]'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>
                {quickTapMode ? 'الوضع السريع مفعّل: ضغطة واحدة = ناجح ✓' : 'تفعيل التعديل بضغطة واحدة ✓'}
              </span>
            </button>

            {viewMode === 'tree' && (
              <button
                type="button"
                onClick={toggleCollapseAll}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.03]"
              >
                {allCollapsed ? (
                  <>
                    <ChevronsUpDown className="w-3.5 h-3.5 text-[#0066CC]" />
                    <span>فتح الكل</span>
                  </>
                ) : (
                  <>
                    <ChevronsDownUp className="w-3.5 h-3.5 text-[#0066CC]" />
                    <span>طي الكل</span>
                  </>
                )}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="text-[11.5px] text-[#6E6E73] tabular-nums hidden sm:inline">
              المعروض: <strong className="text-[#1D1D1F]">{filteredComponents.length}</strong> من{' '}
              {system.components.length}
            </span>

            <button
              type="button"
              onClick={() => void handleCopySelected()}
              disabled={filteredComponents.length === 0}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.03] disabled:opacity-40"
            >
              {copiedFeedback ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#15803D]" />
                  <span className="text-[#15803D]">تم النسخ</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#6E6E73]" />
                  <span>{selectedIds.size > 0 ? `نسخ المحدد (${selectedIds.size})` : 'نسخ القائمة'}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                const exportList =
                  selectedIds.size > 0
                    ? system.components.filter((c) => selectedIds.has(c.id))
                    : filteredComponents;
                onExportFilteredExcel(system.code, system.name, exportList);
              }}
              disabled={filteredComponents.length === 0}
              className="inline-flex items-center gap-1.5 min-h-[38px] px-3 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold text-[#0066CC] hover:bg-[#0066CC]/[0.05] disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {selectedIds.size > 0
                  ? `تصدير المحدد Excel (${selectedIds.size})`
                  : 'تصدير المفلتر Excel'}
              </span>
            </button>
          </div>
        </div>
      </section>

      {/* STICKY BULK ACTION BAR — Update 10, 50, or 500 items in ONE Click! */}
      {selectedIds.size > 0 && (
        <section className="sticky top-[56px] lg:top-3 z-30 bg-[#1D1D1F] text-white rounded-2xl p-3.5 sm:p-4 shadow-xl space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-bold tabular-nums">محدد: {selectedIds.size} عنصر</span>
              {selectedIds.size < filteredComponents.length && (
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="underline text-[#64D2FF] font-semibold"
                >
                  تحديد كل المفلتر ({filteredComponents.length})
                </button>
              )}
              <button
                type="button"
                onClick={clearSelection}
                className="text-white/70 hover:text-white"
              >
                إلغاء التحديد
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Target Test Selector */}
              <select
                value={batchTargetTest}
                onChange={(e) => setBatchTargetTest(e.target.value)}
                aria-label="الاختبار المستهدف"
                className="min-h-[36px] px-2.5 rounded-xl bg-white/12 border border-white/15 text-xs font-semibold text-white cursor-pointer"
              >
                <option value="__ALL__" className="text-[#1D1D1F]">
                  كل الاختبارات
                </option>
                {facetOptions.testNames.map(([tName]) => (
                  <option key={tName} value={tName} className="text-[#1D1D1F]">
                    اختبار: {tName}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => applyBatchStatus('passed')}
                className="min-h-[36px] px-3 rounded-xl bg-[#34C759] text-white text-xs font-bold hover:brightness-95"
              >
                ✓ ناجح
              </button>
              <button
                type="button"
                onClick={() => applyBatchStatus('in_progress')}
                className="min-h-[36px] px-3 rounded-xl bg-[#007AFF] text-white text-xs font-bold hover:brightness-95"
              >
                ◐ قيد التنفيذ
              </button>
              <button
                type="button"
                onClick={() => applyBatchStatus('failed')}
                className="min-h-[36px] px-3 rounded-xl bg-[#FF3B30] text-white text-xs font-bold hover:brightness-95"
              >
                ✕ راسب
              </button>
              <button
                type="button"
                onClick={() => applyBatchStatus('na')}
                className="min-h-[36px] px-3 rounded-xl bg-white/15 text-white text-xs font-bold hover:bg-white/25"
              >
                N/A
              </button>
              <button
                type="button"
                onClick={() => setShowBatchDetails((v) => !v)}
                className="min-h-[36px] px-3 rounded-xl bg-white/10 border border-white/20 text-xs font-semibold hover:bg-white/20"
              >
                {showBatchDetails ? 'إخفاء WIR/كود' : '+ WIR / كود / قراءة'}
              </button>
            </div>
          </div>

          {showBatchDetails && (
            <div className="pt-2.5 border-t border-white/15 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 items-end">
              <input
                type="text"
                value={batchWir}
                onChange={(e) => setBatchWir(e.target.value)}
                placeholder="رقم WIR"
                className="min-h-[38px] px-3 rounded-xl bg-white/10 border border-white/20 text-xs font-mono text-white placeholder:text-white/50"
              />
              <select
                value={batchApplyReview ? batchReview : '__KEEP__'}
                onChange={(e) => {
                  if (e.target.value === '__KEEP__') {
                    setBatchApplyReview(false);
                  } else {
                    setBatchApplyReview(true);
                    setBatchReview(e.target.value as ReviewCode);
                  }
                }}
                className="min-h-[38px] px-3 rounded-xl bg-white/10 border border-white/20 text-xs text-white"
              >
                <option value="__KEEP__" className="text-[#1D1D1F]">
                  كود المراجعة (بدون تغيير)
                </option>
                <option value="A" className="text-[#1D1D1F]">
                  Code A
                </option>
                <option value="B" className="text-[#1D1D1F]">
                  Code B
                </option>
                <option value="C" className="text-[#1D1D1F]">
                  Code C
                </option>
                <option value="D" className="text-[#1D1D1F]">
                  Code D
                </option>
                <option value="" className="text-[#1D1D1F]">
                  مسح الكود
                </option>
              </select>
              <input
                type="date"
                value={batchDate}
                onChange={(e) => setBatchDate(e.target.value)}
                className="min-h-[38px] px-3 rounded-xl bg-white/10 border border-white/20 text-xs font-mono text-white"
              />
              <div className="flex gap-1">
                <input
                  type="text"
                  value={batchReading}
                  onChange={(e) => setBatchReading(e.target.value)}
                  placeholder="القراءة"
                  className="flex-1 min-w-0 min-h-[38px] px-2.5 rounded-xl bg-white/10 border border-white/20 text-xs font-mono text-white placeholder:text-white/50"
                />
                <select
                  value={batchReadingUnit}
                  onChange={(e) => setBatchReadingUnit(e.target.value)}
                  className="w-16 min-h-[38px] px-1.5 rounded-xl bg-white/10 border border-white/20 text-xs font-mono text-white"
                >
                  {READING_UNITS.map((u) => (
                    <option key={u} value={u} className="text-[#1D1D1F]">
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => applyBatchStatus(undefined)}
                className="min-h-[38px] px-4 rounded-xl bg-white text-[#1D1D1F] text-xs font-bold hover:bg-white/90"
              >
                حفظ البيانات فقط
              </button>
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* VIEW MODE 1: MATRIX TABLE (مصفوفة) — FASTER THAN EXCEL, NO SCROLL */}
      {/* ================================================================= */}
      {viewMode === 'matrix' && (
        <section className="bg-white rounded-3xl border border-black/[0.07] overflow-hidden shadow-[0_2px_10px_rgba(0,0,0,0.02)]">
          {filteredComponents.length === 0 ? (
            <div className="p-12 text-center space-y-2">
              <div className="text-sm font-semibold text-[#1D1D1F]">
                لا توجد عناصر مطابقة للفلتر الحالي
              </div>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-[#0066CC]/10 text-[#0066CC] text-xs font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>عرض كل العناصر ({system.components.length})</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {/* Matrix Header (Zero Horizontal Scroll: responsive auto-fit grid) */}
              <div className="hidden md:grid items-center gap-2 px-4 py-3 bg-[#FAFAFC] border-b border-black/[0.07] text-[11px] font-bold text-[#6E6E73]"
                style={{
                  gridTemplateColumns: `28px minmax(190px, 1.5fr) minmax(0, 2.4fr) 54px`,
                }}
              >
                <div className="flex items-center justify-center">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAllVisible}
                    aria-label="تحديد الكل الظاهر"
                    className="w-4 h-4 rounded accent-[#0066CC] cursor-pointer"
                  />
                </div>
                <div>العنصر / اللوحة / الموقع</div>
                <div
                  className="grid gap-1 text-center"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(1, matrixTestColumns.length)}, minmax(0, 1fr))`,
                  }}
                >
                  {matrixTestColumns.map((colName) => (
                    <span key={colName} className="truncate px-1" title={colName}>
                      {colName}
                    </span>
                  ))}
                </div>
                <div className="text-center">الإنجاز</div>
              </div>

              {/* Matrix Rows */}
              <div className="divide-y divide-black/[0.055]">
                {visibleMatrixRows.map((comp, rowIdx) => {
                  const isSelected = selectedIds.has(comp.id);
                  const isHighlighted = highlightedComponentId === comp.id;
                  const cEval = evaluation.components[comp.id];
                  const templates = project.setup.testTemplates[comp.typeId] ?? [];
                  const panelLabel = getPanelLabelForComponent(comp);
                  const compWirs = Array.from(
                    new Set(comp.tests.map((t) => t.wirNumber).filter(Boolean))
                  );
                  const testByName = new Map<string, ComponentTest>();
                  for (const t of comp.tests) testByName.set(t.name, t);

                  return (
                    <div
                      key={comp.id}
                      id={`comp_${comp.id}`}
                      className={`px-3.5 sm:px-4 py-2.5 transition-colors ${
                        isHighlighted
                          ? 'bg-[#0066CC]/[0.07] ring-1 ring-inset ring-[#0066CC]/35'
                          : isSelected
                            ? 'bg-[#0066CC]/[0.04]'
                            : 'hover:bg-black/[0.015]'
                      }`}
                    >
                      {/* Desktop Grid Row */}
                      <div
                        className="hidden md:grid items-center gap-2"
                        style={{
                          gridTemplateColumns: `28px minmax(190px, 1.5fr) minmax(0, 2.4fr) 54px`,
                        }}
                      >
                        <div className="flex items-center justify-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSelectRow(comp.id, rowIdx, e.shiftKey);
                            }}
                            onChange={() => {}}
                            aria-label={`تحديد ${comp.code}`}
                            className="w-4 h-4 rounded accent-[#0066CC] cursor-pointer"
                          />
                        </div>

                        <div className="min-w-0 pr-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold font-mono text-[#1D1D1F]">
                              {comp.code}
                            </span>
                            {panelLabel && panelLabel !== comp.code && (
                              <span className="text-[10.5px] font-mono text-[#5856D6] bg-[#5856D6]/[0.08] px-1.5 py-0.5 rounded">
                                {panelLabel}
                              </span>
                            )}
                            {compWirs.length > 0 && (
                              <span className="text-[10.5px] font-mono font-semibold text-[#0066CC]">
                                {compWirs[0]}
                              </span>
                            )}
                            {cEval?.isBlocked && (
                              <Lock className="w-3 h-3 text-[#B45309] shrink-0" />
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-[#6E6E73] truncate mt-0.5">
                            {comp.name && comp.name !== comp.code && (
                              <span className="truncate">{comp.name}</span>
                            )}
                            {comp.location && (
                              <span className="text-[#86868B] shrink-0">· {comp.location}</span>
                            )}
                          </div>
                        </div>

                        {/* Equal-width Test Cells (Zero horizontal scroll!) */}
                        <div
                          className="grid gap-1"
                          style={{
                            gridTemplateColumns: `repeat(${Math.max(1, matrixTestColumns.length)}, minmax(0, 1fr))`,
                          }}
                        >
                          {matrixTestColumns.map((colName, cIdx) => {
                            const test = testByName.get(colName);
                            if (!test) {
                              return (
                                <div
                                  key={colName}
                                  className="h-[36px] rounded-lg bg-black/[0.02] flex items-center justify-center text-[10px] text-[#C7C7CC]"
                                >
                                  —
                                </div>
                              );
                            }

                            const color = getStageColor(test, templates, cIdx);
                            const mode = resolveVisualStageMode(test.status, test.reviewCode);
                            const style = getSegmentStyle(color, mode);
                            const tEval = evaluation.tests[test.id];
                            const isBlocked = Boolean(tEval?.isBlocked && test.status !== 'passed');

                            const tooltip = [
                              `${comp.code} — ${test.name}`,
                              STATUS_LABEL_MAP[test.status],
                              test.reading
                                ? `القراءة: ${test.reading}${test.readingUnit ? ` ${test.readingUnit}` : ''}`
                                : '',
                              test.wirNumber ? `WIR: ${test.wirNumber}` : '',
                              test.reviewCode ? `Code ${test.reviewCode}` : '',
                              quickTapMode ? 'اضغط للتبديل السريع · كلك يمين للتفاصيل' : '',
                            ]
                              .filter(Boolean)
                              .join(' · ');

                            return (
                              <button
                                key={test.id}
                                type="button"
                                title={tooltip}
                                onClick={() => handleCellClick(comp, test)}
                                onContextMenu={(e) => {
                                  e.preventDefault();
                                  openTestEditor(comp, test);
                                }}
                                style={{
                                  background: style.background,
                                  borderColor: style.borderColor,
                                  color: style.textColor,
                                }}
                                className={`h-[36px] px-1.5 rounded-lg border flex items-center justify-center gap-1 min-w-0 overflow-hidden transition-all hover:brightness-95 active:scale-[0.98] ${style.ringClass}`}
                              >
                                {mode === 'approved' && (
                                  <Check className="w-3 h-3 shrink-0 stroke-[2.75]" />
                                )}
                                {isBlocked && mode !== 'rejected' && (
                                  <Lock className="w-2.5 h-2.5 shrink-0 opacity-75" />
                                )}
                                <span
                                  className={`truncate text-[10.5px] font-semibold leading-none ${
                                    mode === 'submitted'
                                      ? 'bg-white/80 text-[#1D1D1F] px-1 py-0.5 rounded'
                                      : ''
                                  }`}
                                >
                                  {test.reading
                                    ? `${test.reading}${test.readingUnit ? test.readingUnit : ''}`
                                    : mode === 'approved'
                                      ? 'ناجح'
                                      : mode === 'na'
                                        ? 'N/A'
                                        : mode === 'rejected'
                                          ? test.reviewCode
                                            ? `Code ${test.reviewCode}`
                                            : 'راسب'
                                          : mode === 'submitted'
                                            ? 'جاري'
                                            : 'مخطط'}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <div className="text-center text-xs font-bold tabular-nums text-[#1D1D1F]">
                          {cEval?.testPercent ?? 0}%
                        </div>
                      </div>

                      {/* Mobile Compact Matrix Card (Zero Horizontal Scroll on 390px) */}
                      <div className="md:hidden space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleSelectSimple(comp.id)}
                              className="mt-1 w-4 h-4 rounded accent-[#0066CC] shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-bold font-mono text-[#1D1D1F]">
                                  {comp.code}
                                </span>
                                {panelLabel && panelLabel !== comp.code && (
                                  <span className="text-[10px] font-mono text-[#5856D6] bg-[#5856D6]/[0.08] px-1.5 py-0.5 rounded">
                                    {panelLabel}
                                  </span>
                                )}
                                {compWirs[0] && (
                                  <span className="text-[10px] font-mono text-[#0066CC]">
                                    {compWirs[0]}
                                  </span>
                                )}
                              </div>
                              {comp.location && (
                                <div className="text-[11px] text-[#86868B]">{comp.location}</div>
                              )}
                            </div>
                          </div>
                          <span className="text-xs font-bold tabular-nums text-[#1D1D1F]">
                            {cEval?.testPercent ?? 0}%
                          </span>
                        </div>
                        <SegmentedStageBar
                          tests={getScopedTests(comp)}
                          templates={templates}
                          testEvaluations={evaluation.tests}
                          onSelectTest={(test) => handleCellClick(comp, test)}
                          compact
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Progressive Load More Footer */}
              {filteredComponents.length > matrixLimit && (
                <div className="p-3.5 bg-[#FAFAFC] border-t border-black/[0.06] flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMatrixLimit((prev) => prev + 100)}
                    className="min-h-[42px] px-5 rounded-full bg-white border border-black/[0.09] text-xs font-bold text-[#1D1D1F] hover:bg-black/[0.03]"
                  >
                    عرض 100 إضافي ({filteredComponents.length - matrixLimit} متبقي)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMatrixLimit(filteredComponents.length)}
                    className="min-h-[42px] px-4 rounded-full text-xs font-semibold text-[#0066CC] hover:bg-[#0066CC]/[0.06]"
                  >
                    عرض الكل ({filteredComponents.length})
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* VIEW MODE 2: 4-LEVEL COLLAPSIBLE TREE (شجرة)                     */}
      {/* System → Panel → Circuit → (الكيبل + الأجهزة)                    */}
      {/* ================================================================= */}
      {viewMode === 'tree' && (
        <section className="space-y-4">
          {filteredPanels.length === 0 && filteredBulk.length === 0 ? (
            <div className="bg-white rounded-3xl border border-black/[0.06] p-10 text-center space-y-2">
              <div className="text-sm text-[#6E6E73]">لا توجد بنود مطابقة للبحث أو الفلتر الحالي.</div>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={clearAllFilters}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-[#0066CC]/10 text-[#0066CC] text-xs font-semibold"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>مسح الفلاتر</span>
                </button>
              )}
            </div>
          ) : (
            filteredPanels.map((panel) => {
              const isPanelCollapsed = collapsedIds.has(panel.id);
              const panelPercent =
                panel.totalTests > 0 ? Math.round((panel.passedTests / panel.totalTests) * 100) : 0;

              return (
                <div
                  key={panel.id}
                  className="bg-white rounded-3xl border border-black/[0.07] overflow-hidden"
                >
                  {/* Level 2: Panel Collapsible Header */}
                  <div className="p-4 sm:p-5 bg-[#FAFAFC] border-b border-black/[0.06] space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => toggleCollapseId(panel.id)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-right min-h-[44px]"
                      >
                        <span className="w-8 h-8 rounded-xl bg-[#5856D6]/[0.1] text-[#5856D6] inline-flex items-center justify-center shrink-0">
                          {isPanelCollapsed ? (
                            <ChevronLeft className="w-4 h-4" />
                          ) : (
                            <ChevronDown className="w-4 h-4" />
                          )}
                        </span>
                        <CircuitBoard className="w-4 h-4 text-[#5856D6] shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm sm:text-base font-bold font-mono text-[#1D1D1F]">
                              {panel.code}
                            </span>
                            <span className="text-xs text-[#6E6E73] truncate">{panel.name}</span>
                          </div>
                          <div className="text-[11px] text-[#86868B] tabular-nums mt-0.5">
                            {panel.circuits.length} دائرة · {panel.totalComponents} بند ·{' '}
                            {panel.passedTests}/{panel.totalTests} مرحلة معتمدة
                            {panel.attentionCount > 0 && (
                              <span className="text-[#D70015] font-semibold mr-2">
                                · {panel.attentionCount} ملاحظة
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="text-left shrink-0">
                        <div className="text-sm font-bold tabular-nums text-[#1D1D1F]">
                          {panelPercent}%
                        </div>
                      </div>
                    </div>

                    {panel.panelComponent && (
                      <div
                        id={`comp_${panel.panelComponent.id}`}
                        className={`pt-2 border-t border-black/[0.05] space-y-2 ${
                          highlightedComponentId === panel.panelComponent.id
                            ? 'bg-[#0066CC]/[0.05] -mx-2 px-2 py-2 rounded-xl ring-1 ring-[#0066CC]/30'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between text-[11px] text-[#6E6E73]">
                          <label className="inline-flex items-center gap-2 font-semibold text-[#1D1D1F] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={selectedIds.has(panel.panelComponent.id)}
                              onChange={() => toggleSelectSimple(panel.panelComponent!.id)}
                              className="w-4 h-4 rounded accent-[#0066CC]"
                            />
                            <span>مراحل اللوحة ({panel.panelComponent.code})</span>
                          </label>
                          {panel.panelComponent.location && (
                            <span>{panel.panelComponent.location}</span>
                          )}
                        </div>
                        <SegmentedStageBar
                          tests={getScopedTests(panel.panelComponent)}
                          templates={project.setup.testTemplates[panel.panelComponent.typeId]}
                          testEvaluations={evaluation.tests}
                          onSelectTest={(test) => handleCellClick(panel.panelComponent!, test)}
                        />
                      </div>
                    )}
                  </div>

                  {/* Level 3: Circuits inside Panel */}
                  {!isPanelCollapsed && (
                    <div className="p-3.5 sm:p-5 space-y-3 bg-white">
                      {panel.circuits.length === 0 ? (
                        <div className="text-xs text-[#86868B] py-2 text-center">
                          لا توجد دوائر مضافة تحت هذه اللوحة بعد.
                        </div>
                      ) : (
                        panel.circuits.map((circuit) => {
                          const isCircuitCollapsed = collapsedIds.has(circuit.id);
                          const cktPercent =
                            circuit.totalTests > 0
                              ? Math.round((circuit.passedTests / circuit.totalTests) * 100)
                              : 0;

                          return (
                            <div
                              key={circuit.id}
                              className="rounded-2xl border border-black/[0.07] bg-[#F5F5F7]/55 overflow-hidden"
                            >
                              <div className="px-3.5 py-2.5 flex items-center justify-between gap-2 bg-[#F5F5F7]/80 border-b border-black/[0.05]">
                                <button
                                  type="button"
                                  onClick={() => toggleCollapseId(circuit.id)}
                                  className="flex items-center gap-2 min-w-0 flex-1 text-right min-h-[40px]"
                                >
                                  <span className="text-[#6E6E73] shrink-0">
                                    {isCircuitCollapsed ? (
                                      <ChevronLeft className="w-4 h-4" />
                                    ) : (
                                      <ChevronDown className="w-4 h-4" />
                                    )}
                                  </span>
                                  <RefreshCw className="w-3.5 h-3.5 text-[#007AFF] shrink-0" />
                                  <span className="text-xs sm:text-[13px] font-bold font-mono text-[#1D1D1F] shrink-0">
                                    {circuit.code}
                                  </span>
                                  <span className="text-xs text-[#6E6E73] truncate">
                                    {circuit.name}
                                  </span>
                                </button>

                                <div className="flex items-center gap-3 text-[11px] tabular-nums text-[#6E6E73] shrink-0">
                                  <span>
                                    {circuit.cables.length} كيبل · {circuit.devices.length} جهاز
                                  </span>
                                  <span className="font-bold text-[#1D1D1F]">{cktPercent}%</span>
                                </div>
                              </div>

                              {/* Level 4: Two Fixed Subsections — «الكيبل» & «الأجهزة» */}
                              {!isCircuitCollapsed && (
                                <div className="p-3 sm:p-4 space-y-4">
                                  {circuit.loopComponent && (
                                    <div className="space-y-1.5">
                                      <div className="text-[11px] font-semibold text-[#6E6E73] px-0.5">
                                        اختبارات الدائرة ({circuit.loopComponent.code})
                                      </div>
                                      {renderSingleTreeItem(
                                        circuit.loopComponent,
                                        <RefreshCw className="w-3.5 h-3.5 text-[#007AFF]" />
                                      )}
                                    </div>
                                  )}

                                  {/* Subsection 1: الكيبل */}
                                  <div className="space-y-2">
                                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D1D1F] px-0.5">
                                      <Cable className="w-3.5 h-3.5 text-[#007AFF]" />
                                      <span>الكيبل</span>
                                      <span className="text-[11px] font-normal text-[#86868B] tabular-nums">
                                        ({circuit.cables.length})
                                      </span>
                                    </div>
                                    {circuit.cables.length === 0 ? (
                                      <div className="px-3.5 py-2.5 rounded-xl bg-white/70 border border-dashed border-black/[0.08] text-[11px] text-[#86868B]">
                                        لا توجد كيبلات مسجلة في هذه الدائرة
                                      </div>
                                    ) : (
                                      <div className="space-y-2">
                                        {circuit.cables.map((cbl) =>
                                          renderSingleTreeItem(
                                            cbl,
                                            <Cable className="w-3.5 h-3.5 text-[#007AFF]" />
                                          )
                                        )}
                                      </div>
                                    )}
                                  </div>

                                  {/* Subsection 2: الأجهزة */}
                                  <div className="space-y-2">
                                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D1D1F] px-0.5">
                                      <Cpu className="w-3.5 h-3.5 text-[#34C759]" />
                                      <span>الأجهزة</span>
                                      <span className="text-[11px] font-normal text-[#86868B] tabular-nums">
                                        ({circuit.devices.length})
                                      </span>
                                    </div>
                                    {circuit.devices.length === 0 ? (
                                      <div className="px-3.5 py-2.5 rounded-xl bg-white/70 border border-dashed border-black/[0.08] text-[11px] text-[#86868B]">
                                        لا توجد أجهزة مسجلة في هذه الدائرة
                                      </div>
                                    ) : (
                                      <div className="space-y-2">
                                        {circuit.devices.map((dev) =>
                                          renderSingleTreeItem(
                                            dev,
                                            <Cpu className="w-3.5 h-3.5 text-[#34C759]" />
                                          )
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* Bulk Items */}
          {filteredBulk.length > 0 && (
            <div className="bg-white rounded-3xl border border-black/[0.07] p-4 sm:p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-[#1D1D1F]">
                <Box className="w-4 h-4 text-[#00C7BE]" />
                <span>الكميات (Bulk)</span>
                <span className="text-[11px] font-normal text-[#86868B] tabular-nums">
                  ({filteredBulk.length})
                </span>
              </div>
              <div className="space-y-2">
                {filteredBulk.map((blk) =>
                  renderSingleTreeItem(blk, <Box className="w-3.5 h-3.5 text-[#00C7BE]" />)
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* STAGE TEST INSPECTOR & EDITOR MODAL (with Reading + Unit!)        */}
      {/* ================================================================= */}
      {editingContext && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setEditingContext(null)}
        >
          <div
            className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-5 sm:p-6 max-h-[90vh] overflow-y-auto space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-[#6E6E73]">
                  {editingContext.component.code} · {editingContext.component.name}
                </div>
                <h2 className="text-lg font-bold text-[#1D1D1F] mt-0.5 flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-full inline-block shrink-0"
                    style={{
                      backgroundColor: getStageColor(
                        editingContext.test,
                        project.setup.testTemplates[editingContext.component.typeId]
                      ),
                    }}
                  />
                  <span>{editingContext.test.name}</span>
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingContext(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.05]"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editingContext.evalInfo?.isBlocked && (
              <div className="p-3.5 rounded-xl bg-[#B45309]/[0.08] border border-[#B45309]/25 text-xs text-[#92400E] space-y-1.5">
                <div className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4" />
                  <span>هذه المرحلة محجوبة حالياً:</span>
                </div>
                {editingContext.evalInfo.blockers.map((b, i) => (
                  <div key={i} className="flex items-center justify-between gap-2">
                    <span>• {b.reason}</span>
                    {b.sourceSystemId && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingContext(null);
                          onJumpToTarget(b.sourceSystemId!, b.sourceComponentId);
                        }}
                        className="font-bold text-[#0066CC] hover:underline shrink-0"
                      >
                        افتح ←
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleSaveTestEdit} className="space-y-4">
              {/* Status Selector */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1D1D1F]">الحالة</label>
                <div className="grid grid-cols-3 gap-2">
                  {DEFAULT_STATUSES.map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setEditStatus(st.key)}
                      className={`min-h-[44px] px-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                        editStatus === st.key
                          ? 'bg-[#0066CC] text-white border-[#0066CC]'
                          : 'bg-[#F5F5F7] text-[#1D1D1F] border-transparent hover:border-black/[0.12]'
                      }`}
                    >
                      {st.shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              {/* WIR & Review Code */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">رقم WIR</label>
                  <input
                    type="text"
                    value={editWir}
                    onChange={(e) => setEditWir(e.target.value)}
                    placeholder="رقم WIR"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">كود المراجعة</label>
                  <div className="grid grid-cols-5 gap-1">
                    {(['', 'A', 'B', 'C', 'D'] as ReviewCode[]).map((rc) => (
                      <button
                        key={rc || 'none'}
                        type="button"
                        onClick={() => setEditReview(rc)}
                        className={`min-h-[44px] rounded-xl text-xs font-bold border ${
                          editReview === rc
                            ? rc === 'C' || rc === 'D'
                              ? 'bg-[#D70015] text-white border-[#D70015]'
                              : 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                            : 'bg-[#F5F5F7] text-[#1D1D1F] border-transparent'
                        }`}
                      >
                        {rc || '—'}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Reading + Unit & Test Date */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">قراءة الفحص</label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={editReading}
                      onChange={(e) => setEditReading(e.target.value)}
                      placeholder="القراءة"
                      className="flex-1 min-w-0 min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                    />
                    <select
                      value={editReadingUnit}
                      onChange={(e) => setEditReadingUnit(e.target.value)}
                      aria-label="وحدة القراءة"
                      className="w-20 min-h-[44px] px-2 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-xs font-mono font-semibold"
                    >
                      {READING_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">تاريخ الاختبار</label>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1D1D1F]">الملاحظات</label>
                <textarea
                  rows={3}
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="الملاحظات"
                  className="w-full p-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm resize-none"
                />
              </div>

              {/* Change History Accordion */}
              <div className="pt-2 border-t border-black/[0.06]">
                <button
                  type="button"
                  onClick={() => setShowHistory((v) => !v)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] text-xs font-semibold text-[#6E6E73] hover:text-[#1D1D1F]"
                >
                  <History className="w-4 h-4" />
                  <span>سجل التغييرات ({editingContext.test.history.length})</span>
                </button>

                {showHistory && (
                  <div className="mt-2 max-h-40 overflow-y-auto divide-y divide-black/[0.06] bg-[#F5F5F7] rounded-xl px-3">
                    {editingContext.test.history.length === 0 ? (
                      <div className="py-3 text-xs text-[#6E6E73]">لا يوجد سجل تغييرات بعد.</div>
                    ) : (
                      editingContext.test.history.map((h) => (
                        <div key={h.id} className="py-2 text-[11px] space-y-0.5">
                          <div className="font-semibold text-[#1D1D1F]">{h.summary}</div>
                          <div className="text-[#6E6E73] font-mono">
                            {new Date(h.timestamp).toLocaleString('ar-SA')}
                            {h.wirNumber ? ` · ${h.wirNumber}` : ''}
                            {h.reviewCode ? ` · Code ${h.reviewCode}` : ''}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingContext(null)}
                  className="min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-sm font-semibold text-[#1D1D1F]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-6 rounded-xl bg-[#0066CC] text-white text-sm font-semibold hover:bg-[#0055B3]"
                >
                  حفظ التعديل
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* ADD COMPONENT MODAL                                               */}
      {/* ================================================================= */}
      {showAddComp && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowAddComp(false)}
        >
          <div
            className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-6 space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#1D1D1F]">إضافة عنصر جديد في {system.code}</h2>
              <button
                type="button"
                onClick={() => setShowAddComp(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.05]"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateComponent} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">النوع</label>
                  <select
                    value={newCompTypeId}
                    onChange={(e) => setNewCompTypeId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                  >
                    {project.setup.types.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">الكود *</label>
                  <input
                    type="text"
                    required
                    value={newCompCode}
                    onChange={(e) => setNewCompCode(e.target.value)}
                    placeholder="الكود"
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#1D1D1F]">الاسم / الوصف</label>
                <input
                  type="text"
                  value={newCompName}
                  onChange={(e) => setNewCompName(e.target.value)}
                  placeholder="الاسم"
                  className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                />
              </div>

              {project.setup.types.find((t) => t.id === newCompTypeId)?.hasParent && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#1D1D1F]">
                      اللوحة الأم (Fed From)
                    </label>
                    <select
                      value={newCompParentId}
                      onChange={(e) => setNewCompParentId(e.target.value)}
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                    >
                      <option value="">بدون لوحة أم</option>
                      {system.components
                        .filter((c) => c.typeId === 'panel' || c.typeId === 'loop')
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} — {c.name}
                          </option>
                        ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#1D1D1F]">
                      الدائرة / اللوب
                    </label>
                    <input
                      type="text"
                      value={newCompLoopId}
                      onChange={(e) => setNewCompLoopId(e.target.value)}
                      placeholder="الدائرة"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                    />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">الموقع</label>
                  <input
                    type="text"
                    value={newCompLocation}
                    onChange={(e) => setNewCompLocation(e.target.value)}
                    placeholder="الموقع"
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                  />
                </div>

                {project.setup.types.find((t) => t.id === newCompTypeId)?.isBulk && (
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold text-[#1D1D1F]">
                      الكمية المخططة
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={newCompPlannedQty}
                      onChange={(e) => setNewCompPlannedQty(Number(e.target.value))}
                      placeholder="الكمية المخططة"
                      className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                    />
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddComp(false)}
                  className="min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-sm font-semibold text-[#1D1D1F]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-6 rounded-xl bg-[#0066CC] text-white text-sm font-semibold hover:bg-[#0055B3]"
                >
                  إضافة العنصر
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
