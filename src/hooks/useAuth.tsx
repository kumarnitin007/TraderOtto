"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { User } from "@supabase/supabase-js";
import { Capacitor } from "@capacitor/core";
import { App } from "@capacitor/app";
import { Browser } from "@capacitor/browser";
import { applyDefaultSection, LAND_ON_DEFAULT_KEY } from "@/lib/screenCache";
import {
  getSupabaseClient,
  isServiceRoleKey,
  isSupabaseConfigured,
} from "@/lib/supabase";

export type AuthMethod = "apple" | "google" | "otp" | "password" | "signup" | "demo";

export type AuthUser = {
  id: string;
  email: string;
  method: AuthMethod;
};

type AuthContextValue = {
  user: AuthUser | null;
  loading: boolean;
  configured: boolean;
  usingServiceRole: boolean;
  error: string;
  signInWithPassword: (email: string, password: string) => Promise<boolean>;
  signUpWithPassword: (email: string, password: string) => Promise<string | null>;
  sendOtp: (email: string) => Promise<boolean>;
  verifyOtp: (email: string, token: string) => Promise<boolean>;
  signInWithOAuth: (provider: "google" | "apple") => Promise<boolean>;
  resetPassword: (email: string) => Promise<boolean>;
  /** True after the user opened a password-reset email link and still has to choose a new password. */
  recovering: boolean;
  updatePassword: (password: string) => Promise<boolean>;
  cancelRecovery: () => Promise<void>;
  skipLogin: () => void;
  signOut: () => Promise<void>;
};

const BYPASS_KEY = "trader-otto:bypass-auth";
const BYPASS_USER: AuthUser = {
  id: "local-bypass",
  email: "bypass@local",
  method: "demo",
};

const AuthContext = createContext<AuthContextValue | null>(null);

function hasBypassCookie() {
  return document.cookie
    .split(";")
    .some((part) => part.trim() === `${BYPASS_KEY}=1`);
}

function setBypassCookie(enabled: boolean) {
  document.cookie = enabled
    ? `${BYPASS_KEY}=1; Path=/; Max-Age=2592000; SameSite=Lax`
    : `${BYPASS_KEY}=; Path=/; Max-Age=0; SameSite=Lax`;
}

function mapUser(user: User): AuthUser {
  const provider = user.app_metadata?.provider;
  const method: AuthMethod =
    provider === "google"
      ? "google"
      : provider === "apple"
        ? "apple"
        : "password";
  return {
    id: user.id,
    email: user.email ?? "",
    method,
  };
}

function messageFrom(error: { message?: string } | null) {
  return error?.message || "Something went wrong. Try again.";
}

function missingConfigMessage() {
  if (isServiceRoleKey()) {
    return "Use the anon public key in NEXT_PUBLIC_SUPABASE_ANON_KEY, not the service role.";
  }
  return "Supabase is not configured.";
}

function authRedirectUrl() {
  return Capacitor.isNativePlatform()
    ? "com.traderotto.app://auth/callback"
    : `${window.location.origin}/auth/callback`;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [recovering, setRecovering] = useState(false);
  const configured = isSupabaseConfigured();
  const usingServiceRole = isServiceRoleKey();

  useEffect(() => {
    const bypass = hasBypassCookie();
    const supabase = getSupabaseClient();
    if (!supabase) {
      setUser(bypass ? BYPASS_USER : null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    supabase.auth.getSession().then(({ data }) => {
      if (cancelled) return;
      if (data.session?.user) setUser(mapUser(data.session.user));
      else setUser(bypass ? BYPASS_USER : null);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (_event === "PASSWORD_RECOVERY") setRecovering(true);
      if (session?.user) {
        if (
          _event === "SIGNED_IN" &&
          sessionStorage.getItem(LAND_ON_DEFAULT_KEY) === "1"
        ) {
          sessionStorage.removeItem(LAND_ON_DEFAULT_KEY);
          applyDefaultSection();
        }
        setBypassCookie(false);
        const next = mapUser(session.user);
        setUser((current) =>
          current &&
          current.id === next.id &&
          current.email === next.email &&
          current.method === next.method
            ? current
            : next
        );
        return;
      }
      const stillBypass = hasBypassCookie();
      setUser(stillBypass ? BYPASS_USER : null);
    });

    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const listener = App.addListener("appUrlOpen", async ({ url }) => {
      if (!url.startsWith("com.traderotto.app://auth/callback")) return;
      const callback = new URL(url);
      const code = callback.searchParams.get("code");
      const supabase = getSupabaseClient();
      if (code && supabase) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (!exchangeError) {
          sessionStorage.removeItem(LAND_ON_DEFAULT_KEY);
          applyDefaultSection();
        }
      }
      await Browser.close().catch(() => undefined);
    });
    return () => {
      void listener.then((handle) => handle.remove());
    };
  }, []);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    const supabase = getSupabaseClient();
    setError("");
    if (!supabase) {
      setError(missingConfigMessage());
      return false;
    }
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email,
      password,
    });
    if (signInError) {
      setError(messageFrom(signInError));
      return false;
    }
    applyDefaultSection();
    return true;
  }, []);

  const signUpWithPassword = useCallback(async (email: string, password: string) => {
    const supabase = getSupabaseClient();
    setError("");
    if (!supabase) {
      setError(missingConfigMessage());
      return null;
    }
    const { data, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: {
        emailRedirectTo: authRedirectUrl(),
      },
    });
    if (signUpError) {
      setError(messageFrom(signUpError));
      return null;
    }
    if (data.session?.user) return null;
    return "Check your email to confirm the account, then sign in.";
  }, []);

  const sendOtp = useCallback(async (email: string) => {
    const supabase = getSupabaseClient();
    setError("");
    if (!supabase) {
      setError(missingConfigMessage());
      return false;
    }
    const { error: otpError } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    });
    if (otpError) {
      setError(messageFrom(otpError));
      return false;
    }
    return true;
  }, []);

  const verifyOtp = useCallback(async (email: string, token: string) => {
    const supabase = getSupabaseClient();
    setError("");
    if (!supabase) {
      setError(missingConfigMessage());
      return false;
    }
    const { error: verifyError } = await supabase.auth.verifyOtp({
      email,
      token,
      type: "email",
    });
    if (verifyError) {
      setError(messageFrom(verifyError));
      return false;
    }
    applyDefaultSection();
    return true;
  }, []);

  const signInWithOAuth = useCallback(async (provider: "google" | "apple") => {
    const supabase = getSupabaseClient();
    setError("");
    if (!supabase) {
      setError(missingConfigMessage());
      return false;
    }
    sessionStorage.setItem(LAND_ON_DEFAULT_KEY, "1");
    const redirectTo = authRedirectUrl();
    const { data, error: oauthError } = await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo,
        skipBrowserRedirect: Capacitor.isNativePlatform(),
      },
    });
    if (oauthError) {
      sessionStorage.removeItem(LAND_ON_DEFAULT_KEY);
      setError(messageFrom(oauthError));
      return false;
    }
    if (Capacitor.isNativePlatform() && data.url) {
      await Browser.open({ url: data.url });
    }
    return true;
  }, []);

  const resetPassword = useCallback(async (email: string) => {
    const supabase = getSupabaseClient();
    setError("");
    if (!supabase) {
      setError(missingConfigMessage());
      return false;
    }
    const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: authRedirectUrl(),
    });
    if (resetError) {
      setError(messageFrom(resetError));
      return false;
    }
    return true;
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    const supabase = getSupabaseClient();
    setError("");
    if (!supabase) {
      setError(missingConfigMessage());
      return false;
    }
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) {
      setError(messageFrom(updateError));
      return false;
    }
    setRecovering(false);
    applyDefaultSection();
    return true;
  }, []);

  const cancelRecovery = useCallback(async () => {
    const supabase = getSupabaseClient();
    setError("");
    setRecovering(false);
    if (supabase) await supabase.auth.signOut();
    setUser(null);
  }, []);

  const skipLogin = useCallback(() => {
    setError("");
    applyDefaultSection();
    setBypassCookie(true);
    setUser(BYPASS_USER);
  }, []);

  const signOut = useCallback(async () => {
    const supabase = getSupabaseClient();
    setError("");
    setBypassCookie(false);
    if (supabase) await supabase.auth.signOut();
    setUser(null);
  }, []);

  const value = useMemo(
    () => ({
      user,
      loading,
      configured,
      usingServiceRole,
      error,
      signInWithPassword,
      signUpWithPassword,
      sendOtp,
      verifyOtp,
      signInWithOAuth,
      resetPassword,
      recovering,
      updatePassword,
      cancelRecovery,
      skipLogin,
      signOut,
    }),
    [
      user,
      loading,
      configured,
      usingServiceRole,
      error,
      signInWithPassword,
      signUpWithPassword,
      sendOtp,
      verifyOtp,
      signInWithOAuth,
      resetPassword,
      recovering,
      updatePassword,
      cancelRecovery,
      skipLogin,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
}
