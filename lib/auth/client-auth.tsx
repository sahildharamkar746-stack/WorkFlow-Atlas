"use client";

import { createContext, useContext, useState, useEffect, useCallback, ReactNode, useRef } from "react";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { ActorRole, AuthenticatedActor } from "@/types/auth";

export type AuthState = {
  isAuthenticated: boolean;
  token: string | null;
  actor: AuthenticatedActor | null;
  loading: boolean;
  error: string | null;
};

type AuthContextType = AuthState & {
  setToken: (token: string | null) => void;
  setActor: (actor: AuthenticatedActor | null) => void;
  clearAuth: () => void;
  setLoading: (loading: boolean) => void;
  setError: (error: string | null) => void;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
};

const AuthContext = createContext<AuthContextType | null>(null);

function resolveActorFromSession(session: any): AuthenticatedActor | null {
  if (!session?.access_token || !session?.user) {
    return null;
  }
  const appMetadata = session.user.app_metadata ?? {};
  const rawRole = appMetadata?.role;
  let role: ActorRole | null = null;
  if (rawRole === "candidate" || rawRole === "employer" || rawRole === "reviewer") {
    role = rawRole;
  }
  if (!role) {
    return null;
  }
  return {
    userId: session.user.id,
    role,
    principalId: appMetadata?.principal_id ?? undefined,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [actor, setActor] = useState<AuthenticatedActor | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const supabaseRef = useRef<SupabaseClient | null>(null);

  // Initialize Supabase client synchronously during render (env vars are baked into bundle at build/dev-server start).
  // This eliminates the race condition where callbacks could fire before the async useEffect completed.
  if (!supabaseRef.current) {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!supabaseUrl || !supabaseAnonKey) {
      // Configuration error — surface clearly so it cannot be confused with a timing issue.
      setError("Supabase configuration missing: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set.");
    } else {
      supabaseRef.current = createClient(supabaseUrl, supabaseAnonKey, {
        auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
      });
    }
  }

  // Restore session on mount and subscribe to auth state changes
  useEffect(() => {
    const supabase = supabaseRef.current;
    if (!supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;

    async function restoreSession(supabaseClient: SupabaseClient) {
      try {
        const { data, error } = await supabaseClient.auth.getSession();
        if (error) {
          setError(`Session restore failed: ${error.message}`);
          setLoading(false);
          return;
        }
        if (!mounted) return;
        if (data.session) {
          setToken(data.session.access_token);
          const actor = resolveActorFromSession(data.session);
          if (actor) {
            setActor(actor);
          } else {
            // Token is valid but role is missing/unsupported; keep token but no actor
            setActor(null);
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Session restore failed");
      } finally {
        if (mounted) {
          setLoading(false);
        }
      }
    }

    restoreSession(supabase);

    const { data: subscription } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!mounted) return;
      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED") {
        if (session?.access_token) {
          setToken(session.access_token);
          const actor = resolveActorFromSession(session);
          if (actor) {
            setActor(actor);
          }
        }
      } else if (event === "SIGNED_OUT") {
        setToken(null);
        setActor(null);
        setError(null);
      }
    });

    return () => {
      mounted = false;
      subscription?.subscription?.unsubscribe?.();
    };
  }, []);

  const clearAuth = useCallback(() => {
    setToken(null);
    setActor(null);
    setError(null);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    if (!supabaseRef.current) {
      setError("Authentication client is not initialized.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data, error } = await supabaseRef.current.auth.signInWithPassword({
        email,
        password,
      });
      if (error) {
        setError(error.message);
        setLoading(false);
        return;
      }
      if (!data.session) {
        setError("Login succeeded but no session was returned.");
        setLoading(false);
        return;
      }
      setToken(data.session.access_token);
      const actor = resolveActorFromSession(data.session);
      if (!actor) {
        setError("Authenticated account does not have a valid server-assigned role.");
        setToken(null);
        setLoading(false);
        return;
      }
      setActor(actor);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    if (!supabaseRef.current) {
      setToken(null);
      setActor(null);
      setError(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      // Use `scope: 'local'` so the local session is cleared regardless of the
      // server logout outcome (supabase-js `signOut()` defaults to `global`,
      // which keeps the local session when the server logout does not fully
      // revoke it). This is the recommended scope for a "Sign out" button.
      await supabaseRef.current.auth.signOut({ scope: 'local' });
    } catch {
      // Ignore sign-out errors; we clear local state regardless
    } finally {
      setToken(null);
      setActor(null);
      setError(null);
      setLoading(false);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    if (!supabaseRef.current) {
      setError("Authentication client is not initialized.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const { data, error } = await supabaseRef.current.auth.getSession();
      if (error) {
        setError(`Session refresh failed: ${error.message}`);
        setLoading(false);
        return;
      }
      if (!data.session) {
        setToken(null);
        setActor(null);
        setLoading(false);
        return;
      }
      setToken(data.session.access_token);
      const actor = resolveActorFromSession(data.session);
      if (actor) {
        setActor(actor);
      } else {
        setActor(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Session refresh failed");
    } finally {
      setLoading(false);
    }
  }, []);

  const value: AuthContextType = {
    isAuthenticated: !!token && !!actor,
    token,
    actor,
    loading,
    error,
    setToken,
    setActor,
    clearAuth,
    setLoading,
    setError,
    login,
    logout,
    refreshSession,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    // Graceful default for contexts without AuthProvider (e.g., server-side rendering, tests)
    return {
      isAuthenticated: false,
      token: null,
      actor: null,
      loading: false,
      error: null,
      setToken: () => {},
      setActor: () => {},
      clearAuth: () => {},
      setLoading: () => {},
      setError: () => {},
      login: async () => {},
      logout: async () => {},
      refreshSession: async () => {},
    };
  }
  return ctx;
}

export function hasRole(actorRole: ActorRole | undefined, requiredRole: ActorRole): boolean {
  return actorRole === requiredRole;
}
