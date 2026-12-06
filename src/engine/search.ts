import {
  ComponentIconKey,
  ComponentItem,
  ComponentTest,
  Project,
  SystemItem,
  TestHistoryEntry,
} from '../types';
import { BlockerInfo, ProjectEvaluation } from './dependencies';
import { ProjectScheduleEvaluation, ScheduleBarItem } from './schedule';

export interface UnifiedHistoryItem extends TestHistoryEntry {
  testId: string;
  testName: string;
}

export interface AssetNextAction {
  tone: 'critical' | 'blocked' | 'ready' | 'pending' | 'done';
  headline: string;
  detail: string;
  actionKind: 'retest' | 'invite' | 'jump_blocker' | 'follow_wir' | 'none';
  targetTestId?: string;
  blockerSystemId?: string;
  blockerComponentId?: string;
}

export interface AssetSearchResult {
  id: string;
  kind: 'component' | 'system';
  score: number;
  matchHint: string;
  systemId: string;
  systemCode: string;
  systemName: string;
  componentId?: string;
  code: string;
  name: string;
  typeName: string;
  typeIcon: ComponentIconKey;
  location: string;
  parentCode?: string;
  loopId?: string;
  percent: number;
  isBlocked: boolean;
  blockers: BlockerInfo[];
  wirs: string[];
  tests: ComponentTest[];
  qty?: ComponentItem['qty'];
  scheduleBar?: ScheduleBarItem;
  nextAction: AssetNextAction;
  history: UnifiedHistoryItem[];
}

/**
 * Normalizes Arabic & English text so searches match cleanly regardless of Alef/Hamza,
 * Teh-Marbuta, diacritics, extra spaces, or letter casing.
 */
export function normalizeSearchText(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '') // Arabic diacritics
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeComponentNextAction(
  comp: ComponentItem,
  evaluation: ProjectEvaluation
): AssetNextAction {
  const cEval = evaluation.components[comp.id];
  const sortedTests = [...comp.tests].sort((a, b) => a.order - b.order);

  // 1. Critical failure / retest / Code C-D
  const failedTest = sortedTests.find(
    (t) =>
      t.status === 'failed' ||
      t.status === 'retest' ||
      t.reviewCode === 'C' ||
      t.reviewCode === 'D'
  );
  if (failedTest) {
    return {
      tone: 'critical',
      headline: `معالجة وإعادة فحص: ${failedTest.name}`,
      detail:
        failedTest.note ||
        `الحالة الحالية تتطلب تصحيحاً وإعادة تقديم ${failedTest.wirNumber ? `(${failedTest.wirNumber})` : ''}`,
      actionKind: 'retest',
      targetTestId: failedTest.id,
    };
  }

  // 2. Blocked at component/system level
  if (cEval?.isBlocked && cEval.blockers.length > 0) {
    const first = cEval.blockers[0];
    return {
      tone: 'blocked',
      headline: `محجوب — بانتظار ${first.sourceLabel}`,
      detail: first.reason,
      actionKind: 'jump_blocker',
      blockerSystemId: first.sourceSystemId,
      blockerComponentId: first.sourceComponentId,
    };
  }

  // 3. Invited / Waiting Consultant Reply
  const invitedTest = sortedTests.find((t) => t.status === 'invited' || t.status === 'done');
  if (invitedTest) {
    return {
      tone: 'pending',
      headline: `متابعة رد الاستشاري على: ${invitedTest.name}`,
      detail: invitedTest.wirNumber
        ? `رقم الدعوة ${invitedTest.wirNumber}${invitedTest.testDate ? ` · الموعد ${invitedTest.testDate}` : ''}`
        : 'بانتظار تسجيل رقم WIR وكود المراجعة',
      actionKind: 'follow_wir',
      targetTestId: invitedTest.id,
    };
  }

  // 4. Ready to invite right now
  const readyTest = sortedTests.find((t) => evaluation.tests[t.id]?.isReadyToInvite);
  if (readyTest) {
    return {
      tone: 'ready',
      headline: `جاهز الآن لإصدار WIR: ${readyTest.name}`,
      detail: 'جميع المتطلبات والاختبارات السابقة مكتملة ومعتمدة — يمكنك الدعوة مباشرة.',
      actionKind: 'invite',
      targetTestId: readyTest.id,
    };
  }

  // 5. Blocked at a specific test level
  const blockedTest = sortedTests.find(
    (t) => t.status !== 'passed' && evaluation.tests[t.id]?.isBlocked
  );
  if (blockedTest) {
    const first = evaluation.tests[blockedTest.id]?.blockers[0];
    if (first) {
      return {
        tone: 'blocked',
        headline: `اختبار «${blockedTest.name}» محجوب`,
        detail: first.reason,
        actionKind: 'jump_blocker',
        blockerSystemId: first.sourceSystemId,
        blockerComponentId: first.sourceComponentId,
      };
    }
  }

  // 6. Bulk quantity remaining
  if (comp.qty && comp.qty.planned > 0 && comp.qty.tested < comp.qty.planned) {
    const rem = comp.qty.planned - comp.qty.tested;
    return {
      tone: 'ready',
      headline: `استكمال اختبار الكمية المتبقية (${rem} ${comp.qty.unit})`,
      detail: `المختبر ${comp.qty.tested} من أصل ${comp.qty.planned} ${comp.qty.unit}.`,
      actionKind: 'none',
    };
  }

  return {
    tone: 'done',
    headline: 'العنصر مكتمل ومعتمد بالكامل ✓',
    detail: 'جميع الاختبارات المطلوبة ناجحة ومغلقة.',
    actionKind: 'none',
  };
}

function computeSystemNextAction(
  sys: SystemItem,
  evaluation: ProjectEvaluation
): AssetNextAction {
  const sEval = evaluation.systems[sys.id];
  if (sEval?.isBlocked && sEval.blockers.length > 0) {
    const first = sEval.blockers[0];
    return {
      tone: 'blocked',
      headline: `النظام محجوب — بانتظار ${first.sourceLabel}`,
      detail: first.reason,
      actionKind: 'jump_blocker',
      blockerSystemId: first.sourceSystemId,
      blockerComponentId: first.sourceComponentId,
    };
  }
  if (sEval && sEval.attentionCount > 0) {
    return {
      tone: 'critical',
      headline: `معالجة ${sEval.attentionCount} اختبارات تحتاج انتباه`,
      detail: 'يوجد اختبارات راسبة أو مرفوضة تعيق إغلاق النظام.',
      actionKind: 'none',
    };
  }
  if (sEval && sEval.readyToInviteCount > 0) {
    return {
      tone: 'ready',
      headline: `إصدار WIR لعدد ${sEval.readyToInviteCount} اختبارات جاهزة`,
      detail: 'المتطلبات مكتملة ويمكن المضي في دعوة الاستشاري.',
      actionKind: 'none',
    };
  }
  if (sEval?.isComplete) {
    return {
      tone: 'done',
      headline: 'النظام مكتمل ومعتمد بالكامل ✓',
      detail: 'جاهز للتسليم النهائي.',
      actionKind: 'none',
    };
  }
  return {
    tone: 'pending',
    headline: 'قيد المتابعة والاختبار',
    detail: `نسبة الإنجاز الحالية ${sEval?.overallPercent ?? 0}%.`,
    actionKind: 'none',
  };
}

function buildComponentHistory(comp: ComponentItem): UnifiedHistoryItem[] {
  const list: UnifiedHistoryItem[] = [];
  for (const test of comp.tests) {
    for (const h of test.history) {
      list.push({
        ...h,
        testId: test.id,
        testName: test.name,
      });
    }
  }
  return list.sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''));
}

export function searchProjectAssets(
  project: Project,
  evaluation: ProjectEvaluation,
  schedule: ProjectScheduleEvaluation,
  rawQuery: string,
  limit = 25
): AssetSearchResult[] {
  const q = normalizeSearchText(rawQuery);
  const tokens = q ? q.split(' ').filter(Boolean) : [];
  const typeMap = new Map(project.setup.types.map((t) => [t.id, t]));
  const results: AssetSearchResult[] = [];

  for (const sys of project.systems) {
    const sEval = evaluation.systems[sys.id];
    const sBar = schedule.systemBars[sys.id];
    const sysWirs = sBar?.activeWirs ?? [];

    // Score System itself
    let sysScore = 0;
    let sysHint = 'نظام رئيسي';

    if (tokens.length === 0) {
      sysScore = sEval?.isBlocked ? 65 : sEval?.attentionCount ? 75 : 50;
    } else {
      const normCode = normalizeSearchText(sys.code);
      const normName = normalizeSearchText(sys.name);
      const allSysText = `${normCode} ${normName} ${normalizeSearchText(sysWirs.join(' '))}`;
      const matchesAll = tokens.every((tk) => allSysText.includes(tk));
      if (matchesAll) {
        if (normCode === q) {
          sysScore = 100;
          sysHint = 'تطابق مباشر مع كود النظام';
        } else if (normCode.startsWith(q)) {
          sysScore = 88;
          sysHint = 'كود النظام';
        } else if (normName.includes(q)) {
          sysScore = 72;
          sysHint = 'اسم النظام';
        } else {
          sysScore = 55;
          sysHint = 'مطابقة ضمن النظام';
        }
      }
    }

    if (sysScore > 0) {
      results.push({
        id: `sys:${sys.id}`,
        kind: 'system',
        score: sysScore,
        matchHint: sysHint,
        systemId: sys.id,
        systemCode: sys.code,
        systemName: sys.name,
        code: sys.code,
        name: sys.name,
        typeName: 'نظام كهربائي',
        typeIcon: 'panel',
        location: `${sys.components.length} عنصر في النظام`,
        percent: sEval?.overallPercent ?? 0,
        isBlocked: sEval?.isBlocked ?? false,
        blockers: sEval?.blockers ?? [],
        wirs: sysWirs,
        tests: [],
        scheduleBar: sBar,
        nextAction: computeSystemNextAction(sys, evaluation),
        history: [],
      });
    }

    // Score every Component inside this System
    for (const comp of sys.components) {
      const cEval = evaluation.components[comp.id];
      const cBar = schedule.componentBars[comp.id];
      const typeDef = typeMap.get(comp.typeId);
      const compWirs = Array.from(
        new Set(comp.tests.map((t) => t.wirNumber.trim()).filter(Boolean))
      );

      let score = 0;
      let matchHint = typeDef?.name ?? comp.typeId;

      if (tokens.length === 0) {
        // Default priority order when opening global search before typing
        const hasAttention = comp.tests.some((t) => evaluation.tests[t.id]?.needsAttention);
        const hasReady = comp.tests.some((t) => evaluation.tests[t.id]?.isReadyToInvite);
        if (hasAttention) {
          score = 95;
          matchHint = 'يحتاج تدخل الآن';
        } else if (cBar?.isOverdue) {
          score = 90;
          matchHint = 'متأخر عن الجدول';
        } else if (hasReady) {
          score = 80;
          matchHint = 'جاهز لإصدار WIR';
        } else {
          score = 40;
        }
      } else {
        const normCode = normalizeSearchText(comp.code);
        const normName = normalizeSearchText(comp.name);
        const normLoc = normalizeSearchText(comp.location);
        const normSys = normalizeSearchText(`${sys.code} ${sys.name}`);
        const normType = normalizeSearchText(`${typeDef?.name ?? ''} ${(typeDef?.aliases ?? []).join(' ')}`);
        const normParent = normalizeSearchText(comp.parentCode ?? '');
        const normLoop = normalizeSearchText(comp.loopId ?? '');
        const normWirs = normalizeSearchText(compWirs.join(' '));
        const normTests = normalizeSearchText(
          comp.tests.map((t) => `${t.name} ${t.note} ${t.wirNumber} code ${t.reviewCode}`).join(' ')
        );

        const combined = `${normCode} ${normName} ${normLoc} ${normSys} ${normType} ${normParent} ${normLoop} ${normWirs} ${normTests}`;
        const matchesAll = tokens.every((tk) => combined.includes(tk));

        if (matchesAll) {
          if (normCode === q) {
            score = 100;
            matchHint = 'تطابق مباشر مع الكود';
          } else if (normCode.startsWith(q)) {
            score = 90;
            matchHint = 'كود العنصر';
          } else if (compWirs.some((w) => normalizeSearchText(w).includes(q))) {
            const matchedWir = compWirs.find((w) => normalizeSearchText(w).includes(q));
            score = 86;
            matchHint = `WIR: ${matchedWir}`;
          } else if (normCode.includes(q)) {
            score = 82;
            matchHint = 'كود العنصر';
          } else if (normName.includes(q)) {
            score = 74;
            matchHint = 'الاسم';
          } else if (normTests.includes(q)) {
            const matchedTest = comp.tests.find((t) =>
              normalizeSearchText(`${t.name} ${t.note}`).includes(q)
            );
            score = 68;
            matchHint = matchedTest ? `اختبار: ${matchedTest.name}` : 'اختبار';
          } else if (normLoc.includes(q)) {
            score = 62;
            matchHint = `الموقع: ${comp.location}`;
          } else if (normParent.includes(q) || normLoop.includes(q)) {
            score = 60;
            matchHint = comp.parentCode ? `تابع لـ ${comp.parentCode}` : `لوب ${comp.loopId}`;
          } else {
            score = 52;
            matchHint = `ضمن ${sys.code}`;
          }
        }
      }

      if (score > 0) {
        results.push({
          id: `comp:${comp.id}`,
          kind: 'component',
          score,
          matchHint,
          systemId: sys.id,
          systemCode: sys.code,
          systemName: sys.name,
          componentId: comp.id,
          code: comp.code,
          name: comp.name,
          typeName: typeDef?.name ?? comp.typeId,
          typeIcon: typeDef?.icon ?? 'device',
          location: comp.location || 'غير محدد',
          parentCode: comp.parentCode,
          loopId: comp.loopId,
          percent: cEval?.testPercent ?? 0,
          isBlocked: cEval?.isBlocked ?? false,
          blockers: cEval?.blockers ?? [],
          wirs: compWirs,
          tests: [...comp.tests].sort((a, b) => a.order - b.order),
          qty: comp.qty,
          scheduleBar: cBar,
          nextAction: computeComponentNextAction(comp, evaluation),
          history: buildComponentHistory(comp),
        });
      }
    }
  }

  return results
    .sort((a, b) => b.score - a.score || a.code.localeCompare(b.code))
    .slice(0, limit);
}
