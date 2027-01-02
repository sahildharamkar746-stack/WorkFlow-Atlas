import { describe, expect, it } from "vitest";
import {
  extractTrustedRole,
  MIN_INVITE_PASSWORD_LENGTH,
  parseInviteCallbackParams,
  resolveRoleDestination,
  sanitizeInternalRedirectPath,
  validateInvitePassword,
} from "@/lib/auth/invite-callback";

describe("Invitation callback & password setup security", () => {
  it("parses a valid PKCE invitation callback code", () => {
    const parsed = parseInviteCallbackParams("?code=pkce-code-123&next=/candidate", "");
    expect(parsed).toEqual({
      kind: "pkce",
      code: "pkce-code-123",
      next: "/candidate",
    });
  });

  it("parses a valid implicit invite fragment", () => {
    const parsed = parseInviteCallbackParams("", "#access_token=tok-a&refresh_token=tok-r&type=invite");
    expect(parsed).toEqual({
      kind: "implicit_invite",
      accessToken: "tok-a",
      refreshToken: "tok-r",
      next: null,
    });
  });

  it("rejects non-invite implicit callback types and missing parameters", () => {
    const recovery = parseInviteCallbackParams("", "#access_token=tok-a&refresh_token=tok-r&type=recovery");
    expect(recovery.kind).toBe("error");

    const empty = parseInviteCallbackParams("", "");
    expect(empty.kind).toBe("error");
    if (empty.kind === "error") {
      expect(empty.errorCode).toBe("MISSING_CALLBACK_PARAMS");
    }
  });

  it("surfaces expired or invalid callback errors safely", () => {
    const expired = parseInviteCallbackParams("?error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired", "");
    expect(expired).toEqual({
      kind: "error",
      errorCode: "otp_expired",
      errorMessage: "Email link is invalid or has expired",
    });
  });

  it("prevents open redirects on untrusted next parameters", () => {
    expect(sanitizeInternalRedirectPath("https://evil.example/steal")).toBeNull();
    expect(sanitizeInternalRedirectPath("//evil.example/steal")).toBeNull();
    expect(sanitizeInternalRedirectPath("javascript:alert(1)")).toBeNull();
    expect(sanitizeInternalRedirectPath("/\\evil.example")).toBeNull();
    expect(sanitizeInternalRedirectPath("/employer/verify")).toBe("/employer/verify");
    expect(sanitizeInternalRedirectPath("/candidate/passport")).toBe("/candidate/passport");
    expect(sanitizeInternalRedirectPath("/reviewer")).toBe("/reviewer");
  });

  it("never reads user_metadata or URL params for role authorization", () => {
    expect(
      extractTrustedRole({
        app_metadata: {},
        user_metadata: { role: "reviewer" },
      } as { app_metadata?: Record<string, unknown> }),
    ).toBeNull();

    expect(extractTrustedRole({ app_metadata: { role: "employer" } })).toBe("employer");
    expect(resolveRoleDestination("candidate")).toBe("/candidate");
    expect(resolveRoleDestination("employer")).toBe("/employer");
    expect(resolveRoleDestination("reviewer")).toBe("/reviewer");
    expect(resolveRoleDestination(null)).toBe("/login");
  });

  it("enforces invitation password policy", () => {
    expect(validateInvitePassword("short", "short")).toContain(String(MIN_INVITE_PASSWORD_LENGTH));
    expect(validateInvitePassword("a-very-strong-password", "different-password")).toMatch(/does not match/i);
    expect(validateInvitePassword("   ", "   ")).not.toBeNull();
    expect(validateInvitePassword("a-very-strong-password-123", "a-very-strong-password-123")).toBeNull();
  });
});
