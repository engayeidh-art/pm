import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  FileSpreadsheet,
  FolderOpen,
  HardDrive,
  Link2,
  Sparkles,
  Upload,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { ExcelColumnMapping, Project } from '../types';
import {
  autoDetectMapping,
  getSheetHeaders,
  ImportPreviewResult,
  previewExcelImport,
  readWorkbookFromBuffer,
} from '../engine/excel';
import {
  isFileSystemAccessSupported,
  pickBackupDirectory,
  pickLocalExcelFile,
} from '../engine/fileSync';

interface ImportViewProps {
  project: Project;
  onConfirmImport: (payload: {
    workbook: XLSX.WorkBook;
    buffer: ArrayBuffer;
    sheetName: string;
    mapping: ExcelColumnMapping;
    typeOverrides?: Record<string, string>;
    fileName: string;
    lastModified: number;
    mode: 'fs_api' | 'manual_upload';
    fileHandle?: FileSystemFileHandle;
    directoryHandle?: FileSystemDirectoryHandle;
  }) => Promise<void>;
  onDownloadSampleExcel: () => void;
}

const CORE_MAPPING_FIELDS: {
  key: Exclude<keyof ExcelColumnMapping, 'testColumns'>;
  label: string;
}[] = [
  { key: 'system', label: 'النظام (System)' },
  { key: 'type', label: 'النوع (Type)' },
  { key: 'code', label: 'الكود (Tag/Code) *' },
  { key: 'name', label: 'الاسم (Name)' },
  { key: 'parent', label: 'الأب (Fed From)' },
  { key: 'loop', label: 'اللوب (Loop)' },
  { key: 'location', label: 'الموقع (Location)' },
  { key: 'qty', label: 'الكمية (Qty)' },
  { key: 'unit', label: 'الوحدة (Unit)' },
  { key: 'status', label: 'الحالة (Status)' },
  { key: 'wir', label: 'رقم WIR' },
  { key: 'reviewCode', label: 'كود المراجعة' },
  { key: 'testDate', label: 'تاريخ الاختبار' },
  { key: 'plannedStart', label: 'البداية المخططة' },
  { key: 'plannedFinish', label: 'النهاية المخططة' },
  { key: 'dependsOn', label: 'يعتمد على (Depends On)' },
  { key: 'reading', label: 'قراءة الفحص (Reading)' },
];

export function ImportView({
  project,
  onConfirmImport,
  onDownloadSampleExcel,
}: ImportViewProps) {
  const fsSupported = isFileSystemAccessSupported();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [loadedFile, setLoadedFile] = useState<{
    fileName: string;
    lastModified: number;
    buffer: ArrayBuffer;
    workbook: XLSX.WorkBook;
    sheetNames: string[];
    mode: 'fs_api' | 'manual_upload';
    fileHandle?: FileSystemFileHandle;
    directoryHandle?: FileSystemDirectoryHandle;
  } | null>(null);

  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [mapping, setMapping] = useState<ExcelColumnMapping>(project.setup.mapping);
  const [typeOverrides, setTypeOverrides] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const applyWorkbookLoaded = (
    buffer: ArrayBuffer,
    fileName: string,
    lastModified: number,
    mode: 'fs_api' | 'manual_upload',
    fileHandle?: FileSystemFileHandle
  ) => {
    try {
      setErrorMsg(null);
      const parsed = readWorkbookFromBuffer(buffer);
      if (parsed.sheetNames.length === 0) {
        setErrorMsg('الملف لا يحتوي على أي شيتات قابلة للقراءة.');
        return;
      }
      const firstSheet =
        project.fileSync?.sheetName && parsed.sheetNames.includes(project.fileSync.sheetName)
          ? project.fileSync.sheetName
          : parsed.sheetNames[0];

      const headers = getSheetHeaders(parsed.workbook, firstSheet);
      const autoMap = autoDetectMapping(headers, project.setup);

      setLoadedFile({
        fileName,
        lastModified,
        buffer,
        workbook: parsed.workbook,
        sheetNames: parsed.sheetNames,
        mode,
        fileHandle,
      });
      setSelectedSheet(firstSheet);
      setMapping(autoMap);
    } catch {
      setErrorMsg('تعذّر قراءة ملف الإكسل — تأكد أنه ملف .xlsx صالح وغير محمي بكلمة مرور.');
    }
  };

  const handleLinkLocalFile = async () => {
    try {
      setErrorMsg(null);
      const picked = await pickLocalExcelFile();
      applyWorkbookLoaded(
        picked.buffer,
        picked.file.name,
        picked.file.lastModified,
        'fs_api',
        picked.handle
      );
    } catch (err: unknown) {
      const e = err as { name?: string; message?: string };
      if (e?.name === 'AbortError') return;
      setErrorMsg(e?.message || 'تعذّر فتح نافذة اختيار الملف.');
    }
  };

  const handleUploadChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    applyWorkbookLoaded(buffer, file.name, file.lastModified, 'manual_upload');
    e.target.value = '';
  };

  const handleSheetChange = (sheetName: string) => {
    setSelectedSheet(sheetName);
    if (loadedFile) {
      const headers = getSheetHeaders(loadedFile.workbook, sheetName);
      setMapping(autoDetectMapping(headers, project.setup));
    }
  };

  const handlePickBackupFolder = async () => {
    if (!loadedFile) return;
    const dirHandle = await pickBackupDirectory();
    if (dirHandle) {
      setLoadedFile({ ...loadedFile, directoryHandle: dirHandle });
    }
  };

  const preview: ImportPreviewResult | null = useMemo(() => {
    if (!loadedFile || !selectedSheet) return null;
    return previewExcelImport(loadedFile.workbook, selectedSheet, mapping, project, typeOverrides);
  }, [loadedFile, selectedSheet, mapping, project, typeOverrides]);

  const handleConfirm = async () => {
    if (!loadedFile || !selectedSheet) return;
    setImporting(true);
    try {
      await onConfirmImport({
        workbook: loadedFile.workbook,
        buffer: loadedFile.buffer,
        sheetName: selectedSheet,
        mapping,
        typeOverrides,
        fileName: loadedFile.fileName,
        lastModified: loadedFile.lastModified,
        mode: loadedFile.mode,
        fileHandle: loadedFile.fileHandle,
        directoryHandle: loadedFile.directoryHandle,
      });
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1D1D1F]">
            استيراد وربط الإكسل
          </h1>
          <p className="text-sm text-[#6E6E73] mt-1">
            ملف الإكسل هو مصدر الحقيقة: اربطه مباشرة للحفظ التلقائي أو ارفعه للمراجعة والدمج بدون تكرار.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadSampleExcel}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-white border border-black/[0.08] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.03] whitespace-nowrap shrink-0"
        >
          <FileSpreadsheet className="w-4 h-4 text-[#15803D]" />
          <span>تحميل ملف إكسل مثال (LCP + EVC)</span>
        </button>
      </section>

      {errorMsg && (
        <div className="p-4 rounded-2xl bg-[#C81E1E]/[0.07] border border-[#C81E1E]/25 text-xs font-medium text-[#C81E1E] flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Step 1: Choose Source — Adapts cleanly to Chrome Desktop (Direct Link) vs iPhone/Safari (Upload & Export) */}
      {fsSupported ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Direct File System Access API Card */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1D1D1F]">
                <HardDrive className="w-4 h-4 text-[#0055D4]" />
                <span>اربط ملف إكسل مباشرة من جهازك</span>
              </div>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                يقرأ الملف مباشرة من القرص، يحفظ كل تعديل تلقائياً بعد ثانيتين في نفس الخلايا، وينشئ نسخة احتياطية قبل أول كتابة.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLinkLocalFile}
              className="w-full min-h-[46px] px-4 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD] inline-flex items-center justify-center gap-2 transition-colors"
            >
              <FolderOpen className="w-4 h-4" />
              <span>اربط ملف (.xlsx)</span>
            </button>
          </div>

          {/* Standard Upload Card */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-5 sm:p-6 flex flex-col justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1D1D1F]">
                <Upload className="w-4 h-4 text-[#1D1D1F]" />
                <span>رفع ملف إكسل (استيراد وتصدير)</span>
              </div>
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                ارفع ملف .xlsx للمعاينة والدمج بالكود، ثم صدّر نفس الملف الأصلي محدّثاً بنفس الشيتات والأعمدة.
              </p>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              onChange={handleUploadChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full min-h-[46px] px-4 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] text-sm font-semibold hover:bg-black/[0.08] inline-flex items-center justify-center gap-2 transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>اختيار ملف من الجهاز</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-black/[0.08] p-5 sm:p-6 space-y-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-base font-bold text-[#1D1D1F]">
              <Upload className="w-4 h-4 text-[#0055D4]" />
              <span>رفع ملف إكسل (.xlsx) من الجهاز أو iCloud Files</span>
            </div>
            <p className="text-xs text-[#6E6E73] leading-relaxed">
              اختر ملف الإكسل للمعاينة والدمج بدون تكرار، وبعد التعديل في الموقع صدّره وحفظه بضغطة واحدة. (الربط المباشر التلقائي بالقرص متاح على Chrome في الكمبيوتر).
            </p>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={handleUploadChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full sm:w-auto min-h-[48px] px-6 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD] inline-flex items-center justify-center gap-2 transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>اختيار ملف إكسل (.xlsx)</span>
          </button>
        </div>
      )}

      {/* Step 2 & 3: Sheet Selector, Mapping Review, and Diagnostic Preview */}
      {loadedFile && preview && (
        <div className="space-y-5">
          {/* Sheet & Backup Folder Selector */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs text-[#6E6E73]">
                  الملف المختار · {loadedFile.mode === 'fs_api' ? 'ربط مباشر بالقرص ✓' : 'رفع محلي'}
                </div>
                <div className="text-base font-bold text-[#1D1D1F] mt-0.5 font-mono">
                  {loadedFile.fileName}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-2">
                  <label className="text-xs font-semibold text-[#6E6E73] whitespace-nowrap">
                    الشيت:
                  </label>
                  <select
                    value={selectedSheet}
                    onChange={(e) => handleSheetChange(e.target.value)}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-semibold"
                  >
                    {loadedFile.sheetNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>

                {loadedFile.mode === 'fs_api' && (
                  <button
                    type="button"
                    onClick={handlePickBackupFolder}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.08] whitespace-nowrap"
                  >
                    {loadedFile.directoryHandle
                      ? 'مجلد النسخة الاحتياطية محدد ✓'
                      : 'تحديد مجلد النسخة الاحتياطية (اختياري)'}
                  </button>
                )}
              </div>
            </div>

            {/* Summary KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-4 border-t border-black/[0.06]">
              <div>
                <div className="text-xs text-[#6E6E73]">الأنظمة المكتشفة</div>
                <div className="text-xl font-bold text-[#1D1D1F] tabular-nums mt-0.5">
                  {preview.systemsCount}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#6E6E73]">العناصر الصالحة</div>
                <div className="text-xl font-bold text-[#0055D4] tabular-nums mt-0.5">
                  {preview.componentsCount}
                </div>
                <div className="text-[11px] text-[#6E6E73] tabular-nums">
                  +{preview.addedCount} جديد · {preview.updatedCount} تحديث
                </div>
              </div>
              <div>
                <div className="text-xs text-[#6E6E73]">ارتباطات مكتشفة</div>
                <div className="text-xl font-bold text-[#15803D] tabular-nums mt-0.5">
                  {preview.discoveredDependencies.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#6E6E73]">صفوف غير مربوطة / تنبيهات</div>
                <div
                  className={`text-xl font-bold tabular-nums mt-0.5 ${
                    preview.unmappedRows.length > 0 ? 'text-[#B45309]' : 'text-[#15803D]'
                  }`}
                >
                  {preview.unmappedRows.length}
                </div>
              </div>
            </div>
          </div>

          {/* Column Mapping Quick Review */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#0055D4]" />
                <h2 className="text-sm font-bold text-[#1D1D1F]">
                  مراجعة ربط الأعمدة (تم التعرّف تلقائياً)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setMapping(autoDetectMapping(preview.headers, project.setup))}
                className="min-h-[40px] px-3 rounded-xl text-xs font-semibold text-[#0055D4] hover:bg-[#0055D4]/[0.07]"
              >
                إعادة التعرّف التلقائي
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {CORE_MAPPING_FIELDS.map((field) => (
                <div key={field.key} className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#6E6E73]">
                    {field.label}
                  </label>
                  <select
                    value={mapping[field.key]}
                    onChange={(e) =>
                      setMapping((prev) => ({ ...prev, [field.key]: e.target.value }))
                    }
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-xs font-medium text-[#1D1D1F]"
                  >
                    <option value="">— غير مربوط —</option>
                    {preview.headers.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* Automatic Type Inference Review (when Type column is missing or blank) */}
          {preview.inferredTypeCount > 0 && (
            <div className="bg-white rounded-2xl border border-black/[0.08] p-5 sm:p-6 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#0066CC]" />
                  <h2 className="text-sm font-bold text-[#1D1D1F]">
                    استنتاج النوع تلقائياً من الاسم والكود ({preview.inferredTypeCount} صف)
                  </h2>
                </div>
                <span className="text-[11px] text-[#6E6E73]">
                  يمكنك تعديل نوع أي بند قبل الاعتماد
                </span>
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-black/[0.06]">
                {preview.inferredRows.map((item) => (
                  <div
                    key={item.code}
                    className="py-2 flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <span className="font-mono font-semibold text-[#1D1D1F]">{item.code}</span>
                      <span className="text-[#6E6E73] mr-2 truncate">{item.name}</span>
                    </div>
                    <select
                      value={typeOverrides[item.code.toUpperCase()] ?? item.typeId}
                      onChange={(e) =>
                        setTypeOverrides((prev) => ({
                          ...prev,
                          [item.code.toUpperCase()]: e.target.value,
                        }))
                      }
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#F5F5F7] border border-black/[0.08] text-xs font-semibold text-[#1D1D1F] shrink-0"
                    >
                      {project.setup.types.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Discovered Dependencies & Unmapped Rows Diagnostics */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Discovered Dependencies */}
            <div className="bg-white rounded-2xl border border-black/[0.08] p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1D1D1F]">
                <Link2 className="w-4 h-4 text-[#0055D4]" />
                <span>الارتباطات المكتشفة من عمود Depends On</span>
              </div>
              {preview.discoveredDependencies.length === 0 ? (
                <p className="text-xs text-[#6E6E73]">
                  لم يتم اكتشاف ارتباطات في عمود Depends On لهذا الشيت. يمكنك إضافتها يدوياً من إعداد المشروع.
                </p>
              ) : (
                <div className="divide-y divide-black/[0.06]">
                  {preview.discoveredDependencies.map((dep, i) => (
                    <div key={i} className="py-2.5 flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#1D1D1F] font-mono">
                        {dep.fromCode} <span className="font-sans font-normal text-[#6E6E73]">يعتمد على</span>{' '}
                        <span className="text-[#0055D4]">{dep.toCode}</span>
                      </span>
                      <span className="text-[#6E6E73]">
                        {dep.scope === 'system' ? 'بين الأنظمة' : 'بين العناصر'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Unmapped / Skipped Rows */}
            <div className="bg-white rounded-2xl border border-black/[0.08] p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1D1D1F]">
                <AlertTriangle className="w-4 h-4 text-[#B45309]" />
                <span>الصفوف غير المربوطة وسببها ({preview.unmappedRows.length})</span>
              </div>
              {preview.unmappedRows.length === 0 ? (
                <div className="flex items-center gap-2 text-xs text-[#15803D] font-medium">
                  <Check className="w-4 h-4" />
                  <span>جميع الصفوف سليمة ومربوطة بالكامل بدون ملاحظات.</span>
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto divide-y divide-black/[0.06]">
                  {preview.unmappedRows.map((issue, idx) => (
                    <div key={idx} className="py-2.5 text-xs space-y-0.5">
                      <div className="font-semibold text-[#1D1D1F] tabular-nums">
                        صف #{issue.rowIndex} · <span className="font-mono">{issue.code}</span> ·{' '}
                        {issue.rawName}
                      </div>
                      <div className="text-[#B45309]">{issue.reason}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Sticky Confirm Bar */}
          <div className="bg-white rounded-2xl border border-black/[0.08] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-[#6E6E73]">
              إعادة الاستيراد تدمج العناصر بالـ <span className="font-mono font-semibold text-[#1D1D1F]">Tag/Code</span> تلقائياً ولا تكرر الصفوف ولا تحذف بيانات الإكسل الأصلية.
            </div>
            <button
              type="button"
              disabled={importing || preview.componentsCount === 0}
              onClick={handleConfirm}
              className="min-h-[46px] px-6 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD] disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              {importing
                ? 'جاري الدمج...'
                : `اعتماد ودمج ${preview.componentsCount} عنصر في ${preview.systemsCount} أنظمة`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
