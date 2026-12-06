import {
  ComponentItem,
  ComponentTest,
  Project,
  ReviewCode,
  SystemItem,
  TestStatus,
} from '../types';
import { getStageColor } from '../defaults';
import { evaluateProject, ProjectEvaluation } from './dependencies';
import { buildSystemHierarchy } from './hierarchy';

const MS_PER_DAY = 86_400_000;

export function parseIsoDate(iso?: string): Date | null {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return null;
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  const dt = parseIsoDate(iso) ?? new Date();
  return formatIsoDate(new Date(dt.getTime() + days * MS_PER_DAY));
}

export function diffDays(startIso: string, endIso: string): number {
  const s = parseIsoDate(startIso);
  const e = parseIsoDate(endIso);
  if (!s || !e) return 0;
  return Math.round((e.getTime() - s.getTime()) / MS_PER_DAY);
}

export function getTodayIso(): string {
  return formatIsoDate(new Date());
}

// --- Schedule, Segmented Stages, & Critical Path Data Types ---

export interface StageSegmentBar {
  testId: string;
  templateId: string;
  systemId: string;
  componentId: string;
  name: string;
  order: number;
  color: string;
  status: TestStatus;
  reviewCode: ReviewCode;
  wirNumber: string;
  start: string;
  finish: string;
  durationDays: number;
  isBlocked: boolean;
}

export interface GanttStageLink {
  ruleId: string;
  /** Predecessor stage (Stage A — must finish first) */
  predecessorTestId: string;
  predecessorComponentId: string;
  /** Successor stage (Stage B — starts after Stage A finishes) */
  successorTestId: string;
  successorComponentId: string;
  note?: string;
}

export interface ScheduleBarItem {
  id: string;
  kind: 'system' | 'component';
  systemId: string;
  systemCode: string;
  componentId?: string;
  code: string;
  name: string;
  parentId?: string | null;
  plannedStart: string;
  plannedFinish: string;
  forecastStart: string;
  forecastFinish: string;
  durationDays: number;
  slippageDays: number;
  totalFloatDays: number;
  isCriticalPath: boolean;
  isBlocked: boolean;
  blockerSummary?: string;
  isOverdue: boolean;
  isUnscheduled: boolean;
  inLookahead14d: boolean;
  plannedPercent: number;
  actualPercent: number;
  activeWirs: string[];
  dependencySystemCodes: string[];
  segments: StageSegmentBar[];
}

export type GanttRowType = 'system' | 'panel' | 'circuit' | 'component';

export interface GanttHierarchyRow {
  id: string;
  rowType: GanttRowType;
  depth: 0 | 1 | 2 | 3;
  collapseId?: string; // Set on system / panel / circuit rows
  ancestorCollapseIds: string[]; // Collapse IDs that hide this row if any is collapsed
  sectionTag?: 'لوحة' | 'دائرة' | 'الكيبل' | 'الأجهزة' | 'كمية';
  systemId: string;
  componentId?: string;
  code: string;
  name: string;
  plannedStart: string;
  plannedFinish: string;
  forecastFinish: string;
  durationDays: number;
  slippageDays: number;
  actualPercent: number;
  isCriticalPath: boolean;
  isBlocked: boolean;
  isOverdue: boolean;
  isUnscheduled?: boolean;
  inLookahead14d: boolean;
  activeWirs: string[];
  segments: StageSegmentBar[];
  bar?: ScheduleBarItem;
}

export interface ProjectScheduleEvaluation {
  todayIso: string;
  timelineStart: string;
  timelineFinish: string;
  totalTimelineDays: number;
  projectPlannedFinish: string;
  projectForecastFinish: string;
  projectSlippageDays: number;
  plannedOverallPercent: number;
  actualOverallPercent: number;
  scheduleVariancePercent: number;
  criticalPathCount: number;
  overdueCount: number;
  unscheduledCount: number;
  lookaheadCount: number;
  systemBars: Record<string, ScheduleBarItem>;
  componentBars: Record<string, ScheduleBarItem>;
  rows: ScheduleBarItem[];
  hierarchyRows: GanttHierarchyRow[];
  allGanttCollapseIds: string[];
  stageLinks: GanttStageLink[];
}

// --- WIR Register Data Types ---

export interface WirRecordItem {
  wirNumber: string;
  systemId: string;
  systemCode: string;
  systemName: string;
  componentId: string;
  componentCode: string;
  componentName: string;
  testId: string;
  testName: string;
  status: TestStatus;
  reviewCode: ReviewCode;
  testDate: string;
  note: string;
}

export interface WirPackageSummary {
  wirNumber: string;
  systemCodes: string[];
  primarySystemId: string;
  primaryComponentId: string;
  testDate: string;
  overallReviewCode: ReviewCode;
  items: WirRecordItem[];
  state: 'approved' | 'pending_reply' | 'rejected' | 'draft';
}

export interface WirRegisterSummary {
  records: WirRecordItem[];
  packages: WirPackageSummary[];
  totals: {
    totalPackages: number;
    totalTestsWithWir: number;
    approved: number;
    pendingReply: number;
    rejected: number;
    readyWithoutWir: number;
  };
}

function calcElapsedPlannedPercent(startIso: string, finishIso: string, todayIso: string): number {
  const total = Math.max(1, diffDays(startIso, finishIso));
  const elapsed = diffDays(startIso, todayIso);
  if (elapsed <= 0) return 0;
  if (elapsed >= total) return 100;
  return Math.round((elapsed / total) * 100);
}

function resolveComponentBaseline(
  comp: ComponentItem
): { start: string; finish: string; isUnscheduled: boolean } {
  // Check if tests themselves carry explicit planned dates
  const stageStarts = comp.tests
    .map((t) => t.plannedStart)
    .filter((d): d is string => Boolean(parseIsoDate(d)))
    .sort();
  const stageFinishes = comp.tests
    .map((t) => t.plannedFinish)
    .filter((d): d is string => Boolean(parseIsoDate(d)))
    .sort();

  const explicitStart = parseIsoDate(comp.plannedStart)
    ? comp.plannedStart!
    : stageStarts[0] ?? null;
  const explicitFinish = parseIsoDate(comp.plannedFinish)
    ? comp.plannedFinish!
    : stageFinishes[stageFinishes.length - 1] ?? null;

  if (explicitStart && explicitFinish) {
    const validFinish =
      diffDays(explicitStart, explicitFinish) >= 1 ? explicitFinish : addDays(explicitStart, 2);
    return { start: explicitStart, finish: validFinish, isUnscheduled: false };
  }

  if (explicitStart) {
    return {
      start: explicitStart,
      finish: addDays(explicitStart, Math.max(2, comp.tests.length * 2)),
      isUnscheduled: false,
    };
  }

  if (explicitFinish) {
    return {
      start: addDays(explicitFinish, -Math.max(2, comp.tests.length * 2)),
      finish: explicitFinish,
      isUnscheduled: false,
    };
  }

  // Honest scheduling: components with no explicit planned dates are unscheduled
  return { start: '', finish: '', isUnscheduled: true };
}

function resolveStageSegments(
  project: Project,
  comp: ComponentItem,
  compStart: string,
  compFinish: string,
  depEval: ProjectEvaluation
): StageSegmentBar[] {
  const ordered = [...comp.tests].sort((a, b) => a.order - b.order);
  if (ordered.length === 0) return [];

  const templates = project.setup.testTemplates[comp.typeId] ?? [];
  const totalDays = Math.max(ordered.length, diffDays(compStart, compFinish));
  let cursor = compStart;

  return ordered.map((test, idx) => {
    const color = getStageColor(test, templates, idx);
    const hasExplicitStart = Boolean(parseIsoDate(test.plannedStart));
    const hasExplicitFinish = Boolean(parseIsoDate(test.plannedFinish));

    let start: string;
    let finish: string;

    if (hasExplicitStart && hasExplicitFinish) {
      start = test.plannedStart!;
      finish =
        diffDays(start, test.plannedFinish!) >= 1 ? test.plannedFinish! : addDays(start, 1);
      cursor = finish;
    } else {
      const remainingSlots = ordered.length - idx;
      const remainingDays = Math.max(
        remainingSlots,
        diffDays(cursor, addDays(compStart, totalDays))
      );
      const slice =
        idx === ordered.length - 1
          ? Math.max(1, remainingDays)
          : Math.max(1, Math.round(remainingDays / remainingSlots));

      start = hasExplicitStart ? test.plannedStart! : cursor;
      finish = hasExplicitFinish ? test.plannedFinish! : addDays(start, slice);
      if (diffDays(start, finish) < 1) finish = addDays(start, 1);
      cursor = finish;
    }

    const tEval = depEval.tests[test.id];
    return {
      testId: test.id,
      templateId: test.templateId,
      systemId: comp.systemId,
      componentId: comp.id,
      name: test.name,
      order: test.order,
      color,
      status: test.status,
      reviewCode: test.reviewCode,
      wirNumber: test.wirNumber,
      start,
      finish,
      durationDays: Math.max(1, diffDays(start, finish)),
      isBlocked: Boolean(tEval?.isBlocked && test.status !== 'passed'),
    };
  });
}

function resolveSystemBaseline(
  sys: SystemItem,
  compBaselines: Map<string, { start: string; finish: string; isUnscheduled: boolean }>
): { start: string; finish: string; isUnscheduled: boolean } {
  const starts: string[] = [];
  const finishes: string[] = [];
  if (parseIsoDate(sys.plannedStart)) starts.push(sys.plannedStart!);
  if (parseIsoDate(sys.plannedFinish)) finishes.push(sys.plannedFinish!);

  for (const comp of sys.components) {
    const b = compBaselines.get(comp.id);
    if (b && !b.isUnscheduled && b.start && b.finish) {
      starts.push(b.start);
      finishes.push(b.finish);
    }
  }

  starts.sort();
  finishes.sort();

  if (starts.length === 0 && finishes.length === 0) {
    return { start: '', finish: '', isUnscheduled: true };
  }

  const start = starts[0] ?? addDays(finishes[0], -10);
  const finish = finishes[finishes.length - 1] ?? addDays(start, 10);
  return {
    start,
    finish: diffDays(start, finish) >= 1 ? finish : addDays(start, 5),
    isUnscheduled: false,
  };
}

/**
 * Evaluates full project schedule, per-stage segmented bars, 4-level collapsible Gantt hierarchy,
 * FS stage dependency connectors, forecast slippage propagation, and CPM Critical Path.
 */
export function evaluateProjectSchedule(
  project: Project,
  existingEval?: ProjectEvaluation,
  todayOverride?: string
): ProjectScheduleEvaluation {
  const todayIso = todayOverride ?? getTodayIso();
  const depEval = existingEval ?? evaluateProject(project);

  // 1. Resolve baseline dates for all components & systems (honest unscheduled tracking)
  const compBaselines = new Map<string, { start: string; finish: string; isUnscheduled: boolean }>();
  const sysBaselines = new Map<string, { start: string; finish: string; isUnscheduled: boolean }>();

  project.systems.forEach((sys) => {
    sys.components.forEach((comp) => {
      compBaselines.set(comp.id, resolveComponentBaseline(comp));
    });
    sysBaselines.set(sys.id, resolveSystemBaseline(sys, compBaselines));
  });

  // 2. Build system-to-system dependency graph (from depends on to)
  const sysPrereqs = new Map<string, string[]>();
  const sysSuccessors = new Map<string, string[]>();
  for (const sys of project.systems) {
    sysPrereqs.set(sys.id, []);
    sysSuccessors.set(sys.id, []);
  }
  for (const dep of project.dependencies) {
    if (dep.kind === 'blocking' && dep.from.kind === 'system' && dep.to.kind === 'system') {
      if (dep.from.systemId !== dep.to.systemId) {
        sysPrereqs.get(dep.from.systemId)?.push(dep.to.systemId);
        sysSuccessors.get(dep.to.systemId)?.push(dep.from.systemId);
      }
    }
  }

  // 3. Component forecast dates
  const compForecasts = new Map<string, { start: string; finish: string; slippage: number }>();
  for (const sys of project.systems) {
    for (const comp of sys.components) {
      const base = compBaselines.get(comp.id)!;
      if (base.isUnscheduled || !base.start || !base.finish) {
        compForecasts.set(comp.id, { start: '', finish: '', slippage: 0 });
        continue;
      }

      const cEval = depEval.components[comp.id];
      const complete = cEval?.isComplete ?? false;

      let forecastFinish = base.finish;
      if (!complete) {
        const hasFailure = comp.tests.some(
          (t) =>
            t.status === 'failed' ||
            t.status === 'retest' ||
            t.reviewCode === 'C' ||
            t.reviewCode === 'D'
        );
        const remainingTests = comp.tests.filter(
          (t) => t.required && t.status !== 'passed' && t.status !== 'na'
        ).length;
        const minNeededFinish = addDays(
          todayIso,
          Math.max(1, remainingTests + (hasFailure ? 2 : 0))
        );
        if (diffDays(base.finish, minNeededFinish) > 0) {
          forecastFinish = minNeededFinish;
        }
      }

      const slippage = Math.max(0, diffDays(base.finish, forecastFinish));
      compForecasts.set(comp.id, {
        start: base.start,
        finish: forecastFinish,
        slippage,
      });
    }
  }

  // 4. Forward pass on systems
  const sysForecasts = new Map<string, { start: string; finish: string; duration: number }>();
  for (const sys of project.systems) {
    const base = sysBaselines.get(sys.id)!;
    if (base.isUnscheduled || !base.start || !base.finish) {
      sysForecasts.set(sys.id, { start: '', finish: '', duration: 0 });
      continue;
    }
    const duration = Math.max(1, diffDays(base.start, base.finish));
    let maxCompFinish = base.finish;
    for (const comp of sys.components) {
      const cf = compForecasts.get(comp.id);
      if (cf && cf.finish && diffDays(maxCompFinish, cf.finish) > 0) {
        maxCompFinish = cf.finish;
      }
    }
    sysForecasts.set(sys.id, { start: base.start, finish: maxCompFinish, duration });
  }

  const nSys = project.systems.length;
  for (let iter = 0; iter < Math.max(1, nSys); iter++) {
    for (const sys of project.systems) {
      const prereqs = sysPrereqs.get(sys.id) ?? [];
      const cur = sysForecasts.get(sys.id)!;
      if (!cur.finish) continue;
      for (const prereqId of prereqs) {
        const prereqEv = depEval.systems[prereqId];
        const prereqF = sysForecasts.get(prereqId);
        if (!prereqF || !prereqF.finish) continue;
        if (!prereqEv?.isComplete) {
          const minDepFinish = addDays(prereqF.finish, 2);
          if (diffDays(cur.finish, minDepFinish) > 0) {
            const shift = diffDays(cur.finish, minDepFinish);
            cur.finish = minDepFinish;
            for (const comp of sys.components) {
              const cEval = depEval.components[comp.id];
              const cf = compForecasts.get(comp.id);
              const baseC = compBaselines.get(comp.id)!;
              if (
                cf &&
                cf.finish &&
                !baseC.isUnscheduled &&
                !cEval?.isComplete &&
                diffDays(cf.finish, minDepFinish) > 0
              ) {
                const newFin = addDays(
                  cf.finish,
                  Math.min(shift, diffDays(cf.finish, minDepFinish))
                );
                cf.finish = newFin;
                cf.slippage = Math.max(0, diffDays(baseC.finish, newFin));
              }
            }
          }
        }
      }
    }
  }

  // 5. CPM Backward Pass
  const allPlannedFinishes = Array.from(sysBaselines.values())
    .map((b) => b.finish)
    .filter(Boolean)
    .sort();
  const allForecastFinishes = Array.from(sysForecasts.values())
    .map((f) => f.finish)
    .filter(Boolean)
    .sort();
  const projectPlannedFinish = allPlannedFinishes[allPlannedFinishes.length - 1] ?? '';
  const projectForecastFinish =
    allForecastFinishes[allForecastFinishes.length - 1] ?? projectPlannedFinish;
  const projectSlippageDays =
    projectPlannedFinish && projectForecastFinish
      ? Math.max(0, diffDays(projectPlannedFinish, projectForecastFinish))
      : 0;

  const sysLateFinish = new Map<string, string>();
  for (const sys of project.systems) {
    sysLateFinish.set(sys.id, projectForecastFinish);
  }
  if (projectForecastFinish) {
    for (let iter = 0; iter < Math.max(1, nSys); iter++) {
      for (const sys of project.systems) {
        const succs = sysSuccessors.get(sys.id) ?? [];
        if (succs.length === 0) continue;
        let earliestSuccLateStart = projectForecastFinish;
        for (const succId of succs) {
          const succLF = sysLateFinish.get(succId) ?? projectForecastFinish;
          if (!succLF) continue;
          const succDur = sysForecasts.get(succId)?.duration ?? 1;
          const succLS = addDays(succLF, -Math.min(2, succDur));
          if (diffDays(succLS, earliestSuccLateStart) > 0) {
            earliestSuccLateStart = succLS;
          }
        }
        sysLateFinish.set(sys.id, earliestSuccLateStart);
      }
    }
  }

  // 6. Assemble ScheduleBarItems (with StageSegmentBars)
  const systemBars: Record<string, ScheduleBarItem> = {};
  const componentBars: Record<string, ScheduleBarItem> = {};
  const rows: ScheduleBarItem[] = [];
  const lookaheadEnd = addDays(todayIso, 14);

  const sysCodeById = new Map(project.systems.map((s) => [s.id, s.code]));

  let criticalPathCount = 0;
  let overdueCount = 0;
  let unscheduledCount = 0;
  let lookaheadCount = 0;
  let plannedPctSum = 0;
  let scheduledSysCount = 0;

  for (const sys of project.systems) {
    const base = sysBaselines.get(sys.id)!;
    const fc = sysForecasts.get(sys.id)!;
    const ev = depEval.systems[sys.id];

    const sysUnscheduled = base.isUnscheduled || !base.start || !base.finish;
    const slippageDays = sysUnscheduled ? 0 : Math.max(0, diffDays(base.finish, fc.finish));
    const lateFinish = sysLateFinish.get(sys.id) || projectForecastFinish;
    const totalFloatDays =
      sysUnscheduled || !lateFinish ? 0 : Math.max(0, diffDays(fc.finish, lateFinish));
    const isCriticalPath = sysUnscheduled
      ? false
      : totalFloatDays <= 0 ||
        ((sysSuccessors.get(sys.id)?.length ?? 0) > 0 && slippageDays > 0) ||
        (Boolean(projectForecastFinish) && diffDays(fc.finish, projectForecastFinish) <= 1);

    const plannedPercent = sysUnscheduled
      ? 0
      : calcElapsedPlannedPercent(base.start, base.finish, todayIso);
    if (!sysUnscheduled) {
      plannedPctSum += plannedPercent;
      scheduledSysCount += 1;
    }

    const sysWirs = Array.from(
      new Set(sys.components.flatMap((c) => c.tests.map((t) => t.wirNumber).filter(Boolean)))
    );

    const isOverdue = !sysUnscheduled && !ev.isComplete && diffDays(todayIso, base.finish) < 0;
    const inLookahead14d =
      !sysUnscheduled &&
      !ev.isComplete &&
      diffDays(todayIso, fc.finish) >= -3 &&
      diffDays(fc.start, lookaheadEnd) >= 0;

    const depCodes = (sysPrereqs.get(sys.id) ?? [])
      .map((id) => sysCodeById.get(id) ?? '')
      .filter(Boolean);

    const sysBar: ScheduleBarItem = {
      id: `bar_sys_${sys.id}`,
      kind: 'system',
      systemId: sys.id,
      systemCode: sys.code,
      code: sys.code,
      name: sys.name,
      plannedStart: base.start,
      plannedFinish: base.finish,
      forecastStart: fc.start,
      forecastFinish: fc.finish,
      durationDays: sysUnscheduled ? 0 : Math.max(1, diffDays(base.start, base.finish)),
      slippageDays,
      totalFloatDays,
      isCriticalPath,
      isBlocked: ev.isBlocked,
      blockerSummary: ev.blockers[0]?.reason,
      isOverdue,
      isUnscheduled: sysUnscheduled,
      inLookahead14d,
      plannedPercent,
      actualPercent: ev.overallPercent,
      activeWirs: sysWirs,
      dependencySystemCodes: depCodes,
      segments: [],
    };

    systemBars[sys.id] = sysBar;
    rows.push(sysBar);

    for (const comp of sys.components) {
      const cBase = compBaselines.get(comp.id)!;
      const cFc = compForecasts.get(comp.id)!;
      const cEval = depEval.components[comp.id];
      const cWirs = Array.from(new Set(comp.tests.map((t) => t.wirNumber).filter(Boolean)));
      const cUnscheduled = cBase.isUnscheduled || !cBase.start || !cBase.finish;

      if (cUnscheduled) {
        unscheduledCount += 1;
        const compBar: ScheduleBarItem = {
          id: `bar_comp_${comp.id}`,
          kind: 'component',
          systemId: sys.id,
          systemCode: sys.code,
          componentId: comp.id,
          code: comp.code,
          name: comp.name,
          parentId: comp.parentId,
          plannedStart: '',
          plannedFinish: '',
          forecastStart: '',
          forecastFinish: '',
          durationDays: 0,
          slippageDays: 0,
          totalFloatDays: 0,
          isCriticalPath: false,
          isBlocked: cEval.isBlocked,
          blockerSummary: cEval.blockers[0]?.reason,
          isOverdue: false,
          isUnscheduled: true,
          inLookahead14d: false,
          plannedPercent: 0,
          actualPercent: cEval.testPercent,
          activeWirs: cWirs,
          dependencySystemCodes: [],
          segments: [],
        };
        componentBars[comp.id] = compBar;
        rows.push(compBar);
        continue;
      }

      const cOverdue = !cEval.isComplete && diffDays(todayIso, cBase.finish) < 0;
      const cCritical =
        (isCriticalPath &&
          !cEval.isComplete &&
          (cFc.slippage > 0 || (Boolean(fc.finish) && diffDays(cFc.finish, fc.finish) <= 1))) ||
        cOverdue;
      const cLookahead =
        !cEval.isComplete &&
        ((diffDays(todayIso, cFc.finish) >= -2 && diffDays(cFc.finish, lookaheadEnd) >= 0) ||
          comp.tests.some(
            (t) =>
              (t.status === 'invited' || t.status === 'in_progress') &&
              Boolean(parseIsoDate(t.testDate)) &&
              diffDays(todayIso, t.testDate) >= 0 &&
              diffDays(t.testDate, lookaheadEnd) >= 0
          ));

      if (cCritical) criticalPathCount += 1;
      if (cOverdue) overdueCount += 1;
      if (cLookahead) lookaheadCount += 1;

      const segments = resolveStageSegments(project, comp, cBase.start, cBase.finish, depEval);
      const segStarts = segments.map((s) => s.start).filter(Boolean).sort();
      const segFinishes = segments.map((s) => s.finish).filter(Boolean).sort();
      const effStart = segStarts[0] ?? cBase.start;
      const effFinish = segFinishes[segFinishes.length - 1] ?? cBase.finish;

      const compBar: ScheduleBarItem = {
        id: `bar_comp_${comp.id}`,
        kind: 'component',
        systemId: sys.id,
        systemCode: sys.code,
        componentId: comp.id,
        code: comp.code,
        name: comp.name,
        parentId: comp.parentId,
        plannedStart: effStart,
        plannedFinish: effFinish,
        forecastStart: cFc.start,
        forecastFinish: diffDays(effFinish, cFc.finish) > 0 ? cFc.finish : effFinish,
        durationDays: Math.max(1, diffDays(effStart, effFinish)),
        slippageDays: cFc.slippage,
        totalFloatDays: cCritical ? 0 : Math.max(1, diffDays(cFc.finish, fc.finish || effFinish)),
        isCriticalPath: cCritical,
        isBlocked: cEval.isBlocked,
        blockerSummary: cEval.blockers[0]?.reason,
        isOverdue: cOverdue,
        isUnscheduled: false,
        inLookahead14d: cLookahead,
        plannedPercent: calcElapsedPlannedPercent(effStart, effFinish, todayIso),
        actualPercent: cEval.testPercent,
        activeWirs: cWirs,
        dependencySystemCodes: [],
        segments,
      };

      componentBars[comp.id] = compBar;
      rows.push(compBar);
    }
  }

  // 7. Build 4-Level Collapsible Gantt Hierarchy Rows (System → Panel → Circuit → Cable/Device)
  const hierarchyRows: GanttHierarchyRow[] = [];
  const allGanttCollapseIds: string[] = [];

  for (const sys of project.systems) {
    const sysBar = systemBars[sys.id];
    const sysCollapseId = `g_sys:${sys.id}`;
    allGanttCollapseIds.push(sysCollapseId);

    hierarchyRows.push({
      id: `grow_sys_${sys.id}`,
      rowType: 'system',
      depth: 0,
      collapseId: sysCollapseId,
      ancestorCollapseIds: [],
      systemId: sys.id,
      code: sys.code,
      name: sys.name,
      plannedStart: sysBar.plannedStart,
      plannedFinish: sysBar.plannedFinish,
      forecastFinish: sysBar.forecastFinish,
      durationDays: sysBar.durationDays,
      slippageDays: sysBar.slippageDays,
      actualPercent: sysBar.actualPercent,
      isCriticalPath: sysBar.isCriticalPath,
      isBlocked: sysBar.isBlocked,
      isOverdue: sysBar.isOverdue,
      isUnscheduled: sysBar.isUnscheduled,
      inLookahead14d: sysBar.inLookahead14d,
      activeWirs: sysBar.activeWirs,
      segments: [],
      bar: sysBar,
    });

    const tree = buildSystemHierarchy(project, sys);

    for (const panel of tree.panels) {
      const panelCollapseId = `g_${panel.id}`;
      allGanttCollapseIds.push(panelCollapseId);

      const panelCompBar = panel.panelComponent ? componentBars[panel.panelComponent.id] : undefined;
      const panelChildBars: ScheduleBarItem[] = [];
      if (panelCompBar) panelChildBars.push(panelCompBar);
      for (const ckt of panel.circuits) {
        if (ckt.loopComponent && componentBars[ckt.loopComponent.id]) {
          panelChildBars.push(componentBars[ckt.loopComponent.id]);
        }
        for (const c of ckt.cables) {
          if (componentBars[c.id]) panelChildBars.push(componentBars[c.id]);
        }
        for (const d of ckt.devices) {
          if (componentBars[d.id]) panelChildBars.push(componentBars[d.id]);
        }
      }

      const pStarts = panelChildBars.map((b) => b.plannedStart).filter(Boolean).sort();
      const pFinishes = panelChildBars.map((b) => b.plannedFinish).filter(Boolean).sort();
      const pForecasts = panelChildBars.map((b) => b.forecastFinish).filter(Boolean).sort();
      const pStart = pStarts[0] ?? sysBar.plannedStart;
      const pFinish = pFinishes[pFinishes.length - 1] ?? sysBar.plannedFinish;
      const pForecast = pForecasts[pForecasts.length - 1] ?? pFinish;
      const pUnscheduled = !pStart || !pFinish;
      const pPct =
        panel.totalTests > 0 ? Math.round((panel.passedTests / panel.totalTests) * 100) : 0;

      hierarchyRows.push({
        id: `grow_${panel.id}`,
        rowType: 'panel',
        depth: 1,
        collapseId: panelCollapseId,
        ancestorCollapseIds: [sysCollapseId],
        sectionTag: 'لوحة',
        systemId: sys.id,
        componentId: panel.panelComponent?.id,
        code: panel.code,
        name: panel.name,
        plannedStart: pStart,
        plannedFinish: pFinish,
        forecastFinish: pForecast,
        durationDays: pUnscheduled ? 0 : Math.max(1, diffDays(pStart, pFinish)),
        slippageDays: pUnscheduled ? 0 : Math.max(0, diffDays(pFinish, pForecast)),
        actualPercent: pPct,
        isCriticalPath: panelChildBars.some((b) => b.isCriticalPath),
        isBlocked: panelCompBar?.isBlocked ?? false,
        isOverdue: panelChildBars.some((b) => b.isOverdue),
        isUnscheduled: pUnscheduled,
        inLookahead14d: panelChildBars.some((b) => b.inLookahead14d),
        activeWirs: panelCompBar?.activeWirs ?? [],
        segments: panelCompBar?.segments ?? [],
        bar: panelCompBar,
      });

      for (const ckt of panel.circuits) {
        const cktCollapseId = `g_${ckt.id}`;
        allGanttCollapseIds.push(cktCollapseId);

        const cktLoopBar = ckt.loopComponent ? componentBars[ckt.loopComponent.id] : undefined;
        const cktChildBars: ScheduleBarItem[] = [
          ...(cktLoopBar ? [cktLoopBar] : []),
          ...ckt.cables.map((c) => componentBars[c.id]).filter(Boolean),
          ...ckt.devices.map((d) => componentBars[d.id]).filter(Boolean),
        ];

        const cStarts = cktChildBars.map((b) => b.plannedStart).filter(Boolean).sort();
        const cFinishes = cktChildBars.map((b) => b.plannedFinish).filter(Boolean).sort();
        const cForecasts = cktChildBars.map((b) => b.forecastFinish).filter(Boolean).sort();
        const cStart = cStarts[0] ?? pStart;
        const cFinish = cFinishes[cFinishes.length - 1] ?? pFinish;
        const cForecast = cForecasts[cForecasts.length - 1] ?? cFinish;
        const cUnscheduled = !cStart || !cFinish;
        const cPct = ckt.totalTests > 0 ? Math.round((ckt.passedTests / ckt.totalTests) * 100) : 0;

        hierarchyRows.push({
          id: `grow_${ckt.id}`,
          rowType: 'circuit',
          depth: 2,
          collapseId: cktCollapseId,
          ancestorCollapseIds: [sysCollapseId, panelCollapseId],
          sectionTag: 'دائرة',
          systemId: sys.id,
          componentId: ckt.loopComponent?.id,
          code: ckt.code,
          name: ckt.name,
          plannedStart: cStart,
          plannedFinish: cFinish,
          forecastFinish: cForecast,
          durationDays: cUnscheduled ? 0 : Math.max(1, diffDays(cStart, cFinish)),
          slippageDays: cUnscheduled ? 0 : Math.max(0, diffDays(cFinish, cForecast)),
          actualPercent: cPct,
          isCriticalPath: cktChildBars.some((b) => b.isCriticalPath),
          isBlocked: cktLoopBar?.isBlocked ?? false,
          isOverdue: cktChildBars.some((b) => b.isOverdue),
          isUnscheduled: cUnscheduled,
          inLookahead14d: cktChildBars.some((b) => b.inLookahead14d),
          activeWirs: cktLoopBar?.activeWirs ?? [],
          segments: cktLoopBar?.segments ?? [],
          bar: cktLoopBar,
        });

        // Cables inside Circuit
        for (const cbl of ckt.cables) {
          const b = componentBars[cbl.id];
          if (!b) continue;
          hierarchyRows.push({
            id: `grow_comp_${cbl.id}`,
            rowType: 'component',
            depth: 3,
            ancestorCollapseIds: [sysCollapseId, panelCollapseId, cktCollapseId],
            sectionTag: 'الكيبل',
            systemId: sys.id,
            componentId: cbl.id,
            code: b.code,
            name: b.name,
            plannedStart: b.plannedStart,
            plannedFinish: b.plannedFinish,
            forecastFinish: b.forecastFinish,
            durationDays: b.durationDays,
            slippageDays: b.slippageDays,
            actualPercent: b.actualPercent,
            isCriticalPath: b.isCriticalPath,
            isBlocked: b.isBlocked,
            isOverdue: b.isOverdue,
            isUnscheduled: b.isUnscheduled,
            inLookahead14d: b.inLookahead14d,
            activeWirs: b.activeWirs,
            segments: b.segments,
            bar: b,
          });
        }

        // Devices inside Circuit
        for (const dev of ckt.devices) {
          const b = componentBars[dev.id];
          if (!b) continue;
          hierarchyRows.push({
            id: `grow_comp_${dev.id}`,
            rowType: 'component',
            depth: 3,
            ancestorCollapseIds: [sysCollapseId, panelCollapseId, cktCollapseId],
            sectionTag: 'الأجهزة',
            systemId: sys.id,
            componentId: dev.id,
            code: b.code,
            name: b.name,
            plannedStart: b.plannedStart,
            plannedFinish: b.plannedFinish,
            forecastFinish: b.forecastFinish,
            durationDays: b.durationDays,
            slippageDays: b.slippageDays,
            actualPercent: b.actualPercent,
            isCriticalPath: b.isCriticalPath,
            isBlocked: b.isBlocked,
            isOverdue: b.isOverdue,
            isUnscheduled: b.isUnscheduled,
            inLookahead14d: b.inLookahead14d,
            activeWirs: b.activeWirs,
            segments: b.segments,
            bar: b,
          });
        }
      }
    }

    // Bulk items under system
    for (const blk of tree.bulkItems) {
      const b = componentBars[blk.id];
      if (!b) continue;
      hierarchyRows.push({
        id: `grow_comp_${blk.id}`,
        rowType: 'component',
        depth: 1,
        ancestorCollapseIds: [sysCollapseId],
        sectionTag: 'كمية',
        systemId: sys.id,
        componentId: blk.id,
        code: b.code,
        name: b.name,
        plannedStart: b.plannedStart,
        plannedFinish: b.plannedFinish,
        forecastFinish: b.forecastFinish,
        durationDays: b.durationDays,
        slippageDays: b.slippageDays,
        actualPercent: b.actualPercent,
        isCriticalPath: b.isCriticalPath,
        isBlocked: b.isBlocked,
        isOverdue: b.isOverdue,
        isUnscheduled: b.isUnscheduled,
        inLookahead14d: b.inLookahead14d,
        activeWirs: b.activeWirs,
        segments: b.segments,
        bar: b,
      });
    }
  }

  // 8. Extract Finish-to-Start (FS) stage-to-stage connector arrows
  const stageLinks: GanttStageLink[] = [];
  for (const dep of project.dependencies) {
    if (
      dep.from.kind === 'test' &&
      dep.to.kind === 'test' &&
      dep.from.testId &&
      dep.from.componentId &&
      dep.to.testId &&
      dep.to.componentId
    ) {
      stageLinks.push({
        ruleId: dep.id,
        predecessorTestId: dep.to.testId,
        predecessorComponentId: dep.to.componentId,
        successorTestId: dep.from.testId,
        successorComponentId: dep.from.componentId,
        note: dep.note,
      });
    }
  }

  // Timeline global bounds (filter out empty unscheduled strings)
  const allStarts = rows
    .flatMap((r) => [r.plannedStart, ...r.segments.map((s) => s.start)])
    .filter((d) => Boolean(parseIsoDate(d)))
    .concat([todayIso])
    .sort();
  const allEnds = rows
    .flatMap((r) => [r.plannedFinish, r.forecastFinish, ...r.segments.map((s) => s.finish)])
    .filter((d) => Boolean(parseIsoDate(d)))
    .concat([todayIso])
    .sort();

  const timelineStart = addDays(allStarts[0] ?? todayIso, -3);
  const timelineFinish = addDays(allEnds[allEnds.length - 1] ?? addDays(todayIso, 14), 5);
  const totalTimelineDays = Math.max(14, diffDays(timelineStart, timelineFinish));

  const plannedOverallPercent =
    scheduledSysCount > 0 ? Math.round(plannedPctSum / scheduledSysCount) : 0;
  const actualOverallPercent = depEval.totals.overallPercent;

  return {
    todayIso,
    timelineStart,
    timelineFinish,
    totalTimelineDays,
    projectPlannedFinish,
    projectForecastFinish,
    projectSlippageDays,
    plannedOverallPercent,
    actualOverallPercent,
    scheduleVariancePercent: actualOverallPercent - plannedOverallPercent,
    criticalPathCount,
    overdueCount,
    unscheduledCount,
    lookaheadCount,
    systemBars,
    componentBars,
    rows,
    hierarchyRows,
    allGanttCollapseIds,
    stageLinks,
  };
}

/**
 * Updates a single stage's start/finish dates and automatically cascades Finish-to-Start (FS)
 * schedule shifts to downstream linked stages (both explicit FS DependencyRules and sequential
 * stages within the same component). Preserves durations of shifted downstream stages and guards
 * against cycles.
 */
export function cascadeTestDateChange(
  project: Project,
  systemId: string,
  componentId: string,
  testId: string,
  newStart: string,
  newFinish: string
): Project {
  const next: Project = structuredClone(project);
  const validFinish = diffDays(newStart, newFinish) >= 1 ? newFinish : addDays(newStart, 1);

  // Build quick lookup map of all tests & parent components
  const testLookup = new Map<
    string,
    { sys: SystemItem; comp: ComponentItem; test: ComponentTest }
  >();
  for (const sys of next.systems) {
    for (const comp of sys.components) {
      // Ensure every stage has baseline dates before cascading
      const fallbackBase = resolveComponentBaseline(comp);
      const ordered = [...comp.tests].sort((a, b) => a.order - b.order);
      let cursor = fallbackBase.start || sys.plannedStart || getTodayIso();
      for (const t of ordered) {
        if (!parseIsoDate(t.plannedStart) || !parseIsoDate(t.plannedFinish)) {
          t.plannedStart = t.plannedStart && parseIsoDate(t.plannedStart) ? t.plannedStart : cursor;
          t.plannedFinish =
            t.plannedFinish && parseIsoDate(t.plannedFinish)
              ? t.plannedFinish
              : addDays(t.plannedStart, 2);
        }
        cursor = t.plannedFinish!;
        testLookup.set(t.id, { sys, comp, test: t });
      }
    }
  }

  const root = testLookup.get(testId);
  if (!root || root.comp.id !== componentId || root.sys.id !== systemId) {
    return next;
  }

  // Apply primary change
  root.test.plannedStart = newStart;
  root.test.plannedFinish = validFinish;
  root.comp.dirty = true;

  // Build FS adjacency list: predecessorTestId -> successorTestId[]
  const fsSuccessors = new Map<string, string[]>();
  const addEdge = (predId: string, succId: string) => {
    if (predId === succId) return;
    const list = fsSuccessors.get(predId) ?? [];
    if (!list.includes(succId)) list.push(succId);
    fsSuccessors.set(predId, list);
  };

  // 1. Explicit test-to-test blocking dependencies (dep.to = predecessor, dep.from = successor)
  for (const dep of next.dependencies) {
    if (
      dep.kind === 'blocking' &&
      dep.from.kind === 'test' &&
      dep.to.kind === 'test' &&
      dep.from.testId &&
      dep.to.testId
    ) {
      addEdge(dep.to.testId, dep.from.testId);
    }
  }

  // 2. Intra-component sequential stages (requiresPrevious)
  for (const sys of next.systems) {
    for (const comp of sys.components) {
      const tpls = next.setup.testTemplates[comp.typeId] ?? [];
      const ordered = [...comp.tests].sort((a, b) => a.order - b.order);
      for (let i = 1; i < ordered.length; i++) {
        const prevT = ordered[i - 1];
        const currT = ordered[i];
        const tpl = tpls.find((x) => x.id === currT.templateId);
        if (tpl ? tpl.requiresPrevious : true) {
          addEdge(prevT.id, currT.id);
        }
      }
    }
  }

  // BFS Finish-to-Start cascade with safety iteration cap
  const queue: string[] = [testId];
  const touchedCompIds = new Set<string>([root.comp.id]);
  let guard = 0;
  const MAX_STEPS = 5000;

  while (queue.length > 0 && guard < MAX_STEPS) {
    guard += 1;
    const predId = queue.shift()!;
    const predEntry = testLookup.get(predId);
    if (!predEntry || !predEntry.test.plannedFinish) continue;

    const predFinish = predEntry.test.plannedFinish;
    const succs = fsSuccessors.get(predId) ?? [];

    for (const succId of succs) {
      const succEntry = testLookup.get(succId);
      if (!succEntry || !succEntry.test.plannedStart || !succEntry.test.plannedFinish) continue;

      if (diffDays(succEntry.test.plannedStart, predFinish) > 0) {
        const dur = Math.max(1, diffDays(succEntry.test.plannedStart, succEntry.test.plannedFinish));
        succEntry.test.plannedStart = predFinish;
        succEntry.test.plannedFinish = addDays(predFinish, dur);
        succEntry.comp.dirty = true;
        touchedCompIds.add(succEntry.comp.id);
        queue.push(succId);
      }
    }
  }

  // Recompute plannedStart / plannedFinish on all touched components
  for (const sys of next.systems) {
    for (const comp of sys.components) {
      if (!touchedCompIds.has(comp.id)) continue;
      const starts = comp.tests
        .map((t) => t.plannedStart)
        .filter((d): d is string => Boolean(parseIsoDate(d)))
        .sort();
      const finishes = comp.tests
        .map((t) => t.plannedFinish)
        .filter((d): d is string => Boolean(parseIsoDate(d)))
        .sort();
      if (starts.length > 0) comp.plannedStart = starts[0];
      if (finishes.length > 0) comp.plannedFinish = finishes[finishes.length - 1];
    }
  }

  return next;
}

/**
 * Extracts a centralized WIR Register grouped by WIR number and flat test-level records.
 */
export function extractWirRegister(
  project: Project,
  existingEval?: ProjectEvaluation
): WirRegisterSummary {
  const depEval = existingEval ?? evaluateProject(project);
  const records: WirRecordItem[] = [];

  for (const sys of project.systems) {
    for (const comp of sys.components) {
      for (const test of comp.tests) {
        if (!test.wirNumber.trim()) continue;
        records.push({
          wirNumber: test.wirNumber.trim(),
          systemId: sys.id,
          systemCode: sys.code,
          systemName: sys.name,
          componentId: comp.id,
          componentCode: comp.code,
          componentName: comp.name,
          testId: test.id,
          testName: test.name,
          status: test.status,
          reviewCode: test.reviewCode,
          testDate: test.testDate,
          note: test.note,
        });
      }
    }
  }

  const pkgMap = new Map<string, WirRecordItem[]>();
  for (const rec of records) {
    const key = rec.wirNumber.toUpperCase();
    const list = pkgMap.get(key) ?? [];
    list.push(rec);
    pkgMap.set(key, list);
  }

  const packages: WirPackageSummary[] = [];
  let approved = 0;
  let pendingReply = 0;
  let rejected = 0;

  for (const items of pkgMap.values()) {
    const first = items[0];
    const hasReject = items.some(
      (i) =>
        i.reviewCode === 'C' ||
        i.reviewCode === 'D' ||
        i.status === 'failed' ||
        i.status === 'retest'
    );
    const allApproved = items.every(
      (i) => i.reviewCode === 'A' || i.reviewCode === 'B' || i.status === 'passed'
    );
    const isPending = items.some((i) => i.status === 'invited' || i.status === 'done');

    let state: WirPackageSummary['state'] = 'draft';
    if (hasReject) {
      state = 'rejected';
      rejected += 1;
    } else if (allApproved) {
      state = 'approved';
      approved += 1;
    } else if (isPending) {
      state = 'pending_reply';
      pendingReply += 1;
    }

    const reviewPriority: ReviewCode[] = ['D', 'C', 'B', 'A', ''];
    const overallReviewCode =
      reviewPriority.find((code) => code && items.some((i) => i.reviewCode === code)) ?? '';

    const dates = items.map((i) => i.testDate).filter(Boolean).sort();

    packages.push({
      wirNumber: first.wirNumber,
      systemCodes: Array.from(new Set(items.map((i) => i.systemCode))),
      primarySystemId: first.systemId,
      primaryComponentId: first.componentId,
      testDate: dates[dates.length - 1] ?? '',
      overallReviewCode,
      items,
      state,
    });
  }

  packages.sort(
    (a, b) =>
      (b.testDate || '').localeCompare(a.testDate || '') || b.wirNumber.localeCompare(a.wirNumber)
  );

  return {
    records,
    packages,
    totals: {
      totalPackages: packages.length,
      totalTestsWithWir: records.length,
      approved,
      pendingReply,
      rejected,
      readyWithoutWir: depEval.readyToInvite.length,
    },
  };
}
