"use client";

import { useState } from "react";
import { formatDate, formatDuration } from "@/components/dashboard/demo-data";
import { Icon } from "@/components/dashboard/icons";
import { demoReviewCases, type LocalReviewDecision } from "./demo-data";

const decisionLabels: Record<LocalReviewDecision, string> = {
  pending: "Pending review",
  approved: "Approved after review · demo",
  rejected: "Rejected after review · demo",
};

export function ReviewQueue() {
  const [decisions, setDecisions] = useState<Record<string, LocalReviewDecision>>(() => Object.fromEntries(demoReviewCases.map((item) => [item.id, "pending"])));
  const pendingCount = Object.values(decisions).filter((decision) => decision === "pending").length;

  function updateDecision(caseId: string, decision: LocalReviewDecision) {
    setDecisions((current) => ({ ...current, [caseId]: decision }));
  }

  return (
    <div className="reviewer-queue">
      <div className="reviewer-queue-summary"><span className="reviewer-queue-icon"><Icon name="users" size={18} /></span><div><strong>{pendingCount} pending review{pendingCount === 1 ? "" : "s"}</strong><span>of {demoReviewCases.length} synthetic demo cases</span></div><span className="local-only-pill"><i /> Local demo decisions</span></div>
      {demoReviewCases.length === 0 ? <div className="panel reviewer-empty"><span className="reviewer-empty-icon"><Icon name="check" size={20} /></span><h2>No cases need review</h2><p>New cases will appear here when the backend review queue is connected.</p></div> : demoReviewCases.map((reviewCase) => {
        const decision = decisions[reviewCase.id];
        return (
          <article className="panel review-case-card" key={reviewCase.id}>
            <div className="review-case-header"><div><span className="micro-label">{reviewCase.id} · SYNTHETIC CASE</span><h2>{reviewCase.event.title}</h2></div><span className={`review-decision-badge review-decision-${decision}`}><i />{decisionLabels[decision]}</span></div>
            <div className="review-candidate-row"><div className="avatar reviewer-avatar">MC</div><div><strong>{reviewCase.candidateName}</strong><span>Product engineering candidate · synthetic profile</span></div><span className="review-case-date">{formatDate(reviewCase.event.timestamp)}</span></div>
            <div className="review-case-body">
              <div className="review-evidence-summary"><span className="micro-label">CANDIDATE EVIDENCE SUMMARY</span><p>{reviewCase.event.description}</p><div className="review-evidence-meta"><span>{formatDuration(reviewCase.event.durationMinutes)}</span><span>Evidence ref: <code>{reviewCase.event.evidenceReference}</code></span><span>Source: Synthetic</span></div></div>
              <div className="review-reason-block"><div className="review-reason-heading"><span className="review-reason-icon"><Icon name="alert" size={15} /></span><div><span className="micro-label">ATLAS SENTINEL · DEMO SIGNAL</span><strong>{reviewCase.sentinelFlags[0]}</strong></div></div><p>{reviewCase.reviewReason}</p><div className="review-validation-line"><span>Demo validation confidence</span><strong>{reviewCase.validation.confidence}%</strong></div></div>
            </div>
            <div className="review-case-footer"><div className="review-caution"><Icon name="alert" size={14} /><span>Suspicion is a review prompt, not proof of fraud. Consider the evidence and context before deciding.</span></div><label className="decision-control"><span>Reviewer decision</span><select aria-label={`Reviewer decision for ${reviewCase.id}`} value={decision} onChange={(event) => updateDecision(reviewCase.id, event.target.value as LocalReviewDecision)}><option value="pending">Pending review</option><option value="approved">Approved after review</option><option value="rejected">Rejected after review</option></select></label></div>
            <p className="review-local-note" aria-live="polite"><Icon name="lock" size={13} /> {decision === "pending" ? "No decision recorded. This demo state is local and resets on reload." : `${decisionLabels[decision]} · local only, not persisted to a backend.`}</p>
          </article>
        );
      })}
    </div>
  );
}
