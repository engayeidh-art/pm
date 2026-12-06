import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { createDefaultSetup, createSampleProject } from '../defaults.ts';
import { buildSystemHierarchy, inferComponentTypeFromText } from './hierarchy.ts';
import { migrateProjectSafely } from './migration.ts';
import { cascadeTestDateChange, evaluateProjectSchedule } from './schedule.ts';
import { mergeImportIntoProject, previewExcelImport } from './excel.ts';
import { Project } from '../types.ts';

describe('4-Level Hierarchy, Zero-Loss Migration, Type Inference & FS Cascade', () => {
  it('builds dynamic 4-level hierarchy (System -> Panel -> Circuit -> Cable + Devices) for arbitrary system names with zero dropped items', () => {
    const setup = createDefaultSetup();
    const project: Project = {
      id: 'proj_elec_v2_test',
      name: 'ELEC-V2',
      code: 'ELEC-V2',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      setup,
      pendingChangesCount: 0,
      dependencies: [],
      systems: [
        {
          id: 'sys_cbs',
          code: 'CBS',
          name: 'Central Battery System (ATP2)',
          components: [
            {
              id: 'p1',
              systemId: 'sys_cbs',
              typeId: 'panel',
              code: 'CBS-PNL-01',
              name: 'لوحة البطارية المركزية 01',
              parentId: null,
              location: 'GF',
              tests: [],
            },
            {
              id: 'c1',
              systemId: 'sys_cbs',
              typeId: 'cable',
              code: 'CBL-CBS-101',
              name: 'كيبل طوارئ مقاوم للحريق',
              parentId: 'p1',
              parentCode: 'CBS-PNL-01',
              loopId: 'CKT-01',
              location: 'GF',
              tests: [],
            },
            {
              id: 'd1',
              systemId: 'sys_cbs',
              typeId: 'device',
              code: 'EMG-LT-101',
              name: 'كشاف طوارئ مخرج 1',
              parentId: 'p1',
              parentCode: 'CBS-PNL-01',
              loopId: 'CKT-01',
              location: 'GF',
              tests: [],
            },
          ],
        },
      ],
    };

    const tree = buildSystemHierarchy(project, project.systems[0]);
    assert.equal(tree.panels.length, 1);
    assert.equal(tree.panels[0].code, 'CBS-PNL-01');
    assert.equal(tree.panels[0].circuits.length, 1);
    assert.equal(tree.panels[0].circuits[0].code, 'CKT-01');
    assert.equal(tree.panels[0].circuits[0].cables.length, 1);
    assert.equal(tree.panels[0].circuits[0].cables[0].code, 'CBL-CBS-101');
    assert.equal(tree.panels[0].circuits[0].devices.length, 1);
    assert.equal(tree.panels[0].circuits[0].devices[0].code, 'EMG-LT-101');
  });

  it('migrates legacy saved projects safely with zero data loss and backfills colors & stage dates', () => {
    const legacy: Project = createSampleProject();
    // Simulate legacy schema (no schemaVersion, no stage colors, no stage plannedStart/plannedFinish, custom WIR & note)
    delete legacy.schemaVersion;
    for (const list of Object.values(legacy.setup.testTemplates)) {
      for (const tpl of list) {
        delete tpl.color;
      }
    }
    const targetTest = legacy.systems[0].components[0].tests[0];
    delete targetTest.plannedStart;
    delete targetTest.plannedFinish;
    delete targetTest.color;
    targetTest.wirNumber = 'WIR-LEGACY-777';
    targetTest.note = 'بيانات محفوظة لا يجب أن تضيع';

    const migrated = migrateProjectSafely(legacy);
    const migratedTest = migrated.systems[0].components[0].tests[0];

    assert.equal(migrated.schemaVersion, 2);
    assert.equal(migratedTest.wirNumber, 'WIR-LEGACY-777');
    assert.equal(migratedTest.note, 'بيانات محفوظة لا يجب أن تضيع');
    assert.ok(migratedTest.color && migratedTest.color.startsWith('#'));
    assert.ok(migratedTest.plannedStart && /^\d{4}-\d{2}-\d{2}$/.test(migratedTest.plannedStart));
    assert.ok(migratedTest.plannedFinish && /^\d{4}-\d{2}-\d{2}$/.test(migratedTest.plannedFinish));

    // Running migration twice is idempotent
    const migratedTwice = migrateProjectSafely(migrated);
    assert.equal(migratedTwice.systems[0].components[0].tests[0].plannedStart, migratedTest.plannedStart);
  });

  it('automatically infers component types (panel/cable/device) from Excel rows when Type column is missing', () => {
    const setup = createDefaultSetup();
    assert.equal(inferComponentTypeFromText('SMDB-GF-01', 'لوحة توزيع فرعية', setup.types).typeDef.id, 'panel');
    assert.equal(inferComponentTypeFromText('CBL-LCP-04', 'كيبل تغذية 4x10mm', setup.types).typeDef.id, 'cable');
    assert.equal(inferComponentTypeFromText('SENS-01', 'حساس إضاءة', setup.types).typeDef.id, 'device');

    // Excel sheet without a Type column at all
    const wb = XLSX.utils.book_new();
    const sheet = XLSX.utils.aoa_to_sheet([
      ['System', 'Tag/Code', 'Name', 'Fed From', 'Loop'],
      ['CBS', 'CBS-PNL-02', 'لوحة طوارئ', '', ''],
      ['CBS', 'CBL-CBS-02', 'كيبل تغذية طوارئ', 'CBS-PNL-02', 'CKT-02'],
      ['CBS', 'EXIT-02', 'لافتة مخرج طوارئ', 'CBS-PNL-02', 'CKT-02'],
    ]);
    XLSX.utils.book_append_sheet(wb, sheet, 'Sheet1');

    const emptyProj: Project = {
      id: 'p_empty',
      name: 'اختبار',
      code: 'TST',
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      setup,
      systems: [],
      dependencies: [],
      pendingChangesCount: 0,
    };

    const preview = previewExcelImport(wb, 'Sheet1', setup.mapping, emptyProj);
    assert.equal(preview.inferredTypeCount, 3);

    const { project: merged } = mergeImportIntoProject(wb ? emptyProj : emptyProj, wb, 'Sheet1', setup.mapping, {
      fileName: 'no-type.xlsx',
      lastModified: Date.now(),
      mode: 'manual_upload',
    });

    const cbsComps = merged.systems[0].components;
    assert.equal(cbsComps.find((c) => c.code === 'CBS-PNL-02')?.typeId, 'panel');
    assert.equal(cbsComps.find((c) => c.code === 'CBL-CBS-02')?.typeId, 'cable');
    assert.equal(cbsComps.find((c) => c.code === 'EXIT-02')?.typeId, 'device');
  });

  it('cascades Finish-to-Start (FS) stage date shifts across linked stages automatically', () => {
    const project = createSampleProject();
    // Sample project has explicit FS link: CBL-EVC-01 Termination/Torque (t_CBL-EVC-01_cbl_term)
    // -> EVC-CHG-01 Functional (t_EVC-CHG-01_dev_func) -> EVC-CHG-01 ATP (t_EVC-CHG-01_dev_atp)
    const updated = cascadeTestDateChange(
      project,
      'sys_evc',
      'comp_cbl_04',
      't_CBL-EVC-01_cbl_term',
      '2026-12-15',
      '2026-12-18'
    );

    const evcSys = updated.systems.find((s) => s.id === 'sys_evc')!;
    const charger = evcSys.components.find((c) => c.id === 'comp_dev_02')!;
    const funcStage = charger.tests.find((t) => t.id === 't_EVC-CHG-01_dev_func')!;
    const atpStage = charger.tests.find((t) => t.id === 't_EVC-CHG-01_dev_atp')!;

    assert.equal(funcStage.plannedStart, '2026-12-18');
    assert.equal(funcStage.plannedFinish, '2026-12-21'); // Preserved 3-day duration
    assert.equal(atpStage.plannedStart, '2026-12-21'); // Cascaded to sequential ATP stage!
    assert.equal(atpStage.plannedFinish, '2026-12-23'); // Preserved 2-day duration

    // Schedule evaluation reflects hierarchical rows and stage links cleanly
    const sched = evaluateProjectSchedule(updated, undefined, '2026-12-05');
    assert.ok(sched.hierarchyRows.some((r) => r.rowType === 'panel'));
    assert.ok(sched.hierarchyRows.some((r) => r.rowType === 'circuit'));
    assert.ok(sched.stageLinks.some((l) => l.ruleId === 'dep_fs_cbl_to_dev_evc1'));
  });
});
