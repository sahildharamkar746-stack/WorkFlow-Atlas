"use client";

import Link from "next/link";
import { demoProfile, demoSentinel, demoSkills, demoValidationByEvent, formatDate, formatDuration } from "@/components/dashboard/demo-data";
import { Icon } from "@/components/dashboard/icons";
import { StatusBadge } from "@/components/dashboard/status-badge";
import { EvidenceFeedNotice } from "@/components/api/evidence-feed-notice";
import { useEvidenceFeed } from "@/components/api/use-evidence-feed";
import type { EvidenceStatus } from "@/types/evidence";

export function CandidateOverview() {
  const feed = useEvidenceFeed();
  const events = feed.records;
  const demoValidationAvailable = feed.phase === "demo" || feed.phase === "error";
  const apiConnected = feed.phase === "live" || feed.phase === "empty";
  const validatedCount = Object.values(demoValidationByEvent).filter((item) => item.status === "validated").length;
  const reviewCount = Object.values(demoValidationByEvent).filter((item) => item.status !== "validated").length;

  return (
    <div className="page-stack">
      <div className="demo-banner"><span><strong>Demo Preview Only — Not Live DB</strong> · Profile and skill signals are synthetic. Evidence records are labeled separately.</span></div>
      <EvidenceFeedNotice feed={feed} />

      <section className="welcome-row">
        <div>
          <div className="eyebrow">CANDIDATE WORKSPACE</div>
          <h1>Good morning, {demoProfile.name.split(" ")[0]}</h1>
          <p className="page-intro">Here’s the latest on your work evidence and skills.</p>
        </div>
        <Link className="button button-primary" href="/candidate/passport"><Icon name="file" size={17} /> View my passport</Link>
      </section>

      <section className="metric-grid" aria-label="Evidence summary">
        <article className="metric-card">
          <div className="metric-top"><span className="metric-label">Evidence records</span><span className="metric-icon metric-icon-blue"><Icon name="file" size={18} /></span></div>
          <div className="metric-value">{feed.phase === "loading" ? "—" : apiConnected ? feed.total : events.length}<span className="metric-context"> records</span></div>
          <div className="metric-foot"><span className="metric-foot-neutral">{apiConnected ? "Evidence API total" : demoValidationAvailable ? "Synthetic demo records" : "Loading evidence API"}</span></div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span className="metric-label">Validated</span><span className="metric-icon metric-icon-green"><Icon name="check" size={18} /></span></div>
          <div className="metric-value">{demoValidationAvailable ? validatedCount : "—"}<span className="metric-context">{demoValidationAvailable ? ` of ${events.length}` : ""}</span></div>
          <div className="metric-foot"><span className="metric-foot-neutral">{demoValidationAvailable ? "Synthetic demo validation" : "Validation status unavailable"}</span></div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span className="metric-label">Evidence-backed skills</span><span className="metric-icon metric-icon-violet"><Icon name="shield" size={18} /></span></div>
          <div className="metric-value">{demoSkills.length}<span className="metric-context"> skills</span></div>
          <div className="metric-foot"><span className="metric-foot-neutral">Synthetic skill signals</span></div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span className="metric-label">Needs attention</span><span className="metric-icon metric-icon-amber"><Icon name="alert" size={18} /></span></div>
          <div className="metric-value">{demoValidationAvailable ? reviewCount : "—"}<span className="metric-context">{demoValidationAvailable ? " records" : ""}</span></div>
          <div className="metric-foot"><span className="metric-foot-neutral">{demoValidationAvailable ? "Synthetic Sentinel signals" : "Risk signals unavailable"}</span></div>
        </article>
      </section>

      <section className="content-grid dashboard-content-grid">
        <article className="panel activity-panel">
          <div className="panel-header">
            <div><h2>Recent activity</h2><p>{apiConnected ? "Evidence API records. This endpoint does not return validation results." : "Work records and their current demo validation state."}</p></div>
            <Link className="text-link" href="/candidate/passport">All evidence <Icon name="arrow" size={14} /></Link>
          </div>
          <div className="activity-list">
            {feed.phase === "loading" && <div className="api-list-state"><Icon name="clock" size={15} /> Loading evidence records…</div>}
            {feed.phase === "empty" && <div className="api-list-state api-list-empty"><Icon name="file" size={15} /> No evidence records were returned. Add records through the approved backend workflow.</div>}
            {events.slice(0, 4).map((event) => {
              const validation = demoValidationAvailable ? demoValidationByEvent[event.id] : undefined;
              const status = validation?.status as EvidenceStatus | undefined;
              return (
              <div className="activity-item" key={event.id}>
                <div className={`activity-marker ${status ? `activity-marker-${status}` : "activity-marker-unavailable"}`}><Icon name={status === "validated" ? "check" : status === "suspicious" ? "alert" : status === "needs_review" ? "clock" : "file"} size={14} /></div>
                <div className="activity-main">
                  <div className="activity-title-row"><strong>{event.title}</strong>{status ? <StatusBadge status={status} /> : <span className="api-status-unknown">Validation unavailable</span>}</div>
                  <p>{event.description}</p>
                  <div className="activity-meta"><span>{formatDate(event.timestamp)}</span><span className="meta-separator">·</span><span>{formatDuration(event.durationMinutes)}</span><span className="meta-separator">·</span><span>{event.evidenceReference}</span></div>
                </div>
              </div>
              );
            })}
          </div>
          <Link href="/candidate/passport" className="mobile-view-all">View all activity <Icon name="arrow" size={14} /></Link>
        </article>

        <div className="right-stack">
          <article className="panel skills-panel">
            <div className="panel-header panel-header-compact"><div><h2>Skill overview</h2><p>Synthetic demo skill signals</p></div><span className="panel-icon"><Icon name="briefcase" size={18} /></span></div>
            <div className="skill-list">
              {demoSkills.map((skill) => <div className="skill-row" key={skill.name}>
                <div className="skill-row-head"><strong>{skill.name}</strong><span>{skill.evidenceCount} records</span></div>
                <div className="skill-track"><span style={{ width: `${skill.strength}%` }} /></div>
                <div className="skill-category">{skill.category}</div>
              </div>)}
            </div>
            <Link href="/candidate/passport" className="panel-footer-link">Explore evidence-backed skills <Icon name="chevron" size={15} /></Link>
          </article>

          <article className="sentinel-card">
            <div className="sentinel-heading"><span className="sentinel-symbol"><Icon name="alert" size={17} /></span><div><span className="sentinel-overline">SENTINEL · DEMO SIGNAL</span><h2>Human review requested</h2></div></div>
            <p>{demoSentinel.riskFlags[0]}. The signal is a prompt for context, not a final judgment.</p>
            <div className="sentinel-bottom"><span><Icon name="clock" size={14} /> {demoSentinel.confidence}% demo confidence</span><Link href="/candidate/passport">See details <Icon name="arrow" size={13} /></Link></div>
          </article>
        </div>
      </section>

      <section className="passport-callout">
        <div className="callout-art"><div className="callout-art-square"><Icon name="file" size={26} /></div><span className="callout-art-line callout-art-line-one" /><span className="callout-art-line callout-art-line-two" /><span className="callout-art-dot" /></div>
        <div className="callout-copy"><span className="eyebrow">YOUR WORK, IN CONTEXT</span><h2>Give your work a little more proof.</h2><p>Bring your activities, evidence references, and review status together in one shareable passport.</p></div>
        <Link className="button button-outline" href="/candidate/passport">Open evidence passport <Icon name="arrow" size={15} /></Link>
      </section>

      <div className="page-footnote"><Icon name="lock" size={14} /> {apiConnected ? "Evidence records are from the API. Skill, validation, and Sentinel data remain synthetic or unavailable." : "Demo workspace · Profile and skill signals are synthetic."}</div>
    </div>
  );
}
