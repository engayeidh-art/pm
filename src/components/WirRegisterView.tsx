import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ClipboardCheck,
  ClipboardPaste,
  Copy,
  Plus,
  Search,
  Send,
  X,
} from 'lucide-react';
import { Project, ReviewCode, TestStatus } from '../types';
import { ProjectEvaluation } from '../engine/dependencies';
import { ProjectScheduleEvaluation, WirRegisterSummary } from '../engine/schedule';
import {
  buildConsultantFollowUpText,
  parseWirLogPaste,
  WirLogUpdateAction,
} from '../engine/wirPaste';
import { STATUS_LABEL_MAP } from '../defaults';

type WirFilter = 'all' | 'pending_reply' | 'rejected' | 'approved';

interface WirRegisterViewProps {
  project: Project;
  schedule: ProjectScheduleEvaluation;
  wirRegister: WirRegisterSummary;
  evaluation: ProjectEvaluation;
  autoOpenBatchModal?: boolean;
  onConsumeAutoOpen?: () => void;
  onJumpToComponent: (systemId: string, componentId?: string) => void;
  onBatchIssueWir: (
    targets: { systemId: string; componentId: string; testId: string }[],
    wirNumber: string,
    testDate: string,
    note: string
  ) => void;
  onUpdateWirReply: (
    systemId: string,
    componentId: string,
    testId: string,
    reviewCode: ReviewCode,
    status: TestStatus
  ) => void;
  onBatchApplyWirLogUpdates: (updates: WirLogUpdateAction[]) => void;
}

function suggestNextWirNumber(existing: string[]): string {
  let maxNum = 200;
  let prefix = 'WIR-EL-';
  for (const w of existing) {
    const match = w.match(/^(.*?)(\d+)$/);
    if (match) {
      const n = Number(match[2]);
      if (n >= maxNum) {
        maxNum = n;
        prefix = match[1];
      }
    }
  }
  return `${prefix}${maxNum + 1}`;
}

export function WirRegisterView({
  project,
  schedule,
  wirRegister,
  evaluation,
  autoOpenBatchModal = false,
  onConsumeAutoOpen,
  onJumpToComponent,
  onBatchIssueWir,
  onUpdateWirReply,
  onBatchApplyWirLogUpdates,
}: WirRegisterViewProps) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<WirFilter>('all');
  const [showBatchModal, setShowBatchModal] = useState(autoOpenBatchModal);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [copiedFollowUp, setCopiedFollowUp] = useState(false);

  const [selectedTestIds, setSelectedTestIds] = useState<Set<string>>(new Set());
  const [newWirNumber, setNewWirNumber] = useState(() =>
    suggestNextWirNumber(wirRegister.packages.map((p) => p.wirNumber))
  );
  const [newWirDate, setNewWirDate] = useState(new Date().toISOString().slice(0, 10));
  const [newWirNote, setNewWirNote] = useState('');

  React.useEffect(() => {
    if (autoOpenBatchModal) {
      setShowBatchModal(true);
      setNewWirNumber(suggestNextWirNumber(wirRegister.packages.map((p) => p.wirNumber)));
      onConsumeAutoOpen?.();
    }
  }, [autoOpenBatchModal, onConsumeAutoOpen, wirRegister.packages]);

  const pastePreview = useMemo(
    () => (pasteText.trim() ? parseWirLogPaste(project, pasteText) : { updates: [], unmatchedLines: [] }),
    [project, pasteText]
  );

  const handleCopyFollowUp = async () => {
    const text = buildConsultantFollowUpText(project, schedule, wirRegister);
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
    setCopiedFollowUp(true);
    window.setTimeout(() => setCopiedFollowUp(false), 2400);
  };

  const filteredPackages = useMemo(() => {
    const q = query.trim().toLowerCase();
    return wirRegister.packages.filter((pkg) => {
      if (filter !== 'all' && pkg.state !== filter) return false;
      if (!q) return true;
      return (
        pkg.wirNumber.toLowerCase().includes(q) ||
        pkg.systemCodes.some((s) => s.toLowerCase().includes(q)) ||
        pkg.items.some(
          (i) =>
            i.componentCode.toLowerCase().includes(q) ||
            i.componentName.toLowerCase().includes(q) ||
            i.testName.toLowerCase().includes(q) ||
            i.note.toLowerCase().includes(q)
        )
      );
    });
  }, [wirRegister.packages, query, filter]);

  const toggleReadyTest = (testId: string) => {
    setSelectedTestIds((prev) => {
      const next = new Set(prev);
      if (next.has(testId)) next.delete(testId);
      else next.add(testId);
      return next;
    });
  };

  const handleSubmitBatchWir = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWirNumber.trim() || selectedTestIds.size === 0) return;

    const targets = evaluation.readyToInvite
      .filter((item) => selectedTestIds.has(item.test.id))
      .map((item) => ({
        systemId: item.systemId,
        componentId: item.componentId,
        testId: item.test.id,
      }));

    if (targets.length === 0) return;
    onBatchIssueWir(targets, newWirNumber.trim().toUpperCase(), newWirDate, newWirNote.trim());
    setSelectedTestIds(new Set());
    setNewWirNote('');
    setShowBatchModal(false);
  };

  const handleApplyPastedUpdates = () => {
    if (pastePreview.updates.length === 0) return;
    onBatchApplyWirLogUpdates(pastePreview.updates);
    setPasteText('');
    setShowPasteModal(false);
  };

  return (
    <div className="space-y-7">
      {/* Apple Editorial Header */}
      <section className="pt-1 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
        <div className="space-y-1.5 max-w-2xl">
          <div className="text-xs font-medium text-[#6E6E73]">
            سجل الاعتمادات الموحّد · متزامن مع شيت WIR_Log
          </div>
          <h1 className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1D1D1F] leading-[1.2]">
            سجل طلبات الفحص (WIR)
          </h1>
          <p className="text-sm text-[#6E6E73] leading-relaxed">
            الصق صفوف WIR_Log من الإكسل أو مخرجات الذكاء الاصطناعي لتحديثها دفعة واحدة، أو انسخ رسالة متابعة الاستشاري بضغطة.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowPasteModal(true)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-full bg-white text-[#1D1D1F] text-sm font-medium hover:bg-black/[0.03] active:scale-[0.98] transition-all whitespace-nowrap shadow-[0_1px_2px_rgba(0,0,0,0.04),inset_0_0_0_1px_rgba(0,0,0,0.08)]"
          >
            <ClipboardPaste className="w-4 h-4 text-[#0066CC]" />
            <span>لصق من WIR_Log</span>
          </button>

          <button
            type="button"
            onClick={handleCopyFollowUp}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-full bg-white text-[#1D1D1F] text-sm font-medium hover:bg-black/[0.03] active:scale-[0.98] transition-all whitespace-nowrap shadow-[0_1px_2px_rgba(0,0,0,0.04),inset_0_0_0_1px_rgba(0,0,0,0.08)]"
          >
            {copiedFollowUp ? (
              <>
                <Check className="w-4 h-4 text-[#15803D]" />
                <span className="text-[#15803D]">تم نسخ المتابعة</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 text-[#6E6E73]" />
                <span>نسخ متابعة الاستشاري</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setNewWirNumber(suggestNextWirNumber(wirRegister.packages.map((p) => p.wirNumber)));
              setShowBatchModal(true);
            }}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-full bg-[#0066CC] text-white text-sm font-medium hover:bg-[#0055B3] active:scale-[0.98] transition-all whitespace-nowrap shadow-[0_2px_10px_-2px_rgba(0,102,204,0.45)]"
          >
            <Plus className="w-4 h-4" />
            <span>إصدار WIR ({evaluation.readyToInvite.length} جاهز)</span>
          </button>
        </div>
      </section>

      {/* Summary Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="ada-surface p-5">
          <div className="text-xs font-medium text-[#6E6E73]">إجمالي أرقام WIR</div>
          <div className="text-[28px] font-semibold tracking-[-0.03em] tabular-nums text-[#1D1D1F] mt-1 leading-none">
            {wirRegister.totals.totalPackages}
          </div>
          <div className="text-[11px] text-[#86868B] tabular-nums mt-1.5">
            تغطي {wirRegister.totals.totalTestsWithWir} اختبار
          </div>
        </div>
        <div className="ada-surface p-5">
          <div className="text-xs font-medium text-[#6E6E73]">معتمد (Code A / B)</div>
          <div className="text-[28px] font-semibold tracking-[-0.03em] tabular-nums text-[#15803D] mt-1 leading-none">
            {wirRegister.totals.approved}
          </div>
          <div className="text-[11px] text-[#6E6E73] mt-1.5">مغلق ومعتمد</div>
        </div>
        <div className="ada-surface p-5">
          <div className="text-xs font-medium text-[#6E6E73]">بانتظار رد الاستشاري</div>
          <div className="text-[28px] font-semibold tracking-[-0.03em] tabular-nums text-[#4338CA] mt-1 leading-none">
            {wirRegister.totals.pendingReply}
          </div>
          <div className="text-[11px] text-[#6E6E73] mt-1.5">دعوات قائمة</div>
        </div>
        <div className="ada-surface p-5">
          <div className="text-xs font-medium text-[#6E6E73]">مرفوض / إعادة (Code C / D)</div>
          <div className="text-[28px] font-semibold tracking-[-0.03em] tabular-nums text-[#D70015] mt-1 leading-none">
            {wirRegister.totals.rejected}
          </div>
          <div className="text-[11px] text-[#6E6E73] mt-1.5">يتطلب إعادة تقديم</div>
        </div>
      </section>

      {/* Search & Apple Segmented Filter */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[#86868B] absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث برقم WIR، كود العنصر، النظام، أو الملاحظة..."
            className="w-full min-h-[44px] pr-10 pl-4 rounded-2xl bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03),inset_0_0_0_1px_rgba(0,0,0,0.07)] text-sm placeholder:text-[#86868B]"
          />
        </div>

        <div className="ada-segmented flex items-center gap-0.5 overflow-x-auto">
          {(
            [
              { key: 'all', label: `الكل (${wirRegister.totals.totalPackages})` },
              { key: 'pending_reply', label: `بانتظار الرد (${wirRegister.totals.pendingReply})` },
              { key: 'rejected', label: `مرفوض / C-D (${wirRegister.totals.rejected})` },
              { key: 'approved', label: `معتمد (${wirRegister.totals.approved})` },
            ] as { key: WirFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={`min-h-[38px] px-3.5 rounded-[11px] text-xs font-medium transition-all whitespace-nowrap shrink-0 ${
                filter === tab.key
                  ? 'ada-segmented-active font-semibold'
                  : 'text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {/* WIR Packages List */}
      {filteredPackages.length === 0 ? (
        <div className="ada-surface p-10 text-center space-y-2">
          <ClipboardCheck className="w-7 h-7 text-[#86868B] mx-auto" />
          <div className="text-sm font-semibold text-[#1D1D1F]">لا توجد سجلات WIR مطابقة</div>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPackages.map((pkg) => {
            const stateTone =
              pkg.state === 'approved'
                ? 'text-[#15803D]'
                : pkg.state === 'rejected'
                  ? 'text-[#D70015]'
                  : 'text-[#4338CA]';
            return (
              <div key={pkg.wirNumber} className="ada-surface overflow-hidden">
                {/* Package Header */}
                <div className="px-6 py-4 border-b border-black/[0.05] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[15px] font-semibold font-mono text-[#1D1D1F]">
                      {pkg.wirNumber}
                    </span>
                    <span className="text-xs text-[#C7C7CC]">·</span>
                    <span className="text-xs font-mono text-[#6E6E73]">
                      {pkg.systemCodes.join('، ')}
                    </span>
                    <span className="text-xs text-[#C7C7CC]">·</span>
                    <span className="text-xs font-mono tabular-nums text-[#86868B]">
                      {pkg.testDate || 'بدون تاريخ'}
                    </span>
                  </div>

                  <div className={`text-xs font-semibold ${stateTone}`}>
                    {pkg.state === 'approved'
                      ? `معتمد ${pkg.overallReviewCode ? `(Code ${pkg.overallReviewCode})` : '✓'}`
                      : pkg.state === 'rejected'
                        ? `مرفوض / إعادة ${pkg.overallReviewCode ? `(Code ${pkg.overallReviewCode})` : ''}`
                        : 'بانتظار رد الاستشاري'}
                  </div>
                </div>

                {/* Tests Covered by this WIR */}
                <div className="divide-y divide-black/[0.05]">
                  {pkg.items.map((item) => (
                    <div
                      key={item.testId}
                      className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-[#1D1D1F]">
                            {item.componentCode}
                          </span>
                          <span className="text-[#C7C7CC]">·</span>
                          <span className="font-semibold text-[#1D1D1F]">{item.testName}</span>
                          <span className="text-[#C7C7CC]">·</span>
                          <span className="text-[#6E6E73]">{STATUS_LABEL_MAP[item.status]}</span>
                          {item.reviewCode && (
                            <>
                              <span className="text-[#C7C7CC]">·</span>
                              <span
                                className={`font-mono font-semibold ${
                                  item.reviewCode === 'C' || item.reviewCode === 'D'
                                    ? 'text-[#D70015]'
                                    : 'text-[#15803D]'
                                }`}
                              >
                                Code {item.reviewCode}
                              </span>
                            </>
                          )}
                        </div>
                        <div className="text-xs text-[#6E6E73]">
                          {item.componentName}
                          {item.note ? ` — ${item.note}` : ''}
                        </div>
                      </div>

                      {/* Quick Consultant Reply Buttons (A / B / C / D) + Open */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateWirReply(
                              item.systemId,
                              item.componentId,
                              item.testId,
                              'A',
                              'passed'
                            )
                          }
                          className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                            item.reviewCode === 'A'
                              ? 'bg-[#15803D] text-white'
                              : 'bg-black/[0.04] text-[#15803D] hover:bg-[#15803D]/12'
                          }`}
                        >
                          Code A
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateWirReply(
                              item.systemId,
                              item.componentId,
                              item.testId,
                              'B',
                              'passed'
                            )
                          }
                          className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                            item.reviewCode === 'B'
                              ? 'bg-[#0F766E] text-white'
                              : 'bg-black/[0.04] text-[#0F766E] hover:bg-[#0F766E]/12'
                          }`}
                        >
                          Code B
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateWirReply(
                              item.systemId,
                              item.componentId,
                              item.testId,
                              'C',
                              'retest'
                            )
                          }
                          className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                            item.reviewCode === 'C'
                              ? 'bg-[#B45309] text-white'
                              : 'bg-black/[0.04] text-[#B45309] hover:bg-[#B45309]/12'
                          }`}
                        >
                          Code C
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateWirReply(
                              item.systemId,
                              item.componentId,
                              item.testId,
                              'D',
                              'failed'
                            )
                          }
                          className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                            item.reviewCode === 'D'
                              ? 'bg-[#D70015] text-white'
                              : 'bg-black/[0.04] text-[#D70015] hover:bg-[#D70015]/12'
                          }`}
                        >
                          Code D
                        </button>
                        <button
                          type="button"
                          onClick={() => onJumpToComponent(item.systemId, item.componentId)}
                          className="min-h-[38px] px-3 rounded-xl bg-black/[0.04] text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.08] inline-flex items-center gap-1"
                        >
                          <span>الشجرة</span>
                          <ArrowLeft className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Zero-Friction WIR_Log Quick Paste Modal (Excel / AI / Consultant Reply) */}
      {showPasteModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[4px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setShowPasteModal(false)}
        >
          <div
            className="bg-white w-full sm:max-w-2xl rounded-t-3xl sm:rounded-[26px] shadow-2xl p-6 space-y-5 max-h-[92dvh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[#1D1D1F]">
                  تحديث سريع باللصق من WIR_Log أو الذكاء الاصطناعي
                </h2>
                <p className="text-xs text-[#6E6E73] mt-1 leading-relaxed">
                  انسخ صفوف من شيت <span className="font-mono font-medium">WIR_Log</span> في الإكسل أو الصق ردود الاستشاري مباشرة (مثلاً:{' '}
                  <span className="font-mono text-[#1D1D1F]" dir="ltr">
                    WIR-EL-103 Code A
                  </span>
                  )، وسيطابقها النظام تلقائياً قبل الحفظ.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.05] shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={6}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={`أمثلة مدعومة:\nWIR-EL-103 Code A\nWIR-EL-104 Code C ملاحظة: إعادة فحص العزل\nأو الصق صفوف مباشرة من شيت WIR_Log في الإكسل...`}
              className="w-full p-4 rounded-2xl bg-[#F5F5F7] border border-black/[0.07] text-xs font-mono leading-relaxed focus:bg-white transition-colors"
            />

            {pasteText.trim() && (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#1D1D1F]">
                    معاينة التحديثات المطابقة ({pastePreview.updates.length})
                  </span>
                  {pastePreview.unmatchedLines.length > 0 && (
                    <span className="text-[#B45309] font-medium">
                      {pastePreview.unmatchedLines.length} سطر لم يُطابق
                    </span>
                  )}
                </div>

                {pastePreview.updates.length > 0 ? (
                  <div className="max-h-52 overflow-y-auto divide-y divide-black/[0.05] rounded-2xl border border-black/[0.07]">
                    {pastePreview.updates.map((u) => (
                      <div
                        key={u.testId}
                        className="px-4 py-3 flex items-center justify-between gap-3 text-xs bg-white"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#1D1D1F]">
                            <span className="font-mono">{u.componentCode}</span> · {u.testName}
                          </div>
                          <div className="text-[11px] text-[#6E6E73] mt-0.5 font-mono">
                            {u.wirNumber || 'بدون WIR'}
                            {u.reviewCode ? ` · Code ${u.reviewCode}` : ''}
                            {u.testDate ? ` · ${u.testDate}` : ''}
                          </div>
                        </div>
                        <span className="font-semibold text-[#0066CC] shrink-0">
                          {STATUS_LABEL_MAP[u.status]}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-[#F5F5F7] text-xs text-[#6E6E73] text-center">
                    لم يتم التعرف على رقم WIR أو كود عنصر مطابق في المشروع الحالي.
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setShowPasteModal(false)}
                className="min-h-[44px] px-4 rounded-full bg-black/[0.05] text-xs font-medium text-[#1D1D1F]"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={pastePreview.updates.length === 0}
                onClick={handleApplyPastedUpdates}
                className="min-h-[44px] px-6 rounded-full bg-[#0066CC] text-white text-sm font-medium hover:bg-[#0055B3] disabled:opacity-40 inline-flex items-center gap-2"
              >
                <Check className="w-4 h-4" />
                <span>تطبيق ({pastePreview.updates.length}) تحديث الآن</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Batch WIR Issuer Modal */}
      {showBatchModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[4px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-xl rounded-t-3xl sm:rounded-[26px] shadow-2xl p-6 space-y-5 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold text-[#1D1D1F]">
                  إصدار WIR جديد للاختبارات الجاهزة
                </h2>
                <p className="text-xs text-[#6E6E73] mt-0.5">
                  اختر اختباراً واحداً أو عدة اختبارات لإصدار رقم WIR موحّد وتحديث حالتها إلى «تمت الدعوة».
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.05]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitBatchWir} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#1D1D1F]">رقم WIR *</span>
                  <input
                    type="text"
                    required
                    value={newWirNumber}
                    onChange={(e) => setNewWirNumber(e.target.value)}
                    dir="ltr"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.07] text-sm font-mono text-left"
                  />
                </label>
                <label className="space-y-1.5">
                  <span className="block text-xs font-medium text-[#1D1D1F]">
                    تاريخ الفحص المجدول
                  </span>
                  <input
                    type="date"
                    value={newWirDate}
                    onChange={(e) => setNewWirDate(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.07] text-sm font-mono"
                  />
                </label>
              </div>

              <label className="block space-y-1.5">
                <span className="block text-xs font-medium text-[#1D1D1F]">
                  ملاحظة الدعوة (اختياري)
                </span>
                <input
                  type="text"
                  value={newWirNote}
                  onChange={(e) => setNewWirNote(e.target.value)}
                  placeholder="مثال: موعد الفحص مع الاستشاري الساعة 10 صباحاً"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.07] text-sm"
                />
              </label>

              {/* Selectable Ready Tests */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#1D1D1F]">
                    الاختبارات الجاهزة ({evaluation.readyToInvite.length})
                  </span>
                  {evaluation.readyToInvite.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedTestIds.size === evaluation.readyToInvite.length) {
                          setSelectedTestIds(new Set());
                        } else {
                          setSelectedTestIds(
                            new Set(evaluation.readyToInvite.map((i) => i.test.id))
                          );
                        }
                      }}
                      className="text-[#0066CC] font-medium"
                    >
                      {selectedTestIds.size === evaluation.readyToInvite.length
                        ? 'إلغاء تحديد الكل'
                        : 'تحديد الكل'}
                    </button>
                  )}
                </div>

                {evaluation.readyToInvite.length === 0 ? (
                  <div className="p-4 rounded-xl bg-[#F5F5F7] text-xs text-[#6E6E73] text-center">
                    <CheckCircle2 className="w-5 h-5 text-[#15803D] mx-auto mb-1" />
                    لا توجد اختبارات جاهزة بدون دعوة حالياً.
                  </div>
                ) : (
                  <div className="max-h-56 overflow-y-auto divide-y divide-black/[0.05] border border-black/[0.07] rounded-2xl">
                    {evaluation.readyToInvite.map((item) => {
                      const checked = selectedTestIds.has(item.test.id);
                      return (
                        <button
                          key={item.test.id}
                          type="button"
                          onClick={() => toggleReadyTest(item.test.id)}
                          className={`w-full px-4 py-3 text-right flex items-center gap-3 transition-colors ${
                            checked ? 'bg-[#0066CC]/[0.06]' : 'hover:bg-black/[0.02]'
                          }`}
                        >
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[#0066CC] border-[#0066CC] text-white'
                                : 'border-black/20 bg-white'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5" />}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-semibold text-[#1D1D1F]">
                              <span className="font-mono">{item.componentCode}</span> ·{' '}
                              {item.test.name}
                            </div>
                            <div className="text-[11px] text-[#6E6E73] truncate">
                              {item.systemCode} — {item.componentName}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={selectedTestIds.size === 0 || !newWirNumber.trim()}
                className="w-full min-h-[46px] rounded-full bg-[#0066CC] text-white text-sm font-medium hover:bg-[#0055B3] disabled:opacity-40 inline-flex items-center justify-center gap-2"
              >
                <Send className="w-4 h-4" />
                <span>
                  إصدار {newWirNumber || 'WIR'} لعدد ({selectedTestIds.size}) اختبار
                </span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
