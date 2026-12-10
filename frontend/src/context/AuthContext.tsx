import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { User, UserUpdate, SchemeType, LanguageType } from '../types';
import { api } from '../api/client';

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (data: {
    email: string;
    password: string;
    business_name?: string;
    gstin?: string;
    state_code?: string;
    scheme: SchemeType;
    language: LanguageType;
  }) => Promise<void>;
  updateProfile: (data: UserUpdate) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

const readStoredToken = (): string | null => {
  try {
    return localStorage.getItem('khatagst_token');
  } catch {
    // Storage can be disabled (private mode, blocked cookies). Treat that as
    // signed out rather than crashing the provider during first render.
    return null;
  }
};

/** 401 is the only failure that means this token is no longer accepted. */
const isAuthRejection = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && (err as { status?: number }).status === 401;

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  /* The only source of a session is a token this browser stored after a real
     login or registration. Never seed one: a default token would silently sign
     every visitor in as whichever account it was minted for, and logging out
     could not stick because the next page load would put it back. */
  const [token, setToken] = useState<string | null>(readStoredToken);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  /* Bumped on every sign-out. A /me response that started under an older value
     is discarded, so a request still in flight when the owner logs out cannot
     put them back into a signed-in UI. */
  const sessionEpoch = useRef(0);

  const forgetToken = useCallback(() => {
    try {
      api.auth.logout();
    } catch (e) {
      // removeItem throws when storage is blocked. The in-memory state cleared
      // below is what the UI reads, so this session still signs out.
      console.warn('Could not clear the stored token from this browser:', e);
    }
  }, []);

  const fetchCurrentUser = useCallback(async () => {
    const epoch = sessionEpoch.current;

    if (!token) {
      setUser(null);
      setIsLoading(false);
      return;
    }

    try {
      const currentUser = await api.auth.getMe();
      if (epoch !== sessionEpoch.current) return; // signed out meanwhile
      setUser(currentUser);
    } catch (err) {
      if (epoch !== sessionEpoch.current) return; // signed out meanwhile

      // Only a rejected token ends the session. A cold start, timeout or 5xx is
      // temporary, so keep the token and let a later load retry rather than
      // silently signing the owner out over a flaky network.
      if (isAuthRejection(err)) {
        forgetToken();
        setToken(null);
        setUser(null);
      } else {
        console.warn('Could not verify the session; keeping the stored token for a retry:', err);
      }
    } finally {
      if (epoch === sessionEpoch.current) setIsLoading(false);
    }
  }, [token, forgetToken]);

  useEffect(() => {
    fetchCurrentUser();
    // fetchCurrentUser is derived from token, so token is the real trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  const login = async (email: string, password: string) => {
    const res = await api.auth.login(email, password);
    setToken(res.access_token);
    setUser(res.user);
  };

  const register = async (data: {
    email: string;
    password: string;
    business_name?: string;
    gstin?: string;
    state_code?: string;
    scheme: SchemeType;
    language: LanguageType;
  }) => {
    const res = await api.auth.register(data);
    setToken(res.access_token);
    setUser(res.user);
  };

  const updateProfile = async (data: UserUpdate) => {
    const updated = await api.auth.updateMe(data);
    setUser(updated);
  };

  const logout = useCallback(() => {
    // Invalidate anything still in flight before clearing state, so a /me that
    // resolves afterwards cannot sign the owner back in.
    sessionEpoch.current += 1;
    forgetToken();
    setToken(null);
    setUser(null);
    setIsLoading(false);
  }, [forgetToken]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        login,
        register,
        updateProfile,
        logout,
        refreshUser: fetchCurrentUser
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

