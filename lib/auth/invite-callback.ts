import type { ActorRole } from "@/types/auth";

export const MIN_INVITE_PASSWORD_LENGTH = 12;

const ALLOWED_INTERNAL_PREFIXES = ["/candidate", "/employer", "/reviewer", "/login", "/"] as const;

export type ParsedInviteCallback =
  | { kind: "pkce"; code: string; next: string | null }
  | { kind: "implicit_invite"; accessToken: string; refreshToken: string; next: string | null }
  | { kind: "error"; errorCode: string; errorMessage: string };

/**
 * Allows only safe relative internal application paths to prevent open redirects.
 */
export function sanitizeInternalRedirectPath(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== "string") return null;
  const value = raw.trim();
  if (!value.startsWith("/") || value.startsWith("//") || value.includes("\\")) {
    return null;
  }
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    return null;
  }
  if (/^\/[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    return null;
  }
  const pathname = value.split(/[?#]/)[0] ?? "";
  const allowed = ALLOWED_INTERNAL_PREFIXES.some(
    (prefix) => pathname === prefix || (prefix !== "/" && pathname.startsWith(`${prefix}/`)),
  );
  return allowed ? value : null;
}

/**
 * Extracts role strictly from trusted server-controlled app_metadata.
 * Never reads user_metadata or URL query/hash parameters.
 */
export function extractTrustedRole(user: { app_metadata?: Record<string, unknown> } | null | undefined): ActorRole | null {
  const rawRole = user?.app_metadata?.role;
  if (rawRole === "candidate" || rawRole === "employer" || rawRole === "reviewer") {
    return rawRole;
  }
  return null;
}

export function resolveRoleDestination(role: ActorRole | null): string {
  if (role === "candidate") return "/candidate";
  if (role === "employer") return "/employer";
  if (role === "reviewer") return "/reviewer";
  return "/login";
}

/**
 * Parses Supabase invitation callback parameters without logging sensitive values.
 * Supports PKCE (?code=...) and invite implicit fragment (#access_token=...&type=invite).
 */
export function parseInviteCallbackParams(search: string, hash: string): ParsedInviteCallback {
  const query = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const fragment = new URLSearchParams(hash.startsWith("#") ? hash.slice(1) : hash);

  const errorCode = query.get("error_code") ?? fragment.get("error_code") ?? query.get("error") ?? fragment.get("error");
  if (errorCode) {
    const desc =
      query.get("error_description") ??
      fragment.get("error_description") ??
      "Invitation link is invalid or has expired.";
    return { kind: "error", errorCode, errorMessage: desc };
  }

  const safeNext = sanitizeInternalRedirectPath(query.get("next"));
  const code = query.get("code")?.trim();
  if (code) {
    return { kind: "pkce", code, next: safeNext };
  }

  const accessToken = fragment.get("access_token")?.trim();
  const refreshToken = fragment.get("refresh_token")?.trim();
  const type = fragment.get("type")?.trim();
  if (accessToken && refreshToken) {
    if (type !== "invite") {
      return {
        kind: "error",
        errorCode: "INVALID_CALLBACK_TYPE",
        errorMessage: "Only valid invitation callbacks are accepted on this page.",
      };
    }
    return { kind: "implicit_invite", accessToken, refreshToken, next: safeNext };
  }

  return {
    kind: "error",
    errorCode: "MISSING_CALLBACK_PARAMS",
    errorMessage: "No valid invitation token or authorization code was found in the callback URL.",
  };
}

export function validateInvitePassword(password: string, confirmPassword: string): string | null {
  if (!password || password.trim().length < MIN_INVITE_PASSWORD_LENGTH) {
    return `Password must be at least ${MIN_INVITE_PASSWORD_LENGTH} characters long.`;
  }
  if (password !== confirmPassword) {
    return "Password confirmation does not match.";
  }
  return null;
}
