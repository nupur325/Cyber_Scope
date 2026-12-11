import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import AuthSplitLayout from '../components/AuthSplitLayout';
import { apiRequest, getUtf8ByteLength, isValidEmail } from '../utils/api';

const MAX_BCRYPT_BYTES = 72;

function Register() {
  const navigate = useNavigate();
  const redirectTimerRef = useRef(null);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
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

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName || !trimmedEmail || !password || !confirmPassword) {
      setError('All fields are required.');
      return;
    }

    if (!isValidEmail(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }

    if (password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    if (getUtf8ByteLength(password) > MAX_BCRYPT_BYTES) {
      setError('Password cannot exceed 72 bytes.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      await apiRequest('/api/auth/register', {
        method: 'POST',
        body: {
          full_name: trimmedName,
          email: trimmedEmail,
          password,
          confirm_password: confirmPassword,
        },
      });

      setSuccess('Registration successful! Redirecting to login...');
      redirectTimerRef.current = setTimeout(() => {
        navigate('/login', {
          state: { successMessage: 'Registration successful! Please sign in.' },
        });
      }, 1000);
    } catch (err) {
      setError(err.message || 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthSplitLayout showTagline>
      <h2 className="auth-title">Create account</h2>
      <p className="auth-subtitle">Register your CyberScope account</p>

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
          <label htmlFor="register-name" className="auth-label">
            Full Name
          </label>
          <input
            id="register-name"
            type="text"
            className="auth-input"
            placeholder="Enter your full name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            autoComplete="name"
          />
        </div>

        <div className="auth-field">
          <label htmlFor="register-email" className="auth-label">
            Company Email address
          </label>
          <input
            id="register-email"
            type="email"
            className="auth-input"
            placeholder="Enter your email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
        </div>

        <div className="auth-field">
          <label htmlFor="register-password" className="auth-label">
            Password
          </label>
          <input
            id="register-password"
            type="password"
            className="auth-input"
            placeholder="Minimum 6 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="new-password"
          />
        </div>

        <div className="auth-field">
          <label htmlFor="register-confirm-password" className="auth-label">
            Confirm Password
          </label>
          <input
            id="register-confirm-password"
            type="password"
            className="auth-input"
            placeholder="Re-enter your password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            autoComplete="new-password"
          />
        </div>

        <button type="submit" className="auth-button" disabled={loading}>
          {loading ? 'Creating account...' : 'Register'}
        </button>
      </form>

      <p className="auth-footer">
        Already have an account?{' '}
        <Link to="/login" className="auth-link">
          Sign In
        </Link>
      </p>
    </AuthSplitLayout>
  );
}

export default Register;
