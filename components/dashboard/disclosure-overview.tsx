"use client";

import Link from "next/link";
import { Icon } from "@/components/dashboard/icons";
import { DisclosureEditor } from "@/components/dashboard/disclosure-editor";

export function DisclosureOverview() {
  return (
    <div className="page-stack">
      <section className="welcome-row disclosure-welcome">
        <div>
          <div className="eyebrow">CANDIDATE / SHARING & PRIVACY</div>
          <h1>Choose what to share</h1>
          <p className="page-intro">
            Build employer-scoped disclosures for your verified evidence. Disclosures are
            cryptographically bound and revocable at any time.
          </p>
        </div>
        <Link href="/candidate/passport" className="btn" style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
          <Icon name="file" size={16} /> View Passport
        </Link>
      </section>
      <DisclosureEditor />
      <div className="page-footnote">
        <Icon name="lock" size={14} /> Disclosure creation, retrieval, and revocation are enforced
        by the backend via /api/disclosures.
      </div>
    </div>
  );
}
