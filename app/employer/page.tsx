import Link from "next/link";
import { Icon } from "@/components/dashboard/icons";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { formatDate, formatDuration } from "@/components/dashboard/demo-data";
import { disclosedPassportDemo, demoVerificationView } from "@/components/employer/demo-data";

export default function EmployerDashboardPage() {
  const activities = disclosedPassportDemo.activities;
  const validatedCount = activities.filter((item) => item.validation.status === "validated").length;
  const reviewActivity = activities.find((item) => item.validation.status === "needs_review");

  return (
    <div className="page-stack">
      <div className="demo-banner"><span className="demo-banner-icon"><Icon name="eye" size={16} /></span><span><strong>Synthetic employer preview</strong> — this view contains only the demo fields marked as disclosed; the organization is withheld.</span><span className="banner-spacer" /></div>
      <section className="welcome-row"><div><div className="eyebrow">EMPLOYER / SHARED PASSPORT</div><h1>Candidate overview</h1><p className="page-intro">Review the disclosed evidence snapshot and its current demo signals.</p></div><Link className="button button-outline" href="/employer/verify"><Icon name="shield" size={16} /> Open proof details</Link></section>

      <section className="employer-profile panel">
        <div className="passport-person"><div className="avatar avatar-large">{disclosedPassportDemo.profile.initials}</div><div><div className="profile-name-row"><h2>{disclosedPassportDemo.profile.name}</h2><span className="synthetic-tag">SYNTHETIC PROFILE</span></div><p>{disclosedPassportDemo.profile.role}</p><div className="profile-meta"><span><Icon name="share" size={14} /> Name and selected evidence disclosed</span><span><Icon name="lock" size={14} /> Organization not shared</span></div></div></div>
        <span className="employer-disclosure-state"><span /> {disclosedPassportDemo.sourceLabel}</span>
      </section>

      <section className="metric-grid" aria-label="Synthetic disclosed passport summary">
        <article className="metric-card"><div className="metric-top"><span className="metric-label">Shared evidence records</span><span className="metric-icon metric-icon-blue"><Icon name="file" size={18} /></span></div><div className="metric-value">{activities.length}<span className="metric-context"> records</span></div><div className="metric-foot"><span className="metric-foot-neutral">Synthetic shared snapshot</span></div></article>
        <article className="metric-card"><div className="metric-top"><span className="metric-label">Activity validation signals</span><span className="metric-icon metric-icon-green"><Icon name="check" size={18} /></span></div><div className="metric-value">{validatedCount}<span className="metric-context"> of {activities.length}</span></div><div className="metric-foot"><span className="metric-foot-neutral">Demo rules · not proof checks</span></div></article>
        <article className="metric-card"><div className="metric-top"><span className="metric-label">Disclosed skills</span><span className="metric-icon metric-icon-violet"><Icon name="briefcase" size={18} /></span></div><div className="metric-value">{disclosedPassportDemo.skills.length}<span className="metric-context"> skills</span></div><div className="metric-foot"><span className="metric-foot-neutral">Evidence-linked demo data</span></div></article>
        <article className="metric-card"><div className="metric-top"><span className="metric-label">Cryptographic verification</span><span className="metric-icon metric-icon-amber"><Icon name="shield" size={18} /></span></div><div className="metric-value metric-value-status">Not run</div><div className="metric-foot"><span className="metric-foot-neutral">Backend verifier not connected</span></div></article>
      </section>

      <section className="content-grid employer-content-grid">
        <article className="panel employer-activity-panel">
          <div className="panel-header"><div><h2>Disclosed activity summary</h2><p>These are validation signals from synthetic sample records.</p></div><span className="record-count">{activities.length} SHARED</span></div>
          <div className="table-scroll"><table className="evidence-table employer-evidence-table"><thead><tr><th>WORK ACTIVITY</th><th>VALIDATION</th><th>EVIDENCE REF.</th></tr></thead><tbody>{activities.map(({ event, validation }) => <tr key={event.id}><td><div className="table-title">{event.title}</div><div className="table-description">{event.description}</div><span className="table-muted">{formatDate(event.timestamp)} · {formatDuration(event.durationMinutes)}</span></td><td><StatusBadge status={validation.status} /><div className="confidence-note">{validation.confidence}% demo confidence</div></td><td><code className="evidence-reference">{event.evidenceReference}</code><span className="table-muted">Synthetic source</span></td></tr>)}</tbody></table></div>
          <div className="employer-panel-footer"><span><Icon name="lock" size={14} /> Snapshot scope follows this demo’s disclosed fields.</span><Link href="/employer/verify">View proof status <Icon name="arrow" size={13} /></Link></div>
        </article>

        <div className="right-stack">
          <article className="panel skills-panel"><div className="panel-header panel-header-compact"><div><h2>Evidence-backed skills</h2><p>Selected skill disclosures · synthetic data</p></div><span className="panel-icon"><Icon name="briefcase" size={18} /></span></div><div className="employer-skill-list">{disclosedPassportDemo.skills.map((skill) => <div className="employer-skill-row" key={skill.name}><span className="employer-skill-mark"><Icon name="check" size={13} /></span><div><strong>{skill.name}</strong><span>{skill.category}</span></div><span className="selected-skill-pill">Disclosed</span></div>)}</div></article>
          <article className="sentinel-card employer-sentinel-card"><div className="sentinel-heading"><span className="sentinel-symbol"><Icon name="alert" size={17} /></span><div><span className="sentinel-overline">ATLAS SENTINEL · DEMO</span><h2>Context review requested</h2></div></div><p>{reviewActivity ? reviewActivity.validation.reasons[0] : "No review signal in this disclosed snapshot."} A Sentinel signal is not a finding of fraud.</p><div className="sentinel-bottom"><span><Icon name="clock" size={14} /> Human review pending</span><Link href="/reviewer">Open review queue <Icon name="arrow" size={13} /></Link></div></article>
        </div>
      </section>

      <section className="employer-bottom-grid">
        <article className="panel employer-proof-card"><div className="employer-proof-icon"><Icon name="shield" size={19} /></div><div className="employer-proof-copy"><span className="micro-label">EVIDENCE PASSPORT ACCESS</span><h2>Proof detail is available for review</h2><p>Inspect the synthetic proof reference, evidence references, and unrun verification fields.</p></div><Link className="button button-outline" href="/employer/verify">View proof details <Icon name="arrow" size={14} /></Link></article>
        <article className="panel employer-review-card"><div className="panel-header"><div><span className="micro-label">HUMAN REVIEW</span><h2 className="review-card-title">{reviewActivity ? "Pending reviewer context" : "No open review signal"}</h2></div><span className="review-status-dot" /></div><p>{reviewActivity ? `${reviewActivity.event.evidenceReference} is awaiting contextual review in the synthetic queue.` : "There are no pending review signals in this snapshot."}</p><Link className="text-link" href="/reviewer">Go to reviewer queue <Icon name="arrow" size={14} /></Link></article>
      </section>

      <div className="page-footnote"><Icon name="lock" size={14} /> {demoVerificationView.source === "synthetic-demo" ? "All figures and status signals on this employer page are synthetic." : "Employer data is supplied by the connected service."}</div>
    </div>
  );
}
