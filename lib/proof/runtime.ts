import { createClient } from "@supabase/supabase-js";
import { createEnvAuthenticator } from "@/lib/auth/authenticator";
import { createPublicKeyResolverFromEnv, StaticKeyResolver } from "@/lib/crypto/key-registry";
import type { KeyResolver } from "@/lib/crypto/key-resolver";
import { assertServerOnlyExecution } from "@/lib/crypto/server-guard";
import { createEnvSigningBoundary } from "@/lib/crypto/signing-boundary";
import { createDisclosureAuthorizationService } from "@/lib/disclosure/authorization";
import { createProofHandlers } from "@/lib/proof/handlers";
import { ProofOrchestrationService } from "@/lib/proof/orchestrator";
import {
  AuthoritativeKeyResolver,
  SupabaseAtomicProofRepository,
  SupabaseAuditRepository,
  SupabaseDisclosureRepository,
  SupabaseEvidenceReadAdapter,
  SupabaseKeyResolver,
} from "@/lib/supabase/crypto-adapters";

function createFailClosedKeyResolver(message: string): KeyResolver {
  return {
    async resolveKey() {
      throw new Error(message);
    },
  };
}

function createMissingConfigResponse(): Response {
  return Response.json(
    {
      error: {
        code: "SERVICE_UNAVAILABLE",
        message: "Server database configuration is missing",
      },
    },
    { status: 503 },
  );
}

/**
 * Resolves the authoritative key resolver for runtime verification and signing.
 * When a database key resolver is present, database key lifecycle state is strictly
 * authoritative: stale environment entries never override DB states or DB errors,
 * and keys absent from the database fail closed as unknown.
 */
export function buildRuntimeKeyResolver(options: {
  dbResolver?: KeyResolver;
  env?: Record<string, string | undefined>;
}): KeyResolver {
  const env = options.env ?? process.env;
  let envResolver: StaticKeyResolver | null = null;
  let envKeyParseError: string | null = null;

  try {
    envResolver = createPublicKeyResolverFromEnv(env);
  } catch {
    envKeyParseError = "Public key registry environment configuration is invalid";
  }

  if (envKeyParseError) {
    return createFailClosedKeyResolver(envKeyParseError);
  }

  if (options.dbResolver) {
    return new AuthoritativeKeyResolver({
      primary: options.dbResolver,
      fallback: envResolver ?? undefined,
      allowFallbackWhenPrimaryMissing: false,
    });
  }

  return envResolver ?? new StaticKeyResolver([]);
}

/**
 * Builds runtime proof API handlers bound to server-only environment configuration.
 * Fails closed with 503 if Supabase or signing boundaries are unconfigured.
 */
export function createRuntimeProofHandlers(
  env: Record<string, string | undefined> = process.env,
) {
  assertServerOnlyExecution("createRuntimeProofHandlers");

  const supabaseUrl = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!supabaseUrl || !serviceRoleKey) {
    const unavailable = async () => createMissingConfigResponse();
    return {
      createProof: unavailable,
      listProofs: unavailable,
      getProof: unavailable,
      transitionProofStatus: unavailable,
      revokeProof: unavailable,
      verifyStoredProof: unavailable,
      verifyStandaloneProof: unavailable,
      getPublicKey: async (keyId: string) => {
        try {
          const envResolver = createPublicKeyResolverFromEnv(env);
          if (!envResolver) return createMissingConfigResponse();
          return createProofHandlers({
            authenticator: createEnvAuthenticator(env),
            orchestrator: {} as ProofOrchestrationService,
            keyResolver: envResolver,
          }).getPublicKey(keyId);
        } catch {
          return createMissingConfigResponse();
        }
      },
    };
  }

  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const keyResolver = buildRuntimeKeyResolver({
    dbResolver: new SupabaseKeyResolver(client),
    env,
  });

  const authenticator = createEnvAuthenticator(env);
  const signingBoundary = createEnvSigningBoundary({ keyResolver, env });
  const proofRepository = new SupabaseAtomicProofRepository(client);
  const evidenceReader = new SupabaseEvidenceReadAdapter(client);
  const auditRepository = new SupabaseAuditRepository(client);
  const disclosureAuthorizer = createDisclosureAuthorizationService(
    new SupabaseDisclosureRepository(client),
  );

  const orchestrator = new ProofOrchestrationService({
    proofRepository,
    evidenceReader,
    keyResolver,
    signingBoundary,
    auditRepository,
    disclosureAuthorizer,
  });

  return createProofHandlers({
    authenticator,
    orchestrator,
    keyResolver,
  });
}
