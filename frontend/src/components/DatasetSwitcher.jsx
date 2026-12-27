import { useEffect, useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { apiRequest } from '../utils/api';

function DatasetSwitcher({ value, onChange, targetUserId = null, onUploadsLoaded }) {
  const [uploads, setUploads] = useState([]);

  useEffect(() => {
    let ignore = false;
    const query = targetUserId ? `?target_user_id=${encodeURIComponent(targetUserId)}` : '';
    apiRequest(`/api/ingestion/history${query}`, { auth: true })
      .then((data) => {
        if (ignore) return;
        const list = Array.isArray(data?.uploads) ? data.uploads : [];
        setUploads(list);
        onUploadsLoaded?.(list);
      })
      .catch(() => {
        if (!ignore) setUploads([]);
      });
    return () => {
      ignore = true;
    };
  }, [targetUserId, onUploadsLoaded]);

  if (uploads.length === 0) {
    return null;
  }

  return (
    <label className="date-select-wrap" aria-label="Select dataset to analyze" style={{ maxWidth: '280px' }}>
      <FileSpreadsheet size={16} aria-hidden="true" />
      <select
        className="date-select-control"
        style={{ maxWidth: '230px', textOverflow: 'ellipsis' }}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">All Datasets Combined ({uploads.length})</option>
        {uploads.map((u) => (
          <option key={u.id} value={String(u.id)}>
            {u.file_name} ({Number(u.total_records || 0).toLocaleString()} rows)
          </option>
        ))}
      </select>
    </label>
  );
}

export default DatasetSwitcher;
