import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  Clock,
  Lock,
  Plus,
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
  onAddComponent: (systemId: string, comp: ComponentItem) => void;
}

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
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());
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

  // Build parent -> children tree structure
  const { rootComponents, childrenMap } = useMemo(() => {
    const idSet = new Set(system.components.map((c) => c.id));
    const map = new Map<string, ComponentItem[]>();
    const roots: ComponentItem[] = [];

    for (const comp of system.components) {
      if (comp.parentId && idSet.has(comp.parentId)) {
        const list = map.get(comp.parentId) ?? [];
        list.push(comp);
        map.set(comp.parentId, list);
      } else {
        roots.push(comp);
      }
    }
    return { rootComponents: roots, childrenMap: map };
  }, [system.components]);

  const openEditor = (component: ComponentItem, test: ComponentTest) => {
    setActiveEditor({ component, test });
    setEditStatus(test.status);
    setEditWir(test.wirNumber);
    setEditReview(test.reviewCode);
    setEditDate(test.testDate || new Date().toISOString().slice(0, 10));
    setEditNote(test.note);
  };

  const handleTestTap = (component: ComponentItem, test: ComponentTest) => {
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

  const handleQuickAdvance = (
    e: React.MouseEvent,
    component: ComponentItem,
    test: ComponentTest
  ) => {
    e.stopPropagation();
    const tEval = evaluation.tests[test.id];
    if (tEval?.isBlocked && test.status !== 'passed') {
      setBlockedInfoModal({
        title: `${component.code} — ${test.name}`,
        blockers: tEval.blockers,
      });
      return;
    }
    const nextStatus = STATUS_NEXT_QUICK_CYCLE[test.status];
    onUpdateTest(system.id, component.id, test.id, {
      status: nextStatus,
      wirNumber: test.wirNumber,
      reviewCode: test.reviewCode,
      testDate: test.testDate || (nextStatus === 'passed' ? new Date().toISOString().slice(0, 10) : ''),
      note: test.note,
    });
  };

  const handleSaveEditor = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeEditor) return;
    onUpdateTest(system.id, activeEditor.component.id, activeEditor.test.id, {
      status: editStatus,
      wirNumber: editWir.trim(),
      reviewCode: editReview,
      testDate: editDate,
      note: editNote.trim(),
    });
    setActiveEditor(null);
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

  const renderNode = (comp: ComponentItem, depth = 0) => {
    const children = childrenMap.get(comp.id) ?? [];
    const hasChildren = children.length > 0;
    const isCollapsed = collapsedIds.has(comp.id);
    const typeDef = typeMap.get(comp.typeId);
    const compEval = evaluation.components[comp.id];
    const sortedTests = [...comp.tests].sort((a, b) => a.order - b.order);
    const isHighlighted = highlightedComponentId === comp.id;

    return (
      <div key={comp.id} className={depth > 0 ? 'pr-4 sm:pr-7 mt-2.5' : 'mt-3 first:mt-0'}>
        <div
          className={`bg-white rounded-2xl border transition-all p-4 sm:p-5 space-y-3.5 ${
            isHighlighted
              ? 'border-[#0055D4] ring-2 ring-[#0055D4]/15'
              : 'border-black/[0.07]'
          }`}
        >
          {/* Top Component Header Row */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleCollapse(comp.id)}
                  aria-label={isCollapsed ? 'توسيع الأبناء' : 'طي الأبناء'}
                  className="min-h-[44px] min-w-[36px] -mr-1 inline-flex items-center justify-center rounded-xl text-[#6E6E73] hover:bg-black/[0.04] shrink-0"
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
                      <span>{comp.location}</span>
                    </>
                  )}
                  {comp.loopId && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{comp.loopId}</span>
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
                  className="min-h-[40px] px-2.5 rounded-xl bg-[#B45309]/[0.09] text-[#B45309] text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>محجوب</span>
                </button>
              )}
              <span className="text-xs font-bold tabular-nums text-[#1D1D1F]">
                {compEval?.testPercent ?? 0}%
              </span>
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
                    className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-black/[0.08] text-sm font-mono tabular-nums"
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
                    className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-black/[0.08] text-sm font-mono tabular-nums"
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
                    className="w-full min-h-[44px] px-3 rounded-xl bg-white border border-black/[0.08] text-sm font-mono tabular-nums"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Ordered Test Pipeline */}
          {sortedTests.length > 0 && (
            <div className="flex flex-wrap items-stretch gap-2">
              {sortedTests.map((test) => {
                const tEval = evaluation.tests[test.id];
                const blocked = Boolean(tEval?.isBlocked && test.status !== 'passed');
                const visual = getStatusVisual(test.status);

                return (
                  <div
                    key={test.id}
                    className={`flex items-stretch rounded-xl border overflow-hidden transition-all ${
                      blocked
                        ? 'bg-[#B45309]/[0.04] border-[#B45309]/25'
                        : `${visual.bg} ${visual.border}`
                    }`}
                  >
                    {/* Main click opens WIR/Details drawer (or blocker explanation if blocked) */}
                    <button
                      type="button"
                      onClick={() => handleTestTap(comp, test)}
                      className="min-h-[46px] px-3.5 py-2 text-right flex flex-col justify-center hover:bg-black/[0.03] transition-colors"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[#1D1D1F]">
                        {blocked ? (
                          <Lock className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                        ) : (
                          <span className={`${visual.text} font-bold`}>{visual.symbol}</span>
                        )}
                        <span>{test.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] mt-0.5">
                        <span className={blocked ? 'text-[#B45309] font-medium' : `${visual.text} font-medium`}>
                          {blocked ? 'محجوب — اضغط للسبب' : STATUS_LABEL_MAP[test.status]}
                        </span>
                        {test.wirNumber && (
                          <>
                            <span className="text-[#86868B]">·</span>
                            <span className="font-mono text-[#6E6E73]">{test.wirNumber}</span>
                          </>
                        )}
                        {test.reviewCode && (
                          <>
                            <span className="text-[#86868B]">·</span>
                            <span
                              className={`font-mono font-bold ${
                                test.reviewCode === 'C' || test.reviewCode === 'D'
                                  ? 'text-[#C81E1E]'
                                  : 'text-[#15803D]'
                              }`}
                            >
                              Code {test.reviewCode}
                            </span>
                          </>
                        )}
                      </div>
                    </button>

                    {/* 1-Tap Quick Status Advance Button */}
                    {!blocked && test.status !== 'passed' && (
                      <button
                        type="button"
                        onClick={(e) => handleQuickAdvance(e, comp, test)}
                        title={`تغيير سريع إلى: ${STATUS_LABEL_MAP[STATUS_NEXT_QUICK_CYCLE[test.status]]}`}
                        className="min-w-[44px] px-2.5 border-r border-black/[0.08] text-[11px] font-semibold text-[#0055D4] hover:bg-[#0055D4]/10 transition-colors flex items-center justify-center whitespace-nowrap"
                      >
                        {STATUS_LABEL_MAP[STATUS_NEXT_QUICK_CYCLE[test.status]]}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Soft Warnings (Non-blocking dependencies) */}
          {compEval && compEval.warnings.length > 0 && (
            <div className="text-xs text-[#B45309] flex items-center gap-1.5 pt-1">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span>تنبيه: {compEval.warnings[0].reason}</span>
            </div>
          )}
        </div>

        {/* Render Children Recursively */}
        {hasChildren && !isCollapsed && (
          <div className="relative">
            {children.map((child) => renderNode(child, depth + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Breadcrumb & System Summary */}
      <section className="bg-white rounded-2xl border border-black/[0.07] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToSystems}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-3 -mr-3 rounded-xl text-sm font-semibold text-[#0055D4] hover:bg-[#0055D4]/[0.07]"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة إلى الأنظمة</span>
          </button>

          <button
            type="button"
            onClick={() => setShowAddComp(true)}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.08]"
          >
            <Plus className="w-4 h-4" />
            <span>إضافة عنصر</span>
          </button>
        </div>

        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-mono text-[#6E6E73]">
              {system.code} · <span className="font-sans">{system.components.length} عنصر</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-[#1D1D1F] mt-1">{system.name}</h1>
            <p className="text-xs text-[#6E6E73] mt-1.5">
              اضغط على أي اختبار لتعديل رقم WIR والكود والملاحظة، أو اضغط الزر الجانبي للانتقال السريع للحالة التالية.
            </p>
          </div>
          {sysEval && (
            <ProgressRing
              percent={sysEval.overallPercent}
              size={56}
              strokeWidth={4.5}
              blocked={sysEval.isBlocked}
            />
          )}
        </div>

        {/* System-level Blocking Banner with Direct Jump */}
        {sysEval?.isBlocked && (
          <div className="p-4 rounded-xl bg-[#B45309]/[0.07] border border-[#B45309]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-[#92400E]">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-[#B45309]" />
              <div>
                <div className="font-bold">هذا النظام محجوب حالياً بسبب ارتباط</div>
                <div className="mt-0.5">{sysEval.blockers[0]?.reason}</div>
              </div>
            </div>
            {sysEval.blockers[0] && (
              <button
                type="button"
                onClick={() =>
                  onJumpToTarget(
                    sysEval.blockers[0].sourceSystemId,
                    sysEval.blockers[0].sourceComponentId
                  )
                }
                className="min-h-[44px] px-4 rounded-xl bg-white border border-[#B45309]/30 text-xs font-semibold text-[#92400E] hover:bg-[#B45309]/[0.06] whitespace-nowrap shrink-0"
              >
                الانتقال إلى النظام الحاجب
              </button>
            )}
          </div>
        )}
      </section>

      {/* Tree Hierarchy */}
      <section>
        {rootComponents.length === 0 ? (
          <div className="bg-white rounded-2xl border border-black/[0.07] p-8 text-center text-sm text-[#6E6E73]">
            لا توجد عناصر في هذا النظام بعد.
          </div>
        ) : (
          rootComponents.map((root) => renderNode(root, 0))
        )}
      </section>

      {/* Blocked Reason Sheet / Modal */}
      {blockedInfoModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[#B45309]">
                <Lock className="w-5 h-5" />
                <h2 className="text-base font-bold text-[#1D1D1F]">لماذا هذا الاختبار محجوب؟</h2>
              </div>
              <button
                type="button"
                onClick={() => setBlockedInfoModal(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.05]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs font-semibold text-[#6E6E73]">{blockedInfoModal.title}</div>

            <div className="divide-y divide-black/[0.06] border border-black/[0.07] rounded-xl overflow-hidden">
              {blockedInfoModal.blockers.map((b, i) => (
                <div key={i} className="p-3.5 bg-[#F5F5F7]/60 space-y-2">
                  <div className="text-xs font-bold text-[#1D1D1F]">{b.sourceLabel}</div>
                  <div className="text-xs text-[#6E6E73]">{b.reason}</div>
                  <button
                    type="button"
                    onClick={() => {
                      setBlockedInfoModal(null);
                      onJumpToTarget(b.sourceSystemId, b.sourceComponentId);
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl bg-white border border-black/[0.1] text-xs font-semibold text-[#0055D4] hover:bg-[#0055D4]/[0.05]"
                  >
                    الانتقال المباشر للعنصر الحاجب
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Test WIR / Review Code / History Editor Sheet */}
      {activeEditor && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-5 sm:p-6 space-y-5 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-[#6E6E73]">
                  {activeEditor.component.code} · {activeEditor.component.name}
                </div>
                <h2 className="text-lg font-bold text-[#1D1D1F] mt-0.5">
                  {activeEditor.test.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveEditor(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.05]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditor} className="space-y-4">
              {/* Status Selector Grid */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-[#1D1D1F]">حالة الاختبار</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {DEFAULT_STATUSES.map((st) => {
                    const vis = getStatusVisual(st.key);
                    const selected = editStatus === st.key;
                    return (
                      <button
                        key={st.key}
                        type="button"
                        onClick={() => setEditStatus(st.key)}
                        className={`min-h-[44px] px-3 rounded-xl text-xs font-semibold border transition-all ${
                          selected
                            ? 'bg-[#1D1D1F] text-white border-[#1D1D1F]'
                            : `${vis.bg} ${vis.border} ${vis.text}`
                        }`}
                      >
                        {st.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">رقم WIR</label>
                  <input
                    type="text"
                    value={editWir}
                    onChange={(e) => setEditWir(e.target.value)}
                    placeholder="WIR-EL-210"
                    dir="ltr"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono text-left"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">كود المراجعة</label>
                  <select
                    value={editReview}
                    onChange={(e) => setEditReview(e.target.value as ReviewCode)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-semibold"
                  >
                    <option value="">— بدون —</option>
                    <option value="A">Code A (معتمد)</option>
                    <option value="B">Code B (معتمد بملاحظات)</option>
                    <option value="C">Code C (إعادة تقديم)</option>
                    <option value="D">Code D (مرفوض)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">تاريخ الاختبار</label>
                  <input
                    type="date"
                    value={editDate}
                    onChange={(e) => setEditDate(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1D1D1F]">
                  ملاحظات المهندس / الاستشاري
                </label>
                <textarea
                  rows={2}
                  value={editNote}
                  onChange={(e) => setEditNote(e.target.value)}
                  placeholder="قراءة الجهاز، ملاحظات الاستشاري، أو سبب إعادة الفحص..."
                  className="w-full p-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setActiveEditor(null)}
                  className="min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-sm font-semibold text-[#1D1D1F]"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-6 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD]"
                >
                  حفظ التحديث
                </button>
              </div>
            </form>

            {/* Change History Log */}
            <div className="pt-4 border-t border-black/[0.06] space-y-2.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D1D1F]">
                <Clock className="w-3.5 h-3.5 text-[#6E6E73]" />
                <span>سجل التغييرات ({activeEditor.test.history.length})</span>
              </div>
              {activeEditor.test.history.length === 0 ? (
                <p className="text-xs text-[#86868B]">لم تُسجل تعديلات سابقة على هذا الاختبار.</p>
              ) : (
                <div className="max-h-40 overflow-y-auto divide-y divide-black/[0.05]">
                  {activeEditor.test.history.map((entry) => (
                    <div key={entry.id} className="py-2 text-xs space-y-0.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#1D1D1F]">{entry.summary}</span>
                        <span className="text-[11px] font-mono tabular-nums text-[#86868B]">
                          {new Date(entry.timestamp).toLocaleDateString('ar-SA')} ·{' '}
                          {new Date(entry.timestamp).toLocaleTimeString('ar-SA', {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      </div>
                      {(entry.wirNumber || entry.reviewCode || entry.note) && (
                        <div className="text-[11px] text-[#6E6E73]">
                          {[
                            entry.wirNumber ? `WIR: ${entry.wirNumber}` : '',
                            entry.reviewCode ? `Code ${entry.reviewCode}` : '',
                            entry.note || '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Add Component Modal */}
      {showAddComp && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#1D1D1F]">إضافة عنصر جديد للنظام {system.code}</h2>
              <button
                type="button"
                onClick={() => setShowAddComp(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.05]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateComponent} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={newCompCode}
                  onChange={(e) => setNewCompCode(e.target.value)}
                  placeholder="الكود (مثال: CBL-LCP-04)"
                  dir="ltr"
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono text-left"
                />
                <select
                  value={newCompTypeId}
                  onChange={(e) => setNewCompTypeId(e.target.value)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                >
                  {project.setup.types.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
              <input
                type="text"
                value={newCompName}
                onChange={(e) => setNewCompName(e.target.value)}
                placeholder="الاسم / الوصف"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <select
                  value={newCompParentId}
                  onChange={(e) => setNewCompParentId(e.target.value)}
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                >
                  <option value="">بدون أب (مستوى أعلى)</option>
                  {system.components.map((c) => (
                    <option key={c.id} value={c.id}>
                      تابع لـ: {c.code} — {c.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={newCompLocation}
                  onChange={(e) => setNewCompLocation(e.target.value)}
                  placeholder="الموقع / الغرفة"
                  className="min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                />
              </div>
              {typeMap.get(newCompTypeId)?.isBulk && (
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#1D1D1F]">الكمية المخططة</label>
                  <input
                    type="number"
                    min={1}
                    value={newCompPlannedQty}
                    onChange={(e) => setNewCompPlannedQty(Number(e.target.value))}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                  />
                </div>
              )}
              <button
                type="submit"
                className="w-full min-h-[44px] rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD]"
              >
                إضافة العنصر
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
