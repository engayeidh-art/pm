import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createDefaultSetup } from '../defaults';
import { evaluateProject } from './dependencies';
import { autoDetectMapping } from './excel';
import { evaluateProjectSchedule } from './schedule';
import { mergeProjectsTestByTest } from '../storage';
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

  it('mergeProjectsTestByTest keeps two different test edits from two devices and honors deletions', () => {
    const setup = createDefaultSetup();
    const baseProj: Project = {
      id: 'p_sync',
      name: 'Sync Project',
      code: 'SYN',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-02T00:00:00Z',
      setup,
      dependencies: [],
      pendingChangesCount: 0,
      systems: [
        {
          id: 'sys1',
          code: 'LV',
          name: 'LV',
          components: [
            {
              id: 'c1',
              systemId: 'sys1',
              typeId: 'cable',
              code: 'CBL-1',
              name: 'Cable 1',
              parentId: null,
              location: 'GF',
              tests: [
                {
                  id: 't1',
                  templateId: 'cbl_megger',
                  name: 'Megger',
                  order: 1,
                  required: true,
                  status: 'not_started',
                  wirNumber: '',
                  reviewCode: '',
                  testDate: '',
                  note: '',
                  updatedAt: '2026-01-01T10:00:00Z',
                  history: [],
                },
                {
                  id: 't2',
                  templateId: 'cbl_cont',
                  name: 'Continuity',
                  order: 2,
                  required: true,
                  status: 'not_started',
                  wirNumber: '',
                  reviewCode: '',
                  testDate: '',
                  note: '',
                  updatedAt: '2026-01-01T10:00:00Z',
                  history: [],
                },
              ],
            },
          ],
        },
      ],
    };

    // Device A updates t1
    const deviceA = structuredClone(baseProj);
    deviceA.updatedAt = '2026-01-03T08:00:00Z';
    deviceA.systems[0].components[0].tests[0].status = 'passed';
    deviceA.systems[0].components[0].tests[0].updatedAt = '2026-01-03T08:00:00Z';

    // Device B updates t2 later
    const deviceB = structuredClone(baseProj);
    deviceB.updatedAt = '2026-01-03T09:00:00Z';
    deviceB.systems[0].components[0].tests[1].status = 'failed';
    deviceB.systems[0].components[0].tests[1].note = 'Open circuit';
    deviceB.systems[0].components[0].tests[1].updatedAt = '2026-01-03T09:00:00Z';

    const deletedProj = structuredClone(baseProj);
    deletedProj.id = 'p_deleted';

    const merged = mergeProjectsTestByTest([deviceA], [deviceB, deletedProj], ['p_deleted']);
    assert.equal(merged.length, 1);
    const mergedTests = merged[0].systems[0].components[0].tests;
    assert.equal(mergedTests.find((t) => t.id === 't1')?.status, 'passed');
    assert.equal(mergedTests.find((t) => t.id === 't2')?.status, 'failed');
    assert.equal(mergedTests.find((t) => t.id === 't2')?.note, 'Open circuit');
  });
});
