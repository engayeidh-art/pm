import {
  ComponentTypeDef,
  ExcelColumnMapping,
  Project,
  ProjectSetup,
  StatusDefinition,
  TestStatus,
  TestTemplate,
} from './types';

export const DEFAULT_STATUSES: StatusDefinition[] = [
  {
    key: 'not_started',
    label: 'لم يبدأ',
    shortLabel: 'لم يبدأ',
    order: 1,
    aliases: ['not started', 'not_started', 'pending', 'لم يبدأ', 'جديد'],
  },
  {
    key: 'ready',
    label: 'جاهز',
    shortLabel: 'جاهز',
    order: 2,
    aliases: ['ready', 'جاهز', 'جاهز للتنفيذ'],
  },
  {
    key: 'in_progress',
    label: 'قيد التنفيذ',
    shortLabel: 'جاري',
    order: 3,
    aliases: ['in progress', 'in_progress', 'in-progress', 'wip', 'ongoing', 'invited', 'wir', 'submitted', 'قيد التنفيذ', 'جاري', 'تحت التنفيذ', 'تمت الدعوة', 'مدعو'],
  },
  {
    key: 'passed',
    label: 'ناجح',
    shortLabel: 'ناجح',
    order: 4,
    aliases: ['passed', 'pass', 'ok', 'approved', 'complete', 'completed', 'done', 'done - cxc signed', 'done - not signed', 'tested', 'inspected', 'ناجح', 'معتمد', 'مكتمل', 'تم الفحص', 'منفذ', '✓'],
  },
  {
    key: 'failed',
    label: 'راسب',
    shortLabel: 'راسب',
    order: 5,
    aliases: ['failed', 'fail', 'rejected', 'ncr', 'retest', 're-test', 'reinspection', 'راسب', 'مرفوض', 'فشل', 'إعادة فحص', 'اعادة فحص', 'إعادة'],
  },
  {
    key: 'na',
    label: 'N/A',
    shortLabel: 'N/A',
    order: 6,
    aliases: ['n/a', 'na', 'not applicable', 'لا ينطبق', 'غير مطلوب', 'مستثنى'],
  },
];

export const STATUS_LABEL_MAP: Record<TestStatus, string> = {
  not_started: 'لم يبدأ',
  ready: 'جاهز',
  in_progress: 'قيد التنفيذ',
  invited: 'تمت الدعوة',
  done: 'تم الفحص',
  passed: 'ناجح',
  failed: 'راسب',
  retest: 'إعادة فحص',
  na: 'لا ينطبق',
};

export const STATUS_NEXT_QUICK_CYCLE: Record<TestStatus, TestStatus> = {
  not_started: 'ready',
  ready: 'in_progress',
  in_progress: 'passed',
  invited: 'passed',
  done: 'passed',
  passed: 'passed',
  failed: 'retest',
  retest: 'passed',
  na: 'not_started',
};

export const DEFAULT_COMPONENT_TYPES: ComponentTypeDef[] = [
  {
    id: 'panel',
    name: 'لوحة كهربائية',
    icon: 'panel',
    hasParent: false,
    isBulk: false,
    aliases: ['panel', 'board', 'db', 'mdb', 'smdb', 'lcp', 'mcc', 'لوحة', 'لوحة كهربائية'],
  },
  {
    id: 'cable',
    name: 'كيبل',
    icon: 'cable',
    hasParent: true,
    isBulk: false,
    aliases: ['cable', 'feeder', 'wire', 'كيبل', 'كابل', 'كابلات'],
  },
  {
    id: 'device',
    name: 'جهاز / معدة',
    icon: 'device',
    hasParent: true,
    isBulk: false,
    aliases: ['device', 'equipment', 'charger', 'luminaire', 'sensor', 'جهاز', 'معدة', 'شاحن'],
  },
  {
    id: 'loop',
    name: 'لوب (دائرة)',
    icon: 'loop',
    hasParent: true,
    isBulk: false,
    aliases: ['loop', 'circuit', 'لوب', 'دائرة'],
  },
  {
    id: 'bulk',
    name: 'كمية (Bulk)',
    icon: 'bulk',
    hasParent: false,
    isBulk: true,
    defaultUnit: 'م',
    aliases: ['bulk', 'quantity', 'qty', 'tray', 'conduit', 'كمية', 'كميات', 'حامل كيبلات'],
  },
];

export const DEFAULT_TEST_TEMPLATES: Record<string, TestTemplate[]> = {
  panel: [
    { id: 'pnl_visual', name: 'فحص ظاهري وتركيب', code: 'Visual', order: 1, required: true, requiresPrevious: false },
    { id: 'pnl_ir', name: 'عزل اللوحة (IR)', code: 'IR', order: 2, required: true, requiresPrevious: true, readingUnit: 'MΩ' },
    { id: 'pnl_func', name: 'اختبار وظيفي وتشغيل', code: 'Functional', order: 3, required: true, requiresPrevious: true, readingUnit: 'V' },
  ],
  cable: [
    { id: 'cbl_megger', name: 'Megger (مقاومة العزل)', code: 'Megger', order: 1, required: true, requiresPrevious: false, readingUnit: 'MΩ' },
    { id: 'cbl_cont', name: 'Continuity (الاستمرارية)', code: 'Continuity', order: 2, required: true, requiresPrevious: true, readingUnit: 'Ω' },
    { id: 'cbl_term', name: 'Termination (الترمينيشن)', code: 'Termination', order: 3, required: true, requiresPrevious: true, readingUnit: 'N·m' },
  ],
  device: [
    { id: 'dev_install', name: 'فحص التثبيت والتوصيل', code: 'Installation', order: 1, required: true, requiresPrevious: false },
    { id: 'dev_func', name: 'اختبار التشغيل (SAT)', code: 'SAT', order: 2, required: true, requiresPrevious: true },
  ],
  loop: [
    { id: 'loop_check', name: 'فحص استمرارية اللوب', code: 'LoopCheck', order: 1, required: true, requiresPrevious: false },
    { id: 'loop_comm', name: 'اختبار الإشارة والتحكم', code: 'Signal', order: 2, required: true, requiresPrevious: true },
  ],
  bulk: [
    { id: 'bulk_inspect', name: 'استلام الكميات المركبة', code: 'Inspection', order: 1, required: true, requiresPrevious: false },
  ],
};

export const DEFAULT_EXCEL_MAPPING: ExcelColumnMapping = {
  system: 'System',
  type: 'Type',
  code: 'Tag/Code',
  name: 'Name',
  parent: 'Fed From',
  loop: 'Loop',
  location: 'Location',
  qty: 'Qty',
  installedQty: 'Installed Qty',
  testedQty: 'Tested Qty',
  unit: 'Unit',
  status: 'Status',
  wir: 'WIR',
  reviewCode: 'Review Code',
  testDate: 'Test Date',
  plannedStart: 'Planned Start',
  plannedFinish: 'Planned Finish',
  dependsOn: 'Depends On',
  note: 'Note',
  reading: 'Reading',
  testColumns: {
    cbl_megger: 'Megger',
    cbl_cont: 'Continuity',
    cbl_term: 'Termination',
    pnl_visual: 'Visual',
    pnl_ir: 'IR',
    pnl_func: 'Functional',
    dev_install: 'Installation',
    dev_func: 'SAT',
    loop_check: 'LoopCheck',
    loop_comm: 'Signal',
  },
};

export function createDefaultSetup(): ProjectSetup {
  return {
    types: structuredClone(DEFAULT_COMPONENT_TYPES),
    testTemplates: structuredClone(DEFAULT_TEST_TEMPLATES),
    bulkConfig: {
      units: ['م', 'عدد', 'م²', 'نقطة'],
      defaultUnit: 'م',
      weightInSystemProgress: 25,
    },
    mapping: structuredClone(DEFAULT_EXCEL_MAPPING),
    statuses: structuredClone(DEFAULT_STATUSES),
  };
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Creates a rich, authentic sample project matching the exact specification:
 * 2 systems (LCP & EVC), panels, 5 cables, 3 devices, 1 loop, 1 bulk quantity,
 * cross-system dependency (EVC depends on LCP), intra-system dependency (Panel Functional depends on its cables),
 * and realistic commissioning baseline dates for the Control Room & Gantt Schedule.
 */
export function createSampleProject(): Project {
  const now = new Date().toISOString();
  const setup = createDefaultSetup();

  const lcpSystemId = 'sys_lcp';
  const evcSystemId = 'sys_evc';

  const makeTest = (
    compCode: string,
    tpl: TestTemplate,
    status: TestStatus,
    wirNumber = '',
    reviewCode: '' | 'A' | 'B' | 'C' | 'D' = '',
    testDate = '',
    note = ''
  ) => ({
    id: `t_${compCode}_${tpl.id}`,
    templateId: tpl.id,
    name: tpl.name,
    order: tpl.order,
    required: tpl.required,
    status,
    wirNumber,
    reviewCode,
    testDate,
    note,
    history:
      status !== 'not_started'
        ? [
            {
              id: generateId('hist'),
              timestamp: now,
              previousStatus: 'not_started' as TestStatus,
              newStatus: status,
              wirNumber,
              reviewCode,
              testDate,
              note,
              summary: `تم تحديث الحالة إلى ${STATUS_LABEL_MAP[status]}`,
            },
          ]
        : [],
  });

  const panelTpls = setup.testTemplates.panel;
  const cableTpls = setup.testTemplates.cable;
  const deviceTpls = setup.testTemplates.device;
  const loopTpls = setup.testTemplates.loop;
  const bulkTpls = setup.testTemplates.bulk;

  const project: Project = {
    id: 'proj_demo_riyadh_tower',
    name: 'برج المدار التجاري — أعمال الكهرباء',
    code: 'MDR-EL-2026',
    description: 'مشروع نموذجي يضم نظام لوحة التحكم بالإضاءة (LCP) ونظام شواحن المركبات الكهربائية (EVC) مع الارتباطات والكميات والجدول الزمني.',
    createdAt: now,
    updatedAt: now,
    setup,
    pendingChangesCount: 0,
    fileSync: {
      fileName: 'sample-electrical-qaqc.xlsx',
      sheetName: 'Electrical_QAQC',
      lastModified: Date.now(),
      lastSyncedAt: now,
      mode: 'demo',
      headers: [
        'System',
        'Type',
        'Tag/Code',
        'Name',
        'Fed From',
        'Loop',
        'Location',
        'Qty',
        'Installed Qty',
        'Tested Qty',
        'Unit',
        'Megger',
        'Continuity',
        'Termination',
        'Visual',
        'IR',
        'Functional',
        'Installation',
        'SAT',
        'LoopCheck',
        'Signal',
        'Status',
        'WIR',
        'Review Code',
        'Test Date',
        'Planned Start',
        'Planned Finish',
        'Depends On',
        'Note',
      ],
    },
    systems: [
      {
        id: lcpSystemId,
        code: 'LCP',
        name: 'نظام لوحة التحكم بالإضاءة (LCP)',
        plannedStart: '2026-11-18',
        plannedFinish: '2026-12-09',
        components: [
          {
            id: 'comp_lcp_01',
            systemId: lcpSystemId,
            typeId: 'panel',
            code: 'LCP-GF-01',
            name: 'لوحة التحكم الرئيسية للإضاءة — الدور الأرضي',
            parentId: null,
            location: 'غرفة الكهرباء E-101',
            plannedStart: '2026-11-18',
            plannedFinish: '2026-12-08',
            actualStart: '2026-11-20',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 1 },
            tests: [
              makeTest('LCP-GF-01', panelTpls[0], 'passed', 'WIR-EL-101', 'A', '2026-11-20', 'مطابق للمخططات المعتمدة'),
              makeTest('LCP-GF-01', panelTpls[1], 'passed', 'WIR-EL-104', 'A', '2026-11-22', 'قراءة العزل > 500 MΩ'),
              makeTest('LCP-GF-01', panelTpls[2], 'not_started', '', '', '', 'بانتظار اكتمال جميع كيبلات اللوحة'),
            ],
          },
          {
            id: 'comp_cbl_01',
            systemId: lcpSystemId,
            typeId: 'cable',
            code: 'CBL-LCP-01',
            name: 'كيبل تغذية رئيسي 4×16mm² XLPE',
            parentId: 'comp_lcp_01',
            parentCode: 'LCP-GF-01',
            location: 'المسار الشرقي — الدور الأرضي',
            plannedStart: '2026-11-22',
            plannedFinish: '2026-11-26',
            actualStart: '2026-11-24',
            actualFinish: '2026-11-25',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 2 },
            tests: [
              makeTest('CBL-LCP-01', cableTpls[0], 'passed', 'WIR-EL-108', 'A', '2026-11-24', '980 MΩ'),
              makeTest('CBL-LCP-01', cableTpls[1], 'passed', 'WIR-EL-108', 'A', '2026-11-24', 'استمرارية سليمة'),
              makeTest('CBL-LCP-01', cableTpls[2], 'passed', 'WIR-EL-110', 'A', '2026-11-25', 'شد بعزم مطابق'),
            ],
          },
          {
            id: 'comp_cbl_02',
            systemId: lcpSystemId,
            typeId: 'cable',
            code: 'CBL-LCP-02',
            name: 'كيبل إنارة الممرات 4×6mm²',
            parentId: 'comp_lcp_01',
            parentCode: 'LCP-GF-01',
            location: 'الممر الشمالي — الدور الأرضي',
            plannedStart: '2026-11-25',
            plannedFinish: '2026-12-06',
            actualStart: '2026-11-26',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 3 },
            tests: [
              makeTest('CBL-LCP-02', cableTpls[0], 'passed', 'WIR-EL-111', 'A', '2026-11-26', '850 MΩ'),
              makeTest('CBL-LCP-02', cableTpls[1], 'passed', 'WIR-EL-111', 'A', '2026-11-26', ''),
              makeTest('CBL-LCP-02', cableTpls[2], 'ready', '', '', '', 'جاهز لدعوة الاستشاري'),
            ],
          },
          {
            id: 'comp_cbl_03',
            systemId: lcpSystemId,
            typeId: 'cable',
            code: 'CBL-LCP-03',
            name: 'كيبل إنارة البهو 4×6mm²',
            parentId: 'comp_lcp_01',
            parentCode: 'LCP-GF-01',
            location: 'البهو الرئيسي',
            plannedStart: '2026-11-26',
            plannedFinish: '2026-12-03',
            actualStart: '2026-11-28',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 4 },
            tests: [
              makeTest('CBL-LCP-03', cableTpls[0], 'failed', 'WIR-EL-115', 'C', '2026-11-28', 'قراءة عزل منخفضة 1.8 MΩ — يلزم فحص العزل وإعادة الاختبار'),
              makeTest('CBL-LCP-03', cableTpls[1], 'not_started', '', '', '', ''),
              makeTest('CBL-LCP-03', cableTpls[2], 'not_started', '', '', '', ''),
            ],
          },
          {
            id: 'comp_loop_01',
            systemId: lcpSystemId,
            typeId: 'loop',
            code: 'LOOP-DALI-01',
            name: 'لوب التحكم DALI — الجناح الشرقي',
            parentId: 'comp_lcp_01',
            parentCode: 'LCP-GF-01',
            loopId: 'LOOP-DALI-01',
            location: 'الجناح الشرقي — الدور الأرضي',
            plannedStart: '2026-11-28',
            plannedFinish: '2026-12-07',
            actualStart: '2026-11-29',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 5 },
            tests: [
              makeTest('LOOP-DALI-01', loopTpls[0], 'passed', 'WIR-EL-120', 'A', '2026-11-29', '64 عنوان مستجيب'),
              makeTest('LOOP-DALI-01', loopTpls[1], 'invited', 'WIR-EL-125', '', '2026-12-06', 'موعد الاختبار غداً 10 صباحاً'),
            ],
          },
          {
            id: 'comp_dev_01',
            systemId: lcpSystemId,
            typeId: 'device',
            code: 'SENS-OCC-01',
            name: 'حساس حركة وإضاءة طبيعية — المدخل',
            parentId: 'comp_loop_01',
            parentCode: 'LOOP-DALI-01',
            loopId: 'LOOP-DALI-01',
            location: 'المدخل الرئيسي',
            plannedStart: '2026-11-29',
            plannedFinish: '2026-12-08',
            actualStart: '2026-11-29',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 6 },
            tests: [
              makeTest('SENS-OCC-01', deviceTpls[0], 'passed', 'WIR-EL-121', 'A', '2026-11-29', ''),
              makeTest('SENS-OCC-01', deviceTpls[1], 'ready', '', '', '', 'بانتظار الدعوة'),
            ],
          },
          {
            id: 'comp_bulk_01',
            systemId: lcpSystemId,
            typeId: 'bulk',
            code: 'BULK-TRAY-01',
            name: 'حوامل كيبلات مجلفنة 300×50mm',
            parentId: null,
            location: 'القبو والدور الأرضي',
            plannedStart: '2026-11-18',
            plannedFinish: '2026-12-09',
            actualStart: '2026-11-20',
            qty: { unit: 'م', planned: 450, installed: 390, tested: 320 },
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 7 },
            tests: [
              makeTest('BULK-TRAY-01', bulkTpls[0], 'done', 'WIR-EL-118', 'B', '2026-11-27', 'تم استلام 320م — متبقي قطاع الممر الغربي'),
            ],
          },
        ],
      },
      {
        id: evcSystemId,
        code: 'EVC',
        name: 'نظام شواحن المركبات الكهربائية (EVC)',
        plannedStart: '2026-12-01',
        plannedFinish: '2026-12-18',
        components: [
          {
            id: 'comp_cbl_04',
            systemId: evcSystemId,
            typeId: 'cable',
            code: 'CBL-EVC-01',
            name: 'كيبل تغذية شاحن #1 — 5×10mm²',
            parentId: null,
            location: 'مواقف القبو B1 — صف A',
            plannedStart: '2026-12-01',
            plannedFinish: '2026-12-11',
            actualStart: '2026-12-01',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 8 },
            tests: [
              makeTest('CBL-EVC-01', cableTpls[0], 'passed', 'WIR-EL-201', 'A', '2026-12-01', '1.2 GΩ'),
              makeTest('CBL-EVC-01', cableTpls[1], 'ready', '', '', '', ''),
              makeTest('CBL-EVC-01', cableTpls[2], 'not_started', '', '', '', ''),
            ],
          },
          {
            id: 'comp_cbl_05',
            systemId: evcSystemId,
            typeId: 'cable',
            code: 'CBL-EVC-02',
            name: 'كيبل تغذية شاحن #2 — 5×10mm²',
            parentId: null,
            location: 'مواقف القبو B1 — صف A',
            plannedStart: '2026-12-01',
            plannedFinish: '2026-12-12',
            actualStart: '2026-12-02',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 9 },
            tests: [
              makeTest('CBL-EVC-02', cableTpls[0], 'retest', 'WIR-EL-203', 'D', '2026-12-02', 'ملاحظة الاستشاري: إعادة الفحص بعد تجفيف الصندوق'),
              makeTest('CBL-EVC-02', cableTpls[1], 'not_started', '', '', '', ''),
              makeTest('CBL-EVC-02', cableTpls[2], 'not_started', '', '', '', ''),
            ],
          },
          {
            id: 'comp_dev_02',
            systemId: evcSystemId,
            typeId: 'device',
            code: 'EVC-CHG-01',
            name: 'شاحن مركبات 22kW AC — موقف A-01',
            parentId: 'comp_cbl_04',
            parentCode: 'CBL-EVC-01',
            location: 'مواقف القبو B1 — موقف A-01',
            plannedStart: '2026-12-03',
            plannedFinish: '2026-12-16',
            actualStart: '2026-12-03',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 10 },
            tests: [
              makeTest('EVC-CHG-01', deviceTpls[0], 'passed', 'WIR-EL-205', 'A', '2026-12-03', ''),
              makeTest('EVC-CHG-01', deviceTpls[1], 'not_started', '', '', '', 'بانتظار اكتمال نظام LCP واختبارات الكيبل'),
            ],
          },
          {
            id: 'comp_dev_03',
            systemId: evcSystemId,
            typeId: 'device',
            code: 'EVC-CHG-02',
            name: 'شاحن مركبات 22kW AC — موقف A-02',
            parentId: 'comp_cbl_05',
            parentCode: 'CBL-EVC-02',
            location: 'مواقف القبو B1 — موقف A-02',
            plannedStart: '2026-12-05',
            plannedFinish: '2026-12-18',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 11 },
            tests: [
              makeTest('EVC-CHG-02', deviceTpls[0], 'ready', '', '', '', ''),
              makeTest('EVC-CHG-02', deviceTpls[1], 'not_started', '', '', '', ''),
            ],
          },
        ],
      },
    ],
    dependencies: [
      {
        id: 'dep_evc_needs_lcp',
        from: { kind: 'system', systemId: evcSystemId, label: 'نظام شواحن المركبات (EVC)' },
        to: { kind: 'system', systemId: lcpSystemId, label: 'نظام لوحة التحكم بالإضاءة (LCP)' },
        kind: 'blocking',
        note: 'تشغيل شواحن المركبات يعتمد على اكتمال واعتماد لوحة التحكم الرئيسية للإضاءة LCP',
        source: 'manual',
      },
      {
        id: 'dep_panel_needs_cables',
        from: {
          kind: 'test',
          systemId: lcpSystemId,
          componentId: 'comp_lcp_01',
          testId: 't_LCP-GF-01_pnl_func',
          testTemplateId: 'pnl_func',
          label: 'LCP-GF-01 — اختبار وظيفي وتشغيل',
        },
        to: {
          kind: 'children_of_parent',
          systemId: lcpSystemId,
          componentId: 'comp_lcp_01',
          childTypeId: 'cable',
          label: 'جميع كيبلات اللوحة LCP-GF-01 (ناجح)',
        },
        kind: 'blocking',
        note: 'لا يمكن إجراء الاختبار الوظيفي للوحة قبل اعتماد جميع كيبلاتها',
        source: 'manual',
      },
    ],
  };

  return project;
}
