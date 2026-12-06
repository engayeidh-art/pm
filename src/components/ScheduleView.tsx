import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronsDownUp,
  ChevronsUpDown,
  Crosshair,
  Link2,
  Lock,
  Trash2,
  X,
} from 'lucide-react';
import {
  ComponentItem,
  ComponentTest,
  Project,
  ReviewCode,
  TestStatus,
} from '../types';
import { DEFAULT_STATUSES, STATUS_LABEL_MAP } from '../defaults';
import {
  addDays,
  diffDays,
  GanttHierarchyRow,
  ProjectScheduleEvaluation,
  StageSegmentBar,
} from '../engine/schedule';
import { getSegmentStyle, resolveVisualStageMode } from './SegmentedStageBar';

type ScheduleFilter = 'all' | 'critical' | 'overdue' | 'lookahead' | 'blocked';
type ZoomLevel = 'day' | 'week' | 'month';
type DragMode = 'move' | 'resize-start' | 'resize-end';

interface ActiveDragState {
  segment: StageSegmentBar;
  mode: DragMode;
  originClientX: number;
  deltaDays: number;
  moved: boolean;
}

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
  onUpdateStageDates: (
    systemId: string,
    componentId: string,
    testId: string,
    newStart: string,
    newFinish: string
  ) => void;
  onCreateStageLink: (
    predecessor: StageSegmentBar,
    successor: StageSegmentBar
  ) => { ok: boolean; error?: string };
  onRemoveStageLink: (ruleId: string) => void;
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
  onJumpToComponent: (systemId: string, componentId?: string) => void;
  highlightedSystemId?: string | null;
  highlightedComponentId?: string | null;
}

const ZOOM_DAY_WIDTH: Record<ZoomLevel, number> = {
  day: 46,
  week: 26,
  month: 12,
};

const DESKTOP_ROW_HEIGHT = 54;
const DESKTOP_LABEL_WIDTH = 290;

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
  onUpdateStageDates,
  onCreateStageLink,
  onRemoveStageLink,
  onUpdateTest,
  onJumpToComponent,
  highlightedSystemId,
  highlightedComponentId,
}: ScheduleViewProps) {
  const [filter, setFilter] = useState<ScheduleFilter>('all');
  const [zoom, setZoom] = useState<ZoomLevel>('week');
  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(new Set());

  // MS Project Finish-to-Start visual linking state
  const [linkMode, setLinkMode] = useState(false);
  const [linkSourceSeg, setLinkSourceSeg] = useState<StageSegmentBar | null>(null);
  const [linkFeedback, setLinkFeedback] = useState<{ tone: 'error' | 'ok'; text: string } | null>(
    null
  );

  // Direct manipulation drag/resize state
  const [dragState, setDragState] = useState<ActiveDragState | null>(null);
  const [touchArmedTestId, setTouchArmedTestId] = useState<string | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);

  // Scroll containers for "اليوم" button
  const desktopScrollRef = useRef<HTMLDivElement | null>(null);
  const mobileScrollRef = useRef<HTMLDivElement | null>(null);

  // Modals: (1) Stage Test Inspector Modal, (2) System/Row Date Modal
  const [selectedStage, setSelectedStage] = useState<{
    segment: StageSegmentBar;
    component: ComponentItem;
    test: ComponentTest;
  } | null>(null);
  const [stageEditStatus, setStageEditStatus] = useState<TestStatus>('not_started');
  const [stageEditWir, setStageEditWir] = useState('');
  const [stageEditReview, setStageEditReview] = useState<ReviewCode>('');
  const [stageEditDate, setStageEditDate] = useState('');
  const [stageEditStart, setStageEditStart] = useState('');
  const [stageEditFinish, setStageEditFinish] = useState('');
  const [stageEditNote, setStageEditNote] = useState('');

  const [editingRow, setEditingRow] = useState<GanttHierarchyRow | null>(null);
  const [rowEditStart, setRowEditStart] = useState('');
  const [rowEditFinish, setRowEditFinish] = useState('');

  // Auto-collapse circuits on very large projects (e.g., 968 items) for crisp initial frame rate
  useEffect(() => {
    const totalComps = project.systems.reduce((acc, s) => acc + s.components.length, 0);
    if (totalComps > 80) {
      const init = new Set<string>();
      for (const r of schedule.hierarchyRows) {
        if (r.rowType === 'circuit' && r.collapseId) init.add(r.collapseId);
      }
      setCollapsedIds(init);
    }
  }, [project.id]);

  // Auto-expand & scroll to highlighted component/system from Global Search
  useEffect(() => {
    if (!highlightedComponentId && !highlightedSystemId) return;
    setFilter('all');

    const targetRow = schedule.hierarchyRows.find((r) =>
      highlightedComponentId
        ? r.componentId === highlightedComponentId
        : r.rowType === 'system' && r.systemId === highlightedSystemId
    );
    if (targetRow && targetRow.ancestorCollapseIds.length > 0) {
      setCollapsedIds((prev) => {
        const next = new Set(prev);
        for (const id of targetRow.ancestorCollapseIds) next.delete(id);
        return next;
      });
    }

    const domId = highlightedComponentId
      ? `gantt_comp_${highlightedComponentId}`
      : `gantt_sys_${highlightedSystemId}`;
    window.setTimeout(() => {
      document.getElementById(domId)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 90);
  }, [highlightedSystemId, highlightedComponentId, schedule.hierarchyRows]);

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

  const scrollToToday = () => {
    const scrollContainer = (el: HTMLDivElement | null, labelOffset: number) => {
      if (!el) return;
      const trackViewport = Math.max(200, el.clientWidth - labelOffset);
      const targetLeft = Math.max(0, todayOffsetPx - trackViewport / 2);
      // Support both RTL and LTR scroll containers safely
      const dir = getComputedStyle(el).direction;
      // RTL container: scrollLeft is 0 at the right edge and negative towards the left, while the
      // LTR time axis starts at the content's LEFT edge, so the offset is measured from -maxScroll.
      const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
      el.scrollTo({
        left: dir === 'rtl' ? Math.min(0, -maxScroll + targetLeft) : targetLeft,
        behavior: 'smooth',
      });
    };
    scrollContainer(desktopScrollRef.current, DESKTOP_LABEL_WIDTH);
    scrollContainer(mobileScrollRef.current, 0);
  };

  const allCollapsed =
    schedule.allGanttCollapseIds.length > 0 &&
    schedule.allGanttCollapseIds.every((id) => collapsedIds.has(id));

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
      setCollapsedIds(new Set(schedule.allGanttCollapseIds));
    }
  };

  const visibleRows = useMemo(() => {
    return schedule.hierarchyRows.filter((row) => {
      if (row.ancestorCollapseIds.some((id) => collapsedIds.has(id))) {
        return false;
      }
      if (filter === 'critical') return row.isCriticalPath;
      if (filter === 'overdue') return row.isOverdue || row.slippageDays > 0;
      if (filter === 'lookahead') return row.inLookahead14d;
      if (filter === 'blocked') return row.isBlocked;
      return true;
    });
  }, [schedule.hierarchyRows, collapsedIds, filter]);

  // Helper: compute live start/finish for any segment while dragging/resizing
  const getEffectiveSegmentDates = (seg: StageSegmentBar): { start: string; finish: string } => {
    if (!dragState || dragState.segment.testId !== seg.testId || dragState.deltaDays === 0) {
      return { start: seg.start, finish: seg.finish };
    }
    const d = dragState.deltaDays;
    if (dragState.mode === 'move') {
      return { start: addDays(seg.start, d), finish: addDays(seg.finish, d) };
    }
    if (dragState.mode === 'resize-end') {
      const candidate = addDays(seg.finish, d);
      const valid = diffDays(seg.start, candidate) >= 1 ? candidate : addDays(seg.start, 1);
      return { start: seg.start, finish: valid };
    }
    // resize-start
    const candidate = addDays(seg.start, d);
    const maxStart = addDays(seg.finish, -1);
    const valid = diffDays(candidate, maxStart) >= 0 ? candidate : maxStart;
    return { start: valid, finish: seg.finish };
  };

  // Keep a ref synced to the latest drag state so pointerup commits outside any state updater
  const dragStateRef = useRef<ActiveDragState | null>(null);
  dragStateRef.current = dragState;

  // Global window pointer listeners during active drag/resize
  const isDraggingActive = dragState !== null;
  useEffect(() => {
    if (!isDraggingActive) return;

    const handleMove = (e: PointerEvent) => {
      const curr = dragStateRef.current;
      if (!curr) return;
      const dx = e.clientX - curr.originClientX;
      const deltaDays = Math.round(dx / dayWidth);
      const moved = curr.moved || Math.abs(dx) > 4;
      if (deltaDays === curr.deltaDays && moved === curr.moved) return;
      const next: ActiveDragState = { ...curr, deltaDays, moved };
      dragStateRef.current = next;
      setDragState(next);
    };

    const handleUp = () => {
      const finalDrag = dragStateRef.current;
      dragStateRef.current = null;
      setDragState(null);
      setTouchArmedTestId(null);

      if (finalDrag && finalDrag.moved && finalDrag.deltaDays !== 0) {
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 120);

        const seg = finalDrag.segment;
        const d = finalDrag.deltaDays;
        let nextStart = seg.start;
        let nextFinish = seg.finish;
        if (finalDrag.mode === 'move') {
          nextStart = addDays(seg.start, d);
          nextFinish = addDays(seg.finish, d);
        } else if (finalDrag.mode === 'resize-end') {
          const candidate = addDays(seg.finish, d);
          nextFinish = diffDays(seg.start, candidate) >= 1 ? candidate : addDays(seg.start, 1);
        } else {
          const candidate = addDays(seg.start, d);
          const maxStart = addDays(seg.finish, -1);
          nextStart = diffDays(candidate, maxStart) >= 0 ? candidate : maxStart;
        }

        onUpdateStageDates(seg.systemId, seg.componentId, seg.testId, nextStart, nextFinish);
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    window.addEventListener('pointercancel', handleUp);
    return () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
      window.removeEventListener('pointercancel', handleUp);
    };
  }, [isDraggingActive, dayWidth, onUpdateStageDates]);

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleSegmentPointerDown = (
    e: React.PointerEvent,
    seg: StageSegmentBar,
    mode: DragMode
  ) => {
    if (linkMode) return; // Clicking selects link endpoints instead of dragging
    if (e.button !== 0 && e.pointerType === 'mouse') return;

    const startX = e.clientX;
    if (e.pointerType === 'touch') {
      // Mobile ergonomics: require ~350ms long-press so normal touch scrolling never misfires!
      cancelLongPress();
      longPressTimerRef.current = window.setTimeout(() => {
        setTouchArmedTestId(seg.testId);
        setDragState({
          segment: seg,
          mode,
          originClientX: startX,
          deltaDays: 0,
          moved: true,
        });
      }, 350);
    } else {
      e.stopPropagation();
      e.preventDefault();
      setDragState({
        segment: seg,
        mode,
        originClientX: startX,
        deltaDays: 0,
        moved: false,
      });
    }
  };

  const openStageInspector = (seg: StageSegmentBar) => {
    const sys = project.systems.find((s) => s.id === seg.systemId);
    const comp = sys?.components.find((c) => c.id === seg.componentId);
    const test = comp?.tests.find((t) => t.id === seg.testId);
    if (!comp || !test) return;

    setSelectedStage({ segment: seg, component: comp, test });
    setStageEditStatus(test.status);
    setStageEditWir(test.wirNumber);
    setStageEditReview(test.reviewCode);
    setStageEditDate(test.testDate || schedule.todayIso);
    setStageEditStart(seg.start);
    setStageEditFinish(seg.finish);
    setStageEditNote(test.note);
  };

  const handleSegmentClick = (e: React.MouseEvent, seg: StageSegmentBar) => {
    e.stopPropagation();
    cancelLongPress();
    if (suppressNextClickRef.current) return;

    if (linkMode) {
      if (!linkSourceSeg) {
        setLinkSourceSeg(seg);
        setLinkFeedback({
          tone: 'ok',
          text: `تم تحديد «${seg.name}» كمرحلة سابقة — اضغط الآن على المرحلة التابعة لربطها (FS).`,
        });
        return;
      }
      if (linkSourceSeg.testId === seg.testId) {
        setLinkSourceSeg(null);
        setLinkFeedback(null);
        return;
      }
      const res = onCreateStageLink(linkSourceSeg, seg);
      if (res.ok) {
        setLinkFeedback({
          tone: 'ok',
          text: `تم الربط بنجاح: «${linkSourceSeg.name}» ← «${seg.name}» (Finish-to-Start).`,
        });
        setLinkSourceSeg(null);
      } else {
        setLinkFeedback({
          tone: 'error',
          text: res.error || 'لا يمكن إنشاء هذا الربط.',
        });
      }
      return;
    }

    openStageInspector(seg);
  };

  const handleSaveStageInspector = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStage) return;
    const { segment } = selectedStage;
    onUpdateTest(segment.systemId, segment.componentId, segment.testId, {
      status: stageEditStatus,
      wirNumber: stageEditWir.trim(),
      reviewCode: stageEditReview,
      testDate: stageEditDate,
      note: stageEditNote.trim(),
    });
    if (
      stageEditStart &&
      stageEditFinish &&
      (stageEditStart !== segment.start || stageEditFinish !== segment.finish)
    ) {
      const validFin =
        diffDays(stageEditStart, stageEditFinish) >= 1
          ? stageEditFinish
          : addDays(stageEditStart, 1);
      onUpdateStageDates(
        segment.systemId,
        segment.componentId,
        segment.testId,
        stageEditStart,
        validFin
      );
    }
    setSelectedStage(null);
  };

  const openRowDateModal = (row: GanttHierarchyRow) => {
    if (row.rowType !== 'system' && !row.componentId) return;
    setEditingRow(row);
    setRowEditStart(row.plannedStart || schedule.todayIso);
    setRowEditFinish(row.plannedFinish || addDays(schedule.todayIso, 5));
  };

  const handleSaveRowDates = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingRow || !rowEditStart || !rowEditFinish) return;
    const validFinish =
      diffDays(rowEditStart, rowEditFinish) >= 1 ? rowEditFinish : addDays(rowEditStart, 1);
    onUpdateScheduleDates(
      editingRow.rowType === 'system' ? 'system' : 'component',
      editingRow.systemId,
      editingRow.componentId,
      rowEditStart,
      validFinish
    );
    setEditingRow(null);
  };

  // Compute exact pixel coordinates for visible segments to draw SVG FS connector arrows on Desktop
  const svgArrows = useMemo(() => {
    if (schedule.stageLinks.length === 0) return [];
    const segCoords = new Map<
      string,
      { rowIdx: number; leftPx: number; rightPx: number; midY: number }
    >();

    visibleRows.forEach((row, rowIdx) => {
      const midY = rowIdx * DESKTOP_ROW_HEIGHT + DESKTOP_ROW_HEIGHT / 2;
      for (const seg of row.segments) {
        const { start, finish } = getEffectiveSegmentDates(seg);
        const leftPx = diffDays(schedule.timelineStart, start) * dayWidth;
        const widthPx = Math.max(dayWidth * 0.9, diffDays(start, finish) * dayWidth);
        segCoords.set(seg.testId, {
          rowIdx,
          leftPx,
          rightPx: leftPx + widthPx,
          midY,
        });
      }
    });

    const paths: { ruleId: string; d: string; label?: string }[] = [];
    for (const link of schedule.stageLinks) {
      const fromCoord = segCoords.get(link.predecessorTestId);
      const toCoord = segCoords.get(link.successorTestId);
      if (!fromCoord || !toCoord) continue;

      const x1 = fromCoord.rightPx;
      const y1 = fromCoord.midY;
      const x2 = toCoord.leftPx;
      const y2 = toCoord.midY;

      let d: string;
      if (x2 >= x1 + 10) {
        const midX = x1 + Math.min(18, (x2 - x1) / 2);
        d = `M ${x1} ${y1} H ${midX} V ${y2} H ${x2 - 2}`;
      } else {
        const dropY = y1 + (y2 >= y1 ? DESKTOP_ROW_HEIGHT / 2 : -DESKTOP_ROW_HEIGHT / 2);
        d = `M ${x1} ${y1} H ${x1 + 10} V ${dropY} H ${x2 - 12} V ${y2} H ${x2 - 2}`;
      }

      paths.push({ ruleId: link.ruleId, d, label: link.note });
    }
    return paths;
  }, [schedule.stageLinks, visibleRows, schedule.timelineStart, dayWidth, dragState]);

  const relatedLinksForSelected = useMemo(() => {
    if (!selectedStage) return [];
    const tid = selectedStage.segment.testId;
    return schedule.stageLinks.filter(
      (l) => l.predecessorTestId === tid || l.successorTestId === tid
    );
  }, [selectedStage, schedule.stageLinks]);

  const renderTrackSegments = (row: GanttHierarchyRow, isMobile: boolean) => {
    const isUnscheduled = row.isUnscheduled || !row.plannedStart || !row.plannedFinish;
    if (isUnscheduled && row.segments.length === 0) {
      return (
        <button
          type="button"
          onClick={() => openRowDateModal(row)}
          style={{ left: Math.max(8, todayOffsetPx) }}
          className="absolute h-7 px-3 rounded-lg border border-dashed border-black/20 bg-black/[0.03] hover:bg-black/[0.06] text-[10.5px] font-medium text-[#6E6E73] whitespace-nowrap transition-colors"
        >
          غير مجدول — اضغط لتحديد التواريخ
        </button>
      );
    }

    const isSummaryOnly = row.segments.length === 0;

    if (isSummaryOnly) {
      const startOff = diffDays(schedule.timelineStart, row.plannedStart);
      const spanDays = Math.max(1, diffDays(row.plannedStart, row.plannedFinish));
      const barLeft = startOff * dayWidth;
      const barW = Math.max(dayWidth, spanDays * dayWidth);

      const summaryColor =
        row.rowType === 'system'
          ? '#1D1D1F'
          : row.rowType === 'panel'
            ? '#5856D6'
            : '#007AFF';

      return (
        <div
          onClick={() => openRowDateModal(row)}
          style={{ left: barLeft, width: barW }}
          className="absolute h-5 rounded-md border flex items-center overflow-hidden cursor-pointer"
          title={`${row.code}: ${row.plannedStart} → ${row.plannedFinish} (${row.actualPercent}%)`}
        >
          <div
            className="absolute inset-0 opacity-15"
            style={{ backgroundColor: summaryColor }}
          />
          <div
            className="h-full opacity-80 transition-all"
            style={{ width: `${row.actualPercent}%`, backgroundColor: summaryColor }}
          />
          <span className="relative z-10 px-1.5 text-[10px] font-mono font-bold text-[#1D1D1F] bg-white/75 rounded mx-1">
            {row.actualPercent}%
          </span>
        </div>
      );
    }

    return row.segments.map((seg) => {
      const { start, finish } = getEffectiveSegmentDates(seg);
      const leftPx = diffDays(schedule.timelineStart, start) * dayWidth;
      const spanDays = Math.max(1, diffDays(start, finish));
      const widthPx = Math.max(isMobile ? 28 : 24, spanDays * dayWidth - 2);

      const mode = resolveVisualStageMode(seg.status, seg.reviewCode);
      const segStyle = getSegmentStyle(seg.color, mode);
      const isDraggingThis = dragState?.segment.testId === seg.testId;
      const isLinkSource = linkSourceSeg?.testId === seg.testId;
      const isTouchArmed = touchArmedTestId === seg.testId;

      return (
        <div
          key={seg.testId}
          onPointerDown={(e) => handleSegmentPointerDown(e, seg, 'move')}
          onPointerUp={cancelLongPress}
          onPointerCancel={cancelLongPress}
          onClick={(e) => handleSegmentClick(e, seg)}
          style={{
            left: leftPx,
            width: widthPx,
            background: segStyle.background,
            borderColor: segStyle.borderColor,
            color: segStyle.textColor,
            touchAction: isTouchArmed ? 'none' : 'pan-x pan-y',
          }}
          className={`group/seg absolute h-7 rounded-lg border flex items-center justify-center px-1.5 select-none transition-shadow ${
            linkMode
              ? 'cursor-crosshair hover:ring-2 hover:ring-[#0066CC]'
              : 'cursor-grab active:cursor-grabbing'
          } ${segStyle.ringClass} ${
            isDraggingThis || isTouchArmed
              ? 'z-30 shadow-lg ring-2 ring-[#0066CC]'
              : isLinkSource
                ? 'z-30 ring-2 ring-[#0066CC] ring-offset-1'
                : 'z-20 hover:brightness-95'
          }`}
          title={`${seg.name} · ${STATUS_LABEL_MAP[seg.status]} · ${start} → ${finish}${
            seg.wirNumber ? ` · ${seg.wirNumber}` : ''
          }`}
        >
          {/* Left Resize Handle (Start Date) */}
          {!linkMode && !isMobile && (
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                handleSegmentPointerDown(e, seg, 'resize-start');
              }}
              className="absolute left-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-black/20 rounded-l-lg"
              title="اسحب لتعديل تاريخ البداية"
            />
          )}

          {/* Segment Content */}
          <div className="flex items-center gap-1 min-w-0 pointer-events-none">
            {mode === 'approved' && <Check className="w-3 h-3 shrink-0 stroke-[2.75]" />}
            {seg.isBlocked && mode !== 'rejected' && (
              <Lock className="w-2.5 h-2.5 shrink-0 opacity-80" />
            )}
            <span
              className={`truncate text-[10px] font-semibold leading-none ${
                mode === 'submitted' ? 'bg-white/85 text-[#1D1D1F] px-1 py-0.5 rounded' : ''
              }`}
            >
              {seg.name}
            </span>
          </div>

          {/* Right Resize Handle (Finish Date) */}
          {!linkMode && !isMobile && (
            <div
              onPointerDown={(e) => {
                e.stopPropagation();
                handleSegmentPointerDown(e, seg, 'resize-end');
              }}
              className="absolute right-0 top-0 bottom-0 w-2 cursor-ew-resize hover:bg-black/20 rounded-r-lg"
              title="اسحب لتطويل أو تقصير المدة"
            />
          )}

          {/* Live floating date tooltip during drag/resize */}
          {isDraggingThis && (
            <div className="absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-md bg-[#1D1D1F] text-white text-[10px] font-mono whitespace-nowrap shadow-md pointer-events-none">
              {start} → {finish}
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <div className="space-y-6">
      {/* Apple Editorial Header */}
      <section className="pt-1 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-medium text-[#6E6E73]">
            مخطط Gantt تفاعلي · شريط مراحل مقسّم · ربط Finish-to-Start
          </div>
          <h1 className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1D1D1F] leading-[1.2]">
            الجدول الزمني والمسار الحرج
          </h1>
          <p className="text-sm text-[#6E6E73]">
            اسحب أي مرحلة لتحريك تاريخها، اسحب الطرف لتغيير مدتها، أو اربط مرحلتين لتتحرك التابعة تلقائياً.
          </p>
        </div>

        {/* Zoom (يوم / أسبوع / شهر) + اليوم Button */}
        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          <div className="ada-segmented flex items-center gap-0.5">
            {(
              [
                { key: 'day', label: 'يوم' },
                { key: 'week', label: 'أسبوع' },
                { key: 'month', label: 'شهر' },
              ] as { key: ZoomLevel; label: string }[]
            ).map((z) => (
              <button
                key={z.key}
                type="button"
                onClick={() => setZoom(z.key)}
                className={`min-h-[40px] px-3.5 rounded-[11px] text-xs font-medium transition-all whitespace-nowrap ${
                  zoom === z.key ? 'ada-segmented-active font-semibold' : 'text-[#6E6E73]'
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={scrollToToday}
            className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),inset_0_0_0_1px_rgba(0,0,0,0.08)] text-xs font-semibold text-[#0066CC] hover:bg-[#0066CC]/[0.06] whitespace-nowrap"
          >
            <Crosshair className="w-3.5 h-3.5" />
            <span>اليوم</span>
          </button>
        </div>
      </section>

      {/* Schedule Telemetry Summary Bar */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="ada-surface p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6E6E73]">النهاية المخططة</div>
          <div className="text-lg sm:text-xl font-semibold font-mono tabular-nums text-[#1D1D1F] mt-1">
            {schedule.projectPlannedFinish}
          </div>
          <div className="text-[11px] text-[#86868B] tabular-nums mt-1">
            اليوم: {schedule.todayIso}
          </div>
        </div>
        <div className="ada-surface p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6E6E73]">الانتهاء المتوقع</div>
          <div className="text-lg sm:text-xl font-semibold font-mono tabular-nums text-[#1D1D1F] mt-1">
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
        <div className="ada-surface p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6E6E73]">المسار الحرج</div>
          <div className="text-lg sm:text-xl font-semibold tabular-nums text-[#D70015] mt-1">
            {schedule.criticalPathCount} نشاط
          </div>
          <div className="text-[11px] text-[#6E6E73] tabular-nums mt-1">
            {schedule.overdueCount} متأخر · {schedule.stageLinks.length} رابط FS
          </div>
        </div>
        <div className="ada-surface p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6E6E73]">خطة الأسبوعين</div>
          <div className="text-lg sm:text-xl font-semibold tabular-nums text-[#0066CC] mt-1">
            {schedule.lookaheadCount} بند
          </div>
          <div className="text-[11px] text-[#6E6E73] mt-1">مواعيد فحص وتسليم قريبة</div>
        </div>
      </section>

      {/* Filters, Collapse All, & MS Project FS Link Mode Toggle */}
      <section className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="ada-segmented flex items-center gap-0.5 overflow-x-auto">
          {(
            [
              { key: 'all', label: 'الكل' },
              { key: 'critical', label: 'المسار الحرج' },
              { key: 'overdue', label: 'متأخر' },
              { key: 'lookahead', label: 'الأسبوعين القادمين' },
              { key: 'blocked', label: 'محجوب' },
            ] as { key: ScheduleFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`min-h-[38px] px-3 rounded-[11px] text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                filter === tab.key
                  ? 'ada-segmented-active font-semibold'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setLinkMode((v) => !v);
              setLinkSourceSeg(null);
              setLinkFeedback(null);
            }}
            className={`inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${
              linkMode
                ? 'bg-[#0066CC] text-white shadow-sm'
                : 'bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04),inset_0_0_0_1px_rgba(0,0,0,0.08)] text-[#1D1D1F] hover:bg-black/[0.03]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{linkMode ? 'إنهاء وضع الربط (FS)' : 'ربط مرحلة ← مرحلة'}</span>
          </button>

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
      </section>

      {/* Link Mode Guidance Banner */}
      {(linkMode || linkFeedback) && (
        <div
          className={`p-3.5 rounded-2xl border text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
            linkFeedback?.tone === 'error'
              ? 'bg-[#D70015]/[0.07] border-[#D70015]/25 text-[#D70015]'
              : 'bg-[#0066CC]/[0.07] border-[#0066CC]/25 text-[#0055B3]'
          }`}
        >
          <div className="flex items-center gap-2">
            {linkFeedback?.tone === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <Link2 className="w-4 h-4 shrink-0" />
            )}
            <span>
              {linkFeedback?.text ??
                'اضغط على المرحلة الأولى (السابقة)، ثم اضغط على المرحلة الثانية (التابعة) لإنشاء رابط Finish-to-Start.'}
            </span>
          </div>
          {linkMode && (
            <button
              type="button"
              onClick={() => {
                setLinkMode(false);
                setLinkSourceSeg(null);
                setLinkFeedback(null);
              }}
              className="text-xs font-bold underline"
            >
              إغلاق
            </button>
          )}
        </div>
      )}

      {/* Visual Status Key */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[11px] text-[#6E6E73] px-1">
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
          <span>Code C</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-0.5 h-3.5 bg-[#0066CC] inline-block" />
          <span>خط اليوم ({schedule.todayIso})</span>
        </span>
      </div>

      {/* Empty State */}
      {project.systems.length === 0 ? (
        <div className="ada-surface p-10 text-center text-sm text-[#6E6E73]">
          أضف أو استورد أنظمة المشروع لعرض الجدول الزمني التفاعلي.
        </div>
      ) : (
        <>
          {/* ===================== DESKTOP GANTT (md and up) ===================== */}
          <div className="hidden md:block ada-surface overflow-hidden">
            <div ref={desktopScrollRef} className="overflow-x-auto">
              <div style={{ minWidth: Math.max(820, DESKTOP_LABEL_WIDTH + totalTrackWidth) }}>
                {/* Header Row */}
                <div className="flex border-b border-black/[0.08] bg-[#F5F5F7]/90">
                  <div
                    style={{ width: DESKTOP_LABEL_WIDTH }}
                    className="shrink-0 sticky right-0 z-30 bg-[#F5F5F7] border-l border-black/[0.08] px-4 py-3 text-xs font-bold text-[#1D1D1F] flex items-center justify-between"
                  >
                    <span>النظام / اللوحة / الدائرة / البند</span>
                    <span className="text-[11px] font-normal text-[#6E6E73]">المدة</span>
                  </div>

                  {/* LTR Time Axis */}
                  <div
                    dir="ltr"
                    className="relative flex items-end select-none"
                    style={{ width: totalTrackWidth }}
                  >
                    {timelineDays.map((iso, idx) => {
                      const info = formatShortArabicDate(iso);
                      const isToday = iso === schedule.todayIso;
                      const showDay =
                        zoom === 'day' ||
                        (zoom === 'week' && idx % 2 === 0) ||
                        (zoom === 'month' && idx % 5 === 0) ||
                        isToday;
                      return (
                        <div
                          key={iso}
                          style={{ width: dayWidth }}
                          className={`shrink-0 border-r border-black/[0.04] py-2 text-center ${
                            isToday ? 'bg-[#0066CC]/[0.12]' : ''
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
                                ? 'text-[#0066CC] font-bold'
                                : showDay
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

                {/* Rows Body with SVG FS Link Overlay */}
                {visibleRows.length === 0 ? (
                  <div className="p-8 text-center text-xs text-[#6E6E73]">
                    لا توجد أنشطة مطابقة لهذا الفلتر.
                  </div>
                ) : (
                  <div className="relative">
                    {/* Global SVG Overlay for FS Arrows across all tracks */}
                    {svgArrows.length > 0 && (
                      <div
                        dir="ltr"
                        className="absolute top-0 bottom-0 pointer-events-none z-25"
                        style={{ right: DESKTOP_LABEL_WIDTH, width: totalTrackWidth }}
                      >
                        <svg
                          width={totalTrackWidth}
                          height={visibleRows.length * DESKTOP_ROW_HEIGHT}
                          className="overflow-visible"
                        >
                          <defs>
                            <marker
                              id="gantt-fs-arrow"
                              markerWidth="7"
                              markerHeight="7"
                              refX="6"
                              refY="3.5"
                              orient="auto"
                            >
                              <path d="M 0 0 L 7 3.5 L 0 7 z" fill="#0066CC" />
                            </marker>
                          </defs>
                          {svgArrows.map((a) => (
                            <path
                              key={a.ruleId}
                              d={a.d}
                              fill="none"
                              stroke="#0066CC"
                              strokeWidth="1.6"
                              strokeOpacity="0.72"
                              markerEnd="url(#gantt-fs-arrow)"
                            />
                          ))}
                        </svg>
                      </div>
                    )}

                    <div className="divide-y divide-black/[0.05]">
                      {visibleRows.map((row) => {
                        const isCollapsible = Boolean(row.collapseId);
                        const isCollapsed = row.collapseId
                          ? collapsedIds.has(row.collapseId)
                          : false;
                        const isHighlighted =
                          (highlightedComponentId &&
                            row.componentId === highlightedComponentId) ||
                          (!highlightedComponentId &&
                            highlightedSystemId &&
                            row.rowType === 'system' &&
                            row.systemId === highlightedSystemId);
                        const domId =
                          row.componentId
                            ? `gantt_comp_${row.componentId}`
                            : `gantt_sys_${row.systemId}`;

                        const rowBg = isHighlighted
                          ? 'bg-[#0066CC]/[0.08]'
                          : row.rowType === 'system'
                            ? 'bg-[#F5F5F7]/75'
                            : row.rowType === 'panel'
                              ? 'bg-[#FAFAFC]'
                              : row.rowType === 'circuit'
                                ? 'bg-[#F5F5F7]/35'
                                : 'bg-white hover:bg-black/[0.015]';

                        const stickyBg = isHighlighted
                          ? 'bg-[#EDF4FF]'
                          : row.rowType === 'system'
                            ? 'bg-[#F2F2F5]'
                            : row.rowType === 'panel'
                              ? 'bg-[#FAFAFC]'
                              : row.rowType === 'circuit'
                                ? 'bg-[#F9F9FB]'
                                : 'bg-white';

                        const indentPx = row.depth * 14;

                        return (
                          <div
                            key={row.id}
                            id={domId}
                            style={{ height: DESKTOP_ROW_HEIGHT }}
                            className={`flex items-stretch transition-colors ${rowBg}`}
                          >
                            {/* Sticky RTL Label Cell */}
                            <div
                              style={{ width: DESKTOP_LABEL_WIDTH, paddingRight: 12 + indentPx }}
                              className={`shrink-0 sticky right-0 z-30 border-l border-black/[0.07] pl-3 flex items-center justify-between gap-2 ${stickyBg}`}
                            >
                              <div className="flex items-center gap-1.5 min-w-0 flex-1">
                                {isCollapsible ? (
                                  <button
                                    type="button"
                                    onClick={() => toggleCollapseId(row.collapseId!)}
                                    className="w-7 h-7 inline-flex items-center justify-center rounded-lg text-[#6E6E73] hover:bg-black/[0.06] shrink-0"
                                    aria-label="طي أو توسيع"
                                  >
                                    {isCollapsed ? (
                                      <ChevronLeft className="w-3.5 h-3.5" />
                                    ) : (
                                      <ChevronDown className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                ) : (
                                  <span className="w-3 shrink-0" />
                                )}

                                <button
                                  type="button"
                                  onClick={() => openRowDateModal(row)}
                                  className="min-w-0 flex-1 text-right hover:text-[#0066CC] transition-colors"
                                >
                                  <div className="flex items-center gap-1.5">
                                    <span
                                      className={`text-xs font-mono truncate ${
                                        row.rowType === 'system' || row.rowType === 'panel'
                                          ? 'font-bold text-[#1D1D1F]'
                                          : 'font-semibold text-[#1D1D1F]'
                                      }`}
                                    >
                                      {row.code}
                                    </span>
                                    {row.sectionTag && (
                                      <span className="text-[10px] font-medium text-[#86868B] shrink-0">
                                        {row.sectionTag}
                                      </span>
                                    )}
                                    {row.isBlocked && (
                                      <Lock className="w-3 h-3 text-[#B45309] shrink-0" />
                                    )}
                                  </div>
                                  <div className="text-[10.5px] text-[#6E6E73] truncate">
                                    {row.name}
                                  </div>
                                </button>
                              </div>

                              <span className="text-[11px] font-mono tabular-nums text-[#6E6E73] shrink-0">
                                {row.durationDays}ي
                              </span>
                            </div>

                            {/* LTR Timeline Track */}
                            <div
                              dir="ltr"
                              className="relative flex items-center"
                              style={{ width: totalTrackWidth, height: DESKTOP_ROW_HEIGHT }}
                            >
                              {/* Gridlines */}
                              <div className="absolute inset-0 flex pointer-events-none">
                                {timelineDays.map((iso) => (
                                  <div
                                    key={iso}
                                    style={{ width: dayWidth }}
                                    className="shrink-0 h-full border-r border-black/[0.035]"
                                  />
                                ))}
                              </div>

                              {/* Today Line */}
                              {todayOffsetPx >= 0 && todayOffsetPx <= totalTrackWidth && (
                                <div
                                  style={{ left: todayOffsetPx + dayWidth / 2 }}
                                  className="absolute top-0 bottom-0 w-[1.5px] bg-[#0066CC]/65 pointer-events-none z-10"
                                />
                              )}

                              {/* Segmented Multi-Phase Bars or Summary Bar */}
                              {renderTrackSegments(row, false)}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* ===================== MOBILE GANTT (< md, NO STICKY SIDE TABLE) ===================== */}
          <div className="md:hidden space-y-2.5">
            <div className="text-[11px] text-[#6E6E73] px-1">
              على الجوال: اضغط على أي مرحلة لتحديثها، أو اضغط مطولاً واسحب لتحريك تاريخها.
            </div>
            <div ref={mobileScrollRef} className="ada-surface overflow-x-auto">
              <div style={{ minWidth: Math.max(360, totalTrackWidth) }}>
                {/* Compact Time Axis Header */}
                <div
                  dir="ltr"
                  className="flex border-b border-black/[0.08] bg-[#F5F5F7]/90 select-none"
                  style={{ width: totalTrackWidth }}
                >
                  {timelineDays.map((iso, idx) => {
                    const info = formatShortArabicDate(iso);
                    const isToday = iso === schedule.todayIso;
                    const show =
                      zoom === 'day' ||
                      (zoom === 'week' && idx % 2 === 0) ||
                      (zoom === 'month' && idx % 5 === 0) ||
                      isToday;
                    return (
                      <div
                        key={iso}
                        style={{ width: dayWidth }}
                        className={`shrink-0 border-r border-black/[0.04] py-1.5 text-center ${
                          isToday ? 'bg-[#0066CC]/[0.12]' : ''
                        }`}
                      >
                        {(idx === 0 || info.isMonthStart) && (
                          <div className="text-[9.5px] font-bold text-[#1D1D1F] truncate">
                            {info.month}
                          </div>
                        )}
                        <div
                          className={`text-[9.5px] font-mono tabular-nums ${
                            isToday
                              ? 'text-[#0066CC] font-bold'
                              : show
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

                {/* Stacked Full-Width Rows (Item Header above + Segmented Timeline Strip below) */}
                <div className="divide-y divide-black/[0.06]">
                  {visibleRows.map((row) => {
                    const isCollapsible = Boolean(row.collapseId);
                    const isCollapsed = row.collapseId ? collapsedIds.has(row.collapseId) : false;

                    return (
                      <div
                        key={row.id}
                        className={
                          row.rowType === 'system'
                            ? 'bg-[#F5F5F7]/75'
                            : row.rowType === 'panel'
                              ? 'bg-[#FAFAFC]'
                              : 'bg-white'
                        }
                      >
                        {/* Row Label Strip (Pinned cleanly above bar, full width, NO side table) */}
                        <div
                          dir="rtl"
                          className="sticky right-0 max-w-[calc(100vw-2rem)] px-3 pt-2.5 pb-1 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            {isCollapsible && (
                              <button
                                type="button"
                                onClick={() => toggleCollapseId(row.collapseId!)}
                                className="w-7 h-7 inline-flex items-center justify-center rounded-lg bg-black/[0.04] text-[#1D1D1F] shrink-0"
                                aria-label="طي أو توسيع"
                              >
                                {isCollapsed ? (
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                )}
                              </button>
                            )}
                            <span className="text-xs font-mono font-bold text-[#1D1D1F] truncate">
                              {row.code}
                            </span>
                            {row.sectionTag && (
                              <span className="text-[10px] text-[#86868B] shrink-0">
                                · {row.sectionTag}
                              </span>
                            )}
                            <span className="text-[11px] text-[#6E6E73] truncate">{row.name}</span>
                          </div>
                          <span className="text-[10.5px] font-mono font-semibold tabular-nums text-[#6E6E73] shrink-0">
                            {row.actualPercent}%
                          </span>
                        </div>

                        {/* Full-Width Segmented Timeline Track */}
                        <div
                          dir="ltr"
                          className="relative flex items-center h-10"
                          style={{ width: totalTrackWidth }}
                        >
                          {todayOffsetPx >= 0 && todayOffsetPx <= totalTrackWidth && (
                            <div
                              style={{ left: todayOffsetPx + dayWidth / 2 }}
                              className="absolute top-0 bottom-0 w-[1.5px] bg-[#0066CC]/65 pointer-events-none z-10"
                            />
                          )}
                          {renderTrackSegments(row, true)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Stage Segment Inspector & Status/Dates/Links Modal */}
      {selectedStage && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-5 sm:p-6 max-h-[90vh] overflow-y-auto space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-[#6E6E73]">
                  {selectedStage.component.code} · {selectedStage.component.name}
                </div>
                <h2 className="text-lg font-bold text-[#1D1D1F] mt-0.5 flex items-center gap-2">
                  <span
                    className="w-3 h-3 rounded-full inline-block shrink-0"
                    style={{ backgroundColor: selectedStage.segment.color }}
                  />
                  <span>{selectedStage.test.name}</span>
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStage(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.05]"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStageInspector} className="space-y-4">
              {/* Status */}
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1D1D1F]">حالة المرحلة</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {DEFAULT_STATUSES.map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => setStageEditStatus(st.key)}
                      className={`min-h-[42px] px-2.5 rounded-xl text-xs font-semibold border transition-colors ${
                        stageEditStatus === st.key
                          ? 'bg-[#0066CC] text-white border-[#0066CC]'
                          : 'bg-[#F5F5F7] text-[#1D1D1F] border-transparent'
                      }`}
                    >
                      {st.shortLabel}
                    </button>
                  ))}
                </div>
              </div>

              {/* Stage Schedule Dates (Triggers FS Cascade on Save) */}
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="block text-xs font-semibold text-[#1D1D1F]">بداية المرحلة</span>
                  <input
                    type="date"
                    required
                    value={stageEditStart}
                    onChange={(e) => setStageEditStart(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-xs font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-xs font-semibold text-[#1D1D1F]">نهاية المرحلة</span>
                  <input
                    type="date"
                    required
                    value={stageEditFinish}
                    onChange={(e) => setStageEditFinish(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-xs font-mono"
                  />
                </label>
              </div>

              {/* WIR & Review Code */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="block text-xs font-semibold text-[#1D1D1F]">رقم WIR</span>
                  <input
                    type="text"
                    value={stageEditWir}
                    onChange={(e) => setStageEditWir(e.target.value)}
                    placeholder="رقم WIR"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono"
                  />
                </label>
                <div className="space-y-1">
                  <span className="block text-xs font-semibold text-[#1D1D1F]">كود المراجعة</span>
                  <div className="grid grid-cols-5 gap-1">
                    {(['', 'A', 'B', 'C', 'D'] as ReviewCode[]).map((rc) => (
                      <button
                        key={rc || 'none'}
                        type="button"
                        onClick={() => setStageEditReview(rc)}
                        className={`min-h-[44px] rounded-xl text-xs font-bold border ${
                          stageEditReview === rc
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

              <label className="block space-y-1">
                <span className="block text-xs font-semibold text-[#1D1D1F]">الملاحظات</span>
                <textarea
                  rows={2}
                  value={stageEditNote}
                  onChange={(e) => setStageEditNote(e.target.value)}
                  placeholder="الملاحظات"
                  className="w-full p-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm resize-none"
                />
              </label>

              {/* Existing FS Links on this stage */}
              {relatedLinksForSelected.length > 0 && (
                <div className="p-3 rounded-xl bg-[#F5F5F7] space-y-2">
                  <div className="text-[11px] font-bold text-[#1D1D1F]">
                    روابط Finish-to-Start المرتبطة بهذه المرحلة
                  </div>
                  {relatedLinksForSelected.map((lnk) => (
                    <div
                      key={lnk.ruleId}
                      className="flex items-center justify-between gap-2 text-xs bg-white px-3 py-2 rounded-lg border border-black/[0.06]"
                    >
                      <span className="truncate text-[#1D1D1F]">
                        {lnk.note || 'رابط Finish-to-Start'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveStageLink(lnk.ruleId)}
                        className="text-[#D70015] hover:bg-[#D70015]/10 p-1.5 rounded-lg shrink-0"
                        title="حذف الرابط"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-black/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    const sysId = selectedStage.segment.systemId;
                    const compId = selectedStage.segment.componentId;
                    setSelectedStage(null);
                    onJumpToComponent(sysId, compId);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F]"
                >
                  <span>فتح في الشجرة</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>

                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-6 rounded-xl bg-[#0066CC] text-white text-sm font-semibold hover:bg-[#0055B3]"
                >
                  <Calendar className="w-4 h-4" />
                  <span>حفظ المرحلة</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* System / Row Date Editor Modal */}
      {editingRow && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-6 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-mono text-[#6E6E73]">{editingRow.code}</div>
                <h2 className="text-lg font-bold text-[#1D1D1F] mt-0.5">{editingRow.name}</h2>
              </div>
              <button
                type="button"
                onClick={() => setEditingRow(null)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.05]"
                aria-label="إغلاق"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveRowDates} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="block text-xs font-semibold text-[#1D1D1F]">تاريخ البداية</span>
                  <input
                    type="date"
                    required
                    value={rowEditStart}
                    onChange={(e) => setRowEditStart(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-xs font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-xs font-semibold text-[#1D1D1F]">تاريخ النهاية</span>
                  <input
                    type="date"
                    required
                    value={rowEditFinish}
                    onChange={(e) => setRowEditFinish(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-xs font-mono"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-black/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    const sysId = editingRow.systemId;
                    const compId = editingRow.componentId;
                    setEditingRow(null);
                    onJumpToComponent(sysId, compId);
                  }}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F]"
                >
                  <span>فتح في الشجرة</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-6 rounded-xl bg-[#0066CC] text-white text-sm font-semibold hover:bg-[#0055B3]"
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
