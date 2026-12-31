import { Icon } from "@/components/dashboard/icons";
import { ReviewQueue } from "@/components/reviewer/review-queue";

export default function ReviewerDashboardPage() {
  return (
    <div className="page-stack">
      <div className="demo-banner"><span className="demo-banner-icon"><Icon name="eye" size={16} /></span><span><strong>UI Concept — Backend Not Implemented</strong> — cases, risk flags, and decisions are demonstration data only.</span><span className="banner-spacer" /></div>
      <section className="welcome-row"><div><div className="eyebrow">REVIEWER / HUMAN REVIEW</div><h1>Review queue</h1><p className="page-intro">Assess evidence in context; Sentinel signals are not conclusions.</p></div><span className="local-preview-badge"><span /> Demo workflow</span></section>
      <section className="reviewer-intro-panel"><div className="reviewer-intro-icon"><Icon name="users" size={18} /></div><div><strong>Human judgment stays in the loop</strong><p>Sentinel highlights records that may need more context. A flag is not definitive proof of fraud or misrepresentation.</p></div></section>
      <section className="review-queue-section"><div className="review-queue-heading"><div><h2>Cases requiring human review</h2><p>Review reasons, evidence references, and current local decision state.</p></div><span className="record-count">DEMO DATA</span></div><ReviewQueue /></section>
      <div className="page-footnote"><Icon name="lock" size={14} /> Decisions in this prototype only update the current page state and are lost on reload.</div>
    </div>
  );
}
