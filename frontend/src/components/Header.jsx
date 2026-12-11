import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronDown, Menu, UserCog } from 'lucide-react';
import { getStoredUser } from '../utils/api';

function Header({ section = 'Monitor', title = 'Dashboard', isMenuOpen = false, onMenuClick }) {
  const [user, setUser] = useState(() => getStoredUser());
  const [profileOpen, setProfileOpen] = useState(false);
  const profileRef = useRef(null);

  const displayName = user?.full_name || 'SOC Analyst';
  const displayEmail = user?.email || 'No active email';
  const initial = displayName.trim().charAt(0).toUpperCase() || 'U';

  useEffect(() => {
    const syncUser = () => {
      setUser(getStoredUser());
    };

    window.addEventListener('cyberscope-user-updated', syncUser);
    return () => window.removeEventListener('cyberscope-user-updated', syncUser);
  }, []);

  useEffect(() => {
    if (!profileOpen) {
      return undefined;
    }

    const handleClickOutside = (event) => {
      if (profileRef.current && !profileRef.current.contains(event.target)) {
        setProfileOpen(false);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        setProfileOpen(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [profileOpen]);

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

      <div className="header-actions" ref={profileRef}>
        <button
          type="button"
          className="header-profile-trigger"
          onClick={() => setProfileOpen((open) => !open)}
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
                <span className="profile-dropdown-badge">Active</span>
              </div>
            </div>

            <div className="profile-dropdown-divider" />

            <Link
              to="/profile"
              className="profile-dropdown-action"
              onClick={() => setProfileOpen(false)}
            >
              <UserCog size={16} aria-hidden="true" />
              <div className="profile-dropdown-action-text">
                <span className="profile-dropdown-action-title">Manage Profile</span>
                <span className="profile-dropdown-action-sub">Edit your display name</span>
              </div>
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}

export default Header;
