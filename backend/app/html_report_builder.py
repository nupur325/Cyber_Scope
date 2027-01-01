"""Standalone, offline-ready interactive CyberScope HTML Dashboard generator."""

import json
from xml.sax.saxutils import escape as html_escape


def _severity_counts(findings: list[dict]) -> list[dict]:
    counts = {"Critical": 0, "High": 0, "Medium": 0, "Low": 0}
    for f in findings or []:
        sev = str(f.get("severity") or "Low").strip()
        if sev not in counts:
            sev = "Low"
        counts[sev] += 1
    colors_map = {
        "Critical": "#c93a3a",
        "High": "#e0702a",
        "Medium": "#d9a21b",
        "Low": "#3b82f6",
    }
    return [{"severity": k, "count": counts[k], "color": colors_map[k]} for k in ("Critical", "High", "Medium", "Low")]


def build_html_report(data: dict) -> bytes:
    """Build a self-contained interactive HTML Dashboard report from live Neon DB analysis data."""
    payload = {
        "report_title": data.get("report_title") or "CyberScope Telemetry Report",
        "company_name": data.get("company_name") or "CyberScope Workspace",
        "files_label": data.get("files_label") or "Telemetry Logs",
        "uploaded_at_label": data.get("uploaded_at_label") or "—",
        "analyzed_by_label": data.get("analyzed_by_label") or "Analyst",
        "generated_at_label": data.get("generated_at_label") or "—",
        "scope_label": data.get("scope_label") or "All Sources",
        "health_score": data.get("health_score"),
        "health_label": data.get("health_label") or "No Data",
        "takeaway": data.get("takeaway") or "",
        "stats": data.get("stats") or {},
        "quality_breakdown": data.get("quality_breakdown") or {"complete_pct": 0, "missing_pct": 0, "invalid_pct": 0},
        "issues_by_type": data.get("issues_by_type") or [],
        "severity_breakdown": _severity_counts(data.get("findings") or []),
        "volume_series": data.get("volume_series") or [],
        "findings": data.get("findings") or [],
        "uploads": data.get("uploads") or [],
    }
    title_text = html_escape(str(payload["report_title"]))
    embedded_json = json.dumps(payload, ensure_ascii=False).replace("</", "<\\/")

    html = f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>{title_text} — CyberScope Interactive Dashboard</title>
<style>
  :root {{
    --navy: #162a4b;
    --navy-deep: #0f1d36;
    --blue: #1f6feb;
    --bg: #f4f7fb;
    --card: #ffffff;
    --border: #dfe6f2;
    --text: #0f172a;
    --muted: #5b6b88;
    --critical: #c93a3a;
    --high: #e0702a;
    --medium: #d9a21b;
    --low: #3b82f6;
    --green: #0f9d76;
  }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Arial, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.45;
  }}
  .page {{
    max-width: 1320px;
    margin: 0 auto;
    padding: 20px 22px 42px;
  }}
  .banner {{
    background: linear-gradient(135deg, var(--navy-deep), var(--navy) 65%, #1d3c70);
    color: #fff;
    border-radius: 14px;
    padding: 20px 24px;
    border-bottom: 4px solid var(--blue);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;
    box-shadow: 0 8px 24px rgba(15, 29, 54, 0.14);
  }}
  .banner-brand {{
    display: flex;
    align-items: center;
    gap: 12px;
  }}
  .shield {{
    width: 40px;
    height: 40px;
    border-radius: 10px;
    background: rgba(31, 111, 235, 0.25);
    border: 1px solid rgba(147, 197, 253, 0.45);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 20px;
  }}
  .banner h1 {{
    margin: 0;
    font-size: 20px;
    font-weight: 700;
  }}
  .banner-sub {{
    margin: 2px 0 0;
    font-size: 13px;
    color: #bfdbfe;
  }}
  .banner-actions {{
    display: flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }}
  .btn {{
    border: 1px solid rgba(255, 255, 255, 0.28);
    background: rgba(255, 255, 255, 0.12);
    color: #fff;
    border-radius: 8px;
    padding: 8px 14px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
  }}
  .btn:hover {{ background: rgba(255, 255, 255, 0.22); }}
  .meta-grid {{
    margin-top: 14px;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
    gap: 10px;
  }}
  .meta-card {{
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 10px;
    padding: 10px 14px;
  }}
  .meta-k {{
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
  }}
  .meta-v {{
    margin-top: 3px;
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text);
    word-break: break-word;
  }}
  .takeaway {{
    margin-top: 14px;
    padding: 12px 16px;
    border-radius: 10px;
    font-size: 14px;
    font-weight: 500;
    border: 1px solid var(--border);
    background: #eff6ff;
    color: #1e3a8a;
  }}
  .takeaway.warn {{ background: #fffbeb; border-color: #fde68a; color: #92400e; }}
  .takeaway.crit {{ background: #fef2f2; border-color: #fecaca; color: #991b1b; }}
  .takeaway.ok {{ background: #ecfdf5; border-color: #a7f3d0; color: #065f46; }}
  .kpi-grid {{
    margin-top: 14px;
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(175px, 1fr));
    gap: 12px;
  }}
  .kpi {{
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 12px;
    padding: 14px 16px;
  }}
  .kpi-lbl {{ font-size: 12.5px; color: var(--muted); font-weight: 600; }}
  .kpi-val {{ margin-top: 6px; font-size: 26px; font-weight: 700; color: var(--navy); }}
  .kpi-sub {{ margin-top: 3px; font-size: 12px; color: var(--muted); }}
  .charts-grid {{
    margin-top: 16px;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
  }}
  .card {{
    background: var(--card);
    border: 1px solid var(--border);
    border-radius: 14px;
    padding: 18px 20px;
  }}
  .card.full {{ grid-column: 1 / -1; }}
  .card-head {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }}
  .card-title {{ margin: 0; font-size: 16px; font-weight: 700; color: var(--navy); }}
  .card-sub {{ font-size: 12.5px; color: var(--muted); }}
  .chart-box {{ position: relative; width: 100%; }}
  .tooltip {{
    position: absolute;
    pointer-events: none;
    background: #0f172a;
    color: #fff;
    padding: 8px 11px;
    border-radius: 8px;
    font-size: 12px;
    box-shadow: 0 8px 20px rgba(15, 23, 42, 0.25);
    display: none;
    z-index: 20;
    min-width: 170px;
  }}
  .legend {{
    display: flex;
    align-items: center;
    gap: 16px;
    flex-wrap: wrap;
    margin-top: 10px;
    font-size: 12.5px;
    color: #334155;
  }}
  .legend-item {{ display: inline-flex; align-items: center; gap: 6px; }}
  .swatch {{ width: 12px; height: 12px; border-radius: 3px; display: inline-block; }}
  .donut-wrap {{
    display: flex;
    align-items: center;
    justify-content: space-around;
    gap: 18px;
    flex-wrap: wrap;
    padding: 8px 0;
  }}
  .bar-list {{ display: flex; flex-direction: column; gap: 11px; margin-top: 6px; }}
  .bar-item {{ cursor: pointer; padding: 6px 8px; border-radius: 8px; border: 1px solid transparent; }}
  .bar-item:hover {{ background: #f8fafc; border-color: var(--border); }}
  .bar-item.active {{ background: #eff6ff; border-color: #93c5fd; }}
  .bar-top {{ display: flex; justify-content: space-between; font-size: 13px; font-weight: 600; margin-bottom: 5px; }}
  .bar-track {{ height: 10px; background: #e8eef7; border-radius: 999px; overflow: hidden; }}
  .bar-fill {{ height: 100%; border-radius: 999px; transition: width 0.25s ease; }}
  .toolbar {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    margin-bottom: 12px;
  }}
  .chips {{ display: flex; gap: 6px; flex-wrap: wrap; }}
  .chip {{
    border: 1px solid #cbd5e1;
    background: #fff;
    color: #334155;
    border-radius: 999px;
    padding: 5px 12px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
  }}
  .chip.active {{ background: var(--navy); color: #fff; border-color: var(--navy); }}
  .search-input {{
    height: 36px;
    padding: 0 12px;
    border: 1px solid #cbd5e1;
    border-radius: 8px;
    font-size: 13px;
    min-width: 240px;
  }}
  .table-scroll {{ overflow-x: auto; }}
  table {{ width: 100%; border-collapse: collapse; text-align: left; }}
  th {{
    background: #f5f7fc;
    color: #475569;
    font-size: 12px;
    font-weight: 700;
    padding: 10px 12px;
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
  }}
  td {{
    padding: 10px 12px;
    border-bottom: 1px solid #eef2f8;
    font-size: 13px;
    vertical-align: top;
  }}
  .pill {{
    display: inline-block;
    padding: 2px 9px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 700;
  }}
  .pill-Critical {{ background: #fee2e2; color: #991b1b; }}
  .pill-High {{ background: #ffedd5; color: #9a3412; }}
  .pill-Medium {{ background: #fef9c3; color: #854d0e; }}
  .pill-Low {{ background: #dbeafe; color: #1e40af; }}
  .pill-Resolved {{ background: #dcfce7; color: #166534; }}
  .pill-Open {{ background: #f1f5f9; color: #334155; }}
  @media (max-width: 900px) {{
    .charts-grid {{ grid-template-columns: 1fr; }}
  }}
  @media print {{
    body {{ background: #fff; }}
    .banner-actions, .toolbar {{ display: none !important; }}
    .card {{ break-inside: avoid; }}
  }}
</style>
</head>
<body>
<div class="tooltip" id="globalChartTip" style="position:fixed;display:none;pointer-events:none;z-index:9999;"></div>
<div class="page">
  <header class="banner">
    <div class="banner-brand">
      <div class="shield">&#128737;</div>
      <div>
        <h1 id="reportTitle">{title_text}</h1>
        <p class="banner-sub">CyberScope Live Security Telemetry &amp; Quality Analysis Dashboard</p>
      </div>
    </div>
    <div class="banner-actions">
      <button type="button" class="btn" id="resetFiltersBtn">Reset Filters</button>
      <button type="button" class="btn" onclick="window.print()">Print / Save PDF</button>
    </div>
  </header>

  <section class="meta-grid" id="metaGrid"></section>
  <div class="takeaway" id="takeawayBanner"></div>
  <section class="kpi-grid" id="kpiGrid"></section>

  <section class="charts-grid">
    <article class="card full">
      <div class="card-head">
        <div>
          <h2 class="card-title">Log Activity Over Time vs Normal Range</h2>
          <div class="card-sub">Hover over any time window to compare actual telemetry volume against baseline range &amp; anomalies</div>
        </div>
        <span class="card-sub" id="volumeMeta"></span>
      </div>
      <div class="chart-box" id="volumeChartBox">
        <div class="tooltip" id="volumeTooltip"></div>
        <svg id="volumeSvg" viewBox="0 0 960 260" style="width:100%;height:auto;display:block;"></svg>
      </div>
      <div class="legend">
        <span class="legend-item"><span class="swatch" style="background:#1f6feb;"></span> Actual logs</span>
        <span class="legend-item"><span class="swatch" style="background:#cbd5e1;"></span> Expected normal range</span>
        <span class="legend-item"><span class="swatch" style="background:#c93a3a;border-radius:50%;"></span> Drop / Spike anomaly</span>
      </div>
    </article>

    <article class="card">
      <div class="card-head">
        <div>
          <h2 class="card-title">Data Completeness Breakdown</h2>
          <div class="card-sub">Valid fields vs missing values &amp; invalid timestamps</div>
        </div>
      </div>
      <div class="donut-wrap" id="completenessBox"></div>
    </article>

    <article class="card">
      <div class="card-head">
        <div>
          <h2 class="card-title">Open Issues by Type</h2>
          <div class="card-sub">Click any category to filter the findings table below</div>
        </div>
      </div>
      <div class="bar-list" id="issuesTypeChart"></div>
    </article>

    <article class="card">
      <div class="card-head">
        <div>
          <h2 class="card-title">Issues by Severity</h2>
          <div class="card-sub">Click a severity level to inspect matching findings</div>
        </div>
      </div>
      <div class="bar-list" id="severityChart"></div>
    </article>

    <article class="card">
      <div class="card-head">
        <div>
          <h2 class="card-title">Analyzed Telemetry Files (Valid vs Skipped Rows)</h2>
          <div class="card-sub">Per-file acceptance breakdown from live database uploads</div>
        </div>
      </div>
      <div id="uploadsChartBox"></div>
    </article>
  </section>

  <section class="card" style="margin-top:16px;">
    <div class="card-head">
      <div>
        <h2 class="card-title" id="findingsHeading">Issues &amp; Findings</h2>
        <div class="card-sub">Plain-English diagnosis and recommended action</div>
      </div>
    </div>
    <div class="toolbar">
      <div class="chips" id="severityChips"></div>
      <input type="search" id="findingSearch" class="search-input" placeholder="Search issues, files, or recommendations..." />
    </div>
    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Severity</th>
            <th>Category</th>
            <th>Issue &amp; Source</th>
            <th>What Happened &amp; What to Check</th>
            <th>Status</th>
            <th>Analyst</th>
          </tr>
        </thead>
        <tbody id="findingsBody"></tbody>
      </table>
    </div>
  </section>

  <section class="card" style="margin-top:16px;">
    <div class="card-head">
      <div>
        <h2 class="card-title" id="uploadsHeading">Analyzed Files</h2>
        <div class="card-sub">Uploaded and synced telemetry batches included in this report</div>
      </div>
    </div>
    <div class="table-scroll">
      <table>
        <thead>
          <tr>
            <th>File Name</th>
            <th>Source Type</th>
            <th>Uploaded By</th>
            <th>Uploaded At</th>
            <th>Total Rows</th>
            <th>Valid Rows</th>
            <th>Skipped Rows</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody id="uploadsBody"></tbody>
      </table>
    </div>
  </section>
</div>

<script>
const REPORT = {embedded_json};

function esc(v) {{
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}}

let activeCategory = 'ALL';
let activeSeverity = 'ALL';
let searchText = '';

function renderMetaAndKpis() {{
  const metaPairs = [
    ['Company', REPORT.company_name],
    ['File(s) Analyzed', REPORT.files_label],
    ['Uploaded At', REPORT.uploaded_at_label],
    ['Analysis Done By', REPORT.analyzed_by_label],
    ['Scope / Range', REPORT.scope_label],
    ['Generated At', REPORT.generated_at_label],
  ];
  document.getElementById('metaGrid').innerHTML = metaPairs
    .map(([k, v]) => `<div class="meta-card"><div class="meta-k">${{esc(k)}}</div><div class="meta-v">${{esc(v)}}</div></div>`)
    .join('');

  const s = REPORT.stats || {{}};
  const tk = document.getElementById('takeawayBanner');
  tk.textContent = REPORT.takeaway || '';
  tk.className = 'takeaway ' + ((s.critical_issues || 0) > 0 ? 'crit' : (s.open_issues || 0) > 0 ? 'warn' : 'ok');

  const kpis = [
    ['Health Score', REPORT.health_score != null ? `${{REPORT.health_score}}/100` : '—', REPORT.health_label || ''],
    ['Total Logs Checked', Number(s.total_records || 0).toLocaleString(), `${{Number(s.total_uploads || 0)}} file(s) analyzed`],
    ['Valid Logs Accepted', Number(s.accepted_records || 0).toLocaleString(), `${{REPORT.quality_breakdown?.complete_pct ?? 0}}% complete data`],
    ['Skipped / Rejected', Number(s.rejected_records || 0).toLocaleString(), `${{s.rejected_pct ?? 0}}% rejected`],
    ['Open Issues', String(s.open_issues ?? 0), `${{s.critical_issues ?? 0}} critical / urgent`],
    ['Visibility / Drops', String((s.silent_sources || 0) + (s.drop_count || 0)), `${{s.silent_sources || 0}} silent · ${{s.drop_count || 0}} drops`],
  ];
  document.getElementById('kpiGrid').innerHTML = kpis
    .map(([lbl, val, sub]) => `<div class="kpi"><div class="kpi-lbl">${{esc(lbl)}}</div><div class="kpi-val">${{esc(val)}}</div><div class="kpi-sub">${{esc(sub)}}</div></div>`)
    .join('');
}}

function renderVolumeChart() {{
  const series = Array.isArray(REPORT.volume_series) ? REPORT.volume_series : [];
  const svg = document.getElementById('volumeSvg');
  const tip = document.getElementById('volumeTooltip');
  const box = document.getElementById('volumeChartBox');
  document.getElementById('volumeMeta').textContent = `${{series.length}} time window(s)`;

  if (series.length < 2) {{
    svg.innerHTML = `<text x="480" y="130" text-anchor="middle" fill="#64748b" font-size="14">Upload logs with timestamps across multiple time windows to plot activity trend.</text>`;
    return;
  }}

  const W = 960, H = 260, padL = 56, padR = 24, padT = 20, padB = 34;
  const pw = W - padL - padR, ph = H - padT - padB;
  const maxVal = Math.max(10, ...series.map((p) => Math.max(Number(p.actual || 0), Number(p.expectedMax || 0)))) * 1.15;
  const xPos = (i) => padL + (i / Math.max(1, series.length - 1)) * pw;
  const yPos = (v) => padT + ph - (Math.max(0, Number(v || 0)) / maxVal) * ph;

  let parts = [];
  for (let i = 0; i <= 4; i++) {{
    const frac = i / 4;
    const y = padT + ph - frac * ph;
    parts.push(`<line x1="${{padL}}" y1="${{y}}" x2="${{W - padR}}" y2="${{y}}" stroke="#e2e8f0" stroke-width="1" />`);
    parts.push(`<text x="${{padL - 8}}" y="${{y + 4}}" text-anchor="end" font-size="11" fill="#64748b">${{Math.round(maxVal * frac).toLocaleString()}}</text>`);
  }}

  const topPts = series.map((p, i) => `${{xPos(i).toFixed(1)}},${{yPos(p.expectedMax).toFixed(1)}}`).join(' ');
  const botPts = series.map((p, i) => `${{xPos(i).toFixed(1)}},${{yPos(p.expectedMin).toFixed(1)}}`).reverse().join(' ');
  parts.push(`<polygon points="${{topPts}} ${{botPts}}" fill="#cbd5e1" fill-opacity="0.45" />`);

  const linePts = series.map((p, i) => `${{xPos(i).toFixed(1)}},${{yPos(p.actual).toFixed(1)}}`).join(' ');
  parts.push(`<polyline fill="none" stroke="#1f6feb" stroke-width="2.6" points="${{linePts}}" />`);

  const labelStep = Math.max(1, Math.ceil(series.length / 8));
  series.forEach((p, i) => {{
    const cx = xPos(i), cy = yPos(p.actual);
    if (i % labelStep === 0 || i === series.length - 1) {{
      parts.push(`<text x="${{cx}}" y="${{H - 10}}" text-anchor="middle" font-size="11" fill="#64748b">${{esc(p.label)}}</text>`);
    }}
    const dotFill = p.anomaly ? '#c93a3a' : '#1f6feb';
    const dotR = p.anomaly ? 5.5 : 3.2;
    parts.push(`<circle cx="${{cx}}" cy="${{cy}}" r="${{dotR}}" fill="${{dotFill}}" stroke="#fff" stroke-width="1.5" />`);
    parts.push(`<circle class="vol-hit" data-idx="${{i}}" cx="${{cx}}" cy="${{cy}}" r="14" fill="transparent" style="cursor:pointer;" />`);
  }});

  svg.innerHTML = parts.join('');
  svg.querySelectorAll('.vol-hit').forEach((el) => {{
    el.addEventListener('mouseenter', (ev) => {{
      const p = series[Number(el.dataset.idx)];
      tip.innerHTML = `
        <div style="font-weight:700;margin-bottom:4px;">${{esc(p.label)}}</div>
        <div>Actual: <strong>${{Number(p.actual || 0).toLocaleString()}}</strong></div>
        <div>Normal: ${{Math.round(p.expectedMin || 0).toLocaleString()}} – ${{Math.round(p.expectedMax || 0).toLocaleString()}}</div>
        ${{p.anomaly ? `<div style="color:#fca5a5;font-weight:700;margin-top:3px;">Anomaly: ${{esc(p.anomalyType || 'unusual')}}</div>` : ''}}
      `;
      tip.style.display = 'block';
      const rect = box.getBoundingClientRect();
      const left = Math.min(rect.width - 190, Math.max(8, ev.clientX - rect.left + 12));
      const top = Math.max(8, ev.clientY - rect.top - 56);
      tip.style.left = left + 'px';
      tip.style.top = top + 'px';
    }});
    el.addEventListener('mouseleave', () => {{ tip.style.display = 'none'; }});
  }});
}}

const globalTip = document.getElementById('globalChartTip');
function showGlobalTip(ev, html) {{
  globalTip.innerHTML = html;
  globalTip.style.display = 'block';
  const left = Math.min(window.innerWidth - 230, ev.clientX + 14);
  const top = Math.max(10, ev.clientY - 48);
  globalTip.style.left = left + 'px';
  globalTip.style.top = top + 'px';
}}
function hideGlobalTip() {{
  globalTip.style.display = 'none';
}}

function renderCompletenessDonut() {{
  const qb = REPORT.quality_breakdown || {{}};
  const st = REPORT.stats || {{}};
  const totalLogs = Number(st.total_records || 0);
  let c = Math.max(0, Number(qb.complete_pct || 0));
  let m = Math.max(0, Number(qb.missing_pct || 0));
  let inv = Math.max(0, Number(qb.invalid_pct || 0));
  const total = c + m + inv;
  const segments = total > 0
    ? [
        ['Complete & Valid', c, '#166bf1'],
        ['Blank Fields', m, '#93c5fd'],
        ['Bad Date/Time', inv, '#c4b5fd'],
      ]
    : [['Complete & Valid', 100, '#166bf1'], ['Blank Fields', 0, '#93c5fd'], ['Bad Date/Time', 0, '#c4b5fd']];

  const r = 56, cx = 78, cy = 78, circ = 2 * Math.PI * r;
  let offset = 0;
  const circles = segments.map(([lbl, pct, col], idx) => {{
    const len = (pct / 100) * circ;
    const svgSeg = `<circle class="donut-seg" data-idx="${{idx}}" cx="${{cx}}" cy="${{cy}}" r="${{r}}" fill="none" stroke="${{col}}" stroke-width="22" stroke-dasharray="${{len.toFixed(2)}} ${{circ.toFixed(2)}}" stroke-dashoffset="${{(-offset).toFixed(2)}}" transform="rotate(-90 ${{cx}} ${{cy}})" style="cursor:pointer;" />`;
    offset += len;
    return svgSeg;
  }}).join('');

  const legendHtml = segments.map(([lbl, pct, col]) => `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:6px 0;font-size:13.5px;">
      <span style="display:inline-flex;align-items:center;gap:8px;">
        <span class="swatch" style="background:${{col}};"></span>
        <span>${{esc(lbl)}}</span>
      </span>
      <strong>${{pct.toFixed(1)}}%</strong>
    </div>
  `).join('');

  const box = document.getElementById('completenessBox');
  box.innerHTML = `
    <svg width="156" height="156" viewBox="0 0 156 156">
      <circle cx="${{cx}}" cy="${{cy}}" r="${{r}}" fill="none" stroke="#e2e8f0" stroke-width="22" />
      ${{circles}}
      <text x="${{cx}}" y="${{cy + 5}}" text-anchor="middle" font-size="18" font-weight="700" fill="#162a4b">${{c.toFixed(1)}}%</text>
    </svg>
    <div style="min-width:210px;flex:1;">${{legendHtml}}</div>
  `;
  box.querySelectorAll('.donut-seg').forEach((seg) => {{
    const [lbl, pct] = segments[Number(seg.dataset.idx)];
    const estRows = Math.round((pct / 100) * totalLogs);
    seg.addEventListener('mousemove', (ev) => {{
      showGlobalTip(ev, `
        <div style="font-weight:700;margin-bottom:3px;">${{esc(lbl)}}</div>
        <div>Share: <strong>${{pct.toFixed(1)}}%</strong></div>
        ${{totalLogs > 0 ? `<div style="color:#cbd5e1;">~${{estRows.toLocaleString()}} of ${{totalLogs.toLocaleString()}} rows</div>` : ''}}
      `);
    }});
    seg.addEventListener('mouseleave', hideGlobalTip);
  }});
}}

function renderIssuesByType() {{
  const items = Array.isArray(REPORT.issues_by_type) ? REPORT.issues_by_type : [];
  const el = document.getElementById('issuesTypeChart');
  if (!items.length) {{
    el.innerHTML = `<div style="padding:18px;text-align:center;color:#065f46;font-size:13.5px;">No open issues found — all uploaded logs look healthy.</div>`;
    return;
  }}
  const maxVal = Math.max(1, ...items.map((x) => Number(x.count || 0)));
  const totalOpen = items.reduce((sum, x) => sum + Number(x.count || 0), 0);
  el.innerHTML = items.map((item, idx) => `
    <div class="bar-item ${{activeCategory === item.name ? 'active' : ''}}" data-cat="${{esc(item.name)}}" data-idx="${{idx}}">
      <div class="bar-top"><span>${{esc(item.name)}}</span><span>${{Number(item.count || 0)}}</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${{((item.count || 0) / maxVal) * 100}}%;background:${{esc(item.color || '#1f6feb')}};"></div></div>
    </div>
  `).join('');
  el.querySelectorAll('.bar-item').forEach((row) => {{
    const item = items[Number(row.dataset.idx)];
    const share = totalOpen > 0 ? ((item.count / totalOpen) * 100).toFixed(1) : '0.0';
    row.addEventListener('mousemove', (ev) => {{
      showGlobalTip(ev, `
        <div style="font-weight:700;margin-bottom:3px;">${{esc(item.name)}}</div>
        <div>Open Issues: <strong>${{Number(item.count || 0)}}</strong> (${{share}}%)</div>
        <div style="color:#93c5fd;font-size:11px;margin-top:2px;">Click to filter findings table</div>
      `);
    }});
    row.addEventListener('mouseleave', hideGlobalTip);
    row.addEventListener('click', () => {{
      const c = row.dataset.cat;
      activeCategory = activeCategory === c ? 'ALL' : c;
      renderIssuesByType();
      renderFindingsTable();
    }});
  }});
}}

function renderSeverityChart() {{
  const items = Array.isArray(REPORT.severity_breakdown) ? REPORT.severity_breakdown : [];
  const el = document.getElementById('severityChart');
  const maxVal = Math.max(1, ...items.map((x) => Number(x.count || 0)));
  const totalAll = items.reduce((sum, x) => sum + Number(x.count || 0), 0);
  el.innerHTML = items.map((item, idx) => `
    <div class="bar-item ${{activeSeverity === item.severity ? 'active' : ''}}" data-sev="${{esc(item.severity)}}" data-idx="${{idx}}">
      <div class="bar-top"><span>${{esc(item.severity)}}</span><span>${{Number(item.count || 0)}}</span></div>
      <div class="bar-track"><div class="bar-fill" style="width:${{((item.count || 0) / maxVal) * 100}}%;background:${{esc(item.color || '#3b82f6')}};"></div></div>
    </div>
  `).join('');
  el.querySelectorAll('.bar-item').forEach((row) => {{
    const item = items[Number(row.dataset.idx)];
    const share = totalAll > 0 ? ((item.count / totalAll) * 100).toFixed(1) : '0.0';
    row.addEventListener('mousemove', (ev) => {{
      showGlobalTip(ev, `
        <div style="font-weight:700;margin-bottom:3px;">${{esc(item.severity)}} Severity</div>
        <div>Findings: <strong>${{Number(item.count || 0)}}</strong> (${{share}}%)</div>
        <div style="color:#93c5fd;font-size:11px;margin-top:2px;">Click to filter findings table</div>
      `);
    }});
    row.addEventListener('mouseleave', hideGlobalTip);
    row.addEventListener('click', () => {{
      const sev = row.dataset.sev;
      activeSeverity = activeSeverity === sev ? 'ALL' : sev;
      renderSeverityChart();
      renderSeverityChips();
      renderFindingsTable();
    }});
  }});
}}

function renderUploadsChart() {{
  const uploads = (REPORT.uploads || []).slice(0, 6);
  const el = document.getElementById('uploadsChartBox');
  if (!uploads.length) {{
    el.innerHTML = `<div style="padding:18px;text-align:center;color:#64748b;font-size:13.5px;">No file batches found.</div>`;
    return;
  }}
  const maxRows = Math.max(1, ...uploads.map((u) => Number(u.total_records || 0)));
  el.innerHTML = `
    <div class="bar-list">
      ${{uploads.map((u, idx) => {{
        const acc = Number(u.records_accepted || 0);
        const rej = Number(u.records_rejected || 0);
        const accW = (acc / maxRows) * 100;
        const rejW = (rej / maxRows) * 100;
        return `
          <div class="bar-item upload-bar-row" data-idx="${{idx}}">
            <div class="bar-top">
              <span>${{esc(u.file_name)}}</span>
              <span style="font-size:12px;color:#475569;">${{acc.toLocaleString()}} valid · ${{rej.toLocaleString()}} skipped</span>
            </div>
            <div class="bar-track" style="display:flex;height:12px;">
              <div style="width:${{accW}}%;background:#166bf1;"></div>
              <div style="width:${{rejW}}%;background:#ef4444;"></div>
            </div>
          </div>
        `;
      }}).join('')}}
    </div>
    <div class="legend">
      <span class="legend-item"><span class="swatch" style="background:#166bf1;"></span> Valid rows</span>
      <span class="legend-item"><span class="swatch" style="background:#ef4444;"></span> Skipped / rejected rows</span>
    </div>
  `;
  el.querySelectorAll('.upload-bar-row').forEach((row) => {{
    const u = uploads[Number(row.dataset.idx)];
    const tot = Number(u.total_records || 0);
    const acc = Number(u.records_accepted || 0);
    const rej = Number(u.records_rejected || 0);
    const pct = tot > 0 ? ((acc / tot) * 100).toFixed(1) : '0.0';
    row.addEventListener('mousemove', (ev) => {{
      showGlobalTip(ev, `
        <div style="font-weight:700;margin-bottom:3px;">${{esc(u.file_name)}}</div>
        <div>Total Rows: <strong>${{tot.toLocaleString()}}</strong></div>
        <div style="color:#93c5fd;">Valid Accepted: <strong>${{acc.toLocaleString()}}</strong> (${{pct}}%)</div>
        <div style="color:#fca5a5;">Skipped / Bad: <strong>${{rej.toLocaleString()}}</strong></div>
      `);
    }});
    row.addEventListener('mouseleave', hideGlobalTip);
  }});
}}

function renderSeverityChips() {{
  const chips = ['ALL', 'Critical', 'High', 'Medium', 'Low'];
  const el = document.getElementById('severityChips');
  el.innerHTML = chips.map((c) => `
    <button type="button" class="chip ${{activeSeverity === c ? 'active' : ''}}" data-chip="${{c}}">
      ${{c === 'ALL' ? 'All Severities' : c}}
    </button>
  `).join('');
  el.querySelectorAll('.chip').forEach((btn) => {{
    btn.addEventListener('click', () => {{
      activeSeverity = btn.dataset.chip;
      renderSeverityChips();
      renderSeverityChart();
      renderFindingsTable();
    }});
  }});
}}

function renderFindingsTable() {{
  const rows = (REPORT.findings || []).filter((f) => {{
    if (activeSeverity !== 'ALL' && f.severity !== activeSeverity) return false;
    if (activeCategory !== 'ALL' && f.category !== activeCategory) return false;
    if (searchText) {{
      const q = searchText.toLowerCase();
      const hay = `${{f.title}} ${{f.source_name}} ${{f.category}} ${{f.reason}} ${{f.recommendation}}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }}
    return true;
  }});

  document.getElementById('findingsHeading').textContent =
    `Issues & Findings (${{rows.length}})` +
    (activeCategory !== 'ALL' ? ` · Category: ${{activeCategory}}` : '') +
    (activeSeverity !== 'ALL' ? ` · Severity: ${{activeSeverity}}` : '');

  const tbody = document.getElementById('findingsBody');
  if (!rows.length) {{
    tbody.innerHTML = `<tr><td colspan="6" style="text-align:center;color:#64748b;padding:20px;">No matching findings found.</td></tr>`;
    return;
  }}
  tbody.innerHTML = rows.map((f) => `
    <tr>
      <td><span class="pill pill-${{esc(f.severity)}}">${{esc(f.severity)}}</span></td>
      <td>${{esc(f.category)}}</td>
      <td><strong>${{esc(f.title)}}</strong><div style="font-size:12px;color:#64748b;">${{esc(f.source_name)}}</div></td>
      <td>${{esc(f.reason)}}<div style="font-size:12px;color:#334155;margin-top:3px;"><strong>Check:</strong> ${{esc(f.recommendation)}}</div></td>
      <td><span class="pill pill-${{esc(f.status || 'Open')}}">${{esc(f.status || 'Open')}}</span></td>
      <td>${{esc(f.resolved_by_name || f.uploaded_by_name || '—')}}</td>
    </tr>
  `).join('');
}}

function renderUploadsTable() {{
  const uploads = REPORT.uploads || [];
  document.getElementById('uploadsHeading').textContent = `Analyzed Files (${{uploads.length}})`;
  document.getElementById('uploadsBody').innerHTML = uploads.length
    ? uploads.map((u) => `
      <tr>
        <td><strong>${{esc(u.file_name)}}</strong></td>
        <td>${{esc(u.source_type)}}</td>
        <td>${{esc(u.uploaded_by_name || 'Team Member')}}</td>
        <td>${{esc(u.uploaded_at_label || '—')}}</td>
        <td>${{Number(u.total_records || 0).toLocaleString()}}</td>
        <td>${{Number(u.records_accepted || 0).toLocaleString()}}</td>
        <td>${{Number(u.records_rejected || 0).toLocaleString()}}</td>
        <td><span class="pill pill-Resolved">${{esc(u.status || 'Processed')}}</span></td>
      </tr>
    `).join('')
    : `<tr><td colspan="8" style="text-align:center;color:#64748b;padding:20px;">No uploads in selected range.</td></tr>`;
}}

document.getElementById('findingSearch').addEventListener('input', (e) => {{
  searchText = e.target.value.trim();
  renderFindingsTable();
}});

document.getElementById('resetFiltersBtn').addEventListener('click', () => {{
  activeCategory = 'ALL';
  activeSeverity = 'ALL';
  searchText = '';
  document.getElementById('findingSearch').value = '';
  renderSeverityChips();
  renderIssuesByType();
  renderSeverityChart();
  renderFindingsTable();
}});

renderMetaAndKpis();
renderVolumeChart();
renderCompletenessDonut();
renderIssuesByType();
renderSeverityChart();
renderUploadsChart();
renderSeverityChips();
renderFindingsTable();
renderUploadsTable();
</script>
</body>
</html>
"""
    return html.encode("utf-8")
