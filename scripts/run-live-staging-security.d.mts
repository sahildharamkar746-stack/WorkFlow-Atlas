import type { ResolvedStagingAuthSessions } from "./issue-staging-ephemeral-jwts.mjs";
import type { ValidatedStagingTarget } from "./staging-target-guard.mjs";

export interface RunnerPaths {
  repoRoot: string;
  stagingEnvPath: string;
  liveTestFile: string;
  vitestBin: string;
}

export interface PrepareLiveStagingOptions {
  paths?: RunnerPaths;
  env?: Record<string, string | undefined>;
  loadEnvFn?: (filePath: string) => Record<string, string>;
  issueAuthSessionsFn?: (
    stagingEnv: Record<string, string | undefined>,
  ) => Promise<ResolvedStagingAuthSessions>;
  existsSyncFn?: (filePath: string) => boolean;
}

export interface PreparedLiveStagingExecution {
  paths: RunnerPaths;
  isolatedEnv: Record<string, string>;
  validatedTarget: ValidatedStagingTarget;
  authSummary: ResolvedStagingAuthSessions["summary"];
}

export declare function resolveRunnerPaths(): RunnerPaths;
export declare function prepareLiveStagingExecution(
  options?: PrepareLiveStagingOptions,
): Promise<PreparedLiveStagingExecution>;
