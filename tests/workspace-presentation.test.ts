import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import OverviewPage from "@/app/page";
import { CandidateOverview } from "@/components/dashboard/candidate-overview";
import { EmployerOverview } from "@/components/employer/employer-overview";
import { PassportOverview } from "@/components/dashboard/passport-overview";
import { DisclosureOverview } from "@/components/dashboard/disclosure-overview";
import { ReviewerQueuePage } from "@/app/reviewer/reviewer-queue-page";

describe("workspace presentation", () => {
  it("links the home page to each workspace", () => {
    const html = renderToStaticMarkup(createElement(OverviewPage));
    for (const href of ["/candidate", "/employer", "/reviewer"]) {
      expect(html).toContain('href="' + href + '"');
    }
  });

  it("labels candidate workspace and links to the passport", () => {
    const html = renderToStaticMarkup(createElement(CandidateOverview));
    expect(html).toContain("CANDIDATE WORKSPACE");
    expect(html).toContain('href="/candidate/passport"');
  });

  it("labels the employer snapshot as disclosure-gated", () => {
    const html = renderToStaticMarkup(createElement(EmployerOverview));
    expect(html).toContain("EMPLOYER / SHARED PASSPORT");
    expect(html).toContain("Disclosure-gated");
    expect(html).toContain('href="/employer/verify"');
  });

  it("links the passport to the disclosure preview", () => {
    const passport = renderToStaticMarkup(createElement(PassportOverview));
    const disclosure = renderToStaticMarkup(createElement(DisclosureOverview));
    expect(passport).toContain('href="/candidate/disclosure"');
    expect(disclosure).toContain("CANDIDATE / SHARING &amp; PRIVACY");
  });

  it("labels the reviewer queue as database-backed", () => {
    const html = renderToStaticMarkup(createElement(ReviewerQueuePage));
    expect(html).toContain("REVIEWER / HUMAN REVIEW");
    expect(html).toContain("Review queue");
  });
});
