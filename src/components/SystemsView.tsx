import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileSpreadsheet,
  Lock,
  Search,
} from 'lucide-react';
import { Project } from '../types';
import { ProjectEvaluation } from '../engine/dependencies';
import { ProgressRing } from './Icons';

type SystemFilter = 'all' | 'ready' | 'blocked' | 'attention' | 'complete';

interface SystemsViewProps {
  project: Project;
  evaluation: ProjectEvaluation;
  onOpenSystem: (systemId: string) => void;
  onGoToAttention: (tab?: 'failed' | 'ready' | 'blocked') => void;
  onGoToImport: () => void;
}

export function SystemsView({
  project,
  evaluation,
  onOpenSystem,
  onGoToAttention,
  onGoToImport,
}: SystemsViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<SystemFilter>('all');

  const filteredSystems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return project.systems.filter((sys) => {
      const ev = evaluation.systems[sys.id];
      if (!ev) return false;

      if (filter === 'ready' && ev.readyToInviteCount === 0) return false;
      if (filter === 'blocked' && !ev.isBlocked) return false;
      if (filter === 'attention' && ev.attentionCount === 0) return false;
      if (filter === 'complete' && !ev.isComplete) return false;

      if (!q) return true;
      return (
        sys.code.toLowerCase().includes(q) ||
        sys.name.toLowerCase().includes(q) ||
        sys.components.some(
          (c) =>
            c.code.toLowerCase().includes(q) ||
            c.name.toLowerCase().includes(q) ||
            c.location.toLowerCase().includes(q)
        )
      );
    });
  }, [project.systems, evaluation.systems, query, filter]);

  // "وش أسوي الحين" Smart Next Action Summary
  const nextActionMessage = useMemo(() => {
    if (project.systems.length === 0) {
      return {
        headline: 'ابدأ بربط ملف الإكسل الخاص بالمشروع',
        detail: 'استورد جدول العناصر والأنظمة لنبني لك شجرة الاختبارات والارتباطات تلقائياً.',
        ctaLabel: 'ربط أو استيراد الإكسل',
        onClick: onGoToImport,
      };
    }
    if (evaluation.totals.attentionCount > 0) {
      return {
        headline: `لديك ${evaluation.totals.attentionCount} اختبارات تحتاج تدخلك الآن`,
        detail: `منها اختبارات راسبة أو بانتظار إعادة فحص، بالإضافة إلى ${evaluation.totals.readyToInviteCount} اختباراً جاهزاً للدعوة (WIR).`,
        ctaLabel: 'مراجعة العناصر الحرجة',
        onClick: () => onGoToAttention('failed'),
      };
    }
    if (evaluation.totals.readyToInviteCount > 0) {
      return {
        headline: `الوضع ممتاز — لديك ${evaluation.totals.readyToInviteCount} اختبارات جاهزة للدعوة الآن`,
        detail: 'جميع المتطلبات السابقة لهذه الاختبارات مكتملة ويمكنك إصدار WIR لها مباشرة.',
        ctaLabel: 'عرض الجاهز للدعوة',
        onClick: () => onGoToAttention('ready'),
      };
    }
    return {
      headline: 'جميع الأنظمة مكتملة ومعتمدة',
      detail: 'يمكنك الآن تصدير ملف الإكسل المحدّث مع تقرير الملخص التنفيذي.',
      ctaLabel: 'عرض التفاصيل',
      onClick: () => onGoToAttention('blocked'),
    };
  }, [project.systems.length, evaluation.totals, onGoToAttention, onGoToImport]);

  return (
    <div className="space-y-6">
      {/* Next Action Focal Hero Strip */}
      <section className="bg-white rounded-2xl border border-black/[0.07] p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5 min-w-0">
          <div className="text-xs font-semibold text-[#0055D4]">الخطوة التالية الموصى بها</div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[#1D1D1F]">
            {nextActionMessage.headline}
          </h1>
          <p className="text-sm text-[#6E6E73] leading-relaxed max-w-2xl">
            {nextActionMessage.detail}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={nextActionMessage.onClick}
            className="inline-flex items-center justify-center gap-2 min-h-[46px] px-5 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD] active:scale-[0.98] transition-all whitespace-nowrap"
          >
            <span>{nextActionMessage.ctaLabel}</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Clean Project Overview KPI Row (No card-in-card clutter) */}
      {project.systems.length > 0 && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="bg-white rounded-2xl border border-black/[0.07] p-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs text-[#6E6E73]">الإنجاز الكلي</div>
              <div className="text-2xl font-bold text-[#1D1D1F] tabular-nums mt-0.5">
                {evaluation.totals.overallPercent}%
              </div>
              <div className="text-[11px] text-[#86868B] tabular-nums">
                {evaluation.totals.passedRequiredTests} من {evaluation.totals.totalRequiredTests} اختبار
              </div>
            </div>
            <ProgressRing percent={evaluation.totals.overallPercent} size={46} />
          </div>

          <button
            type="button"
            onClick={() => onGoToAttention('ready')}
            className="bg-white rounded-2xl border border-black/[0.07] p-4 text-right hover:border-[#0055D4]/30 transition-colors"
          >
            <div className="text-xs text-[#6E6E73]">جاهز للدعوة (WIR)</div>
            <div className="text-2xl font-bold text-[#0055D4] tabular-nums mt-0.5">
              {evaluation.totals.readyToInviteCount}
            </div>
            <div className="text-[11px] text-[#6E6E73]">متطلباته مكتملة ✓</div>
          </button>

          <button
            type="button"
            onClick={() => onGoToAttention('failed')}
            className="bg-white rounded-2xl border border-black/[0.07] p-4 text-right hover:border-[#C81E1E]/30 transition-colors"
          >
            <div className="text-xs text-[#6E6E73]">تحتاج انتباه</div>
            <div
              className={`text-2xl font-bold tabular-nums mt-0.5 ${
                evaluation.totals.attentionCount > 0 ? 'text-[#C81E1E]' : 'text-[#15803D]'
              }`}
            >
              {evaluation.totals.attentionCount}
            </div>
            <div className="text-[11px] text-[#6E6E73]">راسب / إعادة فحص / C-D</div>
          </button>

          <button
            type="button"
            onClick={() => onGoToAttention('blocked')}
            className="bg-white rounded-2xl border border-black/[0.07] p-4 text-right hover:border-[#B45309]/30 transition-colors"
          >
            <div className="text-xs text-[#6E6E73]">محجوب بارتباط 🔒</div>
            <div className="text-2xl font-bold text-[#B45309] tabular-nums mt-0.5">
              {evaluation.blockedItems.length}
            </div>
            <div className="text-[11px] text-[#6E6E73]">
              {evaluation.totals.blockedSystemsCount} أنظمة محجوبة
            </div>
          </button>
        </section>
      )}

      {/* Search & Segmented Filters */}
      {project.systems.length > 0 && (
        <section className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#86868B] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ابحث بالنظام، كود اللوحة، الكيبل، أو الموقع..."
              className="w-full min-h-[44px] pr-10 pl-4 rounded-xl bg-white border border-black/[0.08] text-sm text-[#1D1D1F] placeholder:text-[#86868B] focus:border-[#0055D4]"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-black/[0.04] rounded-xl overflow-x-auto">
            {(
              [
                { key: 'all', label: 'الكل' },
                { key: 'ready', label: 'جاهز للدعوة' },
                { key: 'attention', label: 'تحتاج انتباه' },
                { key: 'blocked', label: 'محجوب 🔒' },
                { key: 'complete', label: 'مكتمل' },
              ] as { key: SystemFilter; label: string }[]
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  filter === tab.key
                    ? 'bg-white text-[#1D1D1F] shadow-xs'
                    : 'text-[#6E6E73] hover:text-[#1D1D1F]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Systems List */}
      {project.systems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/[0.07] p-10 text-center space-y-4">
          <FileSpreadsheet className="w-8 h-8 text-[#86868B] mx-auto" />
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[#1D1D1F]">لا توجد أنظمة في هذا المشروع بعد</h2>
            <p className="text-xs text-[#6E6E73] max-w-md mx-auto">
              اربط ملف الإكسل أو استورده الآن لتحويل الصفوف فوراً إلى شجرة أنظمة واختبارات ذكية.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoToImport}
            className="min-h-[44px] px-5 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD]"
          >
            استيراد من الإكسل
          </button>
        </div>
      ) : filteredSystems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/[0.07] p-8 text-center text-sm text-[#6E6E73]">
          لا توجد أنظمة مطابقة للبحث أو الفلتر المحدد.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filteredSystems.map((sys) => {
            const ev = evaluation.systems[sys.id];
            return (
              <button
                key={sys.id}
                type="button"
                onClick={() => onOpenSystem(sys.id)}
                className="bg-white rounded-2xl border border-black/[0.07] hover:border-black/[0.18] p-5 sm:p-6 text-right transition-all flex flex-col justify-between gap-4 group"
              >
                <div className="flex items-start justify-between gap-4 w-full">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs text-[#6E6E73] font-mono tabular-nums">
                      <span className="font-semibold text-[#1D1D1F]">{sys.code}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">{sys.components.length} عنصر</span>
                      {ev.isBlocked && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans text-[#B45309] font-semibold inline-flex items-center gap-1">
                            <Lock className="w-3 h-3" />
                            محجوب
                          </span>
                        </>
                      )}
                      {ev.isComplete && !ev.isBlocked && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-sans text-[#15803D] font-semibold inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            مكتمل
                          </span>
                        </>
                      )}
                    </div>
                    <h2 className="text-lg font-bold text-[#1D1D1F] mt-1 group-hover:text-[#0055D4] transition-colors">
                      {sys.name}
                    </h2>
                  </div>
                  <ProgressRing
                    percent={ev.overallPercent}
                    size={52}
                    strokeWidth={4}
                    blocked={ev.isBlocked}
                  />
                </div>

                {/* Progress Breakdown: Tests + Bulk Quantities */}
                <div className="space-y-2.5 w-full">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#6E6E73]">الاختبارات المعتمدة</span>
                      <span className="font-semibold tabular-nums text-[#1D1D1F]">
                        {ev.passedRequiredTests} / {ev.totalRequiredTests} ({ev.testPercent}%)
                      </span>
                    </div>
                    <div className="h-1.5 w-full rounded-full bg-black/[0.06] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#0055D4] transition-all"
                        style={{ width: `${ev.testPercent}%` }}
                      />
                    </div>
                  </div>

                  {ev.hasBulk && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#6E6E73]">الكميات (Bulk)</span>
                        <span className="font-semibold tabular-nums text-[#1D1D1F]">
                          مختبر {ev.bulkTested} / منفذ {ev.bulkInstalled} / مخطط {ev.bulkPlanned} (
                          {ev.bulkPercent}%)
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-black/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#15803D] transition-all"
                          style={{ width: `${ev.bulkPercent}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Active WIR numbers & Schedule dates inline */}
                  {(() => {
                    const sysWirs = Array.from(
                      new Set(
                        sys.components.flatMap((c) =>
                          c.tests.map((t) => t.wirNumber.trim()).filter(Boolean)
                        )
                      )
                    );
                    if (sysWirs.length === 0 && !sys.plannedFinish) return null;
                    return (
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-[11px] text-[#6E6E73]">
                        {sysWirs.length > 0 && (
                          <span className="font-mono text-[#1D1D1F]">
                            <span className="font-sans text-[#6E6E73]">WIR: </span>
                            {sysWirs.slice(0, 3).join(' · ')}
                            {sysWirs.length > 3 ? ` (+${sysWirs.length - 3})` : ''}
                          </span>
                        )}
                        {sysWirs.length > 0 && sys.plannedFinish && (
                          <span aria-hidden="true">·</span>
                        )}
                        {sys.plannedFinish && (
                          <span className="font-mono tabular-nums">
                            <span className="font-sans">النهاية المخططة: </span>
                            {sys.plannedFinish}
                          </span>
                        )}
                      </div>
                    );
                  })()}
                </div>

                {/* Blocker reason or operational footer */}
                <div className="w-full pt-3 border-t border-black/[0.06] flex items-center justify-between gap-2 text-xs">
                  {ev.isBlocked ? (
                    <span className="text-[#B45309] font-medium flex items-center gap-1.5 truncate">
                      <Lock className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{ev.blockers[0]?.reason}</span>
                    </span>
                  ) : ev.attentionCount > 0 ? (
                    <span className="text-[#C81E1E] font-medium flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{ev.attentionCount} اختبارات تحتاج معالجة</span>
                    </span>
                  ) : (
                    <span className="text-[#6E6E73] tabular-nums">
                      {ev.readyToInviteCount > 0
                        ? `${ev.readyToInviteCount} اختبارات جاهزة للدعوة`
                        : 'متابعة شجرة الاختبارات'}
                    </span>
                  )}

                  <span className="text-[#0055D4] font-semibold inline-flex items-center gap-1 shrink-0">
                    <span>فتح الشجرة</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
