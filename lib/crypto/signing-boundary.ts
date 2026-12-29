import {
  createPrivateKey,
  createPublicKey,
  sign as cryptoSign,
  timingSafeEqual,
  verify as cryptoVerify,
  type KeyObject,
} from "node:crypto";
import type { KeyResolver } from "@/lib/crypto/key-resolver";
import {
  decodeEd25519PublicKey,
  evaluateKeyForSigning,
} from "@/lib/crypto/key-registry";
import { assertServerOnlyExecution } from "@/lib/crypto/server-guard";

const UNPAD_BASE64URL_ED25519_PATTERN = /^[A-Za-z0-9_-]{86}$/;
const KEY_ID_PATTERN = /^[^\s\u0000-\u001f\u007f]{1,256}$/;

export type SigningBoundaryErrorCode =
  | "SIGNING_NOT_CONFIGURED"
  | "KEY_NOT_FOUND"
  | "KEY_REVOKED"
  | "KEY_ROTATED"
  | "KEY_EXPIRED"
  | "KEY_NOT_YET_VALID"
  | "KEY_ALGORITHM_MISMATCH"
  | "KEY_MISMATCH"
  | "INVALID_PRIVATE_KEY"
  | "SIGNING_FAILED";

export class SigningBoundaryError extends Error {
  readonly code: SigningBoundaryErrorCode;

  constructor(code: SigningBoundaryErrorCode, message: string) {
    super(message);
    this.name = "SigningBoundaryError";
    this.code = code;
  }
}

export interface ActiveSigningKeyMetadata {
  keyId: string;
  algorithm: "Ed25519";
}

export interface SigningBoundaryResult {
  keyId: string;
  algorithm: "Ed25519";
  signature: string;
}

/**
 * Trust-boundary port for PureEdDSA signing. Private key material must never leave
 * implementations of this interface.
 */
export interface SigningKeyBoundary {
  getActiveKeyMetadata(): Promise<ActiveSigningKeyMetadata>;
  signMessage(params: {
    keyId: string;
    signedMessageBytes: Uint8Array;
  }): Promise<SigningBoundaryResult>;
}

export interface IsolatedEd25519BoundaryOptions {
  keyId: string;
  privateKey: { format: "pkcs8-pem"; key: string } | { format: "pkcs8-der"; key: Uint8Array };
  keyResolver: KeyResolver;
  clock?: () => Date;
}

function parseEd25519PrivateKey(
  input: IsolatedEd25519BoundaryOptions["privateKey"],
): { privateKeyObject: KeyObject; derivedSpkiDer: Buffer } {
  let privateKeyObject: KeyObject;
  try {
    privateKeyObject = input.format === "pkcs8-pem"
      ? createPrivateKey({ key: input.key, format: "pem", type: "pkcs8" })
      : createPrivateKey({ key: Buffer.from(input.key), format: "der", type: "pkcs8" });
  } catch {
    throw new SigningBoundaryError("INVALID_PRIVATE_KEY", "Configured signing key is not a valid PKCS#8 private key");
  }

  if (privateKeyObject.type !== "private" || privateKeyObject.asymmetricKeyType !== "ed25519") {
    throw new SigningBoundaryError("KEY_ALGORITHM_MISMATCH", "Configured signing key must be an Ed25519 private key");
  }

  const derivedPublicKey = createPublicKey(privateKeyObject);
  const derivedSpkiDer = derivedPublicKey.export({ format: "der", type: "spki" }) as Buffer;
  return { privateKeyObject, derivedSpkiDer };
}

/**
 * Encapsulates an Ed25519 private key strictly inside a server-side closure.
 * Enforces key-registry public-key match, active lifecycle eligibility, and post-sign self-check.
 */
export function createIsolatedEd25519SigningBoundary(
  options: IsolatedEd25519BoundaryOptions,
): SigningKeyBoundary {
  assertServerOnlyExecution("createIsolatedEd25519SigningBoundary");

  if (!KEY_ID_PATTERN.test(options.keyId)) {
    throw new SigningBoundaryError("INVALID_PRIVATE_KEY", "Configured signing keyId is invalid");
  }

  const configuredKeyId = options.keyId;
  const clock = options.clock ?? (() => new Date());
  const { privateKeyObject, derivedSpkiDer } = parseEd25519PrivateKey(options.privateKey);

  return {
    async getActiveKeyMetadata(): Promise<ActiveSigningKeyMetadata> {
      assertServerOnlyExecution("SigningKeyBoundary.getActiveKeyMetadata");
      const now = clock();
      const record = await options.keyResolver.resolveKey(configuredKeyId);
      if (!record) {
        throw new SigningBoundaryError("KEY_NOT_FOUND", "Active signing key is not present in the key registry");
      }
      if (record.keyId !== configuredKeyId) {
        throw new SigningBoundaryError("KEY_MISMATCH", "Resolved key record does not match active signing keyId");
      }
      const eligibility = evaluateKeyForSigning(record, now);
      if (!eligibility.eligible) {
        const mappedCode: SigningBoundaryErrorCode =
          eligibility.code === "INVALID_KEY_RECORD" ? "KEY_MISMATCH" : eligibility.code;
        throw new SigningBoundaryError(mappedCode, eligibility.message);
      }

      const registeredSpkiDer = eligibility.publicKeyObject.export({ format: "der", type: "spki" }) as Buffer;
      if (
        derivedSpkiDer.length !== registeredSpkiDer.length ||
        !timingSafeEqual(derivedSpkiDer, registeredSpkiDer)
      ) {
        throw new SigningBoundaryError("KEY_MISMATCH", "Signing private key does not correspond to registered public key");
      }

      return { keyId: configuredKeyId, algorithm: "Ed25519" };
    },

    async signMessage(params): Promise<SigningBoundaryResult> {
      assertServerOnlyExecution("SigningKeyBoundary.signMessage");

      if (params.keyId !== configuredKeyId) {
        throw new SigningBoundaryError("KEY_MISMATCH", "Requested signing keyId does not match boundary key");
      }
      if (!(params.signedMessageBytes instanceof Uint8Array) || params.signedMessageBytes.byteLength === 0) {
        throw new SigningBoundaryError("SIGNING_FAILED", "Signed message bytes must be non-empty");
      }

      const now = clock();
      const record = await options.keyResolver.resolveKey(configuredKeyId);
      if (!record) {
        throw new SigningBoundaryError("KEY_NOT_FOUND", "Signing key could not be resolved in public key registry");
      }
      if (record.keyId !== configuredKeyId) {
        throw new SigningBoundaryError("KEY_MISMATCH", "Resolved key record keyId mismatch");
      }

      const eligibility = evaluateKeyForSigning(record, now);
      if (!eligibility.eligible) {
        const mappedCode: SigningBoundaryErrorCode =
          eligibility.code === "INVALID_KEY_RECORD" ? "KEY_MISMATCH" : eligibility.code;
        throw new SigningBoundaryError(mappedCode, eligibility.message);
      }

      const publicKeyObj = decodeEd25519PublicKey(record.publicKey);
      const registeredSpkiDer = publicKeyObj.export({ format: "der", type: "spki" }) as Buffer;
      if (
        derivedSpkiDer.length !== registeredSpkiDer.length ||
        !timingSafeEqual(derivedSpkiDer, registeredSpkiDer)
      ) {
        throw new SigningBoundaryError("KEY_MISMATCH", "Signing private key does not match registered public key");
      }

      let signatureBytes: Buffer;
      try {
        signatureBytes = cryptoSign(null, params.signedMessageBytes, privateKeyObject);
      } catch {
        throw new SigningBoundaryError("SIGNING_FAILED", "Ed25519 signature generation failed");
      }

      if (signatureBytes.length !== 64 || !cryptoVerify(null, params.signedMessageBytes, publicKeyObj, signatureBytes)) {
        throw new SigningBoundaryError("SIGNING_FAILED", "Generated signature failed post-sign verification");
      }

      const signature = signatureBytes.toString("base64url");
      if (!UNPAD_BASE64URL_ED25519_PATTERN.test(signature)) {
        throw new SigningBoundaryError("SIGNING_FAILED", "Generated signature encoding was non-canonical");
      }

      return {
        keyId: configuredKeyId,
        algorithm: "Ed25519",
        signature,
      };
    },
  };
}

export function createUnconfiguredSigningBoundary(
  reason = "Signing key boundary is not configured in server environment",
): SigningKeyBoundary {
  assertServerOnlyExecution("createUnconfiguredSigningBoundary");
  return {
    async getActiveKeyMetadata() {
      throw new SigningBoundaryError("SIGNING_NOT_CONFIGURED", reason);
    },
    async signMessage() {
      throw new SigningBoundaryError("SIGNING_NOT_CONFIGURED", reason);
    },
  };
}

export function createEnvSigningBoundary(options: {
  keyResolver: KeyResolver;
  env?: Record<string, string | undefined>;
  clock?: () => Date;
}): SigningKeyBoundary {
  assertServerOnlyExecution("createEnvSigningBoundary");
  const env = options.env ?? process.env;
  const keyId = env.WORKFLOW_ATLAS_SIGNING_KEY_ID?.trim();
  const rawPem = env.WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM?.trim();

  if (!keyId || !rawPem) {
    return createUnconfiguredSigningBoundary(
      "WORKFLOW_ATLAS_SIGNING_KEY_ID and WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM are required for proof signing",
    );
  }

  const normalizedPem = rawPem.includes("\\n") ? rawPem.replace(/\\n/g, "\n") : rawPem;
  try {
    return createIsolatedEd25519SigningBoundary({
      keyId,
      privateKey: { format: "pkcs8-pem", key: normalizedPem },
      keyResolver: options.keyResolver,
      clock: options.clock,
    });
  } catch (err) {
    const boundaryErr = err instanceof SigningBoundaryError
      ? err
      : new SigningBoundaryError("INVALID_PRIVATE_KEY", "Configured signing key could not be initialized");
    return {
      async getActiveKeyMetadata() {
        throw boundaryErr;
      },
      async signMessage() {
        throw boundaryErr;
      },
    };
  }
}
