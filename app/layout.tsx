import type { Metadata } from "next";
import { AppShell } from "@/components/dashboard/app-shell";
import { AuthWrapper } from "@/components/auth/auth-wrapper";
import "./globals.css";
import "./responsive-refinements.css";
import "./animations.css";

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
          <AuthWrapper>
            <AppShell>{children}</AppShell>
          </AuthWrapper>
        </div>
      </body>
    </html>
  );
}
