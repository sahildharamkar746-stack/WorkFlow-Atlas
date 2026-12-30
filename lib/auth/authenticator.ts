import { z } from "zod";
import type { ActorRole, AuthResult, RequestAuthenticator } from "@/types/auth";

const uuidSchema = z.uuid();

type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

const supabaseUserResponseSchema = z.object({
  id: uuidSchema,
  app_metadata: z.record(z.string(), z.unknown()).optional(),
});

function resolveServerRole(appMetadata: Record<string, unknown> | undefined): ActorRole | null {
  const rawRole = appMetadata?.role;
  if (rawRole === "employer" || rawRole === "reviewer" || rawRole === "candidate") {
    return rawRole;
  }
  return null;
}

function resolvePrincipalId(appMetadata: Record<string, unknown> | undefined): string | undefined {
  const rawPrincipal = appMetadata?.principal_id;
  if (typeof rawPrincipal === "string" && rawPrincipal.trim().length > 0 && rawPrincipal.length <= 256) {
    return rawPrincipal.trim();
  }
  return undefined;
}

/**
 * Verifies Supabase Auth Bearer tokens via /auth/v1/user, matching Member 2's
 * authentication mechanism while reading roles strictly from server-controlled app_metadata.
 */
export class SupabaseBearerAuthenticator implements RequestAuthenticator {
  private readonly url: string;
  private readonly anonKey: string;
  private readonly fetcher: FetchLike;

  constructor(url: string, anonKey: string, fetcher: FetchLike = fetch) {
    this.url = url.replace(/\/$/, "");
    this.anonKey = anonKey;
    this.fetcher = fetcher;
  }

  async authenticate(request: Request): Promise<AuthResult> {
    const authorization = request.headers.get("authorization") ?? "";
    const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
    if (!match) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "A valid Bearer token is required.",
      };
    }

    let response: Response;
    try {
      response = await this.fetcher(`${this.url}/auth/v1/user`, {
        method: "GET",
        headers: {
          apikey: this.anonKey,
          authorization: `Bearer ${match[1]}`,
        },
      });
    } catch {
      return {
        ok: false,
        status: 503,
        code: "AUTH_UNAVAILABLE",
        message: "Authentication service could not be reached.",
      };
    }

    if (response.status === 401 || response.status === 403) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "The Bearer token is invalid or expired.",
      };
    }

    if (!response.ok) {
      return {
        ok: false,
        status: 503,
        code: "AUTH_UNAVAILABLE",
        message: "Authentication verification returned an unexpected status.",
      };
    }

    const body: unknown = await response.json().catch(() => null);
    const parsed = supabaseUserResponseSchema.safeParse(body);
    if (!parsed.success) {
      return {
        ok: false,
        status: 401,
        code: "UNAUTHORIZED",
        message: "Authenticated user identity could not be verified.",
      };
    }

    const role = resolveServerRole(parsed.data.app_metadata);
    if (!role) {
      return {
        ok: false,
        status: 403,
        code: "FORBIDDEN",
        message: "Authenticated account does not have a valid server-assigned role.",
      };
    }

    return {
      ok: true,
      actor: {
        userId: parsed.data.id,
        role,
        principalId: resolvePrincipalId(parsed.data.app_metadata),
      },
    };
  }
}

export function createUnconfiguredAuthenticator(): RequestAuthenticator {
  return {
    async authenticate(): Promise<AuthResult> {
      return {
        ok: false,
        status: 503,
        code: "AUTH_UNAVAILABLE",
        message: "Authentication environment variables are not configured.",
      };
    },
  };
}

export function createEnvAuthenticator(
  env: Record<string, string | undefined> = process.env,
): RequestAuthenticator {
  const url = env.SUPABASE_URL?.trim();
  const anonKey = env.SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) {
    return createUnconfiguredAuthenticator();
  }
  return new SupabaseBearerAuthenticator(url, anonKey);
}
