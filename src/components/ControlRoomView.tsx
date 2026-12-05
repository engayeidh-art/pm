import React from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileSpreadsheet,
  Lock,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { Project } from '../types';
import { ProjectEvaluation } from '../engine/dependencies';
import { ProjectScheduleEvaluation, WirRegisterSummary } from '../engine/schedule';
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
}: ControlRoomViewProps) {
  const variance = schedule.scheduleVariancePercent;
  const upcomingItems = schedule.rows
    .filter((r) => r.kind === 'component' && (r.isOverdue || r.inLookahead14d))
    .sort((a, b) => a.plannedFinish.localeCompare(b.plannedFinish))
    .slice(0, 6);

  const featuredWirs = wirRegister.packages.slice(0, 6);

  // Focal "What to do right now" Executive Command Brief
  const commandBrief = (() => {
    if (project.systems.length === 0) {
      return {
        kicker: 'تجهيز غرفة التحكم',
        title: 'اربط ملف الإكسل لتفعيل غرفة التحكم والجدول الزمني',
        subtitle:
          'بمجرد استيراد الجدول، سنبني المسار الحرج، سجل الـ WIR، وخطة الأسبوعين القادمين تلقائياً.',
        primaryLabel: 'ربط أو استيراد الإكسل',
        primaryAction: onGoToImport,
      };
    }
    if (schedule.overdueCount > 0 || wirRegister.totals.rejected > 0) {
      return {
        kicker: 'أولوية غرفة التحكم الآن',
        title: `لديك ${schedule.overdueCount} نشاط متأخر و ${wirRegister.totals.rejected} WIR مرفوضة تؤثر على المسار الحرج`,
        subtitle: `النهاية المتوقعة للمشروع ${schedule.projectForecastFinish} ${
          schedule.projectSlippageDays > 0
            ? `(انزلاق ${schedule.projectSlippageDays} أيام عن المخطط ${schedule.projectPlannedFinish})`
            : `(مطابقة للمخطط ${schedule.projectPlannedFinish})`
        } · كما يوجد ${wirRegister.totals.readyWithoutWir} اختبارات جاهزة لإصدار WIR اليوم.`,
        primaryLabel: 'إصدار WIR للجاهز الآن',
        primaryAction: () => onGoToWir(true),
      };
    }
    return {
      kicker: 'غرفة التحكم — الحالة مستقرة',
      title: `الإنجاز الفعلي ${schedule.actualOverallPercent}% — ${wirRegister.totals.readyWithoutWir} اختبار جاهز لإصدار WIR`,
      subtitle: `تاريخ التسليم المتوقع ${schedule.projectForecastFinish} مع ${wirRegister.totals.pendingReply} دعوات بانتظار رد الاستشاري.`,
      primaryLabel: 'فتح الجدول الزمني',
      primaryAction: onGoToSchedule,
    };
  })();

  return (
    <div className="space-y-6">
      {/* Executive Command Brief */}
      <section className="bg-white rounded-2xl border border-black/[0.07] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5 min-w-0">
          <div className="text-xs font-semibold text-[#0055D4]">{commandBrief.kicker}</div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1D1D1F] leading-snug">
            {commandBrief.title}
          </h1>
          <p className="text-sm text-[#6E6E73] leading-relaxed max-w-3xl">
            {commandBrief.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={commandBrief.primaryAction}
            className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD] active:scale-[0.98] transition-all whitespace-nowrap"
          >
            <span>{commandBrief.primaryLabel}</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
          {project.systems.length > 0 && (
            <button
              type="button"
              onClick={onGoToSchedule}
              className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] text-sm font-semibold hover:bg-black/[0.08] whitespace-nowrap"
            >
              <Calendar className="w-4 h-4 text-[#0055D4]" />
              <span>الجدول الزمني (Gantt)</span>
            </button>
          )}
        </div>
      </section>

      {/* 4-Column Control Room Telemetry KPIs */}
      {project.systems.length > 0 && (
        <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {/* KPI 1: Actual vs Planned Progress */}
          <button
            type="button"
            onClick={onGoToSchedule}
            className="bg-white rounded-2xl border border-black/[0.07] hover:border-black/[0.16] p-4 sm:p-5 text-right transition-colors flex items-center justify-between gap-3"
          >
            <div className="min-w-0">
              <div className="text-xs text-[#6E6E73]">الفعلي مقابل المخطط</div>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="text-2xl font-bold text-[#1D1D1F] tabular-nums">
                  {schedule.actualOverallPercent}%
                </span>
                <span className="text-xs text-[#86868B] tabular-nums">
                  / مخطط {schedule.plannedOverallPercent}%
                </span>
              </div>
              <div
                className={`text-xs font-semibold mt-1 inline-flex items-center gap-1 tabular-nums ${
                  variance >= 0 ? 'text-[#15803D]' : 'text-[#C81E1E]'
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
            <ProgressRing percent={schedule.actualOverallPercent} size={50} strokeWidth={4} />
          </button>

          {/* KPI 2: Forecast Finish & Slippage */}
          <button
            type="button"
            onClick={onGoToSchedule}
            className="bg-white rounded-2xl border border-black/[0.07] hover:border-black/[0.16] p-4 sm:p-5 text-right transition-colors space-y-1"
          >
            <div className="flex items-center justify-between text-xs text-[#6E6E73]">
              <span>الانتهاء المتوقع للمشروع</span>
              <Calendar className="w-4 h-4 text-[#86868B]" />
            </div>
            <div className="text-xl font-bold font-mono tabular-nums text-[#1D1D1F]">
              {schedule.projectForecastFinish}
            </div>
            <div className="text-xs tabular-nums">
              {schedule.projectSlippageDays > 0 ? (
                <span className="text-[#C81E1E] font-semibold">
                  انزلاق +{schedule.projectSlippageDays} أيام · المسار الحرج ({schedule.criticalPathCount})
                </span>
              ) : (
                <span className="text-[#15803D] font-semibold">
                  مطابق للخط الأساسي ({schedule.projectPlannedFinish})
                </span>
              )}
            </div>
          </button>

          {/* KPI 3: Live WIR Register Summary */}
          <button
            type="button"
            onClick={() => onGoToWir(false)}
            className="bg-white rounded-2xl border border-black/[0.07] hover:border-black/[0.16] p-4 sm:p-5 text-right transition-colors space-y-1"
          >
            <div className="flex items-center justify-between text-xs text-[#6E6E73]">
              <span>سجل طلبات الفحص (WIR)</span>
              <ClipboardCheck className="w-4 h-4 text-[#0055D4]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-[#1D1D1F] tabular-nums">
                {wirRegister.totals.totalPackages}
              </span>
              <span className="text-xs text-[#6E6E73]">WIR مسجل</span>
            </div>
            <div className="text-xs text-[#6E6E73] tabular-nums">
              <span className="text-[#15803D] font-semibold">{wirRegister.totals.approved} معتمد</span>
              {' · '}
              <span className="text-[#4338CA] font-semibold">{wirRegister.totals.pendingReply} بانتظار الرد</span>
              {' · '}
              <span className="text-[#C81E1E] font-semibold">{wirRegister.totals.rejected} مرفوض</span>
            </div>
          </button>

          {/* KPI 4: Ready to Issue WIR & Blocked */}
          <button
            type="button"
            onClick={() => onGoToAttention('ready')}
            className="bg-white rounded-2xl border border-black/[0.07] hover:border-black/[0.16] p-4 sm:p-5 text-right transition-colors space-y-1"
          >
            <div className="flex items-center justify-between text-xs text-[#6E6E73]">
              <span>الجاهزية والعوائق</span>
              <AlertTriangle className="w-4 h-4 text-[#B45309]" />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-bold text-[#0055D4] tabular-nums">
                {evaluation.totals.readyToInviteCount}
              </span>
              <span className="text-xs text-[#6E6E73]">جاهز للدعوة</span>
            </div>
            <div className="text-xs text-[#6E6E73] tabular-nums">
              <span className="text-[#B45309] font-semibold">{evaluation.blockedItems.length} محجوب 🔒</span>
              {' · '}
              <span className="text-[#C81E1E] font-semibold">{evaluation.totals.attentionCount} تحتاج انتباه</span>
            </div>
          </button>
        </section>
      )}

      {/* Main Two-Column Control Room Grid: Live WIRs + 14-Day Schedule Radar */}
      {project.systems.length > 0 && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Live WIR Numbers Panel (7 columns) */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-black/[0.07] overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-black/[0.06] flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#1D1D1F]">أرقام الـ WIR النشطة في المشروع</h2>
                <p className="text-xs text-[#6E6E73] mt-0.5">
                  عرض فوري لجميع طلبات الفحص المسجلة وحالة رد الاستشاري
                </p>
              </div>
              <button
                type="button"
                onClick={() => onGoToWir(false)}
                className="min-h-[44px] px-3.5 rounded-xl text-xs font-semibold text-[#0055D4] hover:bg-[#0055D4]/[0.07] whitespace-nowrap shrink-0"
              >
                كل سجل WIR ({wirRegister.totals.totalPackages})
              </button>
            </div>

            {featuredWirs.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#6E6E73] space-y-3">
                <p>لا توجد أرقام WIR مسجلة بعد.</p>
                <button
                  type="button"
                  onClick={() => onGoToWir(true)}
                  className="min-h-[44px] px-4 rounded-xl bg-[#0055D4] text-white font-semibold"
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
                        ? 'text-[#C81E1E]'
                        : 'text-[#4338CA]';
                  const stateText =
                    pkg.state === 'approved'
                      ? `معتمد ${pkg.overallReviewCode ? `(Code ${pkg.overallReviewCode})` : '✓'}`
                      : pkg.state === 'rejected'
                        ? `ملاحظة / مرفوض ${pkg.overallReviewCode ? `(Code ${pkg.overallReviewCode})` : ''}`
                        : 'بانتظار رد الاستشاري';

                  return (
                    <button
                      key={pkg.wirNumber}
                      type="button"
                      onClick={() =>
                        onJumpToComponent(pkg.primarySystemId, pkg.primaryComponentId)
                      }
                      className="w-full px-5 py-3.5 text-right hover:bg-black/[0.02] transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-bold font-mono text-[#1D1D1F]">
                            {pkg.wirNumber}
                          </span>
                          <span className="text-xs text-[#86868B]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs font-mono text-[#6E6E73]">
                            {pkg.systemCodes.join('، ')}
                          </span>
                          <span className="text-xs text-[#86868B]" aria-hidden="true">
                            ·
                          </span>
                          <span className="text-xs text-[#6E6E73] tabular-nums">
                            {pkg.items.length} {pkg.items.length === 1 ? 'اختبار' : 'اختبارات'}
                          </span>
                        </div>
                        <div className="text-xs text-[#6E6E73] truncate mt-0.5">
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
          <div className="lg:col-span-5 bg-white rounded-2xl border border-black/[0.07] overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-black/[0.06] flex items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-[#1D1D1F]">خطة الأسبوعين والمتأخرات</h2>
                <p className="text-xs text-[#6E6E73] mt-0.5">
                  تاريخ اليوم: <span className="font-mono">{schedule.todayIso}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={onGoToSchedule}
                className="min-h-[44px] px-3 rounded-xl text-xs font-semibold text-[#0055D4] hover:bg-[#0055D4]/[0.07] whitespace-nowrap"
              >
                فتح Gantt
              </button>
            </div>

            {upcomingItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#6E6E73] space-y-2">
                <CheckCircle2 className="w-6 h-6 text-[#15803D] mx-auto" />
                <div>لا توجد أنشطة متأخرة أو مجدولة في الأسبوعين القادمين.</div>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05]">
                {upcomingItems.map((row) => (
                  <button
                    key={row.id}
                    type="button"
                    onClick={() => onJumpToComponent(row.systemId, row.componentId)}
                    className="w-full px-5 py-3.5 text-right hover:bg-black/[0.02] transition-colors flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-[#1D1D1F]">{row.code}</span>
                        <span className="text-[#86868B]">·</span>
                        <span className="font-mono text-[#6E6E73]">{row.systemCode}</span>
                        {row.isCriticalPath && (
                          <>
                            <span className="text-[#86868B]">·</span>
                            <span className="text-[#C81E1E] font-semibold">مسار حرج</span>
                          </>
                        )}
                      </div>
                      <div className="text-xs text-[#6E6E73] truncate mt-0.5">{row.name}</div>
                    </div>

                    <div className="text-left shrink-0">
                      <div
                        className={`text-xs font-semibold tabular-nums inline-flex items-center gap-1 ${
                          row.isOverdue
                            ? 'text-[#C81E1E]'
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
        <section className="bg-white rounded-2xl border border-black/[0.07] overflow-hidden">
          <div className="px-5 py-4 border-b border-black/[0.06] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#1D1D1F]">مصفوفة الأنظمة والجدول الزمني</h2>
              <p className="text-xs text-[#6E6E73] mt-0.5">
                مقارنة حية بين الجدول الزمني، أرقام الـ WIR، ونسبة الاعتماد لكل نظام
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-black/[0.06] text-[11px] font-semibold text-[#6E6E73] bg-[#F5F5F7]/60">
                  <th className="py-3 px-5">النظام</th>
                  <th className="py-3 px-4">البداية ← النهاية المخططة</th>
                  <th className="py-3 px-4">المتوقع / الانزلاق</th>
                  <th className="py-3 px-4">أرقام WIR</th>
                  <th className="py-3 px-4">الإنجاز</th>
                  <th className="py-3 px-5">الحالة</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05] text-xs">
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
                      <td className="py-3.5 px-5">
                        <div className="font-bold text-[#1D1D1F]">{sys.name}</div>
                        <div className="text-[11px] text-[#6E6E73] font-mono mt-0.5">
                          {sys.code} · <span className="font-sans">{sys.components.length} عنصر</span>
                          {bar.isCriticalPath && (
                            <span className="font-sans text-[#C81E1E] font-semibold">
                              {' '}
                              · مسار حرج
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono tabular-nums text-[#6E6E73]">
                        {bar.plannedStart} ← {bar.plannedFinish}
                      </td>
                      <td className="py-3.5 px-4 tabular-nums">
                        <div className="font-mono font-semibold text-[#1D1D1F]">
                          {bar.forecastFinish}
                        </div>
                        <div
                          className={`text-[11px] ${
                            bar.slippageDays > 0 ? 'text-[#C81E1E] font-semibold' : 'text-[#15803D]'
                          }`}
                        >
                          {bar.slippageDays > 0 ? `انزلاق +${bar.slippageDays} أيام` : 'في الموعد ✓'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-[11px] text-[#1D1D1F]">
                        {bar.activeWirs.length === 0 ? (
                          <span className="text-[#86868B] font-sans">لا يوجد</span>
                        ) : (
                          <span>
                            {bar.activeWirs.slice(0, 2).join(' · ')}
                            {bar.activeWirs.length > 2 && (
                              <span className="text-[#6E6E73] font-sans">
                                {' '}
                                (+{bar.activeWirs.length - 2})
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <div className="w-20 h-1.5 rounded-full bg-black/[0.06] overflow-hidden">
                            <div
                              className="h-full rounded-full bg-[#0055D4]"
                              style={{ width: `${ev.overallPercent}%` }}
                            />
                          </div>
                          <span className="font-bold tabular-nums text-[#1D1D1F]">
                            {ev.overallPercent}%
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-5 font-semibold whitespace-nowrap">
                        {ev.isBlocked ? (
                          <span className="text-[#B45309] inline-flex items-center gap-1">
                            <Lock className="w-3.5 h-3.5" />
                            محجوب ({bar.dependencySystemCodes.join(', ')})
                          </span>
                        ) : ev.isComplete ? (
                          <span className="text-[#15803D]">مكتمل ✓</span>
                        ) : ev.attentionCount > 0 ? (
                          <span className="text-[#C81E1E]">{ev.attentionCount} ملاحظة</span>
                        ) : (
                          <span className="text-[#0055D4]">قيد التنفيذ</span>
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
        <div className="bg-white rounded-2xl border border-black/[0.07] p-10 text-center space-y-4">
          <FileSpreadsheet className="w-8 h-8 text-[#86868B] mx-auto" />
          <div className="text-sm font-bold text-[#1D1D1F]">لا توجد بيانات في المشروع بعد</div>
          <p className="text-xs text-[#6E6E73] max-w-md mx-auto">
            استورد ملف الإكسل لبدء متابعة الجدول الزمني، المسار الحرج، وأرقام الـ WIR من هنا.
          </p>
          <button
            type="button"
            onClick={onGoToImport}
            className="min-h-[44px] px-5 rounded-xl bg-[#0055D4] text-white text-sm font-semibold"
          >
            استيراد من الإكسل
          </button>
        </div>
      )}
    </div>
  );
}
