import {
  ComponentTest,
  ComponentTypeDef,
  ExcelColumnMapping,
  Project,
  ProjectSetup,
  StatusDefinition,
  TestStatus,
  TestTemplate,
} from './types';

/**
 * Calm Apple Human Interface stage palette.
 * Each stage gets a consistent, serene color; status is conveyed via fill/opacity/checkmark/crimson ring.
 */
export const APPLE_STAGE_PALETTE = [
  { hex: '#5856D6', label: 'نيلي هادئ' },
  { hex: '#007AFF', label: 'أزرق Apple' },
  { hex: '#32ADE6', label: 'سماوي' },
  { hex: '#FF9500', label: 'كهرماني' },
  { hex: '#34C759', label: 'أخضر نعناعي' },
  { hex: '#AF52DE', label: 'بنفسجي ناعم' },
  { hex: '#00C7BE', label: 'فيروزي' },
  { hex: '#A2845E', label: 'برونزي دافئ' },
] as const;

export function getDefaultStageColor(index: number): string {
  const safeIdx = Math.abs(index) % APPLE_STAGE_PALETTE.length;
  return APPLE_STAGE_PALETTE[safeIdx].hex;
}

export function getStageColor(
  test: Pick<ComponentTest, 'templateId' | 'color' | 'order'>,
  templates?: TestTemplate[],
  fallbackIndex = 0
): string {
  if (test.color) return test.color;
  const matched = templates?.find((t) => t.id === test.templateId);
  if (matched?.color) return matched.color;
  return getDefaultStageColor(Math.max(0, (test.order || fallbackIndex + 1) - 1));
}

export const DEFAULT_STATUSES: StatusDefinition[] = [
  {
    key: 'not_started',
    label: 'لم يبدأ',
    shortLabel: 'مخطط',
    order: 1,
    aliases: ['not started', 'pending', 'open', 'planned', 'مخطط'],
  },
  {
    key: 'ready',
    label: 'جاهز للاختبار',
    shortLabel: 'جاهز',
    order: 2,
    aliases: ['ready', 'جاهز للتنفيذ'],
  },
  {
    key: 'in_progress',
    label: 'قيد التنفيذ',
    shortLabel: 'قيد التنفيذ',
    order: 3,
    aliases: ['in progress', 'in-progress', 'wip', 'ongoing', 'invited', 'تمت الدعوة'],
  },
  {
    key: 'passed',
    label: 'ناجح ومعتمد',
    shortLabel: 'معتمد',
    order: 4,
    aliases: ['passed', 'pass', 'approved', 'done', 'done - cxc signed', 'done - not signed', 'تم الفحص', 'مكتمل'],
  },
  {
    key: 'failed',
    label: 'راسب',
    shortLabel: 'راسب',
    order: 5,
    aliases: ['failed', 'fail', 'rejected', 'retest', 'إعادة فحص'],
  },
  {
    key: 'na',
    label: 'لا ينطبق',
    shortLabel: 'N/A',
    order: 6,
    aliases: ['n/a', 'na', 'not applicable', 'غير مطلوب', 'مستثنى'],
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
  invited: 'done',
  done: 'passed',
  passed: 'passed',
  failed: 'in_progress',
  retest: 'in_progress',
  na: 'not_started',
};

export const DEFAULT_COMPONENT_TYPES: ComponentTypeDef[] = [
  {
    id: 'panel',
    name: 'لوحة كهربائية',
    icon: 'panel',
    hasParent: false,
    isBulk: false,
    aliases: ['panel', 'board', 'db', 'mdb', 'smdb', 'lcp', 'cbs', 'mcc', 'pnl', 'لوحة', 'لوحة كهربائية'],
  },
  {
    id: 'cable',
    name: 'كيبل',
    icon: 'cable',
    hasParent: true,
    isBulk: false,
    aliases: ['cable', 'feeder', 'wire', 'cbl', 'cab', 'كيبل', 'كابل', 'كابلات'],
  },
  {
    id: 'device',
    name: 'جهاز / معدة',
    icon: 'device',
    hasParent: true,
    isBulk: false,
    aliases: ['device', 'equipment', 'charger', 'luminaire', 'sensor', 'fixture', 'جهاز', 'أجهزة', 'معدة', 'شاحن'],
  },
  {
    id: 'loop',
    name: 'دائرة / لوب',
    icon: 'loop',
    hasParent: true,
    isBulk: false,
    aliases: ['loop', 'circuit', 'ckt', 'cir', 'لوب', 'دائرة'],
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

/**
 * Editable default stage pipelines per component type:
 * - Panel: تركيب → Torque → Megger → Functional → ATP
 * - Cable: سحب → Megger → Continuity → Termination/Torque
 * - Device: تركيب → Functional → ATP
 */
export const DEFAULT_TEST_TEMPLATES: Record<string, TestTemplate[]> = {
  panel: [
    {
      id: 'pnl_install',
      name: 'تركيب',
      code: 'Install',
      order: 1,
      required: true,
      requiresPrevious: false,
      color: '#5856D6',
      defaultDurationDays: 2,
    },
    {
      id: 'pnl_torque',
      name: 'Torque',
      code: 'Torque',
      order: 2,
      required: true,
      requiresPrevious: true,
      color: '#007AFF',
      defaultDurationDays: 1,
    },
    {
      id: 'pnl_ir',
      name: 'Megger',
      code: 'IR',
      order: 3,
      required: true,
      requiresPrevious: true,
      color: '#32ADE6',
      defaultDurationDays: 2,
    },
    {
      id: 'pnl_func',
      name: 'Functional',
      code: 'Functional',
      order: 4,
      required: true,
      requiresPrevious: true,
      color: '#FF9500',
      defaultDurationDays: 2,
    },
    {
      id: 'pnl_atp',
      name: 'ATP',
      code: 'ATP',
      order: 5,
      required: true,
      requiresPrevious: true,
      color: '#34C759',
      defaultDurationDays: 2,
    },
  ],
  cable: [
    {
      id: 'cbl_pull',
      name: 'سحب',
      code: 'Pulling',
      order: 1,
      required: true,
      requiresPrevious: false,
      color: '#5856D6',
      defaultDurationDays: 2,
    },
    {
      id: 'cbl_megger',
      name: 'Megger',
      code: 'Megger',
      order: 2,
      required: true,
      requiresPrevious: true,
      color: '#007AFF',
      defaultDurationDays: 1,
    },
    {
      id: 'cbl_cont',
      name: 'Continuity',
      code: 'Continuity',
      order: 3,
      required: true,
      requiresPrevious: true,
      color: '#32ADE6',
      defaultDurationDays: 1,
    },
    {
      id: 'cbl_term',
      name: 'Termination/Torque',
      code: 'Termination',
      order: 4,
      required: true,
      requiresPrevious: true,
      color: '#34C759',
      defaultDurationDays: 1,
    },
  ],
  device: [
    {
      id: 'dev_install',
      name: 'تركيب',
      code: 'Install',
      order: 1,
      required: true,
      requiresPrevious: false,
      color: '#5856D6',
      defaultDurationDays: 2,
    },
    {
      id: 'dev_func',
      name: 'Functional',
      code: 'Functional',
      order: 2,
      required: true,
      requiresPrevious: true,
      color: '#FF9500',
      defaultDurationDays: 2,
    },
    {
      id: 'dev_atp',
      name: 'ATP',
      code: 'ATP',
      order: 3,
      required: true,
      requiresPrevious: true,
      color: '#34C759',
      defaultDurationDays: 1,
    },
  ],
  loop: [
    {
      id: 'loop_check',
      name: 'فحص استمرارية الدائرة',
      code: 'LoopCheck',
      order: 1,
      required: true,
      requiresPrevious: false,
      color: '#007AFF',
      defaultDurationDays: 2,
    },
    {
      id: 'loop_comm',
      name: 'اختبار الإشارة والتحكم',
      code: 'Signal',
      order: 2,
      required: true,
      requiresPrevious: true,
      color: '#34C759',
      defaultDurationDays: 2,
    },
  ],
  bulk: [
    {
      id: 'bulk_inspect',
      name: 'استلام الكميات المركبة',
      code: 'Inspection',
      order: 1,
      required: true,
      requiresPrevious: false,
      color: '#00C7BE',
      defaultDurationDays: 3,
    },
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
    cbl_pull: 'Pulling',
    cbl_megger: 'Megger',
    cbl_cont: 'Continuity',
    cbl_term: 'Termination',
    pnl_install: 'Install',
    pnl_torque: 'Torque',
    pnl_ir: 'Panel IR',
    pnl_func: 'Functional',
    pnl_atp: 'ATP',
    dev_install: 'Device Install',
    dev_func: 'Device Functional',
    dev_atp: 'Device ATP',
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
 * Creates a rich, authentic sample project demonstrating the 4-level hierarchy:
 * Project → System → Panel → Circuit → (Cable + Devices)
 * plus cross-system and intra-system dependencies and per-stage baseline dates.
 * Only loaded when the user explicitly clicks "تحميل مشروع تجريبي".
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
    note = '',
    plannedStart?: string,
    plannedFinish?: string
  ): ComponentTest => ({
    id: `t_${compCode}_${tpl.id}`,
    templateId: tpl.id,
    name: tpl.name,
    order: tpl.order,
    required: tpl.required,
    status,
    wirNumber,
    reviewCode,
    testDate,
    plannedStart,
    plannedFinish,
    color: tpl.color,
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
    description:
      'مشروع تجريبي يعرض الهيكل الكامل: مشروع ← نظام ← لوحة ← دائرة ← (كيبل + أجهزة) مع المراحل المقسّمة والجدول الزمني التفاعلي.',
    createdAt: now,
    updatedAt: now,
    schemaVersion: 2,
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
        'Pulling',
        'Megger',
        'Continuity',
        'Termination',
        'Install',
        'Torque',
        'Panel IR',
        'Functional',
        'ATP',
        'Device Install',
        'Device Functional',
        'Device ATP',
        'LoopCheck',
        'Signal',
        'Status',
        'WIR',
        'Review Code',
        'Test Date',
        'Planned Start',
        'Planned Finish',
        'Depends On',
        'Reading',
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
            actualStart: '2026-11-19',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 1 },
            tests: [
              makeTest('LCP-GF-01', panelTpls[0], 'passed', 'WIR-EL-101', 'A', '2026-11-20', 'مطابق للمخططات المعتمدة', '2026-11-18', '2026-11-21'),
              makeTest('LCP-GF-01', panelTpls[1], 'passed', 'WIR-EL-102', 'A', '2026-11-21', 'تم شد جميع القواطع بعزم مطابق', '2026-11-21', '2026-11-23'),
              makeTest('LCP-GF-01', panelTpls[2], 'passed', 'WIR-EL-104', 'A', '2026-11-23', 'قراءة العزل > 500 MΩ', '2026-11-23', '2026-11-26'),
              makeTest('LCP-GF-01', panelTpls[3], 'not_started', '', '', '', 'بانتظار اكتمال جميع كيبلات اللوحة', '2026-12-03', '2026-12-06'),
              makeTest('LCP-GF-01', panelTpls[4], 'not_started', '', '', '', '', '2026-12-06', '2026-12-08'),
            ],
          },
          {
            id: 'comp_loop_01',
            systemId: lcpSystemId,
            typeId: 'loop',
            code: 'LOOP-DALI-01',
            name: 'دائرة التحكم DALI — الجناح الشرقي',
            parentId: 'comp_lcp_01',
            parentCode: 'LCP-GF-01',
            loopId: 'LOOP-DALI-01',
            location: 'الجناح الشرقي — الدور الأرضي',
            plannedStart: '2026-11-22',
            plannedFinish: '2026-12-07',
            actualStart: '2026-11-23',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 5 },
            tests: [
              makeTest('LOOP-DALI-01', loopTpls[0], 'passed', 'WIR-EL-120', 'A', '2026-11-29', '64 عنوان مستجيب', '2026-11-28', '2026-12-01'),
              makeTest('LOOP-DALI-01', loopTpls[1], 'invited', 'WIR-EL-125', '', '2026-12-06', 'موعد الاختبار غداً 10 صباحاً', '2026-12-02', '2026-12-07'),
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
            loopId: 'LOOP-DALI-01',
            location: 'المسار الشرقي — الدور الأرضي',
            plannedStart: '2026-11-21',
            plannedFinish: '2026-11-26',
            actualStart: '2026-11-22',
            actualFinish: '2026-11-25',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 2 },
            tests: [
              makeTest('CBL-LCP-01', cableTpls[0], 'passed', 'WIR-EL-106', 'A', '2026-11-22', 'تم السحب بدون أضرار', '2026-11-21', '2026-11-23'),
              makeTest('CBL-LCP-01', cableTpls[1], 'passed', 'WIR-EL-108', 'A', '2026-11-24', '980 MΩ', '2026-11-23', '2026-11-24'),
              makeTest('CBL-LCP-01', cableTpls[2], 'passed', 'WIR-EL-108', 'A', '2026-11-24', 'استمرارية سليمة', '2026-11-24', '2026-11-25'),
              makeTest('CBL-LCP-01', cableTpls[3], 'passed', 'WIR-EL-110', 'A', '2026-11-25', 'شد بعزم مطابق', '2026-11-25', '2026-11-26'),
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
            loopId: 'LOOP-DALI-01',
            location: 'الممر الشمالي — الدور الأرضي',
            plannedStart: '2026-11-24',
            plannedFinish: '2026-12-06',
            actualStart: '2026-11-25',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 3 },
            tests: [
              makeTest('CBL-LCP-02', cableTpls[0], 'passed', 'WIR-EL-109', 'A', '2026-11-25', '', '2026-11-24', '2026-11-26'),
              makeTest('CBL-LCP-02', cableTpls[1], 'passed', 'WIR-EL-111', 'A', '2026-11-26', '850 MΩ', '2026-11-26', '2026-11-29'),
              makeTest('CBL-LCP-02', cableTpls[2], 'passed', 'WIR-EL-111', 'A', '2026-11-28', '', '2026-11-29', '2026-12-02'),
              makeTest('CBL-LCP-02', cableTpls[3], 'ready', '', '', '', 'جاهز لدعوة الاستشاري', '2026-12-02', '2026-12-06'),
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
            loopId: 'CKT-LOBBY-02',
            location: 'البهو الرئيسي',
            plannedStart: '2026-11-25',
            plannedFinish: '2026-12-03',
            actualStart: '2026-11-26',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 4 },
            tests: [
              makeTest('CBL-LCP-03', cableTpls[0], 'passed', 'WIR-EL-113', 'A', '2026-11-26', '', '2026-11-25', '2026-11-27'),
              makeTest('CBL-LCP-03', cableTpls[1], 'failed', 'WIR-EL-115', 'C', '2026-11-28', 'قراءة عزل منخفضة 1.8 MΩ — يلزم فحص العزل وإعادة الاختبار', '2026-11-27', '2026-11-29'),
              makeTest('CBL-LCP-03', cableTpls[2], 'not_started', '', '', '', '', '2026-11-29', '2026-12-01'),
              makeTest('CBL-LCP-03', cableTpls[3], 'not_started', '', '', '', '', '2026-12-01', '2026-12-03'),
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
              makeTest('SENS-OCC-01', deviceTpls[0], 'passed', 'WIR-EL-121', 'A', '2026-11-29', '', '2026-11-29', '2026-12-02'),
              makeTest('SENS-OCC-01', deviceTpls[1], 'ready', '', '', '', 'بانتظار الدعوة', '2026-12-02', '2026-12-05'),
              makeTest('SENS-OCC-01', deviceTpls[2], 'not_started', '', '', '', '', '2026-12-05', '2026-12-08'),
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
              makeTest('BULK-TRAY-01', bulkTpls[0], 'done', 'WIR-EL-118', 'B', '2026-11-27', 'تم استلام 320م — متبقي قطاع الممر الغربي', '2026-11-18', '2026-12-09'),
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
            id: 'comp_evc_pnl_01',
            systemId: evcSystemId,
            typeId: 'panel',
            code: 'DB-EVC-B1',
            name: 'لوحة توزيع شواحن المركبات — القبو B1',
            parentId: null,
            location: 'غرفة الكهرباء B1-02',
            plannedStart: '2026-12-01',
            plannedFinish: '2026-12-15',
            actualStart: '2026-12-01',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 12 },
            tests: [
              makeTest('DB-EVC-B1', panelTpls[0], 'passed', 'WIR-EL-200', 'A', '2026-12-01', '', '2026-12-01', '2026-12-03'),
              makeTest('DB-EVC-B1', panelTpls[1], 'passed', 'WIR-EL-200', 'A', '2026-12-02', '', '2026-12-03', '2026-12-05'),
              makeTest('DB-EVC-B1', panelTpls[2], 'ready', '', '', '', '', '2026-12-05', '2026-12-08'),
              makeTest('DB-EVC-B1', panelTpls[3], 'not_started', '', '', '', '', '2026-12-08', '2026-12-12'),
              makeTest('DB-EVC-B1', panelTpls[4], 'not_started', '', '', '', '', '2026-12-12', '2026-12-15'),
            ],
          },
          {
            id: 'comp_cbl_04',
            systemId: evcSystemId,
            typeId: 'cable',
            code: 'CBL-EVC-01',
            name: 'كيبل تغذية شاحن #1 — 5×10mm²',
            parentId: 'comp_evc_pnl_01',
            parentCode: 'DB-EVC-B1',
            loopId: 'CKT-EVC-01',
            location: 'مواقف القبو B1 — صف A',
            plannedStart: '2026-12-01',
            plannedFinish: '2026-12-11',
            actualStart: '2026-12-01',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 8 },
            tests: [
              makeTest('CBL-EVC-01', cableTpls[0], 'passed', 'WIR-EL-201', 'A', '2026-12-01', '', '2026-12-01', '2026-12-03'),
              makeTest('CBL-EVC-01', cableTpls[1], 'passed', 'WIR-EL-201', 'A', '2026-12-02', '1.2 GΩ', '2026-12-03', '2026-12-05'),
              makeTest('CBL-EVC-01', cableTpls[2], 'ready', '', '', '', '', '2026-12-05', '2026-12-08'),
              makeTest('CBL-EVC-01', cableTpls[3], 'not_started', '', '', '', '', '2026-12-08', '2026-12-11'),
            ],
          },
          {
            id: 'comp_cbl_05',
            systemId: evcSystemId,
            typeId: 'cable',
            code: 'CBL-EVC-02',
            name: 'كيبل تغذية شاحن #2 — 5×10mm²',
            parentId: 'comp_evc_pnl_01',
            parentCode: 'DB-EVC-B1',
            loopId: 'CKT-EVC-02',
            location: 'مواقف القبو B1 — صف A',
            plannedStart: '2026-12-01',
            plannedFinish: '2026-12-12',
            actualStart: '2026-12-02',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 9 },
            tests: [
              makeTest('CBL-EVC-02', cableTpls[0], 'passed', 'WIR-EL-202', 'A', '2026-12-01', '', '2026-12-01', '2026-12-03'),
              makeTest('CBL-EVC-02', cableTpls[1], 'retest', 'WIR-EL-203', 'D', '2026-12-02', 'ملاحظة الاستشاري: إعادة الفحص بعد تجفيف الصندوق', '2026-12-03', '2026-12-06'),
              makeTest('CBL-EVC-02', cableTpls[2], 'not_started', '', '', '', '', '2026-12-06', '2026-12-09'),
              makeTest('CBL-EVC-02', cableTpls[3], 'not_started', '', '', '', '', '2026-12-09', '2026-12-12'),
            ],
          },
          {
            id: 'comp_dev_02',
            systemId: evcSystemId,
            typeId: 'device',
            code: 'EVC-CHG-01',
            name: 'شاحن مركبات 22kW AC — موقف A-01',
            parentId: 'comp_evc_pnl_01',
            parentCode: 'DB-EVC-B1',
            loopId: 'CKT-EVC-01',
            location: 'مواقف القبو B1 — موقف A-01',
            plannedStart: '2026-12-03',
            plannedFinish: '2026-12-16',
            actualStart: '2026-12-03',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 10 },
            tests: [
              makeTest('EVC-CHG-01', deviceTpls[0], 'passed', 'WIR-EL-205', 'A', '2026-12-03', '', '2026-12-03', '2026-12-07'),
              makeTest('EVC-CHG-01', deviceTpls[1], 'not_started', '', '', '', 'بانتظار اكتمال نظام LCP واختبارات الكيبل', '2026-12-11', '2026-12-14'),
              makeTest('EVC-CHG-01', deviceTpls[2], 'not_started', '', '', '', '', '2026-12-14', '2026-12-16'),
            ],
          },
          {
            id: 'comp_dev_03',
            systemId: evcSystemId,
            typeId: 'device',
            code: 'EVC-CHG-02',
            name: 'شاحن مركبات 22kW AC — موقف A-02',
            parentId: 'comp_evc_pnl_01',
            parentCode: 'DB-EVC-B1',
            loopId: 'CKT-EVC-02',
            location: 'مواقف القبو B1 — موقف A-02',
            plannedStart: '2026-12-05',
            plannedFinish: '2026-12-18',
            rowRef: { sheetName: 'Electrical_QAQC', rowIndex: 11 },
            tests: [
              makeTest('EVC-CHG-02', deviceTpls[0], 'ready', '', '', '', '', '2026-12-05', '2026-12-10'),
              makeTest('EVC-CHG-02', deviceTpls[1], 'not_started', '', '', '', '', '2026-12-12', '2026-12-15'),
              makeTest('EVC-CHG-02', deviceTpls[2], 'not_started', '', '', '', '', '2026-12-15', '2026-12-18'),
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
          label: 'LCP-GF-01 — Functional',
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
      {
        id: 'dep_fs_cbl_to_dev_evc1',
        from: {
          kind: 'test',
          systemId: evcSystemId,
          componentId: 'comp_dev_02',
          testId: 't_EVC-CHG-01_dev_func',
          testTemplateId: 'dev_func',
          label: 'EVC-CHG-01 — Functional',
        },
        to: {
          kind: 'test',
          systemId: evcSystemId,
          componentId: 'comp_cbl_04',
          testId: 't_CBL-EVC-01_cbl_term',
          testTemplateId: 'cbl_term',
          label: 'CBL-EVC-01 — Termination/Torque',
        },
        kind: 'blocking',
        note: 'الاختبار الوظيفي للشاحن يبدأ بعد اعتماد Termination/Torque للكيبل المغذي',
        source: 'manual',
      },
    ],
  };

  return project;
}
