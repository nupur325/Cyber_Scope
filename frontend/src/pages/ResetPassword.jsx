import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import AuthSplitLayout from '../components/AuthSplitLayout';
import { apiRequest, getUtf8ByteLength } from '../utils/api';

const MAX_BCRYPT_BYTES = 72;

function ResetPassword() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const redirectTimerRef = useRef(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    return () => {
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
    };
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!token) {
      setError('Reset token is missing. Please request and verify an OTP from Forgot Password.');
      return;
    }

    if (!newPassword || !confirmPassword) {
      setError('Please enter and confirm your new password.');
      return;
    }

    if (newPassword.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (getUtf8ByteLength(newPassword) > MAX_BCRYPT_BYTES) {
      setError('Password cannot exceed 72 bytes.');
      return;
    }

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      await apiRequest('/api/auth/reset-password', {
        method: 'POST',
        body: {
          token,
          new_password: newPassword,
          confirm_password: confirmPassword,
        },
      });

      setSuccess('Password reset successful! Redirecting to login...');
      redirectTimerRef.current = setTimeout(() => {
        navigate('/login', {
          state: { successMessage: 'Password updated! Please sign in with your new password.' },
        });
      }, 1000);
    } catch (err) {
      setError(err.message || 'Could not reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthSplitLayout showTagline={false}>
      <h2 className="auth-title auth-title-accent">Set a new password</h2>
      <p className="auth-subtitle">Choose a new password for your CyberScope account</p>

      {error && (
        <div className="auth-alert auth-alert-error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="auth-alert auth-alert-success" role="status">
          {success}
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit}>
        <div className="auth-field">
          <label htmlFor="reset-password" className="auth-label">
            New Password
          </label>
          <input
            id="reset-password"
            type="password"
            className="auth-input"
            placeholder="Enter new password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            autoComplete="new-password"
          />
        </div>

        <div className="auth-field">
          <label htmlFor="reset-confirm-password" className="auth-label">
            Confirm New Password
          </label>
          <input
            id="reset-confirm-password"
            type="password"
            className="auth-input"
            placeholder="Re-enter new password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
          />
        </div>

        <button type="submit" className="auth-button" disabled={loading}>
          {loading ? 'Updating password...' : 'Reset Password'}
        </button>
      </form>

      <div className="auth-back-row">
        <Link to="/login" className="auth-link">
          ← Back to Login
        </Link>
      </div>
    </AuthSplitLayout>
  );
}

export default ResetPassword;
