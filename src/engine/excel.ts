import * as XLSX from 'xlsx';
import {
  ComponentItem,
  ComponentTest,
  ComponentTypeDef,
  DependencyRule,
  ExcelColumnMapping,
  Project,
  ProjectSetup,
  ReviewCode,
  SystemItem,
  TestStatus,
} from '../types';
import {
  createSampleProject,
  generateId,
  getDefaultStageColor,
  STATUS_LABEL_MAP,
} from '../defaults';
import { evaluateProject, wouldCreateCycle } from './dependencies';
import { inferComponentTypeFromText } from './hierarchy';

export interface ParsedWorkbookInfo {
  sheetNames: string[];
  workbook: XLSX.WorkBook;
}

export interface UnmappedRowIssue {
  rowIndex: number; // 1-based Excel row number for human display
  code: string;
  rawName: string;
  reason: string;
}

export interface DiscoveredDependencyPreview {
  fromCode: string;
  toCode: string;
  scope: 'system' | 'component';
  wouldCycle: boolean;
  alreadyExists: boolean;
}

export interface InferredTypePreviewRow {
  rowIndex: number;
  code: string;
  name: string;
  typeId: string;
  typeName: string;
}

export interface ImportPreviewResult {
  sheetName: string;
  headers: string[];
  totalDataRows: number;
  systemsCount: number;
  componentsCount: number;
  addedCount: number;
  updatedCount: number;
  unchangedCount: number;
  inferredTypeCount: number;
  inferredRows: InferredTypePreviewRow[];
  unmappedRows: UnmappedRowIssue[];
  discoveredDependencies: DiscoveredDependencyPreview[];
  previewSystems: { code: string; name: string; count: number }[];
}

export interface ExternalDiffSummary {
  addedCodes: string[];
  modifiedCodes: string[];
  totalExternalRows: number;
  lastModified: number;
}

// --- Parsing & Normalization Helpers ---

export function readWorkbookFromBuffer(buffer: ArrayBuffer): ParsedWorkbookInfo {
  const workbook = XLSX.read(buffer, {
    type: 'array',
    cellDates: true,
    cellStyles: true,
  });
  return {
    sheetNames: workbook.SheetNames,
    workbook,
  };
}

export function getSheetRawMatrix(workbook: XLSX.WorkBook, sheetName: string): unknown[][] {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) return [];
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    raw: false,
  });
}

export function getSheetHeaders(workbook: XLSX.WorkBook, sheetName: string): string[] {
  const matrix = getSheetRawMatrix(workbook, sheetName);
  if (matrix.length === 0) return [];
  return matrix[0].map((cell) => String(cell ?? '').trim());
}

function normalizeHeader(str: string): string {
  return str
    .toLowerCase()
    .replace(/[_\-/.()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const FIELD_HEADER_PATTERNS: Record<Exclude<keyof ExcelColumnMapping, 'testColumns'>, string[]> = {
  system: ['system', 'sys', 'system code', 'النظام', 'رمز النظام', 'اسم النظام'],
  type: ['type', 'item type', 'category', 'component type', 'النوع', 'نوع العنصر', 'الفئة'],
  code: ['tag/code', 'tag', 'code', 'tag no', 'item code', 'asset id', 'id', 'الكود', 'الرمز', 'التاج'],
  name: ['name', 'description', 'desc', 'title', 'item name', 'الاسم', 'الوصف'],
  parent: ['fed from', 'parent', 'fed_from', 'parent code', 'panel', 'source', 'الأب', 'مصدر التغذية', 'اللوحة المغذية'],
  loop: ['loop', 'loop id', 'circuit', 'اللوب', 'الدائرة'],
  location: ['location', 'area', 'room', 'zone', 'floor', 'الموقع', 'الغرفة', 'الدور'],
  qty: ['qty', 'planned qty', 'planned', 'quantity', 'الكمية', 'الكمية المخططة'],
  installedQty: ['installed qty', 'installed', 'المنفذ', 'الكمية المنفذة'],
  testedQty: ['tested qty', 'tested', 'المختبر', 'الكمية المختبرة'],
  unit: ['unit', 'uom', 'الوحدة'],
  status: ['status', 'overall status', 'test status', 'الحالة'],
  wir: ['wir', 'wir no', 'wir number', 'rfia', 'رقم wir', 'رقم الدعوة'],
  reviewCode: ['review code', 'code review', 'rev code', 'كود المراجعة', 'التقييم'],
  testDate: ['test date', 'date', 'inspection date', 'تاريخ الاختبار', 'التاريخ'],
  plannedStart: ['planned start', 'start date', 'baseline start', 'start', 'تاريخ البداية', 'البداية المخططة'],
  plannedFinish: ['planned finish', 'finish date', 'end date', 'baseline finish', 'finish', 'تاريخ النهاية', 'النهاية المخططة'],
  dependsOn: ['depends on', 'dependency', 'dependencies', 'prerequisite', 'يعتمد على', 'الارتباط'],
  note: ['note', 'notes', 'remarks', 'comment', 'comments', 'ملاحظات', 'ملاحظة'],
  reading: ['reading', 'test reading', 'measurement', 'value', 'القراءة', 'قراءة الفحص'],
};

export function autoDetectMapping(headers: string[], setup: ProjectSetup): ExcelColumnMapping {
  const normalizedHeaders = headers.map((h) => ({ raw: h, norm: normalizeHeader(h) }));

  const findMatch = (patterns: string[], fallback = ''): string => {
    // 1. Exact match
    for (const p of patterns) {
      const exact = normalizedHeaders.find((h) => h.norm === p);
      if (exact) return exact.raw;
    }
    // 2. Partial contains match
    for (const p of patterns) {
      if (p.length < 3) continue;
      const partial = normalizedHeaders.find((h) => h.norm.includes(p));
      if (partial) return partial.raw;
    }
    return fallback;
  };

  const hasWholeToken = (haystack: string, needle: string): boolean => {
    if (!needle) return false;
    const tokens = haystack.split(' ').filter(Boolean);
    const needleTokens = needle.split(' ').filter(Boolean);
    if (needleTokens.length === 1) {
      return tokens.includes(needleTokens[0]);
    }
    return haystack === needle || ` ${haystack} `.includes(` ${needle} `);
  };

  const testColumns: Record<string, string> = {};
  for (const templates of Object.values(setup.testTemplates)) {
    for (const tpl of templates) {
      const codeNorm = normalizeHeader(tpl.code);
      const nameNorm = normalizeHeader(tpl.name);
      const match =
        normalizedHeaders.find((h) => h.norm === codeNorm || h.norm === nameNorm) ??
        normalizedHeaders.find(
          (h) =>
            (codeNorm.length >= 2 && hasWholeToken(h.norm, codeNorm)) ||
            (nameNorm.length >= 4 && hasWholeToken(h.norm, nameNorm))
        );
      if (match) {
        testColumns[tpl.id] = match.raw;
      }
    }
  }

  return {
    system: findMatch(FIELD_HEADER_PATTERNS.system, setup.mapping.system),
    type: findMatch(FIELD_HEADER_PATTERNS.type, setup.mapping.type),
    code: findMatch(FIELD_HEADER_PATTERNS.code, setup.mapping.code),
    name: findMatch(FIELD_HEADER_PATTERNS.name, setup.mapping.name),
    parent: findMatch(FIELD_HEADER_PATTERNS.parent, setup.mapping.parent),
    loop: findMatch(FIELD_HEADER_PATTERNS.loop, setup.mapping.loop),
    location: findMatch(FIELD_HEADER_PATTERNS.location, setup.mapping.location),
    qty: findMatch(FIELD_HEADER_PATTERNS.qty, setup.mapping.qty),
    installedQty: findMatch(FIELD_HEADER_PATTERNS.installedQty, setup.mapping.installedQty),
    testedQty: findMatch(FIELD_HEADER_PATTERNS.testedQty, setup.mapping.testedQty),
    unit: findMatch(FIELD_HEADER_PATTERNS.unit, setup.mapping.unit),
    status: findMatch(FIELD_HEADER_PATTERNS.status, setup.mapping.status),
    wir: findMatch(FIELD_HEADER_PATTERNS.wir, setup.mapping.wir),
    reviewCode: findMatch(FIELD_HEADER_PATTERNS.reviewCode, setup.mapping.reviewCode),
    testDate: findMatch(FIELD_HEADER_PATTERNS.testDate, setup.mapping.testDate),
    plannedStart: findMatch(FIELD_HEADER_PATTERNS.plannedStart, setup.mapping.plannedStart || 'Planned Start'),
    plannedFinish: findMatch(FIELD_HEADER_PATTERNS.plannedFinish, setup.mapping.plannedFinish || 'Planned Finish'),
    dependsOn: findMatch(FIELD_HEADER_PATTERNS.dependsOn, setup.mapping.dependsOn),
    note: findMatch(FIELD_HEADER_PATTERNS.note, setup.mapping.note),
    reading: findMatch(FIELD_HEADER_PATTERNS.reading, setup.mapping.reading || 'Reading'),
    testColumns,
  };
}

export function parseStatusWithSub(
  raw: unknown,
  setup?: ProjectSetup
): { status: TestStatus; subStatus?: string } {
  const rawStr = String(raw ?? '').trim();
  const s = rawStr.toLowerCase();
  if (!s) return { status: 'not_started' };

  // 1. Check project setup status table aliases first
  if (setup?.statuses) {
    for (const def of setup.statuses) {
      const labelLower = def.label.trim().toLowerCase();
      const shortLower = def.shortLabel.trim().toLowerCase();
      const aliases = (def.aliases ?? []).map((a) => a.trim().toLowerCase());
      if (s === def.key || s === labelLower || s === shortLower || aliases.includes(s)) {
        const needsSub =
          s.startsWith('done') ||
          s === 'تم الفحص' ||
          s === 'retest' ||
          s === 'invited' ||
          s === 'تمت الدعوة';
        return {
          status: def.key,
          subStatus: needsSub ? rawStr : undefined,
        };
      }
    }
  }

  // 2. Prefix/variant fallback for Done - ... (e.g. Done - CxC Signed, Done - Not Signed)
  if (s.startsWith('done') || s === 'تم الفحص' || s === 'tested' || s === 'inspected' || s === 'منفذ') {
    return { status: 'passed', subStatus: rawStr };
  }
  if (['passed', 'pass', 'ok', 'approved', 'complete', 'completed', 'ناجح', 'معتمد', 'مكتمل', '✓'].includes(s)) {
    return { status: 'passed' };
  }
  if (['retest', 're-test', 'reinspection', 'إعادة فحص', 'اعادة فحص', 'إعادة'].includes(s)) {
    return { status: 'failed', subStatus: rawStr };
  }
  if (['failed', 'fail', 'rejected', 'ncr', 'راسب', 'مرفوض', 'فشل'].includes(s)) {
    return { status: 'failed' };
  }
  if (['invited', 'wir', 'submitted', 'مدعو', 'تمت الدعوة'].includes(s)) {
    return { status: 'in_progress', subStatus: rawStr };
  }
  if (['na', 'n/a', 'not applicable', 'لا ينطبق', 'غير مطلوب', 'مستثنى'].includes(s)) {
    return { status: 'na' };
  }
  if (['in progress', 'in_progress', 'in-progress', 'wip', 'ongoing', 'قيد التنفيذ', 'جاري', 'تحت التنفيذ'].includes(s)) {
    return { status: 'in_progress' };
  }
  if (['ready', 'جاهز', 'جاهز للتنفيذ'].includes(s)) {
    return { status: 'ready' };
  }
  return { status: 'not_started' };
}

export function parseStatusValue(raw: unknown, setup?: ProjectSetup): TestStatus {
  return parseStatusWithSub(raw, setup).status;
}

export function formatStatusForExcel(status: TestStatus): string {
  switch (status) {
    case 'passed':
      return 'Passed';
    case 'failed':
      return 'Failed';
    case 'retest':
      return 'Retest';
    case 'invited':
      return 'Invited';
    case 'done':
      return 'Done';
    case 'in_progress':
      return 'In Progress';
    case 'na':
      return 'N/A';
    case 'ready':
      return 'Ready';
    default:
      return 'Not Started';
  }
}

export function parseReviewCode(raw: unknown): ReviewCode {
  const s = String(raw ?? '').trim().toUpperCase();
  if (s === 'A' || s === 'B' || s === 'C' || s === 'D') return s;
  if (s.startsWith('CODE ')) {
    const c = s.replace('CODE ', '').trim();
    if (c === 'A' || c === 'B' || c === 'C' || c === 'D') return c;
  }
  return '';
}

function matchComponentType(
  rawType: string,
  code: string,
  name: string,
  types: ComponentTypeDef[],
  overrideTypeId?: string
): { typeDef: ComponentTypeDef; wasInferred: boolean } {
  if (overrideTypeId) {
    const overridden = types.find((t) => t.id === overrideTypeId);
    if (overridden) return { typeDef: overridden, wasInferred: false };
  }
  const norm = rawType.trim().toLowerCase();
  if (norm) {
    const exact = types.find(
      (t) =>
        t.id.toLowerCase() === norm ||
        t.name.toLowerCase() === norm ||
        t.aliases.some((a) => a.toLowerCase() === norm)
    );
    if (exact) return { typeDef: exact, wasInferred: false };
    const partial = types.find(
      (t) =>
        t.name.toLowerCase().includes(norm) ||
        t.aliases.some((a) => norm.includes(a.toLowerCase()))
    );
    if (partial) return { typeDef: partial, wasInferred: false };
  }
  // Automatically infer panel / cable / device / loop / bulk from code & name when Type is blank or unrecognized
  const inferred = inferComponentTypeFromText(code, name, types);
  return { typeDef: inferred.typeDef, wasInferred: true };
}

function parseNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  const cleaned = String(val ?? '').replace(/[^\d.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function formatDateCell(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  const str = String(val).trim();
  if (!str) return '';
  if (/^\d{4}-\d{2}-\d{2}/.test(str)) return str.slice(0, 10);
  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return str;
}

// --- Row Extractor ---

interface ExtractedRow {
  rowIndex: number; // 0-based index in matrix (1 = first data row)
  systemCode: string;
  systemName: string;
  typeDef: ComponentTypeDef;
  typeWasInferred: boolean;
  code: string;
  name: string;
  parentCode: string;
  loopId: string;
  location: string;
  plannedQty: number;
  installedQty: number;
  testedQty: number;
  unit: string;
  overallStatus: TestStatus;
  overallSubStatus?: string;
  wirNumber: string;
  reviewCode: ReviewCode;
  testDate: string;
  plannedStart: string;
  plannedFinish: string;
  dependsOnRaw: string;
  note: string;
  reading?: string;
  testCellValues: Record<string, TestStatus>;
  testSubValues: Record<string, string>;
}

function extractRowsFromSheet(
  workbook: XLSX.WorkBook,
  sheetName: string,
  mapping: ExcelColumnMapping,
  setup: ProjectSetup,
  typeOverrides?: Record<string, string>
): {
  headers: string[];
  rows: ExtractedRow[];
  unmappedRows: UnmappedRowIssue[];
} {
  const matrix = getSheetRawMatrix(workbook, sheetName);
  if (matrix.length === 0) {
    return { headers: [], rows: [], unmappedRows: [] };
  }

  const headers = matrix[0].map((h) => String(h ?? '').trim());
  const colIdx = (headerName: string): number => {
    if (!headerName) return -1;
    return headers.findIndex((h) => h.trim().toLowerCase() === headerName.trim().toLowerCase());
  };

  const idxSystem = colIdx(mapping.system);
  const idxType = colIdx(mapping.type);
  const idxCode = colIdx(mapping.code);
  const idxName = colIdx(mapping.name);
  const idxParent = colIdx(mapping.parent);
  const idxLoop = colIdx(mapping.loop);
  const idxLocation = colIdx(mapping.location);
  const idxQty = colIdx(mapping.qty);
  const idxInstalled = colIdx(mapping.installedQty);
  const idxTested = colIdx(mapping.testedQty);
  const idxUnit = colIdx(mapping.unit);
  const idxStatus = colIdx(mapping.status);
  const idxWir = colIdx(mapping.wir);
  const idxReview = colIdx(mapping.reviewCode);
  const idxDate = colIdx(mapping.testDate);
  const idxPlannedStart = colIdx(mapping.plannedStart);
  const idxPlannedFinish = colIdx(mapping.plannedFinish);
  const idxDepends = colIdx(mapping.dependsOn);
  const idxNote = colIdx(mapping.note);
  const idxReading = colIdx(mapping.reading || 'Reading');

  const testColIndices: Record<string, number> = {};
  for (const [tplId, colHeader] of Object.entries(mapping.testColumns)) {
    const idx = colIdx(colHeader);
    if (idx >= 0) testColIndices[tplId] = idx;
  }

  const rows: ExtractedRow[] = [];
  const unmappedRows: UnmappedRowIssue[] = [];
  const seenCodes = new Set<string>();

  for (let r = 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.every((c) => String(c ?? '').trim() === '')) {
      continue; // Completely blank trailing row
    }

    const getCell = (idx: number) => (idx >= 0 && idx < row.length ? String(row[idx] ?? '').trim() : '');

    const code = getCell(idxCode);
    const name = getCell(idxName);
    const rawSystem = getCell(idxSystem);
    const rawType = getCell(idxType);

    if (!code) {
      unmappedRows.push({
        rowIndex: r + 1,
        code: '—',
        rawName: name || rawSystem || 'صف بدون كود',
        reason: 'عمود الكود (Tag/Code) فارغ — لا يمكن ربط الصف بدون معرف فريد',
      });
      continue;
    }

    const normCode = code.toUpperCase();
    if (seenCodes.has(normCode)) {
      unmappedRows.push({
        rowIndex: r + 1,
        code,
        rawName: name || code,
        reason: 'كود مكرر داخل نفس الشيت — تم اعتماد أول ظهور لمنع التكرار',
      });
      continue;
    }
    seenCodes.add(normCode);

    if (!rawSystem) {
      unmappedRows.push({
        rowIndex: r + 1,
        code,
        rawName: name || code,
        reason: 'عمود النظام (System) فارغ — سيتم وضعه في نظام "عام" إن لم يُحدد',
      });
    }

    // Keep full hyphenated system codes like LV-CBL intact; only split on em-dash or colon
    const systemCode = (rawSystem || 'GENERAL').split(/[—:]/)[0].trim().toUpperCase() || 'GENERAL';
    const systemName = rawSystem || 'نظام عام';
    const { typeDef, wasInferred } = matchComponentType(
      rawType,
      code,
      name,
      setup.types,
      typeOverrides?.[normCode]
    );

    const testCellValues: Record<string, TestStatus> = {};
    const testSubValues: Record<string, string> = {};
    for (const [tplId, idx] of Object.entries(testColIndices)) {
      const val = getCell(idx);
      if (val) {
        const parsed = parseStatusWithSub(val, setup);
        testCellValues[tplId] = parsed.status;
        if (parsed.subStatus) testSubValues[tplId] = parsed.subStatus;
      }
    }
    const overallParsed = parseStatusWithSub(getCell(idxStatus), setup);

    rows.push({
      rowIndex: r,
      systemCode,
      systemName,
      typeDef,
      typeWasInferred: wasInferred,
      code,
      name: name || code,
      parentCode: getCell(idxParent),
      loopId: getCell(idxLoop),
      location: getCell(idxLocation),
      plannedQty: parseNumber(getCell(idxQty)),
      installedQty: parseNumber(getCell(idxInstalled)),
      testedQty: parseNumber(getCell(idxTested)),
      unit: getCell(idxUnit) || typeDef.defaultUnit || setup.bulkConfig.defaultUnit || 'م',
      overallStatus: overallParsed.status,
      overallSubStatus: overallParsed.subStatus,
      wirNumber: getCell(idxWir),
      reviewCode: parseReviewCode(getCell(idxReview)),
      testDate: formatDateCell(getCell(idxDate)),
      plannedStart: formatDateCell(getCell(idxPlannedStart)),
      plannedFinish: formatDateCell(getCell(idxPlannedFinish)),
      dependsOnRaw: getCell(idxDepends),
      note: getCell(idxNote),
      reading: getCell(idxReading),
      testCellValues,
      testSubValues,
    });
  }

  // Flag broken parent references as soft warnings in unmappedRows
  const allValidCodes = new Set(rows.map((r) => r.code.toUpperCase()));
  for (const r of rows) {
    if (r.parentCode && !allValidCodes.has(r.parentCode.toUpperCase())) {
      unmappedRows.push({
        rowIndex: r.rowIndex + 1,
        code: r.code,
        rawName: r.name,
        reason: `الأب «${r.parentCode}» غير موجود في هذا الشيت — سيُعرض العنصر في المستوى الأعلى`,
      });
    }
  }

  return { headers, rows, unmappedRows };
}

// --- Preview Import ---

export function previewExcelImport(
  workbook: XLSX.WorkBook,
  sheetName: string,
  mapping: ExcelColumnMapping,
  project: Project,
  typeOverrides?: Record<string, string>
): ImportPreviewResult {
  const { headers, rows, unmappedRows } = extractRowsFromSheet(
    workbook,
    sheetName,
    mapping,
    project.setup,
    typeOverrides
  );

  const existingByCode = new Map<string, ComponentItem>();
  for (const sys of project.systems) {
    for (const comp of sys.components) {
      existingByCode.set(comp.code.toUpperCase(), comp);
    }
  }

  const systemsAgg = new Map<string, { code: string; name: string; count: number }>();
  let addedCount = 0;
  let updatedCount = 0;
  let unchangedCount = 0;

  for (const row of rows) {
    const existingSys = systemsAgg.get(row.systemCode);
    if (existingSys) {
      existingSys.count += 1;
    } else {
      systemsAgg.set(row.systemCode, {
        code: row.systemCode,
        name: row.systemName,
        count: 1,
      });
    }

    const existing = existingByCode.get(row.code.toUpperCase());
    if (!existing) {
      addedCount += 1;
    } else if (
      existing.name !== row.name ||
      existing.location !== row.location ||
      (existing.qty?.planned ?? 0) !== row.plannedQty
    ) {
      updatedCount += 1;
    } else {
      unchangedCount += 1;
    }
  }

  // Discover dependencies from Depends On column
  const discoveredDependencies: DiscoveredDependencyPreview[] = [];
  const systemCodes = new Set(systemsAgg.keys());
  const compCodes = new Set(rows.map((r) => r.code.toUpperCase()));
  const seenDepPairs = new Set<string>();

  for (const row of rows) {
    if (!row.dependsOnRaw) continue;
    const tokens = row.dependsOnRaw
      .split(/[,;،|]/)
      .map((t) => t.trim())
      .filter(Boolean);

    for (const rawToken of tokens) {
      const cleanToken = rawToken.replace(/^sys:/i, '').trim().toUpperCase();
      const isSysDep = systemCodes.has(cleanToken) && cleanToken !== row.systemCode;
      const isCompDep = compCodes.has(cleanToken) && cleanToken !== row.code.toUpperCase();

      if (isSysDep) {
        const pairKey = `SYS:${row.systemCode}->${cleanToken}`;
        if (!seenDepPairs.has(pairKey)) {
          seenDepPairs.add(pairKey);
          discoveredDependencies.push({
            fromCode: row.systemCode,
            toCode: cleanToken,
            scope: 'system',
            wouldCycle: false,
            alreadyExists: false,
          });
        }
      } else if (isCompDep) {
        const pairKey = `COMP:${row.code.toUpperCase()}->${cleanToken}`;
        if (!seenDepPairs.has(pairKey)) {
          seenDepPairs.add(pairKey);
          discoveredDependencies.push({
            fromCode: row.code,
            toCode: cleanToken,
            scope: 'component',
            wouldCycle: false,
            alreadyExists: false,
          });
        }
      }
    }
  }

  const inferredAll = rows.filter((r) => r.typeWasInferred || Boolean(typeOverrides?.[r.code.toUpperCase()]));
  const inferredRows: InferredTypePreviewRow[] = inferredAll.slice(0, 40).map((r) => ({
    rowIndex: r.rowIndex + 1,
    code: r.code,
    name: r.name,
    typeId: r.typeDef.id,
    typeName: r.typeDef.name,
  }));

  return {
    sheetName,
    headers,
    totalDataRows: rows.length,
    systemsCount: systemsAgg.size,
    componentsCount: rows.length,
    addedCount,
    updatedCount,
    unchangedCount,
    inferredTypeCount: inferredAll.length,
    inferredRows,
    unmappedRows,
    discoveredDependencies,
    previewSystems: Array.from(systemsAgg.values()),
  };
}

// --- Smart Merge Import (By Code, Zero Duplicates) ---

export function mergeImportIntoProject(
  project: Project,
  workbook: XLSX.WorkBook,
  sheetName: string,
  mapping: ExcelColumnMapping,
  fileMeta: {
    fileName: string;
    lastModified: number;
    mode: 'fs_api' | 'manual_upload' | 'demo';
  },
  typeOverrides?: Record<string, string>
): { project: Project; stats: { added: number; updated: number; depsAdded: number } } {
  const { headers, rows } = extractRowsFromSheet(
    workbook,
    sheetName,
    mapping,
    project.setup,
    typeOverrides
  );

  const nextProject: Project = structuredClone(project);
  nextProject.setup.mapping = structuredClone(mapping);

  // Index existing systems & components by uppercase code
  const sysByCode = new Map<string, SystemItem>();
  const compByCode = new Map<string, ComponentItem>();

  for (const sys of nextProject.systems) {
    sysByCode.set(sys.code.toUpperCase(), sys);
    for (const comp of sys.components) {
      compByCode.set(comp.code.toUpperCase(), comp);
    }
  }

  let added = 0;
  let updated = 0;

  for (const row of rows) {
    let sys = sysByCode.get(row.systemCode.toUpperCase());
    if (!sys) {
      sys = {
        id: generateId('sys'),
        code: row.systemCode,
        name: row.systemName,
        components: [],
      };
      nextProject.systems.push(sys);
      sysByCode.set(row.systemCode.toUpperCase(), sys);
    }

    const templates = nextProject.setup.testTemplates[row.typeDef.id] ?? [];
    const existing = compByCode.get(row.code.toUpperCase());

    if (existing) {
      updated += 1;
      existing.name = row.name || existing.name;
      existing.typeId = row.typeDef.id;
      existing.parentCode = row.parentCode || existing.parentCode;
      existing.loopId = row.loopId || existing.loopId;
      existing.location = row.location || existing.location;
      if (row.plannedStart) existing.plannedStart = row.plannedStart;
      if (row.plannedFinish) existing.plannedFinish = row.plannedFinish;
      existing.rowRef = { sheetName, rowIndex: row.rowIndex };

      if (row.typeDef.isBulk || row.plannedQty > 0) {
        existing.qty = {
          unit: row.unit,
          planned: row.plannedQty || existing.qty?.planned || 0,
          installed: row.installedQty || existing.qty?.installed || 0,
          tested: row.testedQty || existing.qty?.tested || 0,
        };
      }

      // Sync test statuses from explicit Excel test columns without erasing local history
      for (const tpl of templates) {
        const foundTest = existing.tests.find((t) => t.templateId === tpl.id);
        const excelTestStatus = row.testCellValues[tpl.id];
        const excelSubStatus = row.testSubValues[tpl.id];
        let targetTest: ComponentTest;
        if (!foundTest) {
          targetTest = {
            id: generateId('tst'),
            templateId: tpl.id,
            name: tpl.name,
            order: tpl.order,
            required: tpl.required,
            status: excelTestStatus ?? 'not_started',
            subStatus: excelSubStatus,
            wirNumber: row.wirNumber,
            reviewCode: row.reviewCode,
            testDate: row.testDate,
            note: row.note,
            history: [],
          };
          existing.tests.push(targetTest);
        } else {
          targetTest = foundTest;
          if (excelTestStatus && excelTestStatus !== targetTest.status) {
            const prev = targetTest.status;
            targetTest.status = excelTestStatus;
            if (excelSubStatus) targetTest.subStatus = excelSubStatus;
            targetTest.history.unshift({
              id: generateId('hist'),
              timestamp: new Date().toISOString(),
              previousStatus: prev,
              newStatus: excelTestStatus,
              summary: `تحديث من ملف الإكسل: ${STATUS_LABEL_MAP[prev]} ← ${STATUS_LABEL_MAP[excelTestStatus]}`,
            });
          }
        }
        if (row.wirNumber && !targetTest.wirNumber) targetTest.wirNumber = row.wirNumber;
        if (row.reviewCode && !targetTest.reviewCode) targetTest.reviewCode = row.reviewCode;
        if (row.testDate && !targetTest.testDate) targetTest.testDate = row.testDate;
      }

      // Move component if system changed in Excel
      if (existing.systemId !== sys.id) {
        const oldSys = nextProject.systems.find((s) => s.id === existing.systemId);
        if (oldSys) {
          oldSys.components = oldSys.components.filter((c) => c.id !== existing.id);
        }
        existing.systemId = sys.id;
        sys.components.push(existing);
      }
    } else {
      added += 1;
      const tests: ComponentTest[] = templates
        .sort((a, b) => a.order - b.order)
        .map((tpl, idx) => {
          const explicitStatus = row.testCellValues[tpl.id];
          const explicitSub = row.testSubValues[tpl.id];
          const fallbackStatus =
            explicitStatus ??
            (Object.keys(row.testCellValues).length === 0 && idx === 0
              ? row.overallStatus
              : 'not_started');
          const fallbackSub =
            explicitSub ??
            (Object.keys(row.testCellValues).length === 0 && idx === 0
              ? row.overallSubStatus
              : undefined);

          return {
            id: generateId('tst'),
            templateId: tpl.id,
            name: tpl.name,
            order: tpl.order,
            required: tpl.required,
            status: fallbackStatus,
            subStatus: fallbackSub,
            wirNumber: fallbackStatus !== 'not_started' ? row.wirNumber : '',
            reviewCode: fallbackStatus !== 'not_started' ? row.reviewCode : '',
            testDate: fallbackStatus !== 'not_started' ? row.testDate : '',
            color: tpl.color || getDefaultStageColor(idx),
            note: idx === 0 ? row.note : '',
            history:
              fallbackStatus !== 'not_started'
                ? [
                    {
                      id: generateId('hist'),
                      timestamp: new Date().toISOString(),
                      previousStatus: 'not_started',
                      newStatus: fallbackStatus,
                      wirNumber: row.wirNumber,
                      reviewCode: row.reviewCode,
                      testDate: row.testDate,
                      summary: `استيراد أولي من الإكسل (${STATUS_LABEL_MAP[fallbackStatus]})`,
                    },
                  ]
                : [],
          };
        });

      const newComp: ComponentItem = {
        id: generateId('comp'),
        systemId: sys.id,
        typeId: row.typeDef.id,
        code: row.code,
        name: row.name,
        parentId: null,
        parentCode: row.parentCode || undefined,
        loopId: row.loopId || undefined,
        location: row.location,
        plannedStart: row.plannedStart || undefined,
        plannedFinish: row.plannedFinish || undefined,
        qty:
          row.typeDef.isBulk || row.plannedQty > 0
            ? {
                unit: row.unit,
                planned: row.plannedQty,
                installed: row.installedQty,
                tested: row.testedQty,
              }
            : undefined,
        tests,
        rowRef: { sheetName, rowIndex: row.rowIndex },
      };

      sys.components.push(newComp);
      compByCode.set(newComp.code.toUpperCase(), newComp);
    }
  }

  // Resolve parentId references by parentCode
  for (const sys of nextProject.systems) {
    for (const comp of sys.components) {
      if (comp.parentCode) {
        const parent = compByCode.get(comp.parentCode.toUpperCase());
        comp.parentId = parent && parent.id !== comp.id ? parent.id : null;
      }
    }
  }

  // Add discovered dependencies safely (reject duplicates and cycles)
  let depsAdded = 0;
  for (const row of rows) {
    if (!row.dependsOnRaw) continue;
    const fromComp = compByCode.get(row.code.toUpperCase());
    const fromSys = sysByCode.get(row.systemCode.toUpperCase());
    if (!fromComp || !fromSys) continue;

    const tokens = row.dependsOnRaw
      .split(/[,;،|]/)
      .map((t) => t.trim())
      .filter(Boolean);

    for (const rawToken of tokens) {
      const cleanToken = rawToken.replace(/^sys:/i, '').trim().toUpperCase();
      const targetSys = sysByCode.get(cleanToken);
      const targetComp = compByCode.get(cleanToken);

      let candidate: DependencyRule | null = null;
      if (targetSys && targetSys.id !== fromSys.id) {
        const exists = nextProject.dependencies.some(
          (d) =>
            d.from.kind === 'system' &&
            d.from.systemId === fromSys.id &&
            d.to.kind === 'system' &&
            d.to.systemId === targetSys.id
        );
        if (!exists) {
          candidate = {
            id: generateId('dep'),
            from: { kind: 'system', systemId: fromSys.id, label: `${fromSys.code} — ${fromSys.name}` },
            to: { kind: 'system', systemId: targetSys.id, label: `${targetSys.code} — ${targetSys.name}` },
            kind: 'blocking',
            note: `مكتشف تلقائياً من عمود Depends On في الإكسل`,
            source: 'excel',
          };
        }
      } else if (targetComp && targetComp.id !== fromComp.id) {
        const exists = nextProject.dependencies.some(
          (d) =>
            d.from.kind === 'component' &&
            d.from.componentId === fromComp.id &&
            d.to.kind === 'component' &&
            d.to.componentId === targetComp.id
        );
        if (!exists) {
          candidate = {
            id: generateId('dep'),
            from: {
              kind: 'component',
              systemId: fromComp.systemId,
              componentId: fromComp.id,
              label: `${fromComp.code} — ${fromComp.name}`,
            },
            to: {
              kind: 'component',
              systemId: targetComp.systemId,
              componentId: targetComp.id,
              label: `${targetComp.code} — ${targetComp.name}`,
            },
            kind: 'blocking',
            note: `مكتشف تلقائياً من عمود Depends On في الإكسل`,
            source: 'excel',
          };
        }
      }

      if (candidate) {
        const cycleCheck = wouldCreateCycle(nextProject, candidate);
        if (!cycleCheck.hasCycle) {
          nextProject.dependencies.push(candidate);
          depsAdded += 1;
        }
      }
    }
  }

  // Also merge updates from an accompanying WIR_Log sheet (if present in the workbook, e.g., updated via AI)
  const wirLogSheetName = workbook.SheetNames.find((name) => {
    const norm = name.trim().toLowerCase().replace(/[\s_-]+/g, '');
    return (
      name !== sheetName &&
      (norm === 'wirlog' || norm === 'wirs' || norm === 'سجلwir' || norm === 'wirregister')
    );
  });

  if (wirLogSheetName) {
    const wirMatrix = getSheetRawMatrix(workbook, wirLogSheetName);
    if (wirMatrix.length > 1) {
      const wHeaders = wirMatrix[0].map((h) => normalizeHeader(String(h ?? '')));
      const findWIdx = (patterns: string[]) =>
        wHeaders.findIndex((h) => patterns.some((p) => h === p || (p.length >= 3 && h.includes(p))));

      const wIdxWir = findWIdx(['wir number', 'wir no', 'wir', 'رقم wir']);
      const wIdxCode = findWIdx(['tag code', 'tag', 'code', 'الكود', 'العنصر']);
      const wIdxTest = findWIdx(['test name', 'test', 'الاختبار']);
      const wIdxStatus = findWIdx(['status', 'الحالة']);
      const wIdxReview = findWIdx(['review code', 'review', 'code review', 'كود المراجعة']);
      const wIdxDate = findWIdx(['test date', 'date', 'التاريخ']);
      const wIdxNote = findWIdx(['note', 'notes', 'remarks', 'ملاحظات', 'ملاحظة']);

      for (let r = 1; r < wirMatrix.length; r++) {
        const wRow = wirMatrix[r];
        if (!wRow || wRow.every((c) => String(c ?? '').trim() === '')) continue;
        const cell = (idx: number) => (idx >= 0 && idx < wRow.length ? String(wRow[idx] ?? '').trim() : '');

        const wWir = cell(wIdxWir);
        const wCode = cell(wIdxCode);
        const wTest = cell(wIdxTest);
        const wStatusRaw = cell(wIdxStatus);
        const wReview = parseReviewCode(cell(wIdxReview));
        const wDate = formatDateCell(cell(wIdxDate));
        const wNote = cell(wIdxNote);

        if (!wCode && !wWir) continue;

        let targetTests: ComponentTest[] = [];
        if (wCode) {
          const comp = compByCode.get(wCode.toUpperCase());
          if (comp) {
            if (wTest) {
              const matched = comp.tests.find(
                (t) =>
                  t.name.toLowerCase() === wTest.toLowerCase() ||
                  t.name.toLowerCase().includes(wTest.toLowerCase())
              );
              if (matched) targetTests = [matched];
            }
            if (targetTests.length === 0 && wWir) {
              targetTests = comp.tests.filter(
                (t) => t.wirNumber.trim().toUpperCase() === wWir.toUpperCase()
              );
            }
            if (targetTests.length === 0 && comp.tests.length > 0) {
              targetTests = [comp.tests.find((t) => t.status !== 'passed') ?? comp.tests[0]];
            }
          }
        } else if (wWir) {
          for (const sys of nextProject.systems) {
            for (const comp of sys.components) {
              for (const t of comp.tests) {
                if (t.wirNumber.trim().toUpperCase() === wWir.toUpperCase()) {
                  targetTests.push(t);
                }
              }
            }
          }
        }

        for (const t of targetTests) {
          const prevStatus = t.status;
          let nextStatus = wStatusRaw ? parseStatusValue(wStatusRaw) : t.status;
          if (!wStatusRaw && wReview) {
            if (wReview === 'A' || wReview === 'B') nextStatus = 'passed';
            else if (wReview === 'C') nextStatus = 'failed';
            else if (wReview === 'D') nextStatus = 'failed';
          }

          const changed =
            (wWir && wWir !== t.wirNumber) ||
            (wReview && wReview !== t.reviewCode) ||
            (wDate && wDate !== t.testDate) ||
            (wNote && wNote !== t.note) ||
            nextStatus !== prevStatus;

          if (changed) {
            if (wWir) t.wirNumber = wWir;
            if (wReview) t.reviewCode = wReview;
            if (wDate) t.testDate = wDate;
            if (wNote) t.note = wNote;
            t.status = nextStatus;
            t.history.unshift({
              id: generateId('hist'),
              timestamp: new Date().toISOString(),
              previousStatus: prevStatus,
              newStatus: nextStatus,
              wirNumber: t.wirNumber,
              reviewCode: t.reviewCode,
              testDate: t.testDate,
              note: t.note,
              summary: `مزامنة من شيت ${wirLogSheetName}: ${STATUS_LABEL_MAP[prevStatus]} ← ${STATUS_LABEL_MAP[nextStatus]}`,
            });
            updated += 1;
          }
        }
      }
    }
  }

  nextProject.fileSync = {
    fileName: fileMeta.fileName,
    sheetName,
    lastModified: fileMeta.lastModified,
    lastSyncedAt: new Date().toISOString(),
    backupCreatedAt: project.fileSync?.backupCreatedAt,
    backupFileName: project.fileSync?.backupFileName,
    mode: fileMeta.mode,
    headers,
  };
  nextProject.pendingChangesCount = 0;

  return { project: nextProject, stats: { added, updated, depsAdded } };
}

// --- Compare External Workbook Changes ---

export function computeExternalDiff(
  project: Project,
  externalBuffer: ArrayBuffer,
  lastModified: number
): ExternalDiffSummary {
  const { workbook, sheetNames } = readWorkbookFromBuffer(externalBuffer);
  const sheetName =
    project.fileSync?.sheetName && sheetNames.includes(project.fileSync.sheetName)
      ? project.fileSync.sheetName
      : sheetNames[0];

  const { rows } = extractRowsFromSheet(workbook, sheetName, project.setup.mapping, project.setup);

  const existingByCode = new Map<string, ComponentItem>();
  for (const sys of project.systems) {
    for (const comp of sys.components) {
      existingByCode.set(comp.code.toUpperCase(), comp);
    }
  }

  const addedCodes: string[] = [];
  const modifiedCodes: string[] = [];

  for (const row of rows) {
    const existing = existingByCode.get(row.code.toUpperCase());
    if (!existing) {
      addedCodes.push(row.code);
    } else {
      const testDiff = Object.entries(row.testCellValues).some(([tplId, st]) => {
        const current = existing.tests.find((t) => t.templateId === tplId);
        return current && current.status !== st;
      });
      if (
        testDiff ||
        existing.name !== row.name ||
        existing.location !== row.location ||
        (row.plannedQty > 0 && (existing.qty?.planned ?? 0) !== row.plannedQty)
      ) {
        modifiedCodes.push(row.code);
      }
    }
  }

  return {
    addedCodes,
    modifiedCodes,
    totalExternalRows: rows.length,
    lastModified,
  };
}

// --- Surgical Export (Modifies ONLY Edited Cells, Preserves All Sheets/Columns/Order) ---

function computeComponentSummaryStatus(comp: ComponentItem): TestStatus {
  if (comp.tests.some((t) => t.status === 'failed')) return 'failed';
  if (comp.tests.some((t) => t.status === 'retest')) return 'retest';
  const req = comp.tests.filter((t) => t.required);
  if (req.length > 0 && req.every((t) => t.status === 'passed')) return 'passed';
  if (comp.tests.some((t) => t.status === 'done')) return 'done';
  if (comp.tests.some((t) => t.status === 'invited')) return 'invited';
  if (comp.tests.some((t) => t.status === 'ready')) return 'ready';
  return 'not_started';
}

function getLatestTestField(
  comp: ComponentItem,
  selector: (t: ComponentTest) => string
): string {
  const ordered = [...comp.tests].sort((a, b) => b.order - a.order);
  for (const t of ordered) {
    const val = selector(t);
    if (val) return val;
  }
  return '';
}

function setCellPreserveStyle(sheet: XLSX.WorkSheet, rowIndex: number, colIndex: number, value: string | number) {
  const addr = XLSX.utils.encode_cell({ r: rowIndex, c: colIndex });
  const existing = sheet[addr];
  const cellType = typeof value === 'number' ? 'n' : 's';
  if (existing) {
    existing.t = cellType;
    existing.v = value;
    delete existing.w;
  } else {
    sheet[addr] = { t: cellType, v: value };
  }
  // Ensure worksheet range covers this cell
  const range = XLSX.utils.decode_range(sheet['!ref'] || 'A1:A1');
  if (rowIndex > range.e.r) range.e.r = rowIndex;
  if (colIndex > range.e.c) range.e.c = colIndex;
  sheet['!ref'] = XLSX.utils.encode_range(range);
}

export function buildUpdatedWorkbookBuffer(
  originalBuffer: ArrayBuffer | null,
  project: Project,
  options: { includeSummarySheet: boolean; includeWirLogSheet?: boolean } = {
    includeSummarySheet: false,
    includeWirLogSheet: false,
  }
): ArrayBuffer {
  let workbook: XLSX.WorkBook;
  const targetSheetName = project.fileSync?.sheetName || 'Electrical_QAQC';
  const mapping = project.setup.mapping;

  if (originalBuffer) {
    workbook = XLSX.read(originalBuffer, { type: 'array', cellStyles: true });
  } else {
    // Build fresh workbook from scratch using project's mapping headers
    workbook = XLSX.utils.book_new();
    const headers: string[] = [
      mapping.system || 'System',
      mapping.type || 'Type',
      mapping.code || 'Tag/Code',
      mapping.name || 'Name',
      mapping.parent || 'Fed From',
      mapping.loop || 'Loop',
      mapping.location || 'Location',
      mapping.qty || 'Qty',
      mapping.installedQty || 'Installed Qty',
      mapping.testedQty || 'Tested Qty',
      mapping.unit || 'Unit',
      ...Object.values(mapping.testColumns).filter(Boolean),
      mapping.status || 'Status',
      mapping.wir || 'WIR',
      mapping.reviewCode || 'Review Code',
      mapping.testDate || 'Test Date',
      mapping.plannedStart || 'Planned Start',
      mapping.plannedFinish || 'Planned Finish',
      mapping.dependsOn || 'Depends On',
      mapping.note || 'Note',
    ];
    // Deduplicate headers preserving order
    const uniqueHeaders = Array.from(new Set(headers));
    const sheet = XLSX.utils.aoa_to_sheet([uniqueHeaders]);
    XLSX.utils.book_append_sheet(workbook, sheet, targetSheetName);
  }

  const sheetName = workbook.Sheets[targetSheetName]
    ? targetSheetName
    : workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const headers = getSheetHeaders(workbook, sheetName);

  const colIdx = (headerName: string): number => {
    if (!headerName) return -1;
    return headers.findIndex((h) => h.trim().toLowerCase() === headerName.trim().toLowerCase());
  };

  const idxSystem = colIdx(mapping.system);
  const idxType = colIdx(mapping.type);
  const idxCode = colIdx(mapping.code);
  const idxName = colIdx(mapping.name);
  const idxParent = colIdx(mapping.parent);
  const idxLoop = colIdx(mapping.loop);
  const idxLocation = colIdx(mapping.location);
  const idxQty = colIdx(mapping.qty);
  const idxInstalled = colIdx(mapping.installedQty);
  const idxTested = colIdx(mapping.testedQty);
  const idxUnit = colIdx(mapping.unit);
  const idxStatus = colIdx(mapping.status);
  const idxWir = colIdx(mapping.wir);
  const idxReview = colIdx(mapping.reviewCode);
  const idxDate = colIdx(mapping.testDate);
  const idxPlannedStart = colIdx(mapping.plannedStart);
  const idxPlannedFinish = colIdx(mapping.plannedFinish);
  const idxDepends = colIdx(mapping.dependsOn);
  const idxNote = colIdx(mapping.note);
  const idxReading = colIdx(mapping.reading || 'Reading');

  const testColIndices: Record<string, number> = {};
  for (const [tplId, colHeader] of Object.entries(mapping.testColumns)) {
    const idx = colIdx(colHeader);
    if (idx >= 0) testColIndices[tplId] = idx;
  }

  const currentRange = XLSX.utils.decode_range(sheet['!ref'] || 'A1:A1');
  let nextAppendRow = currentRange.e.r + 1;

  // Build quick lookup for dependencies text when exporting fresh rows
  const sysDepsText = new Map<string, string>();
  for (const dep of project.dependencies) {
    if (dep.from.kind === 'system' && dep.to.kind === 'system') {
      const toSys = project.systems.find((s) => s.id === dep.to.systemId);
      if (toSys) {
        const prev = sysDepsText.get(dep.from.systemId);
        sysDepsText.set(dep.from.systemId, prev ? `${prev}, ${toSys.code}` : toSys.code);
      }
    }
  }

  for (const sys of project.systems) {
    const typeMap = new Map(project.setup.types.map((t) => [t.id, t]));
    const compIdToCode = new Map(
      project.systems.flatMap((s) => s.components.map((c) => [c.id, c.code]))
    );

    for (const comp of sys.components) {
      const isExistingRow = Boolean(
        originalBuffer && comp.rowRef && comp.rowRef.sheetName === sheetName && comp.rowRef.rowIndex > 0
      );
      const rowIndex = isExistingRow ? comp.rowRef!.rowIndex : nextAppendRow++;

      // For newly created rows (or fresh workbooks), write structural identity columns
      if (!isExistingRow) {
        if (idxSystem >= 0) setCellPreserveStyle(sheet, rowIndex, idxSystem, sys.code);
        if (idxType >= 0)
          setCellPreserveStyle(sheet, rowIndex, idxType, typeMap.get(comp.typeId)?.name ?? comp.typeId);
        if (idxCode >= 0) setCellPreserveStyle(sheet, rowIndex, idxCode, comp.code);
        if (idxName >= 0) setCellPreserveStyle(sheet, rowIndex, idxName, comp.name);
        if (idxParent >= 0) {
          const pCode = comp.parentId ? compIdToCode.get(comp.parentId) ?? comp.parentCode ?? '' : '';
          setCellPreserveStyle(sheet, rowIndex, idxParent, pCode);
        }
        if (idxLoop >= 0 && comp.loopId) setCellPreserveStyle(sheet, rowIndex, idxLoop, comp.loopId);
        if (idxLocation >= 0 && comp.location)
          setCellPreserveStyle(sheet, rowIndex, idxLocation, comp.location);
        if (idxDepends >= 0 && sysDepsText.has(sys.id)) {
          setCellPreserveStyle(sheet, rowIndex, idxDepends, sysDepsText.get(sys.id)!);
        }
      }

      // Surgical updates for editable QA/QC cells (only touch mapped cells!)
      if (!isExistingRow || comp.dirty) {
        if (idxStatus >= 0) {
          setCellPreserveStyle(
            sheet,
            rowIndex,
            idxStatus,
            formatStatusForExcel(computeComponentSummaryStatus(comp))
          );
        }
        if (idxWir >= 0) {
          setCellPreserveStyle(sheet, rowIndex, idxWir, getLatestTestField(comp, (t) => t.wirNumber));
        }
        if (idxReview >= 0) {
          setCellPreserveStyle(sheet, rowIndex, idxReview, getLatestTestField(comp, (t) => t.reviewCode));
        }
        if (idxDate >= 0) {
          setCellPreserveStyle(sheet, rowIndex, idxDate, getLatestTestField(comp, (t) => t.testDate));
        }
        if (idxPlannedStart >= 0 && comp.plannedStart) {
          setCellPreserveStyle(sheet, rowIndex, idxPlannedStart, comp.plannedStart);
        }
        if (idxPlannedFinish >= 0 && comp.plannedFinish) {
          setCellPreserveStyle(sheet, rowIndex, idxPlannedFinish, comp.plannedFinish);
        }
        if (idxNote >= 0) {
          setCellPreserveStyle(sheet, rowIndex, idxNote, getLatestTestField(comp, (t) => t.note));
        }
        if (idxReading >= 0) {
          setCellPreserveStyle(
            sheet,
            rowIndex,
            idxReading,
            getLatestTestField(comp, (t) =>
              t.reading ? `${t.reading}${t.readingUnit ? ` ${t.readingUnit}` : ''}` : ''
            )
          );
        }
        if (comp.qty) {
          if (idxQty >= 0) setCellPreserveStyle(sheet, rowIndex, idxQty, comp.qty.planned);
          if (idxInstalled >= 0) setCellPreserveStyle(sheet, rowIndex, idxInstalled, comp.qty.installed);
          if (idxTested >= 0) setCellPreserveStyle(sheet, rowIndex, idxTested, comp.qty.tested);
          if (idxUnit >= 0) setCellPreserveStyle(sheet, rowIndex, idxUnit, comp.qty.unit);
        }
        for (const test of comp.tests) {
          const tIdx = testColIndices[test.templateId];
          if (tIdx !== undefined && tIdx >= 0) {
            setCellPreserveStyle(sheet, rowIndex, tIdx, formatStatusForExcel(test.status));
          }
        }
      }
    }
  }

  // Optional Summary Report Sheet
  if (options.includeSummarySheet) {
    const summaryName = 'ملخص_الاختبارات';
    const evaluation = evaluateProject(project);
    const summaryRows: (string | number)[][] = [
      ['تقرير ملخص اختبارات الأنظمة الكهربائية — مدار المشاريع'],
      ['المشروع', project.name, 'الكود', project.code, 'تاريخ التقرير', new Date().toISOString().slice(0, 10)],
      [],
      [
        'كود النظام',
        'اسم النظام',
        'عدد العناصر',
        'الاختبارات المطلوبة',
        'الاختبارات الناجحة',
        'نسبة الاختبارات %',
        'نسبة الكميات %',
        'الإنجاز الكلي %',
        'الحالة',
        'تحتاج انتباه',
        'جاهز للتنفيذ',
      ],
    ];

    for (const sys of project.systems) {
      const ev = evaluation.systems[sys.id];
      summaryRows.push([
        sys.code,
        sys.name,
        sys.components.length,
        ev.totalRequiredTests,
        ev.passedRequiredTests,
        `${ev.testPercent}%`,
        ev.hasBulk ? `${ev.bulkPercent}%` : '—',
        `${ev.overallPercent}%`,
        ev.isBlocked ? 'محجوب 🔒' : ev.isComplete ? 'مكتمل ✓' : 'قيد التنفيذ',
        ev.attentionCount,
        ev.readyToInviteCount,
      ]);
    }

    summaryRows.push([]);
    summaryRows.push(['العناصر التي تحتاج انتباه (راسب / إعادة فحص / Code C-D)']);
    summaryRows.push(['النظام', 'الكود', 'الاختبار', 'الحالة', 'WIR', 'كود المراجعة', 'الملاحظة']);

    for (const item of evaluation.failedOrRetest) {
      summaryRows.push([
        item.systemCode,
        item.componentCode,
        item.test.name,
        STATUS_LABEL_MAP[item.test.status],
        item.test.wirNumber || '—',
        item.test.reviewCode || '—',
        item.test.note || '—',
      ]);
    }

    const summarySheet = XLSX.utils.aoa_to_sheet(summaryRows);
    summarySheet['!cols'] = [
      { wch: 16 },
      { wch: 32 },
      { wch: 14 },
      { wch: 18 },
      { wch: 18 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 16 },
      { wch: 14 },
      { wch: 14 },
    ];

    if (workbook.Sheets[summaryName]) {
      workbook.Sheets[summaryName] = summarySheet;
    } else {
      XLSX.utils.book_append_sheet(workbook, summarySheet, summaryName);
    }
  }

  // Sync / Include structured WIR_Log sheet (ideal for AI-assisted WIR log updates)
  const existingWirLogName = workbook.SheetNames.find((name) => {
    const norm = name.trim().toLowerCase().replace(/[\s_-]+/g, '');
    return norm === 'wirlog' || norm === 'wirs' || norm === 'سجلwir' || norm === 'wirregister';
  });
  if (options.includeWirLogSheet || existingWirLogName) {
    const wirSheetName = existingWirLogName || 'WIR_Log';
    const wirRows: string[][] = [
      [
        'WIR Number',
        'System',
        'Tag/Code',
        'Component Name',
        'Test Name',
        'Status',
        'Review Code',
        'Test Date',
        'Note',
      ],
    ];

    for (const sys of project.systems) {
      for (const comp of sys.components) {
        for (const t of comp.tests) {
          if (t.wirNumber.trim() || t.status !== 'not_started') {
            wirRows.push([
              t.wirNumber || '',
              sys.code,
              comp.code,
              comp.name,
              t.name,
              formatStatusForExcel(t.status),
              t.reviewCode || '',
              t.testDate || '',
              t.note || '',
            ]);
          }
        }
      }
    }

    const wirSheet = XLSX.utils.aoa_to_sheet(wirRows);
    wirSheet['!cols'] = [
      { wch: 16 },
      { wch: 12 },
      { wch: 16 },
      { wch: 28 },
      { wch: 20 },
      { wch: 14 },
      { wch: 13 },
      { wch: 14 },
      { wch: 32 },
    ];

    if (workbook.Sheets[wirSheetName]) {
      workbook.Sheets[wirSheetName] = wirSheet;
    } else {
      XLSX.utils.book_append_sheet(workbook, wirSheet, wirSheetName);
    }
  }

  const out = XLSX.write(workbook, { bookType: 'xlsx', type: 'array', cellStyles: true });
  return out as ArrayBuffer;
}

/**
 * Generates the official example Excel workbook requested in the brief:
 * 2 systems (LCP & EVC), 1 panel, 5 cables, 3 devices, 1 loop, 1 bulk quantity,
 * cross-system dependency (EVC -> LCP), structured WIR_Log sheet, plus a preserved secondary sheet.
 */
export function generateSampleWorkbookBuffer(): ArrayBuffer {
  const sample = createSampleProject();
  // Mark all components dirty so fresh export writes full status & test columns
  for (const sys of sample.systems) {
    for (const comp of sys.components) {
      comp.dirty = true;
    }
  }
  const baseBuffer = buildUpdatedWorkbookBuffer(null, sample, {
    includeSummarySheet: false,
    includeWirLogSheet: true,
  });
  const wb = XLSX.read(baseBuffer, { type: 'array', cellStyles: true });

  // Add a second untouched sheet to demonstrate non-destructive multi-sheet preservation
  const refSheet = XLSX.utils.aoa_to_sheet([
    ['مرجع الملاحظات الهندسية (شيت أصلي لا يُحذف عند التصدير)'],
    ['الكود', 'المعنى'],
    ['Code A', 'معتمد بدون ملاحظات'],
    ['Code B', 'معتمد مع ملاحظات'],
    ['Code C', 'إعادة تقديم بعد التصحيح'],
    ['Code D', 'مرفوض'],
  ]);
  refSheet['!cols'] = [{ wch: 24 }, { wch: 44 }];
  XLSX.utils.book_append_sheet(wb, refSheet, 'Reference_Codes');

  return XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true }) as ArrayBuffer;
}

/**
 * Exports a focused daily Excel report with 3 sheets:
 * 1) Inspected_Today (فحوص اليوم)
 * 2) Failed (الراسب)
 * 3) Ready_Tomorrow (الجاهز لبكرة)
 */
export function buildDailyReportWorkbookBuffer(
  project: Project,
  evaluation: ReturnType<typeof evaluateProject>,
  todayIso = new Date().toISOString().slice(0, 10)
): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  const headers = [
    'System',
    'Tag/Code',
    'Name',
    'Location',
    'Test',
    'Status',
    'Reading',
    'WIR',
    'Review Code',
    'Date',
    'Note',
  ];

  const todayRows: string[][] = [headers];
  for (const sys of project.systems) {
    for (const comp of sys.components) {
      for (const t of comp.tests) {
        const updatedToday =
          t.testDate === todayIso || (t.updatedAt && t.updatedAt.slice(0, 10) === todayIso);
        if (updatedToday && t.status !== 'not_started') {
          todayRows.push([
            sys.code,
            comp.code,
            comp.name,
            comp.location || '',
            t.name,
            STATUS_LABEL_MAP[t.status],
            t.reading ? `${t.reading}${t.readingUnit ? ` ${t.readingUnit}` : ''}` : '',
            t.wirNumber || '',
            t.reviewCode || '',
            t.testDate || todayIso,
            t.note || '',
          ]);
        }
      }
    }
  }

  const failedRows: string[][] = [headers];
  for (const item of evaluation.failedOrRetest) {
    const t = item.test;
    failedRows.push([
      item.systemCode,
      item.componentCode,
      item.componentName,
      '',
      t.name,
      STATUS_LABEL_MAP[t.status],
      t.reading ? `${t.reading}${t.readingUnit ? ` ${t.readingUnit}` : ''}` : '',
      t.wirNumber || '',
      t.reviewCode || '',
      t.testDate || '',
      t.note || '',
    ]);
  }

  const readyRows: string[][] = [headers];
  for (const item of evaluation.readyToInvite) {
    const t = item.test;
    readyRows.push([
      item.systemCode,
      item.componentCode,
      item.componentName,
      '',
      t.name,
      STATUS_LABEL_MAP[t.status],
      t.reading ? `${t.reading}${t.readingUnit ? ` ${t.readingUnit}` : ''}` : '',
      t.wirNumber || '',
      t.reviewCode || '',
      t.testDate || '',
      t.note || '',
    ]);
  }

  const cols = [
    { wch: 12 },
    { wch: 16 },
    { wch: 24 },
    { wch: 16 },
    { wch: 20 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 12 },
    { wch: 30 },
  ];

  const s1 = XLSX.utils.aoa_to_sheet(todayRows);
  s1['!cols'] = cols;
  const s2 = XLSX.utils.aoa_to_sheet(failedRows);
  s2['!cols'] = cols;
  const s3 = XLSX.utils.aoa_to_sheet(readyRows);
  s3['!cols'] = cols;

  XLSX.utils.book_append_sheet(wb, s1, 'Inspected_Today');
  XLSX.utils.book_append_sheet(wb, s2, 'Failed');
  XLSX.utils.book_append_sheet(wb, s3, 'Ready_Tomorrow');

  return XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true }) as ArrayBuffer;
}

/**
 * Exports a filtered or selected subset of components from a system into a clean,
 * ready-to-share Excel matrix (one row per component + dynamic columns per test name).
 */
export function buildFilteredComponentsWorkbookBuffer(
  systemCode: string,
  systemName: string,
  components: ComponentItem[]
): ArrayBuffer {
  const wb = XLSX.utils.book_new();

  // Collect ordered unique test names across exported components
  const testNames: string[] = [];
  const seenTestNames = new Set<string>();
  for (const comp of components) {
    const ordered = [...comp.tests].sort((a, b) => a.order - b.order);
    for (const t of ordered) {
      if (!seenTestNames.has(t.name)) {
        seenTestNames.add(t.name);
        testNames.push(t.name);
      }
    }
  }

  const headers = [
    'System',
    'Tag/Code',
    'Name',
    'Fed From (Panel)',
    'Loop / Circuit',
    'Location',
    ...testNames,
    'WIR',
    'Review Code',
    'Test Date',
    'Reading',
    'Note',
  ];

  const rows: string[][] = [headers];
  for (const comp of components) {
    const testByName = new Map<string, ComponentTest>();
    for (const t of comp.tests) {
      testByName.set(t.name, t);
    }

    const activeTest =
      comp.tests.find((t) => t.wirNumber || t.reviewCode || t.reading) ?? comp.tests[0];
    const allWirs = Array.from(new Set(comp.tests.map((t) => t.wirNumber).filter(Boolean))).join(', ');
    const allNotes = Array.from(new Set(comp.tests.map((t) => t.note).filter(Boolean))).join(' | ');
    const allReadings = comp.tests
      .filter((t) => t.reading)
      .map((t) => `${t.name}: ${t.reading}${t.readingUnit ? ` ${t.readingUnit}` : ''}`)
      .join(' | ');

    rows.push([
      systemCode,
      comp.code,
      comp.name,
      comp.parentCode || '',
      comp.loopId || '',
      comp.location || '',
      ...testNames.map((tn) => {
        const t = testByName.get(tn);
        return t ? formatStatusForExcel(t.status) : '';
      }),
      allWirs,
      activeTest?.reviewCode || '',
      activeTest?.testDate || '',
      allReadings,
      allNotes,
    ]);
  }

  const sheet = XLSX.utils.aoa_to_sheet(rows);
  sheet['!cols'] = [
    { wch: 12 },
    { wch: 20 },
    { wch: 28 },
    { wch: 18 },
    { wch: 16 },
    { wch: 18 },
    ...testNames.map(() => ({ wch: 16 })),
    { wch: 16 },
    { wch: 12 },
    { wch: 13 },
    { wch: 18 },
    { wch: 28 },
  ];

  const safeSheetName = `${systemCode || 'Filtered'}`.replace(/[\\/*?:[\]]/g, '_').slice(0, 31) || 'Filtered';
  XLSX.utils.book_append_sheet(wb, sheet, safeSheetName);

  // Add a compact summary sheet for quick sharing
  const summarySheet = XLSX.utils.aoa_to_sheet([
    ['النظام', `${systemCode} — ${systemName}`],
    ['عدد العناصر المصدّرة', components.length],
    ['تاريخ التصدير', new Date().toISOString().slice(0, 10)],
  ]);
  summarySheet['!cols'] = [{ wch: 22 }, { wch: 36 }];
  XLSX.utils.book_append_sheet(wb, summarySheet, 'Summary');

  return XLSX.write(wb, { bookType: 'xlsx', type: 'array', cellStyles: true }) as ArrayBuffer;
}
