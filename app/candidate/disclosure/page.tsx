import { Icon } from "@/components/dashboard/icons";
import { DisclosureEditor } from "@/components/dashboard/disclosure-editor";

export default function CandidateDisclosurePage() {
  return (
    <div className="page-stack">
      <div className="demo-banner"><span className="demo-banner-icon"><Icon name="eye" size={16} /></span><span><strong>Demo sharing controls</strong> — choices update a local preview only; no data is sent or protected by this page.</span><span className="banner-spacer" /></div>
      <section className="welcome-row disclosure-welcome"><div><div className="eyebrow">CANDIDATE / SHARING & PRIVACY</div><h1>Choose what to share</h1><p className="page-intro">Build a focused passport for a specific conversation.</p></div><span className="local-preview-badge"><span /> Local preview</span></section>
      <DisclosureEditor />
      <div className="page-footnote"><Icon name="lock" size={14} /> These settings are for demonstration. A backend must enforce disclosure permissions before real sharing.</div>
    </div>
  );
}
