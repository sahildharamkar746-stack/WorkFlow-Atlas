export type ActorRole = "candidate" | "employer" | "reviewer" | "service";

export interface AuthenticatedActor {
  userId: string;
  role: ActorRole;
  /** Optional server-verified principal identifier for employer/reviewer scoping. */
  principalId?: string;
}

export type AuthResult =
  | {
      ok: true;
      actor: AuthenticatedActor;
    }
  | {
      ok: false;
      status: 401 | 403 | 503;
      code: "UNAUTHORIZED" | "FORBIDDEN" | "AUTH_UNAVAILABLE";
      message: string;
    };

export interface RequestAuthenticator {
  authenticate(request: Request): Promise<AuthResult>;
}
