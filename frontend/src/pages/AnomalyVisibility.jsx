import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, EyeOff, Search } from 'lucide-react';
import TelemetryVolumeChart from '../components/TelemetryVolumeChart';
import {
  DASHBOARD_DATA_BY_RANGE,
  OPEN_ANOMALIES,
  RECENT_FINDINGS,
  VISIBILITY_GAPS,
} from '../data/dashboardData';
import '../styles/dashboard.css';
import '../styles/pages.css';

function AnomalyVisibility() {
  const [searchQuery, setSearchQuery] = useState('');
  const [severityFilter, setSeverityFilter] = useState('All');
  const [resolvedSources, setResolvedSources] = useState({});

  const range7d = DASHBOARD_DATA_BY_RANGE['7d'];
  const activeSourcesMetric = range7d.metrics.find((m) => m.id === 'active-sources') || range7d.metrics[1];
  const criticalSeverity = OPEN_ANOMALIES.severities[0];
  const volumeBelowBaseline = OPEN_ANOMALIES.breakdown[0];

  const filteredGaps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return VISIBILITY_GAPS.filter((item) => {
      const matchesQuery =
        !q ||
        item.source.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      const matchesSeverity =
        severityFilter === 'All' || item.severity === severityFilter;
      return matchesQuery && matchesSeverity;
    });
  }, [searchQuery, severityFilter]);

  const filteredFindings = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return RECENT_FINDINGS.filter((item) => {
      const matchesQuery =
        !q ||
        item.source.toLowerCase().includes(q) ||
        item.finding.toLowerCase().includes(q);
      const matchesSeverity =
        severityFilter === 'All' || item.severity === severityFilter;
      return matchesQuery && matchesSeverity;
    });
  }, [searchQuery, severityFilter]);

  const toggleResolved = (sourceName) => {
    setResolvedSources((prev) => ({
      ...prev,
      [sourceName]: !prev[sourceName],
    }));
  };

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <h1 className="figma-page-title">Anomaly &amp; Visibility</h1>
          <p className="figma-page-subtitle">
            Detect unusual telemetry volume drops, silent sources, and monitoring blind spots.
          </p>
        </div>
      </div>

      <section className="quality-kpi-grid" aria-label="Anomaly summary cards">
        <div className="quality-kpi-card">
          <div className="quality-kpi-icon amber" aria-hidden="true">
            <AlertTriangle size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Open Anomalies</span>
            <span className="quality-kpi-value">{OPEN_ANOMALIES.total}</span>
            <span className="quality-kpi-trend">
              <strong>{criticalSeverity.count} critical</strong> require review
            </span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon purple" aria-hidden="true">
            <EyeOff size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Visibility Gaps</span>
            <span className="quality-kpi-value">{VISIBILITY_GAPS.length}</span>
            <span className="quality-kpi-trend">Late or silent log streams</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon blue" aria-hidden="true">
            <AlertTriangle size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Volume Below Baseline</span>
            <span className="quality-kpi-value">{volumeBelowBaseline.count}</span>
            <span className="quality-kpi-trend">Sudden drops flagged</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon green" aria-hidden="true">
            <CheckCircle2 size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Active Sources</span>
            <span className="quality-kpi-value">{activeSourcesMetric.value}</span>
            <span className="quality-kpi-trend">{activeSourcesMetric.subtext}</span>
          </div>
        </div>
      </section>

      <section
        className="figma-card"
        style={{ padding: '18px 20px' }}
        aria-label="Telemetry volume anomaly timeline"
      >
        <div className="figma-card-title-wrap" style={{ marginBottom: '10px' }}>
          <AlertTriangle size={19} color="#162a4b" aria-hidden="true" />
          <h2 className="figma-card-title">Telemetry Volume vs Expected Range</h2>
        </div>
        <TelemetryVolumeChart data={range7d.volumeSeries} xAxisTicks={range7d.xAxisTicks} />
      </section>

      <section className="figma-card" aria-label="Visibility gaps table">
        <div className="figma-card-header">
          <div className="figma-card-title-wrap">
            <EyeOff size={19} color="#162a4b" aria-hidden="true" />
            <h2 className="figma-card-title">Visibility Gaps &amp; Silent Sources</h2>
          </div>

          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <Search
                size={15}
                style={{
                  position: 'absolute',
                  left: '11px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#7a8eaf',
                }}
                aria-hidden="true"
              />
              <input
                type="text"
                className="figma-filter-input"
                style={{ minWidth: '200px' }}
                placeholder="Filter sources..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Filter visibility gaps"
              />
            </div>

            <select
              className="figma-filter-select"
              value={severityFilter}
              onChange={(e) => setSeverityFilter(e.target.value)}
              aria-label="Filter by severity"
            >
              <option value="All">All Severities</option>
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>
          </div>
        </div>

        <div className="figma-table-wrap">
          <table className="figma-table">
            <thead>
              <tr>
                <th>Source</th>
                <th>Category</th>
                <th>Expected Schedule</th>
                <th>Last Event</th>
                <th>Severity</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredGaps.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: '#5c719c', padding: '24px' }}>
                    No visibility gaps match the current filter.
                  </td>
                </tr>
              ) : (
                filteredGaps.map((gap) => {
                  const isResolved = Boolean(resolvedSources[gap.source]);
                  return (
                    <tr key={gap.source}>
                      <td style={{ fontWeight: 600 }}>{gap.source}</td>
                      <td>{gap.category}</td>
                      <td>{gap.expected}</td>
                      <td>{gap.lastEvent}</td>
                      <td>
                        <span className={`cs-pill cs-pill-${gap.severity.toLowerCase()}`}>
                          <span className="cs-pill-dot" />
                          {gap.severity}
                        </span>
                      </td>
                      <td>
                        <span className={`cs-pill ${isResolved ? 'cs-pill-resolved' : 'cs-pill-open'}`}>
                          <span className="cs-pill-dot" />
                          {isResolved ? 'Acknowledged' : 'Open'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn-outline-soft"
                          style={{ height: '32px', padding: '0 12px', fontSize: '12.5px' }}
                          onClick={() => toggleResolved(gap.source)}
                        >
                          {isResolved ? 'Reopen' : 'Acknowledge'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="figma-card" aria-label="Recent anomaly findings">
        <div className="figma-card-header">
          <div className="figma-card-title-wrap">
            <AlertTriangle size={19} color="#162a4b" aria-hidden="true" />
            <h2 className="figma-card-title">Recent Anomaly Findings</h2>
          </div>
        </div>

        <div className="figma-table-wrap">
          <table className="figma-table">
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
                  <td colSpan={6} style={{ textAlign: 'center', color: '#5c719c', padding: '24px' }}>
                    No anomaly findings match the current filter.
                  </td>
                </tr>
              ) : (
                filteredFindings.map((item) => (
                  <tr key={item.id}>
                    <td style={{ fontWeight: 600 }}>{item.id}</td>
                    <td>{item.detected}</td>
                    <td>{item.finding}</td>
                    <td>{item.source}</td>
                    <td>
                      <span className={`cs-pill cs-pill-${item.severity.toLowerCase()}`}>
                        <span className="cs-pill-dot" />
                        {item.severity}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`cs-pill ${
                          item.status === 'Resolved' ? 'cs-pill-resolved' : 'cs-pill-open'
                        }`}
                      >
                        <span className="cs-pill-dot" />
                        {item.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default AnomalyVisibility;
