import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSetup } from '../defaults';
import { evaluateProject } from './dependencies';
import { autoDetectMapping } from './excel';
import { evaluateProjectSchedule } from './schedule';
import { Project } from '../types';

describe('Personal QA/QC Upgrades (N/A math, Whole-Token Mapping, Honest Schedule)', () => {
  it('excludes N/A tests from progress denominator and clamps percentages to 100%', () => {
    const setup = createDefaultSetup();
    const project: Project = {
      id: 'p1',
      name: 'Test',
      code: 'TST',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      setup,
      dependencies: [],
      pendingChangesCount: 0,
      systems: [
        {
          id: 'sys1',
          code: 'LV-CBL',
          name: 'Low Voltage Cables',
          components: [
            {
              id: 'c1',
              systemId: 'sys1',
              typeId: 'cable',
              code: 'CBL-01',
              name: 'Cable 01',
              parentId: null,
              location: 'GF',
              tests: [
                {
                  id: 't1',
                  templateId: 'cbl_megger',
                  name: 'Megger',
                  order: 1,
                  required: true,
                  status: 'passed',
                  wirNumber: '',
                  reviewCode: '',
                  testDate: '',
                  note: '',
                  history: [],
                },
                {
                  id: 't2',
                  templateId: 'cbl_cont',
                  name: 'Continuity',
                  order: 2,
                  required: true,
                  status: 'na',
                  wirNumber: '',
                  reviewCode: '',
                  testDate: '',
                  note: '',
                  history: [],
                },
                {
                  id: 't3',
                  templateId: 'cbl_term',
                  name: 'Termination',
                  order: 3,
                  required: true,
                  status: 'not_started',
                  wirNumber: '',
                  reviewCode: '',
                  testDate: '',
                  note: '',
                  history: [],
                },
              ],
            },
          ],
        },
      ],
    };

    const ev = evaluateProject(project);
    assert.equal(ev.components['c1'].totalRequiredTests, 2);
    assert.equal(ev.components['c1'].passedRequiredTests, 1);
    assert.equal(ev.components['c1'].testPercent, 50);
  });

  it('autoDetectMapping uses whole-token matching so IR does not match WIR', () => {
    const setup = createDefaultSetup();
    const mapping = autoDetectMapping(['System', 'Tag/Code', 'WIR', 'Panel IR'], setup);
    assert.equal(mapping.wir, 'WIR');
    assert.equal(mapping.testColumns['pnl_ir'], 'Panel IR');
  });

  it('marks items without planned dates as unscheduled and never fabricates overdue/critical', () => {
    const setup = createDefaultSetup();
    const project: Project = {
      id: 'p2',
      name: 'Unscheduled',
      code: 'UNS',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      setup,
      dependencies: [],
      pendingChangesCount: 0,
      systems: [
        {
          id: 'sys1',
          code: 'LCP',
          name: 'Lighting',
          components: [
            {
              id: 'c1',
              systemId: 'sys1',
              typeId: 'panel',
              code: 'LCP-01',
              name: 'Panel 1',
              parentId: null,
              location: 'GF',
              tests: [],
            },
          ],
        },
      ],
    };

    const sched = evaluateProjectSchedule(project, undefined, '2026-12-06');
    assert.equal(sched.unscheduledCount, 1);
    assert.equal(sched.overdueCount, 0);
    assert.equal(sched.criticalPathCount, 0);
    assert.equal(sched.componentBars['c1'].isUnscheduled, true);
    assert.equal(sched.componentBars['c1'].plannedStart, '');
  });
});
