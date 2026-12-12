import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AuthSplitLayout from '../components/AuthSplitLayout';
import { apiRequest } from '../utils/api';

function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const token = (searchParams.get('token') || '').trim();

  const [status, setStatus] = useState(token ? 'verifying' : 'error');
  const [message, setMessage] = useState(
    token ? 'Verifying your email confirmation link...' : 'Email confirmation token is missing.',
  );

  useEffect(() => {
    if (!token) {
      return undefined;
    }

    let cancelled = false;
    apiRequest(`/api/auth/verify-email?token=${encodeURIComponent(token)}`)
      .then((data) => {
        if (cancelled) return;
        setStatus('success');
        setMessage(data?.message || 'Email confirmed successfully! You can now sign in.');
      })
      .catch((err) => {
        if (cancelled) return;
        setStatus('error');
        setMessage(err.message || 'Verification link is invalid or expired.');
      });

    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <AuthSplitLayout showTagline>
      <h2 className="auth-title">Email Verification</h2>
      <p className="auth-subtitle">Confirming your CyberScope account setup</p>

      {status === 'verifying' && (
        <div className="auth-alert auth-alert-success" role="status">
          {message}
        </div>
      )}

      {status === 'success' && (
        <div className="auth-alert auth-alert-success" role="status">
          {message}
        </div>
      )}

      {status === 'error' && (
        <div className="auth-alert auth-alert-error" role="alert">
          {message}
        </div>
      )}

      <div style={{ marginTop: '20px' }}>
        <Link to="/login" className="auth-button" style={{ display: 'inline-flex', justifyContent: 'center', alignItems: 'center', width: '100%' }}>
          Go to Sign In
        </Link>
      </div>
    </AuthSplitLayout>
  );
}

export default VerifyEmail;
