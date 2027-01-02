"use client";

import Link from "next/link";
import { useState, useEffect, useCallback } from "react";
import { Icon } from "@/components/dashboard/icons";
import { useAuth } from "@/lib/auth/client-auth";
import { callApi } from "@/components/client-api";

type ReviewerQueueEntry = {
  id: string;
  candidateId: string;
  evidenceId: string;
  evidenceType: string;
  evidenceTitle: string;
  evidenceReference: string;
  timestamp: string;
  durationMinutes: number;
  source: string;
  validationStatus: "validated" | "needs_review" | "suspicious";
  validationTimestamp?: string;
  proofId?: string;
  proofStatus?: "active" | "superseded" | "revoked";
  signingKeyId?: string;
  verificationAvailable: boolean;
};

export function ReviewerQueuePage() {
  const { token, actor } = useAuth();
  const [entries, setEntries] = useState<ReviewerQueueEntry[] | null>(null);
  const [total, setTotal] = useState(0);
  const [limit] = useState(50);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    if (!token || actor?.role !== "reviewer") return;
    setLoading(true);
    setError(null);
    try {
      const res = await callApi(
        `/api/reviewer?limit=${limit}&offset=${offset}`,
        { method: "GET", token },
      );
      if (res.ok && res.body && typeof res.body === "object" && "data" in res.body) {
        const body = res.body as { data: ReviewerQueueEntry[]; pagination: { total: number } };
        setEntries(body.data);
        setTotal(body.pagination.total);
      } else {
        setError(
          res.body && typeof res.body === "object" && "error" in res.body
            ? (res.body as { error: { message?: string } }).error?.message || `HTTP ${res.status}`
            : `HTTP ${res.status}`,
        );
        setEntries([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load reviewer queue");
      setEntries([]);
    } finally {
      setLoading(false);
    }
  }, [token, actor?.role, limit, offset]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  return (
    <div className="page-stack reviewer-dashboard">
      {error && <div className="banner banner-err">{error}</div>}

      <div className="demo-banner">
        <span className="demo-banner-icon">
          <Icon name="shield" size={16} />
        </span>
        <span>
          <strong>Database-backed reviewer queue</strong> — records load from{" "}
          <code>GET /api/reviewer</code> using your reviewer role credentials.
        </span>
        <span className="banner-spacer" />
      </div>

      <section className="welcome-row">
        <div>
          <div className="eyebrow">REVIEWER / HUMAN REVIEW</div>
          <h1>Review queue</h1>
          <p className="page-intro">
            Database-backed review queue. Inspect evidence and verify cryptographic proofs.
          </p>
        </div>
        <span className="local-preview-badge">
          <span /> Reviewer workflow
        </span>
      </section>

      <section className="reviewer-intro-panel">
        <div className="reviewer-intro-icon">
          <Icon name="users" size={18} />
        </div>
        <div>
          <strong>Human judgment stays in the loop</strong>
          <p>
            Sentinel highlights records that may need more context. A flag is not definitive proof
            of fraud or misrepresentation.
          </p>
        </div>
      </section>

      <section className="reviewer-summary-grid" aria-label="Reviewer summary">
        <article className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Queue entries</span>
            <span className="metric-icon metric-icon-blue">
              <Icon name="file" size={18} />
            </span>
          </div>
          <div className="metric-value">{loading ? "—" : entries?.length ?? 0}</div>
          <div className="metric-foot">
            <span className="metric-foot-neutral">{total} total</span>
          </div>
        </article>
        <article className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Page range</span>
            <span className="metric-icon metric-icon-green">
              <Icon name="shield" size={18} />
            </span>
          </div>
          <div className="metric-value">
            {loading ? "—" : total === 0 ? "0" : `${offset + 1}–${Math.min(offset + limit, total)}`}
          </div>
          <div className="metric-foot">
            <span className="metric-foot-neutral">of {total}</span>
          </div>
        </article>
        <article className="metric-card">
          <div className="metric-top">
            <span className="metric-label">Authorization</span>
            <span className="metric-icon metric-icon-violet">
              <Icon name="lock" size={18} />
            </span>
          </div>
          <div className="metric-value metric-value-status">Reviewer role</div>
          <div className="metric-foot">
            <span className="metric-foot-neutral">Backend RBAC enforced</span>
          </div>
        </article>
      </section>

      <section className="review-queue-section">
        <div className="review-queue-heading">
          <div>
            <h2>Queue entries</h2>
            <p>Evidence records eligible for reviewer inspection.</p>
          </div>
          <span className="record-count">{total} TOTAL</span>
        </div>

        <article className="panel queue-panel">
          <div className="panel-header">
            <div>
              <h2>Evidence &amp; proof inspection</h2>
              <p>Select a record to inspect evidence metadata or verify an attached Ed25519 proof.</p>
            </div>
            <div className="pagination-controls">
              <button
                className="btn"
                onClick={() => setOffset(Math.max(0, offset - limit))}
                disabled={loading || offset === 0}
              >
                Previous
              </button>
              <button
                className="btn"
                onClick={() => setOffset(offset + limit)}
                disabled={loading || offset + limit >= total}
              >
                Next
              </button>
              <span className="muted">
                Showing {entries?.length ?? 0} of {total}
              </span>
            </div>
          </div>

          <div className="table-scroll" role="region" aria-label="Reviewer queue table" tabIndex={0}>
            <table className="evidence-table">
              <thead>
                <tr>
                  <th>EVIDENCE ID</th>
                  <th>TYPE</th>
                  <th>TITLE</th>
                  <th>VALIDATION</th>
                  <th>PROOF</th>
                  <th>CREATED</th>
                </tr>
              </thead>
              <tbody>
                {loading && (
                  <tr>
                    <td className="api-table-state" colSpan={6}>
                      <Icon name="clock" size={15} /> Loading queue entries…
                    </td>
                  </tr>
                )}
                {!loading && entries && entries.length === 0 && (
                  <tr>
                    <td className="api-table-state api-table-empty" colSpan={6}>
                      <Icon name="file" size={15} /> No queue entries found.
                    </td>
                  </tr>
                )}
                {!loading &&
                  entries &&
                  entries.map((entry) => (
                    <tr key={entry.id}>
                      <td>
                        <Link href={`/reviewer/evidence/${entry.evidenceId}`} className="text-link">
                          {entry.evidenceId}
                        </Link>
                        <span className="table-muted">{entry.candidateId.slice(0, 8)}…</span>
                      </td>
                      <td>
                        <span className="table-muted">{entry.evidenceType}</span>
                      </td>
                      <td>
                        <div className="table-title">{entry.evidenceTitle}</div>
                        <span className="table-muted">{entry.evidenceReference}</span>
                      </td>
                      <td>
                        <StatusBadgeInline status={entry.validationStatus} />
                      </td>
                      <td>
                        {entry.proofId ? (
                          <div style={{ display: "grid", gap: "4px", justifyItems: "start" }}>
                            <Link href={`/reviewer/proofs/${entry.proofId}`} className="text-link">
                              {entry.proofId.slice(0, 8)}…
                            </Link>
                            <span className={`badge ${entry.proofStatus === "active" ? "badge-ok" : "badge-err"}`}>
                              {entry.proofStatus}
                            </span>
                          </div>
                        ) : (
                          <span className="table-muted">No proof</span>
                        )}
                      </td>
                      <td>
                        <span>{new Date(entry.timestamp).toLocaleDateString()}</span>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </article>
      </section>

      <div className="page-footnote">
        <Icon name="lock" size={14} /> Queue data loaded from the backend API via GET /api/reviewer.
        Reviewer authentication required.
      </div>
    </div>
  );
}

function StatusBadgeInline({ status }: { status: "validated" | "needs_review" | "suspicious" }) {
  const config: Record<string, { label: string; className: string }> = {
    validated: { label: "Validated", className: "status-badge status-validated" },
    needs_review: { label: "Review needed", className: "status-badge status-needs_review" },
    suspicious: { label: "Flagged", className: "status-badge status-suspicious" },
  };
  const c = config[status];
  return (
    <span className={c.className}>
      <span className="status-dot" />
      {c.label}
    </span>
  );
}
