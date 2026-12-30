import type { SupabaseClient, SupabaseClientOptions } from "@supabase/supabase-js";

export declare const EXPECTED_STAGING_PROJECT_REF: "zmkgbhubdbhdmbcmykwy";
export declare const EXPECTED_STAGING_HOSTNAME: "zmkgbhubdbhdmbcmykwy.supabase.co";
export declare const EXPECTED_STAGING_ORIGIN: "https://zmkgbhubdbhdmbcmykwy.supabase.co";
export declare const FORBIDDEN_PRODUCTION_PROJECT_REF: "avpyrhawufdxgzbnqfhd";

export declare const REQUIRED_STAGING_ENV_FILE_VARS: readonly string[];
export declare const REQUIRED_STAGING_RUNTIME_VARS: readonly string[];
export declare const ALLOWED_PARENT_ENV_VARS: ReadonlySet<string>;

export interface StagingSyntheticAccountSpec {
  alias: string;
  email: string;
  userIdEnvVar: string;
  jwtEnvVar: string;
  app_metadata: { role: string } | { roles: string[] };
  user_metadata: { role?: string };
}

export declare const STAGING_SYNTHETIC_ACCOUNTS: readonly StagingSyntheticAccountSpec[];

export interface ValidatedStagingTarget {
  projectRef: "zmkgbhubdbhdmbcmykwy";
  url: "https://zmkgbhubdbhdmbcmykwy.supabase.co";
}

export interface ValidatedClientOptions {
  key: string | undefined;
  jwt?: string;
  roleLabel?: string;
}

export type CreateSupabaseClientFn = (
  supabaseUrl: string,
  supabaseKey: string,
  options?: SupabaseClientOptions<"public">,
) => SupabaseClient;

export declare function parseEnvFileContent(rawContent: string): Record<string, string>;
export declare function loadStagingEnvFromFile(filePath?: string): Record<string, string>;
export declare function validateStagingTarget(
  env?: Record<string, string | undefined>,
): ValidatedStagingTarget;
export declare function validateRequiredStagingVars(
  env?: Record<string, string | undefined>,
  requiredVars?: readonly string[],
): void;
export declare function createValidatedStagingClient(
  env: Record<string, string | undefined>,
  clientOptions: ValidatedClientOptions,
  createClientFn: CreateSupabaseClientFn,
): SupabaseClient;
export declare function buildIsolatedBaseStagingEnv(
  stagingFileEnv: Record<string, string>,
  parentEnv?: Record<string, string | undefined>,
): Record<string, string>;
export declare function buildIsolatedStagingEnv(
  stagingFileEnv: Record<string, string>,
  parentEnv?: Record<string, string | undefined>,
  runtimeAuthEnv?: Record<string, string | undefined>,
): Record<string, string>;
