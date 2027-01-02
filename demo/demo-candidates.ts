import { createPrivateKey, randomUUID, sign as cryptoSign } from "node:crypto";
import { computeProofArtifactDigest } from "@/lib/crypto/hash";
import { buildSignedEvidenceMessageV1, verifyEvidenceProof } from "@/lib/crypto/verify";
import { CRYPTO_SCHEMA_VERSION, EVIDENCE_PAYLOAD_SCHEMA_VERSION } from "@/types/crypto";
import type { EvidenceEvent } from "@/types/evidence";
import { createDemoKeyResolver, getDemoKeyPair } from "./demo-keys";
import type { DemoProofRecord, DemoVerificationReport } from "./demo-types";

export interface GeneratedDemoSignature {
  keyId: string;
  signatureBase64url: string;
  payloadDigest: string;
  signedMessageDigest: string;
  proofArtifactDigest: string;
  signedAt: string;
}

/**
 * Generates a genuine PureEdDSA (Ed25519) signature over the RFC 8785
 * canonicalized, domain-separated evidence envelope using the server-only
 * isolated demo keypair.
 */
export function generateEvidenceSignature(
  evidenceIds: string[],
  events: EvidenceEvent[],
): GeneratedDemoSignature {
  const keyPair = getDemoKeyPair();
  const privateKey = createPrivateKey({
    key: keyPair.privateKeyPem,
    format: "pem",
    type: "pkcs8",
  });

  const built = buildSignedEvidenceMessageV1({
    keyId: keyPair.keyId,
    evidenceIds,
    events,
  });

  const signatureBytes = cryptoSign(null, built.signedMessageBytes, privateKey);
  const signatureBase64url = Buffer.from(signatureBytes).toString("base64url");
  const proofArtifactDigest = computeProofArtifactDigest(
    built.signedMessageBytes,
    signatureBytes,
  );

  return {
    keyId: keyPair.keyId,
    signatureBase64url,
    payloadDigest: built.evidenceDigest,
    signedMessageDigest: built.signedMessageDigest,
    proofArtifactDigest,
    signedAt: new Date().toISOString(),
  };
}

export function buildSignedDemoProof(params: {
  candidateId: string;
  actorId: string;
  events: EvidenceEvent[];
  proofId?: string;
  status?: DemoProofRecord["status"];
}): DemoProofRecord {
  const evidenceIds = params.events.map((e) => e.id);
  const sig = generateEvidenceSignature(evidenceIds, params.events);
  const createdAt = sig.signedAt;

  return {
    id: params.proofId ?? randomUUID(),
    candidateId: params.candidateId,
    actorId: params.actorId,
    keyId: sig.keyId,
    status: params.status ?? "active",
    cryptoSchemaVersion: CRYPTO_SCHEMA_VERSION,
    signatureAlgorithm: "Ed25519",
    canonicalization: "jcs-rfc8785-v1",
    digestAlgorithm: "sha-256",
    evidenceSchemaVersion: EVIDENCE_PAYLOAD_SCHEMA_VERSION,
    evidenceIds,
    events: params.events.map((e) => ({ ...e })),
    evidenceDigest: sig.payloadDigest,
    signedMessageDigest: sig.signedMessageDigest,
    proofArtifactDigest: sig.proofArtifactDigest,
    signature: sig.signatureBase64url,
    signedAt: sig.signedAt,
    createdAt,
    _label: "DEMO DATA - genuine Ed25519 proof",
  };
}

export async function verifyDemoProof(
  proof: DemoProofRecord,
  options?: {
    overrideEvents?: EvidenceEvent[];
    overrideSignature?: string;
  },
): Promise<DemoVerificationReport> {
  const eventsToVerify = options?.overrideEvents ?? proof.events;
  const signatureToVerify = options?.overrideSignature ?? proof.signature;
  const tamperedCheck = Boolean(options?.overrideEvents || options?.overrideSignature);

  const result = await verifyEvidenceProof(
    {
      cryptoSchemaVersion: proof.cryptoSchemaVersion,
      signatureAlgorithm: proof.signatureAlgorithm,
      canonicalization: proof.canonicalization,
      digestAlgorithm: proof.digestAlgorithm,
      keyId: proof.keyId,
      evidenceSchemaVersion: proof.evidenceSchemaVersion,
      evidenceIds: proof.evidenceIds,
      events: eventsToVerify,
      expectedEvidenceDigest: proof.evidenceDigest,
      signature: signatureToVerify,
    },
    {
      keyResolver: createDemoKeyResolver(),
      context: "historical_audit",
      trustedAnchor: { source: "db_verified_at", recordedAt: proof.signedAt },
      allowHistoricalPreRevocationForNonCompromise: false,
    },
  );

  return {
    proofId: proof.id,
    verified: result.verified,
    cryptographicValidity: result.status,
    proofLifecycleStatus: proof.status,
    evidenceCount: proof.evidenceIds.length,
    keyId: proof.keyId,
    signatureAlgorithm: "Ed25519",
    evidenceDigest: proof.evidenceDigest,
    signedMessageDigest: proof.signedMessageDigest,
    proofArtifactDigest: proof.proofArtifactDigest,
    tamperedCheck,
    errorCode: result.errorCode,
    errorMessage: result.errorMessage,
    assessments: result.assessments,
    verifiedAt: new Date().toISOString(),
    _label: "DEMO DATA - independent Ed25519 verification",
  };
}
