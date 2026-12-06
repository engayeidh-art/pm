import React, { useState } from 'react';
import {
  Check,
  Download,
  FileSpreadsheet,
  HardDrive,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { Project, SyncIndicatorState } from '../types';
import { ProjectEvaluation } from '../engine/dependencies';
import { isFileSystemAccessSupported } from '../engine/fileSync';

interface ExportViewProps {
  project: Project;
  evaluation: ProjectEvaluation;
  syncState: SyncIndicatorState;
  hasLinkedHandle: boolean;
  onSaveDirectlyNow: () => Promise<void>;
  onCheckExternalChanges: () => Promise<void>;
  onDownloadUpdatedExcel: (
    includeSummarySheet: boolean,
    includeWirLogSheet?: boolean
  ) => Promise<void>;
  onCreateBackupNow: () => Promise<void>;
  onGoToImport: () => void;
}

export function ExportView({
  project,
  evaluation,
  syncState,
  hasLinkedHandle,
  onSaveDirectlyNow,
  onCheckExternalChanges,
  onDownloadUpdatedExcel,
  onCreateBackupNow,
  onGoToImport,
}: ExportViewProps) {
  const [includeWirLog, setIncludeWirLog] = useState(true);
  const [includeSummary, setIncludeSummary] = useState(true);
  const [busy, setBusy] = useState(false);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);
  const fsSupported = isFileSystemAccessSupported();

  const dirtyComponentsCount = project.systems.reduce(
    (sum, s) => sum + s.components.filter((c) => c.dirty).length,
    0
  );

  const handleDownload = async () => {
    setBusy(true);
    setDoneMessage(null);
    try {
      await onDownloadUpdatedExcel(includeSummary, includeWirLog);
      const extras = [
        includeWirLog ? 'WIR_Log' : '',
        includeSummary ? 'ملخص_الاختبارات' : '',
      ]
        .filter(Boolean)
        .join(' و ');
      setDoneMessage(
        extras
          ? `تم تصدير ملف الإكسل المحدّث مع شيت ${extras}.`
          : 'تم تصدير ملف الإكسل المحدّث بنفس الشيتات والأعمدة الأصلية.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-7">
      <section className="pt-1 space-y-1.5">
        <div className="text-xs font-medium text-[#6E6E73]">
          مزامنة ثنائية مع الإكسل وشيت WIR_Log
        </div>
        <h1 className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.025em] text-[#1D1D1F] leading-[1.2]">
          التصدير والمزامنة مع الإكسل
        </h1>
        <p className="text-sm text-[#6E6E73] max-w-2xl">
          نحافظ على جميع الشيتات وترتيب الأعمدة والصفوف الأصلية — ونزامن شيت{' '}
          <span className="font-mono text-[#1D1D1F]">WIR_Log</span> تلقائياً ليدعم الإدخال بالذكاء الاصطناعي بأقل احتكاك.
        </p>
      </section>

      {/* Direct Disk Link Card (Chrome/Edge desktop; quiet note on iPhone/Safari) */}
      {fsSupported ? (
        <div className="ada-surface p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-[15px] font-semibold text-[#1D1D1F]">
                <HardDrive className="w-4 h-4 text-[#0066CC]" />
                <span>الربط المباشر بملف القرص (Chrome / Edge)</span>
              </div>
              <p className="text-xs text-[#6E6E73]">
                {hasLinkedHandle
                  ? `مربوط حالياً بالملف: ${project.fileSync?.fileName ?? ''}`
                  : 'لم يتم ربط ملف محلي بعد — اربط ملف الإكسل لتفعيل الحفظ التلقائي كل ثانيتين.'}
              </p>
            </div>

            {hasLinkedHandle ? (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onCheckExternalChanges}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-full bg-black/[0.045] text-xs font-medium text-[#1D1D1F] hover:bg-black/[0.08]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>فحص التعديلات الخارجية</span>
                </button>
                <button
                  type="button"
                  onClick={onSaveDirectlyNow}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-5 rounded-full bg-[#0066CC] text-white text-xs font-medium hover:bg-[#0055B3]"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>حفظ مباشر الآن</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onGoToImport}
                className="min-h-[44px] px-5 rounded-full bg-[#0066CC] text-white text-xs font-medium hover:bg-[#0055B3] whitespace-nowrap"
              >
                اربط ملف إكسل الآن
              </button>
            )}
          </div>

          {syncState === 'locked' && (
            <div className="p-4 rounded-2xl bg-[#D70015]/[0.06] border border-[#D70015]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#D70015]">
              <div className="flex items-center gap-2 font-semibold">
                <Lock className="w-4 h-4 shrink-0" />
                <span>الملف مفتوح حالياً في Excel ومقفول — سكّر الملف في Excel ثم أعد المحاولة.</span>
              </div>
              <button
                type="button"
                onClick={onSaveDirectlyNow}
                className="min-h-[40px] px-4 rounded-full bg-[#D70015] text-white font-medium shrink-0"
              >
                إعادة المحاولة
              </button>
            </div>
          )}

          {/* Backup Info */}
          <div className="pt-3.5 border-t border-black/[0.05] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#6E6E73]">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#15803D] shrink-0" />
              <span>
                {project.fileSync?.backupFileName
                  ? `تم إنشاء نسخة احتياطية: ${project.fileSync.backupFileName}`
                  : 'تُنشأ نسخة احتياطية تلقائية باسم الملف + التاريخ قبل أول كتابة مباشرة.'}
              </span>
            </div>
            <button
              type="button"
              onClick={onCreateBackupNow}
              className="min-h-[40px] px-4 rounded-full bg-black/[0.045] text-[#1D1D1F] font-medium hover:bg-black/[0.08] whitespace-nowrap self-start sm:self-center"
            >
              تنزيل نسخة احتياطية الآن
            </button>
          </div>
        </div>
      ) : (
        <div className="px-5 py-3.5 rounded-2xl bg-white/75 border border-black/[0.06] text-xs text-[#6E6E73] leading-relaxed">
          على الآيفون وSafari يتم التصدير والحفظ عبر تنزيل أو مشاركة ملف الإكسل المحدّث أدناه، بينما يتوفر الربط المباشر التلقائي بالملف على Chrome في الكمبيوتر.
        </div>
      )}

      {/* Download / Export Card */}
      <div className="ada-surface p-6 space-y-5">
        <div className="flex items-start gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#15803D]/[0.09] text-[#15803D] flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[16px] font-semibold text-[#1D1D1F]">
              تصدير ملف الإكسل المحدّث (.xlsx)
            </h2>
            <p className="text-xs text-[#6E6E73] leading-relaxed">
              يحافظ على جميع الشيتات الأخرى وترتيب الأعمدة في الملف الأصلي، ويحدّث الخلايا المعدّلة فقط (
              <span className="font-semibold text-[#1D1D1F] tabular-nums">
                {dirtyComponentsCount} عنصر محدّث
              </span>
              ).
            </p>
          </div>
        </div>

        {/* Summary Snapshot */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-2xl bg-[#F5F5F7] text-xs">
          <div>
            <div className="text-[#6E6E73]">الأنظمة</div>
            <div className="text-base font-semibold text-[#1D1D1F] tabular-nums mt-0.5">
              {evaluation.totals.systemsCount}
            </div>
          </div>
          <div>
            <div className="text-[#6E6E73]">العناصر</div>
            <div className="text-base font-semibold text-[#1D1D1F] tabular-nums mt-0.5">
              {evaluation.totals.componentsCount}
            </div>
          </div>
          <div>
            <div className="text-[#6E6E73]">الإنجاز الكلي</div>
            <div className="text-base font-semibold text-[#15803D] tabular-nums mt-0.5">
              {evaluation.totals.overallPercent}%
            </div>
          </div>
          <div>
            <div className="text-[#6E6E73]">تحتاج انتباه</div>
            <div className="text-base font-semibold text-[#D70015] tabular-nums mt-0.5">
              {evaluation.totals.attentionCount}
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <label className="flex items-start gap-3 py-2 cursor-pointer text-sm text-[#1D1D1F]">
            <input
              type="checkbox"
              checked={includeWirLog}
              onChange={(e) => setIncludeWirLog(e.target.checked)}
              className="w-4 h-4 accent-[#0066CC] mt-0.5 shrink-0"
            />
            <span>
              <strong className="font-semibold">تضمين شيت سجل WIR الجاهز (`WIR_Log`)</strong>
              <span className="block text-xs text-[#6E6E73] mt-0.5">
                شيت منظّم ومثالي لإضافة أو تحديث بيانات الـ WIR بالذكاء الاصطناعي — أي تعديل ترجعه فيه يُدمج تلقائياً عند إعادة الرفع أو المزامنة.
              </span>
            </span>
          </label>

          <label className="flex items-start gap-3 py-2 cursor-pointer text-sm text-[#1D1D1F]">
            <input
              type="checkbox"
              checked={includeSummary}
              onChange={(e) => setIncludeSummary(e.target.checked)}
              className="w-4 h-4 accent-[#0066CC] mt-0.5 shrink-0"
            />
            <span>
              <strong className="font-semibold">إضافة شيت التقرير التنفيذي (`ملخص_الاختبارات`)</strong>
              <span className="block text-xs text-[#6E6E73] mt-0.5">
                نسب إنجاز الأنظمة والكميات والعناصر التي تحتاج انتباه للعرض السريع على الإدارة.
              </span>
            </span>
          </label>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={handleDownload}
          className="w-full sm:w-auto min-h-[48px] px-7 rounded-full bg-[#1D1D1F] text-white text-sm font-medium hover:bg-black active:scale-[0.98] inline-flex items-center justify-center gap-2 transition-all"
        >
          <Download className="w-4 h-4" />
          <span>{busy ? 'جاري تجهيز الملف...' : 'تصدير وتنزيل ملف الإكسل (.xlsx)'}</span>
        </button>

        {doneMessage && (
          <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D]">
            <Check className="w-4 h-4" />
            <span>{doneMessage}</span>
          </div>
        )}
      </div>
    </div>
  );
}
