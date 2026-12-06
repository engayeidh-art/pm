export type TestStatus =
  | 'not_started'
  | 'ready'
  | 'in_progress'
  | 'invited'
  | 'done'
  | 'passed'
  | 'failed'
  | 'retest'
  | 'na';

export type ReviewCode = '' | 'A' | 'B' | 'C' | 'D';

export type DependencyKind = 'blocking' | 'warning';

export type ComponentIconKey =
  | 'panel'
  | 'cable'
  | 'device'
  | 'loop'
  | 'bulk'
  | 'transformer'
  | 'breaker'
  | 'sensor';

export interface ComponentTypeDef {
  id: string;
  name: string;
  icon: ComponentIconKey;
  hasParent: boolean;
  isBulk: boolean;
  defaultUnit?: string;
  aliases: string[];
}

export interface TestTemplate {
  id: string;
  name: string;
  code: string;
  order: number;
  required: boolean;
  requiresPrevious: boolean;
  color?: string;
  defaultDurationDays?: number;
}

export interface BulkQuantityConfig {
  units: string[];
  defaultUnit: string;
  weightInSystemProgress: number; // 0 to 100 percentage weight when system has bulk items
}

export interface ExcelColumnMapping {
  system: string;
  type: string;
  code: string;
  name: string;
  parent: string;
  loop: string;
  location: string;
  qty: string;
  installedQty: string;
  testedQty: string;
  unit: string;
  status: string;
  wir: string;
  reviewCode: string;
  testDate: string;
  plannedStart: string;
  plannedFinish: string;
  dependsOn: string;
  note: string;
  reading?: string;
  /** Map from testTemplateId -> Excel column header name */
  testColumns: Record<string, string>;
}

export interface StatusDefinition {
  key: TestStatus;
  label: string;
  shortLabel: string;
  order: number;
  aliases?: string[];
}

export interface ProjectSetup {
  types: ComponentTypeDef[];
  testTemplates: Record<string, TestTemplate[]>;
  bulkConfig: BulkQuantityConfig;
  mapping: ExcelColumnMapping;
  statuses: StatusDefinition[];
}

export interface TestHistoryEntry {
  id: string;
  timestamp: string;
  previousStatus: TestStatus;
  newStatus: TestStatus;
  wirNumber?: string;
  reviewCode?: ReviewCode;
  testDate?: string;
  note?: string;
  summary: string;
}

export interface ComponentTest {
  id: string;
  templateId: string;
  name: string;
  order: number;
  required: boolean;
  status: TestStatus;
  subStatus?: string;
  wirNumber: string;
  reviewCode: ReviewCode;
  testDate: string;
  plannedStart?: string;
  plannedFinish?: string;
  color?: string;
  reading?: string;
  readingUnit?: string;
  updatedAt?: string;
  note: string;
  history: TestHistoryEntry[];
}

export interface ComponentQuantity {
  unit: string;
  planned: number;
  installed: number;
  tested: number;
}

export interface RowRef {
  sheetName: string;
  /** 0-based row index inside sheet_to_json / worksheet (header is usually 0, first data row is 1) */
  rowIndex: number;
}

export interface ComponentItem {
  id: string;
  systemId: string;
  typeId: string;
  code: string;
  name: string;
  parentId: string | null;
  parentCode?: string;
  loopId?: string;
  location: string;
  plannedStart?: string;
  plannedFinish?: string;
  actualStart?: string;
  actualFinish?: string;
  qty?: ComponentQuantity;
  tests: ComponentTest[];
  rowRef?: RowRef;
  dirty?: boolean;
}

export interface SystemItem {
  id: string;
  name: string;
  code: string;
  plannedStart?: string;
  plannedFinish?: string;
  components: ComponentItem[];
}

export type DependencyTargetKind = 'system' | 'component' | 'test' | 'children_of_parent';

export interface DependencyTarget {
  kind: DependencyTargetKind;
  systemId: string;
  componentId?: string;
  testId?: string;
  testTemplateId?: string;
  /** Used when kind === 'children_of_parent' to filter child component type (e.g. 'cable') */
  childTypeId?: string;
  label?: string;
}

export interface DependencyRule {
  id: string;
  /** The dependent item (the one that waits) */
  from: DependencyTarget;
  /** The prerequisite item (the one that must pass/complete first) */
  to: DependencyTarget;
  kind: DependencyKind;
  note?: string;
  source?: 'manual' | 'excel';
}

export interface FileSyncMetadata {
  fileName: string;
  sheetName: string;
  lastModified: number;
  lastSyncedAt: string;
  backupCreatedAt?: string;
  backupFileName?: string;
  mode: 'fs_api' | 'manual_upload' | 'demo';
  headers: string[];
}

export interface Project {
  id: string;
  name: string;
  code: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  schemaVersion?: number;
  deletedIds?: string[];
  setup: ProjectSetup;
  systems: SystemItem[];
  dependencies: DependencyRule[];
  fileSync?: FileSyncMetadata;
  pendingChangesCount: number;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  setup: ProjectSetup;
}

export type AppScreen =
  | 'today'
  | 'control'
  | 'schedule'
  | 'projects'
  | 'setup'
  | 'import'
  | 'systems'
  | 'tree'
  | 'attention'
  | 'export';

export type SyncIndicatorState =
  | 'unlinked'
  | 'saved'
  | 'pending'
  | 'saving'
  | 'locked'
  | 'permission_needed'
  | 'external_changed'
  | 'manual_fallback';
