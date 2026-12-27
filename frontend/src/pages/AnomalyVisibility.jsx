import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CloudUpload,
  EyeOff,
  Search,
  TrendingDown,
} from 'lucide-react';
import DatasetSwitcher from '../components/DatasetSwitcher';
import ScopeSwitcher from '../components/ScopeSwitcher';
import TelemetryVolumeChart from '../components/TelemetryVolumeChart';
import { apiRequest } from '../utils/api';
import '../styles/dashboard.css';
import '../styles/pages.css';

function getBannerTone(overview) {
  if (!overview?.has_data) return '';
  if (overview.stats?.critical_issues > 0) return 'critical';
  if (overview.stats?.open_issues > 0) return 'warning';
  return 'healthy';
}

function getSeverityPillClass(severity) {
  if (severity === 'Critical') return 'cs-pill-critical';
  if (severity === 'High') return 'cs-pill-high';
  if (severity === 'Medium') return 'cs-pill-medium';
  return 'cs-pill-low';
}

function AnomalyVisibility() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [scopeKey, setScopeKey] = useState('all');
  const [uploadId, setUploadId] = useState(() => searchParams.get('upload_id') || '');
  const [dateRange, setDateRange] = useState('7d');
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [updatingId, setUpdatingId] = useState(null);

  const targetUserId = scopeKey && scopeKey !== 'all' ? Number(scopeKey) : null;
  const userQueryParam = targetUserId ? `&target_user_id=${targetUserId}` : '';
  const uploadQueryParam = uploadId ? `&upload_id=${encodeURIComponent(uploadId)}` : '';

  const loadOverview = useCallback(async (rangeVal, uParam, upParam) => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest(
        `/api/analysis/overview?range=${encodeURIComponent(rangeVal)}${uParam || ''}${upParam || ''}`,
        { auth: true },
      );
      setOverview(data);
    } catch (err) {
      setError(err.message || 'Could not load analysis data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    apiRequest(
      `/api/analysis/overview?range=${encodeURIComponent(dateRange)}${userQueryParam}${uploadQueryParam}`,
      { auth: true },
    )
      .then((data) => {
        if (!ignore) setOverview(data);
      })
      .catch((err) => {
        if (!ignore) setError(err.message || 'Could not load analysis data.');
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [dateRange, userQueryParam, uploadQueryParam]);

  const handleToggleStatus = async (finding) => {
    const nextStatus = finding.status === 'Open' ? 'Resolved' : 'Open';
    setUpdatingId(finding.id);
    setError('');
    try {
      await apiRequest(`/api/analysis/findings/${finding.id}`, {
        method: 'PATCH',
        auth: true,
        body: { status: nextStatus },
      });
      await loadOverview(dateRange, userQueryParam, uploadQueryParam);
    } catch (err) {
      setError(err.message || 'Could not update issue status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const stats = overview?.stats || {
    open_issues: 0,
    critical_issues: 0,
    silent_sources: 0,
    drop_count: 0,
    spike_count: 0,
  };

  const filteredFindings = useMemo(() => {
    const items = Array.isArray(overview?.findings) ? overview.findings : [];
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const matchesSeverity = severityFilter === 'All' || item.severity === severityFilter;
      const matchesQuery =
        !q ||
        item.source_name.toLowerCase().includes(q) ||
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.reason.toLowerCase().includes(q);
      return matchesSeverity && matchesQuery;
    });
  }, [overview, searchQuery, severityFilter]);

  const anomalyCount = (overview?.volume_series || []).filter((p) => p.anomaly).length;

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <h1 className="figma-page-title">Anomaly &amp; Visibility</h1>
          <p className="figma-page-subtitle">
            Spot sudden drops in log activity and devices that stopped sending logs.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <ScopeSwitcher
            value={scopeKey}
            onChange={(nextScope) => {
              setScopeKey(nextScope);
              setUploadId('');
            }}
          />

          <DatasetSwitcher
            value={uploadId}
            onChange={setUploadId}
            targetUserId={targetUserId}
          />

          {!uploadId && (
            <label className="date-select-wrap" aria-label="Select time range">
              <Calendar size={17} aria-hidden="true" />
              <select
                className="date-select-control"
                value={dateRange}
                onChange={(e) => setDateRange(e.target.value)}
              >
                <option value="24h">Last 24 Hours</option>
                <option value="7d">Last 7 Days</option>
                <option value="30d">Last 30 Days</option>
              </select>
            </label>
          )}
        </div>
      </div>

      {error && (
        <div className="figma-alert-error" role="alert">
          {error}
        </div>
      )}

      {!loading && overview && !overview.has_data ? (
        <section className="simple-empty-state">
          <CloudUpload size={36} color="#166bf1" aria-hidden="true" />
          <h2>No log files uploaded yet</h2>
          <p>
            Upload a CSV or JSON security log file in Data Ingestion. CyberScope will automatically check for unusual drops, spikes, and silent sources.
          </p>
          <button
            type="button"
            className="btn-navy-primary"
            onClick={() => navigate('/telemetry')}
          >
            <CloudUpload size={16} aria-hidden="true" />
            <span>Upload Telemetry File</span>
          </button>
        </section>
      ) : (
        <>
          {overview?.takeaway && (
            <div className={`health-takeaway-banner ${getBannerTone(overview)}`} role="status">
              <span>{overview.takeaway}</span>
              {overview.health_score != null && (
                <strong>
                  Health Score: {overview.health_score}/100 ({overview.health_label})
                </strong>
              )}
            </div>
          )}

          {/* 4 Simple, Responsive KPI Cards */}
          <section className="quality-kpi-grid" aria-label="Anomaly summary cards">
            <div className="quality-kpi-card">
              <div
                className={`quality-kpi-icon ${stats.critical_issues > 0 ? 'red' : 'amber'}`}
                aria-hidden="true"
              >
                <AlertTriangle size={22} />
              </div>
              <div className="quality-kpi-body">
                <span className="quality-kpi-label">Open Issues</span>
                <span className="quality-kpi-value">{loading ? '—' : stats.open_issues}</span>
                <span className="quality-kpi-trend">
                  {stats.critical_issues > 0 ? (
                    <>
                      <strong className="trend-danger">{stats.critical_issues} urgent</strong> to check first
                    </>
                  ) : (
                    'No urgent issues'
                  )}
                </span>
              </div>
            </div>

            <div className="quality-kpi-card">
              <div className="quality-kpi-icon purple" aria-hidden="true">
                <EyeOff size={22} />
              </div>
              <div className="quality-kpi-body">
                <span className="quality-kpi-label">Stopped Reporting</span>
                <span className="quality-kpi-value">{loading ? '—' : stats.silent_sources}</span>
                <span className="quality-kpi-trend">Sources that went quiet</span>
              </div>
            </div>

            <div className="quality-kpi-card">
              <div className="quality-kpi-icon blue" aria-hidden="true">
                <TrendingDown size={22} />
              </div>
              <div className="quality-kpi-body">
                <span className="quality-kpi-label">Sudden Drops</span>
                <span className="quality-kpi-value">{loading ? '—' : stats.drop_count}</span>
                <span className="quality-kpi-trend">Lower than normal activity</span>
              </div>
            </div>

            <div className="quality-kpi-card">
              <div className="quality-kpi-icon green" aria-hidden="true">
                <Activity size={22} />
              </div>
              <div className="quality-kpi-body">
                <span className="quality-kpi-label">Health Score</span>
                <span className="quality-kpi-value">
                  {loading || overview?.health_score == null ? '—' : `${overview.health_score}`}
                </span>
                <span className="quality-kpi-trend">{overview?.health_label || 'Calculating...'}</span>
              </div>
            </div>
          </section>

          {/* Self-Explanatory Chart */}
          <section
            className="figma-card"
            style={{ padding: '18px 20px' }}
            aria-label="Log activity over time"
          >
            <div style={{ marginBottom: '12px' }}>
              <h2 className="figma-card-title" style={{ fontSize: '17px' }}>
                Log Activity vs Normal Range
              </h2>
              <p className="figma-page-subtitle" style={{ fontSize: '13.5px', marginTop: '4px' }}>
                {anomalyCount > 0
                  ? `${anomalyCount} unusual time window${anomalyCount === 1 ? '' : 's'} found (marked with red dots). Hover over any point for details.`
                  : 'Log volume stayed steady within the normal range. Hover over any point to see exact counts.'}
              </p>
            </div>
            <TelemetryVolumeChart data={overview?.volume_series || []} showLegend />
          </section>

          {/* Simple Actionable Findings List */}
          <section className="figma-card" aria-label="Detected issues list">
            <div className="figma-card-header">
              <div className="figma-card-title-wrap">
                <CheckCircle2 size={18} color="#162a4b" aria-hidden="true" />
                <h2 className="figma-card-title">Issues &amp; What to Check ({filteredFindings.length})</h2>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <div className="sources-search-wrap" style={{ minWidth: '200px' }}>
                  <Search size={15} className="sources-search-icon" aria-hidden="true" />
                  <input
                    type="search"
                    className="sources-search-input"
                    style={{ height: '34px' }}
                    placeholder="Search source or issue..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                </div>

                {['All', 'Critical', 'High', 'Medium', 'Low'].map((sev) => (
                  <button
                    key={sev}
                    type="button"
                    className={`filter-chip ${severityFilter === sev ? 'active' : ''}`}
                    onClick={() => setSeverityFilter(sev)}
                  >
                    {sev}
                  </button>
                ))}
              </div>
            </div>

            <div className="figma-table-wrap">
              <table className="figma-table" style={{ minWidth: '0', width: '100%' }}>
                <thead>
                  <tr>
                    <th style={{ width: '24%' }}>Issue</th>
                    <th style={{ width: '39%' }}>What Happened &amp; What to Check</th>
                    <th style={{ width: '12%' }}>Severity</th>
                    <th style={{ width: '11%' }}>Status</th>
                    <th style={{ width: '14%', textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFindings.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: '#64748b', padding: '24px' }}>
                        No issues match the current filter.
                      </td>
                    </tr>
                  ) : (
                    filteredFindings.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>{item.title}</div>
                          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                            {item.category} &middot; {item.source_name}
                            {item.uploaded_by_name ? ` · By ${item.uploaded_by_name}` : ''}
                          </div>
                        </td>
                        <td style={{ maxWidth: '380px' }}>
                          <div style={{ fontSize: '13px', color: '#1e293b' }}>{item.reason}</div>
                          <div style={{ fontSize: '12px', color: '#475569', marginTop: '3px' }}>
                            <strong>Check:</strong> {item.recommendation}
                          </div>
                          {item.resolved_by_name && (
                            <div style={{ fontSize: '11.5px', color: '#047857', marginTop: '2px' }}>
                              Resolved by {item.resolved_by_name}
                            </div>
                          )}
                        </td>
                        <td>
                          <span className={`cs-pill ${getSeverityPillClass(item.severity)}`}>
                            <span className="cs-pill-dot" aria-hidden="true" />
                            {item.severity}
                          </span>
                        </td>
                        <td>
                          <span
                            className={`cs-pill ${
                              item.status === 'Resolved' ? 'cs-pill-resolved' : 'cs-pill-open'
                            }`}
                          >
                            {item.status}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                          {item.can_resolve === false ? (
                            <span style={{ fontSize: '12px', color: '#64748b' }}>Read-only</span>
                          ) : (
                            <button
                              type="button"
                              className="btn-outline-soft"
                              style={{ height: '30px', padding: '0 10px', fontSize: '12px' }}
                              disabled={updatingId === item.id}
                              onClick={() => handleToggleStatus(item)}
                            >
                              {item.status === 'Open' ? 'Mark Resolved' : 'Reopen'}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}

export default AnomalyVisibility;
