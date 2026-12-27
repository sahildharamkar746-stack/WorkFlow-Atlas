import type { Metadata } from "next";
import { AppShell } from "@/components/dashboard/app-shell";
import "./globals.css";

export const metadata: Metadata = {
  title: "WorkProof Atlas · Evidence workspace",
  description: "Candidate evidence, employer proof review, and reviewer workflows.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body><AppShell>{children}</AppShell></body>
    </html>
  );
}
