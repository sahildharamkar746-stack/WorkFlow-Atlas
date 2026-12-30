import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveStagingAuthSessions } from "./issue-staging-ephemeral-jwts.mjs";
import {
  buildIsolatedBaseStagingEnv,
  buildIsolatedStagingEnv,
  loadStagingEnvFromFile,
  validateStagingTarget,
} from "./staging-target-guard.mjs";

export function resolveRunnerPaths() {
  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const repoRoot = resolve(scriptDir, "..");
  return {
    repoRoot,
    stagingEnvPath: join(repoRoot, ".env.staging.local"),
    liveTestFile: join(repoRoot, "tests", "live-staging-security.test.ts"),
    vitestBin: join(repoRoot, "node_modules", "vitest", "vitest.mjs"),
  };
}

export async function prepareLiveStagingExecution(options = {}) {
  const paths = options.paths ?? resolveRunnerPaths();
  const parentEnv = options.env ?? process.env;
  const loadEnvFn = options.loadEnvFn ?? loadStagingEnvFromFile;
  const issueAuthFn = options.issueAuthSessionsFn ?? resolveStagingAuthSessions;
  const existsFn = options.existsSyncFn ?? existsSync;

  const stagingFileEnv = loadEnvFn(paths.stagingEnvPath);
  const baseEnv = buildIsolatedBaseStagingEnv(stagingFileEnv, parentEnv);
  const authResult = await issueAuthFn(baseEnv);
  const isolatedEnv = buildIsolatedStagingEnv(stagingFileEnv, parentEnv, authResult.envVars);
  const validatedTarget = validateStagingTarget(isolatedEnv);

  if (!existsFn(paths.vitestBin)) {
    throw new Error(`BLOCKED: Vitest entrypoint not found at ${paths.vitestBin}`);
  }

  return {
    paths,
    isolatedEnv,
    validatedTarget,
    authSummary: authResult.summary,
  };
}

async function main() {
  const { paths, isolatedEnv, validatedTarget, authSummary } = await prepareLiveStagingExecution();

  // Log non-secret verification metadata only (never JWTs, passwords, or keys).
  console.log(
    `STAGING_RUNNER_VERIFIED project_ref=${validatedTarget.projectRef} origin=${validatedTarget.url} signing_key_id=${isolatedEnv.WORKFLOW_ATLAS_SIGNING_KEY_ID} accounts=${authSummary.accountCount} earliest_jwt_exp=${authSummary.earliestExpiresAtUnix ?? "unknown"}`,
  );

  const result = spawnSync(
    process.execPath,
    [paths.vitestBin, "run", paths.liveTestFile, "--bail", "1"],
    {
      cwd: paths.repoRoot,
      stdio: "inherit",
      env: isolatedEnv,
      shell: false,
    },
  );

  if (result.error) {
    throw result.error;
  }
  process.exit(result.status ?? 1);
}

const isExecutedDirectly =
  typeof process.argv[1] === "string" &&
  resolve(process.argv[1]).toLowerCase() ===
    resolve(fileURLToPath(import.meta.url)).toLowerCase();

if (isExecutedDirectly) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
