const FORMAT_PICKER_CONFIG = {
  HTML: {
    ext: 'html',
    description: 'CyberScope Workable Dashboard Report (HTML)',
    accept: { 'text/html': ['.html'] },
  },
  JSON: {
    ext: 'json',
    description: 'CyberScope JSON Telemetry Snapshot',
    accept: { 'application/json': ['.json'] },
  },
  CSV: {
    ext: 'csv',
    description: 'CyberScope CSV Audit Table (Excel)',
    accept: { 'text/csv': ['.csv'] },
  },
};

export function supportsSaveFilePicker() {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function';
}

export function buildDefaultFilename(format, rangeKey = '7d') {
  const cfg = FORMAT_PICKER_CONFIG[format] || FORMAT_PICKER_CONFIG.HTML;
  const stamp = new Date().toISOString().slice(0, 10);
  return `cyberscope-dashboard-report-${rangeKey}-${stamp}.${cfg.ext}`;
}

export async function promptBrowseSaveLocation(suggestedName, format = 'HTML') {
  if (!supportsSaveFilePicker()) {
    return { supported: false, cancelled: false, fileHandle: null, selectedName: suggestedName };
  }

  const cfg = FORMAT_PICKER_CONFIG[format] || FORMAT_PICKER_CONFIG.HTML;
  try {
    const fileHandle = await window.showSaveFilePicker({
      suggestedName: suggestedName || buildDefaultFilename(format),
      types: [{ description: cfg.description, accept: cfg.accept }],
    });
    return {
      supported: true,
      cancelled: false,
      fileHandle,
      selectedName: fileHandle?.name || suggestedName,
    };
  } catch (err) {
    if (err?.name === 'AbortError') {
      return { supported: true, cancelled: true, fileHandle: null, selectedName: '' };
    }
    return { supported: false, cancelled: false, fileHandle: null, selectedName: suggestedName };
  }
}

export async function saveBlobToDisk(blob, fallbackFilename, fileHandle = null) {
  if (fileHandle && typeof fileHandle.createWritable === 'function') {
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    return fileHandle.name || fallbackFilename;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fallbackFilename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return fallbackFilename;
}

export function openBlobInNewTab(blob) {
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener,noreferrer');
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
}

export function buildCsvReportFromSnapshot(snapshot, { reportTitle, generatedAtLabel, preparedBy }) {
  const rangeKey = snapshot?.activeRange || '7d';
  const rangeOpt = (snapshot?.rangeOptions || []).find((o) => o.value === rangeKey);
  const rangeData = (snapshot?.dataByRange || {})[rangeKey] || {};
  const esc = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  const lines = [
    [esc('Report Title'), esc(reportTitle)].join(','),
    [esc('Generated At'), esc(generatedAtLabel)].join(','),
    [esc('Prepared By'), esc(preparedBy)].join(','),
    [esc('Time Range'), esc(rangeOpt?.label || rangeKey)].join(','),
    '',
    'SECTION: EXECUTIVE METRICS',
    ['Metric', 'Value', 'Notes'].map(esc).join(','),
    ...(rangeData.metrics || []).map((m) =>
      [
        esc(m.label),
        esc(m.value),
        esc(m.criticalText ? `${m.criticalText}${m.subtextSuffix || ''}` : m.subtext),
      ].join(','),
    ),
    '',
    'SECTION: SOURCES BY CATEGORY',
    ['Category', 'Active', 'Unhealthy', 'Inactive'].map(esc).join(','),
    ...(snapshot?.sourcesByCategory?.rows || []).map((r) =>
      [esc(r.category), r.active, r.unhealthy, r.inactive].join(','),
    ),
    '',
    'SECTION: OPEN ANOMALIES BREAKDOWN',
    ['Category', 'Count'].map(esc).join(','),
    ...(snapshot?.openAnomalies?.breakdown || []).map((b) => [esc(b.label), b.count].join(',')),
    '',
    'SECTION: VISIBILITY GAPS',
    ['Source', 'Category', 'Expected Frequency', 'Last Event', 'Severity'].map(esc).join(','),
    ...(snapshot?.visibilityGaps || []).map((g) =>
      [esc(g.source), esc(g.category), esc(g.expected), esc(g.lastEvent), esc(g.severity)].join(','),
    ),
    '',
    'SECTION: RECENT FINDINGS',
    ['ID', 'Detected', 'Finding', 'Source', 'Severity', 'Status'].map(esc).join(','),
    ...(snapshot?.recentFindings || []).map((f) =>
      [esc(f.id), esc(f.detected), esc(f.finding), esc(f.source), esc(f.severity), esc(f.status)].join(','),
    ),
    '',
    'SECTION: LATEST IMPORTS',
    ['File', 'Records', 'Rejected'].map(esc).join(','),
    ...(snapshot?.latestImports || []).map((imp) =>
      [esc(imp.file), esc(imp.records), esc(imp.rejected)].join(','),
    ),
  ];

  return lines.join('\n');
}

export function buildJsonReportFromSnapshot(snapshot, { reportTitle, generatedAtLabel, preparedBy }) {
  return JSON.stringify(
    {
      reportTitle,
      generatedAt: generatedAtLabel,
      preparedBy,
      ...snapshot,
    },
    null,
    2,
  );
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Generate a standalone, offline-ready CyberScope workable Dashboard HTML file.
 * All KPIs, volume graphs, categories, anomalies, tables, and custom synced charts
 * are driven directly from the live `snapshot` passed by Dashboard.jsx.
 */
export function buildInteractiveHtmlReport(
  snapshot,
  { reportTitle = 'CyberScope IT Telemetry Audit', generatedAtLabel = '', preparedBy = 'CyberScope Analyst' } = {},
) {
  const reportId = `CS-RPT-${Date.now().toString(36).toUpperCase()}`;
  const embeddedSnapshot = JSON.stringify(snapshot || {}).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(reportTitle)} - CyberScope Dashboard Report</title>
<style>
  :root {
    --sidebar-bg: #162a4b;
    --sidebar-active: #1f3c6d;
    --navy-dark: #10203a;
    --blue: #1f6feb;
    --bg: #f4f6f9;
    --card: #ffffff;
    --border: #e4e7ec;
    --text: #0f172a;
    --muted: #667085;
    --critical: #c93a3a;
    --high: #e0702a;
    --medium: #d9a21b;
    --low: #5b8fd6;
    --green: #0f9d76;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Arial, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.45;
  }
  .shell {
    display: flex;
    min-height: 100vh;
  }
  .sidebar {
    width: 248px;
    background: var(--sidebar-bg);
    color: #e2e8f0;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    padding: 18px 14px;
    flex-shrink: 0;
    position: sticky;
    top: 0;
    height: 100vh;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 4px 8px 18px;
    border-bottom: 1px solid rgba(255, 255, 255, 0.1);
    margin-bottom: 14px;
  }
  .brand-mark {
    width: 34px;
    height: 34px;
    border-radius: 8px;
    background: rgba(31, 111, 235, 0.22);
    border: 1px solid rgba(96, 165, 250, 0.45);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .brand-name { margin: 0; font-size: 18px; font-weight: 800; color: #ffffff; }
  .brand-tag { font-size: 11px; color: #93c5fd; }
  .nav-list { display: flex; flex-direction: column; gap: 4px; }
  .nav-btn {
    width: 100%;
    text-align: left;
    border: none;
    background: transparent;
    color: #cbd5e1;
    padding: 10px 12px;
    border-radius: 8px;
    font-size: 13.5px;
    font-weight: 600;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .nav-btn:hover { background: rgba(255, 255, 255, 0.08); color: #ffffff; }
  .nav-btn.active { background: var(--blue); color: #ffffff; }
  .side-meta {
    background: rgba(255, 255, 255, 0.07);
    border: 1px solid rgba(191, 219, 254, 0.2);
    border-radius: 9px;
    padding: 12px;
    font-size: 11.5px;
    color: #cbd5e1;
  }
  .side-meta strong { display: block; color: #ffffff; margin-top: 2px; }
  .main {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .topbar {
    background: #ffffff;
    border-bottom: 1px solid var(--border);
    padding: 14px 24px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    position: sticky;
    top: 0;
    z-index: 30;
  }
  .crumb { font-size: 12.5px; color: var(--muted); }
  .crumb strong { color: var(--navy-dark); }
  .top-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .sync-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    background: #ecfdf5;
    color: #047857;
    border: 1px solid #a7f3d0;
    border-radius: 999px;
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 700;
  }
  .print-btn {
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: var(--navy-dark);
    padding: 7px 12px;
    border-radius: 8px;
    font-size: 12.5px;
    font-weight: 700;
    cursor: pointer;
  }
  .print-btn:hover { background: #f8fafc; }
  .content { padding: 20px 24px 36px; max-width: 1320px; width: 100%; }
  .heading-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 16px;
  }
  .page-title { margin: 0; font-size: 22px; font-weight: 800; color: var(--navy-dark); }
  .page-sub { margin: 2px 0 0; font-size: 13px; color: var(--muted); }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .search-input {
    height: 36px;
    padding: 0 12px;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    background: #ffffff;
    font-size: 13px;
    min-width: 220px;
  }
  .range-btn {
    height: 36px;
    padding: 0 12px;
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: #334155;
    border-radius: 8px;
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
  }
  .range-btn.active {
    background: var(--sidebar-bg);
    color: #ffffff;
    border-color: var(--sidebar-bg);
  }
  .metrics-strip {
    display: grid;
    grid-template-columns: repeat(5, minmax(0, 1fr));
    background: #ffffff;
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
    margin-bottom: 16px;
  }
  .metric-cell {
    padding: 15px 16px;
    border-right: 1px solid var(--border);
  }
  .metric-cell:last-child { border-right: none; }
  .metric-label { font-size: 12px; color: var(--muted); font-weight: 600; }
  .metric-value { font-size: 24px; font-weight: 800; color: var(--text); margin: 5px 0 3px; }
  .metric-sub { font-size: 12px; color: #475569; }
  .metric-sub .crit { color: var(--critical); font-weight: 700; }
  .dashboard-grid {
    display: grid;
    grid-template-columns: 1.55fr 1fr;
    gap: 16px;
    align-items: start;
  }
  .col-stack { display: flex; flex-direction: column; gap: 16px; }
  .panel-card {
    background: #ffffff;
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 16px 18px;
  }
  .panel-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 12px;
  }
  .panel-title { margin: 0; font-size: 15.5px; font-weight: 700; color: var(--navy-dark); }
  .panel-sub { font-size: 12.5px; color: var(--muted); }
  .legend-row { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
  .legend-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 999px;
    border: 1px solid #d0d5dd;
    background: #f8fafc;
    font-size: 12px;
    font-weight: 600;
    color: #344054;
    cursor: pointer;
  }
  .legend-btn.off { opacity: 0.42; }
  .swatch { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
  .chart-wrap { position: relative; width: 100%; }
  .chart-svg { width: 100%; height: auto; display: block; overflow: visible; }
  .chart-tooltip {
    position: absolute;
    pointer-events: none;
    background: #10203a;
    color: #ffffff;
    padding: 9px 12px;
    border-radius: 8px;
    font-size: 12px;
    box-shadow: 0 10px 24px rgba(15, 23, 42, 0.25);
    min-width: 175px;
    display: none;
    z-index: 25;
  }
  .chart-tooltip strong { display: block; margin-bottom: 4px; color: #93c5fd; }
  .stacked-bar {
    height: 11px;
    border-radius: 999px;
    overflow: hidden;
    display: flex;
    background: #e2e8f0;
    margin: 8px 0 12px;
  }
  .stacked-seg { height: 100%; cursor: pointer; }
  .sev-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 8px;
    margin-bottom: 14px;
  }
  .sev-card {
    border: 1px solid var(--border);
    background: #f8fafc;
    border-radius: 8px;
    padding: 9px 10px;
    cursor: pointer;
    text-align: left;
  }
  .sev-card.selected { border-color: var(--blue); background: #eff6ff; }
  .sev-bar { display: block; height: 4px; border-radius: 4px; margin-bottom: 6px; }
  .sev-count { font-size: 18px; font-weight: 800; color: var(--text); }
  .sev-label { font-size: 11.5px; color: var(--muted); font-weight: 600; }
  .prog-row { margin-bottom: 10px; }
  .prog-head { display: flex; justify-content: space-between; font-size: 12.5px; margin-bottom: 4px; }
  .prog-track { height: 7px; border-radius: 999px; background: #e2e8f0; overflow: hidden; }
  .prog-fill { height: 100%; background: var(--sidebar-bg); border-radius: 999px; }
  .chip-row { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
  .chip {
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: #475569;
    padding: 5px 11px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }
  .chip.active { background: var(--sidebar-bg); color: #ffffff; border-color: var(--sidebar-bg); }
  .table-wrap { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 13px; }
  th {
    text-align: left;
    padding: 9px 10px;
    background: #f8fafc;
    color: #475569;
    font-size: 11.5px;
    text-transform: uppercase;
    border-bottom: 1px solid var(--border);
  }
  td { padding: 9px 10px; border-bottom: 1px solid #f1f5f9; color: #1e293b; }
  tr:hover td { background: #f8fafc; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12.5px; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .pill { display: inline-block; padding: 2px 9px; border-radius: 999px; font-size: 11.5px; font-weight: 700; }
  .sev-Critical { background: #fef2f2; color: #b91c1c; }
  .sev-High { background: #fff7ed; color: #c2410c; }
  .sev-Medium { background: #fefce8; color: #a16207; }
  .sev-Low { background: #eff6ff; color: #1d4ed8; }
  .hidden-panel { display: none !important; }
  .footer { margin-top: 22px; text-align: center; font-size: 12px; color: var(--muted); }
  @media (max-width: 980px) {
    .shell { flex-direction: column; }
    .sidebar { width: 100%; height: auto; position: static; }
    .metrics-strip { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .dashboard-grid { grid-template-columns: 1fr; }
  }
  @media print {
    .sidebar, .top-actions, .controls, .chip-row { display: none !important; }
    .panel-card { break-inside: avoid; }
  }
</style>
</head>
<body>
  <div class="shell">
    <aside class="sidebar">
      <div>
        <div class="brand">
          <div class="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="#1f6feb" stroke="#93c5fd" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path>
              <path d="m9 12 2 2 4-4" fill="none" stroke="#ffffff" stroke-width="2"></path>
            </svg>
          </div>
          <div>
            <h1 class="brand-name">CyberScope</h1>
            <div class="brand-tag">Interactive Dashboard Report</div>
          </div>
        </div>

        <nav class="nav-list" id="viewNav">
          <button type="button" class="nav-btn active" data-view="all">Full Dashboard</button>
          <button type="button" class="nav-btn" data-view="charts">Telemetry Graphs</button>
          <button type="button" class="nav-btn" data-view="sources">Sources &amp; Anomalies</button>
          <button type="button" class="nav-btn" data-view="audit">Audit Tables &amp; Gaps</button>
        </nav>
      </div>

      <div class="side-meta">
        <div>Report Ref<strong>${escapeHtml(reportId)}</strong></div>
        <div style="margin-top:8px">Generated Date &amp; Time<strong>${escapeHtml(generatedAtLabel)}</strong></div>
        <div style="margin-top:8px">Prepared By<strong>${escapeHtml(preparedBy)}</strong></div>
      </div>
    </aside>

    <div class="main">
      <header class="topbar">
        <div class="crumb">Monitor / <strong>${escapeHtml(reportTitle)}</strong></div>
        <div class="top-actions">
          <span class="sync-pill">Synced Dashboard Snapshot</span>
          <button type="button" class="print-btn" onclick="window.print()">Print Report</button>
        </div>
      </header>

      <div class="content">
        <div class="heading-row">
          <div>
            <h2 class="page-title">Telemetry health</h2>
            <p class="page-sub" id="activeScopeText"></p>
          </div>
          <div class="controls">
            <input type="search" id="tableSearch" class="search-input" placeholder="Search sources, findings, or IDs" />
            <div id="rangeTabs" style="display:flex;gap:6px;flex-wrap:wrap"></div>
          </div>
        </div>

        <section class="metrics-strip" id="kpiGrid"></section>

        <div class="dashboard-grid">
          <div class="col-stack">
            <section class="panel-card" data-section="charts">
              <div class="panel-header">
                <div>
                  <h3 class="panel-title">Telemetry volume</h3>
                  <span class="panel-sub" id="chartSubtitle">Hover over points to inspect values</span>
                </div>
                <div class="legend-row" id="chartLegend">
                  <button type="button" class="legend-btn" data-layer="actual">
                    <span class="swatch" style="background:#2563eb"></span>Actual
                  </button>
                  <button type="button" class="legend-btn" data-layer="expected">
                    <span class="swatch" style="background:#cbd5e1"></span>Expected range
                  </button>
                  <button type="button" class="legend-btn" data-layer="anomaly">
                    <span class="swatch" style="background:#c93a3a;border-radius:50%"></span>Anomaly
                  </button>
                </div>
              </div>
              <div class="chart-wrap">
                <svg id="volumeSvg" class="chart-svg" viewBox="0 0 700 280"></svg>
                <div id="chartTooltip" class="chart-tooltip"></div>
              </div>
            </section>

            <div id="customChartsMount" class="col-stack" data-section="charts"></div>

            <section class="panel-card" data-section="audit">
              <div class="panel-header">
                <div>
                  <h3 class="panel-title">Visibility gaps &amp; Recent findings</h3>
                  <span class="panel-sub">Filter interactively by severity or search query</span>
                </div>
              </div>
              <div class="chip-row" id="severityChips"></div>

              <h4 style="margin:6px 0 8px;font-size:13.5px;color:#162a4b">Visibility gaps</h4>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr><th>Source</th><th>Category</th><th>Expected</th><th>Last event</th><th>Severity</th></tr>
                  </thead>
                  <tbody id="gapsBody"></tbody>
                </table>
              </div>

              <h4 style="margin:16px 0 8px;font-size:13.5px;color:#162a4b">Recent findings</h4>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr><th>ID</th><th>Detected</th><th>Finding</th><th>Source</th><th>Severity</th><th>Status</th></tr>
                  </thead>
                  <tbody id="findingsBody"></tbody>
                </table>
              </div>
            </section>
          </div>

          <div class="col-stack">
            <section class="panel-card" data-section="sources">
              <div class="panel-header">
                <h3 class="panel-title">Sources by category</h3>
                <span class="panel-sub" id="sourcesTotalLabel"></span>
              </div>
              <div id="stackedBar" class="stacked-bar"></div>
              <div id="sourcesLegend" class="panel-sub" style="margin-bottom:10px"></div>
              <div class="chart-wrap" style="margin-bottom:12px">
                <svg id="sourcesSvg" class="chart-svg" viewBox="0 0 420 155"></svg>
                <div id="sourcesTooltip" class="chart-tooltip"></div>
              </div>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr><th>Category</th><th class="num">Active</th><th class="num">Unhealthy</th><th class="num">Inactive</th></tr>
                  </thead>
                  <tbody id="sourcesBody"></tbody>
                </table>
              </div>
            </section>

            <section class="panel-card" data-section="sources">
              <div class="panel-header">
                <h3 class="panel-title">Open anomalies</h3>
                <span class="panel-sub" id="anomaliesTotalLabel"></span>
              </div>
              <div id="severityGrid" class="sev-grid"></div>
              <div id="anomalyBreakdown"></div>
            </section>

            <section class="panel-card" data-section="audit">
              <div class="panel-header">
                <h3 class="panel-title">Latest imports</h3>
                <span class="panel-sub">Upload and Drive</span>
              </div>
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr><th>File</th><th class="num">Records</th><th class="num">Rejected</th></tr>
                  </thead>
                  <tbody id="importsBody"></tbody>
                </table>
              </div>
            </section>
          </div>
        </div>

        <footer class="footer">
          CyberScope Workable Dashboard Report &bull; Synced snapshot generated on ${escapeHtml(generatedAtLabel)}
        </footer>
      </div>
    </div>
  </div>

<script>
(function () {
  var SNAPSHOT = ${embeddedSnapshot};
  var state = {
    view: 'all',
    range: SNAPSHOT.activeRange || '7d',
    severity: 'All',
    search: SNAPSHOT.searchQuery || '',
    layers: { actual: true, expected: true, anomaly: true }
  };

  function esc(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function applyViewFilter() {
    var nodes = document.querySelectorAll('[data-section]');
    Array.prototype.forEach.call(nodes, function (el) {
      var sec = el.getAttribute('data-section');
      var show = state.view === 'all' || state.view === sec;
      el.classList.toggle('hidden-panel', !show);
    });
  }

  function renderNav() {
    var btns = document.querySelectorAll('#viewNav [data-view]');
    Array.prototype.forEach.call(btns, function (btn) {
      btn.addEventListener('click', function () {
        state.view = btn.getAttribute('data-view');
        Array.prototype.forEach.call(btns, function (b) {
          b.classList.toggle('active', b === btn);
        });
        applyViewFilter();
      });
    });
  }

  function renderRangeTabs() {
    var wrap = document.getElementById('rangeTabs');
    var opts = SNAPSHOT.rangeOptions || [];
    wrap.innerHTML = opts.map(function (opt) {
      var cls = opt.value === state.range ? 'range-btn active' : 'range-btn';
      return '<button type="button" class="' + cls + '" data-range="' + esc(opt.value) + '">' + esc(opt.label) + '</button>';
    }).join('');
    Array.prototype.forEach.call(wrap.querySelectorAll('[data-range]'), function (btn) {
      btn.addEventListener('click', function () {
        state.range = btn.getAttribute('data-range');
        renderRangeTabs();
        renderKpis();
        renderVolumeChart();
      });
    });
  }

  function renderKpis() {
    var active = (SNAPSHOT.dataByRange || {})[state.range] || {};
    var opt = (SNAPSHOT.rangeOptions || []).find(function (o) { return o.value === state.range; });
    document.getElementById('activeScopeText').textContent =
      (opt ? opt.chartSubtitle : state.range) + ' — Interactive synced view';
    document.getElementById('chartSubtitle').textContent =
      (opt ? opt.chartSubtitle : '') + ' (hover points to inspect exact metrics)';

    document.getElementById('kpiGrid').innerHTML = (active.metrics || []).map(function (m) {
      var subHtml = m.criticalText
        ? '<span class="crit">' + esc(m.criticalText) + '</span>' + esc(m.subtextSuffix || '')
        : esc(m.subtext || '');
      return '<div class="metric-cell">' +
        '<div class="metric-label">' + esc(m.label) + '</div>' +
        '<div class="metric-value">' + esc(m.value) + '</div>' +
        '<div class="metric-sub">' + subHtml + '</div>' +
      '</div>';
    }).join('');
  }

  function renderVolumeChart() {
    var svg = document.getElementById('volumeSvg');
    var tooltip = document.getElementById('chartTooltip');
    var active = (SNAPSHOT.dataByRange || {})[state.range] || {};
    var series = active.volumeSeries || [];
    var W = 700, H = 280, padL = 50, padR = 20, padT = 18, padB = 34;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    var maxVal = 100000;
    series.forEach(function (p) {
      maxVal = Math.max(maxVal, Number(p.actual || 0), Number(p.expectedMax || 0));
    });
    var scaleMax = Math.max(100000, Math.ceil(maxVal / 25000) * 25000);

    var parts = [];
    for (var s = 0; s <= 4; s++) {
      var frac = s / 4;
      var gy = padT + plotH - frac * plotH;
      var labelVal = Math.round((scaleMax * frac) / 1000) + 'k';
      parts.push('<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="#e4e7ec" stroke-width="1" />');
      parts.push('<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="#667085">' + labelVal + '</text>');
    }

    if (series.length >= 2) {
      var coords = series.map(function (pt, idx) {
        var x = padL + (idx / (series.length - 1)) * plotW;
        var yAct = padT + plotH - (Number(pt.actual || 0) / scaleMax) * plotH;
        var yMin = padT + plotH - (Number(pt.expectedMin || 0) / scaleMax) * plotH;
        var yMax = padT + plotH - (Number(pt.expectedMax || 0) / scaleMax) * plotH;
        return { x: x, yAct: yAct, yMin: yMin, yMax: yMax, pt: pt };
      });

      if (state.layers.expected) {
        var polyTop = coords.map(function (c) { return c.x.toFixed(1) + ',' + c.yMax.toFixed(1); });
        var polyBot = coords.slice().reverse().map(function (c) { return c.x.toFixed(1) + ',' + c.yMin.toFixed(1); });
        parts.push('<polygon points="' + polyTop.concat(polyBot).join(' ') + '" fill="#cbd5e1" fill-opacity="0.55" />');
      }

      if (state.layers.actual) {
        var linePts = coords.map(function (c) { return c.x.toFixed(1) + ',' + c.yAct.toFixed(1); }).join(' ');
        parts.push('<polyline fill="none" stroke="#2563eb" stroke-width="2.6" points="' + linePts + '" />');
      }

      parts.push('<line id="hoverGuide" x1="0" y1="' + padT + '" x2="0" y2="' + (padT + plotH) + '" stroke="#94a3b8" stroke-dasharray="4 3" stroke-width="1.2" visibility="hidden" />');

      var step = Math.max(1, Math.ceil(coords.length / 7));
      coords.forEach(function (c, idx) {
        if (idx % step === 0 || idx === coords.length - 1) {
          parts.push('<text x="' + c.x.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="11" fill="#667085">' + esc(c.pt.label) + '</text>');
        }
        if (state.layers.anomaly && c.pt.anomaly) {
          parts.push('<circle cx="' + c.x.toFixed(1) + '" cy="' + c.yAct.toFixed(1) + '" r="6" fill="#c93a3a" stroke="#ffffff" stroke-width="2" />');
        }
        parts.push('<circle class="pt-hit" data-idx="' + idx + '" cx="' + c.x.toFixed(1) + '" cy="' + c.yAct.toFixed(1) + '" r="16" fill="transparent" style="cursor:pointer" />');
      });

      svg.innerHTML = parts.join('');
      var guide = document.getElementById('hoverGuide');
      Array.prototype.forEach.call(svg.querySelectorAll('.pt-hit'), function (hit) {
        hit.addEventListener('mouseenter', function () {
          var idx = Number(hit.getAttribute('data-idx'));
          var c = coords[idx];
          guide.setAttribute('x1', c.x.toFixed(1));
          guide.setAttribute('x2', c.x.toFixed(1));
          guide.setAttribute('visibility', 'visible');
          tooltip.innerHTML =
            '<strong>' + esc(c.pt.label) + '</strong>' +
            '<div>Actual: ' + Number(c.pt.actual).toLocaleString() + '</div>' +
            '<div>Expected: ' + Number(c.pt.expectedMin).toLocaleString() + ' - ' + Number(c.pt.expectedMax).toLocaleString() + '</div>' +
            (c.pt.anomaly ? '<div style="color:#fca5a5;font-weight:700;margin-top:3px">Anomaly detected</div>' : '');
          tooltip.style.display = 'block';
          var pctX = (c.x / W) * 100;
          tooltip.style.left = (pctX > 65 ? pctX - 28 : pctX + 2) + '%';
          tooltip.style.top = Math.max(8, (c.yAct / H) * 100 - 10) + '%';
        });
        hit.addEventListener('mouseleave', function () {
          guide.setAttribute('visibility', 'hidden');
          tooltip.style.display = 'none';
        });
      });
    }
  }

  function renderSourcesChart(src) {
    var svg = document.getElementById('sourcesSvg');
    var tip = document.getElementById('sourcesTooltip');
    var rows = src.rows || [];
    if (!rows.length) {
      svg.innerHTML = '';
      return;
    }
    var W = 420, H = 155, padL = 95, padR = 16, padT = 10, rowH = 30;
    var barArea = W - padL - padR;
    var maxTotal = Math.max.apply(null, rows.map(function (r) {
      return Number(r.active || 0) + Number(r.unhealthy || 0) + Number(r.inactive || 0);
    }).concat([1]));

    var parts = [];
    rows.slice(0, 4).forEach(function (r, idx) {
      var y = padT + idx * (rowH + 5);
      var a = Number(r.active || 0);
      var u = Number(r.unhealthy || 0);
      var inact = Number(r.inactive || 0);
      var wA = (a / maxTotal) * barArea;
      var wU = (u / maxTotal) * barArea;
      var wI = (inact / maxTotal) * barArea;
      parts.push('<text x="' + (padL - 8) + '" y="' + (y + 16) + '" text-anchor="end" font-size="11.5" fill="#334155">' + esc(r.category) + '</text>');
      parts.push('<rect class="src-hit" data-ridx="' + idx + '" x="' + padL + '" y="' + (y + 4) + '" width="' + wA.toFixed(1) + '" height="16" rx="3" fill="#0f9d76" style="cursor:pointer" />');
      parts.push('<rect class="src-hit" data-ridx="' + idx + '" x="' + (padL + wA).toFixed(1) + '" y="' + (y + 4) + '" width="' + wU.toFixed(1) + '" height="16" fill="#d97706" style="cursor:pointer" />');
      parts.push('<rect class="src-hit" data-ridx="' + idx + '" x="' + (padL + wA + wU).toFixed(1) + '" y="' + (y + 4) + '" width="' + wI.toFixed(1) + '" height="16" rx="3" fill="#94a3b8" style="cursor:pointer" />');
    });
    svg.innerHTML = parts.join('');
    Array.prototype.forEach.call(svg.querySelectorAll('.src-hit'), function (el) {
      el.addEventListener('mouseenter', function () {
        var r = rows[Number(el.getAttribute('data-ridx'))];
        tip.innerHTML =
          '<strong>' + esc(r.category) + '</strong>' +
          '<div>Active: ' + r.active + '</div>' +
          '<div>Unhealthy: ' + r.unhealthy + '</div>' +
          '<div>Inactive: ' + r.inactive + '</div>';
        tip.style.display = 'block';
        tip.style.left = '28%';
        tip.style.top = '10px';
      });
      el.addEventListener('mouseleave', function () { tip.style.display = 'none'; });
    });
  }

  function renderCustomCharts() {
    var mount = document.getElementById('customChartsMount');
    var list = SNAPSHOT.customCharts || [];
    if (!list.length) {
      mount.innerHTML = '';
      return;
    }
    mount.innerHTML = list.map(function (ch, idx) {
      return '<section class="panel-card">' +
        '<div class="panel-header"><div><h3 class="panel-title">' + esc(ch.title) + '</h3>' +
        '<span class="panel-sub">' + esc(ch.subtitle || 'Synced dashboard chart') + '</span></div></div>' +
        '<div class="chart-wrap">' +
          '<svg id="customSvg-' + idx + '" class="chart-svg" viewBox="0 0 680 210"></svg>' +
          '<div id="customTip-' + idx + '" class="chart-tooltip"></div>' +
        '</div></section>';
    }).join('');

    list.forEach(function (ch, cIdx) {
      var svg = document.getElementById('customSvg-' + cIdx);
      var tip = document.getElementById('customTip-' + cIdx);
      var data = ch.data || [];
      if (!data.length) return;
      var W = 680, H = 210, padL = 54, padR = 20, padT = 16, padB = 34;
      var plotW = W - padL - padR, plotH = H - padT - padB;
      var keys = Object.keys(data[0]).filter(function (k) { return k !== 'label' && typeof data[0][k] === 'number'; });
      var primaryKey = keys[0] || 'value';
      var secondaryKey = keys[1] || null;
      var maxV = Math.max.apply(null, data.map(function (d) {
        return Math.max(Number(d[primaryKey] || 0), Number(secondaryKey ? d[secondaryKey] || 0 : 0));
      }).concat([10]));
      var parts = [];
      for (var s = 0; s <= 3; s++) {
        var frac = s / 3;
        var gy = padT + plotH - frac * plotH;
        parts.push('<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + gy.toFixed(1) + '" stroke="#e4e7ec" />');
        parts.push('<text x="' + (padL - 8) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" font-size="10.5" fill="#667085">' + Math.round(maxV * frac).toLocaleString() + '</text>');
      }
      var colW = plotW / data.length;
      data.forEach(function (d, i) {
        var x = padL + i * colW + colW * 0.2;
        var bw = Math.max(10, colW * 0.6);
        var v1 = Number(d[primaryKey] || 0);
        var h1 = (v1 / maxV) * plotH;
        parts.push('<rect class="cc-hit" data-i="' + i + '" x="' + x.toFixed(1) + '" y="' + (padT + plotH - h1).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h1.toFixed(1) + '" rx="4" fill="#1f6feb" style="cursor:pointer" />');
        if (secondaryKey) {
          var v2 = Number(d[secondaryKey] || 0);
          var h2 = (v2 / maxV) * plotH;
          parts.push('<rect class="cc-hit" data-i="' + i + '" x="' + (x + bw * 0.55).toFixed(1) + '" y="' + (padT + plotH - h2).toFixed(1) + '" width="' + (bw * 0.45).toFixed(1) + '" height="' + h2.toFixed(1) + '" rx="3" fill="#e0702a" style="cursor:pointer" />');
        }
        parts.push('<text x="' + (x + bw / 2).toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle" font-size="10.5" fill="#667085">' + esc(String(d.label || '').slice(0, 14)) + '</text>');
      });
      svg.innerHTML = parts.join('');
      Array.prototype.forEach.call(svg.querySelectorAll('.cc-hit'), function (el) {
        el.addEventListener('mouseenter', function () {
          var d = data[Number(el.getAttribute('data-i'))];
          tip.innerHTML = '<strong>' + esc(d.label) + '</strong>' + keys.map(function (k) {
            return '<div>' + esc(k) + ': ' + Number(d[k] || 0).toLocaleString() + '</div>';
          }).join('');
          tip.style.display = 'block';
          tip.style.left = '35%';
          tip.style.top = '12px';
        });
        el.addEventListener('mouseleave', function () { tip.style.display = 'none'; });
      });
    });
  }

  function renderSidePanels() {
    var src = SNAPSHOT.sourcesByCategory || {};
    var sum = src.summary || {};
    var tot = Math.max(1, Number(src.total || 48));
    document.getElementById('sourcesTotalLabel').textContent = tot + ' total';
    document.getElementById('stackedBar').innerHTML =
      '<div class="stacked-seg" title="Active: ' + sum.active + '" style="width:' + ((sum.active / tot) * 100).toFixed(1) + '%;background:#0f9d76"></div>' +
      '<div class="stacked-seg" title="Unhealthy: ' + sum.unhealthy + '" style="width:' + ((sum.unhealthy / tot) * 100).toFixed(1) + '%;background:#d97706"></div>' +
      '<div class="stacked-seg" title="Inactive: ' + sum.inactive + '" style="width:' + ((sum.inactive / tot) * 100).toFixed(1) + '%;background:#94a3b8"></div>';
    document.getElementById('sourcesLegend').textContent =
      'Active: ' + sum.active + '  |  Unhealthy: ' + sum.unhealthy + '  |  Inactive: ' + sum.inactive;
    document.getElementById('sourcesBody').innerHTML = (src.rows || []).map(function (r) {
      return '<tr><td>' + esc(r.category) + '</td><td class="num">' + r.active + '</td><td class="num">' + r.unhealthy + '</td><td class="num">' + r.inactive + '</td></tr>';
    }).join('');
    renderSourcesChart(src);

    var anom = SNAPSHOT.openAnomalies || {};
    document.getElementById('anomaliesTotalLabel').textContent = (anom.total || 0) + ' total';
    document.getElementById('severityGrid').innerHTML = (anom.severities || []).map(function (s) {
      var cls = state.severity === s.label ? 'sev-card selected' : 'sev-card';
      return '<button type="button" class="' + cls + '" data-sev="' + esc(s.label) + '">' +
        '<span class="sev-bar" style="background:' + esc(s.color) + '"></span>' +
        '<div class="sev-count">' + s.count + '</div>' +
        '<div class="sev-label">' + esc(s.label) + '</div>' +
      '</button>';
    }).join('');
    Array.prototype.forEach.call(document.querySelectorAll('#severityGrid [data-sev]'), function (btn) {
      btn.addEventListener('click', function () {
        var picked = btn.getAttribute('data-sev');
        state.severity = state.severity === picked ? 'All' : picked;
        renderSidePanels();
        renderFilterChips();
        renderTables();
      });
    });

    document.getElementById('anomalyBreakdown').innerHTML = (anom.breakdown || []).map(function (b) {
      var pct = Math.round((b.count / Math.max(1, b.max || 6)) * 100);
      return '<div class="prog-row"><div class="prog-head"><span>' + esc(b.label) + '</span><strong>' + b.count + '</strong></div>' +
        '<div class="prog-track"><div class="prog-fill" style="width:' + pct + '%"></div></div></div>';
    }).join('');

    document.getElementById('importsBody').innerHTML = (SNAPSHOT.latestImports || []).map(function (imp) {
      return '<tr><td class="mono">' + esc(imp.file) + '</td><td class="num">' + esc(imp.records) + '</td><td class="num">' + esc(imp.rejected) + '</td></tr>';
    }).join('');
  }

  function renderFilterChips() {
    var list = ['All', 'Critical', 'High', 'Medium', 'Low'];
    var wrap = document.getElementById('severityChips');
    wrap.innerHTML = list.map(function (sev) {
      return '<button type="button" class="chip ' + (state.severity === sev ? 'active' : '') + '" data-chip="' + sev + '">' + sev + '</button>';
    }).join('');
    Array.prototype.forEach.call(wrap.querySelectorAll('[data-chip]'), function (btn) {
      btn.addEventListener('click', function () {
        state.severity = btn.getAttribute('data-chip');
        renderSidePanels();
        renderFilterChips();
        renderTables();
      });
    });
  }

  function matches(item, fields) {
    if (state.severity !== 'All' && item.severity !== state.severity) return false;
    if (!state.search) return true;
    var q = state.search.toLowerCase();
    return fields.some(function (k) { return String(item[k] || '').toLowerCase().indexOf(q) !== -1; });
  }

  function renderTables() {
    var gaps = (SNAPSHOT.visibilityGaps || []).filter(function (g) {
      return matches(g, ['source', 'category', 'expected', 'lastEvent', 'severity']);
    });
    document.getElementById('gapsBody').innerHTML = gaps.length
      ? gaps.map(function (g) {
          return '<tr><td class="mono">' + esc(g.source) + '</td><td>' + esc(g.category) + '</td><td>' + esc(g.expected) + '</td><td>' + esc(g.lastEvent) + '</td><td><span class="pill sev-' + esc(g.severity) + '">' + esc(g.severity) + '</span></td></tr>';
        }).join('')
      : '<tr><td colspan="5" style="text-align:center;color:#64748b">No visibility gaps match the active filter.</td></tr>';

    var findings = (SNAPSHOT.recentFindings || []).filter(function (f) {
      return matches(f, ['id', 'finding', 'source', 'severity', 'status']);
    });
    document.getElementById('findingsBody').innerHTML = findings.length
      ? findings.map(function (f) {
          return '<tr><td class="mono">' + esc(f.id) + '</td><td>' + esc(f.detected) + '</td><td>' + esc(f.finding) + '</td><td class="mono">' + esc(f.source) + '</td><td><span class="pill sev-' + esc(f.severity) + '">' + esc(f.severity) + '</span></td><td>' + esc(f.status) + '</td></tr>';
        }).join('')
      : '<tr><td colspan="6" style="text-align:center;color:#64748b">No findings match the active filter.</td></tr>';
  }

  Array.prototype.forEach.call(document.querySelectorAll('#chartLegend [data-layer]'), function (btn) {
    btn.addEventListener('click', function () {
      var layer = btn.getAttribute('data-layer');
      state.layers[layer] = !state.layers[layer];
      btn.classList.toggle('off', !state.layers[layer]);
      renderVolumeChart();
    });
  });

  var searchEl = document.getElementById('tableSearch');
  searchEl.value = state.search;
  searchEl.addEventListener('input', function (e) {
    state.search = e.target.value.trim();
    renderTables();
  });

  renderNav();
  renderRangeTabs();
  renderKpis();
  renderVolumeChart();
  renderCustomCharts();
  renderSidePanels();
  renderFilterChips();
  renderTables();
})();
</script>
</body>
</html>`;
}
