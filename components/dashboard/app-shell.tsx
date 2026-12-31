"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { demoProfile } from "./demo-data";
import { Icon } from "./icons";

const navigationGroups = [
  {
    role: "Candidate",
    icon: "C",
    items: [
      { label: "Workspace home", href: "/", icon: "grid" },
      { label: "Candidate dashboard", href: "/candidate", icon: "grid" },
      { label: "Evidence passport", href: "/candidate/passport", icon: "file" },
      { label: "Selective disclosure", href: "/candidate/disclosure", icon: "share" },
    ],
  },
  {
    role: "Employer",
    icon: "E",
    items: [
      { label: "Dashboard", href: "/employer", icon: "briefcase" },
      { label: "Verify proof", href: "/employer/verify", icon: "shield" },
    ],
  },
  {
    role: "Reviewer",
    icon: "R",
    items: [{ label: "Review queue", href: "/reviewer", icon: "users" }],
  },
] as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const activeGroup = navigationGroups.find((group) => group.items.some((item) => item.href === pathname)) ?? navigationGroups[0];
  const activeItem = activeGroup.items.find((item) => item.href === pathname);
  const current = activeItem?.label ?? "Workspace";

  const helpContent = activeGroup.role === "Employer"
    ? { title: "Proof checks are pending", body: "No backend verifier is connected to this demo.", href: "/employer/verify", link: "View proof status" }
    : activeGroup.role === "Reviewer"
      ? { title: "Demo review queue", body: "Decisions stay in this browser and reset on reload.", href: "/reviewer", link: "Open review queue" }
      : { title: "Your evidence, your choice", body: "Choose what to include when you share your passport.", href: "/candidate/disclosure", link: "Manage sharing" };

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}>
        <Link className="brand" href="/candidate" onClick={() => setMenuOpen(false)}>
          <span className="brand-mark"><Icon name="shield" size={21} /></span>
          <span className="brand-copy"><strong>WorkFlow-Atlas</strong><small>WORKSPACE</small></span>
        </Link>

        <div className="workspace-switcher">
          <div className="workspace-icon">{activeGroup.icon}</div>
          <div><span>Workspace</span><strong>{activeGroup.role}</strong></div>
          <span className="workspace-chevron">⌄</span>
        </div>

        <nav aria-label="Workspace navigation" className="side-nav">
          {navigationGroups.map((group) => (
            <div className="nav-section" key={group.role}>
              <div className="nav-heading">{group.role.toUpperCase()}</div>
              {group.items.map((item) => {
                const active = item.href === pathname;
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
                  </Link>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="sidebar-spacer" />
        <div className="sidebar-help">
          <div className="help-icon"><Icon name="lock" size={17} /></div>
          <strong>{helpContent.title}</strong>
          <p>{helpContent.body}</p>
          <Link href={helpContent.href} onClick={() => setMenuOpen(false)}>{helpContent.link} <Icon name="arrow" size={14} /></Link>
        </div>
        <div className="sidebar-profile">
          <div className="avatar avatar-small">{demoProfile.initials}</div>
          <div className="sidebar-profile-copy"><strong>{demoProfile.name}</strong><span>{activeGroup.role} demo</span></div>
        </div>
      </aside>

      {menuOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMenuOpen(false)} />}

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button className="mobile-menu-button icon-button" aria-label="Open navigation" onClick={() => setMenuOpen(!menuOpen)}>
              <span className="hamburger"><i /><i /><i /></span>
            </button>
            <span className="topbar-section">{activeGroup.role}</span><span className="topbar-divider">/</span><span className="topbar-page">{current}</span>
          </div>
          <div className="topbar-right">
            <span className="demo-pill"><span /> Workspace</span>
            <div className="avatar avatar-top">{demoProfile.initials}</div>
          </div>
        </header>
        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
