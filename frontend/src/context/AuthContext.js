'use client';

import { createContext, useState, useContext, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { api } from '../utils/api';
import { buildStore, setBuildOwner } from '../utils/builds';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  // Every change of user goes through here: the build cache and any save still
  // waiting are dropped before anyone else can be signed in.
  const applyUser = (next) => {
    setBuildOwner(next?.id ?? null);
    setUser(next);
  };

  useEffect(() => {
    const check = async () => {
      try {
        const data = await api.auth.me();
        applyUser(data.user);
      } catch {
        applyUser(null);
      } finally {
        setLoading(false);
      }
    };
    check();
  }, []);

  const login = async (usernameOrEmail, password) => {
    try {
      const data = await api.auth.login({ usernameOrEmail, password });
      applyUser(data.user);
      return { success: true };
    } catch (err) {
      return { success: false, message: err.message };
    }
  };

  const logout = async () => {
    // Send a waiting build edit while this session is still ours (but don't let a
    // dead network hold up signing out), then forget it before the cookie goes.
    await Promise.race([buildStore.flushAll(), new Promise((resolve) => setTimeout(resolve, 2000))]);
    setBuildOwner(null);
    try {
      await api.auth.logout();
    } catch {}
    applyUser(null);
    router.push('/');
  };

  const refreshUser = async () => {
    try {
      const data = await api.auth.me();
      applyUser(data.user);
      return data.user;
    } catch (err) {
      throw err;
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refreshUser }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
