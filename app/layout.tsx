import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "WorkFlow-Atlas — Verifiable Evidence & Proof Platform",
  description:
    "Cryptographically verifiable candidate evidence, Ed25519 proof lifecycle, and employer-scoped disclosures.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <div className="app-shell">
          <header className="topbar">
            <div className="topbar-inner">
              <Link href="/" className="brand">
                <span>WorkFlow-Atlas</span>
                <span className="badge badge-warn">Evidence API: 503 Contained</span>
              </Link>
              <nav className="nav-links" aria-label="Primary Navigation">
                <Link href="/" className="nav-link">
                  Overview
                </Link>
                <Link href="/candidate" className="nav-link">
                  Candidate
                </Link>
                <Link href="/candidate/passport" className="nav-link">
                  Passport
                </Link>
                <Link href="/candidate/disclosure" className="nav-link">
                  Disclosures
                </Link>
                <Link href="/employer" className="nav-link">
                  Employer
                </Link>
                <Link href="/employer/verify" className="nav-link">
                  Verify
                </Link>
                <Link href="/reviewer" className="nav-link">
                  Reviewer
                </Link>
              </nav>
            </div>
          </header>
          <main className="main-container">{children}</main>
        </div>
      </body>
    </html>
  );
}
