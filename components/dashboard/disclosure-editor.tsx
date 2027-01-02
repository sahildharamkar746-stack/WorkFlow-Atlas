"use client";

import { useState, useEffect, useCallback } from "react";
import { Icon } from "./icons";
import { StatusBadge } from "./status-badge";
import { useAuth } from "@/lib/auth/client-auth";
import { callApi, parseUuidList, UUID_REGEX } from "@/components/client-api";
import { ApiStatusBanner, type ApiResultState } from "@/components/ApiStatusBanner";

type DisclosureRecord = {
  id: string;
  candidateId: string;
  granteeId: string;
  evidenceIds: string[];
  includeCandidateName: boolean;
  includeOrganization: boolean;
  status: "active" | "revoked";
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
};

export function DisclosureEditor() {
  const { token, actor } = useAuth();
  const [disclosures, setDisclosures] = useState<DisclosureRecord[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Create form state
  const [granteeId, setGranteeId] = useState("");
  const [evidenceIds, setEvidenceIds] = useState("");
  const [includeCandidateName, setIncludeCandidateName] = useState(false);
  const [includeOrganization, setIncludeOrganization] = useState(false);
  const [expiresAt, setExpiresAt] = useState("");

  // Lookup/revoke form state
  const [lookupId, setLookupId] = useState("");
  const [clientError, setClientError] = useState<string | null>(null);
  const [result, setResult] = useState<ApiResultState | null>(null);

  const fetchDisclosures = useCallback(async () => {
    if (!token || !actor || actor.role !== "candidate") return;
    setLoading(true);
    setError(null);
    try {
      const res = await callApi("/api/disclosures", { method: "GET", token });
      if (res.ok && res.body && typeof res.body === "object" && "data" in res.body) {
        setDisclosures((res.body as { data: DisclosureRecord[] }).data);
      } else {
        setDisclosures([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load disclosures");
      setDisclosures([]);
    } finally {
      setLoading(false);
    }
  }, [token, actor]);

  useEffect(() => {
    void fetchDisclosures();
  }, [fetchDisclosures]);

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
    if (res.ok) {
      setGranteeId("");
      setEvidenceIds("");
      setExpiresAt("");
      await fetchDisclosures();
    }
    setBusy(null);
  }

  async function handleRevokeById(id: string) {
    setClientError(null);
    if (!UUID_REGEX.test(id.trim())) {
      setClientError("Enter a valid Disclosure UUID to revoke.");
      return;
    }
    setBusy("revoke");
    const res = await callApi(`/api/disclosures/${id.trim()}`, { method: "DELETE", token });
    setResult(res);
    if (res.ok) {
      setLookupId("");
      await fetchDisclosures();
    }
    setBusy(null);
  }

  return (
    <div className="disclosure-layout">
      <section className="disclosure-controls">
        {error ? <div className="banner banner-err">{error}</div> : null}

        <article className="panel disclosure-card">
          <div className="disclosure-card-heading">
            <div className="disclosure-icon disclosure-icon-blue">
              <Icon name="users" size={18} />
            </div>
            <div>
              <h2>Profile details</h2>
              <p>Choose which identifying details appear in the disclosure.</p>
            </div>
          </div>
          <DisclosureToggle
            label="Your name"
            description="Include your name on the shared disclosure."
            checked={includeCandidateName}
            onChange={setIncludeCandidateName}
          />
          <DisclosureToggle
            label="College or organization"
            description="Include your current organization."
            checked={includeOrganization}
            onChange={setIncludeOrganization}
          />
        </article>

        <article className="panel disclosure-card">
          <div className="disclosure-card-heading">
            <div className="disclosure-icon disclosure-icon-violet">
              <Icon name="briefcase" size={18} />
            </div>
            <div>
              <h2>Evidence records</h2>
              <p>Select the employer grantee and evidence UUIDs to include in this disclosure.</p>
            </div>
          </div>
          <form onSubmit={handleCreate} className="form-grid">
            <div className="field">
              <label htmlFor="de-grantee">Employer Grantee UUID</label>
              <input
                id="de-grantee"
                placeholder="employer-user-uuid"
                value={granteeId}
                onChange={(e) => setGranteeId(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="de-eids">Evidence UUIDs (comma or space separated)</label>
              <input
                id="de-eids"
                placeholder="uuid-1, uuid-2"
                value={evidenceIds}
                onChange={(e) => setEvidenceIds(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="de-exp">Optional Expires At (ISO-8601 with offset)</label>
              <input
                id="de-exp"
                placeholder="2027-01-15T00:00:00Z"
                value={expiresAt}
                onChange={(e) => setExpiresAt(e.target.value)}
              />
            </div>
            {clientError ? <div className="banner banner-err">{clientError}</div> : null}
            <div className="btn-row">
              <button type="submit" className="btn btn-primary" disabled={busy === "create" || !token}>
                <Icon name="share" size={15} />
                {busy === "create" ? "Creating…" : "Create Disclosure"}
              </button>
            </div>
          </form>
        </article>

        {result ? <ApiStatusBanner title="Disclosure Response" result={result} /> : null}
      </section>

      <aside className="disclosure-preview-column">
        <div className="preview-heading">
          <div>
            <span className="micro-label">ACTIVE DISCLOSURES</span>
            <h2>Shared disclosures</h2>
          </div>
          <span className="preview-live-dot">
            <i /> Backend-managed
          </span>
        </div>

        <div className="preview-card">
          {loading ? (
            <div className="preview-empty">
              <Icon name="clock" size={16} /> Loading disclosures…
            </div>
          ) : disclosures && disclosures.length > 0 ? (
            disclosures.map((d) => (
              <div key={d.id} className="preview-disclosure-card">
                <div className="preview-card-top">
                  <span className="preview-logo">
                    <Icon name="shield" size={17} />
                  </span>
                  <span className="preview-label">DISCLOSURE</span>
                  <StatusBadge status={d.status} />
                </div>
                <div className="preview-person">
                  <div>
                    <strong>{d.id.slice(0, 8)}…</strong>
                    <span>Grantee: {d.granteeId.slice(0, 8)}…</span>
                  </div>
                  {d.status === "active" && (
                    <button
                      type="button"
                      className="btn btn-danger"
                      style={{ minHeight: "1.9rem", padding: "0.2rem 0.55rem", fontSize: "0.75rem" }}
                      onClick={() => void handleRevokeById(d.id)}
                      disabled={busy === "revoke"}
                    >
                      Revoke
                    </button>
                  )}
                </div>
                <div className="preview-divider" />
                <div className="preview-section-title">
                  EVIDENCE RECORDS <span>{d.evidenceIds.length}</span>
                </div>
                <div className="preview-evidence-list">
                  {d.evidenceIds.map((eid) => (
                    <div key={eid}>
                      <span className="preview-record-mark">
                        <Icon name="file" size={13} />
                      </span>
                      <span>{eid}</span>
                    </div>
                  ))}
                </div>
                <div className="preview-footer">
                  <Icon name={d.status === "active" ? "lock" : "unlock"} size={13} />
                  <span>
                    {d.status === "active" ? "Active · Enforced by backend" : "Revoked"}
                  </span>
                </div>
              </div>
            ))
          ) : (
            <div className="preview-empty">
              <Icon name="share" size={16} /> No active disclosures
            </div>
          )}
        </div>

        <div className="privacy-note">
          <span className="privacy-note-icon">
            <Icon name="alert" size={16} />
          </span>
          <p>
            <strong>Disclosures are enforced by the backend.</strong> Revoking a disclosure
            immediately stops employer access to the shared evidence.
          </p>
        </div>
      </aside>
    </div>
  );
}

function DisclosureToggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <div className="toggle-row">
      <div>
        <strong>{label}</strong>
        <p>{description}</p>
      </div>
      <label className="switch">
        <input
          aria-label={`Disclose ${label.toLowerCase()}`}
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
          type="checkbox"
        />
        <span className="switch-track" />
      </label>
    </div>
  );
}
