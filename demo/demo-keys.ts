import { createPublicKey, generateKeyPairSync, randomUUID } from "node:crypto";
import type { KeyRecord, KeyResolver } from "@/lib/crypto/key-resolver";

export interface DemoSigningKey {
  keyId: string;
  algorithm: "Ed25519";
  /** Server-side only. Never serialize or expose to client bundles or API responses. */
  privateKeyPem: string;
  publicKeySpkiPem: string;
  generatedAt: string;
  _label: "DEMO DATA - synthetic signing key";
}

type GlobalWithDemoKey = typeof globalThis & {
  __wfaDemoKeyPair?: DemoSigningKey;
};

function assertServerSide(): void {
  if (typeof window !== "undefined") {
    throw new Error("SECURITY ERROR: demo signing keys cannot be accessed in browser code.");
  }
}

export function generateDemoKeypair(): DemoSigningKey {
  assertServerSide();
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");

  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const publicKeySpkiPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  const shortId = randomUUID().replace(/-/g, "").slice(0, 8);
  const generatedAt = new Date().toISOString();

  const key: DemoSigningKey = {
    keyId: `demo-ed25519-${shortId}`,
    algorithm: "Ed25519",
    privateKeyPem,
    publicKeySpkiPem,
    generatedAt,
    _label: "DEMO DATA - synthetic signing key",
  };

  (globalThis as GlobalWithDemoKey).__wfaDemoKeyPair = key;
  return key;
}

export function getDemoKeyPair(): DemoSigningKey {
  assertServerSide();
  const g = globalThis as GlobalWithDemoKey;
  if (!g.__wfaDemoKeyPair) {
    return generateDemoKeypair();
  }
  return g.__wfaDemoKeyPair;
}

export function getDemoPublicKeySpkiPem(): string {
  return getDemoKeyPair().publicKeySpkiPem;
}

export function getDemoKeyId(): string {
  return getDemoKeyPair().keyId;
}

export function getDemoPublicKeyRecord(): KeyRecord {
  const key = getDemoKeyPair();
  // Anchor notBefore slightly in the past so freshly signed historical_audit
  // checks in the same tick are always strictly within the validity window.
  const notBefore = new Date(Date.parse(key.generatedAt) - 60_000).toISOString();
  return {
    keyId: key.keyId,
    algorithm: "Ed25519",
    publicKey: { format: "spki-pem", key: key.publicKeySpkiPem },
    status: "active",
    notBefore,
  };
}

export function createDemoKeyResolver(): KeyResolver {
  return {
    async resolveKey(keyId: string): Promise<KeyRecord | null> {
      const record = getDemoPublicKeyRecord();
      if (record.keyId !== keyId) {
        return null;
      }
      return record;
    },
  };
}

export function validateDemoKey(key: DemoSigningKey): boolean {
  assertServerSide();
  try {
    const pub = createPublicKey({ key: key.publicKeySpkiPem, format: "pem", type: "spki" });
    return key.algorithm === "Ed25519" && pub.asymmetricKeyType === "ed25519";
  } catch {
    return false;
  }
}
