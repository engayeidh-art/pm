import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Lock,
  MapPin,
  Search,
  Send,
  X,
} from 'lucide-react';
import { Project, TestStatus } from '../types';
import { STATUS_LABEL_MAP, STATUS_NEXT_QUICK_CYCLE } from '../defaults';
import { ProjectEvaluation } from '../engine/dependencies';
import { ProjectScheduleEvaluation } from '../engine/schedule';
import { AssetSearchResult, searchProjectAssets } from '../engine/search';
import { ComponentTypeIcon, getStatusVisual, ProgressRing } from './Icons';

interface GlobalSearchModalProps {
  open: boolean;
  project: Project;
  evaluation: ProjectEvaluation;
  schedule: ProjectScheduleEvaluation;
  onClose: () => void;
  onJumpToTree: (systemId: string, componentId?: string) => void;
  onJumpToSchedule: (systemId: string, componentId?: string) => void;
  onQuickUpdateTestStatus: (
    systemId: string,
    componentId: string,
    testId: string,
    newStatus: TestStatus
  ) => void;
}

export function GlobalSearchModal({
  open,
  project,
  evaluation,
  schedule,
  onClose,
  onJumpToTree,
  onJumpToSchedule,
  onQuickUpdateTestStatus,
}: GlobalSearchModalProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const results = useMemo(
    () => searchProjectAssets(project, evaluation, schedule, query, 30),
    [project, evaluation, schedule, query]
  );

  // Keep selected index in range when results change
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Autofocus input when opened
  useEffect(() => {
    if (open) {
      setMobileDetailOpen(false);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    } else {
      setQuery('');
    }
  }, [open]);

  const activeItem: AssetSearchResult | null = results[selectedIndex] ?? results[0] ?? null;

  // Keyboard navigation (Esc, ArrowUp, ArrowDown, Enter)
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (mobileDetailOpen) {
          setMobileDetailOpen(false);
        } else {
          onClose();
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((prev) => (results.length > 0 ? (prev + 1) % results.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((prev) =>
          results.length > 0 ? (prev - 1 + results.length) % results.length : 0
        );
      } else if (e.key === 'Enter' && activeItem && !e.shiftKey) {
        // On desktop Enter jumps to tree; on mobile opens card first
        if (window.innerWidth < 768 && !mobileDetailOpen) {
          e.preventDefault();
          setMobileDetailOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, results.length, activeItem, mobileDetailOpen, onClose]);

  if (!open) return null;

  const renderNextActionTone = (tone: AssetSearchResult['nextAction']['tone']) => {
    switch (tone) {
      case 'critical':
        return {
          box: 'bg-[#C81E1E]/[0.06] border-[#C81E1E]/25',
          title: 'text-[#C81E1E]',
          icon: <AlertTriangle className="w-4 h-4 text-[#C81E1E] shrink-0 mt-0.5" />,
        };
      case 'blocked':
        return {
          box: 'bg-[#B45309]/[0.07] border-[#B45309]/25',
          title: 'text-[#92400E]',
          icon: <Lock className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />,
        };
      case 'ready':
        return {
          box: 'bg-[#0055D4]/[0.06] border-[#0055D4]/25',
          title: 'text-[#0055D4]',
          icon: <Send className="w-4 h-4 text-[#0055D4] shrink-0 mt-0.5" />,
        };
      case 'done':
        return {
          box: 'bg-[#15803D]/[0.06] border-[#15803D]/25',
          title: 'text-[#15803D]',
          icon: <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />,
        };
      default:
        return {
          box: 'bg-[#F5F5F7] border-black/[0.08]',
          title: 'text-[#1D1D1F]',
          icon: <Clock className="w-4 h-4 text-[#6E6E73] shrink-0 mt-0.5" />,
        };
    }
  };

  const renderAssetCard = (item: AssetSearchResult) => {
    const nextTone = renderNextActionTone(item.nextAction.tone);
    const bar = item.scheduleBar;

    return (
      <div className="flex flex-col h-full">
        {/* Mobile Back to Results Bar */}
        <div className="md:hidden flex items-center justify-between px-4 py-2.5 border-b border-black/[0.06] bg-white shrink-0">
          <button
            type="button"
            onClick={() => setMobileDetailOpen(false)}
            className="inline-flex items-center gap-1.5 min-h-[44px] px-2 -mr-2 text-sm font-semibold text-[#0055D4]"
          >
            <ArrowRight className="w-4 h-4" />
            <span>العودة للنتائج</span>
          </button>
          <span className="text-xs font-mono font-bold text-[#1D1D1F]">{item.code}</span>
        </div>

        {/* Scrollable Card Body */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {/* 1. Identity & Location */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-3 min-w-0 flex-1">
              <div className="w-11 h-11 rounded-2xl bg-[#F5F5F7] text-[#1D1D1F] flex items-center justify-center shrink-0">
                <ComponentTypeIcon icon={item.typeIcon} className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[#6E6E73]">
                  <span className="font-mono font-bold text-[#1D1D1F]">{item.code}</span>
                  <span aria-hidden="true">·</span>
                  <span>{item.typeName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{item.systemCode}</span>
                </div>
                <h2 className="text-lg font-bold text-[#1D1D1F] mt-0.5 leading-snug">
                  {item.name}
                </h2>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6E6E73] mt-1.5">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#86868B]" />
                    <span>{item.location}</span>
                  </span>
                  {item.parentCode && (
                    <span>
                      مصدر التغذية: <strong className="font-mono text-[#1D1D1F]">{item.parentCode}</strong>
                    </span>
                  )}
                  {item.loopId && (
                    <span>
                      اللوب: <strong className="font-mono text-[#1D1D1F]">{item.loopId}</strong>
                    </span>
                  )}
                </div>
              </div>
            </div>
            <ProgressRing
              percent={item.percent}
              size={54}
              strokeWidth={4}
              blocked={item.isBlocked}
            />
          </div>

          {/* 2. "المطلوب منه الحين" (Next Action Callout) */}
          <div className={`p-4 rounded-2xl border space-y-2.5 ${nextTone.box}`}>
            <div className="flex items-start gap-2.5">
              {nextTone.icon}
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-semibold text-[#6E6E73]">المطلوب منه الحين</div>
                <div className={`text-sm font-bold mt-0.5 ${nextTone.title}`}>
                  {item.nextAction.headline}
                </div>
                <div className="text-xs text-[#6E6E73] mt-0.5 leading-relaxed">
                  {item.nextAction.detail}
                </div>
              </div>
            </div>

            {item.nextAction.actionKind === 'jump_blocker' && item.nextAction.blockerSystemId && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onJumpToTree(
                    item.nextAction.blockerSystemId!,
                    item.nextAction.blockerComponentId
                  );
                }}
                className="min-h-[44px] px-4 rounded-xl bg-white border border-black/[0.1] text-xs font-semibold text-[#92400E] hover:bg-black/[0.02]"
              >
                الانتقال للعنصر الحاجب ←
              </button>
            )}

            {item.nextAction.actionKind === 'retest' &&
              item.componentId &&
              item.nextAction.targetTestId && (
                <button
                  type="button"
                  onClick={() =>
                    onQuickUpdateTestStatus(
                      item.systemId,
                      item.componentId!,
                      item.nextAction.targetTestId!,
                      'retest'
                    )
                  }
                  className="min-h-[44px] px-4 rounded-xl bg-[#C81E1E] text-white text-xs font-semibold hover:bg-[#A61717]"
                >
                  تحويل الاختبار إلى «إعادة فحص»
                </button>
              )}

            {item.nextAction.actionKind === 'invite' &&
              item.componentId &&
              item.nextAction.targetTestId && (
                <button
                  type="button"
                  onClick={() =>
                    onQuickUpdateTestStatus(
                      item.systemId,
                      item.componentId!,
                      item.nextAction.targetTestId!,
                      'invited'
                    )
                  }
                  className="min-h-[44px] px-4 rounded-xl bg-[#0055D4] text-white text-xs font-semibold hover:bg-[#0044AD]"
                >
                  تحديث سريع إلى «تمت الدعوة»
                </button>
              )}
          </div>

          {/* 3. Gantt Schedule Position */}
          {bar && (
            <div className="p-4 rounded-2xl bg-[#F5F5F7] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D1D1F]">
                  <Calendar className="w-4 h-4 text-[#0055D4]" />
                  <span>موقعه في الجدول الزمني (Gantt)</span>
                </div>
                {bar.isCriticalPath && (
                  <span className="text-xs font-bold text-[#C81E1E]">مسار حرج</span>
                )}
              </div>

              <div className="grid grid-cols-3 gap-2 text-xs">
                <div>
                  <div className="text-[#6E6E73]">المخطط</div>
                  <div className="font-mono font-semibold text-[#1D1D1F] tabular-nums mt-0.5">
                    {bar.plannedStart}
                  </div>
                  <div className="font-mono text-[11px] text-[#6E6E73] tabular-nums">
                    ← {bar.plannedFinish}
                  </div>
                </div>
                <div>
                  <div className="text-[#6E6E73]">الانتهاء المتوقع</div>
                  <div className="font-mono font-semibold text-[#1D1D1F] tabular-nums mt-0.5">
                    {bar.forecastFinish}
                  </div>
                  <div
                    className={`text-[11px] font-semibold tabular-nums ${
                      bar.slippageDays > 0 ? 'text-[#C81E1E]' : 'text-[#15803D]'
                    }`}
                  >
                    {bar.slippageDays > 0 ? `انزلاق +${bar.slippageDays} يوم` : 'في الموعد ✓'}
                  </div>
                </div>
                <div>
                  <div className="text-[#6E6E73]">السماحية (Float)</div>
                  <div className="font-bold text-[#1D1D1F] tabular-nums mt-0.5">
                    {bar.totalFloatDays} يوم
                  </div>
                  <div className="text-[11px] text-[#6E6E73] tabular-nums">
                    المدة {bar.durationDays} يوم
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* 4. Bulk Qty (if Bulk) */}
          {item.qty && item.qty.planned > 0 && (
            <div className="p-4 rounded-2xl border border-black/[0.07] space-y-2">
              <div className="text-xs font-bold text-[#1D1D1F]">
                الكميات ({item.qty.unit})
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
                <div>
                  <span className="text-[#6E6E73]">المخطط: </span>
                  <strong className="font-mono">{item.qty.planned}</strong>
                </div>
                <div>
                  <span className="text-[#6E6E73]">المنفذ: </span>
                  <strong className="font-mono">{item.qty.installed}</strong>
                </div>
                <div>
                  <span className="text-[#6E6E73]">المختبر: </span>
                  <strong className="font-mono text-[#15803D]">{item.qty.tested}</strong>
                </div>
              </div>
            </div>
          )}

          {/* 5. Tests & WIR Status */}
          {item.kind === 'component' && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#1D1D1F]">
                  الاختبارات وحالة الـ WIR ({item.tests.length})
                </span>
                {item.wirs.length > 0 && (
                  <span className="font-mono text-[#0055D4] font-semibold">
                    {item.wirs.join(' · ')}
                  </span>
                )}
              </div>

              <div className="divide-y divide-black/[0.06] border border-black/[0.08] rounded-2xl overflow-hidden">
                {item.tests.map((test) => {
                  const tEval = evaluation.tests[test.id];
                  const blocked = Boolean(tEval?.isBlocked && test.status !== 'passed');
                  const vis = getStatusVisual(test.status);
                  return (
                    <div
                      key={test.id}
                      className="px-4 py-3 bg-white flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#1D1D1F]">
                          {blocked ? (
                            <Lock className="w-3.5 h-3.5 text-[#B45309] shrink-0" />
                          ) : (
                            <span className={vis.text}>{vis.symbol}</span>
                          )}
                          <span>{test.name}</span>
                        </div>
                        <div className="text-[11px] text-[#6E6E73] mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span className={blocked ? 'text-[#B45309] font-semibold' : `${vis.text} font-semibold`}>
                            {blocked ? 'محجوب' : STATUS_LABEL_MAP[test.status]}
                          </span>
                          {test.wirNumber && (
                            <>
                              <span>·</span>
                              <span className="font-mono text-[#1D1D1F]">{test.wirNumber}</span>
                            </>
                          )}
                          {test.reviewCode && (
                            <>
                              <span>·</span>
                              <span
                                className={`font-mono font-bold ${
                                  test.reviewCode === 'C' || test.reviewCode === 'D'
                                    ? 'text-[#C81E1E]'
                                    : 'text-[#15803D]'
                                }`}
                              >
                                Code {test.reviewCode}
                              </span>
                            </>
                          )}
                          {test.testDate && (
                            <>
                              <span>·</span>
                              <span className="font-mono tabular-nums">{test.testDate}</span>
                            </>
                          )}
                        </div>
                        {test.note && (
                          <div className="text-[11px] text-[#6E6E73] mt-1">{test.note}</div>
                        )}
                      </div>

                      {!blocked && test.status !== 'passed' && item.componentId && (
                        <button
                          type="button"
                          onClick={() =>
                            onQuickUpdateTestStatus(
                              item.systemId,
                              item.componentId!,
                              test.id,
                              STATUS_NEXT_QUICK_CYCLE[test.status]
                            )
                          }
                          className="min-h-[40px] px-3 rounded-xl bg-[#F5F5F7] text-[11px] font-semibold text-[#0055D4] hover:bg-[#0055D4]/10 shrink-0 whitespace-nowrap"
                        >
                          {STATUS_LABEL_MAP[STATUS_NEXT_QUICK_CYCLE[test.status]]}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 6. Unified History Log */}
          {item.history.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-bold text-[#1D1D1F]">
                سجل التاريخ ({item.history.length})
              </div>
              <div className="divide-y divide-black/[0.05] border border-black/[0.07] rounded-2xl px-4">
                {item.history.slice(0, 8).map((h) => (
                  <div key={h.id} className="py-2.5 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#1D1D1F]">
                        {h.testName}: {h.summary}
                      </span>
                      <span className="text-[11px] font-mono tabular-nums text-[#86868B] shrink-0">
                        {new Date(h.timestamp).toLocaleDateString('ar-SA')}
                      </span>
                    </div>
                    {(h.wirNumber || h.reviewCode || h.note) && (
                      <div className="text-[11px] text-[#6E6E73]">
                        {[
                          h.wirNumber ? `WIR: ${h.wirNumber}` : '',
                          h.reviewCode ? `Code ${h.reviewCode}` : '',
                          h.note || '',
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Sticky Card Action Footer */}
        <div className="px-5 py-3.5 border-t border-black/[0.07] bg-white flex items-center gap-2.5 shrink-0 pb-safe">
          <button
            type="button"
            onClick={() => {
              onClose();
              onJumpToTree(item.systemId, item.componentId);
            }}
            className="flex-1 min-h-[44px] px-4 rounded-xl bg-[#0055D4] text-white text-xs sm:text-sm font-semibold hover:bg-[#0044AD] inline-flex items-center justify-center gap-1.5"
          >
            <span>فتح في شجرة النظام</span>
            <ArrowLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onJumpToSchedule(item.systemId, item.componentId);
            }}
            className="min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] text-xs sm:text-sm font-semibold hover:bg-black/[0.08] inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Calendar className="w-4 h-4 text-[#0055D4]" />
            <span>في الجدول</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              const summary = [
                `${item.code} — ${item.name} (${item.systemCode})`,
                `الموقع: ${item.location || 'غير محدد'} | الإنجاز: ${item.percent}%`,
                `الحالة: ${item.nextAction.headline}`,
                ...item.tests.map(
                  (t) => `- ${t.name}: ${STATUS_LABEL_MAP[t.status]}${t.note ? ` (${t.note})` : ''}`
                ),
              ].join('\n');
              try {
                await navigator.clipboard.writeText(summary);
              } catch {
                // ignore
              }
              setCopiedId(item.id);
              window.setTimeout(() => setCopiedId(null), 2000);
            }}
            className="min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] text-xs sm:text-sm font-semibold hover:bg-black/[0.08] inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            {copiedId === item.id ? (
              <>
                <Check className="w-4 h-4 text-[#15803D]" />
                <span className="text-[#15803D]">تم النسخ</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4 text-[#6E6E73]" />
                <span>نسخ ملخص للرد</span>
              </>
            )}
          </button>
        </div>
      </div>
    );
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[3px] flex items-end md:items-center justify-center p-0 md:p-6"
      onClick={onClose}
    >
      <div
        className="bg-white w-full md:max-w-5xl h-[92dvh] md:h-[80dvh] rounded-t-3xl md:rounded-2xl border border-black/[0.09] shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Instant Search Bar */}
        <div className="px-4 sm:px-5 py-3 border-b border-black/[0.08] flex items-center gap-3 shrink-0">
          <Search className="w-5 h-5 text-[#0055D4] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setMobileDetailOpen(false);
            }}
            placeholder="ابحث بأي كود أو اسم جهاز، نظام (LCP، EVC، CBS)، رقم WIR، أو اختبار (Megger، ATP2)..."
            className="flex-1 min-h-[44px] bg-transparent text-sm sm:text-base text-[#1D1D1F] placeholder:text-[#86868B] focus:outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="min-h-[40px] px-2.5 rounded-lg text-xs font-semibold text-[#6E6E73] hover:bg-black/[0.05]"
            >
              مسح
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق البحث الشامل"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#6E6E73] hover:bg-black/[0.05]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Two-Pane Body (Desktop) / Single-Pane Switcher (Mobile) */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Right Pane (RTL): Instant Ranked Results List */}
          <div
            className={`${
              mobileDetailOpen ? 'hidden md:flex' : 'flex'
            } flex-col w-full md:w-[340px] md:shrink-0 md:border-l border-black/[0.07] bg-[#F5F5F7]/45 overflow-y-auto`}
          >
            <div className="px-4 py-2.5 text-[11px] font-semibold text-[#6E6E73] flex items-center justify-between border-b border-black/[0.05]">
              <span>
                {query.trim()
                  ? `النتائج المطابقة (${results.length})`
                  : 'الأكثر أولوية الآن في المشروع'}
              </span>
              <span className="hidden md:inline font-mono text-[10px]">↑ ↓ للتنقل</span>
            </div>

            {results.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#6E6E73] space-y-1">
                <div className="font-semibold text-[#1D1D1F]">لا توجد نتائج مطابقة</div>
                <div>جرّب البحث بكود اللوحة، الكيبل، النظام، أو رقم WIR.</div>
              </div>
            ) : (
              <div className="divide-y divide-black/[0.05]">
                {results.map((item, idx) => {
                  const isSelected = activeItem?.id === item.id;
                  const toneDot =
                    item.nextAction.tone === 'critical'
                      ? 'text-[#C81E1E]'
                      : item.nextAction.tone === 'blocked'
                        ? 'text-[#B45309]'
                        : item.nextAction.tone === 'ready'
                          ? 'text-[#0055D4]'
                          : 'text-[#15803D]';
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setSelectedIndex(idx);
                        setMobileDetailOpen(true);
                      }}
                      className={`w-full px-4 py-3 text-right transition-colors flex items-start justify-between gap-2.5 ${
                        isSelected
                          ? 'bg-white shadow-[inset_0_0_0_1px_rgba(0,85,212,0.22)]'
                          : 'hover:bg-white/70'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="font-mono font-bold text-[#1D1D1F] truncate">
                            {item.code}
                          </span>
                          <span className="text-[#86868B]">·</span>
                          <span className="font-mono text-[11px] text-[#6E6E73]">
                            {item.systemCode}
                          </span>
                          {item.isBlocked && (
                            <Lock className="w-3 h-3 text-[#B45309] shrink-0" />
                          )}
                        </div>
                        <div className="text-xs text-[#1D1D1F] truncate mt-0.5">{item.name}</div>
                        <div className={`text-[11px] mt-0.5 truncate ${toneDot}`}>
                          {item.matchHint} · {item.nextAction.headline}
                        </div>
                      </div>

                      <div className="text-left shrink-0">
                        <div className="text-xs font-bold tabular-nums text-[#1D1D1F]">
                          {item.percent}%
                        </div>
                        {item.wirs[0] && (
                          <div className="text-[10px] font-mono text-[#6E6E73] mt-0.5">
                            {item.wirs[0]}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Left Pane (RTL): Full Asset Status Card */}
          <div
            className={`${
              mobileDetailOpen ? 'flex' : 'hidden md:flex'
            } flex-col flex-1 min-w-0 bg-white overflow-hidden`}
          >
            {activeItem ? (
              renderAssetCard(activeItem)
            ) : (
              <div className="flex-1 flex items-center justify-center p-8 text-center text-xs text-[#6E6E73]">
                اكتب اسم أو كود أي جهاز أو لوحة أو رقم WIR لعرض كرت حالته الكامل هنا.
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
