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
  CompositeKeyResolver,
  SupabaseAuditRepository,
  SupabaseDisclosureRepository,
  SupabaseEvidenceReadAdapter,
  SupabaseKeyResolver,
  SupabaseProofRepository,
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

  const resolvers: KeyResolver[] = [];
  let envKeyParseError: string | null = null;
  try {
    const envResolver = createPublicKeyResolverFromEnv(env);
    if (envResolver) resolvers.push(envResolver);
  } catch {
    envKeyParseError = "Public key registry environment configuration is invalid";
  }

  resolvers.push(new SupabaseKeyResolver(client));

  const keyResolver: KeyResolver = envKeyParseError
    ? createFailClosedKeyResolver(envKeyParseError)
    : resolvers.length > 0
      ? new CompositeKeyResolver(resolvers)
      : new StaticKeyResolver([]);

  const authenticator = createEnvAuthenticator(env);
  const signingBoundary = createEnvSigningBoundary({ keyResolver, env });
  const proofRepository = new SupabaseProofRepository(client);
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
