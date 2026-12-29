/**
 * Guards server-only cryptographic boundaries against accidental browser execution.
 */
export function assertServerOnlyExecution(componentName: string): void {
  const maybeGlobal = globalThis as typeof globalThis & {
    window?: unknown;
    document?: unknown;
  };
  if (typeof maybeGlobal.window !== "undefined" || typeof maybeGlobal.document !== "undefined") {
    throw new Error(`${componentName} must only execute in a trusted server runtime`);
  }
}
