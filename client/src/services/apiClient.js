import axios from 'axios';

// Storage helper for in-memory token with fallback
let inMemoryAccessToken = null;

export function setAccessToken(token) {
  inMemoryAccessToken = token;
  if (token) {
    localStorage.setItem('has_session', 'true');
  } else {
    localStorage.removeItem('has_session');
  }
}

export function getAccessToken() {
  return inMemoryAccessToken;
}

// Vite only exposes VITE_* variables by default (see envPrefix in vite.config.js).
// Empty string = same origin (the Vite dev proxy forwards /api and /socket.io).
export const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  import.meta.env.API_BASE_URL ||
  ''
).replace(/\/+$/, '');

const apiClient = axios.create({
  baseURL: `${API_BASE_URL}/api/v1`,
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json'
  }
});

// Request interceptor: attach Bearer token
apiClient.interceptors.request.use(
  (config) => {
    if (inMemoryAccessToken) {
      config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

// Single in-flight refresh request shared by every caller. Refresh tokens are rotated
// on each use, so two parallel refreshes (React StrictMode double effects, several
// requests hitting 401 at once) would make the second one fail and log the user out.
let refreshPromise = null;

export function refreshAccessToken() {
  if (!refreshPromise) {
    refreshPromise = axios
      .post(`${API_BASE_URL}/api/v1/auth/refresh`, {}, { withCredentials: true })
      .then((response) => {
        const newAccessToken = response.data?.data?.accessToken;
        if (!newAccessToken) {
          throw new Error('Refresh response did not include an access token.');
        }
        setAccessToken(newAccessToken);
        return newAccessToken;
      })
      .catch((err) => {
        setAccessToken(null);
        throw err.response?.data?.error || { message: err.message || 'Session expired.' };
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

// Response interceptor: handle 401 with transparent refresh
apiClient.interceptors.response.use(
  (response) => response.data,
  async (error) => {
    const originalRequest = error.config;

    // Do not attempt refresh on auth endpoints
    if (
      originalRequest?.url?.includes('/auth/login') ||
      originalRequest?.url?.includes('/auth/register') ||
      originalRequest?.url?.includes('/auth/refresh') ||
      originalRequest?.url?.includes('/auth/forgot-password') ||
      originalRequest?.url?.includes('/auth/reset-password')
    ) {
      const errResponse = error.response?.data?.error || {
        message: error.message || 'An error occurred.'
      };
      return Promise.reject(errResponse);
    }

    if (error.response?.status === 401 && originalRequest && !originalRequest._retry) {
      originalRequest._retry = true;
      try {
        const newAccessToken = await refreshAccessToken();
        originalRequest.headers.Authorization = `Bearer ${newAccessToken}`;
        return apiClient(originalRequest);
      } catch (refreshErr) {
        return Promise.reject(refreshErr);
      }
    }

    const errResponse = error.response?.data?.error || {
      message: error.message || 'An unexpected error occurred.'
    };
    return Promise.reject(errResponse);
  }
);

export default apiClient;
