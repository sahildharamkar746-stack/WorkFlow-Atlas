# Evidence API Security Remediation Plan

**Status:** Proposal awaiting Member 3 database migration and cross-member coordination  
**Inspected files:**
- [app/api/evidence/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/route.ts)
- [app/api/evidence/[id]/route.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/app/api/evidence/%5Bid%5D/route.ts)
- [lib/evidence/handlers.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/handlers.ts)
- [lib/evidence/repository.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/repository.ts)
- [lib/validation/evidence.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/validation/evidence.ts)
- [lib/supabase/server.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/supabase/server.ts)
- [types/evidence-api.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/evidence-api.ts)

---

## 1. Current State & Why Remediation Is Blocked on Member 3

Currently, `GET /api/evidence`, `POST /api/evidence`, and `GET /api/evidence/[id]` accept unauthenticated HTTP calls and execute queries via `getSupabaseClient()` using `SUPABASE_SERVICE_ROLE_KEY`. Meanwhile, live `public.evidence_events` in Supabase has **no ownership columns** and **RLS disabled**, and `SUPABASE_ANON_KEY` is missing from `.env.local`.

Do **not** assume column names on `public.evidence_events` until Member 3's reviewed migration is approved and applied. Every code change below explicitly states its Member 3 / Member 2 / Member 4 dependencies.

---

## 2. Detailed Remediation Design

### 2.1 Bearer Authentication (`401` / `503`)
- **Mechanism:** Reuse `RequestAuthenticator` (`SupabaseBearerAuthenticator` in [lib/auth/authenticator.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/auth/authenticator.ts)), verifying `Authorization: Bearer <jwt>` against Supabase Auth (`/auth/v1/user`) with `SUPABASE_ANON_KEY`.
- **Fail-closed configuration:** Construct handlers per request (matching `/api/proofs` and Member 2's `/api/v1/evidence/validate`). If `SUPABASE_URL`, `SUPABASE_ANON_KEY`, or `SUPABASE_SERVICE_ROLE_KEY` is missing, fail closed with `503 SERVICE_UNAVAILABLE` (`AUTH_UNAVAILABLE` / `SERVICE_UNAVAILABLE`).
- **Role source of truth:** Derive `actor.role` (`candidate` | `employer` | `reviewer`) strictly from server-controlled `app_metadata.role` (never from `user_metadata` or request headers/body).
- **Dependencies:**
  - **Infra / Member 3:** Provision `SUPABASE_ANON_KEY` and assign verified `app_metadata.role` claims on Auth accounts.
  - **Member 4:** Attach Bearer access tokens in [components/api/evidence-client.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/components/api/evidence-client.ts) before enabling `NEXT_PUBLIC_EVIDENCE_API_READS=true`.

### 2.2 Candidate Ownership Enforcement
- **Write path (`POST /api/evidence`):**
  - Only `actor.role === "candidate"` may create candidate self-submitted evidence (delegation remains unsupported per `docs/database-schema-review.md`).
  - Derive ownership fields (`candidateId = actor.userId`, `actorId = actor.userId`) strictly from the authenticated token on the server—never trust a client-supplied `candidateId` unless explicitly validated `request.candidateId === actor.userId` (`403 FORBIDDEN` on mismatch, matching Member 2's rule).
- **Read path (`GET /api/evidence` and `GET /api/evidence/[id]`):**
  - For `actor.role === "candidate"`:
    - Pass `ownerCandidateId: actor.userId` into `EvidenceRepository.list` and `EvidenceRepository.get`.
    - Apply the **exact same ownership predicate** (`candidate_id = actor.userId`) to the page query, the `count: "exact"` total query, and the `PGRST103` out-of-range fallback count query in [lib/evidence/repository.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/lib/evidence/repository.ts).
    - Do **not** honor an arbitrary `?candidateId=` query filter for a candidate requesting another candidate's records (`403 FORBIDDEN` if `?candidateId=` differs from `actor.userId`).
- **Dependencies:**
  - **Member 3:** Confirm exact ownership column names and nullability on `public.evidence_events` (recommended: `candidate_id uuid references auth.users(id)`, `actor_id uuid references auth.users(id)`, `inserted_at timestamptz`) and composite index `(candidate_id, timestamp desc, id desc)`.
  - **Member 2:** Confirm whether `CreateEvidenceRequest` adds optional `candidateId` or keeps ownership purely token-derived, and reconcile `lib/validation/evidence.ts` module path & `durationMinutes`/`id` bounds.

### 2.3 Employer Disclosure Authorization
- **Rule:** Employers must **never** call an unscoped `GET /api/evidence` list or retrieve arbitrary `GET /api/evidence/[id]` rows.
- **Scoping:**
  - When `actor.role === "employer"`, require a valid UUID `disclosureId` query parameter (and confirm with Member 3/4 whether a dedicated employer endpoint `GET /api/disclosures/{disclosureId}/evidence` replaces `GET /api/evidence?disclosureId=...`).
  - Validate the disclosure grant via `DisclosureAuthorizationPort` (`candidateId` match, `granteeId === actor.userId`, `status === "active"`, `revokedAt === undefined`, `expiresAt` not elapsed).
  - For `GET /api/evidence`: query only `.in("id", disclosure.evidenceIds)` with `candidate_id = disclosure.candidateId`, preserving pagination and exact filtered `total`.
  - For `GET /api/evidence/[id]`: verify `id` is contained in `disclosure.evidenceIds` **before** returning the row; otherwise fail closed with `403 FORBIDDEN` (or agreed scope-safe `404`).
- **Dependencies:**
  - **Member 3:** Approve and migrate `public.evidence_disclosures` (or agreed disclosure table/columns) and RLS policies.
  - **Member 4:** Implement candidate disclosure creation UI and employer `disclosureId` route parameter passing.

### 2.4 Legacy Record Rejection (Fail Closed)
- Legacy rows created prior to Member 3's ownership migration have unknown ownership (`candidate_id IS NULL`).
- **Rule:**
  - Never match `candidate_id IS NULL` for any `candidate` or `employer` read (`eq("candidate_id", actor.userId)` in Postgres naturally excludes `NULL`; additionally assert `row.candidate_id === actor.userId` in `EvidenceRepository.get` / `list` mappers before returning!).
  - Do not allow proof generation (`POST /api/proofs`, already enforced!) or candidate disclosure creation over any row with `candidate_id IS NULL`.
  - Any future exception/reconciliation workflow for legacy rows requires explicit data-owner approval and must not be exposed on candidate/employer routes.
- **Dependencies:**
  - **Member 3 & Data Owner:** Confirm legacy backfill criteria and retention policy (`docs/database-schema-review.md` §2 & §6).

### 2.5 Safe Service-Role Usage vs. RLS
- **Why current usage is unsafe:** `SUPABASE_SERVICE_ROLE_KEY` bypasses all PostgreSQL RLS policies. Calling PostgREST with the service-role client when handlers omit authentication and tenant filters exposes the entire table.
- **Two-layer defense model:**
  1. **Database RLS (Defense Layer 1):** Member 3 revokes `anon` privileges on `public.evidence_events` and enables RLS with `SELECT`/`INSERT` policies for `authenticated` (`auth.uid()`) and active disclosures.
  2. **Handler & Client Boundary (Defense Layer 2):**
     - Prefer a **user-scoped Supabase client** (`SUPABASE_ANON_KEY` + forwarded `Authorization: Bearer <userJwt>`) for candidate/employer `SELECT` queries so PostgreSQL RLS enforces tenant isolation at the database engine itself even if an application query misses a filter.
     - Keep `SUPABASE_SERVICE_ROLE_KEY` strictly server-side (never `NEXT_PUBLIC_*`, never client-imported) and reserve it exclusively for privileged server operations where server integrity must prevent client tampering (e.g., recording `proof_audit_events`, persisting server-signed `evidence_proofs`, or validation records) **only after** server-side Bearer authentication and ownership checks have passed.
- **Dependencies:**
  - **Member 3 & Security Reviewer:** Approve RLS policies, `pg_default_acl` revocation, and service-role usage boundaries.

### 2.6 Consistent Authorization & Error Contract
- Align `EvidenceApiError` in [types/evidence-api.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/types/evidence-api.ts) with `/api/proofs*` (`types/proof.ts`) and Member 4's error parser ([components/api/evidence-contracts.ts](file:///c:/Users/shlok/OneDrive/Desktop/incursion%2027/WorkFlow-Atlas/components/api/evidence-contracts.ts)):
  - `400 INVALID_REQUEST` — invalid JSON, body schema, UUID, or pagination params.
  - `401 UNAUTHORIZED` — missing, malformed, invalid, or expired Bearer token.
  - `403 FORBIDDEN` — valid session lacking ownership, invalid role, missing/revoked/expired `disclosureId`, or unshared evidence ID. (Coordinate with Member 4 on `403` vs scope-safe `404` policy for cross-candidate `GET /api/evidence/[id]`.)
  - `404 NOT_FOUND` — unknown evidence UUID (or scope-safe denial if agreed).
  - `503 SERVICE_UNAVAILABLE` / `AUTH_UNAVAILABLE` — missing env config or auth/DB unavailability.
  - `500 INTERNAL_ERROR` — unexpected unhandled failure (sanitized message; never leak DB errors, SQL, or keys).
- **Dependencies:**
  - **Member 4:** Update frontend `parseEvidenceApiError` to recognize `UNAUTHORIZED`, `FORBIDDEN`, `AUTH_UNAVAILABLE`, and `SERVICE_UNAVAILABLE`, and suppress synthetic fallback rows on `401`/`403` in live mode.

---

## 3. Acceptance Criteria Before Implementation Can Proceed

1. Member 3 confirms exact ownership columns (`candidate_id`, `actor_id`, `inserted_at`) and applies RLS migration to `public.evidence_events` and `public.evidence_disclosures`.
2. Team agrees on `403` vs non-enumerating `404` for unauthorized `GET /api/evidence/[id]` and on whether employer reads stay on `/api/evidence?disclosureId=...` or move to `/api/disclosures/{id}/evidence`.
3. Member 1 + Member 2 + Member 4 align error codes (`UNAUTHORIZED`, `FORBIDDEN`, `SERVICE_UNAVAILABLE`) and validation bounds (`durationMinutes`, `event.id`).
4. Combined tests cover `401`, `403`, cross-candidate isolation, `candidate_id IS NULL` rejection, partial/expired/revoked disclosure rejection, pagination totals under scoping, and live Supabase RLS enforcement.
