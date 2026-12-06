import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookmarkPlus,
  Check,
  Link2,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ComponentIconKey,
  ComponentTypeDef,
  DependencyKind,
  DependencyRule,
  DependencyTarget,
  ExcelColumnMapping,
  Project,
  ProjectTemplate,
  TestTemplate,
} from '../types';
import { APPLE_STAGE_PALETTE, generateId, getDefaultStageColor } from '../defaults';
import { describeTarget, wouldCreateCycle } from '../engine/dependencies';
import { autoDetectMapping } from '../engine/excel';
import { ComponentTypeIcon, ICON_OPTIONS } from './Icons';

type SetupSection = 'types' | 'tests' | 'quantities' | 'dependencies' | 'mapping' | 'templates';

interface ProjectSetupViewProps {
  project: Project;
  templates: ProjectTemplate[];
  onUpdateProject: (updater: (prev: Project) => Project) => void;
  onSaveAsTemplate: (name: string, description: string) => void;
  onApplyTemplate: (template: ProjectTemplate) => void;
  onGoToImport: () => void;
}

const SECTION_TABS: { key: SetupSection; label: string }[] = [
  { key: 'types', label: '1. أنواع العناصر' },
  { key: 'tests', label: '2. قوالب الاختبارات' },
  { key: 'quantities', label: '3. الكميات' },
  { key: 'dependencies', label: '4. الارتباطات' },
  { key: 'mapping', label: '5. أعمدة الإكسل' },
  { key: 'templates', label: '6. قالب مشروع' },
];

const MAPPING_FIELDS: {
  key: Exclude<keyof ExcelColumnMapping, 'testColumns'>;
  label: string;
  hint: string;
}[] = [
  { key: 'system', label: 'النظام (System)', hint: 'اسم عمود النظام' },
  { key: 'type', label: 'نوع العنصر (Type)', hint: 'اسم عمود النوع' },
  { key: 'code', label: 'الكود الفريد (Tag/Code)', hint: 'اسم عمود الكود' },
  { key: 'name', label: 'الاسم / الوصف (Name)', hint: 'اسم عمود الاسم' },
  { key: 'parent', label: 'الأب / مصدر التغذية (Fed From)', hint: 'اسم عمود مصدر التغذية' },
  { key: 'loop', label: 'اللوب / الدائرة (Loop)', hint: 'اسم عمود الدائرة' },
  { key: 'location', label: 'الموقع (Location)', hint: 'اسم عمود الموقع' },
  { key: 'qty', label: 'الكمية المخططة (Qty)', hint: 'اسم عمود الكمية' },
  { key: 'installedQty', label: 'الكمية المنفذة (Installed)', hint: 'اسم عمود المنفذ' },
  { key: 'testedQty', label: 'الكمية المختبرة (Tested)', hint: 'اسم عمود المختبر' },
  { key: 'unit', label: 'الوحدة (Unit)', hint: 'اسم عمود الوحدة' },
  { key: 'status', label: 'الحالة العامة (Status)', hint: 'اسم عمود الحالة' },
  { key: 'wir', label: 'رقم الدعوة (WIR)', hint: 'اسم عمود WIR' },
  { key: 'reviewCode', label: 'كود المراجعة (Review Code)', hint: 'اسم عمود كود المراجعة' },
  { key: 'testDate', label: 'تاريخ الاختبار (Test Date)', hint: 'اسم عمود التاريخ' },
  { key: 'plannedStart', label: 'البداية المخططة (Planned Start)', hint: 'اسم عمود البداية المخططة' },
  { key: 'plannedFinish', label: 'النهاية المخططة (Planned Finish)', hint: 'اسم عمود النهاية المخططة' },
  { key: 'dependsOn', label: 'الارتباط (Depends On)', hint: 'اسم عمود الارتباط' },
  { key: 'reading', label: 'قراءة الفحص (Reading)', hint: 'اسم عمود القراءة' },
  { key: 'note', label: 'الملاحظات (Note)', hint: 'اسم عمود الملاحظات' },
];

export function ProjectSetupView({
  project,
  templates,
  onUpdateProject,
  onSaveAsTemplate,
  onApplyTemplate,
  onGoToImport,
}: ProjectSetupViewProps) {
  const [section, setSection] = useState<SetupSection>('types');

  // Section 1 state: add component type
  const [newTypeName, setNewTypeName] = useState('');
  const [newTypeIcon, setNewTypeIcon] = useState<ComponentIconKey>('device');
  const [newTypeHasParent, setNewTypeHasParent] = useState(true);
  const [newTypeIsBulk, setNewTypeIsBulk] = useState(false);

  // Section 2 state: test templates
  const [selectedTypeId, setSelectedTypeId] = useState<string>(
    project.setup.types[0]?.id ?? 'panel'
  );
  const [newTestName, setNewTestName] = useState('');
  const [newTestCode, setNewTestCode] = useState('');
  const [newTestColor, setNewTestColor] = useState<string>(APPLE_STAGE_PALETTE[0].hex);
  const [newTestRequired, setNewTestRequired] = useState(true);
  const [newTestRequiresPrev, setNewTestRequiresPrev] = useState(true);

  // Section 3 state: bulk units
  const [newUnit, setNewUnit] = useState('');

  // Section 4 state: dependency builder
  const [depMode, setDepMode] = useState<'cross_system' | 'parent_children' | 'test_to_test'>('cross_system');
  const [fromSystemId, setFromSystemId] = useState(project.systems[1]?.id ?? project.systems[0]?.id ?? '');
  const [toSystemId, setToSystemId] = useState(project.systems[0]?.id ?? '');
  const [fromCompId, setFromCompId] = useState('');
  const [fromTestId, setFromTestId] = useState('');
  const [toCompId, setToCompId] = useState('');
  const [toTestId, setToTestId] = useState('');
  const [childTypeId, setChildTypeId] = useState('cable');
  const [depKind, setDepKind] = useState<DependencyKind>('blocking');
  const [depNote, setDepNote] = useState('');
  const [cycleError, setCycleError] = useState<string | null>(null);

  // Section 6 state: template saving
  const [tplName, setTplName] = useState('');
  const [tplDesc, setTplDesc] = useState('');
  const [tplSavedToast, setTplSavedToast] = useState(false);

  const allComponents = project.systems.flatMap((s) =>
    s.components.map((c) => ({ ...c, systemCode: s.code, systemName: s.name }))
  );

  // --- Handlers ---

  const handleAddType = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTypeName.trim()) return;
    const id = generateId('type');
    const created: ComponentTypeDef = {
      id,
      name: newTypeName.trim(),
      icon: newTypeIcon,
      hasParent: newTypeHasParent,
      isBulk: newTypeIsBulk,
      defaultUnit: newTypeIsBulk ? project.setup.bulkConfig.defaultUnit : undefined,
      aliases: [newTypeName.trim()],
    };
    onUpdateProject((prev) => ({
      ...prev,
      setup: {
        ...prev.setup,
        types: [...prev.setup.types, created],
        testTemplates: { ...prev.setup.testTemplates, [id]: [] },
      },
    }));
    setNewTypeName('');
  };

  const handleToggleTypeProp = (typeId: string, prop: 'hasParent' | 'isBulk') => {
    onUpdateProject((prev) => ({
      ...prev,
      setup: {
        ...prev.setup,
        types: prev.setup.types.map((t) =>
          t.id === typeId ? { ...t, [prop]: !t[prop] } : t
        ),
      },
    }));
  };

  const handleDeleteType = (typeId: string) => {
    if (project.setup.types.length <= 1) return;
    onUpdateProject((prev) => {
      const nextTpls = { ...prev.setup.testTemplates };
      delete nextTpls[typeId];
      return {
        ...prev,
        setup: {
          ...prev.setup,
          types: prev.setup.types.filter((t) => t.id !== typeId),
          testTemplates: nextTpls,
        },
      };
    });
  };

  const handleAddTestTemplate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTestName.trim()) return;
    const currentList = project.setup.testTemplates[selectedTypeId] ?? [];
    const created: TestTemplate = {
      id: generateId('tpl'),
      name: newTestName.trim(),
      code: newTestCode.trim() || newTestName.trim().slice(0, 12),
      order: currentList.length + 1,
      required: newTestRequired,
      requiresPrevious: currentList.length === 0 ? false : newTestRequiresPrev,
      color: newTestColor || getDefaultStageColor(currentList.length),
      defaultDurationDays: 2,
    };
    onUpdateProject((prev) => ({
      ...prev,
      setup: {
        ...prev.setup,
        testTemplates: {
          ...prev.setup.testTemplates,
          [selectedTypeId]: [...(prev.setup.testTemplates[selectedTypeId] ?? []), created],
        },
      },
    }));
    setNewTestName('');
    setNewTestCode('');
    setNewTestColor(getDefaultStageColor(currentList.length + 1));
  };

  const handleChangeTestColor = (typeId: string, tplId: string, hexColor: string) => {
    onUpdateProject((prev) => ({
      ...prev,
      setup: {
        ...prev.setup,
        testTemplates: {
          ...prev.setup.testTemplates,
          [typeId]: (prev.setup.testTemplates[typeId] ?? []).map((t) =>
            t.id === tplId ? { ...t, color: hexColor } : t
          ),
        },
      },
      systems: prev.systems.map((sys) => ({
        ...sys,
        components: sys.components.map((comp) =>
          comp.typeId !== typeId
            ? comp
            : {
                ...comp,
                tests: comp.tests.map((tst) =>
                  tst.templateId === tplId ? { ...tst, color: hexColor } : tst
                ),
              }
        ),
      })),
    }));
  };

  const handleMoveTestTemplate = (typeId: string, index: number, dir: -1 | 1) => {
    onUpdateProject((prev) => {
      const list = [...(prev.setup.testTemplates[typeId] ?? [])].sort((a, b) => a.order - b.order);
      const targetIdx = index + dir;
      if (targetIdx < 0 || targetIdx >= list.length) return prev;
      [list[index], list[targetIdx]] = [list[targetIdx], list[index]];
      const reordered = list.map((item, idx) => ({ ...item, order: idx + 1 }));
      return {
        ...prev,
        setup: {
          ...prev.setup,
          testTemplates: { ...prev.setup.testTemplates, [typeId]: reordered },
        },
      };
    });
  };

  const handleToggleTestTemplate = (
    typeId: string,
    tplId: string,
    prop: 'required' | 'requiresPrevious'
  ) => {
    onUpdateProject((prev) => ({
      ...prev,
      setup: {
        ...prev.setup,
        testTemplates: {
          ...prev.setup.testTemplates,
          [typeId]: (prev.setup.testTemplates[typeId] ?? []).map((t) =>
            t.id === tplId ? { ...t, [prop]: !t[prop] } : t
          ),
        },
      },
    }));
  };

  const handleDeleteTestTemplate = (typeId: string, tplId: string) => {
    onUpdateProject((prev) => {
      const filtered = (prev.setup.testTemplates[typeId] ?? [])
        .filter((t) => t.id !== tplId)
        .map((item, idx) => ({ ...item, order: idx + 1 }));
      return {
        ...prev,
        setup: {
          ...prev.setup,
          testTemplates: { ...prev.setup.testTemplates, [typeId]: filtered },
        },
      };
    });
  };

  const handleAddDependency = (e: React.FormEvent) => {
    e.preventDefault();
    setCycleError(null);

    let from: DependencyTarget | null = null;
    let to: DependencyTarget | null = null;

    if (depMode === 'cross_system') {
      if (!fromSystemId || !toSystemId) return;
      const fs = project.systems.find((s) => s.id === fromSystemId);
      const ts = project.systems.find((s) => s.id === toSystemId);
      from = { kind: 'system', systemId: fromSystemId, label: fs ? `${fs.code} — ${fs.name}` : undefined };
      to = { kind: 'system', systemId: toSystemId, label: ts ? `${ts.code} — ${ts.name}` : undefined };
    } else if (depMode === 'parent_children') {
      const parentComp = allComponents.find((c) => c.id === fromCompId);
      if (!parentComp) return;
      const chosenTest = parentComp.tests.find((t) => t.id === fromTestId);
      from = chosenTest
        ? {
            kind: 'test',
            systemId: parentComp.systemId,
            componentId: parentComp.id,
            testId: chosenTest.id,
            testTemplateId: chosenTest.templateId,
            label: `${parentComp.code} — ${chosenTest.name}`,
          }
        : {
            kind: 'component',
            systemId: parentComp.systemId,
            componentId: parentComp.id,
            label: `${parentComp.code} — ${parentComp.name}`,
          };
      const childTypeLabel =
        project.setup.types.find((t) => t.id === childTypeId)?.name ?? 'العناصر التابعة';
      to = {
        kind: 'children_of_parent',
        systemId: parentComp.systemId,
        componentId: parentComp.id,
        childTypeId,
        label: `جميع (${childTypeLabel}) التابعة لـ ${parentComp.code} (ناجح)`,
      };
    } else {
      const fComp = allComponents.find((c) => c.id === fromCompId);
      const tComp = allComponents.find((c) => c.id === toCompId);
      if (!fComp || !tComp) return;
      const fTest = fComp.tests.find((t) => t.id === fromTestId);
      const tTest = tComp.tests.find((t) => t.id === toTestId);

      from = fTest
        ? {
            kind: 'test',
            systemId: fComp.systemId,
            componentId: fComp.id,
            testId: fTest.id,
            testTemplateId: fTest.templateId,
            label: `${fComp.code} — ${fTest.name}`,
          }
        : {
            kind: 'component',
            systemId: fComp.systemId,
            componentId: fComp.id,
            label: `${fComp.code} — ${fComp.name}`,
          };

      to = tTest
        ? {
            kind: 'test',
            systemId: tComp.systemId,
            componentId: tComp.id,
            testId: tTest.id,
            testTemplateId: tTest.templateId,
            label: `${tComp.code} — ${tTest.name}`,
          }
        : {
            kind: 'component',
            systemId: tComp.systemId,
            componentId: tComp.id,
            label: `${tComp.code} — ${tComp.name}`,
          };
    }

    if (!from || !to) return;

    const candidate: DependencyRule = {
      id: generateId('dep'),
      from,
      to,
      kind: depKind,
      note: depNote.trim() || undefined,
      source: 'manual',
    };

    const cycleCheck = wouldCreateCycle(project, candidate);
    if (cycleCheck.hasCycle) {
      setCycleError(cycleCheck.message || 'تم رفض الارتباط لأنه يسبب حلقة دائرية.');
      return;
    }

    onUpdateProject((prev) => ({
      ...prev,
      dependencies: [...prev.dependencies, candidate],
    }));
    setDepNote('');
  };

  const handleDeleteDependency = (depId: string) => {
    onUpdateProject((prev) => ({
      ...prev,
      dependencies: prev.dependencies.filter((d) => d.id !== depId),
    }));
  };

  const handleUpdateMappingField = (
    field: Exclude<keyof ExcelColumnMapping, 'testColumns'>,
    value: string
  ) => {
    onUpdateProject((prev) => ({
      ...prev,
      setup: {
        ...prev.setup,
        mapping: {
          ...prev.setup.mapping,
          [field]: value,
        },
      },
    }));
  };

  const handleUpdateTestColMapping = (tplId: string, value: string) => {
    onUpdateProject((prev) => ({
      ...prev,
      setup: {
        ...prev.setup,
        mapping: {
          ...prev.setup.mapping,
          testColumns: {
            ...prev.setup.mapping.testColumns,
            [tplId]: value,
          },
        },
      },
    }));
  };

  const handleAutoDetectMapping = () => {
    const headers = project.fileSync?.headers ?? [];
    if (headers.length === 0) return;
    const detected = autoDetectMapping(headers, project.setup);
    onUpdateProject((prev) => ({
      ...prev,
      setup: {
        ...prev.setup,
        mapping: detected,
      },
    }));
  };

  const selectedFromComp = allComponents.find((c) => c.id === fromCompId);
  const selectedToComp = allComponents.find((c) => c.id === toCompId);
  const availableHeaders = project.fileSync?.headers ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <section className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#1D1D1F]">
            إعداد المشروع
          </h1>
          <p className="text-sm text-[#6E6E73] mt-1">
            قلب «مدار المشاريع»: خصّص الأنواع والاختبارات والارتباطات وربط الإكسل ليتناسب مع مواصفات مشروعك.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoToImport}
          className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-white border border-black/[0.09] text-sm font-semibold text-[#1D1D1F] hover:bg-black/[0.03] whitespace-nowrap shrink-0"
        >
          <span>التالي: استيراد أو ربط الإكسل</span>
          <ArrowLeft className="w-4 h-4" />
        </button>
      </section>

      {/* Segmented Section Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1">
        {SECTION_TABS.map((tab) => {
          const active = section === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setSection(tab.key)}
              className={`min-h-[44px] px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-[#1D1D1F] text-white'
                  : 'bg-white border border-black/[0.07] text-[#6E6E73] hover:text-[#1D1D1F]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* SECTION 1: Component Types */}
      {section === 'types' && (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl border border-black/[0.07] divide-y divide-black/[0.06]">
            {project.setup.types.map((typeDef) => (
              <div
                key={typeDef.id}
                className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3.5">
                  <div className="w-10 h-10 rounded-xl bg-[#F5F5F7] text-[#1D1D1F] flex items-center justify-center shrink-0">
                    <ComponentTypeIcon icon={typeDef.icon} className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[#1D1D1F]">{typeDef.name}</div>
                    <div className="text-xs text-[#6E6E73] mt-0.5 tabular-nums">
                      {(project.setup.testTemplates[typeDef.id] ?? []).length} اختبارات معرّفة ·{' '}
                      {typeDef.hasParent ? 'يتبع عنصر أب (مثل اللوحة)' : 'مستقل (مستوى أعلى)'}
                      {typeDef.isBulk ? ' · يُقاس بالكمية (Bulk)' : ''}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleTypeProp(typeDef.id, 'hasParent')}
                    className={`min-h-[44px] px-3.5 rounded-xl text-xs font-medium border transition-colors ${
                      typeDef.hasParent
                        ? 'bg-[#0055D4]/[0.08] border-[#0055D4]/25 text-[#0055D4]'
                        : 'bg-[#F5F5F7] border-transparent text-[#6E6E73]'
                    }`}
                  >
                    {typeDef.hasParent ? 'له أب ✓' : 'بدون أب'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleTypeProp(typeDef.id, 'isBulk')}
                    className={`min-h-[44px] px-3.5 rounded-xl text-xs font-medium border transition-colors ${
                      typeDef.isBulk
                        ? 'bg-[#15803D]/[0.08] border-[#15803D]/25 text-[#15803D]'
                        : 'bg-[#F5F5F7] border-transparent text-[#6E6E73]'
                    }`}
                  >
                    {typeDef.isBulk ? 'نوع كمية (Bulk) ✓' : 'عنصر فردي'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteType(typeDef.id)}
                    disabled={project.setup.types.length <= 1}
                    aria-label={`حذف نوع ${typeDef.name}`}
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#86868B] hover:text-[#C81E1E] hover:bg-[#C81E1E]/[0.06] disabled:opacity-30"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddType}
            className="bg-white rounded-2xl border border-black/[0.07] p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-[#1D1D1F]">إضافة نوع عنصر جديد</h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                value={newTypeName}
                onChange={(e) => setNewTypeName(e.target.value)}
                placeholder="اسم النوع"
                className="sm:col-span-2 min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
              />
              <select
                value={newTypeIcon}
                onChange={(e) => setNewTypeIcon(e.target.value as ComponentIconKey)}
                className="min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
              >
                {ICON_OPTIONS.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    أيقونة: {opt.label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD] inline-flex items-center justify-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>إضافة النوع</span>
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-5 text-xs text-[#1D1D1F]">
              <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newTypeHasParent}
                  onChange={(e) => setNewTypeHasParent(e.target.checked)}
                  className="w-4 h-4 accent-[#0055D4]"
                />
                <span>يتبع عنصر أب (مثل كيبل يتبع لوحة)</span>
              </label>
              <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newTypeIsBulk}
                  onChange={(e) => setNewTypeIsBulk(e.target.checked)}
                  className="w-4 h-4 accent-[#0055D4]"
                />
                <span>عنصر كمية (Bulk: مخطط / منفذ / مختبر)</span>
              </label>
            </div>
          </form>
        </div>
      )}

      {/* SECTION 2: Test Templates per Component Type */}
      {section === 'tests' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {project.setup.types.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSelectedTypeId(t.id)}
                className={`inline-flex items-center gap-2 min-h-[44px] px-4 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  selectedTypeId === t.id
                    ? 'bg-[#0055D4] text-white'
                    : 'bg-white border border-black/[0.08] text-[#1D1D1F] hover:bg-black/[0.03]'
                }`}
              >
                <ComponentTypeIcon icon={t.icon} className="w-4 h-4" />
                <span>{t.name}</span>
              </button>
            ))}
          </div>

          <div className="bg-white rounded-2xl border border-black/[0.07] divide-y divide-black/[0.06]">
            {((project.setup.testTemplates[selectedTypeId] ?? []).sort((a, b) => a.order - b.order)).length === 0 ? (
              <div className="p-6 text-sm text-[#6E6E73] text-center">
                لا توجد اختبارات معرّفة لهذا النوع بعد. أضف أول اختبار من النموذج أدناه.
              </div>
            ) : (
              [...(project.setup.testTemplates[selectedTypeId] ?? [])]
                .sort((a, b) => a.order - b.order)
                .map((tpl, idx, arr) => (
                  <div
                    key={tpl.id}
                    className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3.5">
                      <span
                        className="w-7 h-7 rounded-lg text-xs font-bold tabular-nums text-white inline-flex items-center justify-center shrink-0"
                        style={{ backgroundColor: tpl.color || getDefaultStageColor(idx) }}
                      >
                        {idx + 1}
                      </span>
                      <div>
                        <div className="text-sm font-semibold text-[#1D1D1F]">{tpl.name}</div>
                        <div className="text-xs text-[#6E6E73] mt-0.5 font-mono">
                          {tpl.code}
                          <span className="font-sans">
                            {' '}
                            · {tpl.required ? 'مطلوب للاعتماد' : 'اختياري'} ·{' '}
                            {idx === 0
                              ? 'أول مرحلة في التسلسل'
                              : tpl.requiresPrevious
                                ? 'يحتاج نجاح المرحلة السابقة'
                                : 'لا يعتمد على السابقة'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-2">
                          {APPLE_STAGE_PALETTE.map((sw) => {
                            const active = (tpl.color || getDefaultStageColor(idx)) === sw.hex;
                            return (
                              <button
                                key={sw.hex}
                                type="button"
                                onClick={() => handleChangeTestColor(selectedTypeId, tpl.id, sw.hex)}
                                title={sw.label}
                                style={{ backgroundColor: sw.hex }}
                                className={`w-5 h-5 rounded-full transition-transform ${
                                  active
                                    ? 'ring-2 ring-offset-2 ring-[#1D1D1F] scale-110'
                                    : 'opacity-70 hover:opacity-100'
                                }`}
                              />
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleTestTemplate(selectedTypeId, tpl.id, 'required')}
                        className={`min-h-[44px] px-3 rounded-xl text-xs font-medium border ${
                          tpl.required
                            ? 'bg-[#0055D4]/[0.08] border-[#0055D4]/25 text-[#0055D4]'
                            : 'bg-[#F5F5F7] border-transparent text-[#6E6E73]'
                        }`}
                      >
                        {tpl.required ? 'مطلوب' : 'اختياري'}
                      </button>
                      {idx > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleTestTemplate(selectedTypeId, tpl.id, 'requiresPrevious')
                          }
                          className={`min-h-[44px] px-3 rounded-xl text-xs font-medium border ${
                            tpl.requiresPrevious
                              ? 'bg-[#B45309]/[0.08] border-[#B45309]/25 text-[#B45309]'
                              : 'bg-[#F5F5F7] border-transparent text-[#6E6E73]'
                          }`}
                        >
                          {tpl.requiresPrevious ? 'يتطلب السابق 🔒' : 'مستقل'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => handleMoveTestTemplate(selectedTypeId, idx, -1)}
                        aria-label="تحريك لأعلى"
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.04] disabled:opacity-25"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === arr.length - 1}
                        onClick={() => handleMoveTestTemplate(selectedTypeId, idx, 1)}
                        aria-label="تحريك لأسفل"
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl hover:bg-black/[0.04] disabled:opacity-25"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteTestTemplate(selectedTypeId, tpl.id)}
                        aria-label="حذف الاختبار"
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#86868B] hover:text-[#C81E1E] hover:bg-[#C81E1E]/[0.06]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))
            )}
          </div>

          <form
            onSubmit={handleAddTestTemplate}
            className="bg-white rounded-2xl border border-black/[0.07] p-5 space-y-4"
          >
            <h3 className="text-sm font-bold text-[#1D1D1F]">إضافة اختبار جديد في التسلسل</h3>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input
                type="text"
                value={newTestName}
                onChange={(e) => setNewTestName(e.target.value)}
                placeholder="اسم المرحلة"
                className="sm:col-span-2 min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
              />
              <input
                type="text"
                value={newTestCode}
                onChange={(e) => setNewTestCode(e.target.value)}
                placeholder="عمود الإكسل"
                dir="ltr"
                className="min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono text-left"
              />
              <button
                type="submit"
                className="min-h-[44px] px-4 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD]"
              >
                إضافة المرحلة
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs">
              <div className="flex items-center gap-2">
                <span className="text-[#6E6E73] font-medium">لون المرحلة:</span>
                {APPLE_STAGE_PALETTE.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    onClick={() => setNewTestColor(sw.hex)}
                    title={sw.label}
                    style={{ backgroundColor: sw.hex }}
                    className={`w-5 h-5 rounded-full transition-transform ${
                      newTestColor === sw.hex
                        ? 'ring-2 ring-offset-2 ring-[#1D1D1F] scale-110'
                        : 'opacity-70 hover:opacity-100'
                    }`}
                  />
                ))}
              </div>
              <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newTestRequired}
                  onChange={(e) => setNewTestRequired(e.target.checked)}
                  className="w-4 h-4 accent-[#0055D4]"
                />
                <span>مطلوبة لإتمام العنصر</span>
              </label>
              <label className="inline-flex items-center gap-2 min-h-[44px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={newTestRequiresPrev}
                  onChange={(e) => setNewTestRequiresPrev(e.target.checked)}
                  className="w-4 h-4 accent-[#0055D4]"
                />
                <span>تحتاج نجاح المرحلة السابقة</span>
              </label>
            </div>
          </form>
        </div>
      )}

      {/* SECTION 3: Bulk Quantities */}
      {section === 'quantities' && (
        <div className="bg-white rounded-2xl border border-black/[0.07] p-5 sm:p-6 space-y-6">
          <div>
            <h2 className="text-base font-bold text-[#1D1D1F]">إعدادات الكميات (Bulk Quantities)</h2>
            <p className="text-xs text-[#6E6E73] mt-1">
              عناصر الكميات (مثل حوامل الكيبلات والمواسير ونقاط التأريض) تُتابع عبر: المخطط، المنفذ، والمختبر مع نسبة إنجاز دقيقة.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-3">
              <label className="block text-xs font-semibold text-[#1D1D1F]">
                الوحدة الافتراضية
              </label>
              <select
                value={project.setup.bulkConfig.defaultUnit}
                onChange={(e) =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    setup: {
                      ...prev.setup,
                      bulkConfig: { ...prev.setup.bulkConfig, defaultUnit: e.target.value },
                    },
                  }))
                }
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
              >
                {project.setup.bulkConfig.units.map((u) => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>

              <div className="pt-2 space-y-2">
                <div className="text-xs font-semibold text-[#1D1D1F]">الوحدات المتاحة</div>
                <div className="flex flex-wrap gap-2">
                  {project.setup.bulkConfig.units.map((unit) => (
                    <div
                      key={unit}
                      className="inline-flex items-center gap-1.5 min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] text-xs font-medium"
                    >
                      <span>{unit}</span>
                      {project.setup.bulkConfig.units.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateProject((prev) => ({
                              ...prev,
                              setup: {
                                ...prev.setup,
                                bulkConfig: {
                                  ...prev.setup.bulkConfig,
                                  units: prev.setup.bulkConfig.units.filter((u) => u !== unit),
                                },
                              },
                            }))
                          }
                          className="text-[#86868B] hover:text-[#C81E1E] px-1"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                    placeholder="وحدة جديدة"
                    className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newUnit.trim()) return;
                      onUpdateProject((prev) => ({
                        ...prev,
                        setup: {
                          ...prev.setup,
                          bulkConfig: {
                            ...prev.setup.bulkConfig,
                            units: Array.from(
                              new Set([...prev.setup.bulkConfig.units, newUnit.trim()])
                            ),
                          },
                        },
                      }));
                      setNewUnit('');
                    }}
                    className="min-h-[44px] px-4 rounded-xl bg-[#1D1D1F] text-white text-xs font-semibold"
                  >
                    إضافة
                  </button>
                </div>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-[#1D1D1F]">
                  وزن الكميات في نسبة إنجاز النظام الكلية
                </label>
                <span className="text-sm font-bold text-[#0055D4] tabular-nums">
                  {project.setup.bulkConfig.weightInSystemProgress}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={60}
                step={5}
                value={project.setup.bulkConfig.weightInSystemProgress}
                onChange={(e) =>
                  onUpdateProject((prev) => ({
                    ...prev,
                    setup: {
                      ...prev.setup,
                      bulkConfig: {
                        ...prev.setup.bulkConfig,
                        weightInSystemProgress: Number(e.target.value),
                      },
                    },
                  }))
                }
                className="w-full accent-[#0055D4] h-11 cursor-pointer"
              />
              <p className="text-xs text-[#6E6E73] leading-relaxed">
                عندما يحتوي النظام على عناصر كميات، تُحسب نسبته الكلية بدمج نسبة الاختبارات (
                {100 - project.setup.bulkConfig.weightInSystemProgress}%) مع نسبة الكميات المختبرة (
                {project.setup.bulkConfig.weightInSystemProgress}%).
              </p>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: Dependencies Builder + Live Cycle Guard */}
      {section === 'dependencies' && (
        <div className="space-y-4">
          {/* Existing dependencies */}
          <div className="bg-white rounded-2xl border border-black/[0.07] divide-y divide-black/[0.06]">
            {project.dependencies.length === 0 ? (
              <div className="p-6 text-sm text-[#6E6E73] text-center">
                لا توجد ارتباطات مضافة بعد. أضف ارتباطاً بين الأنظمة أو بين لوحة وكيبلاتها من النموذج أدناه.
              </div>
            ) : (
              project.dependencies.map((dep) => (
                <div
                  key={dep.id}
                  className="p-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#1D1D1F]">
                      <span>{describeTarget(project, dep.from)}</span>
                      <span className="text-[#86868B] text-xs font-normal">يعتمد على</span>
                      <span className="text-[#0055D4]">{describeTarget(project, dep.to)}</span>
                    </div>
                    <div className="text-xs text-[#6E6E73] flex flex-wrap items-center gap-2">
                      <span
                        className={
                          dep.kind === 'blocking'
                            ? 'text-[#C81E1E] font-medium'
                            : 'text-[#B45309] font-medium'
                        }
                      >
                        {dep.kind === 'blocking' ? 'يمنع التنفيذ (Blocking) 🔒' : 'تنبيه فقط (Warning)'}
                      </span>
                      {dep.note && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{dep.note}</span>
                        </>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteDependency(dep.id)}
                    aria-label="حذف الارتباط"
                    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-[#86868B] hover:text-[#C81E1E] hover:bg-[#C81E1E]/[0.06] shrink-0 self-end sm:self-center"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>

          {/* Add new dependency rule */}
          <form
            onSubmit={handleAddDependency}
            className="bg-white rounded-2xl border border-black/[0.07] p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#0055D4]" />
                <h3 className="text-sm font-bold text-[#1D1D1F]">إضافة ارتباط جديد (مع منع الحلقات الدائرية)</h3>
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#F5F5F7] rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setDepMode('cross_system');
                    setCycleError(null);
                  }}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                    depMode === 'cross_system' ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                  }`}
                >
                  بين الأنظمة
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDepMode('parent_children');
                    setCycleError(null);
                  }}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                    depMode === 'parent_children' ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                  }`}
                >
                  لوحة ← كيبلاتها
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDepMode('test_to_test');
                    setCycleError(null);
                  }}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors ${
                    depMode === 'test_to_test' ? 'bg-white text-[#1D1D1F] shadow-xs' : 'text-[#6E6E73]'
                  }`}
                >
                  اختبار ← اختبار
                </button>
              </div>
            </div>

            {project.systems.length === 0 ? (
              <p className="text-xs text-[#6E6E73]">
                استورد ملف الإكسل أو أضف أنظمة أولاً لتتمكن من بناء الارتباطات بينها.
              </p>
            ) : (
              <>
                {depMode === 'cross_system' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#1D1D1F]">النظام التابع (ينتظر)</label>
                      <select
                        value={fromSystemId}
                        onChange={(e) => setFromSystemId(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                      >
                        {project.systems.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#1D1D1F]">يعتمد على اكتمال النظام</label>
                      <select
                        value={toSystemId}
                        onChange={(e) => setToSystemId(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                      >
                        {project.systems.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {depMode === 'parent_children' && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#1D1D1F]">العنصر الأب (مثل اللوحة)</label>
                      <select
                        value={fromCompId}
                        onChange={(e) => {
                          setFromCompId(e.target.value);
                          setFromTestId('');
                        }}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                      >
                        <option value="">اختر العنصر الأب...</option>
                        {allComponents.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} ({c.systemCode}) — {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#1D1D1F]">الاختبار المحجوب (اختياري)</label>
                      <select
                        value={fromTestId}
                        onChange={(e) => setFromTestId(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                      >
                        <option value="">العنصر بالكامل</option>
                        {(selectedFromComp?.tests ?? []).map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-semibold text-[#1D1D1F]">يحتاج نجاح كل الأبناء من نوع</label>
                      <select
                        value={childTypeId}
                        onChange={(e) => setChildTypeId(e.target.value)}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                      >
                        {project.setup.types.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {depMode === 'test_to_test' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="text-xs font-semibold text-[#1D1D1F]">العنصر / الاختبار التابع</label>
                      <select
                        value={fromCompId}
                        onChange={(e) => {
                          setFromCompId(e.target.value);
                          setFromTestId('');
                        }}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                      >
                        <option value="">اختر العنصر...</option>
                        {allComponents.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} — {c.name}
                          </option>
                        ))}
                      </select>
                      {selectedFromComp && (
                        <select
                          value={fromTestId}
                          onChange={(e) => setFromTestId(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                        >
                          <option value="">العنصر بالكامل</option>
                          {selectedFromComp.tests.map((t) => (
                            <option key={t.id} value={t.id}>
                              اختبار: {t.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="space-y-2">
                      <label className="text-xs font-semibold text-[#1D1D1F]">يعتمد على نجاح العنصر / الاختبار</label>
                      <select
                        value={toCompId}
                        onChange={(e) => {
                          setToCompId(e.target.value);
                          setToTestId('');
                        }}
                        className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                      >
                        <option value="">اختر المتطلب...</option>
                        {allComponents.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code} — {c.name}
                          </option>
                        ))}
                      </select>
                      {selectedToComp && (
                        <select
                          value={toTestId}
                          onChange={(e) => setToTestId(e.target.value)}
                          className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                        >
                          <option value="">اكتمال العنصر بالكامل</option>
                          {selectedToComp.tests.map((t) => (
                            <option key={t.id} value={t.id}>
                              اختبار: {t.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                  <select
                    value={depKind}
                    onChange={(e) => setDepKind(e.target.value as DependencyKind)}
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                  >
                    <option value="blocking">يمنع التنفيذ (Blocking 🔒)</option>
                    <option value="warning">تنبيه فقط (Warning)</option>
                  </select>
                  <input
                    type="text"
                    value={depNote}
                    onChange={(e) => setDepNote(e.target.value)}
                    placeholder="سبب الارتباط"
                    className="min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                  />
                  <button
                    type="submit"
                    className="min-h-[44px] px-5 rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD]"
                  >
                    حفظ الارتباط
                  </button>
                </div>

                {cycleError && (
                  <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#C81E1E]/[0.07] border border-[#C81E1E]/25 text-xs text-[#C81E1E] font-medium">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{cycleError}</span>
                  </div>
                )}
              </>
            )}
          </form>
        </div>
      )}

      {/* SECTION 5: Excel Column Mapping */}
      {section === 'mapping' && (
        <div className="bg-white rounded-2xl border border-black/[0.07] p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#1D1D1F]">ربط أعمدة الإكسل</h2>
              <p className="text-xs text-[#6E6E73] mt-1">
                يُحفظ هذا الربط لكل مشروع، ويضمن التصدير تعديل الخلايا المربوطة فقط دون تغيير ترتيب الأعمدة.
              </p>
            </div>
            {availableHeaders.length > 0 && (
              <button
                type="button"
                onClick={handleAutoDetectMapping}
                className="inline-flex items-center justify-center gap-2 min-h-[44px] px-4 rounded-xl bg-[#F5F5F7] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.07] whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4 text-[#0055D4]" />
                <span>تعرّف تلقائي من الملف</span>
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {MAPPING_FIELDS.map((field) => (
              <div key={field.key} className="space-y-1">
                <label className="block text-xs font-semibold text-[#1D1D1F]">{field.label}</label>
                {availableHeaders.length > 0 ? (
                  <select
                    value={project.setup.mapping[field.key] ?? ''}
                    onChange={(e) => handleUpdateMappingField(field.key, e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                  >
                    <option value="">— غير مربوط —</option>
                    {availableHeaders.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                    {project.setup.mapping[field.key] &&
                      !availableHeaders.includes(project.setup.mapping[field.key] ?? '') && (
                        <option value={project.setup.mapping[field.key] ?? ''}>
                          {project.setup.mapping[field.key]} (مخصّص)
                        </option>
                      )}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={project.setup.mapping[field.key] ?? ''}
                    onChange={(e) => handleUpdateMappingField(field.key, e.target.value)}
                    placeholder={field.label}
                    className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                  />
                )}
              </div>
            ))}
          </div>

          {/* Test Columns Mapping */}
          <div className="pt-4 border-t border-black/[0.06] space-y-3">
            <h3 className="text-sm font-bold text-[#1D1D1F]">أعمدة الاختبارات الفردية (اختياري)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {project.setup.types.flatMap((t) =>
                (project.setup.testTemplates[t.id] ?? []).map((tpl) => (
                  <div key={tpl.id} className="space-y-1">
                    <label className="block text-xs font-medium text-[#6E6E73]">
                      {t.name} · <span className="text-[#1D1D1F] font-semibold">{tpl.name}</span>
                    </label>
                    {availableHeaders.length > 0 ? (
                      <select
                        value={project.setup.mapping.testColumns[tpl.id] ?? ''}
                        onChange={(e) => handleUpdateTestColMapping(tpl.id, e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
                      >
                        <option value="">— بدون عمود منفصل —</option>
                        {availableHeaders.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        type="text"
                        value={project.setup.mapping.testColumns[tpl.id] ?? ''}
                        onChange={(e) => handleUpdateTestColMapping(tpl.id, e.target.value)}
                        placeholder="اسم العمود"
                        dir="ltr"
                        className="w-full min-h-[44px] px-3 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm font-mono text-left"
                      />
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* SECTION 6: Save / Apply Project Template */}
      {section === 'templates' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!tplName.trim()) return;
              onSaveAsTemplate(tplName.trim(), tplDesc.trim());
              setTplName('');
              setTplDesc('');
              setTplSavedToast(true);
              setTimeout(() => setTplSavedToast(false), 3000);
            }}
            className="bg-white rounded-2xl border border-black/[0.07] p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-2">
              <BookmarkPlus className="w-5 h-5 text-[#0055D4]" />
              <h2 className="text-base font-bold text-[#1D1D1F]">حفظ الإعداد الحالي كقالب</h2>
            </div>
            <p className="text-xs text-[#6E6E73] leading-relaxed">
              يحفظ جميع أنواع العناصر، قوالب الاختبارات المرتبة، إعدادات الكميات، وربط أعمدة الإكسل لاستخدامها في مشاريعك القادمة بضغطة واحدة.
            </p>
            <div className="space-y-3">
              <input
                type="text"
                required
                value={tplName}
                onChange={(e) => setTplName(e.target.value)}
                placeholder="اسم القالب"
                className="w-full min-h-[44px] px-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
              />
              <textarea
                rows={2}
                value={tplDesc}
                onChange={(e) => setTplDesc(e.target.value)}
                placeholder="وصف القالب"
                className="w-full p-3.5 rounded-xl bg-[#F5F5F7] border border-black/[0.08] text-sm"
              />
              <button
                type="submit"
                className="w-full min-h-[44px] rounded-xl bg-[#0055D4] text-white text-sm font-semibold hover:bg-[#0044AD]"
              >
                حفظ كقالب مشروع
              </button>
              {tplSavedToast && (
                <div className="flex items-center gap-2 text-xs font-semibold text-[#15803D]">
                  <Check className="w-4 h-4" />
                  <span>تم حفظ القالب بنجاح — ستجده عند إنشاء أي مشروع جديد.</span>
                </div>
              )}
            </div>
          </form>

          <div className="bg-white rounded-2xl border border-black/[0.07] p-5 sm:p-6 space-y-4">
            <h2 className="text-base font-bold text-[#1D1D1F]">تطبيق قالب محفوظ على هذا المشروع</h2>
            {templates.length === 0 ? (
              <p className="text-xs text-[#6E6E73]">
                لا توجد قوالب محفوظة بعد. احفظ إعدادك الأول من النموذج المجاور.
              </p>
            ) : (
              <div className="space-y-2.5">
                {templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="p-3.5 rounded-xl bg-[#F5F5F7] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#1D1D1F] truncate">{tpl.name}</div>
                      <div className="text-[11px] text-[#6E6E73] tabular-nums">
                        {tpl.setup.types.length} أنواع ·{' '}
                        {Object.values(tpl.setup.testTemplates).reduce((a, b) => a + b.length, 0)} اختبارات
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onApplyTemplate(tpl)}
                      className="min-h-[44px] px-4 rounded-xl bg-white border border-black/[0.09] text-xs font-semibold text-[#1D1D1F] hover:bg-black/[0.03] shrink-0"
                    >
                      تطبيق
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
