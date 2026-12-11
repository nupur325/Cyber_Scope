import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import SeverityIndicator from '../components/SeverityIndicator';
import TelemetryVolumeChart from '../components/TelemetryVolumeChart';
import {
  DASHBOARD_DATA_BY_RANGE,
  LATEST_IMPORTS,
  OPEN_ANOMALIES,
  RECENT_FINDINGS,
  SOURCES_BY_CATEGORY,
  TIME_RANGE_OPTIONS,
  VISIBILITY_GAPS,
} from '../data/dashboardData';
import '../styles/dashboard.css';

function Dashboard() {
  const navigate = useNavigate();

  const [timeRange, setTimeRange] = useState('7d');
  const [rangeMenuOpen, setRangeMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const rangeMenuRef = useRef(null);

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
  const rangeData = DASHBOARD_DATA_BY_RANGE[timeRange] || DASHBOARD_DATA_BY_RANGE['7d'];
  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredGaps = useMemo(() => {
    if (!normalizedQuery) return VISIBILITY_GAPS;
    return VISIBILITY_GAPS.filter(
      (item) =>
        item.source.toLowerCase().includes(normalizedQuery) ||
        item.category.toLowerCase().includes(normalizedQuery) ||
        item.severity.toLowerCase().includes(normalizedQuery),
    );
  }, [normalizedQuery]);

  const filteredFindings = useMemo(() => {
    if (!normalizedQuery) return RECENT_FINDINGS;
    return RECENT_FINDINGS.filter(
      (item) =>
        item.id.toLowerCase().includes(normalizedQuery) ||
        item.finding.toLowerCase().includes(normalizedQuery) ||
        item.source.toLowerCase().includes(normalizedQuery) ||
        item.severity.toLowerCase().includes(normalizedQuery) ||
        item.status.toLowerCase().includes(normalizedQuery),
    );
  }, [normalizedQuery]);

  const handleExportReport = () => {
    const payload = {
      generatedAt: new Date().toISOString(),
      timeRange: activeRangeOption.label,
      metrics: rangeData.metrics,
      sourcesByCategory: SOURCES_BY_CATEGORY,
      openAnomalies: OPEN_ANOMALIES,
      visibilityGaps: filteredGaps,
      recentFindings: filteredFindings,
      latestImports: LATEST_IMPORTS,
    };

    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cyberscope-telemetry-health-${timeRange}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const totalSources = SOURCES_BY_CATEGORY.total;
  const activePct = (SOURCES_BY_CATEGORY.summary.active / totalSources) * 100;
  const unhealthyPct = (SOURCES_BY_CATEGORY.summary.unhealthy / totalSources) * 100;
  const inactivePct = (SOURCES_BY_CATEGORY.summary.inactive / totalSources) * 100;

  return (
    <div className="dashboard-page">
      {/* Page Heading & Controls */}
      <div className="dashboard-heading-row">
        <h1 className="dashboard-title">Telemetry health</h1>

        <div className="dashboard-controls">
          <input
            type="search"
            className="dashboard-search-input"
            placeholder="Search sources or findings"
            aria-label="Search sources or findings"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />

          <div className="time-range-wrapper" ref={rangeMenuRef}>
            <button
              type="button"
              aria-label="Time range"
              aria-expanded={rangeMenuOpen}
              className="time-range-button"
              onClick={() => setRangeMenuOpen((open) => !open)}
            >
              <span>{activeRangeOption.label}</span>
              <ChevronDown size={15} aria-hidden="true" />
            </button>

            {rangeMenuOpen && (
              <div className="time-range-menu" role="listbox" aria-label="Select time range">
                {TIME_RANGE_OPTIONS.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    aria-selected={option.value === timeRange}
                    className={`time-range-option ${option.value === timeRange ? 'selected' : ''}`}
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

          <button type="button" className="btn-secondary" onClick={handleExportReport}>
            Export report
          </button>

          <button
            type="button"
            className="btn-primary"
            onClick={() => navigate('/telemetry')}
          >
            Upload data
          </button>
        </div>
      </div>

      {/* Top KPI Summary Strip */}
      <section className="metrics-strip" aria-label="Telemetry health metrics">
        {rangeData.metrics.map((metric) => (
          <div key={metric.id} className="metric-cell">
            <span className="metric-label">{metric.label}</span>
            <span className="metric-value">{metric.value}</span>
            <span className="metric-subtext">
              {metric.criticalText ? (
                <>
                  <span className="metric-subtext-critical">{metric.criticalText}</span>
                  <span>{metric.subtextSuffix}</span>
                </>
              ) : (
                metric.subtext
              )}
            </span>
          </div>
        ))}
      </section>

      {/* Main 2-Column Content Grid */}
      <div className="dashboard-grid">
        {/* Left Main Column */}
        <div className="dashboard-col-main">
          {/* Telemetry Volume */}
          <section className="panel-card" aria-label="Telemetry volume">
            <div className="panel-header">
              <h2 className="panel-title">Telemetry volume</h2>
              <span className="panel-subtitle">{activeRangeOption.chartSubtitle}</span>
            </div>

            <div className="chart-legend">
              <span className="legend-item">
                <span className="legend-swatch legend-swatch-actual" />
                <span>Actual</span>
              </span>
              <span className="legend-item">
                <span className="legend-swatch legend-swatch-expected" />
                <span>Expected range</span>
              </span>
              <span className="legend-item">
                <span className="legend-swatch legend-swatch-anomaly" />
                <span>Anomaly</span>
              </span>
            </div>

            <TelemetryVolumeChart
              data={rangeData.volumeSeries}
              xAxisTicks={rangeData.xAxisTicks}
            />
          </section>

          {/* Visibility Gaps */}
          <section className="panel-card" aria-label="Visibility gaps">
            <div className="panel-header">
              <h2 className="panel-title">Visibility gaps</h2>
              <span className="panel-subtitle">Sources reporting late or not at all</span>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Source</th>
                    <th>Category</th>
                    <th>Expected</th>
                    <th>Last event</th>
                    <th>Severity</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredGaps.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="empty-table-cell">
                        No visibility gaps match &ldquo;{searchQuery}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredGaps.map((row) => (
                      <tr key={row.source}>
                        <td className="mono-cell">{row.source}</td>
                        <td>{row.category}</td>
                        <td>{row.expected}</td>
                        <td>{row.lastEvent}</td>
                        <td>
                          <SeverityIndicator severity={row.severity} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* Recent Findings */}
          <section className="panel-card" aria-label="Recent findings">
            <div className="panel-header">
              <h2 className="panel-title">Recent findings</h2>
              <span className="panel-subtitle">
                Showing {filteredFindings.length} of {OPEN_ANOMALIES.total}
              </span>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Detected</th>
                    <th>Finding</th>
                    <th>Source</th>
                    <th>Severity</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFindings.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="empty-table-cell">
                        No findings match &ldquo;{searchQuery}&rdquo;.
                      </td>
                    </tr>
                  ) : (
                    filteredFindings.map((row) => (
                      <tr key={row.id}>
                        <td className="mono-cell">{row.id}</td>
                        <td>{row.detected}</td>
                        <td>{row.finding}</td>
                        <td className="mono-cell">{row.source}</td>
                        <td>
                          <SeverityIndicator severity={row.severity} />
                        </td>
                        <td>
                          <span className="status-badge">{row.status}</span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* Right Side Column */}
        <div className="dashboard-col-side">
          {/* Sources by Category */}
          <section className="panel-card" aria-label="Sources by category">
            <div className="panel-header">
              <h2 className="panel-title">Sources by category</h2>
              <span className="panel-subtitle">{SOURCES_BY_CATEGORY.total} total</span>
            </div>

            <div className="sources-summary-body">
              <div
                className="sources-stacked-bar"
                role="img"
                aria-label={`${SOURCES_BY_CATEGORY.summary.active} active, ${SOURCES_BY_CATEGORY.summary.unhealthy} unhealthy, ${SOURCES_BY_CATEGORY.summary.inactive} inactive`}
              >
                <div
                  className="sources-bar-segment sources-bar-active"
                  style={{ width: `${activePct}%` }}
                />
                <div
                  className="sources-bar-segment sources-bar-unhealthy"
                  style={{ width: `${unhealthyPct}%` }}
                />
                <div
                  className="sources-bar-segment sources-bar-inactive"
                  style={{ width: `${inactivePct}%` }}
                />
              </div>

              <div className="sources-legend">
                <span className="legend-item">
                  <span className="legend-swatch sources-bar-active" />
                  <span>Active</span>
                </span>
                <span className="legend-item">
                  <span className="legend-swatch sources-bar-unhealthy" />
                  <span>Unhealthy</span>
                </span>
                <span className="legend-item">
                  <span className="legend-swatch sources-bar-inactive" />
                  <span>Inactive</span>
                </span>
              </div>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Category</th>
                    <th className="col-num">Active</th>
                    <th className="col-num">Unhealthy</th>
                    <th className="col-num">Inactive</th>
                  </tr>
                </thead>
                <tbody>
                  {SOURCES_BY_CATEGORY.rows.map((row) => (
                    <tr key={row.category}>
                      <td>{row.category}</td>
                      <td className="col-num">{row.active}</td>
                      <td className="col-num">{row.unhealthy}</td>
                      <td className="col-num">{row.inactive}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Open Anomalies */}
          <section className="panel-card" aria-label="Open anomalies">
            <div className="panel-header">
              <h2 className="panel-title">Open anomalies</h2>
              <span className="panel-subtitle">{OPEN_ANOMALIES.total} total</span>
            </div>

            <div className="anomalies-body">
              <div className="anomalies-severity-grid">
                {OPEN_ANOMALIES.severities.map((item) => (
                  <div key={item.key} className="anomaly-severity-stat">
                    <span
                      className="anomaly-severity-bar"
                      style={{ backgroundColor: item.color }}
                      aria-hidden="true"
                    />
                    <div>
                      <div className="anomaly-severity-count">{item.count}</div>
                      <div className="anomaly-severity-label">{item.label}</div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="anomalies-breakdown-list">
                {OPEN_ANOMALIES.breakdown.map((item) => {
                  const widthPct = Math.round((item.count / item.max) * 100);
                  return (
                    <div key={item.label} className="anomaly-breakdown-row">
                      <div className="anomaly-breakdown-header">
                        <span>{item.label}</span>
                        <span>{item.count}</span>
                      </div>
                      <div className="anomaly-progress-track">
                        <div
                          className="anomaly-progress-fill"
                          style={{ width: `${widthPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Latest Imports */}
          <section className="panel-card" aria-label="Latest imports">
            <div className="panel-header">
              <h2 className="panel-title">Latest imports</h2>
              <span className="panel-subtitle">Upload and Drive</span>
            </div>

            <div className="data-table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>File</th>
                    <th className="col-num">Records</th>
                    <th className="col-num">Rejected</th>
                  </tr>
                </thead>
                <tbody>
                  {LATEST_IMPORTS.map((row) => (
                    <tr key={row.file}>
                      <td className="mono-cell">{row.file}</td>
                      <td className="col-num">{row.records}</td>
                      <td className={`col-num ${row.hasHighRejection ? 'rejected-high' : ''}`}>
                        {row.rejected}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

export default Dashboard;
