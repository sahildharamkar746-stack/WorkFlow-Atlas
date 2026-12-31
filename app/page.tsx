import Link from "next/link";

export default function OverviewPage() {
  return (
    <div className="stack-md">
      <div className="banner banner-warn" role="alert">
        <strong>Security Containment Active:</strong> <code>/api/evidence</code> and{" "}
        <code>/api/evidence/[id]</code> intentionally return <strong>HTTP 503 SERVICE_UNAVAILABLE</strong>{" "}
        pending Member 1 production migration, signing-key, and containment-lift authorization.
      </div>

      <section className="card">
        <div style={{ display: "flex", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap", alignItems: "center" }}>
          <h1 style={{ margin: 0, fontSize: "1.5rem" }}>WorkFlow-Atlas</h1>
          <span className="badge badge-err">Production Release: Blocked (Migrations Pending)</span>
        </div>
        <p className="muted" style={{ marginTop: "0.5rem", marginBottom: "1rem" }}>
          Verifiable candidate evidence platform with PostgreSQL 17 row-level security,
          advisory-locked atomic RPCs, JCS-RFC8785 canonicalization, Ed25519 proof signing,
          and employer-scoped disclosures.
        </p>
        <div className="btn-row">
          <Link href="/candidate" className="btn btn-primary">
            Open Candidate Dashboard
          </Link>
          <Link href="/employer" className="btn">
            Open Employer Dashboard
          </Link>
        </div>
      </section>

      <section className="grid-3" aria-label="Readiness Indicators">
        <article className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
            <h3>Backend API Routes</h3>
            <span className="badge badge-warn">Partial (503 Contained)</span>
          </div>
          <p className="muted">
            Validation (<code>/api/v1/evidence/validate</code>), Proofs (<code>/api/proofs*</code>),
            Disclosures (<code>/api/disclosures*</code>), and Public Key lookup (<code>/api/crypto/keys/[keyId]</code>)
            are active when server env vars are configured. Evidence ingestion remains at HTTP 503.
          </p>
        </article>

        <article className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
            <h3>Automated Test Suite</h3>
            <span className="badge badge-ok">140 Passed (Local)</span>
          </div>
          <p className="muted">
            19 local unit/UI/API test files (140 tests passed, 146 total) via Vitest. 6 live staging security tests
            are skipped unless explicitly authorized. TypeScript and Next.js production build pass.
          </p>
        </article>

        <article className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
            <h3>Production Database</h3>
            <span className="badge badge-err">Migrations Pending</span>
          </div>
          <p className="muted">
            Production (<code>avpyrhawufdxgzbnqfhd</code>) remains on baseline{" "}
            <code>20261227181308</code>. Phase 6D encrypted backup and isolated restore are verified;
            Migrations 1–7 await Member 1 authorization.
          </p>
        </article>
      </section>

      <section className="grid-2" aria-label="Architecture and Security Controls">
        <article className="card">
          <h2>Architecture Overview</h2>
          <ul className="muted" style={{ paddingLeft: "1.2rem", margin: 0 }}>
            <li>Next.js 16 App Router (Node.js runtime) with Zod strict schema validation.</li>
            <li>Supabase Auth JWT verification using server-controlled <code>app_metadata.role</code>.</li>
            <li>PostgreSQL 17 <code>SECURITY DEFINER</code> atomic RPCs with candidate-scoped advisory locks.</li>
            <li>Ed25519 SPKI key registry with fail-closed <code>AuthoritativeKeyResolver</code>.</li>
          </ul>
        </article>

        <article className="card">
          <h2>F01–F07 Security Controls</h2>
          <ul className="muted" style={{ paddingLeft: "1.2rem", margin: 0 }}>
            <li><strong>F01:</strong> Restrictive + permissive RLS across all 8 tables; <code>deny_all</code> on keys &amp; aliases.</li>
            <li><strong>F02:</strong> <code>service_role</code> restricted to <code>SELECT</code>-only on all 5 RPC-written tables.</li>
            <li><strong>F04 / I1 / L1:</strong> Atomic idempotency &amp; conflict detection (<code>23505</code> / HTTP 409).</li>
            <li><strong>F05 / F06:</strong> Terminal <code>revoked</code> proof lifecycle &amp; append-only audit log.</li>
          </ul>
        </article>
      </section>
    </div>
  );
}
