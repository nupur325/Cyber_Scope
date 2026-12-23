import { useEffect, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  Send,
  ShieldCheck,
  User,
} from 'lucide-react';
import {
  apiRequest,
  formatRoleLabel,
  getRefreshToken,
  getStoredUser,
  getUserRole,
  getUtf8ByteLength,
  updateAuthTokens,
  updateStoredUser,
} from '../utils/api';
import '../styles/pages.css';

const MAX_BCRYPT_BYTES = 72;
const NOTIF_PREFS_KEY = 'cyberscope_notif_prefs';

const SETTINGS_TABS = [
  { id: 'general', label: 'General & Profile', icon: User },
  { id: 'security', label: 'Security & Password', icon: Lock },
  { id: 'governance', label: 'Access & Governance', icon: ShieldCheck },
  { id: 'mail', label: 'Email & Notifications', icon: Mail },
];

function loadNotifPrefs() {
  try {
    const raw = localStorage.getItem(NOTIF_PREFS_KEY);
    if (!raw) return { ingestionAlerts: true, anomalyDigests: true };
    const parsed = JSON.parse(raw);
    return {
      ingestionAlerts: parsed.ingestionAlerts !== false,
      anomalyDigests: parsed.anomalyDigests !== false,
    };
  } catch {
    return { ingestionAlerts: true, anomalyDigests: true };
  }
}

function Profile() {
  const storedUser = getStoredUser();
  const role = getUserRole(storedUser);
  const perms = storedUser?.permissions || {};

  const [activeSection, setActiveSection] = useState('general');

  // General profile state
  const [fullName, setFullName] = useState(storedUser?.full_name || '');
  const [email] = useState(storedUser?.email || '');
  const [profileErr, setProfileErr] = useState('');
  const [profileMsg, setProfileMsg] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Change password state
  const [pwForm, setPwForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [pwErr, setPwErr] = useState('');
  const [pwMsg, setPwMsg] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  // Governance & SMTP state
  const [settingsLoading, setSettingsLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [requireAdminConfirmation, setRequireAdminConfirmation] = useState(true);
  const [canEditSettings, setCanEditSettings] = useState(false);
  const [smtpInfo, setSmtpInfo] = useState({ configured: false, host: 'smtp.gmail.com', port: '587' });
  const [govErr, setGovErr] = useState('');
  const [govMsg, setGovMsg] = useState('');

  // SMTP Test & Notification prefs
  const [testingEmail, setTestingEmail] = useState(false);
  const [mailErr, setMailErr] = useState('');
  const [mailMsg, setMailMsg] = useState('');
  const [notifPrefs, setNotifPrefs] = useState(loadNotifPrefs);

  const displayName = fullName.trim() || storedUser?.full_name || 'SOC Analyst';
  const initial = displayName.charAt(0).toUpperCase() || 'U';
  const isPersistentSession = Boolean(
    localStorage.getItem('token') || localStorage.getItem('refresh_token'),
  );
  const hasRefreshToken = Boolean(getRefreshToken());

  useEffect(() => {
    let cancelled = false;
    apiRequest('/api/access/settings', { auth: true })
      .then((data) => {
        if (cancelled) return;
        setRequireAdminConfirmation(Boolean(data?.require_admin_email_confirmation));
        setCanEditSettings(Boolean(data?.can_edit_settings));
        if (data?.smtp) {
          setSmtpInfo(data.smtp);
        }
      })
      .catch(() => {
        // Keep defaults if settings fetch fails
      })
      .finally(() => {
        if (!cancelled) setSettingsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileErr('');
    setProfileMsg('');

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      setProfileErr('Full name is required.');
      return;
    }
    if (trimmedName.length > 100) {
      setProfileErr('Full name cannot exceed 100 characters.');
      return;
    }

    setSavingProfile(true);
    try {
      const data = await apiRequest('/api/auth/profile', {
        method: 'PUT',
        auth: true,
        body: { full_name: trimmedName },
      });
      if (data?.access_token) {
        updateAuthTokens(data.access_token, data.refresh_token, data.user);
      } else if (data?.user) {
        updateStoredUser(data.user);
      }
      if (data?.user) {
        setFullName(data.user.full_name);
      }
      setProfileMsg(data?.message || 'Profile updated successfully.');
    } catch (err) {
      setProfileErr(err.message || 'Could not update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setPwErr('');
    setPwMsg('');

    if (!pwForm.currentPassword || !pwForm.newPassword || !pwForm.confirmPassword) {
      setPwErr('All password fields are required.');
      return;
    }
    if (pwForm.newPassword.length < 6) {
      setPwErr('New password must be at least 6 characters long.');
      return;
    }
    if (getUtf8ByteLength(pwForm.newPassword) > MAX_BCRYPT_BYTES) {
      setPwErr('New password cannot exceed 72 bytes.');
      return;
    }
    if (pwForm.newPassword !== pwForm.confirmPassword) {
      setPwErr('New passwords do not match.');
      return;
    }

    setSavingPw(true);
    try {
      const data = await apiRequest('/api/auth/change-password', {
        method: 'PUT',
        auth: true,
        body: {
          current_password: pwForm.currentPassword,
          new_password: pwForm.newPassword,
          confirm_password: pwForm.confirmPassword,
        },
      });
      if (data?.access_token) {
        updateAuthTokens(data.access_token, data.refresh_token, data.user);
      }
      setPwMsg(data?.message || 'Password updated successfully.');
      setPwForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
    } catch (err) {
      setPwErr(err.message || 'Could not change password.');
    } finally {
      setSavingPw(false);
    }
  };

  const handleToggleConfirmationRule = async () => {
    if (!canEditSettings || savingSettings) return;
    const nextValue = !requireAdminConfirmation;
    setGovErr('');
    setGovMsg('');
    setSavingSettings(true);
    try {
      const data = await apiRequest('/api/access/settings', {
        method: 'PUT',
        auth: true,
        body: { require_admin_email_confirmation: nextValue },
      });
      setRequireAdminConfirmation(Boolean(data?.require_admin_email_confirmation));
      setGovMsg(
        nextValue
          ? 'Enabled: Admins added by Super Admin must confirm their email before login.'
          : 'Disabled: Admins added by Super Admin can sign in immediately.',
      );
    } catch (err) {
      setGovErr(err.message || 'Could not update confirmation setting.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSendTestEmail = async () => {
    setMailErr('');
    setMailMsg('');
    setTestingEmail(true);
    try {
      const data = await apiRequest('/api/access/test-email', {
        method: 'POST',
        auth: true,
      });
      if (data?.sent) {
        setMailMsg(data.message || `Test email sent to ${email}.`);
      } else {
        setMailErr(data?.message || 'SMTP is not configured in backend/.env yet.');
      }
    } catch (err) {
      setMailErr(err.message || 'Could not test email delivery.');
    } finally {
      setTestingEmail(false);
    }
  };

  const toggleNotifPref = (key) => {
    const next = { ...notifPrefs, [key]: !notifPrefs[key] };
    setNotifPrefs(next);
    try {
      localStorage.setItem(NOTIF_PREFS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage failures
    }
  };

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <h1 className="figma-page-title">Settings</h1>
          <p className="figma-page-subtitle">
            Manage your account profile, password security, role governance, and mail preferences.
          </p>
        </div>
      </div>

      <div className="settings-shell-grid">
        {/* Left Vertical Settings Navigation */}
        <nav className="settings-nav-card" aria-label="Settings sections">
          {SETTINGS_TABS.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                className={`settings-nav-btn ${activeSection === tab.id ? 'active' : ''}`}
                onClick={() => setActiveSection(tab.id)}
              >
                <Icon size={17} aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right Active Section Panel */}
        <div className="settings-panel-stack">
          {/* TAB 1: General & Profile */}
          {activeSection === 'general' && (
            <>
              <section className="profile-card" aria-label="Account summary">
                <div className="profile-card-header">
                  <div className="profile-avatar-lg" aria-hidden="true">
                    {initial}
                  </div>
                  <div className="profile-header-meta">
                    <h2 className="profile-heading">{displayName}</h2>
                    {storedUser?.company_name && (
                      <p className="profile-email-text" style={{ fontWeight: 600, color: '#1e3a8a' }}>
                        {storedUser.company_name}
                      </p>
                    )}
                    <p className="profile-email-text">{email || 'No email available'}</p>
                    <span className="profile-status-pill">{formatRoleLabel(role)} • Active</span>
                  </div>
                </div>
              </section>

              <section className="settings-section-card" aria-label="Profile details">
                <div>
                  <h2 className="settings-section-title">Personal Information</h2>
                  <p className="settings-section-desc">
                    Update your display name shown in the CyberScope header and team directory.
                  </p>
                </div>

                {profileErr && (
                  <div className="profile-alert profile-alert-error" role="alert">
                    {profileErr}
                  </div>
                )}

                {profileMsg && (
                  <div className="profile-alert profile-alert-success" role="status">
                    {profileMsg}
                  </div>
                )}

                <form className="profile-form" onSubmit={handleSaveProfile}>
                  <div className="profile-field">
                    <label htmlFor="profile-full-name" className="profile-label">
                      Full Name
                    </label>
                    <input
                      id="profile-full-name"
                      type="text"
                      className="profile-input"
                      placeholder="Enter your name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      maxLength={100}
                    />
                  </div>

                  <div className="profile-field">
                    <label htmlFor="profile-email" className="profile-label">
                      Registered Email
                    </label>
                    <input
                      id="profile-email"
                      type="email"
                      className="profile-input profile-input-readonly"
                      value={email}
                      readOnly
                      disabled
                    />
                  </div>

                  <div className="profile-actions">
                    <button type="submit" className="profile-save-btn" disabled={savingProfile}>
                      {savingProfile ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="settings-section-card" aria-label="Account authorizations">
                <div>
                  <h2 className="settings-section-title">Granted Authorizations</h2>
                  <p className="settings-section-desc">
                    Permissions assigned to your {formatRoleLabel(role)} account.
                  </p>
                </div>
                <div className="perm-tags-wrap">
                  <span
                    className={`perm-tag ${
                      role === 'admin' || (role === 'employee' && perms.view_logs) ? '' : 'perm-tag-muted'
                    }`}
                  >
                    Checking Logs:{' '}
                    {role === 'super_admin'
                      ? 'Restricted (Tenant Privacy)'
                      : role === 'admin' || perms.view_logs
                        ? 'Allowed'
                        : 'Restricted'}
                  </span>
                  <span
                    className={`perm-tag ${
                      role === 'admin' || (role === 'employee' && perms.edit_logs) ? '' : 'perm-tag-muted'
                    }`}
                  >
                    Changing Logs:{' '}
                    {role === 'super_admin'
                      ? 'Restricted (Tenant Privacy)'
                      : role === 'admin' || perms.edit_logs
                        ? 'Allowed'
                        : 'Restricted'}
                  </span>
                  <span
                    className={`perm-tag ${
                      role === 'super_admin' || role === 'admin' || perms.admin_control ? '' : 'perm-tag-muted'
                    }`}
                  >
                    Admin Control:{' '}
                    {role === 'super_admin' || role === 'admin' || perms.admin_control ? 'Allowed' : 'Restricted'}
                  </span>
                </div>
              </section>
            </>
          )}

          {/* TAB 2: Security & Password */}
          {activeSection === 'security' && (
            <>
              <section className="settings-section-card" aria-label="Change password">
                <div className="figma-card-title-wrap">
                  <KeyRound size={20} color="#166bf1" aria-hidden="true" />
                  <div>
                    <h2 className="settings-section-title">Change Password</h2>
                    <p className="settings-section-desc">
                      Update your login password anytime. Minimum 6 characters (up to 72 bytes).
                    </p>
                  </div>
                </div>

                {pwErr && (
                  <div className="profile-alert profile-alert-error" role="alert">
                    {pwErr}
                  </div>
                )}

                {pwMsg && (
                  <div className="profile-alert profile-alert-success" role="status">
                    {pwMsg}
                  </div>
                )}

                <form className="profile-form" onSubmit={handleChangePassword}>
                  <div className="profile-field">
                    <label htmlFor="sec-current-pw" className="profile-label">
                      Current Password
                    </label>
                    <input
                      id="sec-current-pw"
                      type="password"
                      className="profile-input"
                      placeholder="Enter current password"
                      value={pwForm.currentPassword}
                      onChange={(e) => setPwForm({ ...pwForm, currentPassword: e.target.value })}
                      autoComplete="current-password"
                    />
                  </div>

                  <div className="profile-field">
                    <label htmlFor="sec-new-pw" className="profile-label">
                      New Password
                    </label>
                    <input
                      id="sec-new-pw"
                      type="password"
                      className="profile-input"
                      placeholder="Enter new password"
                      value={pwForm.newPassword}
                      onChange={(e) => setPwForm({ ...pwForm, newPassword: e.target.value })}
                      autoComplete="new-password"
                    />
                  </div>

                  <div className="profile-field">
                    <label htmlFor="sec-confirm-pw" className="profile-label">
                      Confirm New Password
                    </label>
                    <input
                      id="sec-confirm-pw"
                      type="password"
                      className="profile-input"
                      placeholder="Re-enter new password"
                      value={pwForm.confirmPassword}
                      onChange={(e) => setPwForm({ ...pwForm, confirmPassword: e.target.value })}
                      autoComplete="new-password"
                    />
                  </div>

                  <div className="profile-actions">
                    <button type="submit" className="profile-save-btn" disabled={savingPw}>
                      {savingPw ? 'Updating Password...' : 'Update Password'}
                    </button>
                  </div>
                </form>
              </section>

              <section className="settings-section-card" aria-label="Session status">
                <div>
                  <h2 className="settings-section-title">Active Session &amp; Authentication</h2>
                  <p className="settings-section-desc">
                    Current JWT verification and browser persistence mode.
                  </p>
                </div>

                <div className="settings-toggle-row">
                  <div>
                    <div className="settings-toggle-title">Authenticated JWT Session</div>
                    <div className="settings-toggle-desc">
                      Storage: {isPersistentSession ? 'Persistent (Remember Me checked)' : 'Session-only (clears on browser close)'}
                      {' · '}
                      Refresh Token: {hasRefreshToken ? 'Active (auto-renewal enabled)' : 'Not issued (re-login to activate)'}
                    </div>
                  </div>
                  <span className="cs-pill cs-pill-active">
                    <CheckCircle2 size={13} aria-hidden="true" />
                    Verified
                  </span>
                </div>
              </section>
            </>
          )}

          {/* TAB 3: Access & Governance */}
          {activeSection === 'governance' && (
            <section className="settings-section-card" aria-label="Hierarchy & Email Confirmation Settings">
              <div className="figma-card-title-wrap">
                <ShieldCheck size={20} color="#166bf1" aria-hidden="true" />
                <div>
                  <h2 className="settings-section-title">Access &amp; Governance Policies</h2>
                  <p className="settings-section-desc">
                    Configure Super Admin provisioning confirmation rules across the platform.
                  </p>
                </div>
              </div>

              {govErr && (
                <div className="profile-alert profile-alert-error" role="alert">
                  {govErr}
                </div>
              )}

              {govMsg && (
                <div className="profile-alert profile-alert-success" role="status">
                  {govMsg}
                </div>
              )}

              <div className="settings-toggle-row">
                <div>
                  <div className="settings-toggle-title">
                    Require email confirmation when Super Admin adds Admin
                  </div>
                  <div className="settings-toggle-desc">
                    {canEditSettings
                      ? 'When enabled, new Admin (end-user) accounts must verify their confirmation link before signing in.'
                      : 'Managed by Super Admin. Only the Super Admin account can modify this global policy.'}
                  </div>
                </div>

                <button
                  type="button"
                  role="switch"
                  aria-checked={requireAdminConfirmation}
                  aria-label="Require email confirmation when Super Admin adds Admin"
                  className={`switch-btn ${requireAdminConfirmation ? 'on' : ''}`}
                  disabled={!canEditSettings || settingsLoading || savingSettings}
                  onClick={handleToggleConfirmationRule}
                >
                  <span className="switch-knob" />
                </button>
              </div>

              <div
                style={{
                  padding: '14px 16px',
                  borderRadius: '8px',
                  backgroundColor: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  fontSize: '13.5px',
                  color: '#475569',
                  lineHeight: 1.55,
                }}
              >
                <strong>3-Tier SaaS Role Hierarchy:</strong>
                <br />• <strong>Super Admin (Product Owner):</strong> Registers client companies (Admins), views total company user counts, and manages global platform policies — strictly blocked from client telemetry data, reports, and individual employee accounts.
                <br />• <strong>Admin (Company Head):</strong> Manages their company&apos;s Employees, telemetry sources, logs, and reports. If the Admin is disabled, all employees under that company are disabled too.
                <br />• <strong>Employee:</strong> Signs in under their company Admin&apos;s workspace with assigned permissions.
              </div>
            </section>
          )}

          {/* TAB 4: Email & Notifications */}
          {activeSection === 'mail' && (
            <>
              <section className="settings-section-card" aria-label="SMTP Mail Delivery">
                <div className="figma-card-title-wrap">
                  <Mail size={20} color="#166bf1" aria-hidden="true" />
                  <div>
                    <h2 className="settings-section-title">SMTP Email Delivery</h2>
                    <p className="settings-section-desc">
                      Used for Admin confirmation links, Employee setup notices, and 6-digit Forgot Password OTP codes.
                    </p>
                  </div>
                </div>

                {mailErr && (
                  <div className="profile-alert profile-alert-error" role="alert">
                    {mailErr}
                  </div>
                )}

                {mailMsg && (
                  <div className="profile-alert profile-alert-success" role="status">
                    {mailMsg}
                  </div>
                )}

                <div className="settings-toggle-row">
                  <div>
                    <div className="settings-toggle-title">
                      Mail Server ({smtpInfo.host}:{smtpInfo.port})
                    </div>
                    <div className="settings-toggle-desc">
                      {smtpInfo.configured
                        ? `SMTP credentials active — test delivery directly to ${email}.`
                        : 'SMTP credentials not set in backend/.env — using safe in-app previews.'}
                    </div>
                  </div>
                  <span className={`cs-pill ${smtpInfo.configured ? 'cs-pill-active' : 'cs-pill-open'}`}>
                    {smtpInfo.configured ? 'SMTP Live' : 'Preview Mode'}
                  </span>
                </div>

                <div className="profile-actions">
                  <button
                    type="button"
                    className="btn-navy-primary"
                    disabled={testingEmail}
                    onClick={handleSendTestEmail}
                  >
                    <Send size={15} aria-hidden="true" />
                    <span>{testingEmail ? 'Sending Test Email...' : `Send Test Email to ${email}`}</span>
                  </button>
                </div>
              </section>

              <section className="settings-section-card" aria-label="Alert preferences">
                <div className="figma-card-title-wrap">
                  <Bell size={20} color="#166bf1" aria-hidden="true" />
                  <div>
                    <h2 className="settings-section-title">Notification Preferences</h2>
                    <p className="settings-section-desc">
                      Customize browser alerts for telemetry ingestion and monitoring gaps.
                    </p>
                  </div>
                </div>

                <div className="settings-toggle-row">
                  <div>
                    <div className="settings-toggle-title">Data Ingestion &amp; Drive Sync Alerts</div>
                    <div className="settings-toggle-desc">
                      Show validation summaries after CSV/JSON uploads and automated Drive/Sheet fetches.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={notifPrefs.ingestionAlerts}
                    className={`switch-btn ${notifPrefs.ingestionAlerts ? 'on' : ''}`}
                    onClick={() => toggleNotifPref('ingestionAlerts')}
                  >
                    <span className="switch-knob" />
                  </button>
                </div>

                <div className="settings-toggle-row">
                  <div>
                    <div className="settings-toggle-title">Anomaly &amp; Visibility Gap Highlights</div>
                    <div className="settings-toggle-desc">
                      Surface silent telemetry sources and critical drops in the top notification bell.
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={notifPrefs.anomalyDigests}
                    className={`switch-btn ${notifPrefs.anomalyDigests ? 'on' : ''}`}
                    onClick={() => toggleNotifPref('anomalyDigests')}
                  >
                    <span className="switch-knob" />
                  </button>
                </div>
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default Profile;
