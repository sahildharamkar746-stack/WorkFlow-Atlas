import Link from "next/link";
import { Icon } from "@/components/dashboard/icons";

const workspaces = [
  { title: "Candidate workspace", description: "Explore activity and the evidence passport.", href: "/candidate", icon: "file" },
  { title: "Employer workspace", description: "Review the disclosed snapshot and available details.", href: "/employer", icon: "briefcase" },
  { title: "Reviewer workspace", description: "Explore the local review queue concept.", href: "/reviewer", icon: "users" },
] as const;

export default function OverviewPage() {
  return (
    <div className="page-stack">
      <section className="welcome-row">
        <div>
          <div className="eyebrow">WORKFLOW-ATLAS / WORKSPACE</div>
          <h1>Workspace overview</h1>
          <p className="page-intro">Choose a workspace to explore the evidence workflow.</p>
        </div>
      </section>
      <div className="demo-banner">
        <span><strong>Demo Preview Only — Not Live DB</strong> · Workspace previews use synthetic data where labeled.</span>
      </div>
      <section className="metric-grid" aria-label="Workspaces">
        {workspaces.map(({ title, description, href, icon }) => (
          <article className="metric-card" key={href}>
            <span className="metric-icon metric-icon-blue"><Icon name={icon} size={18} /></span>
            <h2>{title}</h2>
            <p className="page-intro">{description}</p>
            <Link className="text-link" href={href}>Open workspace <Icon name="arrow" size={14} /></Link>
          </article>
        ))}
      </section>
    </div>
  );
}
