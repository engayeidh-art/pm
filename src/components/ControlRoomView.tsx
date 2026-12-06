import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BellRing,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  FileSpreadsheet,
  Lock,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Project } from '../types';
import { ProjectEvaluation } from '../engine/dependencies';
import { diffDays, ProjectScheduleEvaluation, WirRegisterSummary } from '../engine/schedule';
import { buildDailyWhatsAppReport } from '../engine/wirPaste';
import { ProgressRing } from './Icons';

interface ControlRoomViewProps {
  project: Project;
  evaluation: ProjectEvaluation;
  schedule: ProjectScheduleEvaluation;
  wirRegister: WirRegisterSummary;
  onOpenSystem: (systemId: string) => void;
  onJumpToComponent: (systemId: string, componentId?: string) => void;
  onGoToSchedule: () => void;
  onGoToWir: (openBatchModal?: boolean) => void;
  onGoToAttention: (tab?: 'failed' | 'ready' | 'blocked') => void;
  onGoToImport: () => void;
  onOpenGlobalSearch: () => void;
}

export function ControlRoomView({
  project,
  evaluation,
  schedule,
  wirRegister,
  onOpenSystem,
  onJumpToComponent,
  onGoToSchedule,
  onGoToWir,
  onGoToAttention,
  onGoToImport,
  onOpenGlobalSearch,
}: ControlRoomViewProps) {
  const [copiedBrief, setCopiedBrief] = useState(false);
  const variance = schedule.scheduleVariancePercent;

  const handleCopyDailyBrief = async () => {
    const text = buildDailyWhatsAppReport(project, evaluation, schedule, wirRegister);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedBrief(true);
      window.setTimeout(() => setCopiedBrief(false), 2400);
    } catch {
      // Fallback textarea copy if clipboard API is restricted
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setCopiedBrief(true);
      window.setTimeout(() => setCopiedBrief(false), 2400);
    }
  };

  // Smart Overdue & Stale WIR Alerts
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

    for (const row of overdueCritical.slice(0, 2)) {
      list.push({
        id: `overdue_${row.id}`,
        severity: 'critical',
        title: `تأخر عن الخط الأساسي: ${row.code} (${row.name})`,
        detail: `${row.isCriticalPath ? 'على المسار الحرج · ' : ''}النهاية المخططة ${row.plannedFinish} — انزلاق +${Math.max(1, row.slippageDays)} يوم`,
        ctaLabel: 'افتح العنصر',
        onClick: () => onJumpToComponent(row.systemId, row.componentId),
      });
    }

    for (const pkg of wirRegister.packages) {
      if (pkg.state === 'pending_reply' && pkg.testDate) {
        const overdueDays = diffDays(pkg.testDate, schedule.todayIso);
        if (overdueDays > 0) {
          list.push({
            id: `stale_wir_${pkg.wirNumber}`,
            severity: 'warning',
            title: `رد استشاري متأخر على ${pkg.wirNumber}`,
            detail: `مضى ${overdueDays} ${overdueDays === 1 ? 'يوم' : 'أيام'} منذ موعد الفحص (${pkg.testDate}) لـ ${pkg.items.length} اختبار`,
            ctaLabel: 'متابعة WIR',
            onClick: () => onGoToWir(false),
          });
        }
      }
    }

    for (const pkg of wirRegister.packages) {
      if (pkg.state === 'rejected') {
        list.push({
          id: `rej_wir_${pkg.wirNumber}`,
          severity: 'critical',
          title: `ملاحظة استشاري (${pkg.overallReviewCode ? `Code ${pkg.overallReviewCode}` : 'مرفوض'}) في ${pkg.wirNumber}`,
          detail: `تتطلب معالجة وإعادة فحص على ${pkg.items.map((i) => i.componentCode).join('، ')}`,
          ctaLabel: 'معالجة الآن',
          onClick: () => onJumpToComponent(pkg.primarySystemId, pkg.primaryComponentId),
        });
      }
    }

    return list.slice(0, 4);
  })();

  const upcomingItems = schedule.rows
    .filter((r) => r.kind === 'component' && (r.isOverdue || r.inLookahead14d))
    .sort((a, b) => a.plannedFinish.localeCompare(b.plannedFinish))
    .slice(0, 6);

  const featuredWirs = wirRegister.packages.slice(0, 6);

  // Focal "What to do right now" Executive Command Brief
  const commandBrief = (() => {
    if (project.systems.length === 0) {
      return {
        kicker: `${project.code} · جاهز للبدء`,
        title: 'اربط ملف الإكسل ليتولى النظام المتابعة عنك',
        subtitle:
          'بمجرد استيراد الجدول أو شيت WIR_Log، نبني المسار الحرج وسجل الاعتمادات وخطة الأسبوعين تلقائياً.',
        primaryLabel: 'ربط أو استيراد الإكسل',
        primaryAction: onGoToImport,
      };
    }
    if (schedule.overdueCount > 0 || wirRegister.totals.rejected > 0) {
      return {
        kicker: `${project.code} · تحديث ${schedule.todayIso}`,
        title: `${schedule.overdueCount} نشاط متأخر و ${wirRegister.totals.rejected} WIR بانتظار المعالجة`,
        subtitle: `النهاية المتوقعة ${schedule.projectForecastFinish} ${
          schedule.projectSlippageDays > 0
            ? `(انزلاق +${schedule.projectSlippageDays} أيام عن المخطط ${schedule.projectPlannedFinish})`
            : `(مطابقة للخط الأساسي)`
        } · ${wirRegister.totals.readyWithoutWir} اختبارات جاهزة لإصدار WIR اليوم.`,
        primaryLabel: 'إصدار WIR للجاهز',
        primaryAction: () => onGoToWir(true),
      };
    }
    return {
      kicker: `${project.code} · تحديث ${schedule.todayIso}`,
      title: `المشروع يسير بثبات — الإنجاز الفعلي ${schedule.actualOverallPercent}%`,
      subtitle: `تاريخ الانتهاء المتوقع ${schedule.projectForecastFinish} مع ${wirRegister.totals.readyWithoutWir} اختبارات جاهزة للدعوة و ${wirRegister.totals.pendingReply} بانتظار رد الاستشاري.`,
      primaryLabel: 'فتح الجدول الزمني',
      primaryAction: onGoToSchedule,
    };
  })();

  return (
    <div className="space-y-8">
      {/* Apple-Style Calm Editorial Hero Directly on Canvas */}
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
                    <span className="text-[#15803D]">تم نسخ ملخص اليوم</span>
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
                <span>بحث فوري</span>
                <kbd className="hidden sm:inline font-mono text-[11px] text-[#86868B] mr-0.5">
                  ⌘K
                </kbd>
              </button>
            </>
          )}
        </div>
      </section>

      {/* 4-Column Apple Health-Style Bento Telemetry Strip */}
      {project.systems.length > 0 && (
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* KPI 1: Actual vs Planned Progress */}
          <button
            type="button"
            onClick={onGoToSchedule}
            className="ada-surface-interactive p-5 sm:p-6 text-right flex items-center justify-between gap-4"
          >
            <div className="min-w-0 space-y-1.5">
              <div className="text-xs font-medium text-[#6E6E73]">الفعلي مقابل المخطط</div>
              <div className="flex items-baseline gap-2">
                <span className="text-[30px] font-semibold tracking-[-0.03em] text-[#1D1D1F] tabular-nums leading-none">
                  {schedule.actualOverallPercent}%
                </span>
                <span className="text-xs text-[#86868B] tabular-nums">
                  من {schedule.plannedOverallPercent}%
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
                  {variance >= 0 ? `متقدم +${variance}%` : `فارق ${variance}% عن الجدول`}
                </span>
              </div>
            </div>
            <ProgressRing percent={schedule.actualOverallPercent} size={56} strokeWidth={4.5} />
          </button>

          {/* KPI 2: Forecast Finish & Slippage */}
          <button
            type="button"
            onClick={onGoToSchedule}
            className="ada-surface-interactive p-5 sm:p-6 text-right flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between text-xs font-medium text-[#6E6E73]">
              <span>الانتهاء المتوقع</span>
              <Calendar className="w-4 h-4 text-[#86868B]" />
            </div>
            <div className="text-[22px] font-semibold font-mono tracking-[-0.02em] tabular-nums text-[#1D1D1F]">
              {schedule.projectForecastFinish}
            </div>
            <div className="text-xs tabular-nums">
              {schedule.projectSlippageDays > 0 ? (
                <span className="text-[#D70015] font-medium">
                  انزلاق +{schedule.projectSlippageDays} أيام · {schedule.criticalPathCount} حرج
                </span>
              ) : (
                <span className="text-[#15803D] font-medium">
                  مطابق للمخطط ({schedule.projectPlannedFinish})
                </span>
              )}
            </div>
          </button>

          {/* KPI 3: Live WIR Register Summary */}
          <button
            type="button"
            onClick={() => onGoToWir(false)}
            className="ada-surface-interactive p-5 sm:p-6 text-right flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between text-xs font-medium text-[#6E6E73]">
              <span>سجل طلبات الفحص (WIR)</span>
              <ClipboardCheck className="w-4 h-4 text-[#0066CC]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-[30px] font-semibold tracking-[-0.03em] text-[#1D1D1F] tabular-nums leading-none">
                {wirRegister.totals.totalPackages}
              </span>
              <span className="text-xs text-[#86868B]">WIR مسجل</span>
            </div>
            <div className="text-xs text-[#6E6E73] tabular-nums">
              <span className="text-[#15803D] font-medium">{wirRegister.totals.approved} معتمد</span>
              {' · '}
              <span className="text-[#4338CA] font-medium">
                {wirRegister.totals.pendingReply} بانتظار الرد
              </span>
              {wirRegister.totals.rejected > 0 && (
                <>
                  {' · '}
                  <span className="text-[#D70015] font-medium">
                    {wirRegister.totals.rejected} مرفوض
                  </span>
                </>
              )}
            </div>
          </button>

          {/* KPI 4: Ready to Issue WIR & Blocked */}
          <button
            type="button"
            onClick={() => onGoToAttention('ready')}
            className="ada-surface-interactive p-5 sm:p-6 text-right flex flex-col justify-between gap-2"
          >
            <div className="flex items-center justify-between text-xs font-medium text-[#6E6E73]">
              <span>الجاهزية والعوائق</span>
              <AlertTriangle className="w-4 h-4 text-[#B45309]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-[30px] font-semibold tracking-[-0.03em] text-[#0066CC] tabular-nums leading-none">
                {evaluation.totals.readyToInviteCount}
              </span>
              <span className="text-xs text-[#86868B]">جاهز للدعوة</span>
            </div>
            <div className="text-xs text-[#6E6E73] tabular-nums">
              <span className="text-[#B45309] font-medium">
                {evaluation.blockedItems.length} محجوب
              </span>
              {' · '}
              <span className="text-[#D70015] font-medium">
                {evaluation.totals.attentionCount} تحتاج انتباه
              </span>
            </div>
          </button>
        </section>
      )}

      {/* Calm Priority Alerts Surface */}
      {project.systems.length > 0 && smartAlerts.length > 0 && (
        <section className="ada-surface overflow-hidden">
          <div className="px-6 py-4 border-b border-black/[0.05] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <BellRing className="w-4 h-4 text-[#D70015] shrink-0" />
              <h2 className="text-[15px] font-semibold text-[#1D1D1F]">
                تنبيهات الأولوية الآن ({smartAlerts.length})
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onGoToAttention('failed')}
              className="text-xs font-medium text-[#0066CC] hover:underline whitespace-nowrap"
            >
              كل ما يحتاج انتباه
            </button>
          </div>
          <div className="divide-y divide-black/[0.05]">
            {smartAlerts.map((alert) => (
              <button
                key={alert.id}
                type="button"
                onClick={alert.onClick}
                className="w-full px-6 py-4 text-right hover:bg-black/[0.02] transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div
                    className={`text-sm font-semibold ${
                      alert.severity === 'critical' ? 'text-[#D70015]' : 'text-[#92400E]'
                    }`}
                  >
                    {alert.title}
                  </div>
                  <div className="text-xs text-[#6E6E73]">{alert.detail}</div>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0066CC] shrink-0">
                  <span>{alert.ctaLabel}</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </span>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Main Two-Column Control Room Grid: Live WIRs + 14-Day Schedule Radar */}
      {project.systems.length > 0 && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Live WIR Numbers Panel (7 columns) */}
          <div className="lg:col-span-7 ada-surface overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-black/[0.05] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-[16px] font-semibold text-[#1D1D1F]">
                  أرقام الـ WIR النشطة
                </h2>
                <p className="text-xs text-[#6E6E73] mt-0.5">
                  متزامنة تلقائياً مع شيت WIR_Log في الإكسل
                </p>
              </div>
              <button
                type="button"
                onClick={() => onGoToWir(false)}
                className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-[#0066CC] hover:bg-[#0066CC]/[0.07] whitespace-nowrap shrink-0 transition-colors"
              >
                كل السجل ({wirRegister.totals.totalPackages})
              </button>
            </div>

            {featuredWirs.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#6E6E73] space-y-3 flex-1 flex flex-col items-center justify-center">
                <p>لا توجد أرقام WIR مسجلة بعد.</p>
                <button
                  type="button"
                  onClick={() => onGoToWir(true)}
                  className="min-h-[44px] px-5 rounded-full bg-[#0066CC] text-white font-medium"
                >
                  إصدار أول WIR
                </button>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05]">
                {featuredWirs.map((pkg) => {
                  const stateTone =
                    pkg.state === 'approved'
                      ? 'text-[#15803D]'
                      : pkg.state === 'rejected'
                        ? 'text-[#D70015]'
                        : 'text-[#4338CA]';
                  const stateText =
                    pkg.state === 'approved'
                      ? `معتمد ${pkg.overallReviewCode ? `(Code ${pkg.overallReviewCode})` : '✓'}`
                      : pkg.state === 'rejected'
                        ? `ملاحظة ${pkg.overallReviewCode ? `(Code ${pkg.overallReviewCode})` : ''}`
                        : 'بانتظار رد الاستشاري';

                  return (
                    <button
                      key={pkg.wirNumber}
                      type="button"
                      onClick={() =>
                        onJumpToComponent(pkg.primarySystemId, pkg.primaryComponentId)
                      }
                      className="w-full px-6 py-4 text-right hover:bg-black/[0.02] transition-colors flex items-center justify-between gap-4"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold font-mono text-[#1D1D1F]">
                            {pkg.wirNumber}
                          </span>
                          <span className="text-xs text-[#C7C7CC]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs font-mono text-[#6E6E73]">
                            {pkg.systemCodes.join('، ')}
                          </span>
                          <span className="text-xs text-[#C7C7CC]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs text-[#6E6E73] tabular-nums">
                            {pkg.items.length} {pkg.items.length === 1 ? 'اختبار' : 'اختبارات'}
                          </span>
                        </div>
                        <div className="text-xs text-[#6E6E73] truncate">
                          {pkg.items
                            .map((i) => `${i.componentCode} (${i.testName})`)
                            .join(' · ')}
                        </div>
                      </div>

                      <div className="text-left shrink-0">
                        <div className={`text-xs font-semibold ${stateTone}`}>{stateText}</div>
                        <div className="text-[11px] font-mono tabular-nums text-[#86868B] mt-0.5">
                          {pkg.testDate || 'بدون تاريخ'}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* 14-Day Lookahead & Overdue Radar (5 columns) */}
          <div className="lg:col-span-5 ada-surface overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-black/[0.05] flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-semibold text-[#1D1D1F]">
                  الأسبوعين القادمين والمتأخر
                </h2>
                <p className="text-xs text-[#6E6E73] mt-0.5 font-mono tabular-nums">
                  {schedule.todayIso}
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToSchedule}
                className="min-h-[40px] px-3 rounded-xl text-xs font-medium text-[#0066CC] hover:bg-[#0066CC]/[0.07] whitespace-nowrap transition-colors"
              >
                مخطط Gantt
              </button>
            </div>

            {upcomingItems.length === 0 ? (
              <div className="p-10 text-center text-xs text-[#6E6E73] space-y-2 flex-1 flex flex-col items-center justify-center">
                <CheckCircle2 className="w-6 h-6 text-[#15803D]" />
                <div>لا توجد أنشطة متأخرة أو مجدولة في الأسبوعين القادمين.</div>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05]">
                {upcomingItems.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => onJumpToComponent(row.systemId, row.componentId)}
                    className="w-full px-6 py-4 text-right hover:bg-black/[0.02] transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="font-mono font-semibold text-[#1D1D1F]">{row.code}</span>
                        <span className="text-[#C7C7CC]">·</span>
                        <span className="font-mono text-[#6E6E73]">{row.systemCode}</span>
                        {row.isCriticalPath && (
                          <>
                            <span className="text-[#C7C7CC]">·</span>
                            <span className="text-[#D70015] font-medium">مسار حرج</span>
                          </>
                        )}
                      </div>
                      <div className="text-xs text-[#6E6E73] truncate">{row.name}</div>
                    </div>

                    <div className="text-left shrink-0">
                      <div
                        className={`text-xs font-medium tabular-nums inline-flex items-center gap-1 ${
                          row.isOverdue
                            ? 'text-[#D70015]'
                            : row.isBlocked
                              ? 'text-[#B45309]'
                              : 'text-[#1D1D1F]'
                        }`}
                      >
                        {row.isBlocked ? (
                          <Lock className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        <span className="font-mono">{row.plannedFinish}</span>
                      </div>
                      <div className="text-[11px] tabular-nums text-[#86868B] mt-0.5">
                        {row.slippageDays > 0
                          ? `متأخر +${row.slippageDays} يوم`
                          : `إنجاز ${row.actualPercent}%`}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Full Systems Executive Matrix */}
      {project.systems.length > 0 && (
        <section className="ada-surface overflow-hidden">
          <div className="px-6 py-4 border-b border-black/[0.05] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-semibold text-[#1D1D1F]">
                مصفوفة الأنظمة والجدول الزمني
              </h2>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                مقارنة حية بين الجدول الزمني، أرقام الـ WIR، ونسبة الاعتماد لكل نظام
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-black/[0.05] text-[11px] font-medium text-[#86868B]">
                  <th className="py-3.5 px-6 font-medium">النظام</th>
                  <th className="py-3.5 px-4 font-medium">البداية ← النهاية المخططة</th>
                  <th className="py-3.5 px-4 font-medium">المتوقع / الانزلاق</th>
                  <th className="py-3.5 px-4 font-medium">أرقام WIR</th>
                  <th className="py-3.5 px-4 font-medium">الإنجاز</th>
                  <th className="py-3.5 px-6 font-medium">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.045] text-xs">
                {project.systems.map((sys) => {
                  const bar = schedule.systemBars[sys.id];
                  const ev = evaluation.systems[sys.id];
                  if (!bar || !ev) return null;
                  return (
                    <tr
                      key={sys.id}
                      onClick={() => onOpenSystem(sys.id)}
                      className="hover:bg-black/[0.02] cursor-pointer transition-colors"
                    >
                      <td className="py-4 px-6">
                        <div className="font-semibold text-[#1D1D1F] text-[13px]">{sys.name}</div>
                        <div className="text-[11px] text-[#86868B] font-mono mt-0.5">
                          {sys.code} ·{' '}
                          <span className="font-sans">{sys.components.length} عنصر</span>
                          {bar.isCriticalPath && (
                            <span className="font-sans text-[#D70015] font-medium">
                              {' '}
                              · مسار حرج
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-4 px-4 font-mono tabular-nums text-[#6E6E73]">
                        {bar.plannedStart} ← {bar.plannedFinish}
                      </td>
                      <td className="py-4 px-4 tabular-nums">
                        <div className="font-mono font-medium text-[#1D1D1F]">
                          {bar.forecastFinish}
                        </div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            bar.slippageDays > 0
                              ? 'text-[#D70015] font-medium'
                              : 'text-[#15803D]'
                          }`}
                        >
                          {bar.slippageDays > 0 ? `انزلاق +${bar.slippageDays} أيام` : 'في الموعد ✓'}
                        </div>
                      </td>
                      <td className="py-4 px-4 font-mono text-[11px] text-[#1D1D1F]">
                        {bar.activeWirs.length === 0 ? (
                          <span className="text-[#86868B] font-sans">—</span>
                        ) : (
                          <span>
                            {bar.activeWirs.slice(0, 2).join(' · ')}
                            {bar.activeWirs.length > 2 && (
                              <span className="text-[#86868B] font-sans">
                                {' '}
                                (+{bar.activeWirs.length - 2})
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-4 px-4">
                        <div className="flex items-center gap-2.5">
                          <div className="w-20 h-1.5 rounded-full bg-black/[0.06] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#0066CC]"
                              style={{ width: `${ev.overallPercent}%` }}
                            />
                          </div>
                          <span className="font-semibold tabular-nums text-[#1D1D1F]">
                            {ev.overallPercent}%
                          </span>
                        </div>
                      </td>
                      <td className="py-4 px-6 font-medium whitespace-nowrap">
                        {ev.isBlocked ? (
                          <span className="text-[#B45309] inline-flex items-center gap-1">
                            <Lock className="w-3.5 h-3.5" />
                            محجوب ({bar.dependencySystemCodes.join(', ')})
                          </span>
                        ) : ev.isComplete ? (
                          <span className="text-[#15803D]">مكتمل ✓</span>
                        ) : ev.attentionCount > 0 ? (
                          <span className="text-[#D70015]">{ev.attentionCount} ملاحظة</span>
                        ) : (
                          <span className="text-[#0066CC]">قيد التنفيذ</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {project.systems.length === 0 && (
        <div className="ada-surface p-12 text-center space-y-4">
          <FileSpreadsheet className="w-9 h-9 text-[#86868B] mx-auto" />
          <div className="text-base font-semibold text-[#1D1D1F]">لا توجد بيانات في المشروع بعد</div>
          <p className="text-sm text-[#6E6E73] max-w-md mx-auto">
            استورد ملف الإكسل أو شيت WIR_Log ليبدأ النظام بحساب المسار الحرج والتنبيهات عنك تلقائياً.
          </p>
          <button
            type="button"
            onClick={onGoToImport}
            className="min-h-[46px] px-6 rounded-full bg-[#0066CC] text-white text-sm font-medium hover:bg-[#0055B3] transition-colors"
          >
            استيراد من الإكسل
          </button>
        </div>
      )}
    </div>
  );
}
