import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from './Sidebar';
import Header from './Header';

const ROUTE_META = {
  '/dashboard': { section: 'Monitor', title: 'Dashboard' },
  '/sources': { section: 'Monitor', title: 'Sources' },
  '/analysis': { section: 'Monitor', title: 'Anomalies' },
  '/anomalies': { section: 'Monitor', title: 'Anomalies' },
  '/visibility-gaps': { section: 'Monitor', title: 'Visibility gaps' },
  '/telemetry': { section: 'Data', title: 'Imports' },
  '/imports': { section: 'Data', title: 'Imports' },
  '/google-drive-sync': { section: 'Data', title: 'Google Drive sync' },
  '/reports': { section: 'Data', title: 'Reports' },
  '/users': { section: 'Admin', title: 'Users and roles' },
};

function Layout() {
  const location = useLocation();

  const meta = ROUTE_META[location.pathname] || {
    section: 'Monitor',
    title: 'Dashboard',
  };

  return (
    <div className="app-layout">
      <Sidebar />

      <div className="main-section">
        <Header section={meta.section} title={meta.title} />

        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default Layout;
