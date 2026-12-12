const rawBaseUrl = import.meta.env.VITE_API_URL || 'http://localhost:8000';
export const API_BASE_URL = rawBaseUrl.replace(/\/+$/, '');

const TOKEN_KEY = 'token';
const USER_KEY = 'user';
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function getAuthToken() {
  return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY) || '';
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

export function saveAuthSession(token, user, rememberMe = true) {
  clearAuthSession();
  const storage = rememberMe ? localStorage : sessionStorage;
  storage.setItem(TOKEN_KEY, token);
  storage.setItem(USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event('cyberscope-user-updated'));
}

export function updateStoredUser(user) {
  const storage = localStorage.getItem(TOKEN_KEY) ? localStorage : sessionStorage;
  storage.setItem(USER_KEY, JSON.stringify(user));
  window.dispatchEvent(new Event('cyberscope-user-updated'));
}

export function clearAuthSession() {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
  window.dispatchEvent(new Event('cyberscope-user-updated'));
}

export function isValidEmail(email) {
  return EMAIL_REGEX.test((email || '').trim());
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
  if (role === 'super_admin' || role === 'admin') {
    return true;
  }
  return Boolean(user?.permissions?.[permKey]);
}

export async function apiRequest(path, { method = 'GET', body, auth = false } = {}) {
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const headers = {};

  if (body !== undefined && !isFormData) {
    headers['Content-Type'] = 'application/json';
  }

  if (auth) {
    const token = getAuthToken();
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  }

  let requestBody;
  if (body !== undefined) {
    requestBody = isFormData ? body : JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: requestBody,
    });
  } catch {
    const networkError = new Error(
      'Unable to connect to the server. Make sure the backend is running.',
    );
    networkError.isNetworkError = true;
    throw networkError;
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
