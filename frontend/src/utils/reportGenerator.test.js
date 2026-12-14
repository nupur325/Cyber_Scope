import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';

import { buildDashboardSnapshot } from './dashboardSnapshot.js';
import {
  buildCsvReportFromSnapshot,
  buildDefaultFilename,
  buildInteractiveHtmlReport,
  buildJsonReportFromSnapshot,
} from './reportGenerator.js';

test('buildInteractiveHtmlReport generates valid standalone HTML and escapes title safely', () => {
  const snapshot = buildDashboardSnapshot({
    activeRange: '7d',
    dbUploads: [
      {
        file_name: 'auth_sso_daily.csv',
        total_records: 250,
        records_accepted: 245,
        records_rejected: 5,
        source_type: 'Manual Upload',
      },
    ],
  });

  const html = buildInteractiveHtmlReport(snapshot, {
    reportTitle: '<script>alert(1)</script> Security Report',
    generatedAtLabel: '14 Dec 2026, 03:30 pm',
    preparedBy: 'Shivam Jaiswal',
  });

  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
  assert.ok(html.includes('auth_sso_daily.csv'));

  const scriptMatch = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(scriptMatch, 'Expected embedded interactive dashboard script');
  assert.doesNotThrow(() => new vm.Script(scriptMatch[1]));
});

test('CSV and JSON report builders sync with dashboard snapshot metrics and filenames', () => {
  const snapshot = buildDashboardSnapshot({ activeRange: '30d' });
  const csv = buildCsvReportFromSnapshot(snapshot, {
    reportTitle: 'Monthly Audit',
    generatedAtLabel: '14 Dec 2026',
    preparedBy: 'Admin',
  });
  const parsedJson = JSON.parse(
    buildJsonReportFromSnapshot(snapshot, {
      reportTitle: 'Monthly Audit',
      generatedAtLabel: '14 Dec 2026',
      preparedBy: 'Admin',
    }),
  );

  assert.ok(csv.includes('SECTION: EXECUTIVE METRICS'));
  assert.equal(parsedJson.activeRange, '30d');
  assert.ok(buildDefaultFilename('HTML', '30d').endsWith('.html'));
  assert.ok(buildDefaultFilename('CSV', '7d').endsWith('.csv'));
});
