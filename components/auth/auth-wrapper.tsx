"use client";

import { ReactNode } from "react";
import { AuthProvider } from "@/lib/auth/client-auth";

export function AuthWrapper({ children }: { children: ReactNode }) {
  return <AuthProvider>{children}</AuthProvider>;
}
