import { useEffect, useMemo, useState } from 'react';
import { Check, Search, Share2, X } from 'lucide-react';
import { apiRequest } from '../utils/api';
import '../styles/pages.css';

function ShareWorkModal({ sourceEmployee, allEmployees = [], onClose, onSaved }) {
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState(() =>
    (sourceEmployee?.shared_with || []).map((v) => Number(v.user_id)),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !saving) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [saving, onClose]);

  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allEmployees
      .filter((emp) => Number(emp.id) !== Number(sourceEmployee?.id))
      .filter(
        (emp) =>
          !q ||
          String(emp.full_name || '').toLowerCase().includes(q) ||
          String(emp.email || '').toLowerCase().includes(q),
      );
  }, [allEmployees, sourceEmployee, search]);

  const selectedEmployees = useMemo(
    () => allEmployees.filter((emp) => selectedIds.includes(Number(emp.id))),
    [allEmployees, selectedIds],
  );

  const toggleViewer = (id) => {
    const numId = Number(id);
    setSelectedIds((prev) =>
      prev.includes(numId) ? prev.filter((item) => item !== numId) : [...prev, numId],
    );
  };

  const handleSave = async () => {
    setSaving(true);
    setError('');
    try {
      const res = await apiRequest(`/api/access/users/${sourceEmployee.id}/shares`, {
        method: 'PUT',
        auth: true,
        body: { viewer_user_ids: selectedIds },
      });
      onSaved?.(res?.shared_with || [], res?.message || 'Work sharing updated.');
      onClose();
    } catch (err) {
      setError(err.message || 'Could not update work-sharing settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="confirm-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="shareWorkModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
    >
      <div className="figma-modal-card" style={{ maxWidth: '500px' }}>
        <div className="figma-modal-header" style={{ padding: '14px 18px' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '8px' }}>
            <Share2 size={18} color="#166bf1" aria-hidden="true" />
            <h3 id="shareWorkModalTitle" className="figma-modal-title">
              Share {sourceEmployee?.full_name}&apos;s Work
            </h3>
          </div>
          <button
            type="button"
            className="table-icon-btn"
            aria-label="Close share dialog"
            onClick={onClose}
            disabled={saving}
          >
            <X size={18} />
          </button>
        </div>

        <div className="figma-modal-form" style={{ padding: '14px 18px 18px', gap: '12px' }}>
          <p style={{ margin: 0, fontSize: '13px', color: '#475569', lineHeight: 1.45 }}>
            Selected employees will get <strong>read-only access</strong> to{' '}
            <strong>{sourceEmployee?.full_name}</strong>&apos;s uploads, analysis, and reports. You can change or remove access anytime.
          </p>

          {error && (
            <div className="figma-alert-error" role="alert">
              {error}
            </div>
          )}

          {selectedEmployees.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
              {selectedEmployees.map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => toggleViewer(emp.id)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '5px',
                    padding: '4px 10px',
                    borderRadius: '999px',
                    border: '1px solid #bfdbfe',
                    backgroundColor: '#eff6ff',
                    color: '#1d4ed8',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <span>{emp.full_name}</span>
                  <X size={12} aria-hidden="true" />
                </button>
              ))}
            </div>
          )}

          <div className="sources-search-wrap" style={{ width: '100%' }}>
            <Search size={15} className="sources-search-icon" aria-hidden="true" />
            <input
              type="search"
              className="sources-search-input"
              style={{ width: '100%', height: '38px' }}
              placeholder="Search employees by name or email..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div
            style={{
              maxHeight: '220px',
              overflowY: 'auto',
              border: '1px solid #dce3f1',
              borderRadius: '8px',
              backgroundColor: '#fafcff',
            }}
          >
            {candidates.length === 0 ? (
              <div style={{ padding: '18px', textAlign: 'center', fontSize: '13px', color: '#64748b' }}>
                {allEmployees.length <= 1
                  ? 'Add another employee first to share this workspace.'
                  : 'No employees match your search.'}
              </div>
            ) : (
              candidates.map((emp) => {
                const checked = selectedIds.includes(Number(emp.id));
                return (
                  <button
                    key={emp.id}
                    type="button"
                    onClick={() => toggleViewer(emp.id)}
                    style={{
                      width: '100%',
                      border: 'none',
                      borderBottom: '1px solid #eef2f9',
                      backgroundColor: checked ? '#eff6ff' : 'transparent',
                      padding: '10px 12px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '10px',
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '13.5px', color: '#0f172a' }}>
                        {emp.full_name}
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748b' }}>{emp.email}</div>
                    </div>
                    <span
                      style={{
                        width: '20px',
                        height: '20px',
                        borderRadius: '5px',
                        border: checked ? '1.5px solid #1d4ed8' : '1.5px solid #cbd5e1',
                        backgroundColor: checked ? '#1d4ed8' : '#ffffff',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {checked && <Check size={13} color="#ffffff" aria-hidden="true" />}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <div className="figma-modal-actions" style={{ marginTop: '4px' }}>
            <button type="button" className="btn-outline-soft" onClick={onClose} disabled={saving}>
              Cancel
            </button>
            <button type="button" className="btn-navy-primary" onClick={handleSave} disabled={saving}>
              {saving ? 'Saving...' : `Save Sharing (${selectedIds.length})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ShareWorkModal;
