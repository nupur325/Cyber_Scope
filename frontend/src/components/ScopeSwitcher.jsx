import { useEffect, useState } from 'react';
import { Building2, ChevronDown, User } from 'lucide-react';
import { apiRequest, getUserRole } from '../utils/api';

function ScopeSwitcher({ value, onChange, onScopesLoaded }) {
  const [scopes, setScopes] = useState([]);
  const isAdmin = getUserRole() === 'admin';

  useEffect(() => {
    let ignore = false;
    apiRequest('/api/access/viewable-scopes', { auth: true })
      .then((data) => {
        if (ignore) return;
        const list = Array.isArray(data?.scopes) ? data.scopes : [];
        setScopes(list);
        onScopesLoaded?.(list);
      })
      .catch(() => {
        if (!ignore) setScopes([]);
      });
    return () => {
      ignore = true;
    };
  }, [onScopesLoaded]);

  if (scopes.length <= 1) {
    return (
      <div className="dash-pill-static" aria-label="Active workspace scope">
        {isAdmin ? <Building2 size={15} aria-hidden="true" /> : <User size={15} aria-hidden="true" />}
        <span>{isAdmin ? 'Whole company' : 'My workspace'}</span>
      </div>
    );
  }

  return (
    <label className="dash-pill-select" aria-label="Filter workspace scope">
      <Building2 size={15} className="dash-pill-icon" aria-hidden="true" />
      <select
        className="dash-pill-select-control"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {scopes.map((sc) => (
          <option key={sc.key} value={sc.key}>
            {sc.key === 'all' && isAdmin ? 'Whole company' : sc.label}
          </option>
        ))}
      </select>
      <ChevronDown size={14} className="dash-pill-chevron" aria-hidden="true" />
    </label>
  );
}

export default ScopeSwitcher;
