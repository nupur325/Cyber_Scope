import { useCallback, useEffect, useState } from 'react';
import {
  CloudUpload,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import ExportReportModal from '../components/ExportReportModal';
import ScopeSwitcher from '../components/ScopeSwitcher';
import { apiRequest, apiRequestBlob } from '../utils/api';
import { openBlobInNewTab, saveBlobToDisk } from '../utils/reportGenerator';
import '../styles/pages.css';
import '../styles/auth.css';

function formatReportDate(isoStr) {
  if (!isoStr) return 'Just now';
  try {
    return new Date(isoStr).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return isoStr;
  }
}

function formatFileSize(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function Reports() {
  const [scopeKey, setScopeKey] = useState('all');
  const [reports, setReports] = useState([]);
  const [uploads, setUploads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [exportModalOpen, setExportModalOpen] = useState(false);
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadScope, setUploadScope] = useState('External IT Security Audit');
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadErr, setUploadErr] = useState('');

  const targetUserId = scopeKey && scopeKey !== 'all' ? Number(scopeKey) : null;
  const querySuffix = targetUserId ? `?target_user_id=${targetUserId}` : '';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [repRes, ingRes] = await Promise.allSettled([
        apiRequest(`/api/reports${querySuffix}`, { auth: true }),
        apiRequest(`/api/ingestion/history${querySuffix}`, { auth: true }),
      ]);
      if (repRes.status === 'fulfilled' && Array.isArray(repRes.value?.reports)) {
        setReports(repRes.value.reports);
      }
      if (ingRes.status === 'fulfilled' && Array.isArray(ingRes.value?.uploads)) {
        setUploads(ingRes.value.uploads);
      }
    } finally {
      setLoading(false);
    }
  }, [querySuffix]);

  useEffect(() => {
    let ignore = false;
    Promise.allSettled([
      apiRequest(`/api/reports${querySuffix}`, { auth: true }),
      apiRequest(`/api/ingestion/history${querySuffix}`, { auth: true }),
    ])
      .then(([repRes, ingRes]) => {
        if (ignore) return;
        if (repRes.status === 'fulfilled' && Array.isArray(repRes.value?.reports)) {
          setReports(repRes.value.reports);
        }
        if (ingRes.status === 'fulfilled' && Array.isArray(ingRes.value?.uploads)) {
          setUploads(ingRes.value.uploads);
        }
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [querySuffix]);

  const handlePreviewReport = async (report) => {
    setErrorMsg('');
    try {
      const res = await apiRequestBlob(`/api/reports/${report.id}/download?inline=1`, {
        auth: true,
      });
      openBlobInNewTab(res.blob);
    } catch (err) {
      setErrorMsg(err.message || 'Could not open report preview.');
    }
  };

  const handleDownloadReport = async (report) => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await apiRequestBlob(`/api/reports/${report.id}/download`, { auth: true });
      const savedName = await saveBlobToDisk(
        res.blob,
        report.target_path || `cyberscope-report.${report.report_format.toLowerCase()}`,
      );
      setStatusMsg(`Saved '${savedName}' successfully.`);
    } catch (err) {
      setErrorMsg(err.message || 'Could not download report.');
    }
  };

  const handleDeleteReport = async (report) => {
    setErrorMsg('');
    setStatusMsg('');
    try {
      await apiRequest(`/api/reports/${report.id}`, { method: 'DELETE', auth: true });
      setReports((prev) => prev.filter((item) => item.id !== report.id));
      setStatusMsg(`Deleted '${report.report_title}'.`);
    } catch (err) {
      setErrorMsg(err.message || 'Could not delete report.');
    }
  };

  const handleUploadSubmit = async (e) => {
    e.preventDefault();
    setUploadErr('');
    if (!uploadFile) {
      setUploadErr('Please browse and choose a PDF (.pdf) or Excel (.xlsx) report file.');
      return;
    }

    setUploadBusy(true);
    try {
      const formData = new FormData();
      formData.append('file', uploadFile);
      formData.append(
        'report_title',
        uploadTitle.trim() || uploadFile.name.replace(/\.[^.]+$/, ''),
      );
      formData.append('scope', uploadScope.trim() || 'Uploaded Security Report');
      formData.append('target_path', uploadFile.name);

      const res = await apiRequest('/api/reports/upload', {
        method: 'POST',
        auth: true,
        body: formData,
      });

      setUploadModalOpen(false);
      setUploadFile(null);
      setUploadTitle('');
      setStatusMsg(res?.message || 'Report uploaded successfully.');
      await loadData();
    } catch (err) {
      setUploadErr(err.message || 'Could not upload report.');
    } finally {
      setUploadBusy(false);
    }
  };

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <h1 className="figma-page-title">Reports</h1>
          <p className="figma-page-subtitle">
            Generate visual PDF reports or formatted Excel workbooks with file details and analyst attribution.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
          <ScopeSwitcher value={scopeKey} onChange={setScopeKey} />

          <button
            type="button"
            className="btn-outline-soft"
            style={{ height: '42px' }}
            onClick={() => {
              setUploadErr('');
              setUploadFile(null);
              setUploadTitle('');
              setUploadModalOpen(true);
            }}
          >
            <CloudUpload size={17} aria-hidden="true" />
            <span>Upload Report</span>
          </button>

          <button
            type="button"
            className="btn-navy-primary"
            style={{ height: '42px' }}
            onClick={() => setExportModalOpen(true)}
          >
            <Plus size={17} aria-hidden="true" />
            <span>Generate Report</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="auth-alert auth-alert-success" role="status" style={{ marginBottom: '4px' }}>
          {statusMsg}
        </div>
      )}
      {errorMsg && (
        <div className="auth-alert auth-alert-error" role="alert" style={{ marginBottom: '4px' }}>
          {errorMsg}
        </div>
      )}

      <section className="quality-kpi-grid" aria-label="Reporting summary">
        <div className="quality-kpi-card">
          <div className="quality-kpi-icon blue" aria-hidden="true">
            <FileText size={22} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Archived Reports</span>
            <span className="quality-kpi-value">{reports.length}</span>
            <span className="quality-kpi-trend">HTML, PDF &amp; Excel in Neon DB</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon green" aria-hidden="true">
            <ShieldCheck size={22} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Files Available</span>
            <span className="quality-kpi-value">{uploads.length}</span>
            <span className="quality-kpi-trend">In current view</span>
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

        {loading ? (
          <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '14px' }}>
            Loading archived reports...
          </div>
        ) : reports.length === 0 ? (
          <div style={{ padding: '28px', textAlign: 'center', color: '#64748b', fontSize: '14px' }}>
            No reports archived yet. Click <strong>Generate PDF / Excel</strong> or{' '}
            <strong>Upload Report</strong> to save your first report.
          </div>
        ) : (
          <div className="figma-table-wrap">
            <table className="figma-table">
              <thead>
                <tr>
                  <th>Report Title</th>
                  <th>Scope</th>
                  <th>Format</th>
                  <th>Created By &amp; Date</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((report) => {
                  const canPreview = report.report_format === 'PDF' || report.report_format === 'HTML';
                  return (
                    <tr key={report.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: '#14213d' }}>{report.report_title}</div>
                        <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                          {report.target_path} · {formatFileSize(report.file_size_bytes)}
                        </div>
                      </td>
                      <td>{report.scope}</td>
                      <td>
                        <span
                          className="cs-pill cs-pill-completed"
                          style={{
                            background:
                              report.report_format === 'PDF'
                                ? '#fef2f2'
                                : report.report_format === 'HTML'
                                  ? '#eff6ff'
                                  : '#ecfdf5',
                            color:
                              report.report_format === 'PDF'
                                ? '#b91c1c'
                                : report.report_format === 'HTML'
                                  ? '#1d4ed8'
                                  : '#047857',
                          }}
                        >
                          {report.report_format === 'XLSX'
                            ? 'Excel (.xlsx)'
                            : report.report_format === 'HTML'
                              ? 'Dashboard (.html)'
                              : report.report_format}
                        </span>
                      </td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{report.created_by_name}</div>
                        <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                          {formatReportDate(report.generated_at)}
                        </div>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                          {canPreview && (
                            <button
                              type="button"
                              className="btn-outline-soft"
                              style={{ height: '30px', padding: '0 10px', fontSize: '12px' }}
                              onClick={() => handlePreviewReport(report)}
                            >
                              <ExternalLink size={13} aria-hidden="true" />
                              <span>{report.report_format === 'HTML' ? 'View Dashboard' : 'View PDF'}</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn-outline-soft"
                            style={{ height: '30px', padding: '0 10px', fontSize: '12px' }}
                            onClick={() => handleDownloadReport(report)}
                          >
                            <Download size={13} aria-hidden="true" />
                            <span>Download</span>
                          </button>
                          {report.can_delete !== false && (
                            <button
                              type="button"
                              className="table-icon-btn"
                              aria-label={`Delete ${report.report_title}`}
                              title="Delete report"
                              onClick={() => handleDeleteReport(report)}
                            >
                              <Trash2 size={15} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {exportModalOpen && (
        <ExportReportModal
          onClose={() => setExportModalOpen(false)}
          timeRange="30d"
          targetUserId={targetUserId}
          uploads={uploads}
          onExportComplete={async (res) => {
            setStatusMsg(
              `Generated ${
                res.format === 'XLSX' ? 'Excel' : res.format === 'HTML' ? 'Interactive HTML' : 'PDF'
              } report '${res.savedName}'${res.archivedInDb ? ' and saved in Reports History.' : '.'}`,
            );
            await loadData();
          }}
        />
      )}

      {uploadModalOpen && (
        <div
          className="confirm-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="uploadReportModalTitle"
          onClick={(e) => {
            if (e.target === e.currentTarget && !uploadBusy) setUploadModalOpen(false);
          }}
        >
          <div className="figma-modal-card">
            <div className="figma-modal-header">
              <h3 id="uploadReportModalTitle" className="figma-modal-title">
                Upload Report File
              </h3>
              <button
                type="button"
                className="table-icon-btn"
                aria-label="Close upload modal"
                onClick={() => setUploadModalOpen(false)}
                disabled={uploadBusy}
              >
                <X size={18} />
              </button>
            </div>

            <form className="figma-modal-form" onSubmit={handleUploadSubmit}>
              {uploadErr && (
                <div className="auth-alert auth-alert-error" role="alert" style={{ marginBottom: 0 }}>
                  {uploadErr}
                </div>
              )}

              <div className="figma-form-field">
                <label className="figma-form-label" htmlFor="browseUploadReport">
                  Browse Report File (PDF or Excel)
                </label>
                <label
                  htmlFor="browseUploadReport"
                  style={{
                    border: '1.5px dashed #bfd3f8',
                    borderRadius: '10px',
                    padding: '16px',
                    background: '#f8fafc',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '10px',
                    cursor: 'pointer',
                  }}
                >
                  <FolderOpen size={20} color="#1656d6" aria-hidden="true" />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: '13.5px', color: '#14213d' }}>
                      {uploadFile ? uploadFile.name : 'Click to browse PDF or Excel report'}
                    </div>
                    <div style={{ fontSize: '12px', color: '#64748b' }}>
                      {uploadFile
                        ? `${formatFileSize(uploadFile.size)} selected`
                        : 'Supports .pdf, .xlsx up to 10 MB'}
                    </div>
                  </div>
                </label>
                <input
                  id="browseUploadReport"
                  type="file"
                  accept=".pdf,.xlsx"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    const picked = e.target.files?.[0] || null;
                    setUploadFile(picked);
                    if (picked && !uploadTitle.trim()) {
                      setUploadTitle(picked.name.replace(/\.[^.]+$/, ''));
                    }
                    setUploadErr('');
                  }}
                />
              </div>

              <div className="figma-form-field">
                <label className="figma-form-label" htmlFor="uploadReportTitleInput">
                  Report Title
                </label>
                <input
                  id="uploadReportTitleInput"
                  type="text"
                  className="figma-form-input"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="Weekly SOC Security Report"
                />
              </div>

              <div className="figma-form-field">
                <label className="figma-form-label" htmlFor="uploadReportScopeInput">
                  Scope / Description
                </label>
                <input
                  id="uploadReportScopeInput"
                  type="text"
                  className="figma-form-input"
                  value={uploadScope}
                  onChange={(e) => setUploadScope(e.target.value)}
                  placeholder="External IT Security Audit"
                />
              </div>

              <div className="figma-modal-actions">
                <button
                  type="button"
                  className="btn-outline-soft"
                  onClick={() => setUploadModalOpen(false)}
                  disabled={uploadBusy}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-navy-primary" disabled={uploadBusy}>
                  <CloudUpload size={16} aria-hidden="true" />
                  <span>{uploadBusy ? 'Uploading...' : 'Upload Report'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default Reports;
