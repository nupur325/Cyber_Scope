
import { Bell, UserRound } from "lucide-react";

function Header({ title }) {
  return (
    <header className="header">
      <div className="header-title">
        <h1>{title}</h1>
      </div>

      <div className="header-actions">
        <button className="icon-button" aria-label="Notifications">
          <Bell size={20} />
        </button>

        <div className="user-profile">
          <div className="user-avatar">
            <UserRound size={18} />
          </div>

          <div className="user-info">
            <span className="user-name">User</span>
            <span className="user-role">SOC Analyst</span>
          </div>
        </div>
      </div>
    </header>
  );
}

export default Header;