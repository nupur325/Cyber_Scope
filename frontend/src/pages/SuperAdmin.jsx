import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Database,
  Mail,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  apiRequest,
  getStoredUser,
  getUtf8ByteLength,
  isValidEmail,
} from '../utils/api';
import '../styles/pages.css';

function SuperAdmin() {
  const currentUser = getStoredUser();

  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({
    super_admins: 1,
    admins: 0,
    employees: 0,
    pending_confirmations: 0,
    total_uploads: 0,
    total_external_sources: 0,
  });
  const [adminsTree, setAdminsTree] = useState([]);
  const [directEmployees, setDirectEmployees] = useState([]);
  const [requireConfirm, setRequireConfirm] = useState(true);
  const [smtpInfo, setSmtpInfo] = useState({ configured: false, host: 'smtp.gmail.com', port: '587' });

  const [adminForm, setAdminForm] = useState({
    full_name: '',
    email: '',
    password: '',
  });
  const [creatingAdmin, setCreatingAdmin] = useState(false);
  const [savingRule, setSavingRule] = useState(false);

  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [emailNotice, setEmailNotice] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const refreshOverview = useCallback(async () => {
    try {
      const data = await apiRequest('/api/access/super-admin/overview', { auth: true });
      if (data?.stats) setStats(data.stats);
      setAdminsTree(Array.isArray(data?.admins_tree) ? data.admins_tree : []);
      setDirectEmployees(Array.isArray(data?.direct_employees) ? data.direct_employees : []);
      setRequireConfirm(Boolean(data?.require_admin_email_confirmation));
      if (data?.smtp) setSmtpInfo(data.smtp);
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
          if (data?.stats) setStats(data.stats);
          setAdminsTree(Array.isArray(data?.admins_tree) ? data.admins_tree : []);
          setDirectEmployees(Array.isArray(data?.direct_employees) ? data.direct_employees : []);
          setRequireConfirm(Boolean(data?.require_admin_email_confirmation));
          if (data?.smtp) setSmtpInfo(data.smtp);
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

  const handleRegisterAdmin = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const fullName = adminForm.full_name.trim();
    const email = adminForm.email.trim();
    const password = adminForm.password;

    if (!fullName || !email || !password) {
      setError('Full name, Admin email, and initial password are required.');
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
          full_name: fullName,
          email,
          password,
          role: 'admin',
        },
      });
      setAdminForm({ full_name: '', email: '', password: '' });
      setSuccess(data?.message || 'Admin registered successfully.');
      if (data?.email_status?.preview) {
        setEmailNotice(data.email_status);
        setCopiedLink(false);
      }
      await refreshOverview();
    } catch (err) {
      setError(err.message || 'Failed to register Admin.');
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

  const handleToggleAccountStatus = async (userObj) => {
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/api/access/users/${userObj.id}`, {
        method: 'PATCH',
        auth: true,
        body: { is_active: !userObj.is_active },
      });
      setSuccess(`${userObj.full_name} is now ${userObj.is_active ? 'disabled' : 'active'}.`);
      await refreshOverview();
    } catch (err) {
      setError(err.message || 'Failed to update account status.');
    }
  };

  const handleResendConfirmation = async (userObj) => {
    setError('');
    setSuccess('');
    try {
      const data = await apiRequest(`/api/access/users/${userObj.id}/resend-confirmation`, {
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
    }
  };

  const handleDeleteAccount = async (userObj) => {
    setError('');
    setSuccess('');
    try {
      const data = await apiRequest(`/api/access/users/${userObj.id}`, {
        method: 'DELETE',
        auth: true,
      });
      setSuccess(data?.message || 'Account removed.');
      await refreshOverview();
    } catch (err) {
      setError(err.message || 'Could not remove account.');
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
            <h1 className="figma-page-title">Super Admin Console</h1>
            <span className="role-pill role-pill-super_admin">
              <ShieldCheck size={14} aria-hidden="true" />
              Super Admin
            </span>
          </div>
          <p className="figma-page-subtitle">
            Logged in as <strong>{currentUser?.email}</strong> — register Admin (end-user) accounts, control email confirmation rules, and inspect the full organization hierarchy.
          </p>
        </div>
      </div>

      {/* KPI Strip */}
      <section className="quality-kpi-grid" aria-label="Super Admin platform summary">
        <div className="quality-kpi-card">
          <div className="quality-kpi-icon blue" aria-hidden="true">
            <UserCheck size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Registered Admins</span>
            <span className="quality-kpi-value">{stats.admins}</span>
            <span className="quality-kpi-trend">End-user workspace owners</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon purple" aria-hidden="true">
            <Users size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Total Employees</span>
            <span className="quality-kpi-value">{stats.employees}</span>
            <span className="quality-kpi-trend">Under Admin authorizations</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon amber" aria-hidden="true">
            <Mail size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Pending Confirmation</span>
            <span className="quality-kpi-value">{stats.pending_confirmations}</span>
            <span className="quality-kpi-trend">Awaiting email verification</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon green" aria-hidden="true">
            <Database size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Platform Telemetry</span>
            <span className="quality-kpi-value">{stats.total_uploads}</span>
            <span className="quality-kpi-trend">{stats.total_external_sources} connected drives</span>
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
              Verify Email Link
            </a>
          </div>
        </section>
      )}

      {/* 2-Column Workspace: Add Admin + Global Settings */}
      <section className="super-admin-grid" aria-label="Super Admin provisioning and controls">
        <div className="figma-card" style={{ padding: '20px' }}>
          <div className="figma-card-title-wrap" style={{ marginBottom: '6px' }}>
            <UserPlus size={20} color="#166bf1" aria-hidden="true" />
            <h2 className="figma-card-title">Add New Admin (End-User)</h2>
          </div>
          <p className="figma-page-subtitle" style={{ fontSize: '13.5px', marginBottom: '16px' }}>
            Create an Admin workspace account. Admins can register employees and assign telemetry log permissions.
          </p>

          <form className="figma-modal-form" style={{ padding: 0 }} onSubmit={handleRegisterAdmin}>
            <div className="figma-form-field">
              <label className="figma-form-label" htmlFor="sa-admin-name">
                Admin Full Name
              </label>
              <input
                id="sa-admin-name"
                type="text"
                className="figma-form-input"
                placeholder="e.g., Security Team Admin"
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
                placeholder="admin@organization.com"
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
                <span>{creatingAdmin ? 'Registering Admin...' : 'Register Admin'}</span>
              </button>
            </div>
          </form>
        </div>

        <div className="figma-card" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div className="figma-card-title-wrap">
            <ShieldCheck size={20} color="#166bf1" aria-hidden="true" />
            <h2 className="figma-card-title">Super Admin Security Rules</h2>
          </div>

          <div className="settings-toggle-row">
            <div>
              <div className="settings-toggle-title">
                Require email confirmation when Super Admin adds Admin
              </div>
              <div className="settings-toggle-desc">
                When ON, newly registered Admins start as Pending Email until their confirmation link is verified.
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
              lineHeight: 1.5,
            }}
          >
            <strong>Hierarchy Flow:</strong> Super Admin creates Admins → Admins register Employees &amp; grant <em>Checking Logs</em>, <em>Changing Logs</em>, or <em>Admin Control</em> → Employees sign in on `/login`.
          </div>
        </div>
      </section>

      {/* Organization Hierarchy Table */}
      <section className="figma-card" aria-label="Organization hierarchy table">
        <div className="figma-card-header">
          <div className="figma-card-title-wrap">
            <Users size={19} color="#162a4b" aria-hidden="true" />
            <h2 className="figma-card-title">Admins &amp; Employee Hierarchy ({adminsTree.length} Admins)</h2>
          </div>
        </div>

        <div className="figma-table-wrap">
          <table className="figma-table">
            <thead>
              <tr>
                <th>Admin (End-User)</th>
                <th>Assigned Employees &amp; Permissions</th>
                <th>Email Status</th>
                <th>Account Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', color: '#5c719c', padding: '26px' }}>
                    Loading organization hierarchy...
                  </td>
                </tr>
              ) : adminsTree.length === 0 ? (
                <tr>
                  <td colSpan={5} style={{ textAlign: 'center', color: '#5c719c', padding: '26px' }}>
                    No Admin accounts registered yet. Use &ldquo;Add New Admin&rdquo; above to create one.
                  </td>
                </tr>
              ) : (
                adminsTree.map((admin) => (
                  <tr key={admin.id}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{admin.full_name}</div>
                      <div style={{ fontSize: '12.5px', color: '#5c719c' }}>{admin.email}</div>
                    </td>
                    <td>
                      {admin.employees.length === 0 ? (
                        <span style={{ fontSize: '12.5px', color: '#64748b' }}>No employees registered yet</span>
                      ) : (
                        <div className="hierarchy-nested-list">
                          {admin.employees.map((emp) => (
                            <div key={emp.id} className="hierarchy-emp-chip">
                              <span style={{ fontWeight: 600 }}>{emp.full_name}</span>
                              <span style={{ color: '#64748b' }}>({emp.email})</span>
                              <div className="perm-tags-wrap">
                                {emp.permissions?.view_logs && <span className="perm-tag">Checking Logs</span>}
                                {emp.permissions?.edit_logs && <span className="perm-tag">Changing Logs</span>}
                                {emp.permissions?.admin_control && <span className="perm-tag">Admin Control</span>}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={`cs-pill ${admin.email_confirmed ? 'cs-pill-completed' : 'cs-pill-medium'}`}>
                        <span className="cs-pill-dot" />
                        {admin.email_confirmed ? 'Confirmed' : 'Pending Email'}
                      </span>
                    </td>
                    <td>
                      <span className={`cs-pill ${admin.is_active ? 'cs-pill-active' : 'cs-pill-inactive'}`}>
                        <span className="cs-pill-dot" />
                        {admin.is_active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="table-icon-btn"
                          title="Generate / Resend Confirmation Setup Link"
                          aria-label={`Resend setup email for ${admin.full_name}`}
                          onClick={() => handleResendConfirmation(admin)}
                        >
                          <Send size={15} />
                        </button>
                        <button
                          type="button"
                          className="btn-outline-soft"
                          style={{ height: '30px', padding: '0 10px', fontSize: '12px' }}
                          onClick={() => handleToggleAccountStatus(admin)}
                        >
                          {admin.is_active ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          className="table-icon-btn"
                          title="Remove Admin"
                          aria-label={`Remove ${admin.full_name}`}
                          onClick={() => handleDeleteAccount(admin)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {directEmployees.length > 0 && (
        <section className="figma-card" aria-label="Direct Super Admin Employees">
          <div className="figma-card-header">
            <h2 className="figma-card-title">Direct / Unassigned Employees ({directEmployees.length})</h2>
          </div>
          <div className="figma-table-wrap">
            <table className="figma-table">
              <thead>
                <tr>
                  <th>Employee</th>
                  <th>Email</th>
                  <th>Authorizations</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {directEmployees.map((emp) => (
                  <tr key={emp.id}>
                    <td style={{ fontWeight: 600 }}>{emp.full_name}</td>
                    <td>{emp.email}</td>
                    <td>
                      <div className="perm-tags-wrap">
                        {emp.permissions?.view_logs && <span className="perm-tag">Checking Logs</span>}
                        {emp.permissions?.edit_logs && <span className="perm-tag">Changing Logs</span>}
                        {emp.permissions?.admin_control && <span className="perm-tag">Admin Control</span>}
                      </div>
                    </td>
                    <td>
                      <span className={`cs-pill ${emp.is_active ? 'cs-pill-active' : 'cs-pill-inactive'}`}>
                        <span className="cs-pill-dot" />
                        {emp.is_active ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="table-icon-btn"
                        aria-label={`Remove ${emp.full_name}`}
                        onClick={() => handleDeleteAccount(emp)}
                      >
                        <Trash2 size={15} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

export default SuperAdmin;
