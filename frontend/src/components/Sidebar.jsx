import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  CloudUpload,
  Database,
  FileText,
  Home,
  LogOut,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { getStoredUser, getUserRole, hasPermission } from '../utils/api';

const MONITOR_ITEMS = [
  { to: '/dashboard', label: 'Home', icon: Home, tenantOnly: true, matchPaths: ['/dashboard'] },
  {
    to: '/sources',
    label: 'Telemetry Sources',
    icon: Database,
    requiredPerm: 'view_logs',
    tenantOnly: true,
    matchPaths: ['/sources'],
  },
  {
    to: '/telemetry',
    label: 'Data Ingestion',
    icon: CloudUpload,
    requiredPerm: 'view_logs',
    tenantOnly: true,
    matchPaths: ['/telemetry', '/imports', '/google-drive-sync'],
  },
  {
    to: '/analysis',
    label: 'Quality Analysis',
    icon: Activity,
    requiredPerm: 'view_logs',
    tenantOnly: true,
    matchPaths: ['/analysis'],
  },
  {
    to: '/anomalies',
    label: 'Anomaly & Visibility',
    icon: AlertTriangle,
    requiredPerm: 'view_logs',
    tenantOnly: true,
    matchPaths: ['/anomalies', '/visibility-gaps'],
  },
  {
    to: '/reports',
    label: 'Reports',
    icon: FileText,
    requiredPerm: 'view_logs',
    tenantOnly: true,
    matchPaths: ['/reports'],
  },
  {
    to: '/org-admins',
    label: 'Org & Admins',
    icon: ShieldCheck,
    superAdminOnly: true,
    matchPaths: ['/org-admins', '/super-admin'],
  },
];

const MANAGEMENT_ITEMS = [
  {
    to: '/users',
    label: 'User Management',
    icon: Users,
    requiredPerm: 'admin_control',
    tenantOnly: true,
    matchPaths: ['/users'],
  },
  {
    to: '/profile',
    label: 'Settings',
    icon: Settings,
    matchPaths: ['/profile'],
  },
];

function CyberScopeLogoMark() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="csShieldGrad" x1="4" y1="3" x2="28" y2="29" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3b82f6" />
          <stop offset="100%" stopColor="#1456d4" />
        </linearGradient>
      </defs>
      <path
        d="M16 2.5L5.5 6.8v7.7c0 6.8 4.4 13 10.5 15 6.1-2 10.5-8.2 10.5-15V6.8L16 2.5z"
        fill="url(#csShieldGrad)"
        stroke="#60a5fa"
        strokeWidth="1.2"
      />
      <path
        d="M9.5 16h3.2l2.1-4.8 2.6 9.1 2-4.3h3.1"
        stroke="#ffffff"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Sidebar({ isOpen = false, isCollapsed = false, onClose, onLogoutClick }) {
  const location = useLocation();
  const [user, setUser] = useState(() => getStoredUser());

  useEffect(() => {
    const syncUser = () => setUser(getStoredUser());
    window.addEventListener('cyberscope-user-updated', syncUser);
    return () => window.removeEventListener('cyberscope-user-updated', syncUser);
  }, []);

  const userRole = getUserRole(user);
  const filterItems = (items) =>
    items.filter((item) => {
      if (item.superAdminOnly && userRole !== 'super_admin') return false;
      if (item.tenantOnly && userRole === 'super_admin') return false;
      return !item.requiredPerm || hasPermission(item.requiredPerm, user);
    });

  const visibleMonitor = filterItems(MONITOR_ITEMS);
  const visibleManagement = filterItems(MANAGEMENT_ITEMS);

  const asideClasses = [
    'sidebar',
    isOpen ? 'sidebar-open' : '',
    isCollapsed ? 'sidebar-collapsed' : '',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <aside className={asideClasses}>
      {/* Decorative glowing blue wave at bottom of sidebar */}
      <svg
        className="sidebar-wave-bg"
        viewBox="0 0 240 180"
        fill="none"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id="csWaveA" x1="0" y1="60" x2="240" y2="140" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0.0" />
            <stop offset="45%" stopColor="#2563eb" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.08" />
          </linearGradient>
          <linearGradient id="csWaveB" x1="0" y1="110" x2="240" y2="90" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.18" />
            <stop offset="50%" stopColor="#1d4ed8" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#1e40af" stopOpacity="0.0" />
          </linearGradient>
        </defs>
        <path
          d="M-10 130 C45 60, 105 165, 165 95 C200 55, 225 75, 250 58 L250 185 L-10 185 Z"
          fill="url(#csWaveA)"
        />
        <path
          d="M-10 108 C50 155, 115 62, 180 120 C210 145, 232 105, 250 96"
          stroke="url(#csWaveB)"
          strokeWidth="1.8"
        />
        <path
          d="M-10 122 C40 82, 102 152, 168 92 C205 60, 228 84, 250 74"
          stroke="rgba(96, 165, 250, 0.25)"
          strokeWidth="1.2"
        />
        <path
          d="M-10 136 C60 110, 118 164, 188 104 C216 80, 234 98, 250 92"
          stroke="rgba(59, 130, 246, 0.18)"
          strokeWidth="1"
        />
      </svg>

      <div className="sidebar-top">
        <div className="sidebar-brand">
          <div className="sidebar-brand-left">
            <div className="sidebar-brand-mark" aria-hidden="true">
              <CyberScopeLogoMark />
            </div>
            <h2 className="sidebar-brand-title">CyberScope</h2>
          </div>

          <button
            type="button"
            className="sidebar-close-btn"
            onClick={onClose}
            aria-label="Close navigation menu"
          >
            <X size={18} />
          </button>
        </div>

        <nav className="sidebar-nav" aria-label="Main navigation">
          <div className="sidebar-section-label">
            {userRole === 'super_admin' ? 'PLATFORM' : 'MONITOR'}
          </div>
          {visibleMonitor.map((item) => {
            const Icon = item.icon;
            const isItemActive = item.matchPaths.includes(location.pathname);

            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onClose}
                title={isCollapsed ? item.label : undefined}
                className={isItemActive ? 'nav-link active' : 'nav-link'}
              >
                <span className="nav-link-content">
                  <Icon size={17} className="nav-link-icon" aria-hidden="true" />
                  <span className="nav-link-label">{item.label}</span>
                </span>
              </NavLink>
            );
          })}

          {visibleManagement.length > 0 && (
            <>
              <div className="sidebar-section-label sidebar-section-spaced">MANAGEMENT</div>
              {visibleManagement.map((item) => {
                const Icon = item.icon;
                const isItemActive = item.matchPaths.includes(location.pathname);

                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={onClose}
                    title={isCollapsed ? item.label : undefined}
                    className={isItemActive ? 'nav-link active' : 'nav-link'}
                  >
                    <span className="nav-link-content">
                      <Icon size={17} className="nav-link-icon" aria-hidden="true" />
                      <span className="nav-link-label">{item.label}</span>
                    </span>
                  </NavLink>
                );
              })}
            </>
          )}
        </nav>
      </div>

      <div className="sidebar-footer">
        <button
          type="button"
          className="sidebar-logout-btn"
          title={isCollapsed ? 'Log out' : undefined}
          onClick={() => {
            onClose?.();
            onLogoutClick?.();
          }}
        >
          <LogOut size={16} aria-hidden="true" />
          <span className="nav-link-label">Log out</span>
        </button>
      </div>
    </aside>
  );
}

export default Sidebar;
