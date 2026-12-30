import type { SupabaseClient } from "@supabase/supabase-js";

export interface PostgrestReadResult {
  data: unknown;
  error: { code?: string; message?: string } | null;
}

/**
 * Verifies that a SELECT-only RLS/privilege denial returned zero rows and either
 * no error (RLS row filtering) or SQLSTATE 42501 (table privilege denial).
 */
export function assertSelectDeniedOrEmpty(result: PostgrestReadResult, context: string): void {
  const { data, error } = result;

  if (Array.isArray(data) && data.length > 0) {
    throw new Error(`SECURITY_FAILURE (${context}): Expected 0 rows, received ${data.length} row(s).`);
  }
  if (data !== null && !Array.isArray(data)) {
    throw new Error(`SECURITY_FAILURE (${context}): Expected null or empty array data, received ${typeof data}.`);
  }

  if (error !== null && error !== undefined) {
    if (error.code !== "42501") {
      throw new Error(
        `UNEXPECTED_READ_ERROR (${context}): Expected null error or SQLSTATE 42501, received code=${error.code ?? "none"} (${error.message ?? "unknown"}).`,
      );
    }
  }
}

export interface RevokeDisclosureOptions {
  insertSucceededOrAmbiguous: boolean;
}

/**
 * Non-destructively revokes a test disclosure (active -> revoked) and confirms
 * the persisted row is revoked. Never deletes rows and never ignores errors.
 */
export async function revokeAndVerifyDisclosure(
  svc: SupabaseClient,
  discId: string,
  options: RevokeDisclosureOptions,
): Promise<void> {
  const { error: updateErr } = await svc
    .from("evidence_disclosures")
    .update({ status: "revoked", revoked_at: new Date().toISOString() })
    .eq("id", discId);

  if (updateErr) {
    throw new Error(
      `DISCLOSURE_REVOCATION_FAILED (${discId}): update failed with code=${updateErr.code ?? "none"} (${updateErr.message ?? "unknown"}).`,
    );
  }

  const { data: row, error: readErr } = await svc
    .from("evidence_disclosures")
    .select("id, status, revoked_at")
    .eq("id", discId)
    .maybeSingle();

  if (readErr) {
    throw new Error(
      `DISCLOSURE_REVOCATION_UNCONFIRMED (${discId}): verification read failed with code=${readErr.code ?? "none"} (${readErr.message ?? "unknown"}).`,
    );
  }

  if (!row) {
    if (options.insertSucceededOrAmbiguous) {
      throw new Error(
        `DISCLOSURE_REVOCATION_UNCONFIRMED (${discId}): disclosure row not found after insert/update.`,
      );
    }
    return;
  }

  if (row.status !== "revoked" || !row.revoked_at) {
    throw new Error(
      `DISCLOSURE_REVOCATION_UNCONFIRMED (${discId}): expected status=revoked with revoked_at, got status=${String(row.status)}.`,
    );
  }
}
