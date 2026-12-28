import {
  createHash,
  createPublicKey,
  generateKeyPairSync,
  sign as cryptoSign,
  verify as cryptoVerify,
  type KeyObject,
} from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  CanonicalizationByteLimitError,
  CanonicalizationError,
  canonicalizeJson,
  canonicalizeToUtf8Bytes,
} from "@/lib/crypto/canonicalize";
import {
  computeEvidenceDigest,
  computeProofArtifactDigest,
  computeSignedMessageDigest,
  constantTimeEqualSha256Hex,
} from "@/lib/crypto/hash";
import type { KeyRecord, KeyResolver } from "@/lib/crypto/key-resolver";
import { buildSignedEvidenceMessageV1, verifyEvidenceProof } from "@/lib/crypto/verify";
import {
  MAX_PROOF_EVENTS,
  MAX_PROOF_PAYLOAD_UTF8_BYTES,
  PROOF_ARTIFACT_DOMAIN_SEPARATOR,
  PROOF_MESSAGE_DOMAIN_SEPARATOR,
  type CryptoVerificationInput,
  type CryptoVerificationResult,
} from "@/types/crypto";
import type { EvidenceEvent } from "@/types/evidence";

const SAMPLE_EVENT: EvidenceEvent = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  persona: "genuine",
  eventType: "task_completed",
  title: "Completed cryptographic core design",
  description: "Implemented RFC 8785 canonicalizer and PureEdDSA verifier.",
  timestamp: "2026-12-28T10:00:00.000Z",
  durationMinutes: 45,
  source: "synthetic",
  evidenceReference: "pr-42-commit-abc",
};

const SECOND_EVENT: EvidenceEvent = {
  id: "660e8400-e29b-41d4-a716-446655440001",
  persona: "genuine",
  eventType: "artifact_produced",
  title: "Published verification vectors",
  description: "Added official RFC 8785 vector coverage.",
  timestamp: "2026-12-28T10:30:00.000Z",
  durationMinutes: 20,
  source: "rings",
  evidenceReference: "artifact-99",
};

function makeEd25519KeyPair(
  keyId: string,
  overrides: Partial<Omit<KeyRecord, "keyId" | "publicKey">> = {},
  format: "spki-pem" | "spki-der" = "spki-pem",
): { keyId: string; privateKey: KeyObject; record: KeyRecord } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const encodedPublic = format === "spki-pem"
    ? { format: "spki-pem" as const, key: publicKey.export({ format: "pem", type: "spki" }).toString() }
    : { format: "spki-der" as const, key: new Uint8Array(publicKey.export({ format: "der", type: "spki" })) };

  return {
    keyId,
    privateKey,
    record: {
      keyId,
      algorithm: "Ed25519",
      publicKey: encodedPublic,
      status: "active",
      notBefore: "2026-01-01T00:00:00.000Z",
      notAfter: "2027-01-01T00:00:00.000Z",
      ...overrides,
    },
  };
}

function createTestKeyResolver(records: KeyRecord[]): KeyResolver {
  const byId = new Map(records.map((record) => [record.keyId, record]));
  return {
    async resolveKey(keyId: string) {
      return byId.get(keyId) ?? null;
    },
  };
}

function signProof(params: {
  keyId: string;
  privateKey: KeyObject;
  events?: EvidenceEvent[];
  evidenceIds?: string[];
  includeExpectedDigest?: boolean;
}): { input: CryptoVerificationInput; evidenceDigest: string; signedMessageBytes: Uint8Array; signedMessageDigest: string } {
  const events = params.events ?? [SAMPLE_EVENT];
  const evidenceIds = params.evidenceIds ?? events.map((event) => event.id);
  const built = buildSignedEvidenceMessageV1({ keyId: params.keyId, evidenceIds, events });
  const signatureBytes = cryptoSign(null, built.signedMessageBytes, params.privateKey);
  return {
    evidenceDigest: built.evidenceDigest,
    signedMessageBytes: built.signedMessageBytes,
    signedMessageDigest: built.signedMessageDigest,
    input: {
      cryptoSchemaVersion: 1,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      digestAlgorithm: "sha-256",
      keyId: params.keyId,
      evidenceSchemaVersion: 1,
      evidenceIds,
      events,
      ...(params.includeExpectedDigest ? { expectedEvidenceDigest: built.evidenceDigest } : {}),
      signature: signatureBytes.toString("base64url"),
    },
  };
}

function assertResultInvariants(result: CryptoVerificationResult): void {
  expect(result.verified).toBe(result.status === "verified");
  if (result.status === "verified") {
    expect(result.errorCode).toBeUndefined();
  } else {
    expect(result.errorCode).toBeDefined();
  }
  expect(result.assessments.signerIdentity).toBe("not_assessed");
  expect(result.assessments.signerAuthorization).toBe("not_assessed");
  expect(result.assessments.timestampAuthenticity).toBe("not_assessed");
  expect(result.assessments.evidenceProvenance).toBe("not_assessed");
  expect(result.errorCode).not.toBe("REPLAY_DETECTED");
}

describe("RFC 8785 (JCS) canonicalization", () => {
  it("matches official RFC 8785 section 3.2.3 UTF-16 code-unit sorting vector", () => {
    const input = {
      "\u20ac": "Euro Sign",
      "\r": "Carriage Return",
      "\ufb33": "Hebrew Letter Dalet With Dagesh",
      "1": "One string",
      "\ud83d\ude00": "Emoji: Grinning Face",
      "\u0080": "Control",
      "\u00f6": "Latin Small Letter O With Diaeresis",
    };

    const canonical = canonicalizeJson(input);
    expect(canonical).toBe(
      "{\"\\r\":\"Carriage Return\",\"1\":\"One string\",\"\u0080\":\"Control\",\"\u00f6\":\"Latin Small Letter O With Diaeresis\",\"€\":\"Euro Sign\",\"😀\":\"Emoji: Grinning Face\",\"דּ\":\"Hebrew Letter Dalet With Dagesh\"}",
    );
  });

  it("matches official RFC 8785 Appendix B number, literal, escaping, french, arrays, and structural rules", () => {
    const numbersVector = [
      333333333.3333333,
      1e30,
      4.5,
      2e-3,
      0.0000001,
      -0,
      0,
      1e21,
      1e20,
      1e-6,
      1e-7,
      5e-324,
      1.7976931348623157e308,
      -1.7976931348623157e308,
      Number.MIN_SAFE_INTEGER,
      Number.MAX_SAFE_INTEGER,
    ];
    expect(canonicalizeJson(numbersVector)).toBe(
      "[333333333.3333333,1e+30,4.5,0.002,1e-7,0,0,1e+21,100000000000000000000,0.000001,1e-7,5e-324,1.7976931348623157e+308,-1.7976931348623157e+308,-9007199254740991,9007199254740991]",
    );

    const arraysAndStructures = [56, { "10": {}, "1": [] }, [], { b: [true, false, null], a: "😀/\u00e9" }];
    expect(canonicalizeJson(arraysAndStructures)).toBe(
      "[56,{\"1\":[],\"10\":{}},[],{\"a\":\"😀/é\",\"b\":[true,false,null]}]",
    );

    const controls = "\b\f\n\r\t\u0000\u001f\"\\/";
    expect(canonicalizeJson({ controls })).toBe(
      "{\"controls\":\"\\b\\f\\n\\r\\t\\u0000\\u001f\\\"\\\\/\"}",
    );
  });

  it("rejects sparse arrays, enumerable property getters, and maxBytes budget overflows", () => {
    // eslint-disable-next-line no-sparse-arrays
    const sparseWithHole = [1, , 3];
    const emptySlots = new Array(2);

    let getterInvoked = false;
    const objectWithGetter = {};
    Object.defineProperty(objectWithGetter, "trap", {
      enumerable: true,
      get() {
        getterInvoked = true;
        return "side-effect";
      },
    });

    expect(() => canonicalizeJson(sparseWithHole)).toThrow(CanonicalizationError);
    expect(() => canonicalizeJson(emptySlots)).toThrow(CanonicalizationError);
    expect(() => canonicalizeJson(objectWithGetter)).toThrow(CanonicalizationError);
    expect(getterInvoked).toBe(false);
    expect(() => canonicalizeJson({ payload: "abcdefghij" }, { maxBytes: 10 })).toThrow(CanonicalizationError);
  });

  it("preserves Unicode code points without performing NFC/NFD normalization", () => {
    const nfc = { text: "\u00e9" };
    const nfd = { text: "e\u0301" };

    const canonicalNfc = canonicalizeToUtf8Bytes(nfc);
    const canonicalNfd = canonicalizeToUtf8Bytes(nfd);

    expect(Buffer.compare(canonicalNfc, canonicalNfd)).not.toBe(0);
    expect(computeEvidenceDigest(canonicalNfc)).not.toBe(computeEvidenceDigest(canonicalNfd));
  });

  it("produces identical output regardless of input property insertion order", () => {
    const a = { z: 1, a: { d: true, c: "ok" }, m: [3, 2, 1] };
    const b = { m: [3, 2, 1], a: { c: "ok", d: true }, z: 1 };
    expect(canonicalizeJson(a)).toBe(canonicalizeJson(b));
  });

  it("rejects non-JSON values, lone UTF-16 surrogates, non-plain objects, cycles, and __proto__", () => {
    const protoInjected = Object.create(null) as Record<string, unknown>;
    protoInjected.__proto__ = { admin: true };

    const circular: Record<string, unknown> = {};
    circular.self = circular;

    const invalidInputs: unknown[] = [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      undefined,
      () => "fn",
      Symbol("sym"),
      BigInt(1),
      new Date("2026-12-28T00:00:00.000Z"),
      { a: undefined },
      [undefined],
      { bad: "\ud800" },
      { bad: "\udc00" },
      { bad: "abc\ud800def" },
      { "\ud800": "bad-key" },
      protoInjected,
      circular,
    ];

    for (const item of invalidInputs) {
      expect(() => canonicalizeJson(item)).toThrow(CanonicalizationError);
    }
  });
});

describe("PureEdDSA message reconstruction and digest separation", () => {
  it("passes independent RFC 8032 section 7.1 Ed25519 test vectors", () => {
    const spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");
    const vectors = [
      {
        pk: "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
        msg: "",
        sig: "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
      },
      {
        pk: "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
        msg: "72",
        sig: "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00",
      },
      {
        pk: "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025",
        msg: "af82",
        sig: "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a",
      },
    ];

    for (const vec of vectors) {
      const keyObj = createPublicKey({
        key: Buffer.concat([spkiPrefix, Buffer.from(vec.pk, "hex")]),
        format: "der",
        type: "spki",
      });
      expect(cryptoVerify(null, Buffer.from(vec.msg, "hex"), keyObj, Buffer.from(vec.sig, "hex"))).toBe(true);
      expect(cryptoVerify(null, Buffer.from(`${vec.msg}00`, "hex"), keyObj, Buffer.from(vec.sig, "hex"))).toBe(false);
    }
  });

  it("verifies against a hardcoded independently constructed signed-message byte fixture", async () => {
    const fixedKey = makeEd25519KeyPair("key-fixed-1");
    const resolver = createTestKeyResolver([fixedKey.record]);
    const expectedEvidenceHash = "7c89d0986d50b1728c25f5ee9c9da4f1887257c2e6122ca4db786dc74f9ffe4a";
    const expectedMsgHash = "2684a2f263321c26fd54d7a672a7519b097260e95b668f13ceac482839716a19";

    const hardcodedSignedMessage =
      "WorkFlow-Atlas:EvidenceProof:v1\n" +
      `{"canonicalization":"jcs-rfc8785-v1","cryptoSchemaVersion":1,"digestAlgorithm":"sha-256","events":[{"description":"Implemented RFC 8785 canonicalizer and PureEdDSA verifier.","durationMinutes":45,"eventType":"task_completed","evidenceReference":"pr-42-commit-abc","id":"550e8400-e29b-41d4-a716-446655440000","persona":"genuine","source":"synthetic","timestamp":"2026-12-28T10:00:00.000Z","title":"Completed cryptographic core design"}],"evidenceHash":"${expectedEvidenceHash}","evidenceIds":["550e8400-e29b-41d4-a716-446655440000"],"evidenceSchemaVersion":1,"keyId":"key-fixed-1","signatureAlgorithm":"Ed25519"}`;

    const hardcodedBytes = Buffer.from(hardcodedSignedMessage, "utf8");
    expect(createHash("sha256").update(hardcodedBytes).digest("hex")).toBe(expectedMsgHash);

    const directSig = cryptoSign(null, hardcodedBytes, fixedKey.privateKey);
    const result = await verifyEvidenceProof(
      {
        cryptoSchemaVersion: 1,
        signatureAlgorithm: "Ed25519",
        canonicalization: "jcs-rfc8785-v1",
        digestAlgorithm: "sha-256",
        keyId: "key-fixed-1",
        evidenceSchemaVersion: 1,
        evidenceIds: [SAMPLE_EVENT.id],
        events: [SAMPLE_EVENT],
        expectedEvidenceDigest: expectedEvidenceHash,
        signature: directSig.toString("base64url"),
      },
      { keyResolver: resolver, clock: () => new Date("2026-12-28T12:00:00.000Z") },
    );

    assertResultInvariants(result);
    expect(result.verified).toBe(true);
    expect(result.evidenceDigest).toBe(expectedEvidenceHash);
    expect(result.signedMessageDigest).toBe(expectedMsgHash);
  });

  it("constructs exact domain-separated bytes M and distinguishes all three digests", () => {
    const keyPair = makeEd25519KeyPair("key-active-1");
    const signed = signProof({ keyId: keyPair.keyId, privateKey: keyPair.privateKey, includeExpectedDigest: true });

    const msgBuffer = Buffer.from(signed.signedMessageBytes);
    expect(msgBuffer.subarray(0, PROOF_MESSAGE_DOMAIN_SEPARATOR.length).toString("utf8"))
      .toBe(PROOF_MESSAGE_DOMAIN_SEPARATOR);

    const envelopeJson = msgBuffer.subarray(PROOF_MESSAGE_DOMAIN_SEPARATOR.length).toString("utf8");
    const parsedEnvelope = JSON.parse(envelopeJson);
    expect(parsedEnvelope).toMatchObject({
      cryptoSchemaVersion: 1,
      signatureAlgorithm: "Ed25519",
      canonicalization: "jcs-rfc8785-v1",
      digestAlgorithm: "sha-256",
      keyId: "key-active-1",
      evidenceSchemaVersion: 1,
      evidenceIds: [SAMPLE_EVENT.id],
      evidenceHash: signed.evidenceDigest,
    });

    const sigBytes = Buffer.from(signed.input.signature, "base64url");
    const expectedArtifactDigest = computeProofArtifactDigest(signed.signedMessageBytes, sigBytes);
    expect(expectedArtifactDigest).not.toBe(signed.signedMessageDigest);
    expect(signed.signedMessageDigest).not.toBe(signed.evidenceDigest);

    // Changing only signature bytes alters proofArtifactDigest while keeping evidence & message digests constant
    const altSigBytes = Buffer.from(sigBytes);
    altSigBytes[0] ^= 0xff;
    expect(computeProofArtifactDigest(signed.signedMessageBytes, altSigBytes)).not.toBe(expectedArtifactDigest);
    expect(computeSignedMessageDigest(signed.signedMessageBytes)).toBe(signed.signedMessageDigest);
    expect(constantTimeEqualSha256Hex(signed.evidenceDigest, signed.evidenceDigest)).toBe(true);
    expect(PROOF_ARTIFACT_DOMAIN_SEPARATOR).not.toBe(PROOF_MESSAGE_DOMAIN_SEPARATOR);
  });

  it("verifies valid PureEdDSA signatures (PEM and DER) and supports DB timestamp normalization", async () => {
    const pemKey = makeEd25519KeyPair("key-pem-1", {}, "spki-pem");
    const derKey = makeEd25519KeyPair("key-der-1", {}, "spki-der");
    const resolver = createTestKeyResolver([pemKey.record, derKey.record]);
    const now = new Date("2026-12-28T12:00:00.000Z");

    const signedPem = signProof({
      keyId: pemKey.keyId,
      privateKey: pemKey.privateKey,
      events: [SAMPLE_EVENT, SECOND_EVENT],
      includeExpectedDigest: true,
    });

    // Simulate PostgreSQL timestamptz returning +02:00 offset for identical UTC instant
    const roundTrippedInput: CryptoVerificationInput = {
      ...signedPem.input,
      events: [
        { ...SAMPLE_EVENT, timestamp: "2026-12-28T12:00:00+02:00" },
        SECOND_EVENT,
      ],
    };

    const pemResult = await verifyEvidenceProof(roundTrippedInput, {
      keyResolver: resolver,
      clock: () => now,
      context: "ingestion",
    });
    assertResultInvariants(pemResult);
    expect(pemResult.verified).toBe(true);
    expect(pemResult.status).toBe("verified");
    expect(pemResult.assessments.payloadIntegrity).toBe("verified");
    expect(pemResult.assessments.signatureMath).toBe("verified");
    expect(pemResult.assessments.keyTrust).toBe("trusted");
    expect(pemResult.evidenceDigest).toBe(signedPem.evidenceDigest);
    expect(pemResult.signedMessageDigest).toBe(signedPem.signedMessageDigest);
    expect(pemResult.proofArtifactDigest).toBeDefined();

    const signedDer = signProof({ keyId: derKey.keyId, privateKey: derKey.privateKey });
    const derResult = await verifyEvidenceProof(signedDer.input, {
      keyResolver: resolver,
      clock: () => now,
    });
    assertResultInvariants(derResult);
    expect(derResult.verified).toBe(true);
  });

  it("rejects raw-payload or raw-digest signatures lacking domain separation and SigningEnvelopeV1", async () => {
    const keyPair = makeEd25519KeyPair("key-active-1");
    const resolver = createTestKeyResolver([keyPair.record]);
    const payloadBytes = canonicalizeToUtf8Bytes({ evidenceSchemaVersion: 1, events: [SAMPLE_EVENT] });
    const rawPayloadSig = cryptoSign(null, payloadBytes, keyPair.privateKey);

    const result = await verifyEvidenceProof(
      {
        cryptoSchemaVersion: 1,
        signatureAlgorithm: "Ed25519",
        canonicalization: "jcs-rfc8785-v1",
        digestAlgorithm: "sha-256",
        keyId: keyPair.keyId,
        evidenceSchemaVersion: 1,
        evidenceIds: [SAMPLE_EVENT.id],
        events: [SAMPLE_EVENT],
        signature: rawPayloadSig.toString("base64url"),
      },
      { keyResolver: resolver, clock: () => new Date("2026-12-28T12:00:00.000Z") },
    );

    assertResultInvariants(result);
    expect(result.verified).toBe(false);
    expect(result.status).toBe("invalid");
    expect(result.errorCode).toBe("INVALID_SIGNATURE");
    expect(result.assessments.signatureMath).toBe("failed");
  });
});

describe("Tampering, metadata substitution, and invalid signatures", () => {
  it("detects field tampering including leading/trailing whitespace mutations", async () => {
    const keyPair = makeEd25519KeyPair("key-active-1");
    const resolver = createTestKeyResolver([keyPair.record]);
    const signed = signProof({ keyId: keyPair.keyId, privateKey: keyPair.privateKey });

    const tampered: CryptoVerificationInput = {
      ...signed.input,
      events: [{ ...SAMPLE_EVENT, title: ` ${SAMPLE_EVENT.title}` }],
    };

    const result = await verifyEvidenceProof(tampered, {
      keyResolver: resolver,
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });
    assertResultInvariants(result);
    expect(result.verified).toBe(false);
    expect(result.status).toBe("invalid");
    expect(result.errorCode).toBe("INVALID_SIGNATURE");
  });

  it("detects DIGEST_MISMATCH before signature verification when expectedEvidenceDigest differs", async () => {
    const keyPair = makeEd25519KeyPair("key-active-1");
    const resolver = createTestKeyResolver([keyPair.record]);
    const signed = signProof({ keyId: keyPair.keyId, privateKey: keyPair.privateKey });

    const result = await verifyEvidenceProof(
      { ...signed.input, expectedEvidenceDigest: "0".repeat(64) },
      { keyResolver: resolver, clock: () => new Date("2026-12-28T12:00:00.000Z") },
    );
    assertResultInvariants(result);
    expect(result.status).toBe("invalid");
    expect(result.errorCode).toBe("DIGEST_MISMATCH");
    expect(result.assessments.payloadIntegrity).toBe("failed");
    expect(result.assessments.signatureMath).toBe("not_assessed");
  });

  it("detects REFERENCE_MISMATCH for mismatched evidenceIds or expectedEvidenceIds", async () => {
    const keyPair = makeEd25519KeyPair("key-active-1");
    const resolver = createTestKeyResolver([keyPair.record]);
    const signed = signProof({ keyId: keyPair.keyId, privateKey: keyPair.privateKey });

    const result = await verifyEvidenceProof(
      { ...signed.input, expectedEvidenceIds: [SECOND_EVENT.id] },
      { keyResolver: resolver, clock: () => new Date("2026-12-28T12:00:00.000Z") },
    );
    assertResultInvariants(result);
    expect(result.status).toBe("invalid");
    expect(result.errorCode).toBe("REFERENCE_MISMATCH");
    expect(result.assessments.payloadIntegrity).toBe("failed");
  });

  it("rejects keyId substitution even if signed payload matches another key", async () => {
    const keyA = makeEd25519KeyPair("key-a");
    const keyB = makeEd25519KeyPair("key-b");
    const resolver = createTestKeyResolver([keyA.record, keyB.record]);
    const signedByA = signProof({ keyId: keyA.keyId, privateKey: keyA.privateKey });

    const substituted = { ...signedByA.input, keyId: keyB.keyId };
    const result = await verifyEvidenceProof(substituted, {
      keyResolver: resolver,
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });
    assertResultInvariants(result);
    expect(result.status).toBe("invalid");
    expect(result.errorCode).toBe("INVALID_SIGNATURE");
  });

  it("rejects bit-flipped, truncated, padded, and non-canonical base64url signatures", async () => {
    const keyPair = makeEd25519KeyPair("key-active-1");
    const resolver = createTestKeyResolver([keyPair.record]);
    const signed = signProof({ keyId: keyPair.keyId, privateKey: keyPair.privateKey });

    // Bit flip in raw signature -> INVALID_SIGNATURE
    const flippedBytes = Buffer.from(signed.input.signature, "base64url");
    flippedBytes[63] ^= 0x01;
    const flippedRes = await verifyEvidenceProof(
      { ...signed.input, signature: flippedBytes.toString("base64url") },
      { keyResolver: resolver, clock: () => new Date("2026-12-28T12:00:00.000Z") },
    );
    assertResultInvariants(flippedRes);
    expect(flippedRes.status).toBe("invalid");
    expect(flippedRes.errorCode).toBe("INVALID_SIGNATURE");

    // Padded signature -> INVALID_INPUT
    const malformedRes = await verifyEvidenceProof(
      { ...signed.input, signature: `${signed.input.signature.slice(0, 84)}==` },
      { keyResolver: resolver, clock: () => new Date("2026-12-28T12:00:00.000Z") },
    );
    assertResultInvariants(malformedRes);
    expect(malformedRes.status).toBe("verification_error");
    expect(malformedRes.errorCode).toBe("INVALID_INPUT");

    // Non-canonical trailing bits in 86th base64url char (low 4 bits must be 0000 for 64-byte value) -> INVALID_INPUT
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const lastChar = signed.input.signature[85];
    const altLastChar = alphabet[(alphabet.indexOf(lastChar) ^ 1)];
    const nonCanonicalSig = `${signed.input.signature.slice(0, 85)}${altLastChar}`;
    const nonCanonicalRes = await verifyEvidenceProof(
      { ...signed.input, signature: nonCanonicalSig },
      { keyResolver: resolver, clock: () => new Date("2026-12-28T12:00:00.000Z") },
    );
    assertResultInvariants(nonCanonicalRes);
    expect(nonCanonicalRes.status).toBe("verification_error");
    expect(nonCanonicalRes.errorCode).toBe("INVALID_INPUT");
  });

  it("rejects algorithm downgrade, Ed25519ph, mismatched key type, malformed key, and unsupported versions", async () => {
    const keyPair = makeEd25519KeyPair("key-active-1");
    const { publicKey: ecPublic } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    const ecRecord: KeyRecord = {
      keyId: "key-ec-mismatch",
      algorithm: "Ed25519",
      publicKey: { format: "spki-pem", key: ecPublic.export({ format: "pem", type: "spki" }).toString() },
      status: "active",
      notBefore: "2026-01-01T00:00:00.000Z",
    };
    const malformedRecord: KeyRecord = {
      keyId: "key-malformed-pem",
      algorithm: "Ed25519",
      publicKey: { format: "spki-pem", key: "SECRET_PEM_SENTINEL_NOT_A_VALID_KEY" },
      status: "active",
      notBefore: "2026-01-01T00:00:00.000Z",
    };

    const badAlgRecord: KeyRecord = {
      keyId: "key-alg-mismatch",
      algorithm: "ES256",
      publicKey: keyPair.record.publicKey,
      status: "active",
      notBefore: "2026-01-01T00:00:00.000Z",
    };

    const resolver = createTestKeyResolver([keyPair.record, ecRecord, malformedRecord, badAlgRecord]);
    const signed = signProof({ keyId: keyPair.keyId, privateKey: keyPair.privateKey });

    for (const alg of ["none", "Ed25519ph", "ES256", "HS256"]) {
      const downgradeRes = await verifyEvidenceProof(
        { ...signed.input, signatureAlgorithm: alg },
        { keyResolver: resolver, clock: () => new Date("2026-12-28T12:00:00.000Z") },
      );
      assertResultInvariants(downgradeRes);
      expect(downgradeRes.status).toBe("unknown_or_untrusted");
      expect(downgradeRes.errorCode).toBe("UNSUPPORTED_ALGORITHM");
    }

    // Downgrade with oversized signature (> 256 chars) must still report UNSUPPORTED_ALGORITHM
    const rsaDowngrade = await verifyEvidenceProof(
      { ...signed.input, signatureAlgorithm: "RS256", signature: "A".repeat(342) },
      { keyResolver: resolver, clock: () => new Date("2026-12-28T12:00:00.000Z") },
    );
    assertResultInvariants(rsaDowngrade);
    expect(rsaDowngrade.status).toBe("unknown_or_untrusted");
    expect(rsaDowngrade.errorCode).toBe("UNSUPPORTED_ALGORITHM");

    // Version 2 envelope with extra v2 fields & oversized sig must report UNSUPPORTED_VERSION
    const versionRes = await verifyEvidenceProof(
      { ...signed.input, cryptoSchemaVersion: 2, signature: "A".repeat(400), fileDigests: [] } as unknown as CryptoVerificationInput,
      { keyResolver: resolver, clock: () => new Date("2026-12-28T12:00:00.000Z") },
    );
    assertResultInvariants(versionRes);
    expect(versionRes.status).toBe("verification_error");
    expect(versionRes.errorCode).toBe("UNSUPPORTED_VERSION");

    const ecSigned = signProof({ keyId: "key-ec-mismatch", privateKey: keyPair.privateKey });
    const ecMismatchRes = await verifyEvidenceProof(ecSigned.input, {
      keyResolver: resolver,
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });
    assertResultInvariants(ecMismatchRes);
    expect(ecMismatchRes.status).toBe("unknown_or_untrusted");
    expect(ecMismatchRes.errorCode).toBe("KEY_ALGORITHM_MISMATCH");

    const badAlgSigned = signProof({ keyId: "key-alg-mismatch", privateKey: keyPair.privateKey });
    const badAlgRes = await verifyEvidenceProof(badAlgSigned.input, {
      keyResolver: resolver,
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });
    assertResultInvariants(badAlgRes);
    expect(badAlgRes.status).toBe("unknown_or_untrusted");
    expect(badAlgRes.errorCode).toBe("KEY_ALGORITHM_MISMATCH");

    const malformedKeySigned = signProof({ keyId: "key-malformed-pem", privateKey: keyPair.privateKey });
    const malformedKeyRes = await verifyEvidenceProof(malformedKeySigned.input, {
      keyResolver: resolver,
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });
    assertResultInvariants(malformedKeyRes);
    expect(malformedKeyRes.status).toBe("verification_error");
    expect(malformedKeyRes.errorCode).toBe("INTERNAL_CRYPTO_ERROR");
    expect(JSON.stringify(malformedKeyRes)).not.toContain("SECRET_PEM_SENTINEL_NOT_A_VALID_KEY");
  });

  it("rejects sub-millisecond timestamps, invalid calendar dates, whitespace-only text, duplicate IDs, and bundle reordering", async () => {
    const keyPair = makeEd25519KeyPair("key-active-1");
    const resolver = createTestKeyResolver([keyPair.record]);
    const now = new Date("2026-12-28T12:00:00.000Z");
    const signed = signProof({ keyId: keyPair.keyId, privateKey: keyPair.privateKey });

    // Sub-millisecond timestamp must NOT silently collapse to .123Z
    expect(() =>
      buildSignedEvidenceMessageV1({
        keyId: keyPair.keyId,
        evidenceIds: [SAMPLE_EVENT.id],
        events: [{ ...SAMPLE_EVENT, timestamp: "2026-12-28T10:00:00.123456Z" }],
      }),
    ).toThrow(CanonicalizationError);

    const subMsRes = await verifyEvidenceProof(
      {
        ...signed.input,
        events: [{ ...SAMPLE_EVENT, timestamp: "2026-12-28T10:00:00.123456Z" }],
      },
      { keyResolver: resolver, clock: () => now },
    );
    assertResultInvariants(subMsRes);
    expect(subMsRes.status).toBe("verification_error");
    expect(subMsRes.errorCode).toBe("INVALID_INPUT");

    for (const badInput of [
      { ...signed.input, events: [{ ...SAMPLE_EVENT, timestamp: "2026-02-30T10:00:00Z" }] },
      { ...signed.input, events: [{ ...SAMPLE_EVENT, title: "   " }] },
      { ...signed.input, expectedEvidenceDigest: "NOT_HEX" },
      { ...signed.input, claimedSignedAt: "not-a-timestamp" },
      { ...signed.input, evidenceIds: [SAMPLE_EVENT.id, SAMPLE_EVENT.id], events: [SAMPLE_EVENT, SAMPLE_EVENT] },
    ]) {
      const badRes = await verifyEvidenceProof(badInput, { keyResolver: resolver, clock: () => now });
      assertResultInvariants(badRes);
      expect(badRes.status).toBe("verification_error");
      expect(badRes.errorCode).toBe("INVALID_INPUT");
    }

    // Reordered bundle & expectedEvidenceIds length mismatch -> REFERENCE_MISMATCH
    const signedPair = signProof({ keyId: keyPair.keyId, privateKey: keyPair.privateKey, events: [SAMPLE_EVENT, SECOND_EVENT] });
    const reorderedRes = await verifyEvidenceProof(
      { ...signedPair.input, evidenceIds: [SECOND_EVENT.id, SAMPLE_EVENT.id] },
      { keyResolver: resolver, clock: () => now },
    );
    assertResultInvariants(reorderedRes);
    expect(reorderedRes.status).toBe("invalid");
    expect(reorderedRes.errorCode).toBe("REFERENCE_MISMATCH");

    const lengthMismatchRes = await verifyEvidenceProof(
      { ...signedPair.input, expectedEvidenceIds: [SAMPLE_EVENT.id] },
      { keyResolver: resolver, clock: () => now },
    );
    assertResultInvariants(lengthMismatchRes);
    expect(lengthMismatchRes.status).toBe("invalid");
    expect(lengthMismatchRes.errorCode).toBe("REFERENCE_MISMATCH");
  });
});

describe("Key lifecycle and historical timestamp policy", () => {
  it("keeps signatureMath independent from keyTrust when a valid signature uses a revoked key", async () => {
    const revoked = makeEd25519KeyPair("key-revoked-1", {
      status: "revoked",
      revokedAt: "2026-12-20T00:00:00.000Z",
      revocationReason: "compromise",
    });
    const resolver = createTestKeyResolver([revoked.record]);
    const validUnderRevoked = signProof({ keyId: revoked.keyId, privateKey: revoked.privateKey });

    const res = await verifyEvidenceProof(validUnderRevoked.input, {
      keyResolver: resolver,
      context: "ingestion",
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });
    assertResultInvariants(res);
    expect(res.verified).toBe(false);
    expect(res.status).toBe("unknown_or_untrusted");
    expect(res.errorCode).toBe("KEY_REVOKED");
    expect(res.keyStateObserved).toBe("revoked");
    expect(res.assessments.payloadIntegrity).toBe("verified");
    expect(res.assessments.signatureMath).toBe("verified");
    expect(res.assessments.keyTrust).toBe("untrusted");

    // Corrupted signature under revoked key reports signatureMath failed AND keyTrust untrusted
    const badSig = Buffer.from(validUnderRevoked.input.signature, "base64url");
    badSig[0] ^= 0x01;
    const badRes = await verifyEvidenceProof(
      { ...validUnderRevoked.input, signature: badSig.toString("base64url") },
      { keyResolver: resolver, context: "ingestion", clock: () => new Date("2026-12-28T12:00:00.000Z") },
    );
    assertResultInvariants(badRes);
    expect(badRes.status).toBe("unknown_or_untrusted");
    expect(badRes.errorCode).toBe("KEY_REVOKED");
    expect(badRes.assessments.signatureMath).toBe("failed");
    expect(badRes.assessments.keyTrust).toBe("untrusted");
  });

  it("enforces ingestion rules for active, not-yet-valid, expired, rotated, and unknown keys", async () => {
    const future = makeEd25519KeyPair("key-future", { notBefore: "2027-02-01T00:00:00.000Z", notAfter: "2028-01-01T00:00:00.000Z" });
    const expired = makeEd25519KeyPair("key-expired", { notBefore: "2026-01-01T00:00:00.000Z", notAfter: "2026-06-01T00:00:00.000Z" });
    const rotated = makeEd25519KeyPair("key-rotated", {
      status: "rotated",
      notBefore: "2026-01-01T00:00:00.000Z",
      rotatedAt: "2026-12-27T00:00:00.000Z",
      graceUntil: "2026-12-29T00:00:00.000Z",
    });

    const resolver = createTestKeyResolver([future.record, expired.record, rotated.record]);
    const now = new Date("2026-12-28T12:00:00.000Z");

    const futureRes = await verifyEvidenceProof(signProof({ keyId: future.keyId, privateKey: future.privateKey }).input, {
      keyResolver: resolver,
      clock: () => now,
    });
    expect(futureRes.errorCode).toBe("KEY_NOT_YET_VALID");

    const expiredRes = await verifyEvidenceProof(signProof({ keyId: expired.keyId, privateKey: expired.privateKey }).input, {
      keyResolver: resolver,
      clock: () => now,
    });
    expect(expiredRes.errorCode).toBe("KEY_EXPIRED");

    // Rotated key fails ingestion by default, passes only when grace is explicitly enabled and within graceUntil
    const rotatedSigned = signProof({ keyId: rotated.keyId, privateKey: rotated.privateKey });
    const rotatedStrict = await verifyEvidenceProof(rotatedSigned.input, { keyResolver: resolver, clock: () => now });
    expect(rotatedStrict.errorCode).toBe("KEY_ROTATED");

    const rotatedGrace = await verifyEvidenceProof(rotatedSigned.input, {
      keyResolver: resolver,
      clock: () => now,
      allowRotatedDuringGrace: true,
    });
    assertResultInvariants(rotatedGrace);
    expect(rotatedGrace.verified).toBe(true);
    expect(rotatedGrace.keyStateObserved).toBe("rotated");

    // Rotated key fails even with allowRotatedDuringGrace once graceUntil has elapsed
    const rotatedAfterGrace = await verifyEvidenceProof(rotatedSigned.input, {
      keyResolver: resolver,
      clock: () => new Date("2026-12-30T00:00:00.000Z"),
      allowRotatedDuringGrace: true,
    });
    assertResultInvariants(rotatedAfterGrace);
    expect(rotatedAfterGrace.verified).toBe(false);
    expect(rotatedAfterGrace.errorCode).toBe("KEY_ROTATED");

    // Unknown key
    const unknownRes = await verifyEvidenceProof(
      { ...rotatedSigned.input, keyId: "missing-key-id" },
      { keyResolver: resolver, clock: () => now },
    );
    assertResultInvariants(unknownRes);
    expect(unknownRes.status).toBe("unknown_or_untrusted");
    expect(unknownRes.errorCode).toBe("KEY_NOT_FOUND");
    expect(unknownRes.assessments.keyTrust).toBe("unknown");
    expect(unknownRes.assessments.signatureMath).toBe("not_assessed");
  });

  it("rejects KeyResolver keyId mismatches and contradictory KeyRecord lifecycle metadata", async () => {
    const keyPair = makeEd25519KeyPair("key-real");
    const signed = signProof({ keyId: keyPair.keyId, privateKey: keyPair.privateKey });
    const now = new Date("2026-12-28T12:00:00.000Z");

    const mismatchedIdResolver: KeyResolver = {
      async resolveKey() {
        return { ...keyPair.record, keyId: "key-different" };
      },
    };
    const mismatchRes = await verifyEvidenceProof(signed.input, { keyResolver: mismatchedIdResolver, clock: () => now });
    assertResultInvariants(mismatchRes);
    expect(mismatchRes.status).toBe("verification_error");
    expect(mismatchRes.errorCode).toBe("INTERNAL_CRYPTO_ERROR");

    const contradictoryRecords: KeyRecord[] = [
      { ...keyPair.record, status: "active", revokedAt: "2026-12-20T00:00:00.000Z" },
      { ...keyPair.record, status: "active", rotatedAt: "2026-12-20T00:00:00.000Z" },
      { ...keyPair.record, status: "rotated" }, // missing rotatedAt
      { ...keyPair.record, status: "rotated", rotatedAt: "2027-01-05T00:00:00.000Z" }, // rotatedAt in future
      { ...keyPair.record, notAfter: "2025-12-31T00:00:00.000Z" }, // notAfter < notBefore
      { ...keyPair.record, notBefore: "invalid-iso" },
    ];

    for (const badRecord of contradictoryRecords) {
      const badRes = await verifyEvidenceProof(signed.input, {
        keyResolver: createTestKeyResolver([badRecord]),
        clock: () => now,
      });
      assertResultInvariants(badRes);
      expect(badRes.status).toBe("verification_error");
      expect(badRes.errorCode).toBe("INTERNAL_CRYPTO_ERROR");
      expect(badRes.assessments.keyTrust).toBe("not_assessed");
    }
  });

  it("evaluates historical proofs using authoritative trustedAnchor, rejects backdated claimedSignedAt, and keeps timestampAuthenticity not_assessed", async () => {
    const expired = makeEd25519KeyPair("key-hist-expired", {
      status: "expired",
      notBefore: "2026-01-01T00:00:00.000Z",
      notAfter: "2026-06-01T00:00:00.000Z",
    });
    const rotated = makeEd25519KeyPair("key-hist-rotated", {
      status: "rotated",
      notBefore: "2026-01-01T00:00:00.000Z",
      rotatedAt: "2026-08-01T00:00:00.000Z",
    });
    const compromised = makeEd25519KeyPair("key-hist-compromised", {
      status: "revoked",
      notBefore: "2026-01-01T00:00:00.000Z",
      revokedAt: "2026-07-01T00:00:00.000Z",
      revocationReason: "compromise",
    });
    const cessation = makeEd25519KeyPair("key-hist-cessation", {
      status: "revoked",
      notBefore: "2026-01-01T00:00:00.000Z",
      revokedAt: "2026-07-01T00:00:00.000Z",
      revocationReason: "cessation",
    });

    const resolver = createTestKeyResolver([expired.record, rotated.record, compromised.record, cessation.record]);
    const now = new Date("2026-12-28T12:00:00.000Z");

    const signedExpired = signProof({ keyId: expired.keyId, privateKey: expired.privateKey });

    // Attack: untrusted client claimedSignedAt backdated to March 2026, without authoritative anchor -> MUST fail
    const backdatedNoAnchor = await verifyEvidenceProof(
      { ...signedExpired.input, claimedSignedAt: "2026-03-01T00:00:00.000Z" },
      { keyResolver: resolver, context: "historical_audit", clock: () => now },
    );
    assertResultInvariants(backdatedNoAnchor);
    expect(backdatedNoAnchor.verified).toBe(false);
    expect(backdatedNoAnchor.errorCode).toBe("HISTORICAL_TIME_UNAVAILABLE");

    // Valid authoritative DB anchor inside [notBefore, notAfter] -> verified, yet timestampAuthenticity remains not_assessed
    const validExpiredHist = await verifyEvidenceProof(signedExpired.input, {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-04-01T00:00:00.000Z" },
    });
    assertResultInvariants(validExpiredHist);
    expect(validExpiredHist.verified).toBe(true);
    expect(validExpiredHist.keyStateObserved).toBe("expired");
    expect(validExpiredHist.trustedAnchorRecordedAt).toBe("2026-04-01T00:00:00.000Z");
    expect(validExpiredHist.assessments.timestampAuthenticity).toBe("not_assessed");

    // Valid rotated historical proof
    const signedRotated = signProof({ keyId: rotated.keyId, privateKey: rotated.privateKey });
    const validRotatedHist = await verifyEvidenceProof(signedRotated.input, {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-05-01T00:00:00.000Z" },
    });
    assertResultInvariants(validRotatedHist);
    expect(validRotatedHist.verified).toBe(true);
    expect(validRotatedHist.keyStateObserved).toBe("rotated");

    // Compromised key remains retroactively rejected even with earlier anchor
    const signedCompromised = signProof({ keyId: compromised.keyId, privateKey: compromised.privateKey });
    const compHist = await verifyEvidenceProof(signedCompromised.input, {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-03-01T00:00:00.000Z" },
    });
    assertResultInvariants(compHist);
    expect(compHist.verified).toBe(false);
    expect(compHist.errorCode).toBe("KEY_REVOKED");
    expect(compHist.assessments.signatureMath).toBe("verified");

    // Non-compromise cessation rejects by default, succeeds only when policy explicitly enabled & anchor < revokedAt
    const signedCessation = signProof({ keyId: cessation.keyId, privateKey: cessation.privateKey });
    const cessDefault = await verifyEvidenceProof(signedCessation.input, {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-03-01T00:00:00.000Z" },
    });
    expect(cessDefault.errorCode).toBe("KEY_REVOKED");

    const cessAllowed = await verifyEvidenceProof(signedCessation.input, {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-03-01T00:00:00.000Z" },
      allowHistoricalPreRevocationForNonCompromise: true,
    });
    assertResultInvariants(cessAllowed);
    expect(cessAllowed.verified).toBe(true);

    // Out-of-window historical anchors must fail closed (before notBefore, after notAfter, after rotatedAt)
    const beforeValidity = await verifyEvidenceProof(signedExpired.input, {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2025-12-31T23:59:59.000Z" },
    });
    assertResultInvariants(beforeValidity);
    expect(beforeValidity.errorCode).toBe("KEY_NOT_YET_VALID");

    const afterExpiry = await verifyEvidenceProof(signedExpired.input, {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-06-02T00:00:00.000Z" },
    });
    assertResultInvariants(afterExpiry);
    expect(afterExpiry.errorCode).toBe("KEY_EXPIRED");

    const afterRotation = await verifyEvidenceProof(signedRotated.input, {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-08-02T00:00:00.000Z" },
    });
    assertResultInvariants(afterRotation);
    expect(afterRotation.errorCode).toBe("KEY_ROTATED");

    // Finding 1 protections: reject future anchors (> clock) and anchors outside active key validity or on not_yet_valid keys
    const activeKey = makeEd25519KeyPair("key-hist-active", {
      status: "active",
      notBefore: "2026-01-01T00:00:00.000Z",
      notAfter: "2026-12-31T00:00:00.000Z",
    });
    const activePastNotAfter = makeEd25519KeyPair("key-active-short", {
      status: "active",
      notBefore: "2026-01-01T00:00:00.000Z",
      notAfter: "2026-12-20T00:00:00.000Z",
    });
    const notYetValidKey = makeEd25519KeyPair("key-not-yet-valid", {
      status: "active",
      notBefore: "2027-02-01T00:00:00.000Z",
      notAfter: "2028-01-01T00:00:00.000Z",
    });
    const activeResolver = createTestKeyResolver([activeKey.record, activePastNotAfter.record, notYetValidKey.record]);

    // Active key with future anchor (> clock) -> INVALID_INPUT
    const futureAnchorActive = await verifyEvidenceProof(
      signProof({ keyId: activeKey.keyId, privateKey: activeKey.privateKey }).input,
      {
        keyResolver: activeResolver,
        context: "historical_audit",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt: "2027-06-01T00:00:00.000Z" },
      },
    );
    assertResultInvariants(futureAnchorActive);
    expect(futureAnchorActive.status).toBe("verification_error");
    expect(futureAnchorActive.errorCode).toBe("INVALID_INPUT");

    // not_yet_valid key with future anchor (> clock) -> rejected (INVALID_INPUT), and with <= clock anchor -> KEY_NOT_YET_VALID
    const futureKeyFutureAnchor = await verifyEvidenceProof(
      signProof({ keyId: notYetValidKey.keyId, privateKey: notYetValidKey.privateKey }).input,
      {
        keyResolver: activeResolver,
        context: "historical_audit",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt: "2027-02-15T00:00:00.000Z" },
      },
    );
    assertResultInvariants(futureKeyFutureAnchor);
    expect(futureKeyFutureAnchor.verified).toBe(false);
    expect(futureKeyFutureAnchor.errorCode).toBe("INVALID_INPUT");

    const futureKeyPastAnchor = await verifyEvidenceProof(
      signProof({ keyId: notYetValidKey.keyId, privateKey: notYetValidKey.privateKey }).input,
      {
        keyResolver: activeResolver,
        context: "historical_audit",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt: "2026-12-01T00:00:00.000Z" },
      },
    );
    assertResultInvariants(futureKeyPastAnchor);
    expect(futureKeyPastAnchor.errorCode).toBe("KEY_NOT_YET_VALID");

    // trustedAnchor passed in ingestion mode -> INVALID_INPUT
    const anchorInIngestion = await verifyEvidenceProof(
      signProof({ keyId: activeKey.keyId, privateKey: activeKey.privateKey }).input,
      {
        keyResolver: activeResolver,
        context: "ingestion",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt: "2026-06-01T00:00:00.000Z" },
      },
    );
    assertResultInvariants(anchorInIngestion);
    expect(anchorInIngestion.status).toBe("verification_error");
    expect(anchorInIngestion.errorCode).toBe("INVALID_INPUT");
    expect(anchorInIngestion.trustedAnchorRecordedAt).toBeUndefined();

    // Active-labeled key whose notAfter (Dec 20) already passed before clock (Dec 28) with anchor Dec 25 -> KEY_EXPIRED
    const activeAfterNotAfter = await verifyEvidenceProof(
      signProof({ keyId: activePastNotAfter.keyId, privateKey: activePastNotAfter.privateKey }).input,
      {
        keyResolver: activeResolver,
        context: "historical_audit",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt: "2026-12-25T00:00:00.000Z" },
      },
    );
    assertResultInvariants(activeAfterNotAfter);
    expect(activeAfterNotAfter.errorCode).toBe("KEY_EXPIRED");

    // Malformed trustedAnchor -> INVALID_INPUT
    const invalidAnchor = await verifyEvidenceProof(
      signProof({ keyId: activeKey.keyId, privateKey: activeKey.privateKey }).input,
      {
        keyResolver: activeResolver,
        context: "historical_audit",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt: "not-an-iso" },
      },
    );
    assertResultInvariants(invalidAnchor);
    expect(invalidAnchor.status).toBe("verification_error");
    expect(invalidAnchor.errorCode).toBe("INVALID_INPUT");

    const activeBeforeNotBefore = await verifyEvidenceProof(
      signProof({ keyId: activeKey.keyId, privateKey: activeKey.privateKey }).input,
      {
        keyResolver: activeResolver,
        context: "historical_audit",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt: "2025-12-01T00:00:00.000Z" },
      },
    );
    assertResultInvariants(activeBeforeNotBefore);
    expect(activeBeforeNotBefore.errorCode).toBe("KEY_NOT_YET_VALID");
  });

  it("enforces rotation and grace cutoffs after a rotated key transitions to expired and across revoked+expired states", async () => {
    const expiredRotated = makeEd25519KeyPair("key-rotated-then-expired", {
      status: "expired",
      notBefore: "2026-01-01T00:00:00.000Z",
      rotatedAt: "2026-06-01T00:00:00.000Z",
      notAfter: "2026-08-01T00:00:00.000Z",
    });
    const expiredWithGrace = makeEd25519KeyPair("key-rotated-grace-expired", {
      status: "expired",
      notBefore: "2026-01-01T00:00:00.000Z",
      rotatedAt: "2026-06-01T00:00:00.000Z",
      graceUntil: "2026-06-15T00:00:00.000Z",
      notAfter: "2026-08-01T00:00:00.000Z",
    });
    const expiredBeforeGrace = makeEd25519KeyPair("key-expired-before-grace", {
      status: "expired",
      notBefore: "2026-01-01T00:00:00.000Z",
      rotatedAt: "2026-06-01T00:00:00.000Z",
      notAfter: "2026-06-10T00:00:00.000Z",
      graceUntil: "2026-06-15T00:00:00.000Z",
    });
    const compromisedExpiredRotated = makeEd25519KeyPair("key-revoked-compromised-expired", {
      status: "revoked",
      notBefore: "2026-01-01T00:00:00.000Z",
      rotatedAt: "2026-06-01T00:00:00.000Z",
      revokedAt: "2026-07-01T00:00:00.000Z",
      notAfter: "2026-08-01T00:00:00.000Z",
      revocationReason: "compromise",
    });
    const cessationExpiredRotated = makeEd25519KeyPair("key-revoked-cessation-expired", {
      status: "revoked",
      notBefore: "2026-01-01T00:00:00.000Z",
      rotatedAt: "2026-06-01T00:00:00.000Z",
      revokedAt: "2026-07-01T00:00:00.000Z",
      notAfter: "2026-08-01T00:00:00.000Z",
      revocationReason: "cessation",
    });
    const invalidGraceWithoutRotatedAt: KeyRecord = {
      ...expiredRotated.record,
      keyId: "key-grace-without-rotated",
      rotatedAt: undefined,
      graceUntil: "2026-06-15T00:00:00.000Z",
    };

    const resolver = createTestKeyResolver([
      expiredRotated.record,
      expiredWithGrace.record,
      expiredBeforeGrace.record,
      compromisedExpiredRotated.record,
      cessationExpiredRotated.record,
      invalidGraceWithoutRotatedAt,
    ]);
    const now = new Date("2026-12-28T12:00:00.000Z");

    // 1. Expired key with rotatedAt (no graceUntil): before/at rotatedAt pass; after rotatedAt fails KEY_ROTATED; after notAfter fails KEY_EXPIRED
    const signedExpRot = signProof({ keyId: expiredRotated.keyId, privateKey: expiredRotated.privateKey });
    for (const [recordedAt, expectedVerified, expectedCode] of [
      ["2026-05-31T23:59:59.999Z", true, undefined],
      ["2026-06-01T00:00:00.000Z", true, undefined],
      ["2026-06-01T00:00:00.001Z", false, "KEY_ROTATED"],
      ["2026-07-01T00:00:00.000Z", false, "KEY_ROTATED"],
      ["2026-08-01T00:00:00.001Z", false, "KEY_EXPIRED"],
    ] as const) {
      const res = await verifyEvidenceProof(signedExpRot.input, {
        keyResolver: resolver,
        context: "historical_audit",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt },
      });
      assertResultInvariants(res);
      expect(res.verified).toBe(expectedVerified);
      expect(res.errorCode).toBe(expectedCode);
      expect(res.keyStateObserved).toBe("expired");
    }

    // 2. Expired rotated key with graceUntil: before/at graceUntil pass; after graceUntil fails KEY_ROTATED
    const signedExpGrace = signProof({ keyId: expiredWithGrace.keyId, privateKey: expiredWithGrace.privateKey });
    for (const [recordedAt, expectedVerified, expectedCode] of [
      ["2026-06-10T00:00:00.000Z", true, undefined],
      ["2026-06-15T00:00:00.000Z", true, undefined],
      ["2026-06-15T00:00:00.001Z", false, "KEY_ROTATED"],
    ] as const) {
      const res = await verifyEvidenceProof(signedExpGrace.input, {
        keyResolver: resolver,
        context: "historical_audit",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt },
      });
      assertResultInvariants(res);
      expect(res.verified).toBe(expectedVerified);
      expect(res.errorCode).toBe(expectedCode);
    }

    // 3. Expired before graceUntil: anchor between notAfter (Jun 10) and graceUntil (Jun 15) must fail KEY_EXPIRED
    const expBeforeGraceRes = await verifyEvidenceProof(
      signProof({ keyId: expiredBeforeGrace.keyId, privateKey: expiredBeforeGrace.privateKey }).input,
      {
        keyResolver: resolver,
        context: "historical_audit",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt: "2026-06-12T00:00:00.000Z" },
      },
    );
    assertResultInvariants(expBeforeGraceRes);
    expect(expBeforeGraceRes.errorCode).toBe("KEY_EXPIRED");

    // 4. Compromised + rotated + expired key always rejects retroactively (KEY_REVOKED), even before rotatedAt and even with policy flag enabled
    const signedComp = signProof({ keyId: compromisedExpiredRotated.keyId, privateKey: compromisedExpiredRotated.privateKey });
    const compRes = await verifyEvidenceProof(signedComp.input, {
      keyResolver: resolver,
      context: "historical_audit",
      clock: () => now,
      trustedAnchor: { source: "db_verified_at", recordedAt: "2026-05-01T00:00:00.000Z" },
      allowHistoricalPreRevocationForNonCompromise: true,
    });
    assertResultInvariants(compRes);
    expect(compRes.verified).toBe(false);
    expect(compRes.errorCode).toBe("KEY_REVOKED");
    expect(compRes.assessments.signatureMath).toBe("verified");

    // 5. Cessation + rotated + expired key: enforces both rotatedAt and revokedAt cutoffs when non-compromise policy is enabled
    const signedCess = signProof({ keyId: cessationExpiredRotated.keyId, privateKey: cessationExpiredRotated.privateKey });
    for (const [recordedAt, expectedVerified, expectedCode] of [
      ["2026-05-15T00:00:00.000Z", true, undefined],
      ["2026-06-15T00:00:00.000Z", false, "KEY_ROTATED"],
      ["2026-07-01T00:00:00.000Z", false, "KEY_REVOKED"],
      ["2026-08-15T00:00:00.000Z", false, "KEY_EXPIRED"],
    ] as const) {
      const res = await verifyEvidenceProof(signedCess.input, {
        keyResolver: resolver,
        context: "historical_audit",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt },
        allowHistoricalPreRevocationForNonCompromise: true,
      });
      assertResultInvariants(res);
      expect(res.verified).toBe(expectedVerified);
      expect(res.errorCode).toBe(expectedCode);
    }

    // 6. Contradictory graceUntil without rotatedAt -> INTERNAL_CRYPTO_ERROR
    const invalidGraceRes = await verifyEvidenceProof(
      signProof({ keyId: invalidGraceWithoutRotatedAt.keyId, privateKey: expiredRotated.privateKey }).input,
      {
        keyResolver: resolver,
        context: "historical_audit",
        clock: () => now,
        trustedAnchor: { source: "db_verified_at", recordedAt: "2026-05-01T00:00:00.000Z" },
      },
    );
    assertResultInvariants(invalidGraceRes);
    expect(invalidGraceRes.status).toBe("verification_error");
    expect(invalidGraceRes.errorCode).toBe("INTERNAL_CRYPTO_ERROR");
  });

  it("enforces consistent MAX_PROOF_EVENTS and canonical byte-budget boundaries", async () => {
    const keyPair = makeEd25519KeyPair("key-bundle-bounds");
    const resolver = createTestKeyResolver([keyPair.record]);
    const now = new Date("2026-12-28T12:00:00.000Z");

    const makeCompactEvent = (index: number, description = "Compact event"): EvidenceEvent => ({
      id: `550e8400-e29b-41d4-a716-44665544${String(index).padStart(4, "0")}`,
      persona: "genuine",
      eventType: "task_completed",
      title: "T",
      description,
      timestamp: "2026-12-28T10:00:00.000Z",
      durationMinutes: 1,
      source: "synthetic",
      evidenceReference: "R",
    });

    // Accepted count boundary: 1,000 compact events succeed
    const maxCountEvents = Array.from({ length: MAX_PROOF_EVENTS }, (_, idx) => makeCompactEvent(idx));
    const maxCountSigned = signProof({
      keyId: keyPair.keyId,
      privateKey: keyPair.privateKey,
      events: maxCountEvents,
      includeExpectedDigest: true,
    });
    const maxCountRes = await verifyEvidenceProof(maxCountSigned.input, { keyResolver: resolver, clock: () => now });
    assertResultInvariants(maxCountRes);
    expect(maxCountRes.verified).toBe(true);

    // Rejected count boundary: 1,001 events fail schema validation cleanly
    const overCountEvents = [...maxCountEvents, makeCompactEvent(MAX_PROOF_EVENTS)];
    const overCountRes = await verifyEvidenceProof(
      {
        ...maxCountSigned.input,
        evidenceIds: overCountEvents.map((e) => e.id),
        events: overCountEvents,
      },
      { keyResolver: resolver, clock: () => now },
    );
    assertResultInvariants(overCountRes);
    expect(overCountRes.status).toBe("verification_error");
    expect(overCountRes.errorCode).toBe("INVALID_INPUT");

    // Accepted byte boundary: exact MAX_PROOF_PAYLOAD_UTF8_BYTES (1,048,576 B) payload + 1,000-UUID envelope (> 1 MiB) succeeds via overhead headroom
    const baseBytes = canonicalizeToUtf8Bytes({ evidenceSchemaVersion: 1, events: maxCountEvents }).length;
    const neededPadding = MAX_PROOF_PAYLOAD_UTF8_BYTES - baseBytes;
    const paddedEvents = [...maxCountEvents];
    const paddingPerItem = Math.floor(neededPadding / 300);
    let remainder = neededPadding - paddingPerItem * 300;
    for (let i = 0; i < 300; i += 1) {
      const extra = remainder > 0 ? 1 : 0;
      if (remainder > 0) remainder -= 1;
      paddedEvents[i] = makeCompactEvent(i, maxCountEvents[i].description + "x".repeat(paddingPerItem + extra));
    }
    expect(canonicalizeToUtf8Bytes({ evidenceSchemaVersion: 1, events: paddedEvents }).length).toBe(
      MAX_PROOF_PAYLOAD_UTF8_BYTES,
    );

    const exactLimitSigned = signProof({
      keyId: keyPair.keyId,
      privateKey: keyPair.privateKey,
      events: paddedEvents,
      includeExpectedDigest: true,
    });
    expect(exactLimitSigned.signedMessageBytes.length).toBeGreaterThan(MAX_PROOF_PAYLOAD_UTF8_BYTES);
    const exactLimitRes = await verifyEvidenceProof(exactLimitSigned.input, { keyResolver: resolver, clock: () => now });
    assertResultInvariants(exactLimitRes);
    expect(exactLimitRes.verified).toBe(true);

    // Rejected byte boundary: MAX_PROOF_PAYLOAD_UTF8_BYTES + 1 byte (1,048,577 B) fails cleanly
    const overLimitEvents = [...paddedEvents];
    overLimitEvents[300] = makeCompactEvent(300, `${overLimitEvents[300].description}x`);
    expect(() =>
      buildSignedEvidenceMessageV1({
        keyId: keyPair.keyId,
        evidenceIds: overLimitEvents.map((e) => e.id),
        events: overLimitEvents,
      }),
    ).toThrow(CanonicalizationByteLimitError);

    const overByteRes = await verifyEvidenceProof(
      {
        ...exactLimitSigned.input,
        events: overLimitEvents,
      },
      { keyResolver: resolver, clock: () => now },
    );
    assertResultInvariants(overByteRes);
    expect(overByteRes.status).toBe("verification_error");
    expect(overByteRes.errorCode).toBe("INVALID_INPUT");
    expect(overByteRes.errorMessage).toContain("maximum canonical byte limit");
  });
});

describe("Result invariants, absent proof, and secret hygiene", () => {
  it("returns not_assessed (PROOF_ABSENT) when no proof artifact is provided", async () => {
    const resolver = createTestKeyResolver([]);
    const res = await verifyEvidenceProof(null, {
      keyResolver: resolver,
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });
    assertResultInvariants(res);
    expect(res.verified).toBe(false);
    expect(res.status).toBe("not_assessed");
    expect(res.errorCode).toBe("PROOF_ABSENT");
    expect(res.assessments.payloadIntegrity).toBe("not_assessed");
    expect(res.assessments.signatureMath).toBe("not_assessed");
    expect(res.assessments.keyTrust).toBe("not_assessed");
  });

  it("fails closed without leaking exception secrets when KeyResolver or clock throws", async () => {
    const keyPair = makeEd25519KeyPair("key-secret-test");
    const signed = signProof({ keyId: keyPair.keyId, privateKey: keyPair.privateKey });

    const throwingResolver: KeyResolver = {
      async resolveKey() {
        throw new Error("DB_PASSWORD_SUPER_SECRET_LEAK_GUARD");
      },
    };

    const resolverErr = await verifyEvidenceProof(signed.input, {
      keyResolver: throwingResolver,
      clock: () => new Date("2026-12-28T12:00:00.000Z"),
    });
    assertResultInvariants(resolverErr);
    expect(resolverErr.status).toBe("verification_error");
    expect(resolverErr.errorCode).toBe("INTERNAL_CRYPTO_ERROR");
    expect(JSON.stringify(resolverErr)).not.toContain("DB_PASSWORD_SUPER_SECRET_LEAK_GUARD");

    const clockErr = await verifyEvidenceProof(signed.input, {
      keyResolver: createTestKeyResolver([keyPair.record]),
      clock: () => new Date("invalid-date"),
    });
    assertResultInvariants(clockErr);
    expect(clockErr.status).toBe("verification_error");
    expect(clockErr.errorCode).toBe("INTERNAL_CRYPTO_ERROR");
  });
});
