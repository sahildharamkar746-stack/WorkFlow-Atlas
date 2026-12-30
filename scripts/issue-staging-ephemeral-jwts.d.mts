import type { CreateSupabaseClientFn } from "./staging-target-guard.mjs";

export interface ResolveStagingAuthOptions {
  createClientFn?: CreateSupabaseClientFn;
}

export interface ResolvedStagingAuthSessions {
  envVars: Record<string, string>;
  summary: {
    projectRef: "zmkgbhubdbhdmbcmykwy";
    accountCount: number;
    earliestExpiresAtUnix: number | null;
  };
}

export declare function resolveStagingAuthSessions(
  stagingEnv: Record<string, string | undefined>,
  options?: ResolveStagingAuthOptions,
): Promise<ResolvedStagingAuthSessions>;
