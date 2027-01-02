import type { ApiResultState } from "./ApiStatusBanner";

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseUuidList(raw: string): { ok: true; ids: string[] } | { ok: false; error: string } {
  const parts = raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) {
    return { ok: false, error: "Enter at least one UUID." };
  }
  const invalid = parts.find((id) => !UUID_REGEX.test(id));
  if (invalid) {
    return { ok: false, error: `Invalid UUID format: ${invalid}` };
  }
  if (new Set(parts).size !== parts.length) {
    return { ok: false, error: "Duplicate UUIDs are not allowed." };
  }
  return { ok: true, ids: parts };
}

export async function callApi(
  endpoint: string,
  options: {
    method: "GET" | "POST" | "PATCH" | "DELETE";
    token?: string | null;
    idempotencyKey?: string;
    body?: unknown;
  },
): Promise<ApiResultState> {
  const headers: Record<string, string> = {};
  if (options.token && options.token.trim()) {
    headers.authorization = `Bearer ${options.token.trim()}`;
  }
  if (options.idempotencyKey) {
    headers["idempotency-key"] = options.idempotencyKey;
  }
  if (options.body !== undefined) {
    headers["content-type"] = "application/json";
  }

  try {
    const res = await fetch(endpoint, {
      method: options.method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : {};
    } catch {
      parsed = { raw: text };
    }
    return {
      endpoint: `${options.method} ${endpoint}`,
      status: res.status,
      ok: res.ok,
      body: parsed,
    };
  } catch (err) {
    return {
      endpoint: `${options.method} ${endpoint}`,
      status: 0,
      ok: false,
      body: {
        error: {
          code: "NETWORK_ERROR",
          message: err instanceof Error ? err.message : "Network request failed",
        },
      },
    };
  }
}
