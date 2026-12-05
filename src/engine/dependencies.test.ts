import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createSampleProject } from '../defaults.ts';
import {
  detectAllCycles,
  evaluateProject,
  wouldCreateCycle,
} from './dependencies.ts';
import { DependencyRule } from '../types.ts';

describe('Dependency Engine (src/engine/dependencies.ts)', () => {
  it('blocks a system when its cross-system prerequisite is incomplete and unblocks once completed', () => {
    const project = createSampleProject();
    const eval1 = evaluateProject(project);

    // EVC depends on LCP, and LCP has incomplete tests
    assert.equal(eval1.systems['sys_evc'].isBlocked, true);
    assert.ok(eval1.systems['sys_evc'].blockers.length >= 1);
    assert.equal(eval1.systems['sys_evc'].blockers[0].sourceSystemId, 'sys_lcp');

    // Mark all tests & bulk quantities in LCP as passed/complete
    const lcp = project.systems.find((s) => s.id === 'sys_lcp')!;
    for (const comp of lcp.components) {
      for (const t of comp.tests) {
        t.status = 'passed';
      }
      if (comp.qty) {
        comp.qty.installed = comp.qty.planned;
        comp.qty.tested = comp.qty.planned;
      }
    }

    const eval2 = evaluateProject(project);
    assert.equal(eval2.systems['sys_lcp'].isComplete, true);
    assert.equal(eval2.systems['sys_evc'].isBlocked, false);
  });

  it('blocks a panel test until all its child cables pass', () => {
    const project = createSampleProject();
    const eval1 = evaluateProject(project);

    // LCP-GF-01 Functional test requires all child cables passed
    const panelFuncEval = eval1.tests['t_LCP-GF-01_pnl_func'];
    assert.equal(panelFuncEval.isBlocked, true);
    assert.ok(
      panelFuncEval.blockers.some((b) => b.ruleId === 'dep_panel_needs_cables')
    );

    // Complete all child cables of comp_lcp_01
    const lcp = project.systems.find((s) => s.id === 'sys_lcp')!;
    for (const comp of lcp.components) {
      if (comp.parentId === 'comp_lcp_01' && comp.typeId === 'cable') {
        for (const t of comp.tests) {
          t.status = 'passed';
        }
      }
    }

    const eval2 = evaluateProject(project);
    const panelFuncEval2 = eval2.tests['t_LCP-GF-01_pnl_func'];
    assert.equal(panelFuncEval2.isBlocked, false);
    assert.equal(panelFuncEval2.isReadyToInvite, true);
  });

  it('enforces sequential test prerequisites inside the same component', () => {
    const project = createSampleProject();
    const eval1 = evaluateProject(project);

    // CBL-LCP-03 Megger failed -> Continuity and Termination must be blocked
    assert.equal(eval1.tests['t_CBL-LCP-03_cbl_cont'].isBlocked, true);
    assert.equal(eval1.tests['t_CBL-LCP-03_cbl_term'].isBlocked, true);
    // CBL-LCP-02 Megger & Continuity passed -> Termination is NOT blocked and IS readyToInvite
    assert.equal(eval1.tests['t_CBL-LCP-02_cbl_term'].isBlocked, false);
    assert.equal(eval1.tests['t_CBL-LCP-02_cbl_term'].isReadyToInvite, true);
  });

  it('detects direct circular dependencies (A -> B and B -> A)', () => {
    const project = createSampleProject();
    // Existing: EVC depends on LCP. Candidate: LCP depends on EVC.
    const cyclicRule: DependencyRule = {
      id: 'dep_cycle_test',
      from: { kind: 'system', systemId: 'sys_lcp' },
      to: { kind: 'system', systemId: 'sys_evc' },
      kind: 'blocking',
    };

    const result = wouldCreateCycle(project, cyclicRule);
    assert.equal(result.hasCycle, true);
    assert.ok(result.cyclePath.length >= 2);
  });

  it('detects self-dependency as a cycle', () => {
    const project = createSampleProject();
    const selfRule: DependencyRule = {
      id: 'dep_self',
      from: { kind: 'system', systemId: 'sys_lcp' },
      to: { kind: 'system', systemId: 'sys_lcp' },
      kind: 'blocking',
    };

    const result = wouldCreateCycle(project, selfRule);
    assert.equal(result.hasCycle, true);
  });

  it('detects indirect cycle across system containment (Component in LCP depends on EVC while EVC depends on LCP)', () => {
    const project = createSampleProject();
    const indirectCycle: DependencyRule = {
      id: 'dep_indirect_cycle',
      from: { kind: 'component', systemId: 'sys_lcp', componentId: 'comp_cbl_01' },
      to: { kind: 'system', systemId: 'sys_evc' },
      kind: 'blocking',
    };

    const result = wouldCreateCycle(project, indirectCycle);
    assert.equal(result.hasCycle, true);
  });

  it('detects sequential reverse cycle inside same component', () => {
    const project = createSampleProject();
    // Continuity already requires Megger; trying to make Megger depend on Termination creates a cycle
    const reverseSeq: DependencyRule = {
      id: 'dep_rev_seq',
      from: {
        kind: 'test',
        systemId: 'sys_lcp',
        componentId: 'comp_cbl_01',
        testId: 't_CBL-LCP-01_cbl_megger',
      },
      to: {
        kind: 'test',
        systemId: 'sys_lcp',
        componentId: 'comp_cbl_01',
        testId: 't_CBL-LCP-01_cbl_term',
      },
      kind: 'blocking',
    };

    const result = wouldCreateCycle(project, reverseSeq);
    assert.equal(result.hasCycle, true);
  });

  it('allows valid non-cyclic warning or blocking dependency and reports zero cycles on sample project', () => {
    const project = createSampleProject();
    assert.equal(detectAllCycles(project).length, 0);

    const validRule: DependencyRule = {
      id: 'dep_valid_warn',
      from: { kind: 'component', systemId: 'sys_evc', componentId: 'comp_dev_03' },
      to: { kind: 'component', systemId: 'sys_evc', componentId: 'comp_dev_02' },
      kind: 'warning',
    };

    const result = wouldCreateCycle(project, validRule);
    assert.equal(result.hasCycle, false);

    project.dependencies.push(validRule);
    const evaluated = evaluateProject(project);
    // Warning does NOT count as a blocker for comp_dev_03 beyond system blocker, and shows up in warnings
    assert.ok(
      evaluated.components['comp_dev_03'].warnings.some((w) => w.ruleId === 'dep_valid_warn')
    );
  });

  it('flags failed, retest, and Review Code C/D items in attention list', () => {
    const project = createSampleProject();
    const evaluated = evaluateProject(project);

    const attentionTestIds = evaluated.failedOrRetest.map((item) => item.test.id);
    assert.ok(attentionTestIds.includes('t_CBL-LCP-03_cbl_megger')); // failed + C
    assert.ok(attentionTestIds.includes('t_CBL-EVC-02_cbl_megger')); // retest + D
  });
});
