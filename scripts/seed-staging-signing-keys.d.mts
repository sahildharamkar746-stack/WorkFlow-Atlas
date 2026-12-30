export interface SeedKeyRow {
  key_id: string;
  algorithm: string;
  public_key_format: string;
  public_key_pem: string | null;
  public_key_der_base64: string | null;
  status: string;
  not_before: string;
  not_after: string | null;
  rotated_at: string | null;
  grace_until: string | null;
  revoked_at: string | null;
  revocation_reason: string | null;
}

export function buildSeedKeyRows(env: Record<string, string | undefined>): SeedKeyRow[];
export function runSeedStagingSigningKeys(): Promise<void>;
