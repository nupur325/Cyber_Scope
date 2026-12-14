import {
  DASHBOARD_DATA_BY_RANGE,
  LATEST_IMPORTS,
  OPEN_ANOMALIES,
  RECENT_FINDINGS,
  SOURCES_BY_CATEGORY,
  TIME_RANGE_OPTIONS,
  VISIBILITY_GAPS,
} from '../data/dashboardData.js';

/**
 * Build a unified, serializable Dashboard snapshot so exported reports
 * automatically reflect any live metrics, backend ingestion data, filters,
 * or future charts added to Dashboard.jsx without editing reportGenerator.js.
 */
export function buildDashboardSnapshot({
  activeRange = '7d',
  searchQuery = '',
  rangeOptions = TIME_RANGE_OPTIONS,
  dataByRange = DASHBOARD_DATA_BY_RANGE,
  sourcesByCategory = SOURCES_BY_CATEGORY,
  openAnomalies = OPEN_ANOMALIES,
  visibilityGaps = VISIBILITY_GAPS,
  recentFindings = RECENT_FINDINGS,
  latestImports = null,
  dbUploads = [],
  externalSources = [],
  customCharts = [],
} = {}) {
  const normalizedUploads = Array.isArray(dbUploads) ? dbUploads : [];
  const mergedImports =
    Array.isArray(latestImports) && latestImports.length > 0
      ? latestImports
      : normalizedUploads.length > 0
        ? normalizedUploads.slice(0, 6).map((item) => ({
            file: item.file_name,
            records: Number(item.total_records || 0).toLocaleString(),
            rejected: Number(item.records_rejected || 0).toLocaleString(),
            hasHighRejection:
              Number(item.total_records || 0) > 0 &&
              Number(item.records_rejected || 0) / Number(item.total_records || 1) > 0.03,
            source: item.source_type || 'Manual Upload',
          }))
        : LATEST_IMPORTS;

  const autoCustomCharts = [...(Array.isArray(customCharts) ? customCharts : [])];
  if (normalizedUploads.length > 0) {
    autoCustomCharts.push({
      id: 'live-db-ingestion',
      title: 'Database Ingestion Batches (Synced Live)',
      subtitle: 'Accepted vs rejected telemetry records from Neon DB uploads',
      type: 'bar',
      data: normalizedUploads.slice(0, 6).map((u) => ({
        label: String(u.file_name || 'batch').slice(0, 18),
        accepted: Number(u.records_accepted || 0),
        rejected: Number(u.records_rejected || 0),
      })),
    });
  }

  return {
    schemaVersion: '2.0',
    syncedAt: new Date().toISOString(),
    activeRange,
    searchQuery,
    rangeOptions,
    dataByRange,
    sourcesByCategory,
    openAnomalies,
    visibilityGaps,
    recentFindings,
    latestImports: mergedImports,
    externalSourcesCount: Array.isArray(externalSources) ? externalSources.length : 0,
    customCharts: autoCustomCharts,
  };
}
