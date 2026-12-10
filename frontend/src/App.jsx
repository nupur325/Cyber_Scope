import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';

import Layout from './components/Layout';
import Analysis from './pages/Analysis';
import Dashboard from './pages/Dashboard';
import Login from './pages/Login';
import Register from './pages/Register';
import Reports from './pages/Reports';
import TelemetrySources from './pages/TelemetrySources';
import TelemetryUpload from './pages/TelemetryUpload';

function HomeRedirect() {
  const token = localStorage.getItem('token');
  return <Navigate to={token ? '/dashboard' : '/login'} replace />;
}

function ProtectedRoute({ children }) {
  const token = localStorage.getItem('token');
  if (!token) {
    return <Navigate to="/login" replace />;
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
        </Route>

        <Route path="*" element={<HomeRedirect />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
