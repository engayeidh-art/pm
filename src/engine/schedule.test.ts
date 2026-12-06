import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSampleProject } from '../defaults.ts';
import { evaluateProjectSchedule } from './schedule.ts';

describe('Schedule Engine (src/engine/schedule.ts)', () => {
  it('computes schedule slippage for overdue failed cable and propagates delay to dependent system', () => {
    const project = createSampleProject();
    // Today is 2026-12-05; CBL-LCP-03 plannedFinish is 2026-12-03 and Megger is failed
    const sched = evaluateProjectSchedule(project, undefined, '2026-12-05');

    const cbl3 = sched.componentBars['comp_cbl_03'];
    assert.equal(cbl3.isOverdue, true);
    assert.ok(cbl3.slippageDays > 0);
    assert.equal(cbl3.isCriticalPath, true);

    const lcpBar = sched.systemBars['sys_lcp'];
    const evcBar = sched.systemBars['sys_evc'];
    assert.ok(lcpBar.isCriticalPath);
    assert.equal(evcBar.isBlocked, true);
    assert.ok(evcBar.dependencySystemCodes.includes('LCP'));
  });
});
