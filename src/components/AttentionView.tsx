import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Lock,
  Send,
} from 'lucide-react';
import { ProjectEvaluation } from '../engine/dependencies';
import { STATUS_LABEL_MAP } from '../defaults';
import { TestStatus } from '../types';

export type AttentionTab = 'failed' | 'ready' | 'blocked';

interface AttentionViewProps {
  evaluation: ProjectEvaluation;
  initialTab?: AttentionTab;
  onJumpToComponent: (systemId: string, componentId?: string) => void;
  onQuickInviteTest: (
    systemId: string,
    componentId: string,
    testId: string,
    currentNote: string
  ) => void;
  onQuickUpdateStatus: (
    systemId: string,
    componentId: string,
    testId: string,
    newStatus: TestStatus
  ) => void;
}

export function AttentionView({
  evaluation,
  initialTab = 'failed',
  onJumpToComponent,
  onQuickInviteTest,
  onQuickUpdateStatus,
}: AttentionViewProps) {
  const [tab, setTab] = useState<AttentionTab>(initialTab);

  return (
    <div className="space-y-6">
      {/* Header */}
      <section>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1D1D1F]">
          تحتاج انتباه
        </h1>
        <p className="text-sm text-[#6E6E73] mt-1">
          لوحة الأولويات اليومية لمهندس QA/QC: عالج المرفوض، ادعُ الجاهز، وفك العوائق.
        </p>
      </section>

      {/* Segmented Filter Bar */}
      <div className="flex items-center gap-1.5 p-1 bg-black/[0.04] rounded-2xl overflow-x-auto">
        <button
          type="button"
          onClick={() => setTab('failed')}
          className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
            tab === 'failed'
              ? 'bg-white text-[#C81E1E] shadow-xs'
              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          راسب / إعادة / C-D ({evaluation.failedOrRetest.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('ready')}
          className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
            tab === 'ready'
              ? 'bg-white text-[#0055D4] shadow-xs'
              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          جاهز للدعوة ({evaluation.readyToInvite.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('blocked')}
          className={`flex-1 min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
            tab === 'blocked'
              ? 'bg-white text-[#B45309] shadow-xs'
              : 'text-[#6E6E73] hover:text-[#1D1D1F]'
          }`}
        >
          محجوب 🔒 ({evaluation.blockedItems.length})
        </button>
      </div>

      {/* TAB 1: Failed / Retest / Code C-D */}
      {tab === 'failed' && (
        <div className="space-y-3">
          {evaluation.failedOrRetest.length === 0 ? (
            <div className="bg-white rounded-2xl border border-black/[0.07] p-8 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-[#15803D] mx-auto" />
              <div className="text-sm font-bold text-[#1D1D1F]">لا توجد اختبارات راسبة أو مرفوضة</div>
              <p className="text-xs text-[#6E6E73]">
                جميع الاختبارات الجارية خالية من Code C أو D. انتقل إلى تبويب «جاهز للدعوة» للمتابعة.
              </p>
            </div>
          ) : (
            evaluation.failedOrRetest.map((item) => (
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
                    {item.test.wirNumber && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{item.test.wirNumber}</span>
                      </>
                    )}
                  </div>
                  <div className="text-sm sm:text-base font-bold text-[#1D1D1F]">
                    {item.test.name} — <span className="font-normal text-[#6E6E73]">{item.componentName}</span>
                  </div>
                  {item.test.note && (
                    <p className="text-xs text-[#6E6E73] leading-relaxed">{item.test.note}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {item.test.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() =>
                        onQuickUpdateStatus(item.systemId, item.componentId, item.test.id, 'retest')
                      }
                      className="min-h-[44px] px-4 rounded-xl bg-[#B45309]/[0.09] text-[#92400E] text-xs font-semibold hover:bg-[#B45309]/[0.15]"
                    >
                      تحويل لإعادة فحص
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onJumpToComponent(item.systemId, item.componentId)}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] text-xs font-semibold hover:bg-black/[0.08]"
                  >
                    <span>فتح في الشجرة</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 2: Ready to Invite */}
      {tab === 'ready' && (
        <div className="space-y-3">
          {evaluation.readyToInvite.length === 0 ? (
            <div className="bg-white rounded-2xl border border-black/[0.07] p-8 text-center text-sm text-[#6E6E73]">
              لا توجد اختبارات جاهزة للدعوة حالياً — إما أن جميعها مكتملة أو بانتظار فك ارتباط.
            </div>
          ) : (
            evaluation.readyToInvite.map((item) => (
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
                    <span className="text-[#0055D4] font-semibold">
                      {STATUS_LABEL_MAP[item.test.status]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>كل المتطلبات السابقة مكتملة ✓</span>
                  </div>
                  <div className="text-sm sm:text-base font-bold text-[#1D1D1F]">
                    {item.test.name} — <span className="font-normal text-[#6E6E73]">{item.componentName}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onQuickInviteTest(
                        item.systemId,
                        item.componentId,
                        item.test.id,
                        item.test.note
                      )
                    }
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#0055D4] text-white text-xs font-semibold hover:bg-[#0044AD]"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>تحديث إلى تمت الدعوة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onJumpToComponent(item.systemId, item.componentId)}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.08]"
                  >
                    عرض
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: Blocked Items & Who Blocks Them */}
      {tab === 'blocked' && (
        <div className="space-y-3">
          {evaluation.blockedItems.length === 0 ? (
            <div className="bg-white rounded-2xl border border-black/[0.07] p-8 text-center space-y-2">
              <CheckCircle2 className="w-7 h-7 text-[#15803D] mx-auto" />
              <div className="text-sm font-bold text-[#1D1D1F]">لا توجد عناصر محجوبة حالياً</div>
            </div>
          ) : (
            evaluation.blockedItems.map((item, idx) => (
              <div
                key={`${item.scope}_${item.systemId}_${item.componentId ?? ''}_${idx}`}
                className="bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 space-y-3"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-[#B45309]">
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {item.scope === 'system'
                          ? 'نظام محجوب'
                          : item.scope === 'component'
                            ? 'عنصر محجوب'
                            : 'اختبار محجوب'}
                      </span>
                    </div>
                    <div className="text-sm sm:text-base font-bold text-[#1D1D1F]">{item.label}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onJumpToComponent(item.systemId, item.componentId)}
                    className="min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.08] self-start sm:self-center"
                  >
                    فتح العنصر المحجوب
                  </button>
                </div>

                <div className="divide-y divide-black/[0.05] rounded-xl bg-[#F5F5F7] px-3.5">
                  {item.blockers.map((b, bi) => (
                    <div
                      key={bi}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#1D1D1F]">يحجبه: {b.sourceLabel}</span>
                        <div className="text-[#6E6E73] mt-0.5">{b.reason}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onJumpToComponent(b.sourceSystemId, b.sourceComponentId)}
                        className="min-h-[40px] px-3.5 rounded-xl bg-white border border-black/[0.08] font-semibold text-[#0055D4] hover:bg-[#0055D4]/[0.05] whitespace-nowrap self-start sm:self-center"
                      >
                        الذهاب للحاجب ←
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
