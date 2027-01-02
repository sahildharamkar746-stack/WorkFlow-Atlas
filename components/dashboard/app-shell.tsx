"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useAuth } from "@/lib/auth/client-auth";
import { Icon } from "./icons";

const navigationGroups = [
  {
    role: "Candidate",
    icon: "C",
    items: [
      { label: "Workspace home", href: "/", icon: "grid" as const },
      { label: "Overview", href: "/candidate", icon: "grid" as const },
      { label: "Evidence passport", href: "/candidate/passport", icon: "file" as const },
      { label: "Selective disclosure", href: "/candidate/disclosure", icon: "share" as const },
    ],
  },
  {
    role: "Employer",
    icon: "E",
    items: [
      { label: "Dashboard", href: "/employer", icon: "briefcase" as const },
      { label: "Verify proof", href: "/employer/verify", icon: "shield" as const },
    ],
  },
  {
    role: "Reviewer",
    icon: "R",
    items: [{ label: "Review queue", href: "/reviewer", icon: "users" as const }],
  },
] as const;

import type { ActorRole } from "@/types/auth";

const roleHomeHref: Record<ActorRole, string> = {
  candidate: "/candidate",
  employer: "/employer",
  reviewer: "/reviewer",
  service: "/",
};

const roleTitle: Record<ActorRole, string> = {
  candidate: "Candidate",
  employer: "Employer",
  reviewer: "Reviewer",
  service: "Service",
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isAuthenticated, actor, loading, logout } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen && !accountMenuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen, accountMenuOpen]);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(event.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [accountMenuOpen]);

  const isAuthPage = pathname === "/login";
  const activeGroup =
    navigationGroups.find((group) =>
      group.items.some(
        (item) =>
          item.href === pathname ||
          (item.href !== "/" && item.href !== "/candidate" && item.href !== "/employer" && pathname.startsWith(item.href)),
      ),
    ) ?? navigationGroups[0];
  const activeItem = activeGroup.items.find(
    (item) =>
      item.href === pathname ||
      (item.href !== "/" && item.href !== "/candidate" && item.href !== "/employer" && pathname.startsWith(item.href)),
  );
  const currentSection = isAuthPage ? "Account" : activeGroup.role;
  const currentPage = isAuthPage ? "Sign In" : activeItem?.label ?? "Workspace";

  const helpContent =
    activeGroup.role === "Employer"
      ? {
          title: "Disclosure-gated verification",
          body: "Verify Ed25519 signatures against the authoritative key registry.",
          href: "/employer/verify",
          link: "Open verification",
        }
      : activeGroup.role === "Reviewer"
        ? {
            title: "Human judgment stays in loop",
            body: "Inspect evidence records and verify proof integrity from the queue.",
            href: "/reviewer",
            link: "Open review queue",
          }
        : {
            title: "Your evidence, your choice",
            body: "Control employer-scoped disclosures and inspect signed proofs.",
            href: "/candidate/disclosure",
            link: "Manage sharing",
          };

  const avatarInitials = isAuthenticated && actor ? actor.role.slice(0, 1).toUpperCase() : "—";
  const displayRole = isAuthenticated && actor ? roleTitle[actor.role] : "Guest";
  const displaySub = isAuthenticated && actor ? `${actor.userId.slice(0, 8)}…` : "Not signed in";

  async function handleSignOut() {
    setSigningOut(true);
    setAccountMenuOpen(false);
    setMenuOpen(false);
    await logout();
    setSigningOut(false);
    if (pathname !== "/login" && pathname !== "/") {
      router.push("/login");
    }
  }

  return (
    <div className="app-shell">
      <aside
        id="workspace-sidebar"
        aria-label={`${currentSection} workspace menu`}
        className={`sidebar ${menuOpen ? "sidebar-open" : ""}`}
      >
        <Link className="brand" href="/" onClick={() => setMenuOpen(false)}>
          <span className="brand-mark">
            <Icon name="shield" size={20} />
          </span>
          <span className="brand-copy">
            <strong>workproof</strong>
            <small>ATLAS</small>
          </span>
        </Link>

        <div className="workspace-switcher">
          <div className="workspace-icon">
            {isAuthenticated && actor ? actor.role.slice(0, 1).toUpperCase() : activeGroup.icon}
          </div>
          <div>
            <span>{isAuthenticated && actor ? "Signed-in role" : "Workspace"}</span>
            <strong>{isAuthenticated && actor ? roleTitle[actor.role] : activeGroup.role}</strong>
          </div>
          <span className="workspace-chevron">⌄</span>
        </div>

        <nav aria-label="Workspace navigation" className="side-nav">
          {navigationGroups.map((group) => (
            <div className="nav-section" key={group.role}>
              <div className="nav-heading">{group.role.toUpperCase()}</div>
              {group.items.map((item) => {
                const active =
                  item.href === pathname ||
                  (item.href !== "/" &&
                    item.href !== "/candidate" &&
                    item.href !== "/employer" &&
                    pathname.startsWith(item.href));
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
          <div className="help-icon">
            <Icon name="lock" size={16} />
          </div>
          <strong>{helpContent.title}</strong>
          <p>{helpContent.body}</p>
          <Link href={helpContent.href} onClick={() => setMenuOpen(false)}>
            {helpContent.link} <Icon name="arrow" size={14} />
          </Link>
        </div>

        <div className="sidebar-profile-wrap">
          <div className="sidebar-profile">
            <div className="avatar avatar-small">{avatarInitials}</div>
            <div className="sidebar-profile-copy">
              <strong>{displayRole}</strong>
              <span>{displaySub}</span>
            </div>
            <Link
              href="/login"
              className="icon-button sidebar-more"
              aria-label="Account settings and login page"
              title="Account & Sign In"
              onClick={() => setMenuOpen(false)}
            >
              <span>•••</span>
            </Link>
          </div>
          {isAuthenticated && actor ? (
            <button
              type="button"
              className="sidebar-auth-cta sidebar-auth-cta--logout"
              onClick={handleSignOut}
              disabled={loading || signingOut}
            >
              <Icon name="logout" size={15} />
              <span>{signingOut ? "Signing out…" : "Log Out"}</span>
            </button>
          ) : (
            <Link
              href="/login"
              className="sidebar-auth-cta"
              onClick={() => setMenuOpen(false)}
            >
              <Icon name="login" size={15} />
              <span>Log In</span>
            </Link>
          )}
        </div>
      </aside>

      {menuOpen && (
        <button
          className="mobile-scrim"
          aria-label="Close navigation"
          onClick={() => setMenuOpen(false)}
        />
      )}

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button
              aria-controls="workspace-sidebar"
              aria-expanded={menuOpen}
              className="mobile-menu-button icon-button"
              aria-label={menuOpen ? "Close navigation" : "Open navigation"}
              onClick={() => setMenuOpen(!menuOpen)}
            >
              <span className="hamburger">
                <i />
                <i />
                <i />
              </span>
            </button>
            <span className="topbar-section">{currentSection}</span>
            <span className="topbar-divider">/</span>
            <span className="topbar-page">{currentPage}</span>
          </div>

          <div className="topbar-right">
            <span className={`demo-pill ${isAuthenticated && actor ? "demo-pill--live" : ""}`}>
              <span />
              {isAuthenticated && actor ? `Live · ${roleTitle[actor.role]}` : "Not signed in"}
            </span>

            {isAuthenticated && actor ? (
              <div className="topbar-auth-group" ref={accountMenuRef}>
                <button
                  type="button"
                  className="topbar-auth-btn topbar-auth-btn--logout"
                  onClick={handleSignOut}
                  disabled={loading || signingOut}
                >
                  <Icon name="logout" size={14} />
                  <span>{signingOut ? "Signing out…" : "Log Out"}</span>
                </button>
                <button
                  type="button"
                  className="account-trigger"
                  aria-expanded={accountMenuOpen}
                  aria-haspopup="menu"
                  aria-label="Open account menu"
                  onClick={() => setAccountMenuOpen((prev) => !prev)}
                >
                  <div className="avatar avatar-top">{avatarInitials}</div>
                </button>

                {accountMenuOpen && (
                  <div className="account-popover" role="menu" aria-label="Account menu">
                    <div className="account-popover__header">
                      <div className="avatar avatar-top">{avatarInitials}</div>
                      <div className="account-popover__meta">
                        <strong>{roleTitle[actor.role]} account</strong>
                        <span>ID: {actor.userId}</span>
                      </div>
                    </div>
                    <div className="account-popover__actions">
                      <Link
                        href={roleHomeHref[actor.role]}
                        role="menuitem"
                        className="account-popover__item"
                        onClick={() => setAccountMenuOpen(false)}
                      >
                        <Icon name="grid" size={15} />
                        <span>Open {roleTitle[actor.role]} workspace</span>
                      </Link>
                      <Link
                        href="/login"
                        role="menuitem"
                        className="account-popover__item"
                        onClick={() => setAccountMenuOpen(false)}
                      >
                        <Icon name="user" size={15} />
                        <span>Switch account</span>
                      </Link>
                      <button
                        type="button"
                        role="menuitem"
                        className="account-popover__item account-popover__item--danger"
                        onClick={handleSignOut}
                        disabled={loading || signingOut}
                      >
                        <Icon name="logout" size={15} />
                        <span>{signingOut ? "Signing out…" : "Sign Out"}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="topbar-auth-group">
                <Link href="/login" className="topbar-auth-btn topbar-auth-btn--primary">
                  <Icon name="login" size={14} />
                  <span>Log In</span>
                </Link>
              </div>
            )}
          </div>
        </header>
        <main className="page-content">{children}</main>
      </div>
    </div>
  );
}
