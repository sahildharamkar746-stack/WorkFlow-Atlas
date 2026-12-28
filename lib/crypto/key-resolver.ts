import type { KeyLifecycleState, RevocationReason } from "@/types/crypto";

export type EncodedPublicKey =
  | { format: "spki-pem"; key: string }
  | { format: "spki-der"; key: Uint8Array };

export interface KeyRecord {
  keyId: string;
  algorithm: string;
  publicKey: EncodedPublicKey;
  status: KeyLifecycleState;
  /** ISO-8601 UTC timestamp indicating when key validity starts. */
  notBefore: string;
  /** Optional ISO-8601 UTC expiration timestamp. */
  notAfter?: string;
  /** ISO-8601 UTC timestamp when key was rotated to a successor key. */
  rotatedAt?: string;
  /** Optional ISO-8601 UTC grace boundary for rotated key acceptance when explicitly permitted. */
  graceUntil?: string;
  /** ISO-8601 UTC timestamp when key was revoked. */
  revokedAt?: string;
  revocationReason?: RevocationReason;
}

/**
 * Port for resolving public verification keys and their lifecycle metadata by keyId.
 * Implementations are injected by higher layers; Layer 1 ships no hardcoded keys or custody logic.
 */
export interface KeyResolver {
  resolveKey(keyId: string): Promise<KeyRecord | null>;
}
