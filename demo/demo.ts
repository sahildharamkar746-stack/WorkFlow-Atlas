import { getValidatedDemoConfig, validateDemoConfig } from "./demo-config";
import { getDemoKeyId, getDemoPublicKeySpkiPem, validateDemoKey, getDemoKeyPair } from "./demo-keys";
import { demoRepository, resetDemoState } from "./demo-repository";

export function initDemoEnvironment() {
  const validation = validateDemoConfig();
  if (!validation.valid) {
    return {
      configValid: false,
      errors: validation.errors,
      repository: null,
      keyId: null,
    };
  }
  const config = getValidatedDemoConfig();
  const key = getDemoKeyPair();
  const keyValid = validateDemoKey(key);
  return {
    configValid: validation.valid && keyValid,
    errors: keyValid ? [] : ["Generated demo Ed25519 key failed validation."],
    config,
    repository: demoRepository,
    keyId: getDemoKeyId(),
    publicKeySpkiPem: getDemoPublicKeySpkiPem(),
  };
}

export { demoRepository, resetDemoState, validateDemoConfig, getValidatedDemoConfig };
export * from "./demo-types";
export * from "./demo-data";
export { generateEvidenceSignature, buildSignedDemoProof, verifyDemoProof } from "./demo-candidates";
