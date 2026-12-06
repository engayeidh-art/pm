import {
  ComponentItem,
  ComponentTest,
  DependencyKind,
  DependencyRule,
  DependencyTarget,
  Project,
  SystemItem,
} from '../types';

export interface BlockerInfo {
  ruleId: string;
  kind: DependencyKind;
  reason: string;
  sourceLabel: string;
  sourceSystemId: string;
  sourceComponentId?: string;
  sourceTestId?: string;
}

export interface TestEvaluation {
  testId: string;
  componentId: string;
  systemId: string;
  isBlocked: boolean;
  blockers: BlockerInfo[];
  warnings: BlockerInfo[];
  isReadyToInvite: boolean;
  needsAttention: boolean;
  attentionReasons: string[];
}

export interface ComponentEvaluation {
  componentId: string;
  systemId: string;
  isBlocked: boolean;
  blockers: BlockerInfo[];
  warnings: BlockerInfo[];
  totalRequiredTests: number;
  passedRequiredTests: number;
  testPercent: number;
  bulkPercent: number | null;
  isComplete: boolean;
}

export interface SystemEvaluation {
  systemId: string;
  totalRequiredTests: number;
  passedRequiredTests: number;
  testPercent: number;
  hasBulk: boolean;
  bulkPlanned: number;
  bulkInstalled: number;
  bulkTested: number;
  bulkPercent: number;
  overallPercent: number;
  isComplete: boolean;
  isBlocked: boolean;
  blockers: BlockerInfo[];
  warnings: BlockerInfo[];
  attentionCount: number;
  readyToInviteCount: number;
}

export interface AttentionTestItem {
  systemId: string;
  systemCode: string;
  systemName: string;
  componentId: string;
  componentCode: string;
  componentName: string;
  test: ComponentTest;
  reasons: string[];
}

export interface BlockedSummaryItem {
  scope: 'system' | 'component' | 'test';
  systemId: string;
  systemCode: string;
  componentId?: string;
  componentCode?: string;
  testId?: string;
  label: string;
  blockers: BlockerInfo[];
}

export interface ProjectEvaluation {
  systems: Record<string, SystemEvaluation>;
  components: Record<string, ComponentEvaluation>;
  tests: Record<string, TestEvaluation>;
  failedOrRetest: AttentionTestItem[];
  readyToInvite: AttentionTestItem[];
  blockedItems: BlockedSummaryItem[];
  totals: {
    systemsCount: number;
    componentsCount: number;
    totalRequiredTests: number;
    passedRequiredTests: number;
    overallPercent: number;
    attentionCount: number;
    readyToInviteCount: number;
    blockedSystemsCount: number;
  };
}

export interface CycleCheckResult {
  hasCycle: boolean;
  cyclePath: string[];
  message?: string;
}

// --- Lookup Helpers ---

function buildIndexes(project: Project) {
  const systemMap = new Map<string, SystemItem>();
  const componentMap = new Map<string, ComponentItem>();
  const testMap = new Map<string, { test: ComponentTest; component: ComponentItem; system: SystemItem }>();
  const childrenByParent = new Map<string, ComponentItem[]>();

  for (const sys of project.systems) {
    systemMap.set(sys.id, sys);
    for (const comp of sys.components) {
      componentMap.set(comp.id, comp);
      if (comp.parentId) {
        const list = childrenByParent.get(comp.parentId) ?? [];
        list.push(comp);
        childrenByParent.set(comp.parentId, list);
      }
      for (const t of comp.tests) {
        testMap.set(t.id, { test: t, component: comp, system: sys });
      }
    }
  }

  return { systemMap, componentMap, testMap, childrenByParent };
}

export function isTestPassed(test: ComponentTest): boolean {
  return test.status === 'passed' || test.status === 'na';
}

export function isComponentComplete(comp: ComponentItem): boolean {
  const requiredTests = comp.tests.filter((t) => t.required && t.status !== 'na');
  const testsDone =
    requiredTests.length === 0 ? true : requiredTests.every((t) => t.status === 'passed');

  if (comp.qty && comp.qty.planned > 0) {
    const qtyDone = comp.qty.tested >= comp.qty.planned;
    return testsDone && qtyDone;
  }

  return testsDone;
}

export function isSystemComplete(sys: SystemItem): boolean {
  if (sys.components.length === 0) return false;
  return sys.components.every((c) => isComponentComplete(c));
}

export function getTargetNodeId(target: DependencyTarget): string {
  switch (target.kind) {
    case 'system':
      return `sys:${target.systemId}`;
    case 'component':
      return `comp:${target.componentId ?? ''}`;
    case 'test':
      return `test:${target.testId ?? `${target.componentId}:${target.testTemplateId}`}`;
    case 'children_of_parent':
      return `children:${target.componentId ?? ''}:${target.childTypeId ?? 'all'}`;
  }
}

export function describeTarget(project: Project, target: DependencyTarget): string {
  if (target.label) return target.label;
  const { systemMap, componentMap, testMap } = buildIndexes(project);

  if (target.kind === 'system') {
    const sys = systemMap.get(target.systemId);
    return sys ? `${sys.code} — ${sys.name}` : target.systemId;
  }
  if (target.kind === 'component') {
    const comp = target.componentId ? componentMap.get(target.componentId) : undefined;
    return comp ? `${comp.code} — ${comp.name}` : target.componentId ?? 'عنصر';
  }
  if (target.kind === 'test') {
    const entry = target.testId ? testMap.get(target.testId) : undefined;
    if (entry) return `${entry.component.code}: ${entry.test.name}`;
    return target.testTemplateId ?? 'اختبار';
  }
  if (target.kind === 'children_of_parent') {
    const parent = target.componentId ? componentMap.get(target.componentId) : undefined;
    const typeDef = project.setup.types.find((t) => t.id === target.childTypeId);
    const childTypeLabel = typeDef ? typeDef.name : 'العناصر التابعة';
    return `جميع (${childTypeLabel}) التابعة لـ ${parent ? parent.code : 'الأب'}`;
  }
  return 'هدف غير معروف';
}

// --- Cycle Detection Engine ---

interface GraphEdge {
  from: string;
  to: string;
  labelFrom: string;
  labelTo: string;
}

function buildDependencyGraph(project: Project, rules: DependencyRule[]): Map<string, GraphEdge[]> {
  const { componentMap, childrenByParent } = buildIndexes(project);
  const adjacency = new Map<string, GraphEdge[]>();

  const addEdge = (from: string, to: string, labelFrom: string, labelTo: string) => {
    const list = adjacency.get(from) ?? [];
    list.push({ from, to, labelFrom, labelTo });
    adjacency.set(from, list);
  };

  // 1. Hierarchical containment:
  // A system depends on its components being complete; a component depends on its required tests.
  // Adding these containment edges catches subtle cycles like:
  // "Test T inside System A depends on System B" AND "System B depends on System A".
  for (const sys of project.systems) {
    const sysNode = `sys:${sys.id}`;
    for (const comp of sys.components) {
      const compNode = `comp:${comp.id}`;
      addEdge(sysNode, compNode, sys.code, comp.code);

      const templates = project.setup.testTemplates[comp.typeId] ?? [];
      const sortedTests = [...comp.tests].sort((a, b) => a.order - b.order);

      sortedTests.forEach((t, idx) => {
        const testNode = `test:${t.id}`;
        if (t.required) {
          addEdge(compNode, testNode, comp.code, `${comp.code}:${t.name}`);
        }
        // Sequential test order inside same component
        const tpl = templates.find((tp) => tp.id === t.templateId);
        if (tpl?.requiresPrevious && idx > 0) {
          const prevTest = sortedTests[idx - 1];
          addEdge(
            testNode,
            `test:${prevTest.id}`,
            `${comp.code}:${t.name}`,
            `${comp.code}:${prevTest.name}`
          );
        }
      });
    }
  }

  // 2. Explicit rules (including children_of_parent expansion)
  for (const rule of rules) {
    const fromNode = getTargetNodeId(rule.from);
    const fromLabel = describeTarget(project, rule.from);

    if (rule.to.kind === 'children_of_parent' && rule.to.componentId) {
      const children = (childrenByParent.get(rule.to.componentId) ?? []).filter(
        (c) => !rule.to.childTypeId || c.typeId === rule.to.childTypeId
      );
      if (children.length === 0) {
        const toNode = getTargetNodeId(rule.to);
        addEdge(fromNode, toNode, fromLabel, describeTarget(project, rule.to));
      } else {
        for (const child of children) {
          addEdge(fromNode, `comp:${child.id}`, fromLabel, child.code);
        }
      }
    } else if (rule.to.kind === 'test' && !rule.to.testId && rule.to.componentId && rule.to.testTemplateId) {
      const targetComp = componentMap.get(rule.to.componentId);
      const matchedTest = targetComp?.tests.find((t) => t.templateId === rule.to.testTemplateId);
      const toNode = matchedTest ? `test:${matchedTest.id}` : getTargetNodeId(rule.to);
      addEdge(fromNode, toNode, fromLabel, describeTarget(project, rule.to));
    } else {
      const toNode = getTargetNodeId(rule.to);
      addEdge(fromNode, toNode, fromLabel, describeTarget(project, rule.to));
    }
  }

  return adjacency;
}

/**
 * Checks if adding `candidate` rule to `project.dependencies` would create a circular dependency.
 */
export function wouldCreateCycle(project: Project, candidate: DependencyRule): CycleCheckResult {
  // Direct self-dependency check
  const fromId = getTargetNodeId(candidate.from);
  const toId = getTargetNodeId(candidate.to);
  if (fromId === toId) {
    const label = describeTarget(project, candidate.from);
    return {
      hasCycle: true,
      cyclePath: [label, label],
      message: `لا يمكن ربط العنصر بنفسه (${label})`,
    };
  }

  const allRules = [...project.dependencies.filter((d) => d.id !== candidate.id), candidate];
  const graph = buildDependencyGraph(project, allRules);

  // Check if there is a path from candidate's prerequisites back to candidate.from
  const { childrenByParent } = buildIndexes(project);
  const startTargets: { node: string; label: string }[] = [];

  if (candidate.to.kind === 'children_of_parent' && candidate.to.componentId) {
    const children = (childrenByParent.get(candidate.to.componentId) ?? []).filter(
      (c) => !candidate.to.childTypeId || c.typeId === candidate.to.childTypeId
    );
    for (const c of children) {
      startTargets.push({ node: `comp:${c.id}`, label: c.code });
    }
  } else {
    startTargets.push({ node: toId, label: describeTarget(project, candidate.to) });
  }

  const fromLabel = describeTarget(project, candidate.from);

  for (const start of startTargets) {
    const visited = new Set<string>();
    const pathLabels: string[] = [fromLabel, start.label];

    const dfs = (current: string): boolean => {
      if (current === fromId) {
        return true;
      }
      if (visited.has(current)) return false;
      visited.add(current);

      const edges = graph.get(current) ?? [];
      for (const edge of edges) {
        pathLabels.push(edge.labelTo);
        if (dfs(edge.to)) return true;
        pathLabels.pop();
      }
      return false;
    };

    if (dfs(start.node)) {
      return {
        hasCycle: true,
        cyclePath: pathLabels,
        message: `ارتباط دائري ممنوع: ${pathLabels.join(' ← ')}`,
      };
    }
  }

  return { hasCycle: false, cyclePath: [] };
}

/**
 * Audits an entire project's existing dependencies for any circular chains.
 */
export function detectAllCycles(project: Project): string[][] {
  const graph = buildDependencyGraph(project, project.dependencies);
  const visited = new Set<string>();
  const inStack = new Set<string>();
  const cycles: string[][] = [];

  const dfs = (node: string, path: string[]) => {
    visited.add(node);
    inStack.add(node);

    const edges = graph.get(node) ?? [];
    for (const edge of edges) {
      if (!visited.has(edge.to)) {
        dfs(edge.to, [...path, edge.labelTo]);
      } else if (inStack.has(edge.to)) {
        cycles.push([...path, edge.labelTo]);
      }
    }

    inStack.delete(node);
  };

  for (const node of graph.keys()) {
    if (!visited.has(node)) {
      dfs(node, [node]);
    }
  }

  return cycles;
}

// --- Evaluation Engine ---

function evaluateRulePrerequisite(
  project: Project,
  rule: DependencyRule,
  indexes: ReturnType<typeof buildIndexes>
): { satisfied: boolean; blocker: BlockerInfo } {
  const { systemMap, componentMap, testMap, childrenByParent } = indexes;
  const target = rule.to;

  if (target.kind === 'system') {
    const prereqSys = systemMap.get(target.systemId);
    const satisfied = prereqSys ? isSystemComplete(prereqSys) : true;
    const label = prereqSys ? `${prereqSys.code} (${prereqSys.name})` : target.label ?? target.systemId;
    return {
      satisfied,
      blocker: {
        ruleId: rule.id,
        kind: rule.kind,
        sourceLabel: label,
        sourceSystemId: target.systemId,
        reason: rule.note || `يعتمد على اكتمال النظام ${label}`,
      },
    };
  }

  if (target.kind === 'component' && target.componentId) {
    const prereqComp = componentMap.get(target.componentId);
    const satisfied = prereqComp ? isComponentComplete(prereqComp) : true;
    const label = prereqComp ? `${prereqComp.code} (${prereqComp.name})` : target.label ?? target.componentId;
    return {
      satisfied,
      blocker: {
        ruleId: rule.id,
        kind: rule.kind,
        sourceLabel: label,
        sourceSystemId: prereqComp?.systemId ?? target.systemId,
        sourceComponentId: target.componentId,
        reason: rule.note || `يعتمد على اكتمال العنصر ${label}`,
      },
    };
  }

  if (target.kind === 'test') {
    let testEntry = target.testId ? testMap.get(target.testId) : undefined;
    if (!testEntry && target.componentId && target.testTemplateId) {
      const comp = componentMap.get(target.componentId);
      const found = comp?.tests.find((t) => t.templateId === target.testTemplateId);
      if (found) testEntry = testMap.get(found.id);
    }
    const satisfied = testEntry ? isTestPassed(testEntry.test) : true;
    const label = testEntry
      ? `${testEntry.component.code} — ${testEntry.test.name}`
      : target.label ?? 'اختبار سابق';
    return {
      satisfied,
      blocker: {
        ruleId: rule.id,
        kind: rule.kind,
        sourceLabel: label,
        sourceSystemId: testEntry?.system.id ?? target.systemId,
        sourceComponentId: testEntry?.component.id ?? target.componentId,
        sourceTestId: testEntry?.test.id ?? target.testId,
        reason: rule.note || `بانتظار نجاح اختبار ${label}`,
      },
    };
  }

  if (target.kind === 'children_of_parent' && target.componentId) {
    const parentComp = componentMap.get(target.componentId);
    const children = (childrenByParent.get(target.componentId) ?? []).filter(
      (c) => !target.childTypeId || c.typeId === target.childTypeId
    );
    const incompleteChildren = children.filter((c) => !isComponentComplete(c));
    const satisfied = incompleteChildren.length === 0;
    const firstIncomplete = incompleteChildren[0];
    const typeName =
      project.setup.types.find((t) => t.id === target.childTypeId)?.name ?? 'العناصر التابعة';

    const codesPreview = incompleteChildren
      .slice(0, 3)
      .map((c) => c.code)
      .join('، ');
    const moreText = incompleteChildren.length > 3 ? ` (+${incompleteChildren.length - 3})` : '';

    return {
      satisfied,
      blocker: {
        ruleId: rule.id,
        kind: rule.kind,
        sourceLabel: `${incompleteChildren.length} من ${typeName} غير مكتملة (${codesPreview}${moreText})`,
        sourceSystemId: firstIncomplete?.systemId ?? parentComp?.systemId ?? target.systemId,
        sourceComponentId: firstIncomplete?.id ?? target.componentId,
        reason:
          rule.note ||
          `يتطلب نجاح جميع ${typeName} التابعة لـ ${parentComp?.code ?? ''} — المتبقي: ${codesPreview}${moreText}`,
      },
    };
  }

  return {
    satisfied: true,
    blocker: {
      ruleId: rule.id,
      kind: rule.kind,
      sourceLabel: target.label ?? '',
      sourceSystemId: target.systemId,
      reason: '',
    },
  };
}

export function evaluateProject(project: Project): ProjectEvaluation {
  const indexes = buildIndexes(project);

  const systemBlockersMap = new Map<string, BlockerInfo[]>();
  const systemWarningsMap = new Map<string, BlockerInfo[]>();
  const compBlockersMap = new Map<string, BlockerInfo[]>();
  const compWarningsMap = new Map<string, BlockerInfo[]>();
  const testBlockersMap = new Map<string, BlockerInfo[]>();
  const testWarningsMap = new Map<string, BlockerInfo[]>();

  const pushInfo = (map: Map<string, BlockerInfo[]>, key: string, info: BlockerInfo) => {
    const list = map.get(key) ?? [];
    list.push(info);
    map.set(key, list);
  };

  // 1. Evaluate all explicit dependency rules
  for (const rule of project.dependencies) {
    const { satisfied, blocker } = evaluateRulePrerequisite(project, rule, indexes);
    if (satisfied) continue;

    if (rule.from.kind === 'system') {
      pushInfo(
        rule.kind === 'blocking' ? systemBlockersMap : systemWarningsMap,
        rule.from.systemId,
        blocker
      );
    } else if (rule.from.kind === 'component' && rule.from.componentId) {
      pushInfo(
        rule.kind === 'blocking' ? compBlockersMap : compWarningsMap,
        rule.from.componentId,
        blocker
      );
    } else if (rule.from.kind === 'test') {
      let targetTestId = rule.from.testId;
      if (!targetTestId && rule.from.componentId && rule.from.testTemplateId) {
        const comp = indexes.componentMap.get(rule.from.componentId);
        targetTestId = comp?.tests.find((t) => t.templateId === rule.from.testTemplateId)?.id;
      }
      if (targetTestId) {
        pushInfo(
          rule.kind === 'blocking' ? testBlockersMap : testWarningsMap,
          targetTestId,
          blocker
        );
      }
    }
  }

  const systemsEval: Record<string, SystemEvaluation> = {};
  const componentsEval: Record<string, ComponentEvaluation> = {};
  const testsEval: Record<string, TestEvaluation> = {};

  const failedOrRetest: AttentionTestItem[] = [];
  const readyToInvite: AttentionTestItem[] = [];
  const blockedItems: BlockedSummaryItem[] = [];

  let totalRequiredTestsAll = 0;
  let passedRequiredTestsAll = 0;
  let totalComponentsCount = 0;
  let blockedSystemsCount = 0;

  for (const sys of project.systems) {
    const sysBlockers = systemBlockersMap.get(sys.id) ?? [];
    const sysWarnings = systemWarningsMap.get(sys.id) ?? [];

    if (sysBlockers.length > 0) {
      blockedSystemsCount += 1;
      blockedItems.push({
        scope: 'system',
        systemId: sys.id,
        systemCode: sys.code,
        label: `نظام ${sys.code} — ${sys.name}`,
        blockers: sysBlockers,
      });
    }

    let sysTotalReq = 0;
    let sysPassedReq = 0;
    let sysBulkPlanned = 0;
    let sysBulkInstalled = 0;
    let sysBulkTested = 0;
    let sysHasBulk = false;
    let sysAttentionCount = 0;
    let sysReadyCount = 0;

    for (const comp of sys.components) {
      totalComponentsCount += 1;

      const directCompBlockers = compBlockersMap.get(comp.id) ?? [];
      const directCompWarnings = compWarningsMap.get(comp.id) ?? [];
      const inheritedCompBlockers = [...sysBlockers, ...directCompBlockers];
      const inheritedCompWarnings = [...sysWarnings, ...directCompWarnings];

      if (directCompBlockers.length > 0) {
        blockedItems.push({
          scope: 'component',
          systemId: sys.id,
          systemCode: sys.code,
          componentId: comp.id,
          componentCode: comp.code,
          label: `${comp.code} — ${comp.name}`,
          blockers: directCompBlockers,
        });
      }

      const templates = project.setup.testTemplates[comp.typeId] ?? [];
      const sortedTests = [...comp.tests].sort((a, b) => a.order - b.order);

      let compTotalReq = 0;
      let compPassedReq = 0;

      sortedTests.forEach((test, idx) => {
        const directTestBlockers = [...(testBlockersMap.get(test.id) ?? [])];
        const directTestWarnings = [...(testWarningsMap.get(test.id) ?? [])];

        // Sequential prerequisite inside the same component
        const tpl = templates.find((tp) => tp.id === test.templateId);
        const requiresPrev = tpl ? tpl.requiresPrevious : idx > 0;
        if (requiresPrev && idx > 0) {
          const prevTest = sortedTests[idx - 1];
          if (prevTest.required && prevTest.status !== 'passed') {
            directTestBlockers.push({
              ruleId: `seq_${comp.id}_${prevTest.id}`,
              kind: 'blocking',
              sourceLabel: `${comp.code} — ${prevTest.name}`,
              sourceSystemId: sys.id,
              sourceComponentId: comp.id,
              sourceTestId: prevTest.id,
              reason: `يتطلب نجاح الاختبار السابق «${prevTest.name}» أولاً`,
            });
          }
        }

        const allTestBlockers = [...inheritedCompBlockers, ...directTestBlockers];
        const allTestWarnings = [...inheritedCompWarnings, ...directTestWarnings];
        const isBlocked = allTestBlockers.length > 0;

        // Only add explicitly blocked tests (not just every test inside an already-blocked system) to avoid noise
        const hasOwnSpecificBlocker = (testBlockersMap.get(test.id)?.length ?? 0) > 0;
        if (hasOwnSpecificBlocker && test.status !== 'passed') {
          blockedItems.push({
            scope: 'test',
            systemId: sys.id,
            systemCode: sys.code,
            componentId: comp.id,
            componentCode: comp.code,
            testId: test.id,
            label: `${comp.code}: ${test.name}`,
            blockers: testBlockersMap.get(test.id) ?? [],
          });
        }

        const attentionReasons: string[] = [];
        if (test.status === 'failed') attentionReasons.push('الاختبار راسب');
        if (test.status === 'retest') attentionReasons.push('مطلوب إعادة فحص');
        if (test.reviewCode === 'C') attentionReasons.push('كود مراجعة C (إعادة تقديم)');
        if (test.reviewCode === 'D') attentionReasons.push('كود مراجعة D (مرفوض)');

        const needsAttention = attentionReasons.length > 0;
        if (needsAttention) {
          sysAttentionCount += 1;
          failedOrRetest.push({
            systemId: sys.id,
            systemCode: sys.code,
            systemName: sys.name,
            componentId: comp.id,
            componentCode: comp.code,
            componentName: comp.name,
            test,
            reasons: attentionReasons,
          });
        }

        // Ready to execute: not blocked, not already passed/na/in_progress/failed/retest
        const isReadyToInvite =
          !isBlocked && (test.status === 'ready' || test.status === 'not_started');

        if (isReadyToInvite) {
          sysReadyCount += 1;
          readyToInvite.push({
            systemId: sys.id,
            systemCode: sys.code,
            systemName: sys.name,
            componentId: comp.id,
            componentCode: comp.code,
            componentName: comp.name,
            test,
            reasons: [
              test.status === 'ready'
                ? 'جاهز للتنفيذ — المتطلبات السابقة مكتملة'
                : 'جميع المتطلبات السابقة مكتملة — يمكن البدء الآن',
            ],
          });
        }

        if (test.required && test.status !== 'na') {
          compTotalReq += 1;
          sysTotalReq += 1;
          totalRequiredTestsAll += 1;
          if (test.status === 'passed') {
            compPassedReq += 1;
            sysPassedReq += 1;
            passedRequiredTestsAll += 1;
          }
        }

        testsEval[test.id] = {
          testId: test.id,
          componentId: comp.id,
          systemId: sys.id,
          isBlocked,
          blockers: allTestBlockers,
          warnings: allTestWarnings,
          isReadyToInvite,
          needsAttention,
          attentionReasons,
        };
      });

      let bulkPercent: number | null = null;
      if (comp.qty && comp.qty.planned > 0) {
        sysHasBulk = true;
        sysBulkPlanned += comp.qty.planned;
        sysBulkInstalled += Math.min(comp.qty.installed, comp.qty.planned);
        sysBulkTested += Math.min(comp.qty.tested, comp.qty.planned);
        bulkPercent = Math.min(100, Math.round((comp.qty.tested / comp.qty.planned) * 100));
      }

      componentsEval[comp.id] = {
        componentId: comp.id,
        systemId: sys.id,
        isBlocked: inheritedCompBlockers.length > 0,
        blockers: inheritedCompBlockers,
        warnings: inheritedCompWarnings,
        totalRequiredTests: compTotalReq,
        passedRequiredTests: compPassedReq,
        testPercent:
          compTotalReq > 0
            ? Math.min(100, Math.max(0, Math.round((compPassedReq / compTotalReq) * 100)))
            : 100,
        bulkPercent,
        isComplete: isComponentComplete(comp),
      };
    }

    const testPercent =
      sysTotalReq > 0
        ? Math.min(100, Math.max(0, Math.round((sysPassedReq / sysTotalReq) * 100)))
        : 0;
    const bulkPercent =
      sysBulkPlanned > 0 ? Math.min(100, Math.round((sysBulkTested / sysBulkPlanned) * 100)) : 0;

    const bulkWeight = sysHasBulk
      ? Math.min(100, Math.max(0, project.setup.bulkConfig?.weightInSystemProgress ?? 25)) / 100
      : 0;
    const overallPercent = sysHasBulk
      ? Math.round(testPercent * (1 - bulkWeight) + bulkPercent * bulkWeight)
      : testPercent;

    systemsEval[sys.id] = {
      systemId: sys.id,
      totalRequiredTests: sysTotalReq,
      passedRequiredTests: sysPassedReq,
      testPercent,
      hasBulk: sysHasBulk,
      bulkPlanned: sysBulkPlanned,
      bulkInstalled: sysBulkInstalled,
      bulkTested: sysBulkTested,
      bulkPercent,
      overallPercent,
      isComplete: isSystemComplete(sys),
      isBlocked: sysBlockers.length > 0,
      blockers: sysBlockers,
      warnings: sysWarnings,
      attentionCount: sysAttentionCount,
      readyToInviteCount: sysReadyCount,
    };
  }

  // Sort readyToInvite so explicitly 'ready' status tests appear before 'not_started'
  readyToInvite.sort((a, b) => {
    if (a.test.status === 'ready' && b.test.status !== 'ready') return -1;
    if (b.test.status === 'ready' && a.test.status !== 'ready') return 1;
    return a.componentCode.localeCompare(b.componentCode);
  });

  const overallPercentAll =
    totalRequiredTestsAll > 0
      ? Math.round((passedRequiredTestsAll / totalRequiredTestsAll) * 100)
      : 0;

  return {
    systems: systemsEval,
    components: componentsEval,
    tests: testsEval,
    failedOrRetest,
    readyToInvite,
    blockedItems,
    totals: {
      systemsCount: project.systems.length,
      componentsCount: totalComponentsCount,
      totalRequiredTests: totalRequiredTestsAll,
      passedRequiredTests: passedRequiredTestsAll,
      overallPercent: overallPercentAll,
      attentionCount: failedOrRetest.length,
      readyToInviteCount: readyToInvite.length,
      blockedSystemsCount,
    },
  };
}
