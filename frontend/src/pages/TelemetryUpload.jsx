import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  CloudUpload,
  Eye,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  History,
  KeyRound,
  Link2,
  LogOut,
  MoreVertical,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest, hasPermission } from '../utils/api';
import '../styles/ingestion.css';

const GOOGLE_CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['.csv', '.json'];

let gisScriptPromise = null;
function loadGoogleGisScript() {
  if (typeof window !== 'undefined' && window.google?.accounts?.oauth2) {
    return Promise.resolve();
  }
  if (gisScriptPromise) {
    return gisScriptPromise;
  }
  gisScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-google-gis="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Failed to load Google Sign-In script.')), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.dataset.googleGis = 'true';
    script.onload = () => resolve();
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error('Could not load Google Identity Services. Check internet connection.'));
    };
    document.head.appendChild(script);
  });
  return gisScriptPromise;
}

const DRIVE_FOLDERS = [
  {
    name: 'Security Logs / Firewalls',
    sampleFile: 'firewall_logs_sync.json',
    description: 'Edge firewall allow/deny JSON batches',
  },
  {
    name: 'Auth & SSO Exports',
    sampleFile: 'auth_sso_daily.csv',
    description: 'Daily SSO & VPN authentication CSV exports',
  },
  {
    name: 'Endpoint Telemetry',
    sampleFile: 'endpoint_events.csv',
    description: 'Endpoint agent process & alert logs',
  },
];

function GoogleDriveTriangleIcon({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 87.3 78" aria-hidden="true">
      <path
        fill="#0066DA"
        d="m6.6 66.85 3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z"
      />
      <path
        fill="#00AC47"
        d="M43.65 25 29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3L1.2 48.5C.4 49.9 0 51.45 0 53h27.5z"
      />
      <path
        fill="#EA4335"
        d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.8l5.85 11.5z"
      />
      <path fill="#00832D" d="M43.65 25 57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2z" />
      <path fill="#2684FC" d="M59.8 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z" />
      <path
        fill="#FFBA00"
        d="M73.4 26.5 60.7 4.5c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25 59.8 53h27.45c0-1.55-.4-3.1-1.2-4.5z"
      />
    </svg>
  );
}

function GoogleGIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.72-2.45 1.16-4.22 1.16-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.2 7.2 24 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.02 14.01c-.25-.72-.39-1.49-.39-2.29s.14-1.57.39-2.29V6.29H1.01A11.98 11.98 0 0 0 0 11.72c0 1.94.46 3.77 1.01 5.43l4.01-3.14Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.79 0 3.4.62 4.67 1.83l3.5-3.5C18.07 1.19 15.3 0 12 0 7.2 0 3.05 2.8 1.01 6.29l4.01 3.14C6 6.94 8.75 4.75 12 4.75Z"
      />
    </svg>
  );
}

function formatUploadTime(isoString) {
  if (!isoString) return 'Just now';
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;

  const datePart = date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const timePart = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${datePart} • ${timePart}`;
}

function getProviderLabel(provider) {
  if (provider === 'google_sheets') return 'Google Sheets';
  if (provider === 'google_drive') return 'Google Drive';
  return 'External Feed';
}

function TelemetryUpload() {
  const location = useLocation();
  const navigate = useNavigate();
  const fileInputRef = useRef(null);
  const canEditLogs = hasPermission('edit_logs');

  const [prevPathname, setPrevPathname] = useState(location.pathname);
  const [activeTab, setActiveTab] = useState(() =>
    location.pathname === '/google-drive-sync' ? 'drive' : 'upload',
  );

  if (location.pathname !== prevPathname) {
    setPrevPathname(location.pathname);
    setActiveTab(location.pathname === '/google-drive-sync' ? 'drive' : 'upload');
  }

  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [syncingDrive, setSyncingDrive] = useState(false);
  const [driveConnected, setDriveConnected] = useState(false);
  const [selectedFolder, setSelectedFolder] = useState(DRIVE_FOLDERS[0].name);

  const [uploads, setUploads] = useState([]);
  const [externalSources, setExternalSources] = useState([]);
  const [telemetrySources, setTelemetrySources] = useState([]);
  const [selectedTelemetrySourceId, setSelectedTelemetrySourceId] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Google OAuth 2.0 Private Drive Browser & Folder Auto-Sync
  const [googleStatus, setGoogleStatus] = useState({
    configured: false,
    client_id_configured: false,
    client_secret_configured: false,
    connected: false,
    connection: null,
  });
  const [connectingGoogle, setConnectingGoogle] = useState(false);
  const [disconnectingGoogle, setDisconnectingGoogle] = useState(false);
  const [driveItems, setDriveItems] = useState([]);
  const [loadingDriveFiles, setLoadingDriveFiles] = useState(false);
  const [driveFolderStack, setDriveFolderStack] = useState([{ id: 'root', name: 'My Drive' }]);
  const [driveSearch, setDriveSearch] = useState('');
  const [selectedDriveItem, setSelectedDriveItem] = useState(null);

  // Multi-drive & Google Sheets connection form
  const [connName, setConnName] = useState('');
  const [connProvider, setConnProvider] = useState('google_drive');
  const [connTargetMode, setConnTargetMode] = useState('url');
  const [connUrl, setConnUrl] = useState('');
  const [connPresetFolder, setConnPresetFolder] = useState(DRIVE_FOLDERS[0].name);
  const [connAutoSync, setConnAutoSync] = useState(true);
  const [connInterval, setConnInterval] = useState('15');
  const [connectingSource, setConnectingSource] = useState(false);
  const [syncingSourceId, setSyncingSourceId] = useState(null);
  const [runningAutoSync, setRunningAutoSync] = useState(false);

  const [historySearch, setHistorySearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [openMenuId, setOpenMenuId] = useState(null);
  const [selectedUpload, setSelectedUpload] = useState(null);

  const loadGoogleDriveFolder = useCallback(async (parentId = 'root', searchQuery = '') => {
    setLoadingDriveFiles(true);
    try {
      const params = new URLSearchParams();
      params.set('parent_id', parentId);
      if (searchQuery.trim()) {
        params.set('search', searchQuery.trim());
      }
      const data = await apiRequest(`/api/ingestion/google/files?${params.toString()}`, {
        auth: true,
      });
      setDriveItems(Array.isArray(data?.items) ? data.items : []);
    } catch (err) {
      setError(err.message || 'Could not list files from Google Drive.');
    } finally {
      setLoadingDriveFiles(false);
    }
  }, []);

  const fetchIngestionState = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const [historyData, sourcesData, oauthData, regSourcesData] = await Promise.all([
        apiRequest('/api/ingestion/history', { auth: true }),
        apiRequest('/api/ingestion/external-sources', { auth: true }),
        apiRequest('/api/ingestion/google/status', { auth: true }).catch(() => null),
        apiRequest('/api/sources', { auth: true }).catch(() => null),
      ]);
      setUploads(Array.isArray(historyData?.uploads) ? historyData.uploads : []);
      const sourcesList = Array.isArray(sourcesData?.sources) ? sourcesData.sources : [];
      setExternalSources(sourcesList);
      if (Array.isArray(regSourcesData?.sources)) {
        setTelemetrySources(regSourcesData.sources);
      }
      if (oauthData) {
        setGoogleStatus(oauthData);
      }
      if (sourcesList.length > 0 || oauthData?.connected) {
        setDriveConnected(true);
      }
    } catch (err) {
      setError(err.message || 'Could not load telemetry ingestion data.');
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    let ignore = false;

    async function loadInitialState() {
      try {
        const [historyData, sourcesData, oauthData, regSourcesData] = await Promise.all([
          apiRequest('/api/ingestion/history', { auth: true }),
          apiRequest('/api/ingestion/external-sources', { auth: true }),
          apiRequest('/api/ingestion/google/status', { auth: true }).catch(() => null),
          apiRequest('/api/sources', { auth: true }).catch(() => null),
        ]);
        if (!ignore) {
          setUploads(Array.isArray(historyData?.uploads) ? historyData.uploads : []);
          const sourcesList = Array.isArray(sourcesData?.sources) ? sourcesData.sources : [];
          setExternalSources(sourcesList);
          if (Array.isArray(regSourcesData?.sources)) {
            setTelemetrySources(regSourcesData.sources);
          }
          if (oauthData) {
            setGoogleStatus(oauthData);
            if (oauthData.connected) {
              setConnTargetMode('oauth');
              loadGoogleDriveFolder('root', '');
            }
          }
          if (sourcesList.length > 0 || oauthData?.connected) {
            setDriveConnected(true);
          }
        }
      } catch (err) {
        if (!ignore) {
          setError(err.message || 'Could not load telemetry ingestion data.');
        }
      } finally {
        if (!ignore) {
          setLoadingHistory(false);
        }
      }
    }

    loadInitialState();
    return () => {
      ignore = true;
    };
  }, [loadGoogleDriveFolder]);

  useEffect(() => {
    const closeMenu = () => setOpenMenuId(null);
    window.addEventListener('click', closeMenu);
    return () => window.removeEventListener('click', closeMenu);
  }, []);

  const validateClientFile = (file) => {
    const lowerName = (file.name || '').toLowerCase();
    const hasValidExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!hasValidExt) {
      return `Unsupported file "${file.name}". Only CSV and JSON files are allowed.`;
    }
    if (file.size === 0) {
      return `File "${file.name}" is empty.`;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return `File "${file.name}" exceeds the 100 MB limit.`;
    }
    return '';
  };

  const handleFilesSelected = async (fileList) => {
    if (!canEditLogs) {
      setError('Permission denied: Your account only has Checking Logs authorization.');
      return;
    }

    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setError('');
    setSuccess('');

    for (const file of files) {
      const clientError = validateClientFile(file);
      if (clientError) {
        setError(clientError);
        return;
      }
    }

    setUploading(true);
    try {
      const uploadedItems = [];
      for (const file of files) {
        const formData = new FormData();
        formData.append('file', file);
        if (selectedTelemetrySourceId) {
          formData.append('telemetry_source_id', selectedTelemetrySourceId);
        }
        const res = await apiRequest('/api/ingestion/upload', {
          method: 'POST',
          auth: true,
          body: formData,
        });
        if (res?.upload) {
          uploadedItems.push(res.upload);
        }
      }

      if (uploadedItems.length === 1) {
        const item = uploadedItems[0];
        setSuccess(
          `Uploaded "${item.file_name}": ${item.records_accepted.toLocaleString()} accepted, ${item.records_rejected.toLocaleString()} rejected.`,
        );
      } else {
        setSuccess(`Uploaded and validated ${uploadedItems.length} files successfully.`);
      }

      await fetchIngestionState();
    } catch (err) {
      setError(err.message || 'File upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleDriveSync = async () => {
    if (!canEditLogs) {
      setError('Permission denied: Your account only has Checking Logs authorization.');
      return;
    }
    setError('');
    setSuccess('');
    setSyncingDrive(true);
    try {
      const folderObj = DRIVE_FOLDERS.find((f) => f.name === selectedFolder) || DRIVE_FOLDERS[0];
      const data = await apiRequest('/api/ingestion/drive-sync', {
        method: 'POST',
        auth: true,
        body: {
          folder_name: folderObj.name,
          file_name: folderObj.sampleFile,
        },
      });
      setDriveConnected(true);
      setSuccess(data?.message || 'Synced file from Google Drive.');
      await fetchIngestionState();
    } catch (err) {
      setError(err.message || 'Google Drive sync failed.');
    } finally {
      setSyncingDrive(false);
    }
  };

  const handleConnectGoogleOAuth = async () => {
    if (!canEditLogs) {
      setError('Permission denied: Changing Logs authorization is required to link Google Drive.');
      return;
    }
    if (!GOOGLE_CLIENT_ID) {
      setError('VITE_GOOGLE_CLIENT_ID is missing in frontend/.env.');
      return;
    }
    if (!googleStatus.client_secret_configured) {
      setError(
        'Add GOOGLE_CLIENT_SECRET in backend/.env and restart the backend server to enable OAuth Google Drive auto-sync.',
      );
      return;
    }

    setError('');
    setSuccess('');
    setConnectingGoogle(true);
    try {
      await loadGoogleGisScript();
      const oauth2 = window.google?.accounts?.oauth2;
      if (!oauth2?.initCodeClient) {
        throw new Error('Google OAuth client failed to initialize.');
      }

      const codeClient = oauth2.initCodeClient({
        client_id: GOOGLE_CLIENT_ID,
        scope:
          'https://www.googleapis.com/auth/drive.readonly https://www.googleapis.com/auth/userinfo.email',
        ux_mode: 'popup',
        access_type: 'offline',
        prompt: 'consent',
        callback: async (response) => {
          if (response?.error) {
            setError(`Google Sign-In failed: ${response.error}`);
            setConnectingGoogle(false);
            return;
          }
          if (!response?.code) {
            setError('Google did not return an authorization code.');
            setConnectingGoogle(false);
            return;
          }
          try {
            const exchanged = await apiRequest('/api/ingestion/google/exchange', {
              method: 'POST',
              auth: true,
              body: { code: response.code, redirect_uri: 'postmessage' },
            });
            setSuccess(exchanged?.message || 'Google Drive connected for automated sync!');
            setConnTargetMode('oauth');
            setDriveFolderStack([{ id: 'root', name: 'My Drive' }]);
            await fetchIngestionState();
            await loadGoogleDriveFolder('root', '');
          } catch (err) {
            setError(err.message || 'Could not exchange Google authorization code.');
          } finally {
            setConnectingGoogle(false);
          }
        },
        error_callback: () => {
          setConnectingGoogle(false);
        },
      });
      codeClient.requestCode();
    } catch (err) {
      setError(err.message || 'Failed to start Google OAuth flow.');
      setConnectingGoogle(false);
    }
  };

  const handleDisconnectGoogleOAuth = async () => {
    if (!canEditLogs) return;
    setError('');
    setSuccess('');
    setDisconnectingGoogle(true);
    try {
      const res = await apiRequest('/api/ingestion/google/disconnect', {
        method: 'DELETE',
        auth: true,
      });
      setDriveItems([]);
      setSelectedDriveItem(null);
      setDriveFolderStack([{ id: 'root', name: 'My Drive' }]);
      setConnTargetMode('url');
      setSuccess(res?.message || 'Google Drive account disconnected.');
      await fetchIngestionState();
    } catch (err) {
      setError(err.message || 'Could not disconnect Google Drive account.');
    } finally {
      setDisconnectingGoogle(false);
    }
  };

  const handleOpenDriveFolder = async (folderItem) => {
    setDriveSearch('');
    setDriveFolderStack((prev) => [...prev, { id: folderItem.id, name: folderItem.name }]);
    await loadGoogleDriveFolder(folderItem.id, '');
  };

  const handleDriveBreadcrumbClick = async (index) => {
    const targetCrumb = driveFolderStack[index];
    if (!targetCrumb) return;
    setDriveSearch('');
    setDriveFolderStack((prev) => prev.slice(0, index + 1));
    await loadGoogleDriveFolder(targetCrumb.id, '');
  };

  const handleSelectDriveItemForSync = (item) => {
    setError('');
    setSelectedDriveItem(item);
    setConnProvider(item.kind === 'spreadsheet' ? 'google_sheets' : 'google_drive');
    setConnTargetMode('oauth');
    if (!connName.trim()) {
      setConnName(item.name);
    }
  };

  const handleConnectExternalSource = async (e) => {
    e.preventDefault();
    if (!canEditLogs) {
      setError('Permission denied: Changing Logs authorization is required to connect drives.');
      return;
    }

    setError('');
    setSuccess('');

    const trimmedName = connName.trim();
    const isOAuthMode = connProvider !== 'external_url' && connTargetMode === 'oauth';
    const targetValue = isOAuthMode
      ? selectedDriveItem
        ? `drive://${selectedDriveItem.id}`
        : ''
      : connProvider === 'google_drive' && connTargetMode === 'preset'
        ? connPresetFolder
        : connUrl.trim();

    if (!trimmedName) {
      setError('Please enter a connection name (e.g., SOC Firewall Drive).');
      return;
    }

    if (isOAuthMode && !selectedDriveItem) {
      setError('Please select a file, Google Sheet, or folder from the Google Drive browser above.');
      return;
    }

    if (!targetValue) {
      setError('Please provide the Google Drive / Google Sheets URL or select a preset folder.');
      return;
    }

    setConnectingSource(true);
    try {
      const data = await apiRequest('/api/ingestion/external-sources', {
        method: 'POST',
        auth: true,
        body: {
          name: trimmedName,
          provider: connProvider,
          source_target: targetValue,
          file_name:
            isOAuthMode && selectedDriveItem && selectedDriveItem.kind !== 'folder'
              ? selectedDriveItem.name
              : null,
          auto_sync_enabled: connAutoSync,
          sync_interval_minutes: Number(connInterval) || 15,
          use_oauth: isOAuthMode,
          drive_item_id: isOAuthMode ? selectedDriveItem.id : null,
          drive_item_kind: isOAuthMode ? selectedDriveItem.kind : null,
        },
      });
      setDriveConnected(true);
      setConnName('');
      setConnUrl('');
      setSelectedDriveItem(null);
      setSuccess(data?.message || 'External drive/sheet connected!');
      await fetchIngestionState();
    } catch (err) {
      setError(err.message || 'Could not connect external drive/sheet.');
    } finally {
      setConnectingSource(false);
    }
  };

  const handleSyncSingleExternal = async (sourceId) => {
    if (!canEditLogs) {
      setError('Permission denied: Changing Logs authorization is required.');
      return;
    }
    setError('');
    setSuccess('');
    setSyncingSourceId(sourceId);
    try {
      const data = await apiRequest(`/api/ingestion/external-sources/${sourceId}/sync`, {
        method: 'POST',
        auth: true,
      });
      setSuccess(data?.message || 'Fetched and validated external telemetry.');
      await fetchIngestionState();
    } catch (err) {
      setError(err.message || 'Failed to fetch from connected drive/sheet.');
      await fetchIngestionState();
    } finally {
      setSyncingSourceId(null);
    }
  };

  const handleToggleAutoSync = async (src) => {
    if (!canEditLogs) return;
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/api/ingestion/external-sources/${src.id}`, {
        method: 'PATCH',
        auth: true,
        body: { auto_sync_enabled: !src.auto_sync_enabled },
      });
      await fetchIngestionState();
    } catch (err) {
      setError(err.message || 'Could not update automation schedule.');
    }
  };

  const handleDeleteExternalSource = async (sourceId) => {
    if (!canEditLogs) return;
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/api/ingestion/external-sources/${sourceId}`, {
        method: 'DELETE',
        auth: true,
      });
      setSuccess('External drive connection removed.');
      await fetchIngestionState();
    } catch (err) {
      setError(err.message || 'Could not remove external connection.');
    }
  };

  const handleRunAutomatedSyncAll = async () => {
    if (!canEditLogs) return;
    setError('');
    setSuccess('');
    setRunningAutoSync(true);
    try {
      const data = await apiRequest('/api/ingestion/external-sources/sync-due', {
        method: 'POST',
        auth: true,
      });
      if (data?.errors?.length > 0) {
        setError(data.errors.join(' | '));
      }
      setSuccess(data?.message || 'Automated fetch completed.');
      await fetchIngestionState();
    } catch (err) {
      setError(err.message || 'Automated sync failed.');
    } finally {
      setRunningAutoSync(false);
    }
  };

  const handleDeleteUpload = async (uploadId) => {
    if (!canEditLogs) {
      setError('Permission denied: Changing Logs authorization is required to delete records.');
      setOpenMenuId(null);
      return;
    }
    setError('');
    setSuccess('');
    try {
      await apiRequest(`/api/ingestion/${uploadId}`, {
        method: 'DELETE',
        auth: true,
      });
      setUploads((prev) => prev.filter((item) => item.id !== uploadId));
      if (selectedUpload?.id === uploadId) {
        setSelectedUpload(null);
      }
      setSuccess('Upload record deleted.');
    } catch (err) {
      setError(err.message || 'Could not delete upload record.');
    } finally {
      setOpenMenuId(null);
    }
  };

  const filteredHistory = uploads.filter((item) => {
    const matchesSearch =
      !historySearch.trim() ||
      item.file_name.toLowerCase().includes(historySearch.trim().toLowerCase());
    const matchesSource = sourceFilter === 'all' || item.source_type === sourceFilter;
    const matchesStatus = statusFilter === 'all' || item.status === statusFilter;
    return matchesSearch && matchesSource && matchesStatus;
  });

  const recentUploads = uploads.slice(0, 5);

  const renderUploadTable = (rows, emptyMessage) => (
    <div className="uploads-table-wrap">
      <table className="uploads-table">
        <thead>
          <tr>
            <th>File Name</th>
            <th>Source</th>
            <th>Upload Time</th>
            <th>Records</th>
            <th>Status</th>
            <th>Action</th>
          </tr>
        </thead>
        <tbody>
          {loadingHistory ? (
            <tr>
              <td colSpan={6} className="uploads-empty">
                Loading ingestion records...
              </td>
            </tr>
          ) : rows.length === 0 ? (
            <tr>
              <td colSpan={6} className="uploads-empty">
                {emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((item) => {
              const statusClass = (item.status || 'Processed').toLowerCase();
              return (
                <tr key={item.id}>
                  <td>
                    <span className="file-name-cell">
                      <FileText size={17} className="file-doc-icon" aria-hidden="true" />
                      <span>{item.file_name}</span>
                    </span>
                  </td>
                  <td>
                    <span className="source-pill">
                      {item.source_type === 'Google Drive' && (
                        <GoogleDriveTriangleIcon size={14} />
                      )}
                      {item.source_type === 'Google Sheets' && (
                        <FileSpreadsheet size={14} color="#15803d" aria-hidden="true" />
                      )}
                      <span>{item.source_type}</span>
                    </span>
                  </td>
                  <td>{formatUploadTime(item.created_at)}</td>
                  <td>
                    <div className="records-cell">
                      <span>{item.total_records.toLocaleString()}</span>
                      {item.records_rejected > 0 && (
                        <span className="records-rejected-sub">
                          {item.records_rejected.toLocaleString()} rejected
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <span className={`status-pill ${statusClass}`}>
                      <span className="status-pill-dot" aria-hidden="true" />
                      <span>{item.status}</span>
                    </span>
                  </td>
                  <td className="action-cell">
                    <button
                      type="button"
                      className="action-dots-btn"
                      aria-label={`Actions for ${item.file_name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setOpenMenuId((prev) => (prev === item.id ? null : item.id));
                      }}
                    >
                      <MoreVertical size={17} />
                    </button>

                    {openMenuId === item.id && (
                      <div className="action-menu" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="action-menu-item"
                          onClick={() => {
                            setOpenMenuId(null);
                            navigate(`/analysis?upload_id=${item.id}`);
                          }}
                        >
                          <ArrowRight size={14} aria-hidden="true" />
                          <span>View analysis</span>
                        </button>
                        <button
                          type="button"
                          className="action-menu-item"
                          onClick={() => {
                            setSelectedUpload(item);
                            setOpenMenuId(null);
                          }}
                        >
                          <Eye size={14} aria-hidden="true" />
                          <span>Validation details</span>
                        </button>
                        {canEditLogs && (
                          <button
                            type="button"
                            className="action-menu-item danger"
                            onClick={() => handleDeleteUpload(item.id)}
                          >
                            <Trash2 size={14} aria-hidden="true" />
                            <span>Delete</span>
                          </button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="ingestion-page">
      <div className="ingestion-header">
        <h1 className="ingestion-title">Telemetry Data Ingestion</h1>
        <p className="ingestion-subtitle">
          Upload telemetry data or connect multiple Google Drives and Google Sheets to automate ingestion.
        </p>
      </div>

      {!canEditLogs && (
        <div className="readonly-ingestion-banner" role="status">
          Read-only access: Your Employee role only permits <strong>Checking Logs</strong>. Uploads, external Drive automation, and deletions are locked by Admin authorization.
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="ingestion-tabs-bar" role="tablist" aria-label="Ingestion sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'upload'}
          className={`ingestion-tab ${activeTab === 'upload' ? 'active' : ''}`}
          onClick={() => setActiveTab('upload')}
        >
          <CloudUpload size={18} aria-hidden="true" />
          <span>Upload Files</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'drive'}
          className={`ingestion-tab ${activeTab === 'drive' ? 'active' : ''}`}
          onClick={() => setActiveTab('drive')}
        >
          <span className="drive-icon-status-wrap">
            <GoogleDriveTriangleIcon size={18} />
            {(googleStatus?.connected || externalSources.length > 0) && (
              <span className="drive-icon-live-dot" aria-hidden="true" />
            )}
          </span>
          <span>Connect Drives &amp; Sheets</span>
          {(googleStatus?.connected || externalSources.length > 0) && (
            <span className="drive-tab-active-pill">Active</span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          className={`ingestion-tab ${activeTab === 'history' ? 'active' : ''}`}
          onClick={() => setActiveTab('history')}
        >
          <History size={18} aria-hidden="true" />
          <span>Sync History</span>
        </button>
      </div>

      {error && (
        <div className="ingestion-alert ingestion-alert-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            className="ingestion-alert-close"
            onClick={() => setError('')}
            aria-label="Dismiss error"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {success && (
        <div className="ingestion-alert ingestion-alert-success" role="status">
          <span>{success}</span>
          <button
            type="button"
            className="ingestion-alert-close"
            onClick={() => setSuccess('')}
            aria-label="Dismiss message"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* TAB 1: Upload Files */}
      {activeTab === 'upload' && (
        <>
          {telemetrySources.length > 0 && canEditLogs && (
            <div
              style={{
                background: '#ffffff',
                border: '1px solid #d7e0ef',
                borderRadius: '10px',
                padding: '12px 16px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: '12px',
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontWeight: 600, fontSize: '13.5px', color: '#0f172a' }}>
                  Assign upload to a Telemetry Source (optional)
                </div>
                <div style={{ fontSize: '12px', color: '#64748b' }}>
                  Links uploaded CSV/JSON files to track live source status &amp; silent gaps on Telemetry Sources.
                </div>
              </div>
              <select
                className="figma-form-input"
                style={{ width: '260px', height: '38px' }}
                aria-label="Assign to telemetry source"
                value={selectedTelemetrySourceId}
                onChange={(e) => setSelectedTelemetrySourceId(e.target.value)}
              >
                <option value="">— Do not assign —</option>
                {telemetrySources.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.name} ({src.category})
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="ingestion-workspace-grid">
            <div
              className={`drop-zone ${dragActive ? 'drop-zone-active' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                if (canEditLogs) setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                if (canEditLogs) handleFilesSelected(e.dataTransfer.files);
              }}
              onClick={() => canEditLogs && fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.json"
                multiple
                hidden
                disabled={!canEditLogs}
                onChange={(e) => handleFilesSelected(e.target.files)}
              />

              <div className="drop-zone-icon-wrap" aria-hidden="true">
                <CloudUpload size={34} />
              </div>

              <h2 className="drop-zone-heading">Drag and drop your files here</h2>
              <p className="drop-zone-subtext">or click to browse</p>
              <p className="drop-zone-meta">Supports: CSV, JSON &nbsp;|&nbsp; Max size: 100 MB</p>

              <button
                type="button"
                className="choose-files-btn"
                disabled={uploading || !canEditLogs}
                onClick={(e) => {
                  e.stopPropagation();
                  fileInputRef.current?.click();
                }}
              >
                <FolderOpen size={18} aria-hidden="true" />
                <span>{uploading ? 'Uploading & Validating...' : 'Choose Files'}</span>
              </button>
            </div>

            {(() => {
              const isDriveActive = Boolean(
                googleStatus?.connected || externalSources.length > 0 || driveConnected,
              );
              const activeCount = externalSources.length;
              return (
                <aside
                  className={isDriveActive ? 'drive-card drive-card-connected' : 'drive-card'}
                  aria-label={isDriveActive ? 'Google Drive connected' : 'Google Drive quick connect'}
                >
                  <div className="drive-card-top drive-card-top-spread">
                    <div className="drive-card-brand-row">
                      <span
                        className={
                          isDriveActive ? 'drive-logo-badge drive-logo-badge-active' : 'drive-logo-badge'
                        }
                      >
                        <GoogleDriveTriangleIcon size={30} />
                        {isDriveActive && (
                          <span className="drive-logo-live-dot" title="Connected & active" aria-hidden="true" />
                        )}
                      </span>
                      <div>
                        <h2 className="drive-card-title">Google Drive</h2>
                        {isDriveActive && (
                          <div className="drive-connected-sub">
                            {googleStatus?.connected && googleStatus?.google_email
                              ? googleStatus.google_email
                              : `${activeCount} active connection${activeCount === 1 ? '' : 's'}`}
                          </div>
                        )}
                      </div>
                    </div>

                    {isDriveActive && (
                      <span className="drive-connected-pill" role="status">
                        <span className="drive-connected-pill-dot" aria-hidden="true" />
                        <span>Active</span>
                      </span>
                    )}
                  </div>

                  {isDriveActive ? (
                    <div className="drive-active-summary">
                      <div className="drive-active-stat-row">
                        <CheckCircle2 size={16} className="drive-feature-check-green" aria-hidden="true" />
                        <span>
                          {googleStatus?.connected
                            ? 'OAuth 2.0 account signed in & ready'
                            : 'External Drive/Sheet linked'}
                        </span>
                      </div>
                      <div className="drive-active-stat-row">
                        <CheckCircle2 size={16} className="drive-feature-check-green" aria-hidden="true" />
                        <span>
                          <strong>{activeCount}</strong> automated sync source{activeCount === 1 ? '' : 's'} configured
                        </span>
                      </div>
                      <div className="drive-active-stat-row">
                        <CheckCircle2 size={16} className="drive-feature-check-green" aria-hidden="true" />
                        <span>Real-time CSV/JSON validation enabled</span>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="drive-card-desc">
                        Import telemetry data directly from multiple Google Drives or Google Sheets.
                      </p>

                      <ul className="drive-features-list">
                        <li className="drive-feature-item">
                          <CheckCircle2 size={16} className="drive-feature-check" aria-hidden="true" />
                          <span>Connect multiple Drives &amp; Sheets</span>
                        </li>
                        <li className="drive-feature-item">
                          <CheckCircle2 size={16} className="drive-feature-check" aria-hidden="true" />
                          <span>Schedule automated CSV fetching</span>
                        </li>
                        <li className="drive-feature-item">
                          <CheckCircle2 size={16} className="drive-feature-check" aria-hidden="true" />
                          <span>Validate &amp; store telemetry securely</span>
                        </li>
                      </ul>
                    </>
                  )}

                  <button
                    type="button"
                    className={isDriveActive ? 'drive-connect-btn drive-manage-btn' : 'drive-connect-btn'}
                    onClick={() => setActiveTab('drive')}
                  >
                    {isDriveActive ? (
                      <>
                        <CheckCircle2 size={17} aria-hidden="true" />
                        <span>Manage Connected Drive ({activeCount})</span>
                        <ArrowRight size={15} aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        <GoogleGIcon />
                        <span>Connect Google Drive</span>
                      </>
                    )}
                  </button>
                </aside>
              );
            })()}
          </div>

          <section className="uploads-card" aria-label="Recent Uploads">
            <div className="uploads-card-header">
              <div className="uploads-card-title-wrap">
                <History size={20} color="#162a4b" aria-hidden="true" />
                <h2 className="uploads-card-title">Recent Uploads</h2>
              </div>

              <button
                type="button"
                className="view-all-btn"
                onClick={() => setActiveTab('history')}
              >
                <span>View All</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>

            {renderUploadTable(
              recentUploads,
              'No telemetry files uploaded yet. Upload a CSV or JSON file above to begin.',
            )}
          </section>
        </>
      )}

      {/* TAB 2: Connect Multiple Drives & Google Sheets */}
      {activeTab === 'drive' && (
        <>
          {/* Private Google OAuth 2.0 Account & Folder Browser */}
          <section className="drive-panel-card" aria-label="Google Drive OAuth Automated Sync">
            <div className="drive-panel-header">
              <div className="drive-panel-title-wrap">
                <GoogleDriveTriangleIcon size={30} />
                <div>
                  <h2 className="drive-panel-title">Private Google Drive &amp; Folder Auto-Sync (OAuth 2.0)</h2>
                  <p className="drive-panel-subtitle">
                    Sign in once with Google to browse private CSV/JSON files, Google Sheets, or folders for 24x7 automated sync.
                  </p>
                </div>
              </div>
              <span className={`drive-status-pill ${googleStatus.connected ? 'connected' : 'disconnected'}`}>
                {googleStatus.connected
                  ? `Connected: ${googleStatus.connection?.google_email || 'Google Drive'}`
                  : 'OAuth Not Linked'}
              </span>
            </div>

            {!googleStatus.connected ? (
              <div className="oauth-connect-banner">
                <div className="oauth-connect-copy">
                  <div className="oauth-connect-title">
                    <KeyRound size={16} aria-hidden="true" />
                    <span>Connect Your Google Drive Account</span>
                  </div>
                  <p className="oauth-connect-text">
                    {googleStatus.client_secret_configured
                      ? 'Authorizes read-only Drive access and stores a secure refresh token so connected folders poll automatically.'
                      : 'Setup step needed: add GOOGLE_CLIENT_SECRET in backend/.env (from your Google Cloud OAuth Client) and restart the backend to enable live OAuth.'}
                  </p>
                </div>
                {canEditLogs && (
                  <button
                    type="button"
                    className="drive-connect-btn"
                    style={{ width: 'auto', padding: '0 18px' }}
                    disabled={connectingGoogle}
                    onClick={handleConnectGoogleOAuth}
                  >
                    <GoogleGIcon />
                    <span>{connectingGoogle ? 'Connecting Google...' : 'Connect Google Account'}</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="drive-browser-wrap">
                <div className="drive-browser-toolbar">
                  <div className="drive-breadcrumbs" aria-label="Drive folder breadcrumbs">
                    {driveFolderStack.map((crumb, idx) => (
                      <span key={crumb.id} className="drive-crumb-item">
                        {idx > 0 && <span className="drive-crumb-sep">/</span>}
                        <button
                          type="button"
                          className={`drive-crumb-btn ${idx === driveFolderStack.length - 1 ? 'active' : ''}`}
                          onClick={() => handleDriveBreadcrumbClick(idx)}
                        >
                          {crumb.name}
                        </button>
                      </span>
                    ))}
                  </div>

                  <div className="drive-browser-actions">
                    <div className="drive-search-box">
                      <Search size={14} color="#64748b" aria-hidden="true" />
                      <input
                        type="search"
                        placeholder="Search Drive files..."
                        value={driveSearch}
                        onChange={(e) => setDriveSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            const cur = driveFolderStack[driveFolderStack.length - 1]?.id || 'root';
                            loadGoogleDriveFolder(cur, driveSearch);
                          }
                        }}
                      />
                    </div>

                    <button
                      type="button"
                      className="drive-connect-btn"
                      style={{ width: 'auto', height: '36px', padding: '0 12px', fontSize: '13px' }}
                      disabled={loadingDriveFiles}
                      onClick={() => {
                        const cur = driveFolderStack[driveFolderStack.length - 1]?.id || 'root';
                        loadGoogleDriveFolder(cur, driveSearch);
                      }}
                    >
                      <RefreshCw size={14} aria-hidden="true" />
                      <span>{loadingDriveFiles ? 'Loading...' : 'Refresh'}</span>
                    </button>

                    {canEditLogs && (
                      <button
                        type="button"
                        className="action-menu-item danger"
                        style={{
                          width: 'auto',
                          height: '36px',
                          padding: '0 12px',
                          border: '1px solid #fecaca',
                          borderRadius: '8px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '6px',
                          backgroundColor: '#fff5f5',
                        }}
                        disabled={disconnectingGoogle}
                        onClick={handleDisconnectGoogleOAuth}
                      >
                        <LogOut size={14} aria-hidden="true" />
                        <span>{disconnectingGoogle ? 'Disconnecting...' : 'Disconnect'}</span>
                      </button>
                    )}
                  </div>
                </div>

                <div className="drive-items-list">
                  {loadingDriveFiles ? (
                    <div className="uploads-empty">Loading Google Drive files &amp; folders...</div>
                  ) : driveItems.length === 0 ? (
                    <div className="uploads-empty">
                      No folders, CSV, JSON, or Google Sheets found in this view.
                    </div>
                  ) : (
                    driveItems.map((item) => {
                      const isSelected = selectedDriveItem?.id === item.id;
                      return (
                        <div
                          key={item.id}
                          className={`drive-browser-row ${isSelected ? 'selected' : ''}`}
                        >
                          <div className="drive-browser-item-info">
                            {item.is_folder ? (
                              <Folder size={18} color="#2563eb" aria-hidden="true" />
                            ) : item.kind === 'spreadsheet' ? (
                              <FileSpreadsheet size={18} color="#16a34a" aria-hidden="true" />
                            ) : (
                              <FileText size={18} color="#475569" aria-hidden="true" />
                            )}
                            <div>
                              <div className="drive-browser-item-name">{item.name}</div>
                              <div className="drive-browser-item-meta">
                                {item.is_folder
                                  ? 'Folder (watches new & updated files)'
                                  : item.kind === 'spreadsheet'
                                    ? 'Google Sheet (auto CSV export)'
                                    : `File${item.size_bytes ? ` • ${(item.size_bytes / 1024).toFixed(1)} KB` : ''}`}
                                {item.modified_time ? ` • Updated ${formatUploadTime(item.modified_time)}` : ''}
                              </div>
                            </div>
                          </div>

                          <div className="drive-browser-row-actions">
                            {item.is_folder && (
                              <button
                                type="button"
                                className="view-all-btn"
                                onClick={() => handleOpenDriveFolder(item)}
                              >
                                Open
                              </button>
                            )}
                            {canEditLogs && (
                              <button
                                type="button"
                                className={isSelected ? 'choose-files-btn' : 'drive-connect-btn'}
                                style={{ width: 'auto', height: '32px', padding: '0 12px', fontSize: '12.5px' }}
                                onClick={() => handleSelectDriveItemForSync(item)}
                              >
                                {isSelected
                                  ? 'Selected'
                                  : item.is_folder
                                    ? 'Select Folder'
                                    : 'Select File'}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {selectedDriveItem && (
                  <div className="drive-selected-banner">
                    <span>
                      Selected for sync: <strong>{selectedDriveItem.name}</strong> (
                      {selectedDriveItem.is_folder
                        ? 'Private Folder'
                        : selectedDriveItem.kind === 'spreadsheet'
                          ? 'Private Google Sheet'
                          : 'Private Drive File'}
                      ) — complete schedule below and click <strong>Connect External Source</strong>.
                    </span>
                  </div>
                )}
              </div>
            )}
          </section>

          <section className="drive-panel-card" aria-label="Connect external drive or Google Sheet">
            <div className="drive-panel-header">
              <div className="drive-panel-title-wrap">
                <Link2 size={28} color="#166bf1" aria-hidden="true" />
                <div>
                  <h2 className="drive-panel-title">Connect Multiple External Drives &amp; Google Sheets</h2>
                  <p className="drive-panel-subtitle">
                    Link private OAuth folders/files, shared Drive/Sheets URLs, or preset folders for recurring automated ingestion.
                  </p>
                </div>
              </div>
              <span className={`drive-status-pill ${driveConnected ? 'connected' : 'disconnected'}`}>
                {externalSources.length} Connected
              </span>
            </div>

            <form className="external-connect-grid" onSubmit={handleConnectExternalSource}>
              <div className="external-field">
                <label className="external-label" htmlFor="ext-conn-name">
                  Connection Name
                </label>
                <input
                  id="ext-conn-name"
                  type="text"
                  className="external-input"
                  placeholder="e.g., SOC Firewall Drive or SIEM Google Sheet"
                  value={connName}
                  onChange={(e) => setConnName(e.target.value)}
                  disabled={!canEditLogs}
                />
              </div>

              <div className="external-field">
                <label className="external-label" htmlFor="ext-conn-provider">
                  Source Provider
                </label>
                <select
                  id="ext-conn-provider"
                  className="external-input"
                  value={connProvider}
                  onChange={(e) => {
                    const nextProvider = e.target.value;
                    setConnProvider(nextProvider);
                    if (nextProvider === 'external_url' && connTargetMode !== 'url') {
                      setConnTargetMode('url');
                    }
                  }}
                  disabled={!canEditLogs}
                >
                  <option value="google_drive">Google Drive</option>
                  <option value="google_sheets">Google Sheets (Auto CSV Export)</option>
                  <option value="external_url">External HTTPS CSV/JSON Feed</option>
                </select>
              </div>

              {connProvider !== 'external_url' && (
                <div className="external-field">
                  <label className="external-label" htmlFor="ext-drive-mode">
                    Connection Input Mode
                  </label>
                  <select
                    id="ext-drive-mode"
                    className="external-input"
                    value={connTargetMode}
                    onChange={(e) => setConnTargetMode(e.target.value)}
                    disabled={!canEditLogs}
                  >
                    {googleStatus.connected && (
                      <option value="oauth">Selected Private Drive Item (OAuth)</option>
                    )}
                    <option value="url">Paste Shared Google Link (Public Viewer)</option>
                    {connProvider === 'google_drive' && (
                      <option value="preset">Choose Built-In Demo Drive Folder</option>
                    )}
                  </select>
                </div>
              )}

              <div className="external-field">
                <label className="external-label" htmlFor="ext-interval">
                  Automated Fetch Schedule
                </label>
                <select
                  id="ext-interval"
                  className="external-input"
                  value={connAutoSync ? connInterval : 'manual'}
                  onChange={(e) => {
                    if (e.target.value === 'manual') {
                      setConnAutoSync(false);
                    } else {
                      setConnAutoSync(true);
                      setConnInterval(e.target.value);
                    }
                  }}
                  disabled={!canEditLogs}
                >
                  <option value="5">Automated: Every 5 minutes</option>
                  <option value="15">Automated: Every 15 minutes</option>
                  <option value="60">Automated: Every 60 minutes</option>
                  <option value="manual">Manual Sync Only</option>
                </select>
              </div>

              <div className="external-field external-field-full">
                {connProvider !== 'external_url' && connTargetMode === 'oauth' ? (
                  <div className="oauth-selected-field">
                    <span className="external-label">Selected Private Drive File / Folder</span>
                    <div className="oauth-selected-box">
                      {selectedDriveItem ? (
                        <span>
                          <strong>{selectedDriveItem.name}</strong> ({selectedDriveItem.kind}) — ID:{' '}
                          <code>{selectedDriveItem.id}</code>
                        </span>
                      ) : (
                        <span className="external-hint">
                          Click &ldquo;Select Folder&rdquo; or &ldquo;Select File&rdquo; in the Google Drive browser above.
                        </span>
                      )}
                    </div>
                  </div>
                ) : connProvider === 'google_drive' && connTargetMode === 'preset' ? (
                  <>
                    <label className="external-label" htmlFor="ext-preset-select">
                      Select Demo Google Drive Folder
                    </label>
                    <select
                      id="ext-preset-select"
                      className="external-input"
                      value={connPresetFolder}
                      onChange={(e) => setConnPresetFolder(e.target.value)}
                      disabled={!canEditLogs}
                    >
                      {DRIVE_FOLDERS.map((folder) => (
                        <option key={folder.name} value={folder.name}>
                          {folder.name} ({folder.sampleFile})
                        </option>
                      ))}
                    </select>
                  </>
                ) : (
                  <>
                    <label className="external-label" htmlFor="ext-source-url">
                      {connProvider === 'google_sheets'
                        ? 'Google Sheets Share Link'
                        : connProvider === 'google_drive'
                          ? 'Google Drive Shared CSV / JSON File Link'
                          : 'External HTTPS CSV / JSON URL'}
                    </label>
                    <input
                      id="ext-source-url"
                      type="url"
                      className="external-input"
                      placeholder={
                        connProvider === 'google_sheets'
                          ? 'https://docs.google.com/spreadsheets/d/<SHEET_ID>/edit'
                          : connProvider === 'google_drive'
                            ? 'https://drive.google.com/file/d/<FILE_ID>/view'
                            : 'https://example.com/telemetry.csv'
                      }
                      value={connUrl}
                      onChange={(e) => setConnUrl(e.target.value)}
                      disabled={!canEditLogs}
                    />
                    <span className="external-hint">
                      Set link sharing to &ldquo;Anyone with the link → Viewer&rdquo; for link mode, or connect your Google account above for private files &amp; folders.
                    </span>
                  </>
                )}
              </div>

              <div className="external-field external-field-full">
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    type="submit"
                    className="choose-files-btn"
                    disabled={connectingSource || !canEditLogs}
                  >
                    <Plus size={17} aria-hidden="true" />
                    <span>{connectingSource ? 'Connecting...' : 'Connect External Source'}</span>
                  </button>
                </div>
              </div>
            </form>
          </section>

          {/* List of All Connected Drives & Sheets */}
          <section className="drive-panel-card" aria-label="Connected external sources">
            <div className="drive-panel-header">
              <div>
                <h2 className="drive-panel-title">Connected Drives &amp; Google Sheets ({externalSources.length})</h2>
                <p className="drive-panel-subtitle">
                  Each connected source stays saved in PostgreSQL and automatically fetches new telemetry on schedule.
                </p>
              </div>

              {canEditLogs && externalSources.some((s) => s.auto_sync_enabled) && (
                <button
                  type="button"
                  className="drive-connect-btn"
                  style={{ width: 'auto', padding: '0 16px' }}
                  disabled={runningAutoSync}
                  onClick={handleRunAutomatedSyncAll}
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  <span>{runningAutoSync ? 'Fetching All...' : 'Run Automated Sync Now'}</span>
                </button>
              )}
            </div>

            {externalSources.length === 0 ? (
              <div className="uploads-empty">
                No external Drives or Google Sheets connected yet. Add one above to automate telemetry ingestion.
              </div>
            ) : (
              <div className="external-sources-list">
                {externalSources.map((src) => (
                  <div key={src.id} className="external-source-item">
                    <div className="external-source-info">
                      <div className="external-source-name-row">
                        <span className="external-source-name">{src.name}</span>
                        <span
                          className={`external-provider-badge ${
                            src.provider === 'google_sheets'
                              ? 'sheets'
                              : src.provider === 'external_url'
                                ? 'feed'
                                : ''
                          }`}
                        >
                          {getProviderLabel(src.provider)}
                        </span>
                        {src.oauth_connected && (
                          <span className="external-provider-badge sheets">
                            Private OAuth ({src.drive_item_kind === 'folder' ? 'Folder' : 'File'})
                          </span>
                        )}
                        <span className="cs-pill cs-pill-info" style={{ fontSize: '11.5px', padding: '2px 9px' }}>
                          {src.auto_sync_enabled
                            ? `Auto: every ${src.sync_interval_minutes} min`
                            : 'Manual'}
                        </span>
                      </div>
                      <div className="external-source-meta">Target: {src.source_target}</div>
                      <div className="external-source-meta">
                        Status: <strong>{src.last_sync_status}</strong>
                        {src.last_sync_message ? ` — ${src.last_sync_message}` : ''}
                      </div>
                    </div>

                    {canEditLogs && (
                      <div className="external-source-actions">
                        <button
                          type="button"
                          className="drive-connect-btn"
                          style={{ width: 'auto', height: '36px', padding: '0 12px', fontSize: '13px' }}
                          onClick={() => handleToggleAutoSync(src)}
                        >
                          {src.auto_sync_enabled ? 'Pause Auto' : 'Enable Auto'}
                        </button>

                        <button
                          type="button"
                          className="choose-files-btn"
                          style={{ height: '36px', padding: '0 14px', fontSize: '13px' }}
                          disabled={syncingSourceId === src.id}
                          onClick={() => handleSyncSingleExternal(src.id)}
                        >
                          <RefreshCw size={14} aria-hidden="true" />
                          <span>{syncingSourceId === src.id ? 'Fetching...' : 'Fetch Now'}</span>
                        </button>

                        <button
                          type="button"
                          className="action-dots-btn"
                          aria-label={`Remove ${src.name}`}
                          onClick={() => handleDeleteExternalSource(src.id)}
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Quick Demo Folder Sync Card */}
          <section className="drive-panel-card" aria-label="Quick Google Drive Sync">
            <div className="drive-panel-header">
              <div className="drive-panel-title-wrap">
                <GoogleDriveTriangleIcon size={30} />
                <div>
                  <h2 className="drive-panel-title">Quick Built-In Google Drive Sync</h2>
                  <p className="drive-panel-subtitle">
                    Need instant test data? Pick a preset folder below and validate right away.
                  </p>
                </div>
              </div>
            </div>

            <div className="drive-folder-grid">
              {DRIVE_FOLDERS.map((folder) => (
                <button
                  key={folder.name}
                  type="button"
                  className={`drive-folder-card ${selectedFolder === folder.name ? 'selected' : ''}`}
                  onClick={() => setSelectedFolder(folder.name)}
                >
                  <span className="drive-folder-name">{folder.name}</span>
                  <span className="drive-folder-meta">File: {folder.sampleFile}</span>
                  <span className="drive-folder-meta">{folder.description}</span>
                </button>
              ))}
            </div>

            <div className="drive-sync-actions">
              <button
                type="button"
                className="choose-files-btn"
                disabled={syncingDrive || !canEditLogs}
                onClick={handleDriveSync}
              >
                <RefreshCw size={17} aria-hidden="true" />
                <span>{syncingDrive ? 'Syncing from Drive...' : 'Sync Selected Folder'}</span>
              </button>

              <button
                type="button"
                className="view-all-btn"
                onClick={() => setActiveTab('history')}
              >
                <span>View Sync History</span>
                <ArrowRight size={16} aria-hidden="true" />
              </button>
            </div>
          </section>
        </>
      )}

      {/* TAB 3: Sync History */}
      {activeTab === 'history' && (
        <section className="uploads-card" aria-label="Sync History">
          <div className="uploads-card-header">
            <div className="uploads-card-title-wrap">
              <History size={20} color="#162a4b" aria-hidden="true" />
              <h2 className="uploads-card-title">Sync History</h2>
            </div>

            <div className="history-filters">
              <input
                type="search"
                className="history-search"
                placeholder="Search file name..."
                aria-label="Search uploaded files"
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
              />

              <select
                className="history-select"
                aria-label="Filter by source"
                value={sourceFilter}
                onChange={(e) => setSourceFilter(e.target.value)}
              >
                <option value="all">All Sources</option>
                <option value="Manual Upload">Manual Upload</option>
                <option value="Google Drive">Google Drive</option>
                <option value="Google Sheets">Google Sheets</option>
                <option value="External Feed">External Feed</option>
              </select>

              <select
                className="history-select"
                aria-label="Filter by status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="all">All Statuses</option>
                <option value="Processed">Processed</option>
                <option value="Failed">Failed</option>
              </select>
            </div>
          </div>

          {renderUploadTable(filteredHistory, 'No uploads match the selected filters.')}
        </section>
      )}

      {/* Validation Summary Modal */}
      {selectedUpload && (
        <div
          className="confirm-modal-backdrop"
          role="presentation"
          onClick={() => setSelectedUpload(null)}
        >
          <div
            className="validation-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Validation Summary"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="validation-modal-head">
              <div>
                <h2 className="validation-modal-title">{selectedUpload.file_name}</h2>
                <p className="ingestion-subtitle">
                  {selectedUpload.source_type}
                  {selectedUpload.folder_name ? ` • ${selectedUpload.folder_name}` : ''}
                  {selectedUpload.uploaded_by_name ? ` • Uploaded by ${selectedUpload.uploaded_by_name}` : ''}
                </p>
              </div>
              <button
                type="button"
                className="action-dots-btn"
                onClick={() => setSelectedUpload(null)}
                aria-label="Close validation details"
              >
                <X size={18} />
              </button>
            </div>

            <div className="validation-stats-grid">
              <div className="validation-stat-box">
                <div className="validation-stat-label">Accepted</div>
                <div className="validation-stat-val">
                  {selectedUpload.records_accepted.toLocaleString()}
                </div>
              </div>
              <div className="validation-stat-box">
                <div className="validation-stat-label">Rejected</div>
                <div className="validation-stat-val">
                  {selectedUpload.records_rejected.toLocaleString()}
                </div>
              </div>
              <div className="validation-stat-box">
                <div className="validation-stat-label">Completeness</div>
                <div className="validation-stat-val">
                  {selectedUpload.validation_summary?.completeness_pct ?? 100}%
                </div>
              </div>
            </div>

            {selectedUpload.validation_summary?.columns?.length > 0 && (
              <>
                <div className="validation-section-label">Detected Columns</div>
                <div className="validation-columns-wrap">
                  {selectedUpload.validation_summary.columns.map((col) => (
                    <span key={col} className="validation-col-chip">
                      {col}
                    </span>
                  ))}
                </div>
              </>
            )}

            {selectedUpload.validation_summary?.notes?.length > 0 && (
              <>
                <div className="validation-section-label">Quality Checks</div>
                <ul className="validation-notes-list">
                  {selectedUpload.validation_summary.notes.map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              </>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '14px' }}>
              <button
                type="button"
                className="btn-outline-soft"
                onClick={() => {
                  const id = selectedUpload.id;
                  setSelectedUpload(null);
                  navigate(`/anomalies?upload_id=${id}`);
                }}
              >
                Anomaly View
              </button>
              <button
                type="button"
                className="btn-navy-primary"
                onClick={() => {
                  const id = selectedUpload.id;
                  setSelectedUpload(null);
                  navigate(`/analysis?upload_id=${id}`);
                }}
              >
                <span>Open Full Analysis</span>
                <ArrowRight size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default TelemetryUpload;
