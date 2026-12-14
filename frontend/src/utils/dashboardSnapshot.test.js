import assert from 'node:assert/strict';
import test from 'node:test';

import { buildDashboardSnapshot } from './dashboardSnapshot.js';

test('buildDashboardSnapshot syncs live database uploads and custom charts', () => {
  const snapshot = buildDashboardSnapshot({
    activeRange: '24h',
    searchQuery: 'firewall',
    dbUploads: [
      {
        file_name: 'fw_edge_live.csv',
        total_records: 1000,
        records_accepted: 900,
        records_rejected: 100,
        source_type: 'Google Drive',
      },
    ],
    customCharts: [
      {
        id: 'sla-latency',
        title: 'SLA Ingestion Latency',
        subtitle: 'Custom dashboard metric',
        type: 'bar',
        data: [{ label: 'Edge-01', latencyMs: 120 }],
      },
    ],
  });

  assert.equal(snapshot.activeRange, '24h');
  assert.equal(snapshot.searchQuery, 'firewall');
  assert.equal(snapshot.latestImports[0].file, 'fw_edge_live.csv');
  assert.equal(snapshot.latestImports[0].hasHighRejection, true);
  assert.equal(snapshot.customCharts.length, 2);
  assert.equal(snapshot.customCharts[0].id, 'sla-latency');
  assert.equal(snapshot.customCharts[1].id, 'live-db-ingestion');
});

test('buildDashboardSnapshot falls back cleanly when no database uploads exist', () => {
  const snapshot = buildDashboardSnapshot({ activeRange: '7d', dbUploads: [] });
  assert.ok(snapshot.latestImports.length > 0);
  assert.equal(snapshot.customCharts.length, 0);
});
