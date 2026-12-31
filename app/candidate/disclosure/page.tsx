"use client";

import Link from "next/link";
import { useState } from "react";
import { ApiStatusBanner, type ApiResultState } from "@/components/ApiStatusBanner";
import { TokenSessionPanel } from "@/components/TokenSessionPanel";
import { callApi, parseUuidList, UUID_REGEX } from "@/components/client-api";
import { DisclosureEditor } from "@/components/dashboard/disclosure-editor";
import { Icon } from "@/components/dashboard/icons";
import "../../member4.css";

export default function CandidateDisclosurePage() {
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [granteeId, setGranteeId] = useState("");
  const [evidenceIds, setEvidenceIds] = useState("");
  const [includeCandidateName, setIncludeCandidateName] = useState(false);
  const [includeOrganization, setIncludeOrganization] = useState(false);
  const [expiresAt, setExpiresAt] = useState("");
  const [lookupId, setLookupId] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const [result, setResult] = useState<ApiResultState | null>(null);

  async function handleList() {
    setClientError(null);
    setBusy("list");
    const res = await callApi("/api/disclosures", { method: "GET", token });
    setResult(res);
    setBusy(null);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setClientError(null);
    if (!UUID_REGEX.test(granteeId.trim())) {
      setClientError("Employer Grantee User ID must be a valid UUID.");
      return;
    }
    const parsed = parseUuidList(evidenceIds);
    if (!parsed.ok) {
      setClientError(parsed.error);
      return;
    }
    const body: Record<string, unknown> = {
      granteeId: granteeId.trim(),
      evidenceIds: parsed.ids,
      includeCandidateName,
      includeOrganization,
    };
    if (expiresAt.trim()) {
      body.expiresAt = expiresAt.trim();
    }
    setBusy("create");
    const res = await callApi("/api/disclosures", { method: "POST", token, body });
    setResult(res);
    setBusy(null);
  }

  async function handleGet() {
    setClientError(null);
    if (!UUID_REGEX.test(lookupId.trim())) {
      setClientError("Enter a valid Disclosure UUID to fetch.");
      return;
    }
    setBusy("get");
    const res = await callApi(`/api/disclosures/${lookupId.trim()}`, { method: "GET", token });
    setResult(res);
    setBusy(null);
  }

  async function handleRevoke() {
    setClientError(null);
    if (!UUID_REGEX.test(lookupId.trim())) {
      setClientError("Enter a valid Disclosure UUID to revoke.");
      return;
    }
    setBusy("revoke");
    const res = await callApi(`/api/disclosures/${lookupId.trim()}`, { method: "DELETE", token });
    setResult(res);
    setBusy(null);
  }

  return (
    <div className="stack-md">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <div>
          <span className="muted" style={{ fontSize: "0.75rem", letterSpacing: "0.06em" }}>
            CANDIDATE / DISCLOSURE CONTROLS
          </span>
          <h1 style={{ margin: "0.15rem 0 0.25rem" }}>Candidate Disclosures</h1>
          <p className="muted" style={{ margin: 0 }}>
            Create, inspect, and revoke employer-scoped disclosures via <code>/api/disclosures</code>.
          </p>
        </div>
        <Link href="/candidate/passport" className="btn" style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
          <Icon name="file" size={16} /> View Passport
        </Link>
      </div>

      <TokenSessionPanel roleLabel="Candidate" token={token} onChange={setToken} />

      <section className="grid-2">
        <article className="card stack-sm">
          <h2 style={{ display: "flex", alignItems: "center", gap: "0.45rem", margin: 0 }}>
            <Icon name="share" size={18} /> Create Disclosure (<code>POST /api/disclosures</code>)
          </h2>
          <form onSubmit={handleCreate} className="form-grid">
            <div className="field">
              <label htmlFor="cd-grantee">Employer Grantee UUID</label>
              <input
                id="cd-grantee"
                placeholder="employer-user-uuid"
                value={granteeId}
                onChange={(e) => setGranteeId(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="cd-eids">Evidence UUIDs (comma or space separated)</label>
              <input
                id="cd-eids"
                placeholder="uuid-1, uuid-2"
                value={evidenceIds}
                onChange={(e) => setEvidenceIds(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="cd-exp">Optional Expires At (ISO-8601 with offset)</label>
              <input
                id="cd-exp"
                placeholder="2027-01-15T00:00:00Z"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>
            <div className="btn-row">
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.85rem" }}>
                <input
                  type="checkbox"
                  checked={includeCandidateName}
                  onChange={(e) => setIncludeCandidateName(e.target.checked)}
                />
                Include Candidate Name
              </label>
              <label style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem", fontSize: "0.85rem" }}>
                <input
                  type="checkbox"
                  checked={includeOrganization}
                  onChange={(e) => setIncludeOrganization(e.target.checked)}
                />
                Include Organization
              </label>
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy === "create"}>
              {busy === "create" ? "Creating..." : "Create Disclosure"}
            </button>
          </form>
        </article>

        <article className="card stack-sm">
          <h2 style={{ display: "flex", alignItems: "center", gap: "0.45rem", margin: 0 }}>
            <Icon name="lock" size={18} /> Inspect &amp; Revoke (<code>/api/disclosures/[id]</code>)
          </h2>
          <div className="btn-row">
            <button type="button" className="btn" onClick={handleList} disabled={busy === "list"}>
              {busy === "list" ? "Listing..." : "List All Disclosures"}
            </button>
          </div>
          <div className="field">
            <label htmlFor="cd-lookup">Disclosure UUID</label>
            <input
              id="cd-lookup"
              placeholder="disclosure-uuid"
              value={lookupId}
              onChange={(e) => setLookupId(e.target.value)}
            />
          </div>
          <div className="btn-row">
            <button type="button" className="btn" onClick={handleGet} disabled={busy === "get"}>
              {busy === "get" ? "Fetching..." : "Fetch Disclosure"}
            </button>
            <button type="button" className="btn btn-danger" onClick={handleRevoke} disabled={busy === "revoke"}>
              {busy === "revoke" ? "Revoking..." : "Revoke Disclosure"}
            </button>
          </div>
        </article>
      </section>

      {clientError ? <div className="banner banner-err">{clientError}</div> : null}
      <ApiStatusBanner title="Disclosure API Response" result={result} />

      <section className="card stack-sm">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
          <h2 style={{ margin: 0 }}>Member 4 Interactive Disclosure Preview (Synthetic Sample)</h2>
          <span className="badge badge-warn">Demo Preview Only — Not Live DB</span>
        </div>
        <DisclosureEditor />
      </section>
    </div>
  );
}
