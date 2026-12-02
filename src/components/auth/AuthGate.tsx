"use client";

import type { ReactNode } from "react";
import { LoginScreen } from "@/components/auth/LoginScreen";
import { SetPasswordScreen } from "@/components/auth/SetPasswordScreen";
import { useAuth } from "@/hooks/useAuth";

export function AuthGate({ children }: { children: ReactNode }) {
  const { user, loading, recovering } = useAuth();

  if (loading) {
    return <div className="min-h-screen bg-otto-bg" />;
  }
  if (!user) return <LoginScreen />;
  if (recovering) return <SetPasswordScreen />;
  return <>{children}</>;
}
