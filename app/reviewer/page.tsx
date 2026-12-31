"use client";

import { useState } from "react";
import { Icon } from "@/components/dashboard/icons";

type ReviewDecision = "pending" | "context_noted" | "escalated";

interface ConceptCase {
  id: string;
  title: string;
  signal: string;
  reference: string;
  decision: ReviewDecision;
}

const INITIAL_CONCEPT_CASES: ConceptCase[] = [
  {
    id: "concept-case-1",
    title: "UI Concept Sample — High-frequency submission burst",
    signal: "Concept placeholder only (no live DB query)",
    reference: "concept://review-sample/1",
    decision: "pending",
  },
  {
    id: "concept-case-2",
    title: "UI Concept Sample — Duration outlier review",
    signal: "Concept placeholder only (no live DB query)",
    reference: "concept://review-sample/2",
    decision: "pending",
  },
];

export default function ReviewerConceptPage() {
  const [cases, setCases] = useState<ConceptCase[]>(INITIAL_CONCEPT_CASES);

  function setDecision(id: string, decision: ReviewDecision) {
    setCases((prev) => prev.map((c) => (c.id === id ? { ...c, decision } : c)));
  }

  return (
    <div className="stack-md">
      <div className="banner banner-warn" role="alert">
        <strong>UI Concept — Backend Not Implemented:</strong> No reviewer-specific backend API
        or <code>reviewer</code> RLS role exists in the approved Cycle 003/004 migration
        architecture. Items below are local UI-concept placeholders only and do not read or write
        any database records.
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <div>
          <span className="muted" style={{ fontSize: "0.75rem", letterSpacing: "0.06em" }}>
            REVIEWER / HUMAN REVIEW CONCEPT
          </span>
          <h1 style={{ margin: "0.15rem 0 0.25rem" }}>Review Queue</h1>
          <p className="muted" style={{ margin: 0 }}>
            Conceptual human-in-the-loop review interface (local React state only).
          </p>
        </div>
        <span className="badge badge-warn">UI Concept — Backend Not Implemented</span>
      </div>

      <section className="grid-3">
        <article className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3>Concept Cases</h3>
            <Icon name="file" size={18} />
          </div>
          <p style={{ fontSize: "1.4rem", fontWeight: 700, margin: "0.25rem 0" }}>{cases.length}</p>
          <span className="muted">Local UI placeholders only</span>
        </article>
        <article className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3>Pending Review</h3>
            <Icon name="clock" size={18} />
          </div>
          <p style={{ fontSize: "1.4rem", fontWeight: 700, margin: "0.25rem 0" }}>
            {cases.filter((c) => c.decision === "pending").length}
          </p>
          <span className="muted">Resets on page reload</span>
        </article>
        <article className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3>Backend Status</h3>
            <Icon name="lock" size={18} />
          </div>
          <p style={{ fontSize: "1.1rem", fontWeight: 700, margin: "0.25rem 0" }}>Not Implemented</p>
          <span className="muted">No reviewer RLS role or API</span>
        </article>
      </section>

      <section className="card stack-sm">
        <h2 style={{ display: "flex", alignItems: "center", gap: "0.45rem", margin: 0 }}>
          <Icon name="users" size={18} /> Concept Review Queue (Local State Only)
        </h2>
        {cases.map((item) => (
          <div key={item.id} className="list-item">
            <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem", flexWrap: "wrap" }}>
              <strong>{item.title}</strong>
              <span className={item.decision === "pending" ? "badge badge-warn" : "badge badge-ok"}>
                {item.decision}
              </span>
            </div>
            <span className="muted">
              {item.signal} · <code>{item.reference}</code>
            </span>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => setDecision(item.id, "context_noted")}>
                Mark Context Noted
              </button>
              <button type="button" className="btn btn-danger" onClick={() => setDecision(item.id, "escalated")}>
                Mark Escalated
              </button>
              <button type="button" className="btn" onClick={() => setDecision(item.id, "pending")}>
                Reset
              </button>
            </div>
          </div>
        ))}
      </section>
    </div>
  );
}
