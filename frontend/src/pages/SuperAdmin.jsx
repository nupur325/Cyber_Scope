import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  Copy,
  Mail,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import {
  apiRequest,
  getStoredUser,
  getUtf8ByteLength,
  isValidEmail,
} from '../utils/api';
import { AccountStatusPill } from '../components/AccountStatusPills';
import '../styles/pages.css';

function SuperAdmin() {
  const currentUser = getStoredUser();

  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    super_admins: 1,
    companies: 0,
    admins: 0,
    employees: 0,
    total_employees: 0,
    total_users: 0,
    active_companies: 0,
    disabled_companies: 0,
    pending_confirmations: 0,
  });
  const [companies, setCompanies] = useState([]);
  const [requireConfirm, setRequireConfirm] = useState(true);
  const [smtpInfo, setSmtpInfo] = useState({ configured: false, host: 'smtp.gmail.com', port: '587' });

  const [adminForm, setAdminForm] = useState({
    company_name: '',
    full_name: '',
    email: '',
    password: '',
  });
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [savingRule, setSavingRule] = useState(false);
  const [busyActionId, setBusyActionId] = useState(null);

  const [disableTarget, setDisableTarget] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [emailNotice, setEmailNotice] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const applyOverviewData = (data) => {
    if (data?.stats) setStats(data.stats);
    setCompanies(Array.isArray(data?.companies) ? data.companies : []);
    setRequireConfirm(Boolean(data?.require_admin_email_confirmation));
    if (data?.smtp) setSmtpInfo(data.smtp);
  };

  const refreshOverview = useCallback(async () => {
    try {
      const data = await apiRequest('/api/access/super-admin/overview', { auth: true });
      applyOverviewData(data);
    } catch (err) {
      setError(err.message || 'Could not load Super Admin overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;

    async function loadInitialOverview() {
      try {
        const data = await apiRequest('/api/access/super-admin/overview', { auth: true });
        if (!ignore) {
          applyOverviewData(data);
        }
      } catch (err) {
        if (!ignore) {
          setError(err.message || 'Could not load Super Admin overview.');
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    loadInitialOverview();
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    if (!disableTarget && !deleteTarget) {
      return undefined;
    }
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !busyActionId) {
        setDisableTarget(null);
        setDeleteTarget(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [disableTarget, deleteTarget, busyActionId]);

  const handleRegisterAdmin = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const companyName = adminForm.company_name.trim();
    const fullName = adminForm.full_name.trim();
    const email = adminForm.email.trim();
    const password = adminForm.password;

    if (!companyName || !fullName || !email || !password) {
      setError('Company name, Admin personal name, email, and initial password are required.');
      return;
    }

    if (companyName.length > 150) {
      setError('Company name cannot exceed 150 characters.');
      return;
    }

    if (!isValidEmail(email)) {
      setError('Please enter a valid Admin email address.');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (getUtf8ByteLength(password) > 72) {
      setError('Password cannot exceed 72 bytes.');
      return;
    }

    setCreatingAdmin(true);
    try {
      const data = await apiRequest('/api/access/users', {
        method: 'POST',
        auth: true,
        body: {
          company_name: companyName,
          full_name: fullName,
          email,
          password,
          role: 'admin',
        },
      });
      setAdminForm({ company_name: '', full_name: '', email: '', password: '' });
      setSuccess(data?.message || 'Company Admin registered successfully.');
      if (data?.email_status?.preview) {
        setEmailNotice(data.email_status);
        setCopiedLink(false);
      }
      await refreshOverview();
    } catch (err) {
      setError(err.message || 'Failed to register company Admin.');
    } finally {
      setCreatingAdmin(false);
    }
  };

  const handleToggleConfirmRule = async () => {
    if (savingRule) return;
    const nextVal = !requireConfirm;
    setError('');
    setSuccess('');
    setSavingRule(true);
    try {
      const data = await apiRequest('/api/access/settings', {
        method: 'PUT',
        auth: true,
        body: { require_admin_email_confirmation: nextVal },
      });
      setRequireConfirm(Boolean(data?.require_admin_email_confirmation));
      setSuccess(
        nextVal
          ? 'Rule updated: Admins added by Super Admin now require email confirmation before login.'
          : 'Rule updated: New Admins can sign in immediately without email confirmation.',
      );
    } catch (err) {
      setError(err.message || 'Could not update setting.');
    } finally {
      setSavingRule(false);
    }
  };

  const handleEnableCompany = async (company) => {
    setError('');
    setSuccess('');
    setBusyActionId(company.id);
    try {
      const data = await apiRequest(`/api/access/users/${company.id}`, {
        method: 'PATCH',
        auth: true,
        body: { is_active: true },
      });
      setSuccess(data?.message || `${company.company_name} Admin account re-enabled.`);
      await refreshOverview();
    } catch (err) {
      setError(err.message || 'Failed to re-enable company Admin.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleConfirmDisableCompany = async () => {
    if (!disableTarget) return;
    setError('');
    setSuccess('');
    setBusyActionId(disableTarget.id);
    try {
      const data = await apiRequest(`/api/access/users/${disableTarget.id}`, {
        method: 'PATCH',
        auth: true,
        body: { is_active: false },
      });
      setSuccess(
        data?.message ||
          `${disableTarget.company_name} and all employees under it have been disabled.`,
      );
      setDisableTarget(null);
      await refreshOverview();
    } catch (err) {
      setError(err.message || 'Failed to disable company.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!deleteTarget) return;
    setError('');
    setSuccess('');
    setBusyActionId(deleteTarget.id);
    try {
      const data = await apiRequest(`/api/access/users/${deleteTarget.id}`, {
        method: 'DELETE',
        auth: true,
      });
      setSuccess(
        data?.message || `${deleteTarget.company_name} has been permanently deleted.`,
      );
      setDeleteTarget(null);
      await refreshOverview();
    } catch (err) {
      setError(err.message || 'Failed to permanently delete company.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleResendConfirmation = async (company) => {
    setError('');
    setSuccess('');
    setBusyActionId(company.id);
    try {
      const data = await apiRequest(`/api/access/users/${company.id}/resend-confirmation`, {
        method: 'POST',
        auth: true,
      });
      setSuccess(data?.message || 'Setup confirmation link regenerated.');
      if (data?.email_status?.preview) {
        setEmailNotice(data.email_status);
        setCopiedLink(false);
      }
    } catch (err) {
      setError(err.message || 'Could not regenerate setup link.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCopySetupLink = async (link) => {
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
    } catch {
      setCopiedLink(false);
    }
  };

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h1 className="figma-page-title">Org &amp; Admins</h1>
            <span className="role-pill role-pill-super_admin">
              <ShieldCheck size={14} aria-hidden="true" />
              Super Admin
            </span>
          </div>
          <p className="figma-page-subtitle">
            Logged in as <strong>{currentUser?.email}</strong> — manage registered client companies and Admin accounts. Client telemetry data, reports, and individual employee details stay private inside each company workspace.
          </p>
        </div>
      </div>

      {/* KPI Strip — tenant metadata only, no private telemetry counts */}
      <section className="quality-kpi-grid" aria-label="Super Admin platform summary">
        <div className="quality-kpi-card">
          <div className="quality-kpi-icon blue" aria-hidden="true">
            <Building2 size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Registered Companies</span>
            <span className="quality-kpi-value">{stats.companies}</span>
            <span className="quality-kpi-trend">Client Admin workspaces</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon purple" aria-hidden="true">
            <Users size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Total Company Users</span>
            <span className="quality-kpi-value">{stats.total_users}</span>
            <span className="quality-kpi-trend">
              {stats.admins} admin{stats.admins === 1 ? '' : 's'} · {stats.total_employees} employee{stats.total_employees === 1 ? '' : 's'}
            </span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon green" aria-hidden="true">
            <UserCheck size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Active Companies</span>
            <span className="quality-kpi-value">{stats.active_companies}</span>
            <span className="quality-kpi-trend">{stats.disabled_companies} disabled</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon amber" aria-hidden="true">
            <Mail size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Pending Confirmation</span>
            <span className="quality-kpi-value">{stats.pending_confirmations}</span>
            <span className="quality-kpi-trend">Admins awaiting email accept</span>
          </div>
        </div>
      </section>

      {error && (
        <div className="figma-alert-error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: '10px',
            backgroundColor: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            fontSize: '14px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
          role="status"
        >
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>{success}</span>
        </div>
      )}

      {emailNotice?.preview && (
        <section className="email-preview-card" aria-label="Admin confirmation email preview">
          <div className="email-preview-header">
            <div className="figma-card-title-wrap">
              <Mail size={19} color="#166bf1" aria-hidden="true" />
              <div>
                <div style={{ fontWeight: 700, color: '#14213d', fontSize: '15px' }}>
                  {emailNotice.sent ? 'Confirmation Email Sent via SMTP' : 'Admin Confirmation Setup Email'}
                </div>
                <div style={{ fontSize: '12.5px', color: '#50648a' }}>{emailNotice.detail}</div>
              </div>
            </div>
            <button
              type="button"
              className="table-icon-btn"
              onClick={() => setEmailNotice(null)}
              aria-label="Close email preview"
            >
              <X size={16} />
            </button>
          </div>

          <div className="email-preview-box">
            <strong>To:</strong> {emailNotice.preview.to}
            {'\n'}
            <strong>Subject:</strong> {emailNotice.preview.subject}
            {'\n\n'}
            {emailNotice.preview.body_text}
          </div>

          <div className="email-preview-actions">
            <button
              type="button"
              className="btn-outline-soft"
              onClick={() => handleCopySetupLink(emailNotice.preview.setup_link)}
            >
              <Copy size={14} aria-hidden="true" />
              <span>{copiedLink ? 'Link Copied!' : 'Copy Confirmation Link'}</span>
            </button>

            <a
              href={emailNotice.preview.setup_link}
              className="btn-blue-primary"
              style={{ height: '40px', padding: '0 16px' }}
            >
              Open Accept Setup Link
            </a>
          </div>
        </section>
      )}

      {/* 2-Column Workspace: Register Company + Global Rules */}
      <section className="super-admin-grid" aria-label="Super Admin provisioning and controls">
        <div className="figma-card" style={{ padding: '20px' }}>
          <div className="figma-card-title-wrap" style={{ marginBottom: '6px' }}>
            <Building2 size={20} color="#166bf1" aria-hidden="true" />
            <h2 className="figma-card-title">Register Client Company &amp; Admin</h2>
          </div>
          <p className="figma-page-subtitle" style={{ fontSize: '13.5px', marginBottom: '16px' }}>
            Onboard a new company by adding its Company Name and primary Admin account. The Admin manages their own employees and private telemetry data.
          </p>

          <form className="figma-modal-form" style={{ padding: 0 }} onSubmit={handleRegisterAdmin}>
            <div className="figma-form-field">
              <label className="figma-form-label" htmlFor="sa-company-name">
                Company Name
              </label>
              <input
                id="sa-company-name"
                type="text"
                className="figma-form-input"
                placeholder="e.g., Acme FinTech Pvt. Ltd."
                maxLength={150}
                value={adminForm.company_name}
                onChange={(e) => setAdminForm({ ...adminForm, company_name: e.target.value })}
              />
            </div>

            <div className="figma-form-field">
              <label className="figma-form-label" htmlFor="sa-admin-name">
                Admin Full Name (Personal Name)
              </label>
              <input
                id="sa-admin-name"
                type="text"
                className="figma-form-input"
                placeholder="e.g., Priya Sharma"
                value={adminForm.full_name}
                onChange={(e) => setAdminForm({ ...adminForm, full_name: e.target.value })}
              />
            </div>

            <div className="figma-form-field">
              <label className="figma-form-label" htmlFor="sa-admin-email">
                Admin Email Address
              </label>
              <input
                id="sa-admin-email"
                type="email"
                className="figma-form-input"
                placeholder="admin@company.com"
                value={adminForm.email}
                onChange={(e) => setAdminForm({ ...adminForm, email: e.target.value })}
              />
            </div>

            <div className="figma-form-field">
              <label className="figma-form-label" htmlFor="sa-admin-pass">
                Initial Login Password
              </label>
              <input
                id="sa-admin-pass"
                type="password"
                className="figma-form-input"
                placeholder="Minimum 6 characters"
                value={adminForm.password}
                onChange={(e) => setAdminForm({ ...adminForm, password: e.target.value })}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: '4px' }}>
              <button
                type="submit"
                className="btn-navy-primary"
                disabled={creatingAdmin}
              >
                <Plus size={16} aria-hidden="true" />
                <span>{creatingAdmin ? 'Registering Company...' : 'Register Company Admin'}</span>
              </button>
            </div>
          </form>
        </div>

        <div className="figma-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="figma-card-title-wrap">
            <ShieldCheck size={20} color="#166bf1" aria-hidden="true" />
            <h2 className="figma-card-title">Super Admin Governance Rules</h2>
          </div>

          <div className="settings-toggle-row">
            <div>
              <div className="settings-toggle-title">
                Require email confirmation when Super Admin adds Admin
              </div>
              <div className="settings-toggle-desc">
                When ON, newly registered company Admins start as Pending Email until their confirmation link is verified.
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={requireConfirm}
              aria-label="Require email confirmation when Super Admin adds Admin"
              className={`switch-btn ${requireConfirm ? 'on' : ''}`}
              disabled={savingRule}
              onClick={handleToggleConfirmRule}
            >
              <span className="switch-knob" />
            </button>
          </div>

          <div className="settings-toggle-row">
            <div>
              <div className="settings-toggle-title">SMTP Email Delivery</div>
              <div className="settings-toggle-desc">
                {smtpInfo.configured
                  ? `Connected (${smtpInfo.host}:${smtpInfo.port})`
                  : 'SMTP credentials not set in backend/.env — using in-app setup link preview.'}
              </div>
            </div>
            <span className={`cs-pill ${smtpInfo.configured ? 'cs-pill-active' : 'cs-pill-open'}`}>
              {smtpInfo.configured ? 'SMTP Live' : 'Preview Mode'}
            </span>
          </div>

          <div
            style={{
              padding: '12px 14px',
              borderRadius: '8px',
              backgroundColor: '#f8fafc',
              border: '1px solid #e2e8f0',
              fontSize: '13px',
              color: '#475569',
              lineHeight: 1.55,
            }}
          >
            <strong>Tenant Privacy Isolation:</strong> Super Admin only sees registered companies, Admin contact details, and aggregate user counts. Client telemetry uploads, external Drive links, reports, and individual employee accounts are strictly blocked.
            <br />
            <strong>Disable vs. Delete:</strong> Disabling a company Admin also disables all employees under them and revokes active sessions (reversible). Permanent deletion removes the company, Admin, employees, and all company data irreversibly.
          </div>
        </div>
      </section>

      {/* Registered Companies Table */}
      <section className="figma-card" aria-label="Registered client companies table">
        <div className="figma-card-header">
          <div className="figma-card-title-wrap">
            <Building2 size={19} color="#162a4b" aria-hidden="true" />
            <h2 className="figma-card-title">Registered Companies ({companies.length})</h2>
          </div>
        </div>

        <div className="figma-table-wrap">
          <table className="figma-table" style={{ minWidth: '640px' }}>
            <thead>
              <tr>
                <th>Company</th>
                <th>Users</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', color: '#5c719c', padding: '26px' }}>
                    Loading registered companies...
                  </td>
                </tr>
              ) : companies.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', color: '#5c719c', padding: '26px' }}>
                    No client companies registered yet. Use &ldquo;Register Client Company &amp; Admin&rdquo; above to add one.
                  </td>
                </tr>
              ) : (
                companies.map((company) => {
                  const statusParts = [];
                  if (company.active_users > 0) statusParts.push(`${company.active_users} active`);
                  if (company.pending_users > 0) statusParts.push(`${company.pending_users} pending`);
                  if (company.disabled_users > 0) statusParts.push(`${company.disabled_users} disabled`);
                  const breakdownText =
                    company.total_employees > 0
                      ? `${company.total_employees} employee${company.total_employees === 1 ? '' : 's'} · ${statusParts.join(', ')}`
                      : `Admin only · ${statusParts.join(', ') || 'no active users'}`;

                  return (
                    <tr key={company.id}>
                      <td>
                        <div style={{ fontWeight: 700, color: '#14213d' }}>
                          {company.company_name}
                        </div>
                        <div style={{ fontSize: '12.5px', color: '#5c719c', marginTop: '2px' }}>
                          {company.full_name} &middot; {company.email}
                        </div>
                      </td>

                      <td style={{ whiteSpace: 'nowrap' }}>
                        <div style={{ fontWeight: 700, color: '#14213d' }}>
                          {company.total_users} {company.total_users === 1 ? 'user' : 'users'}
                        </div>
                        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                          {breakdownText}
                        </div>
                      </td>

                      <td>
                        <AccountStatusPill
                          isActive={Boolean(company.is_active)}
                          emailConfirmed={Boolean(company.email_confirmed)}
                        />
                      </td>

                      <td>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'flex-end',
                            gap: '8px',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {!company.email_confirmed && company.is_active && (
                            <button
                              type="button"
                              className="btn-outline-soft"
                              style={{
                                height: '32px',
                                padding: '0 10px',
                                fontSize: '12.5px',
                                color: '#1d4ed8',
                                borderColor: '#bfdbfe',
                                backgroundColor: '#eff6ff',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '5px',
                              }}
                              disabled={busyActionId === company.id}
                              onClick={() => handleResendConfirmation(company)}
                            >
                              <Send size={13} aria-hidden="true" />
                              <span>Resend Invite</span>
                            </button>
                          )}

                          {company.is_active ? (
                            <button
                              type="button"
                              className="btn-outline-soft"
                              style={{ height: '32px', padding: '0 12px', fontSize: '12.5px' }}
                              disabled={busyActionId === company.id}
                              onClick={() => setDisableTarget(company)}
                            >
                              Disable
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn-outline-soft"
                              style={{
                                height: '32px',
                                padding: '0 12px',
                                fontSize: '12.5px',
                                color: '#047857',
                                borderColor: '#a7f3d0',
                                backgroundColor: '#ecfdf5',
                              }}
                              disabled={busyActionId === company.id}
                              onClick={() => handleEnableCompany(company)}
                            >
                              Enable
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn-outline-soft"
                            title="Permanently delete company, admin, employees, and data"
                            style={{
                              height: '32px',
                              padding: '0 12px',
                              fontSize: '12.5px',
                              color: '#b91c1c',
                              borderColor: '#fecaca',
                              backgroundColor: '#fef2f2',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                            }}
                            disabled={busyActionId === company.id}
                            onClick={() => setDeleteTarget(company)}
                          >
                            <Trash2 size={13} aria-hidden="true" />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Disable Company Confirmation Modal */}
      {disableTarget && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => {
            if (!busyActionId) setDisableTarget(null);
          }}
        >
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="disable-company-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="confirm-modal-header">
              <span className="confirm-modal-icon" aria-hidden="true">
                <AlertTriangle size={20} />
              </span>
              <h2 id="disable-company-title" className="confirm-modal-title">
                Disable Company Account?
              </h2>
            </div>

            <p className="confirm-modal-desc">
              Disabling <strong>{disableTarget.company_name}</strong> ({disableTarget.full_name}) will immediately revoke all active sessions and disable <strong>all {disableTarget.total_employees} employee account(s)</strong> under this company. You can re-enable the Admin account later.
            </p>

            <div className="confirm-modal-actions">
              <button
                type="button"
                className="confirm-modal-cancel"
                disabled={Boolean(busyActionId)}
                onClick={() => setDisableTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="confirm-modal-confirm"
                disabled={Boolean(busyActionId)}
                onClick={handleConfirmDisableCompany}
              >
                {busyActionId === disableTarget.id ? 'Disabling...' : 'Disable Company'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => {
            if (!busyActionId) setDeleteTarget(null);
          }}
        >
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-company-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="confirm-modal-header">
              <span className="confirm-modal-icon" aria-hidden="true">
                <Trash2 size={20} />
              </span>
              <h2 id="delete-company-title" className="confirm-modal-title">
                Permanently Delete Company?
              </h2>
            </div>

            <p className="confirm-modal-desc">
              This action <strong>cannot be undone</strong>. Deleting <strong>{deleteTarget.company_name}</strong> ({deleteTarget.full_name}) will permanently remove the Admin account, <strong>all {deleteTarget.total_employees} employee account(s)</strong>, and every telemetry upload, external source, session, and report belonging to this company.
            </p>

            <div className="confirm-modal-actions">
              <button
                type="button"
                className="confirm-modal-cancel"
                disabled={Boolean(busyActionId)}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="confirm-modal-confirm"
                disabled={Boolean(busyActionId)}
                onClick={handleConfirmPermanentDelete}
              >
                {busyActionId === deleteTarget.id ? 'Deleting...' : 'Delete Permanently'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default SuperAdmin;
