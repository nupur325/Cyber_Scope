import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart2,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  MoreVertical,
  TrendingUp,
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
import { apiRequest } from '../utils/api';
import '../styles/pages.css';

const QUALITY_DATA_BY_RANGE = {
  '24h': {
    totalRecords: '8,420',
    recordsDelta: '↑ 6%',
    completeness: '99.1%',
    completenessDelta: '↑ 0.4%',
    issuesCount: 4,
    issuesDelta: '↓ 18%',
    lastAnalysis: 'Nov 20, 2025 • 10:45 AM',
    completePct: 99.1,
    missingPct: 0.6,
    invalidPct: 0.3,
    issuesByType: [
      { name: 'Missing Fields', count: 2, color: '#0863e4' },
      { name: 'Invalid Timestamps', count: 1, color: '#579dfa' },
      { name: 'Duplicate Records', count: 1, color: '#9679f4' },
    ],
  },
  '7d': {
    totalRecords: '48,320',
    recordsDelta: '↑ 12%',
    completeness: '98.5%',
    completenessDelta: '↑ 0.2%',
    issuesCount: 12,
    issuesDelta: '↓ 25%',
    lastAnalysis: 'Nov 20, 2025 • 10:45 AM',
    completePct: 98.5,
    missingPct: 1.0,
    invalidPct: 0.5,
    issuesByType: [
      { name: 'Missing Fields', count: 8, color: '#0863e4' },
      { name: 'Invalid Timestamps', count: 3, color: '#579dfa' },
      { name: 'Duplicate Records', count: 1, color: '#9679f4' },
    ],
  },
  '30d': {
    totalRecords: '194,850',
    recordsDelta: '↑ 19%',
    completeness: '97.9%',
    completenessDelta: '↑ 0.7%',
    issuesCount: 31,
    issuesDelta: '↓ 14%',
    lastAnalysis: 'Nov 20, 2025 • 10:45 AM',
    completePct: 97.9,
    missingPct: 1.4,
    invalidPct: 0.7,
    issuesByType: [
      { name: 'Missing Fields', count: 19, color: '#0863e4' },
      { name: 'Invalid Timestamps', count: 8, color: '#579dfa' },
      { name: 'Duplicate Records', count: 4, color: '#9679f4' },
    ],
  },
};

const INITIAL_ISSUES = [
  {
    id: 1,
    issueType: 'Missing Fields',
    affectedSource: 'Windows Server',
    details: "2.1% of records missing 'event_id'",
    severity: 'High',
    detectedAt: 'Nov 20, 2025 • 09:12 AM',
    status: 'Open',
  },
  {
    id: 2,
    issueType: 'Invalid Timestamps',
    affectedSource: 'Firewall Logs',
    details: 'Timestamps earlier than system start time',
    severity: 'Medium',
    detectedAt: 'Nov 20, 2025 • 08:50 AM',
    status: 'Open',
  },
  {
    id: 3,
    issueType: 'Duplicate Records',
    affectedSource: 'Auth Server',
    details: '3 duplicate entries found',
    severity: 'Low',
    detectedAt: 'Nov 20, 2025 • 08:30 AM',
    status: 'Resolved',
  },
  {
    id: 4,
    issueType: 'Missing Fields',
    affectedSource: 'Endpoint Telemetry',
    details: "1.4% of rows missing 'host' identifier",
    severity: 'Medium',
    detectedAt: 'Nov 19, 2025 • 04:20 PM',
    status: 'Open',
  },
];

function QualityDonutChart({ completePct, missingPct, invalidPct }) {
  const radius = 66;
  const circumference = 2 * Math.PI * radius;
  const completeLen = (completePct / 100) * circumference;
  const missingLen = (missingPct / 100) * circumference;
  const invalidLen = (invalidPct / 100) * circumference;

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
          />
          <circle
            cx="88"
            cy="88"
            r={radius}
            fill="none"
            stroke="#8cb8fb"
            strokeWidth="22"
            strokeDasharray={`${missingLen} ${circumference}`}
            strokeDashoffset={-completeLen}
          />
          <circle
            cx="88"
            cy="88"
            r={radius}
            fill="none"
            stroke="#c4b5fd"
            strokeWidth="22"
            strokeDasharray={`${invalidLen} ${circumference}`}
            strokeDashoffset={-(completeLen + missingLen)}
          />
        </g>
      </svg>
      <div className="quality-donut-center">
        <span className="quality-donut-pct">{completePct}%</span>
        <span className="quality-donut-sub">
          Overall
          <br />
          Quality
        </span>
      </div>
    </div>
  );
}

function Analysis() {
  const [dateRange, setDateRange] = useState('7d');
  const [issues, setIssues] = useState(INITIAL_ISSUES);
  const [showAllIssues, setShowAllIssues] = useState(false);
  const [openMenuId, setOpenMenuId] = useState(null);

  useEffect(() => {
    let ignore = false;

    async function loadUploadedIssues() {
      try {
        const data = await apiRequest('/api/ingestion/history', { auth: true });
        const uploads = Array.isArray(data?.uploads) ? data.uploads : [];
        const dynamicIssues = [];

        uploads.forEach((upload) => {
          const summary = upload.validation_summary || {};
          if (summary.invalid_timestamps > 0) {
            dynamicIssues.push({
              id: `ts-${upload.id}`,
              issueType: 'Invalid Timestamps',
              affectedSource: upload.file_name,
              details: `${summary.invalid_timestamps} row(s) with invalid timestamps`,
              severity: summary.invalid_timestamps > 2 ? 'High' : 'Medium',
              detectedAt: 'From recent upload',
              status: 'Open',
            });
          }
          const missingCols = Object.keys(summary.missing_fields || {});
          if (missingCols.length > 0) {
            dynamicIssues.push({
              id: `mf-${upload.id}`,
              issueType: 'Missing Fields',
              affectedSource: upload.file_name,
              details: `Missing values in: ${missingCols.slice(0, 3).join(', ')}`,
              severity: 'Medium',
              detectedAt: 'From recent upload',
              status: 'Open',
            });
          }
        });

        if (!ignore && dynamicIssues.length > 0) {
          setIssues([...dynamicIssues, ...INITIAL_ISSUES]);
        }
      } catch {
        // Keep baseline issues if backend history is unavailable
      }
    }

    loadUploadedIssues();
    const closeMenu = () => setOpenMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => {
      ignore = true;
      window.removeEventListener('click', closeMenu);
    };
  }, []);

  const currentRange = QUALITY_DATA_BY_RANGE[dateRange] || QUALITY_DATA_BY_RANGE['7d'];

  const visibleIssues = useMemo(
    () => (showAllIssues ? issues : issues.slice(0, 3)),
    [issues, showAllIssues],
  );

  const handleToggleIssueStatus = (issueId) => {
    setIssues((prev) =>
      prev.map((item) =>
        item.id === issueId
          ? { ...item, status: item.status === 'Open' ? 'Resolved' : 'Open' }
          : item,
      ),
    );
    setOpenMenuId(null);
  };

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <h1 className="figma-page-title">Data Quality Analysis</h1>
          <p className="figma-page-subtitle">
            Review the quality of your telemetry data and address any issues.
          </p>
        </div>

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
      </div>

      {/* 4 KPI Cards (Figma 125:5) */}
      <section className="quality-kpi-grid" aria-label="Quality summary metrics">
        <div className="quality-kpi-card">
          <div className="quality-kpi-icon blue" aria-hidden="true">
            <FileText size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Total Records</span>
            <span className="quality-kpi-value">{currentRange.totalRecords}</span>
            <span className="quality-kpi-trend">
              <strong>{currentRange.recordsDelta}</strong> vs previous period
            </span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon green" aria-hidden="true">
            <CheckCircle2 size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Data Completeness</span>
            <span className="quality-kpi-value">{currentRange.completeness}</span>
            <span className="quality-kpi-trend">
              <strong>{currentRange.completenessDelta}</strong> vs previous period
            </span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon amber" aria-hidden="true">
            <AlertTriangle size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Quality Issues</span>
            <span className="quality-kpi-value">{currentRange.issuesCount}</span>
            <span className="quality-kpi-trend">
              <strong>{currentRange.issuesDelta}</strong> vs previous period
            </span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon purple" aria-hidden="true">
            <Clock size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Last Analysis</span>
            <span className="quality-kpi-date">{currentRange.lastAnalysis}</span>
            <div style={{ marginTop: '6px' }}>
              <span className="cs-pill cs-pill-completed">
                <span className="cs-pill-dot" />
                Completed
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Quality Overview Donut + Issues by Type Bar Chart */}
      <section className="quality-charts-grid" aria-label="Quality breakdown charts">
        <div className="quality-chart-card">
          <div className="figma-card-title-wrap">
            <BarChart2 size={20} color="#162a4b" aria-hidden="true" />
            <h2 className="figma-card-title">Quality Overview</h2>
          </div>

          <div className="quality-donut-row">
            <QualityDonutChart
              completePct={currentRange.completePct}
              missingPct={currentRange.missingPct}
              invalidPct={currentRange.invalidPct}
            />

            <div className="quality-legend">
              <div className="quality-legend-item">
                <span className="quality-legend-left">
                  <span className="quality-legend-swatch" style={{ backgroundColor: '#166bf1' }} />
                  <span>Complete Records</span>
                </span>
                <strong>{currentRange.completePct}%</strong>
              </div>
              <div className="quality-legend-item">
                <span className="quality-legend-left">
                  <span className="quality-legend-swatch" style={{ backgroundColor: '#8cb8fb' }} />
                  <span>Missing Fields</span>
                </span>
                <strong>{currentRange.missingPct.toFixed(1)}%</strong>
              </div>
              <div className="quality-legend-item">
                <span className="quality-legend-left">
                  <span className="quality-legend-swatch" style={{ backgroundColor: '#c4b5fd' }} />
                  <span>Invalid Data</span>
                </span>
                <strong>{currentRange.invalidPct.toFixed(1)}%</strong>
              </div>
            </div>
          </div>
        </div>

        <div className="quality-chart-card">
          <div className="figma-card-title-wrap">
            <TrendingUp size={20} color="#162a4b" aria-hidden="true" />
            <h2 className="figma-card-title">Issues by Type</h2>
          </div>

          <div className="quality-bar-chart-wrap">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={currentRange.issuesByType}
                margin={{ top: 24, right: 16, left: -12, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#dee5f6" />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#0d173b', fontSize: 13 }}
                  axisLine={{ stroke: '#dee5f6' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#0d173b', fontSize: 13 }}
                  axisLine={{ stroke: '#dee5f6' }}
                  tickLine={false}
                />
                <Tooltip
                  cursor={{ fill: '#f3f6fd' }}
                  contentStyle={{
                    borderRadius: '8px',
                    border: '1px solid #dee5f6',
                    fontSize: '13px',
                  }}
                />
                <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={96}>
                  {currentRange.issuesByType.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                  <LabelList
                    dataKey="count"
                    position="top"
                    style={{ fill: '#0d173b', fontWeight: 700, fontSize: 14 }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* Detected Issues Table */}
      <section className="figma-card" aria-label="Detected Issues">
        <div className="figma-card-header">
          <div className="figma-card-title-wrap">
            <AlertTriangle size={20} color="#162a4b" aria-hidden="true" />
            <h2 className="figma-card-title">Detected Issues</h2>
          </div>

          <button
            type="button"
            className="figma-card-action-link"
            onClick={() => setShowAllIssues((prev) => !prev)}
          >
            <span>{showAllIssues ? 'Show Top 3 Issues' : 'View All Issues'}</span>
            <ArrowRight size={15} aria-hidden="true" />
          </button>
        </div>

        <div className="figma-table-wrap">
          <table className="figma-table">
            <thead>
              <tr>
                <th>Issue Type</th>
                <th>Affected Source</th>
                <th>Details</th>
                <th>Severity</th>
                <th>Detected At</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visibleIssues.map((issue) => (
                <tr key={issue.id}>
                  <td style={{ fontWeight: 600 }}>{issue.issueType}</td>
                  <td>{issue.affectedSource}</td>
                  <td>{issue.details}</td>
                  <td>
                    <span className={`cs-pill cs-pill-${issue.severity.toLowerCase()}`}>
                      <span className="cs-pill-dot" />
                      {issue.severity}
                    </span>
                  </td>
                  <td>{issue.detectedAt}</td>
                  <td>
                    <span className={`cs-pill cs-pill-${issue.status.toLowerCase()}`}>
                      <span className="cs-pill-dot" />
                      {issue.status}
                    </span>
                  </td>
                  <td>
                    <div className="action-menu-wrap" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="table-icon-btn"
                        aria-label={`Actions for ${issue.issueType}`}
                        onClick={() =>
                          setOpenMenuId(openMenuId === issue.id ? null : issue.id)
                        }
                      >
                        <MoreVertical size={17} />
                      </button>

                      {openMenuId === issue.id && (
                        <div className="action-menu-dropdown" role="menu">
                          <button
                            type="button"
                            className="action-menu-item"
                            onClick={() => handleToggleIssueStatus(issue.id)}
                          >
                            <CheckCircle2 size={15} aria-hidden="true" />
                            <span>
                              {issue.status === 'Open' ? 'Mark Resolved' : 'Reopen Issue'}
                            </span>
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default Analysis;
