# Evaluation: `server-only` Package Compatibility

**Evaluated against:** `next@16.5.3`, `vitest@5.1.2`, `typescript@5.9.3`, and `node` native test runner (`--experimental-strip-types --test` used on Member 2 / Member 4 branches).

## Findings

1. **Current state:** `server-only` is **not** installed in `package.json` or `node_modules`.
2. **How `server-only` operates:**
   - The `server-only` npm package defines package `exports` mapping the `react-server` export condition to an empty no-op module and the `default` condition to a module that **unconditionally throws at import time**.
3. **Compatibility check across repository entrypoints:**
   - **`next build` (App Router Route Handlers & Server Components):** Next.js resolves `react-server` on server boundaries and blocks compilation if a `"use client"` module imports a `server-only` module.
   - **Vitest (`vitest.config.ts` with `test.environment: "node"`):** Vitest runs in standard Node without the `react-server` resolve condition configured. Any server module (`lib/crypto/signing-boundary.ts`, `lib/proof/runtime.ts`, `lib/supabase/server.ts`, or `app/api/**`) that imports `"server-only"` will **throw during module import and break all Vitest suites** unless `vitest.config.ts` adds `resolve.conditions` or aliases `server-only` for tests.
   - **Member 2 & Member 4 `node --experimental-strip-types --test`:** Standard Node execution also hits the throwing `default` export unless `--conditions=react-server` is passed on every test invocation.
4. **Current control in place:**
   - [lib/crypto/server-guard.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/crypto/server-guard.ts) (`assertServerOnlyExecution`) provides a non-breaking runtime guard against browser globals (`window`/`document`).
   - All proof/key routes declare `export const runtime = "nodejs";`.
   - Production `.next/static` chunk inspection confirmed **zero** server secrets (`SUPABASE_SERVICE_ROLE_KEY`, `WORKFLOW_ATLAS_SIGNING_*`) or signing primitives (`createIsolatedEd25519SigningBoundary`, `createPrivateKey`, `PRIVATE KEY`) exist in client bundles.

## Decision

- **Do not install or add `import "server-only"` right now**, because introducing it without coordinated `vitest.config.ts` and Member 2/4 `node --test` runner updates would break existing tests.
- **Recommended adoption path during branch reconciliation:** Once all members standardize on Vitest (or configure `resolve.conditions` / `--conditions=react-server`), install `server-only` and add `import "server-only";` to:
  - `lib/crypto/signing-boundary.ts`
  - `lib/crypto/server-guard.ts`
  - `lib/proof/runtime.ts`
  - `lib/supabase/server.ts`
  - `lib/supabase/crypto-adapters.ts`
