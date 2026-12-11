import { NavLink } from 'react-router-dom';
import { LogOut, X } from 'lucide-react';
import logoRingIcon from '../assets/figma/logo-ring.svg';

const NAV_SECTIONS = [
  {
    label: 'Monitor',
    items: [
      { to: '/dashboard', label: 'Dashboard' },
      { to: '/sources', label: 'Sources' },
      { to: '/analysis', label: 'Anomalies' },
      { to: '/visibility-gaps', label: 'Visibility gaps' },
    ],
  },
  {
    label: 'Data',
    items: [
      { to: '/telemetry', label: 'Imports' },
      { to: '/google-drive-sync', label: 'Google Drive sync' },
      { to: '/reports', label: 'Reports' },
    ],
  },
  {
    label: 'Admin',
    items: [{ to: '/users', label: 'Users and roles' }],
  },
];

function Sidebar({ isOpen = false, onClose, onLogoutClick }) {
  return (
    <aside className={isOpen ? 'sidebar sidebar-open' : 'sidebar'}>
      <div className="sidebar-top">
        <div className="sidebar-brand">
          <div className="sidebar-brand-left">
            <div className="sidebar-brand-mark">
              <img src={logoRingIcon} alt="" width={10} height={10} aria-hidden="true" />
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
          {NAV_SECTIONS.map((section) => (
            <div key={section.label} className="sidebar-section">
              <p className="sidebar-section-label">{section.label}</p>
              {section.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={onClose}
                  className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
                >
                  <span>{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
      </div>

      <div className="sidebar-footer">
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
