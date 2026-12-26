import { useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { apiRequest } from '../utils/api';

function ScopeSwitcher({ value, onChange, onScopesLoaded }) {
  const [scopes, setScopes] = useState([]);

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
    return null;
  }

  return (
    <label className="date-select-wrap" aria-label="Filter workspace scope">
      <Users size={16} aria-hidden="true" />
      <select
        className="date-select-control"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {scopes.map((sc) => (
          <option key={sc.key} value={sc.key}>
            {sc.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export default ScopeSwitcher;
