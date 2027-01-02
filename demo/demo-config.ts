import type { DemoConfig, DemoConfigValidationResult } from "./demo-types";

export const DEMO_MODE = true;
export const DEFAULT_DEMO_SUPABASE_URL = "http://127.0.0.1:59321";
export const DEMO_SUPABASE_ANON_KEY = "demo-anon-key-never-use-in-production";

const FORBIDDEN_HOST_SUFFIXES = [
  ".supabase.co",
  ".supabase.in",
  ".supabase.net",
  ".vercel.app",
  ".vercel.sh",
];

const FORBIDDEN_HOST_SUBSTRINGS = ["staging", "production", "prod-"];

const ALLOWED_LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export interface DemoEnvOverrides {
  DEMO_MODE?: string;
  DEMO_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_URL?: string;
  NEXT_PUBLIC_SUPABASE_ANON_KEY?: string;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  VERCEL_ENV?: string;
  NODE_ENV?: string;
}

function getHostnameSafetyError(rawUrl: string, label: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return `${label} is not a valid URL.`;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return `${label} must use http: or https: protocol.`;
  }

  const host = parsed.hostname.toLowerCase();

  for (const suffix of FORBIDDEN_HOST_SUFFIXES) {
    if (host === suffix.slice(1) || host.endsWith(suffix)) {
      return `${label} points to a forbidden production/hosted domain (${host}).`;
    }
  }

  for (const token of FORBIDDEN_HOST_SUBSTRINGS) {
    if (host.includes(token)) {
      return `${label} hostname (${host}) contains a forbidden production/staging indicator (${token}).`;
    }
  }

  if (!ALLOWED_LOCAL_HOSTS.has(host)) {
    return `${label} hostname (${host}) is not an isolated local demo host.`;
  }

  return null;
}

/**
 * Validates demo environment configuration using explicit URL parsing.
 * Fails closed if production/staging hosts, hosted deployment flags,
 * or malformed/missing URLs are detected.
 */
export function validateDemoConfig(
  env: DemoEnvOverrides = process.env,
): DemoConfigValidationResult {
  const errors: string[] = [];

  if (env.VERCEL_ENV === "production" || env.VERCEL_ENV === "preview") {
    errors.push(`Demo environment cannot run under VERCEL_ENV=${env.VERCEL_ENV}.`);
  }

  const configuredUrl =
    env.DEMO_SUPABASE_URL?.trim() ||
    env.NEXT_PUBLIC_SUPABASE_URL?.trim() ||
    env.SUPABASE_URL?.trim() ||
    DEFAULT_DEMO_SUPABASE_URL;

  if (!configuredUrl) {
    errors.push("Demo URL configuration is missing.");
  } else {
    const urlError = getHostnameSafetyError(configuredUrl, "Demo URL");
    if (urlError) {
      errors.push(urlError);
    }
  }

  const anonKey =
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || env.SUPABASE_ANON_KEY?.trim() || "";
  if (anonKey) {
    const lowerKey = anonKey.toLowerCase();
    if (lowerKey.includes("production") || lowerKey.includes("service_role")) {
      errors.push("Demo anon key contains a forbidden production/service_role marker.");
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    checkedUrl: configuredUrl || null,
  };
}

export function getValidatedDemoConfig(
  env: DemoEnvOverrides = process.env,
): DemoConfig {
  const validation = validateDemoConfig(env);
  if (!validation.valid || !validation.checkedUrl) {
    throw new Error(
      `DEMO CONFIGURATION ERROR (fail-closed): ${validation.errors.join(" ")}`,
    );
  }
  return {
    demoMode: DEMO_MODE,
    supabaseUrl: validation.checkedUrl,
    supabaseAnonKey: DEMO_SUPABASE_ANON_KEY,
    signingKeyId: "demo-runtime-ed25519",
  };
}
