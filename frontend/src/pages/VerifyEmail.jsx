import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Clock, ShieldCheck } from 'lucide-react';
import AuthSplitLayout from '../components/AuthSplitLayout';
import { apiRequest, formatRoleLabel, getUtf8ByteLength } from '../utils/api';

const MAX_BCRYPT_BYTES = 72;

function getPermissionTags(role, permissions) {
  if (role !== 'employee') {
    return ['Full Workspace Access'];
  }
  const labels = [];
  if (permissions?.view_logs) labels.push('Checking Logs');
  if (permissions?.edit_logs) labels.push('Changing Logs');
  if (permissions?.admin_control) labels.push('Admin Control');
  return labels.length > 0 ? labels : ['Limited Viewer'];
}

function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = (searchParams.get('token') || '').trim();

  const [status, setStatus] = useState(token ? 'loading' : 'error');
  const [inviteInfo, setInviteInfo] = useState(null);
  const [message, setMessage] = useState(
    token ? 'Loading your invitation details...' : 'Email setup token is missing.',
  );

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (!token) {
      return undefined;
    }

    let cancelled = false;
    apiRequest(`/api/auth/verify-email/preview?token=${encodeURIComponent(token)}`)
      .then((data) => {
        if (cancelled) return;
        setInviteInfo(data);
        if (data?.already_confirmed) {
          setStatus('confirmed');
          setMessage('Your account setup is already confirmed and active. You can sign in below.');
        } else {
          setStatus('ready');
          setMessage('');
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus('error');
        setMessage(err.message || 'Setup link is invalid or expired.');
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleAcceptSetup = async (e) => {
    e.preventDefault();
    setFormError('');

    if (newPassword || confirmPassword) {
      if (newPassword.length < 6) {
        setFormError('New password must be at least 6 characters long.');
        return;
      }
      if (getUtf8ByteLength(newPassword) > MAX_BCRYPT_BYTES) {
        setFormError('Password cannot exceed 72 bytes.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setFormError('Passwords do not match.');
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload = { token };
      if (newPassword) {
        payload.new_password = newPassword;
        payload.confirm_password = confirmPassword;
      }
      const res = await apiRequest('/api/auth/verify-email', {
        method: 'POST',
        body: payload,
      });
      setStatus('confirmed');
      setMessage(
        res?.message || 'Invitation accepted and account setup confirmed! You can now sign in.',
      );
      setInviteInfo((prev) => (prev ? { ...prev, already_confirmed: true } : prev));
    } catch (err) {
      setFormError(err.message || 'Could not confirm account setup.');
    } finally {
      setSubmitting(false);
    }
  };

  const permissionTags = inviteInfo
    ? getPermissionTags(inviteInfo.role, inviteInfo.permissions)
    : [];

  return (
    <AuthSplitLayout showTagline>
      <h2 className="auth-title">Account Setup &amp; Acceptance</h2>
      <p className="auth-subtitle">Review your CyberScope role assignment and activate access</p>

      {status === 'loading' && (
        <div className="auth-alert auth-alert-success" role="status">
          {message}
        </div>
      )}

      {status === 'error' && (
        <div className="auth-alert auth-alert-error" role="alert">
          {message}
        </div>
      )}

      {inviteInfo && (
        <div
          style={{
            border: '1px solid #d5e0f2',
            borderRadius: '10px',
            background: '#f8fafc',
            padding: '14px 16px',
            marginBottom: '16px',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
            fontSize: '13.5px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontWeight: 700, color: '#14213d', fontSize: '15px' }}>
                {inviteInfo.full_name}
              </div>
              <div style={{ color: '#4b5c80', fontSize: '12.5px' }}>{inviteInfo.email}</div>
            </div>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 10px',
                borderRadius: '999px',
                fontSize: '12px',
                fontWeight: 700,
                background: status === 'confirmed' ? '#dcf9ec' : '#fff0d9',
                color: status === 'confirmed' ? '#008957' : '#e96900',
              }}
            >
              {status === 'confirmed' ? <CheckCircle2 size={13} /> : <Clock size={13} />}
              {status === 'confirmed' ? 'Confirmed & Active' : 'Pending Acceptance'}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', paddingTop: '4px', borderTop: '1px solid #e2e8f0' }}>
            <span style={{ fontWeight: 600, color: '#334155' }}>Assigned Role:</span>
            <span style={{ padding: '2px 9px', borderRadius: '999px', background: '#dbeafe', color: '#1d4ed8', fontWeight: 700, fontSize: '12px' }}>
              {formatRoleLabel(inviteInfo.role)}
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span style={{ fontWeight: 600, color: '#334155' }}>Permissions:</span>
            {permissionTags.map((tag) => (
              <span
                key={tag}
                style={{
                  padding: '2px 8px',
                  borderRadius: '6px',
                  background: '#eef4ff',
                  border: '1px solid #d4e3fc',
                  color: '#164e9e',
                  fontSize: '12px',
                  fontWeight: 600,
                }}
              >
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}

      {status === 'ready' && (
        <form onSubmit={handleAcceptSetup} className="auth-form">
          {formError && (
            <div className="auth-alert auth-alert-error" role="alert">
              {formError}
            </div>
          )}

          <div className="auth-field">
            <label htmlFor="setupNewPassword" className="auth-label">
              Set Personal Password (Optional)
            </label>
            <input
              id="setupNewPassword"
              type="password"
              className="auth-input"
              placeholder="Leave blank to keep initial password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </div>

          {newPassword && (
            <div className="auth-field">
              <label htmlFor="setupConfirmPassword" className="auth-label">
                Confirm Personal Password
              </label>
              <input
                id="setupConfirmPassword"
                type="password"
                className="auth-input"
                placeholder="Re-enter your new password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
            </div>
          )}

          <button type="submit" className="auth-button" disabled={submitting} style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}>
            <ShieldCheck size={17} aria-hidden="true" />
            <span>{submitting ? 'Confirming Setup...' : 'Accept Invitation & Complete Setup'}</span>
          </button>
        </form>
      )}

      {status === 'confirmed' && (
        <>
          <div className="auth-alert auth-alert-success" role="status">
            {message}
          </div>
          <div style={{ marginTop: '16px' }}>
            <Link
              to="/login"
              className="auth-button"
              style={{ display: 'inline-flex', justifyContent: 'center', alignItems: 'center', width: '100%' }}
            >
              Go to Sign In
            </Link>
          </div>
        </>
      )}

      {status === 'error' && (
        <div style={{ marginTop: '16px' }}>
          <Link
            to="/login"
            className="auth-button"
            style={{ display: 'inline-flex', justifyContent: 'center', alignItems: 'center', width: '100%' }}
          >
            Back to Sign In
          </Link>
        </div>
      )}
    </AuthSplitLayout>
  );
}

export default VerifyEmail;


