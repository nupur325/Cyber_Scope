import { useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  FileCode2,
  FileSpreadsheet,
  FolderOpen,
  Shield,
  X,
} from 'lucide-react';
import { apiRequest, getStoredUser } from '../utils/api';
import {
  buildCsvReportFromSnapshot,
  buildDefaultFilename,
  buildInteractiveHtmlReport,
  buildJsonReportFromSnapshot,
  promptBrowseSaveLocation,
  saveBlobToDisk,
  supportsSaveFilePicker,
} from '../utils/reportGenerator';
import '../styles/pages.css';
import '../styles/auth.css';

const SECONDARY_FORMATS = [
  { id: 'JSON', label: 'JSON Data (.json)', icon: FileCode2 },
  { id: 'CSV', label: 'CSV Table (.csv - Excel table only)', icon: FileSpreadsheet },
];

function formatCurrentTimestamp() {
  return new Date().toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

function ExportReportModal({
  onClose,
  dashboardSnapshot,
  onExportComplete,
}) {
  const currentUser = getStoredUser();
  const preparedBy = currentUser
    ? `${currentUser.full_name} (${currentUser.email})`
    : 'CyberScope Analyst';

  const activeRange = dashboardSnapshot?.activeRange || '7d';
  const activeRangeOpt =
    (dashboardSnapshot?.rangeOptions || []).find((o) => o.value === activeRange) || {
      value: activeRange,
      label: 'Last 7 days',
      chartSubtitle: 'Last 7 days, all sources',
    };

  const [format, setFormat] = useState('HTML');
  const [reportTitle, setReportTitle] = useState(
    `CyberScope Dashboard Report (${activeRangeOpt.label})`,
  );
  const [targetPath, setTargetPath] = useState(() => buildDefaultFilename('HTML', activeRange));
  const [pickedHandle, setPickedHandle] = useState(null);
  const [saveToDb, setSaveToDb] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [generatedAtLabel] = useState(formatCurrentTimestamp);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submitting, onClose]);

  const handleFormatChange = (nextFmt) => {
    setFormat(nextFmt);
    setPickedHandle(null);
    setTargetPath(buildDefaultFilename(nextFmt, activeRange));
    setError('');
  };

  const handleBrowsePath = async () => {
    setError('');
    const result = await promptBrowseSaveLocation(
      targetPath || buildDefaultFilename(format, activeRange),
      format,
    );
    if (result.cancelled) {
      return;
    }
    if (result.selectedName) {
      setTargetPath(result.selectedName);
    }
    if (result.fileHandle) {
      setPickedHandle(result.fileHandle);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const cleanTitle = reportTitle.trim() || `CyberScope Dashboard Report (${activeRangeOpt.label})`;
    const cleanFilename = targetPath.trim() || buildDefaultFilename(format, activeRange);
    const activeData = (dashboardSnapshot?.dataByRange || {})[activeRange] || {};

    setSubmitting(true);
    try {
      let exportedBlob;

      if (format === 'HTML') {
        const htmlContent = buildInteractiveHtmlReport(dashboardSnapshot, {
          reportTitle: cleanTitle,
          generatedAtLabel,
          preparedBy,
        });
        exportedBlob = new Blob([htmlContent], { type: 'text/html;charset=utf-8' });
      } else if (format === 'CSV') {
        const csvContent = buildCsvReportFromSnapshot(dashboardSnapshot, {
          reportTitle: cleanTitle,
          generatedAtLabel,
          preparedBy,
        });
        exportedBlob = new Blob([csvContent], { type: 'text/csv;charset=utf-8' });
      } else {
        const jsonContent = buildJsonReportFromSnapshot(dashboardSnapshot, {
          reportTitle: cleanTitle,
          generatedAtLabel,
          preparedBy,
        });
        exportedBlob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
      }

      let archivedInDb = false;
      if (saveToDb) {
        const formData = new FormData();
        formData.append('file', exportedBlob, cleanFilename);
        formData.append('report_title', cleanTitle);
        formData.append('scope', activeRangeOpt.chartSubtitle || activeRangeOpt.label);
        formData.append('report_format', format);
        formData.append('time_range', activeRange);
        formData.append('target_path', cleanFilename);
        formData.append(
          'metrics_snapshot',
          JSON.stringify({
            metrics: (activeData.metrics || []).slice(0, 5),
            time_range: activeRange,
          }),
        );
        await apiRequest('/api/reports', {
          method: 'POST',
          auth: true,
          body: formData,
        });
        archivedInDb = true;
      }

      const savedName = await saveBlobToDisk(exportedBlob, cleanFilename, pickedHandle);
      onExportComplete?.({
        format,
        savedName,
        archivedInDb,
        reportTitle: cleanTitle,
        previewBlob: format === 'HTML' ? exportedBlob : null,
      });
      onClose();
    } catch (err) {
      setError(err.message || 'Could not export report.');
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
      <div className="figma-modal-card" style={{ maxWidth: '550px' }}>
        <div className="figma-modal-header" style={{ padding: '12px 18px' }}>
          <h3 id="exportReportTitle" className="figma-modal-title">
            Export Workable Dashboard Report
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

        <form className="figma-modal-form" style={{ padding: '14px 18px 16px', gap: '10px' }} onSubmit={handleSubmit}>
          {/* Compact CyberScope Template Header Preview */}
          <div
            style={{
              background: '#162a4b',
              color: '#ffffff',
              borderRadius: '8px',
              padding: '10px 12px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '10px',
              flexWrap: 'wrap',
              borderBottom: '3px solid #1f6feb',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '9px' }}>
              <div
                style={{
                  width: '28px',
                  height: '28px',
                  borderRadius: '6px',
                  background: '#1e3a6d',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Shield size={16} fill="#1f6feb" stroke="#93c5fd" />
              </div>
              <div>
                <div style={{ fontWeight: 700, fontSize: '13px' }}>
                  CyberScope Header + Logo + Date/Time
                </div>
                <div style={{ fontSize: '11px', color: '#bfdbfe' }}>
                  Synced with live Dashboard graphs ({generatedAtLabel})
                </div>
              </div>
            </div>
            <span
              style={{
                fontSize: '11px',
                background: 'rgba(255,255,255,0.14)',
                padding: '3px 8px',
                borderRadius: '999px',
                color: '#dbeafe',
              }}
            >
              {activeRangeOpt.label}
            </span>
          </div>

          {error && (
            <div className="auth-alert auth-alert-error" role="alert" style={{ marginBottom: 0 }}>
              {error}
            </div>
          )}

          <div className="figma-form-field">
            <label className="figma-form-label" htmlFor="exportTitleInput">
              Report Title
            </label>
            <input
              id="exportTitleInput"
              type="text"
              className="figma-form-input"
              style={{ height: '38px' }}
              value={reportTitle}
              onChange={(e) => setReportTitle(e.target.value)}
              maxLength={180}
              required
            />
          </div>

          <div className="figma-form-field">
            <span className="figma-form-label">Select Report Format</span>

            {/* Recommended Full Workable Dashboard Option */}
            <button
              type="button"
              onClick={() => handleFormatChange('HTML')}
              style={{
                width: '100%',
                textAlign: 'left',
                padding: '10px 12px',
                borderRadius: '8px',
                border: format === 'HTML' ? '1.5px solid #1e6dde' : '1px solid #d5ddec',
                backgroundColor: format === 'HTML' ? '#f0f6ff' : '#ffffff',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                gap: '3px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 700, fontSize: '13.5px', color: '#14213d' }}>
                  <Activity size={16} color={format === 'HTML' ? '#1656d6' : '#475569'} />
                  Interactive Dashboard Report (.html)
                </span>
                <span style={{ fontSize: '10.5px', fontWeight: 700, padding: '2px 8px', borderRadius: '999px', background: '#dbeafe', color: '#1d4ed8' }}>
                  Workable Graphs (Opens in Browser)
                </span>
              </div>
              <span style={{ fontSize: '11.5px', color: '#475569' }}>
                Full workable CyberScope dashboard: live hover charts, range tabs, search, sidebar views &amp; synced DB batches.
              </span>
            </button>

            {/* Secondary Raw Data Formats */}
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
              {SECONDARY_FORMATS.map((opt) => {
                const Icon = opt.icon;
                const active = format === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleFormatChange(opt.id)}
                    style={{
                      flex: '1 1 200px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      border: active ? '1.5px solid #1e6dde' : '1px solid #d5ddec',
                      backgroundColor: active ? '#f0f6ff' : '#ffffff',
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      color: '#334155',
                    }}
                  >
                    <Icon size={14} color={active ? '#1656d6' : '#64748b'} />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="figma-form-field">
            <label className="figma-form-label" htmlFor="exportTargetPath">
              Save File Name / Browse Path
            </label>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <input
                id="exportTargetPath"
                type="text"
                className="figma-form-input"
                style={{ flex: '1 1 220px', height: '38px' }}
                value={targetPath}
                onChange={(e) => {
                  setTargetPath(e.target.value);
                  setPickedHandle(null);
                }}
                placeholder="cyberscope-dashboard-report.html"
                required
              />
              <button
                type="button"
                className="btn-outline-soft"
                style={{ height: '38px', flexShrink: 0 }}
                onClick={handleBrowsePath}
              >
                <FolderOpen size={15} aria-hidden="true" />
                <span>{supportsSaveFilePicker() ? 'Browse Path...' : 'Pick File Name'}</span>
              </button>
            </div>
            {pickedHandle && (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '5px',
                  fontSize: '12px',
                  color: '#0f9d76',
                  fontWeight: 600,
                }}
              >
                <CheckCircle2 size={13} aria-hidden="true" />
                Save location selected: {pickedHandle.name}
              </span>
            )}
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
            <span>Also save report copy in CyberScope Reports History</span>
          </label>

          <div className="figma-modal-actions" style={{ marginTop: '2px' }}>
            <button type="button" className="btn-outline-soft" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" className="btn-navy-primary" disabled={submitting}>
              <Download size={16} aria-hidden="true" />
              <span>{submitting ? 'Generating...' : 'Export & Save Report'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default ExportReportModal;
