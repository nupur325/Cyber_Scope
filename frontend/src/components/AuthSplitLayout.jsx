import '../styles/auth.css';

function AuthSplitLayout({ showTagline = true, children }) {
  return (
    <div className="auth-split-page">
      <aside className="auth-brand-panel">
        <h1 className="auth-brand-title">CyberScope</h1>
        {showTagline && (
          <>
            <p className="auth-brand-tagline">
              Security Telemetry Health &amp; Visibility Analytics
            </p>
            <p className="auth-brand-description">
              Monitor telemetry health and identify security visibility gaps.
            </p>
          </>
        )}
      </aside>

      <main className="auth-form-panel">
        <div className="auth-form-box">{children}</div>
      </main>
    </div>
  );
}

export default AuthSplitLayout;
