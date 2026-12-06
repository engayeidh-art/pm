import React, { useState } from 'react';
import {
  ArrowLeft,
  Copy,
  FileSpreadsheet,
  FolderPlus,
  Layers,
  Plus,
  Trash2,
} from 'lucide-react';
import { Project, ProjectTemplate } from '../types';
import { evaluateProject } from '../engine/dependencies';
import { ProgressRing } from './Icons';

interface ProjectsViewProps {
  projects: Project[];
  activeProjectId: string | null;
  templates: ProjectTemplate[];
  onSelectProject: (projectId: string) => void;
  onCreateProject: (opts: {
    name: string;
    code: string;
    description: string;
    templateId?: string;
    loadDemo?: boolean;
  }) => void;
  onDeleteProject: (projectId: string) => void;
  onDeleteTemplate: (templateId: string) => void;
  onDownloadSampleExcel: () => void;
}

export function ProjectsView({
  projects,
  activeProjectId,
  templates,
  onSelectProject,
  onCreateProject,
  onDeleteProject,
  onDeleteTemplate,
  onDownloadSampleExcel,
}: ProjectsViewProps) {
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onCreateProject({
      name: name.trim(),
      code: code.trim().toUpperCase() || `PRJ-${Math.floor(100 + Math.random() * 900)}`,
      description: description.trim(),
      templateId: selectedTemplateId || undefined,
    });
    setName('');
    setCode('');
    setDescription('');
    setSelectedTemplateId('');
    setShowCreateModal(false);
  };

  return (
    <div className="space-y-8">
      {/* Header & Next-Action Prompt */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1D1D1F]">
            المشاريع
          </h1>
          <p className="text-sm text-[#6E6E73] mt-1.5 max-w-xl leading-relaxed">
            {projects.length === 0
              ? 'ابدأ بإنشاء مشروعك الأول أو افتح المشروع النموذجي لتجربة شجرة الأنظمة والارتباطات.'
              : 'اختر مشروعاً للمتابعة الفورية، أو أنشئ مشروعاً جديداً من الصفر أو من أحد قوالبك المحفوظة.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() =>
              onCreateProject({
                name: 'برج المدار التجاري — أعمال الكهرباء',
                code: 'MDR-EL-2026',
                description: '',
                loadDemo: true,
              })
            }
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-white border border-black/[0.08] text-sm font-medium text-[#1D1D1F] hover:bg-black/[0.03] transition-colors whitespace-nowrap"
          >
            <Layers className="w-4 h-4 text-[#0055D4]" />
            <span>تحميل مشروع تجريبي</span>
          </button>
          <button
            type="button"
            onClick={onDownloadSampleExcel}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-white border border-black/[0.08] text-sm font-medium text-[#1D1D1F] hover:bg-black/[0.03] transition-colors whitespace-nowrap"
          >
            <FileSpreadsheet className="w-4 h-4 text-[#15803D]" />
            <span>تحميل إكسل مثال</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD] active:scale-[0.98] transition-all whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>مشروع جديد</span>
          </button>
        </div>
      </section>

      {/* Projects Grid */}
      {projects.length === 0 ? (
        <div className="bg-white rounded-2xl border border-black/[0.07] p-8 sm:p-12 text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-[#0055D4]/[0.08] text-[#0055D4] flex items-center justify-center mx-auto">
            <FolderPlus className="w-6 h-6" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-lg font-semibold text-[#1D1D1F]">لا توجد مشاريع بعد</h2>
            <p className="text-sm text-[#6E6E73]">
              أنشئ مشروعاً فارغاً واضبط أنواعه واختباراته، أو حمّل المشروع النموذجي لاستكشاف شجرة LCP و EVC والارتباطات.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="min-h-[44px] px-5 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD] transition-colors"
            >
              إنشاء مشروع جديد
            </button>
            <button
              type="button"
              onClick={() =>
                onCreateProject({
                  name: 'برج المدار التجاري — أعمال الكهرباء',
                  code: 'MDR-EL-2026',
                  description: '',
                  loadDemo: true,
                })
              }
              className="min-h-[44px] px-5 rounded-xl bg-white border border-black/[0.1] text-sm font-medium text-[#1D1D1F] hover:bg-black/[0.03] transition-colors"
            >
              تحميل مشروع تجريبي
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((proj) => {
            const ev = evaluateProject(proj);
            const isActive = proj.id === activeProjectId;
            return (
              <div
                key={proj.id}
                className={`bg-white rounded-2xl border transition-all p-5 sm:p-6 flex flex-col justify-between gap-5 ${
                  isActive
                    ? 'border-[#0055D4]/40 shadow-[0_2px_12px_rgba(0,85,212,0.07)]'
                    : 'border-black/[0.07] hover:border-black/[0.15]'
                }`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs text-[#6E6E73] font-mono tabular-nums">
                      <span>{proj.code}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">
                        {proj.fileSync?.fileName ? proj.fileSync.fileName : 'بدون ملف إكسل مربوط'}
                      </span>
                    </div>
                    <h2 className="text-lg font-bold text-[#1D1D1F] mt-1 leading-snug">
                      {proj.name}
                    </h2>
                    {proj.description && (
                      <p className="text-xs text-[#6E6E73] mt-1.5 line-clamp-2 leading-relaxed">
                        {proj.description}
                      </p>
                    )}
                  </div>
                  <ProgressRing
                    percent={ev.totals.overallPercent}
                    size={52}
                    strokeWidth={4}
                    blocked={ev.totals.blockedSystemsCount > 0}
                  />
                </div>

                {/* Unboxed clean metrics row */}
                <div className="grid grid-cols-3 gap-3 pt-4 border-t border-black/[0.06] text-xs">
                  <div>
                    <div className="text-[#6E6E73]">الأنظمة والعناصر</div>
                    <div className="font-semibold text-[#1D1D1F] tabular-nums mt-0.5">
                      {ev.totals.systemsCount} أنظمة · {ev.totals.componentsCount} عنصر
                    </div>
                  </div>
                  <div>
                    <div className="text-[#6E6E73]">جاهز للتنفيذ</div>
                    <div className="font-semibold text-[#0055D4] tabular-nums mt-0.5">
                      {ev.totals.readyToInviteCount} اختبار
                    </div>
                  </div>
                  <div>
                    <div className="text-[#6E6E73]">تحتاج انتباه</div>
                    <div
                      className={`font-semibold tabular-nums mt-0.5 ${
                        ev.totals.attentionCount > 0 ? 'text-[#C81E1E]' : 'text-[#15803D]'
                      }`}
                    >
                      {ev.totals.attentionCount > 0
                        ? `${ev.totals.attentionCount} ملاحظة`
                        : 'لا توجد مشاكل'}
                    </div>
                  </div>
                </div>

                {/* Action Row */}
                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onSelectProject(proj.id)}
                    className={`flex-1 inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl text-sm font-semibold transition-colors ${
                      isActive
                        ? 'bg-[#0055D4] text-white hover:bg-[#0044AD]'
                        : 'bg-[#F5F5F7] text-[#1D1D1F] hover:bg-black/[0.08]'
                    }`}
                  >
                    <span>{isActive ? 'متابعة العمل على المشروع' : 'فتح المشروع'}</span>
                    <ArrowLeft className="w-4 h-4" />
                  </button>

                  {confirmDeleteId === proj.id ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteProject(proj.id);
                          setConfirmDeleteId(null);
                        }}
                        className="min-h-[44px] px-3 rounded-xl bg-[#C81E1E] text-white text-xs font-semibold"
                      >
                        تأكيد الحذف
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="min-h-[44px] px-3 rounded-xl bg-black/[0.05] text-xs font-medium text-[#1D1D1F]"
                      >
                        إلغاء
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(proj.id)}
                      aria-label={`حذف مشروع ${proj.name}`}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#86868B] hover:text-[#C81E1E] hover:bg-[#C81E1E]/[0.06] transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Saved Project Templates Section */}
      <section className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-[#1D1D1F]">قوالب المشاريع المحفوظة</h2>
            <p className="text-xs text-[#6E6E73] mt-0.5">
              احفظ إعدادات أي مشروع (الأنواع، الاختبارات، ربط الإكسل) من شاشة «إعداد المشروع» لإعادة استخدامها فوراً.
            </p>
          </div>
        </div>

        {templates.length === 0 ? (
          <div className="bg-white/70 rounded-2xl border border-dashed border-black/[0.12] p-5 text-xs text-[#6E6E73] flex items-center gap-3">
            <Layers className="w-4 h-4 shrink-0 text-[#86868B]" />
            <span>
              لا توجد قوالب محفوظة بعد. يمكنك حفظ إعداد أي مشروع كقالب من قسم «قالب مشروع» داخل إعدادات المشروع.
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="bg-white rounded-2xl border border-black/[0.07] p-4 flex flex-col justify-between gap-3"
              >
                <div>
                  <div className="text-sm font-semibold text-[#1D1D1F]">{tpl.name}</div>
                  {tpl.description && (
                    <p className="text-xs text-[#6E6E73] mt-1">{tpl.description}</p>
                  )}
                  <div className="text-[11px] text-[#86868B] mt-2 tabular-nums">
                    {tpl.setup.types.length} أنواع عناصر ·{' '}
                    {Object.values(tpl.setup.testTemplates).reduce((acc, l) => acc + l.length, 0)}{' '}
                    اختبار · آخر تحديث {(tpl.updatedAt || tpl.createdAt || '').slice(0, 10)}
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-black/[0.05]">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedTemplateId(tpl.id);
                      setShowCreateModal(true);
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[44px] px-3 rounded-xl text-xs font-semibold text-[#0055D4] hover:bg-[#0055D4]/[0.07] transition-colors"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>استخدام القالب</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteTemplate(tpl.id)}
                    aria-label={`حذف قالب ${tpl.name}`}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#86868B] hover:text-[#C81E1E] hover:bg-[#C81E1E]/[0.06] transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Create New Project Modal / Sheet */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-black/[0.08] p-6 space-y-5 max-h-[92dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-[#1D1D1F]">إنشاء مشروع جديد</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="min-h-[44px] px-3 rounded-xl text-sm text-[#6E6E73] hover:bg-black/[0.04]"
              >
                إغلاق
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1D1D1F]">
                  اسم المشروع <span className="text-[#C81E1E]">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="مثال: مستشفى الواحة — المرحلة الثانية"
                  className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm text-[#1D1D1F] focus:bg-white focus:border-[#0055D4]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">
                    كود المشروع
                  </label>
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="PRJ-EL-2026"
                    dir="ltr"
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono text-left text-[#1D1D1F] focus:bg-white focus:border-[#0055D4]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="block text-xs font-semibold text-[#1D1D1F]">
                    نقطة البداية
                  </label>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => setSelectedTemplateId(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm text-[#1D1D1F] focus:bg-white focus:border-[#0055D4]"
                  >
                    <option value="">إعداد افتراضي قياسي (فارغ)</option>
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        قالب: {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-[#1D1D1F]">
                  وصف مختصر (اختياري)
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="نطاق الأعمال الكهربائية أو المباني المشمولة..."
                  className="w-full p-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm text-[#1D1D1F] focus:bg-white focus:border-[#0055D4]"
                />
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    onCreateProject({
                      name: name.trim() || 'مشروع نموذجي — أنظمة الكهرباء',
                      code: code.trim().toUpperCase() || 'DEMO-EL',
                      description: description.trim(),
                      loadDemo: true,
                    });
                    setShowCreateModal(false);
                  }}
                  className="min-h-[44px] px-4 rounded-xl border border-black/[0.1] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.03]"
                >
                  إنشاء مع بيانات نموذجية (LCP + EVC)
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] px-6 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD]"
                >
                  إنشاء والبدء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
