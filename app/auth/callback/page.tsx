"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Icon } from "@/components/dashboard/icons";
import {
  extractTrustedRole,
  MIN_INVITE_PASSWORD_LENGTH,
  parseInviteCallbackParams,
  resolveRoleDestination,
  sanitizeInternalRedirectPath,
  validateInvitePassword,
} from "@/lib/auth/invite-callback";
import type { ActorRole } from "@/types/auth";

type CallbackPhase = "verifying" | "ready_for_password" | "submitting" | "complete" | "error";

export default function AuthCallbackPage() {
  const router = useRouter();
  const supabaseRef = useRef<SupabaseClient | null>(null);
  const handledRef = useRef(false);

  const [phase, setPhase] = useState<CallbackPhase>("verifying");
  const [role, setRole] = useState<ActorRole | null>(null);
  const [nextPath, setNextPath] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const supabaseConfig = useMemo(() => {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    return url && anonKey ? { url, anonKey } : null;
  }, []);

  useEffect(() => {
    if (handledRef.current) return;
    handledRef.current = true;

    async function processCallback() {
      if (!supabaseConfig) {
        setErrorMessage("Authentication configuration is missing.");
        setPhase("error");
        return;
      }

      const supabase = createClient(supabaseConfig.url, supabaseConfig.anonKey, {
        auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false },
      });
      supabaseRef.current = supabase;

      const parsed = parseInviteCallbackParams(window.location.search, window.location.hash);

      // Scrub tokens/codes from browser URL bar and history immediately.
      if (window.location.search || window.location.hash) {
        window.history.replaceState({}, "", window.location.pathname);
      }

      if (parsed.kind === "error") {
        setErrorMessage(parsed.errorMessage);
        setPhase("error");
        return;
      }

      setNextPath(parsed.next);

      try {
        const authResult =
          parsed.kind === "pkce"
            ? await supabase.auth.exchangeCodeForSession(parsed.code)
            : await supabase.auth.setSession({
                access_token: parsed.accessToken,
                refresh_token: parsed.refreshToken,
              });

        if (authResult.error || !authResult.data.session) {
          setErrorMessage("This invitation link is invalid, expired, or has already been used.");
          setPhase("error");
          return;
        }

        const userResult = await supabase.auth.getUser();
        if (userResult.error || !userResult.data.user) {
          setErrorMessage("Unable to verify your invitation session.");
          setPhase("error");
          return;
        }

        const trustedRole = extractTrustedRole(
          userResult.data.user as { app_metadata?: Record<string, unknown> },
        );
        if (!trustedRole) {
          await supabase.auth.signOut({ scope: "local" });
          setErrorMessage("Your account does not yet have a server-assigned role. Contact an administrator.");
          setPhase("error");
          return;
        }

        setRole(trustedRole);
        setPhase("ready_for_password");
      } catch {
        setErrorMessage("Unable to process your invitation callback. Please request a new invitation.");
        setPhase("error");
      }
    }

    void processCallback();
  }, [supabaseConfig]);

  async function handleSubmitPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const validationError = validateInvitePassword(password, confirmPassword);
    if (validationError) {
      setErrorMessage(validationError);
      return;
    }

    const supabase = supabaseRef.current;
    if (!supabase) {
      setErrorMessage("Invitation session is not initialized. Please reopen your invitation link.");
      setPhase("error");
      return;
    }

    setErrorMessage(null);
    setPhase("submitting");
    try {
      const updateResult = await supabase.auth.updateUser({ password });
      if (updateResult.error) {
        setErrorMessage(updateResult.error.message);
        setPhase("ready_for_password");
        return;
      }

      const verifyResult = await supabase.auth.getUser();
      const verifiedRole = extractTrustedRole(
        verifyResult.data.user as { app_metadata?: Record<string, unknown> } | undefined,
      );
      if (verifyResult.error || !verifiedRole) {
        setErrorMessage("Password updated, but session verification failed. Please sign in on the login page.");
        setPhase("error");
        return;
      }

      setRole(verifiedRole);
      setPassword("");
      setConfirmPassword("");
      setPhase("complete");

      const safeDestination = sanitizeInternalRedirectPath(nextPath) ?? resolveRoleDestination(verifiedRole);
      router.replace(safeDestination);
    } catch {
      setErrorMessage("Failed to save your password. Please try again.");
      setPhase("ready_for_password");
    }
  }

  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <div className="eyebrow">WORKFLOW-ATLAS / INVITATION</div>
          <h1>Accept Invitation</h1>
          <p className="page-intro">
            Verify your invitation and set a password to activate your workspace account.
          </p>
        </div>
      </section>

      <div className="auth-login-shell">
        <section className="panel" aria-live="polite">
          {phase === "verifying" && (
            <p className="muted-small">Verifying your invitation session…</p>
          )}

          {phase === "error" && (
            <div style={{ display: "grid", gap: "0.75rem" }}>
              <span className="badge badge-danger" style={{ width: "fit-content" }}>Invitation unavailable</span>
              <p className="muted-small" role="alert">{errorMessage ?? "Invitation could not be verified."}</p>
              <Link href="/login" className="btn" style={{ width: "fit-content" }}>
                <Icon name="lock" size={14} /> Return to Sign In
              </Link>
            </div>
          )}

          {(phase === "ready_for_password" || phase === "submitting") && (
            <form onSubmit={handleSubmitPassword} style={{ display: "grid", gap: "0.9rem" }}>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.5rem" }}>
                <span className="micro-label">SET ACCOUNT PASSWORD</span>
                {role && <span className="badge badge-success">Role: {role}</span>}
              </div>
              {errorMessage && (
                <p className="muted-small" role="alert" style={{ color: "var(--danger, #b91c1c)" }}>
                  {errorMessage}
                </p>
              )}
              <label className="field">
                <span>New password (min {MIN_INVITE_PASSWORD_LENGTH} characters)</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={MIN_INVITE_PASSWORD_LENGTH}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Confirm password</span>
                <input
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={MIN_INVITE_PASSWORD_LENGTH}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                />
              </label>
              <button type="submit" className="btn btn-primary" disabled={phase === "submitting"}>
                {phase === "submitting" ? "Saving password…" : "Set Password & Continue"}
              </button>
            </form>
          )}

          {phase === "complete" && (
            <div style={{ display: "grid", gap: "0.75rem" }}>
              <span className="badge badge-success" style={{ width: "fit-content" }}>Account activated</span>
              <p className="muted-small">Redirecting to your {role ?? "assigned"} workspace…</p>
            </div>
          )}
        </section>
      </div>

      <div className="page-footnote" style={{ justifyContent: "flex-start" }}>
        <Icon name="shield" size={14} /> Roles are assigned strictly server-side and cannot be changed from this page.
      </div>
    </div>
  );
}
