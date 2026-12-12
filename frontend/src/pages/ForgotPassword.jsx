import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthSplitLayout from '../components/AuthSplitLayout';
import { apiRequest, isValidEmail } from '../utils/api';

function ForgotPassword() {
  const navigate = useNavigate();

  const [step, setStep] = useState('email'); // 'email' | 'otp'
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpChallenge, setOtpChallenge] = useState('');
  const [devOtp, setDevOtp] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [loading, setLoading] = useState(false);

  const requestOtpForEmail = async (targetEmail) => {
    const data = await apiRequest('/api/auth/forgot-password', {
      method: 'POST',
      body: { email: targetEmail },
    });

    setOtpChallenge(data.otp_challenge || '');
    setDevOtp(data.dev_otp || '');
    setSuccess(
      data.message || `A 6-digit OTP has been sent to ${targetEmail}.`,
    );
    setStep('otp');
  };

  const handleRequestOtp = async (e) => {
    e.preventDefault();
    setError('');
    setSuccess('');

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
      await requestOtpForEmail(trimmedEmail);
    } catch (err) {
      setError(err.message || 'Could not send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendOtp = async () => {
    setError('');
    setSuccess('');
    setLoading(true);
    try {
      setOtp('');
      await requestOtpForEmail(email.trim());
    } catch (err) {
      setError(err.message || 'Could not resend OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setError('');

    const cleanOtp = otp.trim();
    if (!/^\d{6}$/.test(cleanOtp)) {
      setError('Please enter the 6-digit numeric OTP.');
      return;
    }

    setLoading(true);
    try {
      const data = await apiRequest('/api/auth/verify-reset-otp', {
        method: 'POST',
        body: {
          email: email.trim(),
          otp: cleanOtp,
          otp_challenge: otpChallenge,
        },
      });

      if (!data?.reset_token) {
        setError('Verification succeeded, but reset token was missing.');
        return;
      }

      navigate(`/reset-password?token=${encodeURIComponent(data.reset_token)}`);
    } catch (err) {
      setError(err.message || 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthSplitLayout showTagline={false}>
      <h2 className="auth-title auth-title-accent">
        {step === 'email' ? 'Forgot your password?' : 'Enter Email OTP'}
      </h2>
      <p className="auth-subtitle">
        {step === 'email'
          ? "Enter your company registered email address. We'll send a 6-digit OTP to your email."
          : `Enter the 6-digit OTP sent to ${email.trim()} to continue resetting your password.`}
      </p>

      {error && (
        <div className="auth-alert auth-alert-error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="auth-alert auth-alert-success" role="status">
          <div>{success}</div>
          {devOtp && (
            <div className="auth-dev-otp-box">
              SMTP Preview Mode — Your test OTP is: <strong>{devOtp}</strong>
            </div>
          )}
        </div>
      )}

      {step === 'email' ? (
        <form className="auth-form" onSubmit={handleRequestOtp}>
          <div className="auth-field">
            <label htmlFor="forgot-email" className="auth-label">
              Company Email address
            </label>
            <input
              id="forgot-email"
              type="email"
              className="auth-input"
              placeholder="Enter your registered email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />
          </div>

          <button type="submit" className="auth-button" disabled={loading}>
            {loading ? 'Sending OTP...' : 'Send OTP to Email'}
          </button>
        </form>
      ) : (
        <form className="auth-form" onSubmit={handleVerifyOtp}>
          <div className="auth-field">
            <label htmlFor="forgot-otp" className="auth-label">
              6-Digit OTP Code
            </label>
            <input
              id="forgot-otp"
              type="text"
              inputMode="numeric"
              maxLength={6}
              className="auth-input auth-otp-input"
              placeholder="000000"
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              autoComplete="one-time-code"
            />
          </div>

          <div className="auth-otp-actions">
            <button
              type="button"
              className="auth-text-btn"
              disabled={loading}
              onClick={handleResendOtp}
            >
              Resend OTP
            </button>

            <button
              type="button"
              className="auth-text-btn"
              disabled={loading}
              onClick={() => {
                setStep('email');
                setOtp('');
                setOtpChallenge('');
                setDevOtp('');
                setError('');
                setSuccess('');
              }}
            >
              Change email
            </button>
          </div>

          <button type="submit" className="auth-button" disabled={loading}>
            {loading ? 'Verifying OTP...' : 'Verify OTP & Continue'}
          </button>
        </form>
      )}

      <div className="auth-back-row">
        <Link to="/login" className="auth-link">
          ← Back to Login
        </Link>
      </div>
    </AuthSplitLayout>
  );
}

export default ForgotPassword;
