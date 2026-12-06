import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { createSampleProject } from '../defaults';
import {
  buildUpdatedWorkbookBuffer,
  mergeImportIntoProject,
  readWorkbookFromBuffer,
} from './excel';
import { parseWirLogPaste } from './wirPaste';

describe('WIR_Log Excel Sync & Quick Paste Parser', () => {
  it('exports WIR_Log sheet and merges external WIR_Log updates back into tests', () => {
    const project = createSampleProject();
    const buf = buildUpdatedWorkbookBuffer(null, project, {
      includeSummarySheet: false,
      includeWirLogSheet: true,
    });

    const { workbook, sheetNames } = readWorkbookFromBuffer(buf);
    assert.ok(sheetNames.includes('WIR_Log'), 'Expected WIR_Log sheet to be exported');

    // Simulate external AI updating a WIR_Log row (e.g., CBL-LCP-03 Megger becomes Code A)
    const wirSheet = workbook.Sheets['WIR_Log'];
    const matrix = XLSX.utils.sheet_to_json<string[]>(wirSheet, { header: 1, defval: '' });
    const rowIdx = matrix.findIndex((r) => r[2] === 'CBL-LCP-03' && String(r[4]).includes('Megger'));
    assert.ok(rowIdx > 0, 'Expected CBL-LCP-03 Megger row in WIR_Log');
    matrix[rowIdx][0] = 'WIR-EL-999';
    matrix[rowIdx][5] = 'Passed';
    matrix[rowIdx][6] = 'A';
    matrix[rowIdx][8] = 'معتمد من الاستشاري عبر WIR_Log';
    workbook.Sheets['WIR_Log'] = XLSX.utils.aoa_to_sheet(matrix);

    const { project: merged } = mergeImportIntoProject(
      project,
      workbook,
      'Electrical_QAQC',
      project.setup.mapping,
      { fileName: 'updated.xlsx', lastModified: Date.now(), mode: 'manual_upload' }
    );

    const cbl03 = merged.systems
      .flatMap((s) => s.components)
      .find((c) => c.code === 'CBL-LCP-03');
    const megger = cbl03?.tests.find((t) => t.name.includes('Megger'));
    assert.equal(megger?.wirNumber, 'WIR-EL-999');
    assert.equal(megger?.status, 'passed');
    assert.equal(megger?.reviewCode, 'A');
  });

  it('parses both pasted Excel WIR_Log rows and concise consultant reply lines', () => {
    const project = createSampleProject();
    const pasted = [
      'WIR Number\tSystem\tTag/Code\tComponent Name\tTest Name\tStatus\tReview Code\tTest Date\tNote',
      'WIR-EL-103\tLCP\tCBL-LCP-03\tكيبل تغذية الدائرة 3\tMegger\tPassed\tA\t2026-05-12\tتم الاعتماد',
      'WIR-EL-104 Code A',
    ].join('\n');

    const result = parseWirLogPaste(project, pasted);
    assert.ok(result.updates.length >= 2, 'Expected at least 2 matched updates');
    const cblUpdate = result.updates.find((u) => u.componentCode === 'CBL-LCP-03');
    assert.equal(cblUpdate?.status, 'passed');
    assert.equal(cblUpdate?.reviewCode, 'A');
    assert.equal(cblUpdate?.wirNumber, 'WIR-EL-103');
  });
});
