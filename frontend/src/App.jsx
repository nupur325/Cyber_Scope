import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import Layout from './components/Layout';
import Analysis from './pages/Analysis';
import AnomalyVisibility from './pages/AnomalyVisibility';
import Dashboard from './pages/Dashboard';
import ForgotPassword from './pages/ForgotPassword';
import Login from './pages/Login';
import Profile from './pages/Profile';
import Reports from './pages/Reports';
import ResetPassword from './pages/ResetPassword';
import SuperAdmin from './pages/SuperAdmin';
import TelemetrySources from './pages/TelemetrySources';
import TelemetryUpload from './pages/TelemetryUpload';
import UserManagement from './pages/UserManagement';
import VerifyEmail from './pages/VerifyEmail';
import {
  apiRequest,
  clearAuthSession,
  getAuthToken,
  getUserRole,
  hasPermission,
  updateStoredUser,
} from './utils/api';

function HomeRedirect() {
  const token = getAuthToken();
  if (!token) {
    return <Navigate to="/login" replace />;
  }
  return <Navigate to={getUserRole() === 'super_admin' ? '/super-admin' : '/dashboard'} replace />;
}

function ProtectedRoute({ children }) {
  const token = getAuthToken();
  const [verification, setVerification] = useState({
    verifiedToken: null,
    failedToken: null,
    errorMessage: '',
  });

  useEffect(() => {
    if (!token) {
      return undefined;
    }

    let isCancelled = false;

    apiRequest('/api/auth/me', { auth: true })
      .then((data) => {
        if (isCancelled) return;
        if (data?.user) {
          updateStoredUser(data.user);
        }
        setVerification({
          verifiedToken: token,
          failedToken: null,
          errorMessage: '',
        });
      })
      .catch((err) => {
        if (isCancelled) return;
        if (err.status === 401 || err.status === 403) {
          clearAuthSession();
        }
        setVerification({
          verifiedToken: null,
          failedToken: token,
          errorMessage: err.message || 'Session expired. Please sign in again.',
        });
      });

    return () => {
      isCancelled = true;
    };
  }, [token]);

  if (!token) {
    return (
      <Navigate
        to="/login"
        replace
        state={verification.errorMessage ? { errorMessage: verification.errorMessage } : undefined}
      />
    );
  }

  if (verification.failedToken === token) {
    return (
      <Navigate
        to="/login"
        replace
        state={verification.errorMessage ? { errorMessage: verification.errorMessage } : undefined}
      />
    );
  }

  if (verification.verifiedToken !== token) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--bg-page)',
          color: 'var(--text-secondary)',
          fontSize: '15px',
        }}
      >
        Verifying session...
      </div>
    );
  }

  return children;
}

function PermissionRoute({ requiredPerm, children }) {
  if (!hasPermission(requiredPerm)) {
    return (
      <div className="figma-page">
        <section className="sources-empty-card" style={{ minHeight: '260px' }}>
          <h2 className="sources-empty-title">Access Restricted</h2>
          <p className="sources-empty-desc">
            Your administrator has not granted permission to open this section. Contact your Admin for authorization.
          </p>
        </section>
      </div>
    );
  }

  return children;
}

function SuperAdminRoute({ children }) {
  if (getUserRole() !== 'super_admin') {
    return (
      <div className="figma-page">
        <section className="sources-empty-card" style={{ minHeight: '260px' }}>
          <h2 className="sources-empty-title">Super Admin Access Only</h2>
          <p className="sources-empty-desc">
            Only the Super Admin account can view and manage global Admin provisioning and confirmation rules.
          </p>
        </section>
      </div>
    );
  }

  return children;
}

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Navigate to="/login" replace />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />

        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />
          <Route
            path="/telemetry"
            element={
              <PermissionRoute requiredPerm="view_logs">
                <TelemetryUpload />
              </PermissionRoute>
            }
          />
          <Route
            path="/imports"
            element={
              <PermissionRoute requiredPerm="view_logs">
                <TelemetryUpload />
              </PermissionRoute>
            }
          />
          <Route
            path="/google-drive-sync"
            element={
              <PermissionRoute requiredPerm="view_logs">
                <TelemetryUpload />
              </PermissionRoute>
            }
          />
          <Route
            path="/sources"
            element={
              <PermissionRoute requiredPerm="view_logs">
                <TelemetrySources />
              </PermissionRoute>
            }
          />
          <Route
            path="/analysis"
            element={
              <PermissionRoute requiredPerm="view_logs">
                <Analysis />
              </PermissionRoute>
            }
          />
          <Route
            path="/anomalies"
            element={
              <PermissionRoute requiredPerm="view_logs">
                <AnomalyVisibility />
              </PermissionRoute>
            }
          />
          <Route
            path="/visibility-gaps"
            element={
              <PermissionRoute requiredPerm="view_logs">
                <AnomalyVisibility />
              </PermissionRoute>
            }
          />
          <Route
            path="/reports"
            element={
              <PermissionRoute requiredPerm="view_logs">
                <Reports />
              </PermissionRoute>
            }
          />
          <Route
            path="/users"
            element={
              <PermissionRoute requiredPerm="admin_control">
                <UserManagement />
              </PermissionRoute>
            }
          />
          <Route
            path="/super-admin"
            element={
              <SuperAdminRoute>
                <SuperAdmin />
              </SuperAdminRoute>
            }
          />
          <Route path="/profile" element={<Profile />} />
        </Route>

        <Route path="*" element={<HomeRedirect />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
