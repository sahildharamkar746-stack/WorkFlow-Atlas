"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { demoProfile } from "./demo-data";
import { Icon } from "./icons";

const navigation = [
  { label: "Overview", href: "/candidate", icon: "grid" as const },
  { label: "Evidence passport", href: "/candidate/passport", icon: "file" as const },
  { label: "Sharing & privacy", href: "/candidate/disclosure", icon: "share" as const },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const current = navigation.find((item) => item.href === pathname)?.label ?? "Candidate workspace";

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <Link className="brand" href="/candidate" onClick={() => setMenuOpen(false)}>
          <span className="brand-mark"><Icon name="shield" size={21} /></span>
          <span className="brand-copy"><strong>workproof</strong><small>ATLAS</small></span>
        </Link>

        <div className="workspace-switcher">
          <div className="workspace-icon">C</div>
          <div><span>Workspace</span><strong>Candidate</strong></div>
          <span className="workspace-chevron">⌄</span>
        </div>

        <div className="nav-heading">WORKSPACE</div>
        <nav aria-label="Candidate navigation" className="side-nav">
          {navigation.map((item) => {
            const active = item.href === "/candidate" ? pathname === item.href : pathname.startsWith(item.href);
            return (
              <Link
                aria-current={active ? "page" : undefined}
                className={`nav-link ${active ? "nav-link-active" : ""}`}
                href={item.href}
                key={item.href}
                onClick={() => setMenuOpen(false)}
              >
                <Icon name={item.icon} size={18} />
                <span>{item.label}</span>
                {item.label === "Evidence passport" && <span className="nav-count">5</span>}
              </Link>
            );
          })}
        </nav>

        <div className="sidebar-spacer" />
        <div className="sidebar-help">
          <div className="help-icon"><Icon name="lock" size={17} /></div>
          <strong>Your evidence, your choice</strong>
          <p>Choose what to include when you share your passport.</p>
          <Link href="/candidate/disclosure" onClick={() => setMenuOpen(false)}>Manage sharing <Icon name="arrow" size={14} /></Link>
        </div>
        <div className="sidebar-profile">
          <div className="avatar avatar-small">{demoProfile.initials}</div>
          <div className="sidebar-profile-copy"><strong>{demoProfile.name}</strong><span>Candidate</span></div>
          <button className="icon-button sidebar-more" aria-label="More profile options"><span>•••</span></button>
        </div>
      </aside>

      {menuOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button className="mobile-menu-button icon-button" aria-label="Open navigation" onClick={() => setMenuOpen(!menuOpen)}>
              <span className="hamburger"><i /><i /><i /></span>
            </button>
            <span className="topbar-section">Candidate</span><span className="topbar-divider">/</span><span className="topbar-page">{current}</span>
          </div>
          <div className="topbar-right">
            <span className="demo-pill"><span /> Demo workspace</span>
            <button className="icon-button notification-button" aria-label="Notifications"><Icon name="bell" size={18} /><i /></button>
            <div className="avatar avatar-top">{demoProfile.initials}</div>
          </div>
        </header>
        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
