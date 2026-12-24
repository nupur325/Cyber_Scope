import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, ChevronDown, CloudUpload, ExternalLink } from 'lucide-react';
import ExportReportModal from '../components/ExportReportModal';
import SeverityIndicator from '../components/SeverityIndicator';
import TelemetryVolumeChart from '../components/TelemetryVolumeChart';
import { TIME_RANGE_OPTIONS } from '../data/dashboardData';
import { apiRequest } from '../utils/api';
import { buildDashboardSnapshot } from '../utils/dashboardSnapshot';
import { openBlobInNewTab } from '../utils/reportGenerator';
import '../styles/dashboard.css';
import '../styles/pages.css';

function getBannerTone(overview) {
  if (!overview?.has_data) return '';
  if (overview.stats?.critical_issues > 0) return 'critical';
  if (overview.stats?.open_issues > 0) return 'warning';
  return 'healthy';
}

function Dashboard() {
  const navigate = useNavigate();

  const [timeRange, setTimeRange] = useState('7d');
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportBanner, setExportBanner] = useState(null);
  const [overview, setOverview] = useState(null);
  const [dbUploads, setDbUploads] = useState([]);
  const [externalSources, setExternalSources] = useState([]);
  const [loading, setLoading] = useState(true);
  const rangeMenuRef = useRef(null);

  useEffect(() => {
    let ignore = false;
    Promise.allSettled([
      apiRequest(`/api/analysis/overview?range=${encodeURIComponent(timeRange)}`, { auth: true }),
      apiRequest('/api/ingestion/history', { auth: true }),
      apiRequest('/api/ingestion/external-sources', { auth: true }),
    ])
      .then(([overviewRes, uploadsRes, sourcesRes]) => {
        if (ignore) return;
        if (overviewRes.status === 'fulfilled' && overviewRes.value) {
          setOverview(overviewRes.value);
        }
        if (uploadsRes.status === 'fulfilled' && Array.isArray(uploadsRes.value?.uploads)) {
          setDbUploads(uploadsRes.value.uploads);
        }
        if (sourcesRes.status === 'fulfilled' && Array.isArray(sourcesRes.value?.sources)) {
          setExternalSources(sourcesRes.value.sources);
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [timeRange]);

  useEffect(() => {
    if (!rangeMenuOpen) {
      return undefined;
    }

    const handleClickOutside = (event) => {
      if (rangeMenuRef.current && !rangeMenuRef.current.contains(event.target)) {
        setRangeMenuOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setRangeMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [rangeMenuOpen]);

  const activeRangeOption =
    TIME_RANGE_OPTIONS.find((opt) => opt.value === timeRange) || TIME_RANGE_OPTIONS[0];
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const stats = useMemo(
    () =>
      overview?.stats || {
        total_uploads: 0,
        total_records: 0,
        accepted_records: 0,
        rejected_records: 0,
        rejected_pct: 0,
        completeness_pct: 0,
        open_issues: 0,
        critical_issues: 0,
        silent_sources: 0,
        connected_sources: 0,
      },
    [overview],
  );

  const filteredFindings = useMemo(() => {
    const items = Array.isArray(overview?.findings) ? overview.findings : [];
    if (!normalizedQuery) return items.slice(0, 6);
    return items
      .filter(
        (item) =>
          item.title.toLowerCase().includes(normalizedQuery) ||
          item.source_name.toLowerCase().includes(normalizedQuery) ||
          item.category.toLowerCase().includes(normalizedQuery) ||
          item.severity.toLowerCase().includes(normalizedQuery),
      )
      .slice(0, 6);
  }, [overview, normalizedQuery]);

  const displayedImports = useMemo(() => {
    const list = Array.isArray(overview?.recent_uploads) && overview.recent_uploads.length > 0
      ? overview.recent_uploads
      : dbUploads.slice(0, 5);
    return list.map((item) => ({
      file: item.file_name,
      records: Number(item.total_records || 0).toLocaleString(),
      rejected: Number(item.records_rejected || 0).toLocaleString(),
      hasHighRejection:
        Number(item.total_records || 0) > 0 &&
        Number(item.records_rejected || 0) / Number(item.total_records || 1) > 0.03,
    }));
  }, [overview, dbUploads]);

  const liveMetrics = useMemo(
    () => [
      {
        id: 'health-score',
        label: 'Health score',
        value: overview?.health_score != null ? `${overview.health_score}` : '—',
        subtext: overview?.health_label || 'Upload logs to score',
      },
      {
        id: 'logs-checked',
        label: 'Logs checked',
        value: Number(stats.total_records || 0).toLocaleString(),
        subtext: `${stats.total_uploads} file${stats.total_uploads === 1 ? '' : 's'} analyzed`,
      },
      {
        id: 'valid-logs',
        label: 'Valid logs',
        value: Number(stats.accepted_records || 0).toLocaleString(),
        subtext: `${stats.completeness_pct}% complete`,
      },
      {
        id: 'skipped-logs',
        label: 'Skipped rows',
        value: Number(stats.rejected_records || 0).toLocaleString(),
        subtext: `${stats.rejected_pct}% of total`,
      },
      {
        id: 'open-issues',
        label: 'Open issues',
        value: `${stats.open_issues}`,
        criticalText: stats.critical_issues > 0 ? `${stats.critical_issues} urgent` : '',
        subtextSuffix:
          stats.critical_issues > 0
            ? `, ${stats.silent_sources} quiet`
            : `${stats.silent_sources} quiet sources`,
      },
    ],
    [overview, stats],
  );

  const dashboardSnapshot = useMemo(
    () =>
      buildDashboardSnapshot({
        activeRange: timeRange,
        searchQuery,
        dataByRange: overview?.has_data
          ? {
              [timeRange]: {
                metrics: liveMetrics,
                volumeSeries: overview.volume_series || [],
              },
            }
          : undefined,
        recentFindings: (overview?.findings || []).map((f) => ({
          id: `F-${f.id}`,
          detected: f.detected_at ? new Date(f.detected_at).toLocaleString() : 'Recent',
          finding: f.title,
          source: f.source_name,
          severity: f.severity,
          status: f.status,
        })),
        dbUploads,
        externalSources,
      }),
    [timeRange, searchQuery, overview, liveMetrics, dbUploads, externalSources],
  );

  const issuesByType = Array.isArray(overview?.issues_by_type) ? overview.issues_by_type : [];
  const maxIssueCount = Math.max(...issuesByType.map((b) => b.count), 1);

  return (
    <div className="dashboard-page">
      <div className="dashboard-heading-row">
        <div className="dashboard-heading-left">
          <h1 className="dashboard-title">Telemetry health</h1>
          <span className="dashboard-subtitle">{activeRangeOption.chartSubtitle}</span>
        </div>

        <div className="dashboard-controls">
          <input
            type="search"
            className="dashboard-search"
            placeholder="Search issues or file names"
            aria-label="Search issues or file names"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />

          <div className="time-range-wrap" ref={rangeMenuRef}>
            <button
              type="button"
              className="time-range-btn"
              aria-haspopup="menu"
              aria-expanded={rangeMenuOpen}
              onClick={() => setRangeMenuOpen((open) => !open)}
            >
              <span>{activeRangeOption.label}</span>
              <ChevronDown size={14} aria-hidden="true" />
            </button>

            {rangeMenuOpen && (
              <div className="time-range-menu" role="menu">
                {TIME_RANGE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={option.value === timeRange}
                    className={
                      option.value === timeRange ? 'time-range-option active' : 'time-range-option'
                    }
                    onClick={() => {
                      setTimeRange(option.value);
                      setRangeMenuOpen(false);
                    }}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            className="export-btn"
            onClick={() => setExportModalOpen(true)}
          >
            Export
          </button>
        </div>
      </div>

      {exportBanner && (
        <div
          style={{
            background: '#ecfdf5',
            border: '1px solid #a7f3d0',
            borderRadius: '8px',
            padding: '10px 14px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            fontSize: '13.5px',
            color: '#065f46',
          }}
          role="status"
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>
              Exported <strong>{exportBanner.savedName}</strong>
              {exportBanner.archivedInDb ? ' and saved in Reports History.' : '.'}
            </span>
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {exportBanner.previewBlob && (
              <button
                type="button"
                className="btn-outline-soft"
                style={{ height: '30px', padding: '0 10px', fontSize: '12px' }}
                onClick={() => openBlobInNewTab(exportBanner.previewBlob)}
              >
                <ExternalLink size={13} aria-hidden="true" />
                <span>Open Report</span>
              </button>
            )}
            <button
              type="button"
              className="btn-outline-soft"
              style={{ height: '30px', padding: '0 10px', fontSize: '12px' }}
              onClick={() => navigate('/reports')}
            >
              View Reports
            </button>
            <button
              type="button"
              className="table-icon-btn"
              aria-label="Dismiss export notice"
              onClick={() => setExportBanner(null)}
            >
              ×
            </button>
          </div>
        </div>
      )}

      {!loading && overview && !overview.has_data ? (
        <section className="simple-empty-state">
          <CloudUpload size={38} color="#166bf1" aria-hidden="true" />
          <h2>Welcome to CyberScope</h2>
          <p>
            Upload your first CSV or JSON security log file to get a simple health score, spot missing information, and catch sudden drops in logging activity.
          </p>
          <button
            type="button"
            className="btn-navy-primary"
            onClick={() => navigate('/telemetry')}
          >
            <CloudUpload size={16} aria-hidden="true" />
            <span>Upload First Log File</span>
          </button>
        </section>
      ) : (
        <>
          {overview?.takeaway && (
            <div className={`health-takeaway-banner ${getBannerTone(overview)}`} role="status">
              <span>{overview.takeaway}</span>
              <button
                type="button"
                className="btn-outline-soft"
                style={{ height: '32px', padding: '0 12px', fontSize: '12.5px' }}
                onClick={() => navigate('/anomalies')}
              >
                Inspect Details
              </button>
            </div>
          )}

          {/* 5 Summary Metrics */}
          <section className="metrics-strip" aria-label="Telemetry health summary metrics">
            {liveMetrics.map((metric) => (
              <div key={metric.id} className="metric-cell">
                <span className="metric-label">{metric.label}</span>
                <span className="metric-value">{loading ? '—' : metric.value}</span>
                <span className="metric-subtext">
                  {metric.criticalText ? (
                    <>
                      <span className="metric-critical">{metric.criticalText}</span>
                      {metric.subtextSuffix}
                    </>
                  ) : (
                    metric.subtext
                  )}
                </span>
              </div>
            ))}
          </section>

          <div className="dashboard-grid">
            <div className="dashboard-col">
              <section className="panel-card panel-chart" aria-label="Telemetry volume chart">
                <div className="panel-header">
                  <div className="panel-title-group">
                    <h2 className="panel-title">Log activity over time</h2>
                    <span className="panel-meta">
                      Hover over any point to compare actual logs against the normal range
                    </span>
                  </div>
                </div>
                <TelemetryVolumeChart data={overview?.volume_series || []} showLegend />
              </section>

              <section className="panel-card panel-findings" aria-label="Top issues to check">
                <div className="panel-header">
                  <h2 className="panel-title">Top issues to check</h2>
                  <button
                    type="button"
                    className="panel-action-link"
                    onClick={() => navigate('/anomalies')}
                  >
                    See all
                  </button>
                </div>

                <div className="table-scroll">
                  <table className="dashboard-table">
                    <thead>
                      <tr>
                        <th>Issue</th>
                        <th>Source / File</th>
                        <th>Severity</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredFindings.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="empty-table-cell">
                            No open issues found in your uploaded logs.
                          </td>
                        </tr>
                      ) : (
                        filteredFindings.map((item) => (
                          <tr key={item.id}>
                            <td>
                              <div style={{ fontWeight: 600 }}>{item.title}</div>
                              <div style={{ fontSize: '12px', color: '#64748b' }}>
                                {item.recommendation}
                              </div>
                            </td>
                            <td className="mono-cell">{item.source_name}</td>
                            <td>
                              <SeverityIndicator severity={item.severity} />
                            </td>
                            <td>{item.status}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            <div className="dashboard-col">
              <section className="panel-card" aria-label="Issues breakdown">
                <div className="panel-header">
                  <h2 className="panel-title">Open issues by type</h2>
                  <span className="panel-meta">{stats.open_issues} open</span>
                </div>

                {issuesByType.length === 0 ? (
                  <p style={{ margin: 0, fontSize: '13.5px', color: '#065f46' }}>
                    Nothing flagged — your uploaded logs look healthy.
                  </p>
                ) : (
                  <div className="anomaly-breakdown">
                    {issuesByType.map((item) => (
                      <div key={item.name} className="breakdown-row">
                        <div className="breakdown-label-row">
                          <span>{item.name}</span>
                          <span>{item.count}</span>
                        </div>
                        <div className="breakdown-track">
                          <div
                            className="breakdown-fill"
                            style={{
                              width: `${(item.count / maxIssueCount) * 100}%`,
                              backgroundColor: item.color,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="panel-card panel-imports" aria-label="Recent uploads">
                <div className="panel-header">
                  <div className="panel-title-group">
                    <h2 className="panel-title">Recent uploads</h2>
                    <span className="panel-meta">Manual &amp; Drive sync</span>
                  </div>
                  <button
                    type="button"
                    className="panel-action-link"
                    onClick={() => navigate('/telemetry')}
                  >
                    Upload more
                  </button>
                </div>

                <div className="table-scroll">
                  <table className="dashboard-table">
                    <thead>
                      <tr>
                        <th>File</th>
                        <th className="num-col">Rows</th>
                        <th className="num-col">Skipped</th>
                      </tr>
                    </thead>
                    <tbody>
                      {displayedImports.length === 0 ? (
                        <tr>
                          <td colSpan={3} className="empty-table-cell">
                            No uploads yet.
                          </td>
                        </tr>
                      ) : (
                        displayedImports.map((item, idx) => (
                          <tr key={`${item.file}-${idx}`}>
                            <td className="mono-cell">{item.file}</td>
                            <td className="num-col">{item.records}</td>
                            <td
                              className={
                                item.hasHighRejection ? 'num-col rejected-high' : 'num-col'
                              }
                            >
                              {item.rejected}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </div>
        </>
      )}

      {exportModalOpen && (
        <ExportReportModal
          onClose={() => setExportModalOpen(false)}
          dashboardSnapshot={dashboardSnapshot}
          onExportComplete={(info) => setExportBanner(info)}
        />
      )}
    </div>
  );
}

export default Dashboard;
