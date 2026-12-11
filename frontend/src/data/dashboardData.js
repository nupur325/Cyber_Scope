// Dummy dashboard data matching the CyberScope Figma design.
// Later, replace each section with live responses from your FastAPI backend endpoints
// (e.g., GET /api/dashboard/summary, GET /api/sources, GET /api/anomalies, GET /api/imports).

export const TIME_RANGE_OPTIONS = [
  { value: '7d', label: 'Last 7 days', chartSubtitle: 'Last 7 days, all sources' },
  { value: '24h', label: 'Last 24 hours', chartSubtitle: 'Last 24 hours, all sources' },
  { value: '30d', label: 'Last 30 days', chartSubtitle: 'Last 30 days, all sources' },
];

export const DASHBOARD_DATA_BY_RANGE = {
  '7d': {
    metrics: [
      {
        id: 'health-score',
        label: 'Health score',
        value: '87.4',
        subtext: 'down 2.1 from last week',
      },
      {
        id: 'active-sources',
        label: 'Active sources',
        value: '39 / 48',
        subtext: '5 inactive, 4 unhealthy',
      },
      {
        id: 'records-accepted',
        label: 'Records accepted',
        value: '1,252,386',
        subtext: '212 files processed',
      },
      {
        id: 'records-rejected',
        label: 'Records rejected',
        value: '26,914',
        subtext: '2.1% of total, 9 files failed',
      },
      {
        id: 'open-anomalies',
        label: 'Open anomalies',
        value: '14',
        criticalText: '2 critical',
        subtextSuffix: ', 6 gaps',
      },
    ],
    volumeSeries: [
      { label: 'Nov 15', actual: 64000, expectedMin: 61000, expectedMax: 78000, anomaly: false },
      { label: 'Nov 15 PM', actual: 71500, expectedMin: 67500, expectedMax: 84500, anomaly: false },
      { label: 'Nov 16', actual: 73500, expectedMin: 68500, expectedMax: 85500, anomaly: false },
      { label: 'Nov 16 PM', actual: 68500, expectedMin: 62500, expectedMax: 79500, anomaly: false },
      { label: 'Nov 17', actual: 60500, expectedMin: 53500, expectedMax: 71000, anomaly: false },
      { label: 'Nov 17 PM', actual: 22000, expectedMin: 47000, expectedMax: 65000, anomaly: true },
      { label: 'Nov 18', actual: 32500, expectedMin: 47500, expectedMax: 65500, anomaly: true },
      { label: 'Nov 18 PM', actual: 63500, expectedMin: 53500, expectedMax: 71500, anomaly: false },
      { label: 'Nov 19', actual: 70500, expectedMin: 60000, expectedMax: 77500, anomaly: false },
      { label: 'Nov 19 PM', actual: 73000, expectedMin: 61500, expectedMax: 79000, anomaly: false },
      { label: 'Nov 20', actual: 69500, expectedMin: 57500, expectedMax: 75000, anomaly: false },
      { label: 'Nov 20 PM', actual: 25500, expectedMin: 50500, expectedMax: 68000, anomaly: true },
      { label: 'Nov 21', actual: 61000, expectedMin: 47500, expectedMax: 65000, anomaly: false },
      { label: 'Nov 21 PM', actual: 54000, expectedMin: 50500, expectedMax: 68000, anomaly: false },
    ],
    xAxisTicks: ['Nov 15', 'Nov 16', 'Nov 17', 'Nov 18', 'Nov 19', 'Nov 20', 'Nov 21'],
  },
  '24h': {
    metrics: [
      {
        id: 'health-score',
        label: 'Health score',
        value: '89.1',
        subtext: 'up 1.7 from yesterday',
      },
      {
        id: 'active-sources',
        label: 'Active sources',
        value: '41 / 48',
        subtext: '4 inactive, 3 unhealthy',
      },
      {
        id: 'records-accepted',
        label: 'Records accepted',
        value: '184,920',
        subtext: '34 files processed',
      },
      {
        id: 'records-rejected',
        label: 'Records rejected',
        value: '3,410',
        subtext: '1.8% of total, 2 files failed',
      },
      {
        id: 'open-anomalies',
        label: 'Open anomalies',
        value: '6',
        criticalText: '1 critical',
        subtextSuffix: ', 3 gaps',
      },
    ],
    volumeSeries: [
      { label: '00:00', actual: 56000, expectedMin: 49000, expectedMax: 65000, anomaly: false },
      { label: '04:00', actual: 52000, expectedMin: 46000, expectedMax: 62000, anomaly: false },
      { label: '08:00', actual: 68000, expectedMin: 58000, expectedMax: 75000, anomaly: false },
      { label: '12:00', actual: 28000, expectedMin: 55000, expectedMax: 73000, anomaly: true },
      { label: '16:00', actual: 71000, expectedMin: 60000, expectedMax: 78000, anomaly: false },
      { label: '20:00', actual: 64000, expectedMin: 54000, expectedMax: 71000, anomaly: false },
      { label: '23:59', actual: 59000, expectedMin: 51000, expectedMax: 68000, anomaly: false },
    ],
    xAxisTicks: ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00', '23:59'],
  },
  '30d': {
    metrics: [
      {
        id: 'health-score',
        label: 'Health score',
        value: '90.2',
        subtext: 'up 0.8 from prior 30 days',
      },
      {
        id: 'active-sources',
        label: 'Active sources',
        value: '42 / 48',
        subtext: '3 inactive, 3 unhealthy',
      },
      {
        id: 'records-accepted',
        label: 'Records accepted',
        value: '5,418,900',
        subtext: '904 files processed',
      },
      {
        id: 'records-rejected',
        label: 'Records rejected',
        value: '98,120',
        subtext: '1.8% of total, 24 files failed',
      },
      {
        id: 'open-anomalies',
        label: 'Open anomalies',
        value: '14',
        criticalText: '2 critical',
        subtextSuffix: ', 6 gaps',
      },
    ],
    volumeSeries: [
      { label: 'Wk 1', actual: 72000, expectedMin: 62000, expectedMax: 81000, anomaly: false },
      { label: 'Wk 1 Mid', actual: 75000, expectedMin: 64000, expectedMax: 83000, anomaly: false },
      { label: 'Wk 2', actual: 34000, expectedMin: 58000, expectedMax: 76000, anomaly: true },
      { label: 'Wk 2 Mid', actual: 66000, expectedMin: 57000, expectedMax: 75000, anomaly: false },
      { label: 'Wk 3', actual: 71000, expectedMin: 60000, expectedMax: 78000, anomaly: false },
      { label: 'Wk 3 Mid', actual: 74000, expectedMin: 61000, expectedMax: 80000, anomaly: false },
      { label: 'Wk 4', actual: 26000, expectedMin: 52000, expectedMax: 70000, anomaly: true },
      { label: 'Now', actual: 63000, expectedMin: 51000, expectedMax: 69000, anomaly: false },
    ],
    xAxisTicks: ['Wk 1', 'Wk 2', 'Wk 3', 'Wk 4', 'Now'],
  },
};

export const SOURCES_BY_CATEGORY = {
  total: 48,
  summary: {
    active: 39,
    unhealthy: 4,
    inactive: 5,
  },
  rows: [
    { category: 'Firewalls', active: 10, unhealthy: 1, inactive: 1 },
    { category: 'Servers', active: 14, unhealthy: 1, inactive: 1 },
    { category: 'Endpoints', active: 10, unhealthy: 2, inactive: 2 },
    { category: 'Auth systems', active: 5, unhealthy: 0, inactive: 1 },
  ],
};

export const OPEN_ANOMALIES = {
  total: 14,
  severities: [
    { key: 'critical', label: 'Critical', count: 2, color: '#c93a3a' },
    { key: 'high', label: 'High', count: 4, color: '#e0702a' },
    { key: 'medium', label: 'Medium', count: 5, color: '#d9a21b' },
    { key: 'low', label: 'Low', count: 3, color: '#5b8fd6' },
  ],
  breakdown: [
    { label: 'Volume below baseline', count: 6, max: 6 },
    { label: 'Source went silent', count: 3, max: 6 },
    { label: 'Timestamp problems', count: 3, max: 6 },
    { label: 'Missing fields', count: 2, max: 6 },
  ],
};

export const VISIBILITY_GAPS = [
  {
    source: 'epp-br07',
    category: 'Endpoint',
    expected: 'every 15 min',
    lastEvent: '2 d 3 h ago',
    severity: 'Critical',
  },
  {
    source: 'fw-dc1-edge02',
    category: 'Firewall',
    expected: 'every 5 min',
    lastEvent: '6 h 12 min ago',
    severity: 'Critical',
  },
  {
    source: 'epp-br11',
    category: 'Endpoint',
    expected: 'every 15 min',
    lastEvent: '1 h 20 min ago',
    severity: 'High',
  },
  {
    source: 'srv-db04',
    category: 'Server',
    expected: 'every 10 min',
    lastEvent: '48 min ago',
    severity: 'Medium',
  },
  {
    source: 'vpn-gw01',
    category: 'Auth',
    expected: 'every 5 min',
    lastEvent: '35 min ago',
    severity: 'Medium',
  },
];

export const RECENT_FINDINGS = [
  {
    id: 'F-2394',
    detected: 'Nov 21, 03:30',
    finding: 'No logs received for 6 hours',
    source: 'fw-dc1-edge02',
    severity: 'Critical',
    status: 'Open',
  },
  {
    id: 'F-2391',
    detected: 'Nov 19, 06:15',
    finding: 'Volume 72% below expected',
    source: 'epp-br07',
    severity: 'Critical',
    status: 'Investigating',
  },
  {
    id: 'F-2388',
    detected: 'Nov 20, 22:05',
    finding: 'Timestamps out of order in 3 files',
    source: 'srv-app12',
    severity: 'High',
    status: 'Investigating',
  },
  {
    id: 'F-2385',
    detected: 'Nov 20, 14:40',
    finding: 'User field missing in 18% of records',
    source: 'auth-sso01',
    severity: 'Medium',
    status: 'Open',
  },
  {
    id: 'F-2380',
    detected: 'Nov 20, 09:10',
    finding: 'Logs arriving 40 min late',
    source: 'srv-db04',
    severity: 'Medium',
    status: 'Open',
  },
  {
    id: 'F-2377',
    detected: 'Nov 19, 17:25',
    finding: 'Delayed batch, back to normal',
    source: 'fw-dc2-edge01',
    severity: 'Low',
    status: 'Resolved',
  },
];

export const LATEST_IMPORTS = [
  {
    file: 'fw-dc1-edge01_1120.csv',
    records: '184,220',
    rejected: '212',
    hasHighRejection: false,
  },
  {
    file: 'srv-app12_logs.json',
    records: '96,447',
    rejected: '3,906',
    hasHighRejection: true,
  },
  {
    file: 'epp-br03_export.csv',
    records: '211,008',
    rejected: '0',
    hasHighRejection: false,
  },
  {
    file: 'auth-sso01_1120.json',
    records: '58,310',
    rejected: '10,640',
    hasHighRejection: true,
  },
];
