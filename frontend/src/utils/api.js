const rawBaseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000';
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '');

const TOKEN_KEY = 'token';
const REFRESH_TOKEN_KEY = 'refresh_token';
const USER_KEY = 'user';
const EMAIL_REGEX = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;
let activeRefreshPromise = null;

function getSessionStorage() {
  if (localStorage.getItem(TOKEN_KEY) || localStorage.getItem(REFRESH_TOKEN_KEY)) {
    return localStorage;
  }
  return sessionStorage;
}

export function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || '';
}

export function getRefreshToken() {
  return (
    localStorage.getItem(REFRESH_TOKEN_KEY) ||
    sessionStorage.getItem(REFRESH_TOKEN_KEY) ||
    ''
  );
}

export function getStoredUser() {
  const raw = localStorage.getItem(USER_KEY) || sessionStorage.getItem(USER_KEY);
  if (!raw) {
    return null;
  }

  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export function saveAuthSession(token, user, rememberMe = true, refreshToken = '') {
  clearAuthSession();
  const storage = rememberMe ? localStorage : sessionStorage;
  storage.setItem(TOKEN_KEY, token);
  if (refreshToken) {
    storage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }
  storage.setItem(USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event('cyberscope-user-updated'));
}

export function updateStoredUser(user) {
  const storage = getSessionStorage();
  storage.setItem(USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event('cyberscope-user-updated'));
}

export function updateAuthTokens(accessToken, refreshToken, user) {
  const storage = getSessionStorage();
  if (accessToken) {
    storage.setItem(TOKEN_KEY, accessToken);
  }
  if (refreshToken) {
    storage.setItem(REFRESH_TOKEN_KEY, refreshToken);
  }
  if (user) {
    storage.setItem(USER_KEY, JSON.stringify(user));
  }
  window.dispatchEvent(new Event('cyberscope-user-updated'));
}

export function clearAuthSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(REFRESH_TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
  window.dispatchEvent(new Event('cyberscope-user-updated'));
}

export function isValidEmail(email) {
  const clean = (email || '').trim();
  if (!clean || clean.length > 254) return false;
  const parts = clean.split('@');
  if (parts.length !== 2) return false;
  const [local, domain] = parts;
  if (local.length < 1 || local.length > 64 || domain.length < 3 || domain.length > 253) {
    return false;
  }
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return false;
  const labels = domain.split('.');
  if (labels.length < 2) return false;
  for (const label of labels) {
    if (!label || label.length > 63 || label.startsWith('-') || label.endsWith('-')) {
      return false;
    }
  }
  return EMAIL_REGEX.test(clean);
}

export function getUtf8ByteLength(text) {
  return new TextEncoder().encode(text || '').length;
}

export function getUserRole(user = getStoredUser()) {
  return user?.role || 'admin';
}

export function formatRoleLabel(role) {
  if (role === 'super_admin') return 'Super Admin';
  if (role === 'admin') return 'Admin';
  if (role === 'employee') return 'Employee';
  return 'User';
}

export function hasPermission(permKey, user = getStoredUser()) {
  if (!user) return false;
  const role = getUserRole(user);
  if (role === 'super_admin') {
    // Product owner has platform governance only — never client company private telemetry/reports.
    return permKey === 'admin_control';
  }
  if (role === 'admin') {
    return true;
  }
  return Boolean(user?.permissions?.[permKey]);
}

async function performFetch(path, { method = 'GET', body, accessToken = '', timeoutMs = 0 } = {}) {
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const headers = {};

  if (body !== undefined && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  let requestBody;
  if (body !== undefined) {
    requestBody = isFormData ? body : JSON.stringify(body);
  }

  const controller = timeoutMs > 0 && typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: requestBody,
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    const networkError = new Error(
      isTimeout
        ? 'Backend request timed out. Please make sure the server is responding.'
        : 'Unable to connect to the server. Make sure the backend is running.',
    );
    networkError.isNetworkError = true;
    throw networkError;
  } finally {
    if (timeoutId !== null) {
      clearTimeout(timeoutId);
    }
  }

  const rawText = await response.text();
  let data = null;

  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message =
      data?.detail ||
      data?.message ||
      `Server returned an unexpected error (${response.status}).`;
    const apiError = new Error(message);
    apiError.status = response.status;
    apiError.data = data;
    throw apiError;
  }

  return data ?? {};
}

export async function refreshAccessToken(timeoutMs = 0) {
  if (activeRefreshPromise) {
    return activeRefreshPromise;
  }

  const refreshToken = getRefreshToken();
  if (!refreshToken) {
    const missingErr = new Error('Session expired. Please sign in again.');
    missingErr.status = 401;
    throw missingErr;
  }

  activeRefreshPromise = (async () => {
    try {
      const data = await performFetch('/api/auth/refresh', {
        method: 'POST',
        body: { refresh_token: refreshToken },
        timeoutMs,
      });
      if (!data?.access_token) {
        const invalidErr = new Error('Refresh failed: no access token returned.');
        invalidErr.status = 401;
        throw invalidErr;
      }
      updateAuthTokens(data.access_token, data.refresh_token, data.user);
      return data.access_token;
    } catch (err) {
      if (err.status === 401 || err.status === 403) {
        clearAuthSession();
      }
      throw err;
    } finally {
      activeRefreshPromise = null;
    }
  })();

  return activeRefreshPromise;
}

export async function apiRequest(
  path,
  { method = 'GET', body, auth = false, skipRefresh = false, timeoutMs = 0 } = {},
) {
  let accessToken = auth ? getAuthToken() : '';
  const canRefresh = auth && !skipRefresh && path !== '/api/auth/refresh';

  if (canRefresh && !accessToken && getRefreshToken()) {
    accessToken = await refreshAccessToken(timeoutMs);
  }

  try {
    return await performFetch(path, { method, body, accessToken, timeoutMs });
  } catch (err) {
    if (err.status === 401 && canRefresh && getRefreshToken()) {
      const renewedToken = await refreshAccessToken(timeoutMs);
      return performFetch(path, { method, body, accessToken: renewedToken, timeoutMs });
    }
    throw err;
  }
}

export async function apiRequestBlob(
  path,
  { method = 'GET', body, auth = true, skipRefresh = false } = {},
) {
  const sendBinaryFetch = async (token) => {
    const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
    const headers = {};
    if (body !== undefined && !isFormData) {
      headers['Content-Type'] = 'application/json';
    }
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }

    let response;
    try {
      response = await fetch(`${API_BASE_URL}${path}`, {
        method,
        headers,
        body: body !== undefined ? (isFormData ? body : JSON.stringify(body)) : undefined,
      });
    } catch {
      const networkError = new Error(
        'Unable to connect to the server. Make sure the backend is running.',
      );
      networkError.isNetworkError = true;
      throw networkError;
    }

    if (!response.ok) {
      let message = `Server returned an unexpected error (${response.status}).`;
      try {
        const parsed = await response.json();
        message = parsed?.detail || parsed?.message || message;
      } catch {
        // Keep HTTP fallback message
      }
      const apiError = new Error(message);
      apiError.status = response.status;
      throw apiError;
    }

    return {
      blob: await response.blob(),
      reportId: response.headers.get('X-Report-Id') || '',
      contentDisposition: response.headers.get('Content-Disposition') || '',
    };
  };

  let accessToken = auth ? getAuthToken() : '';
  const canRefresh = auth && !skipRefresh;
  if (canRefresh && !accessToken && getRefreshToken()) {
    accessToken = await refreshAccessToken();
  }

  try {
    return await sendBinaryFetch(accessToken);
  } catch (err) {
    if (err.status === 401 && canRefresh && getRefreshToken()) {
      const renewedToken = await refreshAccessToken();
      return sendBinaryFetch(renewedToken);
    }
    throw err;
  }
}
