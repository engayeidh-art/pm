import { Project, ReviewCode, TestStatus } from '../types';
import { ProjectEvaluation } from './dependencies';
import { diffDays, ProjectScheduleEvaluation, WirRegisterSummary } from './schedule';
import { parseReviewCode, parseStatusValue } from './excel';
import { STATUS_LABEL_MAP } from '../defaults';

export interface WirLogUpdateAction {
  systemId: string;
  componentId: string;
  componentCode: string;
  testId: string;
  testName: string;
  wirNumber: string;
  status: TestStatus;
  reviewCode: ReviewCode;
  testDate: string;
  note: string;
  matchedBy: 'wir' | 'code_and_test' | 'code_next_test';
}

export interface WirLogPastePreview {
  updates: WirLogUpdateAction[];
  unmatchedLines: string[];
}

function inferStatusFromReviewCode(code: ReviewCode, explicitStatus: TestStatus | null): TestStatus {
  if (explicitStatus) return explicitStatus;
  if (code === 'A' || code === 'B') return 'passed';
  if (code === 'C') return 'retest';
  if (code === 'D') return 'failed';
  return 'invited';
}

function extractExplicitStatus(raw: string): TestStatus | null {
  const s = raw.trim();
  if (!s) return null;
  const lower = s.toLowerCase();
  const knownTokens = [
    'passed', 'pass', 'ok', 'approved', 'complete', 'completed', 'ناجح', 'معتمد', 'مكتمل',
    'failed', 'fail', 'rejected', 'ncr', 'راسب', 'مرفوض', 'فشل',
    'retest', 're-test', 'reinspection', 'إعادة فحص', 'اعادة فحص', 'إعادة',
    'invited', 'submitted', 'مدعو', 'تمت الدعوة',
    'done', 'tested', 'inspected', 'منفذ', 'تم الفحص',
    'ready', 'جاهز',
    'not started', 'not_started', 'لم يبدأ',
  ];
  if (knownTokens.includes(lower)) {
    return parseStatusValue(s);
  }
  return null;
}

/**
 * Deterministic zero-friction parser for pasted WIR_Log rows from Excel / AI outputs / consultant replies.
 * Supports:
 * 1) Tab-separated or comma-separated Excel WIR_Log rows (with or without header row):
 *    WIR Number | System | Tag/Code | Component Name | Test Name | Status | Review Code | Test Date | Note
 * 2) Concise human or AI lines:
 *    - "WIR-EL-103 Code A"
 *    - "WIR-EL-104 Code C إعادة فحص العزل"
 *    - "CBL-LCP-03 Continuity WIR-EL-205 Passed Code A 2025-05-12"
 */
export function parseWirLogPaste(project: Project, rawText: string): WirLogPastePreview {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const updates: WirLogUpdateAction[] = [];
  const unmatchedLines: string[] = [];

  // Build lookup tables across the active project
  type TestRef = {
    systemId: string;
    componentId: string;
    componentCode: string;
    testId: string;
    testName: string;
    currentWir: string;
    currentStatus: TestStatus;
    currentReview: ReviewCode;
    currentDate: string;
    currentNote: string;
  };

  const allRefs: TestRef[] = [];
  const refsByWir = new Map<string, TestRef[]>();
  const refsByCompCode = new Map<string, TestRef[]>();

  for (const sys of project.systems) {
    for (const comp of sys.components) {
      const codeKey = comp.code.trim().toUpperCase();
      for (const t of comp.tests) {
        const ref: TestRef = {
          systemId: sys.id,
          componentId: comp.id,
          componentCode: comp.code,
          testId: t.id,
          testName: t.name,
          currentWir: t.wirNumber,
          currentStatus: t.status,
          currentReview: t.reviewCode,
          currentDate: t.testDate,
          currentNote: t.note,
        };
        allRefs.push(ref);

        const compArr = refsByCompCode.get(codeKey) ?? [];
        compArr.push(ref);
        refsByCompCode.set(codeKey, compArr);

        if (t.wirNumber.trim()) {
          const wirKey = t.wirNumber.trim().toUpperCase();
          const wirArr = refsByWir.get(wirKey) ?? [];
          wirArr.push(ref);
          refsByWir.set(wirKey, wirArr);
        }
      }
    }
  }

  const todayIso = new Date().toISOString().slice(0, 10);

  for (const line of lines) {
    // Skip header row if pasted directly from Excel WIR_Log
    const lowerLine = line.toLowerCase();
    if (
      (lowerLine.includes('wir number') || lowerLine.includes('رقم wir')) &&
      (lowerLine.includes('tag/code') || lowerLine.includes('status') || lowerLine.includes('review code'))
    ) {
      continue;
    }

    const isTabular = line.includes('\t') || line.includes('|');
    const cols = isTabular
      ? line.split(/\t|\|/).map((c) => c.trim())
      : [];

    // Extract structured tokens from either tabular cells or freeform line
    let wirNumber = '';
    let compCode = '';
    let testHint = '';
    let reviewCode: ReviewCode = '';
    let explicitStatus: TestStatus | null = null;
    let testDate = '';
    let note = '';

    if (cols.length >= 2) {
      // Inspect each column smartly regardless of exact column ordering
      for (const col of cols) {
        if (!col) continue;
        const upper = col.toUpperCase();

        if (!wirNumber && /^(WIR|RFIA|ITR)[-_/A-Z0-9]+$/i.test(col)) {
          wirNumber = upper;
          continue;
        }
        if (!compCode && refsByCompCode.has(upper)) {
          compCode = upper;
          continue;
        }
        if (!reviewCode) {
          const rc = parseReviewCode(col);
          if (rc) {
            reviewCode = rc;
            continue;
          }
        }
        if (!testDate && /^\d{4}-\d{2}-\d{2}$/.test(col)) {
          testDate = col;
          continue;
        }
        if (!explicitStatus) {
          const st = extractExplicitStatus(col);
          if (st) {
            explicitStatus = st;
            continue;
          }
        }
        if (!testHint) {
          // Check if col matches any test name in project
          const matchesTest = allRefs.some(
            (r) =>
              r.testName.toLowerCase() === col.toLowerCase() ||
              r.testName.toLowerCase().includes(col.toLowerCase())
          );
          if (matchesTest) {
            testHint = col;
            continue;
          }
        }
        // Remaining descriptive text becomes note (ignore system codes or component names)
        const isCompName = allRefs.some((r) => r.componentCode.toUpperCase() === compCode && col.length > 2 && project.systems.some((s) => s.code.toUpperCase() === upper || s.components.some((c) => c.name === col)));
        if (!isCompName && !note) {
          note = col;
        }
      }
    } else {
      // Freeform line parsing (e.g. "WIR-EL-103 Code A" or "CBL-LCP-03 Megger WIR-EL-209 Code B ملاحظة")
      const wirMatch = line.match(/\b((?:WIR|RFIA|ITR)[-_/A-Z0-9]+)\b/i);
      if (wirMatch) wirNumber = wirMatch[1].toUpperCase();

      const dateMatch = line.match(/\b(\d{4}-\d{2}-\d{2})\b/);
      if (dateMatch) testDate = dateMatch[1];

      const codeMatch =
        line.match(/\bCode\s*([ABCD])\b/i) ||
        line.match(/(?:^|[\s,:;-])([ABCD])(?=$|[\s,:;-])/);
      if (codeMatch) {
        reviewCode = codeMatch[1].toUpperCase() as ReviewCode;
      }

      // Check for any known component code in line
      for (const knownCode of refsByCompCode.keys()) {
        if (line.toUpperCase().includes(knownCode)) {
          compCode = knownCode;
          break;
        }
      }

      // Check for explicit status keywords
      const statusKeywords: [RegExp, TestStatus][] = [
        [/\b(passed|approved|معتمد|ناجح)\b/i, 'passed'],
        [/\b(failed|rejected|مرفوض|راسب)\b/i, 'failed'],
        [/\b(retest|إعادة فحص|اعادة فحص)\b/i, 'retest'],
        [/\b(invited|مدعو|تمت الدعوة)\b/i, 'invited'],
        [/\b(done|منفذ|تم الفحص)\b/i, 'done'],
        [/\b(ready|جاهز)\b/i, 'ready'],
      ];
      for (const [rx, st] of statusKeywords) {
        if (rx.test(line)) {
          explicitStatus = st;
          break;
        }
      }

      // Check for test name in line
      const candidateRefs = compCode ? refsByCompCode.get(compCode) ?? [] : allRefs;
      for (const r of candidateRefs) {
        if (line.toLowerCase().includes(r.testName.toLowerCase())) {
          testHint = r.testName;
          break;
        }
      }

      // Extract trailing note after "-" or ":" or "ملاحظة"
      const noteMatch = line.match(/(?:ملاحظة[:\s]*|note[:\s]*|—\s*)(.+)$/i);
      if (noteMatch) note = noteMatch[1].trim();
    }

    // Resolve matched test(s)
    const resolvedStatus = inferStatusFromReviewCode(reviewCode, explicitStatus);

    if (compCode) {
      const compTests = refsByCompCode.get(compCode) ?? [];
      let target: TestRef | undefined;
      let matchedBy: WirLogUpdateAction['matchedBy'] = 'code_next_test';

      if (testHint) {
        target = compTests.find(
          (t) =>
            t.testName.toLowerCase() === testHint.toLowerCase() ||
            t.testName.toLowerCase().includes(testHint.toLowerCase())
        );
        if (target) matchedBy = 'code_and_test';
      }
      if (!target && wirNumber) {
        target = compTests.find((t) => t.currentWir.toUpperCase() === wirNumber);
        if (target) matchedBy = 'wir';
      }
      if (!target) {
        target =
          compTests.find((t) => t.currentStatus !== 'passed') ?? compTests[compTests.length - 1];
      }

      if (target) {
        updates.push({
          systemId: target.systemId,
          componentId: target.componentId,
          componentCode: target.componentCode,
          testId: target.testId,
          testName: target.testName,
          wirNumber: wirNumber || target.currentWir,
          status: resolvedStatus,
          reviewCode: reviewCode || target.currentReview,
          testDate: testDate || target.currentDate || todayIso,
          note: note || target.currentNote,
          matchedBy,
        });
        continue;
      }
    }

    if (wirNumber && refsByWir.has(wirNumber)) {
      const wirTargets = refsByWir.get(wirNumber)!;
      for (const target of wirTargets) {
        if (
          testHint &&
          !target.testName.toLowerCase().includes(testHint.toLowerCase())
        ) {
          continue;
        }
        updates.push({
          systemId: target.systemId,
          componentId: target.componentId,
          componentCode: target.componentCode,
          testId: target.testId,
          testName: target.testName,
          wirNumber,
          status: resolvedStatus,
          reviewCode: reviewCode || target.currentReview,
          testDate: testDate || target.currentDate || todayIso,
          note: note || target.currentNote,
          matchedBy: 'wir',
        });
      }
      continue;
    }

    unmatchedLines.push(line);
  }

  // Deduplicate by testId (keep latest line)
  const dedupMap = new Map<string, WirLogUpdateAction>();
  for (const u of updates) {
    dedupMap.set(u.testId, u);
  }

  return {
    updates: Array.from(dedupMap.values()),
    unmatchedLines,
  };
}

/**
 * Generates a crisp, ready-to-paste Arabic WhatsApp / Daily Briefing summary
 * so the engineer never has to manually compile numbers and statuses.
 */
export function buildDailyWhatsAppReport(
  project: Project,
  evaluation: ProjectEvaluation,
  schedule: ProjectScheduleEvaluation,
  wirRegister: WirRegisterSummary
): string {
  const lines: string[] = [
    `*تقرير المتابعة اليومي — ${project.name} (${project.code})*`,
    `التاريخ: ${schedule.todayIso}`,
    ``,
    `• الإنجاز الفعلي: ${schedule.actualOverallPercent}% (المخطط: ${schedule.plannedOverallPercent}%)`,
    `• الانتهاء المتوقع: ${schedule.projectForecastFinish}${
      schedule.projectSlippageDays > 0 ? ` (انزلاق +${schedule.projectSlippageDays} أيام)` : ' (في الموعد ✓)'
    }`,
    `• سجل WIR: ${wirRegister.totals.totalPackages} إجمالي | ${wirRegister.totals.approved} معتمد | ${wirRegister.totals.pendingReply} بانتظار الرد | ${wirRegister.totals.rejected} مرفوض`,
  ];

  const rejectedPkgs = wirRegister.packages.filter((p) => p.state === 'rejected');
  if (rejectedPkgs.length > 0) {
    lines.push(``, `*ملاحظات عاجلة (Code C/D / إعادة فحص):*`);
    for (const pkg of rejectedPkgs.slice(0, 5)) {
      const itemsText = pkg.items.map((i) => `${i.componentCode} (${i.testName})`).join('، ');
      lines.push(`- ${pkg.wirNumber} [${pkg.overallReviewCode ? `Code ${pkg.overallReviewCode}` : 'مرفوض'}]: ${itemsText}`);
    }
  }

  const overduePending = wirRegister.packages.filter(
    (p) => p.state === 'pending_reply' && p.testDate && diffDays(p.testDate, schedule.todayIso) > 0
  );
  if (overduePending.length > 0) {
    lines.push(``, `*ردود استشاري متأخرة:*`);
    for (const pkg of overduePending.slice(0, 5)) {
      const days = diffDays(pkg.testDate, schedule.todayIso);
      lines.push(`- ${pkg.wirNumber} (منذ ${days} أيام — ${pkg.systemCodes.join('، ')})`);
    }
  }

  if (evaluation.readyToInvite.length > 0) {
    lines.push(``, `*جاهز لإصدار WIR اليوم (${evaluation.readyToInvite.length}):*`);
    for (const item of evaluation.readyToInvite.slice(0, 5)) {
      lines.push(`- ${item.componentCode} — ${item.test.name} (${item.systemCode})`);
    }
  }

  return lines.join('\n');
}

/**
 * Generates a polite, structured Consultant WIR Follow-Up message ready for Email or WhatsApp.
 */
export function buildConsultantFollowUpText(
  project: Project,
  schedule: ProjectScheduleEvaluation,
  wirRegister: WirRegisterSummary
): string {
  const pending = wirRegister.packages.filter((p) => p.state === 'pending_reply');
  const rejected = wirRegister.packages.filter((p) => p.state === 'rejected');

  const lines: string[] = [
    `السلام عليكم،`,
    `متابعة طلبات الفحص (WIR) لمشروع ${project.name} (${project.code}) حتى تاريخ ${schedule.todayIso}:`,
    ``,
  ];

  if (pending.length > 0) {
    lines.push(`طلبات بانتظار رد الاستشاري (${pending.length}):`);
    for (const pkg of pending) {
      const overdueDays = pkg.testDate ? diffDays(pkg.testDate, schedule.todayIso) : 0;
      const itemsDesc = pkg.items.map((i) => `${i.componentCode} - ${i.testName}`).join(' | ');
      lines.push(
        `- ${pkg.wirNumber} (${pkg.testDate || 'بدون تاريخ'}${overdueDays > 0 ? ` — متأخر ${overdueDays} يوم` : ''}): ${itemsDesc}`
      );
    }
    lines.push(``);
  }

  if (rejected.length > 0) {
    lines.push(`طلبات قيد المعالجة وإعادة التقديم (${rejected.length}):`);
    for (const pkg of rejected) {
      const itemsDesc = pkg.items
        .map((i) => `${i.componentCode} (${STATUS_LABEL_MAP[i.status]})`)
        .join(' | ');
      lines.push(`- ${pkg.wirNumber} (${pkg.overallReviewCode ? `Code ${pkg.overallReviewCode}` : 'ملاحظة'}): ${itemsDesc}`);
    }
    lines.push(``);
  }

  if (pending.length === 0 && rejected.length === 0) {
    lines.push(`جميع طلبات الـ WIR المسجلة (${wirRegister.totals.totalPackages}) معتمدة ومغلقة حالياً.`);
  } else {
    lines.push(`شاكرين تعاونكم الكريم.`);
  }

  return lines.join('\n');
}
