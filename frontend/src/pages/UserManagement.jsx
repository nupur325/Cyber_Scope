import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  Mail,
  Plus,
  Send,
  Share2,
  Shield,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { AccountStatusPill, SetupStatusPills } from '../components/AccountStatusPills';
import ShareWorkModal from '../components/ShareWorkModal';
import {
  apiRequest,
  formatRoleLabel,
  getStoredUser,
  getUserRole,
  getUtf8ByteLength,
  isValidEmail,
} from '../utils/api';
import '../styles/pages.css';

const DEFAULT_PERMS = {
  view_logs: true,
  edit_logs: false,
  admin_control: false,
};

function UserManagement() {
  const navigate = useNavigate();
  const currentUser = getStoredUser();
  const actorRole = getUserRole(currentUser);
  const isSuperAdmin = actorRole === 'super_admin';
  const isCompanyAdmin = actorRole === 'admin';

  const [members, setMembers] = useState([]);
  const [teamSummaryMap, setTeamSummaryMap] = useState({});
  const [teamEmployees, setTeamEmployees] = useState([]);
  const [shareTarget, setShareTarget] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [emailNotice, setEmailNotice] = useState(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState('');
  const [newUserForm, setNewUserForm] = useState({
    full_name: '',
    email: '',
    password: '',
    role: 'employee',
    permissions: { ...DEFAULT_PERMS },
  });

  const [editingMember, setEditingMember] = useState(null);
  const [editPerms, setEditPerms] = useState({ ...DEFAULT_PERMS });
  const [savingEdit, setSavingEdit] = useState(false);

  const fetchMembers = useCallback(async () => {
    setLoading(true);
    try {
      const [data, teamRes] = await Promise.all([
        apiRequest('/api/access/users', { auth: true }),
        isCompanyAdmin
          ? apiRequest('/api/access/team-summary', { auth: true }).catch(() => null)
          : Promise.resolve(null),
      ]);
      setMembers(Array.isArray(data?.users) ? data.users : []);
      if (teamRes && Array.isArray(teamRes.employees)) {
        setTeamEmployees(teamRes.employees);
        const map = {};
        teamRes.employees.forEach((emp) => {
          map[emp.id] = emp;
        });
        setTeamSummaryMap(map);
      }
    } catch (err) {
      setError(err.message || 'Could not load workspace accounts.');
    } finally {
      setLoading(false);
    }
  }, [isCompanyAdmin]);

  useEffect(() => {
    let ignore = false;

    async function loadInitialMembers() {
      try {
        const [data, teamRes] = await Promise.all([
          apiRequest('/api/access/users', { auth: true }),
          isCompanyAdmin
            ? apiRequest('/api/access/team-summary', { auth: true }).catch(() => null)
            : Promise.resolve(null),
        ]);
        if (!ignore) {
          setMembers(Array.isArray(data?.users) ? data.users : []);
          if (teamRes && Array.isArray(teamRes.employees)) {
            setTeamEmployees(teamRes.employees);
            const map = {};
            teamRes.employees.forEach((emp) => {
              map[emp.id] = emp;
            });
            setTeamSummaryMap(map);
          }
        }
      } catch (err) {
        if (!ignore) {
          setError(err.message || 'Could not load workspace accounts.');
        }
      } finally {
        if (!ignore) {
          setLoading(false);
        }
      }
    }

    loadInitialMembers();
    return () => {
      ignore = true;
    };
  }, [isCompanyAdmin]);

  const handleOpenCreateModal = () => {
    setFormError('');
    setNewUserForm({
      full_name: '',
      email: '',
      password: '',
      role: 'employee',
      permissions: { ...DEFAULT_PERMS },
    });
    setCreateOpen(true);
  };

  const handleCreateUser = async (e) => {
    e.preventDefault();
    setFormError('');
    setError('');
    setSuccess('');

    const trimmedName = newUserForm.full_name.trim();
    const trimmedEmail = newUserForm.email.trim();
    const password = newUserForm.password;

    if (!trimmedName || !trimmedEmail || !password) {
      setFormError('Full name, email, and initial password are required.');
      return;
    }

    if (!isValidEmail(trimmedEmail)) {
      setFormError('Please enter a valid email address.');
      return;
    }

    if (password.length < 6) {
      setFormError('Initial password must be at least 6 characters.');
      return;
    }

    if (getUtf8ByteLength(password) > 72) {
      setFormError('Password cannot exceed 72 bytes.');
      return;
    }

    setCreating(true);
    try {
      const data = await apiRequest('/api/access/users', {
        method: 'POST',
        auth: true,
        body: {
          full_name: trimmedName,
          email: trimmedEmail,
          password,
          role: isSuperAdmin ? newUserForm.role : 'employee',
          permissions: newUserForm.permissions,
        },
      });

      setCreateOpen(false);
      setSuccess(data?.message || 'Account registered successfully.');
      if (data?.email_status?.preview) {
        setEmailNotice({
          ...data.email_status,
          assignedRole: data?.user?.role || newUserForm.role,
          emailConfirmationRequired: Boolean(data?.email_confirmation_required),
        });
        setCopiedLink(false);
      }
      await fetchMembers();
    } catch (err) {
      setFormError(err.message || 'Could not register user.');
    } finally {
      setCreating(false);
    }
  };

  const handleOpenEditModal = (member) => {
    setEditingMember(member);
    setEditPerms({
      view_logs: Boolean(member.permissions?.view_logs),
      edit_logs: Boolean(member.permissions?.edit_logs),
      admin_control: Boolean(member.permissions?.admin_control),
    });
  };

  const handleSavePermissions = async (e) => {
    e.preventDefault();
    if (!editingMember) return;
    setSavingEdit(true);
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/api/access/users/${editingMember.id}`, {
        method: 'PATCH',
        auth: true,
        body: { permissions: editPerms },
      });
      setSuccess(`Updated authorizations for ${editingMember.full_name}.`);
      setEditingMember(null);
      await fetchMembers();
    } catch (err) {
      setError(err.message || 'Failed to update authorizations.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleActive = async (member) => {
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/api/access/users/${member.id}`, {
        method: 'PATCH',
        auth: true,
        body: { is_active: !member.is_active },
      });
      setSuccess(
        `${member.full_name} has been ${member.is_active ? 'disabled' : 'activated'}.`,
      );
      await fetchMembers();
    } catch (err) {
      setError(err.message || 'Could not update account status.');
    }
  };

  const handleResendRequest = async (member, requireReconfirm = false) => {
    setError('');
    setSuccess('');
    try {
      const data = await apiRequest(`/api/access/users/${member.id}/resend-confirmation`, {
        method: 'POST',
        auth: true,
        body: { require_reconfirm: requireReconfirm },
      });
      setSuccess(data?.message || `Setup request sent to ${member.email}.`);
      if (data?.email_status?.preview) {
        setEmailNotice({
          ...data.email_status,
          assignedRole: member.role,
          emailConfirmationRequired: !data?.user?.email_confirmed,
        });
        setCopiedLink(false);
      }
      await fetchMembers();
    } catch (err) {
      setError(err.message || 'Could not send setup invitation.');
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

  const activeCount = members.filter((m) => m.is_active && m.email_confirmed).length;
  const pendingCount = members.filter((m) => !m.email_confirmed).length;
  const employeeCount = members.filter((m) => m.role === 'employee').length;

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <h1 className="figma-page-title">User Management</h1>
          <p className="figma-page-subtitle">
            {isSuperAdmin
              ? 'Super Admin console: register Admin (end-user) accounts or Employees and control global rules.'
              : 'Admin console: register Employees, send setup credentials, and assign authorizations.'}
          </p>
        </div>

        <button type="button" className="btn-navy-primary" onClick={handleOpenCreateModal}>
          <Plus size={17} aria-hidden="true" />
          <span>{isSuperAdmin ? 'Add Admin / Employee' : 'Add Employee'}</span>
        </button>
      </div>

      <section className="quality-kpi-grid" aria-label="Access summary">
        <div className="quality-kpi-card">
          <div className="quality-kpi-icon purple" aria-hidden="true">
            <Shield size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Your Role</span>
            <span className="quality-kpi-date">{formatRoleLabel(actorRole)}</span>
            <span className="quality-kpi-trend">{currentUser?.email || ''}</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon blue" aria-hidden="true">
            <Users size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Managed Accounts</span>
            <span className="quality-kpi-value">{members.length}</span>
            <span className="quality-kpi-trend">{employeeCount} employee(s)</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon green" aria-hidden="true">
            <UserCheck size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Active Accounts</span>
            <span className="quality-kpi-value">{activeCount}</span>
            <span className="quality-kpi-trend">
              {pendingCount > 0 ? `${pendingCount} pending setup` : 'Confirmed & JWT verified'}
            </span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon amber" aria-hidden="true">
            <Mail size={24} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Email Setup</span>
            <span className="quality-kpi-date">Auto Triggered</span>
            <span className="quality-kpi-trend">SMTP + in-app setup preview</span>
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
        <section className="email-preview-card" aria-label="Email setup message preview">
          <div className="email-preview-header">
            <div className="figma-card-title-wrap">
              <Mail size={19} color="#166bf1" aria-hidden="true" />
              <div>
                <div style={{ fontWeight: 700, color: '#14213d', fontSize: '15px' }}>
                  {emailNotice.sent ? 'Setup Email Delivered via SMTP' : 'Email Setup Message Generated'}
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

      <section className="figma-card" aria-label="Workspace accounts table">
        <div className="figma-card-header">
          <div className="figma-card-title-wrap">
            <Shield size={19} color="#162a4b" aria-hidden="true" />
            <h2 className="figma-card-title">Hierarchy &amp; Authorizations</h2>
          </div>
        </div>

        <div className="figma-table-wrap">
          <table className="figma-table">
            <thead>
              <tr>
                <th>Full Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Authorizations</th>
                <th>Setup Request</th>
                <th>Account Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: '#5c719c', padding: '24px' }}>
                    Loading user directory...
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', color: '#5c719c', padding: '24px' }}>
                    No team accounts found yet. Click &ldquo;Add Employee&rdquo; to register someone.
                  </td>
                </tr>
              ) : (
                members.map((member) => {
                  const isSelf = member.id === currentUser?.id;
                  const canManageRow =
                    !isSelf &&
                    member.role !== 'super_admin' &&
                    (isSuperAdmin || member.role === 'employee');

                  const summary = teamSummaryMap[member.id];
                  const sharedCount = summary?.shared_with?.length || 0;

                  return (
                    <tr key={member.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>
                          {isCompanyAdmin && member.role === 'employee' ? (
                            <button
                              type="button"
                              onClick={() => navigate(`/team/${member.id}`)}
                              style={{
                                border: 'none',
                                background: 'transparent',
                                padding: 0,
                                font: 'inherit',
                                fontWeight: 700,
                                color: '#1d4ed8',
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              {member.full_name}
                            </button>
                          ) : (
                            member.full_name
                          )}
                        </div>
                        <div style={{ fontSize: '12px', color: '#64748b' }}>
                          {summary
                            ? `${summary.uploads_count} upload${summary.uploads_count === 1 ? '' : 's'} · ${summary.reports_count} report${summary.reports_count === 1 ? '' : 's'}${sharedCount > 0 ? ` · Shared with ${sharedCount}` : ''}`
                            : `Added by ${member.created_by_name || 'System Root'}`}
                        </div>
                      </td>
                      <td>{member.email}</td>
                      <td>
                        <span className={`role-pill role-pill-${member.role}`}>
                          {formatRoleLabel(member.role)}
                        </span>
                      </td>
                      <td>
                        <div className="perm-tags-wrap">
                          {member.role !== 'employee' ? (
                            <span className="perm-tag">Full Access</span>
                          ) : (
                            <>
                              {member.permissions?.view_logs && (
                                <span className="perm-tag">Checking Logs</span>
                              )}
                              {member.permissions?.edit_logs && (
                                <span className="perm-tag">Changing Logs</span>
                              )}
                              {member.permissions?.admin_control && (
                                <span className="perm-tag">Admin Control</span>
                              )}
                              {!member.permissions?.view_logs &&
                                !member.permissions?.edit_logs &&
                                !member.permissions?.admin_control && (
                                  <span className="perm-tag perm-tag-muted">None</span>
                                )}
                            </>
                          )}
                        </div>
                      </td>
                      <td>
                        <SetupStatusPills emailConfirmed={Boolean(member.email_confirmed)} />
                      </td>
                      <td>
                        <AccountStatusPill
                          isActive={Boolean(member.is_active)}
                          emailConfirmed={Boolean(member.email_confirmed)}
                        />
                      </td>
                      <td>
                        {canManageRow ? (
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            {isCompanyAdmin && member.role === 'employee' && (
                              <>
                                <button
                                  type="button"
                                  className="table-icon-btn"
                                  title="View employee work"
                                  aria-label={`View work for ${member.full_name}`}
                                  onClick={() => navigate(`/team/${member.id}`)}
                                >
                                  <Eye size={15} />
                                </button>
                                <button
                                  type="button"
                                  className="table-icon-btn"
                                  title="Share work with other employees"
                                  aria-label={`Share work for ${member.full_name}`}
                                  onClick={() => setShareTarget(summary || { ...member, shared_with: [] })}
                                >
                                  <Share2 size={15} />
                                </button>
                              </>
                            )}
                            {member.role === 'employee' && (
                              <button
                                type="button"
                                className="table-icon-btn"
                                title="Edit employee permissions"
                                aria-label={`Edit permissions for ${member.full_name}`}
                                onClick={() => handleOpenEditModal(member)}
                              >
                                <Edit3 size={15} />
                              </button>
                            )}
                            <button
                              type="button"
                              className="table-icon-btn"
                              title={
                                member.email_confirmed
                                  ? 'Send setup link & require acceptance'
                                  : 'Resend pending setup request'
                              }
                              aria-label={`Send setup request to ${member.full_name}`}
                              onClick={() => handleResendRequest(member, Boolean(member.email_confirmed))}
                            >
                              <Send size={15} />
                            </button>
                            <button
                              type="button"
                              className="btn-outline-soft"
                              style={{ height: '30px', padding: '0 10px', fontSize: '12px' }}
                              onClick={() => handleToggleActive(member)}
                            >
                              {member.is_active ? 'Disable' : 'Enable'}
                            </button>
                          </div>
                        ) : (
                          <span style={{ fontSize: '12px', color: '#64748b' }}>
                            {isSelf ? 'Current session' : 'Protected'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Register Admin / Employee Modal */}
      {shareTarget && (
        <ShareWorkModal
          sourceEmployee={shareTarget}
          allEmployees={teamEmployees}
          onClose={() => setShareTarget(null)}
          onSaved={(_viewers, msg) => {
            setSuccess(msg);
            fetchMembers();
          }}
        />
      )}

      {createOpen && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="figma-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-member-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="figma-modal-header">
              <h2 id="create-member-title" className="figma-modal-title">
                {isSuperAdmin ? 'Register Admin or Employee' : 'Register New Employee'}
              </h2>
              <button
                type="button"
                className="table-icon-btn"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <form className="figma-modal-form" onSubmit={handleCreateUser}>
              {formError && (
                <div className="figma-alert-error" role="alert">
                  {formError}
                </div>
              )}

              {isSuperAdmin && (
                <div className="figma-form-field">
                  <label className="figma-form-label" htmlFor="member-role-select">
                    Account Role
                  </label>
                  <select
                    id="member-role-select"
                    className="figma-form-input"
                    value={newUserForm.role}
                    onChange={(e) =>
                      setNewUserForm({ ...newUserForm, role: e.target.value })
                    }
                  >
                    <option value="admin">Admin (End-User / Team Owner)</option>
                    <option value="employee">Employee</option>
                  </select>
                </div>
              )}

              <div className="figma-form-field">
                <label className="figma-form-label" htmlFor="member-name-input">
                  Full Name
                </label>
                <input
                  id="member-name-input"
                  type="text"
                  className="figma-form-input"
                  placeholder="Enter full name"
                  value={newUserForm.full_name}
                  onChange={(e) =>
                    setNewUserForm({ ...newUserForm, full_name: e.target.value })
                  }
                />
              </div>

              <div className="figma-form-field">
                <label className="figma-form-label" htmlFor="member-email-input">
                  Login Email Address
                </label>
                <input
                  id="member-email-input"
                  type="email"
                  className="figma-form-input"
                  placeholder="employee@company.com"
                  value={newUserForm.email}
                  onChange={(e) =>
                    setNewUserForm({ ...newUserForm, email: e.target.value })
                  }
                />
              </div>

              <div className="figma-form-field">
                <label className="figma-form-label" htmlFor="member-pass-input">
                  Initial Login Password
                </label>
                <input
                  id="member-pass-input"
                  type="password"
                  className="figma-form-input"
                  placeholder="Minimum 6 characters"
                  value={newUserForm.password}
                  onChange={(e) =>
                    setNewUserForm({ ...newUserForm, password: e.target.value })
                  }
                />
              </div>

              {(newUserForm.role === 'employee' || !isSuperAdmin) && (
                <div className="figma-form-field">
                  <span className="figma-form-label">Employee Authorizations</span>
                  <div className="perm-checkbox-list">
                    <label className="perm-checkbox-card">
                      <input
                        type="checkbox"
                        checked={newUserForm.permissions.view_logs}
                        onChange={(e) =>
                          setNewUserForm({
                            ...newUserForm,
                            permissions: {
                              ...newUserForm.permissions,
                              view_logs: e.target.checked,
                            },
                          })
                        }
                      />
                      <div>
                        <div className="perm-checkbox-title">Checking Logs</div>
                        <div className="perm-checkbox-desc">
                          View telemetry sources, ingestion history, quality analysis &amp; reports.
                        </div>
                      </div>
                    </label>

                    <label className="perm-checkbox-card">
                      <input
                        type="checkbox"
                        checked={newUserForm.permissions.edit_logs}
                        onChange={(e) =>
                          setNewUserForm({
                            ...newUserForm,
                            permissions: {
                              ...newUserForm.permissions,
                              edit_logs: e.target.checked,
                            },
                          })
                        }
                      />
                      <div>
                        <div className="perm-checkbox-title">Changing Logs</div>
                        <div className="perm-checkbox-desc">
                          Upload CSV/JSON files, connect Google Drives/Sheets, delete logs &amp; edit sources.
                        </div>
                      </div>
                    </label>

                    <label className="perm-checkbox-card">
                      <input
                        type="checkbox"
                        checked={newUserForm.permissions.admin_control}
                        onChange={(e) =>
                          setNewUserForm({
                            ...newUserForm,
                            permissions: {
                              ...newUserForm.permissions,
                              admin_control: e.target.checked,
                            },
                          })
                        }
                      />
                      <div>
                        <div className="perm-checkbox-title">Admin Control</div>
                        <div className="perm-checkbox-desc">
                          Add employees and update employee access permissions.
                        </div>
                      </div>
                    </label>
                  </div>
                </div>
              )}

              <div className="figma-modal-actions">
                <button
                  type="button"
                  className="btn-outline-soft"
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-blue-primary"
                  style={{ height: '40px' }}
                  disabled={creating}
                >
                  {creating ? 'Registering...' : 'Register & Send Setup Email'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Employee Authorizations Modal */}
      {editingMember && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => setEditingMember(null)}
        >
          <div
            className="figma-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="edit-perms-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="figma-modal-header">
              <h2 id="edit-perms-title" className="figma-modal-title">
                Edit Authorizations: {editingMember.full_name}
              </h2>
              <button
                type="button"
                className="table-icon-btn"
                onClick={() => setEditingMember(null)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <form className="figma-modal-form" onSubmit={handleSavePermissions}>
              <div className="perm-checkbox-list">
                <label className="perm-checkbox-card">
                  <input
                    type="checkbox"
                    checked={editPerms.view_logs}
                    onChange={(e) =>
                      setEditPerms({ ...editPerms, view_logs: e.target.checked })
                    }
                  />
                  <div>
                    <div className="perm-checkbox-title">Checking Logs</div>
                    <div className="perm-checkbox-desc">
                      View telemetry logs, ingestion history &amp; reports.
                    </div>
                  </div>
                </label>

                <label className="perm-checkbox-card">
                  <input
                    type="checkbox"
                    checked={editPerms.edit_logs}
                    onChange={(e) =>
                      setEditPerms({ ...editPerms, edit_logs: e.target.checked })
                    }
                  />
                  <div>
                    <div className="perm-checkbox-title">Changing Logs</div>
                    <div className="perm-checkbox-desc">
                      Upload CSV/JSON, sync external drives/sheets &amp; delete logs.
                    </div>
                  </div>
                </label>

                <label className="perm-checkbox-card">
                  <input
                    type="checkbox"
                    checked={editPerms.admin_control}
                    onChange={(e) =>
                      setEditPerms({ ...editPerms, admin_control: e.target.checked })
                    }
                  />
                  <div>
                    <div className="perm-checkbox-title">Admin Control</div>
                    <div className="perm-checkbox-desc">
                      Manage employee accounts &amp; permissions.
                    </div>
                  </div>
                </label>
              </div>

              <div className="figma-modal-actions">
                <button
                  type="button"
                  className="btn-outline-soft"
                  onClick={() => setEditingMember(null)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-blue-primary"
                  style={{ height: '40px' }}
                  disabled={savingEdit}
                >
                  {savingEdit ? 'Saving...' : 'Save Authorizations'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default UserManagement;
