import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSampleProject } from '../defaults.ts';
import { evaluateProjectSchedule, extractWirRegister } from './schedule.ts';

describe('Schedule & WIR Engine (src/engine/schedule.ts)', () => {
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

  it('extracts grouped WIR packages accurately with approved, pending, and rejected states', () => {
    const project = createSampleProject();
    const wirReg = extractWirRegister(project);

    assert.ok(wirReg.totals.totalPackages >= 8);
    // WIR-EL-108 covers 2 tests (Megger + Continuity on CBL-LCP-01)
    const wir108 = wirReg.packages.find((p) => p.wirNumber === 'WIR-EL-108');
    assert.ok(wir108);
    assert.equal(wir108.items.length, 2);
    assert.equal(wir108.state, 'approved');

    // WIR-EL-115 is failed + Code C
    const wir115 = wirReg.packages.find((p) => p.wirNumber === 'WIR-EL-115');
    assert.ok(wir115);
    assert.equal(wir115.state, 'rejected');

    // WIR-EL-125 is invited (pending reply)
    const wir125 = wirReg.packages.find((p) => p.wirNumber === 'WIR-EL-125');
    assert.ok(wir125);
    assert.equal(wir125.state, 'pending_reply');
  });
});
