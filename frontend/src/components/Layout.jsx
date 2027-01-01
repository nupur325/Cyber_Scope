import { useEffect, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import Sidebar from './Sidebar';
import Header from './Header';
import { apiRequest, clearAuthSession, getRefreshToken } from '../utils/api';

const ROUTE_META = {
  '/dashboard': { section: 'Monitor', title: 'Home' },
  '/sources': { section: 'Monitor', title: 'Telemetry Sources' },
  '/telemetry': { section: 'Data', title: 'Data Ingestion' },
  '/imports': { section: 'Data', title: 'Data Ingestion' },
  '/google-drive-sync': { section: 'Data', title: 'Data Ingestion' },
  '/analysis': { section: 'Analyze', title: 'Quality Analysis' },
  '/anomalies': { section: 'Analyze', title: 'Anomaly & Visibility' },
  '/visibility-gaps': { section: 'Analyze', title: 'Anomaly & Visibility' },
  '/reports': { section: 'Data', title: 'Reports' },
  '/users': { section: 'Admin', title: 'User Management' },
  '/org-admins': { section: 'Admin', title: 'Org & Admins' },
  '/super-admin': { section: 'Admin', title: 'Org & Admins' },
  '/profile': { section: 'Account', title: 'Settings' },
};

function Layout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [logoutModalOpen, setLogoutModalOpen] = useState(false);

  useEffect(() => {
    if (!sidebarOpen && !logoutModalOpen) {
      return undefined;
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        if (logoutModalOpen) {
          setLogoutModalOpen(false);
        } else {
          setSidebarOpen(false);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [sidebarOpen, logoutModalOpen]);

  const handleConfirmLogout = () => {
    const refreshToken = getRefreshToken();
    setLogoutModalOpen(false);
    clearAuthSession();
    if (refreshToken) {
      apiRequest('/api/auth/logout', {
        method: 'POST',
        body: { refresh_token: refreshToken },
        skipRefresh: true,
      }).catch(() => {});
    }
    navigate('/login', {
      replace: true,
      state: { successMessage: 'You have been logged out successfully.' },
    });
  };

  const meta = ROUTE_META[location.pathname] || {
    section: 'Monitor',
    title: 'Dashboard',
  };

  return (
    <div className="app-layout">
      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <Sidebar
        isOpen={sidebarOpen}
        isCollapsed={sidebarCollapsed}
        onClose={() => setSidebarOpen(false)}
        onLogoutClick={() => setLogoutModalOpen(true)}
      />

      <div className="main-section">
        <Header
          section={meta.section}
          title={meta.title}
          isMenuOpen={sidebarOpen}
          onMenuClick={() => setSidebarOpen((prev) => !prev)}
          onToggleCollapse={() => setSidebarCollapsed((prev) => !prev)}
          globalSearch={globalSearch}
          onGlobalSearchChange={setGlobalSearch}
        />

        <main className="page-content">
          <Outlet context={{ globalSearch, setGlobalSearch }} />
        </main>
      </div>

      {logoutModalOpen && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => setLogoutModalOpen(false)}
        >
          <div
            className="confirm-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-dialog-title"
            aria-describedby="logout-dialog-desc"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="confirm-modal-header">
              <span className="confirm-modal-icon" aria-hidden="true">
                <AlertTriangle size={20} />
              </span>
              <h2 id="logout-dialog-title" className="confirm-modal-title">
                Confirm Logout
              </h2>
            </div>

            <p id="logout-dialog-desc" className="confirm-modal-desc">
              Are you sure you want to log out of CyberScope? You will need to sign in again to
              access your dashboard.
            </p>

            <div className="confirm-modal-actions">
              <button
                type="button"
                className="confirm-modal-cancel"
                onClick={() => setLogoutModalOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="confirm-modal-confirm"
                onClick={handleConfirmLogout}
              >
                Yes, Logout
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default Layout;
