import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

const SEV_COLORS = {
  Critical: '#C93A3A',
  High: '#E0702A',
  Medium: '#D9A21B',
  Low: '#3B82F6',
};

const DEFAULT_ISSUE_COLORS = {
  'Missing info': '#0863E4',
  'Bad date/time': '#579DFA',
  'Duplicate logs': '#9679F4',
  'Unusual drop': '#C93A3A',
  'Unusual spike': '#E0702A',
  'Stopped reporting': '#B91C1C',
  'Unusual pattern': '#6366F1',
};

function renderSpreadsheetTable(sheet, startRowFilter = 1) {
  const rows = (sheet?.rows || []).filter((r) => r.r >= startRowFilter);
  if (!rows.length) {
    return (
      <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
        No cell data in this range.
      </div>
    );
  }
  return (
    <table
      style={{
        borderCollapse: 'collapse',
        width: 'max-content',
        minWidth: '100%',
        fontSize: '12px',
        fontFamily: 'Calibri, Arial, sans-serif',
      }}
    >
      <thead>
        <tr>
          <th
            style={{
              position: 'sticky',
              top: 0,
              left: 0,
              zIndex: 3,
              background: '#e2e8f0',
              border: '1px solid #cbd5e1',
              width: '36px',
              minWidth: '36px',
              padding: '4px 6px',
              color: '#475569',
            }}
          />
          {sheet.columns.map((col) => (
            <th
              key={col}
              style={{
                position: 'sticky',
                top: 0,
                zIndex: 2,
                background: '#e2e8f0',
                border: '1px solid #cbd5e1',
                padding: '4px 8px',
                color: '#334155',
                fontWeight: 600,
                minWidth: '82px',
                textAlign: 'center',
              }}
            >
              {col}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.r}>
            <td
              style={{
                position: 'sticky',
                left: 0,
                zIndex: 1,
                background: '#f1f5f9',
                border: '1px solid #cbd5e1',
                padding: '3px 6px',
                textAlign: 'center',
                color: '#64748b',
                fontWeight: 600,
              }}
            >
              {row.r}
            </td>
            {row.cells.map((cell) => (
              <td
                key={`${row.r}-${cell.c}`}
                rowSpan={cell.rs > 1 ? cell.rs : undefined}
                colSpan={cell.cs > 1 ? cell.cs : undefined}
                style={{
                  border: '1px solid #e2e8f0',
                  padding: '4px 8px',
                  backgroundColor: cell.bg || '#ffffff',
                  color: cell.fg || '#0f172a',
                  fontWeight: cell.b ? 700 : 400,
                  fontStyle: cell.i ? 'italic' : 'normal',
                  textAlign: cell.al || 'left',
                  whiteSpace: 'pre-wrap',
                  maxWidth: '340px',
                }}
              >
                {cell.v}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DashboardChartsCanvas({ preview, sheet }) {
  const stats = preview?.stats || {};
  const q = preview?.quality_breakdown || {};
  const total = Number(stats.total_records || 0);
  const usablePct = total > 0 ? Math.round((Number(stats.accepted_records || 0) / total) * 100) : 0;
  const score = preview?.health_score;
  const scoreColor =
    score == null ? '#64748B' : score < 50 ? '#C93A3A' : score < 80 ? '#E0702A' : '#0F9D76';

  const completenessData = [
    { name: 'Complete & Valid', value: Number(q.complete_pct || 0), color: '#166BF1' },
    { name: 'Blank Fields', value: Number(q.missing_pct || 0), color: '#93C5FD' },
    { name: 'Bad Date/Time', value: Number(q.invalid_pct || 0), color: '#C4B5FD' },
  ];

  const issueData = [...(preview?.issues_by_type || [])]
    .sort((a, b) => Number(b.count || 0) - Number(a.count || 0))
    .map((item) => ({
      name: item.name,
      count: Number(item.count || 0),
      color: item.color || DEFAULT_ISSUE_COLORS[item.name] || '#166BF1',
    }));

  const sevData = (preview?.severity_breakdown || []).map((item) => ({
    severity: item.severity,
    count: Number(item.count || 0),
    color: SEV_COLORS[item.severity] || '#3B82F6',
  }));
  const urgentCount =
    Number(sevData.find((s) => s.severity === 'Critical')?.count || 0) +
    Number(sevData.find((s) => s.severity === 'High')?.count || 0);

  const fileData = (preview?.uploads || []).map((u) => ({
    file: String(u.file_name || 'file').length > 26
      ? `${String(u.file_name).slice(0, 23)}...`
      : String(u.file_name || 'file'),
    fullName: String(u.file_name || 'file'),
    Valid: Number(u.records_accepted || 0),
    Skipped: Number(u.records_rejected || 0),
  }));

  const volumeSeries = preview?.volume_series || [];
  const activeWindows = volumeSeries.filter((p) => Number(p.actual || 0) > 0).length;

  const summaryStartRow =
    (sheet?.rows || []).find((r) =>
      r.cells.some((c) => c.v === 'Summary Report Tables'),
    )?.r || 47;

  return (
    <div style={{ padding: '16px 18px 20px', background: '#ffffff', display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <div>
        <div style={{ fontSize: '19px', fontWeight: 700, color: '#162A4B' }}>
          {preview?.report_title || 'CyberScope Telemetry Analysis'}
        </div>
        <div style={{ fontSize: '11.5px', color: '#64748B', marginTop: '2px' }}>
          {preview?.company_name} &nbsp;|&nbsp; {preview?.scope_label} &nbsp;|&nbsp; Generated {preview?.generated_at_label}
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '10px' }}>
        {[
          { label: 'HEALTH SCORE', val: score == null ? 'No data' : score, note: preview?.health_label || '', color: scoreColor },
          { label: 'LOGS CHECKED', val: total.toLocaleString(), note: `${stats.total_uploads || 0} file(s)`, color: '#162A4B' },
          { label: 'USABLE ROWS', val: `${usablePct}%`, note: `${Number(stats.rejected_records || 0).toLocaleString()} skipped`, color: usablePct < 80 ? '#C93A3A' : '#166BF1' },
          { label: 'OPEN ISSUES', val: Number(stats.open_issues || 0).toLocaleString(), note: `${stats.critical_issues || 0} critical`, color: stats.critical_issues ? '#C93A3A' : '#162A4B' },
        ].map((kpi) => (
          <div
            key={kpi.label}
            style={{
              background: '#F4F7FC',
              borderRadius: '8px',
              padding: '12px 10px',
              textAlign: 'center',
              border: '1px solid #E2E8F0',
            }}
          >
            <div style={{ fontSize: '10.5px', fontWeight: 600, color: '#64748B', letterSpacing: '0.03em' }}>
              {kpi.label}
            </div>
            <div style={{ fontSize: '24px', fontWeight: 700, color: kpi.color, margin: '4px 0 2px' }}>
              {kpi.val}
            </div>
            <div style={{ fontSize: '11px', color: '#64748B' }}>{kpi.note}</div>
          </div>
        ))}
      </div>

      {/* Charts Row 1: Completeness Doughnut & Open Issues by Type */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
        <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '12px 14px', background: '#fff' }}>
          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#162A4B' }}>
            {Number(q.complete_pct || 0) < 80
              ? `Only ${Math.round(Number(q.complete_pct || 0))}% of data is complete and valid`
              : `${Math.round(Number(q.complete_pct || 0))}% of data is complete and valid`}
          </div>
          <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '6px' }}>
            Data completeness breakdown (%)
          </div>
          <div style={{ width: '100%', height: '215px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={completenessData}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="48%"
                  innerRadius={50}
                  outerRadius={78}
                  paddingAngle={1}
                  label={({ value }) => (value > 0 ? `${Math.round(value)}%` : '')}
                >
                  {completenessData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(val) => `${Number(val).toFixed(1)}%`} />
                <Legend verticalAlign="bottom" iconSize={10} wrapperStyle={{ fontSize: '11.5px' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '12px 14px', background: '#fff' }}>
          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#162A4B' }}>
            {issueData.length ? `'${issueData[0].name}' is the most common issue` : 'No open issues'}
          </div>
          <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '6px' }}>
            Open issues by type
          </div>
          <div style={{ width: '100%', height: '215px' }}>
            {issueData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={issueData} margin={{ top: 18, right: 12, left: -16, bottom: 4 }}>
                  <CartesianGrid vertical={false} stroke="#E2E8F0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10.5, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 10.5, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <Tooltip />
                  <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={44}>
                    {issueData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                    <LabelList dataKey="count" position="top" style={{ fontSize: 11, fontWeight: 700, fill: '#334155' }} />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#065f46', fontSize: '13px' }}>
                No open issues found.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Charts Row 2: Severity Column & Files Horizontal Stacked Bar */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '12px' }}>
        <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '12px 14px', background: '#fff' }}>
          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#162A4B' }}>
            {urgentCount} open issue(s) are Critical or High
          </div>
          <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '6px' }}>
            Open issues by severity
          </div>
          <div style={{ width: '100%', height: '215px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sevData} margin={{ top: 18, right: 12, left: -16, bottom: 4 }}>
                <CartesianGrid vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="severity" tick={{ fontSize: 11, fill: '#334155' }} axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10.5, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip />
                <Bar dataKey="count" radius={[4, 4, 0, 0]} maxBarSize={48}>
                  {sevData.map((entry) => (
                    <Cell key={entry.severity} fill={entry.color} />
                  ))}
                  <LabelList dataKey="count" position="top" style={{ fontSize: 11, fontWeight: 700, fill: '#334155' }} />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '12px 14px', background: '#fff' }}>
          <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#162A4B' }}>
            Which files lose the most rows
          </div>
          <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '6px' }}>
            Valid vs skipped rows (largest 8 files)
          </div>
          <div style={{ width: '100%', height: '215px' }}>
            {fileData.length ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart layout="vertical" data={fileData} margin={{ top: 4, right: 16, left: 6, bottom: 4 }}>
                  <CartesianGrid horizontal={false} stroke="#E2E8F0" />
                  <XAxis type="number" tick={{ fontSize: 10.5, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis type="category" dataKey="file" width={128} tick={{ fontSize: 10, fill: '#334155' }} axisLine={false} tickLine={false} />
                  <Tooltip labelFormatter={(_, payload) => payload?.[0]?.payload?.fullName || ''} />
                  <Legend verticalAlign="bottom" iconSize={10} wrapperStyle={{ fontSize: '11.5px' }} />
                  <Bar dataKey="Valid" stackId="a" fill="#166BF1" />
                  <Bar dataKey="Skipped" stackId="a" fill="#C93A3A" />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div style={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#64748B', fontSize: '13px' }}>
                No uploaded files.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Chart Row 3: Full-Width Log Volume Trend */}
      <div style={{ border: '1px solid #E2E8F0', borderRadius: '10px', padding: '12px 14px', background: '#fff' }}>
        <div style={{ fontSize: '13.5px', fontWeight: 700, color: '#162A4B' }}>Log volume over time</div>
        <div style={{ fontSize: '11px', color: '#64748B', marginBottom: '6px' }}>
          Events per time window, with normal range
        </div>
        {activeWindows < 3 ? (
          <div style={{ fontSize: '12.5px', fontStyle: 'italic', color: '#64748B', padding: '10px 0' }}>
            Not enough history for a trend: only {activeWindows} time window(s) contain logs. At least 3 are needed.
          </div>
        ) : (
          <div style={{ width: '100%', height: '210px' }}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={volumeSeries} margin={{ top: 10, right: 16, left: -12, bottom: 4 }}>
                <CartesianGrid vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="label" tick={{ fontSize: 10.5, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10.5, fill: '#64748B' }} axisLine={false} tickLine={false} />
                <Tooltip />
                <Legend verticalAlign="bottom" iconSize={10} wrapperStyle={{ fontSize: '11.5px' }} />
                <Line
                  type="monotone"
                  dataKey="actual"
                  name="Actual"
                  stroke="#166BF1"
                  strokeWidth={2.5}
                  dot={(dotProps) => {
                    if (!dotProps.payload?.anomaly) return null;
                    return (
                      <circle
                        key={`anom-${dotProps.index}`}
                        cx={dotProps.cx}
                        cy={dotProps.cy}
                        r={4.5}
                        fill="#C93A3A"
                        stroke="#FFFFFF"
                        strokeWidth={1.2}
                      />
                    );
                  }}
                />
                <Line type="monotone" dataKey="expectedMin" name="Normal min" stroke="#94A3B8" strokeDasharray="4 4" dot={false} />
                <Line type="monotone" dataKey="expectedMax" name="Normal max" stroke="#64748B" strokeDasharray="4 4" dot={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Real Summary Report Tables directly from the generated Excel Dashboard sheet */}
      <div style={{ border: '1px solid #E2E8F0', borderRadius: '8px', overflow: 'auto' }}>
        {renderSpreadsheetTable(sheet, summaryStartRow)}
      </div>
    </div>
  );
}

function ExcelWorkbookPreview({ excelData, activeSheetName, onSelectSheet }) {
  const sheets = excelData?.sheets || [];
  const currentSheet = sheets.find((s) => s.name === activeSheetName) || sheets[0];
  if (!currentSheet) {
    return (
      <div style={{ padding: '24px', textAlign: 'center', color: '#64748b' }}>
        No sheets found in workbook.
      </div>
    );
  }

  const isDashboardTab = currentSheet.name === 'Dashboard' && excelData?.dashboard_preview;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        border: '1px solid #cbd5e1',
        borderRadius: '8px',
        overflow: 'hidden',
        background: '#ffffff',
      }}
    >
      <div style={{ overflow: 'auto', maxHeight: '64vh', background: '#f8fafc' }}>
        {isDashboardTab ? (
          <DashboardChartsCanvas preview={excelData.dashboard_preview} sheet={currentSheet} />
        ) : (
          renderSpreadsheetTable(currentSheet, 1)
        )}
      </div>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '4px',
          padding: '6px 10px',
          background: '#e2e8f0',
          borderTop: '1px solid #cbd5e1',
          overflowX: 'auto',
        }}
      >
        {sheets.map((s) => {
          const active = s.name === currentSheet.name;
          return (
            <button
              key={s.name}
              type="button"
              onClick={() => onSelectSheet(s.name)}
              style={{
                border: active ? '1px solid #162a4b' : '1px solid #cbd5e1',
                borderBottom: active ? '3px solid #166bf1' : '1px solid #cbd5e1',
                background: active ? '#ffffff' : '#f1f5f9',
                color: active ? '#162a4b' : '#475569',
                fontWeight: active ? 700 : 500,
                fontSize: '12px',
                padding: '5px 12px',
                borderRadius: '4px 4px 0 0',
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {s.name}
            </button>
          );
        })}
        {currentSheet.truncated && !isDashboardTab && (
          <span style={{ marginLeft: 'auto', fontSize: '11.5px', color: '#475569', whiteSpace: 'nowrap' }}>
            Showing first 120 of {currentSheet.total_rows} rows
          </span>
        )}
      </div>
    </div>
  );
}

export default ExcelWorkbookPreview;
