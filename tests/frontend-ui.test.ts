import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import OverviewPage from "@/app/page";
import CandidateDashboardPage from "@/app/candidate/page";
import CandidatePassportPage from "@/app/candidate/passport/page";
import CandidateDisclosurePage from "@/app/candidate/disclosure/page";
import EmployerDashboardPage from "@/app/employer/page";
import EmployerVerifyPage from "@/app/employer/verify/page";
import ReviewerConceptPage from "@/app/reviewer/page";
import { ApiStatusBanner } from "@/components/ApiStatusBanner";
import { parseUuidList } from "@/components/client-api";

describe("Phase 3 Frontend UI & Security", () => {
  it("renders Overview page with navigation, security summary, and 503 containment notice", () => {
    const html = renderToStaticMarkup(createElement(OverviewPage));
    expect(html).toContain("WorkFlow-Atlas");
    expect(html).toContain("140 Passed (Local)");
    expect(html).toContain("6 live staging security tests");
    expect(html).toContain("HTTP 503 SERVICE_UNAVAILABLE");
    expect(html).toContain('href="/candidate"');
    expect(html).toContain('href="/employer"');
  });

  it("renders Candidate Dashboard with in-memory token panel, 503 containment, and validation/proof/disclosure sections", () => {
    const html = renderToStaticMarkup(createElement(CandidateDashboardPage));
    expect(html).toContain("Candidate Dashboard");
    expect(html).toContain("In-Memory Only");
    expect(html).toContain("HTTP 503 Contained");
    expect(html).toContain("Run Metadata Validation");
    expect(html).toContain("Create Ed25519 Proof");
    expect(html).toContain("Create Disclosure");
  });

  it("renders Employer Dashboard with in-memory token panel and proof verification controls", () => {
    const html = renderToStaticMarkup(createElement(EmployerDashboardPage));
    expect(html).toContain("Employer Dashboard");
    expect(html).toContain("In-Memory Only");
    expect(html).toContain("Verify Stored Proof");
    expect(html).toContain("Verify Standalone Payload");
  });

  it("validates UUID lists cleanly on the client", () => {
    const empty = parseUuidList("   ");
    expect(empty.ok).toBe(false);

    const invalid = parseUuidList("not-a-uuid");
    expect(invalid.ok).toBe(false);

    const dup = parseUuidList(
      "11111111-1111-4111-8111-111111111111, 11111111-1111-4111-8111-111111111111",
    );
    expect(dup.ok).toBe(false);

    const valid = parseUuidList(
      "11111111-1111-4111-8111-111111111111 22222222-2222-4222-8222-222222222222",
    );
    expect(valid).toEqual({
      ok: true,
      ids: [
        "11111111-1111-4111-8111-111111111111",
        "22222222-2222-4222-8222-222222222222",
      ],
    });
  });

  it("renders Member 4 integrated pages (/candidate/passport, /candidate/disclosure, /employer/verify, /reviewer) cleanly", () => {
    const passportHtml = renderToStaticMarkup(createElement(CandidatePassportPage));
    expect(passportHtml).toContain("Evidence Passport");
    expect(passportHtml).toContain("HTTP 503 Contained");

    const disclosureHtml = renderToStaticMarkup(createElement(CandidateDisclosurePage));
    expect(disclosureHtml).toContain("Candidate Disclosures");
    expect(disclosureHtml).toContain("/api/disclosures");

    const verifyHtml = renderToStaticMarkup(createElement(EmployerVerifyPage));
    expect(verifyHtml).toContain("Employer Verification");
    expect(verifyHtml).toContain("POST /api/proofs/verify");

    const reviewerHtml = renderToStaticMarkup(createElement(ReviewerConceptPage));
    expect(reviewerHtml).toContain("UI Concept — Backend Not Implemented");
  });

  it("contains zero forbidden secrets, storage APIs, or dangerouslySetInnerHTML in frontend files", () => {
    const root = process.cwd();
    const files = [
      "app/layout.tsx",
      "app/page.tsx",
      "app/candidate/page.tsx",
      "app/candidate/passport/page.tsx",
      "app/candidate/disclosure/page.tsx",
      "app/employer/page.tsx",
      "app/employer/verify/page.tsx",
      "app/reviewer/page.tsx",
      "components/ApiStatusBanner.tsx",
      "components/TokenSessionPanel.tsx",
      "components/client-api.ts",
      "components/dashboard/icons.tsx",
    ];
    for (const rel of files) {
      const content = readFileSync(join(root, rel), "utf8");
      expect(content).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
      expect(content).not.toContain("WORKFLOW_ATLAS_SIGNING_PRIVATE_KEY_PEM");
      expect(content).not.toContain("NEXT_PUBLIC_");
      expect(content).not.toMatch(/\blocalStorage\s*\./);
      expect(content).not.toMatch(/\bsessionStorage\s*\./);
      expect(content).not.toContain("dangerouslySetInnerHTML");
    }
  });

  it("renders HTTP 401, 403, 404, and 503 API error responses cleanly", () => {
    for (const [status, code] of [
      [401, "UNAUTHORIZED"],
      [403, "FORBIDDEN"],
      [404, "NOT_FOUND"],
      [503, "SERVICE_UNAVAILABLE"],
    ] as const) {
      const html = renderToStaticMarkup(
        createElement(ApiStatusBanner, {
          title: "Test Error Banner",
          result: {
            endpoint: "GET /api/proofs",
            status,
            ok: false,
            body: { error: { code, message: `Status ${status}` } },
          },
        }),
      );
      expect(html).toContain(`HTTP ${status}`);
      expect(html).toContain(code);
      expect(html).toContain(status === 503 ? "banner-warn" : "banner-err");
    }
  });
});
