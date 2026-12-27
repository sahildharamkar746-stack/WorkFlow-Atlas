"use client";

import { useState } from "react";
import { demoEvents, demoProfile, demoSkills, formatDate } from "./demo-data";
import { Icon } from "./icons";

export function DisclosureEditor() {
  const [discloseName, setDiscloseName] = useState(true);
  const [discloseOrganization, setDiscloseOrganization] = useState(false);
  const [skills, setSkills] = useState<string[]>(demoSkills.slice(0, 3).map((item) => item.name));
  const [records, setRecords] = useState<string[]>(demoEvents.slice(0, 3).map((item) => item.id));

  const toggleValue = (value: string, values: string[], update: (next: string[]) => void) => {
    update(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  };

  return (
    <div className="disclosure-layout">
      <section className="disclosure-controls">
        <article className="panel disclosure-card"><div className="disclosure-card-heading"><div className="disclosure-icon disclosure-icon-blue"><Icon name="users" size={18} /></div><div><h2>Profile details</h2><p>Choose which identifying details appear.</p></div></div>
          <DisclosureToggle label="Your name" description="Include your name on the shared passport." checked={discloseName} onChange={setDiscloseName} />
          <DisclosureToggle label="College or organization" description="Include your current organization." checked={discloseOrganization} onChange={setDiscloseOrganization} />
        </article>
        <article className="panel disclosure-card"><div className="disclosure-card-heading"><div className="disclosure-icon disclosure-icon-violet"><Icon name="briefcase" size={18} /></div><div><h2>Skills</h2><p>Select the skills you want to include.</p></div><span className="selection-count">{skills.length} selected</span></div>
          <div className="selectable-list">{demoSkills.map((skill) => <label className="selectable-row" key={skill.name}><input checked={skills.includes(skill.name)} onChange={() => toggleValue(skill.name, skills, setSkills)} type="checkbox" /><span className="custom-checkbox"><Icon name="check" size={13} /></span><span className="selectable-copy"><strong>{skill.name}</strong><small>{skill.evidenceCount} linked records</small></span><span className="selectable-score">{skill.strength}<small>/100</small></span></label>)}</div>
        </article>
        <article className="panel disclosure-card"><div className="disclosure-card-heading"><div className="disclosure-icon disclosure-icon-green"><Icon name="file" size={18} /></div><div><h2>Evidence records</h2><p>Choose which activities to share.</p></div><span className="selection-count">{records.length} selected</span></div>
          <div className="selectable-list evidence-select-list">{demoEvents.map((event) => <label className="selectable-row evidence-select-row" key={event.id}><input checked={records.includes(event.id)} onChange={() => toggleValue(event.id, records, setRecords)} type="checkbox" /><span className="custom-checkbox"><Icon name="check" size={13} /></span><span className="selectable-copy"><strong>{event.title}</strong><small>{formatDate(event.timestamp)} <span className="meta-separator">·</span> {event.evidenceReference}</small></span></label>)}</div>
        </article>
      </section>

      <aside className="disclosure-preview-column"><div className="preview-heading"><div><span className="micro-label">LIVE PREVIEW</span><h2>Shared passport</h2></div><span className="preview-live-dot"><i /> Updating</span></div>
        <div className="preview-card"><div className="preview-card-top"><span className="preview-logo"><Icon name="shield" size={17} /></span><span className="preview-label">WORKPROOF PASSPORT</span><Icon className="preview-lock" name="lock" size={15} /></div>
          <div className="preview-person"><div className="avatar avatar-preview">{discloseName ? demoProfile.initials : "?"}</div><div>{discloseName ? <strong>{demoProfile.name}</strong> : <strong className="private-value">Name hidden</strong>}<span>{discloseOrganization ? demoProfile.organization : "Organization not shared"}</span></div></div>
          <div className="preview-divider" />
          <div className="preview-section-title">SKILLS <span>{skills.length}</span></div>
          {skills.length ? <div className="preview-chips">{skills.map((skill) => <span className="preview-chip" key={skill}>{skill}</span>)}</div> : <p className="preview-empty">No skills selected</p>}
          <div className="preview-divider preview-divider-spaced" />
          <div className="preview-section-title">EVIDENCE RECORDS <span>{records.length}</span></div>
          {records.length ? <div className="preview-evidence-list">{demoEvents.filter((event) => records.includes(event.id)).map((event) => <div key={event.id}><span className="preview-record-mark"><Icon name="file" size={13} /></span><span>{event.title}</span></div>)}</div> : <p className="preview-empty">No evidence records selected</p>}
          <div className="preview-footer"><Icon name="lock" size={13} /> Preview only · Not shared</div>
        </div>
        <div className="privacy-note"><span className="privacy-note-icon"><Icon name="alert" size={16} /></span><p><strong>Selections do not secure data.</strong> This demo changes only what the preview shows. A connected service must apply and enforce these choices when creating a share link.</p></div>
        <button className="button button-disabled" disabled><Icon name="share" size={16} /> Sharing unavailable in demo</button>
      </aside>
    </div>
  );
}

function DisclosureToggle({ label, description, checked, onChange }: { label: string; description: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return <div className="toggle-row"><div><strong>{label}</strong><p>{description}</p></div><label className="switch"><input aria-label={`Disclose ${label.toLowerCase()}`} checked={checked} onChange={(event) => onChange(event.target.checked)} type="checkbox" /><span className="switch-track" /></label></div>;
}
