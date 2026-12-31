import type { Metadata } from "next";
import { AppShell } from "@/components/dashboard/app-shell";
import "./globals.css";
import "./team-workspace.css";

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
        <div className="team-workspace">
          <AppShell>{children}</AppShell>
        </div>
      </body>
    </html>
  );
}
