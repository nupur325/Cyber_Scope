import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:8000';
const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.72-2.45 1.16-4.22 1.16-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.2 7.2 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.02 14.01c-.25-.72-.39-1.49-.39-2.29s.14-1.57.39-2.29V6.29H1.01A11.98 11.98 0 0 0 0 11.72c0 1.94.46 3.77 1.01 5.43l4.01-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.79 0 3.4.62 4.67 1.83l3.5-3.5C18.07 1.19 15.3 0 12 0 7.2 0 3.05 2.8 1.01 6.29l4.01 3.14C6 6.94 8.75 4.75 12 4.75Z"
      />
    </svg>
  );
}

function GoogleAuthButton({ onError, disabled = false }) {
  const navigate = useNavigate();
  const googleButtonRef = useRef(null);
  const [submitting, setSubmitting] = useState(false);
  const [gsiReady, setGsiReady] = useState(false);

  const handleCredential = useCallback(
    async (response) => {
      if (!response?.credential) {
        onError?.('Google Sign-In did not return a credential.');
        return;
      }

      onError?.('');
      setSubmitting(true);
      try {
        const res = await fetch(`${API_BASE_URL}/api/auth/google`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ credential: response.credential }),
        });

        const data = await res.json();
        if (!res.ok) {
          onError?.(data.detail || 'Google Sign-In failed.');
          return;
        }

        localStorage.setItem('token', data.access_token);
        localStorage.setItem('user', JSON.stringify(data.user));
        navigate('/dashboard');
      } catch {
        onError?.('Unable to connect to the server. Make sure the backend is running.');
      } finally {
        setSubmitting(false);
      }
    },
    [navigate, onError],
  );

  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) {
      return undefined;
    }

    const initGoogle = () => {
      if (!window.google?.accounts?.id || !googleButtonRef.current) {
        return;
      }

      const containerWidth = googleButtonRef.current.parentElement?.offsetWidth || 352;

      window.google.accounts.id.initialize({
        client_id: GOOGLE_CLIENT_ID,
        callback: handleCredential,
      });

      // Keep googleButtonRef empty of React children so Google's DOM edits never conflict with React
      googleButtonRef.current.innerHTML = '';
      window.google.accounts.id.renderButton(googleButtonRef.current, {
        theme: 'filled_black',
        size: 'large',
        text: 'signin_with',
        width: containerWidth,
      });
      setGsiReady(true);
    };

    const handleScriptError = () => {
      onError?.('Could not load Google Sign-In script. Check your network or browser blocker.');
    };

    if (window.google?.accounts?.id) {
      initGoogle();
      return undefined;
    }

    const existingScript = document.querySelector('script[data-google-gsi="true"]');
    if (existingScript) {
      existingScript.addEventListener('load', initGoogle);
      existingScript.addEventListener('error', handleScriptError);
      return () => {
        existingScript.removeEventListener('load', initGoogle);
        existingScript.removeEventListener('error', handleScriptError);
      };
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.googleGsi = 'true';
    script.addEventListener('load', initGoogle);
    script.addEventListener('error', handleScriptError);
    document.head.appendChild(script);

    return () => {
      script.removeEventListener('load', initGoogle);
      script.removeEventListener('error', handleScriptError);
    };
  }, [handleCredential, onError]);

  const handleFallbackClick = () => {
    onError?.(
      'Google Sign-In is not configured yet. Add VITE_GOOGLE_CLIENT_ID to frontend/.env and GOOGLE_CLIENT_ID to backend/.env.',
    );
  };

  return (
    <div className="auth-google-section">
      <div className="auth-divider">
        <span>or</span>
      </div>

      {GOOGLE_CLIENT_ID ? (
        <div className="auth-google-slot">
          {!gsiReady && (
            <button type="button" className="auth-google-btn" disabled>
              <GoogleIcon />
              <span>Log in with Google</span>
            </button>
          )}
          <div
            ref={googleButtonRef}
            style={{ display: gsiReady ? 'flex' : 'none', justifyContent: 'center', width: '100%' }}
          />
        </div>
      ) : (
        <button
          type="button"
          className="auth-google-btn"
          onClick={handleFallbackClick}
          disabled={disabled || submitting}
        >
          <GoogleIcon />
          <span>{submitting ? 'Signing in with Google...' : 'Log in with Google'}</span>
        </button>
      )}
    </div>
  );
}

export default GoogleAuthButton;
