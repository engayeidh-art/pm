import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  Clock,
  LayoutGrid,
  ListTree,
  Lock,
  Plus,
  RotateCcw,
  Search,
  Undo2,
  X,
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
  STATUS_LABEL_MAP,
  STATUS_NEXT_QUICK_CYCLE,
} from '../defaults';
import { BlockerInfo, ProjectEvaluation } from '../engine/dependencies';
import { ComponentTypeIcon, getStatusVisual, ProgressRing } from './Icons';
import { ModalPortal } from './ModalPortal';

type ViewMode = 'matrix' | 'tree';
type StatusFilter =
  | 'all'
  | 'remaining'
  | 'not_started'
  | 'ready'
  | 'in_progress'
  | 'passed'
  | 'failed'
  | 'blocked';

interface SystemTreeViewProps {
  project: Project;
  system: SystemItem;
  evaluation: ProjectEvaluation;
  highlightedComponentId?: string | null;
  highlightedTestId?: string | null;
  returnLabel?: string | null;
  onReturnBack?: () => void;
  onBackToSystems: () => void;
  onJumpToTarget: (systemId: string, componentId?: string, testId?: string) => void;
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
  onBulkUpdateTests: (
    updates: {
      systemId: string;
      componentId: string;
      testId: string;
      status: TestStatus;
      testDate?: string;
      note?: string;
    }[]
  ) => void;
  canUndoBulk?: boolean;
  onUndoBulk?: () => void;
  onUpdateBulkQty: (
    systemId: string,
    componentId: string,
    qty: { planned: number; installed: number; tested: number }
  ) => void;
  onAddComponent: (systemId: string, comp: ComponentItem) => void;
}

const PAGE_SIZE = 150;

export function SystemTreeView({
  project,
  system,
  evaluation,
  highlightedComponentId,
  highlightedTestId,
  returnLabel,
  onReturnBack,
  onBackToSystems,
  onJumpToTarget,
  onUpdateTest,
  onBulkUpdateTests,
  canUndoBulk = false,
  onUndoBulk,
  onUpdateBulkQty,
  onAddComponent,
}: SystemTreeViewProps) {
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'tree' : 'matrix'
  );
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [activeHighlightId, setActiveHighlightId] = useState<string | null>(
    highlightedComponentId ?? null
  );

  // Saved Sticky Multi-Filters (persisted in localStorage per system)
  const filterStorageKey = `madar_tree_filters_${system.id}`;
  const loadSavedFilters = () => {
    try {
      const raw = localStorage.getItem(filterStorageKey);
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  };
  const savedInit = useMemo(loadSavedFilters, [filterStorageKey]);

  const [searchQuery, setSearchQuery] = useState<string>(savedInit.searchQuery ?? '');
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(
    Array.isArray(savedInit.selectedStatuses) ? savedInit.selectedStatuses : []
  );
  const [selectedStages, setSelectedStages] = useState<string[]>(
    Array.isArray(savedInit.selectedStages) ? savedInit.selectedStages : []
  );
  const [subStatusFilter, setSubStatusFilter] = useState<string>(savedInit.subStatusFilter ?? 'all');
  const [reviewCodeFilter, setReviewCodeFilter] = useState<string>(savedInit.reviewCodeFilter ?? 'all');
  const [wirPresenceFilter, setWirPresenceFilter] = useState<'all' | 'has_wir' | 'no_wir'>(
    savedInit.wirPresenceFilter ?? 'all'
  );
  const [panelFilter, setPanelFilter] = useState<string>(savedInit.panelFilter ?? 'all');
  const [locationFilter, setLocationFilter] = useState<string>(savedInit.locationFilter ?? 'all');

  useEffect(() => {
    try {
      localStorage.setItem(
        filterStorageKey,
        JSON.stringify({
          searchQuery,
          selectedStatuses,
          selectedStages,
          subStatusFilter,
          reviewCodeFilter,
          wirPresenceFilter,
          panelFilter,
          locationFilter,
        })
      );
    } catch {
      // ignore
    }
  }, [
    filterStorageKey,
    searchQuery,
    selectedStatuses,
    selectedStages,
    subStatusFilter,
    reviewCodeFilter,
    wirPresenceFilter,
    panelFilter,
    locationFilter,
  ]);

  // Multi-select & Bulk Action Bar
  const [selectedCompIds, setSelectedCompIds] = useState<Set<string>>(new Set());
  const [bulkStageKey, setBulkStageKey] = useState<string>('__all__');
  const [bulkDate, setBulkDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [bulkNote, setBulkNote] = useState<string>('');

  // Modals
  const [activeEditor, setActiveEditor] = useState<{
    component: ComponentItem;
    test: ComponentTest;
  } | null>(null);
  const [blockedInfoModal, setBlockedInfoModal] = useState<{
    title: string;
    blockers: BlockerInfo[];
  } | null>(null);
  const [showAddComp, setShowAddComp] = useState(false);

  // Editor form state
  const [editStatus, setEditStatus] = useState<TestStatus>('not_started');
  const [editWir, setEditWir] = useState('');
  const [editReview, setEditReview] = useState<ReviewCode>('');
  const [editDate, setEditDate] = useState('');
  const [editNote, setEditNote] = useState('');
  const [editReading, setEditReading] = useState('');
  const [editReadingUnit, setEditReadingUnit] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);

  // Add Component form state
  const [newCompCode, setNewCompCode] = useState('');
  const [newCompName, setNewCompName] = useState('');
  const [newCompTypeId, setNewCompTypeId] = useState(project.setup.types[0]?.id ?? 'panel');
  const [newCompParentId, setNewCompParentId] = useState('');
  const [newCompLocation, setNewCompLocation] = useState('');
  const [newCompPlannedQty, setNewCompPlannedQty] = useState(100);

  const sysEval = evaluation.systems[system.id];
  const typeMap = useMemo(
    () => new Map(project.setup.types.map((t) => [t.id, t])),
    [project.setup.types]
  );

  const compById = useMemo(
    () => new Map(system.components.map((c) => [c.id, c])),
    [system.components]
  );

  // Deep-link handling: expand ancestors, clear hiding filters, scroll & persist highlight
  useEffect(() => {
    if (!highlightedComponentId) return;
    setActiveHighlightId(highlightedComponentId);
    setSearchQuery('');
    setSelectedStatuses([]);
    setSelectedStages([]);
    setSubStatusFilter('all');
    setReviewCodeFilter('all');
    setWirPresenceFilter('all');
    setPanelFilter('all');
    setLocationFilter('all');

    // Expand any collapsed ancestors
    const ancestors: string[] = [];
    let cur = compById.get(highlightedComponentId);
    let guard = 0;
    while (cur?.parentId && guard < 20) {
      ancestors.push(cur.parentId);
      cur = compById.get(cur.parentId);
      guard += 1;
    }
    if (ancestors.length > 0) {
      setCollapsedIds((prev) => {
        const next = new Set(prev);
        for (const a of ancestors) next.delete(a);
        return next;
      });
    }

    // Ensure the item is within visible window
    const idx = system.components.findIndex((c) => c.id === highlightedComponentId);
    if (idx >= visibleLimit) {
      setVisibleLimit(idx + 50);
    }

    const timer = window.setTimeout(() => {
      const el =
        (highlightedTestId && document.getElementById(`test_${highlightedTestId}`)) ||
        document.getElementById(`comp_${highlightedComponentId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 90);
    return () => window.clearTimeout(timer);
  }, [highlightedComponentId, highlightedTestId, compById, system.components, visibleLimit]);

  // Collect distinct locations, panels, subStatuses, reviewCodes, & counts
  const distinctLocations = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of system.components) {
      const loc = c.location?.trim();
      if (loc) counts.set(loc, (counts.get(loc) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [system.components]);

  const distinctPanels = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of system.components) {
      const p = c.parentCode?.trim();
      if (p) counts.set(p, (counts.get(p) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [system.components]);

  const distinctSubStatuses = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of system.components) {
      for (const t of c.tests) {
        if (t.subStatus?.trim()) {
          const s = t.subStatus.trim();
          counts.set(s, (counts.get(s) ?? 0) + 1);
        }
      }
    }
    return Array.from(counts.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [system.components]);

  const stageColumns = useMemo(() => {
    const seen = new Map<string, { key: string; name: string; order: number; count: number }>();
    for (const c of system.components) {
      for (const t of c.tests) {
        const key = t.templateId || t.name;
        const prev = seen.get(key);
        if (!prev) {
          seen.set(key, { key, name: t.name, order: t.order, count: 1 });
        } else {
          prev.count += 1;
        }
      }
    }
    return Array.from(seen.values()).sort((a, b) => a.order - b.order);
  }, [system.components]);

  const filterCounts = useMemo(() => {
    const statusCounts: Record<string, number> = {
      remaining: 0,
      not_started: 0,
      ready: 0,
      in_progress: 0,
      passed: 0,
      failed: 0,
      na: 0,
      blocked: 0,
    };
    let hasWir = 0;
    let noWir = 0;
    const reviewCounts: Record<string, number> = { A: 0, B: 0, C: 0, D: 0, none: 0 };

    for (const c of system.components) {
      const ce = evaluation.components[c.id];
      if (ce?.isBlocked) statusCounts.blocked += 1;
      if (c.tests.some((t) => t.status !== 'passed' && t.status !== 'na')) statusCounts.remaining += 1;
      for (const key of ['not_started', 'ready', 'in_progress', 'passed', 'failed', 'na']) {
        if (c.tests.some((t) => t.status === key)) statusCounts[key] += 1;
      }
      if (c.tests.some((t) => Boolean(t.wirNumber?.trim()))) hasWir += 1;
      else noWir += 1;
      for (const rc of ['A', 'B', 'C', 'D']) {
        if (c.tests.some((t) => t.reviewCode === rc)) reviewCounts[rc] += 1;
      }
      if (c.tests.every((t) => !t.reviewCode)) reviewCounts.none += 1;
    }
    return { statusCounts, hasWir, noWir, reviewCounts };
  }, [system.components, evaluation.components]);

  // Filter components
  const filteredComponents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return system.components.filter((comp) => {
      const compEval = evaluation.components[comp.id];

      if (locationFilter !== 'all' && comp.location.trim() !== locationFilter) return false;
      if (panelFilter !== 'all' && (comp.parentCode ?? '').trim() !== panelFilter) return false;

      if (selectedStages.length > 0) {
        const hasStage = comp.tests.some((t) => selectedStages.includes(t.templateId || t.name));
        if (!hasStage) return false;
      }

      const relevantTests =
        selectedStages.length > 0
          ? comp.tests.filter((t) => selectedStages.includes(t.templateId || t.name))
          : comp.tests;

      if (selectedStatuses.length > 0) {
        const matchesAnyStatus = selectedStatuses.some((st) => {
          if (st === 'blocked') return Boolean(compEval?.isBlocked);
          if (st === 'remaining') {
            return relevantTests.some((t) => t.status !== 'passed' && t.status !== 'na');
          }
          return relevantTests.some((t) => t.status === st);
        });
        if (!matchesAnyStatus) return false;
      }

      if (subStatusFilter !== 'all') {
        if (!relevantTests.some((t) => (t.subStatus ?? '').trim() === subStatusFilter)) {
          return false;
        }
      }

      if (reviewCodeFilter !== 'all') {
        if (reviewCodeFilter === 'none') {
          if (!relevantTests.every((t) => !t.reviewCode)) return false;
        } else if (!relevantTests.some((t) => t.reviewCode === reviewCodeFilter)) {
          return false;
        }
      }

      if (wirPresenceFilter === 'has_wir') {
        if (!relevantTests.some((t) => Boolean(t.wirNumber?.trim()))) return false;
      } else if (wirPresenceFilter === 'no_wir') {
        if (relevantTests.some((t) => Boolean(t.wirNumber?.trim()))) return false;
      }

      if (!q) return true;
      return (
        comp.code.toLowerCase().includes(q) ||
        comp.name.toLowerCase().includes(q) ||
        comp.location.toLowerCase().includes(q) ||
        (comp.parentCode && comp.parentCode.toLowerCase().includes(q)) ||
        comp.tests.some(
          (t) =>
            t.note.toLowerCase().includes(q) ||
            t.wirNumber.toLowerCase().includes(q) ||
            t.reviewCode.toLowerCase().includes(q)
        )
      );
    });
  }, [
    system.components,
    evaluation.components,
    searchQuery,
    selectedStatuses,
    selectedStages,
    subStatusFilter,
    reviewCodeFilter,
    wirPresenceFilter,
    panelFilter,
    locationFilter,
  ]);

  // Build parent -> children tree structure from filtered components
  const { rootComponents, childrenMap } = useMemo(() => {
    const idSet = new Set(filteredComponents.map((c) => c.id));
    const map = new Map<string, ComponentItem[]>();
    const roots: ComponentItem[] = [];

    for (const comp of filteredComponents) {
      if (comp.parentId && idSet.has(comp.parentId)) {
        const list = map.get(comp.parentId) ?? [];
        list.push(comp);
        map.set(comp.parentId, list);
      } else {
        roots.push(comp);
      }
    }
    return { rootComponents: roots, childrenMap: map };
  }, [filteredComponents]);

  const hasActiveFilters =
    searchQuery.trim() !== '' ||
    selectedStatuses.length > 0 ||
    selectedStages.length > 0 ||
    subStatusFilter !== 'all' ||
    reviewCodeFilter !== 'all' ||
    wirPresenceFilter !== 'all' ||
    panelFilter !== 'all' ||
    locationFilter !== 'all';

  const clearFilters = () => {
    setSearchQuery('');
    setSelectedStatuses([]);
    setSelectedStages([]);
    setSubStatusFilter('all');
    setReviewCodeFilter('all');
    setWirPresenceFilter('all');
    setPanelFilter('all');
    setLocationFilter('all');
  };

  const toggleMultiFilter = (list: string[], val: string, setter: (v: string[]) => void) => {
    setVisibleLimit(PAGE_SIZE);
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const openEditor = (component: ComponentItem, test: ComponentTest, presetStatus?: TestStatus) => {
    setActiveHighlightId(component.id);
    setActiveEditor({ component, test });
    setEditStatus(presetStatus ?? test.status);
    setEditWir(test.wirNumber);
    setEditReview(test.reviewCode);
    setEditDate(test.testDate || new Date().toISOString().slice(0, 10));
    setEditNote(test.note);
    const tpl = Object.values(project.setup.testTemplates)
      .flat()
      .find((t) => t.id === test.templateId);
    setEditReading(test.reading ?? '');
    setEditReadingUnit(test.readingUnit ?? tpl?.readingUnit ?? '');
    setNoteError(null);
  };

  const handleTestTap = (component: ComponentItem, test: ComponentTest) => {
    setActiveHighlightId(component.id);
    const tEval = evaluation.tests[test.id];
    if (tEval?.isBlocked && test.status !== 'passed') {
      setBlockedInfoModal({
        title: `${component.code} — ${test.name}`,
        blockers: tEval.blockers,
      });
      return;
    }
    openEditor(component, test);
  };

  const handleQuickStatusSet = (
    e: React.MouseEvent,
    component: ComponentItem,
    test: ComponentTest,
    targetStatus: TestStatus
  ) => {
    e.stopPropagation();
    setActiveHighlightId(component.id);
    const tEval = evaluation.tests[test.id];
    if (tEval?.isBlocked && targetStatus !== 'failed') {
      setBlockedInfoModal({
        title: `${component.code} — ${test.name}`,
        blockers: tEval.blockers,
      });
      return;
    }
    if (targetStatus === 'failed' && !test.note.trim()) {
      openEditor(component, test, 'failed');
      setNoteError('يرجى كتابة ملاحظة توضح سبب الرسوب');
      return;
    }
    onUpdateTest(system.id, component.id, test.id, {
      status: targetStatus,
      wirNumber: test.wirNumber,
      reviewCode: test.reviewCode,
      testDate: new Date().toISOString().slice(0, 10),
      note: test.note,
    });
  };

  const handleSaveEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEditor) return;
    if (editStatus === 'failed' && !editNote.trim()) {
      setNoteError('الملاحظة إجبارية عند تسجيل حالة راسب');
      return;
    }
    onUpdateTest(system.id, activeEditor.component.id, activeEditor.test.id, {
      status: editStatus,
      wirNumber: editWir.trim(),
      reviewCode: editReview,
      testDate: editDate,
      note: editNote.trim(),
      reading: editReading.trim() || undefined,
      readingUnit: editReadingUnit.trim() || undefined,
    });
    setActiveEditor(null);
  };

  const toggleSelectComp = (compId: string) => {
    setSelectedCompIds((prev) => {
      const next = new Set(prev);
      if (next.has(compId)) next.delete(compId);
      else next.add(compId);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = filteredComponents.slice(0, visibleLimit).map((c) => c.id);
    const allSelected =
      visibleIds.length > 0 && visibleIds.every((id) => selectedCompIds.has(id));
    if (allSelected) {
      setSelectedCompIds(new Set());
    } else {
      setSelectedCompIds(new Set(visibleIds));
    }
  };

  const applyBulkStatus = (targetStatus: TestStatus) => {
    if (selectedCompIds.size === 0) return;
    const updates: {
      systemId: string;
      componentId: string;
      testId: string;
      status: TestStatus;
      testDate?: string;
      note?: string;
    }[] = [];

    for (const comp of filteredComponents) {
      if (!selectedCompIds.has(comp.id)) continue;
      for (const test of comp.tests) {
        if (
          bulkStageKey !== '__all__' &&
          (test.templateId || test.name) !== bulkStageKey
        ) {
          continue;
        }
        const tEval = evaluation.tests[test.id];
        if (tEval?.isBlocked && targetStatus === 'passed') continue;
        updates.push({
          systemId: system.id,
          componentId: comp.id,
          testId: test.id,
          status: targetStatus,
          testDate: bulkDate || undefined,
          note: bulkNote.trim() ? bulkNote.trim() : undefined,
        });
      }
    }

    if (updates.length > 0) {
      onBulkUpdateTests(updates);
      setSelectedCompIds(new Set());
      setBulkNote('');
    }
  };

  const handleCreateComponent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCompCode.trim()) return;
    const typeDef = typeMap.get(newCompTypeId);
    const templates = (project.setup.testTemplates[newCompTypeId] ?? []).sort(
      (a, b) => a.order - b.order
    );
    const parentComp = system.components.find((c) => c.id === newCompParentId);

    const created: ComponentItem = {
      id: generateId('comp'),
      systemId: system.id,
      typeId: newCompTypeId,
      code: newCompCode.trim().toUpperCase(),
      name: newCompName.trim() || newCompCode.trim().toUpperCase(),
      parentId: newCompParentId || null,
      parentCode: parentComp?.code,
      location: newCompLocation.trim(),
      qty: typeDef?.isBulk
        ? {
            unit: typeDef.defaultUnit || project.setup.bulkConfig.defaultUnit || 'م',
            planned: newCompPlannedQty,
            installed: 0,
            tested: 0,
          }
        : undefined,
      tests: templates.map((tpl) => ({
        id: generateId('tst'),
        templateId: tpl.id,
        name: tpl.name,
        order: tpl.order,
        required: tpl.required,
        status: 'not_started',
        wirNumber: '',
        reviewCode: '',
        testDate: '',
        note: '',
        history: [],
      })),
      dirty: true,
    };

    onAddComponent(system.id, created);
    setNewCompCode('');
    setNewCompName('');
    setNewCompLocation('');
    setShowAddComp(false);
  };

  const toggleCollapse = (compId: string) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(compId)) next.delete(compId);
      else next.add(compId);
      return next;
    });
  };

  const visibleStatuses = DEFAULT_STATUSES;

  const renderNode = (comp: ComponentItem, depth = 0) => {
    const children = childrenMap.get(comp.id) ?? [];
    const hasChildren = children.length > 0;
    const isCollapsed = collapsedIds.has(comp.id);
    const typeDef = typeMap.get(comp.typeId);
    const compEval = evaluation.components[comp.id];
    const sortedTests = [...comp.tests].sort((a, b) => a.order - b.order);
    const isHighlighted = activeHighlightId === comp.id;
    const isSelected = selectedCompIds.has(comp.id);

    return (
      <div
        key={comp.id}
        id={`comp_${comp.id}`}
        className={depth > 0 ? 'pr-4 sm:pr-7 mt-2.5' : 'mt-3 first:mt-0'}
      >
        <div
          className={`bg-white rounded-2xl border transition-all p-4 sm:p-5 space-y-3.5 ${
            isHighlighted
              ? 'border-[#0055D4] ring-2 ring-[#0055D4]/20 shadow-sm'
              : isSelected
              ? 'border-[#0055D4]/60 bg-[#0055D4]/[0.02]'
              : 'border-black/[0.07]'
          }`}
        >
          {/* Top Component Header Row */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0 flex-1">
              <input
                type="checkbox"
                checked={isSelected}
                onChange={() => toggleSelectComp(comp.id)}
                aria-label={`تحديد ${comp.code}`}
                className="mt-2.5 w-4 h-4 rounded accent-[#0066CC] shrink-0 cursor-pointer"
              />

              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleCollapse(comp.id)}
                  aria-label={isCollapsed ? 'توسيع الأبناء' : 'طي الأبناء'}
                  className="min-h-[40px] min-w-[34px] inline-flex items-center justify-center rounded-xl text-[#6E6E73] hover:bg-black/[0.04] shrink-0"
                >
                  {isCollapsed ? (
                    <ChevronLeft className="w-4 h-4" />
                  ) : (
                    <ChevronDown className="w-4 h-4" />
                  )}
                </button>
              ) : (
                <div className="w-9 h-9 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] flex items-center justify-center shrink-0 mt-0.5">
                  <ComponentTypeIcon icon={typeDef?.icon ?? 'device'} className="w-4 h-4" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6E6E73]">
                  <span className="font-mono font-semibold text-[#1D1D1F]">{comp.code}</span>
                  <span aria-hidden="true">·</span>
                  <span>{typeDef?.name ?? comp.typeId}</span>
                  {comp.location && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#1D1D1F] font-medium">{comp.location}</span>
                    </>
                  )}
                  {hasChildren && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{children.length} تابع</span>
                    </>
                  )}
                  {(comp.plannedStart || comp.plannedFinish) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#6E6E73]">
                        {comp.plannedStart || '—'} ← {comp.plannedFinish || '—'}
                      </span>
                    </>
                  )}
                </div>
                <div className="text-sm sm:text-base font-bold text-[#1D1D1F] mt-0.5 leading-snug">
                  {comp.name}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {compEval?.isBlocked && (
                <button
                  type="button"
                  onClick={() =>
                    setBlockedInfoModal({
                      title: `${comp.code} — ${comp.name}`,
                      blockers: compEval.blockers,
                    })
                  }
                  className="min-h-[36px] px-2.5 rounded-xl bg-[#B45309]/[0.09] text-[#B45309] text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>محجوب</span>
                </button>
              )}
              <div className="text-left">
                <div className="text-xs font-bold tabular-nums text-[#1D1D1F]">
                  {compEval?.testPercent ?? 0}%
                </div>
                <div className="text-[11px] text-[#6E6E73] tabular-nums">
                  {compEval?.passedRequiredTests ?? 0} من {compEval?.totalRequiredTests ?? 0}
                </div>
              </div>
            </div>
          </div>

          {/* Bulk Quantities Inline Editor (if component is Bulk) */}
          {comp.qty && comp.qty.planned > 0 && (
            <div className="p-3.5 rounded-xl bg-[#F5F5F7] space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#1D1D1F]">
                  متابعة الكميات ({comp.qty.unit})
                </span>
                <span className="font-bold text-[#15803D] tabular-nums">
                  نسبة المختبر: {compEval?.bulkPercent ?? 0}%
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#6E6E73]">المخطط</span>
                  <input
                    type="number"
                    min={0}
                    value={comp.qty.planned}
                    onChange={(e) =>
                      onUpdateBulkQty(system.id, comp.id, {
                        ...comp.qty!,
                        planned: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-black/[0.08] text-sm font-mono tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#6E6E73]">المنفذ</span>
                  <input
                    type="number"
                    min={0}
                    value={comp.qty.installed}
                    onChange={(e) =>
                      onUpdateBulkQty(system.id, comp.id, {
                        ...comp.qty!,
                        installed: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-black/[0.08] text-sm font-mono tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[11px] text-[#6E6E73]">المختبر</span>
                  <input
                    type="number"
                    min={0}
                    value={comp.qty.tested}
                    onChange={(e) =>
                      onUpdateBulkQty(system.id, comp.id, {
                        ...comp.qty!,
                        tested: Math.max(0, Number(e.target.value)),
                      })
                    }
                    className="w-full min-h-[40px] px-3 rounded-xl bg-white border border-black/[0.08] text-sm font-mono tabular-nums"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Ordered Tests List */}
          {sortedTests.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {sortedTests.map((test) => {
                const tEval = evaluation.tests[test.id];
                const isBlocked = tEval?.isBlocked && test.status !== 'passed';
                const visual = getStatusVisual(test.status);
                const isTestHighlighted = highlightedTestId === test.id;

                return (
                  <div
                    key={test.id}
                    id={`test_${test.id}`}
                    onClick={() => handleTestTap(comp, test)}
                    className={`group rounded-xl border p-3 transition-all cursor-pointer flex items-center justify-between gap-2.5 ${
                      isTestHighlighted
                        ? 'border-[#0055D4] ring-2 ring-[#0055D4]/25 bg-[#0055D4]/[0.03]'
                        : isBlocked
                        ? 'bg-[#F5F5F7]/70 border-black/[0.06] opacity-85'
                        : `${visual.bg} ${visual.border} hover:shadow-xs`
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D1D1F] truncate">
                        <span>{test.name}</span>
                        {isBlocked && <Lock className="w-3 h-3 text-[#B45309] shrink-0" />}
                      </div>
                      <div className="flex items-center gap-2 text-[11px] text-[#6E6E73] mt-0.5 truncate">
                        <span className={`font-semibold ${visual.text}`}>
                          {STATUS_LABEL_MAP[test.status]}
                        </span>
                        {test.subStatus && (
                          <span className="px-1.5 py-0.5 rounded bg-black/[0.05] text-[10px] text-[#1D1D1F] shrink-0">
                            {test.subStatus}
                          </span>
                        )}
                        {test.wirNumber && (
                          <span className="font-mono text-[#1D1D1F]">{test.wirNumber}</span>
                        )}
                        {test.reviewCode && (
                          <span className="font-mono font-bold text-[#0055D4]">
                            {test.reviewCode}
                          </span>
                        )}
                        {test.reading && (
                          <span className="font-mono text-[#0F766E] font-semibold">
                            {test.reading}
                            {test.readingUnit ? ` ${test.readingUnit}` : ''}
                          </span>
                        )}
                        {test.testDate && (
                          <span className="font-mono tabular-nums">{test.testDate}</span>
                        )}
                        {test.note && <span className="truncate">· {test.note}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => handleQuickStatusSet(e, comp, test, 'in_progress')}
                        title="قيد التنفيذ"
                        className={`min-h-[32px] min-w-[30px] rounded-lg flex items-center justify-center text-xs font-bold border transition-colors ${
                          test.status === 'in_progress'
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white border-black/[0.08] text-[#0F766E] hover:bg-[#0F766E]/10'
                        }`}
                      >
                        ◐
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleQuickStatusSet(e, comp, test, 'passed')}
                        title="ناجح"
                        className={`min-h-[32px] min-w-[30px] rounded-lg flex items-center justify-center text-xs font-bold border transition-colors ${
                          test.status === 'passed'
                            ? 'bg-[#15803D] text-white border-[#15803D]'
                            : 'bg-white border-black/[0.08] text-[#15803D] hover:bg-[#15803D]/10'
                        }`}
                      >
                        ✓
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleQuickStatusSet(e, comp, test, 'failed')}
                        title="راسب"
                        className={`min-h-[32px] min-w-[30px] rounded-lg flex items-center justify-center text-xs font-bold border transition-colors ${
                          test.status === 'failed'
                            ? 'bg-[#C81E1E] text-white border-[#C81E1E]'
                            : 'bg-white border-black/[0.08] text-[#C81E1E] hover:bg-[#C81E1E]/10'
                        }`}
                      >
                        ✕
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Children */}
        {hasChildren && !isCollapsed && (
          <div>{children.map((child) => renderNode(child, depth + 1))}</div>
        )}
      </div>
    );
  };

  const paginatedFiltered = filteredComponents.slice(0, visibleLimit);
  const paginatedRoots = rootComponents.slice(0, visibleLimit);

  return (
    <div className="space-y-5 pb-24">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {returnLabel && onReturnBack && (
            <button
              type="button"
              onClick={onReturnBack}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-full bg-[#0055D4]/[0.08] text-[#0055D4] text-xs font-semibold hover:bg-[#0055D4]/[0.14]"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>رجوع إلى {returnLabel}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onBackToSystems}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-full bg-white border border-black/[0.08] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.03]"
          >
            <ArrowRight className="w-3.5 h-3.5" />
            <span>كل الأنظمة</span>
          </button>

          {canUndoBulk && onUndoBulk && (
            <button
              type="button"
              onClick={onUndoBulk}
              className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-full bg-[#B45309]/[0.1] text-[#B45309] text-xs font-semibold hover:bg-[#B45309]/[0.16]"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>تراجع عن آخر تعديل جماعي</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex p-1 rounded-full bg-black/[0.05]">
            <button
              type="button"
              onClick={() => setViewMode('matrix')}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full text-xs font-semibold transition-all ${
                viewMode === 'matrix'
                  ? 'bg-white text-[#1D1D1F] shadow-xs'
                  : 'text-[#6E6E73]'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>مصفوفة</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('tree')}
              className={`inline-flex items-center gap-1.5 min-h-[36px] px-3.5 rounded-full text-xs font-semibold transition-all ${
                viewMode === 'tree'
                  ? 'bg-white text-[#1D1D1F] shadow-xs'
                  : 'text-[#6E6E73]'
              }`}
            >
              <ListTree className="w-3.5 h-3.5" />
              <span>شجرة</span>
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowAddComp(true)}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-[#0066CC] text-white text-xs font-semibold hover:bg-[#0055B3]"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة عنصر</span>
          </button>
        </div>
      </div>

      {/* System Header Card */}
      <section className="bg-white rounded-3xl border border-black/[0.07] p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 text-xs text-[#6E6E73]">
            <span className="font-mono font-bold text-[#0055D4]">{system.code}</span>
            <span>·</span>
            <span>{system.components.length} عنصر</span>
            {sysEval && (
              <>
                <span>·</span>
                <span className="tabular-nums">
                  {sysEval.passedRequiredTests} من {sysEval.totalRequiredTests} اختبار
                </span>
              </>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-[#1D1D1F] truncate">{system.name}</h1>
          {sysEval?.isBlocked && sysEval.blockers.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setBlockedInfoModal({
                  title: `عوائق النظام ${system.code}`,
                  blockers: sysEval.blockers,
                })
              }
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B45309] bg-[#B45309]/[0.08] px-3 py-1.5 rounded-xl mt-1"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>محجوب: {sysEval.blockers[0].reason}</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-4 shrink-0">
          <ProgressRing percent={sysEval?.overallPercent ?? 0} size={62} strokeWidth={5} />
        </div>
      </section>

      {/* Sticky Multi-Filter Bar */}
      <section className="sticky top-[64px] z-20 bg-[#F5F5F7]/95 backdrop-blur-md py-2.5 border-b border-black/[0.06] space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-4 h-4 text-[#86868B] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              placeholder="بحث بالكود أو الاسم"
              className="w-full min-h-[38px] pr-10 pl-3 rounded-xl bg-white border border-black/[0.08] text-xs"
            />
          </div>

          <select
            value={wirPresenceFilter}
            onChange={(e) => {
              setWirPresenceFilter(e.target.value as 'all' | 'has_wir' | 'no_wir');
              setVisibleLimit(PAGE_SIZE);
            }}
            className="min-h-[38px] px-2.5 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold"
          >
            <option value="all">WIR: الكل</option>
            <option value="has_wir">فيه WIR ({filterCounts.hasWir})</option>
            <option value="no_wir">بدون WIR ({filterCounts.noWir})</option>
          </select>

          <select
            value={reviewCodeFilter}
            onChange={(e) => {
              setReviewCodeFilter(e.target.value);
              setVisibleLimit(PAGE_SIZE);
            }}
            className="min-h-[38px] px-2.5 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold"
          >
            <option value="all">كود المراجعة: الكل</option>
            {(['A', 'B', 'C', 'D'] as const).map((rc) => (
              <option key={rc} value={rc}>
                Code {rc} ({filterCounts.reviewCounts[rc]})
              </option>
            ))}
            <option value="none">بدون كود ({filterCounts.reviewCounts.none})</option>
          </select>

          {distinctSubStatuses.length > 0 && (
            <select
              value={subStatusFilter}
              onChange={(e) => {
                setSubStatusFilter(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              className="min-h-[38px] px-2.5 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold"
            >
              <option value="all">النوع الأصلي: الكل</option>
              {distinctSubStatuses.map(([sub, cnt]) => (
                <option key={sub} value={sub}>
                  {sub} ({cnt})
                </option>
              ))}
            </select>
          )}

          {distinctPanels.length > 0 && (
            <select
              value={panelFilter}
              onChange={(e) => {
                setPanelFilter(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              className="min-h-[38px] px-2.5 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold"
            >
              <option value="all">اللوحة: الكل ({distinctPanels.length})</option>
              {distinctPanels.map(([p, cnt]) => (
                <option key={p} value={p}>
                  {p} ({cnt})
                </option>
              ))}
            </select>
          )}

          {distinctLocations.length > 0 && (
            <select
              value={locationFilter}
              onChange={(e) => {
                setLocationFilter(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              className="min-h-[38px] px-2.5 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold"
            >
              <option value="all">الموقع: الكل ({distinctLocations.length})</option>
              {distinctLocations.map(([loc, cnt]) => (
                <option key={loc} value={loc}>
                  {loc} ({cnt})
                </option>
              ))}
            </select>
          )}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold text-[#C81E1E]"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>مسح ({filteredComponents.length})</span>
            </button>
          )}
        </div>

        {/* Multi-select Status & Stage Chips with Counts */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: 'remaining', label: 'المتبقي' },
              { key: 'not_started', label: 'لم يبدأ' },
              { key: 'ready', label: 'جاهز' },
              { key: 'in_progress', label: 'قيد التنفيذ' },
              { key: 'passed', label: 'ناجح' },
              { key: 'failed', label: 'راسب' },
              { key: 'na', label: 'N/A' },
              { key: 'blocked', label: 'محجوب' },
            ] as const
          ).map((st) => {
            const active = selectedStatuses.includes(st.key);
            return (
              <button
                key={st.key}
                type="button"
                onClick={() => toggleMultiFilter(selectedStatuses, st.key, setSelectedStatuses)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                  active
                    ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                    : 'bg-white text-[#6E6E73] border-black/[0.08] hover:text-[#1D1D1F]'
                }`}
              >
                {st.label} ({filterCounts.statusCounts[st.key] ?? 0})
              </button>
            );
          })}

          {stageColumns.length > 1 && (
            <>
              <span className="text-black/20 mx-0.5">|</span>
              {stageColumns.map((col) => {
                const active = selectedStages.includes(col.key);
                return (
                  <button
                    key={col.key}
                    type="button"
                    onClick={() => toggleMultiFilter(selectedStages, col.key, setSelectedStages)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                      active
                        ? 'bg-[#0066CC] text-white border-[#0066CC]'
                        : 'bg-white text-[#6E6E73] border-black/[0.08] hover:text-[#1D1D1F]'
                    }`}
                  >
                    {col.name} ({col.count})
                  </button>
                );
              })}
            </>
          )}
        </div>
      </section>

      {/* Empty State */}
      {filteredComponents.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/[0.07] p-8 text-center space-y-2">
          <div className="text-sm font-bold text-[#1D1D1F]">لا توجد عناصر مطابقة</div>
          <p className="text-xs text-[#6E6E73]">جرّب تغيير الفلاتر أو إضافة عنصر جديد.</p>
        </div>
      ) : viewMode === 'matrix' ? (
        /* Matrix View */
        <section className="bg-white rounded-2xl border border-black/[0.07] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse">
              <thead>
                <tr className="bg-[#F5F5F7] border-b border-black/[0.07] text-[11px] font-semibold text-[#6E6E73]">
                  <th className="p-3 w-10 text-center">
                    <input
                      type="checkbox"
                      checked={
                        paginatedFiltered.length > 0 &&
                        paginatedFiltered.every((c) => selectedCompIds.has(c.id))
                      }
                      onChange={toggleSelectAllVisible}
                      aria-label="تحديد الكل"
                      className="w-4 h-4 rounded accent-[#0066CC] cursor-pointer"
                    />
                  </th>
                  <th className="p-3 min-w-[160px]">العنصر</th>
                  <th className="p-3 min-w-[100px]">الموقع</th>
                  <th className="p-3 min-w-[85px]">الإنجاز</th>
                  {stageColumns.map((col) => (
                    <th key={col.key} className="p-3 min-w-[115px] text-center">
                      {col.name}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05] text-xs">
                {paginatedFiltered.map((comp) => {
                  const compEval = evaluation.components[comp.id];
                  const isHighlighted = activeHighlightId === comp.id;
                  const isSelected = selectedCompIds.has(comp.id);
                  const testByStage = new Map(
                    comp.tests.map((t) => [t.templateId || t.name, t])
                  );

                  return (
                    <tr
                      key={comp.id}
                      id={`comp_${comp.id}`}
                      className={`transition-colors ${
                        isHighlighted
                          ? 'bg-[#0055D4]/[0.07]'
                          : isSelected
                          ? 'bg-[#0055D4]/[0.03]'
                          : 'hover:bg-black/[0.015]'
                      }`}
                    >
                      <td className="p-3 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectComp(comp.id)}
                          aria-label={`تحديد ${comp.code}`}
                          className="w-4 h-4 rounded accent-[#0066CC] cursor-pointer"
                        />
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#1D1D1F]">
                            {comp.code}
                          </span>
                          {compEval?.isBlocked && (
                            <Lock className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                          )}
                        </div>
                        <div className="text-[11px] text-[#6E6E73] truncate max-w-[220px]">
                          {comp.name}
                        </div>
                      </td>
                      <td className="p-3 text-[#6E6E73] truncate max-w-[130px]">
                        {comp.location || '—'}
                      </td>
                      <td className="p-3 tabular-nums">
                        <span className="font-bold text-[#1D1D1F]">
                          {compEval?.testPercent ?? 0}%
                        </span>
                        <span className="block text-[10px] text-[#6E6E73]">
                          {compEval?.passedRequiredTests ?? 0} من{' '}
                          {compEval?.totalRequiredTests ?? 0}
                        </span>
                      </td>
                      {stageColumns.map((col) => {
                        const test = testByStage.get(col.key);
                        if (!test) {
                          return (
                            <td key={col.key} className="p-2 text-center text-[#86868B]">
                              —
                            </td>
                          );
                        }
                        const tEval = evaluation.tests[test.id];
                        const isBlocked = tEval?.isBlocked && test.status !== 'passed';
                        const visual = getStatusVisual(test.status);
                        const isTestHl = highlightedTestId === test.id;

                        return (
                          <td key={col.key} className="p-2 text-center">
                            <div
                              id={`test_${test.id}`}
                              className={`inline-flex items-center gap-1 rounded-xl border px-1.5 py-1 transition-all ${
                                isTestHl ? 'ring-2 ring-[#0055D4]' : ''
                              } ${visual.bg} ${visual.border}`}
                            >
                              <button
                                type="button"
                                onClick={(e) => handleQuickStatusSet(e, comp, test, 'in_progress')}
                                title="قيد التنفيذ"
                                className={`text-[11px] font-bold px-1 rounded ${
                                  test.status === 'in_progress'
                                    ? 'bg-[#0F766E] text-white'
                                    : 'text-[#0F766E]'
                                }`}
                              >
                                ◐
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleQuickStatusSet(e, comp, test, 'passed')}
                                title="ناجح"
                                className={`text-[11px] font-bold px-1 rounded ${
                                  test.status === 'passed'
                                    ? 'bg-[#15803D] text-white'
                                    : 'text-[#15803D]'
                                }`}
                              >
                                ✓
                              </button>
                              <button
                                type="button"
                                onClick={(e) => handleQuickStatusSet(e, comp, test, 'failed')}
                                title="راسب"
                                className={`text-[11px] font-bold px-1 rounded ${
                                  test.status === 'failed'
                                    ? 'bg-[#C81E1E] text-white'
                                    : 'text-[#C81E1E]'
                                }`}
                              >
                                ✕
                              </button>
                              <button
                                type="button"
                                onClick={() => handleTestTap(comp, test)}
                                className="text-[11px] font-semibold text-[#1D1D1F] hover:underline truncate max-w-[64px]"
                              >
                                {isBlocked ? '🔒' : STATUS_LABEL_MAP[test.status]}
                              </button>
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        /* Tree Card View */
        <div>{paginatedRoots.map((root) => renderNode(root, 0))}</div>
      )}

      {/* Windowed Load More */}
      {filteredComponents.length > visibleLimit && (
        <div className="flex justify-center pt-2">
          <button
            type="button"
            onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
            className="min-h-[42px] px-6 rounded-full bg-white border border-black/[0.08] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.03]"
          >
            عرض المزيد ({filteredComponents.length - visibleLimit} متبقي)
          </button>
        </div>
      )}

      {/* Sticky Bulk Action Bar */}
      {selectedCompIds.size > 0 && (
        <div className="fixed bottom-16 lg:bottom-5 left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-4xl bg-[#1D1D1F] text-white rounded-2xl shadow-2xl p-3.5 sm:p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold">
              <span className="px-2.5 py-1 rounded-full bg-[#0066CC] text-white tabular-nums">
                {selectedCompIds.size} محدد
              </span>
              <select
                value={bulkStageKey}
                onChange={(e) => setBulkStageKey(e.target.value)}
                className="min-h-[34px] px-2.5 rounded-lg bg-white/10 text-white text-xs border border-white/15"
              >
                <option value="__all__" className="text-[#1D1D1F]">
                  كل المراحل
                </option>
                {stageColumns.map((st) => (
                  <option key={st.key} value={st.key} className="text-[#1D1D1F]">
                    {st.name} فقط
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={bulkDate}
                onChange={(e) => setBulkDate(e.target.value)}
                className="min-h-[34px] px-2 rounded-lg bg-white/10 text-white text-xs font-mono border border-white/15"
              />
              <input
                type="text"
                value={bulkNote}
                onChange={(e) => setBulkNote(e.target.value)}
                placeholder="ملاحظة اختيارية..."
                className="min-h-[34px] px-2.5 rounded-lg bg-white/10 text-white placeholder:text-white/50 text-xs border border-white/15 w-36"
              />
            </div>

            <button
              type="button"
              onClick={() => setSelectedCompIds(new Set())}
              className="text-xs text-white/70 hover:text-white px-2 py-1"
            >
              إلغاء التحديد
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => applyBulkStatus('passed')}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#15803D] text-white text-xs font-bold hover:opacity-90"
            >
              ✓ ناجح / مكتمل
            </button>
            <button
              type="button"
              onClick={() => applyBulkStatus('in_progress')}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#0F766E] text-white text-xs font-bold hover:opacity-90"
            >
              ◐ قيد التنفيذ
            </button>
            <button
              type="button"
              onClick={() => applyBulkStatus('ready')}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#0066CC] text-white text-xs font-bold hover:opacity-90"
            >
              ● جاهز
            </button>
            <button
              type="button"
              onClick={() => applyBulkStatus('failed')}
              className="min-h-[36px] px-3.5 rounded-xl bg-[#C81E1E] text-white text-xs font-bold hover:opacity-90"
            >
              ✕ راسب
            </button>
            <button
              type="button"
              onClick={() => applyBulkStatus('na')}
              className="min-h-[36px] px-3.5 rounded-xl bg-white/15 text-white text-xs font-bold hover:bg-white/25"
            >
              — N/A
            </button>
          </div>
        </div>
      )}

      {/* Test Editor Modal (via Portal) */}
      <ModalPortal open={Boolean(activeEditor)} onClose={() => setActiveEditor(null)}>
        {activeEditor && (
          <form
            onSubmit={handleSaveEditor}
            className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-[#6E6E73]">
                  {activeEditor.component.code} · {activeEditor.component.name}
                </div>
                <h3 className="text-lg font-bold text-[#1D1D1F] mt-0.5">
                  {activeEditor.test.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveEditor(null)}
                className="min-h-[36px] min-w-[36px] rounded-full bg-black/[0.05] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs font-semibold text-[#6E6E73]">الحالة</span>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {visibleStatuses.map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => setEditStatus(st.key)}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-bold border transition-all ${
                      editStatus === st.key
                        ? 'bg-[#0066CC] text-white border-[#0066CC]'
                        : 'bg-[#F5F5F7] text-[#1D1D1F] border-transparent'
                    }`}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#6E6E73]">رقم WIR</span>
                <input
                  type="text"
                  value={editWir}
                  onChange={(e) => setEditWir(e.target.value)}
                  placeholder="رقم WIR"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-sm font-mono"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#6E6E73]">كود المراجعة</span>
                <select
                  value={editReview}
                  onChange={(e) => setEditReview(e.target.value as ReviewCode)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-sm font-mono"
                >
                  <option value="">بدون</option>
                  <option value="A">A</option>
                  <option value="B">B</option>
                  <option value="C">C</option>
                  <option value="D">D</option>
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#6E6E73]">التاريخ</span>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-sm font-mono"
                />
              </label>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <label className="col-span-2 block space-y-1">
                <span className="text-xs font-semibold text-[#6E6E73]">قراءة الفحص</span>
                <input
                  type="text"
                  value={editReading}
                  onChange={(e) => setEditReading(e.target.value)}
                  placeholder="القراءة"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-sm font-mono"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#6E6E73]">الوحدة</span>
                <select
                  value={editReadingUnit}
                  onChange={(e) => setEditReadingUnit(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-sm font-mono"
                >
                  <option value="">بدون</option>
                  <option value="MΩ">MΩ</option>
                  <option value="Ω">Ω</option>
                  <option value="V">V</option>
                  <option value="N·m">N·m</option>
                  <option value="A">A</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#6E6E73]">
                ملاحظات {editStatus === 'failed' && <span className="text-[#C81E1E]">* (إجبارية للراسب)</span>}
              </span>
              <textarea
                rows={3}
                required={editStatus === 'failed'}
                value={editNote}
                onChange={(e) => {
                  setEditNote(e.target.value);
                  if (noteError) setNoteError(null);
                }}
                placeholder="ملاحظات"
                className="w-full p-3 rounded-xl bg-[#F5F5F7] text-sm"
              />
              {noteError && (
                <span className="block text-xs font-semibold text-[#C81E1E]">{noteError}</span>
              )}
            </label>

            {activeEditor.test.history.length > 0 && (
              <div className="space-y-1.5 pt-2 border-t border-black/[0.06]">
                <div className="text-xs font-semibold text-[#6E6E73] flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  <span>سجل التغييرات ({activeEditor.test.history.length})</span>
                </div>
                <div className="max-h-28 overflow-y-auto space-y-1 text-[11px] text-[#6E6E73]">
                  {activeEditor.test.history.slice(0, 5).map((h) => (
                    <div key={h.id} className="flex justify-between gap-2">
                      <span className="truncate">{h.summary}</span>
                      <span className="font-mono shrink-0">{h.timestamp.slice(0, 10)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setActiveEditor(null)}
                className="min-h-[42px] px-4 rounded-xl bg-[#F5F5F7] text-xs font-semibold"
              >
                إلغاء
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 min-h-[42px] px-5 rounded-xl bg-[#0066CC] text-white text-xs font-bold"
              >
                <Check className="w-4 h-4" />
                <span>حفظ التعديل</span>
              </button>
            </div>
          </form>
        )}
      </ModalPortal>

      {/* Blocked Info Modal (via Portal) */}
      <ModalPortal open={Boolean(blockedInfoModal)} onClose={() => setBlockedInfoModal(null)}>
        {blockedInfoModal && (
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-[#B45309]">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-bold text-[#1D1D1F]">{blockedInfoModal.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setBlockedInfoModal(null)}
                className="min-h-[34px] min-w-[34px] rounded-full bg-black/[0.05] flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {blockedInfoModal.blockers.map((b, idx) => (
                <div
                  key={`${b.ruleId}_${idx}`}
                  className="p-3 rounded-xl bg-[#B45309]/[0.07] border border-[#B45309]/20 flex items-center justify-between gap-2"
                >
                  <div className="text-xs text-[#1D1D1F]">{b.reason}</div>
                  <button
                    type="button"
                    onClick={() => {
                      setBlockedInfoModal(null);
                      onJumpToTarget(b.sourceSystemId, b.sourceComponentId, b.sourceTestId);
                    }}
                    className="text-xs font-bold text-[#0066CC] shrink-0"
                  >
                    انتقال ←
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </ModalPortal>

      {/* Add Component Modal (via Portal) */}
      <ModalPortal open={showAddComp} onClose={() => setShowAddComp(false)}>
        <form
          onSubmit={handleCreateComponent}
          className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-[#1D1D1F]">إضافة عنصر جديد</h3>
            <button
              type="button"
              onClick={() => setShowAddComp(false)}
              className="min-h-[34px] min-w-[34px] rounded-full bg-black/[0.05] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-semibold text-[#6E6E73]">الكود *</span>
              <input
                type="text"
                required
                value={newCompCode}
                onChange={(e) => setNewCompCode(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-sm font-mono"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-[#6E6E73]">النوع</span>
              <select
                value={newCompTypeId}
                onChange={(e) => setNewCompTypeId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-sm"
              >
                {project.setup.types.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#6E6E73]">الاسم</span>
            <input
              type="text"
              value={newCompName}
              onChange={(e) => setNewCompName(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-sm"
            />
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-xs font-semibold text-[#6E6E73]">الموقع</span>
              <input
                type="text"
                value={newCompLocation}
                onChange={(e) => setNewCompLocation(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-sm"
              />
            </label>
            <label className="space-y-1">
              <span className="text-xs font-semibold text-[#6E6E73]">يتبع لـ (الأب)</span>
              <select
                value={newCompParentId}
                onChange={(e) => setNewCompParentId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-sm"
              >
                <option value="">بدون</option>
                {system.components.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {typeMap.get(newCompTypeId)?.isBulk && (
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-[#6E6E73]">الكمية المخططة</span>
              <input
                type="number"
                min={1}
                value={newCompPlannedQty}
                onChange={(e) => setNewCompPlannedQty(Math.max(1, Number(e.target.value)))}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-sm font-mono"
              />
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddComp(false)}
              className="min-h-[42px] px-4 rounded-xl bg-[#F5F5F7] text-xs font-semibold"
            >
              إلغاء
            </button>
            <button
              type="submit"
              className="min-h-[42px] px-5 rounded-xl bg-[#0066CC] text-white text-xs font-bold"
            >
              إضافة
            </button>
          </div>
        </form>
      </ModalPortal>
    </div>
  );
}
