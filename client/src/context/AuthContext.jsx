import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { authApi } from '../services/authApi';
import { setAccessToken } from '../services/apiClient';
import { disconnectSocket } from '../collaboration/socket';

const AuthContext = createContext(null);

// All tabs share one refresh-token cookie, so a login or logout in one tab changes who every
// other tab is signed in as. Tabs announce those changes here so the others can catch up.
const AUTH_CHANNEL = 'collabcode-auth';

function createAuthChannel() {
  return typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(AUTH_CHANNEL);
}

const userIdOf = (u) => (u ? String(u.id || u._id) : null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const channelRef = useRef(null);
  const userIdRef = useRef(null);

  useEffect(() => {
    userIdRef.current = userIdOf(user);
  }, [user]);

  const announce = useCallback((message) => {
    try {
      channelRef.current?.postMessage(message);
    } catch {
      // Channel closed (tab unloading); nothing to do.
    }
  }, []);

  // Follow logins and logouts that happen in other tabs.
  useEffect(() => {
    const channel = createAuthChannel();
    channelRef.current = channel;
    if (!channel) return undefined;

    channel.onmessage = (event) => {
      const { type, userId } = event.data || {};
      if (type === 'logout') {
        disconnectSocket();
        setAccessToken(null);
        setUser(null);
      } else if (type === 'login' && userId !== userIdRef.current) {
        // A different account is now signed in. Reload so this tab's data, socket and
        // in-memory token all belong to that account instead of the previous one.
        window.location.reload();
      }
    };

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, []);

  // Initialize session on mount
  useEffect(() => {
    async function initAuth() {
      // Check if user has an existing session cookie
      const hasSession = localStorage.getItem('has_session') === 'true';
      if (!hasSession) {
        setLoading(false);
        return;
      }

      try {
        const refreshData = await authApi.refresh();
        if (refreshData?.accessToken) {
          const meData = await authApi.getMe();
          setUser(meData?.user || null);
        }
      } catch (err) {
        console.warn('[Auth] Session restoration failed:', err.message);
        setUser(null);
        setAccessToken(null);
      } finally {
        setLoading(false);
      }
    }

    initAuth();
  }, []);

  const login = useCallback(async (credentials) => {
    setError(null);
    try {
      const data = await authApi.login(credentials);
      setUser(data.user);
      announce({ type: 'login', userId: userIdOf(data.user) });
      return data.user;
    } catch (err) {
      setError(err.message || 'Login failed.');
      throw err;
    }
  }, [announce]);

  const register = useCallback(async (formData) => {
    setError(null);
    try {
      const data = await authApi.register(formData);
      setUser(data.user);
      announce({ type: 'login', userId: userIdOf(data.user) });
      return data.user;
    } catch (err) {
      setError(err.message || 'Registration failed.');
      throw err;
    }
  }, [announce]);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch (err) {
      console.warn('[Auth] Logout warning:', err);
    } finally {
      // Drop the socket too, otherwise the next user to log in on this tab would
      // reuse a connection authenticated as the previous user.
      disconnectSocket();
      setUser(null);
      setAccessToken(null);
      announce({ type: 'logout' });
    }
  }, [announce]);

  const refreshUser = useCallback(async () => {
    try {
      const data = await authApi.getMe();
      setUser(data.user);
      return data.user;
    } catch (err) {
      setUser(null);
      throw err;
    }
  }, []);

  const value = {
    user,
    loading,
    error,
    login,
    register,
    logout,
    refreshUser
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
