import { Link, useNavigate } from 'react-router-dom';

function getStoredUser() {
  try {
    const raw = localStorage.getItem('user');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function Header({ section = 'Monitor', title = 'Dashboard' }) {
  const navigate = useNavigate();
  const token = localStorage.getItem('token');
  const user = getStoredUser();

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    navigate('/login');
  };

  return (
    <header className="header">
      <div className="header-breadcrumb">
        <span className="header-breadcrumb-section">{section} /</span>
        <span className="header-breadcrumb-page">{title}</span>
      </div>

      <div className="header-actions">
        <span className="header-user">
          {user?.full_name ? user.full_name : 'SOC Analyst'}
        </span>

        {token ? (
          <button type="button" className="header-auth-btn" onClick={handleLogout}>
            Logout
          </button>
        ) : (
          <Link to="/login" className="header-auth-btn">
            Login
          </Link>
        )}
      </div>
    </header>
  );
}

export default Header;
