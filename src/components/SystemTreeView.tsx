import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  Cable,
  ChevronDown,
  ChevronLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  CircuitBoard,
  Cpu,
  History,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  Search,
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
  getStageColor,
  STATUS_LABEL_MAP,
} from '../defaults';
import { ProjectEvaluation, TestEvaluation } from '../engine/dependencies';
import { buildSystemHierarchy, CircuitHierarchyGroup, PanelHierarchyGroup } from '../engine/hierarchy';
import { SegmentedStageBar } from './SegmentedStageBar';

interface SystemTreeViewProps {
  project: Project;
  system: SystemItem;
  evaluation: ProjectEvaluation;
  highlightedComponentId?: string | null;
  onBackToSystems: () => void;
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
    }
  ) => void;
  onUpdateBulkQty: (
    systemId: string,
    componentId: string,
    qty: { planned: number; installed: number; tested: number }
  ) => void;
  onAddComponent: (systemId: string, component: ComponentItem) => void;
}

type TreeFilter = 'all' | 'ready' | 'attention' | 'blocked';

export function SystemTreeView({
  project,
  system,
  evaluation,
  highlightedComponentId,
  onBackToSystems,
  onJumpToTarget,
  onUpdateTest,
  onUpdateBulkQty,
  onAddComponent,
}: SystemTreeViewProps) {
  const [filter, setFilter] = useState<TreeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());

  // Test Detail Editor Modal state
  const [editingContext, setEditingContext] = useState<{
    component: ComponentItem;
    test: ComponentTest;
    evalInfo?: TestEvaluation;
  } | null>(null);
  const [editStatus, setEditStatus] = useState<TestStatus>('not_started');
  const [editWir, setEditWir] = useState('');
  const [editReview, setEditReview] = useState<ReviewCode>('');
  const [editDate, setEditDate] = useState('');
  const [editNote, setEditNote] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  // Add component modal
  const [showAddComp, setShowAddComp] = useState(false);
  const [newCompTypeId, setNewCompTypeId] = useState(project.setup.types[0]?.id ?? 'cable');
  const [newCompCode, setNewCompCode] = useState('');
  const [newCompName, setNewCompName] = useState('');
  const [newCompParentId, setNewCompParentId] = useState('');
  const [newCompLoopId, setNewCompLoopId] = useState('');
  const [newCompLocation, setNewCompLocation] = useState('');
  const [newCompPlannedQty, setNewCompPlannedQty] = useState(100);

  const sysEval = evaluation.systems[system.id];

  // Dynamic 4-level hierarchy: System → Panel → Circuit → (الكيبل + الأجهزة)
  const hierarchy = useMemo(
    () => buildSystemHierarchy(project, system),
    [project, system]
  );

  // Reset collapsed state intelligently for large systems (968+ items -> expand panels, keep circuits collapsed for speed)
  useEffect(() => {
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

  // Auto-expand ancestor panel & circuit when jumping to a component from Search or Gantt
  useEffect(() => {
    if (!highlightedComponentId) return;
    setFilter('all');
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

    window.setTimeout(() => {
      const el = document.getElementById(`comp_${highlightedComponentId}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 90);
  }, [highlightedComponentId, hierarchy.panels]);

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
    if (allCollapsed) {
      setCollapsedIds(new Set());
    } else {
      setCollapsedIds(new Set(hierarchy.allCollapsibleIds));
    }
  };

  const matchesComponentFilter = (comp: ComponentItem): boolean => {
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const hit =
        comp.code.toLowerCase().includes(q) ||
        comp.name.toLowerCase().includes(q) ||
        comp.location.toLowerCase().includes(q) ||
        (comp.loopId && comp.loopId.toLowerCase().includes(q)) ||
        comp.tests.some(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            t.wirNumber.toLowerCase().includes(q) ||
            t.note.toLowerCase().includes(q)
        );
      if (!hit) return false;
    }

    if (filter === 'all') return true;
    const compEval = evaluation.components[comp.id];
    if (filter === 'blocked') {
      return Boolean(compEval?.isBlocked || comp.tests.some((t) => evaluation.tests[t.id]?.isBlocked));
    }
    if (filter === 'attention') {
      return comp.tests.some(
        (t) =>
          t.status === 'failed' ||
          t.status === 'retest' ||
          t.reviewCode === 'C' ||
          t.reviewCode === 'D'
      );
    }
    if (filter === 'ready') {
      return comp.tests.some((t) => evaluation.tests[t.id]?.isReadyToInvite);
    }
    return true;
  };

  const filteredPanels = useMemo(() => {
    const isFiltering = filter !== 'all' || searchQuery.trim().length > 0;
    if (!isFiltering) return hierarchy.panels;

    const out: PanelHierarchyGroup[] = [];
    for (const pnl of hierarchy.panels) {
      const panelSelfMatch = pnl.panelComponent ? matchesComponentFilter(pnl.panelComponent) : false;
      const matchedCircuits: CircuitHierarchyGroup[] = [];

      for (const ckt of pnl.circuits) {
        const loopMatch = ckt.loopComponent ? matchesComponentFilter(ckt.loopComponent) : false;
        const cables = ckt.cables.filter(matchesComponentFilter);
        const devices = ckt.devices.filter(matchesComponentFilter);
        if (loopMatch || cables.length > 0 || devices.length > 0) {
          matchedCircuits.push({
            ...ckt,
            cables,
            devices,
          });
        }
      }

      if (panelSelfMatch || matchedCircuits.length > 0) {
        out.push({
          ...pnl,
          circuits: matchedCircuits,
        });
      }
    }
    return out;
  }, [hierarchy.panels, filter, searchQuery, evaluation]);

  const filteredBulk = useMemo(
    () => hierarchy.bulkItems.filter(matchesComponentFilter),
    [hierarchy.bulkItems, filter, searchQuery, evaluation]
  );

  const openTestEditor = (component: ComponentItem, test: ComponentTest) => {
    setEditingContext({
      component,
      test,
      evalInfo: evaluation.tests[test.id],
    });
    setEditStatus(test.status);
    setEditWir(test.wirNumber);
    setEditReview(test.reviewCode);
    setEditDate(test.testDate || new Date().toISOString().slice(0, 10));
    setEditNote(test.note);
    setShowHistory(false);
  };

  const handleSaveTestEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingContext) return;
    onUpdateTest(system.id, editingContext.component.id, editingContext.test.id, {
      status: editStatus,
      wirNumber: editWir.trim(),
      reviewCode: editReview,
      testDate: editDate,
      note: editNote.trim(),
    });
    setEditingContext(null);
  };

  const handleCreateComponent = (e: React.FormEvent) => {
    e.preventDefault();
    const code = newCompCode.trim();
    if (!code) return;
    const typeDef = project.setup.types.find((t) => t.id === newCompTypeId) ?? project.setup.types[0];
    const templates = project.setup.testTemplates[typeDef.id] ?? [];

    const comp: ComponentItem = {
      id: generateId('comp'),
      systemId: system.id,
      typeId: typeDef.id,
      code,
      name: newCompName.trim() || code,
      parentId: newCompParentId || null,
      parentCode: system.components.find((c) => c.id === newCompParentId)?.code,
      loopId: newCompLoopId.trim() || undefined,
      location: newCompLocation.trim(),
      qty: typeDef.isBulk
        ? {
            unit: typeDef.defaultUnit || project.setup.bulkConfig.defaultUnit || 'م',
            planned: newCompPlannedQty,
            installed: 0,
            tested: 0,
          }
        : undefined,
      tests: [...templates]
        .sort((a, b) => a.order - b.order)
        .map((tpl, idx) => ({
          id: generateId('tst'),
          templateId: tpl.id,
          name: tpl.name,
          order: tpl.order,
          required: tpl.required,
          status: 'not_started',
          wirNumber: '',
          reviewCode: '',
          testDate: '',
          color: tpl.color || getStageColor({ templateId: tpl.id, order: tpl.order }, templates, idx),
          note: '',
          history: [],
        })),
      dirty: true,
    };

    onAddComponent(system.id, comp);
    setNewCompCode('');
    setNewCompName('');
    setNewCompParentId('');
    setNewCompLoopId('');
    setNewCompLocation('');
    setShowAddComp(false);
  };

  const renderSingleRowItem = (
    comp: ComponentItem,
    iconNode: React.ReactNode,
    subtleLabel?: string
  ) => {
    const compEval = evaluation.components[comp.id];
    const isHighlighted = highlightedComponentId === comp.id;
    const templates = project.setup.testTemplates[comp.typeId] ?? [];
    const passedCount = comp.tests.filter((t) => t.status === 'passed').length;
    const activeWirs = Array.from(
      new Set(comp.tests.map((t) => t.wirNumber.trim()).filter(Boolean))
    );

    return (
      <div
        key={comp.id}
        id={`comp_${comp.id}`}
        className={`rounded-xl border transition-all px-3.5 py-3 space-y-2.5 ${
          isHighlighted
            ? 'bg-[#0066CC]/[0.05] border-[#0066CC] ring-2 ring-[#0066CC]/20'
            : 'bg-white border-black/[0.06] hover:border-black/[0.12]'
        }`}
      >
        {/* Top info row: Code, Name, WIR, Location, Progress */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <span className="shrink-0 text-[#6E6E73]">{iconNode}</span>
            <span className="text-xs sm:text-[13px] font-bold font-mono text-[#1D1D1F] shrink-0">
              {comp.code}
            </span>
            <span className="text-xs text-[#6E6E73] truncate">{comp.name}</span>
            {subtleLabel && (
              <span className="text-[10.5px] text-[#86868B] shrink-0">· {subtleLabel}</span>
            )}
            {compEval?.isBlocked && (
              <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#B45309] shrink-0">
                <Lock className="w-3 h-3" />
                <span>محجوب</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-3 text-[11px] text-[#6E6E73] shrink-0">
            {activeWirs.length > 0 && (
              <span className="font-mono font-medium text-[#0066CC]">
                {activeWirs[0]}
                {activeWirs.length > 1 ? ` +${activeWirs.length - 1}` : ''}
              </span>
            )}
            {comp.location && (
              <span className="hidden sm:inline truncate max-w-[160px]">{comp.location}</span>
            )}
            <span className="font-mono font-semibold tabular-nums text-[#1D1D1F]">
              {passedCount}/{comp.tests.length}
            </span>
          </div>
        </div>

        {/* Component blocker explanation (if any) */}
        {compEval && compEval.blockers.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#B45309]/[0.07] text-[11px] text-[#92400E]">
            <span className="flex items-center gap-1.5">
              <Lock className="w-3 h-3 shrink-0" />
              <span>{compEval.blockers[0].reason}</span>
            </span>
            {compEval.blockers[0].sourceSystemId && (
              <button
                type="button"
                onClick={() =>
                  onJumpToTarget(
                    compEval.blockers[0].sourceSystemId!,
                    compEval.blockers[0].sourceComponentId
                  )
                }
                className="font-bold text-[#0066CC] hover:underline"
              >
                اذهب للمسبب ←
              </button>
            )}
          </div>
        )}

        {/* Segmented Multi-Phase Bar (ZERO horizontal scroll) */}
        <SegmentedStageBar
          tests={comp.tests}
          templates={templates}
          testEvaluations={evaluation.tests}
          onSelectTest={(test) => openTestEditor(comp, test)}
        />

        {/* Optional Bulk Quantity Controls */}
        {comp.qty && (
          <div className="pt-2 border-t border-black/[0.05] grid grid-cols-3 gap-2">
            {(
              [
                { key: 'planned', label: 'المخطط' },
                { key: 'installed', label: 'المنفذ' },
                { key: 'tested', label: 'المختبر' },
              ] as const
            ).map((qField) => (
              <label key={qField.key} className="space-y-1">
                <span className="block text-[10px] font-medium text-[#6E6E73]">
                  {qField.label} ({comp.qty?.unit})
                </span>
                <input
                  type="number"
                  min={0}
                  value={comp.qty?.[qField.key] ?? 0}
                  onChange={(e) => {
                    const val = Math.max(0, Number(e.target.value) || 0);
                    onUpdateBulkQty(system.id, comp.id, {
                      planned: qField.key === 'planned' ? val : comp.qty!.planned,
                      installed: qField.key === 'installed' ? val : comp.qty!.installed,
                      tested: qField.key === 'tested' ? val : comp.qty!.tested,
                    });
                  }}
                  className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#F5F5F7] border border-black/[0.07] text-xs font-mono font-semibold tabular-nums"
                />
              </label>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      {/* System Breadcrumb & Editorial Header */}
      <section className="space-y-3">
        <button
          type="button"
          onClick={onBackToSystems}
          className="inline-flex items-center gap-1.5 min-h-[44px] px-3 -mr-3 rounded-xl text-xs font-semibold text-[#0066CC] hover:bg-[#0066CC]/[0.07]"
        >
          <ArrowRight className="w-4 h-4" />
          <span>العودة لكل الأنظمة</span>
        </button>

        <div className="ada-surface p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="text-xs font-mono font-semibold text-[#6E6E73]">
                {system.code} · {hierarchy.panels.length} لوحة · {system.components.length} بند
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-[#1D1D1F] tracking-tight mt-0.5">
                {system.name}
              </h1>
              <div className="text-[11px] text-[#86868B] mt-1">
                الهيكل: النظام ← اللوحة ← الدائرة ← (الكيبل + الأجهزة) · اضغط أي مرحلة لتحديث حالتها
              </div>
            </div>

            <div className="flex items-center gap-4 shrink-0">
              <div className="text-left">
                <div className="text-2xl sm:text-3xl font-bold tabular-nums text-[#1D1D1F]">
                  {sysEval?.overallPercent ?? 0}%
                </div>
                <div className="text-[11px] text-[#6E6E73] tabular-nums">
                  {sysEval?.passedRequiredTests ?? 0}/{sysEval?.totalRequiredTests ?? 0} مرحلة معتمدة
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAddComp(true)}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#0066CC] text-white text-xs font-semibold hover:bg-[#0055B3] whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة بند</span>
              </button>
            </div>
          </div>

          <div className="h-2 w-full rounded-full bg-black/[0.06] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                sysEval?.isBlocked
                  ? 'bg-[#B45309]'
                  : sysEval?.isComplete
                    ? 'bg-[#34C759]'
                    : 'bg-[#007AFF]'
              }`}
              style={{ width: `${sysEval?.overallPercent ?? 0}%` }}
            />
          </div>

          {/* System-level Blockers */}
          {sysEval && sysEval.blockers.length > 0 && (
            <div className="p-3.5 rounded-xl bg-[#B45309]/[0.08] border border-[#B45309]/25 space-y-2">
              {sysEval.blockers.map((b, i) => (
                <div
                  key={i}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#92400E]"
                >
                  <div className="flex items-center gap-2 font-medium">
                    <Lock className="w-4 h-4 shrink-0" />
                    <span>{b.reason}</span>
                  </div>
                  {b.sourceSystemId && (
                    <button
                      type="button"
                      onClick={() => onJumpToTarget(b.sourceSystemId!, b.sourceComponentId)}
                      className="min-h-[38px] px-3 rounded-lg bg-white border border-[#B45309]/25 text-[#92400E] font-semibold hover:bg-[#B45309]/10 whitespace-nowrap self-start sm:self-auto"
                    >
                      افتح المسبب ←
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Stage Visual Key (Calm Apple status legend) */}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-[11px] text-[#6E6E73]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-2.5 rounded-xs bg-[#007AFF]/20 border border-[#007AFF]/40 inline-block" />
              <span>مخطط</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                className="w-4 h-2.5 rounded-xs border border-[#007AFF]/60 inline-block"
                style={{ background: 'linear-gradient(to left, #007AFF 50%, #007AFF22 50%)' }}
              />
              <span>WIR مقدّم</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-2.5 rounded-xs bg-[#34C759] inline-block" />
              <span>معتمد ✓</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-4 h-2.5 rounded-xs bg-[#D70015] ring-2 ring-[#D70015]/30 inline-block" />
              <span>Code C / إعادة فحص</span>
            </span>
          </div>
        </div>
      </section>

      {/* Search, Filters & Collapse All / Expand All */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="ada-segmented flex items-center gap-0.5 overflow-x-auto">
            {(
              [
                { key: 'all', label: `الكل (${system.components.length})` },
                { key: 'ready', label: 'جاهز للدعوة' },
                { key: 'attention', label: 'راسب / Code C' },
                { key: 'blocked', label: 'محجوب' },
              ] as { key: TreeFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={`min-h-[38px] px-3.5 rounded-[11px] text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                  filter === tab.key
                    ? 'ada-segmented-active font-semibold'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={toggleCollapseAll}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),inset_0_0_0_1px_rgba(0,0,0,0.08)] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.03] whitespace-nowrap"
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
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#86868B] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="بحث"
            className="w-full min-h-[44px] pr-10 pl-3.5 rounded-xl bg-white border border-black/[0.08] text-xs text-[#1D1D1F] focus:outline-none focus:border-[#0066CC]"
          />
        </div>
      </section>

      {/* 4-Level Collapsible Tree: Panel → Circuit → (الكيبل + الأجهزة) */}
      <section className="space-y-4">
        {filteredPanels.length === 0 && filteredBulk.length === 0 ? (
          <div className="ada-surface p-10 text-center text-sm text-[#6E6E73]">
            لا توجد بنود مطابقة للبحث أو الفلتر الحالي.
          </div>
        ) : (
          filteredPanels.map((panel) => {
            const isPanelCollapsed = collapsedIds.has(panel.id);
            const panelPercent =
              panel.totalTests > 0 ? Math.round((panel.passedTests / panel.totalTests) * 100) : 0;

            return (
              <div
                key={panel.id}
                className="ada-surface overflow-hidden"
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

                  {/* Panel's own Segmented Stage Bar (if explicit panel component exists) */}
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
                        <span className="font-semibold text-[#1D1D1F]">
                          مراحل اللوحة ({panel.panelComponent.code})
                        </span>
                        {panel.panelComponent.location && (
                          <span>{panel.panelComponent.location}</span>
                        )}
                      </div>
                      <SegmentedStageBar
                        tests={panel.panelComponent.tests}
                        templates={project.setup.testTemplates[panel.panelComponent.typeId]}
                        testEvaluations={evaluation.tests}
                        onSelectTest={(test) => openTestEditor(panel.panelComponent!, test)}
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
                            {/* Circuit Collapsible Header */}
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
                                {/* Optional Circuit/Loop component tests */}
                                {circuit.loopComponent && (
                                  <div className="space-y-1.5">
                                    <div className="text-[11px] font-semibold text-[#6E6E73] px-0.5">
                                      اختبارات الدائرة ({circuit.loopComponent.code})
                                    </div>
                                    {renderSingleRowItem(
                                      circuit.loopComponent,
                                      <RefreshCw className="w-3.5 h-3.5 text-[#007AFF]" />
                                    )}
                                  </div>
                                )}

                                {/* Fixed Subsection 1: الكيبل */}
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between px-0.5">
                                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D1D1F]">
                                      <Cable className="w-3.5 h-3.5 text-[#007AFF]" />
                                      <span>الكيبل</span>
                                      <span className="text-[11px] font-normal text-[#86868B] tabular-nums">
                                        ({circuit.cables.length})
                                      </span>
                                    </div>
                                  </div>
                                  {circuit.cables.length === 0 ? (
                                    <div className="px-3.5 py-2.5 rounded-xl bg-white/70 border border-dashed border-black/[0.08] text-[11px] text-[#86868B]">
                                      لا توجد كيبلات مسجلة في هذه الدائرة
                                    </div>
                                  ) : (
                                    <div className="space-y-2">
                                      {circuit.cables.map((cbl) =>
                                        renderSingleRowItem(
                                          cbl,
                                          <Cable className="w-3.5 h-3.5 text-[#007AFF]" />
                                        )
                                      )}
                                    </div>
                                  )}
                                </div>

                                {/* Fixed Subsection 2: الأجهزة */}
                                <div className="space-y-2">
                                  <div className="flex items-center justify-between px-0.5">
                                    <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D1D1F]">
                                      <Cpu className="w-3.5 h-3.5 text-[#34C759]" />
                                      <span>الأجهزة</span>
                                      <span className="text-[11px] font-normal text-[#86868B] tabular-nums">
                                        ({circuit.devices.length})
                                      </span>
                                    </div>
                                  </div>
                                  {circuit.devices.length === 0 ? (
                                    <div className="px-3.5 py-2.5 rounded-xl bg-white/70 border border-dashed border-black/[0.08] text-[11px] text-[#86868B]">
                                      لا توجد أجهزة مسجلة في هذه الدائرة
                                    </div>
                                  ) : (
                                    <div className="space-y-2">
                                      {circuit.devices.map((dev) =>
                                        renderSingleRowItem(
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

        {/* Bulk / Quantity Items (preserved cleanly with zero data loss) */}
        {filteredBulk.length > 0 && (
          <div className="ada-surface p-4 sm:p-5 space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold text-[#1D1D1F]">
              <Box className="w-4 h-4 text-[#00C7BE]" />
              <span>الكميات (Bulk)</span>
              <span className="text-[11px] font-normal text-[#86868B] tabular-nums">
                ({filteredBulk.length})
              </span>
            </div>
            <div className="space-y-2">
              {filteredBulk.map((blk) =>
                renderSingleRowItem(blk, <Box className="w-3.5 h-3.5 text-[#00C7BE]" />)
              )}
            </div>
          </div>
        )}
      </section>

      {/* Stage Test Detail & Status Editor Modal */}
      {editingContext && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-5 sm:p-6 max-h-[90vh] overflow-y-auto space-y-5">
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
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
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

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1D1D1F]">تاريخ الاختبار</label>
                <input
                  type="date"
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                />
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

      {/* Add Component Modal */}
      {showAddComp && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#1D1D1F]">إضافة بند جديد في {system.code}</h2>
              <button
                type="button"
                onClick={() => setShowAddComp(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.05]"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateComponent} className="space-y-3">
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
                  <label className="block text-xs font-semibold text-[#1D1D1F]">الكود</label>
                  <input
                    type="text"
                    required
                    value={newCompCode}
                    onChange={(e) => setNewCompCode(e.target.value)}
                    placeholder="الكود"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#1D1D1F]">الاسم</label>
                <input
                  type="text"
                  value={newCompName}
                  onChange={(e) => setNewCompName(e.target.value)}
                  placeholder="الاسم"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">اللوحة المغذية</label>
                  <select
                    value={newCompParentId}
                    onChange={(e) => setNewCompParentId(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                  >
                    <option value="">بدون أب (مستوى أعلى)</option>
                    {system.components.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">الدائرة / اللوب</label>
                  <input
                    type="text"
                    value={newCompLoopId}
                    onChange={(e) => setNewCompLoopId(e.target.value)}
                    placeholder="الدائرة"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-semibold text-[#1D1D1F]">الموقع</label>
                <input
                  type="text"
                  value={newCompLocation}
                  onChange={(e) => setNewCompLocation(e.target.value)}
                  placeholder="الموقع"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                />
              </div>

              {project.setup.types.find((t) => t.id === newCompTypeId)?.isBulk && (
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">الكمية المخططة</label>
                  <input
                    type="number"
                    min={1}
                    value={newCompPlannedQty}
                    onChange={(e) => setNewCompPlannedQty(Number(e.target.value) || 0)}
                    placeholder="الكمية المخططة"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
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
                  إضافة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
