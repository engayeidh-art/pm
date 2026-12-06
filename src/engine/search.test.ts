import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSampleProject } from '../defaults.ts';
import { evaluateProject } from './dependencies.ts';
import { evaluateProjectSchedule } from './schedule.ts';
import { normalizeSearchText, searchProjectAssets } from './search.ts';

describe('Global Search Engine (src/engine/search.ts)', () => {
  it('normalizes Arabic characters and diacritics reliably', () => {
    assert.equal(normalizeSearchText('لوحة إضاءة'), normalizeSearchText('لوحه اضاءه'));
    assert.equal(normalizeSearchText('EVC-CHG-01'), 'evc-chg-01');
  });

  it('finds component instantly by code, WIR number, test name, or Arabic name with next action and Gantt position', () => {
    const project = createSampleProject();
    const depEval = evaluateProject(project);
    const sched = evaluateProjectSchedule(project, depEval, '2026-12-05');

    // Search by WIR number WIR-EL-115 -> must return CBL-LCP-03 with critical next action
    const byWir = searchProjectAssets(project, depEval, sched, 'WIR-EL-115');
    assert.ok(byWir.length >= 1);
    assert.equal(byWir[0].code, 'CBL-LCP-03');
    assert.equal(byWir[0].nextAction.tone, 'critical');
    assert.ok(byWir[0].scheduleBar);
    assert.ok(byWir[0].history.length >= 1);

    // Search by system code EVC -> finds EVC system and its components
    const byEvc = searchProjectAssets(project, depEval, sched, 'evc');
    assert.equal(byEvc[0].code, 'EVC');
    assert.equal(byEvc[0].kind, 'system');
    assert.equal(byEvc[0].nextAction.tone, 'blocked');

    // Search by Arabic device name "شاحن"
    const byArabic = searchProjectAssets(project, depEval, sched, 'شاحن');
    assert.ok(byArabic.some((r) => r.code === 'EVC-CHG-01'));
  });

  it('returns prioritized actionable assets when query is empty', () => {
    const project = createSampleProject();
    const depEval = evaluateProject(project);
    const sched = evaluateProjectSchedule(project, depEval, '2026-12-05');

    const defaults = searchProjectAssets(project, depEval, sched, '');
    assert.ok(defaults.length > 0);
    // Top item should be a high-priority critical/overdue asset
    assert.equal(defaults[0].nextAction.tone, 'critical');
  });
});
