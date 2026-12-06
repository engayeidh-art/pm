import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronDown,
  ChevronLeft,
  Lock,
  Trash2,
  X,
} from 'lucide-react';
import { Project } from '../types';
import {
  addDays,
  diffDays,
  ProjectScheduleEvaluation,
  ScheduleBarItem,
} from '../engine/schedule';
import { ModalPortal } from './ModalPortal';

type ScheduleFilter = 'all' | 'critical' | 'overdue' | 'lookahead' | 'unscheduled' | 'blocked';
type ZoomLevel = 'day' | 'week' | 'overview';

interface ScheduleViewProps {
  project: Project;
  schedule: ProjectScheduleEvaluation;
  onUpdateScheduleDates: (
    kind: 'system' | 'component',
    systemId: string,
    componentId: string | undefined,
    plannedStart: string,
    plannedFinish: string
  ) => void;
  onBulkUpdateScheduleDates: (
    updates: {
      kind: 'system' | 'component';
      systemId: string;
      componentId?: string;
      plannedStart: string;
      plannedFinish: string;
    }[]
  ) => void;
  onClearScheduleDates: (systemId?: string) => void;
  onJumpToComponent: (systemId: string, componentId?: string) => void;
  highlightedSystemId?: string | null;
  highlightedComponentId?: string | null;
}

const ZOOM_DAY_WIDTH: Record<ZoomLevel, number> = {
  day: 36,
  week: 20,
  overview: 10,
};

const ROW_WINDOW_SIZE = 150;

export function ScheduleView({
  project,
  schedule,
  onUpdateScheduleDates,
  onBulkUpdateScheduleDates,
  onClearScheduleDates,
  onJumpToComponent,
  highlightedSystemId,
  highlightedComponentId,
}: ScheduleViewProps) {
  const [filter, setFilter] = useState<ScheduleFilter>('all');
  const [zoom, setZoom] = useState<ZoomLevel>('week');
  // Default: systems collapsed so initial render is instant even at 1,000+ items
  const [expandedSystems, setExpandedSystems] = useState<Set<string>>(new Set());
  const [visibleLimit, setVisibleLimit] = useState(ROW_WINDOW_SIZE);

  // Clear dates modal
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearTargetSysId, setClearTargetSysId] = useState<string>('__all__');

  // Bulk date editing
  const [selectedRowIds, setSelectedRowIds] = useState<Set<string>>(new Set());
  const [bulkMode, setBulkMode] = useState<'range' | 'spread' | 'shift'>('range');
  const [bulkStart, setBulkStart] = useState<string>(schedule.todayIso);
  const [bulkFinish, setBulkFinish] = useState<string>(addDays(schedule.todayIso, 5));
  const [spreadPerDay, setSpreadPerDay] = useState<number>(10);
  const [shiftDays, setShiftDays] = useState<number>(7);

  useEffect(() => {
    if (!highlightedComponentId && !highlightedSystemId) return;
    setFilter('all');
    if (highlightedSystemId) {
      setExpandedSystems((prev) => {
        const next = new Set(prev);
        next.add(highlightedSystemId);
        return next;
      });
    }
    const targetDomId = highlightedComponentId
      ? `gantt_comp_${highlightedComponentId}`
      : `gantt_sys_${highlightedSystemId}`;
    window.setTimeout(() => {
      const el = document.getElementById(targetDomId);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 90);
  }, [highlightedSystemId, highlightedComponentId]);

  const dayWidth = ZOOM_DAY_WIDTH[zoom];
  const totalTrackWidth = Math.max(400, schedule.totalTimelineDays * dayWidth);
  const todayOffsetPx = Math.max(
    0,
    diffDays(schedule.timelineStart, schedule.todayIso) * dayWidth
  );

  // Build week/month header ticks without per-day cell DOM nodes
  const headerTicks = useMemo(() => {
    const ticks: { label: string; leftPx: number }[] = [];
    const step = zoom === 'day' ? 2 : zoom === 'week' ? 7 : 14;
    for (let d = 0; d <= schedule.totalTimelineDays; d += step) {
      const iso = addDays(schedule.timelineStart, d);
      ticks.push({
        label: iso.slice(5),
        leftPx: d * dayWidth,
      });
    }
    return ticks;
  }, [schedule.timelineStart, schedule.totalTimelineDays, zoom, dayWidth]);

  const visibleRows = useMemo(() => {
    return schedule.rows.filter((row) => {
      if (row.kind === 'component' && !expandedSystems.has(row.systemId)) {
        // When filtering specifically, still show matching components
        if (filter === 'all') return false;
      }
      if (filter === 'critical') return row.isCriticalPath;
      if (filter === 'overdue') return row.isOverdue;
      if (filter === 'lookahead') return row.inLookahead14d;
      if (filter === 'unscheduled') return row.isUnscheduled;
      if (filter === 'blocked') return row.isBlocked;
      return true;
    });
  }, [schedule.rows, expandedSystems, filter]);

  const toggleSystemExpand = (sysId: string) => {
    setExpandedSystems((prev) => {
      const next = new Set(prev);
      if (next.has(sysId)) next.delete(sysId);
      else next.add(sysId);
      return next;
    });
  };

  const handleInlineDateChange = (
    row: ScheduleBarItem,
    field: 'start' | 'finish',
    value: string
  ) => {
    const start = field === 'start' ? value : row.plannedStart || value;
    const finish = field === 'finish' ? value : row.plannedFinish || addDays(value, 2);
    if (!start || !finish) return;
    const safeFinish = diffDays(start, finish) >= 0 ? finish : start;
    onUpdateScheduleDates(row.kind, row.systemId, row.componentId, start, safeFinish);
  };

  const handleQuickShift = (row: ScheduleBarItem, days: number) => {
    const baseStart = row.plannedStart || schedule.todayIso;
    const baseFinish = row.plannedFinish || addDays(baseStart, 2);
    onUpdateScheduleDates(
      row.kind,
      row.systemId,
      row.componentId,
      addDays(baseStart, days),
      addDays(baseFinish, days)
    );
  };

  const paginatedRows = visibleRows.slice(0, visibleLimit);

  const toggleSelectRow = (rowId: string) => {
    setSelectedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(rowId)) next.delete(rowId);
      else next.add(rowId);
      return next;
    });
  };

  const toggleSelectAllVisible = () => {
    const visibleIds = paginatedRows.map((r) => r.id);
    const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selectedRowIds.has(id));
    setSelectedRowIds(allSelected ? new Set() : new Set(visibleIds));
  };

  const handleApplyBulkDates = () => {
    const selected = visibleRows.filter((r) => selectedRowIds.has(r.id));
    if (selected.length === 0) return;

    const updates: {
      kind: 'system' | 'component';
      systemId: string;
      componentId?: string;
      plannedStart: string;
      plannedFinish: string;
    }[] = [];

    if (bulkMode === 'range') {
      const safeFinish = diffDays(bulkStart, bulkFinish) >= 0 ? bulkFinish : bulkStart;
      for (const r of selected) {
        updates.push({
          kind: r.kind,
          systemId: r.systemId,
          componentId: r.componentId,
          plannedStart: bulkStart,
          plannedFinish: safeFinish,
        });
      }
    } else if (bulkMode === 'spread') {
      const perDay = Math.max(1, spreadPerDay);
      selected.forEach((r, idx) => {
        const dayOffset = Math.floor(idx / perDay);
        const d = addDays(bulkStart, dayOffset);
        updates.push({
          kind: r.kind,
          systemId: r.systemId,
          componentId: r.componentId,
          plannedStart: d,
          plannedFinish: d,
        });
      });
    } else if (bulkMode === 'shift') {
      for (const r of selected) {
        const baseS = r.plannedStart || schedule.todayIso;
        const baseF = r.plannedFinish || baseS;
        updates.push({
          kind: r.kind,
          systemId: r.systemId,
          componentId: r.componentId,
          plannedStart: addDays(baseS, shiftDays),
          plannedFinish: addDays(baseF, shiftDays),
        });
      }
    }

    onBulkUpdateScheduleDates(updates);
    setSelectedRowIds(new Set());
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-[#6E6E73]">المتابعة الشخصية للجدول</div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1D1D1F]">
            الجدول الزمني وتعديل التواريخ
          </h1>
          <p className="text-xs sm:text-sm text-[#6E6E73] mt-1">
            عدّل تواريخ البداية والنهاية مباشرة من الجدول. العناصر بدون تاريخ تظهر كـ «غير مجدول» دون تواريخ وهمية.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setClearModalOpen(true)}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-full bg-white border border-black/[0.08] text-xs font-semibold text-[#C81E1E] hover:bg-[#C81E1E]/[0.05]"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>مسح التواريخ</span>
          </button>
          <div className="inline-flex p-1 rounded-full bg-black/[0.05]">
            {(
              [
                { key: 'day', label: 'يومي' },
                { key: 'week', label: 'أسبوعي' },
                { key: 'overview', label: 'شامل' },
              ] as { key: ZoomLevel; label: string }[]
            ).map((z) => (
              <button
                key={z.key}
                type="button"
                onClick={() => setZoom(z.key)}
                className={`min-h-[34px] px-3 rounded-full text-xs font-semibold transition-all ${
                  zoom === z.key ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Summary Strip */}
      <section className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-black/[0.07] p-4">
          <div className="text-xs text-[#6E6E73]">النهاية المخططة</div>
          <div className="text-base font-bold font-mono text-[#1D1D1F] mt-1">
            {schedule.projectPlannedFinish || 'غير محدد'}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-black/[0.07] p-4">
          <div className="text-xs text-[#6E6E73]">متأخر عن الموعد</div>
          <div className="text-base font-bold text-[#C81E1E] mt-1 tabular-nums">
            {schedule.overdueCount}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-black/[0.07] p-4">
          <div className="text-xs text-[#6E6E73]">خلال 14 يوم</div>
          <div className="text-base font-bold text-[#0055D4] mt-1 tabular-nums">
            {schedule.lookaheadCount}
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-black/[0.07] p-4">
          <div className="text-xs text-[#6E6E73]">غير مجدول</div>
          <div className="text-base font-bold text-[#6E6E73] mt-1 tabular-nums">
            {schedule.unscheduledCount}
          </div>
        </div>
      </section>

      {/* Filter Pills */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { key: 'all', label: 'الكل' },
            { key: 'overdue', label: `متأخر (${schedule.overdueCount})` },
            { key: 'lookahead', label: `الأسبوعين القادمين (${schedule.lookaheadCount})` },
            { key: 'unscheduled', label: `غير مجدول (${schedule.unscheduledCount})` },
            { key: 'critical', label: `حرج (${schedule.criticalPathCount})` },
            { key: 'blocked', label: 'محجوب' },
          ] as { key: ScheduleFilter; label: string }[]
        ).map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => {
              setFilter(f.key);
              setVisibleLimit(ROW_WINDOW_SIZE);
            }}
            className={`min-h-[36px] px-3.5 rounded-full text-xs font-semibold transition-all ${
              filter === f.key
                ? 'bg-[#1D1D1F] text-white'
                : 'bg-white border border-black/[0.08] text-[#6E6E73] hover:text-[#1D1D1F]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Fast Table + CSS-Grid Gantt */}
      {project.systems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/[0.07] p-8 text-center text-sm text-[#6E6E73]">
          لا توجد أنظمة بعد. استورد ملف الإكسل أو أضف نظاماً للبدء.
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-black/[0.07] overflow-hidden">
          <div className="overflow-x-auto">
            <div className="min-w-[920px]">
              {/* Header Row */}
              <div className="flex border-b border-black/[0.07] bg-[#F5F5F7] text-[11px] font-semibold text-[#6E6E73]">
                <div className="w-10 shrink-0 p-3 border-l border-black/[0.06] flex items-center justify-center">
                  <input
                    type="checkbox"
                    checked={
                      paginatedRows.length > 0 &&
                      paginatedRows.every((r) => selectedRowIds.has(r.id))
                    }
                    onChange={toggleSelectAllVisible}
                    aria-label="تحديد الكل"
                    className="w-4 h-4 rounded accent-[#0066CC] cursor-pointer"
                  />
                </div>
                <div className="w-[240px] shrink-0 p-3 border-l border-black/[0.06]">
                  النظام / العنصر
                </div>
                <div className="w-[130px] shrink-0 p-3 border-l border-black/[0.06]">
                  البداية
                </div>
                <div className="w-[130px] shrink-0 p-3 border-l border-black/[0.06]">
                  النهاية
                </div>
                <div className="w-[90px] shrink-0 p-3 border-l border-black/[0.06] text-center">
                  إزاحة سريعة
                </div>
                <div
                  className="relative shrink-0 h-10 overflow-hidden"
                  style={{ width: `${totalTrackWidth}px` }}
                >
                  {headerTicks.map((t) => (
                    <span
                      key={t.leftPx}
                      style={{ left: `${t.leftPx}px` }}
                      className="absolute top-2.5 text-[10px] font-mono text-[#86868B] px-1"
                    >
                      {t.label}
                    </span>
                  ))}
                </div>
              </div>

              {/* Rows */}
              <div className="divide-y divide-black/[0.05]">
                {paginatedRows.map((row) => {
                  const isSys = row.kind === 'system';
                  const isExpanded = isSys && expandedSystems.has(row.systemId);
                  const isHighlighted =
                    (isSys && highlightedSystemId === row.systemId && !highlightedComponentId) ||
                    (!isSys && highlightedComponentId === row.componentId);

                  const barLeft = row.isUnscheduled
                    ? 0
                    : Math.max(0, diffDays(schedule.timelineStart, row.plannedStart) * dayWidth);
                  const barWidth = row.isUnscheduled
                    ? 0
                    : Math.max(dayWidth, row.durationDays * dayWidth);

                  return (
                    <div
                      key={row.id}
                      id={isSys ? `gantt_sys_${row.systemId}` : `gantt_comp_${row.componentId}`}
                      className={`flex items-center text-xs ${
                        isHighlighted
                          ? 'bg-[#0055D4]/[0.07]'
                          : isSys
                          ? 'bg-[#F5F5F7]/45 font-semibold'
                          : 'hover:bg-black/[0.015]'
                      }`}
                    >
                      {/* Checkbox */}
                      <div className="w-10 shrink-0 p-2 border-l border-black/[0.05] flex items-center justify-center">
                        <input
                          type="checkbox"
                          checked={selectedRowIds.has(row.id)}
                          onChange={() => toggleSelectRow(row.id)}
                          aria-label={`تحديد ${row.code}`}
                          className="w-4 h-4 rounded accent-[#0066CC] cursor-pointer"
                        />
                      </div>

                      {/* Name Cell */}
                      <div className="w-[240px] shrink-0 p-2.5 border-l border-black/[0.05] flex items-center gap-1.5 min-w-0">
                        {isSys ? (
                          <button
                            type="button"
                            onClick={() => toggleSystemExpand(row.systemId)}
                            className="p-1 rounded-lg hover:bg-black/[0.06] text-[#6E6E73] shrink-0"
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4" />
                            ) : (
                              <ChevronLeft className="w-4 h-4" />
                            )}
                          </button>
                        ) : (
                          <span className="w-5 shrink-0" />
                        )}
                        <button
                          type="button"
                          onClick={() => onJumpToComponent(row.systemId, row.componentId)}
                          className="text-right truncate flex-1 hover:text-[#0066CC]"
                        >
                          <span className="font-mono text-[#1D1D1F]">{row.code}</span>
                          <span className="text-[#6E6E73] mr-1.5">{row.name}</span>
                        </button>
                        {row.isBlocked && <Lock className="w-3.5 h-3.5 text-[#B45309] shrink-0" />}
                      </div>

                      {/* Inline Planned Start */}
                      <div className="w-[130px] shrink-0 p-1.5 border-l border-black/[0.05]">
                        <input
                          type="date"
                          value={row.plannedStart}
                          onChange={(e) => handleInlineDateChange(row, 'start', e.target.value)}
                          className="w-full min-h-[32px] px-1.5 rounded-lg bg-[#F5F5F7] text-[11px] font-mono"
                        />
                      </div>

                      {/* Inline Planned Finish */}
                      <div className="w-[130px] shrink-0 p-1.5 border-l border-black/[0.05]">
                        <input
                          type="date"
                          value={row.plannedFinish}
                          onChange={(e) => handleInlineDateChange(row, 'finish', e.target.value)}
                          className="w-full min-h-[32px] px-1.5 rounded-lg bg-[#F5F5F7] text-[11px] font-mono"
                        />
                      </div>

                      {/* Quick Shift */}
                      <div className="w-[90px] shrink-0 p-1.5 border-l border-black/[0.05] flex items-center justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleQuickShift(row, 1)}
                          title="تأخير يوم"
                          className="px-1.5 py-1 rounded-md bg-[#F5F5F7] hover:bg-black/[0.08] text-[10px] font-mono"
                        >
                          +1d
                        </button>
                        <button
                          type="button"
                          onClick={() => handleQuickShift(row, 7)}
                          title="تأخير أسبوع"
                          className="px-1.5 py-1 rounded-md bg-[#F5F5F7] hover:bg-black/[0.08] text-[10px] font-mono"
                        >
                          +7d
                        </button>
                      </div>

                      {/* CSS-Pattern Timeline Track (zero per-day DOM nodes) */}
                      <div
                        className="relative h-10 shrink-0"
                        style={{
                          width: `${totalTrackWidth}px`,
                          backgroundImage: `repeating-linear-gradient(to right, rgba(0,0,0,0.04) 0, rgba(0,0,0,0.04) 1px, transparent 1px, transparent ${dayWidth}px)`,
                        }}
                      >
                        {/* Today marker */}
                        <div
                          style={{ left: `${todayOffsetPx}px` }}
                          className="absolute top-0 bottom-0 w-px bg-[#0066CC]/50 pointer-events-none"
                        />

                        {row.isUnscheduled ? (
                          <span className="absolute right-3 top-2.5 text-[10px] text-[#86868B] flex items-center gap-1">
                            <Calendar className="w-3 h-3" />
                            <span>غير مجدول</span>
                          </span>
                        ) : (
                          <div
                            style={{ left: `${barLeft}px`, width: `${barWidth}px` }}
                            className={`absolute top-2 h-6 rounded-full flex items-center px-2 text-[10px] font-bold text-white truncate shadow-xs ${
                              row.isOverdue
                                ? 'bg-[#C81E1E]'
                                : row.isCriticalPath
                                ? 'bg-[#B45309]'
                                : isSys
                                ? 'bg-[#1D1D1F]'
                                : 'bg-[#0066CC]'
                            }`}
                          >
                            {row.actualPercent}%
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {visibleRows.length > visibleLimit && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setVisibleLimit((prev) => prev + ROW_WINDOW_SIZE)}
            className="min-h-[40px] px-5 rounded-full bg-white border border-black/[0.08] text-xs font-semibold"
          >
            عرض المزيد ({visibleRows.length - visibleLimit} صف)
          </button>
        </div>
      )}

      {/* Bulk Date Editor Floating Bar */}
      {selectedRowIds.size > 0 && (
        <div className="fixed bottom-16 lg:bottom-5 left-1/2 -translate-x-1/2 z-40 w-[94%] max-w-3xl bg-[#1D1D1F] text-white rounded-2xl shadow-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-bold">
              <span className="px-2.5 py-1 rounded-full bg-[#0066CC] tabular-nums">
                {selectedRowIds.size} محدد
              </span>
              <select
                value={bulkMode}
                onChange={(e) => setBulkMode(e.target.value as 'range' | 'spread' | 'shift')}
                className="min-h-[34px] px-2.5 rounded-lg bg-white/10 text-white border border-white/15"
              >
                <option value="range" className="text-[#1D1D1F]">
                  نطاق من وإلى
                </option>
                <option value="spread" className="text-[#1D1D1F]">
                  توزيع N عنصر/يوم
                </option>
                <option value="shift" className="text-[#1D1D1F]">
                  إزاحة بالأيام
                </option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setSelectedRowIds(new Set())}
              className="text-white/70 hover:text-white"
            >
              إلغاء
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            {bulkMode === 'range' && (
              <>
                <input
                  type="date"
                  value={bulkStart}
                  onChange={(e) => setBulkStart(e.target.value)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-white/10 text-white font-mono border border-white/15"
                />
                <span>←</span>
                <input
                  type="date"
                  value={bulkFinish}
                  onChange={(e) => setBulkFinish(e.target.value)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-white/10 text-white font-mono border border-white/15"
                />
              </>
            )}

            {bulkMode === 'spread' && (
              <>
                <span>من:</span>
                <input
                  type="date"
                  value={bulkStart}
                  onChange={(e) => setBulkStart(e.target.value)}
                  className="min-h-[36px] px-2.5 rounded-lg bg-white/10 text-white font-mono border border-white/15"
                />
                <span>عدد باليوم:</span>
                <input
                  type="number"
                  min={1}
                  value={spreadPerDay}
                  onChange={(e) => setSpreadPerDay(Math.max(1, Number(e.target.value)))}
                  className="w-20 min-h-[36px] px-2.5 rounded-lg bg-white/10 text-white font-mono border border-white/15"
                />
              </>
            )}

            {bulkMode === 'shift' && (
              <>
                <span>إزاحة (أيام):</span>
                <input
                  type="number"
                  value={shiftDays}
                  onChange={(e) => setShiftDays(Number(e.target.value))}
                  className="w-24 min-h-[36px] px-2.5 rounded-lg bg-white/10 text-white font-mono border border-white/15"
                />
              </>
            )}

            <button
              type="button"
              onClick={handleApplyBulkDates}
              className="min-h-[36px] px-4 rounded-xl bg-[#0066CC] text-white font-bold hover:opacity-90 mr-auto"
            >
              تطبيق التواريخ
            </button>
          </div>
        </div>
      )}

      {/* Clear Dates Modal (via Portal) */}
      <ModalPortal open={clearModalOpen} onClose={() => setClearModalOpen(false)}>
        <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-5 sm:p-6 space-y-4 shadow-2xl">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-[#1D1D1F]">مسح التواريخ المخططة</h3>
            <button
              type="button"
              onClick={() => setClearModalOpen(false)}
              className="min-h-[34px] min-w-[34px] rounded-full bg-black/[0.05] flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="text-xs text-[#6E6E73] leading-relaxed">
            سيتم مسح تواريخ البداية والنهاية المخططة لتصبح العناصر «غير مجدول» دون المساس بحالات الفحص أو الملاحظات.
          </p>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-[#6E6E73]">النطاق</span>
            <select
              value={clearTargetSysId}
              onChange={(e) => setClearTargetSysId(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-[#F5F5F7] text-xs font-semibold"
            >
              <option value="__all__">المشروع بالكامل ({project.systems.length} نظام)</option>
              {project.systems.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} — {s.name}
                </option>
              ))}
            </select>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setClearModalOpen(false)}
              className="min-h-[40px] px-4 rounded-xl bg-[#F5F5F7] text-xs font-semibold"
            >
              إلغاء
            </button>
            <button
              type="button"
              onClick={() => {
                onClearScheduleDates(
                  clearTargetSysId === '__all__' ? undefined : clearTargetSysId
                );
                setClearModalOpen(false);
              }}
              className="min-h-[40px] px-5 rounded-xl bg-[#C81E1E] text-white text-xs font-bold"
            >
              تأكيد المسح
            </button>
          </div>
        </div>
      </ModalPortal>
    </div>
  );
}
