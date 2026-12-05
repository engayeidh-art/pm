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
  onDownloadUpdatedExcel: (includeSummarySheet: boolean) => Promise<void>;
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
      await onDownloadUpdatedExcel(includeSummary);
      setDoneMessage(
        includeSummary
          ? 'تم تصدير ملف الإكسل المحدّث مع شيت «ملخص_الاختبارات».'
          : 'تم تصدير ملف الإكسل المحدّث بنفس الشيتات والأعمدة الأصلية.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <section>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1D1D1F]">
          التصدير والمزامنة مع الإكسل
        </h1>
        <p className="text-sm text-[#6E6E73] mt-1">
          نحافظ على جميع الشيتات وترتيب الأعمدة والصفوف الأصلية — نعدّل الخلايا المتغيرة فقط.
        </p>
      </section>

      {/* Direct Disk Link Card */}
      <div className="bg-white rounded-2xl border border-black/[0.08] p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-bold text-[#1D1D1F]">
              <HardDrive className="w-4 h-4 text-[#0055D4]" />
              <span>الربط المباشر بملف القرص (Chrome / Edge)</span>
            </div>
            <p className="text-xs text-[#6E6E73]">
              {hasLinkedHandle
                ? `مربوط حالياً بالملف: ${project.fileSync?.fileName ?? ''}`
                : fsSupported
                  ? 'لم يتم ربط ملف محلي بعد — اربط ملف الإكسل لتفعيل الحفظ التلقائي كل ثانيتين.'
                  : 'المتصفح الحالي يعمل بوضع التصدير والتنزيل اليدوي (Safari / iPhone).'}
            </p>
          </div>

          {hasLinkedHandle ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onCheckExternalChanges}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.08]"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>فحص التعديلات الخارجية</span>
              </button>
              <button
                type="button"
                onClick={onSaveDirectlyNow}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-xl bg-[#0055D4] text-white text-xs font-semibold hover:bg-[#0044AD]"
              >
                <Check className="w-3.5 h-3.5" />
                <span>حفظ مباشر الآن</span>
              </button>
            </div>
          ) : (
            fsSupported && (
              <button
                type="button"
                onClick={onGoToImport}
                className="min-h-[44px] px-4 rounded-xl bg-[#0055D4] text-white text-xs font-semibold hover:bg-[#0044AD] whitespace-nowrap"
              >
                اربط ملف إكسل الآن
              </button>
            )
          )}
        </div>

        {syncState === 'locked' && (
          <div className="p-3.5 rounded-xl bg-[#C81E1E]/[0.07] border border-[#C81E1E]/25 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#C81E1E]">
            <div className="flex items-center gap-2 font-semibold">
              <Lock className="w-4 h-4 shrink-0" />
              <span>الملف مفتوح حالياً في Excel ومقفول — سكّر الملف في Excel ثم أعد المحاولة.</span>
            </div>
            <button
              type="button"
              onClick={onSaveDirectlyNow}
              className="min-h-[40px] px-3.5 rounded-xl bg-[#C81E1E] text-white font-semibold shrink-0"
            >
              إعادة المحاولة
            </button>
          </div>
        )}

        {/* Backup Info */}
        <div className="pt-3 border-t border-black/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#6E6E73]">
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
            className="min-h-[40px] px-3.5 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] font-semibold hover:bg-black/[0.08] whitespace-nowrap self-start sm:self-center"
          >
            تنزيل نسخة احتياطية الآن
          </button>
        </div>
      </div>

      {/* Download / Export Card */}
      <div className="bg-white rounded-2xl border border-black/[0.08] p-5 sm:p-6 space-y-5">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#15803D]/[0.09] text-[#15803D] flex items-center justify-center shrink-0">
            <FileSpreadsheet className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-[#1D1D1F]">تصدير ملف الإكسل المحدّث (.xlsx)</h2>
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
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 rounded-xl bg-[#F5F5F7] text-xs">
          <div>
            <div className="text-[#6E6E73]">الأنظمة</div>
            <div className="font-bold text-[#1D1D1F] tabular-nums mt-0.5">
              {evaluation.totals.systemsCount}
            </div>
          </div>
          <div>
            <div className="text-[#6E6E73]">العناصر</div>
            <div className="font-bold text-[#1D1D1F] tabular-nums mt-0.5">
              {evaluation.totals.componentsCount}
            </div>
          </div>
          <div>
            <div className="text-[#6E6E73]">الإنجاز الكلي</div>
            <div className="font-bold text-[#15803D] tabular-nums mt-0.5">
              {evaluation.totals.overallPercent}%
            </div>
          </div>
          <div>
            <div className="text-[#6E6E73]">تحتاج انتباه</div>
            <div className="font-bold text-[#C81E1E] tabular-nums mt-0.5">
              {evaluation.totals.attentionCount}
            </div>
          </div>
        </div>

        <label className="flex items-center gap-3 min-h-[44px] cursor-pointer text-sm text-[#1D1D1F]">
          <input
            type="checkbox"
            checked={includeSummary}
            onChange={(e) => setIncludeSummary(e.target.checked)}
            className="w-4 h-4 accent-[#0055D4]"
          />
          <span>إضافة شيت «تقرير ملخص» جديد (`ملخص_الاختبارات`) بنسب الأنظمة والكميات والملاحظات</span>
        </label>

        <button
          type="button"
          disabled={busy}
          onClick={handleDownload}
          className="w-full sm:w-auto min-h-[48px] px-6 rounded-xl bg-[#1D1D1F] text-white text-sm font-semibold hover:bg-black inline-flex items-center justify-center gap-2 transition-colors"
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
