import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  CloudUpload,
  Edit3,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
  Unlink,
  WifiOff,
  X,
} from 'lucide-react';
import { apiRequest, hasPermission } from '../utils/api';
import '../styles/pages.css';

const INTERVAL_OPTIONS = [
  { value: 5, label: 'Every 5 min' },
  { value: 10, label: 'Every 10 min' },
  { value: 15, label: 'Every 15 min' },
  { value: 30, label: 'Every 30 min' },
  { value: 60, label: 'Hourly' },
  { value: 360, label: 'Every 6 hr' },
  { value: 1440, label: 'Daily' },
];

const CATEGORY_OPTIONS = ['Firewall', 'Server', 'Endpoint', 'Auth System', 'Cloud', 'Other'];

function formatRelativeTime(isoString) {
  if (!isoString) return 'Never';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return '—';
  const diffSec = Math.max(0, Math.floor((Date.now() - date.getTime()) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} min ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr} hr ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays === 1) return '1 day ago';
  if (diffDays < 30) return `${diffDays} days ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function getStatusPillClass(status) {
  switch (status) {
    case 'Active':
      return 'cs-pill cs-pill-active';
    case 'Stopped reporting':
      return 'cs-pill cs-pill-critical';
    case 'Degraded':
      return 'cs-pill cs-pill-medium';
    default:
      return 'cs-pill cs-pill-info';
  }
}

function ServerSecurityIllustration() {
  return (
    <svg width="230" height="140" viewBox="0 0 230 140" fill="none" aria-hidden="true">
      <ellipse cx="112" cy="74" rx="82" ry="48" fill="#eef3fb" />
      <rect x="64" y="24" width="84" height="22" rx="4" fill="#cbd7ec" />
      <circle cx="75" cy="35" r="2.5" fill="#f8fafc" />
      <circle cx="84" cy="35" r="2.5" fill="#f8fafc" />
      <circle cx="93" cy="35" r="2.5" fill="#f8fafc" />
      <rect x="120" y="32" width="18" height="6" rx="3" fill="#9fb2d4" />
      <rect x="64" y="52" width="84" height="22" rx="4" fill="#b7c7e4" />
      <circle cx="75" cy="63" r="2.5" fill="#f8fafc" />
      <circle cx="84" cy="63" r="2.5" fill="#f8fafc" />
      <circle cx="93" cy="63" r="2.5" fill="#f8fafc" />
      <rect x="120" y="60" width="18" height="6" rx="3" fill="#8ca2cc" />
      <rect x="64" y="80" width="84" height="22" rx="4" fill="#cbd7ec" />
      <circle cx="75" cy="91" r="2.5" fill="#f8fafc" />
      <circle cx="84" cy="91" r="2.5" fill="#f8fafc" />
      <circle cx="93" cy="91" r="2.5" fill="#f8fafc" />
      <path
        d="M158 48L188 59V82C188 100 175 114 158 121C141 114 128 100 128 82V59L158 48Z"
        fill="#4468a9"
        stroke="#ffffff"
        strokeWidth="4"
      />
      <rect x="150" y="79" width="16" height="13" rx="2.5" fill="#ffffff" />
      <path
        d="M153 79V74C153 71.2 155.2 69 158 69C160.8 69 163 71.2 163 74V79"
        stroke="#ffffff"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path d="M40 50V60M35 55H45" stroke="#c3d2ea" strokeWidth="2" strokeLinecap="round" />
      <path d="M192 34V44M187 39H197" stroke="#c3d2ea" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function TelemetrySources() {
  const navigate = useNavigate();
  const canEditLogs = hasPermission('edit_logs');

  const [sources, setSources] = useState([]);
  const [summary, setSummary] = useState({
    total: 0,
    active: 0,
    silent: 0,
    degraded: 0,
    awaiting: 0,
    unlinked_uploads: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  // Add / Edit modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSource, setEditingSource] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    category: 'Firewall',
    endpoint: '',
    expected_interval_minutes: 60,
    notes: '',
  });
  const [formError, setFormError] = useState('');

  // Link Upload modal
  const [linkSource, setLinkSource] = useState(null);
  const [unlinkedUploads, setUnlinkedUploads] = useState([]);
  const [loadingUnlinked, setLoadingUnlinked] = useState(false);
  const [linkingId, setLinkingId] = useState(null);

  const loadSources = useCallback(async () => {
    setError('');
    try {
      const data = await apiRequest('/api/sources', { auth: true });
      setSources(Array.isArray(data?.sources) ? data.sources : []);
      if (data?.summary) {
        setSummary(data.summary);
      }
    } catch (err) {
      setError(err.message || 'Could not load telemetry sources.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;
    apiRequest('/api/sources', { auth: true })
      .then((data) => {
        if (ignore) return;
        setSources(Array.isArray(data?.sources) ? data.sources : []);
        if (data?.summary) {
          setSummary(data.summary);
        }
      })
      .catch((err) => {
        if (!ignore) {
          setError(err.message || 'Could not load telemetry sources.');
        }
      })
      .finally(() => {
        if (!ignore) {
          setLoading(false);
        }
      });
    return () => {
      ignore = true;
    };
  }, []);

  const filteredSources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter(
      (src) =>
        src.name.toLowerCase().includes(q) ||
        src.category.toLowerCase().includes(q) ||
        src.endpoint.toLowerCase().includes(q) ||
        src.status.toLowerCase().includes(q),
    );
  }, [sources, searchQuery]);

  const handleOpenAddModal = () => {
    setEditingSource(null);
    setFormError('');
    setFormData({
      name: '',
      category: 'Firewall',
      endpoint: '',
      expected_interval_minutes: 60,
      notes: '',
    });
    setModalOpen(true);
  };

  const handleOpenEditModal = (src) => {
    setEditingSource(src);
    setFormError('');
    setFormData({
      name: src.name,
      category: src.category,
      endpoint: src.endpoint,
      expected_interval_minutes: src.expected_interval_minutes || 60,
      notes: src.notes || '',
    });
    setModalOpen(true);
  };

  const handleSaveSource = async (e) => {
    e.preventDefault();
    const trimmedName = formData.name.trim();
    const trimmedEndpoint = formData.endpoint.trim();

    if (!trimmedName || !trimmedEndpoint) {
      setFormError('Source name and host/IP identifier are required.');
      return;
    }

    setSaving(true);
    setFormError('');
    try {
      const payload = {
        name: trimmedName,
        category: formData.category,
        endpoint: trimmedEndpoint,
        expected_interval_minutes: Number(formData.expected_interval_minutes),
        notes: formData.notes.trim(),
      };
      if (editingSource) {
        const res = await apiRequest(`/api/sources/${editingSource.id}`, {
          method: 'PATCH',
          auth: true,
          body: payload,
        });
        setNotice(res?.message || `Updated source '${trimmedName}'.`);
      } else {
        const res = await apiRequest('/api/sources', {
          method: 'POST',
          auth: true,
          body: payload,
        });
        setNotice(res?.message || `Registered source '${trimmedName}'.`);
      }
      setModalOpen(false);
      await loadSources();
    } catch (err) {
      setFormError(err.message || 'Could not save telemetry source.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSource = async (src) => {
    setError('');
    try {
      const res = await apiRequest(`/api/sources/${src.id}`, {
        method: 'DELETE',
        auth: true,
      });
      setNotice(res?.message || `Removed '${src.name}'.`);
      await loadSources();
    } catch (err) {
      setError(err.message || 'Could not remove telemetry source.');
    }
  };

  const handleOpenLinkModal = async (src) => {
    setLinkSource(src);
    setLoadingUnlinked(true);
    setError('');
    try {
      const data = await apiRequest('/api/sources/unlinked-uploads', { auth: true });
      setUnlinkedUploads(Array.isArray(data?.uploads) ? data.uploads : []);
    } catch (err) {
      setError(err.message || 'Could not load uploaded files.');
    } finally {
      setLoadingUnlinked(false);
    }
  };

  const handleLinkUpload = async (uploadId) => {
    if (!linkSource) return;
    setLinkingId(uploadId);
    try {
      const res = await apiRequest(`/api/sources/${linkSource.id}/link-upload`, {
        method: 'POST',
        auth: true,
        body: { upload_id: uploadId },
      });
      setNotice(res?.message || 'File linked.');
      const [sourcesRes, unlinkedRes] = await Promise.all([
        apiRequest('/api/sources', { auth: true }),
        apiRequest('/api/sources/unlinked-uploads', { auth: true }),
      ]);
      const nextSources = Array.isArray(sourcesRes?.sources) ? sourcesRes.sources : [];
      setSources(nextSources);
      if (sourcesRes?.summary) setSummary(sourcesRes.summary);
      setUnlinkedUploads(Array.isArray(unlinkedRes?.uploads) ? unlinkedRes.uploads : []);
      const refreshed = nextSources.find((s) => s.id === linkSource.id);
      if (refreshed) setLinkSource(refreshed);
    } catch (err) {
      setError(err.message || 'Could not link file.');
    } finally {
      setLinkingId(null);
    }
  };

  const handleUnlinkUpload = async (uploadId) => {
    if (!linkSource) return;
    setLinkingId(uploadId);
    try {
      const res = await apiRequest(`/api/sources/${linkSource.id}/unlink-upload/${uploadId}`, {
        method: 'DELETE',
        auth: true,
      });
      setNotice(res?.message || 'File unlinked.');
      const [sourcesRes, unlinkedRes] = await Promise.all([
        apiRequest('/api/sources', { auth: true }),
        apiRequest('/api/sources/unlinked-uploads', { auth: true }),
      ]);
      const nextSources = Array.isArray(sourcesRes?.sources) ? sourcesRes.sources : [];
      setSources(nextSources);
      if (sourcesRes?.summary) setSummary(sourcesRes.summary);
      setUnlinkedUploads(Array.isArray(unlinkedRes?.uploads) ? unlinkedRes.uploads : []);
      const refreshed = nextSources.find((s) => s.id === linkSource.id);
      if (refreshed) setLinkSource(refreshed);
    } catch (err) {
      setError(err.message || 'Could not unlink file.');
    } finally {
      setLinkingId(null);
    }
  };

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <h1 className="figma-page-title">Telemetry Sources</h1>
          <p className="figma-page-subtitle">
            Register security systems, link uploaded log files, and detect sources that stop reporting.
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn-outline-soft"
            style={{ height: '44px' }}
            onClick={loadSources}
            title="Refresh source health status"
          >
            <RefreshCw size={16} aria-hidden="true" />
            <span>Refresh</span>
          </button>
          {canEditLogs && (
            <button type="button" className="btn-navy-primary" onClick={handleOpenAddModal}>
              <Plus size={17} aria-hidden="true" />
              <span>Add Source</span>
            </button>
          )}
        </div>
      </div>

      {!canEditLogs && (
        <div
          className="figma-alert-error"
          style={{ backgroundColor: '#eff6ff', borderColor: '#bfdbfe', color: '#1e3a8a' }}
        >
          Read-only view: Your account has Checking Logs permission only. Contact your Admin for Changing Logs authorization to manage sources.
        </div>
      )}

      {error && (
        <div className="figma-alert-error" role="alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{error}</span>
          <button type="button" className="table-icon-btn" onClick={() => setError('')} aria-label="Dismiss error">
            <X size={15} />
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          style={{
            background: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            borderRadius: '8px',
            padding: '10px 14px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '13.5px',
          }}
        >
          <span>{notice}</span>
          <button type="button" className="table-icon-btn" onClick={() => setNotice('')} aria-label="Dismiss notice">
            <X size={15} />
          </button>
        </div>
      )}

      {/* Live Source Health KPI Summary */}
      <div className="quality-kpi-grid" aria-label="Telemetry sources summary">
        <div className="quality-kpi-card">
          <div className="quality-kpi-icon blue" aria-hidden="true">
            <Server size={20} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Registered Sources</span>
            <span className="quality-kpi-value">{summary.total}</span>
            <span className="quality-kpi-trend">Shared across workspace</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon green" aria-hidden="true">
            <CheckCircle2 size={20} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Active &amp; Healthy</span>
            <span className="quality-kpi-value">{summary.active}</span>
            <span className="quality-kpi-trend">Reporting on schedule</span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon red" aria-hidden="true">
            <WifiOff size={20} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Stopped Reporting</span>
            <span className="quality-kpi-value">{summary.silent}</span>
            <span className="quality-kpi-trend">
              {summary.degraded > 0 ? `${summary.degraded} degraded` : 'Overdue logs'}
            </span>
          </div>
        </div>

        <div className="quality-kpi-card">
          <div className="quality-kpi-icon amber" aria-hidden="true">
            <Clock size={20} />
          </div>
          <div className="quality-kpi-body">
            <span className="quality-kpi-label">Awaiting Logs</span>
            <span className="quality-kpi-value">{summary.awaiting}</span>
            <span className="quality-kpi-trend">
              {summary.unlinked_uploads > 0
                ? `${summary.unlinked_uploads} unlinked file${summary.unlinked_uploads === 1 ? '' : 's'}`
                : 'No unlinked uploads'}
            </span>
          </div>
        </div>
      </div>

      {summary.unlinked_uploads > 0 && sources.length > 0 && canEditLogs && (
        <div className="health-takeaway-banner" role="status">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={16} color="#166bf1" aria-hidden="true" />
            <span>
              You have <strong>{summary.unlinked_uploads}</strong> uploaded log file
              {summary.unlinked_uploads === 1 ? '' : 's'} not yet linked to a source. Click{' '}
              <strong>Link Files</strong> on any source row to track its live health status.
            </span>
          </span>
          <button
            type="button"
            className="btn-outline-soft"
            style={{ height: '32px', padding: '0 12px', fontSize: '12.5px' }}
            onClick={() => navigate('/telemetry')}
          >
            <CloudUpload size={14} aria-hidden="true" />
            <span>Upload Logs</span>
          </button>
        </div>
      )}

      <div className="figma-search-bar">
        <Search size={18} className="figma-search-icon" aria-hidden="true" />
        <input
          type="text"
          className="figma-search-input"
          placeholder="Search sources by name, category, IP, or status..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label="Search telemetry sources"
        />
      </div>

      {loading ? (
        <section className="sources-empty-card" style={{ minHeight: '220px' }}>
          <p className="sources-empty-desc">Loading telemetry sources from database...</p>
        </section>
      ) : sources.length === 0 ? (
        <section className="sources-empty-card" aria-label="Empty telemetry sources">
          <ServerSecurityIllustration />
          <h2 className="sources-empty-title">No telemetry sources registered</h2>
          <p className="sources-empty-desc">
            Add a source like your firewall, server, or auth system, then link uploaded CSV/JSON
            files to monitor health and silent reporting gaps.
          </p>
          {canEditLogs && (
            <button type="button" className="btn-blue-primary" onClick={handleOpenAddModal}>
              Add Telemetry Source
            </button>
          )}
        </section>
      ) : (
        <section className="figma-card" aria-label="Registered telemetry sources">
          <div className="figma-card-header">
            <h2 className="figma-card-title">Registered Sources ({filteredSources.length})</h2>
          </div>

          <div className="figma-table-wrap">
            <table className="figma-table">
              <thead>
                <tr>
                  <th>Source Name</th>
                  <th>Category</th>
                  <th>Status</th>
                  <th>Linked Files</th>
                  <th>Valid %</th>
                  <th>Open Issues</th>
                  <th>Last Seen</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredSources.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', color: '#5c719c', padding: '28px' }}>
                      No telemetry sources match &ldquo;{searchQuery}&rdquo;.
                    </td>
                  </tr>
                ) : (
                  filteredSources.map((src) => (
                    <tr key={src.id}>
                      <td>
                        <div style={{ fontWeight: 600, color: '#0f172a' }}>{src.name}</div>
                        <div style={{ fontSize: '12px', color: '#64748b' }}>
                          {src.endpoint} &middot; {src.expected_interval_label}
                        </div>
                      </td>
                      <td>{src.category}</td>
                      <td>
                        <span className={getStatusPillClass(src.status)}>
                          <span className="cs-pill-dot" />
                          {src.status}
                        </span>
                      </td>
                      <td>
                        <strong>{src.uploads_count}</strong>{' '}
                        <span style={{ fontSize: '12px', color: '#64748b' }}>
                          ({src.total_records.toLocaleString()} rows)
                        </span>
                      </td>
                      <td>
                        {src.uploads_count > 0 ? (
                          <strong
                            style={{
                              color:
                                src.completeness_pct >= 90
                                  ? '#047857'
                                  : src.completeness_pct >= 75
                                    ? '#c2410c'
                                    : '#b91c1c',
                            }}
                          >
                            {src.completeness_pct}%
                          </strong>
                        ) : (
                          <span style={{ color: '#94a3b8' }}>—</span>
                        )}
                      </td>
                      <td>
                        {src.open_issues > 0 ? (
                          <span
                            style={{
                              color: src.critical_issues > 0 ? '#b91c1c' : '#c2410c',
                              fontWeight: 600,
                            }}
                          >
                            {src.open_issues}
                            {src.critical_issues > 0 ? ` (${src.critical_issues} crit)` : ''}
                          </span>
                        ) : (
                          <span style={{ color: '#64748b' }}>0</span>
                        )}
                      </td>
                      <td style={{ fontSize: '12.5px', color: '#475569' }}>
                        {formatRelativeTime(src.last_seen_at)}
                      </td>
                      <td>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          {canEditLogs ? (
                            <>
                              <button
                                type="button"
                                className="btn-outline-soft"
                                style={{ height: '30px', padding: '0 9px', fontSize: '12px' }}
                                onClick={() => handleOpenLinkModal(src)}
                                title="Link uploaded CSV/JSON files"
                              >
                                <Link2 size={13} aria-hidden="true" />
                                <span>Link Files</span>
                              </button>
                              <button
                                type="button"
                                className="table-icon-btn"
                                onClick={() => handleOpenEditModal(src)}
                                aria-label={`Edit ${src.name}`}
                                title="Edit source"
                              >
                                <Edit3 size={15} />
                              </button>
                              <button
                                type="button"
                                className="table-icon-btn"
                                onClick={() => handleDeleteSource(src)}
                                aria-label={`Remove ${src.name}`}
                                title="Remove source (keeps uploads)"
                              >
                                <Trash2 size={15} />
                              </button>
                            </>
                          ) : (
                            <span style={{ fontSize: '12px', color: '#64748b' }}>Read-only</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Add / Edit Telemetry Source Modal */}
      {modalOpen && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => !saving && setModalOpen(false)}
        >
          <div
            className="figma-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="source-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="figma-modal-header">
              <h2 id="source-modal-title" className="figma-modal-title">
                {editingSource ? 'Edit Telemetry Source' : 'Add Telemetry Source'}
              </h2>
              <button
                type="button"
                className="table-icon-btn"
                onClick={() => setModalOpen(false)}
                disabled={saving}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <form className="figma-modal-form" onSubmit={handleSaveSource}>
              {formError && (
                <div className="figma-alert-error" role="alert">
                  {formError}
                </div>
              )}

              <div className="figma-form-field">
                <label className="figma-form-label" htmlFor="source-name-input">
                  Source Name
                </label>
                <input
                  id="source-name-input"
                  type="text"
                  className="figma-form-input"
                  placeholder="e.g., fw-dc1-edge01"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                />
              </div>

              <div className="figma-form-field">
                <label className="figma-form-label" htmlFor="source-category-select">
                  Category
                </label>
                <select
                  id="source-category-select"
                  className="figma-form-input"
                  value={formData.category}
                  onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                >
                  {CATEGORY_OPTIONS.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="figma-form-field">
                <label className="figma-form-label" htmlFor="source-endpoint-input">
                  Host / IP / Log Stream
                </label>
                <input
                  id="source-endpoint-input"
                  type="text"
                  className="figma-form-input"
                  placeholder="e.g., 10.24.8.15 or win-dc01.corp"
                  value={formData.endpoint}
                  onChange={(e) => setFormData({ ...formData, endpoint: e.target.value })}
                />
              </div>

              <div className="figma-form-field">
                <label className="figma-form-label" htmlFor="source-interval-select">
                  Expected Telemetry Interval
                </label>
                <select
                  id="source-interval-select"
                  className="figma-form-input"
                  value={formData.expected_interval_minutes}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      expected_interval_minutes: Number(e.target.value),
                    })
                  }
                >
                  {INTERVAL_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="figma-form-field">
                <label className="figma-form-label" htmlFor="source-notes-input">
                  Notes (optional)
                </label>
                <input
                  id="source-notes-input"
                  type="text"
                  className="figma-form-input"
                  placeholder="e.g., Production edge firewall in Mumbai DC"
                  value={formData.notes}
                  onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
                />
              </div>

              <div className="figma-modal-actions">
                <button
                  type="button"
                  className="btn-outline-soft"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-blue-primary"
                  style={{ height: '40px' }}
                  disabled={saving}
                >
                  {saving ? 'Saving...' : editingSource ? 'Save Changes' : 'Save Source'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Link Existing Uploaded Files Modal */}
      {linkSource && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => setLinkSource(null)}
        >
          <div
            className="figma-modal-card"
            style={{ maxWidth: '640px', width: '94vw' }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="link-upload-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="figma-modal-header">
              <h2 id="link-upload-modal-title" className="figma-modal-title">
                Link Log Files to &ldquo;{linkSource.name}&rdquo;
              </h2>
              <button
                type="button"
                className="table-icon-btn"
                onClick={() => setLinkSource(null)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <div className="figma-modal-form" style={{ gap: '14px' }}>
              <div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                  Currently Linked ({linkSource.linked_uploads?.length || 0})
                </div>
                {!linkSource.linked_uploads?.length ? (
                  <div style={{ fontSize: '13px', color: '#64748b' }}>
                    No files linked yet. Status stays &ldquo;Awaiting Logs&rdquo; until a file is linked.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {linkSource.linked_uploads.map((u) => (
                      <div
                        key={u.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: '1px solid #d7e0ef',
                          background: '#f8fafc',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '13px' }}>{u.file_name}</div>
                          <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                            {u.total_records.toLocaleString()} rows &middot;{' '}
                            {formatRelativeTime(u.created_at)}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn-outline-soft"
                          style={{ height: '28px', padding: '0 9px', fontSize: '12px' }}
                          disabled={linkingId === u.id}
                          onClick={() => handleUnlinkUpload(u.id)}
                        >
                          <Unlink size={12} aria-hidden="true" />
                          <span>Unlink</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#334155', marginBottom: '6px' }}>
                  Available Unlinked Uploads ({unlinkedUploads.length})
                </div>
                {loadingUnlinked ? (
                  <div style={{ fontSize: '13px', color: '#64748b' }}>Loading uploads...</div>
                ) : unlinkedUploads.length === 0 ? (
                  <div style={{ fontSize: '13px', color: '#64748b' }}>
                    All uploaded files are already linked, or no files have been uploaded yet.
                  </div>
                ) : (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px',
                      maxHeight: '220px',
                      overflowY: 'auto',
                    }}
                  >
                    {unlinkedUploads.map((u) => (
                      <div
                        key={u.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '10px',
                          padding: '8px 10px',
                          borderRadius: '8px',
                          border: '1px solid #e2e8f0',
                          background: '#ffffff',
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 600, fontSize: '13px' }}>{u.file_name}</div>
                          <div style={{ fontSize: '11.5px', color: '#64748b' }}>
                            {u.source_type} &middot; {u.total_records.toLocaleString()} rows &middot;{' '}
                            {formatRelativeTime(u.created_at)}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn-blue-primary"
                          style={{ height: '28px', padding: '0 10px', fontSize: '12px' }}
                          disabled={linkingId === u.id}
                          onClick={() => handleLinkUpload(u.id)}
                        >
                          <Link2 size={12} aria-hidden="true" />
                          <span>{linkingId === u.id ? 'Linking...' : 'Link'}</span>
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="figma-modal-actions">
                <button
                  type="button"
                  className="btn-outline-soft"
                  onClick={() => setLinkSource(null)}
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default TelemetrySources;
