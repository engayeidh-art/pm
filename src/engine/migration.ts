import { DEFAULT_STATUSES } from '../defaults';
import { ComponentTest, Project, TestStatus } from '../types';

/**
 * Idempotently migrates legacy test statuses (`done`, `retest`, `invited`, `تم الفحص`)
 * to the simplified 6-status model while preserving the original sub-status label
 * and all test fields (`wirNumber`, `reviewCode`, `testDate`, `note`, `history`).
 */
export function migrateTestStatus(test: ComponentTest): ComponentTest {
  const rawStatus = String(test.status ?? '').trim();
  const lower = rawStatus.toLowerCase();

  let nextStatus: TestStatus = test.status;
  let nextSubStatus = test.subStatus;

  if (rawStatus === 'done' || lower === 'تم الفحص') {
    nextStatus = 'passed';
    if (!nextSubStatus) nextSubStatus = rawStatus === 'done' ? 'Done' : 'تم الفحص';
  } else if (rawStatus === 'retest') {
    nextStatus = 'failed';
    if (!nextSubStatus) nextSubStatus = 'Retest';
  } else if (rawStatus === 'invited') {
    nextStatus = 'in_progress';
    if (!nextSubStatus) nextSubStatus = 'Invited (WIR)';
  }

  if (nextStatus === test.status && nextSubStatus === test.subStatus) {
    return test;
  }

  return {
    ...test,
    status: nextStatus,
    subStatus: nextSubStatus,
  };
}

export function migrateProjectStatuses(project: Project): Project {
  // Ensure setup.statuses has the 6 simplified statuses with aliases
  const existingByKey = new Map(
    (project.setup.statuses ?? []).map((s) => [s.key, s])
  );
  const mergedStatuses = DEFAULT_STATUSES.map((def) => {
    const prev = existingByKey.get(def.key);
    if (!prev) return { ...def };
    const mergedAliases = Array.from(
      new Set([...(def.aliases ?? []), ...(prev.aliases ?? [])])
    );
    return {
      ...def,
      label: prev.label || def.label,
      shortLabel: prev.shortLabel || def.shortLabel,
      aliases: mergedAliases,
    };
  });

  return {
    ...project,
    setup: {
      ...project.setup,
      statuses: mergedStatuses,
    },
    systems: project.systems.map((sys) => ({
      ...sys,
      components: sys.components.map((comp) => ({
        ...comp,
        tests: comp.tests.map(migrateTestStatus),
      })),
    })),
  };
}
