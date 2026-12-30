"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { MotionConfig } from "motion/react";
import AccountMenu from "./AccountMenu";
import ToolsMenu from "./ToolsMenu";
import Magnetic from "./Magnetic";
import Icon, { IconName } from "./Icon";
import { useToast } from "./ToastProvider";

type NavItem =
  | { label: string; href: string; icon: IconName }
  | { label: string; icon: IconName; soon: string };

// The rail shows two groups with a divider between them: making things, then your saved work.
const navigationGroups: NavItem[][] = [
  [
    { label: "Home", href: "/", icon: "i-home" },
    { label: "Explore", icon: "i-compass", soon: "Explore is not available in this demo yet." },
    { label: "Create", href: "/create", icon: "i-create" },
    { label: "Edit", href: "/editing", icon: "i-edit" },
    { label: "Tools", href: "/tools", icon: "i-tools" },
  ],
  [
    { label: "Gallery", href: "/gallery", icon: "i-gallery" },
    { label: "Favorites", icon: "i-heart", soon: "Favorites is not available in this demo yet." },
  ],
];

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    document.body.classList.toggle("sidebar-open", sidebarOpen);
    return () => document.body.classList.remove("sidebar-open");
  }, [sidebarOpen]);

  useEffect(() => {
    try {
      localStorage.removeItem("stickerlab_fal_key");
    } catch {
      // Browser storage can be unavailable in restricted contexts.
    }

    const onDocumentClick = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const option = event.target.closest<HTMLElement>("[data-soon]");
      if (!option) return;
      event.preventDefault();
      showToast(option.dataset.soon || "This option is not available in this demo yet.");
      setSidebarOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSidebarOpen(false);
    };

    document.addEventListener("click", onDocumentClick);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("click", onDocumentClick);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [showToast]);

  const closeSidebar = () => setSidebarOpen(false);

  const submitSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    showToast("Search is not available in this demo yet.");
  };

  return (
    // Motion honours the visitor's reduced-motion setting everywhere in the app.
    <MotionConfig reducedMotion="user">
    <a className="skip-link" href="#main-content">Skip to content</a>
    <div className="app-shell">
      <aside className="sidebar" id="sidebar">
        <Link className="brand" href="/" aria-label="StickerLab home" onClick={closeSidebar}>
          {/* A small static PNG from /public; next/image would only add a resize hop. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="brand-mark" src="/logo.png" alt="" width={36} height={36} />
        </Link>
        <nav className="side-nav" aria-label="Main navigation">
          {navigationGroups.map((group, groupIndex) => (
            <div className="side-nav-group" key={groupIndex}>
              {group.map((item) => {
                if ("href" in item) {
                  // Tools stays highlighted on every tool page.
                  const active = item.href === "/tools" ? pathname.startsWith("/tools") : pathname === item.href;
                  return (
                    <Link
                      className={`nav-item${active ? " active" : ""}`}
                      href={item.href}
                      key={item.label}
                      aria-current={active ? "page" : undefined}
                      onClick={closeSidebar}
                    >
                      <span className="nav-icon"><Icon name={item.icon} /></span>
                      <span className="nav-label">{item.label}</span>
                    </Link>
                  );
                }
                return (
                  <button
                    className="nav-item is-soon"
                    type="button"
                    data-soon={item.soon}
                    key={item.label}
                    title={`${item.label} is coming soon`}
                  >
                    <span className="nav-icon"><Icon name={item.icon} /></span>
                    <span className="nav-label">{item.label}</span>
                    <span className="sr-only">(coming soon)</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>
      </aside>
      <button
        className="sidebar-scrim"
        id="sidebarScrim"
        type="button"
        aria-label="Close navigation"
        onClick={closeSidebar}
      />

      <div className="app-main">
        <header className="topbar">
          <button
            className="icon-button menu-button"
            id="menuButton"
            type="button"
            aria-label="Open navigation"
            aria-expanded={sidebarOpen}
            aria-controls="sidebar"
            onClick={() => setSidebarOpen(true)}
          >
            <Icon name="i-menu" />
          </button>
          <form className="search-box" id="searchForm" role="search" onSubmit={submitSearch}>
            <Icon name="i-search" />
            <input type="search" id="searchInput" placeholder="Search is coming soon" aria-label="Search stickers" />
          </form>
          <div className="topbar-actions">
            <button
              className="icon-button bell-button"
              type="button"
              aria-label="Notifications"
              data-soon="Notifications are coming soon."
            >
              <Icon name="i-bell" />
            </button>
            <ToolsMenu onNavigate={closeSidebar} />
            <Magnetic strength={0.2} max={6}>
              <Link className="button button-primary top-create" href="/create" onClick={closeSidebar}>
                <Icon name="i-create" />
                <span>Create</span>
              </Link>
            </Magnetic>
            <AccountMenu onNavigate={closeSidebar} />
          </div>
        </header>
        <div className="app-content" id="main-content" tabIndex={-1}>{children}</div>
      </div>
    </div>
    </MotionConfig>
  );
}
