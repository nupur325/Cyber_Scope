import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  Share2,
  Upload,
} from 'lucide-react';
import { AccountStatusPill } from '../components/AccountStatusPills';
import ExportReportModal from '../components/ExportReportModal';
import ShareWorkModal from '../components/ShareWorkModal';
import TelemetryVolumeChart from '../components/TelemetryVolumeChart';
import { apiRequest, apiRequestBlob } from '../utils/api';
import { saveBlobToDisk } from '../utils/reportGenerator';
import '../styles/pages.css';
import '../styles/dashboard.css';

function formatShortDate(isoStr) {
  if (!isoStr) return 'No activity yet';
  try {
    return new Date(isoStr).toLocaleString('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return isoStr;
  }
}

function EmployeeWorkspace() {
  const { employeeId } = useParams();
  const navigate = useNavigate();

  const [teamEmployees, setTeamEmployees] = useState([]);
  const [employee, setEmployee] = useState(null);
  const [overview, setOverview] = useState(null);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [shareOpen, setShareOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [teamRes, ovRes, repRes] = await Promise.all([
        apiRequest('/api/access/team-summary', { auth: true }),
        apiRequest(`/api/analysis/overview?range=30d&target_user_id=${encodeURIComponent(employeeId)}`, {
          auth: true,
        }),
        apiRequest(`/api/reports?target_user_id=${encodeURIComponent(employeeId)}`, {
          auth: true,
        }),
      ]);
      const emps = Array.isArray(teamRes?.employees) ? teamRes.employees : [];
      setTeamEmployees(emps);
      const found = emps.find((e) => String(e.id) === String(employeeId));
      setEmployee(found || null);
      setOverview(ovRes);
      setReports(Array.isArray(repRes?.reports) ? repRes.reports : []);
    } catch (err) {
      setError(err.message || 'Could not load employee workspace.');
    } finally {
      setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    let ignore = false;
    Promise.all([
      apiRequest('/api/access/team-summary', { auth: true }),
      apiRequest(`/api/analysis/overview?range=30d&target_user_id=${encodeURIComponent(employeeId)}`, {
        auth: true,
      }),
      apiRequest(`/api/reports?target_user_id=${encodeURIComponent(employeeId)}`, {
        auth: true,
      }),
    ])
      .then(([teamRes, ovRes, repRes]) => {
        if (ignore) return;
        const emps = Array.isArray(teamRes?.employees) ? teamRes.employees : [];
        setTeamEmployees(emps);
        setEmployee(emps.find((e) => String(e.id) === String(employeeId)) || null);
        setOverview(ovRes);
        setReports(Array.isArray(repRes?.reports) ? repRes.reports : []);
      })
      .catch((err) => {
        if (!ignore) setError(err.message || 'Could not load employee workspace.');
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [employeeId]);

  const handleDownloadReport = async (rep) => {
    try {
      const res = await apiRequestBlob(`/api/reports/${rep.id}/download`, { auth: true });
      await saveBlobToDisk(res.blob, rep.target_path || `report.${rep.report_format.toLowerCase()}`);
    } catch (err) {
      setError(err.message || 'Could not download report.');
    }
  };

  const handleToggleFinding = async (finding) => {
    try {
      await apiRequest(`/api/analysis/findings/${finding.id}`, {
        method: 'PATCH',
        auth: true,
        body: { status: finding.status === 'Open' ? 'Resolved' : 'Open' },
      });
      await loadWorkspace();
    } catch (err) {
      setError(err.message || 'Could not update issue.');
    }
  };

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <button
            type="button"
            className="figma-card-action-link"
            style={{ alignSelf: 'flex-start', paddingLeft: 0, marginBottom: '4px' }}
            onClick={() => navigate('/users')}
          >
            <ArrowLeft size={15} aria-hidden="true" />
            <span>Back to User Management</span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h1 className="figma-page-title">
              {employee ? `${employee.full_name}'s Workspace` : 'Employee Workspace'}
            </h1>
            {employee && (
              <AccountStatusPill
                isActive={Boolean(employee.is_active)}
                emailConfirmed={Boolean(employee.email_confirmed)}
              />
            )}
          </div>
          {employee && (
            <p className="figma-page-subtitle">
              {employee.email} &middot; Last activity: {formatShortDate(employee.last_activity_at)}
            </p>
          )}
        </div>

        {employee && (
          <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn-outline-soft"
              onClick={() => setShareOpen(true)}
            >
              <Share2 size={15} aria-hidden="true" />
              <span>Share Work With...</span>
            </button>
            <button
              type="button"
              className="btn-navy-primary"
              onClick={() => setExportOpen(true)}
            >
              <Download size={15} aria-hidden="true" />
              <span>Export PDF / Excel</span>
            </button>
          </div>
        )}
      </div>

      {error && (
        <div className="figma-alert-error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '8px',
            backgroundColor: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            fontSize: '13.5px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
          role="status"
        >
          <CheckCircle2 size={16} aria-hidden="true" />
          <span>{success}</span>
        </div>
      )}

      {employee && (
        <section
          className="figma-card"
          style={{
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '13px', color: '#334155' }}>
            <Share2 size={15} color="#166bf1" aria-hidden="true" />
            <strong>Shared with:</strong>
            {(!employee.shared_with || employee.shared_with.length === 0) ? (
              <span style={{ color: '#64748b' }}>Private to {employee.full_name} &amp; Admin only</span>
            ) : (
              employee.shared_with.map((v) => (
                <span key={v.user_id} className="perm-tag">
                  {v.full_name}
                </span>
              ))
            )}
          </div>
          <button
            type="button"
            className="figma-card-action-link"
            onClick={() => setShareOpen(true)}
          >
            Edit Sharing
          </button>
        </section>
      )}

      <section className="quality-kpi-grid" aria-label="Employee work metrics">
        <div className="quality-kpi-card">
          <div className="quality-kpi-icon blue" aria-hidden="true">
            <Upload size={22} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Files Uploaded</span>
            <span className="quality-kpi-value">{loading ? '—' : employee?.uploads_count ?? 0}</span>
            <span className="quality-kpi-trend">
              {Number(employee?.records_count || 0).toLocaleString()} total rows
            </span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon green" aria-hidden="true">
            <Activity size={22} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Health Score</span>
            <span className="quality-kpi-value">
              {loading || overview?.health_score == null ? '—' : overview.health_score}
            </span>
            <span className="quality-kpi-trend">{overview?.health_label || 'No uploads yet'}</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div
            className={`quality-kpi-icon ${(overview?.stats?.critical_issues || 0) > 0 ? 'red' : 'amber'}`}
            aria-hidden="true"
          >
            <AlertTriangle size={22} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Open / Resolved Issues</span>
            <span className="quality-kpi-value">
              {loading ? '—' : `${employee?.open_issues ?? 0} / ${employee?.resolved_issues ?? 0}`}
            </span>
            <span className="quality-kpi-trend">Resolved by {employee?.full_name || 'employee'}</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon purple" aria-hidden="true">
            <FileText size={22} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Reports Generated</span>
            <span className="quality-kpi-value">{loading ? '—' : reports.length}</span>
            <span className="quality-kpi-trend">PDF &amp; Excel archives</span>
          </div>
        </div>
      </section>

      <section className="figma-card" style={{ padding: '18px 20px' }}>
        <h2 className="figma-card-title" style={{ marginBottom: '10px' }}>
          Log Activity (Uploaded by {employee?.full_name || 'Employee'})
        </h2>
        <TelemetryVolumeChart data={overview?.volume_series || []} showLegend />
      </section>

      <section className="figma-card">
        <div className="figma-card-header">
          <h2 className="figma-card-title">
            Uploaded Files ({overview?.recent_uploads?.length || 0})
          </h2>
        </div>
        <div className="figma-table-wrap">
          <table className="figma-table">
            <thead>
              <tr>
                <th>File Name</th>
                <th>Source</th>
                <th>Uploaded At</th>
                <th className="num-col">Rows</th>
                <th className="num-col">Skipped</th>
              </tr>
            </thead>
            <tbody>
              {!overview?.recent_uploads?.length ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '20px', color: '#64748b' }}>
                    No files uploaded by this employee yet.
                  </td>
                </tr>
              ) : (
                overview.recent_uploads.map((u) => (
                  <tr key={u.id}>
                    <td style={{ fontWeight: 600 }}>{u.file_name}</td>
                    <td>{u.source_type}</td>
                    <td>{formatShortDate(u.created_at)}</td>
                    <td className="num-col">{Number(u.total_records || 0).toLocaleString()}</td>
                    <td className="num-col">{Number(u.records_rejected || 0).toLocaleString()}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="figma-card">
        <div className="figma-card-header">
          <h2 className="figma-card-title">
            Issues &amp; Findings ({overview?.findings?.length || 0})
          </h2>
        </div>
        <div className="figma-table-wrap">
          <table className="figma-table">
            <thead>
              <tr>
                <th>Issue</th>
                <th>What Happened</th>
                <th>Severity</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {!overview?.findings?.length ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', padding: '20px', color: '#64748b' }}>
                    No issues recorded for this employee&apos;s uploads.
                  </td>
                </tr>
              ) : (
                overview.findings.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{item.title}</div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>{item.source_name}</div>
                    </td>
                    <td style={{ maxWidth: '340px', fontSize: '13px' }}>
                      <div>{item.reason}</div>
                      {item.resolved_by_name && (
                        <div style={{ fontSize: '11.5px', color: '#047857', marginTop: '2px' }}>
                          Resolved by {item.resolved_by_name}
                        </div>
                      )}
                    </td>
                    <td>{item.severity}</td>
                    <td>{item.status}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn-outline-soft"
                        style={{ height: '30px', padding: '0 10px', fontSize: '12px' }}
                        onClick={() => handleToggleFinding(item)}
                      >
                        {item.status === 'Open' ? 'Mark Resolved' : 'Reopen'}
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="figma-card">
        <div className="figma-card-header">
          <h2 className="figma-card-title">Reports ({reports.length})</h2>
        </div>
        <div className="figma-table-wrap">
          <table className="figma-table">
            <thead>
              <tr>
                <th>Report Title</th>
                <th>Format</th>
                <th>Generated At</th>
                <th style={{ textAlign: 'right' }}>Download</th>
              </tr>
            </thead>
            <tbody>
              {reports.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', padding: '20px', color: '#64748b' }}>
                    No reports saved for this employee yet.
                  </td>
                </tr>
              ) : (
                reports.map((rep) => (
                  <tr key={rep.id}>
                    <td style={{ fontWeight: 600 }}>{rep.report_title}</td>
                    <td>{rep.report_format}</td>
                    <td>{formatShortDate(rep.generated_at)}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn-outline-soft"
                        style={{ height: '30px', padding: '0 10px', fontSize: '12px' }}
                        onClick={() => handleDownloadReport(rep)}
                      >
                        <Download size={13} aria-hidden="true" />
                        <span>Download</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {shareOpen && employee && (
        <ShareWorkModal
          sourceEmployee={employee}
          allEmployees={teamEmployees}
          onClose={() => setShareOpen(false)}
          onSaved={(_viewers, msg) => {
            setSuccess(msg);
            loadWorkspace();
          }}
        />
      )}

      {exportOpen && employee && (
        <ExportReportModal
          onClose={() => setExportOpen(false)}
          timeRange="30d"
          targetUserId={employee.id}
          uploads={overview?.recent_uploads || []}
          onExportComplete={(info) => {
            setSuccess(
              `Downloaded ${info.savedName}${info.archivedInDb ? ' and saved in Reports History.' : '.'}`,
            );
            loadWorkspace();
          }}
        />
      )}
    </div>
  );
}

export default EmployeeWorkspace;
