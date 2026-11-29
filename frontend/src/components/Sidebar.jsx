
import { NavLink } from "react-router-dom";
import {
  LayoutDashboard,
  Database,
  FileUp,
  Activity,
  FileText
} from "lucide-react";

function Sidebar() {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <h2>CyberScope</h2>
        <p>Security Visibility</p>
      </div>

      <nav className="sidebar-nav">
        <NavLink to="/dashboard" className="nav-link">
          <LayoutDashboard size={20} />
          <span>Dashboard</span>
        </NavLink>

        <NavLink to="/telemetry" className="nav-link">
          <FileUp size={20} />
          <span>Telemetry Upload</span>
        </NavLink>

        <NavLink to="/sources" className="nav-link">
          <Database size={20} />
          <span>Telemetry Sources</span>
        </NavLink>

        <NavLink to="/analysis" className="nav-link">
          <Activity size={20} />
          <span>Analysis</span>
        </NavLink>

        <NavLink to="/reports" className="nav-link">
          <FileText size={20} />
          <span>Reports</span>
        </NavLink>
      </nav>
    </aside>
  );
}

export default Sidebar;