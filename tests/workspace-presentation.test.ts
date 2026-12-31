import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import OverviewPage from "@/app/page";
import { CandidateOverview } from "@/components/dashboard/candidate-overview";
import { EmployerOverview } from "@/components/employer/employer-overview";
import { PassportOverview } from "@/components/dashboard/passport-overview";
import { DisclosureOverview } from "@/components/dashboard/disclosure-overview";
import ReviewerPage from "@/app/reviewer/page";

describe("workspace presentation", () => {
  it("links the home page to each workspace", () => {
    const html = renderToStaticMarkup(createElement(OverviewPage));
    for (const href of ["/candidate", "/employer", "/reviewer"]) {
      expect(html).toContain('href="' + href + '"');
    }
  });

  it("labels candidate sample data and links to the passport", () => {
    const html = renderToStaticMarkup(createElement(CandidateOverview));
    expect(html).toContain("Demo Preview Only — Not Live DB");
    expect(html).toContain('href="/candidate/passport"');
  });

  it("labels the employer snapshot as synthetic", () => {
    const html = renderToStaticMarkup(createElement(EmployerOverview));
    expect(html).toContain("Demo Preview Only — Not Live DB");
    expect(html).toContain("Organization not shared");
    expect(html).toContain('href="/reviewer"');
  });

  it("links the passport to the disclosure preview", () => {
    const passport = renderToStaticMarkup(createElement(PassportOverview));
    const disclosure = renderToStaticMarkup(createElement(DisclosureOverview));
    expect(passport).toContain('href="/candidate/disclosure"');
    expect(disclosure).toContain("Demo Preview Only — Not Live DB");
  });

  it("labels the reviewer queue as a local concept", () => {
    const html = renderToStaticMarkup(createElement(ReviewerPage));
    expect(html).toContain("UI Concept — Backend Not Implemented");
    expect(html).toContain("Local");
  });
});
