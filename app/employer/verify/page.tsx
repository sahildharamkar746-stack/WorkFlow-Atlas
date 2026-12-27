import Link from "next/link";
import { Icon } from "@/components/dashboard/icons";
import { formatDate } from "@/components/dashboard/demo-data";
import { demoVerificationView, disclosedPassportDemo } from "@/components/employer/demo-data";

function proofField(label: string, value: string | null, hint: string) {
  return <div className="proof-field"><span className="micro-label">{label}</span><strong>{value ?? "Not supplied"}</strong><small>{hint}</small></div>;
}

export default function EmployerVerificationPage() {
  return (
    <div className="page-stack">
      <div className="demo-banner"><span className="demo-banner-icon"><Icon name="eye" size={16} /></span><span><strong>Verification interface · synthetic proof reference</strong> — no verifier request has been made and no proof values are fabricated.</span><span className="banner-spacer" /></div>
      <section className="welcome-row"><div><div className="eyebrow">EMPLOYER / PROOF DETAILS</div><h1>Verify evidence proof</h1><p className="page-intro">Inspect the fields a connected backend verifier will return.</p></div><Link className="button button-outline" href="/employer"><Icon name="chevron" size={15} /> Back to dashboard</Link></section>

      <section className="verification-result-card panel"><div className="result-emblem"><Icon name="shield" size={23} /></div><div className="result-content"><span className="micro-label">OVERALL VERIFICATION STATUS</span><h2>Cryptographic verification: Not run</h2><p>No backend verifier is connected. Evidence integrity and signature status are unknown until a proof response is available.</p></div><span className="proof-state-pill proof-state-pending"><i /> Pending</span></section>

      <section className="panel proof-details-panel"><div className="panel-header"><div><h2>Proof details</h2><p>Display-only values supplied by the synthetic demo view model.</p></div><span className="synthetic-tag">DEMO REFERENCE</span></div><div className="proof-fields-grid">{proofField("PROOF IDENTIFIER", demoVerificationView.proofId, "Synthetic identifier · not a signed proof")}{proofField("EVIDENCE DIGEST", demoVerificationView.evidenceDigest, "Not supplied by backend")}{proofField("MERKLE ROOT", demoVerificationView.merkleRoot, "Not supplied by backend")}</div></section>

      <section className="proof-check-grid">
        <article className="panel proof-check-card"><div className="proof-check-symbol"><Icon name="file" size={18} /></div><div><span className="micro-label">EVIDENCE INTEGRITY STATUS</span><h2>{demoVerificationView.integrityStatus === "not_run" ? "Not run" : demoVerificationView.integrityStatus}</h2><p>No digest comparison has been performed.</p></div><span className="proof-state-pill proof-state-pending">Pending</span></article>
        <article className="panel proof-check-card"><div className="proof-check-symbol"><Icon name="lock" size={18} /></div><div><span className="micro-label">DIGITAL SIGNATURE STATUS</span><h2>{demoVerificationView.signatureStatus === "not_run" ? "Not run" : demoVerificationView.signatureStatus}</h2><p>No signature verification has been performed.</p></div><span className="proof-state-pill proof-state-pending">Pending</span></article>
      </section>

      <section className="panel proof-state-panel"><div className="proof-state-panel-icon"><Icon name="clock" size={17} /></div><div><h2>Verifier response pending</h2><p>Cryptographic verification: Not run. This state is not a pass or a failure. If the backend returns a failed signature or integrity result, its status and reason will appear here.</p>{demoVerificationView.failureMessage && <p className="proof-failure-message">{demoVerificationView.failureMessage}</p>}</div></section>

      <section className="panel proof-evidence-panel"><div className="panel-header"><div><h2>Evidence references in shared snapshot</h2><p>References only; raw proof and verifier response are unavailable.</p></div><span className="record-count">{disclosedPassportDemo.activities.length} RECORDS</span></div><div className="proof-reference-list">{disclosedPassportDemo.activities.map(({ event }) => <div className="proof-reference-row" key={event.id}><span className="proof-reference-icon"><Icon name="file" size={15} /></span><div><strong>{event.title}</strong><span>{event.evidenceReference} · {formatDate(event.timestamp)}</span></div><span className="proof-reference-state">Not checked</span></div>)}</div></section>
      <div className="page-footnote"><Icon name="lock" size={14} /> Verification fields are ready to bind to a backend response. No cryptographic logic runs in this interface.</div>
    </div>
  );
}
