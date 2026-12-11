import { useState } from 'react';
import { Link } from 'react-router-dom';
import AuthSplitLayout from '../components/AuthSplitLayout';
import { apiRequest, isValidEmail } from '../utils/api';

function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setResetToken('');

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Please enter your registered email address.');
      return;
    }

    if (!isValidEmail(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/forgot-password', {
        method: 'POST',
        body: { email: trimmedEmail },
      });

      setSuccess(data.message || 'Password reset link generated.');
      if (data.reset_token) {
        setResetToken(data.reset_token);
      }
    } catch (err) {
      setError(err.message || 'Could not process reset request.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthSplitLayout showTagline={false}>
      <h2 className="auth-title auth-title-accent">Forgot your password?</h2>
      <p className="auth-subtitle">
        Enter your company registered Email address. We&apos;ll send you a password reset link.
      </p>

      {error && (
        <div className="auth-alert auth-alert-error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="auth-alert auth-alert-success" role="status">
          <div>{success}</div>
          {resetToken && (
            <div className="auth-reset-link-wrap">
              <Link
                to={`/reset-password?token=${encodeURIComponent(resetToken)}`}
                className="auth-link"
              >
                Open Reset Password page →
              </Link>
            </div>
          )}
        </div>
      )}

      <form className="auth-form" onSubmit={handleSubmit}>
        <div className="auth-field">
          <label htmlFor="forgot-email" className="auth-label">
            Enter Company address
          </label>
          <input
            id="forgot-email"
            type="email"
            className="auth-input"
            placeholder="Enter your email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
        </div>

        <button type="submit" className="auth-button" disabled={loading}>
          {loading ? 'Sending...' : 'Send Reset Link'}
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

export default ForgotPassword;
