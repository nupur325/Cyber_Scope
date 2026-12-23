import { useEffect, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ChevronRight,
  CloudUpload,
  Database,
  FileText,
  Home,
  LogOut,
  Settings,
  Shield,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { getStoredUser, getUserRole, hasPermission } from '../utils/api';

const NAV_ITEMS = [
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
    to: '/users',
    label: 'User Management',
    icon: Users,
    requiredPerm: 'admin_control',
    tenantOnly: true,
    hasChevron: true,
    matchPaths: ['/users'],
  },
  {
    to: '/org-admins',
    label: 'Org & Admins',
    icon: ShieldCheck,
    superAdminOnly: true,
    matchPaths: ['/org-admins', '/super-admin'],
  },
];

function Sidebar({ isOpen = false, onClose, onLogoutClick }) {
  const location = useLocation();
  const [user, setUser] = useState(() => getStoredUser());

  useEffect(() => {
    const syncUser = () => setUser(getStoredUser());
    window.addEventListener('cyberscope-user-updated', syncUser);
    return () => window.removeEventListener('cyberscope-user-updated', syncUser);
  }, []);

  const userRole = getUserRole(user);
  const visibleItems = NAV_ITEMS.filter((item) => {
    if (item.superAdminOnly && userRole !== 'super_admin') {
      return false;
    }
    if (item.tenantOnly && userRole === 'super_admin') {
      return false;
    }
    return !item.requiredPerm || hasPermission(item.requiredPerm, user);
  });

  return (
    <aside className={isOpen ? 'sidebar sidebar-open' : 'sidebar'}>
      <div className="sidebar-top">
        <div className="sidebar-brand">
          <div className="sidebar-brand-left">
            <div className="sidebar-brand-mark" aria-hidden="true">
              <Shield size={18} fill="#1f6feb" stroke="#60a5fa" strokeWidth={2} />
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
          {visibleItems.map((item) => {
            const Icon = item.icon;
            const isItemActive = item.matchPaths.includes(location.pathname);

            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={onClose}
                className={isItemActive ? 'nav-link active' : 'nav-link'}
              >
                <span className="nav-link-content">
                  <Icon size={18} className="nav-link-icon" aria-hidden="true" />
                  <span>{item.label}</span>
                </span>
                {item.hasChevron && (
                  <ChevronRight size={15} className="nav-link-chevron" aria-hidden="true" />
                )}
              </NavLink>
            );
          })}
        </nav>
      </div>

      <div className="sidebar-footer">
        <NavLink
          to="/profile"
          onClick={onClose}
          className={({ isActive }) =>
            isActive ? 'nav-link nav-link-settings active' : 'nav-link nav-link-settings'
          }
        >
          <span className="nav-link-content">
            <Settings size={18} className="nav-link-icon" aria-hidden="true" />
            <span>Settings</span>
          </span>
        </NavLink>

        <button
          type="button"
          className="sidebar-logout-btn"
          onClick={() => {
            onClose?.();
            onLogoutClick?.();
          }}
        >
          <LogOut size={16} aria-hidden="true" />
          <span>Logout</span>
        </button>
      </div>
    </aside>
  );
}

export default Sidebar;
