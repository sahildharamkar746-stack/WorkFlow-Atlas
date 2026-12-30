import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import { resolveStagingAuthSessions } from "../scripts/issue-staging-ephemeral-jwts.mjs";
import { prepareLiveStagingExecution, resolveRunnerPaths } from "../scripts/run-live-staging-security.mjs";
import {
  EXPECTED_STAGING_ORIGIN,
  EXPECTED_STAGING_PROJECT_REF,
  FORBIDDEN_PRODUCTION_PROJECT_REF,
  STAGING_SYNTHETIC_ACCOUNTS,
  buildIsolatedStagingEnv,
  createValidatedStagingClient,
  parseEnvFileContent,
  validateRequiredStagingVars,
  validateStagingTarget,
} from "../scripts/staging-target-guard.mjs";
import {
  assertSelectDeniedOrEmpty,
  revokeAndVerifyDisclosure,
} from "./helpers/live-staging-assertions";

function makeFakeJwt(sub: string, exp = 1999999999): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub, exp, role: "authenticated" })).toString("base64url");
  return `${header}.${payload}.fakesig`;
}

function makeExistingUsers() {
  return STAGING_SYNTHETIC_ACCOUNTS.map((acct, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index + 1}`,
    email: acct.email,
    email_confirmed_at: "2026-12-30T00:00:00.000Z",
    app_metadata: { provider: "email", providers: ["email"], ...acct.app_metadata },
    user_metadata: { email_verified: true, ...acct.user_metadata },
  }));
}

function makeValidRuntimeEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF,
    SUPABASE_URL: EXPECTED_STAGING_ORIGIN,
    SUPABASE_ANON_KEY: "anon-placeholder",
    SUPABASE_SERVICE_ROLE_KEY: "service-role-placeholder",
    WORKFLOW_ATLAS_SIGNING_KEY_ID: "staging-ed25519-2026-v1",
    STAGING_USER_ID_CANDIDATE_A: "81888878-42ca-4304-8c5a-d0458aa78ae8",
    STAGING_USER_ID_CANDIDATE_B: "bd2f10ca-c891-45fd-b183-c55c4c9811dc",
    STAGING_USER_ID_EMPLOYER_1: "38539cc4-1368-47aa-8b52-724426de977c",
    STAGING_JWT_CANDIDATE_A: "jwt-cand-a-placeholder",
    STAGING_JWT_CANDIDATE_B: "jwt-cand-b-placeholder",
    STAGING_JWT_EMPLOYER_1: "jwt-emp-1-placeholder",
    STAGING_JWT_EMPLOYER_2: "jwt-emp-2-placeholder",
    STAGING_JWT_REVIEWER_1: "jwt-rev-1-placeholder",
    STAGING_JWT_SPOOF_UNASSIGNED: "jwt-spoof-placeholder",
    ...overrides,
  };
}

describe("Cycle 003 Live Staging Execution Safety & Positive Allowlist", () => {
  it("1. accepts exact staging project reference and normalized HTTPS URL", () => {
    expect(
      validateStagingTarget({
        STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF,
        SUPABASE_URL: EXPECTED_STAGING_ORIGIN,
      }),
    ).toEqual({
      projectRef: EXPECTED_STAGING_PROJECT_REF,
      url: EXPECTED_STAGING_ORIGIN,
    });

    expect(
      validateStagingTarget({
        STAGING_PROJECT_REF: ` ${EXPECTED_STAGING_PROJECT_REF} `,
        SUPABASE_URL: `https://${EXPECTED_STAGING_PROJECT_REF.toUpperCase()}.supabase.co/`,
      }),
    ).toEqual({
      projectRef: EXPECTED_STAGING_PROJECT_REF,
      url: EXPECTED_STAGING_ORIGIN,
    });
  });

  it("2. explicitly rejects production project reference avpyrhawufdxgzbnqfhd in ref or URL", () => {
    expect(() =>
      validateStagingTarget({
        STAGING_PROJECT_REF: FORBIDDEN_PRODUCTION_PROJECT_REF,
        SUPABASE_URL: EXPECTED_STAGING_ORIGIN,
      }),
    ).toThrow(FORBIDDEN_PRODUCTION_PROJECT_REF);

    expect(() =>
      validateStagingTarget({
        STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF,
        SUPABASE_URL: `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co`,
      }),
    ).toThrow(FORBIDDEN_PRODUCTION_PROJECT_REF);

    expect(() =>
      validateStagingTarget({
        STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF,
        SUPABASE_URL: `${EXPECTED_STAGING_ORIGIN}/?target=${FORBIDDEN_PRODUCTION_PROJECT_REF}`,
      }),
    ).toThrow(FORBIDDEN_PRODUCTION_PROJECT_REF);
  });

  it("3. rejects unexpected project references, lookalike hosts, and non-canonical URLs", () => {
    for (const invalidTarget of [
      { STAGING_PROJECT_REF: "abcdefghijklmnopqrst", SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co" },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: "https://otherprojectref.supabase.co" },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: `${EXPECTED_STAGING_ORIGIN}.evil.com` },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: `http://${EXPECTED_STAGING_PROJECT_REF}.supabase.co` },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: `${EXPECTED_STAGING_ORIGIN}:5432` },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: `https://user:pass@${EXPECTED_STAGING_PROJECT_REF}.supabase.co` },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: `${EXPECTED_STAGING_ORIGIN}/rest/v1` },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: `${EXPECTED_STAGING_ORIGIN}?foo=bar` },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: `${EXPECTED_STAGING_ORIGIN}#frag` },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: "not-a-valid-url" },
    ]) {
      expect(() => validateStagingTarget(invalidTarget)).toThrow(/ABORTED:/);
    }
  });

  it("4. rejects missing or blank STAGING_PROJECT_REF", () => {
    for (const ref of [undefined, "", "   "]) {
      expect(() =>
        validateStagingTarget({
          STAGING_PROJECT_REF: ref,
          SUPABASE_URL: EXPECTED_STAGING_ORIGIN,
        }),
      ).toThrow(/Missing required STAGING_PROJECT_REF/);
    }
  });

  it("5. rejects missing or blank SUPABASE_URL", () => {
    for (const url of [undefined, "", "   "]) {
      expect(() =>
        validateStagingTarget({
          STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF,
          SUPABASE_URL: url,
        }),
      ).toThrow(/Missing required SUPABASE_URL/);
    }
  });

  it("6. prevents Supabase client construction before target validation succeeds", () => {
    const spyCases = [
      { STAGING_PROJECT_REF: FORBIDDEN_PRODUCTION_PROJECT_REF, SUPABASE_URL: EXPECTED_STAGING_ORIGIN },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co` },
      { STAGING_PROJECT_REF: "otherprojectref", SUPABASE_URL: "https://otherprojectref.supabase.co" },
      { STAGING_PROJECT_REF: undefined, SUPABASE_URL: EXPECTED_STAGING_ORIGIN },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: undefined },
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: "not-a-url" },
    ];

    for (const envCase of spyCases) {
      const createClientSpy = vi.fn();
      expect(() =>
        createValidatedStagingClient(
          envCase,
          { key: "anon-placeholder", roleLabel: "anon" },
          createClientSpy,
        ),
      ).toThrow();
      expect(createClientSpy).not.toHaveBeenCalled();
    }

    const emptyKeySpy = vi.fn();
    expect(() =>
      createValidatedStagingClient(
        { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: EXPECTED_STAGING_ORIGIN },
        { key: "  ", roleLabel: "service_role" },
        emptyKeySpy,
      ),
    ).toThrow(/Missing Supabase credential/);
    expect(emptyKeySpy).not.toHaveBeenCalled();

    const emptyJwtSpy = vi.fn();
    expect(() =>
      createValidatedStagingClient(
        { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: EXPECTED_STAGING_ORIGIN },
        { key: "anon-placeholder", jwt: " ", roleLabel: "authenticated" },
        emptyJwtSpy,
      ),
    ).toThrow(/Empty bearer JWT/);
    expect(emptyJwtSpy).not.toHaveBeenCalled();

    const validSpy = vi.fn(() => ({ stub: true }) as never);
    createValidatedStagingClient(
      { STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF, SUPABASE_URL: `${EXPECTED_STAGING_ORIGIN}/` },
      { key: "anon-placeholder", jwt: "jwt-placeholder", roleLabel: "authenticated" },
      validSpy,
    );
    expect(validSpy).toHaveBeenCalledTimes(1);
    expect(validSpy).toHaveBeenCalledWith(EXPECTED_STAGING_ORIGIN, "anon-placeholder", {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { authorization: "Bearer jwt-placeholder" } },
    });
  });

  it("isolates staging env via strict OS parent allowlist and prevents secret echoing", () => {
    const fileEnv = parseEnvFileContent(
      [
        "# comment",
        `STAGING_PROJECT_REF=${EXPECTED_STAGING_PROJECT_REF}`,
        `SUPABASE_URL="${EXPECTED_STAGING_ORIGIN}"`,
        "SUPABASE_ANON_KEY=staging-anon-secret",
        "SUPABASE_SERVICE_ROLE_KEY=staging-service-secret",
        "WORKFLOW_ATLAS_SIGNING_KEY_ID=staging-ed25519-2026-v1",
      ].join("\n"),
    );

    // Rejects production-contaminated parent shell variables even beyond SUPABASE_URL/STAGING_PROJECT_REF
    for (const badEnv of [
      { ...makeValidRuntimeEnv(), SUPABASE_URL: `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co` },
      { ...makeValidRuntimeEnv(), DATABASE_URL: `postgres://postgres@${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co:5432/postgres` },
    ]) {
      expect(() => buildIsolatedStagingEnv(fileEnv, badEnv)).toThrow(FORBIDDEN_PRODUCTION_PROJECT_REF);
    }

    // Strict allowlist keeps essential OS/Node env vars while dropping NODE_OPTIONS, DOTENV_*, DATABASE_URL, etc.
    const runtimeParent = makeValidRuntimeEnv({
      PATH: "C:\\Windows\\System32",
      SystemRoot: "C:\\Windows",
      NODE_OPTIONS: "--env-file=.env.local",
      DOTENV_CONFIG_PATH: ".env.local",
      VITE_SUPABASE_URL: "https://evil.example",
      DATABASE_URL: "postgres://ignored",
      POSTGRES_PASSWORD: "ignored",
      SUPABASE_EXTRA: "ignored",
      STAGING_UNRECOGNIZED: "ignored",
      SUPABASE_URL: "https://stale-unexpected.supabase.co",
      SUPABASE_SERVICE_ROLE_KEY: "stale-parent-service-secret",
      WORKFLOW_ATLAS_SIGNING_KEY_ID: "stale-parent-key-id",
    });
    const isolated = buildIsolatedStagingEnv(fileEnv, runtimeParent);
    expect(isolated.STAGING_LIVE_ACCEPTANCE).toBe("1");
    expect(isolated.PATH).toBe("C:\\Windows\\System32");
    expect(isolated.SystemRoot).toBe("C:\\Windows");
    expect(isolated.NODE_OPTIONS).toBeUndefined();
    expect(isolated.DOTENV_CONFIG_PATH).toBeUndefined();
    expect(isolated.VITE_SUPABASE_URL).toBeUndefined();
    expect(isolated.DATABASE_URL).toBeUndefined();
    expect(isolated.POSTGRES_PASSWORD).toBeUndefined();
    expect(isolated.SUPABASE_EXTRA).toBeUndefined();
    expect(isolated.STAGING_UNRECOGNIZED).toBeUndefined();
    expect(isolated.STAGING_PROJECT_REF).toBe(EXPECTED_STAGING_PROJECT_REF);
    expect(isolated.SUPABASE_URL).toBe(EXPECTED_STAGING_ORIGIN);
    expect(isolated.SUPABASE_SERVICE_ROLE_KEY).toBe("staging-service-secret");
    expect(isolated.WORKFLOW_ATLAS_SIGNING_KEY_ID).toBe("staging-ed25519-2026-v1");

    // Rejects unexpected STAGING_PROJECT_REF or userinfo URL without echoing raw secrets in errors
    try {
      validateStagingTarget({
        STAGING_PROJECT_REF: "super-secret-token-pasted-by-mistake",
        SUPABASE_URL: EXPECTED_STAGING_ORIGIN,
      });
      expect.unreachable("Expected ref error");
    } catch (err) {
      expect((err as Error).message).not.toContain("super-secret-token-pasted-by-mistake");
    }
    try {
      validateStagingTarget({
        STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF,
        SUPABASE_URL: `https://user:super-secret@${EXPECTED_STAGING_PROJECT_REF}.supabase.co`,
      });
      expect.unreachable("Expected URL error");
    } catch (err) {
      expect((err as Error).message).toContain("must be exact canonical origin");
      expect((err as Error).message).not.toContain("super-secret");
    }

    // Target validation runs before credential/JWT checks even when keys are absent
    expect(() =>
      buildIsolatedStagingEnv({
        STAGING_PROJECT_REF: FORBIDDEN_PRODUCTION_PROJECT_REF,
        SUPABASE_URL: `https://${FORBIDDEN_PRODUCTION_PROJECT_REF}.supabase.co`,
      }),
    ).toThrow(FORBIDDEN_PRODUCTION_PROJECT_REF);

    // Missing runtime vars report variable names only, never secret values
    try {
      validateRequiredStagingVars({
        ...fileEnv,
        STAGING_JWT_CANDIDATE_A: "",
      });
      expect.unreachable("Expected missing env var error");
    } catch (err) {
      const msg = (err as Error).message;
      expect(msg).toContain("STAGING_JWT_CANDIDATE_A");
      expect(msg).not.toContain("staging-anon-secret");
      expect(msg).not.toContain("staging-service-secret");
    }
  });

  it("issues short-lived JWTs non-destructively for existing synthetic accounts and resolves runner paths independently of cwd", async () => {
    const users = makeExistingUsers();
    const usersByEmail = new Map(users.map((u) => [u.email, u]));
    const generateLinkSpy = vi.fn(async ({ type, email }: { type: string; email: string }) => {
      const user = usersByEmail.get(email)!;
      return {
        data: { properties: { hashed_token: `hash:${type}:${user.id}` }, user },
        error: null,
      };
    });
    const verifyOtpSpy = vi.fn(async ({ token_hash }: { token_hash: string }) => {
      const userId = token_hash.split(":")[2];
      return {
        data: { user: { id: userId }, session: { access_token: makeFakeJwt(userId) } },
        error: null,
      };
    });

    const createClientMock = vi.fn((_url: string, key: string) => ({
      auth: key === "staging-service-secret"
        ? { admin: { listUsers: vi.fn(async () => ({ data: { users }, error: null })), generateLink: generateLinkSpy } }
        : { verifyOtp: verifyOtpSpy },
    })) as never;

    // Refuses non-staging target before creating any client
    await expect(
      resolveStagingAuthSessions(
        {
          STAGING_PROJECT_REF: FORBIDDEN_PRODUCTION_PROJECT_REF,
          SUPABASE_URL: EXPECTED_STAGING_ORIGIN,
          SUPABASE_ANON_KEY: "a",
          SUPABASE_SERVICE_ROLE_KEY: "b",
        },
        { createClientFn: createClientMock },
      ),
    ).rejects.toThrow(FORBIDDEN_PRODUCTION_PROJECT_REF);
    expect(createClientMock).not.toHaveBeenCalled();

    const baseEnv = {
      STAGING_PROJECT_REF: EXPECTED_STAGING_PROJECT_REF,
      SUPABASE_URL: EXPECTED_STAGING_ORIGIN,
      SUPABASE_ANON_KEY: "staging-anon-secret",
      SUPABASE_SERVICE_ROLE_KEY: "staging-service-secret",
      WORKFLOW_ATLAS_SIGNING_KEY_ID: "staging-ed25519-2026-v1",
    };

    const resolved = await resolveStagingAuthSessions(baseEnv, { createClientFn: createClientMock });
    expect(resolved.summary).toEqual({
      projectRef: EXPECTED_STAGING_PROJECT_REF,
      accountCount: 6,
      earliestExpiresAtUnix: 1999999999,
    });
    expect(generateLinkSpy).toHaveBeenCalledTimes(6);
    for (const call of generateLinkSpy.mock.calls) {
      expect(call[0].type).toBe("magiclink");
      expect(call[0]).not.toHaveProperty("options");
    }
    expect(resolved.envVars.STAGING_JWT_CANDIDATE_A).toContain(".");
    expect(JSON.stringify(resolved.summary)).not.toContain(resolved.envVars.STAGING_JWT_CANDIDATE_A);

    // Fails closed if an account is missing
    const incompleteUsers = users.slice(1);
    const incompleteClient = vi.fn(() => ({
      auth: { admin: { listUsers: vi.fn(async () => ({ data: { users: incompleteUsers }, error: null })) } },
    })) as never;
    await expect(resolveStagingAuthSessions(baseEnv, { createClientFn: incompleteClient })).rejects.toThrow(
      /Missing pre-existing staging Auth account/,
    );

    // Fails closed if SPOOF_UNASSIGNED or any account has drifted role claims before issuing any OTP link
    const driftedGenLinkSpy = vi.fn();
    const driftedUsers = users.map((u) =>
      u.email.includes("spoof") ? { ...u, app_metadata: { role: "candidate" } } : u,
    );
    const driftedClient = vi.fn(() => ({
      auth: {
        admin: {
          listUsers: vi.fn(async () => ({ data: { users: driftedUsers }, error: null })),
          generateLink: driftedGenLinkSpy,
        },
      },
    })) as never;
    await expect(resolveStagingAuthSessions(baseEnv, { createClientFn: driftedClient })).rejects.toThrow(
      /does not match expected claims/,
    );
    expect(driftedGenLinkSpy).not.toHaveBeenCalled();

    // Runner resolves repo root relative to import.meta.url, not process.cwd()
    const paths = resolveRunnerPaths();
    const expectedRepoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    expect(paths.repoRoot).toBe(expectedRepoRoot);
    expect(paths.stagingEnvPath).toBe(join(expectedRepoRoot, ".env.staging.local"));
    expect(paths.vitestBin).toBe(join(expectedRepoRoot, "node_modules", "vitest", "vitest.mjs"));

    const prepared = await prepareLiveStagingExecution({
      env: { PATH: "C:\\Windows\\System32", NODE_OPTIONS: "--env-file=.env.local" },
      loadEnvFn: () => baseEnv,
      issueAuthSessionsFn: async () => resolved,
      existsSyncFn: () => true,
    });
    expect(prepared.isolatedEnv.STAGING_JWT_CANDIDATE_A).toBe(resolved.envVars.STAGING_JWT_CANDIDATE_A);
    expect(prepared.isolatedEnv.NODE_OPTIONS).toBeUndefined();
    expect(process.env.STAGING_JWT_CANDIDATE_A).toBeUndefined();
  });

  it("static inspection confirms all client construction, env isolation, non-destructive auth, and disclosure lifecycle ordering", () => {
    const root = process.cwd();
    const liveTestSrc = readFileSync(join(root, "tests", "live-staging-security.test.ts"), "utf8");
    const runnerSrc = readFileSync(join(root, "scripts", "run-live-staging-security.mjs"), "utf8");
    const jwtHelperSrc = readFileSync(join(root, "scripts", "issue-staging-ephemeral-jwts.mjs"), "utf8");
    const provisionSrc = readFileSync(join(root, "scripts", "provision-staging-auth-users.mjs"), "utf8");
    const seedSrc = readFileSync(join(root, "scripts", "seed-staging-signing-keys.mjs"), "utf8");
    const vitestCfgSrc = readFileSync(join(root, "vitest.config.ts"), "utf8");

    // Zero direct createClient(...) invocations inside live-staging-security.test.ts
    expect(liveTestSrc).not.toMatch(/\bcreateClient\s*\(/);
    expect(liveTestSrc).toContain("createValidatedStagingClient");
    expect(liveTestSrc).toContain("beforeAll");
    expect(liveTestSrc).toContain("beforeEach");
    expect(liveTestSrc).toContain("validateStagingTarget");
    expect(liveTestSrc).toContain("validateRequiredStagingVars");
    expect(liveTestSrc).not.toContain("assertNotProductionTarget");
    expect(liveTestSrc).toContain("UNVERIFIED");

    // Test 2 anon strict 42501; Test 5 all 3 RPCs; Test 6 disclosure created after F02/audit checks & finally-revoked
    expect(liveTestSrc).not.toMatch(/if\s*\(\s*error\s*\)\s*expect\(error\.code\)/);
    expect(liveTestSrc).toContain('"ingest_validated_evidence_atomic"');
    expect(liveTestSrc).toContain('"create_evidence_proof_atomic"');
    const discInsertPos = liveTestSrc.search(/\.from\("evidence_disclosures"\)\s*\.insert\(/);
    const auditInsertPos = liveTestSrc.search(/\.from\("proof_audit_events"\)\s*\.insert\(/);
    const aliasCheckPos = liveTestSrc.indexOf('.from("evidence_proof_idempotency_aliases")');
    expect(auditInsertPos).toBeGreaterThan(-1);
    expect(aliasCheckPos).toBeGreaterThan(-1);
    expect(discInsertPos).toBeGreaterThan(auditInsertPos);
    expect(discInsertPos).toBeGreaterThan(aliasCheckPos);
    expect(liveTestSrc).toContain("finally {");

    // Runner resolves via import.meta.url, uses issue-staging-ephemeral-jwts, --bail 1, no shell
    expect(runnerSrc).toContain("import.meta.url");
    expect(runnerSrc).not.toContain("process.cwd()");
    expect(runnerSrc).toContain(".env.staging.local");
    expect(runnerSrc).not.toContain(".env.local");
    expect(runnerSrc).toContain("resolveStagingAuthSessions");
    expect(runnerSrc).toContain('"--bail", "1"');
    expect(runnerSrc).toContain("shell: false");

    // Auth JWT helper has zero non-comment mutation API references or email-sending OTP triggers
    const jwtHelperCodeOnly = jwtHelperSrc
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "");
    expect(jwtHelperCodeOnly).not.toMatch(/\b(createUser|updateUserById|deleteUser|resetPasswordForEmail|updateUser|signInWithOtp)\b/);
    expect(liveTestSrc).toContain("assertSelectDeniedOrEmpty");
    expect(liveTestSrc).toContain("revokeAndVerifyDisclosure");
    const tryPos = liveTestSrc.indexOf("try {\n      const discInsert = await svc");
    const tryPosCrLf = liveTestSrc.indexOf("try {\r\n      const discInsert = await svc");
    expect(Math.max(tryPos, tryPosCrLf)).toBeGreaterThan(-1);

    // Sibling staging scripts reuse shared guard module
    expect(provisionSrc).toContain("staging-target-guard.mjs");
    expect(seedSrc).toContain("staging-target-guard.mjs");

    // Vitest disables .env/.env.local discovery when STAGING_LIVE_ACCEPTANCE === "1"
    expect(vitestCfgSrc).toContain("STAGING_LIVE_ACCEPTANCE");
    expect(vitestCfgSrc).toContain("envDir:");
    expect(vitestCfgSrc).toContain("false");
  });

  it("accepts empty/42501 RLS read denials while rejecting rows or unexpected errors", () => {
    expect(() => assertSelectDeniedOrEmpty({ data: [], error: null }, "rls empty")).not.toThrow();
    expect(() => assertSelectDeniedOrEmpty({ data: null, error: null }, "rls null")).not.toThrow();
    expect(() =>
      assertSelectDeniedOrEmpty({ data: [], error: { code: "42501", message: "permission denied" } }, "priv 42501"),
    ).not.toThrow();

    expect(() =>
      assertSelectDeniedOrEmpty({ data: [{ id: "row-1" }], error: null }, "leaked row"),
    ).toThrow(/Expected 0 rows/);
    expect(() =>
      assertSelectDeniedOrEmpty({ data: [{ id: "row-1" }], error: { code: "42501" } }, "inconsistent"),
    ).toThrow(/Expected 0 rows/);
    expect(() =>
      assertSelectDeniedOrEmpty({ data: [], error: { code: "PGRST301", message: "jwt invalid" } }, "unexpected err"),
    ).toThrow(/UNEXPECTED_READ_ERROR/);
    expect(() =>
      assertSelectDeniedOrEmpty({ data: [], error: { message: "network timeout" } }, "missing code"),
    ).toThrow(/UNEXPECTED_READ_ERROR/);
  });

  it("emits explicit disclosure UUID failure if revocation or verification readback fails", async () => {
    const discId = "11111111-2222-4333-8444-555555555555";
    const deleteSpy = vi.fn();

    const makeMockSvc = (
      updateRes: { error: { code?: string; message?: string } | null },
      selectRes: { data: unknown; error: { code?: string; message?: string } | null },
    ) =>
      ({
        from: () => ({
          update: () => ({ eq: vi.fn(async () => updateRes) }),
          select: () => ({ eq: () => ({ maybeSingle: vi.fn(async () => selectRes) }) }),
          delete: deleteSpy,
        }),
      }) as never;

    await expect(
      revokeAndVerifyDisclosure(
        makeMockSvc({ error: null }, { data: { id: discId, status: "revoked", revoked_at: "2026-12-30T10:00:00Z" }, error: null }),
        discId,
        { insertSucceededOrAmbiguous: true },
      ),
    ).resolves.toBeUndefined();
    expect(deleteSpy).not.toHaveBeenCalled();

    await expect(
      revokeAndVerifyDisclosure(
        makeMockSvc({ error: { code: "500", message: "db unavailable" } }, { data: null, error: null }),
        discId,
        { insertSucceededOrAmbiguous: true },
      ),
    ).rejects.toThrow(discId);

    await expect(
      revokeAndVerifyDisclosure(
        makeMockSvc({ error: null }, { data: null, error: { code: "500", message: "read timeout" } }),
        discId,
        { insertSucceededOrAmbiguous: true },
      ),
    ).rejects.toThrow(discId);

    await expect(
      revokeAndVerifyDisclosure(
        makeMockSvc({ error: null }, { data: { id: discId, status: "active", revoked_at: null }, error: null }),
        discId,
        { insertSucceededOrAmbiguous: true },
      ),
    ).rejects.toThrow(discId);

    await expect(
      revokeAndVerifyDisclosure(
        makeMockSvc({ error: null }, { data: null, error: null }),
        discId,
        { insertSucceededOrAmbiguous: true },
      ),
    ).rejects.toThrow(discId);

    await expect(
      revokeAndVerifyDisclosure(
        makeMockSvc({ error: null }, { data: null, error: null }),
        discId,
        { insertSucceededOrAmbiguous: false },
      ),
    ).resolves.toBeUndefined();
  });
});
