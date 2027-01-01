import { useEffect, useState } from 'react';
import { Activity, Download, FileSpreadsheet, FileText, Shield, X } from 'lucide-react';
import { apiRequestBlob } from '../utils/api';
import { saveBlobToDisk } from '../utils/reportGenerator';
import '../styles/pages.css';
import '../styles/auth.css';

function ExportReportModal({
  onClose,
  timeRange = '7d',
  targetUserId = null,
  initialUploadId = '',
  uploads = [],
  onExportComplete,
}) {
  const [format, setFormat] = useState('PDF');
  const [selectedUploadId, setSelectedUploadId] = useState(
    initialUploadId ? String(initialUploadId) : '',
  );
  const [reportTitle, setReportTitle] = useState('');
  const [saveToDb, setSaveToDb] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submitting, onClose]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const payload = {
        report_format: format,
        time_range: timeRange,
        save_to_db: saveToDb,
      };
      if (reportTitle.trim()) payload.report_title = reportTitle.trim();
      if (targetUserId != null && targetUserId !== '') {
        payload.target_user_id = Number(targetUserId);
      }
      if (selectedUploadId) {
        payload.upload_id = Number(selectedUploadId);
      }

      const res = await apiRequestBlob('/api/reports/generate', {
        method: 'POST',
        body: payload,
        auth: true,
      });

      const match = /filename="?([^"]+)"?/i.exec(res.contentDisposition || '');
      const ext = format === 'XLSX' ? 'xlsx' : format === 'HTML' ? 'html' : 'pdf';
      const fallbackName = `cyberscope-report-${timeRange}.${ext}`;
      const filename = match?.[1] || fallbackName;

      await saveBlobToDisk(res.blob, filename);

      onExportComplete?.({
        format,
        savedName: filename,
        archivedInDb: saveToDb && Boolean(res.reportId),
        previewBlob: format === 'PDF' || format === 'HTML' ? res.blob : null,
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Could not generate report.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="confirm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exportReportTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <div className="figma-modal-card" style={{ maxWidth: '520px' }}>
        <div className="figma-modal-header" style={{ padding: '14px 18px' }}>
          <h3 id="exportReportTitle" className="figma-modal-title">
            Export Analysis Report
          </h3>
          <button
            type="button"
            className="table-icon-btn"
            aria-label="Close export modal"
            onClick={onClose}
            disabled={submitting}
          >
            <X size={18} />
          </button>
        </div>

        <form className="figma-modal-form" style={{ padding: '14px 18px 18px', gap: '12px' }} onSubmit={handleSubmit}>
          <div
            style={{
              background: '#162a4b',
              color: '#ffffff',
              borderRadius: '8px',
              padding: '10px 12px',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              borderBottom: '3px solid #1f6feb',
            }}
          >
            <div
              style={{
                width: '28px',
                height: '28px',
                borderRadius: '6px',
                background: '#1e3a6d',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Shield size={16} fill="#1f6feb" stroke="#93c5fd" />
            </div>
            <div>
              <div style={{ fontWeight: 700, fontSize: '13px' }}>
                Includes File Name, Upload Date/Time &amp; Analyst Attribution
              </div>
              <div style={{ fontSize: '11.5px', color: '#bfdbfe' }}>
                Generated directly from live database analysis results
              </div>
            </div>
          </div>

          {error && (
            <div className="figma-alert-error" role="alert">
              {error}
            </div>
          )}

          <div className="figma-form-field">
            <span className="figma-form-label">Choose Format</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setFormat('PDF')}
                style={{
                  textAlign: 'left',
                  padding: '10px',
                  borderRadius: '9px',
                  border: format === 'PDF' ? '2px solid #1e6dde' : '1px solid #d5ddec',
                  backgroundColor: format === 'PDF' ? '#f0f6ff' : '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 700, fontSize: '13px', color: '#14213d' }}>
                  <FileText size={15} color={format === 'PDF' ? '#1656d6' : '#64748b'} />
                  Visual PDF
                </span>
                <span style={{ fontSize: '11px', color: '#475569' }}>
                  Charts, pie/bar &amp; tables (.pdf)
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFormat('XLSX')}
                style={{
                  textAlign: 'left',
                  padding: '10px',
                  borderRadius: '9px',
                  border: format === 'XLSX' ? '2px solid #047857' : '1px solid #d5ddec',
                  backgroundColor: format === 'XLSX' ? '#ecfdf5' : '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 700, fontSize: '13px', color: '#14213d' }}>
                  <FileSpreadsheet size={15} color={format === 'XLSX' ? '#047857' : '#64748b'} />
                  Excel
                </span>
                <span style={{ fontSize: '11px', color: '#475569' }}>
                  4 sheets + line chart (.xlsx)
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFormat('HTML')}
                style={{
                  textAlign: 'left',
                  padding: '10px',
                  borderRadius: '9px',
                  border: format === 'HTML' ? '2px solid #4f46e5' : '1px solid #d5ddec',
                  backgroundColor: format === 'HTML' ? '#eef2ff' : '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 700, fontSize: '13px', color: '#14213d' }}>
                  <Activity size={15} color={format === 'HTML' ? '#4f46e5' : '#64748b'} />
                  HTML
                </span>
                <span style={{ fontSize: '11px', color: '#475569' }}>
                  Interactive browser report (.html)
                </span>
              </button>
            </div>
          </div>

          {Array.isArray(uploads) && uploads.length > 0 && (
            <div className="figma-form-field">
              <label className="figma-form-label" htmlFor="exportFileScope">
                Which File to Report On
              </label>
              <select
                id="exportFileScope"
                className="figma-form-input"
                style={{ height: '38px' }}
                value={selectedUploadId}
                onChange={(e) => setSelectedUploadId(e.target.value)}
              >
                <option value="">All uploaded files in current view ({uploads.length})</option>
                {uploads.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.file_name} {u.uploaded_by_name ? `— by ${u.uploaded_by_name}` : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="figma-form-field">
            <label className="figma-form-label" htmlFor="exportTitleInput">
              Report Title (optional)
            </label>
            <input
              id="exportTitleInput"
              type="text"
              className="figma-form-input"
              style={{ height: '38px' }}
              value={reportTitle}
              onChange={(e) => setReportTitle(e.target.value)}
              placeholder="Auto-generated from file name & scope"
              maxLength={160}
            />
          </div>

          <label
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              fontSize: '12.5px',
              color: '#334155',
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={saveToDb}
              onChange={(e) => setSaveToDb(e.target.checked)}
            />
            <span>Also save a copy in Reports History</span>
          </label>

          <div className="figma-modal-actions" style={{ marginTop: '2px' }}>
            <button type="button" className="btn-outline-soft" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn-navy-primary" disabled={submitting}>
              <Download size={16} aria-hidden="true" />
              <span>
                {submitting
                  ? 'Generating...'
                  : format === 'XLSX'
                    ? 'Download Excel'
                    : format === 'HTML'
                      ? 'Download Interactive HTML'
                      : 'Download Visual PDF'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default ExportReportModal;
