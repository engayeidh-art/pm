import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Lock,
  Play,
} from 'lucide-react';
import { ProjectEvaluation } from '../engine/dependencies';
import { TestStatus } from '../types';

export type AttentionTab = 'failed' | 'ready' | 'blocked';

interface AttentionViewProps {
  evaluation: ProjectEvaluation;
  initialTab?: AttentionTab;
  onJumpToComponent: (systemId: string, componentId?: string, testId?: string) => void;
  onQuickUpdateStatus: (
    systemId: string,
    componentId: string,
    testId: string,
    newStatus: TestStatus
  ) => void;
}

const PAGE_LIMIT = 100;

export function AttentionView({
  evaluation,
  initialTab = 'failed',
  onJumpToComponent,
  onQuickUpdateStatus,
}: AttentionViewProps) {
  const [tab, setTab] = useState<AttentionTab>(initialTab);
  const [limit, setLimit] = useState(PAGE_LIMIT);

  const switchTab = (next: AttentionTab) => {
    setTab(next);
    setLimit(PAGE_LIMIT);
  };

  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1D1D1F]">
          المتابعة والأولويات
        </h1>
        <p className="text-sm text-[#6E6E73] mt-1">
          قائمة عملك اليومية: عالج الملاحظات الراسبة، نفّذ العناصر الجاهزة، وتابع العوائق.
        </p>
      </section>

      <div className="flex items-center gap-1.5 p-1 bg-black/[0.04] rounded-2xl overflow-x-auto">
        <button
          type="button"
          onClick={() => switchTab('failed')}
          className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
            tab === 'failed'
              ? 'bg-white text-[#C81E1E] shadow-xs'
              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          راسب / إعادة ({evaluation.failedOrRetest.length})
        </button>
        <button
          type="button"
          onClick={() => switchTab('ready')}
          className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
            tab === 'ready'
              ? 'bg-white text-[#0055D4] shadow-xs'
              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          جاهز للتنفيذ ({evaluation.readyToInvite.length})
        </button>
        <button
          type="button"
          onClick={() => switchTab('blocked')}
          className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
            tab === 'blocked'
              ? 'bg-white text-[#B45309] shadow-xs'
              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          محجوب ({evaluation.blockedItems.length})
        </button>
      </div>

      {/* TAB 1: Failed / Retest */}
      {tab === 'failed' && (
        <div className="space-y-3">
          {evaluation.failedOrRetest.length === 0 ? (
            <div className="bg-white rounded-2xl border border-black/[0.07] p-8 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-[#15803D] mx-auto" />
              <div className="text-sm font-bold text-[#1D1D1F]">لا توجد ملاحظات راسبة</div>
              <p className="text-xs text-[#6E6E73]">
                جميع الاختبارات الجارية سليمة. انتقل إلى «جاهز للتنفيذ» للمتابعة.
              </p>
            </div>
          ) : (
            evaluation.failedOrRetest.slice(0, limit).map((item) => (
              <div
                key={item.test.id}
                className="bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6E73]">
                    <span className="font-mono font-semibold text-[#1D1D1F]">
                      {item.systemCode} / {item.componentCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#C81E1E] font-semibold inline-flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      {item.reasons.join(' · ')}
                    </span>
                  </div>
                  <div className="text-sm sm:text-base font-bold text-[#1D1D1F]">
                    {item.test.name} —{' '}
                    <span className="font-normal text-[#6E6E73]">{item.componentName}</span>
                  </div>
                  {item.test.note && (
                    <p className="text-xs text-[#6E6E73] leading-relaxed line-clamp-2">
                      {item.test.note}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onQuickUpdateStatus(item.systemId, item.componentId, item.test.id, 'passed')
                    }
                    className="inline-flex items-center gap-1 min-h-[40px] px-3.5 rounded-xl bg-[#15803D]/[0.1] text-[#15803D] text-xs font-semibold hover:bg-[#15803D]/[0.16]"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>تحديد كـ ناجح</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToComponent(item.systemId, item.componentId, item.test.id)
                    }
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] text-xs font-semibold hover:bg-black/[0.08]"
                  >
                    <span>فتح</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
          {evaluation.failedOrRetest.length > limit && (
            <button
              type="button"
              onClick={() => setLimit((p) => p + PAGE_LIMIT)}
              className="w-full min-h-[42px] rounded-xl bg-white border border-black/[0.08] text-xs font-semibold"
            >
              عرض المزيد ({evaluation.failedOrRetest.length - limit})
            </button>
          )}
        </div>
      )}

      {/* TAB 2: Ready to Execute */}
      {tab === 'ready' && (
        <div className="space-y-3">
          {evaluation.readyToInvite.length === 0 ? (
            <div className="bg-white rounded-2xl border border-black/[0.07] p-8 text-center text-sm text-[#6E6E73]">
              لا توجد اختبارات جاهزة حالياً.
            </div>
          ) : (
            evaluation.readyToInvite.slice(0, limit).map((item) => (
              <div
                key={item.test.id}
                className="bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#6E6E73]">
                    <span className="font-mono font-semibold text-[#1D1D1F]">
                      {item.systemCode} / {item.componentCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#0055D4] font-semibold">جاهز للتنفيذ</span>
                  </div>
                  <div className="text-sm sm:text-base font-bold text-[#1D1D1F]">
                    {item.test.name} —{' '}
                    <span className="font-normal text-[#6E6E73]">{item.componentName}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onQuickUpdateStatus(
                        item.systemId,
                        item.componentId,
                        item.test.id,
                        'in_progress'
                      )
                    }
                    className="inline-flex items-center gap-1 min-h-[40px] px-3.5 rounded-xl bg-[#0F766E]/[0.1] text-[#0F766E] text-xs font-semibold hover:bg-[#0F766E]/[0.18]"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>قيد التنفيذ</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onQuickUpdateStatus(item.systemId, item.componentId, item.test.id, 'passed')
                    }
                    className="inline-flex items-center gap-1 min-h-[40px] px-3.5 rounded-xl bg-[#15803D] text-white text-xs font-semibold hover:opacity-90"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>مكتمل</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onJumpToComponent(item.systemId, item.componentId, item.test.id)
                    }
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] text-xs font-semibold"
                  >
                    <span>فتح</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
          {evaluation.readyToInvite.length > limit && (
            <button
              type="button"
              onClick={() => setLimit((p) => p + PAGE_LIMIT)}
              className="w-full min-h-[42px] rounded-xl bg-white border border-black/[0.08] text-xs font-semibold"
            >
              عرض المزيد ({evaluation.readyToInvite.length - limit})
            </button>
          )}
        </div>
      )}

      {/* TAB 3: Blocked */}
      {tab === 'blocked' && (
        <div className="space-y-3">
          {evaluation.blockedItems.length === 0 ? (
            <div className="bg-white rounded-2xl border border-black/[0.07] p-8 text-center text-sm text-[#6E6E73]">
              لا توجد عناصر محجوبة حالياً.
            </div>
          ) : (
            evaluation.blockedItems.slice(0, limit).map((b, idx) => (
              <div
                key={`${b.systemId}_${b.componentId ?? ''}_${b.testId ?? ''}_${idx}`}
                className="bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#B45309]">
                    <Lock className="w-3.5 h-3.5" />
                    <span>{b.systemCode}</span>
                  </div>
                  <div className="text-sm font-bold text-[#1D1D1F]">{b.label}</div>
                  {b.blockers[0] && (
                    <div className="text-xs text-[#6E6E73]">{b.blockers[0].reason}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onJumpToComponent(b.systemId, b.componentId, b.testId)}
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] text-xs font-semibold shrink-0"
                >
                  <span>فتح</span>
                  <ArrowLeft className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
