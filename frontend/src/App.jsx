import { useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import Layout from './components/Layout';
import Analysis from './pages/Analysis';
import Dashboard from './pages/Dashboard';
import ForgotPassword from './pages/ForgotPassword';
import Login from './pages/Login';
import Profile from './pages/Profile';
import Register from './pages/Register';
import Reports from './pages/Reports';
import ResetPassword from './pages/ResetPassword';
import TelemetrySources from './pages/TelemetrySources';
import TelemetryUpload from './pages/TelemetryUpload';
import { apiRequest, clearAuthSession, getAuthToken } from './utils/api';

function HomeRedirect() {
  const token = getAuthToken();
  return <Navigate to={token ? '/dashboard' : '/login'} replace />;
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
          const storage = localStorage.getItem('token') ? localStorage : sessionStorage;
          storage.setItem('user', JSON.stringify(data.user));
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

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomeRedirect />} />
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />

        <Route
          element={
            <ProtectedRoute>
              <Layout />
            </ProtectedRoute>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/telemetry" element={<TelemetryUpload />} />
          <Route path="/imports" element={<TelemetryUpload />} />
          <Route path="/google-drive-sync" element={<TelemetryUpload />} />
          <Route path="/sources" element={<TelemetrySources />} />
          <Route path="/analysis" element={<Analysis />} />
          <Route path="/anomalies" element={<Analysis />} />
          <Route path="/visibility-gaps" element={<Analysis />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/users" element={<Dashboard />} />
          <Route path="/profile" element={<Profile />} />
        </Route>

        <Route path="*" element={<HomeRedirect />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
