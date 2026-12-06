import { ComponentItem, ComponentTest, Project, TestTemplate } from '../types';
import { getDefaultStageColor } from '../defaults';
import { inferComponentTypeFromText } from './hierarchy';

export const CURRENT_SCHEMA_VERSION = 2;

function toUtcMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y || 2026, (m || 1) - 1, d || 1);
}

function fromUtcMs(ms: number): string {
  const dt = new Date(ms);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysIso(iso: string, delta: number): string {
  return fromUtcMs(toUtcMs(iso) + delta * 86_400_000);
}

function diffDaysIso(a: string, b: string): number {
  return Math.round((toUtcMs(b) - toUtcMs(a)) / 86_400_000);
}

function isIsoDate(val?: string): val is string {
  return Boolean(val && /^\d{4}-\d{2}-\d{2}$/.test(val));
}

/**
 * Distributes a component's planned date range evenly across its ordered stages
 * ONLY when the component (or any of its tests) already has explicit planned dates.
 * Always backfills calm Apple stage colors without fabricating dates for unscheduled items.
 */
function ensureStageDates(
  comp: ComponentItem,
  templates: TestTemplate[]
): ComponentTest[] {
  if (comp.tests.length === 0) return comp.tests;

  const sorted = [...comp.tests].sort((a, b) => a.order - b.order);
  const hasExplicitAnyDate =
    isIsoDate(comp.plannedStart) ||
    isIsoDate(comp.plannedFinish) ||
    sorted.some((t) => isIsoDate(t.plannedStart) || isIsoDate(t.plannedFinish));

  if (!hasExplicitAnyDate) {
    return comp.tests.map((t, idx) => {
      const tpl = templates.find((x) => x.id === t.templateId);
      const color = t.color || tpl?.color || getDefaultStageColor(Math.max(0, (t.order || idx + 1) - 1));
      if (t.color === color) return t;
      return { ...t, color };
    });
  }

  const firstTestStart = sorted.find((t) => isIsoDate(t.plannedStart))?.plannedStart;
  const baseStart = isIsoDate(comp.plannedStart)
    ? comp.plannedStart
    : firstTestStart || comp.plannedFinish!;

  const rawTotalDays =
    isIsoDate(comp.plannedStart) && isIsoDate(comp.plannedFinish)
      ? Math.max(sorted.length, diffDaysIso(comp.plannedStart, comp.plannedFinish))
      : sorted.reduce((acc, t) => {
          const tpl = templates.find((x) => x.id === t.templateId);
          return acc + Math.max(1, tpl?.defaultDurationDays ?? 2);
        }, 0);

  const count = sorted.length;
  let cursor = baseStart;

  const computedById = new Map<string, { start: string; finish: string; color: string }>();
  sorted.forEach((t, idx) => {
    const tpl = templates.find((x) => x.id === t.templateId);
    const color = t.color || tpl?.color || getDefaultStageColor(idx);

    if (isIsoDate(t.plannedStart) && isIsoDate(t.plannedFinish)) {
      computedById.set(t.id, { start: t.plannedStart, finish: t.plannedFinish, color });
      cursor = t.plannedFinish;
      return;
    }

    const remainingSlots = count - idx;
    const remainingDays = Math.max(
      remainingSlots,
      diffDaysIso(cursor, addDaysIso(baseStart, rawTotalDays))
    );
    const sliceDays =
      idx === count - 1
        ? Math.max(1, remainingDays)
        : Math.max(1, Math.round(remainingDays / remainingSlots));

    const start = isIsoDate(t.plannedStart) ? t.plannedStart : cursor;
    const finish = isIsoDate(t.plannedFinish) ? t.plannedFinish : addDaysIso(start, sliceDays);
    computedById.set(t.id, { start, finish, color });
    cursor = finish;
  });

  return comp.tests.map((t) => {
    const calc = computedById.get(t.id);
    if (!calc) return t;
    if (t.plannedStart === calc.start && t.plannedFinish === calc.finish && t.color === calc.color) {
      return t;
    }
    return {
      ...t,
      plannedStart: t.plannedStart || calc.start,
      plannedFinish: t.plannedFinish || calc.finish,
      color: t.color || calc.color,
    };
  });
}

/**
 * Migrates legacy test statuses (invited -> in_progress, done -> passed with subStatus 'Done',
 * retest -> failed with subStatus 'Retest') without losing wirNumber, reviewCode, testDate,
 * note, or history.
 */
export function migrateProjectStatuses(project: Project): Project {
  let changed = false;
  const nextSystems = (project.systems || []).map((sys) => ({
    ...sys,
    components: (sys.components || []).map((comp) => ({
      ...comp,
      tests: (comp.tests || []).map((t) => {
        if (t.status === 'invited') {
          changed = true;
          return {
            ...t,
            status: 'in_progress' as const,
            subStatus: t.subStatus || 'Invited',
          };
        }
        if (t.status === 'done') {
          changed = true;
          return {
            ...t,
            status: 'passed' as const,
            subStatus: t.subStatus || 'Done',
          };
        }
        if (t.status === 'retest') {
          changed = true;
          return {
            ...t,
            status: 'failed' as const,
            subStatus: t.subStatus || 'Retest',
          };
        }
        return t;
      }),
    })),
  }));

  if (!changed) return project;
  return {
    ...project,
    systems: nextSystems,
  };
}

/**
 * Pure, idempotent, zero-loss migration for any previously saved project
 * (including large real datasets like ELEC-V2 with 968 items & 3,174 tests).
 *
 * Guarantees:
 * - NEVER deletes or overwrites user tests, statuses, WIR numbers, review codes, notes, or history.
 * - NEVER renames or alters user systems or custom test templates.
 * - Safely backfills missing stage colors, missing Excel mapping keys, invalid/empty typeId via inference,
 *   and missing per-stage planned dates ONLY for scheduled components.
 */
export function migrateProjectSafely(project: Project): Project {
  const validTypeIds = new Set(project.setup.types.map((t) => t.id));

  // 1. Backfill calm Apple colors on existing testTemplates without removing or altering any template
  const nextTestTemplates: Record<string, TestTemplate[]> = {};
  for (const [typeId, list] of Object.entries(project.setup.testTemplates || {})) {
    nextTestTemplates[typeId] = list.map((tpl, idx) => ({
      ...tpl,
      color: tpl.color || getDefaultStageColor(idx),
      defaultDurationDays: tpl.defaultDurationDays ?? 2,
    }));
  }

  // 2. Backfill missing Excel column mapping keys safely
  const nextMapping = {
    ...project.setup.mapping,
    plannedStart: project.setup.mapping?.plannedStart || 'Planned Start',
    plannedFinish: project.setup.mapping?.plannedFinish || 'Planned Finish',
    reading: project.setup.mapping?.reading || 'Reading',
    testColumns: project.setup.mapping?.testColumns || {},
  };

  // 3. Upgrade each system & component with zero data loss
  const nextSystems = (project.systems || []).map((sys) => {
    const nextComponents = (sys.components || []).map((comp) => {
      let resolvedTypeId = comp.typeId;
      if (!resolvedTypeId || !validTypeIds.has(resolvedTypeId)) {
        const inferred = inferComponentTypeFromText(comp.code, comp.name, project.setup.types);
        resolvedTypeId = inferred.typeDef.id;
      }

      const tpls = nextTestTemplates[resolvedTypeId] ?? [];
      const upgradedTests = ensureStageDates(comp, tpls);

      return {
        ...comp,
        typeId: resolvedTypeId,
        tests: upgradedTests,
      };
    });

    return {
      ...sys,
      components: nextComponents,
    };
  });

  return {
    ...project,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    setup: {
      ...project.setup,
      testTemplates: nextTestTemplates,
      mapping: nextMapping,
    },
    systems: nextSystems,
    dependencies: project.dependencies || [],
  };
}
