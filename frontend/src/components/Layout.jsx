
import { Outlet, useLocation } from "react-router-dom";
import Sidebar from "./Sidebar";
import Header from "./Header";

function Layout() {
  const location = useLocation();

  const pageTitles = {
    "/dashboard": "Dashboard",
    "/telemetry": "Telemetry Upload",
    "/sources": "Telemetry Sources",
    "/analysis": "Analysis",
    "/reports": "Reports"
  };

  const title = pageTitles[location.pathname] || "Dashboard";

  return (
    <div className="app-layout">
      <Sidebar />

      <div className="main-section">
        <Header title={title} />

        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default Layout;
