import Link from "next/link";
import { demoEvents, demoProfile, demoSkills, demoValidationByEvent, formatDate, formatDuration } from "@/components/dashboard/demo-data";
import { Icon } from "@/components/dashboard/icons";
import { StatusBadge } from "@/components/dashboard/status-badge";
import type { EvidenceStatus } from "@/types/evidence";

const getStatus = (eventId: string): EvidenceStatus => demoValidationByEvent[eventId].status;

export default function EvidencePassportPage() {
  return (
    <div className="page-stack">
      <div className="demo-banner"><span className="demo-banner-icon"><Icon name="eye" size={16} /></span><span><strong>Demo passport</strong> — this preview uses synthetic evidence and has no attached cryptographic proof.</span><span className="banner-spacer" /></div>
      <section className="welcome-row passport-welcome">
        <div><div className="eyebrow">CANDIDATE / EVIDENCE PASSPORT</div><h1>Evidence passport</h1><p className="page-intro">A clear view of work activities, supporting references, and validation results.</p></div>
        <Link className="button button-outline" href="/candidate/disclosure"><Icon name="share" size={16} /> Choose what to share</Link>
      </section>

      <section className="passport-profile panel">
        <div className="passport-person"><div className="avatar avatar-large">{demoProfile.initials}</div><div><div className="profile-name-row"><h2>{demoProfile.name}</h2><span className="synthetic-tag">SYNTHETIC PROFILE</span></div><p>{demoProfile.role}</p><div className="profile-meta"><span><Icon name="briefcase" size={15} /> {demoProfile.organization}</span><span><Icon name="grid" size={14} /> {demoProfile.location}</span></div></div></div>
        <div className="passport-profile-side"><span className="micro-label">LAST UPDATED</span><strong>{demoProfile.updatedAt}</strong><span className="muted-small">Candidate demo data</span></div>
      </section>

      <section className="verification-panel panel">
        <div className="verification-icon"><Icon name="shield" size={21} /></div>
        <div className="verification-copy"><span className="micro-label">CRYPTOGRAPHIC VERIFICATION</span><h2>Verification not run</h2><p>No backend verifier or signed proof record is connected to this demo. Integrity and signature results are unknown.</p></div>
        <div className="verification-checks"><div><span className="check-ring check-ring-neutral">—</span><span><strong>Evidence integrity</strong><small>Not checked</small></span></div><div><span className="check-ring check-ring-neutral">—</span><span><strong>Signature</strong><small>Not checked</small></span></div></div>
      </section>

      <section className="panel passport-evidence-panel">
        <div className="panel-header"><div><h2>Work activity records</h2><p>Validation labels below describe synthetic demo signals; they are not cryptographic verification.</p></div><span className="record-count">{demoEvents.length} RECORDS</span></div>
        <div className="table-scroll"><table className="evidence-table"><thead><tr><th>WORK ACTIVITY</th><th>DATE & DURATION</th><th>VALIDATION RESULT</th><th>REFERENCE</th></tr></thead><tbody>
          {demoEvents.map((event) => <tr key={event.id}><td><div className="table-title">{event.title}</div><div className="table-description">{event.description}</div></td><td><div>{formatDate(event.timestamp)}</div><span className="table-muted">{formatDuration(event.durationMinutes)}</span></td><td><StatusBadge status={getStatus(event.id)} /><div className="confidence-note">{demoValidationByEvent[event.id].confidence}% demo confidence</div></td><td><code className="evidence-reference">{event.evidenceReference}</code><span className="table-muted evidence-source">Synthetic source</span></td></tr>)}
        </tbody></table></div>
      </section>

      <section className="passport-lower-grid">
        <article className="panel passport-skills-panel"><div className="panel-header"><div><h2>Evidence-backed skills</h2><p>Skill links from the synthetic demo dataset.</p></div></div><div className="passport-skill-grid">{demoSkills.map((skill) => <div className="passport-skill" key={skill.name}><div className="passport-skill-icon"><Icon name="check" size={15} /></div><div><strong>{skill.name}</strong><span>{skill.evidenceCount} linked records · {skill.category}</span></div><span className="skill-strength">{skill.strength}<small>/100</small></span></div>)}</div></article>
        <article className="panel validation-results-panel"><div className="panel-header"><div><h2>Validation results</h2><p>Demo rules output</p></div><span className="panel-icon"><Icon name="check" size={18} /></span></div><div className="validation-summary"><div><span className="summary-number summary-green">3</span><span>Validated</span></div><div><span className="summary-number summary-amber">1</span><span>Needs review</span></div><div><span className="summary-number summary-red">1</span><span>Flagged</span></div></div><div className="validation-note"><Icon name="alert" size={15} /><span>Review signals are contextual prompts. A human reviewer should assess the record before drawing conclusions.</span></div></article>
      </section>

      <div className="page-footnote"><Icon name="lock" size={14} /> Passport preview is synthetic. Share controls do not send data or enforce access restrictions.</div>
    </div>
  );
}
