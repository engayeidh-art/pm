import { ComponentItem, ComponentTest, Project, ReviewCode, SystemItem, TestStatus } from '../types';
import { evaluateProject, ProjectEvaluation } from './dependencies';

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

// --- Schedule & Critical Path Data Types ---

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
  isUnscheduled: boolean;
  dateSource: 'explicit' | 'derived' | 'unscheduled';
  durationDays: number;
  slippageDays: number;
  totalFloatDays: number;
  isCriticalPath: boolean;
  isBlocked: boolean;
  blockerSummary?: string;
  isOverdue: boolean;
  inLookahead14d: boolean;
  plannedPercent: number;
  actualPercent: number;
  activeWirs: string[];
  dependencySystemCodes: string[];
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
  lookaheadCount: number;
  unscheduledCount: number;
  systemBars: Record<string, ScheduleBarItem>;
  componentBars: Record<string, ScheduleBarItem>;
  rows: ScheduleBarItem[];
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
): { start: string; finish: string; isUnscheduled: boolean; dateSource: 'explicit' | 'derived' | 'unscheduled' } {
  const explicitStart = parseIsoDate(comp.plannedStart) ? comp.plannedStart! : null;
  const explicitFinish = parseIsoDate(comp.plannedFinish) ? comp.plannedFinish! : null;

  if (explicitStart && explicitFinish) {
    const validFinish = diffDays(explicitStart, explicitFinish) >= 1 ? explicitFinish : addDays(explicitStart, 1);
    return { start: explicitStart, finish: validFinish, isUnscheduled: false, dateSource: 'explicit' };
  }
  if (explicitStart) {
    return { start: explicitStart, finish: addDays(explicitStart, 2), isUnscheduled: false, dateSource: 'explicit' };
  }
  if (explicitFinish) {
    return { start: addDays(explicitFinish, -2), finish: explicitFinish, isUnscheduled: false, dateSource: 'explicit' };
  }

  // Honest scheduling: do NOT fabricate baseline dates when none exist
  return { start: '', finish: '', isUnscheduled: true, dateSource: 'unscheduled' };
}

function resolveSystemBaseline(
  sys: SystemItem,
  compBaselines: Map<string, { start: string; finish: string; isUnscheduled: boolean; dateSource: 'explicit' | 'derived' | 'unscheduled' }>
): { start: string; finish: string; isUnscheduled: boolean; dateSource: 'explicit' | 'derived' | 'unscheduled' } {
  const starts: string[] = [];
  const finishes: string[] = [];
  const hasExplicitSys = Boolean(parseIsoDate(sys.plannedStart) || parseIsoDate(sys.plannedFinish));
  if (parseIsoDate(sys.plannedStart)) starts.push(sys.plannedStart!);
  if (parseIsoDate(sys.plannedFinish)) finishes.push(sys.plannedFinish!);

  for (const comp of sys.components) {
    const b = compBaselines.get(comp.id);
    if (b && !b.isUnscheduled) {
      starts.push(b.start);
      finishes.push(b.finish);
    }
  }

  if (starts.length === 0 && finishes.length === 0) {
    return { start: '', finish: '', isUnscheduled: true, dateSource: 'unscheduled' };
  }

  starts.sort();
  finishes.sort();

  const start = starts[0] ?? addDays(finishes[0], -5);
  const finish = finishes[finishes.length - 1] ?? addDays(start, 5);
  return {
    start,
    finish: diffDays(start, finish) >= 1 ? finish : addDays(start, 1),
    isUnscheduled: false,
    dateSource: hasExplicitSys ? 'explicit' : 'derived',
  };
}

/**
 * Evaluates full project schedule, forecast slippage propagation across blocking dependencies,
 * CPM Critical Path & Total Float, and 14-day Lookahead window.
 */
export function evaluateProjectSchedule(
  project: Project,
  existingEval?: ProjectEvaluation,
  todayOverride?: string
): ProjectScheduleEvaluation {
  const todayIso = todayOverride ?? getTodayIso();
  const depEval = existingEval ?? evaluateProject(project);

  // 1. Resolve baseline dates for all components & systems (honest: no fabricated dates)
  const compBaselines = new Map<
    string,
    { start: string; finish: string; isUnscheduled: boolean; dateSource: 'explicit' | 'derived' | 'unscheduled' }
  >();
  const sysBaselines = new Map<
    string,
    { start: string; finish: string; isUnscheduled: boolean; dateSource: 'explicit' | 'derived' | 'unscheduled' }
  >();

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

  // 3. Component forecast dates (only for scheduled components)
  const compForecasts = new Map<string, { start: string; finish: string; slippage: number }>();
  for (const sys of project.systems) {
    for (const comp of sys.components) {
      const base = compBaselines.get(comp.id)!;
      if (base.isUnscheduled) {
        compForecasts.set(comp.id, { start: '', finish: '', slippage: 0 });
        continue;
      }
      const cEval = depEval.components[comp.id];
      const complete = cEval?.isComplete ?? false;

      let forecastFinish = base.finish;
      if (!complete) {
        const hasFailure = comp.tests.some(
          (t) => t.status === 'failed' || t.status === 'retest' || t.reviewCode === 'C' || t.reviewCode === 'D'
        );
        const remainingTests = comp.tests.filter(
          (t) => t.required && t.status !== 'passed' && t.status !== 'na'
        ).length;
        const minNeededFinish = addDays(todayIso, Math.max(1, remainingTests + (hasFailure ? 2 : 0)));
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

  // 4. Forward pass on systems (respecting cross-system dependencies, skipping unscheduled)
  const sysForecasts = new Map<string, { start: string; finish: string; duration: number }>();
  for (const sys of project.systems) {
    const base = sysBaselines.get(sys.id)!;
    if (base.isUnscheduled) {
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

  // Relax cross-system dependency chains (Bellman-Ford style up to N iterations; safe even if unordered)
  const nSys = project.systems.length;
  for (let iter = 0; iter < Math.max(1, nSys); iter++) {
    for (const sys of project.systems) {
      const base = sysBaselines.get(sys.id)!;
      if (base.isUnscheduled) continue;
      const prereqs = sysPrereqs.get(sys.id) ?? [];
      const cur = sysForecasts.get(sys.id)!;
      for (const prereqId of prereqs) {
        const prereqEv = depEval.systems[prereqId];
        const prereqBase = sysBaselines.get(prereqId);
        const prereqF = sysForecasts.get(prereqId);
        if (!prereqF || prereqBase?.isUnscheduled || !prereqF.finish) continue;
        // If prerequisite system is not yet complete, dependent system cannot finish before prereq finishes + 2 days
        if (!prereqEv?.isComplete) {
          const minDepFinish = addDays(prereqF.finish, 2);
          if (diffDays(cur.finish, minDepFinish) > 0) {
            const shift = diffDays(cur.finish, minDepFinish);
            cur.finish = minDepFinish;
            // Propagate system slippage into incomplete scheduled components of this dependent system
            for (const comp of sys.components) {
              const baseC = compBaselines.get(comp.id)!;
              if (baseC.isUnscheduled) continue;
              const cEval = depEval.components[comp.id];
              const cf = compForecasts.get(comp.id);
              if (cf && !cEval?.isComplete && cf.finish && diffDays(cf.finish, minDepFinish) > 0) {
                const newFin = addDays(cf.finish, Math.min(shift, diffDays(cf.finish, minDepFinish)));
                cf.finish = newFin;
                cf.slippage = Math.max(0, diffDays(baseC.finish, newFin));
              }
            }
          }
        }
      }
    }
  }

  // 5. Compute project finish & CPM Backward Pass (Total Float & Critical Path)
  const allPlannedFinishes = Array.from(sysBaselines.values())
    .filter((b) => !b.isUnscheduled && b.finish)
    .map((b) => b.finish)
    .sort();
  const allForecastFinishes = Array.from(sysForecasts.values())
    .filter((f) => Boolean(f.finish))
    .map((f) => f.finish)
    .sort();
  const projectPlannedFinish = allPlannedFinishes[allPlannedFinishes.length - 1] ?? '';
  const projectForecastFinish = allForecastFinishes[allForecastFinishes.length - 1] ?? projectPlannedFinish;
  const projectSlippageDays =
    projectPlannedFinish && projectForecastFinish
      ? Math.max(0, diffDays(projectPlannedFinish, projectForecastFinish))
      : 0;

  const sysLateFinish = new Map<string, string>();
  for (const sys of project.systems) {
    sysLateFinish.set(sys.id, projectForecastFinish);
  }
  for (let iter = 0; iter < Math.max(1, nSys); iter++) {
    for (const sys of project.systems) {
      const succs = sysSuccessors.get(sys.id) ?? [];
      if (succs.length === 0) continue;
      let earliestSuccLateStart = projectForecastFinish;
      for (const succId of succs) {
        const succLF = sysLateFinish.get(succId) ?? projectForecastFinish;
        const succDur = sysForecasts.get(succId)?.duration ?? 1;
        const succLS = addDays(succLF, -Math.min(2, succDur));
        if (diffDays(succLS, earliestSuccLateStart) > 0) {
          earliestSuccLateStart = succLS;
        }
      }
      sysLateFinish.set(sys.id, earliestSuccLateStart);
    }
  }

  // 6. Assemble ScheduleBarItem rows
  const systemBars: Record<string, ScheduleBarItem> = {};
  const componentBars: Record<string, ScheduleBarItem> = {};
  const rows: ScheduleBarItem[] = [];
  const lookaheadEnd = addDays(todayIso, 14);

  const sysCodeById = new Map(project.systems.map((s) => [s.id, s.code]));

  let criticalPathCount = 0;
  let overdueCount = 0;
  let lookaheadCount = 0;
  let unscheduledCount = 0;
  let plannedPctSum = 0;
  let scheduledSysCount = 0;

  for (const sys of project.systems) {
    const base = sysBaselines.get(sys.id)!;
    const fc = sysForecasts.get(sys.id)!;
    const ev = depEval.systems[sys.id];
    const sysUnscheduled = base.isUnscheduled;
    const slippageDays = !sysUnscheduled && base.finish && fc.finish
      ? Math.max(0, diffDays(base.finish, fc.finish))
      : 0;
    const lateFinish = sysLateFinish.get(sys.id) ?? projectForecastFinish;
    const totalFloatDays =
      !sysUnscheduled && fc.finish && lateFinish
        ? Math.max(0, diffDays(fc.finish, lateFinish))
        : 0;
    const isCriticalPath =
      !sysUnscheduled &&
      (totalFloatDays <= 0 ||
        ((sysSuccessors.get(sys.id)?.length ?? 0) > 0 && slippageDays > 0) ||
        (Boolean(projectForecastFinish) && diffDays(fc.finish, projectForecastFinish) <= 1));

    const plannedPercent = sysUnscheduled
      ? 0
      : calcElapsedPlannedPercent(base.start, base.finish, todayIso);
    if (!sysUnscheduled) {
      plannedPctSum += plannedPercent;
      scheduledSysCount += 1;
    }

    const sysWirs = Array.from(
      new Set(
        sys.components.flatMap((c) => c.tests.map((t) => t.wirNumber).filter(Boolean))
      )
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
      isUnscheduled: sysUnscheduled,
      dateSource: base.dateSource,
      durationDays: sysUnscheduled ? 0 : Math.max(1, diffDays(base.start, base.finish)),
      slippageDays,
      totalFloatDays,
      isCriticalPath,
      isBlocked: ev.isBlocked,
      blockerSummary: ev.blockers[0]?.reason,
      isOverdue,
      inLookahead14d,
      plannedPercent,
      actualPercent: ev.overallPercent,
      activeWirs: sysWirs,
      dependencySystemCodes: depCodes,
    };

    systemBars[sys.id] = sysBar;
    rows.push(sysBar);

    for (const comp of sys.components) {
      const cBase = compBaselines.get(comp.id)!;
      const cFc = compForecasts.get(comp.id)!;
      const cEval = depEval.components[comp.id];
      const cWirs = Array.from(new Set(comp.tests.map((t) => t.wirNumber).filter(Boolean)));
      const cUnscheduled = cBase.isUnscheduled;

      if (cUnscheduled) unscheduledCount += 1;

      const cOverdue =
        !cUnscheduled && !cEval.isComplete && diffDays(todayIso, cBase.finish) < 0;
      const cCritical =
        !cUnscheduled &&
        ((isCriticalPath &&
          !cEval.isComplete &&
          (cFc.slippage > 0 || (Boolean(fc.finish) && diffDays(cFc.finish, fc.finish) <= 1))) ||
          cOverdue);
      const cLookahead =
        !cUnscheduled &&
        !cEval.isComplete &&
        diffDays(todayIso, cFc.finish) >= -2 &&
        diffDays(cFc.finish, lookaheadEnd) >= 0;

      if (cCritical) criticalPathCount += 1;
      if (cOverdue) overdueCount += 1;
      if (cLookahead) lookaheadCount += 1;

      const compBar: ScheduleBarItem = {
        id: `bar_comp_${comp.id}`,
        kind: 'component',
        systemId: sys.id,
        systemCode: sys.code,
        componentId: comp.id,
        code: comp.code,
        name: comp.name,
        parentId: comp.parentId,
        plannedStart: cBase.start,
        plannedFinish: cBase.finish,
        forecastStart: cFc.start,
        forecastFinish: cFc.finish,
        isUnscheduled: cUnscheduled,
        dateSource: cBase.dateSource,
        durationDays: cUnscheduled ? 0 : Math.max(1, diffDays(cBase.start, cBase.finish)),
        slippageDays: cFc.slippage,
        totalFloatDays: cCritical ? 0 : Math.max(1, diffDays(cFc.finish, fc.finish || cFc.finish)),
        isCriticalPath: cCritical,
        isBlocked: cEval.isBlocked,
        blockerSummary: cEval.blockers[0]?.reason,
        isOverdue: cOverdue,
        inLookahead14d: cLookahead,
        plannedPercent: cUnscheduled
          ? 0
          : calcElapsedPlannedPercent(cBase.start, cBase.finish, todayIso),
        actualPercent: cEval.testPercent,
        activeWirs: cWirs,
        dependencySystemCodes: [],
      };

      componentBars[comp.id] = compBar;
      rows.push(compBar);
    }
  }

  // Timeline global bounds (from scheduled rows only, with comfortable margin)
  const scheduledRows = rows.filter((r) => !r.isUnscheduled && r.plannedStart);
  const allStarts = scheduledRows.map((r) => r.plannedStart).concat([todayIso]).sort();
  const allEnds = scheduledRows
    .flatMap((r) => [r.plannedFinish, r.forecastFinish])
    .filter(Boolean)
    .concat([addDays(todayIso, 14)])
    .sort();

  const timelineStart = addDays(allStarts[0] ?? todayIso, -2);
  const timelineFinish = addDays(allEnds[allEnds.length - 1] ?? addDays(todayIso, 14), 3);
  const totalTimelineDays = Math.max(7, diffDays(timelineStart, timelineFinish));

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
    lookaheadCount,
    unscheduledCount,
    systemBars,
    componentBars,
    rows,
  };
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
      (i) => i.reviewCode === 'C' || i.reviewCode === 'D' || i.status === 'failed' || i.status === 'retest'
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

  packages.sort((a, b) => (b.testDate || '').localeCompare(a.testDate || '') || b.wirNumber.localeCompare(a.wirNumber));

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
