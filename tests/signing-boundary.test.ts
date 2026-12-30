import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  KeyRegistryError,
  StaticKeyResolver,
  createPublicKeyResolverFromEnv,
  createRevokedKeyRecord,
  createRotatedKeyRecord,
  evaluateKeyForSigning,
  parsePublicKeysJson,
} from "@/lib/crypto/key-registry";
import { buildSeedKeyRows } from "../scripts/seed-staging-signing-keys.mjs";
import type { KeyRecord } from "@/lib/crypto/key-resolver";
import { assertServerOnlyExecution } from "@/lib/crypto/server-guard";
import {
  SigningBoundaryError,
  createEnvSigningBoundary,
  createIsolatedEd25519SigningBoundary,
  createUnconfiguredSigningBoundary,
} from "@/lib/crypto/signing-boundary";
import { buildSignedEvidenceMessageV1, verifyEvidenceProof } from "@/lib/crypto/verify";
import type { EvidenceEvent } from "@/types/evidence";

const SAMPLE_EVENT: EvidenceEvent = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  persona: "genuine",
  eventType: "task_completed",
  title: "Implemented signing boundary",
  description: "Verified PureEdDSA signing with isolated key boundary.",
  timestamp: "2026-12-28T10:00:00.000Z",
  durationMinutes: 45,
  source: "synthetic",
  evidenceReference: "pr-55-commit-xyz",
};

function generateEd25519Material(
  keyId: string,
  overrides: Partial<Omit<KeyRecord, "keyId" | "publicKey">> = {},
) {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const publicPem = publicKey.export({ format: "pem", type: "spki" }).toString();
  const privatePem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  const record: KeyRecord = {
    keyId,
    algorithm: "Ed25519",
    publicKey: { format: "spki-pem", key: publicPem },
    status: "active",
    notBefore: "2026-01-01T00:00:00.000Z",
    notAfter: "2027-06-01T00:00:00.000Z",
    ...overrides,
  };
  return { keyId, publicPem, privatePem, record };
}

describe("Key registry and lifecycle management", () => {
  it("validates public keys and rejects private key leakage in public configuration", () => {
    const mat = generateEd25519Material("key-pub-1");
    const resolver = new StaticKeyResolver([mat.record]);
    expect(resolver.listPublicKeys()).toHaveLength(1);

    expect(() =>
      new StaticKeyResolver([
        {
          ...mat.record,
          publicKey: { format: "spki-pem", key: mat.privatePem },
        },
      ]),
    ).toThrow(KeyRegistryError);

    expect(() =>
      parsePublicKeysJson(
        JSON.stringify([
          {
            keyId: "bad-key",
            algorithm: "Ed25519",
            format: "spki-pem",
            publicKey: mat.privatePem,
            status: "active",
            notBefore: "2026-01-01T00:00:00.000Z",
          },
        ]),
      ),
    ).toThrow(KeyRegistryError);
  });

  it("parses WORKFLOW_ATLAS_PUBLIC_KEYS_JSON for PEM and DER entries", () => {
    const mat1 = generateEd25519Material("key-env-1");
    const { publicKey: pk2 } = generateKeyPairSync("ed25519");
    const derBase64 = (pk2.export({ format: "der", type: "spki" }) as Buffer).toString("base64");

    const resolver = createPublicKeyResolverFromEnv({
      WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: JSON.stringify([
        {
          keyId: "key-env-1",
          algorithm: "Ed25519",
          format: "spki-pem",
          publicKey: mat1.publicPem,
          status: "active",
          notBefore: "2026-01-01T00:00:00.000Z",
        },
        {
          keyId: "key-env-2",
          algorithm: "Ed25519",
          format: "spki-der-base64",
          publicKey: derBase64,
          status: "rotated",
          notBefore: "2026-01-01T00:00:00.000Z",
          rotatedAt: "2026-06-01T00:00:00.000Z",
          graceUntil: "2026-06-08T00:00:00.000Z",
        },
      ]),
    });

    expect(resolver).not.toBeNull();
    expect(resolver!.listPublicKeys()).toHaveLength(2);

    // Absent, empty, and explicit [] return null or empty StaticKeyResolver
    expect(createPublicKeyResolverFromEnv({})).toBeNull();
    expect(createPublicKeyResolverFromEnv({ WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: "   " })).toBeNull();
    const emptyArrResolver = createPublicKeyResolverFromEnv({ WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: "[]" });
    expect(emptyArrResolver).not.toBeNull();
    expect(emptyArrResolver!.listPublicKeys()).toHaveLength(0);

    // Nested seed format and malformed JSON fail closed in runtime parser
    expect(() =>
      createPublicKeyResolverFromEnv({
        WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: JSON.stringify([
          {
            keyId: "key-nested",
            algorithm: "Ed25519",
            publicKey: { format: "spki-pem", key: mat1.publicPem },
            status: "active",
            notBefore: "2026-01-01T00:00:00.000Z",
          },
        ]),
      }),
    ).toThrow(KeyRegistryError);
    expect(() =>
      createPublicKeyResolverFromEnv({ WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: "{not-json" }),
    ).toThrow(KeyRegistryError);
  });

  it("buildSeedKeyRows prefers STAGING_SEED_PUBLIC_KEYS_JSON with canonical schema and rejects invalid seed inputs", () => {
    const k1 = generateEd25519Material("seed-active");
    const k2 = generateEd25519Material("seed-rotated");
    const k3 = generateEd25519Material("seed-revoked");

    const canonicalSeed = [
      {
        keyId: k1.keyId,
        algorithm: "Ed25519",
        format: "spki-pem",
        publicKey: k1.publicPem,
        status: "active",
        notBefore: "2026-01-01T00:00:00.000Z",
      },
      {
        keyId: k2.keyId,
        algorithm: "Ed25519",
        format: "spki-pem",
        publicKey: k2.publicPem,
        status: "rotated",
        notBefore: "2026-01-01T00:00:00.000Z",
        rotatedAt: "2026-06-01T00:00:00.000Z",
        graceUntil: "2027-12-31T23:59:59.000Z",
      },
      {
        keyId: k3.keyId,
        algorithm: "Ed25519",
        format: "spki-pem",
        publicKey: k3.publicPem,
        status: "revoked",
        notBefore: "2026-01-01T00:00:00.000Z",
        revokedAt: "2026-06-01T00:00:00.000Z",
        revocationReason: "compromise",
      },
    ];

    expect(parsePublicKeysJson(JSON.stringify(canonicalSeed))).toHaveLength(3);

    const rows = buildSeedKeyRows({
      WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: "[]",
      STAGING_SEED_PUBLIC_KEYS_JSON: JSON.stringify(canonicalSeed),
    });
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      key_id: "seed-active",
      public_key_format: "spki-pem",
      public_key_pem: k1.publicPem,
      public_key_der_base64: null,
      status: "active",
    });

    expect(() => buildSeedKeyRows({ WORKFLOW_ATLAS_PUBLIC_KEYS_JSON: "[]" })).toThrow(/Expected exactly 3/);
    expect(() => buildSeedKeyRows({})).toThrow(/Missing STAGING_SEED_PUBLIC_KEYS_JSON/);
    expect(() =>
      buildSeedKeyRows({
        STAGING_SEED_PUBLIC_KEYS_JSON: JSON.stringify([
          { ...canonicalSeed[0], publicKey: k1.privatePem },
          canonicalSeed[1],
          canonicalSeed[2],
        ]),
      }),
    ).toThrow(/Private key material/);
  });

  it("enforces valid key lifecycle transitions and signing eligibility", () => {
    const mat = generateEd25519Material("key-life-1");
    const now = new Date("2026-12-28T12:00:00.000Z");
    expect(evaluateKeyForSigning(mat.record, now).eligible).toBe(true);

    const rotated = createRotatedKeyRecord(mat.record, "2026-12-20T00:00:00.000Z", "2026-12-29T00:00:00.000Z");
    const rotatedCheck = evaluateKeyForSigning(rotated, now);
    expect(rotatedCheck.eligible).toBe(false);
    if (!rotatedCheck.eligible) expect(rotatedCheck.code).toBe("KEY_ROTATED");

    const revoked = createRevokedKeyRecord(rotated, "2026-12-21T00:00:00.000Z", "compromise");
    const revokedCheck = evaluateKeyForSigning(revoked, now);
    expect(revokedCheck.eligible).toBe(false);
    if (!revokedCheck.eligible) expect(revokedCheck.code).toBe("KEY_REVOKED");

    expect(() =>
      createRotatedKeyRecord(revoked, "2026-12-22T00:00:00.000Z"),
    ).toThrow(KeyRegistryError);
  });
});

describe("Protected Ed25519 signing boundary", () => {
  it("signs deterministic PureEdDSA signatures that verify with Layer 1 without exposing private keys", async () => {
    const mat = generateEd25519Material("key-sign-1");
    const resolver = new StaticKeyResolver([mat.record]);
    const now = new Date("2026-12-28T12:00:00.000Z");

    const boundary = createIsolatedEd25519SigningBoundary({
      keyId: mat.keyId,
      privateKey: { format: "pkcs8-pem", key: mat.privatePem },
      keyResolver: resolver,
      clock: () => now,
    });

    // Boundary object must not expose key material in enumerable properties
    expect(JSON.stringify(boundary)).not.toContain("PRIVATE KEY");
    expect(Object.keys(boundary).sort()).toEqual(["getActiveKeyMetadata", "signMessage"]);

    const meta = await boundary.getActiveKeyMetadata();
    expect(meta).toEqual({ keyId: "key-sign-1", algorithm: "Ed25519" });

    const built = buildSignedEvidenceMessageV1({
      keyId: mat.keyId,
      evidenceIds: [SAMPLE_EVENT.id],
      events: [SAMPLE_EVENT],
    });

    const sig1 = await boundary.signMessage({ keyId: mat.keyId, signedMessageBytes: built.signedMessageBytes });
    const sig2 = await boundary.signMessage({ keyId: mat.keyId, signedMessageBytes: built.signedMessageBytes });
    expect(sig1.signature).toBe(sig2.signature);
    expect(sig1.signature).toMatch(/^[A-Za-z0-9_-]{86}$/);

    const verified = await verifyEvidenceProof(
      {
        cryptoSchemaVersion: 1,
        signatureAlgorithm: "Ed25519",
        canonicalization: "jcs-rfc8785-v1",
        digestAlgorithm: "sha-256",
        keyId: mat.keyId,
        evidenceSchemaVersion: 1,
        evidenceIds: [SAMPLE_EVENT.id],
        events: [SAMPLE_EVENT],
        expectedEvidenceDigest: built.evidenceDigest,
        signature: sig1.signature,
      },
      { keyResolver: resolver, clock: () => now },
    );

    expect(verified.verified).toBe(true);
    expect(verified.status).toBe("verified");
  });

  it("rejects non-Ed25519 keys, mismatched public keys, and inactive key states", async () => {
    const matA = generateEd25519Material("key-a");
    const matB = generateEd25519Material("key-b");
    const { privateKey: ecPriv } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const ecPem = ecPriv.export({ format: "pem", type: "pkcs8" }).toString();

    const resolver = new StaticKeyResolver([matA.record]);
    const now = new Date("2026-12-28T12:00:00.000Z");

    expect(() =>
      createIsolatedEd25519SigningBoundary({
        keyId: "key-a",
        privateKey: { format: "pkcs8-pem", key: ecPem },
        keyResolver: resolver,
      }),
    ).toThrow(SigningBoundaryError);

    expect(() =>
      createIsolatedEd25519SigningBoundary({
        keyId: "key-a",
        privateKey: { format: "pkcs8-pem", key: "NOT_A_PEM" },
        keyResolver: resolver,
      }),
    ).toThrow(SigningBoundaryError);

    // Mismatched private key B claiming keyId A must fail closed
    const mismatchedBoundary = createIsolatedEd25519SigningBoundary({
      keyId: "key-a",
      privateKey: { format: "pkcs8-pem", key: matB.privatePem },
      keyResolver: resolver,
      clock: () => now,
    });
    await expect(mismatchedBoundary.getActiveKeyMetadata()).rejects.toMatchObject({
      code: "KEY_MISMATCH",
    });

    // Rotated key cannot sign new proofs
    const rotatedResolver = new StaticKeyResolver([
      createRotatedKeyRecord(matA.record, "2026-12-27T00:00:00.000Z"),
    ]);
    const rotatedBoundary = createIsolatedEd25519SigningBoundary({
      keyId: "key-a",
      privateKey: { format: "pkcs8-pem", key: matA.privatePem },
      keyResolver: rotatedResolver,
      clock: () => now,
    });
    await expect(
      rotatedBoundary.signMessage({ keyId: "key-a", signedMessageBytes: new Uint8Array([1, 2, 3]) }),
    ).rejects.toMatchObject({ code: "KEY_ROTATED" });
  });

  it("fails closed when signing environment variables are missing or malformed", async () => {
    const resolver = new StaticKeyResolver([]);
    const unconfigured = createUnconfiguredSigningBoundary();
    await expect(unconfigured.getActiveKeyMetadata()).rejects.toMatchObject({
      code: "SIGNING_NOT_CONFIGURED",
    });

    const missingEnv = createEnvSigningBoundary({ keyResolver: resolver, env: {} });
    await expect(missingEnv.getActiveKeyMetadata()).rejects.toMatchObject({
      code: "SIGNING_NOT_CONFIGURED",
    });

    const malformedEnv = createEnvSigningBoundary({
      keyResolver: resolver,
      env: {
        WORKFLOW_ATLAS_SIGNING_KEY_ID: "key-bad",
        WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM: "SECRET_BAD_PEM_VALUE",
      },
    });
    await expect(malformedEnv.getActiveKeyMetadata()).rejects.toMatchObject({
      code: "INVALID_PRIVATE_KEY",
    });

    // Valid env with escaped newlines works cleanly
    const mat = generateEd25519Material("key-env-live");
    const envResolver = new StaticKeyResolver([mat.record]);
    const validEnv = createEnvSigningBoundary({
      keyResolver: envResolver,
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
      env: {
        WORKFLOW_ATLAS_SIGNING_KEY_ID: mat.keyId,
        WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM: mat.privatePem.replace(/\n/g, "\\n"),
      },
    });
    expect(await validEnv.getActiveKeyMetadata()).toEqual({ keyId: mat.keyId, algorithm: "Ed25519" });
  });

  it("blocks execution inside simulated browser environments", () => {
    const hadWindow = "window" in globalThis;
    const prevWindow = Reflect.get(globalThis, "window");
    Reflect.set(globalThis, "window", {});
    try {
      expect(() => assertServerOnlyExecution("SigningKeyBoundary")).toThrow(
        /trusted server runtime/,
      );
    } finally {
      if (hadWindow) {
        Reflect.set(globalThis, "window", prevWindow);
      } else {
        Reflect.deleteProperty(globalThis, "window");
      }
    }
  });
});
