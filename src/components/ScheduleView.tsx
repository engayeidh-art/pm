import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  ChevronDown,
  ChevronLeft,
  Lock,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { Project } from '../types';
import {
  addDays,
  diffDays,
  ProjectScheduleEvaluation,
  ScheduleBarItem,
} from '../engine/schedule';

type ScheduleFilter = 'all' | 'critical' | 'overdue' | 'lookahead' | 'blocked';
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
  onJumpToComponent: (systemId: string, componentId?: string) => void;
  highlightedSystemId?: string | null;
  highlightedComponentId?: string | null;
}

const ZOOM_DAY_WIDTH: Record<ZoomLevel, number> = {
  day: 42,
  week: 26,
  overview: 16,
};

const ARABIC_MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
];

function formatShortArabicDate(iso: string): { day: string; month: string; isMonthStart: boolean } {
  const [, m, d] = iso.split('-').map(Number);
  return {
    day: String(d),
    month: ARABIC_MONTHS[(m - 1) % 12] ?? '',
    isMonthStart: d === 1,
  };
}

export function ScheduleView({
  project,
  schedule,
  onUpdateScheduleDates,
  onJumpToComponent,
  highlightedSystemId,
  highlightedComponentId,
}: ScheduleViewProps) {
  const [filter, setFilter] = useState<ScheduleFilter>('all');
  const [zoom, setZoom] = useState<ZoomLevel>('week');
  const [showComponents, setShowComponents] = useState(true);
  const [collapsedSystems, setCollapsedSystems] = useState<Set<string>>(new Set());
  const [editingBar, setEditingBar] = useState<ScheduleBarItem | null>(null);
  const [editStart, setEditStart] = useState('');
  const [editFinish, setEditFinish] = useState('');

  // Auto-expand, unfilter, and scroll to target row when jumped from Global Search
  useEffect(() => {
    if (!highlightedComponentId && !highlightedSystemId) return;
    setFilter('all');
    if (highlightedComponentId) {
      setShowComponents(true);
    }
    if (highlightedSystemId) {
      setCollapsedSystems((prev) => {
        if (!prev.has(highlightedSystemId)) return prev;
        const next = new Set(prev);
        next.delete(highlightedSystemId);
        return next;
      });
    }
    const targetDomId = highlightedComponentId
      ? `gantt_comp_${highlightedComponentId}`
      : `gantt_sys_${highlightedSystemId}`;
    window.setTimeout(() => {
      const el = document.getElementById(targetDomId);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
  }, [highlightedSystemId, highlightedComponentId]);

  const dayWidth = ZOOM_DAY_WIDTH[zoom];
  const timelineDays = useMemo(() => {
    const arr: string[] = [];
    for (let i = 0; i <= schedule.totalTimelineDays; i++) {
      arr.push(addDays(schedule.timelineStart, i));
    }
    return arr;
  }, [schedule.timelineStart, schedule.totalTimelineDays]);

  const totalTrackWidth = timelineDays.length * dayWidth;
  const todayOffsetPx = diffDays(schedule.timelineStart, schedule.todayIso) * dayWidth;

  const visibleRows = useMemo(() => {
    return schedule.rows.filter((row) => {
      if (row.kind === 'component' && (!showComponents || collapsedSystems.has(row.systemId))) {
        return false;
      }
      if (filter === 'critical') return row.isCriticalPath;
      if (filter === 'overdue') return row.isOverdue || row.slippageDays > 0;
      if (filter === 'lookahead') return row.inLookahead14d;
      if (filter === 'blocked') return row.isBlocked;
      return true;
    });
  }, [schedule.rows, showComponents, collapsedSystems, filter]);

  const openDateEditor = (bar: ScheduleBarItem) => {
    setEditingBar(bar);
    setEditStart(bar.plannedStart);
    setEditFinish(bar.plannedFinish);
  };

  const handleSaveDates = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingBar || !editStart || !editFinish) return;
    const validFinish = diffDays(editStart, editFinish) >= 1 ? editFinish : addDays(editStart, 1);
    onUpdateScheduleDates(
      editingBar.kind,
      editingBar.systemId,
      editingBar.componentId,
      editStart,
      validFinish
    );
    setEditingBar(null);
  };

  const shiftEditingDates = (deltaDays: number) => {
    if (!editStart || !editFinish) return;
    setEditStart(addDays(editStart, deltaDays));
    setEditFinish(addDays(editFinish, deltaDays));
  };

  const toggleSystemCollapse = (sysId: string) => {
    setCollapsedSystems((prev) => {
      const next = new Set(prev);
      if (next.has(sysId)) next.delete(sysId);
      else next.add(sysId);
      return next;
    });
  };

  return (
    <div className="space-y-7">
      {/* Apple Editorial Header */}
      <section className="pt-1 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[#6E6E73]">
            مخطط Gantt حي · المسار الحرج CPM
          </div>
          <h1 className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1D1D1F] leading-[1.2]">
            الجدول الزمني والمسار الحرج
          </h1>
          <p className="text-sm text-[#6E6E73]">
            مربوط مباشرة بنتائج الاختبارات وأرقام الـ WIR وارتباطات الأنظمة — اضغط أي صف لتعديل التواريخ.
          </p>
        </div>

        <div className="ada-segmented flex items-center gap-0.5 self-start sm:self-auto">
          {(
            [
              { key: 'day', label: 'أيام' },
              { key: 'week', label: 'أسابيع' },
              { key: 'overview', label: 'شامل' },
            ] as { key: ZoomLevel; label: string }[]
          ).map((z) => (
            <button
              key={z.key}
              type="button"
              onClick={() => setZoom(z.key)}
              className={`min-h-[38px] px-3.5 rounded-[11px] text-xs font-medium transition-all whitespace-nowrap ${
                zoom === z.key ? 'ada-segmented-active font-semibold' : 'text-[#6E6E73]'
              }`}
            >
              {z.label}
            </button>
          ))}
        </div>
      </section>

      {/* Schedule Telemetry Summary Bar */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="ada-surface p-5">
          <div className="text-xs font-medium text-[#6E6E73]">النهاية المخططة (Baseline)</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#1D1D1F] mt-1">
            {schedule.projectPlannedFinish}
          </div>
          <div className="text-[11px] text-[#86868B] tabular-nums mt-1">
            اليوم: {schedule.todayIso}
          </div>
        </div>
        <div className="ada-surface p-5">
          <div className="text-xs font-medium text-[#6E6E73]">الانتهاء المتوقع (Forecast)</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-[#1D1D1F] mt-1">
            {schedule.projectForecastFinish}
          </div>
          <div
            className={`text-[11px] font-medium tabular-nums mt-1 ${
              schedule.projectSlippageDays > 0 ? 'text-[#D70015]' : 'text-[#15803D]'
            }`}
          >
            {schedule.projectSlippageDays > 0
              ? `انزلاق +${schedule.projectSlippageDays} أيام`
              : 'بدون تأخير ✓'}
          </div>
        </div>
        <div className="ada-surface p-5">
          <div className="text-xs font-medium text-[#6E6E73]">المسار الحرج</div>
          <div className="text-xl font-semibold tabular-nums text-[#D70015] mt-1">
            {schedule.criticalPathCount} نشاط
          </div>
          <div className="text-[11px] text-[#6E6E73] tabular-nums mt-1">
            {schedule.overdueCount} متأخر عن الخط الأساسي
          </div>
        </div>
        <div className="ada-surface p-5">
          <div className="text-xs font-medium text-[#6E6E73]">خطة الأسبوعين (14 يوم)</div>
          <div className="text-xl font-semibold tabular-nums text-[#0066CC] mt-1">
            {schedule.lookaheadCount} عنصر
          </div>
          <div className="text-[11px] text-[#6E6E73] mt-1">مواعيد فحص وتسليم قريبة</div>
        </div>
      </section>

      {/* Filters & View Controls */}
      <section className="flex flex-wrap items-center justify-between gap-3">
        <div className="ada-segmented flex items-center gap-0.5 overflow-x-auto">
          {(
            [
              { key: 'all', label: 'الكل' },
              { key: 'critical', label: 'المسار الحرج' },
              { key: 'overdue', label: 'متأخر عن الجدول' },
              { key: 'lookahead', label: 'الأسبوعين القادمين' },
              { key: 'blocked', label: 'محجوب 🔒' },
            ] as { key: ScheduleFilter; label: string }[]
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
          onClick={() => setShowComponents((v) => !v)}
          className="inline-flex items-center gap-2 min-h-[42px] px-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),inset_0_0_0_1px_rgba(0,0,0,0.07)] text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.03]"
        >
          <SlidersHorizontal className="w-3.5 h-3.5 text-[#0066CC]" />
          <span>{showComponents ? 'إظهار الأنظمة فقط' : 'إظهار جميع العناصر'}</span>
        </button>
      </section>

      {/* Legend (Clean unboxed typography) */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#6E6E73] px-1">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-2 rounded-xs bg-[#0055D4]/25 border border-[#0055D4]/40 inline-block" />
          <span>المدة المخططة + نسبة الإنجاز الفعلي</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-3 h-2 rounded-xs bg-[#C81E1E] inline-block" />
          <span>المسار الحرج / الانزلاق المتوقع</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-0.5 h-3.5 bg-[#0055D4] inline-block" />
          <span>خط اليوم ({schedule.todayIso})</span>
        </span>
      </div>

      {/* Interactive Gantt Chart Canvas */}
      {project.systems.length === 0 ? (
        <div className="ada-surface p-10 text-center text-sm text-[#6E6E73]">
          أضف أو استورد أنظمة المشروع لعرض الجدول الزمني التفاعلي.
        </div>
      ) : (
        <div className="ada-surface overflow-hidden">
          <div className="overflow-x-auto">
            <div style={{ minWidth: Math.max(760, 290 + totalTrackWidth) }}>
              {/* Calendar Header Row */}
              <div className="flex border-b border-black/[0.08] bg-[#F5F5F7]/80">
                <div className="w-[240px] sm:w-[290px] shrink-0 sticky right-0 z-20 bg-[#F5F5F7] border-l border-black/[0.08] px-4 py-3 text-xs font-bold text-[#1D1D1F] flex items-center justify-between">
                  <span>النظام / العنصر · WIR</span>
                  <span className="text-[11px] font-normal text-[#6E6E73]">المدة</span>
                </div>

                {/* LTR Time Axis (chronological left -> right for standard engineering Gantt legibility) */}
                <div
                  dir="ltr"
                  className="relative flex items-end select-none"
                  style={{ width: totalTrackWidth }}
                >
                  {timelineDays.map((iso, idx) => {
                    const info = formatShortArabicDate(iso);
                    const isToday = iso === schedule.todayIso;
                    const showLabel =
                      zoom === 'day' ||
                      (zoom === 'week' && idx % 2 === 0) ||
                      (zoom === 'overview' && idx % 4 === 0) ||
                      isToday;
                    return (
                      <div
                        key={iso}
                        style={{ width: dayWidth }}
                        className={`shrink-0 border-r border-black/[0.04] py-2 text-center ${
                          isToday ? 'bg-[#0055D4]/[0.1]' : ''
                        }`}
                      >
                        {(idx === 0 || info.isMonthStart) && (
                          <div className="text-[10px] font-bold text-[#1D1D1F] truncate px-0.5">
                            {info.month}
                          </div>
                        )}
                        <div
                          className={`text-[10px] font-mono tabular-nums ${
                            isToday
                              ? 'text-[#0055D4] font-bold'
                              : showLabel
                                ? 'text-[#6E6E73]'
                                : 'text-transparent'
                          }`}
                        >
                          {info.day}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Gantt Rows */}
              {visibleRows.length === 0 ? (
                <div className="p-8 text-center text-xs text-[#6E6E73]">
                  لا توجد أنشطة مطابقة لهذا الفلتر.
                </div>
              ) : (
                <div className="divide-y divide-black/[0.05]">
                  {visibleRows.map((row) => {
                    const isSys = row.kind === 'system';
                    const isCollapsed = collapsedSystems.has(row.systemId);

                    const startOffsetDays = diffDays(schedule.timelineStart, row.plannedStart);
                    const plannedSpanDays = Math.max(1, diffDays(row.plannedStart, row.plannedFinish));
                    const forecastExtraDays = Math.max(
                      0,
                      diffDays(row.plannedFinish, row.forecastFinish)
                    );

                    const barLeftPx = startOffsetDays * dayWidth;
                    const barWidthPx = Math.max(dayWidth * 0.85, plannedSpanDays * dayWidth);
                    const slipWidthPx = forecastExtraDays * dayWidth;

                    const barFillColor = row.isCriticalPath
                      ? 'bg-[#C81E1E]'
                      : row.actualPercent === 100
                        ? 'bg-[#15803D]'
                        : row.isBlocked
                          ? 'bg-[#B45309]'
                          : 'bg-[#0055D4]';

                    const barTrackBg = row.isCriticalPath
                      ? 'bg-[#C81E1E]/[0.14] border-[#C81E1E]/35'
                      : row.actualPercent === 100
                        ? 'bg-[#15803D]/[0.14] border-[#15803D]/35'
                        : row.isBlocked
                          ? 'bg-[#B45309]/[0.14] border-[#B45309]/35'
                          : 'bg-[#0055D4]/[0.13] border-[#0055D4]/30';

                    const isHighlighted =
                      (highlightedComponentId && row.componentId === highlightedComponentId) ||
                      (!highlightedComponentId &&
                        highlightedSystemId &&
                        row.kind === 'system' &&
                        row.systemId === highlightedSystemId);
                    const rowDomId =
                      row.kind === 'component' && row.componentId
                        ? `gantt_comp_${row.componentId}`
                        : `gantt_sys_${row.systemId}`;

                    return (
                      <div
                        key={row.id}
                        id={rowDomId}
                        className={`flex items-stretch transition-colors ${
                          isHighlighted
                            ? 'bg-[#0055D4]/[0.08] ring-1 ring-inset ring-[#0055D4]/35'
                            : isSys
                              ? 'bg-[#F5F5F7]/55'
                              : 'bg-white hover:bg-black/[0.015]'
                        }`}
                      >
                        {/* Sticky RTL Label Cell */}
                        <div
                          className={`w-[240px] sm:w-[290px] shrink-0 sticky right-0 z-10 border-l border-black/[0.07] px-3 py-2.5 flex items-center justify-between gap-2 ${
                            isHighlighted
                              ? 'bg-[#EDF4FF]'
                              : isSys
                                ? 'bg-[#F5F5F7]'
                                : 'bg-white'
                          }`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0 flex-1">
                            {isSys ? (
                              <button
                                type="button"
                                onClick={() => toggleSystemCollapse(row.systemId)}
                                className="min-h-[36px] min-w-[28px] inline-flex items-center justify-center rounded-lg text-[#6E6E73] hover:bg-black/[0.05] shrink-0"
                                aria-label="طي أو توسيع النظام"
                              >
                                {isCollapsed ? (
                                  <ChevronLeft className="w-4 h-4" />
                                ) : (
                                  <ChevronDown className="w-4 h-4" />
                                )}
                              </button>
                            ) : (
                              <span className="w-4 shrink-0" />
                            )}

                            <button
                              type="button"
                              onClick={() => openDateEditor(row)}
                              className="min-w-0 flex-1 text-right hover:text-[#0055D4] transition-colors"
                            >
                              <div className="flex items-center gap-1.5">
                                <span
                                  className={`text-xs font-mono truncate ${
                                    isSys ? 'font-bold text-[#1D1D1F]' : 'font-semibold text-[#1D1D1F]'
                                  }`}
                                >
                                  {row.code}
                                </span>
                                {row.isBlocked && (
                                  <Lock className="w-3 h-3 text-[#B45309] shrink-0" />
                                )}
                                {row.isCriticalPath && (
                                  <span className="text-[10px] font-bold text-[#C81E1E] shrink-0">
                                    حرج
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-[#6E6E73] truncate">{row.name}</div>
                              {row.activeWirs.length > 0 && (
                                <div className="text-[10px] font-mono text-[#0055D4] truncate mt-0.5">
                                  {row.activeWirs.slice(0, 2).join(' · ')}
                                  {row.activeWirs.length > 2 ? ` +${row.activeWirs.length - 2}` : ''}
                                </div>
                              )}
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => openDateEditor(row)}
                            className="text-[11px] font-mono tabular-nums text-[#6E6E73] hover:text-[#0055D4] shrink-0 px-1.5 py-1 rounded-lg hover:bg-black/[0.04]"
                            title="تعديل التواريخ"
                          >
                            {row.durationDays}ي
                          </button>
                        </div>

                        {/* Timeline Track Cell (LTR) */}
                        <div
                          dir="ltr"
                          onClick={() => openDateEditor(row)}
                          className="relative cursor-pointer flex items-center"
                          style={{ width: totalTrackWidth, minHeight: isSys ? 56 : 52 }}
                        >
                          {/* Vertical Gridlines */}
                          <div className="absolute inset-0 flex pointer-events-none">
                            {timelineDays.map((iso) => (
                              <div
                                key={iso}
                                style={{ width: dayWidth }}
                                className="shrink-0 h-full border-r border-black/[0.035]"
                              />
                            ))}
                          </div>

                          {/* Today Vertical Line */}
                          {todayOffsetPx >= 0 && todayOffsetPx <= totalTrackWidth && (
                            <div
                              style={{ left: todayOffsetPx + dayWidth / 2 }}
                              className="absolute top-0 bottom-0 w-[1.5px] bg-[#0055D4]/65 pointer-events-none z-10"
                            />
                          )}

                          {/* Planned Baseline Bar with Actual Progress Fill */}
                          <div
                            style={{ left: barLeftPx, width: barWidthPx }}
                            className={`absolute h-6 rounded-lg border overflow-hidden flex items-center ${barTrackBg}`}
                            title={`${row.code}: ${row.plannedStart} → ${row.plannedFinish} (${row.actualPercent}%)`}
                          >
                            <div
                              className={`h-full ${barFillColor} opacity-85 transition-all`}
                              style={{ width: `${row.actualPercent}%` }}
                            />
                            <span className="absolute inset-0 px-2 flex items-center justify-between text-[10px] font-bold font-mono tabular-nums text-[#1D1D1F] pointer-events-none">
                              <span className="truncate bg-white/70 px-1 rounded">
                                {row.actualPercent}%
                              </span>
                            </span>
                          </div>

                          {/* Forecast Slippage Extension Bar */}
                          {slipWidthPx > 0 && (
                            <div
                              style={{ left: barLeftPx + barWidthPx, width: slipWidthPx }}
                              className="absolute h-5 rounded-r-lg border border-dashed border-[#C81E1E] bg-[#C81E1E]/[0.12] flex items-center justify-center"
                              title={`انزلاق متوقع حتى ${row.forecastFinish} (+${row.slippageDays} أيام)`}
                            >
                              <span className="text-[10px] font-bold font-mono text-[#C81E1E] px-1 truncate">
                                +{row.slippageDays}d
                              </span>
                            </div>
                          )}

                          {/* Inline WIR Tag to the right of bar */}
                          {row.activeWirs.length > 0 && (
                            <div
                              style={{ left: barLeftPx + barWidthPx + slipWidthPx + 6 }}
                              className="absolute text-[10px] font-mono font-semibold text-[#4338CA] whitespace-nowrap pointer-events-none"
                            >
                              {row.activeWirs[0]}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Interactive Schedule Date & Duration Editor Modal */}
      {editingBar && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-[#6E6E73]">
                  {editingBar.code} ·{' '}
                  <span className="font-sans">
                    {editingBar.kind === 'system' ? 'نظام رئيسي' : 'عنصر في النظام'}
                  </span>
                </div>
                <h2 className="text-lg font-bold text-[#1D1D1F] mt-0.5">{editingBar.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingBar(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.05]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Live CPM & WIR Diagnostics */}
            <div className="grid grid-cols-3 gap-2.5 p-3.5 rounded-xl bg-[#F5F5F7] text-xs">
              <div>
                <div className="text-[#6E6E73]">الانتهاء المتوقع</div>
                <div className="font-mono font-bold text-[#1D1D1F] mt-0.5">
                  {editingBar.forecastFinish}
                </div>
              </div>
              <div>
                <div className="text-[#6E6E73]">السماحية (Float)</div>
                <div
                  className={`font-bold tabular-nums mt-0.5 ${
                    editingBar.isCriticalPath ? 'text-[#C81E1E]' : 'text-[#15803D]'
                  }`}
                >
                  {editingBar.isCriticalPath
                    ? '0 يوم (مسار حرج)'
                    : `${editingBar.totalFloatDays} يوم`}
                </div>
              </div>
              <div>
                <div className="text-[#6E6E73]">الإنجاز الفعلي</div>
                <div className="font-bold tabular-nums text-[#0055D4] mt-0.5">
                  {editingBar.actualPercent}%
                </div>
              </div>
            </div>

            {editingBar.activeWirs.length > 0 && (
              <div className="text-xs text-[#6E6E73]">
                أرقام WIR المرتبطة:{' '}
                <span className="font-mono font-semibold text-[#1D1D1F]">
                  {editingBar.activeWirs.join(' · ')}
                </span>
              </div>
            )}

            <form onSubmit={handleSaveDates} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1.5">
                  <span className="block text-xs font-semibold text-[#1D1D1F]">
                    تاريخ البداية المخطط
                  </span>
                  <input
                    type="date"
                    required
                    value={editStart}
                    onChange={(e) => setEditStart(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="block text-xs font-semibold text-[#1D1D1F]">
                    تاريخ النهاية المخطط
                  </span>
                  <input
                    type="date"
                    required
                    value={editFinish}
                    onChange={(e) => setEditFinish(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                  />
                </label>
              </div>

              {/* Quick Shift Buttons */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[#6E6E73]">إزاحة سريعة:</span>
                <button
                  type="button"
                  onClick={() => shiftEditingDates(-3)}
                  className="min-h-[38px] px-3 rounded-lg bg-[#F5F5F7] font-semibold text-[#1D1D1F] hover:bg-black/[0.08]"
                >
                  تقديم 3 أيام
                </button>
                <button
                  type="button"
                  onClick={() => shiftEditingDates(3)}
                  className="min-h-[38px] px-3 rounded-lg bg-[#F5F5F7] font-semibold text-[#1D1D1F] hover:bg-black/[0.08]"
                >
                  تأجيل 3 أيام
                </button>
                <button
                  type="button"
                  onClick={() => shiftEditingDates(7)}
                  className="min-h-[38px] px-3 rounded-lg bg-[#F5F5F7] font-semibold text-[#1D1D1F] hover:bg-black/[0.08]"
                >
                  تأجيل أسبوع
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    setEditingBar(null);
                    onJumpToComponent(editingBar.systemId, editingBar.componentId);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.08]"
                >
                  <span>فتح الاختبارات في الشجرة</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>

                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-6 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD]"
                >
                  <Calendar className="w-4 h-4" />
                  <span>حفظ الجدول</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
