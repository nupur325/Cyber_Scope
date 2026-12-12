import { useEffect, useState } from 'react';
import { Download, FileText, Plus, ShieldCheck } from 'lucide-react';
import { apiRequest } from '../utils/api';
import '../styles/pages.css';

const DEFAULT_REPORTS = [
  {
    id: 1,
    title: 'Weekly Security Telemetry Health Summary',
    scope: 'All Registered Sources (Last 7 Days)',
    format: 'JSON',
    generatedAt: 'Nov 20, 2025 • 10:45 AM',
    status: 'Completed',
  },
  {
    id: 2,
    title: 'Data Completeness & Timestamp Audit',
    scope: 'Firewalls & Auth Exports',
    format: 'CSV',
    generatedAt: 'Nov 19, 2025 • 04:20 PM',
    status: 'Completed',
  },
];

function Reports() {
  const [reports, setReports] = useState(DEFAULT_REPORTS);
  const [uploads, setUploads] = useState([]);
  const [format, setFormat] = useState('JSON');

  useEffect(() => {
    let ignore = false;

    async function loadUploads() {
      try {
        const data = await apiRequest('/api/ingestion/history', { auth: true });
        if (!ignore && Array.isArray(data?.uploads)) {
          setUploads(data.uploads);
        }
      } catch {
        // Keep default summary if history fails
      }
    }

    loadUploads();
    return () => {
      ignore = true;
    };
  }, []);

  const triggerDownload = (reportTitle, fileFormat) => {
    const summaryRows = uploads.map((item) => ({
      file_name: item.file_name,
      source_type: item.source_type,
      total_records: item.total_records,
      records_accepted: item.records_accepted,
      records_rejected: item.records_rejected,
      status: item.status,
      created_at: item.created_at,
    }));

    let content;
    let mime;
    const ext = fileFormat.toLowerCase();

    if (fileFormat === 'CSV') {
      const header = 'file_name,source_type,total_records,records_accepted,records_rejected,status,created_at\n';
      const rows = summaryRows
        .map(
          (r) =>
            `"${r.file_name}","${r.source_type}",${r.total_records},${r.records_accepted},${r.records_rejected},"${r.status}","${r.created_at}"`,
        )
        .join('\n');
      content = header + (rows || '"sample_telemetry.csv","Manual Upload",48320,47595,725,"Processed","2025-11-20"');
      mime = 'text/csv;charset=utf-8;';
    } else {
      content = JSON.stringify(
        {
          report: reportTitle,
          generated_at: new Date().toISOString(),
          uploaded_batches_count: uploads.length,
          uploads: summaryRows,
        },
        null,
        2,
      );
      mime = 'application/json;charset=utf-8;';
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `cyberscope_report.${ext}`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleGenerateReport = () => {
    const newReport = {
      id: Date.now(),
      title: `On-Demand Telemetry Health Export (${uploads.length} batches)`,
      scope: 'Current Neon DB Ingestion Batches',
      format,
      generatedAt: 'Just now',
      status: 'Completed',
    };
    setReports([newReport, ...reports]);
    triggerDownload(newReport.title, format);
  };

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <h1 className="figma-page-title">Reports</h1>
          <p className="figma-page-subtitle">
            Generate and export security telemetry quality and visibility gap reports.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <select
            className="figma-filter-select"
            style={{ height: '44px' }}
            value={format}
            onChange={(e) => setFormat(e.target.value)}
            aria-label="Export report format"
          >
            <option value="JSON">Export JSON</option>
            <option value="CSV">Export CSV</option>
          </select>

          <button type="button" className="btn-navy-primary" onClick={handleGenerateReport}>
            <Plus size={17} aria-hidden="true" />
            <span>Generate Report</span>
          </button>
        </div>
      </div>

      <section className="quality-kpi-grid" aria-label="Reporting summary">
        <div className="quality-kpi-card">
          <div className="quality-kpi-icon blue" aria-hidden="true">
            <FileText size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Generated Reports</span>
            <span className="quality-kpi-value">{reports.length}</span>
            <span className="quality-kpi-trend">Ready for download</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon green" aria-hidden="true">
            <ShieldCheck size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Ingestion Batches</span>
            <span className="quality-kpi-value">{uploads.length}</span>
            <span className="quality-kpi-trend">Synced from database</span>
          </div>
        </div>
      </section>

      <section className="figma-card" aria-label="Available reports">
        <div className="figma-card-header">
          <div className="figma-card-title-wrap">
            <FileText size={19} color="#162a4b" aria-hidden="true" />
            <h2 className="figma-card-title">Report History</h2>
          </div>
        </div>

        <div className="figma-table-wrap">
          <table className="figma-table">
            <thead>
              <tr>
                <th>Report Title</th>
                <th>Scope</th>
                <th>Format</th>
                <th>Generated At</th>
                <th>Status</th>
                <th>Download</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((report) => (
                <tr key={report.id}>
                  <td style={{ fontWeight: 600 }}>{report.title}</td>
                  <td>{report.scope}</td>
                  <td>{report.format}</td>
                  <td>{report.generatedAt}</td>
                  <td>
                    <span className="cs-pill cs-pill-completed">
                      <span className="cs-pill-dot" />
                      {report.status}
                    </span>
                  </td>
                  <td>
                    <button
                      type="button"
                      className="btn-outline-soft"
                      style={{ height: '32px', padding: '0 12px', fontSize: '12.5px' }}
                      onClick={() => triggerDownload(report.title, report.format)}
                    >
                      <Download size={14} aria-hidden="true" />
                      <span>Download</span>
                    </button>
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

export default Reports;
