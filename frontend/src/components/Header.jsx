import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, ChevronDown, Menu, ShieldCheck, UserCog } from 'lucide-react';
import { formatRoleLabel, getStoredUser, getUserRole } from '../utils/api';

const INITIAL_NOTIFICATIONS = [
  {
    id: 1,
    title: '2.1% missing event_id detected',
    detail: 'Windows Server telemetry batch flagged during quality analysis.',
    time: '12 min ago',
  },
  {
    id: 2,
    title: 'Telemetry ingestion ready',
    detail: 'CSV & JSON validation engine and Google Drive sync are active.',
    time: '1 hour ago',
  },
];

function Header({ section = 'Monitor', title = 'Home', isMenuOpen = false, onMenuClick }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [profileOpen, setProfileOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(INITIAL_NOTIFICATIONS.length);
  const actionsRef = useRef(null);

  const isSuperAdmin = getUserRole(user) === 'super_admin';
  const displayName = user?.full_name || 'SOC Analyst';
  const displayEmail = user?.email || 'No active email';
  const roleLabel = formatRoleLabel(getUserRole(user));
  const initial = displayName.trim().charAt(0).toUpperCase() || 'U';

  useEffect(() => {
    const syncUser = () => {
      setUser(getStoredUser());
    };

    window.addEventListener('cyberscope-user-updated', syncUser);
    return () => window.removeEventListener('cyberscope-user-updated', syncUser);
  }, []);

  useEffect(() => {
    if (!profileOpen && !notificationsOpen) {
      return undefined;
    }

    const handleClickOutside = (event) => {
      if (actionsRef.current && !actionsRef.current.contains(event.target)) {
        setProfileOpen(false);
        setNotificationsOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setProfileOpen(false);
        setNotificationsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileOpen, notificationsOpen]);

  return (
    <header className="header">
      <div className="header-left">
        <button
          type="button"
          className="mobile-menu-btn"
          onClick={onMenuClick}
          aria-label="Toggle navigation menu"
          aria-expanded={isMenuOpen}
        >
          <Menu size={20} />
        </button>

        <div className="header-breadcrumb">
          <span className="header-breadcrumb-section">{section} /</span>
          <span className="header-breadcrumb-page">{title}</span>
        </div>
      </div>

      <div className="header-actions" ref={actionsRef}>
        {!isSuperAdmin && (
          <div className="header-notif-wrap">
            <button
              type="button"
              className="header-notif-btn"
              onClick={() => {
                setProfileOpen(false);
                setNotificationsOpen((open) => !open);
                setUnreadCount(0);
              }}
              aria-expanded={notificationsOpen}
              aria-haspopup="dialog"
              aria-label="View notifications"
            >
              <Bell size={18} aria-hidden="true" />
              {unreadCount > 0 && <span className="header-notif-dot" aria-hidden="true" />}
            </button>

            {notificationsOpen && (
              <div className="header-notif-dropdown" role="dialog" aria-label="Notifications">
                <div className="header-notif-title">Notifications</div>
                <div className="header-notif-list">
                  {INITIAL_NOTIFICATIONS.map((item) => (
                    <div key={item.id} className="header-notif-item">
                      <div className="header-notif-item-title">{item.title}</div>
                      <div className="header-notif-item-desc">{item.detail}</div>
                      <div className="header-notif-item-time">{item.time}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {!isSuperAdmin && <span className="header-divider" aria-hidden="true" />}

        <button
          type="button"
          className="header-profile-trigger"
          onClick={() => {
            setNotificationsOpen(false);
            setProfileOpen((open) => !open);
          }}
          aria-expanded={profileOpen}
          aria-haspopup="dialog"
          aria-label="View active account profile"
        >
          <span className="header-avatar-sm" aria-hidden="true">
            {initial}
          </span>
          <span className="header-user">{displayName}</span>
          <ChevronDown size={14} className="header-profile-chevron" aria-hidden="true" />
        </button>

        {profileOpen && (
          <div className="header-profile-dropdown" role="dialog" aria-label="Account profile">
            <div className="profile-dropdown-top">
              <div className="profile-dropdown-avatar" aria-hidden="true">
                {initial}
              </div>
              <div className="profile-dropdown-info">
                <div className="profile-dropdown-name">{displayName}</div>
                <div className="profile-dropdown-email">{displayEmail}</div>
                <span className="profile-dropdown-badge">{roleLabel} • Active</span>
              </div>
            </div>

            <div className="profile-dropdown-divider" />

            {getUserRole(user) === 'super_admin' && (
              <Link
                to="/org-admins"
                className="profile-dropdown-action"
                onClick={() => setProfileOpen(false)}
              >
                <ShieldCheck size={16} aria-hidden="true" />
                <div className="profile-dropdown-action-text">
                  <span className="profile-dropdown-action-title">Org &amp; Admins</span>
                  <span className="profile-dropdown-action-sub">Provision Admins &amp; global rules</span>
                </div>
              </Link>
            )}

            <Link
              to="/profile"
              className="profile-dropdown-action"
              onClick={() => setProfileOpen(false)}
            >
              <UserCog size={16} aria-hidden="true" />
              <div className="profile-dropdown-action-text">
                <span className="profile-dropdown-action-title">Manage Profile</span>
                <span className="profile-dropdown-action-sub">Edit your display name &amp; settings</span>
              </div>
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}

export default Header;
