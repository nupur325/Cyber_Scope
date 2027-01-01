import { useEffect, useState } from 'react';
import { Download, ExternalLink, Eye, FileSpreadsheet, FileText, Globe, Shield, X } from 'lucide-react';
import ExcelWorkbookPreview from './ExcelWorkbookPreview';
import { apiRequest, apiRequestBlob } from '../utils/api';
import { openBlobInNewTab, saveBlobToDisk } from '../utils/reportGenerator';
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
  const [format, setFormat] = useState('HTML');
  const [selectedUploadId, setSelectedUploadId] = useState(
    initialUploadId ? String(initialUploadId) : '',
  );
  const [reportTitle, setReportTitle] = useState('');
  const [saveToDb, setSaveToDb] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [previewState, setPreviewState] = useState(null);
  const [activeSheetName, setActiveSheetName] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    return () => {
      if (previewState?.url) {
        URL.revokeObjectURL(previewState.url);
      }
    };
  }, [previewState]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting && !previewing) {
        if (previewState) {
          setPreviewState(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submitting, previewing, previewState, onClose]);

  const buildPayload = (requestedFormat, shouldSaveToDb) => {
    const payload = {
      report_format: requestedFormat,
      time_range: timeRange,
      save_to_db: shouldSaveToDb,
    };
    if (reportTitle.trim()) payload.report_title = reportTitle.trim();
    if (targetUserId != null && targetUserId !== '') {
      payload.target_user_id = Number(targetUserId);
    }
    if (selectedUploadId) {
      payload.upload_id = Number(selectedUploadId);
    }
    return payload;
  };

  const handlePreview = async () => {
    setError('');
    setPreviewing(true);
    try {
      if (format === 'XLSX') {
        const excelData = await apiRequest('/api/reports/preview-excel', {
          method: 'POST',
          body: buildPayload('XLSX', false),
          auth: true,
        });
        setPreviewState((prev) => {
          if (prev?.url) URL.revokeObjectURL(prev.url);
          return {
            kind: 'excel',
            excelData,
            format: 'XLSX',
            requestedFormat: 'XLSX',
          };
        });
        setActiveSheetName(excelData?.active_sheet || excelData?.sheets?.[0]?.name || 'Dashboard');
        return;
      }

      const previewFmt = format === 'PDF' ? 'PDF' : 'HTML';
      const res = await apiRequestBlob('/api/reports/generate', {
        method: 'POST',
        body: buildPayload(previewFmt, false),
        auth: true,
      });

      const match = /filename="?([^"]+)"?/i.exec(res.contentDisposition || '');
      const fallbackExt = previewFmt === 'PDF' ? 'pdf' : 'html';
      const filename = match?.[1] || `cyberscope-preview.${fallbackExt}`;
      const blobUrl = URL.createObjectURL(res.blob);
      setPreviewState((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { kind: 'frame', url: blobUrl, blob: res.blob, format: previewFmt, requestedFormat: format, filename };
      });
    } catch (err) {
      setError(err.message || 'Could not generate preview.');
    } finally {
      setPreviewing(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const payload = buildPayload(format, saveToDb);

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
      <div
        className="figma-modal-card"
        style={{
          maxWidth: previewState ? '1040px' : '600px',
          width: previewState ? '94vw' : undefined,
        }}
      >
        <div className="figma-modal-header" style={{ padding: '14px 18px' }}>
          <h3 id="exportReportTitle" className="figma-modal-title">
            {previewState
              ? previewState.kind === 'excel'
                ? 'Excel Workbook Preview (.xlsx)'
                : `Report Preview (${previewState.format === 'PDF' ? 'PDF' : 'Live HTML'})`
              : 'Export Analysis Report'}
          </h3>
          <button
            type="button"
            className="table-icon-btn"
            aria-label="Close export modal"
            onClick={onClose}
            disabled={submitting || previewing}
          >
            <X size={18} />
          </button>
        </div>

        {previewState ? (
          <div style={{ padding: '12px 18px 16px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {previewState.kind === 'excel' ? (
              <ExcelWorkbookPreview
                excelData={previewState.excelData}
                activeSheetName={activeSheetName}
                onSelectSheet={setActiveSheetName}
              />
            ) : (
              <iframe
                title="CyberScope Report Preview"
                src={previewState.url}
                style={{
                  width: '100%',
                  height: '66vh',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  background: '#ffffff',
                }}
              />
            )}
            <div className="figma-modal-actions" style={{ marginTop: 0, justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-outline-soft"
                onClick={() => setPreviewState(null)}
              >
                Back to Options
              </button>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {previewState.kind !== 'excel' && previewState.blob && (
                  <button
                    type="button"
                    className="btn-outline-soft"
                    onClick={() => openBlobInNewTab(previewState.blob)}
                  >
                    <ExternalLink size={15} aria-hidden="true" />
                    <span>Open in New Tab</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn-navy-primary"
                  disabled={submitting}
                  onClick={handleSubmit}
                >
                  <Download size={16} aria-hidden="true" />
                  <span>
                    {submitting
                      ? 'Downloading...'
                      : format === 'XLSX'
                        ? 'Download Excel'
                        : format === 'HTML'
                          ? 'Download Live Dashboard'
                          : 'Download Visual PDF'}
                  </span>
                </button>
              </div>
            </div>
          </div>
        ) : (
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
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' }}>
              <button
                type="button"
                onClick={() => setFormat('HTML')}
                style={{
                  textAlign: 'left',
                  padding: '11px',
                  borderRadius: '9px',
                  border: format === 'HTML' ? '2px solid #1e6dde' : '1px solid #d5ddec',
                  backgroundColor: format === 'HTML' ? '#f0f6ff' : '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '13px', color: '#14213d' }}>
                  <Globe size={15} color={format === 'HTML' ? '#1656d6' : '#64748b'} />
                  Live HTML (.html)
                </span>
                <span style={{ fontSize: '11.5px', color: '#475569' }}>
                  Interactive dashboard with live hover charts &amp; filters.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFormat('XLSX')}
                style={{
                  textAlign: 'left',
                  padding: '11px',
                  borderRadius: '9px',
                  border: format === 'XLSX' ? '2px solid #047857' : '1px solid #d5ddec',
                  backgroundColor: format === 'XLSX' ? '#ecfdf5' : '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '13px', color: '#14213d' }}>
                  <FileSpreadsheet size={15} color={format === 'XLSX' ? '#047857' : '#64748b'} />
                  Excel (.xlsx)
                </span>
                <span style={{ fontSize: '11.5px', color: '#475569' }}>
                  4 sheets + live Completeness, Issues, Trend &amp; Upload charts.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFormat('PDF')}
                style={{
                  textAlign: 'left',
                  padding: '11px',
                  borderRadius: '9px',
                  border: format === 'PDF' ? '2px solid #b91c1c' : '1px solid #d5ddec',
                  backgroundColor: format === 'PDF' ? '#fef2f2' : '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '4px',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '13px', color: '#14213d' }}>
                  <FileText size={15} color={format === 'PDF' ? '#b91c1c' : '#64748b'} />
                  Visual PDF (.pdf)
                </span>
                <span style={{ fontSize: '11.5px', color: '#475569' }}>
                  Printable PDF with vector graphs &amp; issue tables.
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

          <div className="figma-modal-actions" style={{ marginTop: '2px', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-outline-soft"
              onClick={handlePreview}
              disabled={submitting || previewing}
            >
              <Eye size={16} aria-hidden="true" />
              <span>{previewing ? 'Loading Preview...' : 'Preview'}</span>
            </button>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="btn-outline-soft"
                onClick={onClose}
                disabled={submitting || previewing}
              >
                Cancel
              </button>
              <button type="submit" className="btn-navy-primary" disabled={submitting || previewing}>
                <Download size={16} aria-hidden="true" />
                <span>
                  {submitting
                    ? 'Generating...'
                    : format === 'XLSX'
                      ? 'Download Excel'
                      : format === 'HTML'
                        ? 'Download Live Dashboard'
                        : 'Download Visual PDF'}
                </span>
              </button>
            </div>
          </div>
        </form>
        )}
      </div>
    </div>
  );
}

export default ExportReportModal;
