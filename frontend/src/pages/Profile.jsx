import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Mail, ShieldCheck } from 'lucide-react';
import {
  apiRequest,
  formatRoleLabel,
  getStoredUser,
  getUserRole,
  updateStoredUser,
} from '../utils/api';
import '../styles/pages.css';

function Profile() {
  const storedUser = getStoredUser();

  const [fullName, setFullName] = useState(storedUser?.full_name || '');
  const [email] = useState(storedUser?.email || '');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  const [settingsLoading, setSettingsLoading] = useState(true);
  const [savingSettings, setSavingSettings] = useState(false);
  const [requireAdminConfirmation, setRequireAdminConfirmation] = useState(true);
  const [canEditSettings, setCanEditSettings] = useState(false);
  const [smtpInfo, setSmtpInfo] = useState({ configured: false, host: 'smtp.gmail.com', port: '587' });
  const [settingsMsg, setSettingsMsg] = useState('');
  const [settingsErr, setSettingsErr] = useState('');

  const displayName = fullName.trim() || storedUser?.full_name || 'SOC Analyst';
  const role = getUserRole(storedUser);
  const initial = displayName.charAt(0).toUpperCase() || 'U';
  const perms = storedUser?.permissions || {};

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

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    const trimmedName = fullName.trim();
    if (!trimmedName) {
      setError('Full name is required.');
      return;
    }

    if (trimmedName.length > 100) {
      setError('Full name cannot exceed 100 characters.');
      return;
    }

    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/profile', {
        method: 'PUT',
        auth: true,
        body: { full_name: trimmedName },
      });

      if (data?.user) {
        updateStoredUser(data.user);
        setFullName(data.user.full_name);
      }
      setSuccess(data?.message || 'Profile updated successfully.');
    } catch (err) {
      setError(err.message || 'Could not update profile.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleConfirmationRule = async () => {
    if (!canEditSettings || savingSettings) return;
    const nextValue = !requireAdminConfirmation;
    setSettingsErr('');
    setSettingsMsg('');
    setSavingSettings(true);
    try {
      const data = await apiRequest('/api/access/settings', {
        method: 'PUT',
        auth: true,
        body: { require_admin_email_confirmation: nextValue },
      });
      setRequireAdminConfirmation(Boolean(data?.require_admin_email_confirmation));
      setSettingsMsg(
        nextValue
          ? 'Enabled: Admins added by Super Admin must confirm their email before login.'
          : 'Disabled: Admins added by Super Admin can sign in immediately.',
      );
    } catch (err) {
      setSettingsErr(err.message || 'Could not update confirmation setting.');
    } finally {
      setSavingSettings(false);
    }
  };

  return (
    <div className="profile-page" style={{ maxWidth: '720px' }}>
      <div className="profile-back-bar">
        <Link to="/dashboard" className="profile-back-link">
          <ArrowLeft size={16} aria-hidden="true" />
          <span>Back to Home</span>
        </Link>
      </div>

      <section className="profile-card" aria-label="Profile Management">
        <div className="profile-card-header">
          <div className="profile-avatar-lg" aria-hidden="true">
            {initial}
          </div>
          <div className="profile-header-meta">
            <h1 className="profile-heading">{displayName}</h1>
            <p className="profile-email-text">{email || 'No email available'}</p>
            <span className="profile-status-pill">{formatRoleLabel(role)} • Active</span>
          </div>
        </div>

        <div className="profile-card-body">
          <h2 className="profile-section-title">Profile Management</h2>
          <p className="profile-section-subtitle">
            Update the display name shown across your CyberScope account.
          </p>

          {error && (
            <div className="profile-alert profile-alert-error" role="alert">
              {error}
            </div>
          )}

          {success && (
            <div className="profile-alert profile-alert-success" role="status">
              {success}
            </div>
          )}

          <form className="profile-form" onSubmit={handleSubmit}>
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
                Active Email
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
              <button type="submit" className="profile-save-btn" disabled={loading}>
                {loading ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      </section>

      {/* Role Hierarchy & Email Confirmation Settings */}
      <section className="profile-card" aria-label="Security & Provisioning Settings">
        <div className="profile-card-body">
          <div className="figma-card-title-wrap" style={{ marginBottom: '4px' }}>
            <ShieldCheck size={20} color="#166bf1" aria-hidden="true" />
            <h2 className="profile-section-title" style={{ margin: 0 }}>
              Hierarchy &amp; Email Confirmation Settings
            </h2>
          </div>
          <p className="profile-section-subtitle">
            Control Super Admin provisioning rules and view your active access authorizations.
          </p>

          {settingsErr && (
            <div className="profile-alert profile-alert-error" role="alert">
              {settingsErr}
            </div>
          )}

          {settingsMsg && (
            <div className="profile-alert profile-alert-success" role="status">
              {settingsMsg}
            </div>
          )}

          <div className="settings-toggle-row" style={{ marginBottom: '14px' }}>
            <div>
              <div className="settings-toggle-title">
                Require email confirmation when Super Admin adds Admin
              </div>
              <div className="settings-toggle-desc">
                {canEditSettings
                  ? 'When enabled, new Admin (end-user) accounts must verify their email setup link before signing in.'
                  : 'Managed by Super Admin. Only Super Admin can modify this setting.'}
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

          <div className="settings-toggle-row" style={{ marginBottom: '14px' }}>
            <div>
              <div className="settings-toggle-title" style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Mail size={16} aria-hidden="true" />
                <span>SMTP Mail Server Status</span>
              </div>
              <div className="settings-toggle-desc">
                {smtpInfo.configured
                  ? `Connected to ${smtpInfo.host}:${smtpInfo.port} — setup & confirmation emails send directly.`
                  : 'SMTP credentials not set in backend/.env yet — setup email messages appear as copyable in-app previews.'}
              </div>
            </div>
            <span className={`cs-pill ${smtpInfo.configured ? 'cs-pill-active' : 'cs-pill-open'}`}>
              {smtpInfo.configured ? 'SMTP Active' : 'Preview Mode'}
            </span>
          </div>

          <div>
            <div className="profile-label" style={{ marginBottom: '8px' }}>
              Your Active Authorizations ({formatRoleLabel(role)})
            </div>
            <div className="perm-tags-wrap">
              <span className={`perm-tag ${role !== 'employee' || perms.view_logs ? '' : 'perm-tag-muted'}`}>
                Checking Logs: {role !== 'employee' || perms.view_logs ? 'Allowed' : 'Restricted'}
              </span>
              <span className={`perm-tag ${role !== 'employee' || perms.edit_logs ? '' : 'perm-tag-muted'}`}>
                Changing Logs: {role !== 'employee' || perms.edit_logs ? 'Allowed' : 'Restricted'}
              </span>
              <span className={`perm-tag ${role !== 'employee' || perms.admin_control ? '' : 'perm-tag-muted'}`}>
                Admin Control: {role !== 'employee' || perms.admin_control ? 'Allowed' : 'Restricted'}
              </span>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}

export default Profile;
