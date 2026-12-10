import { NavLink } from 'react-router-dom';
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

function Sidebar() {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="sidebar-brand-mark">
          <img src={logoRingIcon} alt="" width={10} height={10} aria-hidden="true" />
        </div>
        <h2 className="sidebar-brand-title">CyberScope</h2>
      </div>

      <nav className="sidebar-nav" aria-label="Main navigation">
        {NAV_SECTIONS.map((section) => (
          <div key={section.label} className="sidebar-section">
            <p className="sidebar-section-label">{section.label}</p>
            {section.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
              >
                <span>{item.label}</span>
              </NavLink>
            ))}
          </div>
        ))}
      </nav>
    </aside>
  );
}

export default Sidebar;
