import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Lock,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Project } from '../types';
import { ProjectEvaluation } from '../engine/dependencies';
import { ProjectScheduleEvaluation } from '../engine/schedule';
import { ProgressRing } from './Icons';

interface ControlRoomViewProps {
  project: Project;
  evaluation: ProjectEvaluation;
  schedule: ProjectScheduleEvaluation;
  onOpenSystem: (systemId: string) => void;
  onJumpToComponent: (systemId: string, componentId?: string) => void;
  onGoToSchedule: () => void;
  onGoToAttention: (tab?: 'failed' | 'ready' | 'blocked') => void;
  onGoToImport: () => void;
  onGoToExport: () => void;
  onOpenGlobalSearch: () => void;
}

export function ControlRoomView({
  project,
  evaluation,
  schedule,
  onOpenSystem,
  onJumpToComponent,
  onGoToSchedule,
  onGoToAttention,
  onGoToImport,
  onGoToExport,
  onOpenGlobalSearch,
}: ControlRoomViewProps) {
  const [copiedBrief, setCopiedBrief] = useState(false);
  const variance = schedule.scheduleVariancePercent;

  const handleCopyDailyBrief = async () => {
    const lines = [
      `📊 ملخص المشروع: ${project.name} (${project.code}) — ${schedule.todayIso}`,
      `• الإنجاز الفعلي: ${evaluation.totals.overallPercent}% (${evaluation.totals.passedRequiredTests} من ${evaluation.totals.totalRequiredTests} اختبار)`,
      `• متأخر عن الموعد: ${schedule.overdueCount} | راسب/معلق: ${evaluation.totals.attentionCount} | جاهز للتنفيذ: ${evaluation.totals.readyToInviteCount}`,
      project.pendingChangesCount > 0
        ? `• تعديلات بانتظار التصدير للإكسل: ${project.pendingChangesCount}`
        : `• ملف الإكسل محدّث بالكامل`,
    ];
    const text = lines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedBrief(true);
    window.setTimeout(() => setCopiedBrief(false), 2400);
  };

  // Smart Overdue & Failed Alerts (honest dates only)
  const smartAlerts = (() => {
    const list: {
      id: string;
      severity: 'critical' | 'warning';
      title: string;
      detail: string;
      ctaLabel: string;
      onClick: () => void;
    }[] = [];

    const overdueCritical = schedule.rows
      .filter((r) => r.kind === 'component' && r.isOverdue)
      .sort(
        (a, b) =>
          Number(b.isCriticalPath) - Number(a.isCriticalPath) || b.slippageDays - a.slippageDays
      );

    for (const row of overdueCritical.slice(0, 3)) {
      list.push({
        id: `overdue_${row.id}`,
        severity: 'critical',
        title: `تأخر عن الموعد: ${row.code} (${row.name})`,
        detail: `${row.isCriticalPath ? 'على المسار الحرج · ' : ''}النهاية المخططة ${row.plannedFinish} — تأخر +${Math.max(1, row.slippageDays)} يوم`,
        ctaLabel: 'افتح العنصر',
        onClick: () => onJumpToComponent(row.systemId, row.componentId),
      });
    }

    for (const item of evaluation.failedOrRetest.slice(0, 3)) {
      list.push({
        id: `fail_${item.test.id}`,
        severity: 'warning',
        title: `ملاحظة تحتاج معالجة: ${item.componentCode} — ${item.test.name}`,
        detail: item.test.note || item.reasons.join(' · '),
        ctaLabel: 'معالجة',
        onClick: () => onJumpToComponent(item.systemId, item.componentId),
      });
    }

    return list.slice(0, 5);
  })();

  const upcomingItems = schedule.rows
    .filter((r) => r.kind === 'component' && !r.isUnscheduled && (r.isOverdue || r.inLookahead14d))
    .sort((a, b) => a.plannedFinish.localeCompare(b.plannedFinish))
    .slice(0, 6);

  const commandBrief = (() => {
    if (project.systems.length === 0) {
      return {
        kicker: `${project.code} · جاهز للبدء`,
        title: 'اربط ملف الإكسل ليتولى النظام المتابعة عنك',
        subtitle:
          'بمجرد استيراد جدول العناصر، يمكنك البحث الفوري، تحديث الإنجاز جماعياً، وتصدير ملف محدث للإدارة بضغطة زر.',
        primaryLabel: 'استيراد ملف الإكسل',
        primaryAction: onGoToImport,
      };
    }
    if (project.pendingChangesCount > 0) {
      return {
        kicker: `${project.code} · تحديث ${schedule.todayIso}`,
        title: `الإنجاز ${evaluation.totals.overallPercent}% — لديك ${project.pendingChangesCount} تعديل جاهز للتصدير`,
        subtitle: `تم إنجاز ${evaluation.totals.passedRequiredTests} من أصل ${evaluation.totals.totalRequiredTests} اختبار. صدّر ملف الإكسل المحدث ليكون جاهزاً للإرسال للإدارة.`,
        primaryLabel: 'تصدير إكسل للإدارة',
        primaryAction: onGoToExport,
      };
    }
    return {
      kicker: `${project.code} · تحديث ${schedule.todayIso}`,
      title: `الإنجاز الفعلي ${evaluation.totals.overallPercent}% — ملف الإكسل محدّث`,
      subtitle: `${evaluation.totals.readyToInviteCount} عنصر جاهز للتنفيذ${
        schedule.overdueCount > 0 ? ` · ${schedule.overdueCount} متأخر عن الموعد` : ''
      }.`,
      primaryLabel: 'فتح الأنظمة والتحديث',
      primaryAction: () => onGoToAttention('ready'),
    };
  })();

  return (
    <div className="space-y-8">
      {/* Hero */}
      <section className="pt-1 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-2.5 min-w-0 max-w-2xl">
          <div className="text-xs font-medium text-[#6E6E73] tabular-nums">
            {commandBrief.kicker}
          </div>
          <h1 className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1D1D1F] leading-[1.2]">
            {commandBrief.title}
          </h1>
          <p className="text-[14.5px] text-[#6E6E73] leading-relaxed">
            {commandBrief.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={commandBrief.primaryAction}
            className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-full bg-[#0066CC] text-white text-sm font-medium hover:bg-[#0055B3] active:scale-[0.98] transition-all whitespace-nowrap shadow-[0_2px_10px_-2px_rgba(0,102,204,0.45)]"
          >
            <span>{commandBrief.primaryLabel}</span>
            <ArrowLeft className="w-4 h-4" />
          </button>

          {project.systems.length > 0 && (
            <>
              <button
                type="button"
                onClick={handleCopyDailyBrief}
                className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-full bg-white text-[#1D1D1F] text-sm font-medium hover:bg-black/[0.03] active:scale-[0.98] transition-all whitespace-nowrap shadow-[0_1px_2px_rgba(0,0,0,0.04),inset_0_0_0_1px_rgba(0,0,0,0.07)]"
              >
                {copiedBrief ? (
                  <>
                    <Check className="w-4 h-4 text-[#15803D]" />
                    <span className="text-[#15803D]">تم نسخ الملخص</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4 text-[#6E6E73]" />
                    <span>نسخ ملخص اليوم</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onOpenGlobalSearch}
                className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-full bg-black/[0.045] text-[#1D1D1F] text-sm font-medium hover:bg-black/[0.08] active:scale-[0.98] transition-all whitespace-nowrap"
              >
                <Search className="w-4 h-4 text-[#0066CC]" />
                <span>بحث عن معلومة</span>
                <kbd className="hidden sm:inline font-mono text-[11px] text-[#86868B] mr-0.5">
                  ⌘K
                </kbd>
              </button>
            </>
          )}
        </div>
      </section>

      {/* 4-Column KPI Strip */}
      {project.systems.length > 0 && (
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* KPI 1: Actual Progress */}
          <button
            type="button"
            onClick={onGoToSchedule}
            className="ada-surface-interactive p-5 sm:p-6 text-right flex items-center justify-between gap-4"
          >
            <div className="min-w-0 space-y-1.5">
              <div className="text-xs font-medium text-[#6E6E73]">الإنجاز الفعلي</div>
              <div className="flex items-baseline gap-2">
                <span className="text-[30px] font-semibold tracking-[-0.03em] text-[#1D1D1F] tabular-nums leading-none">
                  {evaluation.totals.overallPercent}%
                </span>
                <span className="text-xs text-[#86868B] tabular-nums">
                  {evaluation.totals.passedRequiredTests} من {evaluation.totals.totalRequiredTests}
                </span>
              </div>
              <div
                className={`text-xs font-medium inline-flex items-center gap-1 tabular-nums ${
                  variance >= 0 ? 'text-[#15803D]' : 'text-[#D70015]'
                }`}
              >
                {variance >= 0 ? (
                  <TrendingUp className="w-3.5 h-3.5" />
                ) : (
                  <TrendingDown className="w-3.5 h-3.5" />
                )}
                <span>
                  {schedule.projectPlannedFinish
                    ? variance >= 0
                      ? `متقدم +${variance}%`
                      : `فارق ${variance}% عن الجدول`
                    : 'بدون خط أساس زمني بعد'}
                </span>
              </div>
            </div>
            <ProgressRing percent={evaluation.totals.overallPercent} size={56} strokeWidth={4.5} />
          </button>

          {/* KPI 2: Excel Export Readiness */}
          <button
            type="button"
            onClick={onGoToExport}
            className="ada-surface-interactive p-5 sm:p-6 text-right flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between text-xs font-medium text-[#6E6E73]">
              <span>جاهزية ملف الإكسل للإدارة</span>
              <FileSpreadsheet className="w-4 h-4 text-[#15803D]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-[28px] font-semibold tracking-[-0.03em] text-[#1D1D1F] tabular-nums leading-none">
                {project.pendingChangesCount}
              </span>
              <span className="text-xs text-[#86868B]">تعديل غير مصدّر</span>
            </div>
            <div className="text-xs font-medium text-[#0066CC] inline-flex items-center gap-1">
              <Download className="w-3.5 h-3.5" />
              <span>{project.fileSync?.fileName || 'تصدير نسخة محدثة الآن'}</span>
            </div>
          </button>

          {/* KPI 3: Schedule & Overdue */}
          <button
            type="button"
            onClick={onGoToSchedule}
            className="ada-surface-interactive p-5 sm:p-6 text-right flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between text-xs font-medium text-[#6E6E73]">
              <span>المتأخر عن الجدول</span>
              <Calendar className="w-4 h-4 text-[#86868B]" />
            </div>
            <div className="text-[28px] font-semibold tracking-[-0.03em] tabular-nums text-[#1D1D1F] leading-none">
              {schedule.overdueCount}
            </div>
            <div className="text-xs text-[#6E6E73] tabular-nums">
              {schedule.projectPlannedFinish
                ? `النهاية المخططة ${schedule.projectPlannedFinish}`
                : `${schedule.unscheduledCount} عنصر غير مجدول`}
            </div>
          </button>

          {/* KPI 4: Ready & Attention */}
          <button
            type="button"
            onClick={() => onGoToAttention(evaluation.totals.attentionCount > 0 ? 'failed' : 'ready')}
            className="ada-surface-interactive p-5 sm:p-6 text-right flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between text-xs font-medium text-[#6E6E73]">
              <span>جاهز للتنفيذ / ملاحظات</span>
              <AlertTriangle className="w-4 h-4 text-[#B45309]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-[28px] font-semibold tracking-[-0.03em] text-[#1D1D1F] tabular-nums leading-none">
                {evaluation.totals.readyToInviteCount}
              </span>
              <span className="text-xs text-[#86868B]">جاهز</span>
            </div>
            <div className="text-xs tabular-nums">
              {evaluation.totals.attentionCount > 0 ? (
                <span className="text-[#C81E1E] font-medium">
                  {evaluation.totals.attentionCount} راسب / معلق
                </span>
              ) : (
                <span className="text-[#15803D] font-medium">لا توجد ملاحظات راسبة</span>
              )}
            </div>
          </button>
        </section>
      )}

      {/* Alerts + 14-Day Lookahead */}
      {project.systems.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Smart Alerts */}
          <section className="bg-white rounded-3xl border border-black/[0.07] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BellRing className="w-4 h-4 text-[#C81E1E]" />
                <h2 className="text-base font-bold text-[#1D1D1F]">تنبيهات تحتاج انتباهك</h2>
              </div>
              <button
                type="button"
                onClick={() => onGoToAttention('failed')}
                className="text-xs font-semibold text-[#0066CC]"
              >
                عرض الكل
              </button>
            </div>

            {smartAlerts.length === 0 ? (
              <div className="py-6 text-center space-y-1.5">
                <CheckCircle2 className="w-6 h-6 text-[#15803D] mx-auto" />
                <div className="text-sm font-semibold text-[#1D1D1F]">الوضع ممتاز</div>
                <p className="text-xs text-[#6E6E73]">لا توجد تأخيرات حرجة أو اختبارات راسبة.</p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {smartAlerts.map((a) => (
                  <div
                    key={a.id}
                    className="p-3.5 rounded-2xl bg-[#F5F5F7] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#1D1D1F] truncate">{a.title}</div>
                      <div className="text-[11px] text-[#6E6E73] truncate mt-0.5">{a.detail}</div>
                    </div>
                    <button
                      type="button"
                      onClick={a.onClick}
                      className="min-h-[34px] px-3 rounded-xl bg-white text-xs font-semibold text-[#0066CC] shrink-0 border border-black/[0.06]"
                    >
                      {a.ctaLabel}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 14-Day Lookahead */}
          <section className="bg-white rounded-3xl border border-black/[0.07] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#0066CC]" />
                <h2 className="text-base font-bold text-[#1D1D1F]">المستهدف خلال 14 يوم</h2>
              </div>
              <button
                type="button"
                onClick={onGoToSchedule}
                className="text-xs font-semibold text-[#0066CC]"
              >
                فتح الجدول
              </button>
            </div>

            {upcomingItems.length === 0 ? (
              <div className="py-6 text-center space-y-1.5">
                <div className="text-sm font-semibold text-[#1D1D1F]">
                  لا توجد عناصر مجدولة في هذه الفترة
                </div>
                <p className="text-xs text-[#6E6E73]">
                  يمكنك تحديد تواريخ للعناصر من شاشة الجدول الزمني بسهولة.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                {upcomingItems.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => onJumpToComponent(row.systemId, row.componentId)}
                    className="w-full text-right p-3 rounded-2xl bg-[#F5F5F7] hover:bg-black/[0.05] flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#1D1D1F] truncate">
                        <span className="font-mono ml-1.5">{row.code}</span>
                        {row.name}
                      </div>
                      <div className="text-[11px] text-[#6E6E73] font-mono mt-0.5">
                        النهاية: {row.plannedFinish}
                      </div>
                    </div>
                    <span
                      className={`text-[11px] font-bold px-2.5 py-1 rounded-full shrink-0 ${
                        row.isOverdue
                          ? 'bg-[#C81E1E]/10 text-[#C81E1E]'
                          : 'bg-[#0066CC]/10 text-[#0066CC]'
                      }`}
                    >
                      {row.isOverdue ? 'متأخر' : `${row.actualPercent}%`}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Systems Quick Matrix */}
      {project.systems.length > 0 && (
        <section className="bg-white rounded-3xl border border-black/[0.07] p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-[#1D1D1F]">الأنظمة ({project.systems.length})</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {project.systems.map((sys) => {
              const ev = evaluation.systems[sys.id];
              return (
                <button
                  key={sys.id}
                  type="button"
                  onClick={() => onOpenSystem(sys.id)}
                  className="p-4 rounded-2xl bg-[#F5F5F7] hover:bg-black/[0.05] text-right flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-[#0055D4]">
                      <span>{sys.code}</span>
                      {ev?.isBlocked && <Lock className="w-3 h-3 text-[#B45309]" />}
                    </div>
                    <div className="text-sm font-bold text-[#1D1D1F] truncate mt-0.5">
                      {sys.name}
                    </div>
                    <div className="text-[11px] text-[#6E6E73] tabular-nums mt-0.5">
                      {ev?.passedRequiredTests ?? 0} من {ev?.totalRequiredTests ?? 0} اختبار
                    </div>
                  </div>
                  <ProgressRing percent={ev?.overallPercent ?? 0} size={46} strokeWidth={4} />
                </button>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
