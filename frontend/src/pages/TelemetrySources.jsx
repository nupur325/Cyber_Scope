import { useMemo, useState } from 'react';
import { Plus, Search, Trash2, X } from 'lucide-react';
import { hasPermission } from '../utils/api';
import '../styles/pages.css';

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

const STORAGE_KEY = 'cyberscope_registered_sources';

function loadSavedSources() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function TelemetrySources() {
  const canEditLogs = hasPermission('edit_logs');
  const [sources, setSources] = useState(loadSavedSources);
  const [searchQuery, setSearchQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    category: 'Firewall',
    endpoint: '',
    expectedInterval: 'Every 5 min',
  });
  const [formError, setFormError] = useState('');

  const persistSources = (nextSources) => {
    setSources(nextSources);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextSources));
    } catch {
      // Ignore storage quota issues
    }
  };

  const filteredSources = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sources;
    return sources.filter(
      (src) =>
        src.name.toLowerCase().includes(q) ||
        src.category.toLowerCase().includes(q) ||
        src.endpoint.toLowerCase().includes(q),
    );
  }, [sources, searchQuery]);

  const handleOpenModal = () => {
    setFormError('');
    setFormData({
      name: '',
      category: 'Firewall',
      endpoint: '',
      expectedInterval: 'Every 5 min',
    });
    setModalOpen(true);
  };

  const handleAddSource = (e) => {
    e.preventDefault();
    const trimmedName = formData.name.trim();
    const trimmedEndpoint = formData.endpoint.trim();

    if (!trimmedName || !trimmedEndpoint) {
      setFormError('Source name and host/IP identifier are required.');
      return;
    }

    const newSource = {
      id: Date.now(),
      name: trimmedName,
      category: formData.category,
      endpoint: trimmedEndpoint,
      expectedInterval: formData.expectedInterval,
      status: 'Active',
    };

    persistSources([newSource, ...sources]);
    setModalOpen(false);
  };

  const handleRemoveSource = (id) => {
    persistSources(sources.filter((src) => src.id !== id));
  };

  return (
    <div className="figma-page">
      <div className="figma-page-header">
        <div className="figma-page-heading-group">
          <h1 className="figma-page-title">Telemetry Sources</h1>
          <p className="figma-page-subtitle">
            Register and manage systems that provide security telemetry.
          </p>
        </div>

        {canEditLogs && (
          <button type="button" className="btn-navy-primary" onClick={handleOpenModal}>
            <Plus size={17} aria-hidden="true" />
            <span>Add Source</span>
          </button>
        )}
      </div>

      {!canEditLogs && (
        <div className="figma-alert-error" style={{ backgroundColor: '#eff6ff', borderColor: '#bfdbfe', color: '#1e3a8a' }}>
          Read-only view: Your account has Checking Logs permission only. Contact your Admin for Changing Logs authorization to add or remove sources.
        </div>
      )}

      <div className="figma-search-bar">
        <Search size={18} className="figma-search-icon" aria-hidden="true" />
        <input
          type="text"
          className="figma-search-input"
          placeholder="Search sources..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          aria-label="Search telemetry sources"
        />
      </div>

      {sources.length === 0 ? (
        <section className="sources-empty-card" aria-label="Empty telemetry sources">
          <ServerSecurityIllustration />
          <h2 className="sources-empty-title">No telemetry sources registered</h2>
          <p className="sources-empty-desc">
            Add a source to associate incoming telemetry with a system.
          </p>
          {canEditLogs && (
            <button type="button" className="btn-blue-primary" onClick={handleOpenModal}>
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
                  <th>Host / Identifier</th>
                  <th>Expected Frequency</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredSources.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: '#5c719c', padding: '28px' }}>
                      No telemetry sources match &ldquo;{searchQuery}&rdquo;.
                    </td>
                  </tr>
                ) : (
                  filteredSources.map((src) => (
                    <tr key={src.id}>
                      <td style={{ fontWeight: 600 }}>{src.name}</td>
                      <td>{src.category}</td>
                      <td>{src.endpoint}</td>
                      <td>{src.expectedInterval}</td>
                      <td>
                        <span className="cs-pill cs-pill-active">
                          <span className="cs-pill-dot" />
                          {src.status}
                        </span>
                      </td>
                      <td>
                        {canEditLogs ? (
                          <button
                            type="button"
                            className="table-icon-btn"
                            onClick={() => handleRemoveSource(src.id)}
                            aria-label={`Remove ${src.name}`}
                            title="Remove source"
                          >
                            <Trash2 size={16} />
                          </button>
                        ) : (
                          <span style={{ fontSize: '12px', color: '#64748b' }}>Read-only</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {modalOpen && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => setModalOpen(false)}
        >
          <div
            className="figma-modal-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="add-source-modal-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="figma-modal-header">
              <h2 id="add-source-modal-title" className="figma-modal-title">
                Add Telemetry Source
              </h2>
              <button
                type="button"
                className="table-icon-btn"
                onClick={() => setModalOpen(false)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            <form className="figma-modal-form" onSubmit={handleAddSource}>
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
                  <option value="Firewall">Firewall</option>
                  <option value="Server">Server</option>
                  <option value="Endpoint">Endpoint</option>
                  <option value="Auth System">Auth System</option>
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
                  value={formData.expectedInterval}
                  onChange={(e) => setFormData({ ...formData, expectedInterval: e.target.value })}
                >
                  <option value="Every 5 min">Every 5 min</option>
                  <option value="Every 10 min">Every 10 min</option>
                  <option value="Every 15 min">Every 15 min</option>
                  <option value="Hourly">Hourly</option>
                </select>
              </div>

              <div className="figma-modal-actions">
                <button
                  type="button"
                  className="btn-outline-soft"
                  onClick={() => setModalOpen(false)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn-blue-primary" style={{ height: '40px' }}>
                  Save Source
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default TelemetrySources;
