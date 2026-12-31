"use client";

import { Icon } from "@/components/dashboard/icons";
import { ReviewQueue } from "@/components/reviewer/review-queue";
import { demoEvents } from "@/components/dashboard/demo-data";
import "../member4.css";

export default function ReviewerConceptPage() {
  return (
    <div className="stack-md">
      <div className="banner banner-warn" role="alert">
        <strong>UI Concept — Backend Not Implemented:</strong> No reviewer-specific backend API
        or <code>reviewer</code> RLS role exists in the approved Cycle 003/004 migration
        architecture. Cases below are Member 4&apos;s synthetic review-queue UI concept and do not
        read or write any database records.
      </div>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap" }}>
        <div>
          <span className="muted" style={{ fontSize: "0.75rem", letterSpacing: "0.06em" }}>
            REVIEWER / HUMAN REVIEW CONCEPT
          </span>
          <h1 style={{ margin: "0.15rem 0 0.25rem" }}>Review Queue</h1>
          <p className="muted" style={{ margin: 0 }}>
            Assess evidence in context; Sentinel signals are not conclusions (local React state only).
          </p>
        </div>
        <span className="badge badge-warn">UI Concept — Backend Not Implemented</span>
      </div>

      <section className="grid-3">
        <article className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3>Candidate Evidence Records</h3>
            <Icon name="file" size={18} />
          </div>
          <p style={{ fontSize: "1.4rem", fontWeight: 700, margin: "0.25rem 0" }}>{demoEvents.length}</p>
          <span className="muted">Synthetic sample records</span>
        </article>
        <article className="card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h3>Cases in Demo Queue</h3>
            <Icon name="clock" size={18} />
          </div>
          <p style={{ fontSize: "1.4rem", fontWeight: 700, margin: "0.25rem 0" }}>2</p>
          <span className="muted">Local decisions · not persisted</span>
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
          <Icon name="users" size={18} /> Cases Requiring Human Review (Demo Data)
        </h2>
        <ReviewQueue />
      </section>
    </div>
  );
}
