import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useOutletContext, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  CloudUpload,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileQuestion,
  FileText,
  FileX2,
  Radio,
  RefreshCw,
  TrendingDown,
  TrendingUp,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import DatasetSwitcher from '../components/DatasetSwitcher';
import ExportReportModal from '../components/ExportReportModal';
import ScopeSwitcher from '../components/ScopeSwitcher';
import SeverityIndicator from '../components/SeverityIndicator';
import TelemetryVolumeChart from '../components/TelemetryVolumeChart';
import { TIME_RANGE_OPTIONS } from '../data/dashboardData';
import { apiRequest, getUserRole } from '../utils/api';
import { openBlobInNewTab } from '../utils/reportGenerator';
import '../styles/dashboard.css';
import '../styles/pages.css';

const AVATAR_PALETTES = [
  { bg: '#f0ecfe', fg: '#6d28d9' },
  { bg: '#e6f7ef', fg: '#047857' },
  { bg: '#fff0e5', fg: '#c2410c' },
  { bg: '#e6f2fe', fg: '#1d4ed8' },
  { bg: '#fce7f3', fg: '#be185d' },
];

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
}

function formatRelativeTime(isoString) {
  if (!isoString) return '—';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hr ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return '1 day ago';
  if (diffDays < 30) return `${diffDays} days ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getIssueMeta(name) {
  switch (name) {
    case 'Stopped reporting':
      return { label: 'Stopped reporting', bg: '#fee2e2', fg: '#dc2626', Icon: Radio };
    case 'Bad date/time':
    case 'Invalid timestamps':
      return { label: 'Invalid timestamps', bg: '#fef3c7', fg: '#d97706', Icon: Clock };
    case 'Missing info':
    case 'Missing fields':
      return { label: 'Missing fields', bg: '#f3e8ff', fg: '#7c3aed', Icon: FileQuestion };
    case 'Duplicate logs':
      return { label: 'Duplicate logs', bg: '#e0f2fe', fg: '#0284c7', Icon: Copy };
    case 'Unusual drop':
      return { label: 'Unusual drop', bg: '#fee2e2', fg: '#b91c1c', Icon: TrendingDown };
    case 'Unusual spike':
      return { label: 'Unusual spike', bg: '#ffedd5', fg: '#ea580c', Icon: TrendingUp };
    default:
      return { label: name || 'Unusual pattern', bg: '#e0e7ff', fg: '#4338ca', Icon: Activity };
  }
}

function getHealthDotColor(score) {
  if (score == null) return '#cbd5e1';
  if (score < 50) return '#f87171';
  if (score < 80) return '#fbbf24';
  return '#4ade80';
}

function HeroShieldGraphic() {
  return (
    <svg
      className="hero-score-shield"
      width="104"
      height="104"
      viewBox="0 0 112 112"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="heroShieldOuter" x1="20" y1="10" x2="92" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="rgba(255,255,255,0.42)" />
          <stop offset="100%" stopColor="rgba(147,197,253,0.12)" />
        </linearGradient>
        <linearGradient id="heroShieldInner" x1="28" y1="20" x2="86" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="rgba(59,130,246,0.55)" />
          <stop offset="100%" stopColor="rgba(15,52,140,0.45)" />
        </linearGradient>
      </defs>
      <path
        d="M56 10L18 25.5v27.5c0 24.4 15.8 46.2 38 53 22.2-6.8 38-28.6 38-53V25.5L56 10z"
        fill="url(#heroShieldOuter)"
        stroke="rgba(255,255,255,0.48)"
        strokeWidth="1.5"
      />
      <path
        d="M56 20L27 32v21.2c0 18.6 12 35.3 29 40.6 17-5.3 29-22 29-40.6V32L56 20z"
        fill="url(#heroShieldInner)"
        stroke="rgba(255,255,255,0.28)"
        strokeWidth="1.2"
      />
      <path
        d="M32 56h12l7.5-17.5 9.5 33 7.5-15.5h12"
        stroke="#ffffff"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DriveTriangleIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M8.5 3h7l6 10.5h-7L8.5 3z" fill="#fbbc04" />
      <path d="M2.5 13.5L8.5 3l3.5 6-6 10.5L2.5 13.5z" fill="#0f9d58" />
      <path d="M6 19.5l3.5-6h12l-3.5 6H6z" fill="#4285f4" />
    </svg>
  );
}

function FileTypeBadge({ fileName = '' }) {
  const lower = String(fileName).toLowerCase();
  if (lower.endsWith('.json')) {
    return (
      <span className="file-type-badge file-type-json" aria-hidden="true">
        <FileText size={13} strokeWidth={2.2} />
        <span>JSON</span>
      </span>
    );
  }
  if (lower.endsWith('.csv')) {
    return (
      <span className="file-type-badge file-type-csv" aria-hidden="true">
        <FileText size={13} strokeWidth={2.2} />
        <span>CSV</span>
      </span>
    );
  }
  return (
    <span className="file-type-badge file-type-log" aria-hidden="true">
      <FileText size={13} strokeWidth={2.2} />
      <span>LOG</span>
    </span>
  );
}

function Dashboard() {
  const navigate = useNavigate();
  const outletCtx = useOutletContext() || {};
  const globalSearch = outletCtx.globalSearch || '';
  const [searchParams] = useSearchParams();
  const isCompanyAdmin = getUserRole() === 'admin';

  const [scopeKey, setScopeKey] = useState('all');
  const [uploadId, setUploadId] = useState(() => searchParams.get('upload_id') || '');
  const [timeRange, setTimeRange] = useState('7d');
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [reviewMenuOpen, setReviewMenuOpen] = useState(false);
  const [alertDismissed, setAlertDismissed] = useState(false);
  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [exportBanner, setExportBanner] = useState(null);
  const [overview, setOverview] = useState(null);
  const [teamEmployees, setTeamEmployees] = useState([]);
  const [dbUploads, setDbUploads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(null);
  const rangeMenuRef = useRef(null);
  const reviewMenuRef = useRef(null);

  const targetUserId = scopeKey && scopeKey !== 'all' ? Number(scopeKey) : null;
  const userQueryParam = targetUserId ? `&target_user_id=${targetUserId}` : '';
  const uploadQueryParam = uploadId ? `&upload_id=${encodeURIComponent(uploadId)}` : '';
  const historyQuery = targetUserId ? `?target_user_id=${targetUserId}` : '';

  const handleManualRefresh = useCallback(() => {
    setRefreshing(true);
    setAlertDismissed(false);
    setRefreshTick((t) => t + 1);
  }, []);

  useEffect(() => {
    let ignore = false;
    Promise.allSettled([
      apiRequest(
        `/api/analysis/overview?range=${encodeURIComponent(timeRange)}${userQueryParam}${uploadQueryParam}`,
        { auth: true },
      ),
      apiRequest(`/api/ingestion/history${historyQuery}`, { auth: true }),
      isCompanyAdmin ? apiRequest('/api/access/team-summary', { auth: true }) : Promise.resolve(null),
    ])
      .then(([overviewRes, uploadsRes, teamRes]) => {
        if (ignore) return;
        if (overviewRes.status === 'fulfilled' && overviewRes.value) {
          setOverview(overviewRes.value);
        }
        if (uploadsRes.status === 'fulfilled' && Array.isArray(uploadsRes.value?.uploads)) {
          setDbUploads(uploadsRes.value.uploads);
        }
        if (teamRes.status === 'fulfilled' && Array.isArray(teamRes.value?.employees)) {
          setTeamEmployees(teamRes.value.employees);
        }
        setLastUpdatedAt(new Date().toISOString());
      })
      .finally(() => {
        if (!ignore) {
          setLoading(false);
          setRefreshing(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, [timeRange, userQueryParam, uploadQueryParam, historyQuery, isCompanyAdmin, refreshTick]);

  useEffect(() => {
    if (!rangeMenuOpen && !reviewMenuOpen) return undefined;

    const handleClickOutside = (event) => {
      if (rangeMenuRef.current && !rangeMenuRef.current.contains(event.target)) {
        setRangeMenuOpen(false);
      }
      if (reviewMenuRef.current && !reviewMenuRef.current.contains(event.target)) {
        setReviewMenuOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setRangeMenuOpen(false);
        setReviewMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [rangeMenuOpen, reviewMenuOpen]);

  const activeRangeOption =
    TIME_RANGE_OPTIONS.find((opt) => opt.value === timeRange) || TIME_RANGE_OPTIONS[0];
  const normalizedQuery = globalSearch.trim().toLowerCase();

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
        last_analyzed_at: null,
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
    const rawList =
      Array.isArray(overview?.recent_uploads) && overview.recent_uploads.length > 0
        ? overview.recent_uploads
        : dbUploads;
    const filtered = normalizedQuery
      ? rawList.filter(
          (item) =>
            String(item.file_name || '').toLowerCase().includes(normalizedQuery) ||
            String(item.uploaded_by_name || '').toLowerCase().includes(normalizedQuery) ||
            String(item.source_type || '').toLowerCase().includes(normalizedQuery),
        )
      : rawList;

    return filtered.slice(0, 5).map((item) => {
      const sourceType = String(item.source_type || '').toLowerCase();
      const isDrive = sourceType.includes('drive');
      return {
        id: item.id,
        file: item.file_name,
        uploadedBy: item.uploaded_by_name || '',
        isDrive,
        sourceLabel: isDrive ? 'Drive sync' : 'Manual',
        records: Number(item.total_records || 0).toLocaleString(),
        rejected: Number(item.records_rejected || 0).toLocaleString(),
        uploadedAgo: formatRelativeTime(item.created_at),
        hasHighRejection:
          Number(item.total_records || 0) > 0 &&
          Number(item.records_rejected || 0) / Number(item.total_records || 1) > 0.03,
      };
    });
  }, [overview, dbUploads, normalizedQuery]);

  const issuesByType = Array.isArray(overview?.issues_by_type) ? overview.issues_by_type : [];
  const totalOpenForPct =
    stats.open_issues > 0
      ? stats.open_issues
      : issuesByType.reduce((acc, item) => acc + Number(item.count || 0), 0);

  const showAlertBanner =
    !alertDismissed &&
    overview?.has_data &&
    (stats.silent_sources > 0 || stats.critical_issues > 0);

  const alertLead =
    stats.silent_sources > 0
      ? `${stats.silent_sources} source${stats.silent_sources === 1 ? '' : 's'} stopped reporting`
      : `${stats.critical_issues} urgent issue${stats.critical_issues === 1 ? '' : 's'} need attention`;

  const alertBody =
    stats.silent_sources > 0
      ? 'Check the connections to restore log coverage.'
      : 'Inspect the flagged telemetry events and resolve critical findings.';

  const lastUpdatedLabel = lastUpdatedAt
    ? `Last updated ${formatRelativeTime(lastUpdatedAt)}`
    : 'Syncing live telemetry';

  const scoreVal = overview?.health_score != null ? Number(overview.health_score).toFixed(1) : '—';
  const healthLabel = overview?.health_label || (overview?.has_data ? 'Healthy' : 'No data yet');

  return (
    <div className="dashboard-page">
      {/* Page Heading Row */}
      <div className="dashboard-heading-row">
        <div className="dashboard-heading-left">
          <h1 className="dashboard-title">Telemetry health</h1>
          <div className="dashboard-updated-row">
            <span className="dashboard-live-dot" aria-hidden="true" />
            <span className="dashboard-updated-text">{lastUpdatedLabel}</span>
            <button
              type="button"
              className={refreshing ? 'dashboard-refresh-btn spinning' : 'dashboard-refresh-btn'}
              onClick={handleManualRefresh}
              aria-label="Refresh dashboard data"
              title="Refresh data"
            >
              <RefreshCw size={13} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="dashboard-controls">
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

          <div className="time-range-wrapper" ref={rangeMenuRef}>
            <button
              type="button"
              className="dash-pill-btn"
              aria-haspopup="menu"
              aria-expanded={rangeMenuOpen}
              onClick={() => setRangeMenuOpen((open) => !open)}
            >
              <Calendar size={15} className="dash-pill-icon" aria-hidden="true" />
              <span>{activeRangeOption.label}</span>
              <ChevronDown size={14} className="dash-pill-chevron" aria-hidden="true" />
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
                      option.value === timeRange ? 'time-range-option selected' : 'time-range-option'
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
            className="dash-export-btn"
            onClick={() => setExportModalOpen(true)}
          >
            <Download size={15} aria-hidden="true" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Export confirmation notice */}
      {exportBanner && (
        <div className="dash-export-banner" role="status">
          <span className="dash-export-banner-text">
            <CheckCircle2 size={16} aria-hidden="true" />
            <span>
              Exported <strong>{exportBanner.savedName}</strong>
              {exportBanner.archivedInDb ? ' and saved in Reports History.' : '.'}
            </span>
          </span>
          <div className="dash-export-banner-actions">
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
              className="dash-alert-close"
              aria-label="Dismiss export notice"
              onClick={() => setExportBanner(null)}
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

      {!loading && overview && !overview.has_data ? (
        <section className="simple-empty-state">
          <CloudUpload size={38} color="#1a6df2" aria-hidden="true" />
          <h2>Welcome to CyberScope</h2>
          <p>
            Upload your first CSV or JSON security log file to get a live health score, catch
            missing information, and spot silent logging sources.
          </p>
          <button
            type="button"
            className="dash-export-btn"
            style={{ height: '42px', padding: '0 20px' }}
            onClick={() => navigate('/telemetry')}
          >
            <CloudUpload size={16} aria-hidden="true" />
            <span>Upload First Log File</span>
          </button>
        </section>
      ) : (
        <>
          {/* 5 KPI Cards Row */}
          <section className="hero-kpi-grid" aria-label="Telemetry health summary metrics">
            {/* Hero Blue Health Score Card */}
            <div className="hero-score-card">
              <div className="hero-score-content">
                <span className="hero-score-label">Health score</span>
                <div className="hero-score-value-row">
                  <span className="hero-score-number">{loading ? '—' : scoreVal}</span>
                  <span className="hero-score-denom">/ 100</span>
                </div>
                <div className="hero-score-status">
                  <span
                    className="hero-score-dot"
                    style={{ backgroundColor: getHealthDotColor(overview?.health_score) }}
                    aria-hidden="true"
                  />
                  <span>{healthLabel}</span>
                </div>
              </div>
              <HeroShieldGraphic />
            </div>

            {/* White KPI Cards */}
            <div className="kpi-white-card">
              <div className="kpi-white-top">
                <span className="kpi-white-label">Logs checked</span>
                <span className="kpi-icon-badge kpi-icon-blue" aria-hidden="true">
                  <Database size={16} />
                </span>
              </div>
              <div className="kpi-white-value">
                {loading ? '—' : Number(stats.total_records || 0).toLocaleString()}
              </div>
              <div className="kpi-white-sub">
                {stats.total_uploads} file{stats.total_uploads === 1 ? '' : 's'} analyzed
              </div>
            </div>

            <div className="kpi-white-card">
              <div className="kpi-white-top">
                <span className="kpi-white-label">Valid logs</span>
                <span className="kpi-icon-badge kpi-icon-green" aria-hidden="true">
                  <CheckCircle2 size={16} />
                </span>
              </div>
              <div className="kpi-white-value">
                {loading ? '—' : Number(stats.accepted_records || 0).toLocaleString()}
              </div>
              <div className="kpi-white-sub">
                <strong className="kpi-accent-green">{stats.completeness_pct}%</strong> complete
              </div>
            </div>

            <div className="kpi-white-card">
              <div className="kpi-white-top">
                <span className="kpi-white-label">Skipped rows</span>
                <span className="kpi-icon-badge kpi-icon-amber" aria-hidden="true">
                  <FileX2 size={16} />
                </span>
              </div>
              <div className="kpi-white-value">
                {loading ? '—' : Number(stats.rejected_records || 0).toLocaleString()}
              </div>
              <div className="kpi-white-sub">{stats.rejected_pct}% of total</div>
            </div>

            <div className="kpi-white-card">
              <div className="kpi-white-top">
                <span className="kpi-white-label">Open issues</span>
                <span className="kpi-icon-badge kpi-icon-red" aria-hidden="true">
                  <AlertTriangle size={16} />
                </span>
              </div>
              <div className="kpi-white-value">{loading ? '—' : stats.open_issues}</div>
              <div className="kpi-white-sub">
                {stats.critical_issues > 0 ? (
                  <span className="kpi-urgent-inline">
                    <span className="kpi-urgent-dot" aria-hidden="true" />
                    <strong>{stats.critical_issues} urgent</strong>
                  </span>
                ) : (
                  <span className="kpi-accent-green">All clear</span>
                )}
              </div>
            </div>
          </section>

          {/* Dismissible Alert Banner */}
          {showAlertBanner && (
            <div className="dash-alert-banner" role="alert">
              <div className="dash-alert-left">
                {stats.silent_sources > 0 ? (
                  <WifiOff size={16} className="dash-alert-icon" aria-hidden="true" />
                ) : (
                  <AlertTriangle size={16} className="dash-alert-icon" aria-hidden="true" />
                )}
                <span className="dash-alert-lead">{alertLead}</span>
                <span className="dash-alert-divider" aria-hidden="true" />
                <span className="dash-alert-body">{alertBody}</span>
              </div>

              <div className="dash-alert-actions">
                <div className="dash-review-wrap" ref={reviewMenuRef}>
                  <button
                    type="button"
                    className="dash-review-btn"
                    onClick={() => setReviewMenuOpen((open) => !open)}
                    aria-haspopup="menu"
                    aria-expanded={reviewMenuOpen}
                  >
                    <span>Review sources</span>
                    <ChevronDown size={14} aria-hidden="true" />
                  </button>
                  {reviewMenuOpen && (
                    <div className="time-range-menu" role="menu">
                      <button
                        type="button"
                        role="menuitem"
                        className="time-range-option"
                        onClick={() => {
                          setReviewMenuOpen(false);
                          navigate('/sources');
                        }}
                      >
                        Telemetry Sources
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className="time-range-option"
                        onClick={() => {
                          setReviewMenuOpen(false);
                          navigate('/anomalies');
                        }}
                      >
                        Inspect Open Issues
                      </button>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="dash-alert-close"
                  aria-label="Dismiss alert banner"
                  onClick={() => setAlertDismissed(true)}
                >
                  <X size={16} />
                </button>
              </div>
            </div>
          )}

          {/* Team Workspaces (Admin Only) */}
          {isCompanyAdmin && teamEmployees.length > 0 && scopeKey === 'all' && (
            <section className="team-workspaces-section" aria-label="Team workspaces">
              <div className="team-section-header">
                <div className="team-section-title-wrap">
                  <h2 className="team-section-title">Team workspaces</h2>
                  <span className="team-count-pill">{teamEmployees.length}</span>
                </div>
                <button
                  type="button"
                  className="dash-inline-link"
                  onClick={() => navigate('/users')}
                >
                  <Users size={15} aria-hidden="true" />
                  <span>Manage &amp; share</span>
                </button>
              </div>

              <div className="team-cards-grid">
                {teamEmployees.map((emp, idx) => {
                  const palette = AVATAR_PALETTES[idx % AVATAR_PALETTES.length];
                  return (
                    <button
                      key={emp.id}
                      type="button"
                      className="team-workspace-card"
                      onClick={() => navigate(`/team/${emp.id}`)}
                    >
                      <div className="team-card-top">
                        <div className="team-card-identity">
                          <span
                            className="team-card-avatar"
                            style={{ backgroundColor: palette.bg, color: palette.fg }}
                            aria-hidden="true"
                          >
                            {getInitials(emp.full_name)}
                          </span>
                          <span className="team-card-name">{emp.full_name}</span>
                        </div>
                        <span className="team-card-arrow" aria-hidden="true">
                          <ArrowUpRight size={15} />
                        </span>
                      </div>

                      <div className="team-card-stats">
                        <div className="team-card-stat">
                          <strong>{emp.uploads_count ?? 0}</strong>
                          <span>Uploads</span>
                        </div>
                        <div className="team-card-stat">
                          <strong>{emp.resolved_issues ?? 0}</strong>
                          <span>Resolved</span>
                        </div>
                        <div className="team-card-stat">
                          <strong>{emp.reports_count ?? 0}</strong>
                          <span>Reports</span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Primary 2-Column Row: Recent uploads & Open issues by type */}
          <div className="dash-main-split">
            <section className="dash-surface-card" aria-label="Recent uploads">
              <div className="dash-surface-header">
                <h2 className="dash-surface-title">Recent uploads</h2>
                <button
                  type="button"
                  className="dash-inline-link"
                  onClick={() => navigate('/telemetry')}
                >
                  <span>View all</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>

              <div className="dash-table-wrap">
                <table className="dash-uploads-table">
                  <thead>
                    <tr>
                      <th>File name</th>
                      <th>Source</th>
                      <th className="col-num">Rows</th>
                      <th className="col-num">Skipped</th>
                      <th className="col-num">Uploaded</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedImports.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="empty-table-cell">
                          {normalizedQuery
                            ? 'No uploaded files match your search.'
                            : 'No uploads yet.'}
                        </td>
                      </tr>
                    ) : (
                      displayedImports.map((item, idx) => (
                        <tr key={`${item.id || item.file}-${idx}`}>
                          <td>
                            <div className="dash-file-cell">
                              <FileTypeBadge fileName={item.file} />
                              <div className="dash-file-meta">
                                <span className="dash-file-name">{item.file}</span>
                                {item.uploadedBy && (
                                  <span className="dash-file-by">by {item.uploadedBy}</span>
                                )}
                              </div>
                            </div>
                          </td>
                          <td>
                            <span className="dash-source-cell">
                              {item.isDrive ? (
                                <DriveTriangleIcon />
                              ) : (
                                <CloudUpload size={14} className="dash-source-manual-icon" aria-hidden="true" />
                              )}
                              <span>{item.sourceLabel}</span>
                            </span>
                          </td>
                          <td className="col-num dash-num-strong">{item.records}</td>
                          <td
                            className={
                              item.hasHighRejection
                                ? 'col-num dash-num-strong rejected-high'
                                : 'col-num'
                            }
                          >
                            {item.rejected}
                          </td>
                          <td className="col-num dash-time-cell">{item.uploadedAgo}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="dash-surface-card" aria-label="Open issues by type">
              <div className="dash-surface-header">
                <h2 className="dash-surface-title">Open issues by type</h2>
                <button
                  type="button"
                  className="dash-inline-link"
                  onClick={() => navigate('/anomalies')}
                >
                  <span>View all</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>

              {issuesByType.length === 0 ? (
                <div className="dash-issues-empty">
                  <CheckCircle2 size={20} color="#10b981" aria-hidden="true" />
                  <span>Nothing flagged — your uploaded logs look healthy.</span>
                </div>
              ) : (
                <div className="dash-issues-list">
                  {issuesByType.map((item) => {
                    const meta = getIssueMeta(item.name);
                    const Icon = meta.Icon;
                    const pct =
                      totalOpenForPct > 0
                        ? ((Number(item.count || 0) / totalOpenForPct) * 100).toFixed(1)
                        : '0.0';
                    return (
                      <button
                        key={item.name}
                        type="button"
                        className="dash-issue-row"
                        onClick={() => navigate('/anomalies')}
                      >
                        <div className="dash-issue-left">
                          <span
                            className="dash-issue-icon"
                            style={{ backgroundColor: meta.bg, color: meta.fg }}
                            aria-hidden="true"
                          >
                            <Icon size={15} />
                          </span>
                          <span className="dash-issue-name">{meta.label}</span>
                        </div>
                        <div className="dash-issue-right">
                          <strong className="dash-issue-count">{item.count}</strong>
                          <span className="dash-issue-pct">{pct}%</span>
                          <ChevronRight size={14} className="dash-issue-chevron" aria-hidden="true" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Secondary Below-the-Fold Analytics Row */}
          <div className="dash-secondary-split">
            <section className="dash-surface-card" aria-label="Telemetry volume chart">
              <div className="dash-surface-header">
                <div>
                  <h2 className="dash-surface-title">Log activity over time</h2>
                  <p className="dash-surface-meta">
                    Hover over any point to compare actual logs against the normal range
                  </p>
                </div>
              </div>
              <TelemetryVolumeChart data={overview?.volume_series || []} showLegend />
            </section>

            <section className="dash-surface-card" aria-label="Top issues to check">
              <div className="dash-surface-header">
                <h2 className="dash-surface-title">Top issues to check</h2>
                <button
                  type="button"
                  className="dash-inline-link"
                  onClick={() => navigate('/anomalies')}
                >
                  <span>See all</span>
                  <ArrowRight size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="dash-table-wrap">
                <table className="dash-uploads-table">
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
                            <div className="dash-file-name">{item.title}</div>
                            <div className="dash-file-by">
                              {item.recommendation}
                              {item.uploaded_by_name ? ` · By ${item.uploaded_by_name}` : ''}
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
        </>
      )}

      {exportModalOpen && (
        <ExportReportModal
          onClose={() => setExportModalOpen(false)}
          timeRange={timeRange}
          targetUserId={targetUserId}
          initialUploadId={uploadId}
          uploads={dbUploads.length > 0 ? dbUploads : overview?.recent_uploads || []}
          onExportComplete={(info) => setExportBanner(info)}
        />
      )}
    </div>
  );
}

export default Dashboard;
