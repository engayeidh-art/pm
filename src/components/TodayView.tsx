import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Download,
  Lock,
  Search,
} from 'lucide-react';
import { ComponentItem, ComponentTest, Project, SystemItem, TestStatus } from '../types';
import { ProjectEvaluation } from '../engine/dependencies';
import { ProjectScheduleEvaluation } from '../engine/schedule';
import { ControlRoomView } from './ControlRoomView';

interface TodayViewProps {
  project: Project;
  evaluation: ProjectEvaluation;
  schedule: ProjectScheduleEvaluation;
  onOpenSystem: (systemId: string) => void;
  onJumpToComponent: (systemId: string, componentId?: string, testId?: string) => void;
  onQuickUpdateStatus: (
    systemId: string,
    componentId: string,
    testId: string,
    newStatus: TestStatus
  ) => void;
  onGoToSchedule: () => void;
  onGoToImport: () => void;
  onGoToExport: () => void;
  onDownloadDailyReport: () => void;
  onOpenGlobalSearch: () => void;
}

interface FlatTestEntry {
  system: SystemItem;
  component: ComponentItem;
  test: ComponentTest;
}

const READY_PAGE_SIZE = 80;

export function TodayView({
  project,
  evaluation,
  schedule,
  onOpenSystem,
  onJumpToComponent,
  onQuickUpdateStatus,
  onGoToSchedule,
  onGoToImport,
  onGoToExport,
  onDownloadDailyReport,
  onOpenGlobalSearch,
}: TodayViewProps) {
  const [activeTab, setActiveTab] = useState<'today' | 'summary'>('today');
  const [codeQuery, setCodeQuery] = useState('');
  const [systemFilter, setSystemFilter] = useState<string>('all');
  const [testTypeFilter, setTestTypeFilter] = useState<string>('all');
  const [groupBy, setGroupBy] = useState<'panel' | 'location'>('panel');
  const [readyLimit, setReadyLimit] = useState(READY_PAGE_SIZE);

  const q = codeQuery.trim().toLowerCase();

  const matchesSearch = (sys: SystemItem, comp: ComponentItem, test: ComponentTest) => {
    if (!q) return true;
    return (
      comp.code.toLowerCase().includes(q) ||
      comp.name.toLowerCase().includes(q) ||
      sys.code.toLowerCase().includes(q) ||
      test.name.toLowerCase().includes(q) ||
      test.wirNumber.toLowerCase().includes(q) ||
      comp.location.toLowerCase().includes(q)
    );
  };

  // 1. In Progress
  const inProgressItems = useMemo(() => {
    const list: FlatTestEntry[] = [];
    for (const sys of project.systems) {
      for (const comp of sys.components) {
        for (const test of comp.tests) {
          if (test.status === 'in_progress' && matchesSearch(sys, comp, test)) {
            list.push({ system: sys, component: comp, test });
          }
        }
      }
    }
    return list;
  }, [project.systems, q]);

  // 2. Failed waiting re-inspection
  const failedItems = useMemo(
    () =>
      evaluation.failedOrRetest.filter(
        (item) =>
          !q ||
          item.componentCode.toLowerCase().includes(q) ||
          item.componentName.toLowerCase().includes(q) ||
          item.systemCode.toLowerCase().includes(q) ||
          item.test.name.toLowerCase().includes(q) ||
          item.test.wirNumber.toLowerCase().includes(q)
      ),
    [evaluation.failedOrRetest, q]
  );

  const attentionGroups = useMemo(() => {
    const realFailed = failedItems.filter(
      (i) => i.test.status === 'failed' || i.test.status === 'retest'
    );
    const codeC = failedItems.filter(
      (i) => i.test.status !== 'failed' && i.test.status !== 'retest'
    );
    const groups: { key: string; title: string; empty: string; items: typeof failedItems }[] = [];
    if (realFailed.length > 0) {
      groups.push({ key: 'failed', title: 'راسب', empty: 'لا توجد فحوص راسبة.', items: realFailed });
    }
    groups.push({
      key: 'codec',
      title: 'Code C / بانتظار إعادة تقديم',
      empty: 'لا توجد فحوص Code C.',
      items: codeC,
    });
    return groups;
  }, [failedItems]);

  // 3. Blocked items
  const blockedItems = useMemo(
    () =>
      evaluation.blockedItems.filter(
        (b) =>
          !q ||
          b.label.toLowerCase().includes(q) ||
          b.systemCode.toLowerCase().includes(q) ||
          (b.componentCode && b.componentCode.toLowerCase().includes(q))
      ),
    [evaluation.blockedItems, q]
  );

  // Distinct test names for ready filter
  const readyTestNames = useMemo(() => {
    const set = new Set<string>();
    for (const r of evaluation.readyToInvite) {
      set.add(r.test.name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [evaluation.readyToInvite]);

  // 4. Ready (unblocked) filtered & grouped by Panel or Location
  const filteredReady = useMemo(() => {
    const compLookup = new Map<string, ComponentItem>();
    for (const sys of project.systems) {
      for (const c of sys.components) compLookup.set(c.id, c);
    }

    return evaluation.readyToInvite
      .filter((item) => {
        if (systemFilter !== 'all' && item.systemId !== systemFilter) return false;
        if (testTypeFilter !== 'all' && item.test.name !== testTypeFilter) return false;
        if (!q) return true;
        const comp = compLookup.get(item.componentId);
        return (
          item.componentCode.toLowerCase().includes(q) ||
          item.componentName.toLowerCase().includes(q) ||
          item.systemCode.toLowerCase().includes(q) ||
          item.test.name.toLowerCase().includes(q) ||
          item.test.wirNumber.toLowerCase().includes(q) ||
          Boolean(comp?.location.toLowerCase().includes(q))
        );
      })
      .map((item) => {
        const comp = compLookup.get(item.componentId);
        const groupKey =
          groupBy === 'panel'
            ? comp?.parentCode || 'بدون لوحة أم'
            : comp?.location || 'بدون موقع';
        return { ...item, groupKey, location: comp?.location || '' };
      });
  }, [evaluation.readyToInvite, project.systems, systemFilter, testTypeFilter, groupBy, q]);

  const groupedReady = useMemo(() => {
    const sliced = filteredReady.slice(0, readyLimit);
    const groups = new Map<string, typeof sliced>();
    for (const item of sliced) {
      const list = groups.get(item.groupKey) ?? [];
      list.push(item);
      groups.set(item.groupKey, list);
    }
    return Array.from(groups.entries());
  }, [filteredReady, readyLimit]);

  return (
    <div className="space-y-6">
      {/* Top Segmented Tab: Today vs Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex p-1 rounded-2xl bg-black/[0.05]">
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className={`min-h-[42px] px-5 rounded-xl text-sm font-bold transition-all ${
              activeTab === 'today'
                ? 'bg-white text-[#1D1D1F] shadow-xs'
                : 'text-[#6E6E73]'
            }`}
          >
            اليوم
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('summary')}
            className={`min-h-[42px] px-5 rounded-xl text-sm font-bold transition-all ${
              activeTab === 'summary'
                ? 'bg-white text-[#1D1D1F] shadow-xs'
                : 'text-[#6E6E73]'
            }`}
          >
            ملخص
          </button>
        </div>

        <button
          type="button"
          onClick={onDownloadDailyReport}
          className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-full bg-white border border-black/[0.08] text-xs font-bold text-[#1D1D1F] hover:bg-black/[0.03]"
        >
          <Download className="w-4 h-4 text-[#0066CC]" />
          <span>التقرير اليومي (Excel)</span>
        </button>
      </div>

      {activeTab === 'summary' ? (
        <ControlRoomView
          project={project}
          evaluation={evaluation}
          schedule={schedule}
          onOpenSystem={onOpenSystem}
          onJumpToComponent={onJumpToComponent}
          onGoToSchedule={onGoToSchedule}
          onGoToAttention={() => setActiveTab('today')}
          onGoToImport={onGoToImport}
          onGoToExport={onGoToExport}
          onOpenGlobalSearch={onOpenGlobalSearch}
        />
      ) : (
        <div className="space-y-6">
          {/* Pinned Top Code Search */}
          <div className="sticky top-[56px] lg:top-3 z-20 bg-[#F5F5F7]/95 backdrop-blur-md py-2">
            <div className="relative">
              <Search className="w-4 h-4 text-[#0066CC] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={codeQuery}
                onChange={(e) => {
                  setCodeQuery(e.target.value);
                  setReadyLimit(READY_PAGE_SIZE);
                }}
                placeholder="بحث بالكود"
                className="w-full min-h-[46px] pr-10 pl-4 rounded-2xl bg-white border border-black/[0.09] shadow-xs text-sm"
              />
            </div>
          </div>

          {/* 1. In Progress */}
          <section className="space-y-2.5">
            <h2 className="text-sm font-bold text-[#0F766E] flex items-center justify-between">
              <span>قيد التنفيذ ({inProgressItems.length})</span>
            </h2>
            {inProgressItems.length === 0 ? (
              <div className="bg-white rounded-2xl border border-black/[0.06] p-4 text-xs text-[#6E6E73]">
                لا توجد فحوص قيد التنفيذ حالياً.
              </div>
            ) : (
              <div className="space-y-2">
                {inProgressItems.slice(0, 40).map(({ system, component, test }) => (
                  <div
                    key={test.id}
                    className="bg-white rounded-2xl border border-black/[0.07] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-mono font-bold text-[#1D1D1F]">
                        {system.code} / {component.code}
                        {test.wirNumber && (
                          <span className="mr-2 text-[#0055D4]">{test.wirNumber}</span>
                        )}
                      </div>
                      <div className="text-sm font-bold text-[#1D1D1F] truncate">
                        {test.name} —{' '}
                        <span className="font-normal text-[#6E6E73]">{component.name}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onQuickUpdateStatus(system.id, component.id, test.id, 'passed')
                        }
                        className="min-h-[42px] px-4 rounded-xl bg-[#15803D] text-white text-xs font-bold"
                      >
                        ✓ ناجح
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToComponent(system.id, component.id, test.id)
                        }
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F]"
                      >
                        فتح
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 2. Failed (real) and Code C / waiting resubmission */}
          {attentionGroups.map((grp) => (
          <section key={grp.key} className="space-y-2.5">
            <h2 className="text-sm font-bold text-[#C81E1E] flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4" />
              <span>{grp.title} ({grp.items.length})</span>
            </h2>
            {grp.items.length === 0 ? (
              <div className="bg-white rounded-2xl border border-black/[0.06] p-4 text-xs text-[#6E6E73]">
                {grp.empty}
              </div>
            ) : (
              <div className="space-y-2">
                {grp.items.slice(0, 40).map((item) => (
                  <div
                    key={item.test.id}
                    className="bg-white rounded-2xl border border-[#C81E1E]/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-xs font-mono font-bold text-[#1D1D1F]">
                        {item.systemCode} / {item.componentCode}
                        {item.test.wirNumber && (
                          <span className="mr-2 text-[#0055D4]">{item.test.wirNumber}</span>
                        )}
                      </div>
                      <div className="text-sm font-bold text-[#1D1D1F]">
                        {item.test.name} —{' '}
                        <span className="font-normal text-[#6E6E73]">{item.componentName}</span>
                      </div>
                      {item.test.note && (
                        <div className="text-xs text-[#C81E1E]">{item.test.note}</div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          onQuickUpdateStatus(item.systemId, item.componentId, item.test.id, 'passed')
                        }
                        className="min-h-[42px] px-4 rounded-xl bg-[#15803D] text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>ناجح</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onJumpToComponent(item.systemId, item.componentId, item.test.id)
                        }
                        className="min-h-[42px] px-3.5 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F]"
                      >
                        فتح
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
          ))}

          {/* 3. Blocked */}
          {blockedItems.length > 0 && (
            <section className="space-y-2.5">
              <h2 className="text-sm font-bold text-[#B45309] flex items-center gap-1.5">
                <Lock className="w-4 h-4" />
                <span>محجوب ({blockedItems.length})</span>
              </h2>
              <div className="space-y-2">
                {blockedItems.slice(0, 25).map((b, idx) => (
                  <div
                    key={`${b.systemId}_${b.componentId ?? ''}_${b.testId ?? ''}_${idx}`}
                    className="bg-white rounded-2xl border border-[#B45309]/20 p-4 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-mono font-bold text-[#B45309]">
                        {b.systemCode}
                      </div>
                      <div className="text-sm font-bold text-[#1D1D1F] truncate">{b.label}</div>
                      {b.blockers[0] && (
                        <div className="text-xs text-[#6E6E73] truncate">{b.blockers[0].reason}</div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => onJumpToComponent(b.systemId, b.componentId, b.testId)}
                      className="min-h-[40px] px-3.5 rounded-xl bg-[#F5F5F7] text-xs font-semibold shrink-0 inline-flex items-center gap-1"
                    >
                      <span>فتح</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 4. Ready (unblocked), grouped by Panel or Location */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#0055D4]">
                فحوص جاهزة غير محجوبة ({filteredReady.length})
              </h2>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={systemFilter}
                  onChange={(e) => {
                    setSystemFilter(e.target.value);
                    setReadyLimit(READY_PAGE_SIZE);
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold"
                >
                  <option value="all">كل الأنظمة</option>
                  {project.systems.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.code}
                    </option>
                  ))}
                </select>

                <select
                  value={testTypeFilter}
                  onChange={(e) => {
                    setTestTypeFilter(e.target.value);
                    setReadyLimit(READY_PAGE_SIZE);
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold"
                >
                  <option value="all">كل أنواع الفحص</option>
                  {readyTestNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>

                <select
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value as 'panel' | 'location')}
                  className="min-h-[38px] px-3 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold"
                >
                  <option value="panel">تجميع باللوحة</option>
                  <option value="location">تجميع بالموقع</option>
                </select>
              </div>
            </div>

            {groupedReady.length === 0 ? (
              <div className="bg-white rounded-2xl border border-black/[0.06] p-6 text-center text-xs text-[#6E6E73]">
                لا توجد فحوص جاهزة مطابقة.
              </div>
            ) : (
              <div className="space-y-4">
                {groupedReady.map(([groupName, items]) => (
                  <div key={groupName} className="space-y-2">
                    <div className="text-xs font-bold text-[#6E6E73] px-1">
                      {groupName} ({items.length})
                    </div>
                    {items.map((item) => (
                      <div
                        key={item.test.id}
                        className="bg-white rounded-2xl border border-black/[0.07] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6E73]">
                            <span className="font-mono font-bold text-[#1D1D1F]">
                              {item.systemCode} / {item.componentCode}
                            </span>
                            {item.location && <span>· {item.location}</span>}
                            {item.test.wirNumber && (
                              <span className="font-mono text-[#0055D4]">{item.test.wirNumber}</span>
                            )}
                          </div>
                          <div className="text-sm font-bold text-[#1D1D1F]">
                            {item.test.name} —{' '}
                            <span className="font-normal text-[#6E6E73]">{item.componentName}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              onQuickUpdateStatus(
                                item.systemId,
                                item.componentId,
                                item.test.id,
                                'in_progress'
                              )
                            }
                            className="min-h-[42px] px-3 rounded-xl bg-[#0F766E]/10 text-[#0F766E] text-xs font-bold"
                          >
                            ◐ قيد التنفيذ
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onQuickUpdateStatus(
                                item.systemId,
                                item.componentId,
                                item.test.id,
                                'passed'
                              )
                            }
                            className="min-h-[42px] px-3 rounded-xl bg-[#15803D] text-white text-xs font-bold"
                          >
                            ✓ ناجح
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onJumpToComponent(item.systemId, item.componentId, item.test.id)
                            }
                            className="min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F]"
                          >
                            فتح
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}

                {filteredReady.length > readyLimit && (
                  <button
                    type="button"
                    onClick={() => setReadyLimit((prev) => prev + READY_PAGE_SIZE)}
                    className="w-full min-h-[46px] rounded-2xl bg-white border border-black/[0.08] text-xs font-bold text-[#1D1D1F]"
                  >
                    تحميل المزيد ({filteredReady.length - readyLimit} متبقي)
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
