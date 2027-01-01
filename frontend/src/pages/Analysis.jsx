import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  BarChart2,
  Calendar,
  CheckCircle2,
  CloudUpload,
  FileText,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import DatasetSwitcher from '../components/DatasetSwitcher';
import ScopeSwitcher from '../components/ScopeSwitcher';
import { apiRequest } from '../utils/api';
import '../styles/pages.css';

function QualityDonutChart({ completePct, missingPct, invalidPct }) {
  const [hoveredSegment, setHoveredSegment] = useState(null);
  const radius = 66;
  const circumference = 2 * Math.PI * radius;
  const completeLen = (Math.max(0, completePct) / 100) * circumference;
  const missingLen = (Math.max(0, missingPct) / 100) * circumference;
  const invalidLen = (Math.max(0, invalidPct) / 100) * circumference;

  const displayPct = hoveredSegment ? `${hoveredSegment.pct}%` : `${completePct}%`;
  const displayLbl = hoveredSegment ? hoveredSegment.label : 'Complete Data';

  return (
    <div className="quality-donut-wrap">
      <svg width="176" height="176" viewBox="0 0 176 176" aria-hidden="true">
        <circle cx="88" cy="88" r={radius} fill="none" stroke="#e9eef8" strokeWidth="22" />
        <g transform="rotate(-90 88 88)">
          <circle
            cx="88"
            cy="88"
            r={radius}
            fill="none"
            stroke="#166bf1"
            strokeWidth="22"
            strokeDasharray={`${completeLen} ${circumference}`}
            strokeDashoffset={0}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHoveredSegment({ label: 'Complete Data', pct: completePct })}
            onMouseLeave={() => setHoveredSegment(null)}
          >
            <title>{`Complete & valid: ${completePct}%`}</title>
          </circle>
          <circle
            cx="88"
            cy="88"
            r={radius}
            fill="none"
            stroke="#8cb8fb"
            strokeWidth="22"
            strokeDasharray={`${missingLen} ${circumference}`}
            strokeDashoffset={-completeLen}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHoveredSegment({ label: 'Blank Fields', pct: missingPct })}
            onMouseLeave={() => setHoveredSegment(null)}
          >
            <title>{`Blank fields: ${missingPct}%`}</title>
          </circle>
          <circle
            cx="88"
            cy="88"
            r={radius}
            fill="none"
            stroke="#c4b5fd"
            strokeWidth="22"
            strokeDasharray={`${invalidLen} ${circumference}`}
            strokeDashoffset={-(completeLen + missingLen)}
            style={{ cursor: 'pointer' }}
            onMouseEnter={() => setHoveredSegment({ label: 'Bad Date/Time', pct: invalidPct })}
            onMouseLeave={() => setHoveredSegment(null)}
          >
            <title>{`Bad date/time: ${invalidPct}%`}</title>
          </circle>
        </g>
      </svg>
      <div className="quality-donut-center">
        <span className="quality-donut-pct">{displayPct}</span>
        <span className="quality-donut-sub">{displayLbl}</span>
      </div>
    </div>
  );
}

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

function Analysis() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [scopeKey, setScopeKey] = useState('all');
  const [uploadId, setUploadId] = useState(() => searchParams.get('upload_id') || '');
  const [dateRange, setDateRange] = useState('7d');
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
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
      setError(err.message || 'Could not load quality analysis.');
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
        if (!ignore) setError(err.message || 'Could not load quality analysis.');
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [dateRange, userQueryParam, uploadQueryParam]);

  const handleToggleIssue = async (finding) => {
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
    total_records: 0,
    total_uploads: 0,
    completeness_pct: 0,
    rejected_records: 0,
    open_issues: 0,
    critical_issues: 0,
  };
  const breakdown = overview?.quality_breakdown || {
    complete_pct: 0,
    missing_pct: 0,
    invalid_pct: 0,
  };
  const issuesByType = Array.isArray(overview?.issues_by_type) ? overview.issues_by_type : [];
  const allFindings = useMemo(
    () => (Array.isArray(overview?.findings) ? overview.findings : []),
    [overview],
  );
  const visibleFindings = useMemo(
    () => (showAll ? allFindings : allFindings.slice(0, 6)),
    [allFindings, showAll],
  );

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <h1 className="figma-page-title">Quality Analysis</h1>
          <p className="figma-page-subtitle">
            See how clean and complete your uploaded security logs are in plain English.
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
            <label className="date-select-wrap" aria-label="Select analysis time range">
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
          <h2>No log files to analyze yet</h2>
          <p>
            Upload a CSV or JSON telemetry file in Data Ingestion to automatically check for blank fields, repeated rows, and bad dates.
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

          <section className="quality-kpi-grid" aria-label="Quality summary metrics">
            <div className="quality-kpi-card">
              <div className="quality-kpi-icon blue" aria-hidden="true">
                <FileText size={22} />
              </div>
              <div className="quality-kpi-body">
                <span className="quality-kpi-label">Total Logs Checked</span>
                <span className="quality-kpi-value">
                  {loading ? '—' : Number(stats.total_records).toLocaleString()}
                </span>
                <span className="quality-kpi-trend">
                  From {stats.total_uploads} uploaded file{stats.total_uploads === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            <div className="quality-kpi-card">
              <div className="quality-kpi-icon green" aria-hidden="true">
                <CheckCircle2 size={22} />
              </div>
              <div className="quality-kpi-body">
                <span className="quality-kpi-label">Complete Data</span>
                <span className="quality-kpi-value">
                  {loading ? '—' : `${stats.completeness_pct}%`}
                </span>
                <span className="quality-kpi-trend">
                  {Number(stats.rejected_records).toLocaleString()} rows skipped
                </span>
              </div>
            </div>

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
                      <strong className="trend-danger">{stats.critical_issues} urgent</strong> need review
                    </>
                  ) : (
                    'No urgent issues'
                  )}
                </span>
              </div>
            </div>

            <div className="quality-kpi-card">
              <div className="quality-kpi-icon purple" aria-hidden="true">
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

          <section className="quality-charts-grid" aria-label="Data quality visualizations">
            <div className="quality-chart-card">
              <div className="figma-card-title-wrap">
                <CheckCircle2 size={18} color="#166bf1" aria-hidden="true" />
                <h2 className="figma-card-title">How Complete Is Your Data?</h2>
              </div>

              <div className="quality-donut-row" style={{ marginTop: '14px' }}>
                <QualityDonutChart
                  completePct={breakdown.complete_pct}
                  missingPct={breakdown.missing_pct}
                  invalidPct={breakdown.invalid_pct}
                />

                <div className="quality-legend-list">
                  <div className="quality-legend-item">
                    <span className="quality-legend-swatch" style={{ backgroundColor: '#166bf1' }} />
                    <span>Complete &amp; valid ({breakdown.complete_pct}%)</span>
                  </div>
                  <div className="quality-legend-item">
                    <span className="quality-legend-swatch" style={{ backgroundColor: '#8cb8fb' }} />
                    <span>Blank fields ({breakdown.missing_pct}%)</span>
                  </div>
                  <div className="quality-legend-item">
                    <span className="quality-legend-swatch" style={{ backgroundColor: '#c4b5fd' }} />
                    <span>Bad date/time ({breakdown.invalid_pct}%)</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="quality-chart-card">
              <div className="figma-card-title-wrap">
                <BarChart2 size={18} color="#166bf1" aria-hidden="true" />
                <h2 className="figma-card-title">Open Issues by Type</h2>
              </div>

              {issuesByType.length === 0 ? (
                <div
                  style={{
                    flex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#065f46',
                    fontSize: '14px',
                    padding: '28px 16px',
                  }}
                >
                  No open issues found — your uploaded logs look clean.
                </div>
              ) : (
                <div style={{ width: '100%', height: '220px', marginTop: '12px' }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={issuesByType}
                      margin={{ top: 20, right: 16, left: -12, bottom: 4 }}
                    >
                      <CartesianGrid vertical={false} stroke="#e6ecf8" />
                      <XAxis
                        dataKey="name"
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: '#334155', fontSize: 12 }}
                      />
                      <YAxis
                        allowDecimals={false}
                        axisLine={false}
                        tickLine={false}
                        tick={{ fill: '#64748b', fontSize: 12 }}
                      />
                      <Tooltip />
                      <Bar dataKey="count" radius={[6, 6, 0, 0]} maxBarSize={52}>
                        {issuesByType.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                        <LabelList dataKey="count" position="top" fill="#0f172a" fontSize={12} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </div>
          </section>

          <section className="figma-card" aria-label="Quality issues table">
            <div className="figma-card-header">
              <div className="figma-card-title-wrap">
                <AlertTriangle size={18} color="#162a4b" aria-hidden="true" />
                <h2 className="figma-card-title">Issues Found ({allFindings.length})</h2>
              </div>

              {allFindings.length > 6 && (
                <button
                  type="button"
                  className="figma-card-action-link"
                  onClick={() => setShowAll((prev) => !prev)}
                >
                  {showAll ? 'Show Less' : `View All (${allFindings.length})`}
                </button>
              )}
            </div>

            <div className="figma-table-wrap">
              <table className="figma-table">
                <thead>
                  <tr>
                    <th>Problem</th>
                    <th>Source / File</th>
                    <th>What to Check</th>
                    <th>Severity</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleFindings.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ textAlign: 'center', color: '#64748b', padding: '24px' }}>
                        No quality issues detected in your uploaded files.
                      </td>
                    </tr>
                  ) : (
                    visibleFindings.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <div style={{ fontWeight: 600, color: '#0f172a' }}>{item.title}</div>
                          <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                            {item.category}
                          </div>
                        </td>
                        <td>
                          <div>{item.source_name}</div>
                          {item.uploaded_by_name && (
                            <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                              By {item.uploaded_by_name}
                            </div>
                          )}
                        </td>
                        <td style={{ maxWidth: '340px', fontSize: '13px', color: '#334155' }}>
                          <div>{item.recommendation}</div>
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
                              onClick={() => handleToggleIssue(item)}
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

export default Analysis;
